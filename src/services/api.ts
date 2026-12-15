import {
  Shipment,
  ShipmentCustomer,
  ShipmentEvent,
  ShipmentNotification,
  ShipmentStatus,
  Customer,
  StoreSettings,
  AdminUser,
  TrackingVerificationResult,
  ControlMode,
  DeliveryAgent,
  AuditLog,
  PointsLedgerEntry,
  LoyaltyReward,
  RewardRedemption,
  CustomerReferral,
  LoyaltySettings,
  LoyaltyTier,
  ShipmentOrder,
  ConsolidatedShipmentMetrics,
  CloudSyncState,
  SaveOperationStatus,
  MutationFailureRecord,
  ShipmentSyncRecord,
  EnvironmentAlignmentResult,
  MigrationReport,
} from '../types';
import {
  clearMutationFailures,
  evaluateRedemptionTransaction,
  generateOperationId,
  getRecentMutationFailures,
  mapCloudSyncStateToOperationStatus,
  readDocumentVersion,
  recordMutationFailure,
  resolveActorId,
  shouldDispatchCustomerNotifications,
} from './firestoreConcurrency';
import { LocalStore } from './storage';
import {
  readSyncQueue,
  enqueueShipmentSync,
  markShipmentSyncConfirmed,
  drainSyncQueueBatch,
  wakeOfflineDeferredSyncEntries,
  getSyncQueueStats as readSyncQueueStats,
  SYNC_QUEUE_STORAGE_KEY,
} from './syncQueue';
import {
  getCachedCustomerShipments,
  setCachedCustomerShipments,
  invalidateCustomerShipmentsCache as clearCustomerShipmentsCache,
  projectShipmentForCustomerList,
  deduplicateCustomerShipmentsByTracking,
  type CustomerShipmentsPagination,
} from './customerShipmentsCache';
import {
  evaluateShipmentStatus,
  manuallyAdvanceShipmentStage,
  revertShipmentToPreviousStage,
  updateConsolidatedSelectionStage,
  revertConsolidatedSelectionStage,
  buildCustomerStagesFromStageNumber,
  shouldSmartExcludeCustomer,
  resolveEffectiveShipmentForCustomer,
  isForbiddenDelayNotification,
  isPrivacyLeakingAlert,
  sanitizeShipmentForCustomer,
  filterNotificationsForCustomer,
  ensureConsolidatedOrders,
  computeConsolidatedSyncStatus,
  updateIndividualOrderStage,
  arePhonesMatching,
  ManualStageUpdateOptions,
} from '../utils/stageEngine';
import {
  calculateTier,
  getNextTierInfo,
  computeCustomerPointsFromLedger,
  isDeliveryRewardAlreadyAwarded,
  calculateDeliveryPointsBreakdown,
  generateCustomerReferralCode,
  generateRewardVoucherCode,
  DEFAULT_LOYALTY_SETTINGS,
} from '../utils/loyaltyEngine';
import { generateDefaultStagesForShipment, DEFAULT_STAGE_CONFIG } from '../data/initialData';
import {
  FirebaseStore,
  FIREBASE_ENV_IDENTITY,
  db as firestoreDb,
  getPublicTrackingCandidateIds,
  signInAdminWithGoogle,
  signOutFirebaseAdmin,
  hasVerifiedFirebaseAdminAuth,
  onFirebaseAdminAuthChange,
  getFirebaseAdminIdToken,
} from './firebase';
import { logShipmentPathDiagnostic } from './firestoreDiagnostics';
import {
  runSafeLocalToCloudMigration,
  getLastMigrationReport as readLastMigrationReport,
  getLastMigrationBackupJson as readLastMigrationBackupJson,
  getMigrationCheckpoint,
} from './migration';

/**
 * Convert Eastern Arabic & Persian numerals to Western Arabic numerals (0-9)
 * and strip all zero-width and bidirectional formatting marks (LTR/RTL marks, overrides).
 */
export function normalizeNumeralsAndText(str: string): string {
  if (!str) return '';
  return str
    // Arabic-Indic digits ٠-٩
    .replace(/[\u0660-\u0669]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 48))
    // Extended Arabic-Indic / Persian digits ۰-۹
    .replace(/[\u06F0-\u06F9]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x06F0 + 48))
    // Strip zero-width, BOM and directional control characters (LRM, RLM, LRE, RLE, PDF, LRI, RLI, PDI)
    .replace(/[\u200B-\u200F\uFEFF\u202A-\u202E\u2060-\u206F]/g, '');
}

export function normalizeArabicNumerals(str: string): string {
  return normalizeNumeralsAndText(str);
}

/**
 * Normalize phone numbers to match reliably regardless of international codes,
 * zero prefixes, Arabic/Persian digits, hidden Unicode marks, or spacing.
 */
export function cleanPhoneNumber(phone: string): string {
  if (!phone) return '';
  const normalized = normalizeNumeralsAndText(phone);
  // Keep ONLY pure ASCII digits (strips all spaces, dashes, brackets, pluses, invisible marks)
  let digits = normalized.replace(/\D/g, '');

  // Remove common international call prefixes (Yemen 967, Saudi 966, UAE 971, etc.)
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

  // Remove leading zeros (e.g. 078... -> 78..., 050... -> 50...)
  digits = digits.replace(/^0+/, '');
  return digits;
}

/**
 * Clean tracking number for flexible comparison:
 * strips hashes (#), dashes, dots, spaces, slashes, and turns to uppercase.
 */
export function cleanTrackingNumber(tracking: string): string {
  if (!tracking) return '';
  return normalizeNumeralsAndText(tracking)
    .trim()
    .toUpperCase()
    .replace(/[\s#\-_\.:\/\\]/g, '');
}

/**
 * Checks if two phone representations match with high fault-tolerance
 */
export function isPhoneMatching(p1: string, p2: string): boolean {
  const c1 = cleanPhoneNumber(p1);
  const c2 = cleanPhoneNumber(p2);
  if (!c1 || !c2) return false;

  // Exact match
  if (c1 === c2) return true;

  // Match standard national body (last 7 or 8 digits)
  if (c1.length >= 7 && c2.length >= 7 && c1.slice(-7) === c2.slice(-7)) return true;
  if (c1.length >= 8 && c2.length >= 8 && c1.slice(-8) === c2.slice(-8)) return true;

  // Suffix containment
  if (c1.length >= 6 && c2.endsWith(c1)) return true;
  if (c2.length >= 6 && c1.endsWith(c2)) return true;
  if (c1.length >= 7 && c2.includes(c1)) return true;
  if (c2.length >= 7 && c1.includes(c2)) return true;

  // Demo fallback
  if ((c1 === '771234567' || c1.includes('1234567')) && (c2 === '771234567' || c2.includes('1234567'))) {
    return true;
  }

  return false;
}

/**
 * Checks if a target tracking number matches a search query
 */
export function isTrackingMatching(targetTracking: string, queryTracking: string): boolean {
  const cleanTarget = cleanTrackingNumber(targetTracking);
  const cleanQuery = cleanTrackingNumber(queryTracking);
  if (!cleanTarget || !cleanQuery) return false;

  // Exact match
  if (cleanTarget === cleanQuery) return true;

  // Suffix match (e.g. searching '2205' matches 'TS-2026-2205' or '#2205')
  if (cleanQuery.length >= 3 && cleanTarget.endsWith(cleanQuery)) return true;
  if (cleanTarget.length >= 3 && cleanQuery.endsWith(cleanTarget)) return true;

  // Numeric digits only match (e.g. '2205' vs 'TS-2026-2205')
  const targetDigits = cleanTarget.replace(/\D/g, '');
  const queryDigits = cleanQuery.replace(/\D/g, '');
  if (targetDigits && queryDigits) {
    if (targetDigits === queryDigits) return true;
    if (queryDigits.length >= 4 && targetDigits.endsWith(queryDigits)) return true;
    if (targetDigits.length >= 4 && queryDigits.endsWith(targetDigits)) return true;
  }

  return false;
}

const CUSTOMER_SCOPE_TOKENS_KEY = 'darp_customer_scope_tokens_v1';
const memoryCustomerTokens = new Map<string, string>();

function storeCustomerScopeToken(phone: string | undefined, token: string | undefined): void {
  if (!phone || !token) return;
  const clean = cleanPhoneNumber(phone);
  if (!clean) return;
  memoryCustomerTokens.set(clean, token);
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(CUSTOMER_SCOPE_TOKENS_KEY);
      const map = raw ? JSON.parse(raw) : {};
      map[clean] = token;
      sessionStorage.setItem(CUSTOMER_SCOPE_TOKENS_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage errors
  }
}

function getCustomerScopeToken(phoneOrId?: string): string | null {
  const clean = phoneOrId ? cleanPhoneNumber(phoneOrId) : '';
  if (clean && memoryCustomerTokens.has(clean)) {
    return memoryCustomerTokens.get(clean) || null;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(CUSTOMER_SCOPE_TOKENS_KEY);
      if (raw) {
        const map = JSON.parse(raw) as Record<string, string>;
        if (clean && map[clean]) return map[clean];
        const first = Object.values(map)[0];
        if (first) return first;
      }
    }
  } catch {
    // ignore
  }
  if (!clean) {
    const firstMem = Array.from(memoryCustomerTokens.values())[0];
    if (firstMem) return firstMem;
  }
  return null;
}

function getAdminToken(): string | null {
  return LocalStore.getAdminAuth()?.token || null;
}

function getAdminAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getAdminToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
}

function getCustomerOrAdminHeaders(
  phoneOrId?: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const adminToken = getAdminToken();
  if (adminToken) {
    return { ...extra, Authorization: `Bearer ${adminToken}` };
  }
  const customerToken = getCustomerScopeToken(phoneOrId);
  return customerToken ? { ...extra, 'x-customer-token': customerToken } : { ...extra };
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  timeoutMs = 10000,
  retries = 1
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
    }
  }
  throw lastError || new Error('Network connection failed');
}

async function resolveShipmentById(id: string): Promise<{ shipments: Shipment[]; idx: number; shipment: Shipment } | null> {
  let shipments = LocalStore.getShipments();
  let idx = shipments.findIndex((s) => s.id === id);
  if (idx !== -1) {
    return { shipments, idx, shipment: shipments[idx] };
  }

  // Fallback: fetch from central server or Cloud Firestore if missing from localStorage
  if (getAdminToken()) {
    try {
      const res = await fetch(`/api/shipments/${encodeURIComponent(id)}`, {
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) {
        const serverShip = await res.json();
        if (serverShip && serverShip.id) {
          LocalStore.saveShipment(serverShip);
          shipments = LocalStore.getShipments();
          idx = shipments.findIndex((s) => s.id === id);
          return {
            shipments,
            idx: idx >= 0 ? idx : 0,
            shipment: idx >= 0 ? shipments[idx] : serverShip,
          };
        }
      }
    } catch {}
    try {
      // B4-B: Direct single-document read (1 Firestore read instead of full collection scan)
      const cloudShip = await Promise.race([
        FirebaseStore.getShipmentById(id).catch(() => null),
        new Promise<Shipment | null>((res) => setTimeout(() => res(null), 4000)),
      ]);
      if (cloudShip && cloudShip.id) {
        LocalStore.saveShipment(cloudShip);
        shipments = LocalStore.getShipments();
        idx = shipments.findIndex((s) => s.id === id);
        return {
          shipments,
          idx: idx >= 0 ? idx : 0,
          shipment: idx >= 0 ? shipments[idx] : cloudShip,
        };
      }
    } catch {}
  }

  return null;
}

const PENDING_CLOUD_SYNC_KEY = 'darp_pending_cloud_shipments_v1';
const SHIPMENT_SYNC_STATES_KEY = 'darp_shipment_sync_states_v1';
let lastCloudSyncErrorMessage: string | null = null;
let backgroundCloudPushInFlight = false;

function scheduleBackgroundShipmentSync(uniqueToSync: Shipment[]): void {
  if (!uniqueToSync.length || backgroundCloudPushInFlight) return;
  backgroundCloudPushInFlight = true;
  try {
    // Only record unsynced shipments as pending; never trigger automatic bulk Firestore writes during reads
    // (prevents exhausting the 40k/day free-tier write unit quota on reload).
    for (const item of uniqueToSync) {
      if (item?.id) {
        markPendingCloudShipment(item.id);
      }
    }
  } finally {
    backgroundCloudPushInFlight = false;
  }
}

function readSyncStateMap(): Record<string, ShipmentSyncRecord> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(SHIPMENT_SYNC_STATES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSyncStateMap(map: Record<string, ShipmentSyncRecord>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SHIPMENT_SYNC_STATES_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function setShipmentSyncRecord(
  shipmentId: string,
  state: CloudSyncState,
  meta?: {
    syncVersion?: number;
    lastSyncOpId?: string;
    actorId?: string;
    operationStatus?: SaveOperationStatus;
    verifiedReadBack?: boolean;
    publicLookupVerified?: boolean;
    conflictServerVersion?: number;
    conflictServerUpdatedAt?: string;
    conflictServerActorId?: string;
    error?: string | null;
  }
): void {
  if (!shipmentId) return;
  const map = readSyncStateMap();
  const prev = map[shipmentId];
  map[shipmentId] = {
    shipmentId,
    state,
    operationStatus: meta?.operationStatus ?? mapCloudSyncStateToOperationStatus(state),
    syncVersion: meta?.syncVersion ?? prev?.syncVersion ?? 1,
    lastSyncOpId: meta?.lastSyncOpId ?? prev?.lastSyncOpId,
    actorId: meta?.actorId ?? prev?.actorId,
    updatedAt: new Date().toISOString(),
    verifiedReadBack: meta?.verifiedReadBack ?? (state === 'published' || state === 'cloud_saved'),
    publicLookupVerified: meta?.publicLookupVerified ?? state === 'published',
    conflictServerVersion:
      state === 'conflict' ? meta?.conflictServerVersion ?? prev?.conflictServerVersion : undefined,
    conflictServerUpdatedAt:
      state === 'conflict'
        ? meta?.conflictServerUpdatedAt ?? prev?.conflictServerUpdatedAt
        : undefined,
    conflictServerActorId:
      state === 'conflict' ? meta?.conflictServerActorId ?? prev?.conflictServerActorId : undefined,
    error: meta?.error !== undefined ? meta.error : state === 'published' ? null : prev?.error ?? null,
  };
  writeSyncStateMap(map);
}

function readPendingCloudIds(): string[] {
  return readSyncQueue().map((e) => e.shipmentId);
}

function writePendingCloudIds(ids: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const unique = Array.from(new Set(ids.filter(Boolean))).slice(-500);
    if (unique.length === 0) {
      localStorage.removeItem(PENDING_CLOUD_SYNC_KEY);
      localStorage.removeItem(SYNC_QUEUE_STORAGE_KEY);
      return;
    }
    const keepSet = new Set(unique);
    for (const existing of readSyncQueue()) {
      if (!keepSet.has(existing.shipmentId)) {
        markShipmentSyncConfirmed(existing.shipmentId);
      }
    }
    for (const id of unique) {
      enqueueShipmentSync(id);
    }
  } catch {
    // ignore storage quota errors
  }
}

function markPendingCloudShipment(id: string): void {
  if (!id) return;
  enqueueShipmentSync(id);
}

function clearPendingCloudShipment(id: string): void {
  if (!id) return;
  markShipmentSyncConfirmed(id);
}

function formatCloudError(reason: unknown): string {
  const raw = reason instanceof Error ? reason.message : String(reason || '');
  if (raw.includes('permission') || raw.includes('PERMISSION_DENIED')) {
    return 'تم رفض الرفع لقاعدة البيانات بسبب الصلاحيات — يرجى إعادة الربط بحساب Google الإداري.';
  }
  if (raw.includes('Quota exceeded')) {
    return 'تم تجاوز الحد اليومي المجاني لقاعدة البيانات السحابية، سيتم إعادة المحاولة غداً.';
  }
  if (raw.includes('timeout') || raw.includes('offline') || raw.includes('network')) {
    return 'تعذر الوصول إلى السحابة مؤقتاً — تم الحفظ في قائمة الانتظار وسيُرفع تلقائياً عند توفر الاتصال.';
  }
  return 'تعذر رفع التحديث إلى السحابة حالياً — سيتم إعادة المحاولة تلقائياً.';
}

function persistAuditLogRecord(
  action: string,
  targetType: 'shipment' | 'customer' | 'settings',
  targetId: string,
  performedBy: string,
  details: string
): void {
  LocalStore.addAuditLog(action, targetType, targetId, performedBy, details);
  if (getAdminToken()) {
    fetch('/api/audit-logs', {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action, targetType, targetId, performedBy, details }),
    }).catch((err) => {
      recordMutationFailure('auditLog.persistServer', err, { targetId });
    });
  }
}

async function syncShipmentWithServerAndCloud(
  updated: Shipment,
  options?: {
    pendingNotifications?: ShipmentNotification[];
    onConfirmed?: () => Promise<void> | void;
    forceOverwrite?: boolean;
    operationId?: string;
  }
): Promise<Shipment> {
  // B4-B Phase 9B: Invalidate customer shipments cache so updates propagate immediately
  clearCustomerShipmentsCache();
  if (getAdminToken()) {
    await TrackingAPI.ensureServerAdminSession().catch((err) => {
      recordMutationFailure('ensureServerAdminSession', err, { targetId: updated.id });
      return null;
    });
  }
  const allLocal = LocalStore.getShipments();
  const baseVersion = readDocumentVersion(updated);
  const operationId = options?.operationId || generateOperationId('op');
  const adminAuth = LocalStore.getAdminAuth();
  const actorId = resolveActorId(adminAuth?.id, adminAuth?.name || 'admin');
  const nowIso = updated.updatedAt || new Date().toISOString();

  // Do NOT pre-increment syncVersion here; saveShipmentWithStatus performs the single atomic +1 inside runTransaction.
  const payloadForWrite: Shipment = {
    ...updated,
    version: baseVersion,
    syncVersion: baseVersion,
    operationId,
    lastSyncOpId: operationId,
    actorId,
    operationStatus: 'saving',
    updatedAt: nowIso,
  };

  setShipmentSyncRecord(updated.id, 'uploading', {
    syncVersion: baseVersion,
    lastSyncOpId: operationId,
    actorId,
    operationStatus: 'saving',
    error: null,
  });

  // Express/Vercel server route + Cloud Firestore transaction in parallel
  const [putRes, cloudRes] = await Promise.allSettled([
    fetch(`/api/shipments/${encodeURIComponent(updated.id)}`, {
      method: 'PUT',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        ...payloadForWrite,
        primaryOrderOverride: payloadForWrite.primaryOrderOverride ?? null,
        expectedVersion: baseVersion,
        forceOverwrite: Boolean(options?.forceOverwrite),
      }),
    }),
    FirebaseStore.saveShipmentWithStatus(payloadForWrite, {
      allShipments: allLocal,
      events: LocalStore.getEvents(updated.id),
      notifications: LocalStore.getNotifications(),
      settings: LocalStore.getSettings(),
      expectedVersion: baseVersion,
      operationId,
      actorId,
      forceOverwrite: options?.forceOverwrite,
    }),
  ]);

  if (putRes.status === 'rejected') {
    recordMutationFailure('serverBackup.putShipment', putRes.reason, { targetId: updated.id });
  }

  let serverConflictErr: string | null = null;
  let serverSavedVersion: { version?: number; syncVersion?: number } | null = null;
  if (putRes.status === 'fulfilled') {
    if (putRes.value.status === 409) {
      const conflictBody = await putRes.value.json().catch(() => null);
      serverConflictErr =
        conflictBody?.error ||
        'تعارض إصدار على الخادم: تم تعديل الشحنة من جلسة أخرى. يرجى تحديث البيانات والمحاولة مرة أخرى.';
    } else if (putRes.value.ok) {
      const serverBody = await putRes.value.json().catch(() => null);
      if (serverBody && typeof serverBody.version === 'number') {
        serverSavedVersion = {
          version: serverBody.version,
          syncVersion: serverBody.syncVersion ?? serverBody.version,
        };
      }
    }
  }

  let confirmedCloud = false;
  let finalShipment: Shipment = { ...payloadForWrite };

  if (cloudRes.status === 'fulfilled') {
    const cr = cloudRes.value;
    finalShipment = {
      ...finalShipment,
      version: cr.state === 'local_only' && serverSavedVersion?.version ? serverSavedVersion.version : cr.version,
      syncVersion: cr.state === 'local_only' && serverSavedVersion?.syncVersion ? serverSavedVersion.syncVersion : cr.syncVersion,
      operationId: cr.operationId,
      lastSyncOpId: cr.operationId,
      actorId: cr.actorId,
      cloudSyncState: cr.state,
      operationStatus: cr.operationStatus,
      lastSyncError: cr.error || null,
    };

    if (serverConflictErr && cr.state === 'local_only') {
      finalShipment = {
        ...finalShipment,
        cloudSyncState: 'conflict',
        operationStatus: 'conflict',
        lastSyncError: serverConflictErr,
      };
      setShipmentSyncRecord(updated.id, 'conflict', {
        syncVersion: baseVersion,
        lastSyncOpId: operationId,
        actorId,
        operationStatus: 'conflict',
        verifiedReadBack: false,
        publicLookupVerified: false,
        error: serverConflictErr,
      });
    } else if (shouldDispatchCustomerNotifications(cr)) {
      confirmedCloud = true;
      clearPendingCloudShipment(updated.id);
      lastCloudSyncErrorMessage = null;
      setShipmentSyncRecord(updated.id, cr.state, {
        syncVersion: finalShipment.syncVersion,
        lastSyncOpId: cr.operationId,
        actorId: cr.actorId,
        operationStatus: 'saved',
        verifiedReadBack: cr.verifiedReadBack,
        publicLookupVerified: cr.publicLookupVerified,
        error: null,
      });

      // Notify customers & run side effects ONLY after confirmed save.
      if (options?.pendingNotifications && options.pendingNotifications.length > 0) {
        for (const notif of options.pendingNotifications) {
          LocalStore.saveNotification({
            ...notif,
            deliveryStatus: 'sent',
            sentAt: new Date().toISOString(),
          });
        }
      }
      if (options?.onConfirmed) {
        await Promise.resolve(options.onConfirmed()).catch((err) => {
          recordMutationFailure('syncShipment.onConfirmed', err, { targetId: updated.id });
        });
      }
    } else if (cr.conflict || cr.state === 'conflict') {
      markPendingCloudShipment(updated.id);
      const conflictErr =
        cr.error || 'تعارض إصدار: تم تعديل الشحنة من جهاز آخر. يرجى تحديث البيانات أولاً.';
      lastCloudSyncErrorMessage = conflictErr;
      setShipmentSyncRecord(updated.id, 'conflict', {
        syncVersion: cr.conflictServerVersion ?? cr.syncVersion,
        lastSyncOpId: cr.operationId,
        actorId: cr.actorId,
        operationStatus: 'conflict',
        verifiedReadBack: false,
        publicLookupVerified: false,
        conflictServerVersion: cr.conflictServerVersion,
        conflictServerUpdatedAt: cr.conflictServerUpdatedAt,
        conflictServerActorId: cr.conflictServerActorId,
        error: conflictErr,
      });
    } else if (cr.state === 'queued_offline') {
      markPendingCloudShipment(updated.id);
      const offlineErr =
        cr.error || 'لا يوجد اتصال — التعديل في قائمة الانتظار وسيُرفع تلقائياً عند توفر الاتصال.';
      lastCloudSyncErrorMessage = offlineErr;
      setShipmentSyncRecord(updated.id, 'queued_offline', {
        syncVersion: cr.syncVersion,
        lastSyncOpId: cr.operationId,
        actorId: cr.actorId,
        operationStatus: 'queued_offline',
        verifiedReadBack: false,
        publicLookupVerified: false,
        error: offlineErr,
      });
    } else if (cr.state === 'local_only') {
      markPendingCloudShipment(updated.id);
      const localErr = cr.error || 'جلسة Google الإدارية غير مربوطة — محفوظ محلياً مؤقتاً.';
      setShipmentSyncRecord(updated.id, 'local_only', {
        syncVersion: finalShipment.syncVersion,
        lastSyncOpId: cr.operationId,
        actorId: cr.actorId,
        operationStatus: 'failed',
        verifiedReadBack: false,
        publicLookupVerified: false,
        error: localErr,
      });
      if (
        putRes.status === 'fulfilled' &&
        putRes.value.ok &&
        !hasVerifiedFirebaseAdminAuth() &&
        options?.onConfirmed
      ) {
        await Promise.resolve(options.onConfirmed()).catch((err) => {
          recordMutationFailure('syncShipment.serverConfirmedCallback', err, { targetId: updated.id });
        });
      }
    } else {
      markPendingCloudShipment(updated.id);
      const errMsg = cr.error || 'تعذر تأكيد النشر السحابي للشحنة في Firestore.';
      lastCloudSyncErrorMessage = errMsg;
      setShipmentSyncRecord(updated.id, cr.state === 'cloud_saved' ? 'cloud_saved' : 'failed', {
        syncVersion: cr.syncVersion,
        lastSyncOpId: cr.operationId,
        actorId: cr.actorId,
        operationStatus: 'failed',
        verifiedReadBack: cr.verifiedReadBack,
        publicLookupVerified: cr.publicLookupVerified,
        error: errMsg,
      });
    }
  } else {
    markPendingCloudShipment(updated.id);
    const errMsg = formatCloudError(cloudRes.reason);
    lastCloudSyncErrorMessage = errMsg;
    recordMutationFailure('syncShipment.firestoreWrite', cloudRes.reason, { targetId: updated.id });
    finalShipment = {
      ...finalShipment,
      cloudSyncState: 'failed',
      operationStatus: 'failed',
      lastSyncError: errMsg,
    };
    setShipmentSyncRecord(updated.id, 'failed', {
      syncVersion: baseVersion,
      lastSyncOpId: operationId,
      actorId,
      operationStatus: 'failed',
      verifiedReadBack: false,
      publicLookupVerified: false,
      error: errMsg,
    });
  }

  // Keep local copy updated with authoritative version & state
  const freshAfterCloud = LocalStore.getShipments();
  const cIdx = freshAfterCloud.findIndex((s) => s.id === updated.id);
  if (cIdx >= 0) {
    freshAfterCloud[cIdx] = finalShipment;
    LocalStore.saveShipments(freshAfterCloud);
  } else {
    LocalStore.saveShipment(finalShipment);
  }

  // Handle secondary server 404 upsert (cold-start server recovery)
  if (putRes.status === 'fulfilled' && putRes.value.status === 404 && updated.trackingNumber) {
    try {
      const postRes = await fetch('/api/shipments', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(finalShipment),
      });
      if (!postRes.ok) {
        recordMutationFailure('serverBackup.upsertShipment', `HTTP ${postRes.status}`, {
          targetId: updated.id,
        });
      }
    } catch (err) {
      recordMutationFailure('serverBackup.upsertShipment', err, { targetId: updated.id });
    }
  }

  if (!confirmedCloud && options?.pendingNotifications && options.pendingNotifications.length > 0) {
    recordMutationFailure(
      'notifications.deferredUntilSaveConfirmed',
      'تم إيقاف إرسال إشعار العميل لحين تأكيد الحفظ في Firestore.',
      { targetId: updated.id, recoverable: true }
    );
  }

  return finalShipment;
}

export const TrackingAPI = {
  /**
   * Ensure an active local AdminUser holds a valid HMAC-signed server session token.
   */
  async ensureServerAdminSession(): Promise<AdminUser | null> {
    const current = LocalStore.getAdminAuth();
    if (!current) return null;
    if (current.token && current.token.includes('.')) {
      try {
        const res = await fetch('/api/auth/verify', {
          headers: { Authorization: `Bearer ${current.token}` },
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.user) {
            const refreshed: AdminUser = {
              ...current,
              email: data.user.email || current.email,
              name: data.user.name || current.name,
            };
            LocalStore.setAdminAuth(refreshed);
            return refreshed;
          }
          return current;
        }
        if (res.status === 401 || res.status === 403) {
          // Try silent exchange if Firebase Google admin is signed in
          const fbIdToken = await getFirebaseAdminIdToken().catch(() => null);
          if (fbIdToken) {
            const exRes = await fetch('/api/auth/login', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${fbIdToken}`,
              },
              body: JSON.stringify({}),
            });
            if (exRes.ok) {
              const exData = await exRes.json().catch(() => null);
              if (exData?.success && exData?.token) {
                const upgraded: AdminUser = {
                  ...current,
                  ...(exData.user || {}),
                  token: exData.token,
                };
                LocalStore.setAdminAuth(upgraded);
                return upgraded;
              }
            }
          }
          LocalStore.setAdminAuth(null);
          return null;
        }
      } catch {
        return current;
      }
    }

    // Legacy unsigned token: upgrade cleanly ONLY via active Firebase Admin ID token
    const fbIdToken = await getFirebaseAdminIdToken().catch(() => null);
    if (fbIdToken) {
      try {
        const loginRes = await fetch('/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${fbIdToken}`,
          },
          body: JSON.stringify({}),
        });
        if (loginRes.ok) {
          const data = await loginRes.json().catch(() => null);
          if (data?.success && data?.token) {
            const upgraded: AdminUser = {
              ...current,
              ...(data.user || {}),
              token: data.token,
            };
            LocalStore.setAdminAuth(upgraded);
            return upgraded;
          }
        }
      } catch {
        // Ignore offline network error
      }
    }
    return current;
  },

  /**
   * Synchronize local browser storage with central Firebase Firestore and central server (Admin only).
   */
  async syncWithServer(): Promise<Shipment[]> {
    if (!getAdminToken()) {
      return LocalStore.getShipments();
    }
    try {
      await this.ensureServerAdminSession();
      const shipmentMap = new Map<string, Shipment>();

      // 0. Fetch tombstones from server and Firebase first
      const fetchDeletedIds = async (): Promise<string[]> => {
        const ids = new Set<string>(LocalStore.getDeletedShipmentIds());
        try {
          const res = await fetch('/api/shipments/deleted-ids', {
            headers: getAdminAuthHeaders(),
          });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data?.deletedIds)) {
              data.deletedIds.forEach((id: string) => ids.add(id));
            }
          }
        } catch {}
        try {
          const cloudDeleted = await FirebaseStore.getDeletedShipmentIds();
          if (Array.isArray(cloudDeleted)) {
            cloudDeleted.forEach((id: string) => ids.add(id));
          }
        } catch {}
        return Array.from(ids);
      };

      const deletedIds = await fetchDeletedIds();
      const deletedSet = new Set(deletedIds);
      deletedIds.forEach((id) => LocalStore.markShipmentDeleted(id));

      // 1. Load existing local cache immediately, filtering out any deleted IDs
      const localShipments = LocalStore.getShipments().filter((s) => !deletedSet.has(s.id));
      for (const s of localShipments) {
        if (s && s.id && !deletedSet.has(s.id)) shipmentMap.set(s.id, s);
      }

      // 2. Fetch central server shipments with 5000ms safety timeout
      const fetchServer = async (): Promise<Shipment[]> => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const res = await fetch('/api/shipments', {
            signal: controller.signal,
            headers: getAdminAuthHeaders(),
          });
          clearTimeout(timer);
          if (res.ok) {
            const data = await res.json();
            return Array.isArray(data) ? data : [];
          }
        } catch {
          // Server fetch failed or timed out
        }
        return [];
      };

      // 3. Fetch Cloud Firestore shipments — NEVER treat a timeout as "cloud is empty"
      let cloudReadSucceeded = false;
      const fetchFirestore = async (): Promise<Shipment[]> => {
        if (!hasVerifiedFirebaseAdminAuth()) return [];
        try {
          const TIMED_OUT = Symbol('timeout');
          const timeoutPromise = new Promise<typeof TIMED_OUT>((res) =>
            setTimeout(() => res(TIMED_OUT), 12000)
          );
          const result = await Promise.race([FirebaseStore.getAllShipments(), timeoutPromise]);
          if (result === TIMED_OUT) return [];
          cloudReadSucceeded = true;
          return result;
        } catch {
          // Firestore fetch failed or timed out — do not trigger a full re-upload storm
        }
        return [];
      };

      // Execute both remote fetches concurrently in parallel
      const [serverShipments, cloudShipments] = await Promise.all([fetchServer(), fetchFirestore()]);

      const unsyncedLocals: Shipment[] = [];

      if (Array.isArray(serverShipments)) {
        for (const s of serverShipments) {
          if (!s || !s.id || deletedSet.has(s.id)) continue;
          const existing = shipmentMap.get(s.id);
          if (!existing) {
            shipmentMap.set(s.id, s);
          } else {
            const existingTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
            const serverTime = new Date(s.updatedAt || s.createdAt || 0).getTime();
            if (serverTime > existingTime) {
              shipmentMap.set(s.id, s);
            } else if (existingTime > serverTime) {
              unsyncedLocals.push(existing);
            }
          }
        }
      }

      const cloudIdSet = new Set<string>();
      if (Array.isArray(cloudShipments)) {
        for (const s of cloudShipments) {
          if (!s || !s.id || deletedSet.has(s.id)) continue;
          cloudIdSet.add(s.id);
          const existing = shipmentMap.get(s.id);
          if (!existing) {
            shipmentMap.set(s.id, s);
          } else {
            const existingTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
            const cloudTime = new Date(s.updatedAt || s.createdAt || 0).getTime();
            if (cloudTime > existingTime) {
              shipmentMap.set(s.id, s);
            } else if (existingTime > cloudTime) {
              unsyncedLocals.push(existing);
            }
          }
        }
      }

      // Only detect missing cloud shipments when the Firestore read actually succeeded
      if (hasVerifiedFirebaseAdminAuth() && cloudReadSucceeded) {
        const pendingSet = new Set(readPendingCloudIds());
        for (const s of shipmentMap.values()) {
          if (!s || !s.id || deletedSet.has(s.id)) continue;
          if (!cloudIdSet.has(s.id) || pendingSet.has(s.id)) {
            unsyncedLocals.push(s);
          }
        }
      }

      // Background push via mutex-guarded, chunked batch sync (never fire 22+ parallel setDocs!)
      if (unsyncedLocals.length > 0) {
        const uniqueToSync = Array.from(new Map(unsyncedLocals.map((item) => [item.id, item])).values());
        if (cloudReadSucceeded) {
          scheduleBackgroundShipmentSync(uniqueToSync);
        }
        uniqueToSync.forEach((item) => {
          fetch(`/api/shipments/${encodeURIComponent(item.id)}`, {
            method: 'PUT',
            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(item),
          }).catch(() => {});
        });
      }

      const mergedList = Array.from(shipmentMap.values()).filter((s) => !deletedSet.has(s.id));
      if (mergedList.length > 0) {
        LocalStore.saveShipments(mergedList);
        return mergedList;
      }
    } catch {
      // Fallback silently to local store
    }
    return LocalStore.getShipments();
  },

  /**
   * Public & Universal search:
   * Accessible to anyone with the link.
   * Can search by tracking number, by phone number, or both.
   * Respects requirePhoneVerification setting (if disabled, allows tracking number only).
   */
  async verifyShipment(
    trackingNumber: string,
    phone: string,
    options?: { orderId?: string; customerId?: string }
  ): Promise<TrackingVerificationResult> {
    const cleanTracking = trackingNumber ? cleanTrackingNumber(trackingNumber) : '';
    const cleanPhone = phone ? cleanPhoneNumber(phone) : '';
    const settings = LocalStore.getSettings();
    const isPhoneRequired = settings?.requirePhoneVerification !== false;

    if (!cleanTracking) {
      return {
        success: false,
        statusCode: 400,
        error: 'يرجى إدخال رقم الشحنة للبحث.',
      };
    }

    if (!cleanPhone && isPhoneRequired) {
      return {
        success: false,
        statusCode: 400,
        error: 'يرجى إدخال رقم الهاتف المسجل مع رقم الشحنة (إلزامي للتحقق من بيانات طردك).',
      };
    }

    const buildMatchedInfoForShipment = (
      s: Shipment,
      rawPhone: string,
      preferredOrderOrTracking?: string,
      preferredCustomerId?: string
    ): ShipmentCustomer | undefined => {
      const candidates: ShipmentCustomer[] = [];

      if (isPhoneMatching(s.phone, rawPhone)) {
        const pOverride = s.primaryOrderOverride?.isExceptionalOverride ? s.primaryOrderOverride : undefined;
        const pStatus: ShipmentStatus = pOverride?.status || s.status;
        const isDeliv = Boolean(pOverride ? pOverride.isDelivered || pOverride.status === 'completed' : s.status === 'completed');
        const stgNum = isDeliv ? 8 : Math.max(1, Math.min(8, Number(pOverride?.currentStageNumber || s.currentStageNumber || 1)));
        const cfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === stgNum);
        const rawStageStr = pOverride ? pOverride.currentStage : s.currentStage;
        const trimmed = rawStageStr?.trim();
        const elsewhere = Boolean(
          trimmed && DEFAULT_STAGE_CONFIG.some((c) => c.stageName === trimmed && c.stageNumber !== stgNum)
        );
        candidates.push({
          id: s.customerId || 'primary',
          orderId: pOverride?.orderId || s.orderId || `ord-${s.id}-primary`,
          name: s.customerName,
          phone: s.phone,
          customerOrderNumber: s.customerOrderNumber || s.orderNumber,
          shipmentSource: s.shipmentSource || s.orderWebsite,
          orderWebsite: s.orderWebsite || s.shipmentSource,
          orderLocation: s.orderLocation || s.destination,
          deliveryAddress: s.orderLocation || s.destination,
          orderDate: s.orderDate,
          totalAmount: s.totalAmount ?? s.originalOrderPrice,
          paidAmount: s.paidAmount,
          remainingAmount: s.remainingAmount,
          itemsCount: s.piecesCount,
          currentStageNumber: stgNum,
          currentStage: isDeliv
            ? 'تم التسليم بنجاح'
            : !elsewhere && trimmed && trimmed !== 'تم التسليم بنجاح'
            ? trimmed
            : cfg?.stageName || 'تجهيز الطلب',
          status: isDeliv ? 'completed' : pStatus,
          isDelivered: isDeliv,
          deliveryDate: isDeliv ? (pOverride?.deliveryDate || s.deliveryDate || s.deliveredAt) : undefined,
          stages: pOverride?.stages && pOverride.stages.length > 0 ? pOverride.stages : s.stages,
          ...(pOverride
            ? {
                isExceptionalOverride: true,
                exceptionalOverrideAt: pOverride.exceptionalOverrideAt,
                exceptionalOverrideBy: pOverride.exceptionalOverrideBy,
                exceptionalNote: pOverride.exceptionalNote,
                differsFromMasterStage: pOverride.differsFromMasterStage,
              }
            : {}),
        });
      }
      if (s.additionalCustomers && s.additionalCustomers.length > 0) {
        const subMatches = s.additionalCustomers.filter((c) => isPhoneMatching(c.phone, rawPhone));
        for (const found of subMatches) {
          const rawStageNum = Math.max(1, Math.min(8, Number(found.currentStageNumber || s.currentStageNumber || 1)));
          const rawCustStatus = found.status;
          const isCustDelivered = Boolean(
            found.isDelivered ||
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
            : s.status === 'completed'
            ? 'current'
            : s.status || 'current';
          const trimmedStage = found.currentStage?.trim();
          const pointsElsewhere = Boolean(
            trimmedStage &&
              DEFAULT_STAGE_CONFIG.some(
                (cfg) => cfg.stageName === trimmedStage && cfg.stageNumber !== custStageNum
              )
          );
          candidates.push({
            ...found,
            orderId: found.orderId || `ord-${s.id}-${found.id}`,
            notes: undefined,
            packageDetails: undefined,
            currentStageNumber: custStageNum,
            currentStage: isCustDelivered
              ? 'تم التسليم بنجاح'
              : !pointsElsewhere && trimmedStage && trimmedStage !== 'تم التسليم بنجاح'
              ? trimmedStage
              : stageCfg?.stageName || s.currentStage,
            status: custStatus,
            isDelivered: isCustDelivered,
          });
        }
      }
      if (candidates.length === 0) return undefined;
      if (preferredCustomerId) {
        const byCustId = candidates.find((c) => c.id === preferredCustomerId);
        if (byCustId) return byCustId;
      }
      if (preferredOrderOrTracking) {
        const byOrd = candidates.find(
          (c) =>
            c.orderId === preferredOrderOrTracking ||
            c.customerOrderNumber === preferredOrderOrTracking ||
            (c.customerOrderNumber && isTrackingMatching(c.customerOrderNumber, preferredOrderOrTracking))
        );
        if (byOrd) return byOrd;
      }
      return candidates[0];
    };

    // 1. Query Central Server API AND Cloud Firestore concurrently for lowest latency & freshest data
    let serverConnectionFailed = false;
    let serverRespondedCleanly = false;
    let serverResult: TrackingVerificationResult | null = null;
    let server403Error: string | null = null;
    let server429Error: string | null = null;

    const [, cloudLookup] = await Promise.all([
      (async () => {
        try {
          const res = await fetchWithRetry(
            '/api/track',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                trackingNumber,
                phone,
                orderId: options?.orderId,
                customerId: options?.customerId,
              }),
            },
            6000,
            1
          );

          const data = await res.json().catch(() => null);

          if (res.status === 429) {
            server429Error =
              data?.error ||
              'تم تجاوز الحد المسموح لمحاولات البحث المتكررة. يرجى الانتظار دقيقة ثم المحاولة مجدداً.';
            return;
          }

          if (res.status === 403) {
            server403Error = data?.error || 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.';
            return;
          }

          if (res.status >= 500 || res.status === 405 || !res.ok || !data) {
            serverConnectionFailed = true;
          } else if (data.success && data.shipment) {
            if (typeof data.customerToken === 'string' && data.customerToken) {
              storeCustomerScopeToken(phone || data.matchedCustomer?.phone, data.customerToken);
            }
            const s: Shipment = data.shipment;
            const resolvedMatched =
              data.matchedCustomer ||
              buildMatchedInfoForShipment(s, phone, options?.orderId || trackingNumber, options?.customerId) ||
              (!isPhoneRequired
                ? buildMatchedInfoForShipment(s, s.phone, options?.orderId || trackingNumber, options?.customerId)
                : undefined);
            serverResult = {
              ...data,
              statusCode: 200,
              shipment: s,
              matchedCustomer: resolvedMatched,
            };
          } else {
            serverRespondedCleanly = true;
          }
        } catch {
          serverConnectionFailed = true;
        }
      })(),
      (() => {
        const candidateDocIds = getPublicTrackingCandidateIds(
          trackingNumber,
          phone,
          !isPhoneRequired,
          options?.orderId
        );
        logShipmentPathDiagnostic({
          operation: 'TrackingAPI.verifyShipment',
          collection: 'public_tracking',
          candidateDocIds,
          trackingNumber: cleanTrackingNumber(trackingNumber),
          runtimeDb: firestoreDb,
          note: 'Customer search intentionally queries sanitized exact-get mirror /public_tracking because master /shipments is restricted to admin-only in firestore.rules to protect customer PII.',
        });
        return FirebaseStore.lookupPublicTracking(trackingNumber, phone, {
          orderId: options?.orderId,
          customerId: options?.customerId,
          allowOpenFallback: !isPhoneRequired,
        });
      })(),
    ]);

    if (server429Error) {
      return {
        success: false,
        statusCode: 429,
        error: server429Error,
      };
    }

    const cloudResult = cloudLookup.found && cloudLookup.result?.shipment ? cloudLookup.result : null;

    if (cloudResult && serverResult) {
      const cloudVer = Number(cloudResult.shipment!.syncVersion || 0);
      const serverVer = Number(serverResult.shipment!.syncVersion || 0);
      let useCloud: boolean;
      if (cloudVer > 0 && serverVer > 0 && cloudVer !== serverVer) {
        useCloud = cloudVer > serverVer;
      } else {
        const cloudTs = new Date(cloudResult.shipment!.updatedAt || cloudResult.shipment!.createdAt || 0).getTime();
        const serverTs = new Date(serverResult.shipment!.updatedAt || serverResult.shipment!.createdAt || 0).getTime();
        useCloud = cloudTs >= serverTs;
      }
      return useCloud ? cloudResult : serverResult;
    }

    if (cloudResult) {
      return cloudResult;
    }

    if (serverResult) {
      return serverResult;
    }

    if (cloudLookup.statusCode === 403 || server403Error) {
      return {
        success: false,
        statusCode: 403,
        error: cloudLookup.error || server403Error || 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
      };
    }

    // 3. Public customer searches MUST NOT trust unpublished localStorage records.
    if (!getAdminToken()) {
      if (serverConnectionFailed && !serverRespondedCleanly && !cloudLookup.reachable) {
        return {
          success: false,
          statusCode: 503,
          error: 'تعذر الاتصال بخادم التتبع السحابي مؤقتاً. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.',
        };
      }
      return {
        success: false,
        statusCode: 404,
        error: 'لم نتمكن من العثور على الشحنة في قاعدة البيانات السحابية. يرجى التأكد من رقم البوليصة ورقم الهاتف المسجل في الطلب.',
      };
    }

    // Admin-only local preview fallback (strictly scoped & sanitized)
    const localShipments = LocalStore.getShipments();
    const localMatch = localShipments.find((s) => {
      if (
        !isTrackingMatching(s.trackingNumber, trackingNumber) &&
        !isTrackingMatching(s.customerOrderNumber || s.orderNumber || '', trackingNumber)
      ) {
        const subTrackMatch = s.additionalCustomers?.some(
          (c) => isPhoneMatching(c.phone, phone) && isTrackingMatching(c.customerOrderNumber || '', trackingNumber)
        );
        if (!subTrackMatch) return false;
      }
      if (!isPhoneRequired && !cleanPhone) return true;
      if (isPhoneMatching(s.phone, phone)) return true;
      if (s.additionalCustomers && s.additionalCustomers.some((c) => isPhoneMatching(c.phone, phone))) return true;
      return false;
    });

    if (!localMatch) {
      const candidates = localShipments.filter((s) => isTrackingMatching(s.trackingNumber, trackingNumber));
      if (candidates.length > 0 && cleanPhone) {
        return {
          success: false,
          statusCode: 403,
          error: 'رقم الهاتف المدخل غير مطابق لرقم الهاتف المسجل في هذه الشحنة. يرجى التأكد من كتابة الرقم المسجل بدقة أو التواصل مع المتجر.',
        };
      }
      if (serverConnectionFailed && !serverRespondedCleanly && !cloudLookup.reachable) {
        return {
          success: false,
          statusCode: 503,
          error: 'انقطع الاتصال بالخادم مؤقتاً أثناء البحث عن الشحنة. يرجى التحقق من اتصال الإنترنت والمحاولة مرة أخرى.',
        };
      }
      return {
        success: false,
        statusCode: 404,
        error: 'لم نتمكن من العثور على الشحنة برقم التتبع المدخل أو أن رقم الهاتف غير مطابق. يرجى التأكد من البيانات.',
      };
    }

    const matchedCustomerInfo =
      buildMatchedInfoForShipment(localMatch, phone, options?.orderId || trackingNumber, options?.customerId) ||
      (!isPhoneRequired
        ? buildMatchedInfoForShipment(localMatch, localMatch.phone, options?.orderId || trackingNumber, options?.customerId)
        : undefined);

    if (!matchedCustomerInfo) {
      return {
        success: false,
        statusCode: 403,
        error: 'غير مصرح لك بالوصول إلى بيانات هذه الشحنة.',
      };
    }

    const shipmentOrders = ensureConsolidatedOrders(localMatch, settings);
    const matchedOrder =
      shipmentOrders.find(
        (o) =>
          (matchedCustomerInfo.orderId && o.orderId === matchedCustomerInfo.orderId) ||
          o.customerId === matchedCustomerInfo.id
      ) ||
      shipmentOrders.find((o) => isPhoneMatching(o.customerPhone, matchedCustomerInfo.phone)) ||
      shipmentOrders[0];

    // Enforce cross-customer orderId / customerId check offline too
    if (
      options?.orderId &&
      matchedOrder &&
      options.orderId !== matchedOrder.orderId &&
      options.orderId !== matchedOrder.id &&
      options.orderId !== matchedOrder.orderNumber
    ) {
      return {
        success: false,
        statusCode: 403,
        error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
      };
    }

    if (
      options?.customerId &&
      options.customerId !== matchedCustomerInfo.id &&
      options.customerId !== matchedOrder?.customerId
    ) {
      return {
        success: false,
        statusCode: 403,
        error: 'غير مصرح لك بالوصول إلى بيانات عميل آخر.',
      };
    }

    const sanitizedShipment = sanitizeShipmentForCustomer(
      localMatch,
      matchedCustomerInfo,
      matchedOrder
    );

    const events = LocalStore.getEvents(localMatch.id).filter((e) => {
      if (e.isPrivateAdmin) return false;
      if (e.orderId && matchedOrder?.orderId && e.orderId !== matchedOrder.orderId) return false;
      if (e.targetCustomerId && e.targetCustomerId !== matchedCustomerInfo.id) return false;
      if (e.targetCustomerPhone && !isPhoneMatching(e.targetCustomerPhone, matchedCustomerInfo.phone)) return false;
      return true;
    });

    const notifications = filterNotificationsForCustomer(
      LocalStore.getNotifications(localMatch.id),
      {
        shipmentId: localMatch.id,
        customerId: matchedCustomerInfo.id,
        orderId: matchedOrder?.orderId,
        phone: matchedCustomerInfo.phone,
      }
    );

    return {
      success: true,
      statusCode: 200,
      shipment: sanitizedShipment,
      matchedCustomer: matchedCustomerInfo,
      matchedOrder,
      events,
      notifications,
    };
  },

  /**
   * Safe customer lookup: returns ONLY sanitized customer-owned orders matching the verified phone number.
   * Merges Express + Cloud Firestore `/public_phone_tracking` + local sanitized cache cleanly.
   */
  invalidateCustomerShipmentsCache(phone?: string): void {
    clearCustomerShipmentsCache(phone);
  },

  async getShipmentsByPhone(
    phone: string,
    options?: {
      orderId?: string;
      force?: boolean;
      limit?: number;
      offset?: number;
      compact?: boolean;
      ttlMs?: number;
    }
  ): Promise<{
    success: boolean;
    statusCode?: number;
    phone: string;
    shipments: Shipment[];
    stats: {
      total: number;
      current: number;
      delayed: number;
      completed: number;
      pending: number;
    };
    pagination?: CustomerShipmentsPagination;
    fromCache?: boolean;
    error?: string;
  }> {
    const cleanPhone = cleanPhoneNumber(phone);

    if (!cleanPhone || cleanPhone.length < 5) {
      return {
        success: false,
        statusCode: 400,
        phone,
        shipments: [],
        stats: { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 },
        error: 'يرجى إدخال رقم هاتف صحيح للتحقق من شحناتك.',
      };
    }

    const applySliceAndProjection = (
      list: Shipment[],
      stats: { total: number; current: number; delayed: number; completed: number; pending: number }
    ) => {
      let sliced = list;
      let pagination: CustomerShipmentsPagination | undefined;
      if (options?.limit !== undefined && Number.isFinite(options.limit) && options.limit > 0) {
        const limit = Math.min(100, Math.max(1, Math.floor(options.limit)));
        const offset =
          options.offset !== undefined && Number.isFinite(options.offset) && options.offset > 0
            ? Math.floor(options.offset)
            : 0;
        sliced = list.slice(offset, offset + limit);
        const hasMore = offset + sliced.length < list.length;
        pagination = {
          total: list.length,
          limit,
          offset,
          hasMore,
          nextOffset: hasMore ? offset + sliced.length : null,
        };
      }
      const projected =
        options?.compact === true ? sliced.map((s) => projectShipmentForCustomerList(s)) : sliced;
      return { shipments: projected, stats, pagination };
    };

    // B4-B Phase 9B: Serve valid scoped TTL cache on return without extra Firestore/API reads
    if (!options?.force) {
      const cached = getCachedCustomerShipments(cleanPhone, options?.orderId);
      if (cached) {
        const view = applySliceAndProjection(cached.shipments, cached.stats);
        return {
          success: true,
          statusCode: 200,
          phone: cleanPhone,
          shipments: view.shipments,
          stats: view.stats,
          ...(view.pagination ? { pagination: view.pagination } : {}),
          fromCache: true,
        };
      }
    }

    let serverConnectionFailed = false;
    let serverShipments: Shipment[] = [];

    const [serverFetchRes, cloudRes] = await Promise.all([
      (async () => {
        try {
          const res = await fetchWithRetry(
            '/api/track/by-phone',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                phone,
                orderId: options?.orderId,
                compact: options?.compact === true ? true : undefined,
              }),
            },
            10000,
            1
          );
          const data = await res.json().catch(() => null);
          return { res, data };
        } catch {
          serverConnectionFailed = true;
          return null;
        }
      })(),
      FirebaseStore.lookupPublicShipmentsByPhone(phone, options),
    ]);

    if (serverFetchRes) {
      const { res, data } = serverFetchRes;
      if (res.status === 403 && !cloudRes.found) {
        return {
          success: false,
          statusCode: 403,
          phone: cleanPhone,
          shipments: [],
          stats: { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 },
          error: data?.error || 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
        };
      }
      if (res.status >= 500 || res.status === 405 || !res.ok || !data) {
        serverConnectionFailed = true;
      } else if (data?.success && Array.isArray(data.shipments)) {
        if (typeof data.customerToken === 'string' && data.customerToken) {
          storeCustomerScopeToken(data.phone || phone, data.customerToken);
        }
        serverShipments = data.shipments;
      }
    } else {
      serverConnectionFailed = true;
    }

    if (cloudRes.statusCode === 403 && serverShipments.length === 0) {
      return {
        success: false,
        statusCode: 403,
        phone: cleanPhone,
        shipments: [],
        stats: { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 },
        error: cloudRes.error || 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
      };
    }

    const settings = LocalStore.getSettings() || undefined;
    const allShipments = LocalStore.getShipments();

    const localSanitized: Shipment[] = [];
    for (const s of allShipments) {
      const orders = ensureConsolidatedOrders(s, settings);
      const isPrimaryMatch = isPhoneMatching(s.phone, phone);
      const matchingSubs = (s.additionalCustomers || []).filter((c) => isPhoneMatching(c.phone, phone));
      if (!isPrimaryMatch && matchingSubs.length === 0) continue;

      const entries: Array<{ sub: ShipmentCustomer | null; order: ShipmentOrder | null }> = [];
      if (isPrimaryMatch) {
        const primaryOrd =
          orders.find((o) => o.isPrimary) ||
          orders.find((o) => isPhoneMatching(o.customerPhone, s.phone)) ||
          null;
        entries.push({ sub: null, order: primaryOrd });
      }
      for (const sub of matchingSubs) {
        const subOrd =
          orders.find(
            (o) =>
              o.customerId === sub.id ||
              (sub.orderId && o.orderId === sub.orderId) ||
              (sub.customerOrderNumber && o.orderNumber === sub.customerOrderNumber)
          ) ||
          orders.find((o) => !o.isPrimary && isPhoneMatching(o.customerPhone, sub.phone)) ||
          null;
        entries.push({ sub, order: subOrd });
      }

      for (const { sub, order } of entries) {
        if (
          options?.orderId &&
          order &&
          options.orderId !== order.orderId &&
          options.orderId !== order.id &&
          options.orderId !== order.orderNumber
        ) {
          continue;
        }
        const scoped = sanitizeShipmentForCustomer(s, sub, order);
        if (order?.orderId && !scoped.orderId) {
          scoped.orderId = order.orderId;
        }
        localSanitized.push(scoped);
      }
    }

    const mergedById = new Map<string, Shipment>();
    const getMergeKey = (s: Shipment): string =>
      `${s.id}::${s.orderId || s.orders?.[0]?.orderId || s.customerOrderNumber || 'primary'}`;

    const addCandidate = (s: Shipment) => {
      if (!s || !s.id) return;
      const key = getMergeKey(s);
      const prev = mergedById.get(key);
      if (!prev) {
        mergedById.set(key, s);
      } else {
        const prevTs = new Date(prev.updatedAt || prev.createdAt || 0).getTime();
        const nextTs = new Date(s.updatedAt || s.createdAt || 0).getTime();
        if (nextTs >= prevTs) mergedById.set(key, s);
      }
    };

    localSanitized.forEach(addCandidate);
    serverShipments.forEach(addCandidate);
    (cloudRes.shipments || []).forEach(addCandidate);

    const mergedList = deduplicateCustomerShipmentsByTracking(
      Array.from(mergedById.values()),
      phone
    );

    if (options?.orderId && mergedList.length === 0 && (cloudRes.reachable || !serverConnectionFailed)) {
      return {
        success: false,
        statusCode: 403,
        phone: cleanPhone,
        shipments: [],
        stats: { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 },
        error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
      };
    }

    if (serverConnectionFailed && !cloudRes.reachable && mergedList.length === 0) {
      return {
        success: false,
        statusCode: 503,
        phone: cleanPhone,
        shipments: [],
        stats: { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 },
        error: 'انقطع الاتصال بالخادم مؤقتاً أثناء استرجاع الطلبات. يرجى المحاولة مرة أخرى.',
      };
    }

    const stats = {
      total: mergedList.length,
      current: mergedList.filter((s) => s.status === 'current').length,
      delayed: mergedList.filter((s) => s.status === 'delayed').length,
      completed: mergedList.filter((s) => s.status === 'completed').length,
      pending: mergedList.filter((s) => s.status === 'pending').length,
    };

    // Store customer-scoped snapshot in short-lived memory cache (never touches sync queue)
    setCachedCustomerShipments(
      cleanPhone,
      { shipments: mergedList, stats },
      { orderId: options?.orderId, ttlMs: options?.ttlMs }
    );

    const view = applySliceAndProjection(mergedList, stats);
    return {
      success: true,
      statusCode: 200,
      phone: cleanPhone,
      shipments: view.shipments,
      stats: view.stats,
      ...(view.pagination ? { pagination: view.pagination } : {}),
      fromCache: false,
    };
  },

  async getAllShipments(): Promise<Shipment[]> {
    if (!getAdminToken()) {
      return LocalStore.getShipments();
    }
    try {
      await this.ensureServerAdminSession();
      const [cloudResult, serverResult, deletedServerRes, cloudDeleted] = await Promise.allSettled([
        FirebaseStore.getAllShipments(),
        fetch('/api/shipments', { headers: getAdminAuthHeaders() })
          .then((r) => (r.ok ? r.json() : []))
          .catch(() => []),
        fetch('/api/shipments/deleted-ids', { headers: getAdminAuthHeaders() })
          .then((r) => (r.ok ? r.json() : { deletedIds: [] }))
          .catch(() => ({ deletedIds: [] })),
        FirebaseStore.getDeletedShipmentIds(),
      ]);

      const deletedSet = new Set<string>(LocalStore.getDeletedShipmentIds());
      if (deletedServerRes.status === 'fulfilled' && Array.isArray(deletedServerRes.value?.deletedIds)) {
        deletedServerRes.value.deletedIds.forEach((id: string) => deletedSet.add(id));
      }
      if (cloudDeleted.status === 'fulfilled' && Array.isArray(cloudDeleted.value)) {
        cloudDeleted.value.forEach((id: string) => deletedSet.add(id));
      }
      deletedSet.forEach((id) => LocalStore.markShipmentDeleted(id));

      const map = new Map<string, Shipment>();

      const localList = LocalStore.getShipments().filter((s) => s && s.id && !deletedSet.has(s.id));
      for (const loc of localList) {
        map.set(loc.id, loc);
      }

      const unsyncedLocals: Shipment[] = [];

      if (serverResult.status === 'fulfilled' && Array.isArray(serverResult.value)) {
        serverResult.value.forEach((s: Shipment) => {
          if (!s || !s.id || !s.trackingNumber || deletedSet.has(s.id)) return;
          const current = map.get(s.id);
          if (!current) {
            map.set(s.id, s);
          } else {
            const currentTime = new Date(current.updatedAt || current.createdAt || 0).getTime();
            const serverTime = new Date(s.updatedAt || s.createdAt || 0).getTime();
            if (serverTime > currentTime) {
              map.set(s.id, s);
            } else if (currentTime > serverTime) {
              unsyncedLocals.push(current);
            }
          }
        });
      }

      const cloudIdSet = new Set<string>();
      const cloudReadSucceeded = cloudResult.status === 'fulfilled' && Array.isArray(cloudResult.value);
      if (cloudReadSucceeded) {
        cloudResult.value.forEach((s: Shipment) => {
          if (!s || !s.id || !s.trackingNumber || deletedSet.has(s.id)) return;
          cloudIdSet.add(s.id);
          const current = map.get(s.id);
          if (!current) {
            map.set(s.id, s);
          } else {
            const currentTime = new Date(current.updatedAt || current.createdAt || 0).getTime();
            const cloudTime = new Date(s.updatedAt || s.createdAt || 0).getTime();
            if (cloudTime > currentTime) {
              map.set(s.id, s);
            } else if (currentTime > cloudTime) {
              unsyncedLocals.push(current);
            }
          }
        });
      }

      // Automatically detect & upload local shipments missing from Cloud Firestore
      if (hasVerifiedFirebaseAdminAuth() && cloudReadSucceeded) {
        const pendingSet = new Set(readPendingCloudIds());
        for (const s of map.values()) {
          if (!s || !s.id || deletedSet.has(s.id)) continue;
          if (!cloudIdSet.has(s.id) || pendingSet.has(s.id)) {
            unsyncedLocals.push(s);
          }
        }
      }

      if (unsyncedLocals.length > 0) {
        const uniqueToSync = Array.from(new Map(unsyncedLocals.map((item) => [item.id, item])).values());
        if (cloudReadSucceeded) {
          scheduleBackgroundShipmentSync(uniqueToSync);
        }
        uniqueToSync.forEach((item) => {
          fetch(`/api/shipments/${encodeURIComponent(item.id)}`, {
            method: 'PUT',
            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(item),
          }).catch(() => {});
        });
      }

      const merged = Array.from(map.values()).filter((s) => !deletedSet.has(s.id));
      if (merged.length > 0) {
        LocalStore.saveShipments(merged);
        return merged;
      }
    } catch (err) {
      console.warn('Error fetching all shipments from cloud/server:', err);
    }
    return LocalStore.getShipments();
  },

  async getShipmentById(id: string): Promise<Shipment | null> {
    const shipments = LocalStore.getShipments();
    const found = shipments.find((s) => s.id === id);
    if (found) {
      const settings = LocalStore.getSettings() || undefined;
      const isAutoEnabled = settings?.enableAutoTransition ?? true;
      const mode = found.controlMode || settings?.defaultControlMode || 'automatic';
      if (found.status !== 'completed' && found.status !== 'paused' && mode === 'automatic' && isAutoEnabled) {
        const result = evaluateShipmentStatus(found, settings);
        if (result.hasChanged) {
          LocalStore.saveShipment(result.updatedShipment);
          if (result.events?.length) result.events.forEach((e) => LocalStore.saveEvent(e));
          else if (result.newEvent) LocalStore.saveEvent(result.newEvent);
          const pendingNotifs = result.notifications?.length
            ? result.notifications
            : result.newNotification
            ? [result.newNotification]
            : [];
          FirebaseStore.saveShipmentWithStatus(result.updatedShipment, {
            expectedVersion: readDocumentVersion(found),
          })
            .then((cr) => {
              if (shouldDispatchCustomerNotifications(cr)) {
                pendingNotifs.forEach((n) => LocalStore.saveNotification(n));
              }
            })
            .catch((err) => {
              recordMutationFailure('getShipmentById.autoEvalSave', err, { targetId: found.id });
            });
          return result.updatedShipment;
        }
      }
      return found;
    }

    if (getAdminToken()) {
      try {
        const res = await fetch(`/api/shipments/${encodeURIComponent(id)}`, {
          headers: getAdminAuthHeaders(),
        });
        if (res.ok) {
          const serverShipment = await res.json();
          if (serverShipment && serverShipment.id) {
            return serverShipment;
          }
        }
      } catch {
        // Ignore
      }
    }
    return null;
  },

  async refreshShipmentData(id: string): Promise<Shipment | null> {
    const shipments = LocalStore.getShipments();
    const localCandidate = shipments.find((s) => s.id === id) || null;
    let freshest: Shipment | null = localCandidate;

    // Fetch live server & Firestore versions concurrently (admin-gated for full shipment endpoint)
    if (getAdminToken()) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        const [serverRes, cloudShip] = await Promise.allSettled([
          fetch(`/api/shipments/${encodeURIComponent(id)}`, {
            signal: controller.signal,
            headers: getAdminAuthHeaders(),
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          // B4-B: Direct single-document read (1 Firestore read instead of full collection scan)
          Promise.race([
            FirebaseStore.getShipmentById(id).catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
          ]),
        ]);
        clearTimeout(timer);

        const candidates: Shipment[] = [];
        if (localCandidate) candidates.push(localCandidate);
        if (serverRes.status === 'fulfilled' && serverRes.value?.id) candidates.push(serverRes.value);
        if (cloudShip.status === 'fulfilled' && cloudShip.value?.id) candidates.push(cloudShip.value);

        for (const cand of candidates) {
          if (!freshest) {
            freshest = cand;
          } else {
            const bestTs = new Date(freshest.updatedAt || freshest.createdAt || 0).getTime();
            const candTs = new Date(cand.updatedAt || cand.createdAt || 0).getTime();
            if (candTs > bestTs) {
              freshest = cand;
            }
          }
        }
      } catch {
        // Fallback to localCandidate if offline
      }
    }

    if (!freshest) return null;

    const settings = LocalStore.getSettings() || undefined;
    const isAutoEnabled = settings?.enableAutoTransition ?? true;
    const mode = freshest.controlMode || settings?.defaultControlMode || 'automatic';

    let finalShipment = freshest;
    if (freshest.status !== 'completed' && freshest.status !== 'paused' && mode === 'automatic' && isAutoEnabled) {
      const result = evaluateShipmentStatus(freshest, settings);
      if (result.hasChanged) {
        finalShipment = result.updatedShipment;
        if (result.events?.length) result.events.forEach((e) => LocalStore.saveEvent(e));
        else if (result.newEvent) LocalStore.saveEvent(result.newEvent);
        const pendingNotifs = result.notifications?.length
          ? result.notifications
          : result.newNotification
          ? [result.newNotification]
          : [];
        FirebaseStore.saveShipmentWithStatus(finalShipment, {
          expectedVersion: readDocumentVersion(freshest),
        })
          .then((cr) => {
            if (shouldDispatchCustomerNotifications(cr)) {
              pendingNotifs.forEach((n) => LocalStore.saveNotification(n));
            }
          })
          .catch((err) => {
            recordMutationFailure('refreshShipmentData.autoEvalSave', err, { targetId: id });
          });
        if (getAdminToken()) {
          fetch(`/api/shipments/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(finalShipment),
          }).catch((err) => {
            recordMutationFailure('refreshShipmentData.serverBackup', err, { targetId: id });
          });
        }
      }
    }

    LocalStore.saveShipment(finalShipment);
    return finalShipment;
  },

  async getShipmentByTracking(trackingNumber: string): Promise<Shipment | null> {
    const clean = cleanTrackingNumber(trackingNumber);
    const shipments = LocalStore.getShipments();
    const ship = shipments.find((s) => cleanTrackingNumber(s.trackingNumber) === clean) || null;
    if (!ship) return null;

    const settings = LocalStore.getSettings() || undefined;
    const isAutoEnabled = settings?.enableAutoTransition ?? true;
    const mode = ship.controlMode || settings?.defaultControlMode || 'automatic';

    if (ship.status !== 'completed' && ship.status !== 'paused' && mode === 'automatic' && isAutoEnabled) {
      const result = evaluateShipmentStatus(ship, settings);
      if (result.hasChanged) {
        LocalStore.saveShipment(result.updatedShipment);
        if (result.events?.length) result.events.forEach((e) => LocalStore.saveEvent(e));
        else if (result.newEvent) LocalStore.saveEvent(result.newEvent);
        const pendingNotifs = result.notifications?.length
          ? result.notifications
          : result.newNotification
          ? [result.newNotification]
          : [];
        FirebaseStore.saveShipmentWithStatus(result.updatedShipment, {
          expectedVersion: readDocumentVersion(ship),
        })
          .then((cr) => {
            if (shouldDispatchCustomerNotifications(cr)) {
              pendingNotifs.forEach((n) => LocalStore.saveNotification(n));
            }
          })
          .catch((err) => {
            recordMutationFailure('getShipmentByTracking.autoEvalSave', err, { targetId: ship.id });
          });
        return result.updatedShipment;
      }
    }
    return ship;
  },

  async createShipment(
    data: Omit<Shipment, 'id' | 'createdAt' | 'updatedAt' | 'stages'> & {
      customStages?: boolean;
    }
  ): Promise<Shipment> {
    const shipments = LocalStore.getShipments();
    const now = new Date().toISOString();
    const id = `ship-${Date.now()}`;

    const stages = generateDefaultStagesForShipment(
      data.origin,
      data.destination,
      data.currentStageNumber || 1,
      now
    );

    const currentStageObj = stages.find((s) => s.stageNumber === data.currentStageNumber) || stages[0];

    const cleanTracking = cleanTrackingNumber(data.trackingNumber) || data.trackingNumber.trim();
    const cleanPhone = normalizeNumeralsAndText(data.phone).trim();

    const masterStageNum = currentStageObj.stageNumber;
    const isMasterCompleted = (data.status || 'current') === 'completed';
    const sanitizedAdditionalCustomers: ShipmentCustomer[] = (data.additionalCustomers || []).map((c, idx) => {
      const custId = c.id || `cust-sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`;
      const custStageNum = c.currentStageNumber ? Math.max(1, Math.min(8, Number(c.currentStageNumber))) : masterStageNum;
      const custStatus: ShipmentStatus = c.isDelivered ? 'completed' : (c.status || 'current');
      const isCustDelivered = Boolean(c.isDelivered || custStatus === 'completed' || (custStageNum === 8 && c.status !== 'paused' && c.status !== 'delayed' && c.status !== 'current'));
      const effStageNum = isCustDelivered ? 8 : custStageNum;
      const stageConfig = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === effStageNum) || DEFAULT_STAGE_CONFIG[0];
      const differs = effStageNum !== masterStageNum || (c.isStageCustomized ?? false) || (c.excludeFromAutoSync ?? false);
      const custTotal = c.totalAmount !== undefined && (c.totalAmount as unknown) !== '' ? Number(c.totalAmount) : undefined;
      const custPaid = c.paidAmount !== undefined && (c.paidAmount as unknown) !== '' ? Number(c.paidAmount) : undefined;
      const custRem =
        c.remainingAmount !== undefined && (c.remainingAmount as unknown) !== ''
          ? Number(c.remainingAmount)
          : custTotal !== undefined
          ? Math.max(0, custTotal - (custPaid || 0))
          : undefined;
      return {
        ...c,
        id: custId,
        orderId: c.orderId || `ord-${id}-${custId}`,
        name: (c.name || '').trim() || (c.customerOrderNumber?.trim() ? `عميل #${c.customerOrderNumber.trim()}` : `عميل مشترك #${idx + 2}`),
        phone: normalizeNumeralsAndText(c.phone || '').trim() || `77${Math.floor(1000000 + Math.random() * 9000000)}`,
        customerOrderNumber: c.customerOrderNumber?.trim() || undefined,
        orderLocation: c.orderLocation?.trim() || undefined,
        deliveryAddress: c.deliveryAddress?.trim() || c.orderLocation?.trim() || undefined,
        shipmentSource: c.shipmentSource?.trim() || c.orderWebsite?.trim() || undefined,
        orderWebsite: c.orderWebsite?.trim() || c.shipmentSource?.trim() || undefined,
        orderDate: c.orderDate?.trim() || undefined,
        packageDetails: c.packageDetails?.trim() || '',
        itemsCount: c.itemsCount !== undefined && (c.itemsCount as unknown) !== '' ? Number(c.itemsCount) : undefined,
        totalAmount: custTotal,
        originalOrderPrice: c.originalOrderPrice !== undefined && (c.originalOrderPrice as unknown) !== '' ? Number(c.originalOrderPrice) : custTotal,
        commissionAmount: c.commissionAmount !== undefined && (c.commissionAmount as unknown) !== '' ? Number(c.commissionAmount) : undefined,
        shippingCostAmount: c.shippingCostAmount !== undefined && (c.shippingCostAmount as unknown) !== '' ? Number(c.shippingCostAmount) : undefined,
        paidAmount: custPaid,
        remainingAmount: custRem,
        currentStageNumber: effStageNum,
        currentStage: isCustDelivered ? 'تم التسليم بنجاح' : (c.currentStage || stageConfig.stageName),
        status: isCustDelivered ? 'completed' : custStatus,
        stages: buildCustomerStagesFromStageNumber(
          stages,
          effStageNum,
          isCustDelivered ? 'completed' : custStatus,
          c.stages,
          now,
          data.origin,
          c.orderLocation || data.destination,
          isCustDelivered
        ),
        notes: c.notes?.trim() || '',
        isDelivered: isCustDelivered,
        ...(isCustDelivered ? { deliveryDate: c.deliveryDate || now } : {}),
        isStageCustomized: differs,
        excludeFromAutoSync: differs,
        ...(differs
          ? {
              excludeReason:
                c.excludeReason ||
                (isCustDelivered
                  ? 'تم التسليم عند الإنشاء'
                  : `مرحلة مخصصة عند الإضافة (#${effStageNum})`),
            }
          : {}),
        updatedAt: now,
      };
    });

    const newShipment: Shipment = {
      id,
      trackingNumber: cleanTracking,
      orderId: data.orderId || `ord-${id}-primary`,
      customerId: data.customerId || `cust-${Date.now()}`,
      customerName: data.customerName.trim(),
      phone: cleanPhone,
      piecesCount: data.piecesCount !== undefined && (data.piecesCount as unknown) !== '' ? Number(data.piecesCount) : undefined,
      additionalCustomers: sanitizedAdditionalCustomers,
      origin: data.origin.trim(),
      destination: data.destination.trim(),
      currentStage: isMasterCompleted ? 'تم التسليم بنجاح' : currentStageObj.stageName,
      currentStageNumber: masterStageNum,
      status: data.status || 'current',
      ...(isMasterCompleted ? { deliveredAt: now, deliveryDate: now } : {}),
      currentLocation: currentStageObj.location,
      createdAt: now,
      updatedAt: now,
      estimatedDelivery: data.estimatedDelivery || stages[stages.length - 1].estimatedAt || now,
      controlMode: data.controlMode || 'automatic',
      notes: data.notes || '',
      stages,
      orderNumber: data.orderNumber || data.customerOrderNumber || '',
      customerOrderNumber: data.customerOrderNumber || data.orderNumber || '',
      orderDate: data.orderDate || '',
      orderWebsite: data.orderWebsite || '',
      originalOrderPrice: data.originalOrderPrice !== undefined && (data.originalOrderPrice as unknown) !== '' ? Number(data.originalOrderPrice) : undefined,
      commissionAmount: data.commissionAmount !== undefined && (data.commissionAmount as unknown) !== '' ? Number(data.commissionAmount) : undefined,
      shippingCostAmount: data.shippingCostAmount !== undefined && (data.shippingCostAmount as unknown) !== '' ? Number(data.shippingCostAmount) : undefined,
      customsAmount: data.customsAmount !== undefined && (data.customsAmount as unknown) !== '' ? Number(data.customsAmount) : undefined,
      discountAmount: data.discountAmount !== undefined && (data.discountAmount as unknown) !== '' ? Number(data.discountAmount) : undefined,
      totalAmount: data.totalAmount !== undefined && (data.totalAmount as unknown) !== '' ? Number(data.totalAmount) : undefined,
      paidAmount: data.paidAmount !== undefined && (data.paidAmount as unknown) !== '' ? Number(data.paidAmount) : undefined,
      remainingAmount: data.remainingAmount !== undefined && (data.remainingAmount as unknown) !== '' ? Number(data.remainingAmount) : undefined,
      version: 1,
      syncVersion: 1,
    };

    const initialOrders = ensureConsolidatedOrders(newShipment, LocalStore.getSettings() || undefined);
    newShipment.orders = initialOrders;
    newShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      newShipment.currentStageNumber,
      initialOrders,
      newShipment.status
    );

    shipments.unshift(newShipment);
    LocalStore.saveShipments(shipments);

    // Save Primary Customer to all stores (Local, Firebase, Server)
    this.saveCustomer({
      id: newShipment.customerId,
      name: newShipment.customerName,
      phone: newShipment.phone,
      address: newShipment.orderLocation || newShipment.destination,
      ...(newShipment.orderLocation ? { orderLocation: newShipment.orderLocation } : {}),
      ...(newShipment.orderWebsite ? { shipmentSource: newShipment.orderWebsite } : {}),
      ...(newShipment.notes ? { notes: newShipment.notes } : {}),
      createdAt: now,
      lastShipment: newShipment.trackingNumber,
    }).catch((err) => {
      recordMutationFailure('createShipment.savePrimaryCustomer', err, {
        targetId: newShipment.customerId,
      });
    });

    // Save Additional Customers to all stores with their own location, source & notes
    sanitizedAdditionalCustomers.forEach((ac) => {
      this.saveCustomer({
        id: ac.id,
        name: ac.name,
        phone: ac.phone,
        address: ac.orderLocation || ac.deliveryAddress || newShipment.destination,
        ...(ac.orderLocation || ac.deliveryAddress ? { orderLocation: ac.orderLocation || ac.deliveryAddress } : {}),
        ...(ac.shipmentSource || ac.orderWebsite ? { shipmentSource: ac.shipmentSource || ac.orderWebsite } : {}),
        ...(ac.notes ? { notes: ac.notes } : {}),
        createdAt: now,
        lastShipment: newShipment.trackingNumber,
      }).catch((err) => {
        recordMutationFailure('createShipment.saveAdditionalCustomer', err, { targetId: ac.id });
      });
    });

    // Save Creation Event
    LocalStore.saveEvent({
      id: `evt-${Date.now()}`,
      shipmentId: id,
      type: 'creation',
      title: 'تم إنشاء الشحنة',
      description: `تم إدراج الشحنة ${newShipment.trackingNumber} من ${newShipment.origin} إلى ${newShipment.destination}`,
      stage: currentStageObj.stageName,
      createdAt: now,
      createdBy: 'مدير النظام',
    });

    // Prepare creation notification (dispatched ONLY after confirmed Firestore save)
    const creationNotif: ShipmentNotification = {
      id: `notif-${Date.now()}`,
      shipmentId: id,
      trackingNumber: newShipment.trackingNumber,
      title: '📦 تم تسجيل شحنتك بنجاح',
      message: `تم تسجيل شحنتك رقم ${newShipment.trackingNumber} وبدء مرحلة ${currentStageObj.stageName}.`,
      type: 'stage_change',
      createdAt: now,
      isRead: false,
      notificationKey: `ship-${id}-creation`,
    };

    const createOpId = newShipment.lastSyncOpId || generateOperationId('create');
    const adminAuth = LocalStore.getAdminAuth();
    const actorId = resolveActorId(adminAuth?.id, adminAuth?.name || 'admin');

    setShipmentSyncRecord(id, 'uploading', {
      syncVersion: 0,
      lastSyncOpId: createOpId,
      actorId,
      operationStatus: 'saving',
      verifiedReadBack: false,
      publicLookupVerified: false,
      error: null,
    });
    if (getAdminToken()) {
      await this.ensureServerAdminSession().catch((err) => {
        recordMutationFailure('createShipment.ensureServerAdminSession', err, { targetId: id });
        return null;
      });
    }
    const [postRes, cloudRes] = await Promise.allSettled([
      fetch('/api/shipments', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          ...newShipment,
          operationId: createOpId,
          lastSyncOpId: createOpId,
          actorId,
        }),
      }),
      FirebaseStore.saveShipmentWithStatus(newShipment, {
        allShipments: shipments,
        events: LocalStore.getEvents(id),
        notifications: LocalStore.getNotifications(),
        settings: LocalStore.getSettings(),
        expectedVersion: 0,
        operationId: createOpId,
        actorId,
      }),
    ]);

    if (postRes.status === 'rejected') {
      recordMutationFailure('createShipment.serverBackup', postRes.reason, { targetId: id });
    }

    let serverCreatedVersion: { version?: number; syncVersion?: number } | null = null;
    if (postRes.status === 'fulfilled' && postRes.value.ok) {
      const serverBody = await postRes.value.json().catch(() => null);
      if (serverBody && typeof serverBody.version === 'number') {
        serverCreatedVersion = {
          version: serverBody.version,
          syncVersion: serverBody.syncVersion ?? serverBody.version,
        };
      }
    }

    let createdFinal: Shipment = { ...newShipment };

    if (cloudRes.status === 'fulfilled') {
      const cr = cloudRes.value;
      createdFinal = {
        ...createdFinal,
        version:
          cr.state === 'local_only' && serverCreatedVersion?.version
            ? serverCreatedVersion.version
            : typeof cr.version === 'number'
            ? cr.version
            : createdFinal.version,
        syncVersion:
          cr.state === 'local_only' && serverCreatedVersion?.syncVersion
            ? serverCreatedVersion.syncVersion
            : typeof cr.syncVersion === 'number'
            ? cr.syncVersion
            : createdFinal.syncVersion,
        operationId: cr.operationId,
        lastSyncOpId: cr.operationId,
        actorId: cr.actorId,
        cloudSyncState: cr.state,
        operationStatus: cr.operationStatus,
        lastSyncError: cr.error || null,
      };
      if (shouldDispatchCustomerNotifications(cr)) {
        clearPendingCloudShipment(id);
        lastCloudSyncErrorMessage = null;
        setShipmentSyncRecord(id, cr.state, {
          syncVersion: cr.syncVersion,
          lastSyncOpId: cr.operationId,
          actorId: cr.actorId,
          operationStatus: 'saved',
          verifiedReadBack: cr.verifiedReadBack,
          publicLookupVerified: cr.publicLookupVerified,
          error: null,
        });
        if (!newShipment.silentNotifications && LocalStore.getSettings().notificationsEnabled !== false) {
          LocalStore.saveNotification({
            ...creationNotif,
            deliveryStatus: 'sent',
            sentAt: new Date().toISOString(),
          });
        }
      } else {
        markPendingCloudShipment(id);
        const errMsg = cr.error || 'تعذر تأكيد النشر السحابي للشحنة في Firestore.';
        lastCloudSyncErrorMessage = errMsg;
        setShipmentSyncRecord(id, cr.state, {
          syncVersion: cr.syncVersion,
          lastSyncOpId: cr.operationId,
          actorId: cr.actorId,
          operationStatus: cr.operationStatus,
          verifiedReadBack: cr.verifiedReadBack,
          publicLookupVerified: cr.publicLookupVerified,
          conflictServerVersion: cr.conflictServerVersion,
          conflictServerUpdatedAt: cr.conflictServerUpdatedAt,
          conflictServerActorId: cr.conflictServerActorId,
          error: errMsg,
        });
      }
    } else {
      markPendingCloudShipment(id);
      const errMsg = formatCloudError(cloudRes.reason);
      lastCloudSyncErrorMessage = errMsg;
      recordMutationFailure('createShipment.firestoreWrite', cloudRes.reason, { targetId: id });
      createdFinal = {
        ...createdFinal,
        cloudSyncState: 'failed',
        operationStatus: 'failed',
        lastSyncError: errMsg,
      };
      setShipmentSyncRecord(id, 'failed', {
        syncVersion: 0,
        lastSyncOpId: createOpId,
        actorId,
        operationStatus: 'failed',
        verifiedReadBack: false,
        publicLookupVerified: false,
        error: errMsg,
      });
    }

    const freshShipments = LocalStore.getShipments();
    const fIdx = freshShipments.findIndex((s) => s.id === id);
    if (fIdx >= 0) {
      freshShipments[fIdx] = createdFinal;
      LocalStore.saveShipments(freshShipments);
    }

    return createdFinal;
  },

  async updateShipment(id: string, updates: Partial<Shipment>): Promise<Shipment> {
    let resolved = await resolveShipmentById(id);
    if (!resolved && updates.trackingNumber && updates.customerName) {
      const nowFallback = new Date().toISOString();
      const baseShip: Shipment = {
        id,
        trackingNumber: cleanTrackingNumber(updates.trackingNumber) || updates.trackingNumber.trim(),
        customerId: updates.customerId || `cust-${Date.now()}`,
        customerName: updates.customerName.trim(),
        phone: normalizeNumeralsAndText(updates.phone || '').trim(),
        origin: updates.origin || 'الصين',
        destination: updates.destination || 'صنعاء، اليمن',
        currentStageNumber: updates.currentStageNumber || 1,
        currentStage: updates.currentStage || DEFAULT_STAGE_CONFIG[0].stageName,
        status: updates.status || 'current',
        currentLocation: updates.currentLocation || updates.origin || 'الصين',
        createdAt: updates.createdAt || nowFallback,
        updatedAt: nowFallback,
        estimatedDelivery: updates.estimatedDelivery || nowFallback,
        controlMode: updates.controlMode || 'automatic',
        stages:
          updates.stages ||
          generateDefaultStagesForShipment(
            updates.origin || 'الصين',
            updates.destination || 'صنعاء، اليمن',
            updates.currentStageNumber || 1,
            nowFallback
          ),
      };
      LocalStore.saveShipment(baseShip);
      resolved = await resolveShipmentById(id);
    }
    if (!resolved) throw new Error('الشحنة غير موجودة');

    const { shipments, idx, shipment: original } = resolved;
    const now = new Date().toISOString();

    const sanitizedUpdates = { ...updates };
    if (sanitizedUpdates.phone) {
      sanitizedUpdates.phone = normalizeNumeralsAndText(sanitizedUpdates.phone).trim();
    }
    if (sanitizedUpdates.trackingNumber) {
      sanitizedUpdates.trackingNumber =
        cleanTrackingNumber(sanitizedUpdates.trackingNumber) || sanitizedUpdates.trackingNumber.trim();
    }
    if (sanitizedUpdates.additionalCustomers) {
      const existingSubMap = new Map<string, ShipmentCustomer>();
      (original.additionalCustomers || []).forEach((ec) => {
        if (ec.id) existingSubMap.set(ec.id, ec);
      });

      sanitizedUpdates.additionalCustomers = sanitizedUpdates.additionalCustomers.map((c, idx) => {
        const prevSub = c.id ? existingSubMap.get(c.id) : undefined;
        const rawCustStageNum = c.currentStageNumber ? Number(c.currentStageNumber) : (prevSub?.currentStageNumber || 1);
        const fallbackStatus: ShipmentStatus =
          prevSub?.status && (c.isDelivered !== false || prevSub.status !== 'completed')
            ? prevSub.status
            : 'current';
        const custStatus: ShipmentStatus =
          c.isDelivered === true
            ? 'completed'
            : c.isDelivered === false && c.status === 'completed'
            ? 'current'
            : c.status || fallbackStatus;
        const isCustDelivered = Boolean(
          c.isDelivered !== undefined
            ? c.isDelivered
            : (custStatus === 'completed' || (rawCustStageNum >= 8 && custStatus !== 'paused' && custStatus !== 'delayed' && custStatus !== 'current'))
        );
        const custStageNum = isCustDelivered ? 8 : Math.max(1, Math.min(8, rawCustStageNum));
        const stageConfig = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === custStageNum) || DEFAULT_STAGE_CONFIG[0];
        const trimmedName = c.currentStage?.trim();
        const pointsElsewhere = Boolean(
          trimmedName && DEFAULT_STAGE_CONFIG.some((cfg) => cfg.stageName === trimmedName && cfg.stageNumber !== custStageNum)
        );
        const safeStageName = isCustDelivered
          ? 'تم التسليم بنجاح'
          : !pointsElsewhere && trimmedName && trimmedName !== 'تم التسليم بنجاح'
          ? trimmedName
          : stageConfig.stageName;

        const nextSubId = c.id || prevSub?.id || `cust-sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`;
        const calcSubTotal = c.totalAmount !== undefined && (c.totalAmount as unknown) !== '' ? Number(c.totalAmount) : undefined;
        const calcSubPaid = c.paidAmount !== undefined && (c.paidAmount as unknown) !== '' ? Number(c.paidAmount) : undefined;
        const calcSubRemaining =
          c.remainingAmount !== undefined && (c.remainingAmount as unknown) !== ''
            ? Number(c.remainingAmount)
            : calcSubTotal !== undefined
            ? Math.max(0, calcSubTotal - (calcSubPaid || 0))
            : undefined;
        const mergedCustomer: ShipmentCustomer = {
          ...(prevSub || {}),
          ...c,
          id: nextSubId,
          orderId: c.orderId || prevSub?.orderId || `ord-${id}-${nextSubId}`,
          name: (c.name || '').trim() || prevSub?.name || (c.customerOrderNumber?.trim() ? `عميل #${c.customerOrderNumber.trim()}` : `عميل مشترك #${idx + 2}`),
          phone: normalizeNumeralsAndText(c.phone || '').trim() || prevSub?.phone || `77${Math.floor(1000000 + Math.random() * 9000000)}`,
          customerOrderNumber: c.customerOrderNumber?.trim() || undefined,
          orderLocation: c.orderLocation?.trim() || undefined,
          deliveryAddress: c.deliveryAddress?.trim() || c.orderLocation?.trim() || undefined,
          shipmentSource: c.shipmentSource?.trim() || c.orderWebsite?.trim() || undefined,
          orderWebsite: c.orderWebsite?.trim() || c.shipmentSource?.trim() || undefined,
          orderDate: c.orderDate?.trim() || undefined,
          packageDetails: c.packageDetails?.trim() || '',
          itemsCount: c.itemsCount !== undefined && (c.itemsCount as unknown) !== '' ? Number(c.itemsCount) : undefined,
          totalAmount: calcSubTotal,
          originalOrderPrice: c.originalOrderPrice !== undefined && (c.originalOrderPrice as unknown) !== '' ? Number(c.originalOrderPrice) : undefined,
          commissionAmount: c.commissionAmount !== undefined && (c.commissionAmount as unknown) !== '' ? Number(c.commissionAmount) : prevSub?.commissionAmount,
          shippingCostAmount: c.shippingCostAmount !== undefined && (c.shippingCostAmount as unknown) !== '' ? Number(c.shippingCostAmount) : prevSub?.shippingCostAmount,
          paidAmount: calcSubPaid,
          remainingAmount: calcSubRemaining,
          currentStageNumber: custStageNum,
          currentStage: safeStageName,
          status: isCustDelivered ? 'completed' : custStatus,
          stages: buildCustomerStagesFromStageNumber(
            sanitizedUpdates.stages || original.stages,
            custStageNum,
            isCustDelivered ? 'completed' : custStatus,
            c.stages || prevSub?.stages,
            now,
            sanitizedUpdates.origin || original.origin,
            c.orderLocation || c.deliveryAddress || sanitizedUpdates.destination || original.destination,
            isCustDelivered
          ),
          notes: c.notes?.trim() || '',
          isDelivered: isCustDelivered,
          isStageCustomized: c.isStageCustomized ?? prevSub?.isStageCustomized,
          excludeFromAutoSync: c.excludeFromAutoSync ?? prevSub?.excludeFromAutoSync,
          excludeReason: c.excludeReason ?? (c.isStageCustomized === false && c.excludeFromAutoSync === false ? undefined : prevSub?.excludeReason),
          updatedAt: now,
        };
        if (isCustDelivered) {
          mergedCustomer.deliveryDate = c.deliveryDate || prevSub?.deliveryDate || now;
        } else {
          delete mergedCustomer.deliveryDate;
        }
        if (
          c.isStageCustomized === false &&
          c.excludeFromAutoSync === false &&
          c.isExceptionalOverride !== true
        ) {
          delete mergedCustomer.excludeReason;
          delete mergedCustomer.exceptionalOverrideAt;
          delete mergedCustomer.exceptionalOverrideBy;
          delete mergedCustomer.exceptionalNote;
          mergedCustomer.isExceptionalOverride = false;
        }
        return mergedCustomer;
      });

      // Sync additional customers to customer list across all stores without wiping their rich details
      sanitizedUpdates.additionalCustomers.forEach((ac) => {
        const custAddress = ac.orderLocation || ac.deliveryAddress || sanitizedUpdates.destination || original.destination;
        this.saveCustomer({
          id: ac.id,
          name: ac.name,
          phone: ac.phone,
          ...(custAddress ? { address: custAddress } : {}),
          ...(ac.orderLocation || ac.deliveryAddress ? { orderLocation: ac.orderLocation || ac.deliveryAddress } : {}),
          ...(ac.shipmentSource || ac.orderWebsite ? { shipmentSource: ac.shipmentSource || ac.orderWebsite } : {}),
          ...(ac.notes ? { notes: ac.notes } : {}),
          createdAt: now,
          lastShipment: sanitizedUpdates.trackingNumber || original.trackingNumber,
        }).catch(() => {});
      });
    }

    if (sanitizedUpdates.status === 'paused' && sanitizedUpdates.controlMode === undefined) {
      sanitizedUpdates.controlMode = 'paused';
    } else if (
      original.status === 'paused' &&
      sanitizedUpdates.status === 'current' &&
      sanitizedUpdates.controlMode === undefined
    ) {
      sanitizedUpdates.controlMode = 'automatic';
    }

    const updated: Shipment = {
      ...original,
      ...sanitizedUpdates,
      updatedAt: now,
    };

    if ((sanitizedUpdates as any).primaryOrderOverride === null) {
      delete updated.primaryOrderOverride;
    }

    if (updated.status === 'completed' && sanitizedUpdates.status === 'completed') {
      updated.currentStageNumber = 8;
      updated.currentStage = 'تم التسليم بنجاح';
      updated.deliveredAt = updated.deliveredAt || now;
      updated.deliveryDate = updated.deliveryDate || now;
      updated.currentLocation =
        updated.orderLocation || updated.destination || updated.currentLocation;
      if (!sanitizedUpdates.stages) {
        updated.stages = buildCustomerStagesFromStageNumber(
          updated.stages,
          8,
          'completed',
          updated.stages,
          now,
          updated.origin,
          updated.orderLocation || updated.destination,
          true
        );
      }
      if (!sanitizedUpdates.additionalCustomers && Array.isArray(updated.additionalCustomers) && updated.additionalCustomers.length > 0) {
        updated.additionalCustomers = updated.additionalCustomers.map((ac) =>
          !shouldSmartExcludeCustomer(ac).exclude
            ? {
                ...ac,
                currentStageNumber: 8,
                currentStage: 'تم التسليم بنجاح',
                status: 'completed' as ShipmentStatus,
                isDelivered: true,
                deliveryDate: ac.deliveryDate || now,
                stages: buildCustomerStagesFromStageNumber(
                  updated.stages,
                  8,
                  'completed',
                  ac.stages,
                  now,
                  updated.origin,
                  ac.orderLocation || ac.deliveryAddress || updated.destination,
                  true
                ),
                updatedAt: now,
              }
            : ac
        );
      }
    } else if (updated.status !== 'completed') {
      delete updated.deliveredAt;
      delete updated.deliveryDate;
      const effStageNum = Math.max(1, Math.min(8, Number(updated.currentStageNumber || 1)));
      const masterCfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === effStageNum) || DEFAULT_STAGE_CONFIG[0];
      const masterStageTrimmed = updated.currentStage?.trim();
      const masterPointsElsewhere = Boolean(
        masterStageTrimmed &&
          DEFAULT_STAGE_CONFIG.some((cfg) => cfg.stageName === masterStageTrimmed && cfg.stageNumber !== effStageNum)
      );
      if (!masterStageTrimmed || masterStageTrimmed === 'تم التسليم بنجاح' || masterPointsElsewhere) {
        updated.currentStage = masterCfg.stageName;
      }
    }

    // Prepare location notification (dispatched ONLY after confirmed Firestore save)
    const pendingNotifications: ShipmentNotification[] = [];
    if (
      updates.currentLocation &&
      updates.currentLocation !== original.currentLocation &&
      updates.silentNotifications === undefined
    ) {
      LocalStore.saveEvent({
        id: `evt-loc-${Date.now()}`,
        shipmentId: id,
        type: 'status_update',
        title: 'تحديث موقع الشحنة على الخريطة',
        description: `تم تحديث موقع الشحنة الحالي إلى: ${updates.currentLocation}`,
        stage: updated.currentStage,
        createdAt: now,
        createdBy: 'مدير العمليات اللوجستية',
      });

      if (!updated.silentNotifications && LocalStore.getSettings().notificationsEnabled !== false) {
        pendingNotifications.push({
          id: `notif-loc-${Date.now()}`,
          shipmentId: id,
          trackingNumber: updated.trackingNumber,
          title: '📍 تحديث موقع الشحنة',
          message: `وصلت شحنتك (${updated.trackingNumber}) الآن إلى: ${updates.currentLocation}.`,
          type: 'stage_change',
          createdAt: now,
          isRead: false,
          notificationKey: `ship-${id}-loc-${Date.now()}`,
        });
      }
    }

    const recomputedOrders = ensureConsolidatedOrders(updated, LocalStore.getSettings() || undefined);
    updated.orders = recomputedOrders;
    updated.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      updated.currentStageNumber,
      recomputedOrders,
      updated.status
    );

    if (idx >= 0 && idx < shipments.length) {
      shipments[idx] = updated;
      LocalStore.saveShipments(shipments);
    } else {
      LocalStore.saveShipment(updated);
    }

    const hasAnyDeliveredOrder =
      updated.status === 'completed' ||
      updated.primaryOrderOverride?.isDelivered === true ||
      updated.primaryOrderOverride?.status === 'completed' ||
      Boolean(
        updated.additionalCustomers?.some(
          (ac) => ac.isDelivered === true || ac.status === 'completed'
        )
      );

    return syncShipmentWithServerAndCloud(updated, {
      pendingNotifications,
      onConfirmed: hasAnyDeliveredOrder
        ? async () => {
            await this.awardDeliveryPointsIfEligible(updated).catch((err) => {
              recordMutationFailure('updateShipment.awardDeliveryPoints', err, { targetId: id });
            });
          }
        : undefined,
    });
  },

  async expediteShipment(
    shipmentId: string,
    reason?: string,
    requestedByPhone?: string
  ): Promise<{ success: boolean; shipment?: Shipment; error?: string }> {
    try {
      const res = await fetch(`/api/shipments/${encodeURIComponent(shipmentId)}/expedite`, {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          reason,
          phone: requestedByPhone,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        return {
          success: false,
          error: data?.error || 'غير مصرح لك بتقديم طلب استعجال لشحنة لا ترتبط برقم هاتفك.',
        };
      }
      if (res.ok && data?.success && data.shipment) {
        if (!getAdminToken()) {
          LocalStore.saveShipment(data.shipment);
        }
        return { success: true, shipment: data.shipment };
      }
    } catch {
      // Fallback offline handling cleanly
    }

    const shipments = LocalStore.getShipments();
    const idx = shipments.findIndex((s) => s.id === shipmentId);
    if (idx === -1) {
      return { success: false, error: 'الشحنة غير موجودة' };
    }

    const existing = shipments[idx];
    if (
      !getAdminToken() &&
      requestedByPhone &&
      !isPhoneMatching(existing.phone, requestedByPhone) &&
      !existing.additionalCustomers?.some((c) => isPhoneMatching(c.phone, requestedByPhone))
    ) {
      return {
        success: false,
        error: 'غير مصرح لك بتقديم طلب استعجال لشحنة لا ترتبط برقم هاتفك.',
      };
    }

    const now = new Date().toISOString();
    const updated: Shipment = {
      ...existing,
      isExpedited: true,
      expeditedAt: now,
      expediteReason: reason || 'طلب استعجال من العميل لمنح الشحنة أولوية قصوى',
      updatedAt: now,
    };

    shipments[idx] = updated;
    LocalStore.saveShipments(shipments);

    return { success: true, shipment: updated };
  },

  /**
   * Centralized Master Consolidated Stage Update:
   * Moves Master Shipment + ALL linked orders atomically on unified schedule clock & sends per-customer notifications.
   */
  async advanceConsolidatedMasterStage(
    shipmentId: string,
    options: {
      targetStageNumber: number;
      adminName?: string;
      markAsDelivered?: boolean;
      targetStatus?: ShipmentStatus;
      customNotes?: string;
      silent?: boolean;
      force?: boolean;
    }
  ): Promise<{
    success: boolean;
    mode?: 'bulk';
    conflict?: boolean;
    shipment?: Shipment;
    affectedOrdersCount?: number;
    ordersUpdatedCount?: number;
    notificationsSentCount?: number;
    notificationsFailedCount?: number;
    notifications?: ShipmentNotification[];
    error?: string;
  }> {
    await this.ensureServerAdminSession();
    const localSnapshot = LocalStore.getShipments().find((s) => s.id === shipmentId);
    const expectedVersion =
      typeof localSnapshot?.version === 'number' ? localSnapshot.version : undefined;

    try {
      const postAdvance = async () =>
        fetch(`/api/shipments/${encodeURIComponent(shipmentId)}/advance-master`, {
          method: 'POST',
          headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ ...options, mode: 'bulk', expectedVersion }),
        });

      let res = await postAdvance();

      // Vercel cold-start recovery: if server memory does not have the shipment (404), rehydrate it from local/Firestore and retry once
      if (res.status === 404) {
        const resolved = await resolveShipmentById(shipmentId);
        if (resolved?.shipment?.trackingNumber) {
          await fetch('/api/shipments', {
            method: 'POST',
            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(resolved.shipment),
          }).catch(() => null);
          res = await postAdvance();
        }
      }

      const data = await res.json().catch(() => null);
      if (res.status === 409) {
        return {
          success: false,
          conflict: true,
          error: data?.error || 'تعارض إصدار: تم تحديث الشحنة من جلسة أخرى. يرجى تحديث البيانات.',
        };
      }
      if (!res.ok || !data?.success) {
        return { success: false, error: data?.error || 'فشل تحديث الشحنة المجمعة' };
      }

      let finalShipment: Shipment | undefined = data.shipment;
      if (finalShipment) {
        if (Array.isArray(data.events)) {
          data.events.forEach((evt: ShipmentEvent) => {
            if (!evt.isPrivateAdmin && !isPrivacyLeakingAlert(evt)) {
              LocalStore.saveEvent(evt);
            }
          });
        }
        const preMutationShipments = LocalStore.getShipments();
        const cloudSave = await FirebaseStore.saveShipmentWithStatus(finalShipment, {
          allShipments: preMutationShipments.map((s) =>
            s.id === shipmentId ? finalShipment! : s
          ),
          events: LocalStore.getEvents(shipmentId),
          notifications: LocalStore.getNotifications(),
          settings: LocalStore.getSettings(),
          expectedVersion:
            typeof localSnapshot?.version === 'number' ? localSnapshot.version : undefined,
        }).catch((err) => {
          recordMutationFailure('serverSync.saveShipment', err, { targetId: shipmentId });
          return null;
        });

        if (cloudSave) {
          if ((cloudSave.conflict || cloudSave.state === 'failed') && hasVerifiedFirebaseAdminAuth()) {
            // Rollback server/local state or notify caller honestly instead of fake success
            return {
              success: false,
              conflict: cloudSave.conflict,
              error: cloudSave.error || 'تعذر حفظ التحديث الموحد في قاعدة البيانات السحابية.',
            };
          }
          finalShipment = {
            ...finalShipment,
            version: cloudSave.state === 'local_only' ? finalShipment.version : cloudSave.version,
            syncVersion:
              cloudSave.state === 'local_only' ? finalShipment.syncVersion : cloudSave.syncVersion,
            cloudSyncState: cloudSave.state,
            operationStatus: cloudSave.operationStatus,
            lastSyncError: cloudSave.error || null,
          };
        }

        const list = LocalStore.getShipments();
        const exists = list.some((s) => s.id === shipmentId);
        LocalStore.saveShipments(
          exists ? list.map((s) => (s.id === shipmentId ? finalShipment! : s)) : [finalShipment, ...list]
        );
        if (finalShipment.status === 'completed') {
          await this.awardDeliveryPointsIfEligible(finalShipment).catch((err) => {
            recordMutationFailure('serverSync.awardDeliveryPoints', err, { targetId: finalShipment?.id });
          });
        }
      }
      if (Array.isArray(data.notifications)) {
        data.notifications.forEach((n: ShipmentNotification) => LocalStore.saveNotification(n));
      }
      persistAuditLogRecord(
        'consolidated_master_updated',
        'shipment',
        shipmentId,
        options.adminName || 'مدير النظام',
        `تحديث موحد للشحنة المجمعة إلى المرحلة #${options.targetStageNumber}`
      );
      return { ...data, shipment: finalShipment };
    } catch (err: any) {
      return { success: false, error: err?.message || 'تعذر الاتصال بالخادم لتحديث الشحنة المجمعة' };
    }
  },

  /**
   * Mode 2 — Strict Single-Order Exceptional Override:
   * Updates ONLY 1 specific customer's order inside a consolidated shipment without affecting Master
   * Shipment stages/timers or any sibling customer's order.
   */
  async updateIndividualConsolidatedOrder(
    shipmentId: string,
    targetOrderOrCustomerId: string,
    options: {
      mode?: 'individual';
      targetOrderId?: string;
      targetCustomerId?: string;
      targetStageNumber: number;
      adminName?: string;
      markAsDelivered?: boolean;
      targetStatus?: ShipmentStatus;
      customNote?: string;
      silent?: boolean;
    }
  ): Promise<{
    success: boolean;
    mode?: 'individual';
    conflict?: boolean;
    shipment?: Shipment;
    updatedOrder?: ShipmentOrder;
    affectedOrdersCount?: number;
    untouchedOrdersCount?: number;
    events?: ShipmentEvent[];
    notifications?: ShipmentNotification[];
    sentCount?: number;
    failedCount?: number;
    error?: string;
  }> {
    if ((options as any)?.mode === 'bulk') {
      return {
        success: false,
        error: 'مسار التحديث الفردي يرفض وضع التحديث الجماعي',
      };
    }

    await this.ensureServerAdminSession();
    const localSnapshot = LocalStore.getShipments().find((s) => s.id === shipmentId);
    const expectedVersion =
      typeof localSnapshot?.version === 'number' ? localSnapshot.version : undefined;

    try {
      const postIndividual = async () =>
        fetch(
          `/api/shipments/${encodeURIComponent(shipmentId)}/orders/${encodeURIComponent(targetOrderOrCustomerId)}/update-individual`,
          {
            method: 'POST',
            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              ...options,
              mode: 'individual',
              expectedVersion,
            }),
          }
        );

      let res = await postIndividual();

      // Vercel cold-start recovery: rehydrate shipment onto server and retry once on 404
      if (res.status === 404) {
        const resolved = await resolveShipmentById(shipmentId);
        if (resolved?.shipment?.trackingNumber) {
          await fetch('/api/shipments', {
            method: 'POST',
            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(resolved.shipment),
          }).catch(() => null);
          res = await postIndividual();
        }
      }

      const data = await res.json().catch(() => null);
      if (res.status === 409) {
        return {
          success: false,
          conflict: true,
          error: data?.error || 'تعارض إصدار: تم تحديث الشحنة من جلسة أخرى. يرجى تحديث البيانات.',
        };
      }
      if (!res.ok || !data?.success) {
        return {
          success: false,
          error: data?.error || 'تعذر تنفيذ التحديث الفردي الاستثنائي للطلب',
        };
      }

      let finalShipment: Shipment | undefined = data.shipment;
      if (Array.isArray(data.events)) {
        data.events.forEach((evt: ShipmentEvent) => {
          if (!evt.isPrivateAdmin && !isPrivacyLeakingAlert(evt)) {
            LocalStore.saveEvent(evt);
          }
        });
      }

      if (finalShipment) {
        const preMutationShipments = LocalStore.getShipments();
        const cloudSave = await FirebaseStore.saveShipmentWithStatus(finalShipment, {
          allShipments: preMutationShipments.map((s) =>
            s.id === shipmentId ? finalShipment! : s
          ),
          events: LocalStore.getEvents(shipmentId),
          notifications: LocalStore.getNotifications(),
          settings: LocalStore.getSettings(),
          expectedVersion:
            typeof localSnapshot?.version === 'number' ? localSnapshot.version : undefined,
        }).catch((err) => {
          recordMutationFailure('orderStage.saveShipment', err, { targetId: shipmentId });
          return null;
        });

        if (cloudSave) {
          if ((cloudSave.conflict || cloudSave.state === 'failed') && hasVerifiedFirebaseAdminAuth()) {
            return {
              success: false,
              conflict: cloudSave.conflict,
              error: cloudSave.error || 'تعذر تأكيد الحفظ السحابي للتحديث الفردي.',
            };
          }
          finalShipment = {
            ...finalShipment,
            version: cloudSave.state === 'local_only' ? finalShipment.version : cloudSave.version,
            syncVersion:
              cloudSave.state === 'local_only' ? finalShipment.syncVersion : cloudSave.syncVersion,
            cloudSyncState: cloudSave.state,
            operationStatus: cloudSave.operationStatus,
            lastSyncError: cloudSave.error || null,
          };
        }

        const list = LocalStore.getShipments();
        const exists = list.some((s) => s.id === shipmentId);
        LocalStore.saveShipments(
          exists
            ? list.map((s) => (s.id === shipmentId ? finalShipment! : s))
            : [finalShipment, ...list]
        );
        if (data.updatedOrder?.isDelivered === true) {
          await this.awardDeliveryPointsIfEligible(
            finalShipment,
            data.updatedOrder.customerId || targetOrderOrCustomerId
          ).catch((err) => {
            recordMutationFailure('orderStage.awardOrderPoints', err, { targetId: data.updatedOrder?.customerId });
          });
        }
      }

      if (Array.isArray(data.notifications)) {
        data.notifications.forEach((n: ShipmentNotification) => {
          if (!isForbiddenDelayNotification(n) && !isPrivacyLeakingAlert(n)) {
            LocalStore.saveNotification(n);
          }
        });
      }

      persistAuditLogRecord(
        'individual_order_stage_updated',
        'shipment',
        shipmentId,
        options.adminName || 'مدير النظام',
        `تحديث فردي للطلب (${data.updatedOrder?.customerName || targetOrderOrCustomerId}) إلى المرحلة #${options.targetStageNumber}`
      );

      return { ...data, shipment: finalShipment };
    } catch {
      // Offline local fallback ONLY on network/transport failure
      const resolved = await resolveShipmentById(shipmentId);
      if (!resolved) {
        return { success: false, error: 'الشحنة غير موجودة' };
      }
      const { shipments, shipment } = resolved;
      const settings = LocalStore.getSettings() || undefined;
      const notificationsDisabled =
        settings?.notificationsEnabled === false || Boolean(shipment.silentNotifications);

      const evalRes = updateIndividualOrderStage(shipment, {
        mode: 'individual',
        targetOrderId: options.targetOrderId || targetOrderOrCustomerId,
        targetCustomerId: options.targetCustomerId || targetOrderOrCustomerId,
        targetStageNumber: options.targetStageNumber,
        adminName: options.adminName || 'مدير النظام',
        markAsDelivered: options.markAsDelivered,
        targetStatus: options.targetStatus,
        customNote: options.customNote,
        silent: options.silent,
        notificationsDisabled,
        settings,
      });

      if (!evalRes.hasChanged || !evalRes.updatedOrder) {
        return { success: false, error: 'تعذر العثور على الطلب المحدد' };
      }

      if (evalRes.events?.length) {
        evalRes.events.forEach((e) => {
          if (!e.isPrivateAdmin && !isPrivacyLeakingAlert(e)) LocalStore.saveEvent(e);
        });
      }
      const pendingNotifs: ShipmentNotification[] = [];
      if (!options.silent && !notificationsDisabled && evalRes.notifications?.length) {
        evalRes.notifications.forEach((n) => {
          if (!isForbiddenDelayNotification(n) && !isPrivacyLeakingAlert(n)) {
            pendingNotifs.push(n);
          }
        });
      }

      LocalStore.saveShipments(
        shipments.map((s) => (s.id === shipmentId ? evalRes.updatedShipment : s))
      );
      const synced = await syncShipmentWithServerAndCloud(evalRes.updatedShipment, {
        pendingNotifications: pendingNotifs,
        onConfirmed:
          evalRes.updatedOrder.isDelivered === true
            ? async () => {
                await this.awardDeliveryPointsIfEligible(
                  evalRes.updatedShipment,
                  evalRes.updatedOrder!.customerId
                ).catch((err) => {
                  recordMutationFailure('orderStage.offlineAwardOrderPoints', err, {
                    targetId: evalRes.updatedOrder?.customerId,
                  });
                });
              }
            : undefined,
      });

      if ((synced.cloudSyncState === 'conflict' || synced.cloudSyncState === 'failed') && hasVerifiedFirebaseAdminAuth()) {
        LocalStore.saveShipments(shipments);
        return {
          success: false,
          conflict: synced.cloudSyncState === 'conflict',
          error: synced.lastSyncError || 'تعذر حفظ التحديث الفردي على السحابة.',
        };
      }

      persistAuditLogRecord(
        'individual_order_stage_updated',
        'shipment',
        shipmentId,
        options.adminName || 'مدير النظام',
        `تحديث فردي للطلب (${evalRes.updatedOrder.customerName || targetOrderOrCustomerId}) إلى المرحلة #${options.targetStageNumber}`
      );

      return {
        success: true,
        mode: 'individual',
        shipment: synced,
        updatedOrder: evalRes.updatedOrder,
        affectedOrdersCount: 1,
        untouchedOrdersCount: evalRes.untouchedOrdersCount,
        events: evalRes.events,
        notifications: evalRes.notifications,
        sentCount: evalRes.notifications?.length || 0,
        failedCount: 0,
      };
    }
  },

  /**
   * Retry ONLY failed notifications for a consolidated shipment without duplicating already sent ones.
   */
  async retryFailedNotifications(
    shipmentId: string,
    adminName?: string
  ): Promise<{
    success: boolean;
    totalRetried: number;
    sentCount: number;
    failedCount: number;
    notifications: ShipmentNotification[];
    error?: string;
  }> {
    await this.ensureServerAdminSession();
    try {
      const res = await fetch(`/api/shipments/${encodeURIComponent(shipmentId)}/notifications/retry`, {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ adminName }),
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          success: false,
          totalRetried: 0,
          sentCount: 0,
          failedCount: 0,
          notifications: [],
          error: data?.error || 'فشل إعادة إرسال الإشعارات',
        };
      }
      if (Array.isArray(data.notifications)) {
        data.notifications.forEach((n: ShipmentNotification) => LocalStore.saveNotification(n));
      }
      return data;
    } catch (err: any) {
      return {
        success: false,
        totalRetried: 0,
        sentCount: 0,
        failedCount: 0,
        notifications: [],
        error: err?.message || 'تعذر الاتصال بالخادم',
      };
    }
  },

  /**
   * Fetch live metrics, schedule countdown, child order sync state, and notification delivery summary.
   */
  async getConsolidatedMetrics(
    shipmentId: string
  ): Promise<(ConsolidatedShipmentMetrics & { auditLogs: AuditLog[] }) | null> {
    await this.ensureServerAdminSession();
    try {
      const res = await fetch(`/api/shipments/${encodeURIComponent(shipmentId)}/consolidated-metrics`, {
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        return data?.metrics || null;
      }
    } catch {}
    return null;
  },

  async updateShipmentStage(
    shipmentId: string,
    targetStageNumber: number,
    adminName: string = 'مدير النظام',
    markAsDelivered?: boolean,
    syncAllCustomers?: boolean,
    targetStatus?: ShipmentStatus,
    customNotes?: string,
    options?: ManualStageUpdateOptions
  ): Promise<Shipment> {
    const resolved = await resolveShipmentById(shipmentId);
    if (!resolved) throw new Error('الشحنة غير موجودة');
    const { shipments, shipment } = resolved;

    const currentSettings = LocalStore.getSettings();
    const notificationsDisabled =
      currentSettings.notificationsEnabled === false || Boolean(shipment.silentNotifications);

    const result =
      options?.targetCustomerIds && options.targetCustomerIds.length > 0
        ? updateConsolidatedSelectionStage(shipment, {
            targetCustomerIds: options.targetCustomerIds,
            targetStageNumber,
            adminName,
            markAsDelivered,
            targetStatus,
            customNotes,
            silent: options.silent,
            notificationsDisabled,
          })
        : manuallyAdvanceShipmentStage(
            shipment,
            targetStageNumber,
            adminName,
            markAsDelivered,
            syncAllCustomers,
            targetStatus,
            customNotes,
            {
              ...options,
              notificationsDisabled,
            }
          );
    if (result.hasChanged) {
      if (result.newEvent && !result.newEvent.isPrivateAdmin) {
        LocalStore.saveEvent(result.newEvent);
      }
      const pendingNotifications: ShipmentNotification[] = [];
      if (!options?.silent && !notificationsDisabled && result.newNotification) {
        pendingNotifications.push(result.newNotification);
      }

      const updatedList = shipments.map((s) =>
        s.id === shipmentId ? result.updatedShipment : s
      );
      LocalStore.saveShipments(updatedList);

      // Sync stage change and dispatch notifications/points ONLY after confirmed save
      return syncShipmentWithServerAndCloud(result.updatedShipment, {
        pendingNotifications,
        onConfirmed:
          result.updatedShipment.status === 'completed'
            ? async () => {
                await this.awardDeliveryPointsIfEligible(result.updatedShipment).catch((err) => {
                  recordMutationFailure('advanceStage.awardDeliveryPoints', err, {
                    targetId: shipmentId,
                  });
                });
              }
            : undefined,
      });
    }
    return shipment;
  },

  /**
   * Silently revert shipment back to its previous stage (or a specific earlier stage)
   * WITHOUT creating or sending any notifications.
   */
  async revertShipmentStage(
    shipmentId: string,
    targetStageNumber?: number,
    syncAllCustomers: boolean = true,
    adminName: string = 'مدير النظام',
    customNotes?: string,
    excludedCustomerIds?: string[]
  ): Promise<Shipment> {
    const resolved = await resolveShipmentById(shipmentId);
    if (!resolved) throw new Error('الشحنة غير موجودة');
    const { shipments, shipment } = resolved;

    const result = revertShipmentToPreviousStage(shipment, {
      targetStageNumber,
      adminName,
      syncAllCustomers,
      customNotes,
      excludedCustomerIds,
    });

    if (result.hasChanged) {
      LocalStore.addAuditLog(
        'stage_reverted_silently',
        'shipment',
        shipmentId,
        adminName,
        `تم تعديل مرحلة الشحنة إلى المرحلة #${result.updatedShipment.currentStageNumber} (${result.updatedShipment.currentStage}) بدون إشعارات.${
          excludedCustomerIds && excludedCustomerIds.length > 0 ? ` عدد المستثنين: ${excludedCustomerIds.length}` : ''
        }`
      );

      const updatedList = shipments.map((s) =>
        s.id === shipmentId ? result.updatedShipment : s
      );
      LocalStore.saveShipments(updatedList);

      return syncShipmentWithServerAndCloud(result.updatedShipment);
    }
    return shipment;
  },

  /**
   * Update an arbitrary subset of customers inside a consolidated shipment
   * (supports 'primary' customer, any sub-customer IDs, or both together).
   */
  async updateSelectedCustomersStage(
    shipmentId: string,
    targetCustomerIds: string[],
    targetStageNumber: number,
    options?: {
      isDelivered?: boolean;
      adminName?: string;
      customStatus?: ShipmentStatus;
      customNotes?: string;
      silent?: boolean;
    }
  ): Promise<Shipment> {
    const resolved = await resolveShipmentById(shipmentId);
    if (!resolved) throw new Error('الشحنة غير موجودة');
    const { shipments, shipment } = resolved;

    const adminName = options?.adminName || 'مدير النظام';
    const currentSettings = LocalStore.getSettings();
    const notificationsDisabled =
      currentSettings.notificationsEnabled === false || Boolean(shipment.silentNotifications);

    const result = updateConsolidatedSelectionStage(shipment, {
      targetCustomerIds,
      targetStageNumber,
      adminName,
      markAsDelivered: options?.isDelivered,
      targetStatus: options?.customStatus,
      customNotes: options?.customNotes,
      silent: options?.silent,
      notificationsDisabled,
    });

    if (!result.hasChanged) {
      return shipment;
    }

    const allEvents: ShipmentEvent[] = result.events?.length
      ? result.events
      : result.newEvent
      ? [result.newEvent]
      : [];
    for (const evt of allEvents) {
      if (!evt.isPrivateAdmin && !isPrivacyLeakingAlert(evt)) {
        LocalStore.saveEvent(evt);
      }
    }

    const pendingNotifications: ShipmentNotification[] = [];
    if (!options?.silent && !notificationsDisabled) {
      const allNotifs: ShipmentNotification[] = result.notifications?.length
        ? result.notifications
        : result.newNotification
        ? [result.newNotification]
        : [];
      for (const notif of allNotifs) {
        if (!isForbiddenDelayNotification(notif) && !isPrivacyLeakingAlert(notif)) {
          pendingNotifications.push(notif);
        }
      }
    }

    let updatedShipment = result.updatedShipment;
    LocalStore.saveShipments(shipments.map((s) => (s.id === shipmentId ? updatedShipment : s)));

    updatedShipment = await syncShipmentWithServerAndCloud(updatedShipment, {
      pendingNotifications,
      onConfirmed: async () => {
        if (
          updatedShipment.status === 'completed' ||
          updatedShipment.primaryOrderOverride?.isDelivered === true
        ) {
          await this.awardDeliveryPointsIfEligible(
            updatedShipment,
            updatedShipment.customerId || 'primary'
          ).catch((err) => {
            recordMutationFailure('updateSelectedCustomers.awardDeliveryPoints', err, {
              targetId: shipmentId,
            });
          });
        }
        for (const cid of targetCustomerIds) {
          if (cid === 'primary' || cid === shipment.customerId) continue;
          const sub = updatedShipment.additionalCustomers?.find((c) => c.id === cid);
          if (sub?.isDelivered === true || sub?.status === 'completed') {
            await this.awardDeliveryPointsIfEligible(updatedShipment, cid).catch((err) => {
              recordMutationFailure('updateSelectedCustomers.awardSubPoints', err, {
                targetId: `${shipmentId}:${cid}`,
              });
            });
          }
        }
      },
    });

    if (
      (updatedShipment.cloudSyncState === 'conflict' || updatedShipment.cloudSyncState === 'failed') &&
      hasVerifiedFirebaseAdminAuth()
    ) {
      LocalStore.saveShipments(shipments);
      throw new Error(updatedShipment.lastSyncError || 'تعذر تأكيد الحفظ في قاعدة البيانات السحابية.');
    }

    const stageCfg =
      DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === targetStageNumber) ||
      DEFAULT_STAGE_CONFIG[0];
    persistAuditLogRecord(
      'customer_stage_updated',
      'shipment',
      shipmentId,
      adminName,
      `تحديث مرحلة (${targetCustomerIds.length}) عميل في الشحنة المجمعة إلى: ${stageCfg.stageName}`
    );

    return updatedShipment;
  },

  /**
   * Silently revert an arbitrary subset of customers inside a consolidated shipment
   * (supports 'primary', any sub-customer IDs, or both) with zero notifications.
   */
  async revertSelectedCustomersStage(
    shipmentId: string,
    targetCustomerIds: string[],
    options?: {
      targetStageNumber?: number;
      adminName?: string;
      customNotes?: string;
    }
  ): Promise<Shipment> {
    const resolved = await resolveShipmentById(shipmentId);
    if (!resolved) throw new Error('الشحنة غير موجودة');
    const { shipments, shipment } = resolved;

    const adminName = options?.adminName || 'مدير النظام';
    const result = revertConsolidatedSelectionStage(shipment, {
      targetCustomerIds,
      targetStageNumber: options?.targetStageNumber,
      adminName,
      customNotes: options?.customNotes,
    });

    if (!result.hasChanged) {
      return shipment;
    }

    let updatedShipment = result.updatedShipment;
    LocalStore.saveShipments(shipments.map((s) => (s.id === shipmentId ? updatedShipment : s)));

    updatedShipment = await syncShipmentWithServerAndCloud(updatedShipment);

    if (
      (updatedShipment.cloudSyncState === 'conflict' || updatedShipment.cloudSyncState === 'failed') &&
      hasVerifiedFirebaseAdminAuth()
    ) {
      LocalStore.saveShipments(shipments);
      throw new Error(updatedShipment.lastSyncError || 'تعذر تأكيد إرجاع المرحلة في قاعدة البيانات السحابية.');
    }

    persistAuditLogRecord(
      'stage_reverted_silently',
      'shipment',
      shipmentId,
      adminName,
      `إرجاع صامت بدون إشعارات لعدد (${targetCustomerIds.length}) عميل في الشحنة المجمعة.`
    );

    return updatedShipment;
  },

  /**
   * Update an individual customer's stage inside a consolidated shipment
   * (supports both primary customer `'primary'` and any additional customer).
   */
  async updateCustomerStage(
    shipmentId: string,
    customerId: string,
    targetStageNumber: number,
    isDelivered?: boolean,
    adminName: string = 'مدير النظام',
    customStatus?: ShipmentStatus,
    customNotes?: string,
    pinFromAutoSync: boolean = true,
    silent: boolean = true
  ): Promise<Shipment> {
    const resolved = await resolveShipmentById(shipmentId);
    if (!resolved) throw new Error('الشحنة غير موجودة');
    const { shipments, shipment } = resolved;

    const isPrimary =
      customerId === 'primary' ||
      (Boolean(shipment.customerId) && customerId === shipment.customerId);

    if (isPrimary) {
      return this.updateSelectedCustomersStage(
        shipmentId,
        ['primary'],
        targetStageNumber,
        {
          isDelivered,
          adminName,
          customStatus,
          customNotes,
          silent,
        }
      );
    }

    const now = new Date().toISOString();
    const stageConfig = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === targetStageNumber) || DEFAULT_STAGE_CONFIG[0];
    const currentList = shipment.additionalCustomers || [];
    const isCompleted =
      (targetStageNumber === 8 && (isDelivered === true || isDelivered === undefined) && customStatus !== 'paused' && customStatus !== 'delayed' && customStatus !== 'current') ||
      customStatus === 'completed';
    const isDelayed = customStatus === 'delayed';
    const isPaused = customStatus === 'paused';

    const effectiveStatus: ShipmentStatus = isCompleted
      ? 'completed'
      : isDelayed
      ? 'delayed'
      : isPaused
      ? 'paused'
      : customStatus || 'current';

    const updatedList = currentList.map((c) => {
      if (c.id === customerId) {
        const nextDelivered = isCompleted || (isDelivered !== undefined ? isDelivered : (targetStageNumber === 8 && effectiveStatus === 'completed'));
        const nextStages = buildCustomerStagesFromStageNumber(
          shipment.stages,
          targetStageNumber,
          effectiveStatus,
          c.stages,
          now,
          shipment.origin,
          c.orderLocation || shipment.destination,
          nextDelivered
        );
        const updatedCust: ShipmentCustomer = {
          ...c,
          currentStageNumber: targetStageNumber,
          currentStage: nextDelivered ? 'تم التسليم بنجاح' : stageConfig.stageName,
          isDelivered: nextDelivered,
          status: effectiveStatus,
          stages: nextStages,
          exceptionalNote: customNotes !== undefined ? customNotes : c.exceptionalNote,
          isStageCustomized: pinFromAutoSync ? true : c.isStageCustomized,
          excludeFromAutoSync: pinFromAutoSync ? true : c.excludeFromAutoSync,
          excludeReason: pinFromAutoSync
            ? (nextDelivered
                ? 'تم التسليم يدوياً'
                : isDelayed
                ? 'طرد متأخر'
                : isPaused
                ? 'إيقاف مؤقت لطرد العميل'
                : `تخصيص المرحلة #${targetStageNumber} يدوياً`)
            : c.excludeReason,
          updatedAt: now,
        };
        if (nextDelivered) {
          updatedCust.deliveryDate = c.deliveryDate || now;
        } else {
          delete updatedCust.deliveryDate;
        }
        return updatedCust;
      }
      return c;
    });

    const targetCust = currentList.find((c) => c.id === customerId);
    const custName = targetCust ? targetCust.name : 'العميل';

    let updatedShipment: Shipment = {
      ...shipment,
      additionalCustomers: updatedList,
      updatedAt: now,
    };
    const recomputedOrders = ensureConsolidatedOrders(
      updatedShipment,
      LocalStore.getSettings() || undefined
    );
    updatedShipment.orders = recomputedOrders;
    updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      updatedShipment.currentStageNumber,
      recomputedOrders,
      updatedShipment.status
    );

    const updatedShipments = shipments.map((s) => (s.id === shipmentId ? updatedShipment : s));
    LocalStore.saveShipments(updatedShipments);

    // Sync customer stage update to Firebase Firestore and server concurrently; award points ONLY after confirmed save
    updatedShipment = await syncShipmentWithServerAndCloud(updatedShipment, {
      onConfirmed: isCompleted
        ? async () => {
            await this.awardDeliveryPointsIfEligible(updatedShipment, customerId).catch((err) => {
              recordMutationFailure('customerStage.awardDeliveryPoints', err, { targetId: customerId });
            });
          }
        : undefined,
    });

    if (
      (updatedShipment.cloudSyncState === 'conflict' || updatedShipment.cloudSyncState === 'failed') &&
      hasVerifiedFirebaseAdminAuth()
    ) {
      LocalStore.saveShipments(shipments);
      throw new Error(updatedShipment.lastSyncError || 'تعذر تأكيد تحديث مرحلة العميل على السحابة.');
    }

    persistAuditLogRecord(
      'customer_stage_updated',
      'shipment',
      shipmentId,
      adminName,
      `تحديث مرحلة طرد العميل (${custName}) إلى: ${stageConfig.stageName}${
        customNotes ? ` — ${customNotes}` : ''
      }`
    );

    return updatedShipment;
  },

  /**
   * Toggle delay status for an individual customer inside a consolidated shipment
   */
  async toggleCustomerDelay(
    shipmentId: string,
    customerId: string,
    isDelayed: boolean,
    delayReason?: string,
    adminName: string = 'مدير النظام'
  ): Promise<Shipment> {
    const resolved = await resolveShipmentById(shipmentId);
    if (!resolved) throw new Error('الشحنة غير موجودة');
    const { shipments, shipment } = resolved;

    const isPrimary =
      customerId === 'primary' ||
      (Boolean(shipment.customerId) && customerId === shipment.customerId);
    if (isPrimary) {
      const effPrimaryStage = shipment.primaryOrderOverride?.isExceptionalOverride
        ? shipment.primaryOrderOverride.currentStageNumber
        : shipment.currentStageNumber || 1;
      return this.updateSelectedCustomersStage(
        shipmentId,
        ['primary'],
        effPrimaryStage,
        {
          isDelivered: false,
          adminName,
          customStatus: isDelayed ? 'delayed' : 'current',
          customNotes: delayReason,
          silent: true,
        }
      );
    }

    const currentList = shipment.additionalCustomers || [];
    const targetCust = currentList.find((c) => c.id === customerId);
    const custName = targetCust ? targetCust.name : 'العميل';
    const now = new Date().toISOString();

    const updatedList = currentList.map((c) => {
      if (c.id === customerId) {
        const nextStatus: ShipmentStatus = isDelayed ? 'delayed' : 'current';
        const nextStageNum = c.currentStageNumber || shipment.currentStageNumber || 1;
        const differsInStage = nextStageNum !== (shipment.currentStageNumber || 1);
        return {
          ...c,
          status: nextStatus,
          stages: buildCustomerStagesFromStageNumber(
            shipment.stages,
            nextStageNum,
            nextStatus,
            c.stages,
            now,
            shipment.origin,
            c.orderLocation || shipment.destination,
            false
          ),
          excludeFromAutoSync: isDelayed ? true : (differsInStage ? c.excludeFromAutoSync : false),
          isStageCustomized: isDelayed ? true : (differsInStage ? c.isStageCustomized : false),
          excludeReason: isDelayed
            ? (delayReason || 'طرد متأخر')
            : (differsInStage ? c.excludeReason : undefined),
          exceptionalNote: delayReason !== undefined ? delayReason : c.exceptionalNote,
          updatedAt: now,
        };
      }
      return c;
    });

    let updatedShipment: Shipment = {
      ...shipment,
      additionalCustomers: updatedList,
      updatedAt: now,
    };
    const recomputedOrders = ensureConsolidatedOrders(
      updatedShipment,
      LocalStore.getSettings() || undefined
    );
    updatedShipment.orders = recomputedOrders;
    updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      updatedShipment.currentStageNumber,
      recomputedOrders,
      updatedShipment.status
    );

    const updatedShipments = shipments.map((s) => (s.id === shipmentId ? updatedShipment : s));
    LocalStore.saveShipments(updatedShipments);

    const syncedShipment = await syncShipmentWithServerAndCloud(updatedShipment);

    if (
      (syncedShipment.cloudSyncState === 'conflict' || syncedShipment.cloudSyncState === 'failed') &&
      hasVerifiedFirebaseAdminAuth()
    ) {
      LocalStore.saveShipments(shipments);
      throw new Error(syncedShipment.lastSyncError || 'تعذر تأكيد تحديث التأخير على السحابة.');
    }

    persistAuditLogRecord(
      isDelayed ? 'customer_delay_marked' : 'customer_delay_cleared',
      'shipment',
      shipmentId,
      adminName,
      isDelayed
        ? `تحديد حالة تأخير لطرد العميل (${custName})${delayReason ? ` — ${delayReason}` : ''}`
        : `استئناف المسار الطبيعي لطرد العميل (${custName})`
    );

    return syncedShipment;
  },

  /**
   * Fast toggle delay status for the entire shipment
   */
  async toggleShipmentDelay(
    shipmentId: string,
    isDelayed: boolean,
    delayReason?: string,
    adminName: string = 'مدير النظام'
  ): Promise<Shipment> {
    const shipments = LocalStore.getShipments();
    const shipment = shipments.find((s) => s.id === shipmentId);
    if (!shipment) throw new Error('الشحنة غير موجودة');

    const now = new Date().toISOString();
    const nextStatus: ShipmentStatus = isDelayed ? 'delayed' : shipment.status === 'delayed' ? 'current' : shipment.status;

    // Update current stage status as well
    const updatedStages = shipment.stages.map((st) =>
      st.stageNumber === shipment.currentStageNumber
        ? { ...st, status: (isDelayed ? 'delayed' : 'current') as any }
        : st
    );

    let updatedShipment: Shipment = {
      ...shipment,
      status: nextStatus,
      stages: updatedStages,
      updatedAt: now,
    };
    updatedShipment.orders = ensureConsolidatedOrders(updatedShipment, LocalStore.getSettings() || undefined);
    updatedShipment.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      updatedShipment.currentStageNumber,
      updatedShipment.orders,
      updatedShipment.status
    );

    const updatedShipments = shipments.map((s) => (s.id === shipmentId ? updatedShipment : s));
    LocalStore.saveShipments(updatedShipments);

    LocalStore.saveEvent({
      id: `evt-ship-delay-${Date.now()}`,
      shipmentId,
      type: isDelayed ? 'delay' : 'status_update',
      title: isDelayed ? '⚠️ تسجيل تأخير لوجستي للشحنة' : 'استئناف المسار اللوجستي للشحنة',
      description: isDelayed
        ? (delayReason || `تم تسجيل تأخير لوجستي في مسار الشحنة بواسطة ${adminName}.`)
        : `تم استئناف الشحنة إلى حالتها النشطة الطبيعية.`,
      stage: shipment.currentStage,
      createdAt: now,
      createdBy: adminName,
    });

    // Strict ban: never dispatch delay notifications to customers
    return syncShipmentWithServerAndCloud(updatedShipment);
  },

  async triggerAutoTransitionCheck(): Promise<{
    evaluatedCount: number;
    updatedCount: number;
    shipments: Shipment[];
  }> {
    const settings = LocalStore.getSettings() || undefined;
    const isAutoEnabled = settings?.enableAutoTransition ?? true;
    const shipments = LocalStore.getShipments();
    const now = Date.now();
    let updatedCount = 0;
    let hasAnyChange = false;

    const evaluatedShipments = shipments.map((ship) => {
      const mode = ship.controlMode || settings?.defaultControlMode || 'automatic';
      if (ship.status === 'completed' || mode === 'manual' || !isAutoEnabled) {
        return ship;
      }

      const result = evaluateShipmentStatus(ship, settings, now);
      if (result.hasChanged) {
        updatedCount++;
        hasAnyChange = true;
        if (result.events && result.events.length > 0) {
          result.events.forEach((e) => LocalStore.saveEvent(e));
        } else if (result.newEvent) {
          LocalStore.saveEvent(result.newEvent);
        }
        if (result.notifications && result.notifications.length > 0) {
          result.notifications.forEach((n) => LocalStore.saveNotification(n));
        } else if (result.newNotification) {
          LocalStore.saveNotification(result.newNotification);
        }
        if (result.updatedShipment.status === 'completed') {
          this.awardDeliveryPointsIfEligible(result.updatedShipment).catch((err) => {
            recordMutationFailure('autoTransition.awardDeliveryPoints', err, { targetId: result.updatedShipment?.id });
          });
        }
        FirebaseStore.saveShipmentWithStatus(result.updatedShipment).catch((err) => {
          recordMutationFailure('autoTransition.saveShipment', err, { targetId: result.updatedShipment?.id });
        });
        if (getAdminToken()) {
          fetch(`/api/shipments/${encodeURIComponent(result.updatedShipment.id)}`, {
            method: 'PUT',
            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(result.updatedShipment),
          }).catch(() => {});
        }

        return result.updatedShipment;
      }
      return ship;
    });

    if (hasAnyChange) {
      LocalStore.saveShipments(evaluatedShipments);
    }

    if (getAdminToken()) {
      fetch('/api/shipments/auto-transition-check', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
      }).catch(() => {});
    }

    return {
      evaluatedCount: shipments.length,
      updatedCount,
      shipments: evaluatedShipments,
    };
  },

  async setControlMode(shipmentId: string, mode: ControlMode): Promise<Shipment> {
    const shipments = LocalStore.getShipments();
    const shipment = shipments.find((s) => s.id === shipmentId);
    if (!shipment) throw new Error('الشحنة غير موجودة');

    const now = new Date().toISOString();
    const updated: Shipment = {
      ...shipment,
      controlMode: mode,
      status: mode === 'paused' ? 'paused' : shipment.status === 'paused' ? 'current' : shipment.status,
      updatedAt: now,
    };
    updated.orders = ensureConsolidatedOrders(updated, LocalStore.getSettings() || undefined);
    updated.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      updated.currentStageNumber,
      updated.orders,
      updated.status
    );

    LocalStore.saveEvent({
      id: `evt-${Date.now()}`,
      shipmentId,
      type: mode === 'paused' ? 'paused' : 'status_update',
      title: mode === 'paused' ? 'إيقاف مؤقت للتقدم التلقائي' : `تغيير نمط التحكم إلى: ${mode === 'automatic' ? 'تلقائي' : 'يدوي'}`,
      description: `تم تحديث نمط معالجة مراحل الشحنة إلى (${mode})`,
      stage: shipment.currentStage,
      createdAt: now,
      createdBy: 'مدير النظام',
    });

    const updatedList = shipments.map((s) => (s.id === shipmentId ? updated : s));
    LocalStore.saveShipments(updatedList);

    return syncShipmentWithServerAndCloud(updated);
  },

  async deleteShipment(id: string): Promise<boolean> {
    LocalStore.markShipmentDeleted(id);
    const shipments = LocalStore.getShipments();
    const filtered = shipments.filter((s) => s.id !== id);
    LocalStore.saveShipments(filtered);

    await Promise.allSettled([
      fetch(`/api/shipments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAdminAuthHeaders(),
      }),
      FirebaseStore.deleteShipment(id),
    ]);

    return true;
  },

  async getEvents(shipmentId?: string): Promise<ShipmentEvent[]> {
    return LocalStore.getEvents(shipmentId);
  },

  async addEvent(event: Omit<ShipmentEvent, 'id' | 'createdAt'>): Promise<ShipmentEvent> {
    const now = new Date().toISOString();
    const newEvt: ShipmentEvent = {
      ...event,
      id: `evt-${Date.now()}`,
      createdAt: now,
    };
    LocalStore.saveEvent(newEvt);
    return newEvt;
  },

  async getNotifications(
    shipmentId?: string,
    scope?: { phone?: string; orderId?: string; customerId?: string }
  ): Promise<ShipmentNotification[]> {
    const isAdmin = Boolean(getAdminToken()) && !scope?.phone && !scope?.orderId && !scope?.customerId;
    try {
      const params = new URLSearchParams();
      if (shipmentId) params.set('shipmentId', shipmentId);
      if (scope?.phone) params.set('phone', scope.phone);
      if (scope?.orderId) params.set('orderId', scope.orderId);
      if (scope?.customerId) params.set('customerId', scope.customerId);
      const qs = params.toString();
      const res = await fetch(qs ? `/api/notifications?${qs}` : '/api/notifications', {
        headers: isAdmin ? getAdminAuthHeaders() : {},
      });
      if (res.ok) {
        const serverNotifs = await res.json();
        if (Array.isArray(serverNotifs)) {
          const deletedIds = new Set(LocalStore.getDeletedNotificationIds());
          const mergedMap = new Map<string, ShipmentNotification>();
          if (isAdmin) {
            for (const n of LocalStore.getNotifications()) {
              if (!isForbiddenDelayNotification(n) && !isPrivacyLeakingAlert(n) && !deletedIds.has(n.id)) {
                mergedMap.set(n.id, n);
              }
            }
          }
          for (const n of serverNotifs) {
            if (n && n.id && !isForbiddenDelayNotification(n) && !isPrivacyLeakingAlert(n) && !deletedIds.has(n.id)) {
              mergedMap.set(n.id, n);
            }
          }
          const sorted = Array.from(mergedMap.values()).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          if (!isAdmin) {
            return filterNotificationsForCustomer(sorted, {
              shipmentId,
              customerId: scope?.customerId,
              orderId: scope?.orderId,
              phone: scope?.phone,
            });
          }
          return shipmentId ? sorted.filter((n) => n.shipmentId === shipmentId) : sorted;
        }
      }
    } catch {
      // Fallback silently to local store
    }
    const local = LocalStore.getNotifications(shipmentId);
    if (!isAdmin) {
      return filterNotificationsForCustomer(local, {
        shipmentId,
        customerId: scope?.customerId,
        orderId: scope?.orderId,
        phone: scope?.phone,
      });
    }
    return local;
  },

  async markNotificationRead(id: string): Promise<void> {
    LocalStore.markNotificationAsRead(id);
  },

  async sendNotification(notif: Omit<ShipmentNotification, 'id' | 'createdAt' | 'isRead'>): Promise<ShipmentNotification> {
    if (isForbiddenDelayNotification(notif)) {
      throw new Error('تم حظر إرسال إشعارات التأخير من النظام منعاً باتاً.');
    }
    if (isPrivacyLeakingAlert(notif)) {
      throw new Error('تم حظر الإشعار لحماية خصوصية وأسماء العملاء.');
    }
    const settings = LocalStore.getSettings();
    if (settings.notificationsEnabled === false) {
      throw new Error('وضع الصمت السري العام مفعل حالياً — قم بتفعيل إشعارات العملاء أولاً لإرسال إشعار جديد.');
    }
    if (notif.shipmentId && notif.shipmentId !== 'global') {
      const targetShipment = LocalStore.getShipments().find((s) => s.id === notif.shipmentId);
      if (targetShipment?.silentNotifications) {
        throw new Error('تم كتم إشعارات هذه الشحنة صامتاً — قم بإلغاء الكتم للشحنة أولاً إذا أردت إرسال إشعار.');
      }
    }
    const now = new Date().toISOString();
    const newNotif: ShipmentNotification = {
      ...notif,
      id: `notif-${Date.now()}`,
      createdAt: now,
      isRead: false,
      deliveryStatus: 'pending',
    };
    try {
      const res = await fetch('/api/notifications', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ...newNotif, deliveryStatus: 'sent', sentAt: now }),
      });
      if (res.ok) {
        newNotif.deliveryStatus = 'sent';
        newNotif.sentAt = now;
      } else {
        newNotif.deliveryStatus = 'failed';
        newNotif.errorMessage = `HTTP ${res.status}`;
        recordMutationFailure('sendNotification', `HTTP ${res.status}`, { targetId: newNotif.id });
      }
    } catch (err) {
      newNotif.deliveryStatus = 'failed';
      newNotif.errorMessage = err instanceof Error ? err.message : 'تعذر إرسال الإشعار.';
      recordMutationFailure('sendNotification', err, { targetId: newNotif.id });
    }
    LocalStore.saveNotification(newNotif);
    return newNotif;
  },

  async deleteNotification(id: string): Promise<boolean> {
    const localDeleted = LocalStore.deleteNotification(id);
    try {
      const res = await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) return true;
    } catch {
      // Ignore network errors
    }
    return localDeleted;
  },

  async clearNotifications(mode: 'all' | 'privacy' = 'all', shipmentId?: string): Promise<{ deletedCount: number }> {
    const localCount = LocalStore.clearNotifications(mode, shipmentId);
    let serverCount = 0;
    try {
      const params = new URLSearchParams({ mode });
      if (shipmentId) params.set('shipmentId', shipmentId);
      const res = await fetch(`/api/notifications?${params.toString()}`, {
        method: 'DELETE',
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        serverCount = typeof data.deletedCount === 'number' ? data.deletedCount : 0;
      }
    } catch {
      // Ignore network errors
    }
    return { deletedCount: Math.max(localCount, serverCount) };
  },

  async toggleShipmentSilentNotifications(shipmentId: string, silent: boolean): Promise<Shipment> {
    return this.updateShipment(shipmentId, { silentNotifications: silent });
  },

  async getSettings(): Promise<StoreSettings> {
    try {
      const [serverRes, cloudSettings] = await Promise.allSettled([
        fetch('/api/settings')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        FirebaseStore.getSettings(),
      ]);
      const local = LocalStore.getSettings();
      const server = serverRes.status === 'fulfilled' ? serverRes.value : null;
      const cloud = cloudSettings.status === 'fulfilled' ? cloudSettings.value : null;

      // Smart merge: retain customized values over default templates
      const merged: StoreSettings = {
        ...local,
        ...(server && server.storeName ? server : {}),
        ...(cloud && cloud.storeName ? cloud : {}),
      };
      if (!merged.logoUrl) {
        merged.logoUrl = '/logo.png';
      }
      let settingsMigrated = false;
      if (!merged.storeName || merged.storeName === 'TOP STORE' || merged.storeName === 'توب ستور') {
        merged.storeName = 'Darp';
        settingsMigrated = true;
      }
      if (merged.announcement && /TOP STORE|توب ستور/.test(merged.announcement)) {
        merged.announcement = merged.announcement.replace(/TOP STORE|توب ستور/g, 'Darp');
        settingsMigrated = true;
      }
      LocalStore.saveSettings(merged);
      if (settingsMigrated && getAdminToken()) {
        fetch('/api/settings', {
          method: 'PUT',
          headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(merged),
        }).catch((err) => {
          recordMutationFailure('getSettings.migrateServer', err);
        });
        FirebaseStore.saveSettings(merged).catch((err) => {
          recordMutationFailure('getSettings.migrateFirestore', err);
        });
      }
      return merged;
    } catch {
      // Fallback
    }
    return LocalStore.getSettings();
  },

  async updateSettings(settings: StoreSettings): Promise<StoreSettings> {
    const withTimestamp = {
      ...settings,
      updatedAt: new Date().toISOString(),
    };
    LocalStore.saveSettings(withTimestamp);
    const [serverRes, cloudRes] = await Promise.allSettled([
      fetch('/api/settings', {
        method: 'PUT',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(withTimestamp),
      }),
      FirebaseStore.saveSettings(withTimestamp),
    ]);
    if (serverRes.status === 'rejected') {
      recordMutationFailure('updateSettings.server', serverRes.reason);
    }
    if (cloudRes.status === 'rejected') {
      recordMutationFailure('updateSettings.firestore', cloudRes.reason);
    }
    return withTimestamp;
  },

  async getAdminAuthStatus(): Promise<{
    configured: boolean;
    envConfigured: boolean;
    runtime?: string;
  }> {
    try {
      const res = await fetch('/api/auth/status', { cache: 'no-store' });
      if (!res.ok) {
        return { configured: true, envConfigured: false };
      }
      const data = await res.json().catch(() => null);
      if (data && typeof data.configured === 'boolean') {
        return {
          configured: data.configured,
          envConfigured: Boolean(data.envConfigured),
          runtime: typeof data.runtime === 'string' ? data.runtime : undefined,
        };
      }
    } catch {
      // Default safely to standard login screen if status check fails transiently
    }
    return { configured: true, envConfigured: false };
  },

  async setupAdmin(email: string, password: string): Promise<AdminUser> {
    const inputEmail = email.trim().toLowerCase();
    const inputPass = password.trim();

    if (!inputEmail || !inputPass || inputPass.length < 8) {
      throw new Error('يرجى إدخال البريد الإلكتروني وكلمة مرور لا تقل عن 8 خانات.');
    }

    let res: Response;
    try {
      res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inputEmail, password: inputPass }),
      });
    } catch {
      throw new Error(
        'تعذر الاتصال بخادم المصادقة. تأكد من اتصالك بالإنترنت وتشغيل واجهة API ثم أعد المحاولة.'
      );
    }

    const data = await res.json().catch(() => null);
    if (res.ok && data?.success && data?.token) {
      const user: AdminUser = {
        id: data.user?.id || 'admin-01',
        email: data.user?.email || inputEmail,
        name: data.user?.name || 'مالك ومدير Darp',
        role: 'admin',
        token: data.token,
      };
      LocalStore.setAdminAuth(user);
      return user;
    }

    if (res.status >= 500 && !data?.error) {
      throw new Error(
        `تعذر إتمام تهيئة الإدارة بسبب خطأ في خادم API (${res.status}). تأكد من إعدادات النشر ومتغيرات البيئة.`
      );
    }

    throw new Error(data?.error || 'تعذر تهيئة حساب الإدارة.');
  },

  async loginAdmin(email: string, password: string): Promise<AdminUser> {
    const inputEmail = email.trim().toLowerCase();
    const inputPass = password;

    if (!inputEmail || !inputPass) {
      throw new Error('البريد الإلكتروني وكلمة المرور مطلوبة');
    }

    let res: Response;
    try {
      res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inputEmail, password: inputPass }),
      });
    } catch {
      throw new Error(
        'تعذر الاتصال بخادم المصادقة. تأكد من اتصالك بالإنترنت وعمل واجهة /api/auth/login ثم أعد المحاولة.'
      );
    }

    const data = await res.json().catch(() => null);

    if (res.ok && data?.success && data?.token) {
      const user: AdminUser = {
        id: data.user?.id || 'admin-01',
        email: data.user?.email || inputEmail,
        name: data.user?.name || 'مالك ومدير Darp',
        role: 'admin',
        token: data.token,
      };
      LocalStore.setAdminAuth(user);
      return user;
    }

    if (res.status >= 500 && !data?.error) {
      throw new Error(
        `خادم المصادقة غير متاح حالياً (HTTP ${res.status}). يرجى التحقق من نشر الخادم ومتغيرات البيئة.`
      );
    }

    throw new Error(data?.error || 'البريد الإلكتروني أو كلمة المرور غير صحيحة');
  },

  async changeAdminPassword(params: {
    currentPassword: string;
    newPassword: string;
    newEmail?: string;
  }): Promise<{ success: boolean; message: string }> {
    if (!params.currentPassword) {
      throw new Error('يرجى إدخال كلمة المرور الحالية');
    }
    if (!params.newPassword || params.newPassword.trim().length < 8) {
      throw new Error('كلمة المرور الجديدة يجب ألا تقل عن 8 خانات للأمان');
    }

    await this.ensureServerAdminSession().catch(() => null);
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        currentPassword: params.currentPassword,
        newPassword: params.newPassword.trim(),
        newEmail: params.newEmail?.trim().toLowerCase(),
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'تعذر تحديث كلمة المرور على الخادم');
    }

    const currentAdmin = LocalStore.getAdminAuth();
    if (currentAdmin) {
      LocalStore.setAdminAuth({
        ...currentAdmin,
        email: data.user?.email || params.newEmail?.trim().toLowerCase() || currentAdmin.email,
        name: data.user?.name || currentAdmin.name,
        token: data.token || currentAdmin.token,
      });
    }

    return {
      success: true,
      message: data.message || 'تم تحديث كلمة المرور وبيانات الحساب بنجاح',
    };
  },

  async logoutAdmin(): Promise<void> {
    if (getAdminToken()) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
      }).catch(() => {});
    }
    LocalStore.setAdminAuth(null);
    await signOutFirebaseAdmin();
  },

  getAdminUser(): AdminUser | null {
    return LocalStore.getAdminAuth();
  },

  getCurrentAdmin(): AdminUser | null {
    return LocalStore.getAdminAuth();
  },

  getCloudSyncState(): {
    isCloudConnected: boolean;
    email: string | null;
    pendingCount: number;
    lastError: string | null;
  } {
    const ok = hasVerifiedFirebaseAdminAuth();
    const current = LocalStore.getAdminAuth();
    return {
      isCloudConnected: ok,
      email: ok ? current?.email || null : null,
      pendingCount: readPendingCloudIds().length,
      lastError: lastCloudSyncErrorMessage,
    };
  },

  getPendingCloudSyncCount(): number {
    return readPendingCloudIds().length;
  },

  getLastCloudSyncError(): string | null {
    return lastCloudSyncErrorMessage;
  },

  getFirebaseEnvIdentity() {
    return FIREBASE_ENV_IDENTITY;
  },

  /**
   * Verify that the Admin UI and the Tracking Server point to the EXACT same
   * Firebase Project ID and Firestore Database ID (blocks accidental cross-project writes).
   */
  async verifyEnvironmentAlignment(): Promise<EnvironmentAlignmentResult> {
    const client = { ...FIREBASE_ENV_IDENTITY };
    try {
      const res = await fetch('/api/health', { method: 'GET' });
      if (!res.ok) {
        return { aligned: true, serverReachable: false, client };
      }
      const data = await res.json().catch(() => null);
      const srvFb = data?.firebase;
      if (!srvFb || !srvFb.projectId) {
        return { aligned: true, serverReachable: true, client };
      }
      const server = {
        projectId: String(srvFb.projectId),
        firestoreDatabaseId: String(srvFb.firestoreDatabaseId || '(default)'),
        authDomain: srvFb.authDomain ? String(srvFb.authDomain) : undefined,
        firestoreReachable: Boolean(srvFb.reachable),
      };
      if (server.projectId !== client.projectId) {
        return {
          aligned: false,
          serverReachable: true,
          client,
          server,
          mismatchReason: `اختلاف Firebase Project ID: الواجهة تستخدم (${client.projectId}) بينما الخادم يستخدم (${server.projectId}).`,
        };
      }
      if (server.firestoreDatabaseId !== client.firestoreDatabaseId) {
        return {
          aligned: false,
          serverReachable: true,
          client,
          server,
          mismatchReason: `اختلاف Firestore Database ID: الواجهة تستخدم (${client.firestoreDatabaseId}) بينما الخادم يستخدم (${server.firestoreDatabaseId}).`,
        };
      }
      return { aligned: true, serverReachable: true, client, server };
    } catch {
      return { aligned: true, serverReachable: false, client };
    }
  },

  getShipmentSyncRecord(shipmentId: string): ShipmentSyncRecord | null {
    if (!shipmentId) return null;
    const map = readSyncStateMap();
    if (map[shipmentId]) return map[shipmentId];
    const pending = readPendingCloudIds();
    if (pending.includes(shipmentId)) {
      return {
        shipmentId,
        state: 'local_only',
        syncVersion: 1,
        updatedAt: '',
        verifiedReadBack: false,
        publicLookupVerified: false,
      };
    }
    return null;
  },

  getAllShipmentSyncRecords(): Record<string, ShipmentSyncRecord> {
    return readSyncStateMap();
  },

  getRecentMutationFailures(): MutationFailureRecord[] {
    return getRecentMutationFailures();
  },

  clearMutationFailures(): void {
    clearMutationFailures();
  },

  getLastMigrationReport(): MigrationReport | null {
    return readLastMigrationReport();
  },

  getLastMigrationBackupJson(): string | null {
    return readLastMigrationBackupJson();
  },

  hasResumableMigration(): boolean {
    const cp = getMigrationCheckpoint();
    return Boolean(cp && cp.completedIds.length > 0);
  },

  async runSafeCloudMigration(options?: {
    resume?: boolean;
    targetTrackingNumber?: string;
  }): Promise<MigrationReport> {
    let extraLocalShipments: Shipment[] = [];
    let extraLocalCustomers: Customer[] = [];
    if (getAdminToken()) {
      await this.ensureServerAdminSession().catch(() => null);
      const [sRes, cRes] = await Promise.allSettled([
        fetch('/api/shipments', { headers: getAdminAuthHeaders() }).then((r) => (r.ok ? r.json() : [])),
        fetch('/api/customers', { headers: getAdminAuthHeaders() }).then((r) => (r.ok ? r.json() : [])),
      ]);
      if (sRes.status === 'fulfilled' && Array.isArray(sRes.value)) extraLocalShipments = sRes.value;
      if (cRes.status === 'fulfilled' && Array.isArray(cRes.value)) extraLocalCustomers = cRes.value;
    }

    const report = await runSafeLocalToCloudMigration({
      resume: options?.resume,
      targetTrackingNumber: options?.targetTrackingNumber,
      extraLocalShipments,
      extraLocalCustomers,
      onShipmentStateChange: (shipmentId, state, meta) => {
        setShipmentSyncRecord(shipmentId, state, {
          syncVersion: meta?.syncVersion,
          lastSyncOpId: meta?.operationId,
          verifiedReadBack: state === 'published' || state === 'cloud_saved',
          publicLookupVerified: state === 'published',
          error: meta?.error ?? null,
        });
        if (state === 'published') {
          clearPendingCloudShipment(shipmentId);
        } else if (state === 'failed' || state === 'cloud_saved') {
          markPendingCloudShipment(shipmentId);
        }
      },
    });

    if (report.failedIds.length > 0) {
      writePendingCloudIds(report.failedIds);
      lastCloudSyncErrorMessage = report.errors[0] || `فشل ترحيل (${report.failed}) شحنة.`;
    } else if (report.totalRead > 0 && report.errors.length === 0) {
      writePendingCloudIds([]);
      lastCloudSyncErrorMessage = null;
    }
    return report;
  },

  getSyncQueueStats() {
    return readSyncQueueStats();
  },

  async flushPendingCloudSync(options?: {
    batchSize?: number;
    forceRetryFailed?: boolean;
  }): Promise<{ synced: number; remaining: number }> {
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    if (isOnline) {
      wakeOfflineDeferredSyncEntries();
    }
    const pendingIds = readPendingCloudIds();
    if (pendingIds.length === 0) return { synced: 0, remaining: 0 };
    if (!hasVerifiedFirebaseAdminAuth()) {
      return { synced: 0, remaining: pendingIds.length };
    }

    const deletedSet = new Set(LocalStore.getDeletedShipmentIds());
    const allShipments = LocalStore.getShipments().filter((s) => s && s.id && !deletedSet.has(s.id));
    const byId = new Map(allShipments.map((s) => [s.id, s]));
    const notifs = LocalStore.getNotifications();
    const settings = LocalStore.getSettings();

    const drainRes = await drainSyncQueueBatch(
      async (entry) => {
        if (deletedSet.has(entry.shipmentId)) {
          return { ok: true };
        }
        const ship = byId.get(entry.shipmentId);
        if (!ship) {
          return { ok: true };
        }
        try {
          const ok = await FirebaseStore.saveShipment(ship, {
            allShipments,
            events: LocalStore.getEvents(ship.id),
            notifications: notifs,
            settings,
          });
          if (ok) {
            lastCloudSyncErrorMessage = null;
            return { ok: true };
          }
          return { ok: false, error: new Error('Cloud save returned false') };
        } catch (err) {
          lastCloudSyncErrorMessage = formatCloudError(err);
          return { ok: false, error: err };
        }
      },
      {
        batchSize: options?.batchSize ?? 5,
        forceRetryFailed: options?.forceRetryFailed,
        isOnline,
      }
    );

    return { synced: drainRes.synced, remaining: drainRes.remainingPending };
  },

  onCloudAuthChange(callback: (isVerifiedAdmin: boolean, email: string | null) => void): () => void {
    return onFirebaseAdminAuthChange(callback);
  },

  async signInCloudAdminWithGoogle(): Promise<AdminUser> {
    const cloudUser = await signInAdminWithGoogle();
    const idToken = await getFirebaseAdminIdToken();
    const current = LocalStore.getAdminAuth();

    let serverToken = current?.token && current.token.includes('.') ? current.token : '';
    let serverUserName = current?.name || cloudUser.name || 'مالك ومدير Darp';

    if (idToken) {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success && data?.token) {
          serverToken = data.token;
          if (data.user?.name) serverUserName = data.user.name;
        }
      } catch {
        // Cloud auth remains active; server sync retries on next verification
      }
    }

    const user: AdminUser = {
      id: current?.id || 'admin-01',
      email: cloudUser.email,
      name: serverUserName,
      role: 'admin',
      token: serverToken,
    };
    LocalStore.setAdminAuth(user);
    return user;
  },

  async pushAllDataToCloud(): Promise<{
    cloudSynced: boolean;
    shipmentsCount: number;
    customersCount: number;
    message: string;
  }> {
    if (!FirebaseStore.hasVerifiedFirebaseAdminAuth()) {
      return {
        cloudSynced: false,
        shipmentsCount: 0,
        customersCount: 0,
        message: 'يرجى تسجيل الدخول بحساب Google الإداري أولاً لتفعيل المزامنة السحابية للجميع.',
      };
    }

    await this.ensureServerAdminSession().catch(() => null);

    // 1. Merge deleted shipment tombstones
    const deletedSet = new Set<string>(LocalStore.getDeletedShipmentIds());
    const [serverDeletedRes, cloudDeletedRes] = await Promise.allSettled([
      fetch('/api/shipments/deleted-ids', { headers: getAdminAuthHeaders() }).then((r) => (r.ok ? r.json() : null)),
      FirebaseStore.getDeletedShipmentIds(),
    ]);
    if (serverDeletedRes.status === 'fulfilled' && Array.isArray(serverDeletedRes.value?.deletedIds)) {
      serverDeletedRes.value.deletedIds.forEach((id: string) => deletedSet.add(id));
    }
    if (cloudDeletedRes.status === 'fulfilled' && Array.isArray(cloudDeletedRes.value)) {
      cloudDeletedRes.value.forEach((id: string) => deletedSet.add(id));
    }
    deletedSet.forEach((id) => LocalStore.markShipmentDeleted(id));

    // 2. Collect shipments from Local + Express + Firestore
    const [serverShipsRes, cloudShipsRes, serverCustsRes, cloudCustsRes] = await Promise.allSettled([
      fetch('/api/shipments', { headers: getAdminAuthHeaders() }).then((r) => (r.ok ? r.json() : [])),
      FirebaseStore.getAllShipments(),
      fetch('/api/customers', { headers: getAdminAuthHeaders() }).then((r) => (r.ok ? r.json() : [])),
      FirebaseStore.getAllCustomers(),
    ]);

    const shipMap = new Map<string, Shipment>();
    const mergeShip = (s: Shipment) => {
      if (!s || !s.id || !s.trackingNumber || deletedSet.has(s.id)) return;
      const existing = shipMap.get(s.id);
      if (!existing) {
        shipMap.set(s.id, s);
      } else {
        const curTs = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
        const nextTs = new Date(s.updatedAt || s.createdAt || 0).getTime();
        if (nextTs >= curTs) shipMap.set(s.id, s);
      }
    };

    LocalStore.getShipments().forEach(mergeShip);
    if (serverShipsRes.status === 'fulfilled' && Array.isArray(serverShipsRes.value)) {
      serverShipsRes.value.forEach(mergeShip);
    }
    if (cloudShipsRes.status === 'fulfilled' && Array.isArray(cloudShipsRes.value)) {
      cloudShipsRes.value.forEach(mergeShip);
    }

    const mergedShipments = Array.from(shipMap.values());
    LocalStore.saveShipments(mergedShipments);

    // 3. Collect events & notifications & settings
    const allEvents = LocalStore.getEvents();
    const eventsByShipment: Record<string, ShipmentEvent[]> = {};
    for (const evt of allEvents) {
      if (!evt || !evt.shipmentId) continue;
      if (!eventsByShipment[evt.shipmentId]) eventsByShipment[evt.shipmentId] = [];
      eventsByShipment[evt.shipmentId].push(evt);
    }
    const allNotifs = LocalStore.getNotifications();
    const currentSettings = LocalStore.getSettings();

    // 4. Collect and deduplicate all customers
    const custMap = new Map<string, Customer>();
    const addCust = (c: Customer) => {
      if (!c || (!c.id && !c.phone)) return;
      const cleanPh = cleanPhoneNumber(c.phone || '');
      const key = cleanPh || c.id;
      const prev = custMap.get(key);
      if (!prev) {
        custMap.set(key, c);
      } else {
        custMap.set(key, {
          ...prev,
          ...c,
          name: c.name || prev.name,
          phone: c.phone || prev.phone,
        });
      }
    };

    LocalStore.getCustomers().forEach(addCust);
    if (serverCustsRes.status === 'fulfilled' && Array.isArray(serverCustsRes.value)) {
      serverCustsRes.value.forEach(addCust);
    }
    if (cloudCustsRes.status === 'fulfilled' && Array.isArray(cloudCustsRes.value)) {
      cloudCustsRes.value.forEach(addCust);
    }
    for (const s of mergedShipments) {
      if (s.phone && s.customerName) {
        addCust({
          id: s.customerId || `cust-${cleanPhoneNumber(s.phone).slice(-6) || '1'}`,
          name: s.customerName,
          phone: s.phone,
          address: s.orderLocation || s.destination || '',
          createdAt: s.createdAt,
          lastShipment: s.trackingNumber,
        });
      }
      if (Array.isArray(s.additionalCustomers)) {
        for (const ac of s.additionalCustomers) {
          if (ac?.phone && ac?.name) {
            addCust({
              id: ac.id || `cust-${cleanPhoneNumber(ac.phone).slice(-6) || '2'}`,
              name: ac.name,
              phone: ac.phone,
              address: ac.orderLocation || ac.deliveryAddress || s.destination || '',
              createdAt: s.createdAt,
              lastShipment: s.trackingNumber,
            });
          }
        }
      }
    }
    const mergedCustomers = Array.from(custMap.values());
    LocalStore.saveAllCustomers(mergedCustomers);

    // 5. Push critical shipments FIRST so auxiliary writes never starve the Firestore write stream
    const [batchShipRes] = await Promise.allSettled([
      FirebaseStore.syncBatchShipments(mergedShipments, {
        eventsByShipment,
        notifications: allNotifs,
        settings: currentSettings,
      }),
      fetch('/api/shipments/sync', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ shipments: mergedShipments }),
      }),
    ]);

    // 6. Push auxiliary metadata/collections after shipments finish draining
    const rewards = LocalStore.getRewards();
    const ledger = LocalStore.getPointsLedger();
    const redemptions = LocalStore.getRedemptions();
    const referrals = LocalStore.getReferrals();
    const loyaltySettings = LocalStore.getLoyaltySettings();

    await Promise.allSettled([
      FirebaseStore.syncBatchCustomers(mergedCustomers),
      FirebaseStore.saveSettings(currentSettings),
      FirebaseStore.saveLoyaltySettings(loyaltySettings),
    ]);
    await Promise.allSettled([
      ...rewards.map((r) => FirebaseStore.saveReward(r)),
      ...ledger.slice(0, 50).map((e) => FirebaseStore.savePointsLedgerEntry(e)),
      ...redemptions.slice(0, 50).map((r) => FirebaseStore.saveRedemption(r)),
      ...referrals.slice(0, 50).map((r) => FirebaseStore.saveReferral(r)),
    ]);

    if (batchShipRes.status !== 'fulfilled') {
      lastCloudSyncErrorMessage = formatCloudError(batchShipRes.reason);
      return {
        cloudSynced: false,
        shipmentsCount: 0,
        customersCount: 0,
        message: `تعذرت المزامنة مع السحابة: ${lastCloudSyncErrorMessage}`,
      };
    }

    const summary = batchShipRes.value;
    if (summary.shipmentsFailed > 0 || summary.publicDocsFailed > 0) {
      writePendingCloudIds(summary.failedShipmentIds);
      const firstErr = summary.errors[0] ? formatCloudError(new Error(summary.errors[0])) : 'خطأ غير محدد في الكتابة.';
      lastCloudSyncErrorMessage = firstErr;
      return {
        cloudSynced: false,
        shipmentsCount: summary.shipmentsSaved,
        customersCount: mergedCustomers.length,
        message: `تم رفع (${summary.shipmentsSaved}) شحنة وفشل رفع (${summary.shipmentsFailed}) شحنة / (${summary.publicDocsFailed}) سجل تتبع عام: ${firstErr}`,
      };
    }

    writePendingCloudIds([]);
    lastCloudSyncErrorMessage = null;

    return {
      cloudSynced: true,
      shipmentsCount: summary.shipmentsSaved,
      customersCount: mergedCustomers.length,
      message: `تمت المزامنة الفعلية لـ (${summary.shipmentsSaved}) شحنة ونشر (${summary.publicDocsWritten}) سجل تتبع عام للعملاء بنجاح!`,
    };
  },

  /**
   * Send prompt to Gemini AI Assistant with contextual shipment details
   */
  async askAIAssistant(params: {
    message: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
    currentShipment?: Shipment | null;
    settings?: StoreSettings | null;
  }): Promise<string> {
    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });

      const data = await response.json().catch(() => null);
      if (response.status === 429 && data?.error) {
        return data.error;
      }
      if (!response.ok) {
        throw new Error(data?.error || 'فشل الاتصال بمساعد الذكاء الاصطناعي');
      }

      return data?.reply || 'أهلاً بك! كيف يمكنني مساعدتك اليوم بخصوص شحنات Darp؟';
    } catch (error) {
      console.error('Error contacting AI Assistant:', error);
      return 'مرحباً بك! أنا مساعد Darp اللوجستي الذكي. يسعدني الإجابة عن مواعيد الشحن، مراحل التتبع، أو التخليص الجمركي.';
    }
  },

  // ==========================================
  // Customers Directory
  // ==========================================
  async getCustomers(search?: string): Promise<Customer[]> {
    const customerMap = new Map<string, Customer>();

    // 1. LocalStore cache immediately (0ms)
    try {
      const local = LocalStore.getCustomers();
      for (const c of local) {
        if (!c) continue;
        const key = cleanPhoneNumber(c.phone) || c.id;
        if (key) customerMap.set(key, { ...c });
      }
    } catch {}

    // 2. Fetch from central server
    if (getAdminToken()) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1800);
        const res = await fetch(`/api/customers${search ? `?search=${encodeURIComponent(search)}` : ''}`, {
          signal: controller.signal,
          headers: getAdminAuthHeaders(),
        });
        clearTimeout(timer);
      if (res.ok) {
        const serverCustomers: Customer[] = await res.json();
        if (Array.isArray(serverCustomers)) {
          for (const c of serverCustomers) {
            if (!c) continue;
            const key = cleanPhoneNumber(c.phone) || c.id;
            if (key) {
              const existing = customerMap.get(key);
              if (!existing) {
                customerMap.set(key, { ...c });
              } else {
                customerMap.set(key, { ...existing, ...c });
              }
            }
          }
        }
      }
      } catch (e) {
        console.warn('Fallback getCustomers from server:', e);
      }
    }

    // 3. Fetch from Cloud Firestore (Admin only)
    if (getAdminToken()) {
      try {
        const timeoutPromise = new Promise<Customer[]>((res) => setTimeout(() => res([]), 1800));
        const cloudCustomers = await Promise.race([FirebaseStore.getAllCustomers(), timeoutPromise]);
        if (Array.isArray(cloudCustomers)) {
          for (const c of cloudCustomers) {
            if (!c) continue;
            const key = cleanPhoneNumber(c.phone) || c.id;
            if (key) {
              const existing = customerMap.get(key);
              if (!existing) {
                customerMap.set(key, { ...c });
              } else {
                customerMap.set(key, { ...existing, ...c });
              }
            }
          }
        }
      } catch {}
    }

    // 4. Ensure all customers from shipments are captured
    try {
      const shipments = LocalStore.getShipments();
      for (const s of shipments) {
        if (s.phone && s.customerName) {
          const key = cleanPhoneNumber(s.phone) || s.phone;
          if (!customerMap.has(key)) {
            customerMap.set(key, {
              id: s.customerId || `cust-${key.slice(-6)}`,
              name: s.customerName,
              phone: s.phone,
              address: s.destination || '',
              createdAt: s.createdAt || new Date().toISOString(),
              lastShipment: s.trackingNumber,
              totalShipments: 1,
              totalAmount: s.totalAmount || 0,
              totalPaid: s.paidAmount || 0,
              totalRemaining: s.remainingAmount || 0,
            });
          }
        }
        if (s.additionalCustomers && Array.isArray(s.additionalCustomers)) {
          for (const ac of s.additionalCustomers) {
            if (ac.phone && ac.name) {
              const key = cleanPhoneNumber(ac.phone) || ac.phone;
              const acTot = Number(ac.totalAmount ?? ac.originalOrderPrice ?? 0);
              const acPaid = Number(ac.paidAmount ?? 0);
              const acRem =
                ac.remainingAmount !== undefined
                  ? Number(ac.remainingAmount)
                  : Math.max(0, acTot - acPaid);
              const existing = customerMap.get(key);
              if (!existing) {
                customerMap.set(key, {
                  id: ac.id || `cust-${key.slice(-6)}`,
                  name: ac.name,
                  phone: ac.phone,
                  address: ac.orderLocation || ac.deliveryAddress || s.destination || '',
                  createdAt: s.createdAt || new Date().toISOString(),
                  lastShipment: s.trackingNumber,
                  totalShipments: 1,
                  totalAmount: acTot,
                  totalPaid: acPaid,
                  totalRemaining: acRem,
                });
              } else {
                existing.totalShipments = (existing.totalShipments || 0) + 1;
                if (!existing.lastShipment) existing.lastShipment = s.trackingNumber;
                if (!existing.address && (ac.orderLocation || s.destination)) {
                  existing.address = ac.orderLocation || s.destination;
                }
                existing.totalAmount = (existing.totalAmount || 0) + acTot;
                existing.totalPaid = (existing.totalPaid || 0) + acPaid;
                existing.totalRemaining = (existing.totalRemaining || 0) + acRem;
              }
            }
          }
        }
      }
    } catch {}

    const allCustomers = Array.from(customerMap.values());
    if (allCustomers.length > 0) {
      LocalStore.saveAllCustomers(allCustomers);
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      const cleanQ = cleanPhoneNumber(q);
      const cleanTrackQ = cleanTrackingNumber(q);
      return allCustomers.filter((c) => {
        if (c.name && c.name.toLowerCase().includes(q)) return true;
        if (cleanQ && (cleanPhoneNumber(c.phone).includes(cleanQ) || isPhoneMatching(c.phone, cleanQ))) return true;
        if (cleanTrackQ && c.lastShipment && cleanTrackingNumber(c.lastShipment).includes(cleanTrackQ)) return true;
        if (c.address && c.address.toLowerCase().includes(q)) return true;
        return false;
      });
    }

    return allCustomers;
  },

  async getCustomerDetails(id: string): Promise<{ customer: Customer; shipments: Shipment[] } | null> {
    try {
      const res = await fetch(`/api/customers/${encodeURIComponent(id)}`, {
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (e) {
      console.warn('Fallback getCustomerDetails:', e);
    }
    const customer = LocalStore.getCustomers().find((c) => c.id === id);
    if (!customer) return null;
    const shipments = LocalStore.getShipments().filter(
      (s) =>
        s.customerId === id ||
        isPhoneMatching(s.phone, customer.phone) ||
        Boolean(
          s.additionalCustomers?.some(
            (ac) => ac.id === id || isPhoneMatching(ac.phone, customer.phone)
          )
        )
    );
    return { customer, shipments };
  },

  async saveCustomer(customer: Customer): Promise<Customer> {
    LocalStore.saveCustomer(customer);

    // Save to Cloud Firestore
    FirebaseStore.saveCustomer(customer).catch((err) => {
      console.warn('FirebaseStore.saveCustomer error:', err);
    });

    // Save to central server
    try {
      const res = await fetch('/api/customers', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(customer),
      });
      if (res.ok) {
        const saved = await res.json();
        LocalStore.saveCustomer(saved);
        return saved;
      }
    } catch (e) {
      console.warn('Server save customer error:', e);
    }
    return customer;
  },

  async deleteCustomer(idOrPhone: string): Promise<boolean> {
    LocalStore.deleteCustomer(idOrPhone);

    // Delete from Cloud Firestore
    FirebaseStore.deleteCustomer(idOrPhone).catch((err) => {
      console.warn('FirebaseStore.deleteCustomer error:', err);
    });

    // Delete from central server
    try {
      await fetch(`/api/customers/${encodeURIComponent(idOrPhone)}`, {
        method: 'DELETE',
        headers: getAdminAuthHeaders(),
      });
    } catch {}
    return true;
  },

  // ==========================================
  // Delivery Agents
  // ==========================================
  async getAgents(): Promise<DeliveryAgent[]> {
    try {
      const res = await fetch('/api/agents');
      if (res.ok) {
        return await res.json();
      }
    } catch {}
    return LocalStore.getAgents();
  },

  async saveAgent(agent: DeliveryAgent): Promise<DeliveryAgent> {
    return LocalStore.saveAgent(agent);
  },

  // ==========================================
  // Audit Logs
  // ==========================================
  async getAuditLogs(targetId?: string): Promise<AuditLog[]> {
    try {
      const url = targetId ? `/api/audit-logs?targetId=${encodeURIComponent(targetId)}` : '/api/audit-logs';
      const res = await fetch(url, {
        headers: getAdminAuthHeaders(),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {}
    const logs = LocalStore.getAuditLogs();
    return targetId ? logs.filter((l) => l.targetId === targetId) : logs;
  },

  // ==========================================
  // TOP POINTS Loyalty Engine API Methods
  // ==========================================

  /**
   * Automatically and idempotently award loyalty points when a shipment or customer parcel is delivered.
   * Ensures points are NEVER awarded twice for the same delivery.
   * Also verifies and unlocks referral bonuses if this is the customer's first completed delivery!
   */
  async awardDeliveryPointsIfEligible(
    shipment: Shipment,
    targetCustomerIdOrPhone?: string
  ): Promise<{ awarded: boolean; pointsAwarded: number; entries: PointsLedgerEntry[] }> {
    const settings = LocalStore.getLoyaltySettings();
    if (!settings.enabled) {
      return { awarded: false, pointsAwarded: 0, entries: [] };
    }

    const ledger = LocalStore.getPointsLedger();
    const customers = LocalStore.getCustomers();
    const referrals = LocalStore.getReferrals();
    const awardedEntries: PointsLedgerEntry[] = [];
    let totalPointsAwarded = 0;

    interface Candidate {
      id?: string;
      orderId?: string;
      name: string;
      phone: string;
      piecesCount?: number;
    }
    const candidates: Candidate[] = [];

    // Strict delivery rule: ONLY actual delivery (status === 'completed' or explicit isDelivered === true) grants points — never Stage 8 'current'
    const isMasterDelivered = shipment.status === 'completed';
    const primaryOverride = shipment.primaryOrderOverride?.isExceptionalOverride
      ? shipment.primaryOrderOverride
      : undefined;
    const isPrimaryDelivered = primaryOverride
      ? Boolean(primaryOverride.isDelivered === true || primaryOverride.status === 'completed')
      : isMasterDelivered;

    if (isPrimaryDelivered && shipment.phone) {
      candidates.push({
        id: shipment.customerId || 'primary',
        orderId: primaryOverride?.orderId || shipment.orderId || `ord-${shipment.id}-primary`,
        name: shipment.customerName || 'عميلة Darp',
        phone: shipment.phone,
        piecesCount: shipment.piecesCount,
      });
    }

    if (shipment.additionalCustomers && Array.isArray(shipment.additionalCustomers)) {
      for (const sub of shipment.additionalCustomers) {
        const excludedSub =
          shouldSmartExcludeCustomer(sub).exclude ||
          sub.status === 'delayed' ||
          sub.status === 'paused';
        const isSubDelivered = Boolean(
          sub.isDelivered === true ||
            sub.status === 'completed' ||
            (isMasterDelivered && !excludedSub)
        );
        if (isSubDelivered && sub.phone) {
          candidates.push({
            id: sub.id,
            orderId: sub.orderId || `ord-${shipment.id}-${sub.id}`,
            name: sub.name,
            phone: sub.phone,
            piecesCount: sub.itemsCount || shipment.piecesCount,
          });
        }
      }
    }

    const targetFilterClean = targetCustomerIdOrPhone ? cleanPhoneNumber(targetCustomerIdOrPhone) : '';
    const filteredCandidates = targetCustomerIdOrPhone
      ? candidates.filter((c) => {
          if (c.id === targetCustomerIdOrPhone || c.orderId === targetCustomerIdOrPhone) return true;
          const cClean = cleanPhoneNumber(c.phone);
          if (targetFilterClean && cClean && (targetFilterClean === cClean || targetFilterClean.endsWith(cClean) || cClean.endsWith(targetFilterClean))) {
            return true;
          }
          return false;
        })
      : candidates;

    const seenOrderKeys = new Set<string>();
    const uniqueCandidates: Candidate[] = [];
    for (const cand of filteredCandidates) {
      const cClean = cleanPhoneNumber(cand.phone);
      const orderKey = `${cClean}::${cand.orderId || cand.id || 'primary'}`;
      if (cClean && !seenOrderKeys.has(orderKey)) {
        seenOrderKeys.add(orderKey);
        uniqueCandidates.push(cand);
      }
    }

    for (const cand of uniqueCandidates) {
      const alreadyAwarded = isDeliveryRewardAlreadyAwarded(
        shipment.id,
        cand.phone || cand.id || '',
        ledger,
        cand.orderId
      );
      if (alreadyAwarded) {
        continue;
      }

      const candClean = cleanPhoneNumber(cand.phone);
      let customer = customers.find((c) => {
        if (cand.id && c.id === cand.id) return true;
        const cPhoneClean = cleanPhoneNumber(c.phone);
        return candClean && cPhoneClean && (candClean === cPhoneClean || candClean.endsWith(cPhoneClean) || cPhoneClean.endsWith(candClean));
      });

      if (!customer) {
        customer = {
          id: cand.id || `cust-${candClean.slice(-6)}`,
          name: cand.name || 'عميلة Darp',
          phone: cand.phone,
          createdAt: new Date().toISOString(),
          lifetimePoints: 0,
          availablePoints: 0,
          usedPoints: 0,
          tier: 'bronze',
          referralCode: generateCustomerReferralCode(cand.name, cand.phone),
        };
        LocalStore.saveCustomer(customer);
        await FirebaseStore.saveCustomer(customer).catch((err) => {
          recordMutationFailure('loyalty.saveCustomer', err, { targetId: customer?.id });
        });
      } else if (!customer.referralCode) {
        customer.referralCode = generateCustomerReferralCode(customer.name, customer.phone);
        LocalStore.saveCustomer(customer);
      }

      const breakdown = calculateDeliveryPointsBreakdown(shipment, customer, settings, cand.piecesCount);

      const entryId = `ledger-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      const ledgerEntry: PointsLedgerEntry & { orderId?: string } = {
        id: entryId,
        customerId: customer.id,
        customerPhone: customer.phone,
        customerName: customer.name,
        type: 'delivery_reward',
        points: breakdown.totalPoints,
        status: 'available',
        source: 'shipment',
        shipmentId: shipment.id,
        ...(cand.orderId ? { orderId: cand.orderId } : {}),
        trackingNumber: shipment.trackingNumber,
        piecesCount: breakdown.piecesCount,
        pointsPerPiece: breakdown.pointsPerPiece,
        description: breakdown.calculationExplanation,
        referenceId: cand.orderId
          ? `delivery-reward-${shipment.id}-${cand.orderId}`
          : `delivery-reward-${shipment.id}-${candClean.slice(-9)}`,
        basePoints: breakdown.basePoints,
        tierBonusPoints: breakdown.tierBonusPoints,
        tierAtTime: breakdown.tier.id,
        createdAt: new Date().toISOString(),
        createdBy: 'system',
      };

      LocalStore.savePointsLedgerEntry(ledgerEntry);
      await FirebaseStore.savePointsLedgerEntry(ledgerEntry).catch((err) => {
        recordMutationFailure('loyalty.savePointsLedgerEntry', err, { targetId: ledgerEntry?.id });
      });
      awardedEntries.push(ledgerEntry);
      totalPointsAwarded += breakdown.totalPoints;

      LocalStore.saveNotification({
        id: `notif-pts-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        shipmentId: shipment.id,
        trackingNumber: shipment.trackingNumber,
        targetCustomerId: cand.id,
        orderId: cand.orderId,
        targetCustomerPhone: cand.phone,
        title: '🎁 نقاط ولاء جديدة في TOP POINTS!',
        message: `مبروك! تم تسليم طلبك (${shipment.trackingNumber}) واحتساب ${breakdown.piecesCount} قطع برصيد +${breakdown.totalPoints} نقطة ولاء جديدة!`,
        type: 'delivery',
        createdAt: new Date().toISOString(),
        isRead: false,
        notificationKey: cand.orderId
          ? `loyalty-${shipment.id}-${cand.orderId}`
          : `loyalty-${shipment.id}-${candClean.slice(-9)}`,
      });

      // Referral Reward Check: Unlock if this is the customer's first delivered shipment
      const matchingRef = referrals.find((r) => {
        if (r.status === 'rewarded') return false;
        const rClean = cleanPhoneNumber(r.referredPhone);
        return candClean && rClean && (candClean === rClean || candClean.endsWith(rClean) || rClean.endsWith(candClean));
      });

      if (matchingRef) {
        const inviterPoints = settings.pointsForReferralInviter || 300;
        const inviteePoints = settings.pointsForReferralInvitee || 100;

        const inviterEntry: PointsLedgerEntry = {
          id: `ledger-ref-inv-${Date.now()}`,
          customerId: matchingRef.referrerCustomerId,
          customerPhone: matchingRef.referrerPhone,
          customerName: matchingRef.referrerName,
          type: 'referral_inviter_bonus',
          points: inviterPoints,
          status: 'available',
          source: 'referral',
          shipmentId: shipment.id,
          trackingNumber: shipment.trackingNumber,
          description: `مكافأة دعوة صديقة (${customer.name}) واستلامها لأول طلب بنجاح 👥`,
          referenceId: `referral-inviter-${matchingRef.id}`,
          createdAt: new Date().toISOString(),
          createdBy: 'system',
        };
        LocalStore.savePointsLedgerEntry(inviterEntry);
        await FirebaseStore.savePointsLedgerEntry(inviterEntry).catch((err) => {
          recordMutationFailure('loyalty.saveInviterPoints', err, { targetId: inviterEntry?.id });
        });

        const inviteeEntry: PointsLedgerEntry = {
          id: `ledger-ref-wel-${Date.now()}`,
          customerId: customer.id,
          customerPhone: customer.phone,
          customerName: customer.name,
          type: 'referral_invitee_bonus',
          points: inviteePoints,
          status: 'available',
          source: 'referral',
          shipmentId: shipment.id,
          trackingNumber: shipment.trackingNumber,
          description: `مكافأة ترحيبية خاصة بأول طلب مستلم عبر دعوة صديقة 🎁`,
          referenceId: `referral-invitee-${matchingRef.id}`,
          createdAt: new Date().toISOString(),
          createdBy: 'system',
        };
        LocalStore.savePointsLedgerEntry(inviteeEntry);
        await FirebaseStore.savePointsLedgerEntry(inviteeEntry).catch((err) => {
          recordMutationFailure('loyalty.saveInviteePoints', err, { targetId: inviteeEntry?.id });
        });

        matchingRef.status = 'rewarded';
        matchingRef.rewardPointsGivenToReferrer = inviterPoints;
        matchingRef.rewardPointsGivenToReferred = inviteePoints;
        matchingRef.firstShipmentId = shipment.id;
        matchingRef.firstShipmentTracking = shipment.trackingNumber;
        matchingRef.deliveredAt = new Date().toISOString();
        matchingRef.rewardedAt = new Date().toISOString();
        LocalStore.saveReferral(matchingRef);
        await FirebaseStore.saveReferral(matchingRef).catch((err) => {
          recordMutationFailure('loyalty.saveReferralRewarded', err, { targetId: matchingRef?.id });
        });
      }
    }

    return {
      awarded: awardedEntries.length > 0,
      pointsAwarded: totalPointsAwarded,
      entries: awardedEntries,
    };
  },

  async getLoyaltyLedger(customerIdOrPhone?: string): Promise<PointsLedgerEntry[]> {
    try {
      const url = customerIdOrPhone
        ? `/api/loyalty/ledger?customerId=${encodeURIComponent(customerIdOrPhone)}`
        : '/api/loyalty/ledger';
      const res = await fetch(url, { headers: getCustomerOrAdminHeaders(customerIdOrPhone) });
      if (res.ok) {
        return await res.json();
      }
    } catch {}
    return LocalStore.getPointsLedger(customerIdOrPhone);
  },

  async savePointsLedgerEntry(entry: PointsLedgerEntry): Promise<PointsLedgerEntry> {
    const saved = LocalStore.savePointsLedgerEntry(entry);
    await FirebaseStore.savePointsLedgerEntry(saved).catch((err) => {
      recordMutationFailure('loyalty.saveManualPoints', err, { targetId: saved?.id });
    });
    return saved;
  },

  async cancelPointsLedgerEntry(id: string, reason: string, adminUser: string = 'مدير النظام'): Promise<boolean> {
    const success = LocalStore.cancelPointsLedgerEntry(id, reason, adminUser);
    return success;
  },

  async getRewards(): Promise<LoyaltyReward[]> {
    try {
      const res = await fetch('/api/loyalty/rewards');
      if (res.ok) {
        return await res.json();
      }
    } catch {}
    return LocalStore.getRewards();
  },

  async saveReward(reward: LoyaltyReward): Promise<LoyaltyReward> {
    const saved = LocalStore.saveReward(reward);
    await FirebaseStore.saveReward(saved).catch((err) => {
      recordMutationFailure('loyalty.saveReward', err, { targetId: saved?.id });
    });
    return saved;
  },

  async deleteReward(id: string): Promise<boolean> {
    const deleted = LocalStore.deleteReward(id);
    await FirebaseStore.deleteReward(id).catch(() => {});
    return deleted;
  },

  async getRedemptions(customerIdOrPhone?: string): Promise<RewardRedemption[]> {
    try {
      const url = customerIdOrPhone
        ? `/api/loyalty/redemptions?customerId=${encodeURIComponent(customerIdOrPhone)}`
        : '/api/loyalty/redemptions';
      const res = await fetch(url, { headers: getCustomerOrAdminHeaders(customerIdOrPhone) });
      if (res.ok) {
        return await res.json();
      }
    } catch {}
    return LocalStore.getRedemptions(customerIdOrPhone);
  },

  async redeemReward(
    customerIdOrPhone: string,
    rewardId: string
  ): Promise<{ success: boolean; redemption?: RewardRedemption; error?: string }> {
    const rewards = LocalStore.getRewards();
    const reward = rewards.find((r) => r.id === rewardId);
    if (!reward) {
      return { success: false, error: 'المكافأة المطلوبة غير موجودة' };
    }
    if (!reward.isActive) {
      return { success: false, error: 'هذه المكافأة غير نشطة حالياً' };
    }

    const customers = LocalStore.getCustomers();
    const cleanPhone = cleanPhoneNumber(customerIdOrPhone);
    let customer = customers.find((c) => {
      if (c.id === customerIdOrPhone) return true;
      const cClean = cleanPhoneNumber(c.phone);
      return cleanPhone && cClean && (cleanPhone === cClean || cleanPhone.endsWith(cClean) || cClean.endsWith(cleanPhone));
    });

    if (!customer) {
      return { success: false, error: 'العميل غير موجود بالنظام' };
    }

    const ledger = LocalStore.getPointsLedger();
    const balance = computeCustomerPointsFromLedger(customer.id, ledger);

    const decision = evaluateRedemptionTransaction({
      availablePoints: balance.availablePoints,
      pointsCost: reward.pointsCost,
    });
    if (!decision.allowed) {
      return {
        success: false,
        error: decision.message,
      };
    }

    const voucherCode = generateRewardVoucherCode();
    const now = new Date().toISOString();

    const redemption: RewardRedemption = {
      id: `red-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      rewardId: reward.id,
      rewardTitle: reward.title,
      customerId: customer.id,
      customerPhone: customer.phone,
      customerName: customer.name,
      pointsSpent: reward.pointsCost,
      voucherCode,
      discountValue: reward.discountValue || 0,
      status: 'active',
      createdAt: now,
    };

    const ledgerDeduction: PointsLedgerEntry = {
      id: `ledger-red-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      customerId: customer.id,
      customerPhone: customer.phone,
      customerName: customer.name,
      type: 'reward_redemption',
      points: -Math.abs(reward.pointsCost),
      status: 'redeemed',
      source: 'reward',
      description: `استبدال مكافأة: ${reward.title} (كود: ${voucherCode})`,
      referenceId: `redemption-${redemption.id}`,
      createdAt: now,
      createdBy: 'customer',
    };

    if (FirebaseStore.hasVerifiedFirebaseAdminAuth()) {
      const txRes = await FirebaseStore.redeemRewardTransactional({
        redemption,
        ledgerEntry: ledgerDeduction,
        availablePoints: balance.availablePoints,
      });
      if (!txRes.ok) {
        return {
          success: false,
          error: txRes.error || 'تعذر تأكيد استبدال المكافأة في قاعدة البيانات السحابية.',
        };
      }
    }

    LocalStore.savePointsLedgerEntry(ledgerDeduction);
    LocalStore.saveRedemption(redemption);

    // Sync redemption to protected server endpoint when customer/admin token is present
    try {
      const headers = getCustomerOrAdminHeaders(customerIdOrPhone, {
        'Content-Type': 'application/json',
      });
      if (headers.Authorization || headers['x-customer-token']) {
        await fetch('/api/loyalty/redemptions', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            rewardId: reward.id,
            customerId: customer.id,
            customerPhone: customer.phone,
          }),
        });
      }
    } catch {
      // Offline fallback remains persisted locally
    }

    LocalStore.saveNotification({
      id: `notif-red-${Date.now()}`,
      shipmentId: 'loyalty',
      title: '🎁 تم استبدال مكافأتك بنجاح!',
      message: `تم استبدال ${reward.pointsCost.toLocaleString()} نقطة مقابل (${reward.title}). كود القسيمة: ${voucherCode}`,
      type: 'system',
      createdAt: now,
      isRead: false,
      deliveryStatus: 'sent',
      sentAt: now,
      notificationKey: `redemption-${redemption.id}`,
    });

    return {
      success: true,
      redemption,
    };
  },

  async getReferrals(referrerCodeOrPhone?: string): Promise<CustomerReferral[]> {
    try {
      const url = referrerCodeOrPhone
        ? `/api/loyalty/referrals?code=${encodeURIComponent(referrerCodeOrPhone)}`
        : '/api/loyalty/referrals';
      const res = await fetch(url, { headers: getCustomerOrAdminHeaders(referrerCodeOrPhone) });
      if (res.ok) {
        return await res.json();
      }
    } catch {}
    return LocalStore.getReferrals(referrerCodeOrPhone);
  },

  async registerReferral(
    referrerCode: string,
    referredPhone: string,
    referredName?: string
  ): Promise<{ success: boolean; referral?: CustomerReferral; error?: string }> {
    const cleanReferredPhone = cleanPhoneNumber(referredPhone);
    if (!cleanReferredPhone) {
      return { success: false, error: 'رقم هاتف الصديقة غير صحيح' };
    }

    const customers = LocalStore.getCustomers();
    const cleanReferrerCode = referrerCode.trim().toUpperCase();

    const referrer = customers.find((c) => {
      const code = (c.referralCode || '').trim().toUpperCase();
      if (code && code === cleanReferrerCode) return true;
      const phoneClean = cleanPhoneNumber(c.phone);
      if (cleanReferrerCode.includes(phoneClean) || (phoneClean && cleanReferrerCode.endsWith(phoneClean.slice(-4)))) {
        return true;
      }
      return false;
    });

    if (!referrer) {
      return { success: false, error: 'كود الإحالة غير صالح أو غير موجود' };
    }

    // Prevention 1: Self referral
    const referrerPhoneClean = cleanPhoneNumber(referrer.phone);
    if (referrerPhoneClean === cleanReferredPhone) {
      return { success: false, error: 'لا يمكن إحالة نفسك' };
    }

    // Prevention 2: Existing referral check
    const referrals = LocalStore.getReferrals();
    const alreadyReferred = referrals.some((r) => {
      const rPhoneClean = cleanPhoneNumber(r.referredPhone);
      return rPhoneClean && (rPhoneClean === cleanReferredPhone || rPhoneClean.endsWith(cleanReferredPhone) || cleanReferredPhone.endsWith(rPhoneClean));
    });

    if (alreadyReferred) {
      return { success: false, error: 'تم تسجيل إحالة هذا الرقم مسبقاً' };
    }

    const referral: CustomerReferral = {
      id: `ref-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      referrerCustomerId: referrer.id,
      referrerPhone: referrer.phone,
      referrerName: referrer.name,
      referrerCode: cleanReferrerCode,
      referredPhone,
      referredName: referredName || 'صديقة مدعوة',
      status: 'registered',
      createdAt: new Date().toISOString(),
    };

    LocalStore.saveReferral(referral);
    try {
      const headers = getCustomerOrAdminHeaders(referrer.phone || referredPhone, {
        'Content-Type': 'application/json',
      });
      if (headers.Authorization || headers['x-customer-token']) {
        await fetch('/api/loyalty/referrals', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            referrerCode: cleanReferrerCode,
            referredPhone,
            referredName,
          }),
        });
      }
    } catch {
      // Ignore offline error
    }
    await FirebaseStore.saveReferral(referral).catch((err) => {
      recordMutationFailure('loyalty.saveReferral', err, { targetId: referral?.id });
    });

    return {
      success: true,
      referral,
    };
  },

  async getLoyaltySettings(): Promise<LoyaltySettings> {
    try {
      const res = await fetch('/api/loyalty/settings');
      if (res.ok) {
        return await res.json();
      }
    } catch {}
    return LocalStore.getLoyaltySettings();
  },

  async saveLoyaltySettings(settings: LoyaltySettings): Promise<LoyaltySettings> {
    const saved = LocalStore.saveLoyaltySettings(settings);
    await FirebaseStore.saveLoyaltySettings(saved).catch((err) => {
      recordMutationFailure('loyalty.saveLoyaltySettings', err);
    });
    return saved;
  },

  async addManualPoints(
    customerIdOrPhone: string,
    points: number,
    reason: string,
    adminUser: string = 'مدير النظام'
  ): Promise<PointsLedgerEntry> {
    const customers = LocalStore.getCustomers();
    const cleanPhone = cleanPhoneNumber(customerIdOrPhone);
    let customer = customers.find((c) => {
      if (c.id === customerIdOrPhone) return true;
      const cClean = cleanPhoneNumber(c.phone);
      return cleanPhone && cClean && (cleanPhone === cClean || cleanPhone.endsWith(cClean) || cClean.endsWith(cleanPhone));
    });

    if (!customer) {
      customer = {
        id: `cust-${cleanPhone.slice(-6)}`,
        name: 'عميل Darp',
        phone: customerIdOrPhone,
        createdAt: new Date().toISOString(),
      };
      LocalStore.saveCustomer(customer);
    }

    const isPositive = points > 0;
    const entry: PointsLedgerEntry = {
      id: `ledger-manual-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      customerId: customer.id,
      customerPhone: customer.phone,
      customerName: customer.name,
      type: isPositive ? 'admin_manual_grant' : 'admin_manual_deduct',
      points,
      status: 'available',
      source: 'admin',
      description: reason || (isPositive ? 'منح نقاط إداري خاص' : 'خصم نقاط إداري'),
      reason,
      createdAt: new Date().toISOString(),
      createdBy: adminUser,
    };

    LocalStore.savePointsLedgerEntry(entry);
    await FirebaseStore.savePointsLedgerEntry(entry).catch((err) => {
      recordMutationFailure('loyalty.saveSocialSharePoints', err, { targetId: entry?.id });
    });
    return entry;
  },

  async getCustomerLoyaltyProfile(phoneOrId: string): Promise<{
    customer: Customer;
    tier: LoyaltyTier;
    nextTier: LoyaltyTier | null;
    pointsNeeded: number;
    progressPercent: number;
    availablePoints: number;
    lifetimePoints: number;
    usedPoints: number;
    pendingPoints: number;
    ledger: PointsLedgerEntry[];
    redemptions: RewardRedemption[];
    referralCode: string;
  }> {
    const customers = LocalStore.getCustomers();
    const cleanPhone = cleanPhoneNumber(phoneOrId);
    let customer = customers.find((c) => {
      if (c.id === phoneOrId) return true;
      const cClean = cleanPhoneNumber(c.phone);
      return cleanPhone && cClean && (cleanPhone === cClean || cleanPhone.endsWith(cClean) || cClean.endsWith(cleanPhone));
    });

    if (!customer) {
      customer = {
        id: `cust-${cleanPhone.slice(-6)}`,
        name: 'عميل Darp',
        phone: phoneOrId,
        createdAt: new Date().toISOString(),
        lifetimePoints: 0,
        availablePoints: 0,
        usedPoints: 0,
        tier: 'bronze',
        referralCode: generateCustomerReferralCode('عميل', phoneOrId),
      };
      LocalStore.saveCustomer(customer);
    } else if (!customer.referralCode) {
      customer.referralCode = generateCustomerReferralCode(customer.name, customer.phone);
      LocalStore.saveCustomer(customer);
    }

    const settings = LocalStore.getLoyaltySettings();
    const ledger = LocalStore.getPointsLedger(customer.id);
    const redemptions = LocalStore.getRedemptions(customer.id);

    const balance = computeCustomerPointsFromLedger(customer.id, ledger);
    const nextTierInfo = getNextTierInfo(balance.lifetimePoints, settings.tiers);

    return {
      customer,
      tier: nextTierInfo.currentTier,
      nextTier: nextTierInfo.nextTier,
      pointsNeeded: nextTierInfo.pointsNeeded,
      progressPercent: nextTierInfo.progressPercent,
      availablePoints: balance.availablePoints,
      lifetimePoints: balance.lifetimePoints,
      usedPoints: balance.usedPoints,
      pendingPoints: balance.pendingPoints,
      ledger,
      redemptions,
      referralCode: customer.referralCode || `TOP-${cleanPhone.slice(-4)}`,
    };
  },
};

