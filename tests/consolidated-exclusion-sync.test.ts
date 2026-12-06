import { describe, it, expect } from 'vitest';
import {
  manuallyAdvanceShipmentStage,
  evaluateShipmentStatus,
  resolveEffectiveShipmentForCustomer,
  updateConsolidatedSelectionStage,
  revertConsolidatedSelectionStage,
} from '../src/utils/stageEngine';
import { generateDefaultStagesForShipment } from '../src/data/initialData';
import { Shipment, ShipmentCustomer } from '../src/types';

function makeConsolidatedShipment(): Shipment {
  const now = new Date('2026-03-01T10:00:00.000Z').toISOString();
  const stagesAt5 = generateDefaultStagesForShipment('Shenzhen, China', 'صنعاء، اليمن', 5, now);

  const custExcludedAt5: ShipmentCustomer = {
    id: 'cust-excl-5',
    name: 'عميل الرياض المستثنى',
    phone: '777111222',
    orderLocation: 'صنعاء، اليمن',
    currentStageNumber: 5,
    currentStage: 'الاستلام في السعودية',
    status: 'current',
    isDelivered: false,
    updatedAt: now,
  };

  const custNormal: ShipmentCustomer = {
    id: 'cust-norm-2',
    name: 'عميل عادي',
    phone: '777333444',
    orderLocation: 'عدن، اليمن',
    currentStageNumber: 5,
    currentStage: 'الاستلام في السعودية',
    status: 'current',
    isDelivered: false,
    updatedAt: now,
  };

  return {
    id: 'ship-test-excl-1',
    trackingNumber: 'DRP-EXCL-1001',
    customerId: 'cust-primary',
    customerName: 'عميل رئيسي',
    phone: '777000111',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'الاستلام في السعودية',
    currentStageNumber: 5,
    status: 'current',
    currentLocation: 'مستودع التوزيع، الرياض',
    createdAt: now,
    updatedAt: now,
    estimatedDelivery: new Date(Date.now() + 10 * 86400000).toISOString(),
    controlMode: 'automatic',
    stages: stagesAt5,
    additionalCustomers: [custExcludedAt5, custNormal],
  };
}

describe('Consolidated shipment exclusion consistency & projection', () => {
  it('preserves full stages, location, header, and map station for excluded customers when master changes', () => {
    const base = makeConsolidatedShipment();

    // Admin updates shipment back to Stage 1 (تجهيز الطلب) while excluding cust-excl-5 (at Stage 5)
    const res = manuallyAdvanceShipmentStage(
      base,
      1,
      'مدير النظام',
      false,
      true,
      'current',
      undefined,
      {
        silent: true,
        excludedCustomerIds: ['cust-excl-5'],
      }
    );

    expect(res.hasChanged).toBe(true);
    const updated = res.updatedShipment;

    // Master shipment & non-excluded customer are now at Stage 1
    expect(updated.currentStageNumber).toBe(1);
    expect(updated.currentStage).toBe('تجهيز الطلب');
    expect(updated.currentLocation).toBe('Shenzhen, China');

    const normalCust = updated.additionalCustomers!.find((c) => c.id === 'cust-norm-2')!;
    expect(normalCust.currentStageNumber).toBe(1);
    expect(normalCust.currentStage).toBe('تجهيز الطلب');

    // Excluded customer MUST retain Stage 5 + frozen 8-stage timeline + pin flags
    const exclCust = updated.additionalCustomers!.find((c) => c.id === 'cust-excl-5')!;
    expect(exclCust.currentStageNumber).toBe(5);
    expect(exclCust.currentStage).toBe('الاستلام في السعودية');
    expect(exclCust.status).toBe('current');
    expect(exclCust.isDelivered).toBe(false);
    expect(exclCust.excludeFromAutoSync).toBe(true);
    expect(exclCust.isStageCustomized).toBe(true);
    expect(exclCust.stages).toHaveLength(8);
    expect(exclCust.stages![4].status).toBe('current');
    expect(exclCust.stages![0].status).toBe('completed');

    // Projected UI view used by Header, Progress, Timeline, RouteMap, JourneyStations MUST all match Stage 5
    const projected = resolveEffectiveShipmentForCustomer(updated, exclCust);
    expect(projected.currentStageNumber).toBe(5);
    expect(projected.currentStage).toBe('الاستلام في السعودية');
    expect(projected.currentLocation).toBe('مستودع التوزيع، الرياض');
    expect(projected.status).toBe('current');
    expect(projected.deliveredAt).toBeUndefined();
    expect(projected.stages[0].status).toBe('completed');
    expect(projected.stages[4].status).toBe('current');
    expect(projected.stages[5].status).toBe('pending');
  });

  it('does not mark an excluded sub-customer delivered or revert their stages when master completes Stage 8 or auto-evaluates', () => {
    const base = makeConsolidatedShipment();

    // Set cust-excl-5 to Stage 3 (delayed) while master advances to Stage 8 completed
    const step1 = manuallyAdvanceShipmentStage(
      {
        ...base,
        additionalCustomers: base.additionalCustomers!.map((c) =>
          c.id === 'cust-excl-5'
            ? {
                ...c,
                currentStageNumber: 3,
                currentStage: 'الوصول إلى الرياض',
                status: 'delayed',
                isDelivered: false,
                isStageCustomized: true,
                excludeFromAutoSync: true,
              }
            : c
        ),
      },
      8,
      'مدير النظام',
      true,
      true,
      'completed',
      undefined,
      { excludedCustomerIds: ['cust-excl-5'], silent: true }
    ).updatedShipment;

    expect(step1.status).toBe('completed');
    expect(step1.currentStageNumber).toBe(8);

    // Trigger auto-evaluation tick in the future to make sure excluded customer isn't overwritten
    const futureEval = evaluateShipmentStatus(step1, undefined, Date.now() + 20 * 86400000);
    const finalShip = futureEval.updatedShipment;

    const exclAfter = finalShip.additionalCustomers!.find((c) => c.id === 'cust-excl-5')!;
    expect(exclAfter.currentStageNumber).toBe(3);
    expect(exclAfter.status).toBe('delayed');
    expect(exclAfter.isDelivered).toBe(false);

    const projected = resolveEffectiveShipmentForCustomer(finalShip, exclAfter);
    expect(projected.currentStageNumber).toBe(3);
    expect(projected.currentStage).toBe('الوصول إلى الرياض');
    expect(projected.currentLocation).toBe('مطار الملك خالد الدولي، الرياض');
    expect(projected.status).toBe('delayed');
    expect(projected.deliveredAt).toBeUndefined();
    expect(projected.stages[2].status).toBe('delayed');
    expect(projected.stages[7].status).toBe('pending');
  });

  it('keeps excluded normal customer free of master delayed/paused status', () => {
    const base = makeConsolidatedShipment();
    const delayedMaster: Shipment = {
      ...base,
      status: 'delayed',
      currentStageNumber: 2,
      currentStage: 'الشحن الخارجي',
      currentLocation: "Bao'an Airport, Shenzhen",
    };

    const exclAt5 = delayedMaster.additionalCustomers![0];
    const projected = resolveEffectiveShipmentForCustomer(delayedMaster, exclAt5);

    expect(projected.status).toBe('current');
    expect(projected.currentStageNumber).toBe(5);
    expect(projected.currentStage).toBe('الاستلام في السعودية');
    expect(projected.currentLocation).toBe('مستودع التوزيع، الرياض');
    expect(projected.stages[4].status).toBe('current');
  });

  it('corrects stale mismatched stage labels and projects customer-specific order fields cleanly', () => {
    const base = makeConsolidatedShipment();
    const staleMaster: Shipment = {
      ...base,
      currentStageNumber: 7,
      currentStage: 'الفرز والتجهيز',
      currentLocation: '85W9+HHC قاعة قصر العامرية',
      customerOrderNumber: 'MASTER-ORD-01',
      totalAmount: 99000,
    };

    const subWithStaleLabel: ShipmentCustomer = {
      id: 'cust-sub-ashjan',
      name: 'اشجان إدريس احمد القدسي',
      phone: '777888999',
      customerOrderNumber: 'ORD-ASHJAN-6',
      shipmentSource: 'Temu',
      totalAmount: 18500,
      itemsCount: 3,
      orderLocation: 'صنعاء، اليمن',
      currentStageNumber: 5,
      // Simulate stale mismatch where stage name drifted to another stage name
      currentStage: 'تجهيز الطلب',
      status: 'current',
      isDelivered: false,
    };

    const projected = resolveEffectiveShipmentForCustomer(staleMaster, subWithStaleLabel);
    expect(projected.currentStageNumber).toBe(5);
    expect(projected.currentStage).toBe('الاستلام في السعودية');
    expect(projected.currentLocation).toBe('مستودع التوزيع، الرياض');
    expect(projected.customerOrderNumber).toBe('ORD-ASHJAN-6');
    expect(projected.orderNumber).toBe('ORD-ASHJAN-6');
    expect(projected.shipmentSource).toBe('Temu');
    expect(projected.totalAmount).toBe(18500);
    expect(projected.piecesCount).toBe(3);
    expect(projected.stages[4].status).toBe('current');
  });

  it('updates ONLY a single additional customer without touching master or emitting shared notifications', () => {
    const base = makeConsolidatedShipment();
    const res = updateConsolidatedSelectionStage(base, {
      targetCustomerIds: ['cust-norm-2'],
      targetStageNumber: 7,
      adminName: 'مدير النظام',
      silent: false,
    });

    expect(res.hasChanged).toBe(true);
    // Strict Requirement #10: emits strictly 1 customer-scoped notification and 1 scoped event for cust-norm-2 only
    expect(res.notifications).toHaveLength(1);
    expect(res.notifications![0].targetCustomerId).toBe('cust-norm-2');
    expect(res.notifications![0].orderNumber).toBe('ORD-DRP-EXCL-1001-3');
    expect(res.events).toHaveLength(1);
    expect(res.events![0].targetCustomerId).toBe('cust-norm-2');
    expect(res.events![0].isExceptionalOverride).toBe(true);

    const updated = res.updatedShipment;
    // Master remains at Stage 5 untouched
    expect(updated.currentStageNumber).toBe(5);
    expect(updated.currentStage).toBe('الاستلام في السعودية');
    expect(updated.currentLocation).toBe('مستودع التوزيع، الرياض');

    // Targeted customer advances to Stage 7
    const sub2 = updated.additionalCustomers!.find((c) => c.id === 'cust-norm-2')!;
    expect(sub2.currentStageNumber).toBe(7);
    expect(sub2.currentStage).toBe('الفرز والتجهيز');
    expect(sub2.isStageCustomized).toBe(true);
    expect(sub2.excludeFromAutoSync).toBe(true);
    expect(sub2.stages![6].status).toBe('current');

    // Other sub-customer stays at Stage 5
    const sub1 = updated.additionalCustomers!.find((c) => c.id === 'cust-excl-5')!;
    expect(sub1.currentStageNumber).toBe(5);
  });

  it('updates ONLY primary customer while pinning and preserving all unselected sub-customers', () => {
    const base = makeConsolidatedShipment();
    const res = updateConsolidatedSelectionStage(base, {
      targetCustomerIds: ['primary'],
      targetStageNumber: 7,
      adminName: 'مدير النظام',
      silent: true,
    });

    expect(res.hasChanged).toBe(true);
    expect(res.notifications).toEqual([]);

    const updated = res.updatedShipment;
    // Requirement #10: Updating primary alone keeps Master Shipment Stage 5 completely untouched
    expect(updated.currentStageNumber).toBe(5);
    expect(updated.currentStage).toBe('الاستلام في السعودية');
    expect(updated.primaryOrderOverride?.isExceptionalOverride).toBe(true);
    expect(updated.primaryOrderOverride?.currentStageNumber).toBe(7);

    // Projected view for Primary resolves to Stage 7
    const projectedPrimary = resolveEffectiveShipmentForCustomer(updated, undefined);
    expect(projectedPrimary.currentStageNumber).toBe(7);
    expect(projectedPrimary.currentStage).toBe('الفرز والتجهيز');

    // Both unselected sub-customers MUST remain at Stage 5 untouched
    for (const ac of updated.additionalCustomers!) {
      expect(ac.currentStageNumber).toBe(5);
      expect(ac.currentStage).toBe('الاستلام في السعودية');
    }
  });

  it('updates primary plus a selected subset while leaving remaining customers untouched', () => {
    const base = makeConsolidatedShipment();
    const res = updateConsolidatedSelectionStage(base, {
      targetCustomerIds: ['primary', 'cust-norm-2'],
      targetStageNumber: 8,
      markAsDelivered: true,
      targetStatus: 'completed',
      adminName: 'مدير النظام',
      silent: true,
    });

    expect(res.hasChanged).toBe(true);
    const updated = res.updatedShipment;

    expect(updated.currentStageNumber).toBe(8);
    expect(updated.status).toBe('completed');

    const targetedSub = updated.additionalCustomers!.find((c) => c.id === 'cust-norm-2')!;
    expect(targetedSub.currentStageNumber).toBe(8);
    expect(targetedSub.isDelivered).toBe(true);
    expect(targetedSub.status).toBe('completed');

    const unselectedSub = updated.additionalCustomers!.find((c) => c.id === 'cust-excl-5')!;
    expect(unselectedSub.currentStageNumber).toBe(5);
    expect(unselectedSub.isDelivered).toBe(false);
    expect(unselectedSub.status).toBe('current');
  });

  it('silently reverts either primary alone or a single sub-customer with zero notifications', () => {
    const base = makeConsolidatedShipment();

    // 1. Revert ONLY cust-excl-5 from Stage 5 -> Stage 4
    const resSub = revertConsolidatedSelectionStage(base, {
      targetCustomerIds: ['cust-excl-5'],
      adminName: 'مدير النظام',
    });
    expect(resSub.hasChanged).toBe(true);
    expect(resSub.notifications).toEqual([]);
    expect(resSub.updatedShipment.currentStageNumber).toBe(5);
    const revSub = resSub.updatedShipment.additionalCustomers!.find((c) => c.id === 'cust-excl-5')!;
    expect(revSub.currentStageNumber).toBe(4);
    expect(revSub.currentStage).toBe('التخليص الجمركي');

    // 2. Revert ONLY primary from Stage 5 -> Stage 4 (Master stays at Stage 5; primaryOrderOverride reverts to 4)
    const resPrimary = revertConsolidatedSelectionStage(resSub.updatedShipment, {
      targetCustomerIds: ['primary'],
      adminName: 'مدير النظام',
    });
    expect(resPrimary.hasChanged).toBe(true);
    expect(resPrimary.notifications).toEqual([]);
    expect(resPrimary.updatedShipment.currentStageNumber).toBe(5);
    expect(resPrimary.updatedShipment.primaryOrderOverride?.currentStageNumber).toBe(4);
    const projectedPrimaryAfterRevert = resolveEffectiveShipmentForCustomer(resPrimary.updatedShipment, undefined);
    expect(projectedPrimaryAfterRevert.currentStageNumber).toBe(4);
    expect(projectedPrimaryAfterRevert.currentStage).toBe('التخليص الجمركي');
    const keptSub2 = resPrimary.updatedShipment.additionalCustomers!.find((c) => c.id === 'cust-norm-2')!;
    expect(keptSub2.currentStageNumber).toBe(5);
  });
});
