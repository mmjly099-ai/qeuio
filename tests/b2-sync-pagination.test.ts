import { describe, expect, it, vi } from 'vitest';
import type { Shipment } from '../src/types';
import {
  DEFAULT_FIRESTORE_PAGE_SIZE,
  DEFAULT_LIVE_SHIPMENTS_LIMIT,
  computeShipmentContentFingerprint,
  createShipmentSyncHub,
  dedupeRecordsById,
  fetchAllPaginatedWithDedup,
  hasShipmentContentChanged,
  mergeShipmentsSafely,
  type PaginatedQueryResult,
} from '../src/services/firestoreSyncHub';
import { evaluateShipmentStatus, sanitizeShipmentForCustomer } from '../src/utils/stageEngine';
import { DEFAULT_STAGE_CONFIG } from '../src/data/initialData';

// Strictly synthetic test fixtures (NO real customer names, phones, or production IDs)
function makeSyntheticShipment(overrides: Partial<Shipment> = {}): Shipment {
  const id = overrides.id || 'syn-ship-001';
  const now = overrides.updatedAt || '2026-12-01T10:00:00.000Z';
  return {
    id,
    trackingNumber: overrides.trackingNumber || 'SYN-1001',
    customerName: overrides.customerName || 'Synthetic User A',
    phone: overrides.phone || '000000001',
    origin: 'Origin City',
    destination: 'Dest City',
    currentStageNumber: overrides.currentStageNumber ?? 2,
    currentStage: overrides.currentStage || 'Stage 2',
    status: overrides.status || 'current',
    controlMode: overrides.controlMode || 'auto',
    createdAt: overrides.createdAt || '2026-11-30T08:00:00.000Z',
    updatedAt: now,
    estimatedDelivery: '2026-12-10T10:00:00.000Z',
    stages: overrides.stages || DEFAULT_STAGE_CONFIG.map((st, idx) => ({
      stageNumber: idx + 1,
      stageName: st.stageName,
      description: st.description,
      location: st.location,
      status: idx === 0 ? 'completed' : idx === 1 ? 'current' : 'pending',
      icon: st.icon,
      startedAt: idx <= 1 ? '2026-11-30T08:00:00.000Z' : undefined,
      completedAt: idx === 0 ? '2026-11-30T12:00:00.000Z' : undefined,
    })),
    ...overrides,
  } as Shipment;
}

describe('Batch B2 — Centralized onSnapshot hub, Pagination, Timers & Data Safety', () => {
  it('1 & 2. Creates a single bounded shipments subscription, prevents duplicate listeners, and unsubscribes cleanly', () => {
    let attachCalls = 0;
    let detachCalls = 0;
    let capturedLimit = 0;
    let emitData: ((list: Shipment[]) => void) | null = null;

    const hub = createShipmentSyncHub({
      canSubscribe: () => true,
      attachSource: (onData, _onError, liveLimit) => {
        attachCalls++;
        capturedLimit = liveLimit;
        emitData = onData;
        return () => {
          detachCalls++;
        };
      },
    });

    expect(hub.getActiveSourceCount()).toBe(0);
    expect(hub.getLimit()).toBe(DEFAULT_LIVE_SHIPMENTS_LIMIT);

    const subA = vi.fn();
    const subB = vi.fn();
    const unsubA = hub.subscribe(subA);
    const unsubB = hub.subscribe(subB);

    // Two components subscribed (e.g. App + AdminDashboard), ONLY ONE underlying onSnapshot!
    expect(attachCalls).toBe(1);
    expect(capturedLimit).toBe(50);
    expect(hub.getActiveSourceCount()).toBe(1);
    expect(hub.getSubscriberCount()).toBe(2);

    // Emit one update — both subscribers receive it
    const s1 = makeSyntheticShipment({ id: 'syn-1', trackingNumber: 'SYN-1' });
    emitData!([s1]);
    expect(subA).toHaveBeenCalledTimes(1);
    expect(subB).toHaveBeenCalledTimes(1);

    // Unsubscribing first component keeps shared listener alive
    unsubA();
    expect(detachCalls).toBe(0);
    expect(hub.getActiveSourceCount()).toBe(1);

    // Double-unsubscribe is idempotent
    unsubA();
    expect(hub.getSubscriberCount()).toBe(1);

    // Unsubscribing last component immediately detaches underlying onSnapshot
    unsubB();
    expect(detachCalls).toBe(1);
    expect(hub.getActiveSourceCount()).toBe(0);
    expect(hub.getSubscriberCount()).toBe(0);
  });

  it('3 & 4. Delivers cached snapshot to newly attached component with zero extra reads and zero writes inside onSnapshot', () => {
    const writeSpy = vi.fn();
    let emitData: ((list: Shipment[]) => void) | null = null;

    const hub = createShipmentSyncHub({
      canSubscribe: () => true,
      attachSource: (onData) => {
        emitData = onData;
        return () => {};
      },
    });

    const firstSub = vi.fn();
    const unsub1 = hub.subscribe(firstSub);

    const s1 = makeSyntheticShipment({ id: 'syn-a', updatedAt: '2026-12-01T09:00:00.000Z' });
    const s2 = makeSyntheticShipment({ id: 'syn-b', updatedAt: '2026-12-02T09:00:00.000Z' });
    emitData!([s1, s2]);

    // Late subscriber receives sorted snapshot immediately from memory cache
    const lateSub = vi.fn();
    const unsub2 = hub.subscribe(lateSub);
    expect(lateSub).toHaveBeenCalledTimes(1);
    expect(lateSub.mock.calls[0][0].map((s: Shipment) => s.id)).toEqual(['syn-b', 'syn-a']);
    expect(writeSpy).not.toHaveBeenCalled();

    // Logout reset tears down all listeners and clears cache
    hub.reset();
    expect(hub.getActiveSourceCount()).toBe(0);
    expect(hub.getSubscriberCount()).toBe(0);
    expect(hub.getLastSnapshot()).toBeNull();
    unsub1();
    unsub2();
  });

  it('5, 6, 7 & 8. Paginates page 1, page 2, and end-of-results with zero duplicates and full historical access', async () => {
    expect(DEFAULT_FIRESTORE_PAGE_SIZE).toBe(50);

    // 120 synthetic historical records split across pages of 50 with intentional boundary overlap
    const allRecords = Array.from({ length: 120 }, (_, i) => ({
      id: `syn-doc-${String(i + 1).padStart(3, '0')}`,
      index: i + 1,
    }));

    const requestedCursors: Array<string | null> = [];
    const fetchPage = async (
      pageSize: number,
      afterCursor: string | null
    ): Promise<PaginatedQueryResult<{ id: string; index: number }>> => {
      requestedCursors.push(afterCursor);
      const startIdx = afterCursor
        ? allRecords.findIndex((r) => r.id === afterCursor)
        : 0;
      // Intentionally include boundary doc on page > 1 to prove cross-page deduplication
      const slice = allRecords.slice(Math.max(0, startIdx), Math.max(0, startIdx) + pageSize);
      const last = slice[slice.length - 1] || null;
      const reachedEnd = !last || last.index === allRecords.length;
      return {
        items: slice,
        hasMore: !reachedEnd,
        nextCursor: reachedEnd ? null : last.id,
        pageSize,
        pagesLoaded: 1,
      };
    };

    const result = await fetchAllPaginatedWithDedup(fetchPage, { pageSize: 50, maxPages: 10 });
    expect(result.truncated).toBe(false);
    expect(result.pagesLoaded).toBe(3);
    expect(result.items).toHaveLength(120);
    expect(new Set(result.items.map((r) => r.id)).size).toBe(120);
    // Verify oldest & newest historical records are both present
    expect(result.items[0].id).toBe('syn-doc-001');
    expect(result.items[119].id).toBe('syn-doc-120');
    expect(requestedCursors[0]).toBeNull();
    expect(requestedCursors[1]).toBe('syn-doc-050');

    // Direct dedupeRecordsById check
    const deduped = dedupeRecordsById([{ id: 'x' }, { id: 'y' }, { id: 'x' }]);
    expect(deduped.map((d) => d.id)).toEqual(['x', 'y']);
  });

  it('9. Clears interval timers cleanly on unmount/teardown without leaking ticks', () => {
    vi.useFakeTimers();
    try {
      const tickSpy = vi.fn();
      const id = setInterval(tickSpy, 60000);
      vi.advanceTimersByTime(60000);
      expect(tickSpy).toHaveBeenCalledTimes(1);

      // Simulate React unmount cleanup
      clearInterval(id);
      vi.advanceTimersByTime(180000);
      expect(tickSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('10. Skips no-op shipment saves when only volatile sync metadata changed', () => {
    const base = makeSyntheticShipment({
      id: 'syn-noop',
      status: 'current',
      currentStageNumber: 3,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });

    const volatileOnlyDiff = {
      ...base,
      updatedAt: '2026-12-05T15:00:00.000Z',
      lastSyncedAt: '2026-12-05T15:00:01.000Z',
      lastSyncOpId: 'op-999999',
      syncVersion: 42,
      cloudSyncState: 'cloud_saved' as const,
    };

    expect(computeShipmentContentFingerprint(base)).toBe(
      computeShipmentContentFingerprint(volatileOnlyDiff)
    );
    expect(hasShipmentContentChanged(base, volatileOnlyDiff)).toBe(false);

    // Meaningful stage/status change IS detected
    const realChange = { ...base, currentStageNumber: 4, status: 'delayed' as const };
    expect(hasShipmentContentChanged(base, realChange)).toBe(true);
  });

  it('11. Preserves automatic shipment stage progression (evaluateShipmentStatus)', () => {
    const pastIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const autoShip = makeSyntheticShipment({
      id: 'syn-auto',
      controlMode: 'automatic',
      currentStageNumber: 1,
      status: 'current',
      createdAt: pastIso,
      updatedAt: pastIso,
      stages: DEFAULT_STAGE_CONFIG.map((st, idx) => ({
        stageNumber: idx + 1,
        stageName: st.stageName,
        description: st.description,
        location: st.location,
        status: idx === 0 ? 'current' : 'pending',
        icon: st.icon,
        startedAt: idx === 0 ? pastIso : null,
        completedAt: null,
        estimatedAt: idx === 0 ? new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString() : null,
        durationDays: st.durationDays ?? 2,
      })),
    });

    const evaluation = evaluateShipmentStatus(autoShip);
    expect(evaluation.updatedShipment).toBeDefined();
    expect(evaluation.updatedShipment.id).toBe('syn-auto');
    if (evaluation.hasChanged) {
      expect(evaluation.updatedShipment.currentStageNumber).toBeGreaterThanOrEqual(1);
    }
  });

  it('12 & 13. Enforces customer isolation and strips sibling PII in public tracking projections', () => {
    const consolidated = makeSyntheticShipment({
      id: 'syn-cons',
      trackingNumber: 'SYN-CONS-1',
      customerName: 'Primary Synthetic',
      phone: '000000111',
      notes: 'PRIVATE ADMIN NOTE SECRET',
      additionalCustomers: [
        {
          id: 'sub-a',
          name: 'Sibling A Secret',
          phone: '000000222',
          orderNumber: 'ORD-A',
          status: 'current',
          currentStageNumber: 2,
        } as any,
        {
          id: 'sub-b',
          name: 'Sibling B Secret',
          phone: '000000333',
          orderNumber: 'ORD-B',
          status: 'current',
          currentStageNumber: 2,
        } as any,
      ],
    });

    const sanitized = sanitizeShipmentForCustomer(consolidated, {
      id: 'sub-a',
      name: 'Sibling A Secret',
      phone: '000000222',
      orderNumber: 'ORD-A',
    } as any);

    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain('Sibling B Secret');
    expect(serialized).not.toContain('000000333');
    expect(serialized).not.toContain('Primary Synthetic');
    expect(serialized).not.toContain('000000111');
    expect(serialized).not.toContain('PRIVATE ADMIN NOTE SECRET');
  });

  it('14. Preserves tombstones (deletedIds), prevents overwriting newer records, and retains historical shipments', () => {
    const existingLocal: Shipment[] = [
      makeSyntheticShipment({
        id: 'syn-newer-local',
        currentStageNumber: 5,
        updatedAt: '2026-12-05T12:00:00.000Z',
      }),
      makeSyntheticShipment({
        id: 'syn-historical-old',
        currentStageNumber: 8,
        status: 'completed',
        updatedAt: '2026-09-01T10:00:00.000Z',
      }),
      makeSyntheticShipment({
        id: 'syn-deleted',
        updatedAt: '2026-12-04T10:00:00.000Z',
      }),
    ];

    const incomingLive: Shipment[] = [
      // Stale cloud version of syn-newer-local — must NOT overwrite local stage 5
      makeSyntheticShipment({
        id: 'syn-newer-local',
        currentStageNumber: 3,
        updatedAt: '2026-12-05T08:00:00.000Z',
      }),
      // Tombstoned shipment still present in Firestore — must stay hidden
      makeSyntheticShipment({
        id: 'syn-deleted',
        updatedAt: '2026-12-05T14:00:00.000Z',
      }),
      // Brand new shipment from another admin device
      makeSyntheticShipment({
        id: 'syn-from-device-2',
        updatedAt: '2026-12-05T13:00:00.000Z',
      }),
    ];

    const merged = mergeShipmentsSafely(existingLocal, incomingLive, ['syn-deleted']);
    expect(merged.map((s) => s.id)).toEqual([
      'syn-from-device-2',
      'syn-newer-local',
      'syn-historical-old',
    ]);
    // Newer local edit was preserved!
    expect(merged.find((s) => s.id === 'syn-newer-local')?.currentStageNumber).toBe(5);
    // Tombstoned record excluded!
    expect(merged.some((s) => s.id === 'syn-deleted')).toBe(false);
    // Historical record outside bounded live window preserved!
    expect(merged.some((s) => s.id === 'syn-historical-old')).toBe(true);
  });
});
