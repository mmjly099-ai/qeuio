import type { Shipment } from '../types';

export const DEFAULT_FIRESTORE_PAGE_SIZE = 50;
export const DEFAULT_LIVE_SHIPMENTS_LIMIT = 50;

export type ShipmentListenerCallback = (shipments: Shipment[]) => void;

export interface PaginatedQueryResult<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
  pageSize: number;
  pagesLoaded: number;
  error?: string;
}

export interface ShipmentSyncHub {
  subscribe: (callback: ShipmentListenerCallback) => () => void;
  reset: () => void;
  getSubscriberCount: () => number;
  getActiveSourceCount: () => number;
  getLastSnapshot: () => Shipment[] | null;
  getLimit: () => number;
}

/**
 * Pure deterministic deduplication preserving first occurrence order.
 */
export function dedupeRecordsById<T extends { id?: string }>(
  items: T[],
  existingIds?: Set<string>
): T[] {
  const seen = existingIds || new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const id = item && typeof item.id === 'string' ? item.id : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

function toTimestampMs(val?: string | null): number {
  if (!val) return 0;
  const ms = new Date(val).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Deterministic shipment sort: newest `updatedAt || createdAt` first, tie-broken by `id`.
 */
export function sortShipmentsNewestFirst(list: Shipment[]): Shipment[] {
  return [...list].sort((a, b) => {
    const diff =
      toTimestampMs(b.updatedAt || b.createdAt) - toTimestampMs(a.updatedAt || a.createdAt);
    if (diff !== 0) return diff;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });
}

/**
 * Safe conflict-aware merge between existing shipments (e.g. local/historical) and incoming
 * live/cloud shipments:
 * - Respects tombstones (`deletedIds`) so deleted shipments never resurrect.
 * - Never overwrites a strictly newer shipment (`updatedAt || createdAt`) with an older one.
 * - Preserves historical records not included in the bounded live window.
 * - Deduplicates strictly by `id`.
 */
export function mergeShipmentsSafely(
  existingList: Shipment[],
  incomingList: Shipment[],
  deletedIds: Iterable<string> = []
): Shipment[] {
  const deletedSet = new Set<string>();
  for (const id of deletedIds) {
    if (id) deletedSet.add(id);
  }

  const mergedMap = new Map<string, Shipment>();

  for (const item of existingList) {
    if (!item || !item.id || deletedSet.has(item.id)) continue;
    const prev = mergedMap.get(item.id);
    if (!prev) {
      mergedMap.set(item.id, item);
    } else if (
      toTimestampMs(item.updatedAt || item.createdAt) >
      toTimestampMs(prev.updatedAt || prev.createdAt)
    ) {
      mergedMap.set(item.id, item);
    }
  }

  for (const incoming of incomingList) {
    if (!incoming || !incoming.id || deletedSet.has(incoming.id)) continue;
    const prev = mergedMap.get(incoming.id);
    if (!prev) {
      mergedMap.set(incoming.id, incoming);
    } else {
      const incomingTime = toTimestampMs(incoming.updatedAt || incoming.createdAt);
      const prevTime = toTimestampMs(prev.updatedAt || prev.createdAt);
      const incomingVer = Math.max(Number(incoming.version || 0), Number(incoming.syncVersion || 0));
      const prevVer = Math.max(Number(prev.version || 0), Number(prev.syncVersion || 0));
      if (incomingTime > prevTime || (incomingTime === prevTime && incomingVer >= prevVer)) {
        mergedMap.set(incoming.id, incoming);
      }
    }
  }

  return sortShipmentsNewestFirst(Array.from(mergedMap.values()));
}

/**
 * Stable deep JSON serializer with sorted object keys for deterministic no-op comparison.
 */
function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const parts: string[] = [];
  for (const k of keys) {
    const v = (value as Record<string, unknown>)[k];
    if (v === undefined) continue;
    parts.push(`${JSON.stringify(k)}:${stableStringify(v)}`);
  }
  return `{${parts.join(',')}}`;
}

const VOLATILE_SYNC_KEYS = new Set([
  'updatedAt',
  'lastSyncedAt',
  'lastSyncOpId',
  'operationId',
  'syncVersion',
  'version',
  'actorId',
  'operationStatus',
  'cloudSyncState',
  'lastSyncError',
  'lastEvaluatedAt',
]);

/**
 * Computes a deterministic content fingerprint for a shipment, excluding volatile
 * sync metadata so identical payloads do not trigger redundant Firestore writes.
 */
export function computeShipmentContentFingerprint(shipment: Partial<Shipment> | null | undefined): string {
  if (!shipment || typeof shipment !== 'object') return '';
  const stripped: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(shipment)) {
    if (VOLATILE_SYNC_KEYS.has(k) || v === undefined) continue;
    stripped[k] = v;
  }
  return stableStringify(stripped);
}

/**
 * Returns true only when meaningful shipment content differs between `prev` and `next`.
 */
export function hasShipmentContentChanged(
  prev: Partial<Shipment> | null | undefined,
  next: Partial<Shipment> | null | undefined
): boolean {
  if (!prev && !next) return false;
  if (!prev || !next) return true;
  return computeShipmentContentFingerprint(prev) !== computeShipmentContentFingerprint(next);
}

/**
 * Creates a reference-counted, single-source real-time hub for shipments.
 * Guarantees at most ONE underlying `onSnapshot` listener regardless of how many
 * components (`App.tsx`, `AdminDashboard.tsx`, etc.) subscribe concurrently.
 * Automatically unsubscribes when the last subscriber detaches or `reset()` is called.
 * Performs ZERO writes inside `onSnapshot`.
 */
export function createShipmentSyncHub(options: {
  canSubscribe: () => boolean;
  attachSource: (
    onData: (shipments: Shipment[]) => void,
    onError: (err: unknown) => void,
    liveLimit: number
  ) => () => void;
  onError?: (err: unknown) => void;
  liveLimit?: number;
}): ShipmentSyncHub {
  const liveLimit = Math.max(1, options.liveLimit ?? DEFAULT_LIVE_SHIPMENTS_LIMIT);
  const subscribers = new Set<ShipmentListenerCallback>();
  let sourceUnsubscribe: (() => void) | null = null;
  let lastSnapshot: Shipment[] | null = null;

  const detachSource = () => {
    if (sourceUnsubscribe) {
      const fn = sourceUnsubscribe;
      sourceUnsubscribe = null;
      try {
        fn();
      } catch {
        // Ignore teardown errors on already-closed listener
      }
    }
  };

  const ensureSourceAttached = () => {
    if (sourceUnsubscribe) return;
    if (!options.canSubscribe()) return;

    sourceUnsubscribe = options.attachSource(
      (shipments) => {
        const ordered = sortShipmentsNewestFirst(Array.isArray(shipments) ? shipments : []);
        lastSnapshot = ordered;
        for (const cb of Array.from(subscribers)) {
          try {
            cb(ordered);
          } catch (cbErr) {
            console.warn('[Firestore SyncHub] Subscriber callback error:', cbErr);
          }
        }
      },
      (err) => {
        detachSource();
        options.onError?.(err);
      },
      liveLimit
    );
  };

  return {
    subscribe(callback: ShipmentListenerCallback): () => void {
      if (!options.canSubscribe()) {
        return () => {};
      }
      subscribers.add(callback);
      ensureSourceAttached();

      // Immediately deliver cached snapshot to new subscriber without extra Firestore reads
      if (lastSnapshot !== null) {
        try {
          callback(lastSnapshot);
        } catch (cbErr) {
          console.warn('[Firestore SyncHub] Initial cached delivery error:', cbErr);
        }
      }

      let active = true;
      return () => {
        if (!active) return;
        active = false;
        subscribers.delete(callback);
        if (subscribers.size === 0) {
          detachSource();
        }
      };
    },

    reset(): void {
      subscribers.clear();
      lastSnapshot = null;
      detachSource();
    },

    getSubscriberCount(): number {
      return subscribers.size;
    },

    getActiveSourceCount(): number {
      return sourceUnsubscribe ? 1 : 0;
    },

    getLastSnapshot(): Shipment[] | null {
      return lastSnapshot;
    },

    getLimit(): number {
      return liveLimit;
    },
  };
}

/**
 * Collects all pages sequentially using a deterministic cursor callback with
 * cross-page deduplication and a hard `maxPages` cap to avoid unbounded reads.
 */
export async function fetchAllPaginatedWithDedup<T extends { id?: string }>(
  fetchPage: (pageSize: number, afterCursor: string | null) => Promise<PaginatedQueryResult<T>>,
  options?: { pageSize?: number; maxPages?: number }
): Promise<{ items: T[]; pagesLoaded: number; truncated: boolean }> {
  const pageSize = Math.min(200, Math.max(1, options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE));
  const maxPages = Math.min(100, Math.max(1, options?.maxPages ?? 40));
  const seen = new Set<string>();
  const all: T[] = [];
  let cursor: string | null = null;
  let pagesLoaded = 0;
  let truncated = false;

  for (let page = 0; page < maxPages; page++) {
    const res = await fetchPage(pageSize, cursor);
    pagesLoaded++;
    const fresh = dedupeRecordsById(res.items, seen);
    all.push(...fresh);
    if (!res.hasMore || !res.nextCursor || res.nextCursor === cursor) {
      truncated = false;
      break;
    }
    cursor = res.nextCursor;
    if (page === maxPages - 1) {
      truncated = true;
    }
  }

  return { items: all, pagesLoaded, truncated };
}
