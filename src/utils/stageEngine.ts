import {
  Shipment,
  ShipmentStage,
  ShipmentEvent,
  ShipmentNotification,
  StoreSettings,
  ShipmentStatus,
  ShipmentCustomer,
  ShipmentOrder,
} from '../types';
import { DEFAULT_STAGE_CONFIG, ROUTE_STATIONS_COORDINATES, generateDefaultStagesForShipment } from '../data/initialData';

export interface StageUpdateResult {
  updatedShipment: Shipment;
  newEvent?: ShipmentEvent;
  newNotification?: ShipmentNotification;
  events?: ShipmentEvent[];
  notifications?: ShipmentNotification[];
  hasChanged: boolean;
}

export interface ManualStageUpdateOptions {
  silent?: boolean;
  notificationsDisabled?: boolean;
  forceManualMode?: boolean;
  preserveAutoMode?: boolean;
  excludedCustomerIds?: string[];
  smartExcludeCustomized?: boolean;
  targetCustomerIds?: string[];
  settings?: StoreSettings;
  force?: boolean;
}

/**
 * Strictly blocks all delay notifications and any leaked "يوسف الضبياني" delay alert
 * from being created, saved, synced, or displayed.
 */
export function isForbiddenDelayNotification(
  notification: Partial<ShipmentNotification> | null | undefined
): boolean {
  if (!notification) return false;
  if (notification.type === 'delay') return true;
  if (typeof notification.id === 'string' && /^notif-delay/i.test(notification.id)) return true;
  if (typeof notification.notificationKey === 'string' && /delay/i.test(notification.notificationKey)) return true;
  const text = `${notification.title || ''} ${notification.message || ''}`;
  if (/يوسف\s*الضبياني|الضبياني/.test(text)) return true;
  if (/تأخير\s*(?:لوجستي|طلب|الشحنة|طرد)|تنبيه\s*:?\s*تأخير|وجود\s*تأخير/i.test(text)) return true;
  return false;
}

/**
 * Detects notifications or customer-visible timeline events that expose customer names,
 * phone numbers, exclusion lists/counts, or stealth admin operations.
 */
export function isPrivacyLeakingAlert(
  item: {
    title?: string;
    message?: string;
    description?: string;
    createdBy?: string;
    isPrivateAdmin?: boolean;
  } | null | undefined
): boolean {
  if (!item) return false;
  if (item.isPrivateAdmin === true) return true;
  const text = `${item.title || ''} ${item.message || ''} ${item.description || ''}`;
  if (!text.trim() && !item.createdBy) return false;

  if (/مع\s*استثناء\s*\d*\s*عميل/.test(text)) return true;
  if (/والاحتفاظ\s*بمراحلهم/.test(text)) return true;
  if (/المُستثن(?:ون|ين)|العملاء\s*المستثن/.test(text)) return true;
  if (/(?:طرد|لطرد|بطرد)\s*العميل|تأخير\s*في\s*طرد/.test(text)) return true;
  if (/إرجاع\s*صامت|بدون\s*إشعارات|بصمت\s*بدون/.test(text)) return true;
  if (/للعميل\s*\([^)]+\)|والمستلم\s*\([^)]+\)/.test(text)) return true;
  if (item.createdBy && /العميل\s*\(\s*[\+\d\s\-]{6,}\s*\)/.test(item.createdBy)) return true;
  return false;
}

/**
 * Checks whether a customer inside a consolidated shipment has an independent/customized
 * state that the smart engine should suggest or enforce excluding from bulk/auto transitions.
 */
export function shouldSmartExcludeCustomer(customer: ShipmentCustomer): {
  exclude: boolean;
  reason?: string;
} {
  if (!customer) return { exclude: false };
  if (customer.isExceptionalOverride) {
    return {
      exclude: true,
      reason: customer.exceptionalNote || customer.excludeReason || `تحديث فردي استثنائي (#${customer.currentStageNumber || 1})`,
    };
  }
  if (customer.isDelivered || customer.status === 'completed') {
    return { exclude: true, reason: customer.excludeReason || 'تم التسليم مسبقاً' };
  }
  if (customer.status === 'delayed') {
    return { exclude: true, reason: customer.excludeReason || 'طرد متأخر' };
  }
  if (customer.status === 'paused') {
    return { exclude: true, reason: customer.excludeReason || 'متوقف مؤقتاً' };
  }
  if (customer.excludeFromAutoSync || customer.isStageCustomized) {
    return {
      exclude: true,
      reason: customer.excludeReason || `مرحلة مخصصة (#${customer.currentStageNumber || 1})`,
    };
  }
  return { exclude: false };
}

function resolveDestinationCoordinates(
  destination?: string,
  fallbackCoords?: [number, number]
): [number, number] {
  const d = (destination || '').toLowerCase();
  if (d.includes('عدن') || d.includes('aden')) return [12.7855, 45.0187];
  if (d.includes('تعز') || d.includes('taiz')) return [13.5789, 44.0187];
  if (d.includes('المكلا') || d.includes('mukalla')) return [14.5425, 49.1242];
  if (d.includes('الحديدة') || d.includes('hodeidah')) return [14.7978, 42.9545];
  if (d.includes('إب') || d.includes('ibb')) return [13.9759, 44.1709];
  if (d.includes('صنعاء') || d.includes('sanaa')) return [15.3464, 44.1689];
  return fallbackCoords && fallbackCoords.length === 2 ? fallbackCoords : [15.3464, 44.1689];
}

function getSafeStageNameForNumber(
  rawStageName: string | undefined,
  stageNumber: number,
  isDelivered: boolean,
  fallbackStageName: string
): string {
  if (isDelivered) return 'تم التسليم بنجاح';
  const trimmed = rawStageName?.trim();
  if (!trimmed || trimmed === 'تم التسليم بنجاح') {
    return fallbackStageName;
  }
  const pointsElsewhere = DEFAULT_STAGE_CONFIG.some(
    (cfg) => cfg.stageName === trimmed && cfg.stageNumber !== stageNumber
  );
  return pointsElsewhere ? fallbackStageName : trimmed;
}

/**
 * Builds or updates a complete 8-stage timeline array for an individual consolidated order/customer,
 * enforcing unified StoreSettings stage durations and identical stage start/end timestamps when unified.
 */
export function buildCustomerStagesFromStageNumber(
  baseStages: ShipmentStage[] | undefined,
  targetStageNumber: number,
  targetStatus: ShipmentStatus = 'current',
  prevStages?: ShipmentStage[],
  nowIso: string = new Date().toISOString(),
  origin: string = 'Shenzhen, China',
  destination: string = 'صنعاء، اليمن',
  isDelivered?: boolean,
  settings?: StoreSettings
): ShipmentStage[] {
  const referenceStages =
    (baseStages && baseStages.length > 0 ? baseStages : undefined) ||
    (prevStages && prevStages.length > 0 ? prevStages : undefined) ||
    generateDefaultStagesForShipment(origin, destination, targetStageNumber, nowIso, settings?.defaultStageDurations);

  const prevByNum = new Map<number, ShipmentStage>();
  if (Array.isArray(prevStages)) {
    for (const ps of prevStages) {
      if (ps && typeof ps.stageNumber === 'number') {
        prevByNum.set(ps.stageNumber, ps);
      }
    }
  }

  const nowMs = !isNaN(new Date(nowIso).getTime()) ? new Date(nowIso).getTime() : Date.now();
  const isFinalCompleted = Boolean(
    isDelivered === true ||
      targetStatus === 'completed' ||
      (targetStageNumber >= 8 &&
        targetStatus !== 'paused' &&
        targetStatus !== 'delayed' &&
        targetStatus !== 'current')
  );
  const clampedTarget = isFinalCompleted ? 8 : Math.max(1, Math.min(8, targetStageNumber || 1));
  const isDelayed = targetStatus === 'delayed' && !isFinalCompleted;
  const isPaused = targetStatus === 'paused' && !isFinalCompleted;

  return referenceStages.map((s) => {
    const prev = prevByNum.get(s.stageNumber);
    const configuredDuration =
      settings?.defaultStageDurations?.[s.stageNumber] ?? s.durationDays ?? 1;
    const stageDurationMs = Math.max(0.00001, configuredDuration) * 86400000;
    const destCoords =
      s.stageNumber === 8 && destination
        ? resolveDestinationCoordinates(destination, s.coordinates)
        : s.coordinates;
    const stageLocation =
      s.stageNumber === 8 && destination && destination.trim()
        ? destination.trim()
        : s.location;

    const baseStage: ShipmentStage = {
      ...s,
      durationDays: configuredDuration,
      location: stageLocation,
      coordinates: destCoords,
      latitude: destCoords?.[0] ?? s.latitude,
      longitude: destCoords?.[1] ?? s.longitude,
    };

    if (s.stageNumber < clampedTarget || (isFinalCompleted && s.stageNumber <= clampedTarget)) {
      return {
        ...baseStage,
        status: 'completed' as const,
        startedAt: s.startedAt || prev?.startedAt || nowIso,
        completedAt: s.completedAt || prev?.completedAt || nowIso,
        estimatedAt: s.estimatedAt || prev?.estimatedAt || nowIso,
      };
    }

    if (s.stageNumber === clampedTarget) {
      const stageStatus: ShipmentStatus = isFinalCompleted
        ? 'completed'
        : isDelayed
        ? 'delayed'
        : isPaused
        ? 'paused'
        : 'current';
      return {
        ...baseStage,
        status: stageStatus,
        startedAt: s.startedAt || prev?.startedAt || nowIso,
        completedAt: isFinalCompleted ? (s.completedAt || prev?.completedAt || nowIso) : null,
        estimatedAt:
          s.estimatedAt ||
          prev?.estimatedAt ||
          new Date(nowMs + stageDurationMs).toISOString(),
      };
    }

    return {
      ...baseStage,
      status: 'pending' as const,
      startedAt: null,
      completedAt: null,
      estimatedAt: s.estimatedAt || null,
    };
  });
}

/**
 * Generates unified, deterministic 8-stage timeline timestamps from a single master stage transition
 * so the Master Shipment and every linked customer order share identical startedAt/estimatedAt/completedAt/durationDays.
 */
export function buildUnifiedTimelineStages(
  baseStages: ShipmentStage[] | undefined,
  targetStageNumber: number,
  targetStatus: ShipmentStatus,
  settings: StoreSettings | undefined,
  stageEnteredAtIso: string,
  origin: string,
  destination: string,
  isDelivered: boolean
): ShipmentStage[] {
  const referenceStages =
    (baseStages && baseStages.length > 0 ? baseStages : undefined) ||
    generateDefaultStagesForShipment(origin, destination, targetStageNumber, stageEnteredAtIso, settings?.defaultStageDurations);

  const enteredMs = !isNaN(new Date(stageEnteredAtIso).getTime())
    ? new Date(stageEnteredAtIso).getTime()
    : Date.now();
  const clampedTarget = isDelivered ? 8 : Math.max(1, Math.min(8, targetStageNumber || 1));
  const isDelayed = targetStatus === 'delayed' && !isDelivered;
  const isPaused = targetStatus === 'paused' && !isDelivered;

  return referenceStages.map((s) => {
    const durationDays =
      settings?.defaultStageDurations?.[s.stageNumber] ??
      s.durationDays ??
      DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === s.stageNumber)?.durationDays ??
      1;
    const durationMs = Math.max(0.00001, durationDays) * 86400000;
    const destCoords =
      s.stageNumber === 8 && destination
        ? resolveDestinationCoordinates(destination, s.coordinates)
        : s.coordinates;
    const stageLocation =
      s.stageNumber === 8 && destination && destination.trim()
        ? destination.trim()
        : s.location;

    const common: ShipmentStage = {
      ...s,
      durationDays,
      location: stageLocation,
      coordinates: destCoords,
      latitude: destCoords?.[0] ?? s.latitude,
      longitude: destCoords?.[1] ?? s.longitude,
    };

    if (s.stageNumber < clampedTarget || (isDelivered && s.stageNumber <= clampedTarget)) {
      return {
        ...common,
        status: 'completed' as const,
        startedAt: s.startedAt || stageEnteredAtIso,
        completedAt: s.completedAt || stageEnteredAtIso,
        estimatedAt: s.estimatedAt || stageEnteredAtIso,
      };
    }

    if (s.stageNumber === clampedTarget) {
      const stageStatus: ShipmentStatus = isDelivered
        ? 'completed'
        : isDelayed
        ? 'delayed'
        : isPaused
        ? 'paused'
        : 'current';
      return {
        ...common,
        status: stageStatus,
        startedAt: stageEnteredAtIso,
        completedAt: isDelivered ? stageEnteredAtIso : null,
        estimatedAt: new Date(enteredMs + durationMs).toISOString(),
      };
    }

    return {
      ...common,
      status: 'pending' as const,
      startedAt: null,
      completedAt: null,
      estimatedAt: null,
    };
  });
}

/**
 * Exact personalized stage update message format:
 * "مرحباً {name}، تم تحديث حالة طلبك رقم {orderNumber}، طلبك الآن في مرحلة {stageName}."
 */
export function buildPersonalizedStageNotificationMessage(
  customerName: string,
  orderNumber: string,
  stageName: string
): string {
  const safeName = (customerName || 'عميلنا العزيز').trim();
  const safeOrder = (orderNumber || '---').trim();
  const safeStage = (stageName || 'تجهيز الطلب').trim();
  return `مرحباً ${safeName}، تم تحديث حالة طلبك رقم ${safeOrder}، طلبك الآن في مرحلة ${safeStage}.`;
}

/**
 * Normalizes and builds explicit linked ShipmentOrder records for the primary customer AND
 * every consolidated additional customer inside a master shipment without losing existing IDs or data.
 */
export function ensureConsolidatedOrders(
  shipment: Shipment,
  settings?: StoreSettings
): ShipmentOrder[] {
  if (!shipment || !shipment.id) return [];

  const existingByKey = new Map<string, ShipmentOrder>();
  if (Array.isArray(shipment.orders)) {
    for (const ord of shipment.orders) {
      if (ord.orderId) existingByKey.set(ord.orderId, ord);
      if (ord.customerId) existingByKey.set(`cust:${ord.customerId}`, ord);
    }
  }

  const masterStages =
    shipment.stages && shipment.stages.length > 0
      ? shipment.stages
      : generateDefaultStagesForShipment(
          shipment.origin || 'Shenzhen, China',
          shipment.destination || 'صنعاء، اليمن',
          shipment.currentStageNumber || 1,
          shipment.createdAt || new Date().toISOString(),
          settings?.defaultStageDurations
        );

  const nowIso = shipment.updatedAt || shipment.createdAt || new Date().toISOString();
  const result: ShipmentOrder[] = [];

  const masterStageNum =
    shipment.status === 'completed'
      ? 8
      : Math.max(1, Math.min(8, Number(shipment.currentStageNumber || 1)));

  // 1. Primary customer order (honors primaryOrderOverride if individually overridden)
  const primaryCustomerId =
    shipment.customerId || `cust-primary-${shipment.id}`;
  const existingPrimaryOrder =
    (shipment.orderId ? existingByKey.get(shipment.orderId) : undefined) ||
    existingByKey.get(`cust:${primaryCustomerId}`);
  const primaryOrderId =
    shipment.orderId || existingPrimaryOrder?.orderId || `ord-${shipment.id}-primary`;
  const primaryOrderNumber =
    shipment.customerOrderNumber ||
    shipment.orderNumber ||
    existingPrimaryOrder?.orderNumber ||
    `ORD-${shipment.trackingNumber}-1`;

  const primaryOverride =
    shipment.primaryOrderOverride && shipment.primaryOrderOverride.isExceptionalOverride
      ? shipment.primaryOrderOverride
      : null;

  const primaryIsDelivered = primaryOverride
    ? Boolean(primaryOverride.isDelivered || primaryOverride.status === 'completed')
    : shipment.status === 'completed';
  const primaryStageNum = primaryOverride
    ? primaryIsDelivered
      ? 8
      : Math.max(1, Math.min(8, Number(primaryOverride.currentStageNumber || masterStageNum)))
    : masterStageNum;
  const primaryStatus: ShipmentStatus = primaryOverride
    ? primaryIsDelivered
      ? 'completed'
      : primaryOverride.status || 'current'
    : shipment.status || 'current';
  const primaryStages =
    primaryOverride && primaryOverride.stages && primaryOverride.stages.length === 8
      ? primaryOverride.stages
      : masterStages;
  const primaryActiveStage =
    primaryStages.find((st) => st.stageNumber === primaryStageNum) ||
    primaryStages[primaryStageNum - 1];
  const primaryDuration =
    settings?.defaultStageDurations?.[primaryStageNum] ??
    primaryActiveStage?.durationDays ??
    1;
  const primaryStageCfg =
    DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === primaryStageNum) ||
    DEFAULT_STAGE_CONFIG[0];

  result.push({
    id: primaryOrderId,
    orderId: primaryOrderId,
    shipmentId: shipment.id,
    masterTrackingNumber: shipment.trackingNumber,
    customerId: primaryCustomerId,
    customerName: shipment.customerName || 'عميل Darp',
    customerPhone: shipment.phone || '',
    orderNumber: primaryOrderNumber,
    isPrimary: true,
    currentStageNumber: primaryStageNum,
    currentStage: primaryIsDelivered
      ? 'تم التسليم بنجاح'
      : primaryOverride
      ? getSafeStageNameForNumber(primaryOverride.currentStage, primaryStageNum, primaryIsDelivered, primaryStageCfg.stageName)
      : shipment.currentStage,
    status: primaryStatus,
    stages: primaryStages,
    stageStartedAt: primaryActiveStage?.startedAt || primaryOverride?.stageStartedAt || shipment.stageStartedAt || nowIso,
    stageEstimatedAt: primaryActiveStage?.estimatedAt ?? primaryOverride?.stageEstimatedAt ?? shipment.stageEstimatedAt ?? null,
    stageCompletedAt: primaryActiveStage?.completedAt || null,
    stageDurationDays: primaryDuration,
    isDelivered: primaryIsDelivered,
    deliveryDate: primaryIsDelivered
      ? primaryOverride?.deliveryDate || shipment.deliveryDate || shipment.deliveredAt
      : undefined,
    orderLocation: shipment.orderLocation || shipment.destination,
    shipmentSource: shipment.shipmentSource || shipment.orderWebsite,
    itemsCount: shipment.piecesCount,
    totalAmount: shipment.totalAmount ?? shipment.originalOrderPrice,
    paidAmount: shipment.paidAmount,
    remainingAmount: shipment.remainingAmount,
    ...(primaryOverride
      ? {
          isExceptionalOverride: true,
          exceptionalOverrideAt: primaryOverride.exceptionalOverrideAt,
          exceptionalOverrideBy: primaryOverride.exceptionalOverrideBy,
          exceptionalNote: primaryOverride.exceptionalNote,
          excludeFromAutoSync: true,
          excludeReason: primaryOverride.excludeReason,
        }
      : {}),
    differsFromMasterStage: primaryStageNum !== masterStageNum,
    createdAt: existingPrimaryOrder?.createdAt || shipment.createdAt || nowIso,
    updatedAt: primaryOverride?.updatedAt || nowIso,
  });

  // 2. Consolidated additional customer orders
  const subs = shipment.additionalCustomers || [];
  subs.forEach((sub, idx) => {
    const custId = sub.id || `cust-${shipment.id}-sub-${idx + 2}`;
    const existingSubOrder =
      (sub.orderId ? existingByKey.get(sub.orderId) : undefined) ||
      existingByKey.get(`cust:${custId}`);
    const orderId = sub.orderId || existingSubOrder?.orderId || `ord-${shipment.id}-${custId}`;
    const orderNumber =
      sub.customerOrderNumber ||
      existingSubOrder?.orderNumber ||
      `ORD-${shipment.trackingNumber}-${idx + 2}`;

    const isCustDelivered = Boolean(
      sub.isDelivered || sub.status === 'completed'
    );
    const subStageNum = isCustDelivered
      ? 8
      : Math.max(1, Math.min(8, Number(sub.currentStageNumber || masterStageNum)));
    const subStatus: ShipmentStatus = isCustDelivered
      ? 'completed'
      : sub.status || (shipment.status === 'completed' ? 'current' : shipment.status || 'current');
    const subStages =
      sub.stages && sub.stages.length === 8
        ? sub.stages
        : buildCustomerStagesFromStageNumber(
            masterStages,
            subStageNum,
            subStatus,
            sub.stages,
            sub.updatedAt || nowIso,
            shipment.origin,
            sub.orderLocation || sub.deliveryAddress || shipment.destination,
            isCustDelivered,
            settings
          );
    const subActiveStage =
      subStages.find((st) => st.stageNumber === subStageNum) ||
      subStages[subStageNum - 1];
    const subDuration =
      settings?.defaultStageDurations?.[subStageNum] ??
      subActiveStage?.durationDays ??
      1;
    const stageCfg =
      DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === subStageNum) ||
      DEFAULT_STAGE_CONFIG[0];

    result.push({
      id: orderId,
      orderId,
      shipmentId: shipment.id,
      masterTrackingNumber: shipment.trackingNumber,
      customerId: custId,
      customerName: sub.name || `عميل #${idx + 2}`,
      customerPhone: sub.phone || '',
      orderNumber,
      isPrimary: false,
      currentStageNumber: subStageNum,
      currentStage: isCustDelivered
        ? 'تم التسليم بنجاح'
        : getSafeStageNameForNumber(sub.currentStage, subStageNum, isCustDelivered, stageCfg.stageName),
      status: subStatus,
      stages: subStages,
      stageStartedAt: subActiveStage?.startedAt || nowIso,
      stageEstimatedAt: subActiveStage?.estimatedAt || null,
      stageCompletedAt: subActiveStage?.completedAt || null,
      stageDurationDays: subDuration,
      isDelivered: isCustDelivered,
      deliveryDate: isCustDelivered ? sub.deliveryDate || sub.updatedAt : undefined,
      orderLocation: sub.orderLocation || sub.deliveryAddress || shipment.destination,
      shipmentSource: sub.shipmentSource || sub.orderWebsite,
      packageDetails: sub.packageDetails,
      itemsCount: sub.itemsCount,
      totalAmount: sub.totalAmount ?? sub.originalOrderPrice,
      paidAmount: sub.paidAmount,
      remainingAmount: sub.remainingAmount,
      notes: sub.notes,
      ...(sub.isExceptionalOverride ? { isExceptionalOverride: true } : {}),
      ...(sub.exceptionalOverrideAt ? { exceptionalOverrideAt: sub.exceptionalOverrideAt } : {}),
      ...(sub.exceptionalOverrideBy ? { exceptionalOverrideBy: sub.exceptionalOverrideBy } : {}),
      ...(sub.exceptionalNote ? { exceptionalNote: sub.exceptionalNote } : {}),
      ...(sub.excludeFromAutoSync ? { excludeFromAutoSync: true } : {}),
      ...(sub.excludeReason ? { excludeReason: sub.excludeReason } : {}),
      differsFromMasterStage: subStageNum !== masterStageNum,
      createdAt: existingSubOrder?.createdAt || shipment.createdAt || nowIso,
      updatedAt: sub.updatedAt || nowIso,
    });
  });

  return result;
}

export function computeConsolidatedSyncStatus(
  masterStageNumber: number,
  orders: ShipmentOrder[],
  masterStatus?: ShipmentStatus
): 'synced' | 'partial' | 'out_of_sync' {
  if (!orders || orders.length === 0) return 'synced';
  const masterStage = Math.max(1, Math.min(8, Number(masterStageNumber || 1)));
  const divergent = orders.filter(
    (ord) =>
      ord.currentStageNumber !== masterStage ||
      Boolean(ord.differsFromMasterStage) ||
      Boolean(ord.isExceptionalOverride) ||
      (masterStatus
        ? ord.status !== masterStatus
        : ord.status === 'delayed' || ord.status === 'paused')
  );
  if (divergent.length === 0) return 'synced';
  if (divergent.length < orders.length) return 'partial';
  return 'out_of_sync';
}

/**
 * Generates isolated per-customer notifications — each notification carries ONLY one customer's
 * name, orderId, orderNumber, targetCustomerId, and targetCustomerPhone, with zero sibling leakage.
 */
export function buildPerCustomerNotificationSpecs(
  shipment: Shipment,
  orders: ShipmentOrder[],
  stageNumber: number,
  stageName: string,
  isFinalCompleted: boolean,
  nowIso: string,
  customNotes?: string
): ShipmentNotification[] {
  const displayStageName = isFinalCompleted ? 'تم التسليم بنجاح' : stageName;
  return orders.map((ord) => {
    const notificationKey = `ship-${shipment.id}-stage-${stageNumber}-${
      isFinalCompleted ? 'delivered' : 'active'
    }-cust-${ord.customerId}-ord-${ord.orderId}`;

    const message = customNotes
      ? `${buildPersonalizedStageNotificationMessage(ord.customerName, ord.orderNumber, displayStageName)} (${customNotes})`
      : buildPersonalizedStageNotificationMessage(
          ord.customerName,
          ord.orderNumber,
          displayStageName
        );

    return {
      id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}-${ord.orderId.slice(-4)}`,
      shipmentId: shipment.id,
      trackingNumber: shipment.trackingNumber,
      title: isFinalCompleted ? '🎉 تم تسليم طلبك' : '🔄 تحديث حالة طلبك',
      message,
      type: isFinalCompleted ? 'delivery' : 'stage_change',
      createdAt: nowIso,
      isRead: false,
      notificationKey,
      targetCustomerId: ord.customerId,
      targetCustomerPhone: ord.customerPhone,
      orderId: ord.orderId,
      orderNumber: ord.orderNumber,
      stageNumber,
      deliveryStatus: 'pending',
      retryCount: 0,
    };
  });
}

/**
 * Normalizes and snapshots an excluded sub-customer's state against the pre-update shipment stages
 * so master updates never erase their timeline, location, or status.
 */
function snapshotExcludedCustomer(
  customer: ShipmentCustomer,
  preUpdateBaseStages: ShipmentStage[] | undefined,
  shipment: Shipment,
  nowIso: string,
  pinExclusion: boolean
): ShipmentCustomer {
  const rawStageNum = Math.max(
    1,
    Math.min(8, Number(customer.currentStageNumber || shipment.currentStageNumber || 1))
  );
  const custStatus: ShipmentStatus = customer.isDelivered
    ? 'completed'
    : customer.status || (shipment.status === 'completed' ? 'current' : shipment.status || 'current');
  const isCustDelivered = Boolean(
    customer.isDelivered ||
      custStatus === 'completed' ||
      (rawStageNum >= 8 && custStatus !== 'paused' && custStatus !== 'delayed' && custStatus !== 'current')
  );
  const stageNum = isCustDelivered ? 8 : rawStageNum;
  const stageCfg =
    DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === stageNum) || DEFAULT_STAGE_CONFIG[0];

  const stages = buildCustomerStagesFromStageNumber(
    customer.stages && customer.stages.length === 8 ? customer.stages : preUpdateBaseStages,
    stageNum,
    isCustDelivered ? 'completed' : custStatus,
    customer.stages,
    customer.updatedAt || nowIso,
    shipment.origin,
    customer.orderLocation || customer.deliveryAddress || shipment.destination,
    isCustDelivered
  );

  return {
    ...customer,
    currentStageNumber: stageNum,
    currentStage: getSafeStageNameForNumber(
      customer.currentStage,
      stageNum,
      isCustDelivered,
      stageCfg.stageName
    ),
    status: isCustDelivered ? 'completed' : custStatus,
    isDelivered: isCustDelivered,
    stages,
    ...(pinExclusion
      ? {
          isStageCustomized: true,
          excludeFromAutoSync: true,
          excludeReason: customer.excludeReason || 'استثناء من تحديث الشحنة المجمعة',
        }
      : {}),
    updatedAt: customer.updatedAt || nowIso,
  };
}

/**
 * Projects a unified, internally-consistent Shipment view for a specific customer
 * (covering both primary/single shipments and consolidated sub-customers so header,
 * progress bar, 8-stage timeline, and interactive route map are always synchronized).
 */
export function resolveEffectiveShipmentForCustomer(
  shipment: Shipment,
  matchedCustomer?: ShipmentCustomer | null
): Shipment {
  if (!shipment) return shipment;
  const isPrimary =
    !matchedCustomer ||
    matchedCustomer.id === 'primary' ||
    (Boolean(shipment.customerId) && matchedCustomer.id === shipment.customerId);

  if (isPrimary) {
    const primaryOverride =
      shipment.primaryOrderOverride && shipment.primaryOrderOverride.isExceptionalOverride
        ? shipment.primaryOrderOverride
        : null;
    const hasPrimaryOverride = Boolean(primaryOverride || matchedCustomer?.isExceptionalOverride);
    const rawStageNumber = Math.max(
      1,
      Math.min(
        8,
        Number(
          matchedCustomer?.currentStageNumber ??
            primaryOverride?.currentStageNumber ??
            shipment.currentStageNumber ??
            1
        )
      )
    );
    const rawStatus =
      matchedCustomer?.status || primaryOverride?.status || shipment.status;
    const isDelivered = Boolean(
      matchedCustomer?.isDelivered ??
        primaryOverride?.isDelivered ??
        (rawStatus === 'completed' ||
          (!hasPrimaryOverride && (shipment.deliveredAt || shipment.deliveryDate)) ||
          (rawStageNumber >= 8 &&
            rawStatus !== 'paused' &&
            rawStatus !== 'delayed' &&
            rawStatus !== 'current'))
    );
    const effectiveStageNumber = isDelivered ? 8 : rawStageNumber;
    const effectiveStatus: ShipmentStatus = isDelivered
      ? 'completed'
      : rawStatus && rawStatus !== 'completed'
      ? rawStatus
      : 'current';
    const effectiveDestination =
      shipment.orderLocation ||
      matchedCustomer?.orderLocation ||
      matchedCustomer?.deliveryAddress ||
      shipment.destination;

    const sourceStages =
      matchedCustomer?.stages && matchedCustomer.stages.length === 8
        ? matchedCustomer.stages
        : primaryOverride?.stages && primaryOverride.stages.length === 8
        ? primaryOverride.stages
        : shipment.stages;

    const normalizedStages = buildCustomerStagesFromStageNumber(
      sourceStages,
      effectiveStageNumber,
      effectiveStatus,
      sourceStages,
      primaryOverride?.updatedAt || matchedCustomer?.updatedAt || shipment.updatedAt,
      shipment.origin,
      effectiveDestination,
      isDelivered
    );

    const activeStageObj =
      normalizedStages.find((s) => s.stageNumber === effectiveStageNumber) ||
      normalizedStages[effectiveStageNumber - 1];
    const stageCfg =
      DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === effectiveStageNumber) ||
      DEFAULT_STAGE_CONFIG[0];
    const stationCfg = ROUTE_STATIONS_COORDINATES.find(
      (st) => st.stageNumber === effectiveStageNumber
    );

    const effectiveCurrentStage = getSafeStageNameForNumber(
      matchedCustomer?.currentStage || primaryOverride?.currentStage || (hasPrimaryOverride ? undefined : shipment.currentStage),
      effectiveStageNumber,
      isDelivered,
      activeStageObj?.stageName || stageCfg.stageName
    );

    const effectiveLocation =
      effectiveStageNumber === 8
        ? effectiveDestination ||
          activeStageObj?.location ||
          stageCfg.location ||
          stationCfg?.location ||
          shipment.currentLocation
        : stageCfg.location ||
          stationCfg?.location ||
          activeStageObj?.location ||
          shipment.currentLocation;

    const effectiveCoords =
      effectiveStageNumber === 8
        ? shipment.destinationCoordinates ||
          resolveDestinationCoordinates(effectiveDestination, activeStageObj?.coordinates || stationCfg?.coordinates)
        : activeStageObj?.coordinates || stationCfg?.coordinates;

    const lastStage = normalizedStages[normalizedStages.length - 1];
    const effectiveEstimatedDelivery = isDelivered
      ? primaryOverride?.deliveryDate || shipment.deliveryDate || shipment.deliveredAt || shipment.estimatedDelivery
      : lastStage?.estimatedAt || shipment.estimatedDelivery;

    return {
      ...shipment,
      destination: effectiveDestination || shipment.destination,
      orderLocation: effectiveDestination || shipment.orderLocation,
      currentStageNumber: effectiveStageNumber,
      currentStage: effectiveCurrentStage,
      status: effectiveStatus,
      currentLocation: effectiveLocation,
      coordinates: effectiveCoords,
      latitude: effectiveCoords?.[0] ?? activeStageObj?.latitude,
      longitude: effectiveCoords?.[1] ?? activeStageObj?.longitude,
      stages: normalizedStages,
      estimatedDelivery: effectiveEstimatedDelivery,
      updatedAt: primaryOverride?.updatedAt || matchedCustomer?.updatedAt || shipment.updatedAt,
      deliveredAt: isDelivered
        ? primaryOverride?.deliveryDate || matchedCustomer?.deliveryDate || shipment.deliveredAt || shipment.deliveryDate || shipment.updatedAt
        : undefined,
      deliveryDate: isDelivered
        ? primaryOverride?.deliveryDate || matchedCustomer?.deliveryDate || shipment.deliveryDate || shipment.deliveredAt || shipment.updatedAt
        : undefined,
    };
  }

  const rawStageNumber = Math.max(
    1,
    Math.min(8, Number(matchedCustomer.currentStageNumber || shipment.currentStageNumber || 1))
  );

  const rawCustStatus = matchedCustomer.status;
  const isCustDelivered = Boolean(
    matchedCustomer.isDelivered ||
      rawCustStatus === 'completed' ||
      (rawStageNumber >= 8 &&
        rawCustStatus !== 'paused' &&
        rawCustStatus !== 'delayed' &&
        rawCustStatus !== 'current')
  );
  const effectiveStageNumber = isCustDelivered ? 8 : rawStageNumber;

  const effectiveStatus: ShipmentStatus = isCustDelivered
    ? 'completed'
    : rawCustStatus && rawCustStatus !== 'completed'
    ? rawCustStatus
    : shipment.status === 'completed'
    ? 'current'
    : shipment.status || 'current';

  const effectiveDestination =
    matchedCustomer.orderLocation ||
    matchedCustomer.deliveryAddress ||
    shipment.destination;

  const normalizedStages = buildCustomerStagesFromStageNumber(
    matchedCustomer.stages && matchedCustomer.stages.length > 0
      ? matchedCustomer.stages
      : shipment.stages,
    effectiveStageNumber,
    effectiveStatus,
    matchedCustomer.stages,
    matchedCustomer.updatedAt || shipment.updatedAt,
    shipment.origin,
    effectiveDestination,
    isCustDelivered
  );

  const activeStageObj =
    normalizedStages.find((s) => s.stageNumber === effectiveStageNumber) ||
    normalizedStages[effectiveStageNumber - 1];
  const stageCfg =
    DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === effectiveStageNumber) ||
    DEFAULT_STAGE_CONFIG[0];
  const stationCfg = ROUTE_STATIONS_COORDINATES.find(
    (st) => st.stageNumber === effectiveStageNumber
  );

  const effectiveCurrentStage = getSafeStageNameForNumber(
    matchedCustomer.currentStage,
    effectiveStageNumber,
    isCustDelivered,
    activeStageObj?.stageName || stageCfg.stageName
  );

  const effectiveLocation =
    effectiveStageNumber === 8
      ? effectiveDestination ||
        activeStageObj?.location ||
        stageCfg.location ||
        stationCfg?.location ||
        shipment.destination ||
        shipment.currentLocation
      : stageCfg.location ||
        stationCfg?.location ||
        activeStageObj?.location ||
        shipment.currentLocation;

  const effectiveCoords =
    effectiveStageNumber === 8
      ? resolveDestinationCoordinates(effectiveDestination, activeStageObj?.coordinates || stationCfg?.coordinates)
      : activeStageObj?.coordinates || stationCfg?.coordinates;

  const lastStage = normalizedStages[normalizedStages.length - 1];
  const effectiveEstimatedDelivery = isCustDelivered
    ? matchedCustomer.deliveryDate || matchedCustomer.updatedAt || shipment.estimatedDelivery
    : lastStage?.estimatedAt || shipment.estimatedDelivery;

  const effectiveOrderNumber =
    matchedCustomer.customerOrderNumber ||
    shipment.customerOrderNumber ||
    shipment.orderNumber;
  const effectiveSource =
    matchedCustomer.shipmentSource ||
    matchedCustomer.orderWebsite ||
    shipment.shipmentSource ||
    shipment.orderWebsite;

  return {
    ...shipment,
    customerName: matchedCustomer.name || shipment.customerName,
    phone: matchedCustomer.phone || shipment.phone,
    destination: effectiveDestination,
    orderLocation: effectiveDestination,
    orderNumber: effectiveOrderNumber,
    customerOrderNumber: effectiveOrderNumber,
    shipmentSource: effectiveSource,
    orderWebsite: effectiveSource,
    piecesCount: matchedCustomer.itemsCount ?? shipment.piecesCount,
    totalAmount:
      matchedCustomer.totalAmount ??
      matchedCustomer.originalOrderPrice ??
      shipment.totalAmount,
    paidAmount: matchedCustomer.paidAmount ?? shipment.paidAmount,
    remainingAmount:
      matchedCustomer.remainingAmount ?? shipment.remainingAmount,
    orderDate: matchedCustomer.orderDate || shipment.orderDate,
    currentStageNumber: effectiveStageNumber,
    currentStage: effectiveCurrentStage,
    status: effectiveStatus,
    currentLocation: effectiveLocation,
    coordinates: effectiveCoords,
    latitude: effectiveCoords?.[0],
    longitude: effectiveCoords?.[1],
    stages: normalizedStages,
    estimatedDelivery: effectiveEstimatedDelivery,
    updatedAt: matchedCustomer.updatedAt || shipment.updatedAt,
    deliveredAt: isCustDelivered
      ? matchedCustomer.deliveryDate || matchedCustomer.updatedAt
      : undefined,
    deliveryDate: isCustDelivered
      ? matchedCustomer.deliveryDate || matchedCustomer.updatedAt
      : undefined,
  };
}

/**
 * Checks and auto-advances a shipment based on its current stage startedAt,
 * durationDays, estimatedDelivery, and controlMode.
 * When duration/ETA elapses without being paused, automatically advances to Stage 8 completed & delivered.
 */
export function evaluateShipmentStatus(
  shipment: Shipment,
  settings?: StoreSettings,
  nowTimestamp: number = Date.now()
): StageUpdateResult {
  if (!shipment || !shipment.id) {
    return { updatedShipment: shipment, hasChanged: false };
  }

  if (shipment.status === 'completed') {
    return { updatedShipment: shipment, hasChanged: false };
  }

  const effectiveMode = shipment.controlMode || settings?.defaultControlMode || 'automatic';
  const isPaused = shipment.status === 'paused' || effectiveMode === 'paused';

  if (isPaused) {
    if (shipment.status !== 'paused' || shipment.controlMode !== 'paused') {
      const updatedShipment: Shipment = {
        ...shipment,
        status: 'paused',
        controlMode: 'paused',
        updatedAt: new Date(nowTimestamp).toISOString(),
      };
      return { updatedShipment, hasChanged: true };
    }
    return { updatedShipment: shipment, hasChanged: false };
  }

  // If explicitly locked in 'manual' mode, do not auto-advance
  if (effectiveMode === 'manual') {
    return { updatedShipment: shipment, hasChanged: false };
  }

  let currentShipment = { ...shipment };

  // Ensure stages array exists
  if (!currentShipment.stages || currentShipment.stages.length === 0) {
    currentShipment.stages = generateDefaultStagesForShipment(
      currentShipment.origin || 'Shenzhen, China',
      currentShipment.destination || 'صنعاء، اليمن',
      currentShipment.currentStageNumber || 1,
      currentShipment.createdAt || new Date(nowTimestamp).toISOString()
    );
  }

  let hasAnyChange = false;
  let lastEvent: ShipmentEvent | undefined;
  let lastNotification: ShipmentNotification | undefined;
  const createdEvents: ShipmentEvent[] = [];
  const createdNotifications: ShipmentNotification[] = [];
  const notificationsMuted =
    settings?.notificationsEnabled === false || Boolean(currentShipment.silentNotifications);

  // 1. Automatic Transition (when NOT paused and auto-transition is enabled)
  const isAutoEnabled = settings?.enableAutoTransition ?? true;
  if (effectiveMode === 'automatic' && isAutoEnabled) {
    // Synchronize ONLY non-exceptional / non-excluded child orders to Master stage & schedule.
    // Exceptional individual overrides are completely isolated and never clamped or reset by Master timers.
    if (currentShipment.additionalCustomers && currentShipment.additionalCustomers.length > 0) {
      let subAligned = false;
      const nowIso = new Date(nowTimestamp).toISOString();
      const masterStageNum = currentShipment.currentStageNumber || 1;
      const alignedCustomers = currentShipment.additionalCustomers.map((ac) => {
        if (ac.isExceptionalOverride || ac.excludeFromAutoSync || shouldSmartExcludeCustomer(ac).exclude) {
          // Leave exceptional/excluded orders completely untouched (never clamp back or reset timers)
          return ac;
        }
        if ((ac.currentStageNumber || 1) !== masterStageNum) {
          subAligned = true;
          const conf = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === masterStageNum) || DEFAULT_STAGE_CONFIG[0];
          const nextStatus: ShipmentStatus = currentShipment.status === 'completed' ? 'completed' : 'current';
          const isSubDelivered = currentShipment.status === 'completed';
          return {
            ...ac,
            currentStageNumber: masterStageNum,
            currentStage: isSubDelivered ? 'تم التسليم بنجاح' : (currentShipment.currentStage || conf.stageName),
            status: nextStatus,
            isDelivered: isSubDelivered,
            stages: buildCustomerStagesFromStageNumber(
              currentShipment.stages,
              masterStageNum,
              nextStatus,
              ac.stages,
              nowIso,
              currentShipment.origin,
              ac.orderLocation || currentShipment.destination,
              isSubDelivered,
              settings
            ),
            updatedAt: nowIso,
          };
        }
        return ac;
      });
      if (subAligned) {
        const nextOrders = ensureConsolidatedOrders(
          { ...currentShipment, additionalCustomers: alignedCustomers },
          settings
        );
        currentShipment = {
          ...currentShipment,
          additionalCustomers: alignedCustomers,
          orders: nextOrders,
          consolidatedSyncStatus: computeConsolidatedSyncStatus(masterStageNum, nextOrders),
        };
        hasAnyChange = true;
      }
    }

    let loopGuard = 0;
    while (loopGuard < 10 && currentShipment.status !== 'completed') {
      loopGuard++;
      const currentIdx = currentShipment.stages.findIndex((s) => s.stageNumber === currentShipment.currentStageNumber);
      if (currentIdx === -1) break;

      const currentStage = currentShipment.stages[currentIdx];
      const stageDurationDays =
        settings?.defaultStageDurations?.[currentStage.stageNumber] ||
        currentStage.durationDays ||
        DEFAULT_STAGE_CONFIG[currentIdx]?.durationDays ||
        1;

      let startedTime: number;
      if (currentStage.startedAt && !isNaN(new Date(currentStage.startedAt).getTime())) {
        startedTime = new Date(currentStage.startedAt).getTime();
      } else if (currentIdx > 0 && currentShipment.stages[currentIdx - 1]?.completedAt && !isNaN(new Date(currentShipment.stages[currentIdx - 1].completedAt!).getTime())) {
        startedTime = new Date(currentShipment.stages[currentIdx - 1].completedAt!).getTime();
      } else if (currentShipment.createdAt && !isNaN(new Date(currentShipment.createdAt).getTime())) {
        startedTime = new Date(currentShipment.createdAt).getTime();
      } else if (currentShipment.orderDate && !isNaN(new Date(currentShipment.orderDate).getTime())) {
        startedTime = new Date(currentShipment.orderDate).getTime();
      } else {
        startedTime = nowTimestamp;
      }

      const durationMs = Math.max(0.00001, stageDurationDays) * 86400000;
      const stageExpectedEndTime = startedTime + durationMs;
      const isTimeElapsed = nowTimestamp >= stageExpectedEndTime;

      if (!isTimeElapsed) {
        const expectedIso = new Date(stageExpectedEndTime).toISOString();
        const startedAtIso = new Date(startedTime).toISOString();
        if (!currentStage.startedAt || currentStage.durationDays !== stageDurationDays || currentStage.estimatedAt !== expectedIso) {
          const updatedStages = [...currentShipment.stages];
          updatedStages[currentIdx] = {
            ...currentStage,
            durationDays: stageDurationDays,
            startedAt: currentStage.startedAt || startedAtIso,
            estimatedAt: expectedIso,
          };
          currentShipment = {
            ...currentShipment,
            stages: updatedStages,
            stageStartedAt: currentStage.startedAt || startedAtIso,
            stageEstimatedAt: expectedIso,
            stageDurationDays,
          };
          currentShipment.orders = ensureConsolidatedOrders(currentShipment, settings);
          hasAnyChange = true;
        }
        break;
      }

      // Stage duration HAS elapsed! Advance Master + ALL linked orders atomically on one clock
      const nextIdx = currentIdx + 1;
      const isFinalCompletion = nextIdx >= currentShipment.stages.length;

      const completedAtIso = new Date(stageExpectedEndTime).toISOString();
      const startedAtIso = new Date(startedTime).toISOString();

      const newStages = currentShipment.stages.map((s, idx) => {
        const configuredDur =
          settings?.defaultStageDurations?.[s.stageNumber] ??
          s.durationDays ??
          DEFAULT_STAGE_CONFIG[idx]?.durationDays ??
          1;
        if (idx === currentIdx) {
          return {
            ...s,
            durationDays: stageDurationDays,
            status: 'completed' as const,
            startedAt: s.startedAt || startedAtIso,
            completedAt: completedAtIso,
          };
        }
        if (idx === nextIdx) {
          const nextDurationMs = Math.max(0.00001, configuredDur) * 86400000;
          return {
            ...s,
            durationDays: configuredDur,
            status: 'current' as const,
            startedAt: completedAtIso,
            estimatedAt: new Date(stageExpectedEndTime + nextDurationMs).toISOString(),
            completedAt: null,
          };
        }
        return {
          ...s,
          durationDays: configuredDur,
        };
      });

      const nextStage = isFinalCompletion ? currentStage : newStages[nextIdx] || currentStage;
      const nextStageNum = isFinalCompletion ? 8 : nextStage.stageNumber;
      const nextStageName = isFinalCompletion ? 'تم التسليم بنجاح' : nextStage.stageName;

      const updatedAdditional = (currentShipment.additionalCustomers || []).map((ac) => {
        if (ac.isExceptionalOverride || ac.excludeFromAutoSync || shouldSmartExcludeCustomer(ac).exclude) {
          return ac;
        }
        const nextSubStatus: ShipmentStatus = isFinalCompletion || nextStageNum === 8 ? 'completed' : 'current';
        const isSubDelivered = isFinalCompletion || nextStageNum === 8;
        return {
          ...ac,
          currentStageNumber: nextStageNum,
          currentStage: nextStageName,
          status: nextSubStatus,
          isDelivered: isSubDelivered,
          deliveryDate: isFinalCompletion ? (ac.deliveryDate || completedAtIso) : ac.deliveryDate,
          stages: buildUnifiedTimelineStages(
            newStages,
            nextStageNum,
            nextSubStatus,
            settings,
            completedAtIso,
            currentShipment.origin,
            ac.orderLocation || ac.deliveryAddress || currentShipment.destination,
            isSubDelivered
          ),
          updatedAt: completedAtIso,
        };
      });

      const nextOrders = ensureConsolidatedOrders(
        {
          ...currentShipment,
          currentStageNumber: nextStageNum,
          currentStage: nextStageName,
          status: isFinalCompletion ? 'completed' : 'current',
          stages: newStages,
          additionalCustomers: updatedAdditional,
        },
        settings
      );

      currentShipment = {
        ...currentShipment,
        currentStageNumber: nextStageNum,
        currentStage: nextStageName,
        status: isFinalCompletion ? 'completed' : 'current',
        currentLocation: nextStage.location || currentShipment.currentLocation,
        stageStartedAt: completedAtIso,
        stageEstimatedAt: nextStage.estimatedAt || null,
        stageDurationDays: nextStage.durationDays,
        consolidatedSyncStatus: computeConsolidatedSyncStatus(nextStageNum, nextOrders),
        lastSyncedAt: completedAtIso,
        ...(isFinalCompletion
          ? {
              deliveredAt: currentShipment.deliveredAt || completedAtIso,
              deliveryDate: currentShipment.deliveryDate || completedAtIso,
            }
          : {}),
        updatedAt: completedAtIso,
        stages: newStages,
        additionalCustomers: updatedAdditional,
        orders: nextOrders,
      };

      const thisEvent: ShipmentEvent = {
        id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        shipmentId: currentShipment.id,
        type: isFinalCompletion ? 'delivery' : 'stage_change',
        title: isFinalCompletion ? 'تم تسليم الشحنة بنجاح' : `انتقال إلى: ${nextStage.stageName}`,
        description: isFinalCompletion
          ? 'تم تسليم الطلب بنجاح بعد اكتمال كافة مراحل الشحن والتوصيل.'
          : nextStage.description,
        stage: isFinalCompletion ? 'تم التسليم' : nextStage.stageName,
        createdAt: completedAtIso,
        createdBy: 'النظام التلقائي (حسب الجدول الزمني المعتمد)',
      };

      createdEvents.push(thisEvent);
      lastEvent = thisEvent;
      if (!notificationsMuted) {
        const targetOrders = (currentShipment.orders || []).filter((ord) => {
          if (ord.isPrimary) {
            return !currentShipment.primaryOrderOverride?.isExceptionalOverride;
          }
          const matchingSub = updatedAdditional.find((ac) => ac.id === ord.customerId);
          return !matchingSub || (!matchingSub.isExceptionalOverride && !shouldSmartExcludeCustomer(matchingSub).exclude);
        });
        const perCustomerNotifs = buildPerCustomerNotificationSpecs(
          currentShipment,
          targetOrders,
          nextStageNum,
          nextStageName,
          isFinalCompletion,
          completedAtIso
        );
        createdNotifications.push(...perCustomerNotifs);
        if (perCustomerNotifs.length > 0) {
          lastNotification = perCustomerNotifs[0];
        }
      }
      hasAnyChange = true;

      if (isFinalCompletion) {
        break;
      }
    }

    // 2. If overall estimatedDelivery duration has elapsed without pausing,
    // automatically mark the entire shipment as completed & delivered.
    if (currentShipment.status !== 'completed' && currentShipment.estimatedDelivery) {
      const estDeliveryMs = new Date(currentShipment.estimatedDelivery).getTime();
      const curStageAfterLoop = currentShipment.stages.find(
        (s) => s.stageNumber === currentShipment.currentStageNumber
      );
      const curStageStartMs = curStageAfterLoop?.startedAt
        ? new Date(curStageAfterLoop.startedAt).getTime()
        : new Date(currentShipment.createdAt || nowTimestamp).getTime();

      if (
        !isNaN(estDeliveryMs) &&
        nowTimestamp >= estDeliveryMs &&
        !isNaN(curStageStartMs) &&
        curStageStartMs < estDeliveryMs
      ) {
        const completedAtIso = new Date(estDeliveryMs).toISOString();
        const completedStages = buildUnifiedTimelineStages(
          currentShipment.stages,
          8,
          'completed',
          settings,
          completedAtIso,
          currentShipment.origin,
          currentShipment.destination,
          true
        );
        const finalStage = completedStages[completedStages.length - 1] || curStageAfterLoop;

        const updatedAdditional = (currentShipment.additionalCustomers || []).map((ac) => {
          if (ac.isExceptionalOverride || ac.excludeFromAutoSync || shouldSmartExcludeCustomer(ac).exclude) {
            return ac;
          }
          return {
            ...ac,
            currentStageNumber: 8,
            currentStage: 'تم التسليم بنجاح',
            status: 'completed' as ShipmentStatus,
            isDelivered: true,
            deliveryDate: ac.deliveryDate || completedAtIso,
            stages: buildUnifiedTimelineStages(
              completedStages,
              8,
              'completed',
              settings,
              completedAtIso,
              currentShipment.origin,
              ac.orderLocation || ac.deliveryAddress || currentShipment.destination,
              true
            ),
            updatedAt: completedAtIso,
          };
        });

        const nextOrders = ensureConsolidatedOrders(
          {
            ...currentShipment,
            currentStageNumber: 8,
            currentStage: 'تم التسليم بنجاح',
            status: 'completed',
            stages: completedStages,
            additionalCustomers: updatedAdditional,
          },
          settings
        );

        currentShipment = {
          ...currentShipment,
          currentStageNumber: 8,
          currentStage: 'تم التسليم بنجاح',
          status: 'completed',
          currentLocation: finalStage?.location || currentShipment.destination || currentShipment.currentLocation,
          stageStartedAt: completedAtIso,
          stageEstimatedAt: completedAtIso,
          stageDurationDays: finalStage?.durationDays || 1,
          consolidatedSyncStatus: computeConsolidatedSyncStatus(8, nextOrders),
          lastSyncedAt: completedAtIso,
          deliveredAt: currentShipment.deliveredAt || completedAtIso,
          deliveryDate: currentShipment.deliveryDate || completedAtIso,
          updatedAt: completedAtIso,
          stages: completedStages,
          additionalCustomers: updatedAdditional,
          orders: nextOrders,
        };

        const delEvent: ShipmentEvent = {
          id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          shipmentId: currentShipment.id,
          type: 'delivery',
          title: 'تم تسليم الشحنة بنجاح',
          description: 'انقضت مدة الشحنة المحددة دون إيقاف مؤقت، وتم اعتمادها كمكتملة ومُسلّمة تلقائياً.',
          stage: 'تم التسليم',
          createdAt: completedAtIso,
          createdBy: 'النظام التلقائي (انقضاء المدة)',
        };
        createdEvents.push(delEvent);
        lastEvent = delEvent;
        if (!notificationsMuted) {
          const targetOrders = (currentShipment.orders || []).filter((ord) => {
            if (ord.isPrimary) {
              return !currentShipment.primaryOrderOverride?.isExceptionalOverride;
            }
            const matchingSub = updatedAdditional.find((ac) => ac.id === ord.customerId);
            return !matchingSub || (!matchingSub.isExceptionalOverride && !shouldSmartExcludeCustomer(matchingSub).exclude);
          });
          const perCustomerNotifs = buildPerCustomerNotificationSpecs(
            currentShipment,
            targetOrders,
            8,
            'تم التسليم بنجاح',
            true,
            completedAtIso
          );
          createdNotifications.push(...perCustomerNotifs);
          if (perCustomerNotifs.length > 0) {
            lastNotification = perCustomerNotifs[0];
          }
        }
        hasAnyChange = true;
      }
    }
  }

  return {
    updatedShipment: currentShipment,
    newEvent: lastEvent,
    newNotification: lastNotification,
    events: createdEvents,
    notifications: createdNotifications,
    hasChanged: hasAnyChange,
  };
}

/**
 * Evaluates all shipments in a list and auto-advances any automatic shipments whose stage/duration elapsed
 */
export function evaluateAllShipments(
  shipments: Shipment[],
  settings?: StoreSettings,
  nowTimestamp: number = Date.now()
): {
  updatedShipments: Shipment[];
  updatedCount: number;
  events: ShipmentEvent[];
  notifications: ShipmentNotification[];
} {
  const allEvents: ShipmentEvent[] = [];
  const allNotifs: ShipmentNotification[] = [];
  let updatedCount = 0;

  const updatedShipments = (shipments || []).map((s) => {
    const res = evaluateShipmentStatus(s, settings, nowTimestamp);
    if (res.hasChanged) {
      updatedCount++;
      if (res.events && res.events.length > 0) allEvents.push(...res.events);
      else if (res.newEvent) allEvents.push(res.newEvent);

      if (res.notifications && res.notifications.length > 0) allNotifs.push(...res.notifications);
      else if (res.newNotification) allNotifs.push(res.newNotification);

      return res.updatedShipment;
    }
    return s;
  });

  return {
    updatedShipments,
    updatedCount,
    events: allEvents,
    notifications: allNotifs,
  };
}

/**
 * Manually advance or change stage, with support for status (current, delayed, paused, completed),
 * custom notes, and optional silent mode (no customer notifications).
 */
export function manuallyAdvanceShipmentStage(
  shipment: Shipment,
  targetStageNumber: number,
  adminName: string = 'مدير النظام',
  markAsDelivered?: boolean,
  syncAllCustomers?: boolean,
  targetStatus?: ShipmentStatus,
  customNotes?: string,
  options?: ManualStageUpdateOptions
): StageUpdateResult {
  const settings = options?.settings;
  const baseStages =
    shipment.stages && shipment.stages.length > 0
      ? shipment.stages
      : generateDefaultStagesForShipment(
          shipment.origin || 'Shenzhen, China',
          shipment.destination || 'صنعاء، اليمن',
          shipment.currentStageNumber || 1,
          shipment.createdAt || new Date().toISOString(),
          settings?.defaultStageDurations
        );

  const targetIdx = baseStages.findIndex((s) => s.stageNumber === targetStageNumber);
  if (targetIdx === -1) {
    return { updatedShipment: shipment, hasChanged: false };
  }

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const targetStage = baseStages[targetIdx];

  const isFinalCompleted =
    (targetStageNumber === 8 &&
      (markAsDelivered === true || (markAsDelivered === undefined && shipment.currentStageNumber === 8 && targetStatus !== 'paused'))) ||
    (targetStatus === 'completed' && targetStageNumber === 8);
  const isDelayed = targetStatus === 'delayed' && !isFinalCompleted;
  const isPaused = targetStatus === 'paused' && !isFinalCompleted;

  const effectiveStatus: ShipmentStatus = isFinalCompleted
    ? 'completed'
    : isDelayed
    ? 'delayed'
    : isPaused
    ? 'paused'
    : 'current';

  // Duplicate update guard: if Master AND all target orders are already at the exact same stage and status
  // (and no customNotes or force flag was passed), return no-op so duplicate notifications never fire.
  const excludedIdSet = new Set(options?.excludedCustomerIds || []);
  const subs = shipment.additionalCustomers || [];
  const isFullUnifiedSync = Boolean(
    syncAllCustomers && excludedIdSet.size === 0 && !options?.smartExcludeCustomized
  );

  const allTargetSubsSynced =
    !syncAllCustomers ||
    subs.every((c) => {
      if (excludedIdSet.has(c.id)) return true;
      if (options?.smartExcludeCustomized && shouldSmartExcludeCustomer(c).exclude) return true;
      if (isFullUnifiedSync && (c.isExceptionalOverride || c.isStageCustomized || c.excludeFromAutoSync)) {
        return false;
      }
      return (c.currentStageNumber || 1) === targetStageNumber && (c.status || 'current') === effectiveStatus;
    });

  if (
    !options?.force &&
    !customNotes &&
    !(isFullUnifiedSync && shipment.primaryOrderOverride?.isExceptionalOverride) &&
    shipment.currentStageNumber === targetStageNumber &&
    shipment.status === effectiveStatus &&
    allTargetSubsSynced
  ) {
    return {
      updatedShipment: shipment,
      events: [],
      notifications: [],
      hasChanged: false,
    };
  }

  const newStages = buildUnifiedTimelineStages(
    baseStages,
    targetStageNumber,
    effectiveStatus,
    settings,
    now,
    shipment.origin || 'Shenzhen, China',
    shipment.orderLocation || shipment.destination || 'صنعاء، اليمن',
    isFinalCompleted
  );

  const activeStageAfterUpdate =
    newStages.find((s) => s.stageNumber === targetStageNumber) || targetStage;

  const nextControlMode = isPaused
    ? 'paused'
    : options?.forceManualMode
    ? 'manual'
    : 'automatic';

  let nextEstimatedDelivery = shipment.estimatedDelivery;
  const currentEtaMs = shipment.estimatedDelivery ? new Date(shipment.estimatedDelivery).getTime() : NaN;
  if (!isFinalCompleted && (!shipment.estimatedDelivery || isNaN(currentEtaMs) || currentEtaMs <= nowMs)) {
    const remainingDays = newStages
      .filter((s) => s.stageNumber >= targetStageNumber)
      .reduce((sum, s) => sum + Math.max(0.00001, s.durationDays || 1), 0);
    nextEstimatedDelivery = new Date(nowMs + Math.max(1, remainingDays) * 86400000).toISOString();
  }

  let updatedAdditionalCustomers = shipment.additionalCustomers;
  if (syncAllCustomers && updatedAdditionalCustomers && updatedAdditionalCustomers.length > 0) {
    updatedAdditionalCustomers = updatedAdditionalCustomers.map((c) => {
      const smartExclude = options?.smartExcludeCustomized ? shouldSmartExcludeCustomer(c).exclude : false;
      if (excludedIdSet.has(c.id) || smartExclude) {
        return snapshotExcludedCustomer(c, baseStages, shipment, now, true);
      }

      const nextCustomerStatus: ShipmentStatus = isFinalCompleted
        ? 'completed'
        : isDelayed
        ? 'delayed'
        : isPaused
        ? 'paused'
        : 'current';

      const updatedCustomer: ShipmentCustomer = {
        ...c,
        currentStageNumber: targetStageNumber,
        currentStage: isFinalCompleted ? 'تم التسليم بنجاح' : activeStageAfterUpdate.stageName,
        isDelivered: isFinalCompleted,
        status: nextCustomerStatus,
        stages: buildUnifiedTimelineStages(
          newStages,
          targetStageNumber,
          nextCustomerStatus,
          settings,
          now,
          shipment.origin,
          c.orderLocation || c.deliveryAddress || shipment.destination,
          isFinalCompleted
        ),
        isStageCustomized: false,
        excludeFromAutoSync: false,
        isExceptionalOverride: false,
        differsFromMasterStage: false,
        updatedAt: now,
      };
      delete updatedCustomer.excludeReason;
      delete updatedCustomer.exceptionalOverrideAt;
      delete updatedCustomer.exceptionalOverrideBy;
      delete updatedCustomer.exceptionalNote;
      if (isFinalCompleted) {
        updatedCustomer.deliveryDate = c.deliveryDate || now;
      } else {
        delete updatedCustomer.deliveryDate;
      }
      return updatedCustomer;
    });
  }

  const updatedShipment: Shipment = {
    ...shipment,
    currentStageNumber: targetStageNumber,
    currentStage: isFinalCompleted ? 'تم التسليم بنجاح' : activeStageAfterUpdate.stageName,
    currentLocation: activeStageAfterUpdate.location,
    status: effectiveStatus,
    controlMode: nextControlMode,
    estimatedDelivery: nextEstimatedDelivery,
    stageStartedAt: activeStageAfterUpdate.startedAt || now,
    stageEstimatedAt: activeStageAfterUpdate.estimatedAt || null,
    stageDurationDays: activeStageAfterUpdate.durationDays,
    lastSyncedAt: now,
    additionalCustomers: updatedAdditionalCustomers,
    updatedAt: now,
    stages: newStages,
  };

  if (isFullUnifiedSync) {
    delete updatedShipment.primaryOrderOverride;
  }

  if (isFinalCompleted) {
    updatedShipment.deliveredAt = shipment.deliveredAt || now;
    updatedShipment.deliveryDate = shipment.deliveryDate || now;
  } else {
    delete updatedShipment.deliveredAt;
    delete updatedShipment.deliveryDate;
  }

  updatedShipment.orders = ensureConsolidatedOrders(updatedShipment, settings);
  updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
    targetStageNumber,
    updatedShipment.orders
  );

  const isSilent =
    options?.silent === true ||
    Boolean(shipment.silentNotifications) ||
    options?.notificationsDisabled === true;

  const newEvent: ShipmentEvent = {
    id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    shipmentId: shipment.id,
    type: isFinalCompleted ? 'delivery' : isDelayed ? 'delay' : isPaused ? 'paused' : 'stage_change',
    title: isFinalCompleted
      ? 'تم تسليم الطلب بنجاح'
      : isDelayed
      ? `تحديث حالة المرحلة: ${activeStageAfterUpdate.stageName}`
      : `تحديث المرحلة: ${activeStageAfterUpdate.stageName}`,
    description: customNotes
      ? customNotes
      : isFinalCompleted
      ? `قام ${adminName} بتأكيد التسليم النهائي للطلب بنجاح.`
      : isDelayed
      ? `تم تحديث حالة مرحلة (${activeStageAfterUpdate.stageName}) بواسطة ${adminName}.`
      : `قام ${adminName} بتحديث المرحلة إلى (${activeStageAfterUpdate.stageName}) - ${activeStageAfterUpdate.location}`,
    stage: isFinalCompleted ? 'تم التسليم' : activeStageAfterUpdate.stageName,
    createdAt: now,
    createdBy: adminName,
    ...(isSilent ? { isPrivateAdmin: true } : {}),
  };

  if (isSilent || isDelayed) {
    return {
      updatedShipment,
      newEvent,
      newNotification: undefined,
      events: isSilent ? [] : [newEvent],
      notifications: [],
      hasChanged: true,
    };
  }

  const allOrders = updatedShipment.orders || [];
  const targetOrders = allOrders.filter((ord) => {
    if (ord.isPrimary) return true;
    if (!syncAllCustomers) return false;
    if (excludedIdSet.has(ord.customerId)) return false;
    const sub = updatedAdditionalCustomers?.find((ac) => ac.id === ord.customerId);
    if (options?.smartExcludeCustomized && sub && shouldSmartExcludeCustomer(sub).exclude) {
      return false;
    }
    return true;
  });

  const perCustomerNotifs = buildPerCustomerNotificationSpecs(
    updatedShipment,
    targetOrders,
    targetStageNumber,
    activeStageAfterUpdate.stageName,
    isFinalCompleted,
    now,
    customNotes
  );

  return {
    updatedShipment,
    newEvent,
    newNotification: perCustomerNotifs[0],
    events: [newEvent],
    notifications: perCustomerNotifs,
    hasChanged: true,
  };
}

/**
 * Centralized atomic Master Shipment stage updater:
 * Updates the Master Shipment AND ALL linked orders/customers on ONE unified schedule clock,
 * emits isolated per-customer notifications, and prevents duplicate re-runs.
 */
export function syncConsolidatedMasterStage(
  shipment: Shipment,
  options: {
    targetStageNumber: number;
    adminName?: string;
    markAsDelivered?: boolean;
    targetStatus?: ShipmentStatus;
    customNotes?: string;
    silent?: boolean;
    notificationsDisabled?: boolean;
    settings?: StoreSettings;
    force?: boolean;
  }
): StageUpdateResult {
  return manuallyAdvanceShipmentStage(
    shipment,
    options.targetStageNumber,
    options.adminName || 'مدير النظام',
    options.markAsDelivered,
    true,
    options.targetStatus,
    options.customNotes,
    {
      silent: options.silent,
      notificationsDisabled: options.notificationsDisabled,
      settings: options.settings,
      force: options.force,
    }
  );
}

/**
 * Reverts a shipment back to the previous stage (or a specific earlier stage)
 * WITHOUT creating or sending any notifications.
 * Preserves paused status if the shipment was paused.
 */
export function revertShipmentToPreviousStage(
  shipment: Shipment,
  options?: {
    targetStageNumber?: number;
    adminName?: string;
    syncAllCustomers?: boolean;
    customNotes?: string;
    excludedCustomerIds?: string[];
  }
): StageUpdateResult {
  if (!shipment || !shipment.id) {
    return { updatedShipment: shipment, hasChanged: false };
  }

  let targetStageNumber: number;
  if (typeof options?.targetStageNumber === 'number') {
    targetStageNumber = Math.max(1, Math.min(8, options.targetStageNumber));
  } else if (shipment.status === 'completed' && shipment.currentStageNumber === 8) {
    targetStageNumber = 7;
  } else if (shipment.currentStageNumber > 1) {
    targetStageNumber = shipment.currentStageNumber - 1;
  } else {
    targetStageNumber = 1;
  }

  const wasPaused = shipment.status === 'paused' || shipment.controlMode === 'paused';
  const targetStageConfig =
    DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === targetStageNumber) || DEFAULT_STAGE_CONFIG[0];

  return manuallyAdvanceShipmentStage(
    shipment,
    targetStageNumber,
    options?.adminName || 'مدير النظام',
    false,
    options?.syncAllCustomers ?? true,
    wasPaused ? 'paused' : 'current',
    options?.customNotes || `تحديث المرحلة إلى: ${targetStageConfig.stageName}`,
    {
      silent: true,
      preserveAutoMode: !wasPaused,
      excludedCustomerIds: options?.excludedCustomerIds,
    }
  );
}

export interface IndividualOrderUpdateOptions {
  mode: 'individual';
  targetOrderId?: string;
  targetCustomerId?: string;
  targetStageNumber: number;
  adminName?: string;
  markAsDelivered?: boolean;
  targetStatus?: ShipmentStatus;
  customNote?: string;
  silent?: boolean;
  notificationsDisabled?: boolean;
  settings?: StoreSettings;
}

/**
 * Mode 2 — Strict Single-Order Exceptional Override:
 * Updates ONLY ONE customer's order inside a consolidated shipment without changing:
 *  - The Master Shipment stage, location, status, or timer/schedule
 *  - Any other customer's order stage, status, or timer/schedule
 * Emits ONLY 1 customer-scoped event and at most 1 customer-scoped notification.
 */
export function updateIndividualOrderStage(
  shipment: Shipment,
  options: IndividualOrderUpdateOptions
): StageUpdateResult & {
  updatedOrder?: ShipmentOrder;
  untouchedOrdersCount: number;
} {
  if (!shipment || !shipment.id) {
    return { updatedShipment: shipment, hasChanged: false, untouchedOrdersCount: 0 };
  }

  if (options.mode !== 'individual') {
    throw new Error('وضع التحديث غير صالح: مسار التحديث الفردي يقبل mode=individual فقط');
  }

  const allOrders = ensureConsolidatedOrders(shipment, options.settings);
  const targetOrderId = options.targetOrderId?.trim();
  const targetCustomerId = options.targetCustomerId?.trim();

  const matchedOrder =
    (targetOrderId
      ? allOrders.find(
          (o) =>
            o.orderId === targetOrderId ||
            o.id === targetOrderId ||
            o.orderNumber === targetOrderId
        )
      : undefined) ||
    (targetCustomerId
      ? allOrders.find(
          (o) =>
            (targetCustomerId === 'primary' && o.isPrimary) ||
            (!o.isPrimary && o.customerId === targetCustomerId)
        ) || allOrders.find((o) => o.customerId === targetCustomerId)
      : undefined);

  if (!matchedOrder) {
    return {
      updatedShipment: shipment,
      hasChanged: false,
      untouchedOrdersCount: allOrders.length,
    };
  }

  const stageNum = Math.max(1, Math.min(8, Math.round(options.targetStageNumber || 1)));
  const stageCfg =
    DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === stageNum) || DEFAULT_STAGE_CONFIG[0];

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const adminName = (options.adminName || 'مدير النظام').trim();
  const cleanNote = options.customNote?.trim() || undefined;

  const isFinalCompleted =
    (stageNum === 8 &&
      (options.markAsDelivered === true ||
        (options.markAsDelivered === undefined &&
          options.targetStatus !== 'paused' &&
          options.targetStatus !== 'delayed' &&
          options.targetStatus !== 'current'))) ||
    (options.targetStatus === 'completed' && stageNum === 8);
  const isDelayed = options.targetStatus === 'delayed' && !isFinalCompleted;
  const isPaused = options.targetStatus === 'paused' && !isFinalCompleted;

  const effectiveStatus: ShipmentStatus = isFinalCompleted
    ? 'completed'
    : isDelayed
    ? 'delayed'
    : isPaused
    ? 'paused'
    : 'current';

  const stageName = isFinalCompleted ? 'تم التسليم بنجاح' : stageCfg.stageName;
  const masterStageNum =
    shipment.status === 'completed'
      ? 8
      : Math.max(1, Math.min(8, Number(shipment.currentStageNumber || 1)));
  const differsFromMaster = stageNum !== masterStageNum;
  const excludeReasonText = isFinalCompleted
    ? 'تحديث فردي استثنائي — تم التسليم'
    : isDelayed
    ? 'تحديث فردي استثنائي — متأخر'
    : isPaused
    ? 'تحديث فردي استثنائي — متوقف مؤقتاً'
    : `تحديث فردي استثنائي (#${stageNum})`;

  const baseMasterStages =
    shipment.stages && shipment.stages.length === 8
      ? shipment.stages
      : generateDefaultStagesForShipment(
          shipment.origin || 'Shenzhen, China',
          shipment.destination || 'صنعاء، اليمن',
          shipment.currentStageNumber || 1,
          shipment.createdAt || now,
          options.settings?.defaultStageDurations
        );

  let updatedShipment: Shipment = {
    ...shipment,
    updatedAt: now,
  };

  const masterStatusEff: ShipmentStatus =
    shipment.status === 'completed' ? 'completed' : shipment.status || 'current';
  const statusDiffersFromMaster = effectiveStatus !== masterStatusEff;
  const shouldKeepOverride =
    differsFromMaster || statusDiffersFromMaster || isDelayed || isPaused || Boolean(cleanNote);

  if (matchedOrder.isPrimary) {
    if (!shouldKeepOverride) {
      delete updatedShipment.primaryOrderOverride;
    } else {
      // Primary order override stored independently so Master Shipment fields, stages & timers NEVER change!
      const nextPrimaryStages = buildCustomerStagesFromStageNumber(
        baseMasterStages,
        stageNum,
        effectiveStatus,
        matchedOrder.stages,
        now,
        shipment.origin || 'Shenzhen, China',
        matchedOrder.orderLocation || shipment.destination || 'صنعاء، اليمن',
        isFinalCompleted,
        options.settings
      );
      const activeStageObj =
        nextPrimaryStages.find((st) => st.stageNumber === stageNum) ||
        nextPrimaryStages[stageNum - 1];

      const overrideRecord: ShipmentOrder = {
        ...matchedOrder,
        currentStageNumber: stageNum,
        currentStage: stageName,
        status: effectiveStatus,
        stages: nextPrimaryStages,
        stageStartedAt: activeStageObj?.startedAt || now,
        stageEstimatedAt: activeStageObj?.estimatedAt || null,
        stageCompletedAt: activeStageObj?.completedAt || null,
        stageDurationDays: activeStageObj?.durationDays || matchedOrder.stageDurationDays || 1,
        isDelivered: isFinalCompleted,
        deliveryDate: isFinalCompleted ? matchedOrder.deliveryDate || now : undefined,
        isExceptionalOverride: true,
        exceptionalOverrideAt: now,
        exceptionalOverrideBy: adminName,
        exceptionalNote: cleanNote,
        differsFromMasterStage: differsFromMaster,
        excludeFromAutoSync: true,
        excludeReason: excludeReasonText,
        updatedAt: now,
      };

      updatedShipment.primaryOrderOverride = overrideRecord;
    }
  } else {
    // Update ONLY the 1 targeted additional customer; every sibling keeps identical stages & timestamps.
    const currentSubs = shipment.additionalCustomers || [];
    updatedShipment.additionalCustomers = currentSubs.map((ac) => {
      const isMatch =
        ac.orderId && matchedOrder.orderId
          ? ac.orderId === matchedOrder.orderId
          : ac.id === matchedOrder.customerId;
      if (!isMatch) {
        return ac;
      }

      const nextStages = buildCustomerStagesFromStageNumber(
        baseMasterStages,
        stageNum,
        effectiveStatus,
        ac.stages,
        now,
        shipment.origin || 'Shenzhen, China',
        ac.orderLocation || ac.deliveryAddress || shipment.destination || 'صنعاء، اليمن',
        isFinalCompleted,
        options.settings
      );

      const updatedSub: ShipmentCustomer = {
        ...ac,
        orderId: ac.orderId || matchedOrder.orderId,
        currentStageNumber: stageNum,
        currentStage: stageName,
        status: effectiveStatus,
        isDelivered: isFinalCompleted,
        stages: nextStages,
        isStageCustomized: shouldKeepOverride,
        excludeFromAutoSync: shouldKeepOverride,
        excludeReason: shouldKeepOverride ? excludeReasonText : undefined,
        isExceptionalOverride: shouldKeepOverride,
        exceptionalOverrideAt: shouldKeepOverride ? now : undefined,
        exceptionalOverrideBy: shouldKeepOverride ? adminName : undefined,
        exceptionalNote: cleanNote,
        differsFromMasterStage: differsFromMaster,
        updatedAt: now,
      };
      if (isFinalCompleted) {
        updatedSub.deliveryDate = ac.deliveryDate || now;
      } else {
        delete updatedSub.deliveryDate;
      }
      return updatedSub;
    });
  }

  updatedShipment.orders = ensureConsolidatedOrders(updatedShipment, options.settings);
  updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
    masterStageNum,
    updatedShipment.orders,
    shipment.status
  );

  const updatedOrder =
    updatedShipment.orders.find((o) => o.orderId === matchedOrder.orderId) || matchedOrder;

  const isSilent =
    options.silent === true ||
    Boolean(shipment.silentNotifications) ||
    options.notificationsDisabled === true;

  // Scoped Timeline Event visible ONLY to this customer/order (never contains sibling data)
  const scopedEvent: ShipmentEvent = {
    id: `evt-ind-${nowMs}-${Math.random().toString(36).substring(2, 7)}`,
    shipmentId: shipment.id,
    type: isFinalCompleted ? 'delivery' : isDelayed ? 'delay' : isPaused ? 'paused' : 'stage_change',
    title: isFinalCompleted
      ? `تحديث خاص للطلب ${updatedOrder.orderNumber}: تم التسليم بنجاح`
      : `تحديث خاص للطلب ${updatedOrder.orderNumber}: ${stageName}`,
    description: cleanNote
      ? `تم تحديث مرحلة طلبك إلى (${stageName}) — ملاحظة التحديث: ${cleanNote}`
      : isFinalCompleted
      ? `تم تأكيد التسليم النهائي لطلبك رقم ${updatedOrder.orderNumber} بنجاح.`
      : `تم تحديث مرحلة طلبك رقم ${updatedOrder.orderNumber} إلى (${stageName}) - ${stageCfg.location}`,
    stage: isFinalCompleted ? 'تم التسليم' : stageName,
    createdAt: now,
    createdBy: adminName,
    targetCustomerId: updatedOrder.customerId,
    targetCustomerPhone: updatedOrder.customerPhone,
    orderId: updatedOrder.orderId,
    stageNumber: stageNum,
    isExceptionalOverride: true,
    ...(cleanNote ? { exceptionalNote: cleanNote } : {}),
  };

  let notifications: ShipmentNotification[] = [];
  if (!isSilent && !isDelayed) {
    const specs = buildPerCustomerNotificationSpecs(
      updatedShipment,
      [updatedOrder],
      stageNum,
      stageName,
      isFinalCompleted,
      now,
      cleanNote
    );
    notifications = specs.map((n) => ({
      ...n,
      notificationKey: `ship-${shipment.id}-ind-${updatedOrder.orderId}-stage-${stageNum}-${nowMs}`,
    }));
  }

  return {
    updatedShipment,
    updatedOrder,
    untouchedOrdersCount: Math.max(0, (updatedShipment.orders?.length || 1) - 1),
    newEvent: scopedEvent,
    newNotification: notifications[0],
    events: [scopedEvent],
    notifications,
    hasChanged: true,
  };
}

export interface ConsolidatedSelectionUpdateOptions {
  targetCustomerIds: string[];
  targetStageNumber: number;
  adminName?: string;
  markAsDelivered?: boolean;
  targetStatus?: ShipmentStatus;
  customNotes?: string;
  silent?: boolean;
  notificationsDisabled?: boolean;
}

/**
 * Updates ANY chosen subset of customers inside a consolidated shipment.
 * When targeting a single customer/order inside a consolidated shipment, delegates to
 * strict isolated `updateIndividualOrderStage` so Master Shipment & siblings remain untouched.
 */
export function updateConsolidatedSelectionStage(
  shipment: Shipment,
  options: ConsolidatedSelectionUpdateOptions
): StageUpdateResult {
  if (!shipment || !shipment.id) {
    return { updatedShipment: shipment, hasChanged: false };
  }

  const targetIds = new Set((options.targetCustomerIds || []).filter(Boolean));
  if (targetIds.size === 0) {
    return { updatedShipment: shipment, hasChanged: false };
  }

  const preUpdateBaseStages =
    shipment.stages && shipment.stages.length > 0
      ? shipment.stages
      : generateDefaultStagesForShipment(
          shipment.origin || 'Shenzhen, China',
          shipment.destination || 'صنعاء، اليمن',
          shipment.currentStageNumber || 1,
          shipment.createdAt || new Date().toISOString()
        );

  const stageNum = Math.max(1, Math.min(8, Math.round(options.targetStageNumber || 1)));
  const stageCfg =
    DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === stageNum) || DEFAULT_STAGE_CONFIG[0];

  const isPrimaryTargeted =
    targetIds.has('primary') ||
    (Boolean(shipment.customerId) && targetIds.has(shipment.customerId!));

  const currentSubs = shipment.additionalCustomers || [];
  const allSubsTargeted =
    currentSubs.length > 0 && currentSubs.every((ac) => targetIds.has(ac.id));

  // If strictly ONE order is targeted inside a consolidated shipment, isolate via updateIndividualOrderStage
  if (targetIds.size === 1 && currentSubs.length > 0) {
    const onlyTargetId = Array.from(targetIds)[0];
    return updateIndividualOrderStage(shipment, {
      mode: 'individual',
      targetCustomerId: isPrimaryTargeted ? 'primary' : onlyTargetId,
      targetStageNumber: stageNum,
      adminName: options.adminName,
      markAsDelivered: options.markAsDelivered,
      targetStatus: options.targetStatus,
      customNote: options.customNotes,
      silent: options.silent,
      notificationsDisabled: options.notificationsDisabled,
    });
  }

  // If Primary AND all additional customers are targeted (or single-customer shipment), delegate to unified update
  if (isPrimaryTargeted && (currentSubs.length === 0 || allSubsTargeted)) {
    return manuallyAdvanceShipmentStage(
      shipment,
      stageNum,
      options.adminName || 'مدير النظام',
      options.markAsDelivered,
      true,
      options.targetStatus,
      options.customNotes,
      {
        silent: options.silent,
        notificationsDisabled: options.notificationsDisabled,
      }
    );
  }

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  const isFinalCompleted =
    (stageNum === 8 &&
      (options.markAsDelivered === true ||
        (options.markAsDelivered === undefined &&
          options.targetStatus !== 'paused' &&
          options.targetStatus !== 'delayed' &&
          options.targetStatus !== 'current'))) ||
    (options.targetStatus === 'completed' && stageNum === 8);
  const isDelayed = options.targetStatus === 'delayed' && !isFinalCompleted;
  const isPaused = options.targetStatus === 'paused' && !isFinalCompleted;

  const effectiveStatus: ShipmentStatus = isFinalCompleted
    ? 'completed'
    : isDelayed
    ? 'delayed'
    : isPaused
    ? 'paused'
    : 'current';

  const adminName = options.adminName || 'مدير النظام';
  const cleanCustomNotes = options.customNotes?.trim() || undefined;
  const masterStageEff = Math.max(1, Math.min(8, Number(shipment.currentStageNumber || 1)));
  const masterStatusEff: ShipmentStatus =
    shipment.status === 'completed' ? 'completed' : shipment.status || 'current';

  const updatedSubs: ShipmentCustomer[] = currentSubs.map((ac) => {
    if (!targetIds.has(ac.id)) {
      // Preserve & pin unselected customer when primary master stage changes
      return isPrimaryTargeted
        ? snapshotExcludedCustomer(ac, preUpdateBaseStages, shipment, now, true)
        : ac;
    }

    const nextStages = buildCustomerStagesFromStageNumber(
      preUpdateBaseStages,
      stageNum,
      effectiveStatus,
      ac.stages,
      now,
      shipment.origin || 'Shenzhen, China',
      ac.orderLocation || shipment.destination || 'صنعاء، اليمن',
      isFinalCompleted
    );

    const subDiffers = stageNum !== masterStageEff;
    const subOverride = isPrimaryTargeted
      ? isDelayed || isPaused
      : subDiffers || effectiveStatus !== masterStatusEff || isDelayed || isPaused;

    const updatedSub: ShipmentCustomer = {
      ...ac,
      currentStageNumber: stageNum,
      currentStage: isFinalCompleted ? 'تم التسليم بنجاح' : stageCfg.stageName,
      status: effectiveStatus,
      isDelivered: isFinalCompleted,
      stages: nextStages,
      isStageCustomized: subOverride,
      excludeFromAutoSync: subOverride,
      excludeReason: subOverride
        ? isFinalCompleted
          ? 'تم التسليم يدوياً'
          : isDelayed
          ? 'طرد متأخر'
          : isPaused
          ? 'إيقاف مؤقت لطرد العميل'
          : `تحديث مستقل للمرحلة #${stageNum}`
        : undefined,
      isExceptionalOverride: isPrimaryTargeted ? (isDelayed || isPaused) : subOverride,
      ...(subOverride
        ? {
            exceptionalOverrideAt: now,
            exceptionalOverrideBy: adminName,
            ...(cleanCustomNotes ? { exceptionalNote: cleanCustomNotes } : {}),
          }
        : {
            exceptionalOverrideAt: undefined,
            exceptionalOverrideBy: undefined,
            exceptionalNote: undefined,
          }),
      differsFromMasterStage: isPrimaryTargeted ? false : subDiffers,
      updatedAt: now,
    };
    if (isFinalCompleted) {
      updatedSub.deliveryDate = ac.deliveryDate || now;
    } else {
      delete updatedSub.deliveryDate;
    }
    return updatedSub;
  });

  const isSilent =
    options.silent === true ||
    Boolean(shipment.silentNotifications) ||
    options.notificationsDisabled === true;

  // Case A: Primary customer NOT targeted -> leave all master fields untouched!
  // Emit strictly per-customer scoped events & notifications ONLY for the targeted sub-customers.
  if (!isPrimaryTargeted) {
    const updatedShipment: Shipment = {
      ...shipment,
      additionalCustomers: updatedSubs,
      updatedAt: now,
    };
    updatedShipment.orders = ensureConsolidatedOrders(updatedShipment);
    updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      updatedShipment.currentStageNumber,
      updatedShipment.orders,
      updatedShipment.status
    );

    const targetedOrders = (updatedShipment.orders || []).filter(
      (ord) => !ord.isPrimary && targetIds.has(ord.customerId)
    );
    const stageNameOut = isFinalCompleted ? 'تم التسليم بنجاح' : stageCfg.stageName;
    const scopedEvents: ShipmentEvent[] = targetedOrders.map((ord) => ({
      id: `evt-sub-${nowMs}-${ord.orderId.slice(-6)}-${Math.random().toString(36).substring(2, 5)}`,
      shipmentId: shipment.id,
      type: isFinalCompleted ? 'delivery' : isDelayed ? 'delay' : isPaused ? 'paused' : 'stage_change',
      title: isFinalCompleted
        ? `تحديث خاص للطلب ${ord.orderNumber}: تم التسليم بنجاح`
        : `تحديث خاص للطلب ${ord.orderNumber}: ${stageNameOut}`,
      description: cleanCustomNotes
        ? `تم تحديث مرحلة طلبك إلى (${stageNameOut}) — ملاحظة التحديث: ${cleanCustomNotes}`
        : isFinalCompleted
        ? `تم تأكيد التسليم النهائي لطلبك رقم ${ord.orderNumber} بنجاح.`
        : `تم تحديث مرحلة طلبك رقم ${ord.orderNumber} إلى (${stageNameOut}) - ${stageCfg.location}`,
      stage: isFinalCompleted ? 'تم التسليم' : stageNameOut,
      createdAt: now,
      createdBy: adminName,
      targetCustomerId: ord.customerId,
      targetCustomerPhone: ord.customerPhone,
      orderId: ord.orderId,
      stageNumber: stageNum,
      isExceptionalOverride: true,
      ...(cleanCustomNotes ? { exceptionalNote: cleanCustomNotes } : {}),
    }));

    const scopedNotifs =
      isSilent || isDelayed
        ? []
        : buildPerCustomerNotificationSpecs(
            updatedShipment,
            targetedOrders,
            stageNum,
            stageNameOut,
            isFinalCompleted,
            now,
            cleanCustomNotes
          );

    return {
      updatedShipment,
      newEvent: scopedEvents[0],
      newNotification: scopedNotifs[0],
      events: scopedEvents,
      notifications: scopedNotifs,
      hasChanged: true,
    };
  }

  // Case B: Primary customer IS targeted alongside 0 or some (not all) sub-customers
  const newMasterStages = buildCustomerStagesFromStageNumber(
    preUpdateBaseStages,
    stageNum,
    effectiveStatus,
    preUpdateBaseStages,
    now,
    shipment.origin || 'Shenzhen, China',
    shipment.destination || 'صنعاء، اليمن',
    isFinalCompleted
  );

  const nextControlMode = isPaused ? 'paused' : 'automatic';
  let nextEstimatedDelivery = shipment.estimatedDelivery;
  const currentEtaMs = shipment.estimatedDelivery
    ? new Date(shipment.estimatedDelivery).getTime()
    : NaN;
  if (
    !isFinalCompleted &&
    (!shipment.estimatedDelivery || isNaN(currentEtaMs) || currentEtaMs <= nowMs)
  ) {
    const remainingDays = newMasterStages
      .filter((s) => s.stageNumber >= stageNum)
      .reduce((sum, s) => sum + Math.max(0.00001, s.durationDays || 1), 0);
    nextEstimatedDelivery = new Date(nowMs + Math.max(1, remainingDays) * 86400000).toISOString();
  }

  const updatedShipment: Shipment = {
    ...shipment,
    currentStageNumber: stageNum,
    currentStage: isFinalCompleted ? 'تم التسليم بنجاح' : stageCfg.stageName,
    currentLocation: stageCfg.location || shipment.currentLocation,
    status: effectiveStatus,
    controlMode: nextControlMode,
    estimatedDelivery: nextEstimatedDelivery,
    stages: newMasterStages,
    additionalCustomers: updatedSubs,
    updatedAt: now,
  };
  delete updatedShipment.primaryOrderOverride;

  if (isFinalCompleted) {
    updatedShipment.deliveredAt = shipment.deliveredAt || now;
    updatedShipment.deliveryDate = shipment.deliveryDate || now;
  } else {
    delete updatedShipment.deliveredAt;
    delete updatedShipment.deliveryDate;
  }

  updatedShipment.orders = ensureConsolidatedOrders(updatedShipment);
  updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
    stageNum,
    updatedShipment.orders,
    effectiveStatus
  );

  const newEvent: ShipmentEvent = {
    id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    shipmentId: shipment.id,
    type: isFinalCompleted ? 'delivery' : isDelayed ? 'delay' : isPaused ? 'paused' : 'stage_change',
    title: isFinalCompleted
      ? 'تم تسليم الشحنة بنجاح'
      : isDelayed
      ? `تحديث حالة المرحلة: ${stageCfg.stageName}`
      : `تحديث المرحلة: ${stageCfg.stageName}`,
    description: cleanCustomNotes
      ? cleanCustomNotes
      : isFinalCompleted
      ? `قام ${adminName} بتأكيد التسليم النهائي للطلب بنجاح.`
      : isDelayed
      ? `تم تحديث حالة مرحلة (${stageCfg.stageName}) بواسطة ${adminName}.`
      : `قام ${adminName} بتحديث المرحلة إلى (${stageCfg.stageName}) - ${stageCfg.location}`,
    stage: isFinalCompleted ? 'تم التسليم' : stageCfg.stageName,
    createdAt: now,
    createdBy: adminName,
    ...(isSilent ? { isPrivateAdmin: true } : {}),
  };

  if (isSilent || isDelayed) {
    return {
      updatedShipment,
      newEvent,
      newNotification: undefined,
      events: isSilent ? [] : [newEvent],
      notifications: [],
      hasChanged: true,
    };
  }

  const targetedOrders = (updatedShipment.orders || []).filter(
    (ord) => ord.isPrimary || targetIds.has(ord.customerId)
  );
  const perCustomerNotifs = buildPerCustomerNotificationSpecs(
    updatedShipment,
    targetedOrders,
    stageNum,
    stageCfg.stageName,
    isFinalCompleted,
    now,
    cleanCustomNotes
  );

  return {
    updatedShipment,
    newEvent,
    newNotification: perCustomerNotifs[0],
    events: [newEvent],
    notifications: perCustomerNotifs,
    hasChanged: true,
  };
}

/**
 * Silently reverts ANY chosen customer(s) in a consolidated shipment (primary and/or additional)
 * back to their previous stage (or explicit targetStageNumber) without sending any notifications.
 */
export function revertConsolidatedSelectionStage(
  shipment: Shipment,
  options: {
    targetCustomerIds: string[];
    targetStageNumber?: number;
    adminName?: string;
    customNotes?: string;
  }
): StageUpdateResult {
  if (!shipment || !shipment.id) {
    return { updatedShipment: shipment, hasChanged: false };
  }

  const targetIds = new Set((options.targetCustomerIds || []).filter(Boolean));
  if (targetIds.size === 0) {
    return { updatedShipment: shipment, hasChanged: false };
  }

  const preUpdateBaseStages =
    shipment.stages && shipment.stages.length > 0
      ? shipment.stages
      : generateDefaultStagesForShipment(
          shipment.origin || 'Shenzhen, China',
          shipment.destination || 'صنعاء، اليمن',
          shipment.currentStageNumber || 1,
          shipment.createdAt || new Date().toISOString()
        );

  const isPrimaryTargeted =
    targetIds.has('primary') ||
    (Boolean(shipment.customerId) && targetIds.has(shipment.customerId!));

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  const computePrevStage = (curStageNum: number, curStatus?: ShipmentStatus) => {
    if (typeof options.targetStageNumber === 'number') {
      return Math.max(1, Math.min(8, options.targetStageNumber));
    }
    if (curStatus === 'completed' && curStageNum >= 8) return 7;
    if (curStageNum > 1) return curStageNum - 1;
    return 1;
  };

  const currentSubs = shipment.additionalCustomers || [];

  // Single-order revert in a consolidated shipment keeps Master & siblings untouched
  if (targetIds.size === 1 && currentSubs.length > 0) {
    const onlyTargetId = Array.from(targetIds)[0];
    if (isPrimaryTargeted) {
      const effectiveCurStage = shipment.primaryOrderOverride?.isExceptionalOverride
        ? shipment.primaryOrderOverride.currentStageNumber
        : shipment.currentStageNumber || 1;
      const effectiveCurStatus = shipment.primaryOrderOverride?.isExceptionalOverride
        ? shipment.primaryOrderOverride.status
        : shipment.status;
      const wasPaused = effectiveCurStatus === 'paused';
      const nextNum = computePrevStage(effectiveCurStage, effectiveCurStatus);
      return updateIndividualOrderStage(shipment, {
        mode: 'individual',
        targetCustomerId: 'primary',
        targetStageNumber: nextNum,
        adminName: options.adminName,
        markAsDelivered: false,
        targetStatus: wasPaused ? 'paused' : 'current',
        customNote: options.customNotes,
        silent: true,
      });
    }
    const sub = currentSubs.find((c) => c.id === onlyTargetId);
    if (sub) {
      const nextNum = computePrevStage(
        sub.currentStageNumber || shipment.currentStageNumber || 1,
        sub.isDelivered ? 'completed' : sub.status
      );
      return updateIndividualOrderStage(shipment, {
        mode: 'individual',
        targetCustomerId: sub.id,
        targetStageNumber: nextNum,
        adminName: options.adminName,
        markAsDelivered: false,
        targetStatus: sub.status === 'paused' ? 'paused' : 'current',
        customNote: options.customNotes,
        silent: true,
      });
    }
  }

  const updatedSubs: ShipmentCustomer[] = currentSubs.map((ac) => {
    if (!targetIds.has(ac.id)) {
      return isPrimaryTargeted
        ? snapshotExcludedCustomer(ac, preUpdateBaseStages, shipment, now, true)
        : ac;
    }

    const acStageNum = ac.currentStageNumber || shipment.currentStageNumber || 1;
    const acWasPaused = ac.status === 'paused';
    const nextNum = computePrevStage(acStageNum, ac.isDelivered ? 'completed' : ac.status);
    const nextCfg =
      DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === nextNum) || DEFAULT_STAGE_CONFIG[0];
    const nextStatus: ShipmentStatus = acWasPaused ? 'paused' : 'current';

    const revertedSub: ShipmentCustomer = {
      ...ac,
      currentStageNumber: nextNum,
      currentStage: nextCfg.stageName,
      status: nextStatus,
      isDelivered: false,
      stages: buildCustomerStagesFromStageNumber(
        preUpdateBaseStages,
        nextNum,
        nextStatus,
        ac.stages,
        now,
        shipment.origin || 'Shenzhen, China',
        ac.orderLocation || shipment.destination || 'صنعاء، اليمن',
        false
      ),
      isStageCustomized: true,
      excludeFromAutoSync: true,
      excludeReason: acWasPaused ? 'إيقاف مؤقت لطرد العميل' : `إرجاع للمرحلة #${nextNum}`,
      updatedAt: now,
    };
    delete revertedSub.deliveryDate;
    return revertedSub;
  });

  if (!isPrimaryTargeted) {
    const updatedShipment: Shipment = {
      ...shipment,
      additionalCustomers: updatedSubs,
      updatedAt: now,
    };
    updatedShipment.orders = ensureConsolidatedOrders(updatedShipment);
    updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      updatedShipment.currentStageNumber,
      updatedShipment.orders
    );
    return {
      updatedShipment,
      events: [],
      notifications: [],
      hasChanged: true,
    };
  }

  const primaryNextNum = computePrevStage(shipment.currentStageNumber || 1, shipment.status);
  const primaryCfg =
    DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === primaryNextNum) || DEFAULT_STAGE_CONFIG[0];
  const wasPaused = shipment.status === 'paused' || shipment.controlMode === 'paused';
  const primaryNextStatus: ShipmentStatus = wasPaused ? 'paused' : 'current';

  const newMasterStages = buildCustomerStagesFromStageNumber(
    preUpdateBaseStages,
    primaryNextNum,
    primaryNextStatus,
    preUpdateBaseStages,
    now,
    shipment.origin || 'Shenzhen, China',
    shipment.destination || 'صنعاء، اليمن',
    false
  );

  let nextEstimatedDelivery = shipment.estimatedDelivery;
  const currentEtaMs = shipment.estimatedDelivery
    ? new Date(shipment.estimatedDelivery).getTime()
    : NaN;
  if (!shipment.estimatedDelivery || isNaN(currentEtaMs) || currentEtaMs <= nowMs) {
    const remainingDays = newMasterStages
      .filter((s) => s.stageNumber >= primaryNextNum)
      .reduce((sum, s) => sum + Math.max(0.00001, s.durationDays || 1), 0);
    nextEstimatedDelivery = new Date(nowMs + Math.max(1, remainingDays) * 86400000).toISOString();
  }

  const updatedShipment: Shipment = {
    ...shipment,
    currentStageNumber: primaryNextNum,
    currentStage: primaryCfg.stageName,
    currentLocation: primaryCfg.location || shipment.currentLocation,
    status: primaryNextStatus,
    controlMode: wasPaused ? 'paused' : 'automatic',
    estimatedDelivery: nextEstimatedDelivery,
    stages: newMasterStages,
    additionalCustomers: updatedSubs,
    updatedAt: now,
  };
  delete updatedShipment.primaryOrderOverride;
  delete updatedShipment.deliveredAt;
  delete updatedShipment.deliveryDate;

  updatedShipment.orders = ensureConsolidatedOrders(updatedShipment);
  updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
    primaryNextNum,
    updatedShipment.orders,
    primaryNextStatus
  );

  return {
    updatedShipment,
    events: [],
    notifications: [],
    hasChanged: true,
  };
}

export function arePhonesMatching(p1?: string, p2?: string): boolean {
  if (!p1 || !p2) return false;
  const normalize = (val: string) => {
    const english = val
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
      .replace(/\D/g, '');
    if (english.startsWith('00967')) return english.slice(5);
    if (english.startsWith('967')) return english.slice(3);
    if (english.startsWith('00966')) return english.slice(5);
    if (english.startsWith('966')) return english.slice(3);
    return english.replace(/^0+/, '');
  };
  const n1 = normalize(p1);
  const n2 = normalize(p2);
  if (!n1 || !n2) return false;
  if (n1 === n2) return true;
  return (
    (n1.length >= 7 && n2.length >= 7 && (n1.endsWith(n2) || n2.endsWith(n1))) ||
    false
  );
}

/**
 * Returns a strictly isolated customer projection of a Shipment:
 * - Resolves effective timeline, stage, location, coordinates, orderNumber, and financial fields for the verified customer
 * - Completely strips sibling customers (`additionalCustomers: undefined`, `orders: [ownOrder]`)
 * - Removes internal admin notes so no co-customer PII ever leaves the server or renders in customer UI
 */
export function sanitizeShipmentForCustomer(
  shipment: Shipment,
  matchedCustomer?: ShipmentCustomer | null,
  matchedOrder?: ShipmentOrder | null
): Shipment {
  const effective = resolveEffectiveShipmentForCustomer(shipment, matchedCustomer);
  const ownCustomerId =
    matchedOrder?.customerId ||
    matchedCustomer?.id ||
    shipment.customerId ||
    'primary';
  const ownOrderId =
    matchedOrder?.orderId ||
    matchedCustomer?.orderId ||
    shipment.orderId ||
    `ord-${shipment.id}-${ownCustomerId}`;
  const ownOrderNumber =
    matchedOrder?.orderNumber ||
    matchedCustomer?.customerOrderNumber ||
    effective.customerOrderNumber ||
    effective.orderNumber ||
    '';

  const baseOrder: ShipmentOrder = matchedOrder || {
    id: ownOrderId,
    orderId: ownOrderId,
    shipmentId: shipment.id,
    masterTrackingNumber: shipment.trackingNumber,
    customerId: ownCustomerId,
    customerName: effective.customerName,
    customerPhone: effective.phone,
    orderNumber: ownOrderNumber,
    isPrimary: ownCustomerId === shipment.customerId || ownCustomerId === 'primary',
    currentStageNumber: effective.currentStageNumber,
    currentStage: effective.currentStage,
    status: effective.status,
    stages: effective.stages,
    stageStartedAt:
      effective.stages?.find((s) => s.stageNumber === effective.currentStageNumber)?.startedAt ||
      effective.stageStartedAt ||
      null,
    stageEstimatedAt:
      effective.stages?.find((s) => s.stageNumber === effective.currentStageNumber)?.estimatedAt ||
      effective.stageEstimatedAt ||
      null,
    stageCompletedAt:
      effective.stages?.find((s) => s.stageNumber === effective.currentStageNumber)?.completedAt ||
      null,
    stageDurationDays:
      effective.stages?.find((s) => s.stageNumber === effective.currentStageNumber)?.durationDays ||
      effective.stageDurationDays ||
      1,
    isDelivered: effective.status === 'completed',
    deliveryDate: effective.deliveryDate || effective.deliveredAt,
    orderLocation: effective.orderLocation || effective.destination,
    shipmentSource: effective.shipmentSource || effective.orderWebsite,
    itemsCount: effective.piecesCount,
    totalAmount: effective.totalAmount,
    paidAmount: effective.paidAmount,
    remainingAmount: effective.remainingAmount,
    createdAt: effective.createdAt,
    updatedAt: effective.updatedAt,
  };

  const singleOwnOrder: ShipmentOrder = {
    ...baseOrder,
    notes: undefined,
    packageDetails:
      baseOrder.packageDetails && baseOrder.packageDetails === shipment.notes
        ? undefined
        : baseOrder.packageDetails,
  };

  const sanitized: Shipment = {
    ...effective,
    customerId: ownCustomerId,
    orderId: ownOrderId,
    orderNumber: ownOrderNumber,
    customerOrderNumber: ownOrderNumber,
    notes: undefined,
    additionalCustomers: undefined,
    primaryOrderOverride: undefined,
    orders: [singleOwnOrder],
  };

  return sanitized;
}

/**
 * Strictly scopes notifications to a specific verified customer & order.
 * Never leaks notifications targeted at another customerId, orderId, or phone.
 */
export function filterNotificationsForCustomer(
  notifications: ShipmentNotification[],
  params: {
    shipmentId?: string;
    allowedShipmentIds?: Set<string>;
    customerId?: string;
    orderId?: string;
    phone?: string;
  }
): ShipmentNotification[] {
  const { shipmentId, allowedShipmentIds, customerId, orderId, phone } = params;

  return (notifications || []).filter((n) => {
    if (!n) return false;
    if (isForbiddenDelayNotification(n) || isPrivacyLeakingAlert(n) || (n as any)?.type === 'review') {
      return false;
    }

    const isGlobal =
      n.shipmentId === 'global' &&
      !n.targetCustomerId &&
      !n.orderId &&
      !n.targetCustomerPhone;
    if (isGlobal) return true;

    const matchesShipment =
      (shipmentId && n.shipmentId === shipmentId) ||
      (allowedShipmentIds && allowedShipmentIds.has(n.shipmentId));

    if (shipmentId || (allowedShipmentIds && allowedShipmentIds.size > 0)) {
      if (!matchesShipment) return false;
    }

    const hasExplicitTarget = Boolean(
      n.targetCustomerId || n.orderId || n.targetCustomerPhone
    );

    if (hasExplicitTarget) {
      if (!phone && !customerId && !orderId) return false;
      if (phone && n.targetCustomerPhone && !arePhonesMatching(n.targetCustomerPhone, phone)) {
        return false;
      }
      if (customerId && n.targetCustomerId && n.targetCustomerId !== customerId) {
        return false;
      }
      if (orderId && n.orderId && n.orderId !== orderId) {
        return false;
      }
      const matchesAny =
        Boolean(orderId && n.orderId && n.orderId === orderId) ||
        Boolean(customerId && n.targetCustomerId && n.targetCustomerId === customerId) ||
        Boolean(phone && n.targetCustomerPhone && arePhonesMatching(n.targetCustomerPhone, phone));
      return matchesAny;
    }

    // Legacy notification without targetCustomerId/orderId/phone: only allow if we matched the shipment
    return Boolean(matchesShipment);
  });
}

