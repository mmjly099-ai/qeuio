import type { Auth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { parseRetryAfterMs } from '../utils/retryBackoff';

const PROJECT_ID = String(firebaseConfig.projectId || '');
const DATABASE_ID = String(firebaseConfig.firestoreDatabaseId || '(default)');
const API_KEY = String(firebaseConfig.apiKey || '');

export const FIRESTORE_REST_DOCUMENTS_BASE = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  PROJECT_ID
)}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;

function withApiKey(url: string): string {
  if (!API_KEY) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}key=${encodeURIComponent(API_KEY)}`;
}

const SDK_STALL_COOLDOWN_MS = 5 * 60 * 1000;
const QUOTA_EXCEEDED_COOLDOWN_MS = 10 * 60 * 1000;
let sdkStalledUntil = 0;
let quotaExceededUntil = 0;

export function markSdkStreamStalled(): void {
  sdkStalledUntil = Date.now() + SDK_STALL_COOLDOWN_MS;
}

export function shouldPreferRestTransport(): boolean {
  return Date.now() < sdkStalledUntil;
}

export function resetRestTransportPreference(): void {
  sdkStalledUntil = 0;
}

const QUOTA_STORAGE_KEY = 'darp_firestore_quota_until_v1';

export function markQuotaExceeded(retryAfterHeader?: string | number | null): void {
  const parsedMs = parseRetryAfterMs(retryAfterHeader);
  const cooldownMs =
    parsedMs !== null && parsedMs > 0
      ? Math.min(30 * 60 * 1000, Math.max(60 * 1000, parsedMs))
      : QUOTA_EXCEEDED_COOLDOWN_MS;
  quotaExceededUntil = Date.now() + cooldownMs;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(QUOTA_STORAGE_KEY, String(quotaExceededUntil));
    }
  } catch {
    // ignore storage failures
  }
}

export function isQuotaCooldownActive(): boolean {
  const now = Date.now();
  if (now < quotaExceededUntil) return true;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = Number(window.localStorage.getItem(QUOTA_STORAGE_KEY) || 0);
      if (Number.isFinite(stored) && now < stored) {
        quotaExceededUntil = stored;
        return true;
      }
    }
  } catch {
    // ignore storage failures
  }
  return false;
}

export function resetQuotaCooldown(): void {
  quotaExceededUntil = 0;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(QUOTA_STORAGE_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  if (code.includes('resource-exhausted')) return true;
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('firestore rest 429')
  );
}

export function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  return lower.includes('timeout') || lower.includes('timed out') || lower.includes('aborted');
}

export function isTransientNetworkError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  if (code.includes('unavailable') || code.includes('deadline-exceeded')) return true;
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_network') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline')
  );
}

/**
 * Recursively encode a plain JS value into a Cloud Firestore REST v1 Value object.
 */
export function encodeFirestoreValue(value: unknown): Record<string, any> {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { nullValue: null };
    }
    if (Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (value instanceof Date) {
    const iso = isNaN(value.getTime()) ? new Date().toISOString() : value.toISOString();
    return { stringValue: iso };
  }
  if (Array.isArray(value)) {
    const values = value
      .filter((item) => item !== undefined)
      .map((item) => encodeFirestoreValue(item));
    return { arrayValue: { values } };
  }
  if (typeof value === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

/**
 * Encode a top-level JS object into a Cloud Firestore REST v1 Document `{ fields }`.
 */
export function encodeFirestoreDocument(data: Record<string, any>): {
  fields: Record<string, any>;
  fieldPaths: string[];
} {
  const fields: Record<string, any> = {};
  const fieldPaths: string[] = [];
  for (const [k, v] of Object.entries(data || {})) {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
      fieldPaths.push(k);
    }
  }
  return { fields, fieldPaths };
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

function escapeFieldPath(field: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(field)) return field;
  return `\`${field.replace(/`/g, '\\`')}\``;
}

export function buildDocumentRestUrl(
  collectionName: string,
  docId: string,
  mergeFieldPaths?: string[]
): string {
  const base = `${FIRESTORE_REST_DOCUMENTS_BASE}/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
  if (!mergeFieldPaths || mergeFieldPaths.length === 0) return base;
  const params = new URLSearchParams();
  for (const fp of mergeFieldPaths) {
    params.append('updateMask.fieldPaths', escapeFieldPath(fp));
  }
  return `${base}?${params.toString()}`;
}

async function getBearerHeaders(
  auth: Auth | null | undefined,
  requireAuth: boolean,
  forceRefresh = false
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const user = auth?.currentUser;
  if (!user) {
    if (requireAuth) {
      throw new Error('Missing or insufficient permissions: admin auth session not active.');
    }
    return headers;
  }
  const token = await user.getIdToken(forceRefresh);
  if (!token) {
    if (requireAuth) {
      throw new Error('Missing or insufficient permissions: failed to acquire ID token.');
    }
    return headers;
  }
  headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  if (typeof fetch !== 'function') {
    throw new Error('Fetch API unavailable for Firestore REST transport');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`Firestore REST request timeout (${timeoutMs}ms)`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function extractRestErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    const apiMsg = body?.error?.message;
    const apiStatus = body?.error?.status;
    if (res.status === 403 || apiStatus === 'PERMISSION_DENIED') {
      const normalized = String(apiMsg || '').trim();
      if (!normalized || normalized.toLowerCase().startsWith('missing or insufficient permissions')) {
        return normalized || 'Missing or insufficient permissions.';
      }
      return `Missing or insufficient permissions: ${normalized}`;
    }
    if (apiMsg) return `Firestore REST ${res.status}: ${apiMsg}`;
  } catch {
    // ignore json parse failure
  }
  if (res.status === 403 || res.status === 401) {
    return `Missing or insufficient permissions (HTTP ${res.status})`;
  }
  return `Firestore REST error (HTTP ${res.status})`;
}

export async function restGetDocument(
  collectionName: string,
  docId: string,
  options?: { auth?: Auth | null; requireAuth?: boolean; timeoutMs?: number }
): Promise<Record<string, any> | null> {
  const timeoutMs = options?.timeoutMs ?? 12000;
  let headers = await getBearerHeaders(options?.auth, Boolean(options?.requireAuth), false);
  const url = withApiKey(buildDocumentRestUrl(collectionName, docId));
  let res = await fetchWithTimeout(url, { method: 'GET', headers }, timeoutMs);
  if ((res.status === 401 || res.status === 403) && options?.auth?.currentUser) {
    headers = await getBearerHeaders(options.auth, Boolean(options?.requireAuth), true);
    res = await fetchWithTimeout(url, { method: 'GET', headers }, timeoutMs);
  }
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(await extractRestErrorMessage(res));
  }
  const json = await res.json();
  return decodeFirestoreDocument(json);
}

async function restListCollectionViaRunQuery(
  collectionName: string,
  headers: Record<string, string>,
  pageSize: number,
  maxPages: number,
  timeoutMs: number
): Promise<Record<string, any>[]> {
  const url = withApiKey(`${FIRESTORE_REST_DOCUMENTS_BASE}:runQuery`);
  const results: Record<string, any>[] = [];
  let afterName = '';

  for (let page = 0; page < maxPages; page++) {
    const structuredQuery: Record<string, any> = {
      from: [{ collectionId: collectionName }],
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: pageSize,
    };
    if (afterName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: afterName }],
        before: false,
      };
    }
    const res = await fetchWithTimeout(
      url,
      { method: 'POST', headers, body: JSON.stringify({ structuredQuery }) },
      timeoutMs
    );
    if (res.status === 404) break;
    if (!res.ok) {
      throw new Error(await extractRestErrorMessage(res));
    }
    const rows = await res.json();
    let pageCount = 0;
    let lastDocName = '';
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!row?.document) continue;
        pageCount++;
        lastDocName = String(row.document.name || '');
        const decoded = decodeFirestoreDocument(row.document);
        if (decoded) results.push(decoded);
      }
    }
    if (pageCount < pageSize || !lastDocName || lastDocName === afterName) break;
    afterName = lastDocName;
  }

  return results;
}

export async function restListCollection(
  collectionName: string,
  options?: { auth?: Auth | null; requireAuth?: boolean; pageSize?: number; maxPages?: number; timeoutMs?: number }
): Promise<Record<string, any>[]> {
  const requireAuth = options?.requireAuth !== false;
  let headers = await getBearerHeaders(options?.auth, requireAuth, false);
  const pageSize = Math.min(300, Math.max(1, options?.pageSize ?? 150));
  const maxPages = Math.min(20, Math.max(1, options?.maxPages ?? 10));
  const timeoutMs = options?.timeoutMs ?? 15000;
  const results: Record<string, any>[] = [];
  let pageToken = '';
  let refreshedOnce = false;

  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({ pageSize: String(pageSize) });
    if (pageToken) params.set('pageToken', pageToken);
    const url = withApiKey(
      `${FIRESTORE_REST_DOCUMENTS_BASE}/${encodeURIComponent(collectionName)}?${params.toString()}`
    );
    const res = await fetchWithTimeout(url, { method: 'GET', headers }, timeoutMs);
    if ((res.status === 401 || res.status === 403) && !refreshedOnce && options?.auth?.currentUser) {
      refreshedOnce = true;
      headers = await getBearerHeaders(options.auth, requireAuth, true);
      if (page === 0) {
        return await restListCollectionViaRunQuery(collectionName, headers, pageSize, maxPages, timeoutMs);
      }
      page--;
      continue;
    }
    if (res.status === 404) break;
    if (!res.ok) {
      throw new Error(await extractRestErrorMessage(res));
    }
    const json = await res.json();
    if (Array.isArray(json?.documents)) {
      for (const docJson of json.documents) {
        const decoded = decodeFirestoreDocument(docJson);
        if (decoded) results.push(decoded);
      }
    }
    pageToken = typeof json?.nextPageToken === 'string' ? json.nextPageToken : '';
    if (!pageToken) break;
  }

  return results;
}

export async function restPatchDocument(
  collectionName: string,
  docId: string,
  data: Record<string, any>,
  options: { auth: Auth; merge?: boolean; timeoutMs?: number }
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 18000;
  let headers = await getBearerHeaders(options.auth, true, false);
  const { fields, fieldPaths } = encodeFirestoreDocument(data);
  const url = withApiKey(
    buildDocumentRestUrl(collectionName, docId, options.merge ? fieldPaths : undefined)
  );
  let res = await fetchWithTimeout(
    url,
    { method: 'PATCH', headers, body: JSON.stringify({ fields }) },
    timeoutMs
  );
  if ((res.status === 401 || res.status === 403) && options.auth.currentUser) {
    headers = await getBearerHeaders(options.auth, true, true);
    res = await fetchWithTimeout(
      url,
      { method: 'PATCH', headers, body: JSON.stringify({ fields }) },
      timeoutMs
    );
  }
  if (!res.ok) {
    throw new Error(await extractRestErrorMessage(res));
  }
}

export async function restDeleteDocument(
  collectionName: string,
  docId: string,
  options: { auth: Auth; timeoutMs?: number }
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 12000;
  let headers = await getBearerHeaders(options.auth, true, false);
  const url = withApiKey(buildDocumentRestUrl(collectionName, docId));
  let res = await fetchWithTimeout(url, { method: 'DELETE', headers }, timeoutMs);
  if ((res.status === 401 || res.status === 403) && options.auth.currentUser) {
    headers = await getBearerHeaders(options.auth, true, true);
    res = await fetchWithTimeout(url, { method: 'DELETE', headers }, timeoutMs);
  }
  if (res.status === 404) return;
  if (!res.ok) {
    throw new Error(await extractRestErrorMessage(res));
  }
}
