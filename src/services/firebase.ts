import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocFromServer,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  documentId,
  getCountFromServer,
  runTransaction,
  disableNetwork,
  type Firestore,
  type QueryConstraint,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  Shipment,
  ShipmentCustomer,
  ShipmentEvent,
  ShipmentNotification,
  ShipmentStatus,
  StoreSettings,
  Customer,
  PointsLedgerEntry,
  LoyaltyReward,
  RewardRedemption,
  CustomerReferral,
  LoyaltySettings,
  TrackingVerificationResult,
  CloudSyncState,
  SaveOperationStatus,
} from '../types';
import { DEFAULT_STAGE_CONFIG } from '../data/initialData';
import {
  ensureConsolidatedOrders,
  sanitizeShipmentForCustomer,
  filterNotificationsForCustomer,
} from '../utils/stageEngine';
import {
  stripInvoiceFieldsFromShipment,
  stripInvoiceFieldsFromCustomer,
} from '../utils/invoiceSanitizer';
import {
  verifyFirestoreDatabaseId,
  logShipmentPathDiagnostic,
} from './firestoreDiagnostics';
import {
  isTimeoutError,
  isTransientNetworkError,
  isQuotaExceededError,
  isQuotaCooldownActive,
  markQuotaExceeded,
  markSdkStreamStalled,
  shouldPreferRestTransport,
  restGetDocument,
  restListCollection,
  restPatchDocument,
  restDeleteDocument,
} from './firestoreRestClient';
import {
  DEFAULT_FIRESTORE_PAGE_SIZE,
  DEFAULT_LIVE_SHIPMENTS_LIMIT,
  computeShipmentContentFingerprint,
  createShipmentSyncHub,
  fetchAllPaginatedWithDedup,
  type PaginatedQueryResult,
} from './firestoreSyncHub';
import {
  ShipmentVersionConflictError,
  evaluateOptimisticWrite,
  evaluateRedemptionTransaction,
  generateOperationId,
  readDocumentVersion,
  recordMutationFailure,
  resolveActorId,
} from './firestoreConcurrency';

export const FIREBASE_ENV_IDENTITY = Object.freeze({
  projectId: String(firebaseConfig.projectId || ''),
  appId: String(firebaseConfig.appId || ''),
  firestoreDatabaseId: String(firebaseConfig.firestoreDatabaseId || '(default)'),
  authDomain: String(firebaseConfig.authDomain || ''),
});

// Force long polling immediately instead of buffered chunked streaming (prevents 10s WebChannel stalls in iframes/proxies)
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
function initResilientFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}
export const db = initResilientFirestore();
verifyFirestoreDatabaseId(db);

function switchToRestTransport(): void {
  markSdkStreamStalled();
  disableNetwork(db).catch(() => {});
}
export const auth = getAuth(app);
if (typeof window !== 'undefined') {
  setPersistence(auth, browserLocalPersistence).catch(() => {});
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  const isTransientTimeout = errInfo.error.toLowerCase().includes('timeout');
  const isTransientNetwork = isTransientNetworkError(error) || isTransientNetworkError(errInfo.error);
  const isQuotaError = isQuotaExceededError(errInfo.error);
  if (isTransientTimeout) {
    console.warn('Firestore Transient Timeout: ', JSON.stringify(errInfo));
  } else if (isTransientNetwork) {
    console.warn('Firestore Transient Network: ', JSON.stringify(errInfo));
  } else if (isQuotaError) {
    markQuotaExceeded();
    console.warn('Firestore Quota Exceeded: ', JSON.stringify(errInfo));
  } else {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  }
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const verifyViaRest = async (reason?: string) => {
    try {
      await restGetDocument('test', 'connection', {
        requireAuth: false,
        timeoutMs: 4000,
      });
      switchToRestTransport();
      console.warn(
        reason ||
          '[Firestore Sync] SDK streaming channel stalled; using stateless Firestore REST transport.'
      );
    } catch (restError) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      if (!isTransientNetworkError(restError) && !isTimeoutError(restError)) {
        console.error('Please check your Firebase configuration.');
      } else {
        switchToRestTransport();
        console.warn('[Firestore Sync] Cloud Firestore backend temporarily unreachable.');
      }
    }
  };

  if (shouldPreferRestTransport()) {
    await verifyViaRest();
    return;
  }

  try {
    await Promise.race([
      getDocFromServer(doc(db, 'test', 'connection')),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Firestore connection test timeout')), 5500)
      ),
    ]);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error || '');
    const isOfflineOrTimeout =
      msg.includes('the client is offline') ||
      isTimeoutError(error) ||
      isTransientNetworkError(error);
    if (!isOfflineOrTimeout) return;

    // Halt the WebChannel watch stream before @firebase/firestore's 10s OnlineStateTracker timer fires
    switchToRestTransport();
    await verifyViaRest();
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

const SHIPMENTS_COLLECTION = 'shipments';
const PUBLIC_TRACKING_COLLECTION = 'public_tracking';
const PUBLIC_PHONE_COLLECTION = 'public_phone_tracking';
const SETTINGS_COLLECTION = 'settings';
const CUSTOMERS_COLLECTION = 'customers';
const POINTS_LEDGER_COLLECTION = 'points_ledger';
const REWARDS_COLLECTION = 'rewards';
const REDEMPTIONS_COLLECTION = 'redemptions';
const REFERRALS_COLLECTION = 'referrals';
const LOYALTY_SETTINGS_COLLECTION = 'loyalty_settings';

function getSessionAdminEmail(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('topstore_admin_auth_v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.role === 'admin' && typeof parsed?.email === 'string' && parsed.email.includes('@')) {
      return parsed.email.trim().toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

const VALID_STATUSES: ShipmentStatus[] = ['completed', 'current', 'pending', 'delayed', 'paused'];

/**
 * Resilient Firestore document write: tries JS SDK first, and if the stateful
 * WebChannel/LongPolling stream stalls past `sdkTimeoutMs`, fails over to the
 * stateless authenticated Firestore REST v1 API (same security rules & Bearer token).
 */
const QUOTA_EXCEEDED_USER_MSG =
  'تم تجاوز الحصة اليومية المجانية للكتابة في Firestore (40,000 وحدة كتابة/يوم). تتجدد الحصة منتصف الليل بتوقيت المحيط الهادئ أو بعد ترقية قاعدة البيانات.';

async function writeDocResilient(
  collectionName: string,
  docId: string,
  payload: Record<string, any>,
  options?: { merge?: boolean; sdkTimeoutMs?: number; restTimeoutMs?: number }
): Promise<void> {
  if (isQuotaCooldownActive()) {
    throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
  }
  const merge = options?.merge ?? false;
  const sdkTimeoutMs = options?.sdkTimeoutMs ?? 6000;
  const restTimeoutMs = options?.restTimeoutMs ?? 18000;

  if (shouldPreferRestTransport()) {
    try {
      await restPatchDocument(collectionName, docId, payload, {
        auth,
        merge,
        timeoutMs: restTimeoutMs,
      });
      return;
    } catch (err) {
      if (isQuotaExceededError(err)) markQuotaExceeded();
      throw err;
    }
  }

  const ref = doc(db, collectionName, docId);
  try {
    await Promise.race([
      merge ? setDoc(ref, payload, { merge: true }) : setDoc(ref, payload),
      new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error('Firestore write timeout')), sdkTimeoutMs)
      ),
    ]);
  } catch (err) {
    if (isQuotaExceededError(err)) {
      markQuotaExceeded();
      throw err;
    }
    if (!isTimeoutError(err) && !isTransientNetworkError(err)) throw err;
    switchToRestTransport();
    console.warn(
      `[Firestore Sync] SDK write stream stalled on ${collectionName}/${docId}; switching to stateless REST transport.`
    );
    try {
      await restPatchDocument(collectionName, docId, payload, {
        auth,
        merge,
        timeoutMs: restTimeoutMs,
      });
    } catch (restErr) {
      if (isQuotaExceededError(restErr)) markQuotaExceeded();
      throw restErr;
    }
  }
}

async function readDocResilient(
  collectionName: string,
  docId: string,
  options?: {
    requireAuth?: boolean;
    fromServer?: boolean;
    sdkTimeoutMs?: number;
    restTimeoutMs?: number;
  }
): Promise<Record<string, any> | null> {
  const requireAuth = options?.requireAuth ?? false;
  const fromServer = options?.fromServer ?? false;
  const sdkTimeoutMs = options?.sdkTimeoutMs ?? 5500;
  const restTimeoutMs = options?.restTimeoutMs ?? 12000;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('the client is offline');
  }

  if (shouldPreferRestTransport()) {
    return await restGetDocument(collectionName, docId, {
      auth,
      requireAuth,
      timeoutMs: restTimeoutMs,
    });
  }

  const ref = doc(db, collectionName, docId);
  try {
    const snap = await Promise.race([
      fromServer ? getDocFromServer(ref).catch(() => getDoc(ref)) : getDoc(ref),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Firestore read timeout')), sdkTimeoutMs)
      ),
    ]);
    return snap.exists() ? (snap.data() as Record<string, any>) : null;
  } catch (err) {
    if (!isTimeoutError(err) && !isTransientNetworkError(err)) throw err;
    switchToRestTransport();
    console.warn(
      `[Firestore Sync] SDK read stream stalled on ${collectionName}/${docId}; switching to stateless REST transport.`
    );
    return await restGetDocument(collectionName, docId, {
      auth,
      requireAuth,
      timeoutMs: restTimeoutMs,
    });
  }
}

async function listCollectionPageSdk(
  collectionName: string,
  options?: {
    pageSize?: number;
    afterCursor?: string | null;
    sdkTimeoutMs?: number;
    direction?: 'asc' | 'desc';
    whereEq?: { field: string; value: unknown };
  }
): Promise<PaginatedQueryResult<Record<string, any>>> {
  const pageSize = Math.min(200, Math.max(1, options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE));
  const sdkTimeoutMs = options?.sdkTimeoutMs ?? 6000;
  const direction = options?.direction ?? 'asc';

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('the client is offline');
  }

  const colRef = collection(db, collectionName);
  const constraints: QueryConstraint[] = [];
  if (options?.whereEq) {
    constraints.push(where(options.whereEq.field, '==', options.whereEq.value));
  }
  constraints.push(orderBy(documentId(), direction));
  if (options?.afterCursor) {
    constraints.push(startAfter(options.afterCursor));
  }
  constraints.push(limit(pageSize));
  const q = query(colRef, ...constraints);

  const runOnce = () =>
    Promise.race([
      getDocs(q),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Firestore read timeout')), sdkTimeoutMs)
      ),
    ]);

  let snapshot;
  try {
    snapshot = await runOnce();
  } catch (err) {
    const errCode = String((err as any)?.code || '').toLowerCase();
    if (errCode.includes('permission-denied') && auth.currentUser) {
      await auth.currentUser.getIdToken(true);
      snapshot = await runOnce();
    } else {
      throw err;
    }
  }

  const items: Record<string, any>[] = [];
  let lastId: string | null = null;
  snapshot.forEach((docSnap) => {
    lastId = docSnap.id;
    const raw = docSnap.data() as Record<string, any>;
    items.push(raw && raw.id ? raw : { id: docSnap.id, ...raw });
  });

  const hasMore = snapshot.size >= pageSize && lastId !== null && lastId !== options?.afterCursor;
  return {
    items,
    hasMore,
    nextCursor: hasMore ? lastId : null,
    pageSize,
    pagesLoaded: 1,
  };
}

async function listCollectionResilient(
  collectionName: string,
  options?: {
    requireAuth?: boolean;
    sdkTimeoutMs?: number;
    restTimeoutMs?: number;
    pageSize?: number;
    maxPages?: number;
  }
): Promise<Record<string, any>[]> {
  const requireAuth = options?.requireAuth ?? true;
  const sdkTimeoutMs = options?.sdkTimeoutMs ?? 6000;
  const restTimeoutMs = options?.restTimeoutMs ?? 15000;
  const pageSize = Math.min(200, Math.max(1, options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE));
  const maxPages = Math.min(100, Math.max(1, options?.maxPages ?? 40));

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('the client is offline');
  }

  if (shouldPreferRestTransport()) {
    return await restListCollection(collectionName, {
      auth,
      requireAuth,
      pageSize,
      maxPages,
      timeoutMs: restTimeoutMs,
    });
  }

  try {
    const res = await fetchAllPaginatedWithDedup<Record<string, any>>(
      (size, cursor) =>
        listCollectionPageSdk(collectionName, {
          pageSize: size,
          afterCursor: cursor,
          sdkTimeoutMs,
        }),
      { pageSize, maxPages }
    );
    return res.items;
  } catch (err) {
    if (!isTimeoutError(err) && !isTransientNetworkError(err)) throw err;
    switchToRestTransport();
    console.warn(
      `[Firestore Sync] SDK list stream stalled on ${collectionName}; switching to stateless REST transport.`
    );
    return await restListCollection(collectionName, {
      auth,
      requireAuth,
      pageSize,
      maxPages,
      timeoutMs: restTimeoutMs,
    });
  }
}

async function deleteDocResilient(
  collectionName: string,
  docId: string,
  options?: { sdkTimeoutMs?: number; restTimeoutMs?: number }
): Promise<void> {
  const sdkTimeoutMs = options?.sdkTimeoutMs ?? 6000;
  const restTimeoutMs = options?.restTimeoutMs ?? 12000;

  if (shouldPreferRestTransport()) {
    await restDeleteDocument(collectionName, docId, { auth, timeoutMs: restTimeoutMs });
    return;
  }

  const ref = doc(db, collectionName, docId);
  try {
    await Promise.race([
      deleteDoc(ref),
      new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error('Firestore delete timeout')), sdkTimeoutMs)
      ),
    ]);
  } catch (err) {
    if (!isTimeoutError(err) && !isTransientNetworkError(err)) throw err;
    switchToRestTransport();
    await restDeleteDocument(collectionName, docId, { auth, timeoutMs: restTimeoutMs });
  }
}

// ==========================================
// Self-contained Normalization & SHA-256 Keying
// ==========================================

function normalizeTextLocal(str: string): string {
  if (!str) return '';
  return String(str)
    .replace(/[\u0660-\u0669]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 48))
    .replace(/[\u06F0-\u06F9]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x06F0 + 48))
    .replace(/[\u200B-\u200F\uFEFF\u202A-\u202E\u2060-\u206F]/g, '');
}

function cleanTrackLocal(tracking: string): string {
  if (!tracking) return '';
  return normalizeTextLocal(tracking)
    .trim()
    .toUpperCase()
    .replace(/[\s#\-_\.:\/\\]/g, '');
}

function cleanPhoneLocal(phone: string): string {
  if (!phone) return '';
  let digits = normalizeTextLocal(phone).replace(/\D/g, '');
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
  digits = digits.replace(/^0+/, '');
  return digits;
}

function isPhoneMatchLocal(p1: string, p2: string): boolean {
  const c1 = cleanPhoneLocal(p1);
  const c2 = cleanPhoneLocal(p2);
  if (!c1 || !c2) return false;
  if (c1 === c2) return true;
  if (c1.length >= 7 && c2.length >= 7 && c1.slice(-7) === c2.slice(-7)) return true;
  if (c1.length >= 8 && c2.length >= 8 && c1.slice(-8) === c2.slice(-8)) return true;
  if (c1.length >= 6 && c2.endsWith(c1)) return true;
  if (c2.length >= 6 && c1.endsWith(c2)) return true;
  return false;
}

/**
 * Deterministic NIST FIPS 180-4 SHA-256 hex digest (pure TypeScript, works identically
 * across browser HTTPS/HTTP, Node.js, Vercel Lambdas, and Vitest without external deps).
 */
export function sha256Hex(message: string): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

function buildTrackingTokens(trackingNumber?: string, ...extraOrderNumbers: Array<string | undefined>): string[] {
  const tokens = new Set<string>();
  const addToken = (raw?: string) => {
    const clean = cleanTrackLocal(raw || '');
    if (!clean || clean.length < 2) return;
    tokens.add(clean);
    const digits = clean.replace(/\D/g, '');
    if (digits.length >= 4) {
      tokens.add(digits);
    }
    if (digits.length > 5) {
      tokens.add(digits.slice(-5));
      tokens.add(digits.slice(-4));
    } else if (digits.length === 5) {
      tokens.add(digits.slice(-4));
    }
    if (clean.startsWith('TS') && clean.length > 4) {
      tokens.add(clean.slice(2));
    }
  };
  addToken(trackingNumber);
  for (const extra of extraOrderNumbers) {
    addToken(extra);
  }
  return Array.from(tokens);
}

function buildPhoneToken(phone?: string): string | null {
  const clean = cleanPhoneLocal(phone || '');
  if (!clean || clean.length < 4) return null;
  return clean.length >= 7 ? `last7:${clean.slice(-7)}` : `full:${clean}`;
}

export function buildOrderScopedTrackToken(trackingNumber?: string, orderId?: string): string | null {
  const clean = cleanTrackLocal(trackingNumber || '');
  const cleanOrder = (orderId || '').trim();
  if (!clean || clean.length < 2 || !cleanOrder) return null;
  return `${clean}#ORD:${cleanOrder}`;
}

export function buildPublicTrackingDocId(trackToken: string, phoneToken: string): string {
  return `trk_${sha256Hex(`${trackToken}::${phoneToken}`).slice(0, 48)}`;
}

export function buildPublicPhoneDocId(phone?: string): string | null {
  const pToken = buildPhoneToken(phone);
  if (!pToken) return null;
  return `ph_${sha256Hex(pToken).slice(0, 48)}`;
}

/**
 * Pure helper returning the exact `/public_tracking/{lookupId}` document IDs
 * checked for a given tracking number & phone (used by diagnostics & lookup).
 */
export function getPublicTrackingCandidateIds(
  trackingNumber: string,
  phone?: string,
  allowOpenFallback = false,
  orderId?: string
): string[] {
  const trackTokens = buildTrackingTokens(trackingNumber);
  const orderScopedToken = buildOrderScopedTrackToken(trackingNumber, orderId);
  const pToken = buildPhoneToken(phone);
  const candidateIds: string[] = [];
  if (orderScopedToken) {
    if (pToken) {
      candidateIds.push(buildPublicTrackingDocId(orderScopedToken, pToken));
    }
    if (allowOpenFallback || !pToken) {
      candidateIds.push(buildPublicTrackingDocId(orderScopedToken, 'open'));
    }
  }
  if (pToken) {
    for (const t of trackTokens) {
      candidateIds.push(buildPublicTrackingDocId(t, pToken));
    }
  }
  if (allowOpenFallback || !pToken) {
    for (const t of trackTokens) {
      candidateIds.push(buildPublicTrackingDocId(t, 'open'));
    }
  }
  return Array.from(new Set(candidateIds));
}

export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) return null as unknown as T;
  if (data instanceof Date) {
    return (isNaN(data.getTime()) ? new Date().toISOString() : data.toISOString()) as unknown as T;
  }
  if (Array.isArray(data)) {
    return data
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof data === 'object') {
    const clean: Record<string, any> = {};
    for (const [key, val] of Object.entries(data as Record<string, any>)) {
      if (val !== undefined) {
        clean[key] = sanitizeForFirestore(val);
      }
    }
    return clean as T;
  }
  return data;
}

function clampString(val: unknown, maxLen: number): string | undefined {
  if (val === null || val === undefined) return undefined;
  const s = String(val);
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function clampShipmentForFirestore(shipment: Shipment): Shipment {
  const nowIso = new Date().toISOString();
  const safeStatus: ShipmentStatus = VALID_STATUSES.includes(shipment.status) ? shipment.status : 'current';
  const safeStageNum = Math.max(1, Math.min(8, Number(shipment.currentStageNumber || 1)));
  const cleanTrack = (shipment.trackingNumber || 'TS-0000').trim().slice(0, 64);
  const safeName = (shipment.customerName || 'عميل Darp').trim().slice(0, 160) || 'عميل Darp';
  const safePhone = (shipment.phone || '0000').trim().slice(0, 32) || '0000';
  const safeId =
    String(shipment.id || `ship-${Date.now()}`)
      .replace(/[^a-zA-Z0-9_\-]/g, '-')
      .slice(0, 128) || `ship-${Date.now()}`;
  const validSyncStatuses = ['synced', 'partial', 'out_of_sync'];

  const cloned: any = sanitizeForFirestore({
    ...shipment,
    id: safeId,
    trackingNumber: cleanTrack.length >= 2 ? cleanTrack : `TS-${cleanTrack || '0'}`,
    customerId: (shipment.customerId || `cust-${cleanPhoneLocal(safePhone).slice(-6) || '1'}`).slice(0, 128),
    customerName: safeName,
    phone: safePhone.length >= 4 ? safePhone : safePhone.padStart(4, '0'),
    origin: clampString(shipment.origin, 500) ?? '',
    destination: clampString(shipment.destination, 500) ?? '',
    currentStage: clampString(shipment.currentStage, 500) ?? '',
    currentStageNumber: safeStageNum,
    status: safeStatus,
    notes: clampString(shipment.notes, 5000),
    createdAt: clampString(shipment.createdAt, 64) || nowIso,
    updatedAt: clampString(shipment.updatedAt, 64) || nowIso,
    orders: Array.isArray(shipment.orders) ? shipment.orders.slice(0, 100) : undefined,
    additionalCustomers: Array.isArray(shipment.additionalCustomers)
      ? shipment.additionalCustomers.slice(0, 100)
      : undefined,
    stages: Array.isArray(shipment.stages) ? shipment.stages.slice(0, 12) : [],
  });

  if (!Array.isArray(cloned.orders)) delete cloned.orders;
  if (!Array.isArray(cloned.additionalCustomers)) delete cloned.additionalCustomers;
  if (!Array.isArray(cloned.stages)) cloned.stages = [];
  if (!shipment.primaryOrderOverride) {
    cloned.primaryOrderOverride = null;
  }
  if (cloned.consolidatedSyncStatus && !validSyncStatuses.includes(cloned.consolidatedSyncStatus)) {
    delete cloned.consolidatedSyncStatus;
  }

  return stripInvoiceFieldsFromShipment(cloned) as Shipment;
}

// ==========================================
// Google Cloud Admin Auth Helpers
// ==========================================

export function hasVerifiedFirebaseAdminAuth(): boolean {
  const user = auth.currentUser;
  const expectedEmail = getSessionAdminEmail();
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      expectedEmail &&
      user.email.toLowerCase() === expectedEmail
  );
}

export async function waitForFirebaseAuthReady(timeoutMs = 2500): Promise<boolean> {
  if (hasVerifiedFirebaseAdminAuth()) return true;
  if (typeof window === 'undefined') return false;
  try {
    if (typeof (auth as any).authStateReady === 'function') {
      await Promise.race([
        (auth as any).authStateReady(),
        new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
      ]);
    }
  } catch {
    // ignore readiness errors
  }
  return hasVerifiedFirebaseAdminAuth();
}

export async function getFirebaseAdminIdToken(): Promise<string | null> {
  if (!hasVerifiedFirebaseAdminAuth() || !auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function signInAdminWithGoogle(): Promise<{
  email: string;
  name: string;
  uid: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await signInWithPopup(auth, provider);
    const email = result.user?.email?.toLowerCase() || '';
    const expectedEmail = getSessionAdminEmail();
    if (!result.user?.emailVerified || !email || (expectedEmail && email !== expectedEmail)) {
      await signOut(auth).catch(() => {});
      throw new Error(
        'يجب تسجيل الدخول بحساب مالك النظام المعتمد لتفعيل المزامنة السحابية.'
      );
    }
    return {
      uid: result.user.uid,
      email,
      name: result.user.displayName || 'مالك ومدير Darp',
    };
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'هذا النطاق غير مضاف في قائمة النطاقات المصرح بها (Authorized domains) في Firebase Console. أضف النطاق أو افتح اللوحة من رابط الاستوديو للمزامنة.'
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'المتصفح حظر نافذة تسجيل الدخول عبر Google. يرجى السماح بالنوافذ المنبثقة والمحاولة مرة أخرى.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('تم إغلاق نافذة التحقق من Google قبل إتمام تسجيل الدخول.');
    }
    if (err instanceof Error && err.message) {
      throw err;
    }
    throw new Error('تعذر إتمام المصادقة السحابية عبر Google.');
  }
}

export async function signOutFirebaseAdmin(): Promise<void> {
  sharedShipmentSyncHub.reset();
  lastSyncedShipmentFingerprints.clear();
  try {
    await signOut(auth);
  } catch {
    // ignore sign-out error
  }
}

export function onFirebaseAdminAuthChange(
  callback: (isVerifiedAdmin: boolean, email: string | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    const expectedEmail = getSessionAdminEmail();
    const isOk = Boolean(
      user &&
        user.emailVerified &&
        user.email &&
        expectedEmail &&
        user.email.toLowerCase() === expectedEmail
    );
    if (!isOk) {
      sharedShipmentSyncHub.reset();
    }
    callback(isOk, user?.email ?? null);
  });
}

// ==========================================
// Customer-Isolated Public Tracking Builder
// ==========================================

function buildMatchedCustomerForPrimary(shipment: Shipment): ShipmentCustomer {
  const pOverride = shipment.primaryOrderOverride?.isExceptionalOverride
    ? shipment.primaryOrderOverride
    : undefined;
  const pStatus: ShipmentStatus = pOverride?.status || shipment.status;
  const isDeliv = Boolean(
    pOverride
      ? pOverride.isDelivered || pOverride.status === 'completed'
      : shipment.status === 'completed'
  );
  const stgNum = isDeliv
    ? 8
    : Math.max(1, Math.min(8, Number(pOverride?.currentStageNumber || shipment.currentStageNumber || 1)));
  const cfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === stgNum);
  const rawStageStr = pOverride ? pOverride.currentStage : shipment.currentStage;
  const trimmed = rawStageStr?.trim();
  const pointsElsewhere = Boolean(
    trimmed && DEFAULT_STAGE_CONFIG.some((c) => c.stageName === trimmed && c.stageNumber !== stgNum)
  );
  return {
    id: shipment.customerId || 'primary',
    orderId: pOverride?.orderId || shipment.orderId || `ord-${shipment.id}-primary`,
    name: shipment.customerName,
    phone: shipment.phone,
    customerOrderNumber: shipment.customerOrderNumber || shipment.orderNumber,
    shipmentSource: shipment.shipmentSource || shipment.orderWebsite,
    orderWebsite: shipment.orderWebsite || shipment.shipmentSource,
    orderLocation: shipment.orderLocation || shipment.destination,
    deliveryAddress: shipment.orderLocation || shipment.destination,
    orderDate: shipment.orderDate,
    totalAmount: shipment.totalAmount ?? shipment.originalOrderPrice,
    paidAmount: shipment.paidAmount,
    remainingAmount: shipment.remainingAmount,
    itemsCount: shipment.piecesCount,
    currentStageNumber: stgNum,
    currentStage: isDeliv
      ? 'تم التسليم بنجاح'
      : !pointsElsewhere && trimmed && trimmed !== 'تم التسليم بنجاح'
      ? trimmed
      : cfg?.stageName || 'تجهيز الطلب',
    status: isDeliv ? 'completed' : pStatus,
    isDelivered: isDeliv,
    deliveryDate: isDeliv ? pOverride?.deliveryDate || shipment.deliveryDate || shipment.deliveredAt : undefined,
    stages: pOverride?.stages && pOverride.stages.length > 0 ? pOverride.stages : shipment.stages,
    ...(pOverride
      ? {
          isExceptionalOverride: true,
          exceptionalOverrideAt: pOverride.exceptionalOverrideAt,
          exceptionalOverrideBy: pOverride.exceptionalOverrideBy,
          exceptionalNote: pOverride.exceptionalNote,
          differsFromMasterStage: pOverride.differsFromMasterStage,
        }
      : {}),
  };
}

function buildMatchedCustomerForSub(shipment: Shipment, sub: ShipmentCustomer): ShipmentCustomer {
  const rawStageNum = Math.max(1, Math.min(8, Number(sub.currentStageNumber || shipment.currentStageNumber || 1)));
  const rawCustStatus = sub.status;
  const isCustDelivered = Boolean(
    sub.isDelivered ||
      rawCustStatus === 'completed' ||
      (rawStageNum >= 8 &&
        rawCustStatus !== 'paused' &&
        rawCustStatus !== 'delayed' &&
        rawCustStatus !== 'current')
  );
  const custStageNum = isCustDelivered ? 8 : rawStageNum;
  const stageCfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === custStageNum);
  const custStatus: ShipmentStatus = isCustDelivered
    ? 'completed'
    : rawCustStatus && rawCustStatus !== 'completed'
    ? rawCustStatus
    : shipment.status === 'completed'
    ? 'current'
    : shipment.status || 'current';
  const trimmedStage = sub.currentStage?.trim();
  const pointsElsewhere = Boolean(
    trimmedStage &&
      DEFAULT_STAGE_CONFIG.some(
        (cfg) => cfg.stageName === trimmedStage && cfg.stageNumber !== custStageNum
      )
  );
  return {
    ...sub,
    orderId: sub.orderId || `ord-${shipment.id}-${sub.id}`,
    notes: undefined,
    packageDetails: undefined,
    currentStageNumber: custStageNum,
    currentStage: isCustDelivered
      ? 'تم التسليم بنجاح'
      : !pointsElsewhere && trimmedStage && trimmedStage !== 'تم التسليم بنجاح'
      ? trimmedStage
      : stageCfg?.stageName || shipment.currentStage,
    status: custStatus,
    isDelivered: isCustDelivered,
  };
}

function buildSanitizedPublicEntry(
  shipment: Shipment,
  matchedCustomer: ShipmentCustomer,
  events: ShipmentEvent[],
  notifications: ShipmentNotification[],
  settings?: StoreSettings | null
): {
  safeShipment: Shipment;
  safeMatchedCustomer: Record<string, any>;
  safeMatchedOrder: Record<string, any> | null;
  scopedEvents: ShipmentEvent[];
  scopedNotifications: ShipmentNotification[];
} {
  const orders = ensureConsolidatedOrders(shipment, settings || undefined);
  const matchedOrder =
    orders.find(
      (o) =>
        (matchedCustomer.orderId && o.orderId === matchedCustomer.orderId) ||
        o.customerId === matchedCustomer.id
    ) ||
    orders.find((o) => isPhoneMatchLocal(o.customerPhone, matchedCustomer.phone)) ||
    orders[0] ||
    null;

  const ownOrdersForPhone = orders.filter(
    (o) =>
      o.customerId === matchedCustomer.id ||
      isPhoneMatchLocal(o.customerPhone, matchedCustomer.phone)
  );

  const rawSanitized = stripInvoiceFieldsFromShipment(
    sanitizeShipmentForCustomer(shipment, matchedCustomer, matchedOrder)
  );
  const safeShipment = sanitizeForFirestore({ ...rawSanitized }) as Record<string, any>;
  delete safeShipment.additionalCustomers;
  delete safeShipment.notes;
  delete safeShipment.primaryOrderOverride;
  if (Array.isArray(safeShipment.orders)) {
    // firestore.rules enforces data.shipment.orders.size() <= 1 on /public_tracking
    safeShipment.orders = matchedOrder
      ? sanitizeForFirestore([matchedOrder])
      : safeShipment.orders.slice(0, 1);
  } else {
    delete safeShipment.orders;
  }
  if (Array.isArray(safeShipment.stages)) {
    safeShipment.stages = safeShipment.stages.slice(0, 12);
  } else {
    delete safeShipment.stages;
  }

  const safeMatchedCustomer = sanitizeForFirestore(
    stripInvoiceFieldsFromCustomer({ ...matchedCustomer })
  ) as Record<string, any>;
  delete safeMatchedCustomer.notes;
  delete safeMatchedCustomer.packageDetails;

  const safeMatchedOrder = safeShipment.orders?.[0] || (matchedOrder ? sanitizeForFirestore(matchedOrder) : null);

  const scopedEvents = sanitizeForFirestore(
    (events || [])
      .filter((e) => {
        if (!e || e.isPrivateAdmin) return false;
        if (e.orderId && matchedOrder?.orderId && e.orderId !== matchedOrder.orderId) return false;
        if (e.targetCustomerId && e.targetCustomerId !== matchedCustomer.id) return false;
        if (e.targetCustomerPhone && !isPhoneMatchLocal(e.targetCustomerPhone, matchedCustomer.phone)) return false;
        return true;
      })
      .slice(0, 100)
  ) as ShipmentEvent[];

  const scopedNotifications = sanitizeForFirestore(
    filterNotificationsForCustomer(notifications || [], {
      shipmentId: shipment.id,
      customerId: matchedCustomer.id,
      orderId: matchedOrder?.orderId,
      phone: matchedCustomer.phone,
    }).slice(0, 100)
  ) as ShipmentNotification[];

  return {
    safeShipment: safeShipment as Shipment,
    safeMatchedCustomer,
    safeMatchedOrder,
    scopedEvents,
    scopedNotifications,
  };
}

function collectCustomersForShipment(shipment: Shipment): Array<{
  matchedCustomer: ShipmentCustomer;
  orderNumbers: string[];
}> {
  const list: Array<{ matchedCustomer: ShipmentCustomer; orderNumbers: string[] }> = [];
  if (shipment.phone) {
    const nums = [shipment.customerOrderNumber, shipment.orderNumber].filter((v): v is string => Boolean(v && v.trim()));
    list.push({
      matchedCustomer: buildMatchedCustomerForPrimary(shipment),
      orderNumbers: nums,
    });
  }
  if (Array.isArray(shipment.additionalCustomers)) {
    for (const sub of shipment.additionalCustomers) {
      if (!sub || !sub.phone) continue;
      const nums = [sub.customerOrderNumber].filter((v): v is string => Boolean(v && v.trim()));
      list.push({
        matchedCustomer: buildMatchedCustomerForSub(shipment, sub),
        orderNumbers: nums,
      });
    }
  }
  return list;
}

/**
 * Real-time Firebase Firestore synchronization helper for Darp
 * Ensures 100% synchronization across devices, tabs, and sessions.
 */
// In-memory fingerprints of the last confirmed cloud state per shipment (skips redundant no-op writes)
const lastSyncedShipmentFingerprints = new Map<string, string>();
const lastSyncedCustomerFingerprints = new Map<string, string>();
let lastSyncedSettingsFingerprint = '';

function computeStableObjectFingerprint(obj: Record<string, any> | null | undefined, omit: string[] = ['updatedAt', 'lastSyncedAt']): string {
  if (!obj || typeof obj !== 'object') return '';
  const omitSet = new Set(omit);
  const keys = Object.keys(obj).filter((k) => !omitSet.has(k) && obj[k] !== undefined).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of keys) normalized[k] = obj[k];
  return JSON.stringify(normalized);
}

// B4-B: TTL caches & in-flight deduplication to prevent redundant Firestore reads
const SETTINGS_CACHE_TTL_MS = 5 * 60 * 1000;
const SHIPMENTS_COUNT_TTL_MS = 60 * 1000;
let cachedSettingsEntry: { value: StoreSettings | null; expiresAt: number } | null = null;
let cachedShipmentsCountEntry: { value: number; expiresAt: number } | null = null;
let inFlightAllShipmentsPromise: Promise<Shipment[]> | null = null;
let inFlightAllCustomersPromise: Promise<Customer[]> | null = null;

// Single centralized bounded onSnapshot hub for /shipments (shared across App.tsx & AdminDashboard.tsx)
const sharedShipmentSyncHub = createShipmentSyncHub({
  canSubscribe: () => hasVerifiedFirebaseAdminAuth() && !shouldPreferRestTransport(),
  liveLimit: DEFAULT_LIVE_SHIPMENTS_LIMIT,
  attachSource: (onData, onError, liveLimit) => {
    const colRef = collection(db, SHIPMENTS_COLLECTION);
    // Deterministic descending documentId() bound — uses built-in primary index, never drops legacy docs lacking updatedAt
    const boundedQuery = query(colRef, orderBy(documentId(), 'desc'), limit(liveLimit));
    return onSnapshot(
      boundedQuery,
      (snapshot) => {
        if (snapshot.empty) {
          onData([]);
          return;
        }
        const shipments: Shipment[] = [];
        snapshot.forEach((docSnap) => {
          const data = stripInvoiceFieldsFromShipment(docSnap.data() as Shipment);
          if (data && data.id && data.trackingNumber) {
            shipments.push(data);
            lastSyncedShipmentFingerprints.set(data.id, computeShipmentContentFingerprint(data));
          }
        });
        onData(shipments);
      },
      (error) => {
        onError(error);
      }
    );
  },
  onError: (error) => {
    if (isTimeoutError(error) || isTransientNetworkError(error)) {
      switchToRestTransport();
      return;
    }
    handleFirestoreError(error, OperationType.GET, SHIPMENTS_COLLECTION);
  },
});

export const FirebaseStore = {
  hasVerifiedFirebaseAdminAuth,
  isQuotaCooldownActive,

  /**
   * Returns current active Firestore onSnapshot source count (0 or 1) and subscriber count.
   */
  getShipmentSyncHubStats() {
    return {
      activeListeners: sharedShipmentSyncHub.getActiveSourceCount(),
      subscribers: sharedShipmentSyncHub.getSubscriberCount(),
      liveLimit: sharedShipmentSyncHub.getLimit(),
    };
  },

  resetShipmentSyncHub() {
    sharedShipmentSyncHub.reset();
  },

  /**
   * Subscribe to recent shipments via the single centralized bounded onSnapshot hub.
   * Zero duplicate Firestore listeners and zero writes inside onSnapshot.
   */
  subscribeToShipments(callback: (shipments: Shipment[]) => void) {
    return sharedShipmentSyncHub.subscribe(callback);
  },

  /**
   * Paginated cursor query for historical / full shipments (`limit = 50` default).
   */
  async getShipmentsPage(options?: {
    pageSize?: number;
    afterCursor?: string | null;
    direction?: 'asc' | 'desc';
  }): Promise<PaginatedQueryResult<Shipment>> {
    const pageSize = options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE;
    if (!hasVerifiedFirebaseAdminAuth()) {
      return { items: [], hasMore: false, nextCursor: null, pageSize, pagesLoaded: 0 };
    }
    try {
      const page = await listCollectionPageSdk(SHIPMENTS_COLLECTION, {
        pageSize,
        afterCursor: options?.afterCursor ?? null,
        direction: options?.direction ?? 'desc',
      });
      const valid = page.items.filter(
        (raw): raw is Shipment => Boolean(raw && raw.id && raw.trackingNumber)
      );
      for (const s of valid) {
        lastSyncedShipmentFingerprints.set(s.id, computeShipmentContentFingerprint(s));
      }
      return {
        items: valid,
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
        pageSize: page.pageSize,
        pagesLoaded: page.pagesLoaded,
      };
    } catch (error) {
      if (isTimeoutError(error) || isTransientNetworkError(error)) {
        const msg = error instanceof Error ? error.message : String(error || '');
        console.warn(`[Firestore Sync] Transient paginated read on ${SHIPMENTS_COLLECTION}: ${msg}`);
        return { items: [], hasMore: false, nextCursor: null, pageSize, pagesLoaded: 0, error: msg };
      }
      handleFirestoreError(error, OperationType.LIST, SHIPMENTS_COLLECTION);
    }
  },

  /**
   * Direct single-document read for a shipment by ID (1 Firestore read instead of full collection scan).
   */
  async getShipmentById(id: string): Promise<Shipment | null> {
    if (!id || !hasVerifiedFirebaseAdminAuth()) return null;
    try {
      const raw = await readDocResilient(SHIPMENTS_COLLECTION, id, {
        requireAuth: true,
        sdkTimeoutMs: 6000,
        restTimeoutMs: 8000,
      });
      if (!raw || typeof raw !== 'object') return null;
      const data = stripInvoiceFieldsFromShipment(raw as Shipment);
      if (!data.id || !data.trackingNumber) return null;
      lastSyncedShipmentFingerprints.set(data.id, computeShipmentContentFingerprint(data));
      return data;
    } catch (error) {
      if (isTimeoutError(error) || isTransientNetworkError(error)) {
        return null;
      }
      handleFirestoreError(error, OperationType.GET, `${SHIPMENTS_COLLECTION}/${id}`);
    }
  },

  /**
   * Aggregate total shipment count via getCountFromServer without loading full document bodies.
   * Cached for 60 seconds to prevent repeated aggregation reads on re-renders.
   */
  async getShipmentsTotalCount(options?: { force?: boolean }): Promise<number | null> {
    if (!hasVerifiedFirebaseAdminAuth()) return null;
    if (!options?.force && cachedShipmentsCountEntry && Date.now() < cachedShipmentsCountEntry.expiresAt) {
      return cachedShipmentsCountEntry.value;
    }
    if (shouldPreferRestTransport()) {
      return cachedShipmentsCountEntry ? cachedShipmentsCountEntry.value : null;
    }
    try {
      const snap = await Promise.race([
        getCountFromServer(collection(db, SHIPMENTS_COLLECTION)),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Firestore count timeout')), 5500)
        ),
      ]);
      const count = snap.data().count;
      cachedShipmentsCountEntry = { value: count, expiresAt: Date.now() + SHIPMENTS_COUNT_TTL_MS };
      return count;
    } catch {
      return cachedShipmentsCountEntry ? cachedShipmentsCountEntry.value : null;
    }
  },

  /**
   * Fetch all shipments from Cloud Firestore using bounded cursor pagination (50/page, deduped).
   * Deduplicates concurrent in-flight calls so simultaneous callers share a single read wave.
   */
  async getAllShipments(): Promise<Shipment[]> {
    if (!hasVerifiedFirebaseAdminAuth()) {
      return [];
    }
    if (inFlightAllShipmentsPromise) {
      return inFlightAllShipmentsPromise;
    }
    const task = (async (): Promise<Shipment[]> => {
      try {
        const docs = await listCollectionResilient(SHIPMENTS_COLLECTION, {
          requireAuth: true,
          pageSize: DEFAULT_FIRESTORE_PAGE_SIZE,
          maxPages: 40,
          sdkTimeoutMs: 6000,
          restTimeoutMs: 15000,
        });
        const list: Shipment[] = [];
        for (const raw of docs) {
          const data = stripInvoiceFieldsFromShipment(raw as Shipment);
          if (data && data.id && data.trackingNumber) {
            list.push(data);
            lastSyncedShipmentFingerprints.set(data.id, computeShipmentContentFingerprint(data));
          }
        }
        return list;
      } catch (error) {
        if (isTimeoutError(error) || isTransientNetworkError(error)) {
          const msg = error instanceof Error ? error.message : String(error || '');
          console.warn(`[Firestore Sync] Transient read interruption on ${SHIPMENTS_COLLECTION}: ${msg}`);
          throw error;
        }
        handleFirestoreError(error, OperationType.LIST, SHIPMENTS_COLLECTION);
      } finally {
        inFlightAllShipmentsPromise = null;
      }
    })();
    inFlightAllShipmentsPromise = task;
    return task;
  },

  /**
   * Publish sanitized, single-customer isolated lookup records for a shipment
   * into `/public_tracking` and `/public_phone_tracking`.
   */
  async publishPublicTrackingForShipment(
    shipment: Shipment,
    options?: {
      allShipments?: Shipment[];
      events?: ShipmentEvent[];
      notifications?: ShipmentNotification[];
      settings?: StoreSettings | null;
      skipPhoneIndex?: boolean;
    }
  ): Promise<{ written: number; failed: number; errors: string[] }> {
    if (!shipment || !shipment.id || !shipment.trackingNumber || !hasVerifiedFirebaseAdminAuth()) {
      return { written: 0, failed: 0, errors: [] };
    }
    const nowIso = new Date().toISOString();
    const customers = collectCustomersForShipment(shipment);
    const settings = options?.settings ?? null;
    const allowOpenLookup = settings?.requirePhoneVerification === false;
    const safeTrackingNumber = String(shipment.trackingNumber).trim().slice(0, 64);
    const ruleSafeTracking = safeTrackingNumber.length >= 2 ? safeTrackingNumber : `TS-${safeTrackingNumber || '0'}`;

    const trackingWrites: Array<Promise<{ ok: boolean; error?: string }>> = [];
    const affectedPhones = new Set<string>();

    for (const entry of customers) {
      const { matchedCustomer, orderNumbers } = entry;
      const pToken = buildPhoneToken(matchedCustomer.phone);
      if (pToken) {
        affectedPhones.add(matchedCustomer.phone);
      }
      const trackTokens = buildTrackingTokens(shipment.trackingNumber, ...orderNumbers);
      if (trackTokens.length === 0) continue;

      const built = buildSanitizedPublicEntry(
        shipment,
        matchedCustomer,
        options?.events || [],
        options?.notifications || [],
        settings
      );

      const orderScopedToken = buildOrderScopedTrackToken(
        shipment.trackingNumber,
        built.safeMatchedOrder?.orderId || matchedCustomer.orderId
      );
      const allTrackTokens = orderScopedToken
        ? [orderScopedToken, ...trackTokens]
        : trackTokens;

      const lookupIds = new Set<string>();
      if (pToken) {
        for (const t of allTrackTokens) {
          lookupIds.add(buildPublicTrackingDocId(t, pToken));
        }
      }
      if (allowOpenLookup) {
        for (const t of allTrackTokens) {
          lookupIds.add(buildPublicTrackingDocId(t, 'open'));
        }
      }

      for (const lookupId of lookupIds) {
        const payload = sanitizeForFirestore({
          lookupId,
          shipmentId: shipment.id.slice(0, 128),
          trackingNumber: ruleSafeTracking,
          isPublicLookup: true,
          shipment: built.safeShipment,
          matchedCustomer: built.safeMatchedCustomer,
          ...(built.safeMatchedOrder ? { matchedOrder: built.safeMatchedOrder } : {}),
          events: built.scopedEvents,
          notifications: built.scopedNotifications,
          updatedAt: nowIso,
        });
        trackingWrites.push(
          writeDocResilient(PUBLIC_TRACKING_COLLECTION, lookupId, payload, {
            merge: false,
            sdkTimeoutMs: 8000,
            restTimeoutMs: 18000,
          })
            .then(() => ({ ok: true as const }))
            .catch((err) => {
              const msg = err instanceof Error ? err.message : String(err);
              console.warn('Public tracking write error:', lookupId, msg);
              return { ok: false as const, error: msg };
            })
        );
      }
    }

    const writeResults = await Promise.all(trackingWrites);
    let written = 0;
    let failed = 0;
    const errors: string[] = [];
    for (const r of writeResults) {
      if (r.ok) written++;
      else {
        failed++;
        if (r.error && errors.length < 5) errors.push(r.error);
      }
    }

    if (!options?.skipPhoneIndex && affectedPhones.size > 0) {
      let masterList = options?.allShipments;
      if (!masterList) {
        const cachedHub = sharedShipmentSyncHub.getLastSnapshot();
        masterList =
          cachedHub && cachedHub.length > 0
            ? [...cachedHub]
            : await this.getAllShipments().catch(() => [shipment]);
        if (!masterList.some((s) => s.id === shipment.id)) {
          masterList = [shipment, ...masterList];
        } else {
          masterList = masterList.map((s) => (s.id === shipment.id ? shipment : s));
        }
      }
      const phoneRes = await this.syncPublicPhoneIndexesForPhones(Array.from(affectedPhones), masterList, settings);
      failed += phoneRes.failed;
      for (const err of phoneRes.errors) {
        if (errors.length < 5) errors.push(err);
      }
    }

    return { written, failed, errors };
  },

  /**
   * Build and write sanitized per-phone `/public_phone_tracking/{phoneKey}` documents.
   * Strips base64 data URLs so customers with many shipments never hit Firestore's 1MB limit.
   */
  async syncPublicPhoneIndexesForPhones(
    phones: string[],
    allShipments: Shipment[],
    settings?: StoreSettings | null
  ): Promise<{ written: number; failed: number; errors: string[] }> {
    if (!hasVerifiedFirebaseAdminAuth() || phones.length === 0) {
      return { written: 0, failed: 0, errors: [] };
    }
    const nowIso = new Date().toISOString();

    const uniqueByKey = new Map<string, string>();
    for (const rawPhone of phones) {
      const key = buildPublicPhoneDocId(rawPhone);
      if (key && !uniqueByKey.has(key)) {
        uniqueByKey.set(key, rawPhone);
      }
    }

    const writes: Array<Promise<{ ok: boolean; error?: string }>> = [];
    for (const [phoneKey, samplePhone] of uniqueByKey.entries()) {
      const sanitizedList: Shipment[] = [];
      for (const s of allShipments) {
        if (!s || !s.id) continue;
        const matchingCustomers: ShipmentCustomer[] = [];
        if (isPhoneMatchLocal(s.phone, samplePhone)) {
          matchingCustomers.push(buildMatchedCustomerForPrimary(s));
        }
        if (Array.isArray(s.additionalCustomers)) {
          for (const sub of s.additionalCustomers) {
            if (sub && isPhoneMatchLocal(sub.phone, samplePhone)) {
              matchingCustomers.push(buildMatchedCustomerForSub(s, sub));
            }
          }
        }
        for (const matchedCust of matchingCustomers) {
          const built = buildSanitizedPublicEntry(s, matchedCust, [], [], settings);
          const compactShip = stripInvoiceFieldsFromShipment({
            ...(built.safeShipment as Record<string, any>),
            ...(built.safeMatchedOrder?.orderId ? { orderId: built.safeMatchedOrder.orderId } : {}),
          });
          sanitizedList.push(compactShip as Shipment);
        }
      }

      const deduped = Array.from(
        new Map(
          sanitizedList.map((item) => [
            `${item.id}::${item.orderId || item.orders?.[0]?.orderId || item.customerOrderNumber || 'primary'}`,
            item,
          ])
        ).values()
      ).slice(0, 100);
      const payload = sanitizeForFirestore({
        phoneKey,
        isPublicLookup: true,
        shipments: deduped,
        updatedAt: nowIso,
      });
      writes.push(
        writeDocResilient(PUBLIC_PHONE_COLLECTION, phoneKey, payload, {
          merge: false,
          sdkTimeoutMs: 8000,
          restTimeoutMs: 18000,
        })
          .then(() => ({ ok: true as const }))
          .catch((err) => {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn('Public phone tracking write error:', phoneKey, msg);
            return { ok: false as const, error: msg };
          })
      );
    }

    const results = await Promise.all(writes);
    let written = 0;
    let failed = 0;
    const errors: string[] = [];
    for (const r of results) {
      if (r.ok) written++;
      else {
        failed++;
        if (r.error && errors.length < 5) errors.push(r.error);
      }
    }
    return { written, failed, errors };
  },

  /**
   * Batch publish public tracking & phone indexes for all shipments in one pass.
   */
  async syncAllPublicIndexes(
    shipments: Shipment[],
    options?: {
      eventsByShipment?: Record<string, ShipmentEvent[]>;
      notifications?: ShipmentNotification[];
      settings?: StoreSettings | null;
    }
  ): Promise<{ written: number; failed: number; errors: string[] }> {
    if (!hasVerifiedFirebaseAdminAuth() || !Array.isArray(shipments) || shipments.length === 0) {
      return { written: 0, failed: 0, errors: [] };
    }

    const allPhones = new Set<string>();
    for (const s of shipments) {
      if (s.phone) allPhones.add(s.phone);
      if (Array.isArray(s.additionalCustomers)) {
        s.additionalCustomers.forEach((ac) => {
          if (ac?.phone) allPhones.add(ac.phone);
        });
      }
    }

    let written = 0;
    let failed = 0;
    const errors: string[] = [];

    // Publish tracking docs in manageable concurrent chunks
    const CHUNK_SIZE = 4;
    for (let i = 0; i < shipments.length; i += CHUNK_SIZE) {
      const chunk = shipments.slice(i, i + CHUNK_SIZE);
      const chunkRes = await Promise.all(
        chunk.map((s) =>
          this.publishPublicTrackingForShipment(s, {
            events: options?.eventsByShipment?.[s.id] || [],
            notifications: (options?.notifications || []).filter(
              (n) => n.shipmentId === s.id || n.shipmentId === 'global'
            ),
            settings: options?.settings,
            skipPhoneIndex: true,
          })
        )
      );
      for (const r of chunkRes) {
        written += r.written;
        failed += r.failed;
        for (const e of r.errors) {
          if (errors.length < 5) errors.push(e);
        }
      }
    }

    const phoneRes = await this.syncPublicPhoneIndexesForPhones(Array.from(allPhones), shipments, options?.settings);
    written += phoneRes.written;
    failed += phoneRes.failed;
    for (const e of phoneRes.errors) {
      if (errors.length < 5) errors.push(e);
    }

    return { written, failed, errors };
  },

  /**
   * Remove public tracking records when a shipment is deleted
   */
  async removePublicTrackingForShipment(
    shipment: Shipment,
    remainingShipments?: Shipment[]
  ): Promise<void> {
    if (!shipment || !hasVerifiedFirebaseAdminAuth()) return;
    const customers = collectCustomersForShipment(shipment);
    const deletes: Promise<void>[] = [];
    const affectedPhones: string[] = [];

    for (const { matchedCustomer, orderNumbers } of customers) {
      const pToken = buildPhoneToken(matchedCustomer.phone);
      if (matchedCustomer.phone) affectedPhones.push(matchedCustomer.phone);
      const trackTokens = buildTrackingTokens(shipment.trackingNumber, ...orderNumbers);
      const orderScoped = buildOrderScopedTrackToken(shipment.trackingNumber, matchedCustomer.orderId);
      const allTrackTokens = orderScoped ? [orderScoped, ...trackTokens] : trackTokens;
      for (const t of allTrackTokens) {
        if (pToken) {
          const id = buildPublicTrackingDocId(t, pToken);
          deletes.push(
            deleteDocResilient(PUBLIC_TRACKING_COLLECTION, id).catch((err) => {
              recordMutationFailure('removePublicTracking.phoneKey', err, { targetId: id });
            })
          );
        }
        const openId = buildPublicTrackingDocId(t, 'open');
        deletes.push(
          deleteDocResilient(PUBLIC_TRACKING_COLLECTION, openId).catch((err) => {
            recordMutationFailure('removePublicTracking.openKey', err, { targetId: openId });
          })
        );
      }
    }

    await Promise.allSettled(deletes);

    if (affectedPhones.length > 0) {
      const cachedHub = sharedShipmentSyncHub.getLastSnapshot();
      const list =
        remainingShipments ??
        (cachedHub && cachedHub.length > 0
          ? cachedHub.filter((s) => s.id !== shipment.id)
          : await this.getAllShipments().catch(() => []));
      await this.syncPublicPhoneIndexesForPhones(affectedPhones, list);
    }
  },

  /**
   * Exact-get Cloud Firestore customer tracking lookup (no collection listing!).
   * Returns `reachable: true` when Firestore responds cleanly so the UI distinguishes 404 from 503.
   */
  async lookupPublicTracking(
    trackingNumber: string,
    phone: string,
    options?: { orderId?: string; customerId?: string; allowOpenFallback?: boolean }
  ): Promise<{
    found: boolean;
    reachable: boolean;
    statusCode: number;
    result?: TrackingVerificationResult;
    error?: string;
  }> {
    const pToken = buildPhoneToken(phone);
    const uniqueIds = getPublicTrackingCandidateIds(
      trackingNumber,
      phone,
      Boolean(options?.allowOpenFallback || !pToken),
      options?.orderId
    );
    if (uniqueIds.length === 0) {
      return { found: false, reachable: true, statusCode: 400 };
    }

    let anyResolved = false;

    const readOne = async (lookupId: string) => {
      const data = await readDocResilient(PUBLIC_TRACKING_COLLECTION, lookupId, {
        requireAuth: false,
        sdkTimeoutMs: 6000,
        restTimeoutMs: 10000,
      });
      anyResolved = true;
      return data as any;
    };

    try {
      const settled = await Promise.allSettled(uniqueIds.map((id) => readOne(id)));

      let matchedDoc: any = null;
      let fallbackDoc: any = null;
      for (const item of settled) {
        if (item.status === 'fulfilled') {
          anyResolved = true;
          const docVal = item.value;
          if (docVal && docVal.shipment) {
            if (!fallbackDoc) fallbackDoc = docVal;
            if (options?.orderId) {
              const docOrderId = docVal.matchedOrder?.orderId || docVal.shipment?.orders?.[0]?.orderId;
              const docOrderNum = docVal.matchedOrder?.orderNumber || docVal.shipment?.orders?.[0]?.orderNumber;
              if (docOrderId === options.orderId || docOrderNum === options.orderId) {
                matchedDoc = docVal;
                break;
              }
            } else {
              matchedDoc = docVal;
              break;
            }
          }
        }
      }
      if (!matchedDoc) {
        matchedDoc = fallbackDoc;
      }

      if (!matchedDoc) {
        if (anyResolved) {
          return {
            found: false,
            reachable: true,
            statusCode: 404,
            error: 'لم نتمكن من العثور على الشحنة برقم التتبع المدخل أو أن رقم الهاتف غير مطابق.',
          };
        }
        return { found: false, reachable: false, statusCode: 503 };
      }

      const ownOrdersList: any[] = Array.isArray(matchedDoc.shipment?.orders)
        ? matchedDoc.shipment.orders
        : [];
      const requestedOwnOrder = options?.orderId
        ? ownOrdersList.find(
            (o) =>
              o.orderId === options.orderId ||
              o.id === options.orderId ||
              o.orderNumber === options.orderId
          )
        : undefined;
      const matchedOrder = requestedOwnOrder || matchedDoc.matchedOrder || ownOrdersList[0];
      const matchedCust = matchedDoc.matchedCustomer;

      if (
        options?.orderId &&
        matchedOrder &&
        options.orderId !== matchedOrder.orderId &&
        options.orderId !== matchedOrder.id &&
        options.orderId !== matchedOrder.orderNumber
      ) {
        // Fallback: if this same verified phone owns another order on this consolidated shipment
        // in /public_phone_tracking (e.g. legacy doc before #ORD re-publish), serve that exact own order.
        if (phone) {
          const phoneRes = await this.lookupPublicShipmentsByPhone(phone, { orderId: options.orderId }).catch(() => null);
          const ownSibling = phoneRes?.shipments?.find(
            (s) =>
              (s.id === matchedDoc.shipment?.id ||
                cleanTrackLocal(s.trackingNumber) === cleanTrackLocal(trackingNumber)) &&
              (s.orderId === options.orderId ||
                s.orders?.some((o) => o.orderId === options.orderId || o.orderNumber === options.orderId))
          );
          if (ownSibling) {
            const sibOrder =
              ownSibling.orders?.find(
                (o) => o.orderId === options.orderId || o.orderNumber === options.orderId
              ) || ownSibling.orders?.[0];
            return {
              found: true,
              reachable: true,
              statusCode: 200,
              result: {
                success: true,
                statusCode: 200,
                shipment: stripInvoiceFieldsFromShipment(ownSibling),
                matchedCustomer: sibOrder
                  ? stripInvoiceFieldsFromCustomer({
                      id: sibOrder.customerId,
                      orderId: sibOrder.orderId,
                      name: sibOrder.customerName || ownSibling.customerName,
                      phone: sibOrder.customerPhone || phone,
                      customerOrderNumber: sibOrder.orderNumber,
                      currentStageNumber: sibOrder.currentStageNumber,
                      currentStage: sibOrder.currentStage,
                      status: sibOrder.status,
                      isDelivered: sibOrder.isDelivered,
                      stages: sibOrder.stages,
                    } as ShipmentCustomer)
                  : stripInvoiceFieldsFromCustomer(matchedCust as ShipmentCustomer),
                matchedOrder: sibOrder,
                events: Array.isArray(matchedDoc.events)
                  ? matchedDoc.events.filter((e: any) => !e.orderId || e.orderId === options.orderId)
                  : [],
                notifications: Array.isArray(matchedDoc.notifications)
                  ? matchedDoc.notifications.filter((n: any) => !n.orderId || n.orderId === options.orderId)
                  : [],
              },
            };
          }
        }
        return {
          found: true,
          reachable: true,
          statusCode: 403,
          error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
        };
      }

      if (
        options?.customerId &&
        matchedCust &&
        options.customerId !== matchedCust.id &&
        options.customerId !== matchedOrder?.customerId &&
        !(options.customerId === 'primary' && matchedOrder?.isPrimary)
      ) {
        return {
          found: true,
          reachable: true,
          statusCode: 403,
          error: 'غير مصرح لك بالوصول إلى بيانات عميل آخر.',
        };
      }

      return {
        found: true,
        reachable: true,
        statusCode: 200,
        result: {
          success: true,
          statusCode: 200,
          shipment: stripInvoiceFieldsFromShipment(matchedDoc.shipment as Shipment),
          matchedCustomer: stripInvoiceFieldsFromCustomer(matchedCust as ShipmentCustomer),
          matchedOrder,
          events: Array.isArray(matchedDoc.events) ? matchedDoc.events : [],
          notifications: Array.isArray(matchedDoc.notifications) ? matchedDoc.notifications : [],
        },
      };
    } catch {
      return { found: false, reachable: anyResolved, statusCode: anyResolved ? 404 : 503 };
    }
  },

  /**
   * Exact-get Cloud Firestore lookup for all shipments associated with a customer's phone.
   */
  async lookupPublicShipmentsByPhone(
    phone: string,
    options?: { orderId?: string }
  ): Promise<{
    found: boolean;
    reachable: boolean;
    statusCode: number;
    shipments: Shipment[];
    stats: {
      total: number;
      current: number;
      delayed: number;
      completed: number;
      pending: number;
    };
    error?: string;
  }> {
    const emptyStats = { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 };
    const phoneKey = buildPublicPhoneDocId(phone);
    if (!phoneKey) {
      return { found: false, reachable: true, statusCode: 400, shipments: [], stats: emptyStats };
    }

    try {
      const data = (await readDocResilient(PUBLIC_PHONE_COLLECTION, phoneKey, {
        requireAuth: false,
        sdkTimeoutMs: 6000,
        restTimeoutMs: 10000,
      })) as any;

      if (!data) {
        return { found: false, reachable: true, statusCode: 200, shipments: [], stats: emptyStats };
      }

      let list: Shipment[] = Array.isArray(data?.shipments) ? data.shipments : [];

      if (options?.orderId) {
        list = list.filter((s) => {
          const ord = s.orders?.[0];
          return (
            s.orderId === options.orderId ||
            s.orderNumber === options.orderId ||
            s.customerOrderNumber === options.orderId ||
            (ord &&
              (ord.orderId === options.orderId ||
                ord.id === options.orderId ||
                ord.orderNumber === options.orderId))
          );
        });
        if (list.length === 0) {
          return {
            found: false,
            reachable: true,
            statusCode: 403,
            shipments: [],
            stats: emptyStats,
            error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
          };
        }
      }

      const stats = {
        total: list.length,
        current: list.filter((s) => s.status === 'current').length,
        delayed: list.filter((s) => s.status === 'delayed').length,
        completed: list.filter((s) => s.status === 'completed').length,
        pending: list.filter((s) => s.status === 'pending').length,
      };

      return {
        found: list.length > 0,
        reachable: true,
        statusCode: 200,
        shipments: list,
        stats,
      };
    } catch {
      return { found: false, reachable: false, statusCode: 503, shipments: [], stats: emptyStats };
    }
  },

  /**
   * Get deleted shipment IDs (tombstones) from Firebase Firestore
   */
  async getDeletedShipmentIds(): Promise<string[]> {
    if (!hasVerifiedFirebaseAdminAuth()) {
      return [];
    }
    const path = `${SETTINGS_COLLECTION}/tombstones`;
    try {
      const data = await readDocResilient(SETTINGS_COLLECTION, 'tombstones', {
        requireAuth: true,
        sdkTimeoutMs: 7000,
        restTimeoutMs: 12000,
      });
      if (data) {
        return Array.isArray(data?.deletedIds) ? data.deletedIds : [];
      }
      return [];
    } catch (e) {
      if (isTimeoutError(e) || isTransientNetworkError(e)) {
        const msg = e instanceof Error ? e.message : String(e || '');
        console.warn(`[Firestore Sync] Transient read interruption on ${path}: ${msg}`);
        return [];
      }
      handleFirestoreError(e, OperationType.GET, path);
    }
  },

  /**
   * Record deleted shipment ID in Firebase Firestore
   */
  async recordDeletedShipment(shipmentId: string): Promise<void> {
    if (!shipmentId || !hasVerifiedFirebaseAdminAuth()) return;
    const path = `${SETTINGS_COLLECTION}/tombstones`;
    try {
      const existing = await this.getDeletedShipmentIds().catch(() => []);
      if (!existing.includes(shipmentId)) {
        existing.push(shipmentId);
        const bounded = existing.slice(-500);
        await writeDocResilient(
          SETTINGS_COLLECTION,
          'tombstones',
          { deletedIds: bounded, updatedAt: new Date().toISOString() },
          { merge: true }
        );
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, path);
    }
  },

  /**
   * Remove deleted shipment ID from tombstones if recreated
   */
  async clearDeletedShipmentId(shipmentId: string): Promise<void> {
    if (!shipmentId || !hasVerifiedFirebaseAdminAuth()) return;
    const path = `${SETTINGS_COLLECTION}/tombstones`;
    try {
      const existing = await this.getDeletedShipmentIds().catch(() => []);
      if (existing.includes(shipmentId)) {
        const filtered = existing.filter((id) => id !== shipmentId);
        await writeDocResilient(
          SETTINGS_COLLECTION,
          'tombstones',
          { deletedIds: filtered, updatedAt: new Date().toISOString() },
          { merge: true }
        );
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, path);
    }
  },

  /**
   * Verify that at least one published `/public_tracking/{lookupId}` document is actually
   * readable back from Cloud Firestore for the given shipment (never assume publish succeeded).
   */
  async verifyPublicTrackingReadable(
    trackingNumber: string,
    phone?: string,
    allowOpenFallback = false
  ): Promise<boolean> {
    const cleanTrack = cleanTrackLocal(trackingNumber || '');
    if (!cleanTrack) return false;
    const pToken = buildPhoneToken(phone);
    const candidateIds: string[] = [];
    if (pToken) {
      candidateIds.push(buildPublicTrackingDocId(cleanTrack, pToken));
    }
    if (allowOpenFallback) {
      candidateIds.push(buildPublicTrackingDocId(cleanTrack, 'open'));
    }
    if (candidateIds.length === 0) return false;

    for (const lookupId of candidateIds) {
      try {
        const data = await readDocResilient(PUBLIC_TRACKING_COLLECTION, lookupId, {
          requireAuth: false,
          fromServer: true,
          sdkTimeoutMs: 6000,
          restTimeoutMs: 10000,
        });
        if (data && data.isPublicLookup === true) {
          return true;
        }
      } catch {
        // try next candidate
      }
    }
    return false;
  },

  /**
   * Save or update a shipment in Cloud Firestore with real read-after-write verification,
   * version/operationId stamping, public tracking publishing, and public read-back verification.
   */
  async saveShipmentWithStatus(
    shipment: Shipment,
    options?: {
      allShipments?: Shipment[];
      events?: ShipmentEvent[];
      notifications?: ShipmentNotification[];
      settings?: StoreSettings | null;
      skipPublicPublish?: boolean;
      skipPhoneIndex?: boolean;
      skipReadBack?: boolean;
      skipTombstoneClear?: boolean;
      silentTimeout?: boolean;
      force?: boolean;
      expectedVersion?: number;
      operationId?: string;
      actorId?: string;
      forceOverwrite?: boolean;
    }
  ): Promise<{
    ok: boolean;
    skippedNoChange?: boolean;
    idempotentReplay?: boolean;
    conflict?: boolean;
    conflictServerVersion?: number;
    conflictServerUpdatedAt?: string;
    conflictServerActorId?: string;
    state: CloudSyncState;
    operationStatus?: SaveOperationStatus;
    syncVersion: number;
    version?: number;
    operationId: string;
    actorId?: string;
    updatedAt: string;
    verifiedReadBack: boolean;
    publicLookupVerified: boolean;
    publicDocsWritten: number;
    publicDocsFailed: number;
    error?: string;
  }> {
    const nowIso = shipment?.updatedAt || new Date().toISOString();
    const baseVersion =
      typeof options?.expectedVersion === 'number' && Number.isFinite(options.expectedVersion)
        ? Math.max(0, Math.floor(options.expectedVersion))
        : readDocumentVersion(shipment);
    const optimisticNextVersion = baseVersion + 1;
    const operationId =
      (options?.operationId && options.operationId.trim()) ||
      (shipment?.operationId && shipment.operationId.trim()) ||
      (shipment?.lastSyncOpId && shipment.lastSyncOpId.trim()) ||
      generateOperationId('op');
    const actorId =
      (options?.actorId && options.actorId.trim()) ||
      resolveActorId(auth.currentUser?.uid, auth.currentUser?.email ? 'admin' : 'system');

    if (!shipment || !shipment.id) {
      return {
        ok: false,
        state: 'failed',
        operationStatus: 'failed',
        syncVersion: baseVersion,
        version: baseVersion,
        operationId,
        actorId,
        updatedAt: nowIso,
        verifiedReadBack: false,
        publicLookupVerified: false,
        publicDocsWritten: 0,
        publicDocsFailed: 0,
        error: 'معرف الشحنة غير صالح.',
      };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        ok: false,
        state: 'queued_offline',
        operationStatus: 'queued_offline',
        syncVersion: baseVersion,
        version: baseVersion,
        operationId,
        actorId,
        updatedAt: nowIso,
        verifiedReadBack: false,
        publicLookupVerified: false,
        publicDocsWritten: 0,
        publicDocsFailed: 0,
        error: 'لا يوجد اتصال بالإنترنت — تم وضع التعديل في قائمة الانتظار للرفع عند عودة الاتصال.',
      };
    }

    if (isQuotaCooldownActive()) {
      return {
        ok: false,
        state: 'failed',
        operationStatus: 'failed',
        syncVersion: baseVersion,
        version: baseVersion,
        operationId,
        actorId,
        updatedAt: nowIso,
        verifiedReadBack: false,
        publicLookupVerified: false,
        publicDocsWritten: 0,
        publicDocsFailed: 0,
        error: QUOTA_EXCEEDED_USER_MSG,
      };
    }

    const ready = hasVerifiedFirebaseAdminAuth() || (await waitForFirebaseAuthReady());
    if (!ready) {
      return {
        ok: false,
        state: 'local_only',
        operationStatus: 'failed',
        syncVersion: baseVersion,
        version: baseVersion,
        operationId,
        actorId,
        updatedAt: nowIso,
        verifiedReadBack: false,
        publicLookupVerified: false,
        publicDocsWritten: 0,
        publicDocsFailed: 0,
        error: 'جلسة Google الإدارية غير مربوطة على هذا المتصفح.',
      };
    }

    const baseCleaned = clampShipmentForFirestore({
      ...shipment,
      updatedAt: nowIso,
      syncVersion: optimisticNextVersion,
      version: optimisticNextVersion,
      lastSyncOpId: operationId,
      operationId,
      actorId,
      operationStatus: 'saved' as SaveOperationStatus,
      lastSyncedAt: new Date().toISOString(),
      cloudSyncState: 'cloud_saved' as CloudSyncState,
      lastSyncError: null,
    });

    const nextFingerprint = computeShipmentContentFingerprint(baseCleaned);
    const prevFingerprint = lastSyncedShipmentFingerprints.get(baseCleaned.id);
    if (!options?.force && prevFingerprint && prevFingerprint === nextFingerprint) {
      const effectiveVer = Math.max(1, baseVersion);
      return {
        ok: true,
        skippedNoChange: true,
        state: 'cloud_saved',
        operationStatus: 'saved',
        syncVersion: effectiveVer,
        version: effectiveVer,
        operationId,
        actorId,
        updatedAt: nowIso,
        verifiedReadBack: false,
        publicLookupVerified: false,
        publicDocsWritten: 0,
        publicDocsFailed: 0,
      };
    }

    const path = `${SHIPMENTS_COLLECTION}/${baseCleaned.id}`;
    logShipmentPathDiagnostic({
      operation: 'FirebaseStore.saveShipment',
      collection: SHIPMENTS_COLLECTION,
      documentId: baseCleaned.id,
      trackingNumber: baseCleaned.trackingNumber,
      mirroredCollections: options?.skipPublicPublish
        ? []
        : [PUBLIC_TRACKING_COLLECTION, PUBLIC_PHONE_COLLECTION],
      runtimeDb: db,
      note: options?.skipPublicPublish
        ? 'Master transactional write only (skipPublicPublish=true; caller will sync public_tracking).'
        : 'Transactional master write to /shipments with optimistic version & idempotency, then mirrors sanitized projection to /public_tracking & /public_phone_tracking.',
    });

    let committedVersion = optimisticNextVersion;
    let idempotentReplay = false;
    let cleaned = baseCleaned;

    const runRestCheckedWrite = async () => {
      const existingRest = await readDocResilient(SHIPMENTS_COLLECTION, baseCleaned.id, {
        requireAuth: true,
        fromServer: true,
        sdkTimeoutMs: 7000,
        restTimeoutMs: 12000,
      }).catch(() => null);
      const decision = evaluateOptimisticWrite(existingRest as Record<string, any> | null, {
        expectedVersion: options?.expectedVersion,
        operationId,
        forceOverwrite: options?.forceOverwrite,
      });
      if (decision.decision === 'idempotent_replay') {
        idempotentReplay = true;
        committedVersion = decision.effectiveVersion;
        return;
      }
      if (decision.decision === 'conflict') {
        throw new ShipmentVersionConflictError({
          shipmentId: baseCleaned.id,
          expectedVersion: decision.expectedVersion,
          serverVersion: decision.serverVersion,
          serverUpdatedAt: decision.serverUpdatedAt,
          serverActorId: decision.serverActorId,
        });
      }
      committedVersion = decision.nextVersion;
      cleaned = {
        ...baseCleaned,
        version: committedVersion,
        syncVersion: committedVersion,
      };
      await writeDocResilient(SHIPMENTS_COLLECTION, cleaned.id, cleaned as Record<string, any>, {
        merge: true,
        sdkTimeoutMs: 8000,
        restTimeoutMs: 18000,
      });
    };

    try {
      if (shouldPreferRestTransport()) {
        await runRestCheckedWrite();
      } else {
        const ref = doc(db, SHIPMENTS_COLLECTION, baseCleaned.id);
        try {
          await Promise.race([
            runTransaction(db, async (tx) => {
              const snap = await tx.get(ref);
              const existingData = snap.exists() ? (snap.data() as Record<string, any>) : null;
              const decision = evaluateOptimisticWrite(existingData, {
                expectedVersion: options?.expectedVersion,
                operationId,
                forceOverwrite: options?.forceOverwrite,
              });
              if (decision.decision === 'idempotent_replay') {
                idempotentReplay = true;
                committedVersion = decision.effectiveVersion;
                return;
              }
              if (decision.decision === 'conflict') {
                throw new ShipmentVersionConflictError({
                  shipmentId: baseCleaned.id,
                  expectedVersion: decision.expectedVersion,
                  serverVersion: decision.serverVersion,
                  serverUpdatedAt: decision.serverUpdatedAt,
                  serverActorId: decision.serverActorId,
                });
              }
              committedVersion = decision.nextVersion;
              cleaned = {
                ...baseCleaned,
                version: committedVersion,
                syncVersion: committedVersion,
              };
              tx.set(ref, sanitizeForFirestore(cleaned), { merge: true });
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Firestore transaction timeout')), 6500)
            ),
          ]);
        } catch (txErr) {
          if (txErr instanceof ShipmentVersionConflictError) {
            throw txErr;
          }
          if (!isTimeoutError(txErr) && !isTransientNetworkError(txErr)) {
            throw txErr;
          }
          switchToRestTransport();
          console.warn(`[Firestore Sync] Transaction timed out on ${path}; switching to conflict-checked REST write.`);
          await runRestCheckedWrite();
        }
      }

      lastSyncedShipmentFingerprints.set(cleaned.id, nextFingerprint);

      if (idempotentReplay) {
        return {
          ok: true,
          idempotentReplay: true,
          state: options?.skipPublicPublish ? 'cloud_saved' : 'published',
          operationStatus: 'saved',
          syncVersion: committedVersion,
          version: committedVersion,
          operationId,
          actorId,
          updatedAt: nowIso,
          verifiedReadBack: true,
          publicLookupVerified: !options?.skipPublicPublish,
          publicDocsWritten: 0,
          publicDocsFailed: 0,
        };
      }

      let verifiedReadBack = false;
      if (!options?.skipReadBack) {
        const readBackDoc = await readDocResilient(SHIPMENTS_COLLECTION, cleaned.id, {
          requireAuth: true,
          fromServer: true,
          sdkTimeoutMs: 7000,
          restTimeoutMs: 12000,
        });
        if (!readBackDoc) {
          throw new Error('لم يتم العثور على المستند في Firestore بعد الحفظ.');
        }
        verifiedReadBack = true;
      }

      if (!options?.skipTombstoneClear) {
        await this.clearDeletedShipmentId(cleaned.id).catch((err) => {
          recordMutationFailure('clearDeletedShipmentId', err, { targetId: cleaned.id });
        });
      }

      if (options?.skipPublicPublish) {
        return {
          ok: true,
          state: 'cloud_saved',
          operationStatus: 'saved',
          syncVersion: committedVersion,
          version: committedVersion,
          operationId,
          actorId,
          updatedAt: nowIso,
          verifiedReadBack,
          publicLookupVerified: false,
          publicDocsWritten: 0,
          publicDocsFailed: 0,
        };
      }

      const pubRes = await this.publishPublicTrackingForShipment(cleaned, {
        allShipments: options?.allShipments,
        events: options?.events,
        notifications: options?.notifications,
        settings: options?.settings,
        skipPhoneIndex: options?.skipPhoneIndex,
      });

      if (pubRes.failed > 0 && pubRes.written === 0) {
        const pubErr = pubRes.errors[0] || 'فشل نشر سجل التتبع العام للعميل في Firestore.';
        recordMutationFailure('publishPublicTrackingForShipment', pubErr, { targetId: cleaned.id });
        return {
          ok: false,
          state: 'cloud_saved',
          operationStatus: 'failed',
          syncVersion: committedVersion,
          version: committedVersion,
          operationId,
          actorId,
          updatedAt: nowIso,
          verifiedReadBack,
          publicLookupVerified: false,
          publicDocsWritten: pubRes.written,
          publicDocsFailed: pubRes.failed,
          error: pubErr,
        };
      }

      const allowOpen = options?.settings?.requirePhoneVerification === false;
      const publicLookupVerified = options?.skipReadBack
        ? pubRes.written > 0 && pubRes.failed === 0
        : await this.verifyPublicTrackingReadable(cleaned.trackingNumber, cleaned.phone, allowOpen);

      const finalState: CloudSyncState =
        publicLookupVerified && pubRes.failed === 0 ? 'published' : 'cloud_saved';

      return {
        ok: pubRes.written > 0 && pubRes.failed === 0 && publicLookupVerified,
        state: finalState,
        operationStatus: finalState === 'published' ? 'saved' : 'failed',
        syncVersion: committedVersion,
        version: committedVersion,
        operationId,
        actorId,
        updatedAt: nowIso,
        verifiedReadBack,
        publicLookupVerified,
        publicDocsWritten: pubRes.written,
        publicDocsFailed: pubRes.failed,
        error:
          finalState === 'published'
            ? undefined
            : pubRes.errors[0] || 'تم حفظ الشحنة في Firestore لكن تعذر التحقق من ظهورها في التتبع العام.',
      };
    } catch (error) {
      if (error instanceof ShipmentVersionConflictError) {
        recordMutationFailure('saveShipment.versionConflict', error, {
          targetId: cleaned.id,
          recoverable: true,
        });
        return {
          ok: false,
          conflict: true,
          conflictServerVersion: error.serverVersion,
          conflictServerUpdatedAt: error.serverUpdatedAt,
          conflictServerActorId: error.serverActorId,
          state: 'conflict',
          operationStatus: 'conflict',
          syncVersion: error.serverVersion,
          version: error.serverVersion,
          operationId,
          actorId,
          updatedAt: nowIso,
          verifiedReadBack: false,
          publicLookupVerified: false,
          publicDocsWritten: 0,
          publicDocsFailed: 0,
          error: error.message,
        };
      }

      const rawMsg = error instanceof Error ? error.message : String(error || '');
      if (isQuotaExceededError(error)) {
        markQuotaExceeded();
        recordMutationFailure('saveShipment.quotaExceeded', error, { targetId: cleaned.id });
        return {
          ok: false,
          state: 'failed',
          operationStatus: 'failed',
          syncVersion: baseVersion,
          version: baseVersion,
          operationId,
          actorId,
          updatedAt: nowIso,
          verifiedReadBack: false,
          publicLookupVerified: false,
          publicDocsWritten: 0,
          publicDocsFailed: 0,
          error: QUOTA_EXCEEDED_USER_MSG,
        };
      }
      if (isTransientNetworkError(error)) {
        recordMutationFailure('saveShipment.offlineTransient', error, { targetId: cleaned.id });
        return {
          ok: false,
          state: 'queued_offline',
          operationStatus: 'queued_offline',
          syncVersion: baseVersion,
          version: baseVersion,
          operationId,
          actorId,
          updatedAt: nowIso,
          verifiedReadBack: false,
          publicLookupVerified: false,
          publicDocsWritten: 0,
          publicDocsFailed: 0,
          error: 'تعذر الوصول إلى Firestore مؤقتاً — تم وضع التعديل في قائمة الانتظار.',
        };
      }
      if (options?.silentTimeout && rawMsg.toLowerCase().includes('timeout')) {
        recordMutationFailure('saveShipment.timeout', error, { targetId: cleaned.id });
        return {
          ok: false,
          state: 'failed',
          operationStatus: 'failed',
          syncVersion: baseVersion,
          version: baseVersion,
          operationId,
          actorId,
          updatedAt: nowIso,
          verifiedReadBack: false,
          publicLookupVerified: false,
          publicDocsWritten: 0,
          publicDocsFailed: 0,
          error: rawMsg,
        };
      }
      recordMutationFailure('saveShipment', error, { targetId: cleaned.id, recoverable: false });
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  /**
   * Save or update a shipment in Cloud Firestore AND publish its public lookup records.
   * Returns true ONLY after confirmed Firestore write + public publish verification.
   */
  async saveShipment(
    shipment: Shipment,
    options?: {
      allShipments?: Shipment[];
      events?: ShipmentEvent[];
      notifications?: ShipmentNotification[];
      settings?: StoreSettings | null;
      skipPublicPublish?: boolean;
      skipPhoneIndex?: boolean;
    }
  ): Promise<boolean> {
    const res = await this.saveShipmentWithStatus(shipment, options);
    if (res.state === 'local_only') return false;
    if (!options?.skipPublicPublish && !res.ok) {
      throw new Error(res.error || 'فشل نشر سجل التتبع العام للعميل في Firestore.');
    }
    return res.ok;
  },

  /**
   * Batch save multiple shipments to Cloud Firestore and report exact write counts (never fake success).
   */
  async syncBatchShipments(
    shipments: Shipment[],
    options?: {
      eventsByShipment?: Record<string, ShipmentEvent[]>;
      notifications?: ShipmentNotification[];
      settings?: StoreSettings | null;
    }
  ): Promise<{
    shipmentsSaved: number;
    shipmentsFailed: number;
    failedShipmentIds: string[];
    publicDocsWritten: number;
    publicDocsFailed: number;
    errors: string[];
  }> {
    const summary = {
      shipmentsSaved: 0,
      shipmentsFailed: 0,
      failedShipmentIds: [] as string[],
      publicDocsWritten: 0,
      publicDocsFailed: 0,
      errors: [] as string[],
    };
    if (!Array.isArray(shipments) || shipments.length === 0) return summary;
    const ready = hasVerifiedFirebaseAdminAuth() || (await waitForFirebaseAuthReady());
    if (!ready) {
      summary.shipmentsFailed = shipments.length;
      summary.failedShipmentIds = shipments.map((s) => s.id);
      summary.errors.push('جلسة Google الإدارية غير نشطة.');
      return summary;
    }

    const CHUNK = 3;
    const savedShipments: Shipment[] = [];
    for (let i = 0; i < shipments.length; i += CHUNK) {
      if (isQuotaCooldownActive()) {
        const remaining = shipments.slice(i);
        summary.shipmentsFailed += remaining.length;
        remaining.forEach((s) => summary.failedShipmentIds.push(s.id));
        if (summary.errors.length < 5) summary.errors.push(QUOTA_EXCEEDED_USER_MSG);
        break;
      }
      const slice = shipments.slice(i, i + CHUNK);
      const settled = await Promise.allSettled(
        slice.map((s) =>
          this.saveShipmentWithStatus(s, {
            skipPublicPublish: true,
            skipReadBack: true,
            skipTombstoneClear: true,
            silentTimeout: true,
          })
        )
      );
      let hitQuota = false;
      settled.forEach((res, idx) => {
        const target = slice[idx];
        if (res.status === 'fulfilled' && res.value.ok) {
          summary.shipmentsSaved++;
          savedShipments.push(target);
        } else {
          summary.shipmentsFailed++;
          summary.failedShipmentIds.push(target.id);
          const errMsg =
            res.status === 'rejected'
              ? res.reason instanceof Error
                ? res.reason.message
                : String(res.reason)
              : res.value.error || 'لم يتم تأكيد الكتابة في السحابة';
          if (isQuotaExceededError(errMsg)) {
            markQuotaExceeded();
            hitQuota = true;
          }
          if (summary.errors.length < 5) summary.errors.push(errMsg);
        }
      });
      if (hitQuota) {
        const remaining = shipments.slice(i + CHUNK);
        summary.shipmentsFailed += remaining.length;
        remaining.forEach((s) => summary.failedShipmentIds.push(s.id));
        break;
      }
    }

    if (savedShipments.length > 0) {
      const pubRes = await this.syncAllPublicIndexes(savedShipments, options);
      summary.publicDocsWritten = pubRes.written;
      summary.publicDocsFailed = pubRes.failed;
      for (const e of pubRes.errors) {
        if (summary.errors.length < 5) summary.errors.push(e);
      }
    }

    return summary;
  },

  /**
   * Delete a shipment from Cloud Firestore and clean up its public lookup docs
   */
  async deleteShipment(shipmentId: string): Promise<void> {
    if (!shipmentId || !hasVerifiedFirebaseAdminAuth()) return;
    const path = `${SHIPMENTS_COLLECTION}/${shipmentId}`;
    let existingShip: Shipment | null = null;
    try {
      const data = await readDocResilient(SHIPMENTS_COLLECTION, shipmentId, {
        requireAuth: true,
        sdkTimeoutMs: 6000,
        restTimeoutMs: 10000,
      });
      if (data) existingShip = data as Shipment;
    } catch {}

    try {
      await deleteDocResilient(SHIPMENTS_COLLECTION, shipmentId, {
        sdkTimeoutMs: 8000,
        restTimeoutMs: 12000,
      });
      await Promise.allSettled([
        this.recordDeletedShipment(shipmentId),
        existingShip ? this.removePublicTrackingForShipment(existingShip) : Promise.resolve(),
      ]);
    } catch (error) {
      await this.recordDeletedShipment(shipmentId).catch((tombErr) => {
        recordMutationFailure('recordDeletedShipment', tombErr, { targetId: shipmentId });
      });
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  /**
   * Save settings to Cloud Firestore
   */
  async saveSettings(settings: StoreSettings): Promise<void> {
    if (!hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const path = `${SETTINGS_COLLECTION}/store_config`;
    try {
      const clean = sanitizeForFirestore({
        ...settings,
        storeName: clampString(settings.storeName, 120) || 'Darp',
        storeTagline: clampString(settings.storeTagline, 240),
        announcement: clampString(settings.announcement, 1000),
        updatedAt: new Date().toISOString(),
      });
      const fp = computeStableObjectFingerprint(clean);
      if (fp && fp === lastSyncedSettingsFingerprint) {
        return; // B4-B: No-op write skipped (0 Firestore writes)
      }
      await writeDocResilient(SETTINGS_COLLECTION, 'store_config', clean, {
        merge: true,
        sdkTimeoutMs: 6000,
        restTimeoutMs: 12000,
      });
      lastSyncedSettingsFingerprint = fp;
      cachedSettingsEntry = { value: clean as StoreSettings, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  /**
   * Get settings from Cloud Firestore (5-minute memory TTL cache to avoid repeated reads)
   */
  async getSettings(options?: { force?: boolean }): Promise<StoreSettings | null> {
    if (!options?.force && cachedSettingsEntry && Date.now() < cachedSettingsEntry.expiresAt) {
      return cachedSettingsEntry.value;
    }
    const path = `${SETTINGS_COLLECTION}/store_config`;
    try {
      const raw = await readDocResilient(SETTINGS_COLLECTION, 'store_config', {
        requireAuth: false,
        sdkTimeoutMs: 5000,
        restTimeoutMs: 6000,
      });
      if (raw) {
        const data = raw as StoreSettings;
        if (!data.storeName || data.storeName === 'TOP STORE' || data.storeName === 'توب ستور') {
          data.storeName = 'Darp';
        }
        if (data.announcement && /TOP STORE|توب ستور/.test(data.announcement)) {
          data.announcement = data.announcement.replace(/TOP STORE|توب ستور/g, 'Darp');
        }
        lastSyncedSettingsFingerprint = computeStableObjectFingerprint(data as Record<string, any>);
        cachedSettingsEntry = { value: data, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
        return data;
      }
      cachedSettingsEntry = { value: null, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
      return null;
    } catch (error) {
      if (isTimeoutError(error) || isTransientNetworkError(error)) {
        return cachedSettingsEntry ? cachedSettingsEntry.value : null;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  },

  /**
   * Direct single-document read for a customer by ID (1 Firestore read instead of full collection scan).
   */
  async getCustomerById(id: string): Promise<Customer | null> {
    if (!id || !hasVerifiedFirebaseAdminAuth()) return null;
    try {
      const raw = await readDocResilient(CUSTOMERS_COLLECTION, id, {
        requireAuth: true,
        sdkTimeoutMs: 6000,
        restTimeoutMs: 8000,
      });
      if (!raw || typeof raw !== 'object') return null;
      const customer = raw as Customer;
      if (!customer.id && !customer.phone) return null;
      const docId = customer.id || id;
      lastSyncedCustomerFingerprints.set(docId, computeStableObjectFingerprint(customer as Record<string, any>));
      return customer;
    } catch (error) {
      if (isTimeoutError(error) || isTransientNetworkError(error)) {
        return null;
      }
      handleFirestoreError(error, OperationType.GET, `${CUSTOMERS_COLLECTION}/${id}`);
    }
  },

  /**
   * Fetch a single cursor-paginated page of customers (`limit = 50` default)
   */
  async getCustomersPage(options?: {
    pageSize?: number;
    afterCursor?: string | null;
  }): Promise<PaginatedQueryResult<Customer>> {
    const pageSize = options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE;
    if (!hasVerifiedFirebaseAdminAuth()) {
      return { items: [], hasMore: false, nextCursor: null, pageSize, pagesLoaded: 0 };
    }
    try {
      const page = await listCollectionPageSdk(CUSTOMERS_COLLECTION, {
        pageSize,
        afterCursor: options?.afterCursor ?? null,
      });
      const valid = page.items.filter(
        (data): data is Customer => Boolean(data && (data.id || data.phone))
      );
      for (const c of valid) {
        if (c.id) {
          lastSyncedCustomerFingerprints.set(c.id, computeStableObjectFingerprint(c as Record<string, any>));
        }
      }
      return { ...page, items: valid };
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, CUSTOMERS_COLLECTION);
    }
  },

  /**
   * Fetch all customers from Cloud Firestore using bounded cursor pagination (50/page, deduped).
   * Deduplicates concurrent in-flight requests.
   */
  async getAllCustomers(): Promise<Customer[]> {
    if (!hasVerifiedFirebaseAdminAuth()) {
      return [];
    }
    if (inFlightAllCustomersPromise) {
      return inFlightAllCustomersPromise;
    }
    const task = (async (): Promise<Customer[]> => {
      try {
        const res = await fetchAllPaginatedWithDedup<Customer>(
          (pageSize, afterCursor) => this.getCustomersPage({ pageSize, afterCursor }),
          { pageSize: DEFAULT_FIRESTORE_PAGE_SIZE, maxPages: 40 }
        );
        return res.items;
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, CUSTOMERS_COLLECTION);
      } finally {
        inFlightAllCustomersPromise = null;
      }
    })();
    inFlightAllCustomersPromise = task;
    return task;
  },

  /**
   * Save or update a customer in Cloud Firestore.
   * B4-B: Skips write completely when customer content fingerprint is unchanged.
   */
  async saveCustomer(customer: Customer): Promise<void> {
    if (!customer || (!customer.id && !customer.phone) || !hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const rawId = customer.id || `cust-${cleanPhoneLocal(customer.phone) || '0000'}`;
    const docId = rawId.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 128) || `cust-${Date.now()}`;
    const path = `${CUSTOMERS_COLLECTION}/${docId}`;
    try {
      const clean = sanitizeForFirestore({
        ...customer,
        id: docId,
        name: clampString(customer.name || 'عميل Darp', 160) || 'عميل Darp',
        phone: clampString(customer.phone || '0000', 32) || '0000',
        address: clampString(customer.address, 300),
        orderLocation: clampString(customer.orderLocation, 200),
        shipmentSource: clampString(customer.shipmentSource, 100),
        notes: clampString(customer.notes, 1000),
        updatedAt: new Date().toISOString(),
      });
      const fp = computeStableObjectFingerprint(clean);
      if (fp && lastSyncedCustomerFingerprints.get(docId) === fp) {
        return; // B4-B: Unchanged customer — skip redundant Firestore write
      }
      await writeDocResilient(CUSTOMERS_COLLECTION, docId, clean, { merge: true });
      lastSyncedCustomerFingerprints.set(docId, fp);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  /**
   * Batch save multiple customers to Cloud Firestore
   */
  async syncBatchCustomers(customers: Customer[]): Promise<void> {
    if (!Array.isArray(customers) || customers.length === 0 || !hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) return;
    const CHUNK = 15;
    for (let i = 0; i < customers.length; i += CHUNK) {
      if (isQuotaCooldownActive()) break;
      await Promise.allSettled(customers.slice(i, i + CHUNK).map((c) => this.saveCustomer(c)));
    }
  },

  /**
   * Delete a customer from Cloud Firestore
   */
  async deleteCustomer(idOrPhone: string): Promise<void> {
    if (!idOrPhone || !hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const docId = idOrPhone.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 128);
    const path = `${CUSTOMERS_COLLECTION}/${docId}`;
    try {
      await deleteDocResilient(CUSTOMERS_COLLECTION, docId);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  },

  // ==========================================
  // TOP POINTS Loyalty Engine Firestore Methods
  // ==========================================

  async getPointsLedgerPage(options?: {
    pageSize?: number;
    afterCursor?: string | null;
  }): Promise<PaginatedQueryResult<PointsLedgerEntry>> {
    const pageSize = options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE;
    if (!hasVerifiedFirebaseAdminAuth()) {
      return { items: [], hasMore: false, nextCursor: null, pageSize, pagesLoaded: 0 };
    }
    try {
      const page = await listCollectionPageSdk(POINTS_LEDGER_COLLECTION, {
        pageSize,
        afterCursor: options?.afterCursor ?? null,
      });
      return {
        ...page,
        items: page.items.filter((d): d is PointsLedgerEntry => Boolean(d && d.id)),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, POINTS_LEDGER_COLLECTION);
    }
  },

  async getAllPointsLedger(): Promise<PointsLedgerEntry[]> {
    if (!hasVerifiedFirebaseAdminAuth()) return [];
    const res = await fetchAllPaginatedWithDedup<PointsLedgerEntry>(
      (pageSize, afterCursor) => this.getPointsLedgerPage({ pageSize, afterCursor }),
      { pageSize: DEFAULT_FIRESTORE_PAGE_SIZE, maxPages: 40 }
    );
    return res.items;
  },

  async savePointsLedgerEntry(entry: PointsLedgerEntry): Promise<void> {
    if (!entry || !entry.id || !hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const path = `${POINTS_LEDGER_COLLECTION}/${entry.id}`;
    try {
      await writeDocResilient(POINTS_LEDGER_COLLECTION, entry.id, sanitizeForFirestore(entry), {
        merge: true,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },

  async getRewardsPage(options?: {
    pageSize?: number;
    afterCursor?: string | null;
  }): Promise<PaginatedQueryResult<LoyaltyReward>> {
    const pageSize = options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE;
    try {
      const page = await listCollectionPageSdk(REWARDS_COLLECTION, {
        pageSize,
        afterCursor: options?.afterCursor ?? null,
        whereEq: hasVerifiedFirebaseAdminAuth() ? undefined : { field: 'isActive', value: true },
      });
      return {
        ...page,
        items: page.items.filter((d): d is LoyaltyReward => Boolean(d && d.id)),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, REWARDS_COLLECTION);
    }
  },

  async getAllRewards(): Promise<LoyaltyReward[]> {
    const res = await fetchAllPaginatedWithDedup<LoyaltyReward>(
      (pageSize, afterCursor) => this.getRewardsPage({ pageSize, afterCursor }),
      { pageSize: DEFAULT_FIRESTORE_PAGE_SIZE, maxPages: 20 }
    );
    return res.items;
  },

  async saveReward(reward: LoyaltyReward): Promise<void> {
    if (!reward || !reward.id || !hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const path = `${REWARDS_COLLECTION}/${reward.id}`;
    try {
      await writeDocResilient(REWARDS_COLLECTION, reward.id, sanitizeForFirestore(reward), {
        merge: true,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },

  async deleteReward(id: string): Promise<void> {
    if (!id || !hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const path = `${REWARDS_COLLECTION}/${id}`;
    try {
      await deleteDocResilient(REWARDS_COLLECTION, id);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  },

  async getRedemptionsPage(options?: {
    pageSize?: number;
    afterCursor?: string | null;
  }): Promise<PaginatedQueryResult<RewardRedemption>> {
    const pageSize = options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE;
    if (!hasVerifiedFirebaseAdminAuth()) {
      return { items: [], hasMore: false, nextCursor: null, pageSize, pagesLoaded: 0 };
    }
    try {
      const page = await listCollectionPageSdk(REDEMPTIONS_COLLECTION, {
        pageSize,
        afterCursor: options?.afterCursor ?? null,
      });
      return {
        ...page,
        items: page.items.filter((d): d is RewardRedemption => Boolean(d && d.id)),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, REDEMPTIONS_COLLECTION);
    }
  },

  async getAllRedemptions(): Promise<RewardRedemption[]> {
    if (!hasVerifiedFirebaseAdminAuth()) return [];
    const res = await fetchAllPaginatedWithDedup<RewardRedemption>(
      (pageSize, afterCursor) => this.getRedemptionsPage({ pageSize, afterCursor }),
      { pageSize: DEFAULT_FIRESTORE_PAGE_SIZE, maxPages: 40 }
    );
    return res.items;
  },

  async saveRedemption(redemption: RewardRedemption): Promise<void> {
    if (!redemption || !redemption.id || !hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const path = `${REDEMPTIONS_COLLECTION}/${redemption.id}`;
    try {
      await writeDocResilient(REDEMPTIONS_COLLECTION, redemption.id, sanitizeForFirestore(redemption), {
        merge: true,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },

  /**
   * Atomically writes both the redemption record and its matching points ledger deduction
   * inside a single Firestore transaction with idempotency protection.
   */
  async redeemRewardTransactional(params: {
    redemption: RewardRedemption;
    ledgerEntry: PointsLedgerEntry;
    availablePoints: number;
  }): Promise<{ ok: boolean; idempotentReplay?: boolean; error?: string }> {
    const { redemption, ledgerEntry, availablePoints } = params;
    if (!redemption?.id || !ledgerEntry?.id) {
      return { ok: false, error: 'بيانات الاستبدال غير مكتملة.' };
    }
    if (!hasVerifiedFirebaseAdminAuth()) {
      return { ok: false, error: 'جلسة Firestore الإدارية غير مفعلة لهذا الإجراء.' };
    }
    if (isQuotaCooldownActive()) {
      return { ok: false, error: QUOTA_EXCEEDED_USER_MSG };
    }
    const redRef = doc(db, REDEMPTIONS_COLLECTION, redemption.id);
    const ledgerRef = doc(db, POINTS_LEDGER_COLLECTION, ledgerEntry.id);
    try {
      let idempotentReplay = false;
      await runTransaction(db, async (tx) => {
        const existingRed = await tx.get(redRef);
        const decision = evaluateRedemptionTransaction({
          availablePoints,
          pointsCost: redemption.pointsSpent,
          existingRedemptionExists: existingRed.exists(),
        });
        if (!decision.allowed) {
          throw new Error(decision.message);
        }
        if (decision.idempotentReplay) {
          idempotentReplay = true;
          return;
        }
        tx.set(redRef, sanitizeForFirestore(redemption), { merge: false });
        tx.set(ledgerRef, sanitizeForFirestore(ledgerEntry), { merge: false });
      });
      return { ok: true, idempotentReplay };
    } catch (err) {
      recordMutationFailure('redeemRewardTransactional', err, { targetId: redemption.id });
      const msg = err instanceof Error ? err.message : String(err || 'تعذر إتمام استبدال المكافأة.');
      return { ok: false, error: msg };
    }
  },

  async getReferralsPage(options?: {
    pageSize?: number;
    afterCursor?: string | null;
  }): Promise<PaginatedQueryResult<CustomerReferral>> {
    const pageSize = options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE;
    if (!hasVerifiedFirebaseAdminAuth()) {
      return { items: [], hasMore: false, nextCursor: null, pageSize, pagesLoaded: 0 };
    }
    try {
      const page = await listCollectionPageSdk(REFERRALS_COLLECTION, {
        pageSize,
        afterCursor: options?.afterCursor ?? null,
      });
      return {
        ...page,
        items: page.items.filter((d): d is CustomerReferral => Boolean(d && d.id)),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, REFERRALS_COLLECTION);
    }
  },

  async getAllReferrals(): Promise<CustomerReferral[]> {
    if (!hasVerifiedFirebaseAdminAuth()) return [];
    const res = await fetchAllPaginatedWithDedup<CustomerReferral>(
      (pageSize, afterCursor) => this.getReferralsPage({ pageSize, afterCursor }),
      { pageSize: DEFAULT_FIRESTORE_PAGE_SIZE, maxPages: 40 }
    );
    return res.items;
  },

  async saveReferral(referral: CustomerReferral): Promise<void> {
    if (!referral || !referral.id || !hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const path = `${REFERRALS_COLLECTION}/${referral.id}`;
    try {
      await writeDocResilient(REFERRALS_COLLECTION, referral.id, sanitizeForFirestore(referral), {
        merge: true,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },

  async getLoyaltySettings(): Promise<LoyaltySettings | null> {
    const path = `${LOYALTY_SETTINGS_COLLECTION}/loyalty_config`;
    try {
      const raw = await readDocResilient(LOYALTY_SETTINGS_COLLECTION, 'loyalty_config', {
        requireAuth: false,
        sdkTimeoutMs: 5000,
        restTimeoutMs: 6000,
      });
      return raw ? (raw as LoyaltySettings) : null;
    } catch (err) {
      if (isTimeoutError(err) || isTransientNetworkError(err)) {
        return null;
      }
      handleFirestoreError(err, OperationType.GET, path);
    }
  },

  async saveLoyaltySettings(settings: LoyaltySettings): Promise<void> {
    if (!hasVerifiedFirebaseAdminAuth()) return;
    if (isQuotaCooldownActive()) {
      throw new Error(`Quota exceeded: ${QUOTA_EXCEEDED_USER_MSG}`);
    }
    const path = `${LOYALTY_SETTINGS_COLLECTION}/loyalty_config`;
    try {
      await writeDocResilient(LOYALTY_SETTINGS_COLLECTION, 'loyalty_config', sanitizeForFirestore(settings), {
        merge: true,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },
};
