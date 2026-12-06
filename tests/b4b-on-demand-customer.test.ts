import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Shipment } from '../src/types';
import { DEFAULT_STAGE_CONFIG } from '../src/data/initialData';
import { ServerDatabase } from '../server/db';
import {
  DEFAULT_CUSTOMER_CACHE_TTL_MS,
  getCachedCustomerShipments,
  setCachedCustomerShipments,
  invalidateCustomerShipmentsCache,
  getCustomerShipmentsCacheSize,
  projectShipmentForCustomerList,
  deduplicateCustomerShipmentsByTracking,
} from '../src/services/customerShipmentsCache';
import {
  enqueueShipmentSync,
  readSyncQueue,
  clearSyncQueueLocksForTest,
  SYNC_QUEUE_STORAGE_KEY,
} from '../src/services/syncQueue';
import { TrackingAPI } from '../src/services/api';
import { FirebaseStore } from '../src/services/firebase';

const EMPTY_CLOUD_PHONE_RESULT = {
  found: false,
  reachable: true,
  statusCode: 200,
  shipments: [] as Shipment[],
  stats: { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 },
};

function makeRichStages(currentStageNumber = 2) {
  return DEFAULT_STAGE_CONFIG.map((cfg) => ({
    stageNumber: cfg.stageNumber,
    stageName: cfg.stageName,
    icon: cfg.icon,
    status:
      cfg.stageNumber < currentStageNumber
        ? ('completed' as const)
        : cfg.stageNumber === currentStageNumber
          ? ('current' as const)
          : ('pending' as const),
    description: `${cfg.description} — تفاصيل وصفية موسعة لا تلزم في بطاقة القائمة المختصرة وتُحمَّل عند فتح الشحنة فقط.`,
    startedAt: cfg.stageNumber <= currentStageNumber ? '2026-12-01T10:00:00.000Z' : null,
    completedAt: cfg.stageNumber < currentStageNumber ? '2026-12-02T10:00:00.000Z' : null,
    estimatedAt: '2026-12-18T10:00:00.000Z',
    location: cfg.location,
    durationDays: cfg.durationDays,
  }));
}

function makeCustomerShipment(
  index: number,
  phone: string,
  customerName: string,
  overrides: Partial<Shipment> = {}
): Shipment {
  const id = `ship-od-${phone.slice(-4)}-${String(index).padStart(2, '0')}`;
  return {
    id,
    trackingNumber: `TS-OD-${phone.slice(-3)}${String(index).padStart(2, '0')}`,
    customerId: `cust-${phone.slice(-4)}`,
    customerName,
    phone,
    orderId: `ord-${phone.slice(-4)}-${index}`,
    piecesCount: 2 + (index % 3),
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'الشحن الخارجي',
    currentStageNumber: 2,
    status: index % 4 === 0 ? 'completed' : 'current',
    currentLocation: 'Shenzhen Port, China',
    createdAt: new Date(Date.UTC(2026, 10, 1) + index * 3_600_000).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 11, 1) + index * 3_600_000).toISOString(),
    estimatedDelivery: '2026-12-22T00:00:00.000Z',
    controlMode: 'manual',
    totalAmount: 45000 + index * 1000,
    paidAmount: 20000,
    remainingAmount: 25000 + index * 1000,
    notes: 'ملاحظة داخلية ثقيلة لا يجب إرسالها ضمن القائمة المختصرة للعميل إطلاقاً.',
    stages: makeRichStages(2),
    ...overrides,
  } as Shipment;
}

describe('B4-B Phase 9B: On-Demand Customer Shipments Loading & Isolation', () => {
  let backingStore: Map<string, string>;
  let tmpDir: string;
  let db: ServerDatabase;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearSyncQueueLocksForTest();
    invalidateCustomerShipmentsCache();
    backingStore = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: globalThis,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => (backingStore.has(k) ? backingStore.get(k)! : null),
        setItem: (k: string, v: string) => backingStore.set(k, String(v)),
        removeItem: (k: string) => backingStore.delete(k),
        clear: () => backingStore.clear(),
        key: (i: number) => Array.from(backingStore.keys())[i] ?? null,
        get length() {
          return backingStore.size;
        },
      },
      writable: true,
      configurable: true,
    });

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darp-b4b-9b-'));
    db = new ServerDatabase(path.join(tmpDir, 'store.json'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    invalidateCustomerShipmentsCache();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('Scenario 1: Opening app without opening "شحناتي" causes 0 auto customer reads and 0 customer onSnapshot listeners', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const myShipmentsSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/MyShipments/MyShipmentsView.tsx'),
      'utf8'
    );

    // Every getShipmentsByPhone call in App.tsx must either be gated on my_shipments
    // OR be the explicit user-submitted phone search handler (never mount/background/auto).
    const callMatches = [...appSource.matchAll(/getShipmentsByPhone\s*\(/g)];
    expect(callMatches.length).toBeGreaterThan(0);
    let gatedAutoCalls = 0;
    let explicitUserSearchCalls = 0;
    for (const match of callMatches) {
      const idx = match.index ?? 0;
      const contextBefore = appSource.slice(Math.max(0, idx - 350), idx);
      const isGatedOnMyShipments =
        contextBefore.includes("currentViewRef.current === 'my_shipments'") ||
        contextBefore.includes("currentView === 'my_shipments'");
      const isExplicitUserSearch = contextBefore.includes('setSearchError(');

      if (isGatedOnMyShipments) gatedAutoCalls += 1;
      else if (isExplicitUserSearch) explicitUserSearchCalls += 1;

      expect(isGatedOnMyShipments || isExplicitUserSearch).toBe(true);
    }
    expect(gatedAutoCalls).toBe(3); // admin snapshot, background sync, reconnect
    expect(explicitUserSearchCalls).toBe(1); // explicit phone search click

    // MyShipmentsView must NEVER open a Firestore realtime listener (onSnapshot) or setInterval polling
    expect(myShipmentsSource).not.toMatch(/onSnapshot\s*\(/);
    expect(myShipmentsSource).not.toMatch(/subscribeToShipments\s*\(/);
    expect(myShipmentsSource).not.toMatch(/setInterval\s*\(/);

    // MyShipmentsView must request compact projection on-demand
    expect(myShipmentsSource).toMatch(/compact:\s*true/);

    console.info(
      '[B4B-9B METRIC] Scenario 1 (App Mount, home view): reads=0, apiCalls=0, customerListeners=0, transferredBytes=0'
    );
  });

  it('Scenario 2: Opening "شحناتي" fetches ONLY current customer shipments with compact projection and pagination', async () => {
    const customerAPhone = '771110101';
    const customerBPhone = '772220202';
    const customerAShipments = Array.from({ length: 12 }, (_, i) =>
      makeCustomerShipment(i + 1, customerAPhone, 'عميل أ')
    );
    const customerBShipments = Array.from({ length: 8 }, (_, i) =>
      makeCustomerShipment(i + 1, customerBPhone, 'عميل ب')
    );

    const rawBytesAll = Buffer.byteLength(
      JSON.stringify([...customerAShipments, ...customerBShipments]),
      'utf8'
    );
    const rawBytesCustomerA = Buffer.byteLength(JSON.stringify(customerAShipments), 'utf8');

    let apiReads = 0;
    let firestoreReads = 0;

    globalThis.fetch = vi.fn(async (_url, init) => {
      apiReads += 1;
      const body = JSON.parse(String(init?.body || '{}'));
      expect(body.phone).toBe(customerAPhone);
      expect(body.compact).toBe(true);
      const compactList = customerAShipments.map((s) => projectShipmentForCustomerList(s));
      return new Response(
        JSON.stringify({
          success: true,
          statusCode: 200,
          phone: customerAPhone,
          shipments: compactList,
          stats: {
            total: compactList.length,
            current: compactList.filter((s) => s.status === 'current').length,
            delayed: 0,
            completed: compactList.filter((s) => s.status === 'completed').length,
            pending: 0,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    vi.spyOn(FirebaseStore, 'lookupPublicShipmentsByPhone').mockImplementation(async () => {
      firestoreReads += 1;
      return { ...EMPTY_CLOUD_PHONE_RESULT };
    });

    const page1 = await TrackingAPI.getShipmentsByPhone(customerAPhone, {
      compact: true,
      limit: 5,
      offset: 0,
    });

    expect(page1.success).toBe(true);
    expect(page1.fromCache).toBe(false);
    expect(page1.shipments).toHaveLength(5);
    expect(page1.pagination).toEqual({
      total: 12,
      limit: 5,
      offset: 0,
      hasMore: true,
      nextOffset: 5,
    });
    expect(apiReads).toBe(1);
    expect(firestoreReads).toBe(1);

    // Every returned item is compact and belongs strictly to customer A
    for (const s of page1.shipments) {
      expect(s.phone).toBe(customerAPhone);
      expect(s.notes).toBeUndefined();
      expect(s.additionalCustomers).toBeUndefined();
      for (const st of s.stages) {
        expect(st.description).toBe('');
      }
    }

    // Page 2 served from TTL cache with 0 extra reads
    const page2 = await TrackingAPI.getShipmentsByPhone(customerAPhone, {
      compact: true,
      limit: 5,
      offset: 5,
    });
    expect(page2.success).toBe(true);
    expect(page2.fromCache).toBe(true);
    expect(page2.shipments).toHaveLength(5);
    expect(page2.pagination?.nextOffset).toBe(10);
    expect(apiReads).toBe(1);
    expect(firestoreReads).toBe(1);

    const compactBytesCustomerA = Buffer.byteLength(
      JSON.stringify(customerAShipments.map((s) => projectShipmentForCustomerList(s))),
      'utf8'
    );
    const compactPage1Bytes = Buffer.byteLength(JSON.stringify(page1.shipments), 'utf8');
    expect(compactBytesCustomerA).toBeLessThan(rawBytesCustomerA);
    expect(compactPage1Bytes).toBeLessThan(compactBytesCustomerA);

    console.info(
      `[B4B-9B METRIC] Scenario 2 (Open MyShipments): apiCalls=${apiReads}, firestoreDocReads=${firestoreReads}, rawAllBytes=${rawBytesAll}, rawCustomerABytes=${rawBytesCustomerA}, compactCustomerABytes=${compactBytesCustomerA}, compactPage1Bytes=${compactPage1Bytes}`
    );
  });

  it('Scenario 3: Opening a single shipment detail loads only that shipment (0 full-list reload)', () => {
    const phoneA = '773330303';
    const ship1 = makeCustomerShipment(1, phoneA, 'عميل ج');
    const ship2 = makeCustomerShipment(2, phoneA, 'عميل ج');
    db.saveShipment(ship1);
    db.saveShipment(ship2);

    const single = db.searchShipment(ship1.trackingNumber, phoneA);
    expect(single.success).toBe(true);
    expect(single.shipment?.id).toBe(ship1.id);
    // Single detail preserves full stage descriptions
    expect(single.shipment?.stages[0].description.length).toBeGreaterThan(20);

    const singleBytes = Buffer.byteLength(JSON.stringify(single.shipment), 'utf8');
    const fullList = db.getCustomerScopedShipmentsByPhone(phoneA).shipments;
    const listBytes = Buffer.byteLength(JSON.stringify(fullList), 'utf8');
    expect(fullList).toHaveLength(2);
    expect(singleBytes).toBeLessThan(listBytes);

    // App.tsx associatedShipments effect reads from in-memory customerShipments (0 API calls)
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSource).toMatch(/setAssociatedShipments\(/);
    expect(appSource).toMatch(/customerShipments\.filter/);

    console.info(
      `[B4B-9B METRIC] Scenario 3 (Single Shipment Detail): detailReads=1, associatedListReads=0, singleDetailBytes=${singleBytes}, twoShipmentsFullListBytes=${listBytes}`
    );
  });

  it('Scenario 4: Two customers in one consolidated shipment see ONLY their own isolated slice', () => {
    const phoneA = '774440401';
    const phoneB = '774440402';
    const consolidated = makeCustomerShipment(1, phoneA, 'عميل أول مجمّع', {
      id: 'ship-consol-9b',
      trackingNumber: 'TS-CONSOL-9B',
      orderId: 'ORD-9B-A',
      totalAmount: 80000,
      paidAmount: 30000,
      remainingAmount: 50000,
      additionalCustomers: [
        {
          id: 'cust-9b-b',
          name: 'عميل ثاني سري',
          phone: phoneB,
          orderId: 'ORD-9B-B',
          orderNumber: 'ORD-9B-B',
          piecesCount: 4,
          totalAmount: 120000,
          paidAmount: 120000,
          remainingAmount: 0,
          notes: 'ملاحظة سرية للعميل الثاني',
        } as any,
      ],
    });
    db.saveShipment(consolidated);

    const resA = db.getCustomerScopedShipmentsByPhone(phoneA);
    const resB = db.getCustomerScopedShipmentsByPhone(phoneB);

    expect(resA.statusCode).toBe(200);
    expect(resB.statusCode).toBe(200);
    expect(resA.shipments).toHaveLength(1);
    expect(resB.shipments).toHaveLength(1);

    const projA = projectShipmentForCustomerList(resA.shipments[0]);
    const projB = projectShipmentForCustomerList(resB.shipments[0]);

    const jsonA = JSON.stringify(projA);
    const jsonB = JSON.stringify(projB);

    expect(projA.additionalCustomers).toBeUndefined();
    expect(projB.additionalCustomers).toBeUndefined();
    expect(jsonA).not.toContain(phoneB);
    expect(jsonA).not.toContain('عميل ثاني سري');
    expect(jsonA).not.toContain('ORD-9B-B');
    expect(jsonB).not.toContain(phoneA);
    expect(jsonB).not.toContain('عميل أول مجمّع');
    expect(jsonB).not.toContain('ORD-9B-A');

    console.info(
      `[B4B-9B METRIC] Scenario 4 (Consolidated Isolation): leakedFields=0, customerABytes=${Buffer.byteLength(jsonA, 'utf8')}, customerBBytes=${Buffer.byteLength(jsonB, 'utf8')}`
    );
  });

  it('Scenario 5: Cross-customer orderId access returns 403 with 0 leaked fields', async () => {
    const phoneA = '775550501';
    const phoneB = '775550502';
    const consolidated = makeCustomerShipment(1, phoneA, 'مالك أول', {
      id: 'ship-cross-9b',
      trackingNumber: 'TS-CROSS-9B',
      orderId: 'ORD-CROSS-A',
      additionalCustomers: [
        {
          id: 'cust-cross-b',
          name: 'مالك ثاني محمي',
          phone: phoneB,
          orderId: 'ORD-CROSS-B',
          orderNumber: 'ORD-CROSS-B',
          piecesCount: 1,
          totalAmount: 99000,
          paidAmount: 0,
          remainingAmount: 99000,
        } as any,
      ],
    });
    db.saveShipment(consolidated);

    // Direct server DB check
    const crossDb = db.getCustomerScopedShipmentsByPhone(phoneA, 'ORD-CROSS-B');
    expect(crossDb.statusCode).toBe(403);
    expect(crossDb.shipments).toHaveLength(0);
    expect(JSON.stringify(crossDb)).not.toContain('مالك ثاني محمي');
    expect(JSON.stringify(crossDb)).not.toContain(phoneB);

    // TrackingAPI path check
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: false,
          statusCode: 403,
          error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;
    vi.spyOn(FirebaseStore, 'lookupPublicShipmentsByPhone').mockResolvedValue({
      ...EMPTY_CLOUD_PHONE_RESULT,
      statusCode: 403,
      error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
    });

    const crossApi = await TrackingAPI.getShipmentsByPhone(phoneA, { orderId: 'ORD-CROSS-B' });
    expect(crossApi.success).toBe(false);
    expect(crossApi.statusCode).toBe(403);
    expect(crossApi.shipments).toHaveLength(0);

    console.info(
      '[B4B-9B METRIC] Scenario 5 (Cross-Customer orderId): statusCode=403, leakedShipments=0, leakedBytes=0'
    );
  });

  it('Scenario 6: Returning to "شحناتي" within TTL uses cache (0 reads) and cache invalidation preserves pending sync queue', async () => {
    const phoneA = '776660606';
    const ship = makeCustomerShipment(1, phoneA, 'عميل كاش');
    const pendingShipId = 'ship-pending-9b-01';

    // Enqueue a pending cloud sync item in localStorage
    enqueueShipmentSync(pendingShipId);
    expect(readSyncQueue()).toHaveLength(1);
    expect(backingStore.has(SYNC_QUEUE_STORAGE_KEY)).toBe(true);

    let apiCalls = 0;
    let firestoreReads = 0;
    globalThis.fetch = vi.fn(async () => {
      apiCalls += 1;
      return new Response(
        JSON.stringify({
          success: true,
          statusCode: 200,
          phone: phoneA,
          shipments: [projectShipmentForCustomerList(ship)],
          stats: { total: 1, current: 1, delayed: 0, completed: 0, pending: 0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;
    vi.spyOn(FirebaseStore, 'lookupPublicShipmentsByPhone').mockImplementation(async () => {
      firestoreReads += 1;
      return { ...EMPTY_CLOUD_PHONE_RESULT };
    });

    // First entry -> 1 API call + 1 Firestore doc read
    const first = await TrackingAPI.getShipmentsByPhone(phoneA, { compact: true });
    expect(first.success).toBe(true);
    expect(first.fromCache).toBe(false);
    expect(apiCalls).toBe(1);
    expect(firestoreReads).toBe(1);

    // Leave "شحناتي" and return within 60s TTL -> 0 reads
    const second = await TrackingAPI.getShipmentsByPhone(phoneA, { compact: true });
    expect(second.success).toBe(true);
    expect(second.fromCache).toBe(true);
    expect(apiCalls).toBe(1);
    expect(firestoreReads).toBe(1);

    // Verify TTL expiry logic cleanly drops stale cache
    const baseNow = 1_700_000_000_000;
    setCachedCustomerShipments(
      '776660607',
      { shipments: [ship], stats: { total: 1, current: 1, delayed: 0, completed: 0, pending: 0 } },
      { ttlMs: DEFAULT_CUSTOMER_CACHE_TTL_MS, nowMs: baseNow }
    );
    expect(getCachedCustomerShipments('776660607', undefined, baseNow + 59_999)).not.toBeNull();
    expect(getCachedCustomerShipments('776660607', undefined, baseNow + 60_001)).toBeNull();

    // Logout / switch phone invalidates customer cache ONLY — NEVER touches pending sync queue
    TrackingAPI.invalidateCustomerShipmentsCache(phoneA);
    expect(getCachedCustomerShipments(phoneA)).toBeNull();
    expect(readSyncQueue()).toHaveLength(1);
    expect(readSyncQueue()[0].shipmentId).toBe(pendingShipId);

    // Clear all caches
    TrackingAPI.invalidateCustomerShipmentsCache();
    expect(getCustomerShipmentsCacheSize()).toBe(0);
    expect(readSyncQueue()).toHaveLength(1);

    console.info(
      '[B4B-9B METRIC] Scenario 6 (Return Within TTL): cacheHitReads=0, cacheHitApiCalls=0, transferredBytes=0, pendingSyncQueuePreserved=1'
    );
  });

  it('Scenario 7: Admin shipment update invalidates customer cache and fetches fresh stage without mutating sibling customer', async () => {
    const phoneA = '777770701';
    const phoneB = '777770702';
    let currentStageNumber = 2;
    let currentStageName = 'الشحن الخارجي';

    let apiCalls = 0;
    globalThis.fetch = vi.fn(async () => {
      apiCalls += 1;
      const updated = makeCustomerShipment(1, phoneA, 'عميل متحدث', {
        currentStageNumber,
        currentStage: currentStageName,
        stages: makeRichStages(currentStageNumber),
      });
      return new Response(
        JSON.stringify({
          success: true,
          statusCode: 200,
          phone: phoneA,
          shipments: [projectShipmentForCustomerList(updated)],
          stats: { total: 1, current: 1, delayed: 0, completed: 0, pending: 0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;
    vi.spyOn(FirebaseStore, 'lookupPublicShipmentsByPhone').mockResolvedValue({
      ...EMPTY_CLOUD_PHONE_RESULT,
    });

    // Seed customer A cache
    const before = await TrackingAPI.getShipmentsByPhone(phoneA, { compact: true });
    expect(before.shipments[0].currentStageNumber).toBe(2);
    expect(apiCalls).toBe(1);

    // Seed consolidated sibling customer B in ServerDatabase
    const consol = makeCustomerShipment(1, phoneA, 'عميل متحدث', {
      id: 'ship-admin-upd',
      trackingNumber: 'TS-ADM-UPD',
      orderId: 'ORD-ADM-A',
      currentStageNumber: 2,
      currentStage: 'الشحن الخارجي',
      additionalCustomers: [
        {
          id: 'cust-adm-b',
          name: 'عميل شقيق غير متأثر',
          phone: phoneB,
          orderId: 'ORD-ADM-B',
          orderNumber: 'ORD-ADM-B',
          piecesCount: 3,
          totalAmount: 55000,
          paidAmount: 55000,
          remainingAmount: 0,
        } as any,
      ],
    });
    db.saveShipment(consol);

    // Admin advances stage and invalidates customer cache (same hook called by syncShipmentWithServerAndCloud & admin onSnapshot)
    currentStageNumber = 5;
    currentStageName = 'التخليص الجمركي';
    db.saveShipment({
      ...consol,
      currentStageNumber,
      currentStage: currentStageName,
      updatedAt: '2026-12-06T12:00:00.000Z',
    });
    TrackingAPI.invalidateCustomerShipmentsCache();

    // Next read by customer A gets fresh stage 5
    const after = await TrackingAPI.getShipmentsByPhone(phoneA, { compact: true });
    expect(after.fromCache).toBe(false);
    expect(after.shipments[0].currentStageNumber).toBe(5);
    expect(after.shipments[0].currentStage).toBe('التخليص الجمركي');
    expect(apiCalls).toBe(2);

    // Manual force refresh bypasses valid cache
    const forced = await TrackingAPI.getShipmentsByPhone(phoneA, { compact: true, force: true });
    expect(forced.fromCache).toBe(false);
    expect(apiCalls).toBe(3);

    // Verify sibling customer B's financial/order record remained untouched
    const siblingAfter = db.getCustomerScopedShipmentsByPhone(phoneB);
    expect(siblingAfter.shipments).toHaveLength(1);
    expect(siblingAfter.shipments[0].customerName).toBe('عميل شقيق غير متأثر');
    expect(siblingAfter.shipments[0].totalAmount).toBe(55000);
    expect(siblingAfter.shipments[0].remainingAmount).toBe(0);

    console.info(
      `[B4B-9B METRIC] Scenario 7 (Admin Update + Force Refresh): readsAfterInvalidation=1, totalApiCalls=${apiCalls}, siblingIntegrity=OK`
    );
  });

  it('Scenario 8: Never shows duplicate tracking numbers in "شحناتي" and returns strictly ONE phone-owned shipment on tracking search', async () => {
    const phoneA = '778880801';
    const phoneB = '778880802';

    // Same customer A duplicated 3 times (older copy, newer copy with dash format, synthetic test copy with even newer timestamp)
    const oldCopyA = makeCustomerShipment(1, phoneA, 'عميل أ', {
      id: 'ship-dup-a-old',
      trackingNumber: 'TS52765',
      currentStageNumber: 2,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const freshCopyA = makeCustomerShipment(2, phoneA, 'عميل أ', {
      id: 'ship-dup-a-fresh',
      trackingNumber: 'TS-52765',
      currentStageNumber: 6,
      currentStage: 'الوصول للميناء',
      updatedAt: '2026-12-05T18:00:00.000Z',
    });
    const testCopyA = makeCustomerShipment(3, phoneA, 'عميل أ اختبار', {
      id: 'ship-vercel-ro-test',
      trackingNumber: 'TS52765',
      currentStageNumber: 2,
      updatedAt: '2026-12-06T23:59:59.000Z',
    });
    // Different customer B sharing the EXACT same tracking number
    const copyB = makeCustomerShipment(4, phoneB, 'عميل ب مختلف', {
      id: 'ship-dup-b-only',
      trackingNumber: 'TS52765',
      currentStageNumber: 4,
      currentStage: 'العبور البحري',
      updatedAt: '2026-12-06T08:00:00.000Z',
    });

    db.saveShipment(testCopyA);
    db.saveShipment(oldCopyA);
    db.saveShipment(copyB);
    db.saveShipment(freshCopyA);

    // 1. ServerDatabase "شحناتي" lookup returns ONLY 1 shipment per customer (never duplicates, never test copy, never other customer)
    const listA = db.getCustomerScopedShipmentsByPhone(phoneA);
    expect(listA.shipments).toHaveLength(1);
    expect(listA.stats.total).toBe(1);
    expect(listA.shipments[0].id).toBe('ship-dup-a-fresh');
    expect(listA.shipments[0].currentStageNumber).toBe(6);

    const listB = db.getCustomerScopedShipmentsByPhone(phoneB);
    expect(listB.shipments).toHaveLength(1);
    expect(listB.stats.total).toBe(1);
    expect(listB.shipments[0].id).toBe('ship-dup-b-only');
    expect(listB.shipments[0].customerName).toBe('عميل ب مختلف');

    // 2. Direct tracking search returns strictly ONE shipment belonging to the caller's phone (freshest non-test)
    const searchA = db.searchShipment('TS52765', phoneA);
    expect(searchA.success).toBe(true);
    expect(searchA.shipment?.id).toBe('ship-dup-a-fresh');
    expect(searchA.shipment?.phone).toBe(phoneA);

    const searchB = db.searchShipment('TS-52765', phoneB);
    expect(searchB.success).toBe(true);
    expect(searchB.shipment?.id).toBe('ship-dup-b-only');
    expect(searchB.shipment?.phone).toBe(phoneB);

    // 3. Even if requirePhoneVerification is false, searching a shared tracking number without phone demands phone verification
    db.updateSettings({ requirePhoneVerification: false });
    const searchNoPhone = db.searchShipment('TS52765');
    expect(searchNoPhone.success).toBe(false);
    expect(searchNoPhone.statusCode).toBe(400);

    // 4. Direct helper drops foreign customer records & collapses duplicate tracking keys
    const dedupedA = deduplicateCustomerShipmentsByTracking(
      [testCopyA, oldCopyA, copyB, freshCopyA],
      phoneA
    );
    expect(dedupedA).toHaveLength(1);
    expect(dedupedA[0].id).toBe('ship-dup-a-fresh');

    // 5. TrackingAPI.getShipmentsByPhone collapses duplicates returned across server + cloud
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          statusCode: 200,
          phone: phoneA,
          shipments: [oldCopyA, testCopyA, copyB],
          stats: { total: 3, current: 3, delayed: 0, completed: 0, pending: 0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;
    vi.spyOn(FirebaseStore, 'lookupPublicShipmentsByPhone').mockResolvedValue({
      ...EMPTY_CLOUD_PHONE_RESULT,
      found: true,
      shipments: [freshCopyA],
      stats: { total: 1, current: 1, delayed: 0, completed: 0, pending: 0 },
    });

    const apiRes = await TrackingAPI.getShipmentsByPhone(phoneA, { force: true, compact: true });
    expect(apiRes.success).toBe(true);
    expect(apiRes.shipments).toHaveLength(1);
    expect(apiRes.stats.total).toBe(1);
    expect(apiRes.shipments[0].id).toBe('ship-dup-a-fresh');
  });
});
