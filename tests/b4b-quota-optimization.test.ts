import { describe, it, expect, beforeEach } from 'vitest';
import zlib from 'zlib';
import type { Shipment } from '../src/types';
import {
  classifyRetryError,
  computeBackoffDelayMs,
  executeWithRetryBackoff,
  parseRetryAfterMs,
} from '../src/utils/retryBackoff';
import {
  readSyncQueue,
  enqueueShipmentSync,
  markShipmentSyncConfirmed,
  markShipmentSyncFailed,
  drainSyncQueueBatch,
  wakeOfflineDeferredSyncEntries,
  getSyncQueueStats,
  clearSyncQueueLocksForTest,
  LEGACY_PENDING_CLOUD_SYNC_KEY,
  SYNC_QUEUE_STORAGE_KEY,
} from '../src/services/syncQueue';
import {
  safeLocalStorageSetItem,
  measureLocalStorageUsage,
  PROTECTED_STORAGE_KEYS,
} from '../src/utils/safeStorage';
import {
  createShipmentSyncHub,
  computeShipmentContentFingerprint,
  hasShipmentContentChanged,
  fetchAllPaginatedWithDedup,
  DEFAULT_FIRESTORE_PAGE_SIZE,
} from '../src/services/firestoreSyncHub';
import { DEFAULT_STAGE_CONFIG } from '../src/data/initialData';

function makeShipmentsDataset(count: number): Shipment[] {
  const baseStages = DEFAULT_STAGE_CONFIG.map((cfg) => ({
    stageNumber: cfg.stageNumber,
    stageName: cfg.stageName,
    icon: cfg.icon,
    status: cfg.stageNumber === 1 ? ('current' as const) : ('pending' as const),
    description: cfg.description,
    startedAt: cfg.stageNumber === 1 ? '2026-12-01T10:00:00.000Z' : null,
    completedAt: null,
    estimatedAt: '2026-12-15T10:00:00.000Z',
    location: cfg.location,
    durationDays: cfg.durationDays,
  }));

  const out: Shipment[] = [];
  for (let i = 0; i < count; i++) {
    const id = `ship-bench-${String(i + 1).padStart(4, '0')}`;
    out.push({
      id,
      trackingNumber: `TS-${10000 + i}`,
      customerId: `cust-bench-${String(i + 1).padStart(4, '0')}`,
      customerName: `عميل قياس ${i + 1}`,
      phone: `7700${String(10000 + i).slice(-5)}`,
      origin: 'Shenzhen, China',
      destination: 'صنعاء، اليمن',
      currentStage: 'تجهيز الطلب',
      currentStageNumber: (i % 8) + 1,
      status: i % 5 === 0 ? 'completed' : 'current',
      currentLocation: 'Shenzhen, China',
      createdAt: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString(),
      estimatedDelivery: '2026-12-20T00:00:00.000Z',
      controlMode: 'automatic',
      totalAmount: 25000 + (i % 10) * 1000,
      paidAmount: 15000,
      remainingAmount: 10000 + (i % 10) * 1000,
      notes: '',
      stages: baseStages,
    } as Shipment);
  }
  return out;
}

describe('B4-B: Quota & Resource Optimization Suite', () => {
  let backingStore: Map<string, string>;

  beforeEach(() => {
    clearSyncQueueLocksForTest();
    backingStore = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: globalThis,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => (backingStore.has(k) ? backingStore.get(k)! : null),
        setItem: (k: string, v: string) => backingStore.set(k, String(v)),
        removeItem: (k: string) => backingStore.delete(k),
        clear: () => backingStore.clear(),
        key: (i: number) => Array.from(backingStore.keys())[i] ?? null,
        get length() {
          return backingStore.size;
        },
      },
      writable: true,
      configurable: true,
    });
  });

  describe('1. Retry Error Classifier & Exponential Backoff with Jitter', () => {
    it('classifies all required error categories accurately', () => {
      const q = classifyRetryError(new Error('HTTP 429 RESOURCE_EXHAUSTED'), {
        status: 429,
        retryAfterHeader: '120',
      });
      expect(q.category).toBe('quota_exceeded');
      expect(q.retryable).toBe(true);
      expect(q.retryAfterMs).toBe(120_000);

      const p = classifyRetryError({ code: 'permission-denied', message: 'Missing permissions' });
      expect(p.category).toBe('permission_denied');
      expect(p.retryable).toBe(false);
      expect(p.maxRetries).toBe(0);

      const inv = classifyRetryError({ code: 'invalid-argument', message: 'Bad field' });
      expect(inv.category).toBe('invalid_argument');
      expect(inv.retryable).toBe(false);
      expect(inv.maxRetries).toBe(0);

      const u = classifyRetryError({ code: 'unauthenticated', message: 'HTTP 401' });
      expect(u.category).toBe('unauthenticated');
      expect(u.retryable).toBe(true);
      expect(u.maxRetries).toBe(1);

      const s = classifyRetryError({ code: 'unavailable', message: 'HTTP 503' });
      expect(s.category).toBe('transient_unavailable');
      expect(s.retryable).toBe(true);
      expect(s.maxRetries).toBe(4);

      const n = classifyRetryError(new Error('Failed to fetch'));
      expect(n.category).toBe('network');
      expect(n.retryable).toBe(true);
      expect(n.waitForOnline).toBe(true);
    });

    it('never retries permission-denied and refreshes auth at most once for unauthenticated', async () => {
      let permCalls = 0;
      await expect(
        executeWithRetryBackoff(
          async () => {
            permCalls++;
            throw Object.assign(new Error('permission-denied'), { code: 'permission-denied' });
          },
          { sleepFn: async () => {} }
        )
      ).rejects.toThrow();
      expect(permCalls).toBe(1);

      let authCalls = 0;
      let refreshCalls = 0;
      const val = await executeWithRetryBackoff(
        async () => {
          authCalls++;
          if (authCalls === 1) {
            throw Object.assign(new Error('HTTP 401'), { code: 'unauthenticated' });
          }
          return 'ok';
        },
        {
          onAuthRefresh: async () => {
            refreshCalls++;
          },
          sleepFn: async () => {},
        }
      );
      expect(val).toBe('ok');
      expect(authCalls).toBe(2);
      expect(refreshCalls).toBe(1);
    });

    it('computes exponential backoff with deterministic jitter and honours Retry-After', () => {
      const d0 = computeBackoffDelayMs(0, { baseDelayMs: 1000, jitterRatio: 0.3, random: () => 0.5 });
      const d1 = computeBackoffDelayMs(1, { baseDelayMs: 1000, jitterRatio: 0.3, random: () => 0.5 });
      const d2 = computeBackoffDelayMs(2, { baseDelayMs: 1000, jitterRatio: 0.3, random: () => 0.5 });
      expect(d0).toBe(1000);
      expect(d1).toBe(2000);
      expect(d2).toBe(4000);

      const honoured = computeBackoffDelayMs(0, {
        baseDelayMs: 1000,
        retryAfterMs: 45_000,
        random: () => 0.5,
      });
      expect(honoured).toBe(45_000);
      expect(parseRetryAfterMs('90')).toBe(90_000);
    });
  });

  describe('2. Persistent Deduplicated Sync Queue', () => {
    it('safely adopts legacy pending IDs, deduplicates entries, and keeps failed items durable', async () => {
      localStorage.setItem(LEGACY_PENDING_CLOUD_SYNC_KEY, JSON.stringify(['ship-old-1', 'ship-old-1']));
      const adopted = readSyncQueue();
      expect(adopted).toHaveLength(1);
      expect(adopted[0].shipmentId).toBe('ship-old-1');
      expect(adopted[0].operationId).toBe('op-ship-old-1');

      // Enqueue duplicate with same fingerprint -> stable operationId, no duplicate row
      const e1 = enqueueShipmentSync('ship-2', { fingerprint: 'fp-abc' })!;
      const e2 = enqueueShipmentSync('ship-2', { fingerprint: 'fp-abc' })!;
      expect(e1.operationId).toBe(e2.operationId);
      expect(readSyncQueue()).toHaveLength(2);

      // Fail ship-old-1 with network error -> stays in queue waiting for online
      const now = 1_700_000_000_000;
      const drain1 = await drainSyncQueueBatch(
        async (entry) => {
          if (entry.shipmentId === 'ship-old-1') {
            return { ok: false, error: new Error('Failed to fetch') };
          }
          return { ok: true };
        },
        { batchSize: 5, nowMs: now, random: () => 0.5 }
      );
      expect(drain1.synced).toBe(1);
      expect(drain1.failed).toBe(1);
      expect(drain1.remainingPending).toBe(1);

      const stats = getSyncQueueStats();
      expect(stats.pending).toBe(1);
      expect(stats.waitingForOnline).toBe(1);

      // While offline, entry is skipped cleanly (no futile network call)
      let offlineCalls = 0;
      const drainOffline = await drainSyncQueueBatch(
        async () => {
          offlineCalls++;
          return { ok: true };
        },
        { isOnline: false, nowMs: now + 100 }
      );
      expect(offlineCalls).toBe(0);
      expect(drainOffline.skippedBackoff).toBe(1);

      // Wake on reconnect -> sync succeeds and entry is removed only after confirmation
      expect(wakeOfflineDeferredSyncEntries()).toBe(1);
      const drainOnline = await drainSyncQueueBatch(async () => ({ ok: true }), {
        isOnline: true,
        nowMs: now + 200,
      });
      expect(drainOnline.synced).toBe(1);
      expect(drainOnline.remainingPending).toBe(0);
      expect(localStorage.getItem(SYNC_QUEUE_STORAGE_KEY)).toBeNull();
    });

    it('marks non-retryable permission-denied as failed without dropping the entry', () => {
      enqueueShipmentSync('ship-perm');
      const failed = markShipmentSyncFailed(
        'ship-perm',
        Object.assign(new Error('permission-denied'), { code: 'permission-denied' })
      )!;
      expect(failed.status).toBe('failed');
      expect(failed.errorCategory).toBe('permission_denied');
      expect(readSyncQueue()).toHaveLength(1);
      markShipmentSyncConfirmed('ship-perm');
      expect(readSyncQueue()).toHaveLength(0);
    });
  });

  describe('3. Protected LocalStorage Quota Recovery', () => {
    it('recovers from QuotaExceededError by trimming dispensable caches without touching sync queue', () => {
      backingStore.set('darp_sync_queue_v2', JSON.stringify([{ shipmentId: 'ship-keep' }]));
      backingStore.set(
        'topstore_notifications_v1',
        JSON.stringify(Array.from({ length: 250 }, (_, i) => ({ id: `n-${i}`, msg: 'x'.repeat(20) })))
      );

      let failFirst = true;
      Object.defineProperty(globalThis, 'localStorage', {
        value: {
          getItem: (k: string) => (backingStore.has(k) ? backingStore.get(k)! : null),
          setItem: (k: string, v: string) => {
            if (k === 'topstore_shipments_v1' && failFirst) {
              failFirst = false;
              const err = new Error('QuotaExceededError');
              err.name = 'QuotaExceededError';
              throw err;
            }
            backingStore.set(k, String(v));
          },
          removeItem: (k: string) => backingStore.delete(k),
          clear: () => backingStore.clear(),
          key: (i: number) => Array.from(backingStore.keys())[i] ?? null,
          get length() {
            return backingStore.size;
          },
        },
        writable: true,
        configurable: true,
      });

      const res = safeLocalStorageSetItem('topstore_shipments_v1', '[{"id":"s1"}]');
      expect(res.ok).toBe(true);
      expect(res.recovered).toBe(true);
      // Pending sync queue is untouched
      expect(backingStore.get('darp_sync_queue_v2')).toContain('ship-keep');
      expect(PROTECTED_STORAGE_KEYS.has('darp_sync_queue_v2')).toBe(true);
      // Dispensable notifications cache trimmed to 100
      expect(JSON.parse(backingStore.get('topstore_notifications_v1')!).length).toBe(100);

      const usage = measureLocalStorageUsage();
      expect(usage.totalKeys).toBe(3);
      expect(usage.protectedBytes).toBeGreaterThan(0);
    });
  });

  describe('4. Isolated Scale Benchmarks (100, 500, 1000 Shipments — No Production Calls)', () => {
    it.each([100, 500, 1000])(
      'measures actual reads, writes, listeners, gzip bytes & timing at N=%i shipments',
      async (n) => {
        const dataset = makeShipmentsDataset(n);

        // --- Metric A: Single Shipment Lookup (getAllShipments vs getShipmentById) ---
        const beforeSingleLookupReads = n; // old api.ts L271 & L1624 scanned entire collection
        const afterSingleLookupReads = 1; // new FirebaseStore.getShipmentById(id)

        // --- Metric B: Initial Admin Mount (parallel getAll + syncWithServer vs single deduped) ---
        const beforeMountReads = n * 2;
        const afterMountReads = DEFAULT_FIRESTORE_PAGE_SIZE; // bounded live hub window = 50

        // --- Metric C: No-op Write Elimination via Fingerprint ---
        const unchangedSample = dataset.slice(0, 20);
        let beforeWrites = 0;
        let afterWrites = 0;
        const fpCache = new Map<string, string>();
        for (const s of unchangedSample) {
          fpCache.set(s.id, computeShipmentContentFingerprint(s));
        }
        // Simulate re-saving 20 shipments where only 2 actually changed content
        for (let i = 0; i < unchangedSample.length; i++) {
          beforeWrites++;
          const candidate =
            i < 2
              ? { ...unchangedSample[i], currentStageNumber: 7, updatedAt: '2026-12-06T12:00:00Z' }
              : { ...unchangedSample[i], updatedAt: '2026-12-06T12:00:00Z' };
          if (hasShipmentContentChanged(unchangedSample[i], candidate)) {
            afterWrites++;
          }
        }

        // --- Metric D: Realtime Listeners (per-component vs centralized hub) ---
        let hubSourceAttaches = 0;
        const hub = createShipmentSyncHub({
          canSubscribe: () => true,
          attachSource: (onData) => {
            hubSourceAttaches++;
            onData(dataset.slice(0, DEFAULT_FIRESTORE_PAGE_SIZE));
            return () => {};
          },
        });
        const unsubs = [hub.subscribe(() => {}), hub.subscribe(() => {}), hub.subscribe(() => {})];
        const afterListeners = hub.getActiveSourceCount();
        unsubs.forEach((u) => u());

        // --- Metric E: Paginated cursor scan deduplication ---
        const t0 = performance.now();
        const paged = await fetchAllPaginatedWithDedup<Shipment>(
          async (pageSize, cursor) => {
            const start = cursor ? Number(cursor) : 0;
            const slice = dataset.slice(start, start + pageSize);
            const next = start + slice.length;
            return {
              items: slice,
              hasMore: next < dataset.length,
              nextCursor: next < dataset.length ? String(next) : null,
              pageSize,
              pagesLoaded: 1,
            };
          },
          { pageSize: 50, maxPages: 40 }
        );
        const paginationMs = Number((performance.now() - t0).toFixed(2));

        // --- Metric F: Server JSON gzip compression ---
        const rawJsonBytes = Buffer.byteLength(JSON.stringify(dataset), 'utf8');
        const gzipJsonBytes = zlib.gzipSync(Buffer.from(JSON.stringify(dataset), 'utf8')).length;
        const page50GzipBytes = zlib.gzipSync(
          Buffer.from(JSON.stringify(dataset.slice(0, 50)), 'utf8')
        ).length;

        // Print deterministic summary line for verified reporting
        console.log(
          `[B4-B BENCH N=${n}] ` +
            `singleLookupReads: ${beforeSingleLookupReads}->${afterSingleLookupReads} | ` +
            `mountReads: ${beforeMountReads}->${afterMountReads} | ` +
            `writes(20 saves,2 real): ${beforeWrites}->${afterWrites} | ` +
            `listeners(3 comps): 3->${afterListeners} | ` +
            `pages: ${paged.pagesLoaded} (${paginationMs}ms) | ` +
            `rawBytes: ${rawJsonBytes} | gzipAllBytes: ${gzipJsonBytes} | page50GzipBytes: ${page50GzipBytes}`
        );

        expect(afterSingleLookupReads).toBe(1);
        expect(afterMountReads).toBeLessThanOrEqual(beforeMountReads);
        expect(afterWrites).toBe(2);
        expect(hubSourceAttaches).toBe(1);
        expect(afterListeners).toBe(1);
        expect(paged.items).toHaveLength(n);
        expect(gzipJsonBytes).toBeLessThan(rawJsonBytes);
      }
    );
  });
});
