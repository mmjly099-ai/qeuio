import { describe, it, expect, beforeEach } from 'vitest';
import {
  ShipmentVersionConflictError,
  clearMutationFailures,
  evaluateOptimisticWrite,
  evaluateRedemptionTransaction,
  generateOperationId,
  getRecentMutationFailures,
  mapCloudSyncStateToOperationStatus,
  readDocumentVersion,
  recordMutationFailure,
  resolveActorId,
  shouldDispatchCustomerNotifications,
} from '../src/services/firestoreConcurrency';
import {
  computeShipmentContentFingerprint,
  hasShipmentContentChanged,
  mergeShipmentsSafely,
} from '../src/services/firestoreSyncHub';
import type { Shipment } from '../src/types';

function makeSyntheticShipment(overrides: Partial<Shipment> = {}): Shipment {
  return {
    id: overrides.id || 'ship-syn-001',
    trackingNumber: overrides.trackingNumber || 'SYN-1001',
    customerId: 'cust-syn-1',
    customerName: 'عميل تجريبي',
    phone: '000000000',
    origin: 'الصين',
    destination: 'صنعاء',
    currentStage: 'تم تأكيد الطلب',
    currentStageNumber: 1,
    status: 'current',
    currentLocation: 'المستودع',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    estimatedDelivery: '2026-12-20T10:00:00.000Z',
    controlMode: 'automatic',
    stages: [],
    ...overrides,
  };
}

describe('Batch B3 — Optimistic Concurrency, Idempotency & Save Reliability (Isolated)', () => {
  beforeEach(() => {
    clearMutationFailures();
  });

  it('1. Legacy documents without version/syncVersion default to 0 and increment cleanly to 1', () => {
    const legacyDoc = { id: 'ship-legacy', updatedAt: '2026-11-01T00:00:00.000Z' };
    expect(readDocumentVersion(legacyDoc)).toBe(0);
    expect(readDocumentVersion(null)).toBe(0);
    expect(readDocumentVersion(undefined)).toBe(0);

    const decision = evaluateOptimisticWrite(legacyDoc, {
      expectedVersion: 0,
      operationId: 'op-legacy-1',
    });
    expect(decision).toEqual({
      decision: 'allow',
      nextVersion: 1,
      previousVersion: 0,
      isCreate: false,
    });
  });

  it('2. Creating a brand-new document starts at version 1 (no double increment)', () => {
    const decision = evaluateOptimisticWrite(null, {
      expectedVersion: 0,
      operationId: 'create-001',
    });
    expect(decision).toEqual({
      decision: 'allow',
      nextVersion: 1,
      previousVersion: 0,
      isCreate: true,
    });
  });

  it('3. Detects optimistic concurrency conflict when another device saved a newer version', () => {
    const serverDoc = {
      version: 4,
      syncVersion: 4,
      operationId: 'op-device-a-4',
      actorId: 'uid:adminA',
      updatedAt: '2026-12-06T08:00:00.000Z',
    };

    // Device B tries to save based on stale version 3
    const decision = evaluateOptimisticWrite(serverDoc, {
      expectedVersion: 3,
      operationId: 'op-device-b-stale',
    });

    expect(decision.decision).toBe('conflict');
    if (decision.decision === 'conflict') {
      expect(decision.expectedVersion).toBe(3);
      expect(decision.serverVersion).toBe(4);
      expect(decision.serverActorId).toBe('uid:adminA');
      expect(decision.reason).toBe('version_mismatch');
    }

    const err = new ShipmentVersionConflictError({
      shipmentId: 'ship-syn-001',
      expectedVersion: 3,
      serverVersion: 4,
      serverActorId: 'uid:adminA',
    });
    expect(err.code).toBe('shipment-version-conflict');
    expect(err.message).toContain('v4');
    expect(err.message).toContain('v3');
  });

  it('4. Allows explicit forceOverwrite to resolve conflict and bumps from serverVersion', () => {
    const serverDoc = { version: 4, syncVersion: 4, operationId: 'op-4' };
    const decision = evaluateOptimisticWrite(serverDoc, {
      expectedVersion: 2,
      operationId: 'op-force-5',
      forceOverwrite: true,
    });
    expect(decision).toEqual({
      decision: 'allow',
      nextVersion: 5,
      previousVersion: 4,
      isCreate: false,
    });
  });

  it('5. Idempotent replay with same operationId avoids duplicate writes and double version bumps', () => {
    const serverDoc = {
      version: 5,
      syncVersion: 5,
      operationId: 'op-retry-123',
      lastSyncOpId: 'op-retry-123',
    };

    const replay = evaluateOptimisticWrite(serverDoc, {
      expectedVersion: 4, // Even with stale pre-commit expectedVersion on retry
      operationId: 'op-retry-123',
    });

    expect(replay).toEqual({
      decision: 'idempotent_replay',
      effectiveVersion: 5,
      matchedOperationId: 'op-retry-123',
    });
  });

  it('6. Sequential multi-device simulation (Device A v1->v2, stale Device B blocked, refreshed Device B v2->v3)', () => {
    let dbDoc: Record<string, any> = {
      id: 'ship-syn-multi',
      version: 1,
      syncVersion: 1,
      operationId: 'op-init',
      currentStageNumber: 1,
    };

    // Device A writes v1 -> v2
    const decA = evaluateOptimisticWrite(dbDoc, { expectedVersion: 1, operationId: 'op-a-2' });
    expect(decA.decision).toBe('allow');
    if (decA.decision === 'allow') {
      dbDoc = { ...dbDoc, version: decA.nextVersion, syncVersion: decA.nextVersion, operationId: 'op-a-2', currentStageNumber: 2 };
    }
    expect(dbDoc.version).toBe(2);

    // Device B (stale at v1) is blocked
    const decBStale = evaluateOptimisticWrite(dbDoc, { expectedVersion: 1, operationId: 'op-b-stale' });
    expect(decBStale.decision).toBe('conflict');
    expect(dbDoc.currentStageNumber).toBe(2); // Server data preserved untouched!

    // Device B refreshes to v2 and writes v2 -> v3
    const decBFresh = evaluateOptimisticWrite(dbDoc, { expectedVersion: 2, operationId: 'op-b-3' });
    expect(decBFresh.decision).toBe('allow');
    if (decBFresh.decision === 'allow') {
      expect(decBFresh.nextVersion).toBe(3);
    }
  });

  it('7. Customer notifications are dispatched ONLY after confirmed cloud save', () => {
    expect(shouldDispatchCustomerNotifications({ ok: true, state: 'published' })).toBe(true);
    expect(shouldDispatchCustomerNotifications({ ok: true, state: 'cloud_saved' })).toBe(true);

    // Blocked on every non-confirmed state
    expect(shouldDispatchCustomerNotifications({ ok: false, state: 'failed' })).toBe(false);
    expect(shouldDispatchCustomerNotifications({ ok: false, state: 'conflict', conflict: true })).toBe(false);
    expect(shouldDispatchCustomerNotifications({ ok: true, state: 'published', conflict: true })).toBe(false);
    expect(shouldDispatchCustomerNotifications({ ok: false, state: 'local_only' })).toBe(false);
    expect(shouldDispatchCustomerNotifications({ ok: false, state: 'queued_offline' })).toBe(false);
    expect(shouldDispatchCustomerNotifications({ ok: false, state: 'uploading' })).toBe(false);
    expect(shouldDispatchCustomerNotifications({ ok: false, state: 'cloud_saved' })).toBe(false);
  });

  it('8. Maps CloudSyncState to explicit SaveOperationStatus values', () => {
    expect(mapCloudSyncStateToOperationStatus('uploading')).toBe('saving');
    expect(mapCloudSyncStateToOperationStatus('cloud_saved')).toBe('saved');
    expect(mapCloudSyncStateToOperationStatus('published')).toBe('saved');
    expect(mapCloudSyncStateToOperationStatus('conflict')).toBe('conflict');
    expect(mapCloudSyncStateToOperationStatus('queued_offline')).toBe('queued_offline');
    expect(mapCloudSyncStateToOperationStatus('failed')).toBe('failed');
    expect(mapCloudSyncStateToOperationStatus('local_only')).toBe('failed');
  });

  it('9. Transactional reward redemption prevents negative balance and handles idempotent retries', () => {
    const ok = evaluateRedemptionTransaction({ availablePoints: 500, pointsCost: 200 });
    expect(ok).toEqual({ allowed: true, nextAvailablePoints: 300 });

    const insufficient = evaluateRedemptionTransaction({ availablePoints: 150, pointsCost: 200 });
    expect(insufficient.allowed).toBe(false);
    if (!insufficient.allowed) {
      expect(insufficient.reason).toBe('insufficient_points');
    }

    const replay = evaluateRedemptionTransaction({
      availablePoints: 100,
      pointsCost: 200,
      existingRedemptionExists: true,
    });
    expect(replay).toEqual({
      allowed: true,
      nextAvailablePoints: 100,
      idempotentReplay: true,
    });

    const invalid = evaluateRedemptionTransaction({ availablePoints: 500, pointsCost: 0 });
    expect(invalid.allowed).toBe(false);
  });

  it('10. Mutation failure tracker records errors non-silently, redacts tokens, and caps at 50 entries', () => {
    recordMutationFailure(
      'saveShipment',
      new Error('Auth failed with Bearer secret_token_12345'),
      { targetId: 'ship-1', silentConsole: true }
    );
    const list = getRecentMutationFailures();
    expect(list).toHaveLength(1);
    expect(list[0].operation).toBe('saveShipment');
    expect(list[0].message).not.toContain('secret_token_12345');
    expect(list[0].message).toContain('[REDACTED]');

    for (let i = 0; i < 60; i++) {
      recordMutationFailure(`op-${i}`, 'err', { silentConsole: true });
    }
    expect(getRecentMutationFailures()).toHaveLength(50);
  });

  it('11. New concurrency fields do not cause false positives in content fingerprint or break merge tie-breaking', () => {
    const s1 = makeSyntheticShipment({
      version: 1,
      syncVersion: 1,
      operationId: 'op-1',
      actorId: 'uid:a',
      operationStatus: 'saved',
    });
    const s2 = makeSyntheticShipment({
      version: 2,
      syncVersion: 2,
      operationId: 'op-2',
      actorId: 'uid:b',
      operationStatus: 'saving',
    });
    expect(computeShipmentContentFingerprint(s1)).toBe(computeShipmentContentFingerprint(s2));
    expect(hasShipmentContentChanged(s1, s2)).toBe(false);

    // Same timestamp -> higher version wins in mergeShipmentsSafely
    const merged = mergeShipmentsSafely(
      [makeSyntheticShipment({ version: 3, syncVersion: 3, currentStageNumber: 3 })],
      [makeSyntheticShipment({ version: 2, syncVersion: 2, currentStageNumber: 2 })]
    );
    expect(merged[0].currentStageNumber).toBe(3);
  });

  it('12. generateOperationId and resolveActorId produce safe, non-empty identifiers', () => {
    const id1 = generateOperationId('save');
    const id2 = generateOperationId('save');
    expect(id1.startsWith('save-')).toBe(true);
    expect(id1).not.toBe(id2);
    expect(resolveActorId('abc123', 'ignored')).toBe('uid:abc123');
    expect(resolveActorId(null, 'مدير النظام')).toBe('actor:مدير النظام');
    expect(resolveActorId(null, null)).toBe('system');
  });
});
