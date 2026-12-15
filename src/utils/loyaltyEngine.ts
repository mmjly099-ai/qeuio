import {
  Customer,
  LoyaltyReward,
  LoyaltySettings,
  LoyaltyTier,
  LoyaltyTierId,
  PointsLedgerEntry,
  RewardRedemption,
  Shipment,
} from '../types';

export const DEFAULT_LOYALTY_TIERS: LoyaltyTier[] = [
  {
    id: 'bronze',
    nameAr: 'TOP Bronze البرونزي',
    nameEn: 'TOP Bronze',
    icon: 'Medal',
    badgeEmoji: '🥉',
    minPoints: 0,
    maxPoints: 999,
    bonusMultiplier: 0, // No extra bonus
    color: '#A77044',
    perks: ['كسب النقاط الأساسية على كل شحنة مستلمة', 'استبدال النقاط بقسائم خصم', 'كود إحالة شخصي ومكافآت الأصدقاء'],
  },
  {
    id: 'silver',
    nameAr: 'TOP Silver الفضي',
    nameEn: 'TOP Silver',
    icon: 'Award',
    badgeEmoji: '🥈',
    minPoints: 1000,
    maxPoints: 2999,
    bonusMultiplier: 0.1, // +10% points bonus
    color: '#8E9AAF',
    perks: ['+10% نقاط إضافية على كل شحنة مستلمة', 'أولوية في معالجة طلبات الاستبدال', 'إشعارات حصرية بالعروض الموسمية'],
  },
  {
    id: 'gold',
    nameAr: 'TOP Gold الذهبي',
    nameEn: 'TOP Gold',
    icon: 'Crown',
    badgeEmoji: '🥇',
    minPoints: 3000,
    maxPoints: 5999,
    bonusMultiplier: 0.2, // +20% points bonus
    color: '#C5A059',
    perks: ['+20% نقاط إضافية على كل شحنة مستلمة', 'قسائم مكافآت حصرية للمستوى الذهبي', 'أولوية في التوصيل السريع والدعم الفني'],
  },
  {
    id: 'vip',
    nameAr: 'TOP VIP الماسي',
    nameEn: 'TOP VIP',
    icon: 'Sparkles',
    badgeEmoji: '💎',
    minPoints: 6000,
    maxPoints: null,
    bonusMultiplier: 0.3, // +30% points bonus
    color: '#1A3668',
    perks: ['+30% نقاط إضافية فائقة على كل شحنة', 'خدمة عملاء VIP مخصصة وتوصيل أولوية قصوى', 'شحن مجاني وهدايا خاصة في المناسبات'],
  },
];

export const DEFAULT_LOYALTY_SETTINGS: LoyaltySettings = {
  enabled: false,
  programName: 'TOP POINTS',
  programTagline: 'كل طلب تستلمينه... يقربك أكثر من مكافأتك 🎁',
  pointsCalculationMode: 'per_piece',
  pointsPerPiece: 100,
  pointsPerDelivery: 100,
  pointsForFirstOrder: 100,
  pointsForReferralInviter: 300,
  pointsForReferralInvitee: 100,
  pointsForSocialShare: 30,
  campaignActive: false,
  campaignName: 'ضاعفي نقاطك هذا الأسبوع 🎁',
  campaignMultiplier: 2,
  campaignStartDate: '',
  campaignEndDate: '',
  tiers: DEFAULT_LOYALTY_TIERS,
};

export const INITIAL_DEMO_REWARDS: LoyaltyReward[] = [
  {
    id: 'rew-500',
    title: 'قسيمة خصم 500 ريال يمني',
    description: 'خصم مباشر 500 ريال يمني على فاتورة شحنتك أو طلبك القادم من Darp.',
    pointsCost: 500,
    discountValue: 500,
    rewardType: 'discount_voucher',
    isActive: true,
    totalRedeemedCount: 14,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rew-1000',
    title: 'قسيمة خصم 1,000 ريال يمني',
    description: 'خصم ذهبي بقيمة 1,000 ريال يمني يطبق على إجمالي تكاليف الشحن والطلبات.',
    pointsCost: 1000,
    discountValue: 1000,
    rewardType: 'discount_voucher',
    isActive: true,
    totalRedeemedCount: 8,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rew-2000',
    title: 'قسيمة خصم كبرى 2,500 ريال يمني',
    description: 'مكافأة مميزة للعملاء الأوفياء توفر لك 2,500 ريال يمني عند الشراء والتوصيل.',
    pointsCost: 2000,
    discountValue: 2500,
    rewardType: 'discount_voucher',
    isActive: true,
    totalRedeemedCount: 5,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rew-3000',
    title: 'توصيل مجاني كامل للشحنة (Free Shipping)',
    description: 'إعفاء كامل من رسوم التوصيل المحلي داخل اليمن لأي شحنة من شحناتك.',
    pointsCost: 3000,
    discountValue: 3500,
    rewardType: 'free_shipping',
    isActive: true,
    totalRedeemedCount: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

/**
 * Determine a customer's loyalty tier based on lifetime points
 * Lifetime points NEVER decrease when points are redeemed, ensuring tier stability.
 */
export function calculateTier(lifetimePoints: number = 0, tiers: LoyaltyTier[] = DEFAULT_LOYALTY_TIERS): LoyaltyTier {
  const points = Math.max(0, lifetimePoints);
  const sortedTiers = [...tiers].sort((a, b) => (b.minPoints || 0) - (a.minPoints || 0));

  for (const tier of sortedTiers) {
    if (points >= tier.minPoints) {
      return tier;
    }
  }

  return sortedTiers[sortedTiers.length - 1] || DEFAULT_LOYALTY_TIERS[0];
}

/**
 * Calculate progress toward the next tier
 */
export function getNextTierInfo(
  lifetimePoints: number = 0,
  tiers: LoyaltyTier[] = DEFAULT_LOYALTY_TIERS
): {
  currentTier: LoyaltyTier;
  nextTier: LoyaltyTier | null;
  pointsNeeded: number;
  progressPercent: number;
} {
  const currentTier = calculateTier(lifetimePoints, tiers);
  const sortedAsc = [...tiers].sort((a, b) => a.minPoints - b.minPoints);
  const currentIndex = sortedAsc.findIndex((t) => t.id === currentTier.id);

  if (currentIndex === -1 || currentIndex >= sortedAsc.length - 1) {
    // Top VIP tier reached
    return {
      currentTier,
      nextTier: null,
      pointsNeeded: 0,
      progressPercent: 100,
    };
  }

  const nextTier = sortedAsc[currentIndex + 1];
  const pointsNeeded = Math.max(0, nextTier.minPoints - lifetimePoints);
  const tierSpan = nextTier.minPoints - currentTier.minPoints;
  const progressInTier = Math.max(0, lifetimePoints - currentTier.minPoints);
  const progressPercent = tierSpan > 0 ? Math.min(100, Math.round((progressInTier / tierSpan) * 100)) : 100;

  return {
    currentTier,
    nextTier,
    pointsNeeded,
    progressPercent,
  };
}

/**
 * Calculate customer points from ledger transactions (Source of Truth)
 */
export function computeCustomerPointsFromLedger(
  customerIdOrPhone: string,
  entries: PointsLedgerEntry[] = []
): {
  lifetimePoints: number;
  availablePoints: number;
  usedPoints: number;
  pendingPoints: number;
} {
  let lifetimePoints = 0;
  let availablePoints = 0;
  let usedPoints = 0;
  let pendingPoints = 0;

  const cleanTarget = customerIdOrPhone.replace(/\D/g, '').slice(-9);

  for (const entry of entries) {
    const entryCustId = entry.customerId;
    const entryPhoneClean = (entry.customerPhone || '').replace(/\D/g, '').slice(-9);

    const matches =
      entryCustId === customerIdOrPhone ||
      entry.customerPhone === customerIdOrPhone ||
      (cleanTarget && entryPhoneClean && (cleanTarget === entryPhoneClean || cleanTarget.endsWith(entryPhoneClean) || entryPhoneClean.endsWith(cleanTarget)));

    if (!matches) continue;

    if (entry.status === 'cancelled' || entry.status === 'expired') {
      continue;
    }

    if (entry.status === 'pending') {
      pendingPoints += Math.max(0, entry.points);
      continue;
    }

    if (entry.points > 0) {
      // Earning transaction
      lifetimePoints += entry.points;
      availablePoints += entry.points;
    } else if (entry.points < 0) {
      // Deduction or Redemption
      const absCost = Math.abs(entry.points);
      usedPoints += absCost;
      availablePoints = Math.max(0, availablePoints - absCost);
    }
  }

  return {
    lifetimePoints,
    availablePoints: Math.max(0, availablePoints),
    usedPoints,
    pendingPoints,
  };
}

/**
 * Check whether delivery points have already been awarded for a specific shipment (Idempotency)
 */
export function isDeliveryRewardAlreadyAwarded(
  shipmentId: string,
  customerPhoneOrId: string,
  ledgerEntries: PointsLedgerEntry[] = [],
  orderId?: string
): boolean {
  const cleanPhone = customerPhoneOrId.replace(/\D/g, '').slice(-9);

  return ledgerEntries.some((entry) => {
    if (entry.type !== 'delivery_reward') return false;
    if (entry.status === 'cancelled') return false;

    const entryOrderId = (entry as any).orderId as string | undefined;
    if (orderId && entry.shipmentId === shipmentId) {
      if (entryOrderId && entryOrderId !== orderId) {
        return false;
      }
      if (
        entryOrderId === orderId ||
        entry.referenceId === `delivery-reward-${shipmentId}-${orderId}`
      ) {
        return true;
      }
    }

    const entryClean = (entry.customerPhone || '').replace(/\D/g, '').slice(-9);
    const customerMatches =
      entry.customerId === customerPhoneOrId ||
      entry.customerPhone === customerPhoneOrId ||
      Boolean(
        cleanPhone &&
          entryClean &&
          (cleanPhone === entryClean ||
            cleanPhone.endsWith(entryClean) ||
            entryClean.endsWith(cleanPhone))
      );

    // Check direct shipmentId match scoped to THIS customer
    if (entry.shipmentId === shipmentId && customerMatches) {
      return true;
    }

    // Check referenceId idempotency key without bleeding into sibling customers
    if (entry.referenceId) {
      if (entry.referenceId === `delivery-reward-${shipmentId}`) {
        return customerMatches || !entry.customerPhone;
      }
      if (cleanPhone && entry.referenceId === `delivery-reward-${shipmentId}-${cleanPhone}`) {
        return true;
      }
      if (customerPhoneOrId && entry.referenceId === `delivery-reward-${shipmentId}-${customerPhoneOrId}`) {
        return true;
      }
      if (orderId && entry.referenceId === `delivery-reward-${shipmentId}-${orderId}`) {
        return true;
      }
    }

    return false;
  });
}

/**
 * Calculate points to award upon delivery, taking into account:
 * - Number of pieces in the order (e.g. 3 pieces)
 * - Calculation mode: per-piece (e.g. 50 pts/piece) or fixed per delivery (e.g. 100 pts)
 * - Customer's current tier bonus (e.g. +20% for Gold)
 * - Active seasonal double points campaign (e.g. 2x multiplier)
 */
export function calculateDeliveryPointsBreakdown(
  shipment: Shipment,
  customer: Customer,
  settings: LoyaltySettings = DEFAULT_LOYALTY_SETTINGS,
  customerPieceCount?: number
): {
  basePoints: number;
  piecesCount: number;
  pointsPerPiece: number;
  tierBonusPoints: number;
  campaignMultiplier: number;
  campaignBonusPoints: number;
  totalPoints: number;
  tier: LoyaltyTier;
  calculationExplanation: string;
} {
  const tier = calculateTier(customer.lifetimePoints || 0, settings.tiers);

  // 1. Determine number of pieces for this customer / delivery
  let pieces = customerPieceCount;
  if (!pieces || pieces <= 0) {
    if (shipment.additionalCustomers && shipment.additionalCustomers.length > 0) {
      const normDigits = (val?: string) => (val || '').replace(/\D/g, '').replace(/^00/, '');
      const custDigits = normDigits(customer.phone);
      const match = shipment.additionalCustomers.find((c) => {
        if (c.id === customer.id) return true;
        const cDigits = normDigits(c.phone);
        if (!custDigits || !cDigits) return false;
        if (cDigits === custDigits) return true;
        return custDigits.length >= 7 && cDigits.length >= 7 && cDigits.slice(-9) === custDigits.slice(-9);
      });
      if (match?.itemsCount && match.itemsCount > 0) {
        pieces = match.itemsCount;
      }
    }
  }
  if (!pieces || pieces <= 0) {
    pieces = shipment.piecesCount;
  }
  const effectivePieces = Math.max(1, pieces || 1);
  const mode = settings.pointsCalculationMode || 'per_piece';
  const pointsPerPiece = settings.pointsPerPiece !== undefined ? settings.pointsPerPiece : 50;

  let basePoints = 0;
  let piecesExplanation = '';

  if (mode === 'per_piece') {
    basePoints = effectivePieces * pointsPerPiece;
    piecesExplanation = `${effectivePieces} قطعة × ${pointsPerPiece} نقطة = ${basePoints} نقطة أساسية`;
  } else {
    basePoints = settings.pointsPerDelivery || 100;
    piecesExplanation = `${basePoints} نقطة أساسية للطلب`;
  }

  // Check seasonal campaign
  let campaignMultiplier = 1;
  let campaignBonusPoints = 0;
  if (settings.campaignActive && (settings.campaignMultiplier || 1) > 1) {
    campaignMultiplier = settings.campaignMultiplier || 2;
    campaignBonusPoints = basePoints * (campaignMultiplier - 1);
  }

  // Tier bonus
  const tierBonusRate = tier.bonusMultiplier || 0;
  const tierBonusPoints = Math.round(basePoints * tierBonusRate);

  const totalPoints = basePoints + campaignBonusPoints + tierBonusPoints;

  let explanation = piecesExplanation;
  if (tierBonusPoints > 0) {
    explanation += ` + ${tierBonusPoints} نقطة إضافية (${tier.nameAr})`;
  }
  if (campaignBonusPoints > 0) {
    explanation += ` + ${campaignBonusPoints} نقطة مضاعفة الحملة (${settings.campaignName || 'حملة موسمية'})`;
  }
  explanation += ` = ${totalPoints} نقطة 🎁`;

  return {
    basePoints,
    piecesCount: effectivePieces,
    pointsPerPiece,
    tierBonusPoints,
    campaignMultiplier,
    campaignBonusPoints,
    totalPoints,
    tier,
    calculationExplanation: explanation,
  };
}

/**
 * Generate a referral code for a customer (e.g. TOP-771234 or TOP-AHMED)
 */
export function generateCustomerReferralCode(customerName: string, phone: string): string {
  const cleanPhone = (phone || '').replace(/\D/g, '').slice(-6);
  if (cleanPhone && cleanPhone.length >= 4) {
    return `TOP-${cleanPhone}`;
  }
  const randomPart = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `TOP-${randomPart}`;
}

/**
 * Generate a unique coupon voucher code for a redeemed reward
 */
export function generateRewardVoucherCode(): string {
  const randomDigits = Math.floor(1000 + Math.random() * 9000);
  const randomLetters = Math.random().toString(36).substring(2, 4).toUpperCase();
  return `TOP-REW-${randomDigits}${randomLetters}`;
}
