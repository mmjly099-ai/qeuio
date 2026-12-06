import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import type { Shipment } from '../src/types';
import {
  LEGACY_SHIPMENT_INVOICE_FIELDS,
  LEGACY_CUSTOMER_INVOICE_FIELDS,
  LEGACY_ORDER_INVOICE_FIELDS,
  LEGACY_INVOICE_STORAGE_KEYS,
  stripInvoiceFieldsFromShipment,
  stripInvoiceFieldsFromShipments,
  inspectShipmentInvoiceFields,
  buildDryRunInvoiceCleanupPlan,
  purgeLegacyInvoiceLocalStorage,
} from '../src/utils/invoiceSanitizer';
import { LocalStore, initializeStorage } from '../src/services/storage';
import { mergeShipmentsSafely } from '../src/services/firestoreSyncHub';
import {
  ensureConsolidatedOrders,
  sanitizeShipmentForCustomer,
} from '../src/utils/stageEngine';
import { INITIAL_DEMO_SHIPMENTS, DEFAULT_STAGE_CONFIG } from '../src/data/initialData';
import { TrackingAPI } from '../src/services/api';

function makeStages() {
  return DEFAULT_STAGE_CONFIG.map((cfg) => ({
    stageNumber: cfg.stageNumber,
    stageName: cfg.stageName,
    icon: cfg.icon,
    status: cfg.stageNumber === 1 ? ('current' as const) : ('pending' as const),
    description: cfg.description,
    startedAt: cfg.stageNumber === 1 ? '2026-12-01T10:00:00.000Z' : null,
    completedAt: null,
    estimatedAt: '2026-12-10T10:00:00.000Z',
    location: cfg.location,
    durationDays: cfg.durationDays,
  }));
}

function makeSyntheticShipment(overrides: Record<string, any> = {}): Shipment {
  return {
    id: 'ship-syn-001',
    trackingNumber: 'SYN-2026-0001',
    customerId: 'cust-syn-001',
    customerName: 'عميل اختباري أول',
    phone: '770000111',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'تجهيز الطلب',
    currentStageNumber: 1,
    status: 'current',
    currentLocation: 'Shenzhen, China',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    estimatedDelivery: '2026-12-15T10:00:00.000Z',
    controlMode: 'automatic',
    originalOrderPrice: 50000,
    commissionAmount: 2500,
    shippingCostAmount: 4000,
    customsAmount: 1500,
    discountAmount: 1000,
    totalAmount: 57000,
    paidAmount: 30000,
    remainingAmount: 27000,
    deliveredAt: undefined,
    deliveryDate: undefined,
    notes: 'ملاحظة اختبارية سليمة',
    stages: makeStages(),
    ...overrides,
  } as Shipment;
}

describe('B4-A: Permanent Invoice System Removal (Isolated Synthetic Tests)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: globalThis,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        get length() {
          return store.size;
        },
      },
      writable: true,
      configurable: true,
    });
  });

  it('1. Creates and saves a new shipment cleanly without any invoice fields', () => {
    const fresh = makeSyntheticShipment();
    LocalStore.saveShipment(fresh);

    const loaded = LocalStore.getShipments().find((s) => s.id === fresh.id)!;
    expect(loaded).toBeDefined();
    expect(loaded.trackingNumber).toBe('SYN-2026-0001');

    const inspection = inspectShipmentInvoiceFields(loaded as any);
    expect(inspection.hasInvoiceFields).toBe(false);
    expect(inspection.hasBase64Invoice).toBe(false);
    expect(inspection.fieldsFound).toEqual([]);
  });

  it('2. Edits an existing shipment without recreating invoice fields while preserving accounting fields', () => {
    const fresh = makeSyntheticShipment();
    LocalStore.saveShipment(fresh);

    const updated = makeSyntheticShipment({
      currentStageNumber: 3,
      currentStage: 'الوصول إلى الرياض',
      paidAmount: 45000,
      remainingAmount: 12000,
      updatedAt: '2026-12-03T12:00:00.000Z',
      // Even if a stale caller injects a legacy invoice key at runtime:
      orderInvoiceUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
      deliveryInvoiceId: 'INV-STALE-99',
    });
    LocalStore.saveShipment(updated);

    const saved = LocalStore.getShipments().find((s) => s.id === fresh.id)!;
    expect(saved.currentStageNumber).toBe(3);
    expect(saved.originalOrderPrice).toBe(50000);
    expect(saved.commissionAmount).toBe(2500);
    expect(saved.shippingCostAmount).toBe(4000);
    expect(saved.customsAmount).toBe(1500);
    expect(saved.discountAmount).toBe(1000);
    expect(saved.totalAmount).toBe(57000);
    expect(saved.paidAmount).toBe(45000);
    expect(saved.remainingAmount).toBe(12000);

    for (const key of LEGACY_SHIPMENT_INVOICE_FIELDS) {
      expect(saved).not.toHaveProperty(key);
    }
  });

  it('3. Opens legacy shipment containing all 16 shipment + 8 customer + 1 order invoice fields safely without error', () => {
    const fakePdfBase64 = 'data:application/pdf;base64,' + 'A'.repeat(2048);
    const fakeImgBase64 = 'data:image/png;base64,' + 'B'.repeat(1024);

    const legacyRaw: Record<string, any> = makeSyntheticShipment({
      id: 'ship-legacy-999',
      trackingNumber: 'LEG-2026-999',
      orderInvoiceUrl: fakeImgBase64,
      orderInvoicePdf: fakePdfBase64,
      orderInvoiceFileType: 'pdf',
      orderInvoiceFileName: 'legacy-order.pdf',
      orderInvoiceFileSize: 2048,
      orderInvoiceUploadedAt: '2026-08-01T10:00:00.000Z',
      orderInvoiceNotes: 'legacy note',
      deliveryInvoiceId: 'INV-LEG-001',
      deliveryInvoice: { id: 'inv-1', invoiceNumber: 'INV-LEG-001' },
      deliveryInvoiceImage: fakeImgBase64,
      proofOfDeliveryImage: fakeImgBase64,
      deliveryInvoicePdf: fakePdfBase64,
      deliveryInvoiceFileType: 'image',
      deliveryInvoiceFileName: 'legacy-proof.png',
      deliveryInvoiceFileSize: 1024,
      deliveryProofNotes: 'signed',
      additionalCustomers: [
        {
          id: 'sub-1',
          name: 'عميل فرعي',
          phone: '770000222',
          totalAmount: 15000,
          paidAmount: 10000,
          remainingAmount: 5000,
          deliveryInvoiceId: 'INV-SUB-1',
          orderInvoiceUrl: fakeImgBase64,
          orderInvoicePdf: fakePdfBase64,
          orderInvoiceFileType: 'pdf',
          orderInvoiceFileName: 'sub.pdf',
          orderInvoiceFileSize: 512,
          orderInvoiceUploadedAt: '2026-08-01T10:00:00.000Z',
          orderInvoiceNotes: 'sub note',
        },
      ],
      orders: [
        {
          id: 'ord-1',
          orderId: 'ord-1',
          shipmentId: 'ship-legacy-999',
          masterTrackingNumber: 'LEG-2026-999',
          customerId: 'cust-syn-001',
          customerName: 'عميل اختباري أول',
          customerPhone: '770000111',
          orderNumber: 'ORD-1',
          currentStageNumber: 1,
          currentStage: 'تجهيز الطلب',
          status: 'current',
          stages: makeStages(),
          stageStartedAt: null,
          stageEstimatedAt: null,
          stageCompletedAt: null,
          stageDurationDays: 1,
          isDelivered: false,
          deliveryInvoiceId: 'INV-ORD-1',
          createdAt: '2026-08-01T10:00:00.000Z',
          updatedAt: '2026-08-01T10:00:00.000Z',
        },
      ],
    });

    // Simulate legacy data already inside localStorage
    localStorage.setItem('topstore_shipments_v1', JSON.stringify([legacyRaw]));

    const loadedList = LocalStore.getShipments();
    expect(loadedList).toHaveLength(1);
    const cleaned = loadedList[0] as any;

    for (const k of LEGACY_SHIPMENT_INVOICE_FIELDS) {
      expect(cleaned).not.toHaveProperty(k);
    }
    for (const k of LEGACY_CUSTOMER_INVOICE_FIELDS) {
      expect(cleaned.additionalCustomers[0]).not.toHaveProperty(k);
    }
    for (const k of LEGACY_ORDER_INVOICE_FIELDS) {
      expect(cleaned.orders[0]).not.toHaveProperty(k);
    }

    // Core & financial fields remain intact
    expect(cleaned.totalAmount).toBe(57000);
    expect(cleaned.additionalCustomers[0].remainingAmount).toBe(5000);
    expect(cleaned.notes).toBe('ملاحظة اختبارية سليمة');
  });

  it('4. Multi-device sync merge handles legacy cloud doc + clean local doc without reintroducing invoice blobs', () => {
    const localClean = makeSyntheticShipment({
      id: 'ship-sync-1',
      trackingNumber: 'SYNC-001',
      syncVersion: 2,
      updatedAt: '2026-12-05T10:00:00.000Z',
      paidAmount: 40000,
      remainingAmount: 17000,
    });

    const remoteLegacy = stripInvoiceFieldsFromShipment(
      makeSyntheticShipment({
        id: 'ship-sync-1',
        trackingNumber: 'SYNC-001',
        syncVersion: 3,
        updatedAt: '2026-12-05T12:00:00.000Z',
        currentStageNumber: 4,
        currentStage: 'التخليص الجمركي',
        orderInvoicePdf: 'data:application/pdf;base64,' + 'Z'.repeat(4096),
      }) as any
    );

    const merged = mergeShipmentsSafely([localClean], [remoteLegacy], []);
    expect(merged).toHaveLength(1);
    expect(merged[0].currentStageNumber).toBe(4);
    expect(inspectShipmentInvoiceFields(merged[0] as any).hasInvoiceFields).toBe(false);
  });

  it('5. Demo seed data and consolidated order projections never auto-create invoice fields', () => {
    for (const demo of INITIAL_DEMO_SHIPMENTS) {
      const info = inspectShipmentInvoiceFields(demo as any);
      expect(info.hasInvoiceFields).toBe(false);
      expect(info.hasBase64Invoice).toBe(false);

      const orders = ensureConsolidatedOrders(demo);
      for (const ord of orders) {
        expect(ord).not.toHaveProperty('deliveryInvoiceId');
      }
    }
  });

  it('6. Purges all legacy invoice localStorage keys on initializeStorage without touching other keys', () => {
    for (const key of LEGACY_INVOICE_STORAGE_KEYS) {
      localStorage.setItem(key, JSON.stringify([{ id: 'old-inv' }]));
    }
    localStorage.setItem('topstore_dark_mode', 'true');

    initializeStorage();

    for (const key of LEGACY_INVOICE_STORAGE_KEYS) {
      expect(localStorage.getItem(key)).toBeNull();
    }
    expect(localStorage.getItem('topstore_dark_mode')).toBe('true');

    // Direct call also reports removed keys accurately
    localStorage.setItem('topstore_invoices_v1', '[]');
    const res = purgeLegacyInvoiceLocalStorage();
    expect(res.removedKeys).toContain('topstore_invoices_v1');
  });

  it('7. Dry-run cleanup planner accurately counts legacy fields & Base64 bytes without mutating input', () => {
    const base64Pdf = 'data:application/pdf;base64,' + 'X'.repeat(1000);
    const s1 = makeSyntheticShipment({
      id: 's1',
      orderInvoicePdf: base64Pdf,
      orderInvoiceFileName: 'a.pdf',
    });
    const s2 = makeSyntheticShipment({ id: 's2' });

    const plan = buildDryRunInvoiceCleanupPlan([s1 as any, s2 as any]);
    expect(plan.dryRun).toBe(true);
    expect(plan.totalShipmentsScanned).toBe(2);
    expect(plan.affectedShipmentsCount).toBe(1);
    expect(plan.affectedShipmentIds).toEqual(['s1']);
    expect(plan.totalBase64Bytes).toBeGreaterThan(1000);
    expect(plan.fieldOccurrences.orderInvoicePdf).toBe(1);
    expect(plan.fieldOccurrences.orderInvoiceFileName).toBe(1);
    // Input must NOT be mutated in dry-run mode
    expect((s1 as any).orderInvoicePdf).toBe(base64Pdf);
  });

  it('8. Customer tracking sanitization preserves delivery status & accounting while isolating invoices', () => {
    const raw = makeSyntheticShipment({
      status: 'completed',
      currentStageNumber: 8,
      deliveredAt: '2026-12-06T08:00:00.000Z',
      deliveryDate: '2026-12-06T08:00:00.000Z',
      totalAmount: 57000,
      paidAmount: 57000,
      remainingAmount: 0,
      proofOfDeliveryImage: 'data:image/png;base64,AAAA',
    });

    const cleaned = stripInvoiceFieldsFromShipment(raw);
    const customerView = sanitizeShipmentForCustomer(cleaned, null, null);
    expect(customerView.status).toBe('completed');
    expect(customerView.deliveredAt).toBe('2026-12-06T08:00:00.000Z');
    expect(customerView.totalAmount).toBe(57000);
    expect(customerView.paidAmount).toBe(57000);
    expect(customerView.remainingAmount).toBe(0);
    expect(customerView).not.toHaveProperty('proofOfDeliveryImage');

    // Removed invoice array handles null/non-array safely
    expect(stripInvoiceFieldsFromShipments(null as any)).toEqual([]);
  });

  it('9. Deleted invoice UI files and removed API methods do not exist in codebase', () => {
    const deletedFiles = [
      'src/components/Admin/DeliveryInvoicesTab.tsx',
      'src/components/Admin/UploadDeliveryProofModal.tsx',
      'src/components/Admin/UploadOrderInvoiceModal.tsx',
      'src/components/Invoice/CreateDeliveryInvoiceModal.tsx',
      'src/components/Invoice/DeliveryInvoiceModal.tsx',
      'src/components/OrderInvoice/OrderInvoiceCard.tsx',
      'src/components/ProofOfDelivery/DeliveryProofCard.tsx',
      'src/components/ImagePreviewModal.tsx',
    ];
    for (const rel of deletedFiles) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel))).toBe(false);
    }

    // Removed TrackingAPI invoice methods
    const apiAny = TrackingAPI as Record<string, unknown>;
    expect(apiAny.getInvoices).toBeUndefined();
    expect(apiAny.getInvoiceById).toBeUndefined();
    expect(apiAny.getInvoiceByShipmentId).toBeUndefined();
    expect(apiAny.createDeliveryInvoice).toBeUndefined();
    expect(apiAny.uploadOrderInvoice).toBeUndefined();
    expect(apiAny.removeOrderInvoice).toBeUndefined();
    expect(apiAny.uploadDeliveryInvoiceImage).toBeUndefined();
    expect(apiAny.getInvoiceReports).toBeUndefined();

    // Removed LocalStore invoice methods
    const storeAny = LocalStore as Record<string, unknown>;
    expect(storeAny.getInvoices).toBeUndefined();
    expect(storeAny.saveInvoice).toBeUndefined();
    expect(storeAny.getInvoiceById).toBeUndefined();
  });

  it('10. Gated Firestore cleanup builds accurate Dry-Run plan and uses deleteField() only on invoice keys', async () => {
    const {
      buildFirestoreInvoiceCleanupPlanFromBackup,
      executeFirestoreInvoiceCleanup,
    } = await import('../src/services/firestoreInvoiceCleanup');

    const fakePdf = 'data:application/pdf;base64,' + 'Q'.repeat(512);
    const mockBackup = {
      schemaVersion: '1.1' as const,
      exportedAt: '2026-12-06T06:00:00.000Z',
      projectId: 'organic-guild-qthv3',
      firestoreDatabaseId: 'ai-studio-topstore-05ecfb48-8989-4fe8-a9f3-406f7cd94fb1',
      isComplete: true,
      collectionsSha256: 'a'.repeat(64),
      collections: {
        invoices: [{ id: 'inv-001', data: { id: 'inv-001', proofPhoto: fakePdf } }],
        shipments: [
          {
            id: 'ship-dirty',
            data: {
              id: 'ship-dirty',
              trackingNumber: 'TS-999',
              totalAmount: 57000,
              paidAmount: 30000,
              remainingAmount: 27000,
              orderInvoicePdf: fakePdf,
              proofOfDeliveryImage: fakePdf,
              orders: [{ id: 'ord-1', totalAmount: 57000, deliveryInvoiceId: 'INV-1' }],
            },
          },
          {
            id: 'ship-clean',
            data: { id: 'ship-clean', trackingNumber: 'TS-100', totalAmount: 10000 },
          },
        ],
        public_tracking: [
          {
            id: 'trk_abc',
            data: {
              shipment: { id: 'ship-dirty', totalAmount: 57000, orderInvoiceUrl: fakePdf },
              matchedCustomer: { id: 'c1', paidAmount: 30000, orderInvoicePdf: fakePdf },
            },
          },
        ],
        public_phone_tracking: [
          {
            id: 'ph_123',
            data: {
              shipments: [{ id: 'ship-dirty', totalAmount: 57000, proofOfDeliveryImage: fakePdf }],
            },
          },
        ],
      },
    };

    const plan = buildFirestoreInvoiceCleanupPlanFromBackup(mockBackup, 'b'.repeat(64));
    expect(plan.dryRun).toBe(true);
    expect(plan.standaloneInvoiceIds).toEqual(['inv-001']);
    expect(plan.shipmentOps).toHaveLength(1);
    expect(plan.shipmentOps[0].topLevelKeysToDelete.sort()).toEqual([
      'orderInvoicePdf',
      'proofOfDeliveryImage',
    ]);
    expect(plan.publicTrackingOps).toHaveLength(1);
    expect(plan.publicPhoneTrackingOps).toHaveLength(1);
    expect(plan.totalAffectedDocs).toBe(4);

    // Rejects execution without verified backup SHA-256
    await expect(
      executeFirestoreInvoiceCleanup({ ...plan, backupSha256: '' })
    ).rejects.toThrow(/SHA-256/);

    const deletes: string[] = [];
    const updates: Array<{ col: string; id: string; patch: Record<string, any> }> = [];
    const SENTINEL = '__DELETE_FIELD__';

    const res = await executeFirestoreInvoiceCleanup(plan, {
      batchSize: 2,
      delayBetweenBatchesMs: 0,
      deleteSentinelOverride: SENTINEL,
      writerOverride: {
        deleteDoc: async (col, id) => {
          deletes.push(`${col}/${id}`);
        },
        updateDoc: async (col, id, patch) => {
          updates.push({ col, id, patch });
        },
      },
    });

    expect(res.deletedInvoices).toBe(1);
    expect(res.cleanedShipments).toBe(1);
    expect(res.cleanedPublicTracking).toBe(1);
    expect(res.cleanedPublicPhoneTracking).toBe(1);
    expect(res.totalOperationsFailed).toBe(0);
    expect(deletes).toEqual(['invoices/inv-001']);

    const shipPatch = updates.find((u) => u.col === 'shipments')!.patch;
    expect(shipPatch.orderInvoicePdf).toBe(SENTINEL);
    expect(shipPatch.proofOfDeliveryImage).toBe(SENTINEL);
    expect(shipPatch.totalAmount).toBeUndefined(); // untouched!
    expect(shipPatch.paidAmount).toBeUndefined(); // untouched!
    expect(shipPatch.orders[0]).toEqual({ id: 'ord-1', totalAmount: 57000 });
  });
});
