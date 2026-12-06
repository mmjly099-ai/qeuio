import { describe, it, expect, beforeEach } from 'vitest';
import {
  calculateDeliveryPointsBreakdown,
  isDeliveryRewardAlreadyAwarded,
  computeCustomerPointsFromLedger,
  calculateTier,
  getNextTierInfo,
  generateRewardVoucherCode,
  generateCustomerReferralCode,
  DEFAULT_LOYALTY_SETTINGS,
} from '../src/utils/loyaltyEngine';
import { Customer, PointsLedgerEntry, Shipment } from '../src/types';

describe('TOP POINTS Loyalty System Integration & Idempotency', () => {
  it('prevents awarding points twice for the exact same delivered shipment (Idempotency)', () => {
    const shipmentId = 'TS-DELIV-909';
    const customerPhone = '771234567';

    const ledger: PointsLedgerEntry[] = [
      {
        id: 'led-1',
        customerId: 'cust-001',
        customerPhone,
        type: 'delivery_reward',
        points: 100,
        status: 'available',
        source: 'shipment',
        shipmentId,
        trackingNumber: 'TS-2026-909',
        description: 'مكافأة استلام الشحنة',
        referenceId: `delivery-reward-${shipmentId}-771234567`,
        createdAt: '2026-09-29T10:00:00Z',
        createdBy: 'system',
      },
    ];

    // First check should report already awarded
    const alreadyAwarded = isDeliveryRewardAlreadyAwarded(shipmentId, customerPhone, ledger);
    expect(alreadyAwarded).toBe(true);

    // Another shipment should not be blocked
    const otherShipmentAwarded = isDeliveryRewardAlreadyAwarded('TS-DELIV-999', customerPhone, ledger);
    expect(otherShipmentAwarded).toBe(false);
  });

  it('correctly awards tier bonus points (+20% for Gold) and explains breakdown', () => {
    const shipment: Shipment = {
      id: 'ship-101',
      trackingNumber: 'TS-2026-101',
      phone: '773456789',
      customerName: 'فاطمة السعيد',
      customerId: 'cust-gold',
      status: 'completed',
      origin: 'الرياض',
      destination: 'صنعاء',
      currentLocation: 'صنعاء',
      estimatedDelivery: '2026-09-29T10:00:00Z',
      controlMode: 'manual',
      currentStageNumber: 8,
      currentStage: 'تم التسليم',
      createdAt: '2026-09-01T10:00:00Z',
      updatedAt: '2026-09-29T10:00:00Z',
      stages: [],
    };

    const goldCustomer: Customer = {
      id: 'cust-gold',
      name: 'فاطمة السعيد',
      phone: '773456789',
      createdAt: '2026-01-01T10:00:00Z',
      lifetimePoints: 3500, // Gold tier (3000 - 5999)
      availablePoints: 2000,
    };

    const breakdown = calculateDeliveryPointsBreakdown(shipment, goldCustomer, DEFAULT_LOYALTY_SETTINGS);

    expect(breakdown.basePoints).toBe(100);
    expect(breakdown.tier.id).toBe('gold');
    expect(breakdown.tierBonusPoints).toBe(20); // +20% of 100
    expect(breakdown.totalPoints).toBe(120);
    expect(breakdown.calculationExplanation).toContain('100 نقطة أساسية');
    expect(breakdown.calculationExplanation).toContain('20 نقطة إضافية');
  });

  it('applies seasonal 2x campaign multiplier when active', () => {
    const shipment: Shipment = {
      id: 'ship-camp-1',
      trackingNumber: 'TS-2026-CAMP',
      phone: '771234567',
      customerName: 'سارة',
      customerId: 'cust-bronze',
      status: 'completed',
      origin: 'دبي',
      destination: 'عدن',
      currentLocation: 'عدن',
      estimatedDelivery: '2026-09-29T10:00:00Z',
      controlMode: 'manual',
      currentStageNumber: 8,
      currentStage: 'تم التسليم',
      createdAt: '2026-09-01T10:00:00Z',
      updatedAt: '2026-09-29T10:00:00Z',
      stages: [],
    };

    const customer: Customer = {
      id: 'cust-bronze',
      name: 'سارة',
      phone: '771234567',
      createdAt: '2026-01-01T10:00:00Z',
      lifetimePoints: 200, // Bronze
      availablePoints: 200,
    };

    const campaignSettings = {
      ...DEFAULT_LOYALTY_SETTINGS,
      campaignActive: true,
      campaignMultiplier: 2,
      campaignName: 'أسبوع الذهب',
    };

    const breakdown = calculateDeliveryPointsBreakdown(shipment, customer, campaignSettings);

    expect(breakdown.basePoints).toBe(100);
    expect(breakdown.campaignBonusPoints).toBe(100); // 2x base
    expect(breakdown.totalPoints).toBe(200);
    expect(breakdown.calculationExplanation).toContain('أسبوع الذهب');
  });

  it('generates valid unique voucher code and customer referral code format', () => {
    const voucher = generateRewardVoucherCode();
    expect(voucher).toMatch(/^TOP-REW-\d{4}[A-Z0-9]{2}$/);

    const refCode = generateCustomerReferralCode('أحمد', '771234567');
    expect(refCode).toBe('TOP-234567');
  });
});
