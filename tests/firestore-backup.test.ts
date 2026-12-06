import { describe, expect, it } from 'vitest';
import {
  OWNER_GET_ONLY_COLLECTIONS,
  REQUIRED_LISTABLE_COLLECTIONS,
  exportFullFirestoreBackup,
  runLimitedFirestoreReadChecks,
  verifyFirestoreBackupIntegrity,
  type FirestoreAuthDiagnostic,
  type SdkReaderOverride,
} from '../src/services/firestoreBackup';

const DOC_BASE =
  'projects/organic-guild-qthv3/databases/ai-studio-topstore-05ecfb48-8989-4fe8-a9f3-406f7cd94fb1/documents';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeShipmentRestDoc(id: string, trackingNumber: string, status: string, phone: string) {
  return {
    name: `${DOC_BASE}/shipments/${id}`,
    fields: {
      id: { stringValue: id },
      trackingNumber: { stringValue: trackingNumber },
      status: { stringValue: status },
      customerName: { stringValue: 'Test Customer Secret Name' },
      customerPhone: { stringValue: phone },
      email: { stringValue: 'secret-customer@example.com' },
    },
    createTime: '2026-11-20T10:00:00Z',
    updateTime: '2026-12-01T12:00:00Z',
  };
}

const VALID_AUTH_DIAG: FirestoreAuthDiagnostic = {
  checkedAt: '2026-12-05T12:00:00.000Z',
  tokenType: 'firebase_id_token',
  projectId: 'organic-guild-qthv3',
  projectMatchesExpected: true,
  firestoreDatabaseId: 'ai-studio-topstore-05ecfb48-8989-4fe8-a9f3-406f7cd94fb1',
  databaseMatchesExpected: true,
  hasCurrentUser: true,
  uidPrefix: 'uKYYWA…',
  isAnonymous: false,
  emailVerifiedUserProp: true,
  emailVerifiedTokenClaim: true,
  emailMatchesAdminExact: true,
  emailMatchesAdminCaseInsensitive: true,
  signInProvider: 'google.com',
  hasValidIdToken: true,
  tokenRefreshed: true,
  tokenIssuedAt: '2026-12-05T12:00:00.000Z',
  tokenExpiresAt: '2026-12-05T13:00:00.000Z',
  tokenIsExpired: false,
  tokenAudienceMatchesProject: true,
  isEligibleForAdminRules: true,
  issues: [],
};

describe('Firestore full paginated backup & Phase A.1 SDK-first diagnostics', () => {
  it('exports via Firebase Web SDK first with cursor pagination, deduplication, owner-only admins get, and zero PII/tokens', async () => {
    const sdkCalls: string[] = [];
    const sdkReader: SdkReaderOverride = {
      async listPage(collectionName, pageSize, afterDocId) {
        sdkCalls.push(`list:${collectionName}:${pageSize}:${afterDocId || 'START'}`);
        if (collectionName === 'shipments') {
          if (!afterDocId) {
            return [
              { id: 'ship-1', data: { id: 'ship-1', trackingNumber: 'TS-001', status: 'current', phone: '770000111' } },
              { id: 'ship-2', data: { id: 'ship-2', trackingNumber: 'TS-002', status: 'completed', phone: '770000222' } },
            ];
          }
          if (afterDocId === 'ship-2') {
            return [
              { id: 'ship-2', data: { id: 'ship-2', trackingNumber: 'TS-002', status: 'completed', phone: '770000222' } },
              { id: 'ship-3', data: { id: 'ship-3', trackingNumber: 'TS-003', status: 'pending', phone: '770000333' } },
            ];
          }
          return [];
        }
        if (collectionName === 'customers') {
          return [{ id: 'cust-1', data: { id: 'cust-1', name: 'Hidden Client', phone: '779998887' } }];
        }
        return [];
      },
      async getDoc(collectionName, docId) {
        sdkCalls.push(`get:${collectionName}/${docId}`);
        if (collectionName === 'admins' && docId === 'admin-uid-123') {
          return { id: docId, data: { role: 'admin', email: 'admin-private@example.com' } };
        }
        return null;
      },
    };

    const result = await exportFullFirestoreBackup({
      pageSize: 2,
      maxPagesPerCollection: 10,
      uidOverride: 'admin-uid-123',
      sdkReaderOverride: sdkReader,
    });

    expect(result.manifest.authMethod).toBe('firebase_web_sdk_session');
    expect(result.manifest.isComplete).toBe(true);
    expect(result.manifest.failedCollections).toEqual([]);
    expect(result.manifest.totalDocuments).toBe(5);

    const shipmentsMeta = result.manifest.collections.find((c) => c.name === 'shipments');
    expect(shipmentsMeta?.transport).toBe('web_sdk');
    expect(shipmentsMeta?.count).toBe(3);
    expect(shipmentsMeta?.pagesFetched).toBe(3);
    expect(shipmentsMeta?.documentIds).toEqual(['ship-1', 'ship-2', 'ship-3']);

    // admins is owner-get-only and NEVER listed
    const adminsMeta = result.manifest.collections.find((c) => c.name === 'admins');
    expect(adminsMeta?.mode).toBe('owner_get_only');
    expect(adminsMeta?.status).toBe('partial_owner_only');
    expect(adminsMeta?.transport).toBe('web_sdk');
    expect(adminsMeta?.count).toBe(1);
    expect(sdkCalls.some((c) => c.startsWith('list:admins:'))).toBe(false);

    expect(result.integrityCheck.passed).toBe(true);
    expect(result.integrityCheck.noAuthTokensDetected).toBe(true);
    expect(result.integrityCheck.manifestContainsNoPiiKeys).toBe(true);
    expect(result.manifestJson).not.toContain('770000111');
    expect(result.manifestJson).not.toContain('Hidden Client');
    expect(result.manifestJson).not.toContain('admin-private@example.com');
  });

  it('runs 3 independent limited read checks and reports permission-denied accurately without masking', async () => {
    const passingReader: SdkReaderOverride = {
      async getDoc() {
        return { id: 'store_config', data: { storeName: 'TOP STORE' } };
      },
      async listPage(col) {
        if (col === 'shipments') {
          return [{ id: 's-1', data: { id: 's-1', trackingNumber: 'TS-1', status: 'current' } }];
        }
        return [{ id: 'c-1', data: { id: 'c-1', name: 'C1', phone: '770123456' } }];
      },
    };

    const okReport = await runLimitedFirestoreReadChecks({
      pageSize: 3,
      sdkReaderOverride: passingReader,
      authDiagnosticOverride: VALID_AUTH_DIAG,
    });
    expect(okReport.allPassed).toBe(true);
    expect(okReport.checks).toHaveLength(3);
    expect(okReport.checks.map((c) => c.passed)).toEqual([true, true, true]);
    // Must not contain raw PII
    expect(JSON.stringify(okReport)).not.toContain('770123456');

    const deniedReader: SdkReaderOverride = {
      async getDoc() {
        return { id: 'store_config', data: { storeName: 'TOP STORE' } };
      },
      async listPage(col) {
        if (col === 'shipments') {
          const err: any = new Error('Missing or insufficient permissions.');
          err.code = 'permission-denied';
          throw err;
        }
        return [];
      },
    };

    const failReport = await runLimitedFirestoreReadChecks({
      pageSize: 3,
      sdkReaderOverride: deniedReader,
      authDiagnosticOverride: VALID_AUTH_DIAG,
    });
    expect(failReport.allPassed).toBe(false);
    expect(failReport.checks[0].passed).toBe(true);
    expect(failReport.checks[1].passed).toBe(false);
    expect(failReport.checks[1].errorCode).toBe('permission-denied');
    expect(failReport.checks[2].passed).toBe(true);
  });

  it('exports all required collections via REST fallback with multi-page pagination, deduplication, and zero PII in manifest', async () => {
    const requestedUrls: string[] = [];

    const mockFetcher = async (url: string, init?: RequestInit): Promise<Response> => {
      requestedUrls.push(url);
      expect(init?.method).toBe('GET');
      expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer fake-admin-token');

      const parsed = new URL(url);
      const pathAfterDocs = parsed.pathname.split('/documents/')[1] || '';
      const pageToken = parsed.searchParams.get('pageToken') || '';

      if (pathAfterDocs === 'shipments') {
        if (!pageToken) {
          return jsonResponse({
            documents: [
              makeShipmentRestDoc('ship-1', 'TS-001', 'in_transit', '770000111'),
              makeShipmentRestDoc('ship-2', 'TS-002', 'delivered', '770000222'),
            ],
            nextPageToken: 'page-2-token',
          });
        }
        if (pageToken === 'page-2-token') {
          return jsonResponse({
            documents: [
              makeShipmentRestDoc('ship-2', 'TS-002', 'delivered', '770000222'),
              makeShipmentRestDoc('ship-3', 'TS-003', 'pending', '770000333'),
            ],
          });
        }
      }

      if (pathAfterDocs === 'customers') {
        return jsonResponse({
          documents: [
            {
              name: `${DOC_BASE}/customers/cust-1`,
              fields: {
                id: { stringValue: 'cust-1' },
                name: { stringValue: 'Hidden Client' },
                phone: { stringValue: '779998887' },
              },
            },
          ],
        });
      }

      if (pathAfterDocs === 'settings') {
        return jsonResponse({
          documents: [
            {
              name: `${DOC_BASE}/settings/store_config`,
              fields: { storeName: { stringValue: 'TOP STORE' } },
            },
          ],
        });
      }

      if (pathAfterDocs === 'admins/admin-uid-123') {
        return jsonResponse({
          name: `${DOC_BASE}/admins/admin-uid-123`,
          fields: {
            role: { stringValue: 'admin' },
            email: { stringValue: 'admin-private@example.com' },
          },
        });
      }

      return jsonResponse({});
    };

    const result = await exportFullFirestoreBackup({
      pageSize: 2,
      maxPagesPerCollection: 10,
      idTokenOverride: 'fake-admin-token',
      uidOverride: 'admin-uid-123',
      fetcherOverride: mockFetcher,
    });

    expect(result.manifest.isComplete).toBe(true);
    expect(result.manifest.authMethod).toBe('firebase_id_token_rest_fallback');
    expect(result.manifest.failedCollections).toEqual([]);
    expect(result.manifest.collections.length).toBe(
      REQUIRED_LISTABLE_COLLECTIONS.length + OWNER_GET_ONLY_COLLECTIONS.length
    );

    const shipmentsMeta = result.manifest.collections.find((c) => c.name === 'shipments');
    expect(shipmentsMeta?.status).toBe('complete');
    expect(shipmentsMeta?.pagesFetched).toBe(2);
    expect(shipmentsMeta?.count).toBe(3);
    expect(shipmentsMeta?.documentIds).toEqual(['ship-1', 'ship-2', 'ship-3']);

    // Verify API key param appended and /admins never listed
    expect(requestedUrls.every((u) => u.includes('key='))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('/documents/admins?'))).toBe(false);

    expect(result.integrityCheck.passed).toBe(true);
    expect(result.manifestJson).not.toContain('770000111');
    expect(result.manifestJson).not.toContain('fake-admin-token');
  });

  it('marks backup as incomplete (isComplete: false) when any required collection returns 403 or 429', async () => {
    const mockFetcher = async (url: string): Promise<Response> => {
      const pathAfterDocs = new URL(url).pathname.split('/documents/')[1] || '';
      if (pathAfterDocs === 'invoices') {
        return jsonResponse(
          { error: { status: 'PERMISSION_DENIED', message: 'Denied by rules' } },
          403
        );
      }
      if (pathAfterDocs === 'audit_logs') {
        return jsonResponse(
          { error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } },
          429
        );
      }
      if (pathAfterDocs === 'admins/admin-uid-123') {
        return jsonResponse({}, 404);
      }
      return jsonResponse({});
    };

    const result = await exportFullFirestoreBackup({
      idTokenOverride: 'fake-admin-token',
      uidOverride: 'admin-uid-123',
      fetcherOverride: mockFetcher,
    });

    expect(result.manifest.isComplete).toBe(false);
    expect(result.manifest.failedCollections.map((f) => f.name)).toEqual([
      'invoices',
      'audit_logs',
    ]);
    expect(result.manifest.failedCollections[0].errorCode).toBe('permission-denied');
    expect(result.manifest.failedCollections[1].errorCode).toBe('resource-exhausted');
  });

  it('marks collection incomplete_truncated when nextPageToken remains past maxPagesPerCollection', async () => {
    const mockFetcher = async (url: string): Promise<Response> => {
      const pathAfterDocs = new URL(url).pathname.split('/documents/')[1] || '';
      if (pathAfterDocs === 'notifications') {
        return jsonResponse({
          documents: [
            {
              name: `${DOC_BASE}/notifications/n-1`,
              fields: { title: { stringValue: 'ping' } },
            },
          ],
          nextPageToken: 'still-more-pages',
        });
      }
      if (pathAfterDocs === 'admins/admin-uid-123') {
        return jsonResponse({}, 404);
      }
      return jsonResponse({});
    };

    const result = await exportFullFirestoreBackup({
      maxPagesPerCollection: 1,
      idTokenOverride: 'fake-admin-token',
      uidOverride: 'admin-uid-123',
      fetcherOverride: mockFetcher,
    });

    const notifMeta = result.manifest.collections.find((c) => c.name === 'notifications');
    expect(notifMeta?.status).toBe('incomplete_truncated');
    expect(result.manifest.isComplete).toBe(false);
  });

  it('detects tampered backup JSON (SHA-256 mismatch), forbidden PII keys, and leaked JWT tokens', async () => {
    const mockFetcher = async (url: string): Promise<Response> => {
      const pathAfterDocs = new URL(url).pathname.split('/documents/')[1] || '';
      if (pathAfterDocs === 'shipments') {
        return jsonResponse({
          documents: [makeShipmentRestDoc('ship-1', 'TS-001', 'pending', '770000111')],
        });
      }
      if (pathAfterDocs === 'admins/admin-uid-123') {
        return jsonResponse({}, 404);
      }
      return jsonResponse({});
    };

    const clean = await exportFullFirestoreBackup({
      idTokenOverride: 'fake-admin-token',
      uidOverride: 'admin-uid-123',
      fetcherOverride: mockFetcher,
    });

    const tamperedBackup = clean.backupJson.replace('TS-001', 'TS-999');
    const tamperedCheck = verifyFirestoreBackupIntegrity(tamperedBackup, clean.manifestJson);
    expect(tamperedCheck.passed).toBe(false);
    expect(tamperedCheck.backupSha256Matches).toBe(false);

    const badManifestObj = JSON.parse(clean.manifestJson);
    badManifestObj.phone = '770000111';
    const piiCheck = verifyFirestoreBackupIntegrity(
      clean.backupJson,
      JSON.stringify(badManifestObj)
    );
    expect(piiCheck.passed).toBe(false);
    expect(piiCheck.manifestContainsNoPiiKeys).toBe(false);

    const jwtManifestObj = JSON.parse(clean.manifestJson);
    jwtManifestObj.note = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlMTIzNDU2';
    const jwtCheck = verifyFirestoreBackupIntegrity(
      clean.backupJson,
      JSON.stringify(jwtManifestObj)
    );
    expect(jwtCheck.passed).toBe(false);
    expect(jwtCheck.noAuthTokensDetected).toBe(false);
  });
});
