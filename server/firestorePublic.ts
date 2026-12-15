import crypto from 'crypto';
import firebaseConfig from '../firebase-applet-config.json';
import { isPhoneMatching, cleanPhoneNumber, cleanTrackingNumber } from './db';
import type { Shipment, TrackingVerificationResult } from '../src/types';

export const SERVER_FIREBASE_IDENTITY = Object.freeze({
  projectId: String(firebaseConfig.projectId || ''),
  appId: String(firebaseConfig.appId || ''),
  firestoreDatabaseId: String(firebaseConfig.firestoreDatabaseId || '(default)'),
  authDomain: String(firebaseConfig.authDomain || ''),
});

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  SERVER_FIREBASE_IDENTITY.projectId
)}/databases/${encodeURIComponent(SERVER_FIREBASE_IDENTITY.firestoreDatabaseId)}/documents`;

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function buildServerTrackingTokens(trackingNumber?: string): string[] {
  const tokens = new Set<string>();
  const clean = cleanTrackingNumber(trackingNumber || '');
  if (!clean || clean.length < 2) return [];
  tokens.add(clean);
  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 4) tokens.add(digits);
  if (digits.length > 5) {
    tokens.add(digits.slice(-5));
    tokens.add(digits.slice(-4));
  } else if (digits.length === 5) {
    tokens.add(digits.slice(-4));
  }
  if (clean.startsWith('TS') && clean.length > 4) {
    tokens.add(clean.slice(2));
  }
  return Array.from(tokens);
}

function buildServerPhoneToken(phone?: string): string | null {
  const clean = cleanPhoneNumber(phone || '');
  if (!clean || clean.length < 4) return null;
  return clean.length >= 7 ? `last7:${clean.slice(-7)}` : `full:${clean}`;
}

export function buildServerOrderScopedTrackToken(trackingNumber?: string, orderId?: string): string | null {
  const cleanTrack = cleanTrackingNumber(trackingNumber || '');
  const cleanOrder = (orderId || '').trim();
  if (!cleanTrack || cleanTrack.length < 2 || !cleanOrder) return null;
  return `${cleanTrack}#ORD:${cleanOrder}`;
}

export function buildServerPublicTrackingDocId(trackToken: string, phoneToken: string): string {
  return `trk_${sha256Hex(`${trackToken}::${phoneToken}`).slice(0, 48)}`;
}

export function buildServerPublicPhoneDocId(phone?: string): string | null {
  const pToken = buildServerPhoneToken(phone);
  if (!pToken) return null;
  return `ph_${sha256Hex(pToken).slice(0, 48)}`;
}

/**
 * Recursively decode a Cloud Firestore REST v1 Value object into plain JSON.
 */
export function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('bytesValue' in val) return String(val.bytesValue);
  if ('arrayValue' in val) {
    const items = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return items.map(decodeFirestoreValue);
  }
  if ('mapValue' in val) {
    const out: Record<string, any> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function decodeFirestoreDocument(docJson: any): Record<string, any> | null {
  if (!docJson || typeof docJson !== 'object' || !docJson.fields) return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(docJson.fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

/**
 * Strip internal admin notes, sibling customer records, and internal store financials
 * before sending any shipment payload back to a public customer endpoint.
 */
export function stripInternalCustomerFields(shipment: Shipment): Shipment {
  const copy: any = { ...shipment };
  delete copy.additionalCustomers;
  delete copy.notes;
  delete copy.primaryOrderOverride;
  delete copy.originalOrderPrice;
  delete copy.commissionAmount;
  delete copy.shippingCostAmount;
  delete copy.customsAmount;
  delete copy.discountAmount;
  if (Array.isArray(copy.orders) && copy.orders.length > 1) {
    copy.orders = copy.orders.slice(0, 1);
  }
  if (Array.isArray(copy.orders) && copy.orders.length === 1) {
    const ord = { ...copy.orders[0] };
    delete ord.notes;
    delete ord.exceptionalNote;
    delete ord.exceptionalOverrideBy;
    copy.orders = [ord];
  }
  return copy as Shipment;
}

/**
 * Compare two shipment records deterministically using syncVersion first (immune to clock skew),
 * then updatedAt/createdAt timestamps. Returns true if `candidate` is at least as fresh as `current`.
 */
export function isCandidateShipmentFresher(
  candidate: Partial<Shipment>,
  current: Partial<Shipment>,
  preferCandidateOnTie = true
): boolean {
  const candVer = Number(candidate.syncVersion || 0);
  const currVer = Number(current.syncVersion || 0);
  if (candVer > 0 && currVer > 0 && candVer !== currVer) {
    return candVer > currVer;
  }
  const candTs = new Date(candidate.updatedAt || candidate.createdAt || 0).getTime();
  const currTs = new Date(current.updatedAt || current.createdAt || 0).getTime();
  if (candTs !== currTs) {
    return candTs > currTs;
  }
  return preferCandidateOnTie;
}

async function fetchFirestoreDocWithTimeout(
  collectionPath: string,
  docId: string,
  timeoutMs = 3500
): Promise<{ status: number; data: Record<string, any> | null; updateTime?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${FIRESTORE_REST_BASE}/${collectionPath}/${encodeURIComponent(docId)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (res.status === 404) {
      return { status: 404, data: null };
    }
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const json: any = await res.json().catch(() => null);
    return {
      status: 200,
      data: decodeFirestoreDocument(json),
      updateTime: typeof json?.updateTime === 'string' ? json.updateTime : undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Safe non-secret Firebase/Firestore health check for GET /api/health.
 */
export async function checkFirestoreHealth(): Promise<{
  reachable: boolean;
  httpStatus: number;
  latencyMs: number;
  lastSettingsUpdate?: string;
}> {
  if (process.env.VITEST) {
    return { reachable: true, httpStatus: 200, latencyMs: 0 };
  }
  const started = Date.now();
  try {
    const res = await fetchFirestoreDocWithTimeout('settings', 'store_config', 3000);
    return {
      reachable: res.status === 200 || res.status === 404,
      httpStatus: res.status,
      latencyMs: Date.now() - started,
      lastSettingsUpdate: res.updateTime,
    };
  } catch {
    return {
      reachable: false,
      httpStatus: 503,
      latencyMs: Date.now() - started,
    };
  }
}

/**
 * Server-side unified lookup against Cloud Firestore `/public_tracking/{lookupId}`
 * with strict server-side phone ownership verification and internal field stripping.
 */
export async function fetchPublicTrackingFromFirestore(
  trackingNumber: string,
  phone?: string,
  options?: { allowOpenFallback?: boolean; orderId?: string }
): Promise<{
  found: boolean;
  reachable: boolean;
  statusCode: number;
  result?: TrackingVerificationResult;
}> {
  if (process.env.VITEST && process.env.ENABLE_FIRESTORE_REST_IN_TEST !== '1') {
    return { found: false, reachable: false, statusCode: 404 };
  }

  const tokens = buildServerTrackingTokens(trackingNumber);
  if (tokens.length === 0) {
    return { found: false, reachable: true, statusCode: 400 };
  }

  const orderScopedToken = buildServerOrderScopedTrackToken(trackingNumber, options?.orderId);
  const pToken = buildServerPhoneToken(phone);
  const candidateIds: string[] = [];
  if (orderScopedToken) {
    if (pToken) {
      candidateIds.push(buildServerPublicTrackingDocId(orderScopedToken, pToken));
    }
    if (options?.allowOpenFallback) {
      candidateIds.push(buildServerPublicTrackingDocId(orderScopedToken, 'open'));
    }
  }
  for (const t of tokens) {
    if (pToken) {
      candidateIds.push(buildServerPublicTrackingDocId(t, pToken));
    }
    if (options?.allowOpenFallback) {
      candidateIds.push(buildServerPublicTrackingDocId(t, 'open'));
    }
  }

  const uniqueCandidateIds = Array.from(new Set(candidateIds));
  if (uniqueCandidateIds.length === 0) {
    return { found: false, reachable: true, statusCode: 400 };
  }

  let anyReachable = false;
  let phoneMismatchOrderResult: {
    rawShipment: Shipment;
    events: any[];
    notifications: any[];
  } | null = null;

  for (const docId of uniqueCandidateIds) {
    try {
      const res = await fetchFirestoreDocWithTimeout('public_tracking', docId, 3200);
      if (res.status === 404) {
        anyReachable = true;
        continue;
      }
      if (res.status === 200 && res.data && res.data.isPublicLookup === true && res.data.shipment) {
        anyReachable = true;
        const rawShipment = res.data.shipment as Shipment;
        const matchedCustomer = res.data.matchedCustomer;
        const matchedOrder = res.data.matchedOrder;

        // Re-verify phone ownership on the server (never trust lookup key alone)
        if (!options?.allowOpenFallback) {
          const verifiedPhone =
            isPhoneMatching(rawShipment.phone || '', phone || '') ||
            isPhoneMatching(matchedCustomer?.phone || '', phone || '') ||
            isPhoneMatching(matchedOrder?.customerPhone || '', phone || '');
          if (!verifiedPhone) {
            return {
              found: false,
              reachable: true,
              statusCode: 403,
              result: {
                success: false,
                statusCode: 403,
                error: 'رقم الهاتف المدخل غير مطابق لرقم الهاتف المسجل في هذه الشحنة.',
              },
            };
          }
        }

        if (options?.orderId && matchedOrder?.orderId && matchedOrder.orderId !== options.orderId) {
          // If the same verified phone owns another order inside this consolidated shipment,
          // check if another candidate or public_phone_tracking holds the requested own order.
          phoneMismatchOrderResult = {
            rawShipment,
            events: Array.isArray(res.data.events) ? res.data.events : [],
            notifications: Array.isArray(res.data.notifications) ? res.data.notifications : [],
          };
          continue;
        }

        const sanitized = stripInternalCustomerFields(rawShipment);
        return {
          found: true,
          reachable: true,
          statusCode: 200,
          result: {
            success: true,
            statusCode: 200,
            shipment: sanitized,
            matchedCustomer,
            matchedOrder: matchedOrder || undefined,
            events: Array.isArray(res.data.events) ? res.data.events : [],
            notifications: Array.isArray(res.data.notifications) ? res.data.notifications : [],
          },
        };
      }
    } catch {
      // network/timeout — continue trying or mark unreachable
    }
  }

  if (phoneMismatchOrderResult && options?.orderId && phone) {
    try {
      const byPhone = await fetchPublicPhoneTrackingFromFirestore(phone);
      const siblingOwn = byPhone.shipments.find(
        (s) =>
          (s.id === phoneMismatchOrderResult!.rawShipment.id ||
            cleanTrackingNumber(s.trackingNumber) === cleanTrackingNumber(trackingNumber)) &&
          (s.orderId === options.orderId ||
            s.orders?.some((o) => o.orderId === options.orderId || o.orderNumber === options.orderId))
      );
      if (siblingOwn) {
        const siblingOrder =
          siblingOwn.orders?.find((o) => o.orderId === options.orderId || o.orderNumber === options.orderId) ||
          siblingOwn.orders?.[0];
        return {
          found: true,
          reachable: true,
          statusCode: 200,
          result: {
            success: true,
            statusCode: 200,
            shipment: stripInternalCustomerFields(siblingOwn),
            matchedCustomer: siblingOrder
              ? {
                  id: siblingOrder.customerId,
                  orderId: siblingOrder.orderId,
                  name: siblingOrder.customerName || siblingOwn.customerName,
                  phone: siblingOrder.customerPhone || phone,
                  customerOrderNumber: siblingOrder.orderNumber,
                  currentStageNumber: siblingOrder.currentStageNumber,
                  currentStage: siblingOrder.currentStage,
                  status: siblingOrder.status,
                  isDelivered: siblingOrder.isDelivered,
                  stages: siblingOrder.stages,
                }
              : undefined,
            matchedOrder: siblingOrder,
            events: phoneMismatchOrderResult.events.filter(
              (e) => !e.orderId || e.orderId === options.orderId
            ),
            notifications: phoneMismatchOrderResult.notifications.filter(
              (n) => !n.orderId || n.orderId === options.orderId
            ),
          },
        };
      }
    } catch {
      // fall through to 403
    }

    return {
      found: false,
      reachable: true,
      statusCode: 403,
      result: {
        success: false,
        statusCode: 403,
        error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
      },
    };
  }

  return {
    found: false,
    reachable: anyReachable,
    statusCode: anyReachable ? 404 : 503,
  };
}

/**
 * Server-side unified lookup against Cloud Firestore `/public_phone_tracking/{phoneKey}`
 * with server-side phone verification and internal field stripping.
 */
export async function fetchPublicPhoneTrackingFromFirestore(
  phone: string
): Promise<{ found: boolean; reachable: boolean; shipments: Shipment[] }> {
  if (process.env.VITEST && process.env.ENABLE_FIRESTORE_REST_IN_TEST !== '1') {
    return { found: false, reachable: false, shipments: [] };
  }

  const docId = buildServerPublicPhoneDocId(phone);
  if (!docId) {
    return { found: false, reachable: true, shipments: [] };
  }

  try {
    const res = await fetchFirestoreDocWithTimeout('public_phone_tracking', docId, 3200);
    if (res.status === 404) {
      return { found: false, reachable: true, shipments: [] };
    }
    if (res.status === 200 && res.data && res.data.isPublicLookup === true && Array.isArray(res.data.shipments)) {
      const verified = (res.data.shipments as Shipment[])
        .filter(
          (s) =>
            s &&
            s.trackingNumber &&
            (isPhoneMatching(s.phone || '', phone) ||
              isPhoneMatching(s.orders?.[0]?.customerPhone || '', phone))
        )
        .map(stripInternalCustomerFields);
      return { found: verified.length > 0, reachable: true, shipments: verified };
    }
    return { found: false, reachable: false, shipments: [] };
  } catch {
    return { found: false, reachable: false, shipments: [] };
  }
}
