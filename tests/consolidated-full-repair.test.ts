import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ServerDatabase } from '../server/db';
import { createApp, resetTrackingRateLimiter } from '../server';
import { DEFAULT_STAGE_CONFIG } from '../src/data/initialData';
import {
  buildUnifiedTimelineStages,
  computeConsolidatedSyncStatus,
  updateIndividualOrderStage,
  updateConsolidatedSelectionStage,
  revertConsolidatedSelectionStage,
  resolveEffectiveShipmentForCustomer,
} from '../src/utils/stageEngine';
import { DEFAULT_LOYALTY_SETTINGS, isDeliveryRewardAlreadyAwarded } from '../src/utils/loyaltyEngine';
import { deduplicateCustomerShipmentsByTracking } from '../src/services/customerShipmentsCache';
import { TrackingAPI } from '../src/services/api';
import { LocalStore } from '../src/services/storage';
import { FirebaseStore, getPublicTrackingCandidateIds } from '../src/services/firebase';
import { buildServerOrderScopedTrackToken, buildServerPublicTrackingDocId } from '../server/firestorePublic';
import type { Shipment, ShipmentCustomer, PointsLedgerEntry } from '../src/types';

function makeConsolidatedTestShipment(now = '2026-12-01T10:00:00.000Z'): Shipment {
  const initialStages = buildUnifiedTimelineStages(
    [],
    3,
    'current',
    undefined,
    now,
    'Shenzhen, China',
    'صنعاء، اليمن',
    false
  );

  const sub1: ShipmentCustomer = {
    id: 'cust-sub-1',
    orderId: 'ord-rep-2',
    name: 'سارة علي',
    phone: '771000002',
    customerOrderNumber: 'ORD-2002',
    currentStageNumber: 3,
    currentStage: DEFAULT_STAGE_CONFIG[2].stageName,
    status: 'current',
    isDelivered: false,
    itemsCount: 2,
    notes: 'ملاحظة أصلية للعميلة سارة',
    orderLocation: 'صنعاء، اليمن',
    updatedAt: now,
  };

  const sub2: ShipmentCustomer = {
    id: 'cust-sub-2',
    orderId: 'ord-rep-3',
    name: 'فاطمة صالح',
    phone: '771000003',
    customerOrderNumber: 'ORD-2003',
    currentStageNumber: 3,
    currentStage: DEFAULT_STAGE_CONFIG[2].stageName,
    status: 'current',
    isDelivered: false,
    itemsCount: 3,
    notes: 'ملاحظة أصلية للعميلة فاطمة',
    orderLocation: 'عدن، اليمن',
    updatedAt: now,
  };

  const sub3SamePhoneAsPrimary: ShipmentCustomer = {
    id: 'cust-sub-3-same',
    orderId: 'ord-rep-4',
    name: 'أميرة محمد (طلب ثاني)',
    phone: '771000001',
    customerOrderNumber: 'ORD-2004',
    currentStageNumber: 3,
    currentStage: DEFAULT_STAGE_CONFIG[2].stageName,
    status: 'current',
    isDelivered: false,
    itemsCount: 4,
    notes: 'طلب ثاني لنفس رقم العميل الرئيسي',
    orderLocation: 'صنعاء، اليمن',
    updatedAt: now,
  };

  return {
    id: 'ship-repair-001',
    trackingNumber: 'TS-REPAIR-9001',
    customerId: 'cust-primary-1',
    customerName: 'أميرة محمد',
    orderId: 'ord-rep-1',
    orderNumber: 'ORD-2001',
    customerOrderNumber: 'ORD-2001',
    phone: '771000001',
    piecesCount: 1,
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStageNumber: 3,
    currentStage: DEFAULT_STAGE_CONFIG[2].stageName,
    status: 'current',
    currentLocation: DEFAULT_STAGE_CONFIG[2].location,
    createdAt: now,
    updatedAt: now,
    estimatedDelivery: '2026-12-20T00:00:00.000Z',
    controlMode: 'automatic',
    version: 1,
    syncVersion: 1,
    stages: initialStages,
    additionalCustomers: [sub1, sub2, sub3SamePhoneAsPrimary],
  };
}

describe('TOP STORE Consolidated Shipments — Full Repair Verification Suite', () => {
  let backingStore: Map<string, string>;
  let tmpDir: string;
  let db: ServerDatabase;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  const origEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  async function rawApiFetch(route: string, init?: RequestInit) {
    const res = await originalFetch(`${baseUrl}${route}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, json };
  }

  beforeEach(async () => {
    resetTrackingRateLimiter();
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

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darp-full-repair-'));
    process.env.DARP_SESSION_SECRET = 'repair-test-secret-at-least-32-characters';
    process.env.ADMIN_EMAIL = 'repair-admin@darp.local';
    process.env.ADMIN_PASSWORD = 'RepairAdminPassword#2026';

    db = new ServerDatabase(path.join(tmpDir, 'store.json'));
    const app = createApp(db);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    const loginRes = await rawApiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'repair-admin@darp.local',
        password: 'RepairAdminPassword#2026',
      }),
    });
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.json.token;

    LocalStore.setAdminAuth({
      id: 'admin-repair-1',
      name: 'مدير الاختبار',
      email: 'repair-admin@darp.local',
      role: 'admin',
      token: adminToken,
    });
    localStorage.setItem('topstore_points_ledger_v1', '[]');
    LocalStore.saveLoyaltySettings({ ...DEFAULT_LOYALTY_SETTINGS, enabled: true });
    vi.spyOn(FirebaseStore, 'saveShipmentWithStatus').mockResolvedValue({
      synced: false,
      state: 'local_only',
    } as any);
    vi.spyOn(FirebaseStore, 'saveShipment').mockResolvedValue(undefined as any);
    vi.spyOn(FirebaseStore, 'getShipmentById').mockResolvedValue(null);
    vi.spyOn(FirebaseStore, 'publishPublicTrackingForShipment').mockResolvedValue(undefined as any);
    vi.spyOn(FirebaseStore, 'syncPublicPhoneIndexesForPhones').mockResolvedValue(undefined as any);
    vi.spyOn(FirebaseStore, 'savePointsLedgerEntry').mockResolvedValue(undefined as any);
    vi.spyOn(FirebaseStore, 'saveCustomer').mockResolvedValue(undefined as any);
    vi.spyOn(FirebaseStore, 'getCustomerById').mockResolvedValue(null);

    // Route relative /api/* fetches to local Express test server
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.startsWith('/')) {
        return originalFetch(`${baseUrl}${urlStr}`, init);
      }
      return originalFetch(input, init);
    }) as typeof fetch;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    process.env = { ...origEnv };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. Updating 1 sub-order OR primary-override preserves all siblings, preserves original customer notes, and cleanly clears override when returned to Master', () => {
    const base = makeConsolidatedTestShipment();

    // Update sub1 to Stage 6 with exceptional note
    const step1 = updateIndividualOrderStage(base, {
      mode: 'individual',
      targetCustomerId: 'cust-sub-1',
      targetStageNumber: 6,
      adminName: 'مدير العمليات',
      customNote: 'استلام خاص من مستودع صنعاء',
      silent: false,
    });
    expect(step1.hasChanged).toBe(true);
    const s1 = step1.updatedShipment;
    expect(s1.currentStageNumber).toBe(3); // Master untouched
    expect(s1.consolidatedSyncStatus).toBe('partial');

    const sub1After = s1.additionalCustomers!.find((c) => c.id === 'cust-sub-1')!;
    const sub2After = s1.additionalCustomers!.find((c) => c.id === 'cust-sub-2')!;
    expect(sub1After.currentStageNumber).toBe(6);
    expect(sub1After.isExceptionalOverride).toBe(true);
    expect(sub1After.exceptionalNote).toBe('استلام خاص من مستودع صنعاء');
    expect(sub1After.notes).toBe('ملاحظة أصلية للعميلة سارة'); // Original notes preserved!
    expect(sub2After.currentStageNumber).toBe(3);
    expect(sub2After.notes).toBe('ملاحظة أصلية للعميلة فاطمة');

    // Return sub1 back to Master Stage 3 without note -> override clears and status resyncs!
    const step2 = updateIndividualOrderStage(s1, {
      mode: 'individual',
      targetCustomerId: 'cust-sub-1',
      targetStageNumber: 3,
      targetStatus: 'current',
      markAsDelivered: false,
      adminName: 'مدير العمليات',
      silent: true,
    });
    const s2 = step2.updatedShipment;
    const sub1Cleared = s2.additionalCustomers!.find((c) => c.id === 'cust-sub-1')!;
    expect(sub1Cleared.isExceptionalOverride).toBe(false);
    expect(sub1Cleared.differsFromMasterStage).toBe(false);
    expect(s2.consolidatedSyncStatus).toBe('synced');
  });

  it('2. Updating subset and reverting subset calculates primaryOrderOverride, orders, and consolidatedSyncStatus accurately', () => {
    const base = makeConsolidatedTestShipment();

    // Update Primary + sub1 to Stage 5 delayed (leaves sub2 & sub3 at Stage 3)
    const selRes = updateConsolidatedSelectionStage(base, {
      targetCustomerIds: ['primary', 'cust-sub-1'],
      targetStageNumber: 5,
      targetStatus: 'delayed',
      adminName: 'مدير',
      customNotes: 'تأخير جمركي مؤقت للمجموعة',
      silent: true,
    });
    expect(selRes.hasChanged).toBe(true);
    const updated = selRes.updatedShipment;
    expect(updated.currentStageNumber).toBe(5);
    expect(updated.status).toBe('delayed');
    expect(updated.primaryOrderOverride).toBeUndefined();
    expect(updated.consolidatedSyncStatus).toBe('partial');

    const sub2 = updated.additionalCustomers!.find((c) => c.id === 'cust-sub-2')!;
    expect(sub2.currentStageNumber).toBe(3);
    expect(sub2.excludeFromAutoSync).toBe(true);

    // Update subset excluding primary: [sub1, sub2] to Stage 6 current
    const subOnlyRes = updateConsolidatedSelectionStage(base, {
      targetCustomerIds: ['cust-sub-1', 'cust-sub-2'],
      targetStageNumber: 6,
      targetStatus: 'current',
      adminName: 'مدير',
      silent: false,
    });
    expect(subOnlyRes.updatedShipment.currentStageNumber).toBe(3);
    expect(subOnlyRes.events).toHaveLength(2);
    expect(subOnlyRes.notifications).toHaveLength(2);
    expect(subOnlyRes.updatedShipment.consolidatedSyncStatus).toBe('partial');

    // Revert subset cleanly via Case B including primary
    const revRes = revertConsolidatedSelectionStage(subOnlyRes.updatedShipment, {
      targetCustomerIds: ['primary', 'cust-sub-1'],
      targetStageNumber: 2,
      adminName: 'مدير',
    });
    expect(revRes.hasChanged).toBe(true);
    expect(revRes.notifications).toEqual([]);
    expect(revRes.updatedShipment.currentStageNumber).toBe(2);
    expect(revRes.updatedShipment.primaryOrderOverride).toBeUndefined();
    expect(revRes.updatedShipment.consolidatedSyncStatus).toBe('partial');
  });

  it('3. computeConsolidatedSyncStatus & getConsolidatedMetrics detect status mismatches even when stageNumber matches Master', () => {
    const base = makeConsolidatedTestShipment();
    const withStatusDrift = updateIndividualOrderStage(base, {
      mode: 'individual',
      targetCustomerId: 'cust-sub-2',
      targetStageNumber: 3, // Same stage as master!
      targetStatus: 'delayed', // Status differs from Master ('current')!
      customNote: 'فحص جمركي إضافي',
      silent: true,
    }).updatedShipment;

    expect(withStatusDrift.consolidatedSyncStatus).toBe('partial');
    expect(
      computeConsolidatedSyncStatus(3, withStatusDrift.orders || [], 'current')
    ).toBe('partial');

    db.saveShipment(withStatusDrift);
    const metrics = db.getConsolidatedMetrics(withStatusDrift.id);
    expect(metrics).not.toBeNull();
    expect(metrics!.syncStatus).toBe('partial');
    expect(metrics!.outOfSyncOrderIds).toContain('ord-rep-3');
  });

  it('4. Strict Loyalty Rule: Stage 8 "current" awards 0 points; actual delivery awards EACH delivered order including 2 orders on SAME phone with 0 duplicates on retry and 0 for delayed subs', async () => {
    const base = makeConsolidatedTestShipment();

    // Case A: Advance to Stage 8 with status='current' (NOT completed) -> 0 points!
    const stage8NotDelivered = updateConsolidatedSelectionStage(base, {
      targetCustomerIds: ['primary', 'cust-sub-1', 'cust-sub-2', 'cust-sub-3-same'],
      targetStageNumber: 8,
      markAsDelivered: false,
      targetStatus: 'current',
      adminName: 'مدير',
      silent: true,
    }).updatedShipment;

    expect(stage8NotDelivered.currentStageNumber).toBe(8);
    expect(stage8NotDelivered.status).toBe('current');
    expect(stage8NotDelivered.deliveredAt).toBeUndefined();

    const noRewardRes = await TrackingAPI.awardDeliveryPointsIfEligible(stage8NotDelivered);
    expect(noRewardRes.awarded).toBe(false);
    expect(noRewardRes.pointsAwarded).toBe(0);
    expect(LocalStore.getPointsLedger()).toHaveLength(0);

    // Case B: Sub-2 is delayed/excluded while Master + Primary + Sub1 + Sub3 (same phone!) are actually delivered
    const withDelayedSub = updateIndividualOrderStage(stage8NotDelivered, {
      mode: 'individual',
      targetCustomerId: 'cust-sub-2',
      targetStageNumber: 6,
      targetStatus: 'delayed',
      markAsDelivered: false,
      silent: true,
    }).updatedShipment;

    const actuallyDelivered: Shipment = {
      ...withDelayedSub,
      status: 'completed',
      deliveredAt: new Date().toISOString(),
      additionalCustomers: (withDelayedSub.additionalCustomers || []).map((ac) =>
        ac.id === 'cust-sub-2'
          ? ac
          : {
              ...ac,
              currentStageNumber: 8,
              status: 'completed',
              isDelivered: true,
            }
      ),
    };

    const rewardRes = await TrackingAPI.awardDeliveryPointsIfEligible(actuallyDelivered);
    expect(rewardRes.awarded).toBe(true);
    // Primary (1 pc), Sub-1 (2 pcs), Sub-3 same phone (4 pcs) -> 3 separate ledger entries, 0 for delayed Sub-2!
    expect(rewardRes.entries).toHaveLength(3);
    expect(rewardRes.entries.some((e) => e.customerId === 'cust-sub-2')).toBe(false);

    const ledgerAfterFirst = LocalStore.getPointsLedger();
    expect(ledgerAfterFirst).toHaveLength(3);
    expect(
      isDeliveryRewardAlreadyAwarded(actuallyDelivered.id, '771000001', ledgerAfterFirst, 'ord-rep-1')
    ).toBe(true);
    expect(
      isDeliveryRewardAlreadyAwarded(actuallyDelivered.id, '771000001', ledgerAfterFirst, 'ord-rep-4')
    ).toBe(true);
    expect(
      isDeliveryRewardAlreadyAwarded(actuallyDelivered.id, '771000002', ledgerAfterFirst, 'ord-rep-2')
    ).toBe(true);
    expect(
      isDeliveryRewardAlreadyAwarded(actuallyDelivered.id, '771000003', ledgerAfterFirst, 'ord-rep-3')
    ).toBe(false);

    // Case C: Re-running awardDeliveryPointsIfEligible yields 0 duplicates
    const retryRes = await TrackingAPI.awardDeliveryPointsIfEligible(actuallyDelivered);
    expect(retryRes.awarded).toBe(false);
    expect(retryRes.pointsAwarded).toBe(0);
    expect(LocalStore.getPointsLedger()).toHaveLength(3);
  });

  it('5. Customer holding 2+ orders inside the SAME consolidated shipment sees ALL of their orders across DB, HTTP /api/track/by-phone, /api/track, deduplication, and TrackingAPI', async () => {
    const base = makeConsolidatedTestShipment();
    // Sub3 and Primary share phone 771000001 with distinct orderIds ord-rep-1 & ord-rep-4
    // Advance Sub3 to stage 6 independently so both orders have distinct live projections!
    const multiOrderShip = updateIndividualOrderStage(base, {
      mode: 'individual',
      targetCustomerId: 'cust-sub-3-same',
      targetStageNumber: 6,
      customNote: 'وصلت الدفعة الثانية أسرع',
      silent: true,
    }).updatedShipment;

    db.saveShipment(multiOrderShip);

    // 5a. ServerDatabase phone scope returns BOTH orders
    const dbPhoneRes = db.getCustomerScopedShipmentsByPhone('771000001');
    expect(dbPhoneRes.statusCode).toBe(200);
    expect(dbPhoneRes.shipments).toHaveLength(2);
    const returnedOrderIds = dbPhoneRes.shipments.map((s) => s.orderId).sort();
    expect(returnedOrderIds).toEqual(['ord-rep-1', 'ord-rep-4']);

    // Zero sibling leakage (sub1 / sub2 PII must NOT appear)
    const serialized = JSON.stringify(dbPhoneRes.shipments);
    expect(serialized).not.toContain('771000002');
    expect(serialized).not.toContain('سارة علي');
    expect(serialized).not.toContain('771000003');
    expect(serialized).not.toContain('فاطمة صالح');

    // 5b. HTTP POST /api/track/by-phone preserves both distinct orders in mergedMap
    const httpPhone = await rawApiFetch('/api/track/by-phone', {
      method: 'POST',
      body: JSON.stringify({ phone: '771000001', compact: true }),
    });
    expect(httpPhone.status).toBe(200);
    expect(httpPhone.json.shipments).toHaveLength(2);

    // 5c. HTTP POST /api/track with explicit orderId picks the exact order; cross-customer still 403
    const pickSecond = await rawApiFetch('/api/track', {
      method: 'POST',
      body: JSON.stringify({
        trackingNumber: base.trackingNumber,
        phone: '771000001',
        orderId: 'ord-rep-4',
      }),
    });
    expect(pickSecond.status).toBe(200);
    expect(pickSecond.json.shipment.currentStageNumber).toBe(6);
    expect(pickSecond.json.matchedCustomer.orderId).toBe('ord-rep-4');

    const crossCust = await rawApiFetch('/api/track', {
      method: 'POST',
      body: JSON.stringify({
        trackingNumber: base.trackingNumber,
        phone: '771000001',
        orderId: 'ord-rep-2',
      }),
    });
    expect(crossCust.status).toBe(403);

    // 5d. deduplicateCustomerShipmentsByTracking keeps both orders of same shipment ID while still deduplicating stale duplicate records
    const deduped = deduplicateCustomerShipmentsByTracking(dbPhoneRes.shipments, '771000001');
    expect(deduped).toHaveLength(2);
  });

  it('6. Server enforces 409 optimistic version conflict on PUT, bulk advance-master, and update-individual', async () => {
    const base = makeConsolidatedTestShipment();
    await rawApiFetch('/api/shipments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(base),
    });

    // Advance individually to bump version 1 -> 2
    const firstInd = await rawApiFetch(
      `/api/shipments/${encodeURIComponent(base.id)}/orders/ord-rep-2/update-individual`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          mode: 'individual',
          targetStageNumber: 5,
          expectedVersion: 1,
          silent: true,
        }),
      }
    );
    expect(firstInd.status).toBe(200);
    expect(firstInd.json.shipment.version).toBe(2);

    // Stale expectedVersion: 1 on update-individual -> 409 conflict
    const staleInd = await rawApiFetch(
      `/api/shipments/${encodeURIComponent(base.id)}/orders/ord-rep-3/update-individual`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          mode: 'individual',
          targetStageNumber: 5,
          expectedVersion: 1,
          silent: true,
        }),
      }
    );
    expect(staleInd.status).toBe(409);
    expect(staleInd.json.conflict).toBe(true);
    expect(staleInd.json.serverVersion).toBe(2);

    // Stale expectedVersion: 1 on advance-master -> 409 conflict
    const staleBulk = await rawApiFetch(
      `/api/shipments/${encodeURIComponent(base.id)}/advance-master`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          mode: 'bulk',
          targetStageNumber: 6,
          expectedVersion: 1,
        }),
      }
    );
    expect(staleBulk.status).toBe(409);
    expect(staleBulk.json.conflict).toBe(true);

    // Stale expectedVersion: 1 on PUT /api/shipments/:id -> 409 conflict
    const stalePut = await rawApiFetch(`/api/shipments/${encodeURIComponent(base.id)}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        notes: 'تحديث متعارض',
        expectedVersion: 1,
      }),
    });
    expect(stalePut.status).toBe(409);
    expect(stalePut.json.conflict).toBe(true);
  });

  it('7. TrackingAPI recovers from Vercel 404 cold-start on individual & bulk updates by rehydrating onto server and persisting audit logs', async () => {
    const base = makeConsolidatedTestShipment(new Date().toISOString());
    // Seed ONLY in LocalStore (simulate Vercel cold start where server memory/JSON lost shipment)
    LocalStore.saveShipments([base]);

    const coldRes = await TrackingAPI.updateIndividualConsolidatedOrder(base.id, 'ord-rep-2', {
      mode: 'individual',
      targetCustomerId: 'cust-sub-1',
      targetStageNumber: 5,
      adminName: 'مدير التعافي',
      customNote: 'تعافي تلقائي من Cold Start',
      silent: false,
    });

    expect(coldRes.success).toBe(true);
    expect(coldRes.shipment?.currentStageNumber).toBe(3); // Master stays at 3
    expect(
      coldRes.shipment?.additionalCustomers?.find((c) => c.id === 'cust-sub-1')?.currentStageNumber
    ).toBe(5);
    // Server now has the rehydrated & updated shipment!
    const onServer = db.getShipmentById(base.id);
    expect(onServer).toBeDefined();
    expect(onServer!.version).toBeGreaterThanOrEqual(2);

    // POST /api/audit-logs works and persists to ServerDatabase
    const auditPost = await rawApiFetch('/api/audit-logs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        action: 'CONSOLIDATED_SELECTION_STAGE_UPDATE',
        targetType: 'shipment',
        targetId: base.id,
        performedBy: 'مدير التعافي',
        details: 'اختبار حفظ سجل التدقيق',
      }),
    });
    expect(auditPost.status).toBe(201);
    const serverLogs = db.getAuditLogs();
    expect(serverLogs.some((l) => l.targetId === base.id && l.action === 'CONSOLIDATED_SELECTION_STAGE_UPDATE')).toBe(true);
  });

  it('8. Single-shipment regression check: single-customer update + delivery points remain completely intact', async () => {
    const now = new Date().toISOString();
    const singleShip: Shipment = {
      id: 'ship-single-reg-1',
      trackingNumber: 'TS-SINGLE-101',
      customerId: 'cust-single-1',
      customerName: 'عميل فردي',
      orderId: 'ord-single-1',
      orderNumber: 'S-101',
      phone: '779000111',
      piecesCount: 2,
      origin: 'Shenzhen, China',
      destination: 'صنعاء، اليمن',
      currentStageNumber: 4,
      currentStage: DEFAULT_STAGE_CONFIG[3].stageName,
      status: 'current',
      currentLocation: DEFAULT_STAGE_CONFIG[3].location,
      createdAt: now,
      updatedAt: now,
      estimatedDelivery: new Date(Date.now() + 10 * 86400000).toISOString(),
      controlMode: 'automatic',
      version: 1,
      syncVersion: 1,
      stages: buildUnifiedTimelineStages([], 4, 'current', undefined, now, 'Shenzhen, China', 'صنعاء، اليمن', false),
    };

    const createRes = await rawApiFetch('/api/shipments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(singleShip),
    });
    expect(createRes.status).toBe(201);
    LocalStore.saveShipments([createRes.json]);

    const deliveredSingle = await TrackingAPI.updateShipment(
      singleShip.id,
      {
        currentStageNumber: 8,
        currentStage: 'تم التسليم بنجاح',
        status: 'completed',
        deliveredAt: now,
      }
    );

    expect(deliveredSingle).not.toBeNull();
    expect(deliveredSingle!.status).toBe('completed');
    expect(LocalStore.getPointsLedger().some((e) => e.shipmentId === singleShip.id)).toBe(true);
  });

  it('9. Un-delivering stage 8 sub-customer resets status/deliveryDate cleanly and null primaryOrderOverride removes override', async () => {
    const freshNow = new Date().toISOString();
    const base = makeConsolidatedTestShipment(freshNow);
    const withOverride = updateIndividualOrderStage(base, {
      mode: 'individual',
      targetOrderId: 'ord-rep-1',
      targetCustomerId: 'primary',
      targetStageNumber: 7,
      customNote: 'استثناء مؤقت',
      silent: true,
    }).updatedShipment;

    // Deliver sub1 at stage 8
    const deliveredSub = updateIndividualOrderStage(withOverride, {
      mode: 'individual',
      targetOrderId: 'ord-rep-2',
      targetCustomerId: 'cust-sub-1',
      targetStageNumber: 8,
      markAsDelivered: true,
      silent: true,
    }).updatedShipment;

    db.saveShipment(deliveredSub);
    LocalStore.saveShipments([deliveredSub]);

    // Now un-deliver sub1 at stage 8 (still at stage 8, status 'current', isDelivered: false)
    // AND clear primaryOrderOverride with null
    const updatedSubs = (deliveredSub.additionalCustomers || []).map((c) =>
      c.id === 'cust-sub-1'
        ? {
            ...c,
            currentStageNumber: 8,
            isDelivered: false,
            status: 'current' as const,
            deliveryDate: undefined,
            isStageCustomized: true,
            excludeFromAutoSync: true,
            isExceptionalOverride: false,
          }
        : c
    );

    const saved = await TrackingAPI.updateShipment(deliveredSub.id, {
      additionalCustomers: updatedSubs,
      primaryOrderOverride: null as any,
    });

    const subAfter = saved.additionalCustomers?.find((c) => c.id === 'cust-sub-1');
    expect(subAfter?.isDelivered).toBe(false);
    expect(subAfter?.status).toBe('current');
    expect(subAfter?.deliveryDate).toBeUndefined();
    expect(subAfter?.isExceptionalOverride).toBe(false);
    expect(saved.primaryOrderOverride).toBeUndefined();

    const serverShip = db.getShipmentById(deliveredSub.id)!;
    expect(serverShip.primaryOrderOverride).toBeUndefined();
    const serverSub = serverShip.additionalCustomers?.find((c) => c.id === 'cust-sub-1');
    expect(serverSub?.isDelivered).toBe(false);
    expect(serverSub?.status).toBe('current');
    expect(serverSub?.deliveryDate).toBeUndefined();
  });

  it('10. updateIndividualOrderStage prioritizes exact targetOrderId and isolates same-phone orders', () => {
    const base = makeConsolidatedTestShipment();
    // Target Sub3 (shares phone 771000001 with Primary) by its orderId 'ord-rep-4'
    const resSub = updateIndividualOrderStage(base, {
      mode: 'individual',
      targetOrderId: 'ord-rep-4',
      targetCustomerId: 'cust-sub-3-same',
      targetStageNumber: 6,
      silent: true,
    });
    expect(resSub.hasChanged).toBe(true);
    expect(resSub.updatedShipment.currentStageNumber).toBe(3); // Primary master untouched
    expect(resSub.updatedShipment.primaryOrderOverride).toBeUndefined();
    expect(
      resSub.updatedShipment.additionalCustomers?.find((c) => c.id === 'cust-sub-3-same')?.currentStageNumber
    ).toBe(6);

    // Target Primary by 'ord-rep-1' without touching Sub3
    const resPrimary = updateIndividualOrderStage(resSub.updatedShipment, {
      mode: 'individual',
      targetOrderId: 'ord-rep-1',
      targetCustomerId: 'primary',
      targetStageNumber: 5,
      silent: true,
    });
    expect(resPrimary.hasChanged).toBe(true);
    expect(resPrimary.updatedShipment.primaryOrderOverride?.currentStageNumber).toBe(5);
    expect(
      resPrimary.updatedShipment.additionalCustomers?.find((c) => c.id === 'cust-sub-3-same')?.currentStageNumber
    ).toBe(6);
  });

  it('11. OrderId-scoped public tracking IDs prevent multi-order collision and getCustomers aggregates sub-customer totals', () => {
    const t1 = buildServerOrderScopedTrackToken('TS-REP-9001', 'ord-rep-1');
    const t2 = buildServerOrderScopedTrackToken('TS-REP-9001', 'ord-rep-4');
    expect(t1).not.toBeNull();
    expect(t2).not.toBeNull();
    expect(t1).not.toBe(t2);

    const ids1 = getPublicTrackingCandidateIds('TS-REP-9001', '771000001', false, 'ord-rep-1');
    const ids2 = getPublicTrackingCandidateIds('TS-REP-9001', '771000001', false, 'ord-rep-4');
    expect(ids1[0]).not.toBe(ids2[0]);
    expect(ids1[0]).toBe(buildServerPublicTrackingDocId(t1!, 'last7:1000001'));

    const ship = makeConsolidatedTestShipment();
    ship.totalAmount = 10000;
    ship.paidAmount = 4000;
    ship.remainingAmount = 6000;
    ship.additionalCustomers = (ship.additionalCustomers || []).map((c) =>
      c.id === 'cust-sub-1'
        ? { ...c, totalAmount: 8000, paidAmount: 5000, remainingAmount: 3000 }
        : c
    );
    db.saveShipment(ship);

    const subSearch = db.getCustomers('ORD-2002');
    const subCust = subSearch.find((c) => c.phone === '771000002');
    expect(subCust).toBeDefined();
    expect(subCust!.totalAmount).toBe(8000);
    expect(subCust!.totalPaid).toBe(5000);
    expect(subCust!.totalRemaining).toBe(3000);
  });

  it('12. createShipment populates consolidated orderId/exclusions and updateShipment awards loyalty when an individual sub-customer is delivered', async () => {
    const created = await TrackingAPI.createShipment({
      trackingNumber: 'TS-CREAT-555',
      customerId: 'cust-creat-1',
      customerName: 'عميل رئيسي جديد',
      phone: '775551111',
      origin: 'Shenzhen, China',
      destination: 'صنعاء، اليمن',
      currentStageNumber: 3,
      currentStage: DEFAULT_STAGE_CONFIG[2].stageName,
      status: 'current',
      currentLocation: DEFAULT_STAGE_CONFIG[2].location,
      estimatedDelivery: '2026-12-25T10:00:00.000Z',
      controlMode: 'automatic',
      additionalCustomers: [
        {
          id: 'sub-early-1',
          name: 'عميل فرعي مبكر',
          phone: '775552222',
          customerOrderNumber: 'ORD-555-2',
          itemsCount: 3,
          currentStageNumber: 6,
          status: 'current',
          isDelivered: false,
        },
      ],
    });

    expect(created.orderId).toBeTruthy();
    expect(created.orders).toHaveLength(2);
    expect(created.consolidatedSyncStatus).toBe('partial');
    const sub = created.additionalCustomers![0];
    expect(sub.orderId).toBeTruthy();
    expect(sub.isStageCustomized).toBe(true);
    expect(sub.excludeFromAutoSync).toBe(true);

    // Mark only the sub-customer delivered via updateShipment while master remains 'current' stage 3
    await TrackingAPI.updateShipment(created.id, {
      additionalCustomers: [
        {
          ...sub,
          currentStageNumber: 8,
          isDelivered: true,
          status: 'completed',
        },
      ],
    });

    const ledger = LocalStore.getPointsLedger();
    expect(ledger.some((e) => e.shipmentId === created.id && e.customerPhone.includes('775552222'))).toBe(true);
    expect(ledger.some((e) => e.shipmentId === created.id && e.customerPhone.includes('775551111'))).toBe(false);
  });
});
