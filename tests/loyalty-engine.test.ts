import { describe, it, expect } from 'vitest';
import {
  calculateTier,
  getNextTierInfo,
  computeCustomerPointsFromLedger,
  isDeliveryRewardAlreadyAwarded,
  calculateDeliveryPointsBreakdown,
  generateCustomerReferralCode,
  generateRewardVoucherCode,
  DEFAULT_LOYALTY_TIERS,
  DEFAULT_LOYALTY_SETTINGS,
} from '../src/utils/loyaltyEngine';
import { Customer, PointsLedgerEntry, Shipment } from '../src/types';

describe('TOP POINTS Loyalty Engine', () => {
  describe('Tier Computation', () => {
    it('accurately maps lifetime points to Bronze, Silver, Gold, and VIP tiers', () => {
      expect(calculateTier(0).id).toBe('bronze');
      expect(calculateTier(500).id).toBe('bronze');
      expect(calculateTier(999).id).toBe('bronze');

      expect(calculateTier(1000).id).toBe('silver');
      expect(calculateTier(2500).id).toBe('silver');

      expect(calculateTier(3000).id).toBe('gold');
      expect(calculateTier(4500).id).toBe('gold');

      expect(calculateTier(6000).id).toBe('vip');
      expect(calculateTier(15000).id).toBe('vip');
    });

    it('calculates progress and points needed to reach the next tier', () => {
      const info = getNextTierInfo(1850);
      expect(info.currentTier.id).toBe('silver');
      expect(info.nextTier?.id).toBe('gold');
      expect(info.pointsNeeded).toBe(1150); // 3000 - 1850 = 1150
      expect(info.progressPercent).toBeGreaterThan(0);

      const vipInfo = getNextTierInfo(7500);
      expect(vipInfo.currentTier.id).toBe('vip');
      expect(vipInfo.nextTier).toBeNull();
      expect(vipInfo.pointsNeeded).toBe(0);
      expect(vipInfo.progressPercent).toBe(100);
    });
  });

  describe('Ledger Calculation & Balance Integrity', () => {
    it('correctly calculates lifetime, available, and used points from ledger', () => {
      const entries: PointsLedgerEntry[] = [
        {
          id: 'ent-1',
          customerId: 'cust-101',
          customerPhone: '771234567',
          type: 'delivery_reward',
          points: 100,
          status: 'available',
          source: 'shipment',
          description: 'استلام شحنة',
          createdAt: '2026-03-01T10:00:00Z',
          createdBy: 'system',
        },
        {
          id: 'ent-2',
          customerId: 'cust-101',
          customerPhone: '771234567',
          type: 'tier_level_bonus',
          points: 20,
          status: 'available',
          source: 'shipment',
          description: 'مكافأة المستوى الذهبي',
          createdAt: '2026-03-01T10:00:00Z',
          createdBy: 'system',
        },
        {
          id: 'ent-3',
          customerId: 'cust-101',
          customerPhone: '771234567',
          type: 'reward_redemption',
          points: -50,
          status: 'redeemed',
          source: 'reward',
          description: 'استبدال قسيمة خصم',
          createdAt: '2026-03-02T10:00:00Z',
          createdBy: 'customer',
        },
        {
          id: 'ent-4',
          customerId: 'cust-101',
          customerPhone: '771234567',
          type: 'admin_manual_grant',
          points: 50,
          status: 'cancelled', // Cancelled transaction must not be counted
          source: 'admin',
          description: 'منحة نقاط تم إلغاؤها',
          createdAt: '2026-03-03T10:00:00Z',
          createdBy: 'admin',
        },
      ];

      const balance = computeCustomerPointsFromLedger('771234567', entries);
      // Lifetime points: 100 + 20 = 120 (spending does not decrease lifetime)
      expect(balance.lifetimePoints).toBe(120);
      // Available points: 120 - 50 = 70
      expect(balance.availablePoints).toBe(70);
      // Used points: 50
      expect(balance.usedPoints).toBe(50);
      expect(balance.pendingPoints).toBe(0);
    });
  });

  describe('Delivery Reward Idempotency (Prevent Duplicate Points)', () => {
    it('detects previously awarded shipment delivery points', () => {
      const entries: PointsLedgerEntry[] = [
        {
          id: 'ent-del-1',
          customerId: 'cust-101',
          customerPhone: '771234567',
          type: 'delivery_reward',
          points: 100,
          status: 'available',
          source: 'shipment',
          shipmentId: 'TS-2026-001',
          referenceId: 'delivery-reward-TS-2026-001',
          description: 'استلام الشحنة',
          createdAt: '2026-03-01T10:00:00Z',
          createdBy: 'system',
        },
      ];

      // Checking same shipment and phone
      expect(isDeliveryRewardAlreadyAwarded('TS-2026-001', '771234567', entries)).toBe(true);
      // Checking another shipment
      expect(isDeliveryRewardAlreadyAwarded('TS-2026-999', '771234567', entries)).toBe(false);
    });
  });

  describe('Delivery Points Breakdown with Tier & Campaign Bonus', () => {
    it('calculates bonus correctly for Gold tier (+20%)', () => {
      const mockCustomer: Customer = {
        id: 'cust-101',
        name: 'هند ناصر',
        phone: '771234567',
        createdAt: '2026-01-01',
        lifetimePoints: 3500, // Gold tier (>= 3000)
      };

      const mockShipment: Shipment = {
        id: 'ship-101',
        customerId: 'cust-101',
        trackingNumber: 'TS-2026-101',
        customerName: 'هند ناصر',
        phone: '771234567',
        origin: 'دبي',
        destination: 'صنعاء',
        currentLocation: 'صنعاء',
        currentStage: 'تم التسليم بنجاح',
        currentStageNumber: 8,
        status: 'completed',
        createdAt: '2026-03-01',
        updatedAt: '2026-03-05',
        estimatedDelivery: '2026-03-05',
        controlMode: 'manual',
        stages: [],
      };

      const breakdown = calculateDeliveryPointsBreakdown(mockShipment, mockCustomer, DEFAULT_LOYALTY_SETTINGS);
      expect(breakdown.basePoints).toBe(100);
      expect(breakdown.tier.id).toBe('gold');
      expect(breakdown.tierBonusPoints).toBe(20); // 100 * 20% = 20
      expect(breakdown.totalPoints).toBe(120);
    });

    it('applies seasonal double points campaign correctly', () => {
      const mockCustomer: Customer = {
        id: 'cust-102',
        name: 'أروى علي',
        phone: '772223344',
        createdAt: '2026-01-01',
        lifetimePoints: 0, // Bronze (0% tier bonus)
      };

      const mockShipment: Shipment = {
        id: 'ship-102',
        customerId: 'cust-102',
        trackingNumber: 'TS-2026-102',
        customerName: 'أروى علي',
        phone: '772223344',
        origin: 'تركيا',
        destination: 'عدن',
        currentLocation: 'عدن',
        currentStage: 'تم التسليم بنجاح',
        currentStageNumber: 8,
        status: 'completed',
        createdAt: '2026-03-01',
        updatedAt: '2026-03-05',
        estimatedDelivery: '2026-03-05',
        controlMode: 'manual',
        stages: [],
      };

      const campaignSettings = {
        ...DEFAULT_LOYALTY_SETTINGS,
        campaignActive: true,
        campaignMultiplier: 2,
        campaignName: 'حملة العيد',
      };

      const breakdown = calculateDeliveryPointsBreakdown(mockShipment, mockCustomer, campaignSettings);
      expect(breakdown.basePoints).toBe(100);
      expect(breakdown.campaignBonusPoints).toBe(100); // 100 * (2 - 1) = 100
      expect(breakdown.totalPoints).toBe(200);
    });

    it('calculates points based on order pieces count (piecesCount * pointsPerPiece)', () => {
      const mockCustomer: Customer = {
        id: 'cust-103',
        name: 'نجلاء محمود',
        phone: '773334455',
        createdAt: '2026-01-01',
        lifetimePoints: 0,
      };

      const mockShipmentWithPieces: Shipment = {
        id: 'ship-103',
        customerId: 'cust-103',
        trackingNumber: 'TS-2026-103',
        customerName: 'نجلاء محمود',
        phone: '773334455',
        origin: 'الصين',
        destination: 'صنعاء',
        currentLocation: 'صنعاء',
        currentStage: 'تم التسليم بنجاح',
        currentStageNumber: 8,
        status: 'completed',
        createdAt: '2026-03-01',
        updatedAt: '2026-03-05',
        estimatedDelivery: '2026-03-05',
        piecesCount: 4, // 4 قطع
        controlMode: 'manual',
        stages: [],
      };

      const customSettings = {
        ...DEFAULT_LOYALTY_SETTINGS,
        pointsCalculationMode: 'per_piece' as const,
        pointsPerPiece: 50, // 50 نقطة لكل قطعة
      };

      // 4 pieces * 50 = 200 base points
      const breakdown = calculateDeliveryPointsBreakdown(mockShipmentWithPieces, mockCustomer, customSettings);
      expect(breakdown.piecesCount).toBe(4);
      expect(breakdown.pointsPerPiece).toBe(50);
      expect(breakdown.basePoints).toBe(200);
      expect(breakdown.totalPoints).toBe(200);
      expect(breakdown.calculationExplanation).toContain('4 قطعة');
      expect(breakdown.calculationExplanation).toContain('50 نقطة');
    });

    it('supports fixed order calculation mode when configured', () => {
      const mockCustomer: Customer = {
        id: 'cust-104',
        name: 'ريم صالح',
        phone: '775556677',
        createdAt: '2026-01-01',
        lifetimePoints: 0,
      };

      const mockShipment: Shipment = {
        id: 'ship-104',
        customerId: 'cust-104',
        trackingNumber: 'TS-2026-104',
        customerName: 'ريم صالح',
        phone: '775556677',
        origin: 'الرياض',
        destination: 'عدن',
        currentLocation: 'عدن',
        currentStage: 'تم التسليم بنجاح',
        currentStageNumber: 8,
        status: 'completed',
        createdAt: '2026-03-01',
        updatedAt: '2026-03-05',
        estimatedDelivery: '2026-03-05',
        piecesCount: 10,
        controlMode: 'manual',
        stages: [],
      };

      const fixedSettings = {
        ...DEFAULT_LOYALTY_SETTINGS,
        pointsCalculationMode: 'fixed_order' as const,
        pointsPerDelivery: 150,
      };

      const breakdown = calculateDeliveryPointsBreakdown(mockShipment, mockCustomer, fixedSettings);
      expect(breakdown.basePoints).toBe(150);
      expect(breakdown.totalPoints).toBe(150);
      expect(breakdown.calculationExplanation).toContain('150 نقطة أساسية للطلب');
    });
  });

  describe('Codes Generation', () => {
    it('generates consistent referral code based on phone suffix', () => {
      const code = generateCustomerReferralCode('سارة', '771234567');
      expect(code).toBe('TOP-234567');
    });

    it('generates valid coupon voucher code format', () => {
      const voucher = generateRewardVoucherCode();
      expect(voucher.startsWith('TOP-REW-')).toBe(true);
      expect(voucher.length).toBeGreaterThan(10);
    });
  });
});
