import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { TrackingAPI } from '../src/services/api';
import { FirebaseStore, FIREBASE_ENV_IDENTITY } from '../src/services/firebase';
import {
  verifyFirestoreDatabaseId,
  logShipmentPathDiagnostic,
  buildFullFirestoreResourcePath,
  clearRecentFirestoreDiagnostics,
} from '../src/services/firestoreDiagnostics';
import { LocalStore } from '../src/services/storage';
import {
  runSafeLocalToCloudMigration,
  getLastMigrationBackupJson,
  getMigrationCheckpoint,
  clearMigrationCheckpoint,
} from '../src/services/migration';
import {
  SERVER_FIREBASE_IDENTITY,
  isCandidateShipmentFresher,
  stripInternalCustomerFields,
  decodeFirestoreDocument,
} from '../server/firestorePublic';
import { createApp, resetTrackingRateLimiter } from '../server';
import { ServerDatabase } from '../server/db';
import type { Shipment } from '../src/types';

function makeShipment(overrides: Partial<Shipment> = {}): Shipment {
  return {
    id: overrides.id || 'ship-ts52765',
    trackingNumber: overrides.trackingNumber || 'TS52765',
    customerId: overrides.customerId || 'cust-52765',
    customerName: overrides.customerName || 'عميل اختبار',
    phone: overrides.phone || '771000222',
    origin: 'الصين',
    destination: 'صنعاء، اليمن',
    currentStage: 'تجهيز الطلب',
    currentStageNumber: 1,
    status: 'current',
    currentLocation: 'مستودع الصين',
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
    estimatedDelivery: '2026-12-20T10:00:00.000Z',
    controlMode: 'manual',
    stages: [],
    ...overrides,
  };
}

describe('Executive E2E Verification: Env Alignment, Safe Migration, Sync States & Server Rate Limit', () => {
  let memStorage: Record<string, string>;

  beforeEach(() => {
    memStorage = {};
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (k in memStorage ? memStorage[k] : null),
      setItem: (k: string, v: string) => {
        memStorage[k] = String(v);
      },
      removeItem: (k: string) => {
        delete memStorage[k];
      },
      clear: () => {
        memStorage = {};
      },
    });
    clearMigrationCheckpoint();
    resetTrackingRateLimiter();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps client and server Firebase identity strictly aligned with no mismatch', async () => {
    expect(FIREBASE_ENV_IDENTITY.projectId).toBe(SERVER_FIREBASE_IDENTITY.projectId);
    expect(FIREBASE_ENV_IDENTITY.firestoreDatabaseId).toBe(
      SERVER_FIREBASE_IDENTITY.firestoreDatabaseId
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'ok',
          firebase: {
            projectId: FIREBASE_ENV_IDENTITY.projectId,
            firestoreDatabaseId: FIREBASE_ENV_IDENTITY.firestoreDatabaseId,
            reachable: true,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const aligned = await TrackingAPI.verifyEnvironmentAlignment();
    expect(aligned.aligned).toBe(true);
    expect(aligned.serverReachable).toBe(true);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'ok',
          firebase: {
            projectId: 'different-project-xyz',
            firestoreDatabaseId: FIREBASE_ENV_IDENTITY.firestoreDatabaseId,
            reachable: true,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const mismatched = await TrackingAPI.verifyEnvironmentAlignment();
    expect(mismatched.aligned).toBe(false);
    expect(mismatched.mismatchReason).toContain('different-project-xyz');
  });

  it('migrates TS52765 safely: creates backup, adds when missing, avoids overwrite on newer cloud, and resumes failed items without duplicates', async () => {
    const ts52765 = makeShipment({
      id: 'ship-ts52765',
      trackingNumber: 'TS52765',
      syncVersion: 1,
      updatedAt: '2026-12-03T12:00:00.000Z',
    });
    const olderLocal = makeShipment({
      id: 'ship-older-1',
      trackingNumber: 'TS52700',
      syncVersion: 1,
      updatedAt: '2026-11-01T10:00:00.000Z',
    });
    const newerCloud = makeShipment({
      id: 'ship-older-1',
      trackingNumber: 'TS52700',
      syncVersion: 3,
      currentStageNumber: 4,
      updatedAt: '2026-12-04T09:00:00.000Z',
    });
    const flakyLocal = makeShipment({
      id: 'ship-flaky-2',
      trackingNumber: 'TS52701',
      syncVersion: 1,
    });

    vi.spyOn(LocalStore, 'getShipments').mockReturnValue([ts52765, olderLocal, flakyLocal]);
    vi.spyOn(LocalStore, 'getCustomers').mockReturnValue([]);
    vi.spyOn(LocalStore, 'getDeletedShipmentIds').mockReturnValue([]);
    vi.spyOn(LocalStore, 'getEvents').mockReturnValue([]);
    vi.spyOn(LocalStore, 'getNotifications').mockReturnValue([]);
    vi.spyOn(LocalStore, 'getSettings').mockReturnValue({ requirePhoneVerification: true } as any);
    vi.spyOn(FirebaseStore, 'hasVerifiedFirebaseAdminAuth').mockReturnValue(true);
    vi.spyOn(FirebaseStore, 'getAllShipments').mockResolvedValue([newerCloud]);
    vi.spyOn(FirebaseStore, 'syncBatchCustomers').mockResolvedValue(undefined);

    const saveStatusSpy = vi
      .spyOn(FirebaseStore, 'saveShipmentWithStatus')
      .mockImplementation(async (ship) => {
        if (ship.id === 'ship-flaky-2') {
          throw new Error('offline network drop');
        }
        return {
          ok: true,
          state: 'published',
          syncVersion: Number(ship.syncVersion || 0) + 1,
          operationId: 'op-test-1',
          updatedAt: ship.updatedAt,
          verifiedReadBack: true,
          publicLookupVerified: true,
          publicDocsWritten: 2,
          publicDocsFailed: 0,
        };
      });

    // Run 1: TS52765 added, TS52700 skipped as conflict (newer cloud v3), TS52701 fails due to offline drop
    const r1 = await runSafeLocalToCloudMigration({ targetTrackingNumber: 'TS52765' });
    expect(r1.totalRead).toBe(3);
    expect(r1.added).toBe(1);
    expect(r1.conflicted).toBe(1);
    expect(r1.skippedNewerCloud).toBe(1);
    expect(r1.failed).toBe(1);
    expect(r1.resumableRemaining).toBe(1);
    expect(r1.targetTrackingChecked?.status).toBe('added');
    expect(r1.targetTrackingChecked?.publicVerified).toBe(true);

    // Backup snapshot must exist before/after migration
    const backupRaw = getLastMigrationBackupJson();
    expect(backupRaw).toBeTruthy();
    expect(JSON.parse(backupRaw!).shipmentsCount).toBe(3);
    // Checkpoint must keep completed IDs for resume
    expect(getMigrationCheckpoint()?.completedIds).toContain('ship-ts52765');

    // Run 2 (Resume after internet restored): ONLY ship-flaky-2 is written — TS52765 is NOT duplicated!
    saveStatusSpy.mockClear();
    saveStatusSpy.mockResolvedValue({
      ok: true,
      state: 'published',
      syncVersion: 2,
      operationId: 'op-test-2',
      updatedAt: flakyLocal.updatedAt,
      verifiedReadBack: true,
      publicLookupVerified: true,
      publicDocsWritten: 2,
      publicDocsFailed: 0,
    });

    const r2 = await runSafeLocalToCloudMigration({ resume: true, targetTrackingNumber: 'TS52765' });
    expect(saveStatusSpy).toHaveBeenCalledTimes(1);
    expect(saveStatusSpy.mock.calls[0][0].id).toBe('ship-flaky-2');
    expect(r2.added).toBe(1);
    expect(r2.matched).toBe(2);
    expect(r2.failed).toBe(0);
    expect(r2.resumableRemaining).toBe(0);
    expect(getMigrationCheckpoint()).toBeNull();
  });

  it('prevents unauthenticated public verifyShipment from returning unpublished localStorage data', async () => {
    const localOnlyTs52765 = makeShipment({ trackingNumber: 'TS52765', phone: '771000222' });
    vi.spyOn(LocalStore, 'getShipments').mockReturnValue([localOnlyTs52765]);
    vi.spyOn(LocalStore, 'getSettings').mockReturnValue({ requirePhoneVerification: true } as any);
    vi.spyOn(LocalStore, 'getAdminAuth').mockReturnValue(null);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, statusCode: 404 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.spyOn(FirebaseStore, 'lookupPublicTracking').mockResolvedValue({
      found: false,
      reachable: true,
      statusCode: 404,
    });

    const res = await TrackingAPI.verifyShipment('TS52765', '771000222');
    expect(res.success).toBe(false);
    expect(res.statusCode).toBe(404);
  });

  it('resolves freshness by syncVersion before client clock timestamps and strips internal fields', () => {
    const v2EarlierClock = makeShipment({
      syncVersion: 2,
      updatedAt: '2026-12-03T08:00:00.000Z',
    });
    const v1LaterSkewedClock = makeShipment({
      syncVersion: 1,
      updatedAt: '2026-12-04T23:59:00.000Z',
    });
    expect(isCandidateShipmentFresher(v2EarlierClock, v1LaterSkewedClock)).toBe(true);
    expect(isCandidateShipmentFresher(v1LaterSkewedClock, v2EarlierClock)).toBe(false);

    const dirty = makeShipment({
      notes: 'ملاحظة إدارية سرية',
      originalOrderPrice: 120,
      commissionAmount: 15,
      shippingCostAmount: 25,
      additionalCustomers: [
        { id: 'c2', name: 'عميل آخر', phone: '779999999' },
      ],
    });
    const clean = stripInternalCustomerFields(dirty);
    expect(clean.notes).toBeUndefined();
    expect(clean.additionalCustomers).toBeUndefined();
    expect(clean.originalOrderPrice).toBeUndefined();
    expect(clean.commissionAmount).toBeUndefined();
    expect(clean.shippingCostAmount).toBeUndefined();

    const decoded = decodeFirestoreDocument({
      fields: {
        trackingNumber: { stringValue: 'TS52765' },
        syncVersion: { integerValue: '4' },
        isPublicLookup: { booleanValue: true },
      },
    });
    expect(decoded).toEqual({
      trackingNumber: 'TS52765',
      syncVersion: 4,
      isPublicLookup: true,
    });
  });

  it('serves non-secret /api/health, enforces rate limiting (HTTP 429), and verifies phone ownership on /api/track', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darp-rl-test-'));
    const db = new ServerDatabase(path.join(tmpDir, 'store.json'));
    db.saveShipment(
      makeShipment({
        id: 'ship-srv-52765',
        trackingNumber: 'TS52765',
        phone: '771000222',
        notes: 'سري للإدارة',
        commissionAmount: 50,
      })
    );

    const prevLimit = process.env.TRACK_RATE_LIMIT_MAX;
    process.env.TRACK_RATE_LIMIT_MAX = '5';
    const app = createApp(db);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      // 1. /api/health exposes projectId/databaseId with ZERO apiKey/secrets
      const hRes = await fetch(`${base}/api/health`);
      expect(hRes.status).toBe(200);
      const hJson: any = await hRes.json();
      expect(hJson.firebase.projectId).toBe(SERVER_FIREBASE_IDENTITY.projectId);
      expect(hJson.firebase.firestoreDatabaseId).toBe(SERVER_FIREBASE_IDENTITY.firestoreDatabaseId);
      expect(JSON.stringify(hJson)).not.toContain('AIza');

      // 2. Valid phone returns sanitized shipment (no notes, no commission)
      const okRes = await fetch(`${base}/api/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ trackingNumber: 'TS52765', phone: '771000222' }),
      });
      const okJson: any = await okRes.json();
      expect(okRes.status).toBe(200);
      expect(okJson.success).toBe(true);
      expect(okJson.shipment.notes).toBeUndefined();
      expect(okJson.shipment.commissionAmount).toBeUndefined();

      // 3. Wrong phone rejected with HTTP 403
      const badRes = await fetch(`${base}/api/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ trackingNumber: 'TS52765', phone: '700000000' }),
      });
      expect(badRes.status).toBe(403);

      // 4. Exhaust rate limit (requests 3, 4, 5 pass; request 6 -> HTTP 429)
      for (let i = 0; i < 3; i++) {
        await fetch(`${base}/api/track`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
          body: JSON.stringify({ trackingNumber: 'TS52765', phone: '700000000' }),
        });
      }
      const limitedRes = await fetch(`${base}/api/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ trackingNumber: 'TS52765', phone: '700000000' }),
      });
      expect(limitedRes.status).toBe(429);
      expect(limitedRes.headers.get('retry-after')).toBeTruthy();
    } finally {
      if (prevLimit === undefined) delete process.env.TRACK_RATE_LIMIT_MAX;
      else process.env.TRACK_RATE_LIMIT_MAX = prevLimit;
      server.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('logs canonical Firestore paths and verifies Database ID against firebase-applet-config.json', () => {
    clearRecentFirestoreDiagnostics();
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const okDb = verifyFirestoreDatabaseId({
      _databaseId: {
        projectId: FIREBASE_ENV_IDENTITY.projectId,
        database: FIREBASE_ENV_IDENTITY.firestoreDatabaseId,
      },
    });
    expect(okDb.matches).toBe(true);
    expect(infoSpy).toHaveBeenCalled();

    const badDb = verifyFirestoreDatabaseId({
      _databaseId: {
        projectId: FIREBASE_ENV_IDENTITY.projectId,
        database: 'wrong-database-id',
      },
    });
    expect(badDb.matches).toBe(false);
    expect(badDb.databaseIdMatches).toBe(false);
    expect(errSpy).toHaveBeenCalled();

    const saveDiag = logShipmentPathDiagnostic({
      operation: 'FirebaseStore.saveShipment',
      collection: 'shipments',
      documentId: 'ship-ts52765',
      trackingNumber: 'TS52765',
      mirroredCollections: ['public_tracking', 'public_phone_tracking'],
    });
    expect(saveDiag.pointsToShipmentsCollection).toBe(true);
    expect(saveDiag.fullPath).toBe(
      buildFullFirestoreResourcePath('shipments', 'ship-ts52765')
    );
    expect(saveDiag.fullPath).toContain(FIREBASE_ENV_IDENTITY.firestoreDatabaseId);

    const searchDiag = logShipmentPathDiagnostic({
      operation: 'TrackingAPI.verifyShipment',
      collection: 'public_tracking',
      candidateDocIds: ['trk_abc123'],
      trackingNumber: 'TS52765',
    });
    expect(searchDiag.pointsToShipmentsCollection).toBe(false);
    expect(searchDiag.fullPath).toBe(
      buildFullFirestoreResourcePath('public_tracking', 'trk_abc123')
    );
    expect(warnSpy).toHaveBeenCalled();
  });

  it('round-trips Firestore REST v1 document values and builds merge updateMask URLs', async () => {
    const {
      encodeFirestoreDocument,
      decodeFirestoreDocument,
      buildDocumentRestUrl,
      markSdkStreamStalled,
      shouldPreferRestTransport,
      resetRestTransportPreference,
      isTimeoutError,
    } = await import('../src/services/firestoreRestClient');

    const sample = {
      id: 'ship-ts52765',
      trackingNumber: 'TS52765',
      customerName: 'عميل اختبار',
      currentStageNumber: 4,
      totalAmount: 149.75,
      isDelivered: false,
      lastSyncError: null,
      ignoredUndefined: undefined,
      stages: [{ stageNumber: 1, label: 'تجهيز الطلب', done: true }],
    };

    const { fields, fieldPaths } = encodeFirestoreDocument(sample);
    expect(fieldPaths).not.toContain('ignoredUndefined');
    expect(fields.currentStageNumber).toEqual({ integerValue: '4' });
    expect(fields.totalAmount).toEqual({ doubleValue: 149.75 });

    const decoded = decodeFirestoreDocument({ fields });
    expect(decoded).toEqual({
      id: 'ship-ts52765',
      trackingNumber: 'TS52765',
      customerName: 'عميل اختبار',
      currentStageNumber: 4,
      totalAmount: 149.75,
      isDelivered: false,
      lastSyncError: null,
      stages: [{ stageNumber: 1, label: 'تجهيز الطلب', done: true }],
    });

    const mergeUrl = buildDocumentRestUrl('shipments', 'ship-ts52765', ['id', 'updatedAt']);
    expect(mergeUrl).toContain(
      `/projects/${FIREBASE_ENV_IDENTITY.projectId}/databases/${FIREBASE_ENV_IDENTITY.firestoreDatabaseId}/documents/shipments/ship-ts52765`
    );
    expect(mergeUrl).toContain('updateMask.fieldPaths=id');
    expect(mergeUrl).toContain('updateMask.fieldPaths=updatedAt');

    resetRestTransportPreference();
    expect(shouldPreferRestTransport()).toBe(false);
    markSdkStreamStalled();
    expect(shouldPreferRestTransport()).toBe(true);
    resetRestTransportPreference();

    expect(isTimeoutError(new Error('Firestore write timeout'))).toBe(true);
    expect(isTimeoutError(new Error('Missing or insufficient permissions'))).toBe(false);
  });
});

