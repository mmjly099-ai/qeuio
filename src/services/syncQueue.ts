/**
 * B4-B: Persistent, Deduplicated, Backoff-Aware Cloud Sync Queue.
 *
 * Design notes (IndexedDB study):
 * Because this queue intentionally stores ONLY lightweight operation metadata
 * (shipmentId, operationId, status, timestamps, attempt count — ZERO Base64 or
 * invoice payloads), 500 queued items occupy < 65 KB total. Separating it into
 * its own protected localStorage key (`darp_sync_queue_v2`) while safely reading
 * legacy `darp_pending_cloud_shipments_v1` IDs guarantees synchronous durability
 * across browser closes without introducing risky async IndexedDB migrations
 * in restricted iframes.
 */

import {
  classifyRetryError,
  computeBackoffDelayMs,
  type RetryErrorCategory,
} from '../utils/retryBackoff';
import { safeLocalStorageSetItem } from '../utils/safeStorage';

export const SYNC_QUEUE_STORAGE_KEY = 'darp_sync_queue_v2';
export const LEGACY_PENDING_CLOUD_SYNC_KEY = 'darp_pending_cloud_shipments_v1';
export const MAX_SYNC_QUEUE_ENTRIES = 500;
export const DEFAULT_SYNC_BATCH_SIZE = 5;
export const DEFAULT_MAX_SYNC_ATTEMPTS = 6;

export type SyncQueueItemStatus = 'pending' | 'syncing' | 'synced' | 'failed';

export interface SyncQueueEntry {
  operationId: string;
  shipmentId: string;
  status: SyncQueueItemStatus;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt: string | null;
  nextRetryAt: number;
  waitForOnline: boolean;
  errorCategory: RetryErrorCategory | null;
  lastError: string | null;
}

export interface SyncQueueDrainResult {
  attempted: number;
  synced: number;
  failed: number;
  skippedBackoff: number;
  skippedLocked: number;
  remainingPending: number;
}

// Per-shipment concurrency lock preventing conflicting overlapping saves
const activeShipmentLocks = new Set<string>();

function buildStableOperationId(shipmentId: string, fingerprint?: string): string {
  const safeId = String(shipmentId || '').replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 64);
  if (!fingerprint) {
    return `op-${safeId}`;
  }
  // Lightweight deterministic FNV-1a 32-bit hash for stable idempotent operationId
  let hash = 0x811c9dc5;
  for (let i = 0; i < fingerprint.length; i++) {
    hash ^= fingerprint.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `op-${safeId}-${hex}`;
}

function readLegacyPendingIds(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LEGACY_PENDING_CLOUD_SYNC_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)))
      : [];
  } catch {
    return [];
  }
}

function writeLegacyPendingIdsMirror(entries: SyncQueueEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  const activeIds = entries
    .filter((e) => e.status !== 'synced')
    .map((e) => e.shipmentId);
  if (activeIds.length === 0) {
    try {
      localStorage.removeItem(LEGACY_PENDING_CLOUD_SYNC_KEY);
    } catch {
      // ignore
    }
  } else {
    safeLocalStorageSetItem(LEGACY_PENDING_CLOUD_SYNC_KEY, JSON.stringify(activeIds));
  }
}

function persistQueue(entries: SyncQueueEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  const active = entries.filter((e) => e.status !== 'synced').slice(-MAX_SYNC_QUEUE_ENTRIES);
  if (active.length === 0) {
    try {
      localStorage.removeItem(SYNC_QUEUE_STORAGE_KEY);
    } catch {
      // ignore
    }
  } else {
    safeLocalStorageSetItem(SYNC_QUEUE_STORAGE_KEY, JSON.stringify(active));
  }
  // Keep legacy key mirrored so older readers / tests never see missing pending IDs
  writeLegacyPendingIdsMirror(active);
}

/**
 * Reads all durable pending/failed queue entries, transparently adopting any
 * legacy IDs from `darp_pending_cloud_shipments_v1` without dropping data.
 * Any entry left stuck in `syncing` after a browser crash/reload is safely reset to `pending`.
 */
export function readSyncQueue(): SyncQueueEntry[] {
  if (typeof localStorage === 'undefined') return [];
  const map = new Map<string, SyncQueueEntry>();
  const nowIso = new Date().toISOString();

  try {
    const raw = localStorage.getItem(SYNC_QUEUE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item.shipmentId !== 'string' || !item.shipmentId) continue;
          const entry: SyncQueueEntry = {
            operationId:
              typeof item.operationId === 'string' && item.operationId
                ? item.operationId
                : buildStableOperationId(item.shipmentId),
            shipmentId: item.shipmentId,
            // Recover entries stuck in `syncing` if not actively locked in this tab
            status:
              item.status === 'syncing' && !activeShipmentLocks.has(item.shipmentId)
                ? 'pending'
                : item.status === 'failed' || item.status === 'syncing' || item.status === 'synced'
                ? item.status
                : 'pending',
            attempts: Math.max(0, Number(item.attempts || 0)),
            maxAttempts: Math.max(1, Number(item.maxAttempts || DEFAULT_MAX_SYNC_ATTEMPTS)),
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : nowIso,
            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : nowIso,
            lastAttemptAt: typeof item.lastAttemptAt === 'string' ? item.lastAttemptAt : null,
            nextRetryAt: Number.isFinite(Number(item.nextRetryAt)) ? Number(item.nextRetryAt) : 0,
            waitForOnline: Boolean(item.waitForOnline),
            errorCategory: item.errorCategory ?? null,
            lastError: typeof item.lastError === 'string' ? item.lastError : null,
          };
          if (entry.status !== 'synced') {
            map.set(entry.shipmentId, entry);
          }
        }
      }
    }
  } catch {
    // Corrupted JSON falls back cleanly to legacy pending IDs below
  }

  // Safely merge any legacy IDs without deleting them prematurely
  const legacyIds = readLegacyPendingIds();
  let adoptedLegacy = false;
  for (const id of legacyIds) {
    if (!map.has(id)) {
      adoptedLegacy = true;
      map.set(id, {
        operationId: buildStableOperationId(id),
        shipmentId: id,
        status: 'pending',
        attempts: 0,
        maxAttempts: DEFAULT_MAX_SYNC_ATTEMPTS,
        createdAt: nowIso,
        updatedAt: nowIso,
        lastAttemptAt: null,
        nextRetryAt: 0,
        waitForOnline: false,
        errorCategory: null,
        lastError: null,
      });
    }
  }

  const list = Array.from(map.values());
  if (adoptedLegacy) {
    persistQueue(list);
  }
  return list;
}

/**
 * Enqueues a shipment for cloud sync. Deduplicates strictly by `shipmentId`.
 * If the shipment already exists with the same content fingerprint, preserves its
 * stable `operationId` and avoids creating duplicate queue items.
 */
export function enqueueShipmentSync(
  shipmentId: string,
  options?: { fingerprint?: string; operationId?: string; forceImmediate?: boolean }
): SyncQueueEntry | null {
  if (!shipmentId) return null;
  const entries = readSyncQueue();
  const nowIso = new Date().toISOString();
  const nextOpId =
    options?.operationId || buildStableOperationId(shipmentId, options?.fingerprint);

  const existingIdx = entries.findIndex((e) => e.shipmentId === shipmentId);
  if (existingIdx !== -1) {
    const existing = entries[existingIdx];
    const contentChanged = Boolean(options?.fingerprint && existing.operationId !== nextOpId);
    const updated: SyncQueueEntry = {
      ...existing,
      operationId: nextOpId,
      status: activeShipmentLocks.has(shipmentId) ? 'syncing' : 'pending',
      updatedAt: nowIso,
      // Reset attempts/backoff when user makes a fresh edit or forces retry
      attempts: contentChanged || options?.forceImmediate ? 0 : existing.attempts,
      nextRetryAt: contentChanged || options?.forceImmediate ? 0 : existing.nextRetryAt,
      waitForOnline: contentChanged || options?.forceImmediate ? false : existing.waitForOnline,
      errorCategory: contentChanged ? null : existing.errorCategory,
      lastError: contentChanged ? null : existing.lastError,
    };
    entries[existingIdx] = updated;
    persistQueue(entries);
    return updated;
  }

  const fresh: SyncQueueEntry = {
    operationId: nextOpId,
    shipmentId,
    status: 'pending',
    attempts: 0,
    maxAttempts: DEFAULT_MAX_SYNC_ATTEMPTS,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastAttemptAt: null,
    nextRetryAt: 0,
    waitForOnline: false,
    errorCategory: null,
    lastError: null,
  };
  entries.push(fresh);
  persistQueue(entries);
  return fresh;
}

/**
 * Removes a shipment from the sync queue ONLY after confirmed cloud save.
 */
export function markShipmentSyncConfirmed(shipmentId: string): void {
  if (!shipmentId) return;
  const entries = readSyncQueue();
  const next = entries.filter((e) => e.shipmentId !== shipmentId);
  if (next.length !== entries.length) {
    persistQueue(next);
  }
}

/**
 * Records a failed sync attempt with classified exponential backoff.
 * NEVER drops the entry from the queue so user edits are never lost.
 */
export function markShipmentSyncFailed(
  shipmentId: string,
  error: unknown,
  options?: { nowMs?: number; random?: () => number; retryAfterHeader?: string | number | null }
): SyncQueueEntry | null {
  if (!shipmentId) return null;
  const entries = readSyncQueue();
  const idx = entries.findIndex((e) => e.shipmentId === shipmentId);
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const classified = classifyRetryError(error, { retryAfterHeader: options?.retryAfterHeader });
  const rawMessage = error instanceof Error ? error.message : String(error || classified.arabicReason);

  const prev: SyncQueueEntry =
    idx !== -1
      ? entries[idx]
      : {
          operationId: buildStableOperationId(shipmentId),
          shipmentId,
          status: 'pending',
          attempts: 0,
          maxAttempts: DEFAULT_MAX_SYNC_ATTEMPTS,
          createdAt: nowIso,
          updatedAt: nowIso,
          lastAttemptAt: null,
          nextRetryAt: 0,
          waitForOnline: false,
          errorCategory: null,
          lastError: null,
        };

  const nextAttempts = prev.attempts + 1;
  const effectiveMax = Math.min(prev.maxAttempts, Math.max(1, classified.maxRetries || 1));
  const terminal = !classified.retryable || nextAttempts >= effectiveMax;

  const delayMs = terminal
    ? 0
    : computeBackoffDelayMs(nextAttempts - 1, {
        baseDelayMs: classified.category === 'quota_exceeded' ? 60_000 : 2_000,
        maxDelayMs: classified.category === 'quota_exceeded' ? 15 * 60_000 : 5 * 60_000,
        retryAfterMs: classified.retryAfterMs,
        random: options?.random,
      });

  const updated: SyncQueueEntry = {
    ...prev,
    status: terminal ? 'failed' : 'pending',
    attempts: nextAttempts,
    updatedAt: nowIso,
    lastAttemptAt: nowIso,
    nextRetryAt: terminal ? Number.MAX_SAFE_INTEGER : nowMs + delayMs,
    waitForOnline: classified.waitForOnline,
    errorCategory: classified.category,
    lastError: `${classified.arabicReason} (${rawMessage.slice(0, 140)})`,
  };

  if (idx !== -1) entries[idx] = updated;
  else entries.push(updated);
  persistQueue(entries);
  return updated;
}

/**
 * Acquires a per-shipment lock so two conflicting saves for the same shipment
 * cannot run concurrently.
 */
export function isShipmentSyncLocked(shipmentId: string): boolean {
  return activeShipmentLocks.has(shipmentId);
}

export function clearSyncQueueLocksForTest(): void {
  activeShipmentLocks.clear();
}

/**
 * Resets network-deferred (`waitForOnline`) entries so they become eligible immediately
 * when the browser regains connectivity.
 */
export function wakeOfflineDeferredSyncEntries(): number {
  const entries = readSyncQueue();
  let woken = 0;
  for (const entry of entries) {
    if (entry.waitForOnline && entry.status === 'pending') {
      entry.waitForOnline = false;
      entry.nextRetryAt = 0;
      woken++;
    }
  }
  if (woken > 0) persistQueue(entries);
  return woken;
}

/**
 * Drains at most `batchSize` eligible queued operations sequentially, respecting
 * backoff timers, online status, and per-shipment concurrency locks.
 * Failed items ALWAYS remain in the durable queue.
 */
export async function drainSyncQueueBatch(
  syncOne: (entry: SyncQueueEntry) => Promise<{ ok: boolean; error?: unknown }>,
  options?: {
    batchSize?: number;
    forceRetryFailed?: boolean;
    isOnline?: boolean;
    nowMs?: number;
    random?: () => number;
  }
): Promise<SyncQueueDrainResult> {
  const batchSize = Math.max(1, Math.min(25, options?.batchSize ?? DEFAULT_SYNC_BATCH_SIZE));
  const nowMs = options?.nowMs ?? Date.now();
  const isOnline =
    options?.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);

  const entries = readSyncQueue();
  let attempted = 0;
  let synced = 0;
  let failed = 0;
  let skippedBackoff = 0;
  let skippedLocked = 0;

  for (const entry of entries) {
    if (attempted >= batchSize) break;
    if (entry.status === 'synced') continue;
    if (entry.status === 'failed' && !options?.forceRetryFailed) continue;

    if (activeShipmentLocks.has(entry.shipmentId)) {
      skippedLocked++;
      continue;
    }

    if (!options?.forceRetryFailed) {
      if (entry.waitForOnline && !isOnline) {
        skippedBackoff++;
        continue;
      }
      if (entry.nextRetryAt > nowMs) {
        skippedBackoff++;
        continue;
      }
    }

    activeShipmentLocks.add(entry.shipmentId);
    attempted++;
    try {
      // Persist `syncing` status
      const snap = readSyncQueue();
      const target = snap.find((e) => e.shipmentId === entry.shipmentId);
      if (target) {
        target.status = 'syncing';
        target.updatedAt = new Date(nowMs).toISOString();
        persistQueue(snap);
      }

      const res = await syncOne(entry);
      if (res.ok) {
        markShipmentSyncConfirmed(entry.shipmentId);
        synced++;
      } else {
        markShipmentSyncFailed(entry.shipmentId, res.error || new Error('Sync returned ok=false'), {
          nowMs,
          random: options?.random,
        });
        failed++;
      }
    } catch (err) {
      markShipmentSyncFailed(entry.shipmentId, err, { nowMs, random: options?.random });
      failed++;
    } finally {
      activeShipmentLocks.delete(entry.shipmentId);
    }
  }

  return {
    attempted,
    synced,
    failed,
    skippedBackoff,
    skippedLocked,
    remainingPending: readSyncQueue().length,
  };
}

export function getSyncQueueStats(): {
  total: number;
  pending: number;
  syncing: number;
  failed: number;
  waitingForOnline: number;
  entries: SyncQueueEntry[];
} {
  const entries = readSyncQueue();
  return {
    total: entries.length,
    pending: entries.filter((e) => e.status === 'pending').length,
    syncing: entries.filter((e) => e.status === 'syncing').length,
    failed: entries.filter((e) => e.status === 'failed').length,
    waitingForOnline: entries.filter((e) => e.waitForOnline && e.status === 'pending').length,
    entries,
  };
}
