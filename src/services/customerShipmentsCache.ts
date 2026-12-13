import type { Shipment } from '../types';
import { stripInvoiceFieldsFromShipment } from '../utils/invoiceSanitizer';

export const DEFAULT_CUSTOMER_CACHE_TTL_MS = 60_000;

export interface CustomerShipmentsStats {
  total: number;
  current: number;
  delayed: number;
  completed: number;
  pending: number;
}

export interface CustomerShipmentsPagination {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface CustomerShipmentsCacheEntry {
  phone: string;
  orderId?: string;
  shipments: Shipment[];
  stats: CustomerShipmentsStats;
  cachedAt: number;
  expiresAt: number;
}

const cacheMap = new Map<string, CustomerShipmentsCacheEntry>();

function normalizeCachePhone(phone: string): string {
  return String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
}

function buildCacheKey(phone: string, orderId?: string): string {
  const clean = normalizeCachePhone(phone);
  const ord = orderId ? String(orderId).trim().toUpperCase() : '';
  return ord ? `${clean}::${ord}` : clean;
}

/**
 * Returns a valid (unexpired) cached customer shipments snapshot, or null if absent/stale.
 * Strictly isolated per normalized customer phone (and optional orderId).
 */
export function getCachedCustomerShipments(
  phone: string,
  orderId?: string,
  nowMs: number = Date.now()
): CustomerShipmentsCacheEntry | null {
  const key = buildCacheKey(phone, orderId);
  if (!key) return null;
  const entry = cacheMap.get(key);
  if (!entry) return null;
  if (nowMs >= entry.expiresAt) {
    cacheMap.delete(key);
    return null;
  }
  return entry;
}

/**
 * Stores a sanitized, customer-scoped shipments snapshot in memory with TTL.
 * Keeps at most 20 distinct customer entries to bound memory usage.
 */
export function setCachedCustomerShipments(
  phone: string,
  data: { shipments: Shipment[]; stats: CustomerShipmentsStats },
  options?: { orderId?: string; ttlMs?: number; nowMs?: number }
): CustomerShipmentsCacheEntry | null {
  const key = buildCacheKey(phone, options?.orderId);
  if (!key) return null;
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = Math.max(5_000, options?.ttlMs ?? DEFAULT_CUSTOMER_CACHE_TTL_MS);

  const entry: CustomerShipmentsCacheEntry = {
    phone: normalizeCachePhone(phone),
    ...(options?.orderId ? { orderId: options.orderId } : {}),
    shipments: data.shipments,
    stats: data.stats,
    cachedAt: nowMs,
    expiresAt: nowMs + ttlMs,
  };

  if (cacheMap.size >= 20 && !cacheMap.has(key)) {
    const oldestKey = cacheMap.keys().next().value;
    if (oldestKey) cacheMap.delete(oldestKey);
  }
  cacheMap.set(key, entry);
  return entry;
}

/**
 * Invalidates cached customer shipments (for a single phone, or all phones if omitted).
 * NEVER touches localStorage pending cloud sync queues.
 */
export function invalidateCustomerShipmentsCache(phone?: string): void {
  if (!phone) {
    cacheMap.clear();
    return;
  }
  const clean = normalizeCachePhone(phone);
  if (!clean) return;
  for (const key of Array.from(cacheMap.keys())) {
    if (key === clean || key.startsWith(`${clean}::`)) {
      cacheMap.delete(key);
    }
  }
}

export function getCustomerShipmentsCacheSize(): number {
  return cacheMap.size;
}

/**
 * Projects a customer-scoped shipment into a lightweight list card payload.
 * Guarantees ZERO cross-customer leakage (`additionalCustomers` removed) and
 * omits heavy unused stage descriptions/coordinates until the customer opens details.
 */
export function projectShipmentForCustomerList(shipment: Shipment): Shipment {
  const cleaned = stripInvoiceFieldsFromShipment(shipment) as Record<string, any>;
  const compactStages = Array.isArray(cleaned.stages)
    ? cleaned.stages.map((st: any) => ({
        stageNumber: st.stageNumber,
        stageName: st.stageName,
        icon: st.icon,
        status: st.status,
        description: '',
        startedAt: st.startedAt ?? null,
        completedAt: st.completedAt ?? null,
        estimatedAt: st.estimatedAt ?? null,
        location: st.location ?? '',
        durationDays: st.durationDays ?? 0,
      }))
    : [];

  return {
    id: cleaned.id,
    trackingNumber: cleaned.trackingNumber,
    customerId: cleaned.customerId,
    customerName: cleaned.customerName,
    phone: cleaned.phone,
    orderId: cleaned.orderId,
    piecesCount: cleaned.piecesCount,
    origin: cleaned.origin,
    destination: cleaned.destination,
    currentStage: cleaned.currentStage,
    currentStageNumber: cleaned.currentStageNumber,
    status: cleaned.status,
    currentLocation: cleaned.currentLocation,
    createdAt: cleaned.createdAt,
    updatedAt: cleaned.updatedAt,
    estimatedDelivery: cleaned.estimatedDelivery,
    controlMode: cleaned.controlMode,
    isExpedited: cleaned.isExpedited,
    deliveredAt: cleaned.deliveredAt,
    deliveryDate: cleaned.deliveryDate,
    totalAmount: cleaned.totalAmount,
    paidAmount: cleaned.paidAmount,
    remainingAmount: cleaned.remainingAmount,
    stages: compactStages,
    // Strictly never include other customers in list view
    additionalCustomers: undefined,
    notes: undefined,
  } as Shipment;
}

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

function normalizeDigitsForMatch(value: string): string {
  const mapped = String(value || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] || ch);
  let digits = mapped.replace(/\D/g, '');
  if (digits.startsWith('00967')) digits = digits.slice(5);
  else if (digits.startsWith('967')) digits = digits.slice(3);
  else if (digits.startsWith('00966')) digits = digits.slice(5);
  else if (digits.startsWith('966')) digits = digits.slice(3);
  else if (digits.startsWith('00971')) digits = digits.slice(5);
  else if (digits.startsWith('971')) digits = digits.slice(3);
  else if (digits.startsWith('00968')) digits = digits.slice(5);
  else if (digits.startsWith('968')) digits = digits.slice(3);
  else if (digits.startsWith('00965')) digits = digits.slice(5);
  else if (digits.startsWith('965')) digits = digits.slice(3);
  return digits.replace(/^0+/, '');
}

function phonesMatchForCustomerScope(p1?: string, p2?: string): boolean {
  const c1 = normalizeDigitsForMatch(p1 || '');
  const c2 = normalizeDigitsForMatch(p2 || '');
  if (!c1 || !c2) return false;
  if (c1 === c2) return true;
  if (c1.length >= 7 && c2.length >= 7 && c1.slice(-7) === c2.slice(-7)) return true;
  if (c1.length >= 8 && c2.length >= 8 && c1.slice(-8) === c2.slice(-8)) return true;
  if (c1.length >= 6 && (c2.endsWith(c1) || c1.endsWith(c2))) return true;
  return false;
}

/**
 * Normalizes a tracking number into a canonical deduplication key
 * (converts Arabic-Indic numerals, uppercases, strips dashes/spaces/punctuation).
 */
export function normalizeTrackingKeyForDedup(trackingNumber?: string): string {
  if (!trackingNumber) return '';
  return String(trackingNumber)
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] || ch)
    .trim()
    .toUpperCase()
    .replace(/[\s#\-_\.:\/\\]/g, '');
}

function isSyntheticTestShipmentId(id?: string): boolean {
  if (!id) return false;
  return /(-ro-test$|^ship-vercel-ro-test$)/i.test(String(id).trim());
}

/**
 * Comparator sorting higher-priority (preferred) customer shipments FIRST (negative = a wins).
 * Prefers: non-test ID > higher syncVersion > fresher updatedAt > higher stage > completed status.
 */
export function compareCustomerShipmentPriority(a: Shipment, b: Shipment): number {
  const aTest = isSyntheticTestShipmentId(a?.id) ? 1 : 0;
  const bTest = isSyntheticTestShipmentId(b?.id) ? 1 : 0;
  if (aTest !== bTest) return aTest - bTest;

  const aVer = Number((a as any)?.syncVersion || 0);
  const bVer = Number((b as any)?.syncVersion || 0);
  if (Number.isFinite(aVer) && Number.isFinite(bVer) && aVer !== bVer) {
    return bVer - aVer;
  }

  const aTs = new Date(a?.updatedAt || a?.createdAt || 0).getTime() || 0;
  const bTs = new Date(b?.updatedAt || b?.createdAt || 0).getTime() || 0;
  if (aTs !== bTs) return bTs - aTs;

  const aStage = Number(a?.currentStageNumber || 0);
  const bStage = Number(b?.currentStageNumber || 0);
  if (aStage !== bStage) return bStage - aStage;

  const aDone = a?.status === 'completed' ? 1 : 0;
  const bDone = b?.status === 'completed' ? 1 : 0;
  if (aDone !== bDone) return bDone - aDone;

  return 0;
}

/**
 * Enforces strict per-customer uniqueness by normalized tracking number:
 * - When `verifiedPhone` is supplied, drops any shipment that does not belong to that phone.
 * - Collapses duplicate tracking numbers down to ONE winning (freshest, non-test) shipment.
 */
export function deduplicateCustomerShipmentsByTracking(
  shipments: Shipment[],
  verifiedPhone?: string
): Shipment[] {
  if (!Array.isArray(shipments) || shipments.length === 0) return [];

  const filtered: Shipment[] = [];
  for (const s of shipments) {
    if (!s) continue;
    if (verifiedPhone) {
      const ownsPrimary = phonesMatchForCustomerScope(s.phone, verifiedPhone);
      const ownsAdditional = Array.isArray(s.additionalCustomers)
        ? s.additionalCustomers.some((c) => phonesMatchForCustomerScope(c?.phone, verifiedPhone))
        : false;
      if (!ownsPrimary && !ownsAdditional) continue;
    }
    const trackingKey = normalizeTrackingKeyForDedup(s.trackingNumber);
    if (!trackingKey && !s.id) continue;
    filtered.push(s);
  }

  // First pick the winning (freshest, non-test) shipment ID for each canonical tracking number
  const winningByTracking = new Map<string, Shipment>();
  for (const s of filtered) {
    const trackingKey = normalizeTrackingKeyForDedup(s.trackingNumber);
    const dedupKey = trackingKey ? `trk:${trackingKey}` : `id:${s.id || ''}`;
    const existing = winningByTracking.get(dedupKey);
    if (!existing || compareCustomerShipmentPriority(s, existing) < 0) {
      winningByTracking.set(dedupKey, s);
    }
  }

  // Then keep one entry per distinct order inside each winning shipment ID
  // so a customer with 2+ orders inside the same consolidated shipment sees ALL their orders,
  // while duplicate DB/test shipment IDs with the same tracking number remain collapsed to the winner.
  const dedupedOrders = new Map<string, Shipment>();
  for (const s of filtered) {
    const trackingKey = normalizeTrackingKeyForDedup(s.trackingNumber);
    const dedupKey = trackingKey ? `trk:${trackingKey}` : `id:${s.id || ''}`;
    const winner = winningByTracking.get(dedupKey);
    if (!winner || s.id !== winner.id) continue;

    const orderKey =
      s.orderId ||
      s.orders?.[0]?.orderId ||
      s.customerOrderNumber ||
      s.orders?.[0]?.orderNumber ||
      s.customerId ||
      'primary';
    const entryKey = `${s.id}::${orderKey}`;
    const existingEntry = dedupedOrders.get(entryKey);
    if (!existingEntry || compareCustomerShipmentPriority(s, existingEntry) < 0) {
      dedupedOrders.set(entryKey, s);
    }
  }

  return Array.from(dedupedOrders.values());
}

