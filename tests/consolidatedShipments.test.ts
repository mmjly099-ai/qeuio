import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ServerDatabase } from '../server/db';
import { createApp } from '../server';
import { DEFAULT_STAGE_CONFIG } from '../src/data/initialData';
import { buildUnifiedTimelineStages } from '../src/utils/stageEngine';
import { Shipment, ShipmentCustomer, ShipmentNotification } from '../src/types';

interface TestCustomerSpec {
  id: string;
  orderId: string;
  name: string;
  phone: string;
  orderNumber: string;
  isPrimary?: boolean;
}

describe('Consolidated Shipments Architecture — End-to-End 9 Mandatory Checks', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: ServerDatabase;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;

  const masterTracking = 'TS-CONSOL-1001';
  const masterShipmentId = 'ship-consol-1001';

  const customers10: TestCustomerSpec[] = [
    { id: 'cust-01', orderId: 'ord-consol-501', name: 'أحمد العلي', phone: '771110001', orderNumber: '501', isPrimary: true },
    { id: 'cust-02', orderId: 'ord-consol-502', name: 'محمد صالح', phone: '771110002', orderNumber: '502' },
    { id: 'cust-03', orderId: 'ord-consol-503', name: 'علي الحداد', phone: '771110003', orderNumber: '503' },
    { id: 'cust-04', orderId: 'ord-consol-504', name: 'خالد المنصور', phone: '771110004', orderNumber: '504' },
    { id: 'cust-05', orderId: 'ord-consol-505', name: 'فاطمة حسن', phone: '771110005', orderNumber: '505' },
    { id: 'cust-06', orderId: 'ord-consol-506', name: 'سارة القحطاني', phone: '771110006', orderNumber: '506' },
    { id: 'cust-07', orderId: 'ord-consol-507', name: 'ياسر الحميري', phone: '771110007', orderNumber: '507' },
    { id: 'cust-08', orderId: 'ord-consol-508', name: 'نورا السقاف', phone: '771110008', orderNumber: '508' },
    { id: 'cust-09', orderId: 'ord-consol-509', name: 'عمر باوزير', phone: '771110009', orderNumber: '509' },
    { id: 'cust-10', orderId: 'ord-consol-510', name: 'ريم الشميري', phone: '771110010', orderNumber: '510' },
  ];

  async function apiFetch(route: string, init?: RequestInit) {
    const res = await fetch(`${baseUrl}${route}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, json };
  }

  const origEnv = { ...process.env };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darp-consol-test-'));
    dbPath = path.join(tmpDir, 'db.json');
    process.env.DARP_SESSION_SECRET = 'consol-test-secret-at-least-32-chars-long';
    process.env.ADMIN_EMAIL = 'test-consol-admin@darp.local';
    process.env.ADMIN_PASSWORD = 'TestConsolAdminPassword#2026';
    db = new ServerDatabase(dbPath);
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

    // Authenticate admin to obtain HMAC Bearer token
    const loginRes = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'test-consol-admin@darp.local',
        password: 'TestConsolAdminPassword#2026',
      }),
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.json?.token).toBeTruthy();
    adminToken = loginRes.json.token;
  });

  afterAll(async () => {
    process.env = { ...origEnv };
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. Creates a consolidated shipment with 10 customers linked to 10 independent ShipmentOrders', async () => {
    const now = new Date().toISOString();
    const initialStages = buildUnifiedTimelineStages([], 2, 'current', db.getSettings(), now, 'Shenzhen, China', 'صنعاء، اليمن', false);

    const primarySpec = customers10[0];
    const additionalCustomers: ShipmentCustomer[] = customers10.slice(1).map((c) => ({
      id: c.id,
      orderId: c.orderId,
      name: c.name,
      phone: c.phone,
      customerOrderNumber: c.orderNumber,
      currentStageNumber: 2,
      currentStage: DEFAULT_STAGE_CONFIG[1].stageName,
      status: 'current',
      isDelivered: false,
      orderLocation: 'صنعاء، اليمن',
      shipmentSource: 'SHEIN',
      updatedAt: now,
    }));

    const shipmentPayload: Shipment = {
      id: masterShipmentId,
      trackingNumber: masterTracking,
      customerId: primarySpec.id,
      customerName: primarySpec.name,
      orderId: primarySpec.orderId,
      orderNumber: primarySpec.orderNumber,
      customerOrderNumber: primarySpec.orderNumber,
      phone: primarySpec.phone,
      piecesCount: 10,
      additionalCustomers,
      origin: 'Shenzhen, China',
      destination: 'صنعاء، اليمن',
      currentStageNumber: 2,
      currentStage: DEFAULT_STAGE_CONFIG[1].stageName,
      status: 'current',
      currentLocation: DEFAULT_STAGE_CONFIG[1].location,
      createdAt: now,
      updatedAt: now,
      estimatedDelivery: new Date(Date.now() + 10 * 86400000).toISOString(),
      controlMode: 'automatic',
      notes: 'ملاحظة إدارية داخلية سرية لا تظهر للعملاء',
      stages: initialStages,
    };

    const createRes = await apiFetch('/api/shipments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(shipmentPayload),
    });

    expect(createRes.status).toBe(201);
    const created: Shipment = createRes.json;
    expect(created.id).toBe(masterShipmentId);
    expect(created.orders).toBeDefined();
    expect(created.orders?.length).toBe(10);

    for (const c of customers10) {
      const ord = created.orders?.find((o) => o.orderId === c.orderId);
      expect(ord).toBeDefined();
      expect(ord?.customerId).toBe(c.id);
      expect(ord?.orderNumber).toBe(c.orderNumber);
      expect(ord?.customerPhone).toBe(c.phone);
      expect(ord?.shipmentId).toBe(masterShipmentId);
      expect(ord?.masterTrackingNumber).toBe(masterTracking);
    }
  });

  it('2. Each of the 10 customers receives ONLY their own order & zero sibling PII via POST /api/track and GET /api/orders/:orderId', async () => {
    for (const cust of customers10) {
      const trackRes = await apiFetch('/api/track', {
        method: 'POST',
        body: JSON.stringify({
          trackingNumber: masterTracking,
          phone: cust.phone,
        }),
      });

      expect(trackRes.status).toBe(200);
      expect(trackRes.json.success).toBe(true);
      const ship: Shipment = trackRes.json.shipment;
      expect(ship.additionalCustomers).toBeUndefined();
      expect(ship.notes).toBeUndefined();
      expect(ship.orders?.length).toBe(1);
      expect(ship.orders?.[0].orderId).toBe(cust.orderId);
      expect(ship.orders?.[0].orderNumber).toBe(cust.orderNumber);
      expect(ship.customerName).toBe(cust.name);
      expect(ship.phone).toBe(cust.phone);

      const serialized = JSON.stringify(trackRes.json);
      expect(serialized).not.toContain('ملاحظة إدارية داخلية سرية');

      for (const sibling of customers10) {
        if (sibling.id === cust.id) continue;
        expect(serialized).not.toContain(sibling.name);
        expect(serialized).not.toContain(sibling.phone);
        expect(serialized).not.toContain(sibling.orderId);
      }

      // Direct order route verification
      const orderRes = await apiFetch(
        `/api/orders/${encodeURIComponent(cust.orderId)}?phone=${encodeURIComponent(cust.phone)}&trackingNumber=${encodeURIComponent(masterTracking)}`
      );
      expect(orderRes.status).toBe(200);
      expect(orderRes.json.order?.orderId).toBe(cust.orderId);
      expect(orderRes.json.shipment?.orders?.length).toBe(1);
      expect(orderRes.json.shipment?.additionalCustomers).toBeUndefined();
    }
  });

  it('3. Admin advances Master Shipment via POST /api/shipments/:id/advance-master -> Master + all 10 orders update atomically', async () => {
    const advanceRes = await apiFetch(`/api/shipments/${encodeURIComponent(masterShipmentId)}/advance-master`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        targetStageNumber: 4, // التخليص الجمركي
        adminName: 'مدير الاختبار',
      }),
    });

    expect(advanceRes.status).toBe(200);
    expect(advanceRes.json.success).toBe(true);
    expect(advanceRes.json.hasChanged).toBe(true);
    expect(advanceRes.json.sentCount).toBe(10);
    expect(advanceRes.json.failedCount).toBe(0);

    const updated: Shipment = advanceRes.json.shipment;
    expect(updated.currentStageNumber).toBe(4);
    expect(updated.currentStage).toBe(DEFAULT_STAGE_CONFIG[3].stageName);
    expect(updated.orders?.length).toBe(10);
    for (const ord of updated.orders || []) {
      expect(ord.currentStageNumber).toBe(4);
      expect(ord.currentStage).toBe(DEFAULT_STAGE_CONFIG[3].stageName);
      expect(ord.status).toBe('current');
    }
  });

  it('4. All 10 customers receive the exact personalized notification format', async () => {
    const expectedStageName = DEFAULT_STAGE_CONFIG[3].stageName;
    const allAdminNotifsRes = await apiFetch(`/api/notifications?shipmentId=${encodeURIComponent(masterShipmentId)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(allAdminNotifsRes.status).toBe(200);
    const notifs: ShipmentNotification[] = allAdminNotifsRes.json;

    for (const cust of customers10) {
      const custNotif = notifs.find(
        (n) => n.orderId === cust.orderId && n.stageNumber === 4
      );
      expect(custNotif).toBeDefined();
      expect(custNotif?.targetCustomerId).toBe(cust.id);
      expect(custNotif?.targetCustomerPhone).toBe(cust.phone);
      expect(custNotif?.orderNumber).toBe(cust.orderNumber);
      expect(custNotif?.deliveryStatus).toBe('sent');
      expect(custNotif?.sentAt).toBeTruthy();
      expect(custNotif?.message).toBe(
        `مرحباً ${cust.name}، تم تحديث حالة طلبك رقم ${cust.orderNumber}، طلبك الآن في مرحلة ${expectedStageName}.`
      );
    }
  });

  it('5. Each customer GET /api/notifications returns ONLY their notification and zero sibling notifications', async () => {
    for (const cust of customers10) {
      const res = await apiFetch(
        `/api/notifications?shipmentId=${encodeURIComponent(masterShipmentId)}&phone=${encodeURIComponent(cust.phone)}&orderId=${encodeURIComponent(cust.orderId)}&customerId=${encodeURIComponent(cust.id)}`
      );
      expect(res.status).toBe(200);
      const list: ShipmentNotification[] = res.json;
      expect(list.length).toBe(1);
      expect(list[0].orderId).toBe(cust.orderId);
      expect(list[0].targetCustomerId).toBe(cust.id);
      expect(list[0].targetCustomerPhone).toBe(cust.phone);

      const serialized = JSON.stringify(list);
      for (const sibling of customers10) {
        if (sibling.id === cust.id) continue;
        expect(serialized).not.toContain(sibling.name);
        expect(serialized).not.toContain(sibling.phone);
        expect(serialized).not.toContain(sibling.orderId);
      }
    }
  });

  it('6. All 10 orders share identical stageStartedAt, stageEstimatedAt, stageCompletedAt & active stage schedule', async () => {
    const metricsRes = await apiFetch(`/api/shipments/${encodeURIComponent(masterShipmentId)}/consolidated-metrics`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(metricsRes.status).toBe(200);
    const metrics = metricsRes.json.metrics;
    expect(metrics.ordersCount).toBe(10);
    expect(metrics.syncStatus).toBe('synced');
    expect(metrics.outOfSyncOrderIds).toEqual([]);

    const orders = metrics.orders;
    const baseStartedAt = metrics.stageStartedAt;
    const baseEstimatedAt = metrics.stageEstimatedAt;
    const baseDurationDays = metrics.stageDurationDays;

    expect(baseStartedAt).toBeTruthy();
    expect(baseEstimatedAt).toBeTruthy();

    for (const ord of orders) {
      expect(ord.stageStartedAt).toBe(baseStartedAt);
      expect(ord.stageEstimatedAt).toBe(baseEstimatedAt);
      expect(ord.stageCompletedAt).toBeNull();
      expect(ord.stageDurationDays).toBe(baseDurationDays);

      const activeOrdStage = ord.stages.find((s: any) => s.stageNumber === 4);
      expect(activeOrdStage?.startedAt).toBe(baseStartedAt);
      expect(activeOrdStage?.estimatedAt).toBe(baseEstimatedAt);
      expect(activeOrdStage?.completedAt).toBeNull();
      expect(activeOrdStage?.durationDays).toBe(baseDurationDays);
    }
  });

  it('7. Single notification failure never blocks other 9 customers & retry recovers failed one without duplicating sent ones', async () => {
    const failingCustomer = customers10[3]; // خالد المنصور (504)
    const beforeCount = db.getNotifications(masterShipmentId).length;

    const advanceWithPartialFailure = await db.advanceConsolidatedMasterStage(
      masterShipmentId,
      {
        targetStageNumber: 5,
        adminName: 'مدير الاختبار',
      },
      async (notif) => {
        if (notif.targetCustomerId === failingCustomer.id) {
          throw new Error('بوابة الرسائل غير متاحة مؤقتاً لهذا الرقم');
        }
      }
    );

    expect(advanceWithPartialFailure.success).toBe(true);
    expect(advanceWithPartialFailure.sentCount).toBe(9);
    expect(advanceWithPartialFailure.failedCount).toBe(1);

    const afterStage5Notifs = db.getNotifications(masterShipmentId).filter((n) => n.stageNumber === 5);
    expect(afterStage5Notifs.length).toBe(10);
    const failedNotif = afterStage5Notifs.find((n) => n.targetCustomerId === failingCustomer.id);
    expect(failedNotif?.deliveryStatus).toBe('failed');
    expect(failedNotif?.errorMessage).toContain('بوابة الرسائل');

    const sentNotifs = afterStage5Notifs.filter((n) => n.deliveryStatus === 'sent');
    expect(sentNotifs.length).toBe(9);

    // Retry via Admin HTTP endpoint -> recovers the 1 failed notification without duplicating the 9 sent ones
    const retryRes = await apiFetch(`/api/shipments/${encodeURIComponent(masterShipmentId)}/notifications/retry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ adminName: 'مدير الاختبار' }),
    });

    expect(retryRes.status).toBe(200);
    expect(retryRes.json.success).toBe(true);
    expect(retryRes.json.totalRetried).toBe(1);
    expect(retryRes.json.sentCount).toBe(1);
    expect(retryRes.json.failedCount).toBe(0);

    const finalNotifs = db.getNotifications(masterShipmentId);
    expect(finalNotifs.length).toBe(beforeCount + 10); // Zero duplicates!
    const recoveredNotif = finalNotifs.find(
      (n) => n.stageNumber === 5 && n.targetCustomerId === failingCustomer.id
    );
    expect(recoveredNotif?.deliveryStatus).toBe('sent');
    expect(recoveredNotif?.retryCount).toBe(2);
  });

  it('8. Repeating identical stage update creates 0 duplicate notifications', async () => {
    const beforeCount = db.getNotifications(masterShipmentId).length;

    const repeatRes = await apiFetch(`/api/shipments/${encodeURIComponent(masterShipmentId)}/advance-master`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        targetStageNumber: 5,
        adminName: 'مدير الاختبار',
      }),
    });

    expect(repeatRes.status).toBe(200);
    expect(repeatRes.json.success).toBe(true);
    expect(repeatRes.json.hasChanged).toBe(false);
    expect(repeatRes.json.sentCount).toBe(0);

    // Even when forced, notificationKey deduplication creates zero duplicate notifications
    const forcedRepeatRes = await apiFetch(`/api/shipments/${encodeURIComponent(masterShipmentId)}/advance-master`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        targetStageNumber: 5,
        adminName: 'مدير الاختبار',
        force: true,
      }),
    });

    expect(forcedRepeatRes.status).toBe(200);
    expect(forcedRepeatRes.json.sentCount).toBe(0);

    const afterCount = db.getNotifications(masterShipmentId).length;
    expect(afterCount).toBe(beforeCount);
  });

  it('9. Rejects cross-customer orderId tampering and unauthenticated/customer admin writes with HTTP 403', async () => {
    const custA = customers10[0];
    const custB = customers10[1];

    // 9a. Cross-customer orderId in POST /api/track
    const tamperTrack = await apiFetch('/api/track', {
      method: 'POST',
      body: JSON.stringify({
        trackingNumber: masterTracking,
        phone: custA.phone,
        orderId: custB.orderId,
      }),
    });
    expect(tamperTrack.status).toBe(403);
    expect(tamperTrack.json.success).toBe(false);

    // 9b. Cross-customer access in GET /api/orders/:orderBId using customer A's phone
    const tamperOrderGet = await apiFetch(
      `/api/orders/${encodeURIComponent(custB.orderId)}?phone=${encodeURIComponent(custA.phone)}&trackingNumber=${encodeURIComponent(masterTracking)}`
    );
    expect(tamperOrderGet.status).toBe(403);
    expect(tamperOrderGet.json.success).toBe(false);

    // 9c. Cross-customer orderId + phone mismatch in GET /api/notifications
    const tamperNotifRes = await apiFetch(
      `/api/notifications?shipmentId=${encodeURIComponent(masterShipmentId)}&phone=${encodeURIComponent(custA.phone)}&orderId=${encodeURIComponent(custB.orderId)}`
    );
    expect(tamperNotifRes.status).toBe(200);
    expect(tamperNotifRes.json).toEqual([]);

    // 9d. Unauthenticated / customer attempt to advance-master -> 403
    const unauthAdvance = await apiFetch(`/api/shipments/${encodeURIComponent(masterShipmentId)}/advance-master`, {
      method: 'POST',
      body: JSON.stringify({ targetStageNumber: 6 }),
    });
    expect(unauthAdvance.status).toBe(403);

    const customerRoleAdvance = await apiFetch(`/api/shipments/${encodeURIComponent(masterShipmentId)}/advance-master`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'x-role': 'customer',
      },
      body: JSON.stringify({ targetStageNumber: 6 }),
    });
    expect(customerRoleAdvance.status).toBe(403);

    // 9e. Unauthenticated / customer attempt to PUT /api/shipments/:id -> 403
    const unauthPut = await apiFetch(`/api/shipments/${encodeURIComponent(masterShipmentId)}`, {
      method: 'PUT',
      body: JSON.stringify({ currentStageNumber: 7 }),
    });
    expect(unauthPut.status).toBe(403);
  });

  it('10. Individual exceptional update on sub-customer (#502) leaves Master Shipment & all 9 siblings untouched', async () => {
    const beforeShip = db.getShipmentById(masterShipmentId)!;
    const beforeMasterStage = beforeShip.currentStageNumber;
    const beforeStageStartedAt = beforeShip.stageStartedAt;
    const beforeStageEstimatedAt = beforeShip.stageEstimatedAt;
    const siblingCust = customers10[2]; // 503
    const targetCust = customers10[1]; // 502

    const res = await apiFetch(
      `/api/shipments/${encodeURIComponent(masterShipmentId)}/orders/${encodeURIComponent(targetCust.orderId)}/update-individual`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          mode: 'individual',
          targetCustomerId: targetCust.id,
          targetStageNumber: 6,
          adminName: 'أبو خالد - المدير',
          customNote: 'تم شحن طرد محمد أولوية خاصة عبر منفذ الوديعة',
          silent: false,
        }),
      }
    );

    expect(res.status).toBe(200);
    expect(res.json.success).toBe(true);
    expect(res.json.mode).toBe('individual');
    expect(res.json.affectedOrdersCount).toBe(1);
    expect(res.json.untouchedOrdersCount).toBe(9);
    expect(res.json.sentCount).toBe(1);

    const afterShip = db.getShipmentById(masterShipmentId)!;
    expect(afterShip.currentStageNumber).toBe(beforeMasterStage);
    expect(afterShip.stageStartedAt).toBe(beforeStageStartedAt);
    expect(afterShip.stageEstimatedAt).toBe(beforeStageEstimatedAt);
    expect(afterShip.consolidatedSyncStatus).toBe('partial');

    const updatedSub = afterShip.additionalCustomers?.find((c) => c.id === targetCust.id);
    expect(updatedSub?.currentStageNumber).toBe(6);
    expect(updatedSub?.isExceptionalOverride).toBe(true);
    expect(updatedSub?.exceptionalOverrideBy).toBe('أبو خالد - المدير');
    expect(updatedSub?.exceptionalNote).toBe('تم شحن طرد محمد أولوية خاصة عبر منفذ الوديعة');
    expect(updatedSub?.differsFromMasterStage).toBe(true);

    // Sibling #503 remains untouched at Master stage #5
    const siblingSub = afterShip.additionalCustomers?.find((c) => c.id === siblingCust.id);
    expect(siblingSub?.currentStageNumber).toBe(beforeMasterStage);
    expect(siblingSub?.isExceptionalOverride).toBeFalsy();
  });

  it('11. Individual exceptional update on Primary customer (#501) uses primaryOrderOverride and keeps Master & siblings untouched', async () => {
    const beforeShip = db.getShipmentById(masterShipmentId)!;
    const beforeMasterStage = beforeShip.currentStageNumber;
    const primaryCust = customers10[0]; // 501
    const untouchedCust = customers10[3]; // 504

    const res = await apiFetch(
      `/api/shipments/${encodeURIComponent(masterShipmentId)}/orders/${encodeURIComponent(primaryCust.orderId)}/update-individual`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          mode: 'individual',
          targetCustomerId: 'primary',
          targetStageNumber: 7,
          adminName: 'مدير العمليات',
          customNote: 'طلب العميل الرئيسي جاهز للفرز السريع',
          silent: false,
        }),
      }
    );

    expect(res.status).toBe(200);
    expect(res.json.success).toBe(true);
    expect(res.json.affectedOrdersCount).toBe(1);

    const afterShip = db.getShipmentById(masterShipmentId)!;
    // Master Shipment stays at stage 5!
    expect(afterShip.currentStageNumber).toBe(beforeMasterStage);
    expect(afterShip.primaryOrderOverride?.isExceptionalOverride).toBe(true);
    expect(afterShip.primaryOrderOverride?.currentStageNumber).toBe(7);
    expect(afterShip.primaryOrderOverride?.exceptionalOverrideBy).toBe('مدير العمليات');

    // Customer #501 tracking query sees stage 7 while #504 still sees stage 5
    const trackPrimary = await apiFetch('/api/track', {
      method: 'POST',
      body: JSON.stringify({ trackingNumber: masterTracking, phone: primaryCust.phone }),
    });
    expect(trackPrimary.status).toBe(200);
    expect(trackPrimary.json.shipment.currentStageNumber).toBe(7);
    expect(trackPrimary.json.matchedCustomer.currentStageNumber).toBe(7);

    const trackSibling = await apiFetch('/api/track', {
      method: 'POST',
      body: JSON.stringify({ trackingNumber: masterTracking, phone: untouchedCust.phone }),
    });
    expect(trackSibling.status).toBe(200);
    expect(trackSibling.json.shipment.currentStageNumber).toBe(beforeMasterStage);
    expect(trackSibling.json.matchedCustomer.currentStageNumber).toBe(beforeMasterStage);
  });

  it('12. Scoped notifications & timeline events from individual updates are delivered ONLY to the targeted customer', async () => {
    const primaryCust = customers10[0];
    const subUpdatedCust = customers10[1]; // 502 (stage 6 exceptional)
    const untouchedCust = customers10[3]; // 504

    const notifs502 = await apiFetch(
      `/api/notifications?shipmentId=${encodeURIComponent(masterShipmentId)}&phone=${encodeURIComponent(subUpdatedCust.phone)}&orderId=${encodeURIComponent(subUpdatedCust.orderId)}`
    );
    expect(notifs502.json.some((n: ShipmentNotification) => n.stageNumber === 6 && n.orderId === subUpdatedCust.orderId)).toBe(true);
    // Sibling 504 must NOT receive stage 6 or stage 7 notifications
    const notifs504 = await apiFetch(
      `/api/notifications?shipmentId=${encodeURIComponent(masterShipmentId)}&phone=${encodeURIComponent(untouchedCust.phone)}&orderId=${encodeURIComponent(untouchedCust.orderId)}`
    );
    expect(notifs504.json.some((n: ShipmentNotification) => n.stageNumber === 6 || n.stageNumber === 7)).toBe(false);

    // Scoped events in /api/track show 502's exceptional note ONLY to 502, never to 504 or 501
    const track502 = await apiFetch('/api/track', {
      method: 'POST',
      body: JSON.stringify({ trackingNumber: masterTracking, phone: subUpdatedCust.phone }),
    });
    expect(track502.json.events.some((e: any) => e.orderId === subUpdatedCust.orderId && e.exceptionalNote?.includes('منفذ الوديعة'))).toBe(true);

    const track504 = await apiFetch('/api/track', {
      method: 'POST',
      body: JSON.stringify({ trackingNumber: masterTracking, phone: untouchedCust.phone }),
    });
    expect(track504.json.events.some((e: any) => e.orderId === subUpdatedCust.orderId || e.orderId === primaryCust.orderId)).toBe(false);
  });

  it('13. Background autoEvaluateAllShipments preserves exceptional overridden orders without clamping or resetting timers', () => {
    const beforeShip = db.getShipmentById(masterShipmentId)!;
    const beforeSub502 = beforeShip.additionalCustomers!.find((c) => c.id === customers10[1].id)!;
    const beforePrimaryOverride = beforeShip.primaryOrderOverride!;

    // Simulate +30 minutes (within current stage duration, evaluating alignment logic)
    db.autoEvaluateAllShipments(Date.now() + 30 * 60 * 1000);

    const afterShip = db.getShipmentById(masterShipmentId)!;
    const afterSub502 = afterShip.additionalCustomers!.find((c) => c.id === customers10[1].id)!;
    expect(afterSub502.currentStageNumber).toBe(beforeSub502.currentStageNumber);
    expect(afterSub502.isExceptionalOverride).toBe(true);
    expect(afterShip.primaryOrderOverride?.currentStageNumber).toBe(beforePrimaryOverride.currentStageNumber);
    expect(afterShip.primaryOrderOverride?.isExceptionalOverride).toBe(true);
  });

  it('14. Rejects mode-crossover, multi-target arrays on update-individual, invalid stages, and non-admin requests', async () => {
    const custB = customers10[1];

    // 14a. Reject mode='bulk' on update-individual -> 400
    const bulkOnInd = await apiFetch(
      `/api/shipments/${encodeURIComponent(masterShipmentId)}/orders/${encodeURIComponent(custB.orderId)}/update-individual`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ mode: 'bulk', targetStageNumber: 6 }),
      }
    );
    expect(bulkOnInd.status).toBe(400);

    // 14b. Reject array targetOrderIds on update-individual -> 400
    const multiOnInd = await apiFetch(
      `/api/shipments/${encodeURIComponent(masterShipmentId)}/orders/${encodeURIComponent(custB.orderId)}/update-individual`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ mode: 'individual', targetOrderIds: [custB.orderId], targetStageNumber: 6 }),
      }
    );
    expect(multiOnInd.status).toBe(400);

    // 14c. Reject mode='individual' on advance-master -> 400
    const indOnMaster = await apiFetch(
      `/api/shipments/${encodeURIComponent(masterShipmentId)}/advance-master`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ mode: 'individual', targetStageNumber: 6 }),
      }
    );
    expect(indOnMaster.status).toBe(400);

    // 14d. Reject invalid stage number -> 400
    const badStage = await apiFetch(
      `/api/shipments/${encodeURIComponent(masterShipmentId)}/orders/${encodeURIComponent(custB.orderId)}/update-individual`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ mode: 'individual', targetStageNumber: 99 }),
      }
    );
    expect(badStage.status).toBe(400);

    // 14e. Reject unauthenticated / customer calls -> 403
    const unauthInd = await apiFetch(
      `/api/shipments/${encodeURIComponent(masterShipmentId)}/orders/${encodeURIComponent(custB.orderId)}/update-individual`,
      {
        method: 'POST',
        body: JSON.stringify({ mode: 'individual', targetStageNumber: 6 }),
      }
    );
    expect(unauthInd.status).toBe(403);
  });

  it('15. Bulk update (Mode 1: advance-master with mode=bulk) reunifies all 10 orders and clears individual exceptional overrides', async () => {
    const res = await apiFetch(
      `/api/shipments/${encodeURIComponent(masterShipmentId)}/advance-master`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          mode: 'bulk',
          targetStageNumber: 7,
          adminName: 'مدير التوحيد',
          customNotes: 'توحيد كافة طلبات الشحنة في فرع صنعاء',
        }),
      }
    );

    expect(res.status).toBe(200);
    expect(res.json.success).toBe(true);
    expect(res.json.mode).toBe('bulk');
    expect(res.json.affectedOrdersCount).toBe(10);
    expect(res.json.untouchedOrdersCount).toBe(0);

    const unified = db.getShipmentById(masterShipmentId)!;
    expect(unified.currentStageNumber).toBe(7);
    expect(unified.consolidatedSyncStatus).toBe('synced');
    expect(unified.primaryOrderOverride).toBeUndefined();
    expect(unified.orders?.length).toBe(10);
    expect(unified.orders?.every((o) => o.currentStageNumber === 7 && !o.isExceptionalOverride)).toBe(true);
    expect(unified.additionalCustomers?.every((ac) => ac.currentStageNumber === 7 && !ac.isExceptionalOverride)).toBe(true);
  });
});

