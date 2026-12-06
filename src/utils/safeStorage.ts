/**
 * B4-B: Protected localStorage wrapper with QuotaExceededError recovery.
 *
 * Core invariant: NEVER wipes auth credentials or pending cloud sync queues
 * (`darp_sync_queue_v2`, `darp_pending_cloud_shipments_v1`, `darp_shipment_sync_states_v1`).
 * Only trims dispensable display caches when a browser quota overflow occurs.
 */

export const PROTECTED_STORAGE_KEYS = Object.freeze(
  new Set<string>([
    'darp_sync_queue_v2',
    'darp_pending_cloud_shipments_v1',
    'darp_shipment_sync_states_v1',
    'darp_migration_backup_v1',
    'topstore_admin_auth_v1',
    'topstore_admin_credentials_v1',
    'topstore_deleted_shipment_ids_v1',
    'topstore_deleted_notification_ids_v1',
  ])
);

/** Non-critical cache keys safe to trim when QuotaExceededError occurs. */
const TRIMMABLE_ARRAY_CACHE_KEYS: Array<{ key: string; maxItems: number }> = [
  { key: 'topstore_audit_logs_v1', maxItems: 50 },
  { key: 'topstore_notifications_v1', maxItems: 100 },
  { key: 'topstore_points_ledger_v1', maxItems: 100 },
];

export function isQuotaStorageError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = String((err as any).name || '');
  const code = Number((err as any).code || 0);
  const msg = String((err as any).message || '').toLowerCase();
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014 ||
    msg.includes('quota')
  );
}

function trimDispensableCaches(): number {
  if (typeof localStorage === 'undefined') return 0;
  let freedBytes = 0;

  for (const { key, maxItems } of TRIMMABLE_ARRAY_CACHE_KEYS) {
    if (PROTECTED_STORAGE_KEYS.has(key)) continue;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > maxItems) {
        const trimmed = JSON.stringify(parsed.slice(-maxItems));
        freedBytes += Math.max(0, raw.length - trimmed.length);
        localStorage.setItem(key, trimmed);
      }
    } catch {
      // Never throw during cache trimming
    }
  }

  return freedBytes;
}

/**
 * Safely writes to `localStorage`. On `QuotaExceededError`, trims dispensable caches
 * (without ever touching pending sync queues or auth) and retries once.
 * Returns `{ ok, recovered, error }`.
 */
export function safeLocalStorageSetItem(
  key: string,
  value: string
): { ok: boolean; recovered: boolean; quotaExceeded: boolean; error?: string } {
  if (typeof localStorage === 'undefined') {
    return { ok: false, recovered: false, quotaExceeded: false, error: 'localStorage unavailable' };
  }
  try {
    localStorage.setItem(key, value);
    return { ok: true, recovered: false, quotaExceeded: false };
  } catch (err) {
    if (!isQuotaStorageError(err)) {
      return {
        ok: false,
        recovered: false,
        quotaExceeded: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    // Attempt recovery by trimming non-critical display caches ONLY
    trimDispensableCaches();
    try {
      localStorage.setItem(key, value);
      return { ok: true, recovered: true, quotaExceeded: true };
    } catch (retryErr) {
      console.warn(
        `[SafeStorage] QuotaExceededError persisted for key "${key}" (${value.length} chars). Pending sync queue remains protected.`
      );
      return {
        ok: false,
        recovered: false,
        quotaExceeded: true,
        error: retryErr instanceof Error ? retryErr.message : String(retryErr),
      };
    }
  }
}

export interface StorageUsageSummary {
  totalKeys: number;
  totalBytes: number;
  protectedBytes: number;
  cacheBytes: number;
  largestKeys: Array<{ key: string; bytes: number; protected: boolean }>;
}

/**
 * Read-only localStorage usage analyzer (UTF-16 approximate byte count, no values returned).
 */
export function measureLocalStorageUsage(): StorageUsageSummary {
  if (typeof localStorage === 'undefined') {
    return { totalKeys: 0, totalBytes: 0, protectedBytes: 0, cacheBytes: 0, largestKeys: [] };
  }
  const entries: Array<{ key: string; bytes: number; protected: boolean }> = [];
  let totalBytes = 0;
  let protectedBytes = 0;

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    const val = localStorage.getItem(key) || '';
    const bytes = (key.length + val.length) * 2;
    const isProtected = PROTECTED_STORAGE_KEYS.has(key);
    totalBytes += bytes;
    if (isProtected) protectedBytes += bytes;
    entries.push({ key, bytes, protected: isProtected });
  }

  entries.sort((a, b) => b.bytes - a.bytes);
  return {
    totalKeys: entries.length,
    totalBytes,
    protectedBytes,
    cacheBytes: Math.max(0, totalBytes - protectedBytes),
    largestKeys: entries.slice(0, 10),
  };
}
