import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { isTrackingMatching, isPhoneMatching, cleanPhoneNumber, cleanTrackingNumber, TrackingAPI } from '../src/services/api';
import { FirebaseStore, buildPublicTrackingDocId, buildPublicPhoneDocId, sha256Hex } from '../src/services/firebase';
import { LocalStore } from '../src/services/storage';

describe('Universal Tracking & Customer Matching Rules', () => {
  describe('Flexible Tracking Identifiers', () => {
    it('matches shipments by exact tracking code', () => {
      expect(isTrackingMatching('TS-2026-1044', 'TS-2026-1044')).toBe(true);
    });

    it('matches when customer searches with prefix or hash', () => {
      expect(isTrackingMatching('TS-2026-1044', '#1044')).toBe(true);
      expect(isTrackingMatching('TS-2026-1044', '1044')).toBe(true);
      expect(isTrackingMatching('TS-2026-1044', 'ts-2026-1044')).toBe(true);
    });

    it('matches purely numeric tracking codes', () => {
      expect(isTrackingMatching('20261044', '1044')).toBe(true);
      expect(isTrackingMatching('TS-2026-1044', '20261044')).toBe(true);
    });
  });

  describe('Phone Matching Scenarios for Multi-Customer Consolidation', () => {
    const primaryPhone = '771234567';
    const subCustomer1Phone = '733445566';
    const subCustomer2Phone = '779887766';

    it('identifies primary customer phone with international prefix', () => {
      expect(isPhoneMatching(primaryPhone, '+967 771 234 567')).toBe(true);
      expect(isPhoneMatching(primaryPhone, '00967771234567')).toBe(true);
      expect(isPhoneMatching(primaryPhone, '0771234567')).toBe(true);
    });

    it('matches secondary consolidated customers on the same master airway bill', () => {
      expect(isPhoneMatching(subCustomer1Phone, '733445566')).toBe(true);
      expect(isPhoneMatching(subCustomer1Phone, '+967733445566')).toBe(true);
      expect(isPhoneMatching(subCustomer2Phone, '0779887766')).toBe(true);
    });

    it('distinguishes between different customers', () => {
      expect(isPhoneMatching(primaryPhone, subCustomer1Phone)).toBe(false);
      expect(isPhoneMatching(subCustomer1Phone, subCustomer2Phone)).toBe(false);
    });
  });

  describe('Extreme Input Cleaning', () => {
    it('handles mixed spaces, dashes, brackets, and Arabic characters', () => {
      const dirtyPhone = ' ( ٠٧٧ ) - ١٢٣ - ٤٥٦٧ ';
      expect(cleanPhoneNumber(dirtyPhone)).toBe('771234567');
    });

    it('handles dirty tracking numbers with hashes, colons, slashes', () => {
      const dirtyTracking = ' # TS: 2026 / 1044 - A ';
      expect(cleanTrackingNumber(dirtyTracking)).toBe('TS20261044A');
    });
  });

  describe('ServerDatabase Customer Search & Stability', () => {
    it('finds consolidated customer order by customerOrderNumber paired with verified phone and blocks cross-customer phone', async () => {
      const fs = await import('fs');
      const os = await import('os');
      const path = await import('path');
      const { ServerDatabase } = await import('../server/db');

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darp-search-test-'));
      const tmpDbPath = path.join(tmpDir, 'store.json');
      const db = new ServerDatabase(tmpDbPath);

      try {
        const now = new Date().toISOString();
        db.saveShipment({
          id: 'ship-order-search-1',
          trackingNumber: 'TS-SEARCH-900',
          customerId: 'cust-p-1',
          customerName: 'أحمد الأساسي',
          phone: '777000111',
          customerOrderNumber: 'ORD-501',
          origin: 'Shenzhen, China',
          destination: 'صنعاء، اليمن',
          currentStage: 'الشحن الخارجي',
          currentStageNumber: 2,
          status: 'current',
          currentLocation: "Bao'an Airport",
          createdAt: now,
          updatedAt: now,
          estimatedDelivery: new Date(Date.now() + 10 * 86400000).toISOString(),
          controlMode: 'manual',
          stages: [],
          additionalCustomers: [
            {
              id: 'cust-sub-2',
              name: 'علي الإضافي',
              phone: '777222333',
              customerOrderNumber: 'ORD-502',
              orderLocation: 'عدن، اليمن',
              currentStageNumber: 2,
              currentStage: 'الشحن الخارجي',
              status: 'current',
              isDelivered: false,
            },
          ],
        });

        // Customer searches using their own order number + verified phone
        const okRes = db.searchShipment('ORD-502', '777222333');
        expect(okRes.success).toBe(true);
        expect(okRes.statusCode).toBe(200);
        expect(okRes.matchedCustomer?.name).toBe('علي الإضافي');
        expect(okRes.shipment?.additionalCustomers).toBeUndefined();

        // Another customer trying ORD-502 with wrong phone is blocked (404/403)
        const wrongRes = db.searchShipment('ORD-502', '777000111');
        expect(wrongRes.success).toBe(false);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('runs safely in Vercel serverless mode (VERCEL=1) without read-only FS errors', async () => {
      const prevVercel = process.env.VERCEL;
      process.env.VERCEL = '1';
      try {
        const { ServerDatabase } = await import('../server/db');
        const db = new ServerDatabase();
        const saved = db.saveShipment({
          id: 'ship-vercel-ro-test',
          trackingNumber: 'TS52765',
          customerId: 'cust-v-1',
          customerName: 'عميل سحابي',
          phone: '770719406',
          origin: 'الصين',
          destination: 'صنعاء، اليمن',
          currentStage: 'تجهيز الطلب',
          currentStageNumber: 1,
          status: 'current',
          currentLocation: 'مستودع الصين',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          estimatedDelivery: new Date(Date.now() + 86400000 * 10).toISOString(),
          controlMode: 'automatic',
          stages: [],
        });
        expect(saved.trackingNumber).toBe('TS52765');
        const found = db.searchShipment('TS52765', '770719406');
        expect(found.success).toBe(true);
        expect(found.statusCode).toBe(200);
      } finally {
        if (prevVercel === undefined) delete process.env.VERCEL;
        else process.env.VERCEL = prevVercel;
        const fs = await import('fs');
        fs.rmSync('/tmp/darp-store.json', { force: true });
      }
    });
  });

  describe('Deterministic Public Tracking Keying & Cloud Fallback', () => {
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
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('computes identical SHA-256 keys across country codes and Arabic-Indic numerals', () => {
      expect(sha256Hex('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
      );

      const idLocal = buildPublicPhoneDocId('770719406');
      const idIntl = buildPublicPhoneDocId('+967 770 719 406');
      const idZero = buildPublicPhoneDocId('0770719406');
      const idArabic = buildPublicPhoneDocId('٠٧٧٠٧١٩٤٠٦');

      expect(idLocal).toBeTruthy();
      expect(idIntl).toBe(idLocal);
      expect(idZero).toBe(idLocal);
      expect(idArabic).toBe(idLocal);

      const trkDoc1 = buildPublicTrackingDocId(cleanTrackingNumber('TS52765'), 'last7:0719406');
      const trkDoc2 = buildPublicTrackingDocId(cleanTrackingNumber('ts-52765'), 'last7:0719406');
      expect(trkDoc1).toBe(trkDoc2);
    });

    it('falls back to Cloud Firestore public tracking when Express returns HTTP 405 or 500', async () => {
      vi.spyOn(LocalStore, 'getShipments').mockReturnValue([]);
      vi.spyOn(LocalStore, 'saveShipments').mockImplementation(() => {});
      vi.spyOn(LocalStore, 'getSettings').mockReturnValue({ requirePhoneVerification: true } as any);
      vi.spyOn(LocalStore, 'getAdminAuth').mockReturnValue(null);

      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('Method Not Allowed', { status: 405 })
      );

      const cloudShipment: any = {
        id: 'ship-cloud-ts52765',
        trackingNumber: 'TS52765',
        customerName: 'عميل الجوال',
        phone: '770719406',
        status: 'current',
        currentStage: 'تجهيز الطلب',
        currentStageNumber: 1,
        origin: 'الصين',
        destination: 'صنعاء',
        currentLocation: 'مستودع الصين',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        estimatedDelivery: new Date().toISOString(),
        controlMode: 'automatic',
        stages: [],
      };

      const lookupSpy = vi.spyOn(FirebaseStore, 'lookupPublicTracking').mockResolvedValue({
        found: true,
        reachable: true,
        statusCode: 200,
        result: {
          success: true,
          statusCode: 200,
          shipment: cloudShipment,
          matchedCustomer: {
            id: 'cust-1',
            name: 'عميل الجوال',
            phone: '770719406',
            currentStage: 'تجهيز الطلب',
            currentStageNumber: 1,
            status: 'current',
            isDelivered: false,
          },
        },
      });

      const res = await TrackingAPI.verifyShipment('TS52765', '770719406');
      expect(lookupSpy).toHaveBeenCalledTimes(1);
      expect(res.success).toBe(true);
      expect(res.statusCode).toBe(200);
      expect(res.shipment?.trackingNumber).toBe('TS52765');
    });

    it('distinguishes reachable 404 (not found in Express or Firestore) from unreachable 503', async () => {
      vi.spyOn(LocalStore, 'getShipments').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getSettings').mockReturnValue({ requirePhoneVerification: true } as any);
      vi.spyOn(LocalStore, 'getAdminAuth').mockReturnValue(null);

      // Case A: Express returns 500, Firestore IS reachable and returns 404 -> should return clean 404 (not false 503!)
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ error: 'Server Error' }), { status: 500 })
      );
      vi.spyOn(FirebaseStore, 'lookupPublicTracking').mockResolvedValue({
        found: false,
        reachable: true,
        statusCode: 404,
      });

      const res404 = await TrackingAPI.verifyShipment('TS99999', '770719406');
      expect(res404.success).toBe(false);
      expect(res404.statusCode).toBe(404);

      // Case B: Express network fails AND Firestore is unreachable -> returns 503
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));
      vi.spyOn(FirebaseStore, 'lookupPublicTracking').mockResolvedValue({
        found: false,
        reachable: false,
        statusCode: 503,
      });

      const res503 = await TrackingAPI.verifyShipment('TS99999', '770719406');
      expect(res503.success).toBe(false);
      expect(res503.statusCode).toBe(503);
    });

    it('queues shipments when cloud auth is offline and clears queue automatically on cloud write success', async () => {
      vi.spyOn(LocalStore, 'getShipments').mockReturnValue([]);
      vi.spyOn(LocalStore, 'saveShipments').mockImplementation(() => {});
      vi.spyOn(LocalStore, 'saveEvent').mockImplementation(() => {});
      vi.spyOn(LocalStore, 'saveNotification').mockImplementation(() => {});
      vi.spyOn(LocalStore, 'getEvents').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getNotifications').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getSettings').mockReturnValue({ requirePhoneVerification: true } as any);
      vi.spyOn(LocalStore, 'getAdminAuth').mockReturnValue(null);
      vi.spyOn(TrackingAPI, 'saveCustomer').mockResolvedValue({} as any);
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 405 }));

      // When not signed into cloud auth yet -> saveShipmentWithStatus returns local_only -> queued automatically
      const saveSpy = vi.spyOn(FirebaseStore, 'saveShipmentWithStatus').mockResolvedValue({
        ok: false,
        state: 'local_only',
        operationStatus: 'failed',
        syncVersion: 0,
        version: 0,
        operationId: 'op-test-1',
        actorId: 'system',
        updatedAt: new Date().toISOString(),
        verifiedReadBack: false,
        publicLookupVerified: false,
        publicDocsWritten: 0,
        publicDocsFailed: 0,
      });
      const created = await TrackingAPI.createShipment({
        trackingNumber: 'TS-AUTO-1',
        customerId: 'cust-auto-1',
        customerName: 'عميل تلقائي',
        phone: '770719406',
        origin: 'الصين',
        destination: 'صنعاء',
        currentStage: 'تجهيز الطلب',
        currentStageNumber: 1,
        status: 'current',
        currentLocation: 'الصين',
        estimatedDelivery: new Date().toISOString(),
        controlMode: 'automatic',
      });
      expect(saveSpy).toHaveBeenCalled();
      expect(TrackingAPI.getPendingCloudSyncCount()).toBe(1);

      // When signed into cloud auth -> saveShipmentWithStatus returns published -> queue cleared immediately
      saveSpy.mockResolvedValue({
        ok: true,
        state: 'published',
        operationStatus: 'saved',
        syncVersion: 1,
        version: 1,
        operationId: 'op-test-2',
        actorId: 'uid:test',
        updatedAt: new Date().toISOString(),
        verifiedReadBack: true,
        publicLookupVerified: true,
        publicDocsWritten: 1,
        publicDocsFailed: 0,
      });
      await TrackingAPI.createShipment({
        trackingNumber: 'TS-AUTO-2',
        customerId: 'cust-auto-2',
        customerName: 'عميل تلقائي 2',
        phone: '770719407',
        origin: 'الصين',
        destination: 'عدن',
        currentStage: 'تجهيز الطلب',
        currentStageNumber: 1,
        status: 'current',
        currentLocation: 'الصين',
        estimatedDelivery: new Date().toISOString(),
        controlMode: 'automatic',
      });
      expect(created.trackingNumber).toBe('TSAUTO1');
      // Only TS-AUTO-1 remains queued; TS-AUTO-2 uploaded cleanly without entering queue
      expect(TrackingAPI.getPendingCloudSyncCount()).toBe(1);
    });

    it('prefers Cloud Firestore fresher updatedAt over a stale Express 200 response', async () => {
      vi.spyOn(LocalStore, 'getShipments').mockReturnValue([]);
      vi.spyOn(LocalStore, 'saveShipments').mockImplementation(() => {});
      vi.spyOn(LocalStore, 'getSettings').mockReturnValue({ requirePhoneVerification: true } as any);
      vi.spyOn(LocalStore, 'getAdminAuth').mockReturnValue(null);

      const staleExpressShipment: any = {
        id: 'ship-fresh-1',
        trackingNumber: 'TS52764',
        customerName: 'عميل الاختبار',
        phone: '771112233',
        status: 'current',
        currentStage: 'تجهيز الطلب',
        currentStageNumber: 1,
        origin: 'الصين',
        destination: 'صنعاء',
        currentLocation: 'مستودع الصين',
        createdAt: '2026-11-17T10:00:00.000Z',
        updatedAt: '2026-11-17T10:00:00.000Z',
        estimatedDelivery: '2026-12-10T10:00:00.000Z',
        controlMode: 'manual',
        stages: [],
      };

      const freshCloudShipment: any = {
        ...staleExpressShipment,
        currentStage: 'وصلت إلى اليمن',
        currentStageNumber: 4,
        currentLocation: 'صنعاء',
        updatedAt: '2026-12-04T09:30:00.000Z',
      };

      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            statusCode: 200,
            shipment: staleExpressShipment,
            matchedCustomer: {
              id: 'cust-f-1',
              name: 'عميل الاختبار',
              phone: '771112233',
              currentStage: 'تجهيز الطلب',
              currentStageNumber: 1,
              status: 'current',
              isDelivered: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      vi.spyOn(FirebaseStore, 'lookupPublicTracking').mockResolvedValue({
        found: true,
        reachable: true,
        statusCode: 200,
        result: {
          success: true,
          statusCode: 200,
          shipment: freshCloudShipment,
          matchedCustomer: {
            id: 'cust-f-1',
            name: 'عميل الاختبار',
            phone: '771112233',
            currentStage: 'وصلت إلى اليمن',
            currentStageNumber: 4,
            status: 'current',
            isDelivered: false,
          },
        },
      });

      const res = await TrackingAPI.verifyShipment('TS52764', '771112233');
      expect(res.success).toBe(true);
      expect(res.shipment?.currentStage).toBe('وصلت إلى اليمن');
      expect(res.shipment?.currentStageNumber).toBe(4);
    });

    it('reports cloudSynced: false and retains failed IDs when syncBatchShipments has partial failures', async () => {
      const sampleShipments: any[] = [
        {
          id: 'ship-ok-1',
          trackingNumber: 'TS10001',
          customerName: 'عميل 1',
          phone: '771000001',
          status: 'current',
          currentStage: 'تجهيز الطلب',
          currentStageNumber: 1,
          origin: 'الصين',
          destination: 'صنعاء',
          currentLocation: 'الصين',
          createdAt: '2026-12-04T00:00:00.000Z',
          updatedAt: '2026-12-04T00:00:00.000Z',
          estimatedDelivery: '2026-12-20T00:00:00.000Z',
          controlMode: 'manual',
          stages: [],
        },
        {
          id: 'ship-fail-2',
          trackingNumber: 'TS10002',
          customerName: 'عميل 2',
          phone: '771000002',
          status: 'current',
          currentStage: 'تجهيز الطلب',
          currentStageNumber: 1,
          origin: 'الصين',
          destination: 'عدن',
          currentLocation: 'الصين',
          createdAt: '2026-12-04T00:00:00.000Z',
          updatedAt: '2026-12-04T00:00:00.000Z',
          estimatedDelivery: '2026-12-20T00:00:00.000Z',
          controlMode: 'manual',
          stages: [],
        },
      ];

      vi.spyOn(LocalStore, 'getShipments').mockReturnValue(sampleShipments);
      vi.spyOn(LocalStore, 'saveShipments').mockImplementation(() => {});
      vi.spyOn(LocalStore, 'getCustomers').mockReturnValue([]);
      vi.spyOn(LocalStore, 'saveAllCustomers').mockImplementation(() => {});
      vi.spyOn(LocalStore, 'getDeletedShipmentIds').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getEvents').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getNotifications').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getRewards').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getPointsLedger').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getRedemptions').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getReferrals').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getInvoices').mockReturnValue([]);
      vi.spyOn(LocalStore, 'getLoyaltySettings').mockReturnValue({} as any);
      vi.spyOn(LocalStore, 'getSettings').mockReturnValue({ requirePhoneVerification: true } as any);
      vi.spyOn(LocalStore, 'getAdminAuth').mockReturnValue(null);
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 405 }));
      vi.spyOn(FirebaseStore, 'hasVerifiedFirebaseAdminAuth').mockReturnValue(true);
      vi.spyOn(FirebaseStore, 'getDeletedShipmentIds').mockResolvedValue([]);
      vi.spyOn(FirebaseStore, 'getAllShipments').mockResolvedValue([]);
      vi.spyOn(FirebaseStore, 'getAllCustomers').mockResolvedValue([]);
      vi.spyOn(FirebaseStore, 'syncBatchCustomers').mockResolvedValue(undefined);
      vi.spyOn(FirebaseStore, 'saveSettings').mockResolvedValue(undefined);
      vi.spyOn(FirebaseStore, 'saveLoyaltySettings').mockResolvedValue(undefined);
      vi.spyOn(FirebaseStore, 'syncBatchShipments').mockResolvedValue({
        shipmentsSaved: 1,
        shipmentsFailed: 1,
        failedShipmentIds: ['ship-fail-2'],
        publicDocsWritten: 1,
        publicDocsFailed: 2,
        errors: ['permission-denied on TS10002'],
      });

      const res = await TrackingAPI.pushAllDataToCloud();
      expect(res.cloudSynced).toBe(false);
      expect(res.shipmentsCount).toBe(1);
      expect(res.message).toContain('فشل');
      expect(TrackingAPI.getPendingCloudSyncCount()).toBe(1);
    });
  });
});

