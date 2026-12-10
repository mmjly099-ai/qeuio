import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type QueryConstraint,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  FIREBASE_ENV_IDENTITY,
  hasVerifiedFirebaseAdminAuth,
  sha256Hex,
  waitForFirebaseAuthReady,
} from './firebase';
import {
  FIRESTORE_REST_DOCUMENTS_BASE,
  decodeFirestoreDocument,
  isTimeoutError,
} from './firestoreRestClient';

const EXPECTED_PROJECT_ID = 'organic-guild-qthv3';
const EXPECTED_DATABASE_ID = 'ai-studio-topstore-05ecfb48-8989-4fe8-a9f3-406f7cd94fb1';
const FIREBASE_WEB_API_KEY = String(firebaseConfig.apiKey || '');

function getActiveSessionAdminEmail(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('topstore_admin_auth_v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.role === 'admin' && typeof parsed?.email === 'string' && parsed.email.includes('@')) {
      return parsed.email.trim();
    }
    return null;
  } catch {
    return null;
  }
}

export const REQUIRED_LISTABLE_COLLECTIONS = [
  'shipments',
  'customers',
  'public_tracking',
  'public_phone_tracking',
  'invoices',
  'notifications',
  'audit_logs',
  'points_ledger',
  'redemptions',
  'referrals',
  'rewards',
  'settings',
  'loyalty_settings',
] as const;

export const OWNER_GET_ONLY_COLLECTIONS = ['admins'] as const;

export type BackupCollectionStatus =
  | 'complete'
  | 'partial_owner_only'
  | 'incomplete_truncated'
  | 'failed';

export type BackupReadTransport =
  | 'web_sdk'
  | 'rest_run_query'
  | 'rest_list'
  | 'rest_get'
  | 'none';

/**
 * Strictly secret-free and PII-free diagnostic snapshot of the active Firebase Auth session
 * and decoded Firebase ID Token claims. NEVER stores or prints raw tokens or user emails.
 */
export interface FirestoreAuthDiagnostic {
  checkedAt: string;
  tokenType: 'firebase_id_token';
  projectId: string;
  projectMatchesExpected: boolean;
  firestoreDatabaseId: string;
  databaseMatchesExpected: boolean;
  hasCurrentUser: boolean;
  uidPrefix: string;
  isAnonymous: boolean;
  emailVerifiedUserProp: boolean;
  emailVerifiedTokenClaim: boolean;
  emailMatchesAdminExact: boolean;
  emailMatchesAdminCaseInsensitive: boolean;
  signInProvider: string | null;
  hasValidIdToken: boolean;
  tokenRefreshed: boolean;
  tokenIssuedAt: string | null;
  tokenExpiresAt: string | null;
  tokenIsExpired: boolean;
  tokenAudienceMatchesProject: boolean;
  isEligibleForAdminRules: boolean;
  issues: string[];
}

export interface LimitedReadCheckItem {
  id: 'single_doc_settings' | 'shipments_small_page' | 'customers_small_page';
  label: string;
  collection: string;
  targetPath: string;
  mode: 'single_doc_get' | 'small_page_list';
  requestedLimit: number;
  passed: boolean;
  count: number;
  transport: BackupReadTransport;
  durationMs: number;
  errorCode?: string;
  error?: string;
}

export interface LimitedReadCheckReport {
  checkedAt: string;
  allPassed: boolean;
  authDiagnostic: FirestoreAuthDiagnostic;
  checks: LimitedReadCheckItem[];
}

export interface FirestoreBackupCollectionManifest {
  name: string;
  mode: 'paginated_list' | 'owner_get_only';
  transport: BackupReadTransport;
  status: BackupCollectionStatus;
  count: number;
  pagesFetched: number;
  documentIds: string[];
  errorCode?: string;
  error?: string;
  note?: string;
}

/**
 * Strictly PII-free and secret-free manifest: contains collection names, counts,
 * document IDs, timestamps, SHA-256 checksums, transport used, and completion statuses ONLY.
 * Never includes phone numbers, customer names, emails, tokens, or document bodies.
 */
export interface FirestoreBackupManifest {
  schemaVersion: '1.1';
  exportedAt: string;
  authMethod: 'firebase_web_sdk_session' | 'firebase_id_token_rest_fallback' | 'mixed_sdk_and_rest';
  projectId: string;
  firestoreDatabaseId: string;
  isComplete: boolean;
  requiredCollectionsCount: number;
  completedRequiredCount: number;
  failedCollections: Array<{
    name: string;
    status: BackupCollectionStatus;
    errorCode?: string;
    error: string;
  }>;
  totalDocuments: number;
  backupBytes: number;
  collectionsSha256: string;
  backupSha256: string;
  precheckPassed?: boolean;
  collections: FirestoreBackupCollectionManifest[];
}

export interface FirestoreBackupDocumentEntry {
  id: string;
  data: Record<string, any>;
  createTime?: string;
  updateTime?: string;
}

export interface FirestoreFullBackupPayload {
  schemaVersion: '1.1';
  exportedAt: string;
  projectId: string;
  firestoreDatabaseId: string;
  isComplete: boolean;
  collectionsSha256: string;
  collections: Record<string, FirestoreBackupDocumentEntry[]>;
}

export interface FirestoreBackupRunResult {
  backupJson: string;
  manifestJson: string;
  manifest: FirestoreBackupManifest;
  backupFilename: string;
  manifestFilename: string;
  integrityCheck: FirestoreBackupIntegrityResult;
  authDiagnostic?: FirestoreAuthDiagnostic;
  precheckReport?: LimitedReadCheckReport;
}

export interface FirestoreBackupIntegrityResult {
  passed: boolean;
  backupSha256Matches: boolean;
  collectionsSha256Matches: boolean;
  allCollectionCountsMatch: boolean;
  allDocumentIdsMatch: boolean;
  manifestContainsNoPiiKeys: boolean;
  noAuthTokensDetected: boolean;
  shipmentsChecked: number;
  shipmentsMissingCoreFields: number;
  errors: string[];
}

export interface BackupProgressEvent {
  collection: string;
  index: number;
  total: number;
  pagesFetched: number;
  docsSoFar: number;
  transport: BackupReadTransport;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Optional SDK reader override strictly for isolated unit tests.
 */
export interface SdkReaderOverride {
  listPage: (
    collectionName: string,
    pageSize: number,
    afterDocId?: string
  ) => Promise<FirestoreBackupDocumentEntry[]>;
  getDoc: (
    collectionName: string,
    docId: string
  ) => Promise<FirestoreBackupDocumentEntry | null>;
}

function extractDocIdFromResourceName(name: unknown): string {
  if (typeof name !== 'string' || !name) return '';
  const parts = name.split('/');
  return decodeURIComponent(parts[parts.length - 1] || '');
}

function normalizeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;

  // Firestore Timestamp
  if (typeof (value as any).toDate === 'function') {
    try {
      const d: Date = (value as any).toDate();
      if (d instanceof Date && !isNaN(d.getTime())) return d.toISOString();
    } catch {
      // fall through
    }
  }
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : value.toISOString();
  }
  // Firestore GeoPoint
  if (
    typeof (value as any).latitude === 'number' &&
    typeof (value as any).longitude === 'number' &&
    Object.keys(value as Record<string, unknown>).length <= 3
  ) {
    return {
      latitude: (value as any).latitude,
      longitude: (value as any).longitude,
    };
  }
  // Firestore DocumentReference
  if (typeof (value as any).path === 'string' && typeof (value as any).firestore === 'object') {
    return (value as any).path;
  }
  // Firestore Bytes
  if (typeof (value as any).toBase64 === 'function') {
    try {
      return (value as any).toBase64();
    } catch {
      // fall through
    }
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeFirestoreValue(item));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    out[k] = normalizeFirestoreValue(v);
  }
  return out;
}

function extractSdkErrorInfo(err: unknown): { code: string; message: string; isPermission: boolean; isQuota: boolean; isTimeout: boolean } {
  const rawCode = String((err as any)?.code || '').toLowerCase();
  const rawMessage = err instanceof Error ? err.message : String(err || 'Unknown error');
  const lower = rawMessage.toLowerCase();
  const isPermission =
    rawCode.includes('permission-denied') ||
    rawCode.includes('unauthenticated') ||
    lower.includes('permission_denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('http 403') ||
    lower.includes('http 401');
  const isQuota =
    rawCode.includes('resource-exhausted') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota exceeded') ||
    lower.includes('quota limit exceeded') ||
    lower.includes('http 429');
  const isTimeout = isTimeoutError(err);
  const code = rawCode || (isQuota ? 'resource-exhausted' : isPermission ? 'permission-denied' : isTimeout ? 'deadline-exceeded' : 'unknown');
  return { code, message: rawMessage, isPermission, isQuota, isTimeout };
}

async function parseErrorFromResponse(res: Response): Promise<{ code: string; message: string }> {
  try {
    const body = await res.json();
    const status = String(body?.error?.status || '');
    const msg = String(body?.error?.message || '');
    if (res.status === 429 || status === 'RESOURCE_EXHAUSTED') {
      return {
        code: 'resource-exhausted',
        message: `HTTP 429 RESOURCE_EXHAUSTED: ${msg || 'Quota exceeded'}`,
      };
    }
    if (res.status === 401 || status === 'UNAUTHENTICATED') {
      return {
        code: 'unauthenticated',
        message: `HTTP 401 UNAUTHENTICATED: ${msg || 'Invalid or expired Firebase ID token'}`,
      };
    }
    if (res.status === 403 || status === 'PERMISSION_DENIED') {
      return {
        code: 'permission-denied',
        message: `HTTP 403 PERMISSION_DENIED: ${msg || 'Missing or insufficient permissions'}`,
      };
    }
    if (msg) {
      return {
        code: status ? status.toLowerCase() : `http-${res.status}`,
        message: `HTTP ${res.status}: ${msg}`,
      };
    }
  } catch {
    // ignore JSON parse failure
  }
  return {
    code: res.status === 403 ? 'permission-denied' : res.status === 401 ? 'unauthenticated' : res.status === 429 ? 'resource-exhausted' : `http-${res.status}`,
    message: `HTTP ${res.status}`,
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timeout: انتهت مهلة ${label} (${timeoutMs}ms)`));
    }, timeoutMs);
    promise.then(
      (val) => {
        if (timer) clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function fetchWithAbort(
  fetcher: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetcher(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`Timeout: انتهت مهلة القراءة (${timeoutMs}ms)`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function appendApiKey(url: string): string {
  if (!FIREBASE_WEB_API_KEY) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`;
}

function formatFilenameTimestamp(iso: string): string {
  return iso.replace(/[:.]/g, '-').slice(0, 19);
}

function byteLengthUtf8(str: string): number {
  return new TextEncoder().encode(str).length;
}

const FORBIDDEN_MANIFEST_KEYS = new Set([
  'phone',
  'customerPhone',
  'targetCustomerPhone',
  'referrerPhone',
  'referredPhone',
  'customerName',
  'email',
  'address',
  'deliveryAddress',
  'additionalCustomers',
  'notes',
  'data',
  'payload',
  'idToken',
  'accessToken',
  'authorization',
  'Authorization',
  'token',
]);

const JWT_LIKE_PATTERN = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;

function scanObjectForForbiddenKeys(obj: unknown, path = ''): string[] {
  const hits: string[] = [];
  if (!obj || typeof obj !== 'object') return hits;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      hits.push(...scanObjectForForbiddenKeys(obj[i], `${path}[${i}]`));
    }
    return hits;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const nextPath = path ? `${path}.${k}` : k;
    if (FORBIDDEN_MANIFEST_KEYS.has(k)) {
      hits.push(nextPath);
    }
    if (v && typeof v === 'object') {
      hits.push(...scanObjectForForbiddenKeys(v, nextPath));
    }
  }
  return hits;
}

/**
 * Inspects the active Firebase Auth session and verifies decoded Firebase ID Token claims
 * WITHOUT printing, logging, or returning the raw token or personal email.
 */
export async function inspectFirestoreBackupAuth(options?: {
  forceRefresh?: boolean;
}): Promise<FirestoreAuthDiagnostic> {
  const forceRefresh = options?.forceRefresh ?? true;
  const checkedAt = new Date().toISOString();
  const projectId = FIREBASE_ENV_IDENTITY.projectId;
  const firestoreDatabaseId = FIREBASE_ENV_IDENTITY.firestoreDatabaseId;
  const projectMatchesExpected = projectId === EXPECTED_PROJECT_ID;
  const databaseMatchesExpected = firestoreDatabaseId === EXPECTED_DATABASE_ID;
  const issues: string[] = [];

  if (!projectMatchesExpected) {
    issues.push(`اختلاف Project ID: الحالي "${projectId}" والمتوقع "${EXPECTED_PROJECT_ID}".`);
  }
  if (!databaseMatchesExpected) {
    issues.push(
      `اختلاف Firestore Database ID: الحالي "${firestoreDatabaseId}" والمتوقع "${EXPECTED_DATABASE_ID}".`
    );
  }

  await waitForFirebaseAuthReady(2500);
  const user = auth.currentUser;

  if (!user) {
    issues.push('لا توجد جلسة Firebase Auth نشطة (currentUser فارغ). سجّل الدخول بحساب Google الإداري أولاً.');
    return {
      checkedAt,
      tokenType: 'firebase_id_token',
      projectId,
      projectMatchesExpected,
      firestoreDatabaseId,
      databaseMatchesExpected,
      hasCurrentUser: false,
      uidPrefix: '',
      isAnonymous: false,
      emailVerifiedUserProp: false,
      emailVerifiedTokenClaim: false,
      emailMatchesAdminExact: false,
      emailMatchesAdminCaseInsensitive: false,
      signInProvider: null,
      hasValidIdToken: false,
      tokenRefreshed: false,
      tokenIssuedAt: null,
      tokenExpiresAt: null,
      tokenIsExpired: true,
      tokenAudienceMatchesProject: false,
      isEligibleForAdminRules: false,
      issues,
    };
  }

  const uidPrefix = user.uid ? `${user.uid.slice(0, 6)}…` : '';
  const emailVerifiedUserProp = Boolean(user.emailVerified);
  let hasValidIdToken = false;
  let tokenRefreshed = false;
  let tokenIssuedAt: string | null = null;
  let tokenExpiresAt: string | null = null;
  let tokenIsExpired = true;
  let tokenAudienceMatchesProject = false;
  let emailVerifiedTokenClaim = false;
  let emailMatchesAdminExact = false;
  let emailMatchesAdminCaseInsensitive = false;
  let signInProvider: string | null = null;

  try {
    const tokenResult = await user.getIdTokenResult(forceRefresh);
    hasValidIdToken = Boolean(tokenResult?.token && tokenResult.token.length > 20);
    tokenRefreshed = forceRefresh && hasValidIdToken;
    tokenIssuedAt = tokenResult.issuedAtTime || null;
    tokenExpiresAt = tokenResult.expirationTime || null;
    signInProvider = tokenResult.signInProvider || null;

    const expMs = tokenExpiresAt ? Date.parse(tokenExpiresAt) : NaN;
    tokenIsExpired = !Number.isFinite(expMs) || expMs <= Date.now();

    const claims = (tokenResult.claims || {}) as Record<string, unknown>;
    tokenAudienceMatchesProject = String(claims.aud || '') === EXPECTED_PROJECT_ID;
    emailVerifiedTokenClaim = claims.email_verified === true;

    const claimEmail = typeof claims.email === 'string' ? claims.email : '';
    const sessionAdminEmail = getActiveSessionAdminEmail();
    emailMatchesAdminExact = Boolean(
      claimEmail &&
        emailVerifiedTokenClaim &&
        (!sessionAdminEmail || claimEmail === sessionAdminEmail)
    );
    emailMatchesAdminCaseInsensitive = Boolean(
      claimEmail &&
        emailVerifiedTokenClaim &&
        (!sessionAdminEmail || claimEmail.toLowerCase() === sessionAdminEmail.toLowerCase())
    );

    if (!hasValidIdToken) {
      issues.push('تعذر الحصول على Firebase ID Token صالح من جلسة المستخدم.');
    }
    if (tokenIsExpired) {
      issues.push('Firebase ID Token منتهي الصلاحية. أعد تسجيل الدخول بحساب Google.');
    }
    if (!tokenAudienceMatchesProject) {
      issues.push('حقل aud داخل Firebase ID Token لا يطابق المشروع المعتمد.');
    }
    if (!emailVerifiedTokenClaim) {
      issues.push('الرمز لا يحتوي على email_verified = true (مطلوب في دالة isSignedIn داخل قواعد Firestore).');
    }
    if (!emailMatchesAdminCaseInsensitive) {
      issues.push('البريد المسجل في Firebase ID Token لا يطابق بريد المدير المعتمد في isAdmin().');
    } else if (!emailMatchesAdminExact) {
      issues.push(
        'اختلاف حالة الأحرف (uppercase/lowercase) في البريد داخل ID Token مقابل المطابقة الحرفية في isAdmin().'
      );
    }
  } catch (err) {
    issues.push(
      `فشل تحديث/فحص Firebase ID Token: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const isEligibleForAdminRules =
    projectMatchesExpected &&
    databaseMatchesExpected &&
    hasValidIdToken &&
    !tokenIsExpired &&
    tokenAudienceMatchesProject &&
    emailVerifiedTokenClaim &&
    emailMatchesAdminExact;

  return {
    checkedAt,
    tokenType: 'firebase_id_token',
    projectId,
    projectMatchesExpected,
    firestoreDatabaseId,
    databaseMatchesExpected,
    hasCurrentUser: true,
    uidPrefix,
    isAnonymous: Boolean(user.isAnonymous),
    emailVerifiedUserProp,
    emailVerifiedTokenClaim,
    emailMatchesAdminExact,
    emailMatchesAdminCaseInsensitive,
    signInProvider,
    hasValidIdToken,
    tokenRefreshed,
    tokenIssuedAt,
    tokenExpiresAt,
    tokenIsExpired,
    tokenAudienceMatchesProject,
    isEligibleForAdminRules,
    issues,
  };
}

async function getFreshFirebaseIdToken(
  forceRefresh: boolean,
  idTokenOverride?: string
): Promise<string> {
  if (idTokenOverride) return idTokenOverride;
  if (!auth.currentUser) {
    throw new Error(
      'لا توجد جلسة Firebase Auth نشطة. يرجى تسجيل الدخول بحساب Google الإداري أولاً.'
    );
  }
  const token = await auth.currentUser.getIdToken(forceRefresh);
  if (!token) {
    throw new Error('تعذر الحصول على Firebase ID Token صالح.');
  }
  return token;
}

async function restGetSingleDoc(
  fetcher: FetchLike,
  collectionName: string,
  docId: string,
  idToken: string,
  timeoutMs: number
): Promise<{ exists: boolean; entry: FirestoreBackupDocumentEntry | null; status: number; error?: { code: string; message: string } }> {
  const url = appendApiKey(
    `${FIRESTORE_REST_DOCUMENTS_BASE}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`
  );
  const res = await fetchWithAbort(
    fetcher,
    url,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
    },
    timeoutMs
  );
  if (res.status === 404) {
    return { exists: false, entry: null, status: 404 };
  }
  if (!res.ok) {
    return {
      exists: false,
      entry: null,
      status: res.status,
      error: await parseErrorFromResponse(res),
    };
  }
  const rawDoc = await res.json();
  const decoded = decodeFirestoreDocument(rawDoc) || {};
  return {
    exists: true,
    status: 200,
    entry: {
      id: docId,
      data: decoded,
      ...(rawDoc?.createTime ? { createTime: String(rawDoc.createTime) } : {}),
      ...(rawDoc?.updateTime ? { updateTime: String(rawDoc.updateTime) } : {}),
    },
  };
}

async function restRunQueryPage(
  fetcher: FetchLike,
  collectionName: string,
  pageSize: number,
  afterDocId: string | undefined,
  idToken: string,
  timeoutMs: number
): Promise<{
  ok: boolean;
  status: number;
  entries: FirestoreBackupDocumentEntry[];
  error?: { code: string; message: string };
}> {
  const url = appendApiKey(`${FIRESTORE_REST_DOCUMENTS_BASE}:runQuery`);
  const structuredQuery: Record<string, any> = {
    from: [{ collectionId: collectionName }],
    orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
    limit: pageSize,
  };
  if (afterDocId) {
    const docResourcePath = `projects/${FIREBASE_ENV_IDENTITY.projectId}/databases/${FIREBASE_ENV_IDENTITY.firestoreDatabaseId}/documents/${collectionName}/${afterDocId}`;
    structuredQuery.startAt = {
      values: [{ referenceValue: docResourcePath }],
      before: false,
    };
  }
  const res = await fetchWithAbort(
    fetcher,
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    },
    timeoutMs
  );
  if (res.status === 404) {
    return { ok: true, status: 404, entries: [] };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      entries: [],
      error: await parseErrorFromResponse(res),
    };
  }
  const rows = await res.json();
  const entries: FirestoreBackupDocumentEntry[] = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const rawDoc = row?.document;
      if (!rawDoc) continue;
      const docId = extractDocIdFromResourceName(rawDoc.name);
      const decoded = decodeFirestoreDocument(rawDoc) || {};
      const finalId = docId || String(decoded.id || '');
      if (!finalId) continue;
      entries.push({
        id: finalId,
        data: decoded,
        ...(rawDoc.createTime ? { createTime: String(rawDoc.createTime) } : {}),
        ...(rawDoc.updateTime ? { updateTime: String(rawDoc.updateTime) } : {}),
      });
    }
  }
  return { ok: true, status: 200, entries };
}

async function sdkListPageDefault(
  collectionName: string,
  pageSize: number,
  afterDocId: string | undefined,
  timeoutMs: number
): Promise<FirestoreBackupDocumentEntry[]> {
  const constraints: QueryConstraint[] = [orderBy(documentId()), limit(pageSize)];
  if (afterDocId) {
    constraints.push(startAfter(afterDocId));
  }
  const q = query(collection(db, collectionName), ...constraints);
  const snap = await withTimeout(getDocs(q), timeoutMs, `قراءة صفحة من ${collectionName}`);
  const entries: FirestoreBackupDocumentEntry[] = [];
  snap.forEach((docSnap) => {
    entries.push({
      id: docSnap.id,
      data: (normalizeFirestoreValue(docSnap.data()) as Record<string, any>) || {},
    });
  });
  return entries;
}

async function sdkGetDocDefault(
  collectionName: string,
  docId: string,
  timeoutMs: number
): Promise<FirestoreBackupDocumentEntry | null> {
  const ref = doc(db, collectionName, docId);
  const snap = await withTimeout(getDoc(ref), timeoutMs, `قراءة ${collectionName}/${docId}`);
  if (!snap.exists()) return null;
  return {
    id: snap.id,
    data: (normalizeFirestoreValue(snap.data()) as Record<string, any>) || {},
  };
}

/**
 * Isolated in-memory backup integrity & restore verifier.
 * Parses serialized backup & manifest JSON without touching live data or Firestore.
 */
export function verifyFirestoreBackupIntegrity(
  backupJson: string,
  manifestJson: string
): FirestoreBackupIntegrityResult {
  const errors: string[] = [];
  let backupObj: FirestoreFullBackupPayload | null = null;
  let manifestObj: FirestoreBackupManifest | null = null;

  try {
    backupObj = JSON.parse(backupJson) as FirestoreFullBackupPayload;
  } catch (e) {
    errors.push(`فشل تحليل ملف النسخة الاحتياطية JSON: ${e instanceof Error ? e.message : String(e)}`);
  }

  try {
    manifestObj = JSON.parse(manifestJson) as FirestoreBackupManifest;
  } catch (e) {
    errors.push(`فشل تحليل ملف Manifest JSON: ${e instanceof Error ? e.message : String(e)}`);
  }

  if (!backupObj || !manifestObj || !backupObj.collections || !Array.isArray(manifestObj.collections)) {
    return {
      passed: false,
      backupSha256Matches: false,
      collectionsSha256Matches: false,
      allCollectionCountsMatch: false,
      allDocumentIdsMatch: false,
      manifestContainsNoPiiKeys: false,
      noAuthTokensDetected: false,
      shipmentsChecked: 0,
      shipmentsMissingCoreFields: 0,
      errors: errors.length ? errors : ['بنية النسخة الاحتياطية أو Manifest غير صالحة.'],
    };
  }

  const actualBackupSha = sha256Hex(backupJson);
  const backupSha256Matches = actualBackupSha === manifestObj.backupSha256;
  if (!backupSha256Matches) {
    errors.push('عدم تطابق SHA-256 لملف النسخة الاحتياطية.');
  }

  const actualCollectionsSha = sha256Hex(JSON.stringify(backupObj.collections));
  const collectionsSha256Matches =
    actualCollectionsSha === manifestObj.collectionsSha256 &&
    actualCollectionsSha === backupObj.collectionsSha256;
  if (!collectionsSha256Matches) {
    errors.push('عدم تطابق SHA-256 لمحتوى المجموعات (collections).');
  }

  let allCollectionCountsMatch = true;
  let allDocumentIdsMatch = true;

  for (const colMeta of manifestObj.collections) {
    const entries = backupObj.collections[colMeta.name] || [];
    if (entries.length !== colMeta.count) {
      allCollectionCountsMatch = false;
      errors.push(
        `اختلاف عدد المستندات في ${colMeta.name}: Manifest=${colMeta.count} مقابل Backup=${entries.length}`
      );
    }
    const backupIds = entries.map((e) => e.id);
    if (
      backupIds.length !== colMeta.documentIds.length ||
      backupIds.some((id, idx) => id !== colMeta.documentIds[idx])
    ) {
      allDocumentIdsMatch = false;
      errors.push(`اختلاف قائمة معرفات المستندات في ${colMeta.name}.`);
    }
  }

  const piiKeyHits = scanObjectForForbiddenKeys(manifestObj);
  const manifestContainsNoPiiKeys = piiKeyHits.length === 0;
  if (!manifestContainsNoPiiKeys) {
    errors.push(`تم رصد مفاتيح بيانات شخصية/سرية محتملة في Manifest: ${piiKeyHits.join(', ')}`);
  }

  const noAuthTokensDetected =
    !JWT_LIKE_PATTERN.test(manifestJson) && !JWT_LIKE_PATTERN.test(backupJson);
  if (!noAuthTokensDetected) {
    errors.push('تم رصد رمز مصادقة (JWT) محتمل داخل ملف النسخة أو الـ Manifest — تم إيقاف الاعتماد.');
  }

  const shipmentEntries = backupObj.collections.shipments || [];
  let shipmentsMissingCoreFields = 0;
  for (const entry of shipmentEntries) {
    const d = entry?.data;
    if (!entry?.id || !d || !d.trackingNumber || !d.status) {
      shipmentsMissingCoreFields++;
    }
  }
  if (shipmentsMissingCoreFields > 0) {
    errors.push(`يوجد ${shipmentsMissingCoreFields} شحنة ناقصة الحقول الأساسية.`);
  }

  const passed =
    errors.length === 0 &&
    backupSha256Matches &&
    collectionsSha256Matches &&
    allCollectionCountsMatch &&
    allDocumentIdsMatch &&
    manifestContainsNoPiiKeys &&
    noAuthTokensDetected &&
    shipmentsMissingCoreFields === 0;

  return {
    passed,
    backupSha256Matches,
    collectionsSha256Matches,
    allCollectionCountsMatch,
    allDocumentIdsMatch,
    manifestContainsNoPiiKeys,
    noAuthTokensDetected,
    shipmentsChecked: shipmentEntries.length,
    shipmentsMissingCoreFields,
    errors,
  };
}

/**
 * Step 3 (Limited Read Tests): runs 3 independent small read-only checks before full export:
 * 1. Single document: settings/store_config
 * 2. Small page (limit 3): shipments
 * 3. Small page (limit 3): customers
 * Uses Firebase Web SDK first; falls back to REST (fresh Firebase ID Token) ONLY on timeout.
 */
export async function runLimitedFirestoreReadChecks(options?: {
  pageSize?: number;
  sdkTimeoutMs?: number;
  restTimeoutMs?: number;
  // Optional overrides strictly for isolated unit tests
  sdkReaderOverride?: SdkReaderOverride;
  fetcherOverride?: FetchLike;
  idTokenOverride?: string;
  authDiagnosticOverride?: FirestoreAuthDiagnostic;
}): Promise<LimitedReadCheckReport> {
  const checkedAt = new Date().toISOString();
  const sampleSize = Math.min(10, Math.max(1, options?.pageSize ?? 3));
  const sdkTimeoutMs = options?.sdkTimeoutMs ?? 12000;
  const restTimeoutMs = options?.restTimeoutMs ?? 15000;
  const fetcher: FetchLike = options?.fetcherOverride || ((url, init) => fetch(url, init));

  const authDiagnostic =
    options?.authDiagnosticOverride || (await inspectFirestoreBackupAuth({ forceRefresh: true }));

  const checks: LimitedReadCheckItem[] = [];

  // Check 1: Single doc read (settings/store_config)
  {
    const start = Date.now();
    try {
      const entry = options?.sdkReaderOverride
        ? await options.sdkReaderOverride.getDoc('settings', 'store_config')
        : await sdkGetDocDefault('settings', 'store_config', sdkTimeoutMs);
      checks.push({
        id: 'single_doc_settings',
        label: 'قراءة مستند واحد (settings/store_config)',
        collection: 'settings',
        targetPath: 'settings/store_config',
        mode: 'single_doc_get',
        requestedLimit: 1,
        passed: true,
        count: entry ? 1 : 0,
        transport: 'web_sdk',
        durationMs: Date.now() - start,
      });
    } catch (err) {
      const info = extractSdkErrorInfo(err);
      if (info.isTimeout && (options?.idTokenOverride || auth.currentUser)) {
        try {
          const token = await getFreshFirebaseIdToken(true, options?.idTokenOverride);
          const restRes = await restGetSingleDoc(fetcher, 'settings', 'store_config', token, restTimeoutMs);
          if (!restRes.error) {
            checks.push({
              id: 'single_doc_settings',
              label: 'قراءة مستند واحد (settings/store_config)',
              collection: 'settings',
              targetPath: 'settings/store_config',
              mode: 'single_doc_get',
              requestedLimit: 1,
              passed: true,
              count: restRes.exists ? 1 : 0,
              transport: 'rest_get',
              durationMs: Date.now() - start,
            });
          } else {
            checks.push({
              id: 'single_doc_settings',
              label: 'قراءة مستند واحد (settings/store_config)',
              collection: 'settings',
              targetPath: 'settings/store_config',
              mode: 'single_doc_get',
              requestedLimit: 1,
              passed: false,
              count: 0,
              transport: 'rest_get',
              durationMs: Date.now() - start,
              errorCode: restRes.error.code,
              error: restRes.error.message,
            });
          }
        } catch (restErr) {
          const rInfo = extractSdkErrorInfo(restErr);
          checks.push({
            id: 'single_doc_settings',
            label: 'قراءة مستند واحد (settings/store_config)',
            collection: 'settings',
            targetPath: 'settings/store_config',
            mode: 'single_doc_get',
            requestedLimit: 1,
            passed: false,
            count: 0,
            transport: 'rest_get',
            durationMs: Date.now() - start,
            errorCode: rInfo.code,
            error: rInfo.message,
          });
        }
      } else {
        checks.push({
          id: 'single_doc_settings',
          label: 'قراءة مستند واحد (settings/store_config)',
          collection: 'settings',
          targetPath: 'settings/store_config',
          mode: 'single_doc_get',
          requestedLimit: 1,
          passed: false,
          count: 0,
          transport: 'web_sdk',
          durationMs: Date.now() - start,
          errorCode: info.code,
          error: info.message,
        });
      }
    }
  }

  // Helper for small-page checks (shipments, customers)
  const runSmallPageCheck = async (
    id: 'shipments_small_page' | 'customers_small_page',
    colName: 'shipments' | 'customers',
    label: string
  ): Promise<LimitedReadCheckItem> => {
    const start = Date.now();
    try {
      const entries = options?.sdkReaderOverride
        ? await options.sdkReaderOverride.listPage(colName, sampleSize)
        : await sdkListPageDefault(colName, sampleSize, undefined, sdkTimeoutMs);
      return {
        id,
        label,
        collection: colName,
        targetPath: `${colName} (limit ${sampleSize})`,
        mode: 'small_page_list',
        requestedLimit: sampleSize,
        passed: true,
        count: entries.length,
        transport: 'web_sdk',
        durationMs: Date.now() - start,
      };
    } catch (err) {
      const info = extractSdkErrorInfo(err);
      // If permission error and not using test override, refresh Firebase ID Token once and retry via SDK
      if (info.isPermission && !options?.sdkReaderOverride && auth.currentUser) {
        try {
          await auth.currentUser.getIdToken(true);
          const retryEntries = await sdkListPageDefault(colName, sampleSize, undefined, sdkTimeoutMs);
          return {
            id,
            label,
            collection: colName,
            targetPath: `${colName} (limit ${sampleSize})`,
            mode: 'small_page_list',
            requestedLimit: sampleSize,
            passed: true,
            count: retryEntries.length,
            transport: 'web_sdk',
            durationMs: Date.now() - start,
          };
        } catch (retryErr) {
          const retryInfo = extractSdkErrorInfo(retryErr);
          return {
            id,
            label,
            collection: colName,
            targetPath: `${colName} (limit ${sampleSize})`,
            mode: 'small_page_list',
            requestedLimit: sampleSize,
            passed: false,
            count: 0,
            transport: 'web_sdk',
            durationMs: Date.now() - start,
            errorCode: retryInfo.code,
            error: retryInfo.message,
          };
        }
      }
      // On SDK timeout only, fall back to REST documents:runQuery with fresh Firebase ID Token
      if (info.isTimeout && (options?.idTokenOverride || auth.currentUser)) {
        try {
          const token = await getFreshFirebaseIdToken(true, options?.idTokenOverride);
          const restRes = await restRunQueryPage(
            fetcher,
            colName,
            sampleSize,
            undefined,
            token,
            restTimeoutMs
          );
          if (restRes.ok) {
            return {
              id,
              label,
              collection: colName,
              targetPath: `${colName} (limit ${sampleSize})`,
              mode: 'small_page_list',
              requestedLimit: sampleSize,
              passed: true,
              count: restRes.entries.length,
              transport: 'rest_run_query',
              durationMs: Date.now() - start,
            };
          }
          return {
            id,
            label,
            collection: colName,
            targetPath: `${colName} (limit ${sampleSize})`,
            mode: 'small_page_list',
            requestedLimit: sampleSize,
            passed: false,
            count: 0,
            transport: 'rest_run_query',
            durationMs: Date.now() - start,
            errorCode: restRes.error?.code || 'unknown',
            error: restRes.error?.message || `HTTP ${restRes.status}`,
          };
        } catch (restErr) {
          const rInfo = extractSdkErrorInfo(restErr);
          return {
            id,
            label,
            collection: colName,
            targetPath: `${colName} (limit ${sampleSize})`,
            mode: 'small_page_list',
            requestedLimit: sampleSize,
            passed: false,
            count: 0,
            transport: 'rest_run_query',
            durationMs: Date.now() - start,
            errorCode: rInfo.code,
            error: rInfo.message,
          };
        }
      }
      return {
        id,
        label,
        collection: colName,
        targetPath: `${colName} (limit ${sampleSize})`,
        mode: 'small_page_list',
        requestedLimit: sampleSize,
        passed: false,
        count: 0,
        transport: 'web_sdk',
        durationMs: Date.now() - start,
        errorCode: info.code,
        error: info.message,
      };
    }
  };

  checks.push(
    await runSmallPageCheck(
      'shipments_small_page',
      'shipments',
      `صفحة صغيرة من shipments (حتى ${sampleSize} مستندات)`
    )
  );
  checks.push(
    await runSmallPageCheck(
      'customers_small_page',
      'customers',
      `صفحة صغيرة من customers (حتى ${sampleSize} مستندات)`
    )
  );

  return {
    checkedAt,
    allPassed: checks.every((c) => c.passed),
    authDiagnostic,
    checks,
  };
}

/**
 * Read-only paginated full export of Cloud Firestore.
 * Priority transport: Firebase Web SDK (`getDocs` with deterministic `orderBy(documentId())`
 * + `startAfter` cursor + `limit`) using the authenticated Admin session directly.
 * Fallback transport: Stateless Firestore REST v1 (`documents:runQuery` with fresh Firebase
 * ID Token via `getIdToken(true)`) ONLY when SDK WebChannel/LongPolling stalls, or when
 * explicitly using `fetcherOverride` in isolated tests.
 * Never modifies Security Rules, never writes any documents, never logs/stores tokens.
 */
export async function exportFullFirestoreBackup(options?: {
  pageSize?: number;
  maxPagesPerCollection?: number;
  timeoutMs?: number;
  sdkTimeoutMs?: number;
  extraCollections?: string[];
  requirePrecheck?: boolean;
  onProgress?: (event: BackupProgressEvent) => void;
  // Optional overrides strictly for isolated unit testing
  sdkReaderOverride?: SdkReaderOverride;
  idTokenOverride?: string;
  uidOverride?: string;
  fetcherOverride?: FetchLike;
}): Promise<FirestoreBackupRunResult> {
  const isRestTestMode = Boolean(options?.fetcherOverride && !options?.sdkReaderOverride);
  const fetcher: FetchLike =
    options?.fetcherOverride || ((url, init) => fetch(url, init));

  let authDiagnostic: FirestoreAuthDiagnostic | undefined;
  let precheckReport: LimitedReadCheckReport | undefined;
  let adminUid = options?.uidOverride || '';
  let cachedIdToken = options?.idTokenOverride || '';

  if (!isRestTestMode && !options?.sdkReaderOverride) {
    authDiagnostic = await inspectFirestoreBackupAuth({ forceRefresh: true });
    if (!hasVerifiedFirebaseAdminAuth() || !auth.currentUser) {
      throw new Error(
        'هذا الإجراء مخصص حصراً للمدير المصرح له. يرجى تسجيل الدخول بحساب Google الإداري أولاً.'
      );
    }
    if (!authDiagnostic.isEligibleForAdminRules) {
      throw new Error(
        `فشل التحقق من جلسة/Claims المدير قبل التصدير: ${authDiagnostic.issues.join(' | ')}`
      );
    }
    adminUid = auth.currentUser.uid;
    cachedIdToken = await auth.currentUser.getIdToken(false);

    if (options?.requirePrecheck) {
      precheckReport = await runLimitedFirestoreReadChecks({
        pageSize: 3,
        sdkTimeoutMs: options?.sdkTimeoutMs ?? 12000,
        restTimeoutMs: options?.timeoutMs ?? 20000,
        authDiagnosticOverride: authDiagnostic,
      });
      if (!precheckReport.allPassed) {
        const failedDetails = precheckReport.checks
          .filter((c) => !c.passed)
          .map((c) => `${c.collection}: [${c.errorCode || 'error'}] ${c.error || 'فشل القراءة'}`)
          .join(' | ');
        throw new Error(`توقف التصدير الكامل بسبب فشل اختبار القراءة المحدود — ${failedDetails}`);
      }
    }
  } else if (isRestTestMode && !cachedIdToken) {
    throw new Error('تعذر الحصول على رمز مصادقة Firebase (ID Token).');
  }

  const pageSize = Math.min(200, Math.max(1, options?.pageSize ?? 100));
  const maxPages = Math.min(100, Math.max(1, options?.maxPagesPerCollection ?? 50));
  const restTimeoutMs = options?.timeoutMs ?? 20000;
  const sdkTimeoutMs = options?.sdkTimeoutMs ?? 15000;

  const listableNames = Array.from(
    new Set([
      ...REQUIRED_LISTABLE_COLLECTIONS,
      ...(options?.extraCollections || []).filter((c) => Boolean(c && c.trim())),
    ])
  );

  const totalSteps = listableNames.length + OWNER_GET_ONLY_COLLECTIONS.length;
  const collectionsData: Record<string, FirestoreBackupDocumentEntry[]> = {};
  const collectionsManifest: FirestoreBackupCollectionManifest[] = [];
  const failedCollections: FirestoreBackupManifest['failedCollections'] = [];
  let totalDocuments = 0;
  let preferRestForRemainder = isRestTestMode;
  let usedSdk = false;
  let usedRest = false;

  const ensureFreshToken = async (force: boolean): Promise<string> => {
    if (options?.idTokenOverride) return options.idTokenOverride;
    cachedIdToken = await getFreshFirebaseIdToken(force);
    return cachedIdToken;
  };

  // Helper: legacy REST documents.list paginated reader (used in REST test mode or fallback)
  const readCollectionViaRestList = async (
    colName: string,
    colIndex: number
  ): Promise<{
    docs: FirestoreBackupDocumentEntry[];
    pagesFetched: number;
    status: BackupCollectionStatus;
    errorCode?: string;
    errorMsg?: string;
  }> => {
    const docs: FirestoreBackupDocumentEntry[] = [];
    const seenIds = new Set<string>();
    let pageToken = '';
    let pagesFetched = 0;
    let status: BackupCollectionStatus = 'complete';
    let errorCode: string | undefined;
    let errorMsg: string | undefined;
    let retriedAuth = false;

    for (let page = 0; page < maxPages; page++) {
      const token = await ensureFreshToken(false);
      const params = new URLSearchParams({ pageSize: String(pageSize) });
      if (pageToken) params.set('pageToken', pageToken);
      const url = appendApiKey(
        `${FIRESTORE_REST_DOCUMENTS_BASE}/${encodeURIComponent(colName)}?${params.toString()}`
      );
      const res = await fetchWithAbort(
        fetcher,
        url,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        },
        restTimeoutMs
      );
      if ((res.status === 401 || res.status === 403) && !retriedAuth && !options?.idTokenOverride) {
        retriedAuth = true;
        await ensureFreshToken(true);
        page--;
        continue;
      }
      if (res.status === 404) {
        pagesFetched++;
        pageToken = '';
        break;
      }
      if (!res.ok) {
        status = 'failed';
        const parsed = await parseErrorFromResponse(res);
        errorCode = parsed.code;
        errorMsg = parsed.message;
        break;
      }
      const json = await res.json();
      pagesFetched++;

      if (Array.isArray(json?.documents)) {
        for (const rawDoc of json.documents) {
          const docId = extractDocIdFromResourceName(rawDoc?.name);
          const decoded = decodeFirestoreDocument(rawDoc) || {};
          const finalId = docId || String(decoded.id || `doc-${docs.length + 1}`);
          if (seenIds.has(finalId)) continue;
          seenIds.add(finalId);
          docs.push({
            id: finalId,
            data: decoded,
            ...(rawDoc?.createTime ? { createTime: String(rawDoc.createTime) } : {}),
            ...(rawDoc?.updateTime ? { updateTime: String(rawDoc.updateTime) } : {}),
          });
        }
      }

      options?.onProgress?.({
        collection: colName,
        index: colIndex + 1,
        total: totalSteps,
        pagesFetched,
        docsSoFar: docs.length,
        transport: 'rest_list',
      });

      pageToken = typeof json?.nextPageToken === 'string' ? json.nextPageToken : '';
      if (!pageToken) break;
    }

    if (status === 'complete' && pageToken) {
      status = 'incomplete_truncated';
      errorCode = 'truncated';
      errorMsg = `تم بلوغ الحد الأقصى للصفحات (${maxPages} صفحة) ولا تزال هناك مستندات إضافية.`;
    }
    return { docs, pagesFetched, status, errorCode, errorMsg };
  };

  // Helper: REST documents:runQuery paginated reader (matches Web SDK query/cursor rules)
  const readCollectionViaRestRunQuery = async (
    colName: string,
    colIndex: number
  ): Promise<{
    docs: FirestoreBackupDocumentEntry[];
    pagesFetched: number;
    status: BackupCollectionStatus;
    errorCode?: string;
    errorMsg?: string;
  }> => {
    const docs: FirestoreBackupDocumentEntry[] = [];
    const seenIds = new Set<string>();
    let afterDocId: string | undefined;
    let pagesFetched = 0;
    let status: BackupCollectionStatus = 'complete';
    let errorCode: string | undefined;
    let errorMsg: string | undefined;
    let hasMore = false;
    let retriedAuth = false;

    for (let page = 0; page < maxPages; page++) {
      const token = await ensureFreshToken(false);
      const res = await restRunQueryPage(
        fetcher,
        colName,
        pageSize,
        afterDocId,
        token,
        restTimeoutMs
      );
      if ((res.status === 401 || res.status === 403) && !retriedAuth && !options?.idTokenOverride) {
        retriedAuth = true;
        await ensureFreshToken(true);
        page--;
        continue;
      }
      if (!res.ok) {
        status = 'failed';
        errorCode = res.error?.code;
        errorMsg = res.error?.message || `HTTP ${res.status}`;
        break;
      }
      pagesFetched++;
      for (const entry of res.entries) {
        if (seenIds.has(entry.id)) continue;
        seenIds.add(entry.id);
        docs.push(entry);
      }

      options?.onProgress?.({
        collection: colName,
        index: colIndex + 1,
        total: totalSteps,
        pagesFetched,
        docsSoFar: docs.length,
        transport: 'rest_run_query',
      });

      if (res.entries.length < pageSize) {
        hasMore = false;
        break;
      }
      const lastId = res.entries[res.entries.length - 1]?.id;
      if (!lastId || lastId === afterDocId) {
        hasMore = false;
        break;
      }
      afterDocId = lastId;
      hasMore = true;
    }

    if (status === 'complete' && hasMore) {
      status = 'incomplete_truncated';
      errorCode = 'truncated';
      errorMsg = `تم بلوغ الحد الأقصى للصفحات (${maxPages} صفحة) ولا تزال هناك مستندات إضافية.`;
    }
    return { docs, pagesFetched, status, errorCode, errorMsg };
  };

  // 1. Paginated read of all admin-listable collections (Web SDK FIRST)
  for (let i = 0; i < listableNames.length; i++) {
    const colName = listableNames[i];
    let docs: FirestoreBackupDocumentEntry[] = [];
    let pagesFetched = 0;
    let status: BackupCollectionStatus = 'complete';
    let transport: BackupReadTransport = 'none';
    let errorCode: string | undefined;
    let errorMsg: string | undefined;

    try {
      if (!preferRestForRemainder) {
        const seenIds = new Set<string>();
        let afterDocId: string | undefined;
        let hasMore = false;
        let retriedPermission = false;
        let fellBackToRest = false;

        for (let page = 0; page < maxPages; page++) {
          try {
            const pageEntries = options?.sdkReaderOverride
              ? await options.sdkReaderOverride.listPage(colName, pageSize, afterDocId)
              : await sdkListPageDefault(colName, pageSize, afterDocId, sdkTimeoutMs);

            transport = 'web_sdk';
            usedSdk = true;
            pagesFetched++;

            for (const entry of pageEntries) {
              if (seenIds.has(entry.id)) continue;
              seenIds.add(entry.id);
              docs.push(entry);
            }

            options?.onProgress?.({
              collection: colName,
              index: i + 1,
              total: totalSteps,
              pagesFetched,
              docsSoFar: docs.length,
              transport: 'web_sdk',
            });

            if (pageEntries.length < pageSize) {
              hasMore = false;
              break;
            }
            const lastId = pageEntries[pageEntries.length - 1]?.id;
            if (!lastId || lastId === afterDocId) {
              hasMore = false;
              break;
            }
            afterDocId = lastId;
            hasMore = true;
          } catch (sdkErr) {
            const info = extractSdkErrorInfo(sdkErr);
            if (info.isPermission && !retriedPermission && !options?.sdkReaderOverride && auth.currentUser) {
              retriedPermission = true;
              await ensureFreshToken(true);
              page--;
              continue;
            }
            if (info.isTimeout && !options?.sdkReaderOverride) {
              preferRestForRemainder = true;
              fellBackToRest = true;
              break;
            }
            transport = 'web_sdk';
            status = 'failed';
            errorCode = info.code;
            errorMsg = info.message;
            break;
          }
        }

        if (fellBackToRest) {
          usedRest = true;
          transport = 'rest_run_query';
          const restRes = await readCollectionViaRestRunQuery(colName, i);
          docs = restRes.docs;
          pagesFetched = restRes.pagesFetched;
          status = restRes.status;
          errorCode = restRes.errorCode;
          errorMsg = restRes.errorMsg;
        } else if (status === 'complete' && hasMore) {
          status = 'incomplete_truncated';
          errorCode = 'truncated';
          errorMsg = `تم بلوغ الحد الأقصى للصفحات (${maxPages} صفحة) ولا تزال هناك مستندات إضافية.`;
        }
      } else {
        usedRest = true;
        if (isRestTestMode) {
          transport = 'rest_list';
          const restRes = await readCollectionViaRestList(colName, i);
          docs = restRes.docs;
          pagesFetched = restRes.pagesFetched;
          status = restRes.status;
          errorCode = restRes.errorCode;
          errorMsg = restRes.errorMsg;
        } else {
          transport = 'rest_run_query';
          const restRes = await readCollectionViaRestRunQuery(colName, i);
          docs = restRes.docs;
          pagesFetched = restRes.pagesFetched;
          status = restRes.status;
          errorCode = restRes.errorCode;
          errorMsg = restRes.errorMsg;
        }
      }
    } catch (err) {
      const info = extractSdkErrorInfo(err);
      status = 'failed';
      errorCode = info.code;
      errorMsg = info.message;
    }

    collectionsData[colName] = docs;
    totalDocuments += docs.length;

    const entry: FirestoreBackupCollectionManifest = {
      name: colName,
      mode: 'paginated_list',
      transport,
      status,
      count: docs.length,
      pagesFetched,
      documentIds: docs.map((d) => d.id),
      ...(errorCode ? { errorCode } : {}),
      ...(errorMsg ? { error: errorMsg } : {}),
    };
    collectionsManifest.push(entry);

    if (status !== 'complete') {
      failedCollections.push({
        name: colName,
        status,
        ...(errorCode ? { errorCode } : {}),
        error: errorMsg || 'فشل تصدير المجموعة بالكامل.',
      });
    }
  }

  // 2. Owner-get-only collection: `admins/{uid}` (`allow list: if false` in firestore.rules)
  // NOTE: Reading the current admin's own document does NOT mean the full `admins` collection was exported.
  for (let j = 0; j < OWNER_GET_ONLY_COLLECTIONS.length; j++) {
    const colName = OWNER_GET_ONLY_COLLECTIONS[j];
    const docs: FirestoreBackupDocumentEntry[] = [];
    let status: BackupCollectionStatus = 'partial_owner_only';
    let transport: BackupReadTransport = 'none';
    let errorCode: string | undefined;
    let errorMsg: string | undefined;
    let pagesFetched = 0;

    if (adminUid) {
      try {
        if (!preferRestForRemainder) {
          try {
            const docEntry = options?.sdkReaderOverride
              ? await options.sdkReaderOverride.getDoc(colName, adminUid)
              : await sdkGetDocDefault(colName, adminUid, sdkTimeoutMs);
            transport = 'web_sdk';
            usedSdk = true;
            pagesFetched = 1;
            if (docEntry) docs.push(docEntry);
          } catch (sdkErr) {
            const info = extractSdkErrorInfo(sdkErr);
            if (info.isTimeout && !options?.sdkReaderOverride) {
              const token = await ensureFreshToken(true);
              const restRes = await restGetSingleDoc(fetcher, colName, adminUid, token, restTimeoutMs);
              transport = 'rest_get';
              usedRest = true;
              pagesFetched = 1;
              if (restRes.entry) docs.push(restRes.entry);
              else if (restRes.error) {
                status = 'failed';
                errorCode = restRes.error.code;
                errorMsg = restRes.error.message;
              }
            } else {
              transport = 'web_sdk';
              status = 'failed';
              errorCode = info.code;
              errorMsg = info.message;
            }
          }
        } else {
          const token = await ensureFreshToken(false);
          const restRes = await restGetSingleDoc(fetcher, colName, adminUid, token, restTimeoutMs);
          transport = 'rest_get';
          usedRest = true;
          pagesFetched = 1;
          if (restRes.entry) docs.push(restRes.entry);
          else if (restRes.error) {
            status = 'failed';
            errorCode = restRes.error.code;
            errorMsg = restRes.error.message;
          }
        }
      } catch (err) {
        const info = extractSdkErrorInfo(err);
        status = 'failed';
        errorCode = info.code;
        errorMsg = info.message;
      }
    }

    options?.onProgress?.({
      collection: colName,
      index: listableNames.length + j + 1,
      total: totalSteps,
      pagesFetched,
      docsSoFar: docs.length,
      transport,
    });

    collectionsData[colName] = docs;
    totalDocuments += docs.length;

    collectionsManifest.push({
      name: colName,
      mode: 'owner_get_only',
      transport,
      status,
      count: docs.length,
      pagesFetched,
      documentIds: docs.map((d) => d.id),
      note: 'حالة مستقلة: قواعد الأمان تمنع list على admins (allow list: if false). قراءة مستند المدير الحالي عبر get لا تعني تصدير المجموعة كاملة.',
      ...(errorCode ? { errorCode } : {}),
      ...(errorMsg ? { error: errorMsg } : {}),
    });

    if (status === 'failed') {
      failedCollections.push({
        name: colName,
        status,
        ...(errorCode ? { errorCode } : {}),
        error: errorMsg || 'تعذر قراءة مستند admins للمدير الحالي.',
      });
    }
  }

  const exportedAt = new Date().toISOString();
  const completedRequiredCount = collectionsManifest.filter(
    (c) => c.mode === 'paginated_list' && c.status === 'complete'
  ).length;
  const isComplete =
    failedCollections.length === 0 && completedRequiredCount === listableNames.length;

  const authMethod: FirestoreBackupManifest['authMethod'] =
    usedSdk && usedRest
      ? 'mixed_sdk_and_rest'
      : usedSdk
      ? 'firebase_web_sdk_session'
      : 'firebase_id_token_rest_fallback';

  const collectionsSha256 = sha256Hex(JSON.stringify(collectionsData));
  const backupPayload: FirestoreFullBackupPayload = {
    schemaVersion: '1.1',
    exportedAt,
    projectId: FIREBASE_ENV_IDENTITY.projectId,
    firestoreDatabaseId: FIREBASE_ENV_IDENTITY.firestoreDatabaseId,
    isComplete,
    collectionsSha256,
    collections: collectionsData,
  };

  const backupJson = JSON.stringify(backupPayload, null, 2);
  const backupSha256 = sha256Hex(backupJson);
  const backupBytes = byteLengthUtf8(backupJson);

  const manifest: FirestoreBackupManifest = {
    schemaVersion: '1.1',
    exportedAt,
    authMethod,
    projectId: FIREBASE_ENV_IDENTITY.projectId,
    firestoreDatabaseId: FIREBASE_ENV_IDENTITY.firestoreDatabaseId,
    isComplete,
    requiredCollectionsCount: listableNames.length,
    completedRequiredCount,
    failedCollections,
    totalDocuments,
    backupBytes,
    collectionsSha256,
    backupSha256,
    ...(precheckReport ? { precheckPassed: precheckReport.allPassed } : {}),
    collections: collectionsManifest,
  };

  const manifestJson = JSON.stringify(manifest, null, 2);
  const integrityCheck = verifyFirestoreBackupIntegrity(backupJson, manifestJson);
  const ts = formatFilenameTimestamp(exportedAt);

  return {
    backupJson,
    manifestJson,
    manifest,
    backupFilename: `darp-firestore-backup-${ts}.json`,
    manifestFilename: `darp-firestore-manifest-${ts}.json`,
    integrityCheck,
    ...(authDiagnostic ? { authDiagnostic } : {}),
    ...(precheckReport ? { precheckReport } : {}),
  };
}
