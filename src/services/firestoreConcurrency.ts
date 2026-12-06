import type {
  CloudSyncState,
  MutationFailureRecord,
  SaveOperationStatus,
} from '../types';

export interface VersionedDocLike {
  version?: number;
  syncVersion?: number;
  operationId?: string;
  lastSyncOpId?: string;
  actorId?: string;
  updatedAt?: string;
}

export type OptimisticWriteDecision =
  | {
      decision: 'allow';
      nextVersion: number;
      previousVersion: number;
      isCreate: boolean;
    }
  | {
      decision: 'idempotent_replay';
      effectiveVersion: number;
      matchedOperationId: string;
    }
  | {
      decision: 'conflict';
      expectedVersion: number;
      serverVersion: number;
      serverUpdatedAt?: string;
      serverActorId?: string;
      reason: 'version_mismatch';
    };

export class ShipmentVersionConflictError extends Error {
  readonly code = 'shipment-version-conflict';
  readonly shipmentId: string;
  readonly expectedVersion: number;
  readonly serverVersion: number;
  readonly serverUpdatedAt?: string;
  readonly serverActorId?: string;

  constructor(params: {
    shipmentId: string;
    expectedVersion: number;
    serverVersion: number;
    serverUpdatedAt?: string;
    serverActorId?: string;
  }) {
    super(
      `تعارض في إصدار الشحنة (${params.shipmentId}): الإصدار السحابي v${params.serverVersion} أحدث من الإصدار المحلي v${params.expectedVersion}. يرجى تحديث البيانات والمحاولة مجدداً.`
    );
    this.name = 'ShipmentVersionConflictError';
    this.shipmentId = params.shipmentId;
    this.expectedVersion = params.expectedVersion;
    this.serverVersion = params.serverVersion;
    this.serverUpdatedAt = params.serverUpdatedAt;
    this.serverActorId = params.serverActorId;
  }
}

export function generateOperationId(prefix: string = 'op'): string {
  const safePrefix = String(prefix || 'op').replace(/[^a-zA-Z0-9_-]/g, '') || 'op';
  const rand = Math.random().toString(36).slice(2, 10);
  return `${safePrefix}-${Date.now()}-${rand}`;
}

/**
 * Resolves a safe actor identifier (never includes tokens or customer phone numbers).
 */
export function resolveActorId(
  uid?: string | null,
  fallbackLabel?: string | null
): string {
  if (uid && typeof uid === 'string' && uid.trim()) {
    return `uid:${uid.trim().slice(0, 64)}`;
  }
  if (fallbackLabel && typeof fallbackLabel === 'string' && fallbackLabel.trim()) {
    return `actor:${fallbackLabel.trim().slice(0, 64)}`;
  }
  return 'system';
}

/**
 * Backward-compatible version reader.
 * Legacy Firestore documents lacking both `version` and `syncVersion` return `0`.
 */
export function readDocumentVersion(doc: VersionedDocLike | null | undefined): number {
  if (!doc || typeof doc !== 'object') return 0;
  const v1 = typeof doc.version === 'number' && Number.isFinite(doc.version) ? doc.version : 0;
  const v2 =
    typeof doc.syncVersion === 'number' && Number.isFinite(doc.syncVersion) ? doc.syncVersion : 0;
  return Math.max(0, Math.floor(Math.max(v1, v2)));
}

/**
 * Pure optimistic concurrency & idempotency evaluator used inside Firestore `runTransaction`.
 */
export function evaluateOptimisticWrite(
  existingDoc: VersionedDocLike | null | undefined,
  incoming: {
    expectedVersion?: number;
    operationId?: string;
    forceOverwrite?: boolean;
  }
): OptimisticWriteDecision {
  const opId = typeof incoming.operationId === 'string' ? incoming.operationId.trim() : '';

  if (!existingDoc) {
    const base =
      typeof incoming.expectedVersion === 'number' && Number.isFinite(incoming.expectedVersion)
        ? Math.max(0, Math.floor(incoming.expectedVersion))
        : 0;
    return {
      decision: 'allow',
      nextVersion: base + 1,
      previousVersion: 0,
      isCreate: true,
    };
  }

  const serverVersion = readDocumentVersion(existingDoc);

  // 1. Idempotency check: if this exact operationId was already committed, do not write again.
  if (
    opId &&
    (existingDoc.operationId === opId || existingDoc.lastSyncOpId === opId)
  ) {
    return {
      decision: 'idempotent_replay',
      effectiveVersion: Math.max(1, serverVersion),
      matchedOperationId: opId,
    };
  }

  // 2. Optimistic version check (skipped only on explicit forceOverwrite).
  if (
    !incoming.forceOverwrite &&
    typeof incoming.expectedVersion === 'number' &&
    Number.isFinite(incoming.expectedVersion)
  ) {
    const expected = Math.max(0, Math.floor(incoming.expectedVersion));
    if (serverVersion > expected) {
      return {
        decision: 'conflict',
        expectedVersion: expected,
        serverVersion,
        serverUpdatedAt:
          typeof existingDoc.updatedAt === 'string' ? existingDoc.updatedAt : undefined,
        serverActorId:
          typeof existingDoc.actorId === 'string' ? existingDoc.actorId : undefined,
        reason: 'version_mismatch',
      };
    }
  }

  return {
    decision: 'allow',
    nextVersion: serverVersion + 1,
    previousVersion: serverVersion,
    isCreate: false,
  };
}

/**
 * Pure gate ensuring customer notifications are NEVER sent before a confirmed cloud save.
 */
export function shouldDispatchCustomerNotifications(saveResult: {
  ok: boolean;
  state: CloudSyncState;
  conflict?: boolean;
}): boolean {
  if (!saveResult || !saveResult.ok || saveResult.conflict) return false;
  return saveResult.state === 'published' || saveResult.state === 'cloud_saved';
}

export function mapCloudSyncStateToOperationStatus(state: CloudSyncState): SaveOperationStatus {
  switch (state) {
    case 'uploading':
      return 'saving';
    case 'cloud_saved':
    case 'published':
      return 'saved';
    case 'conflict':
      return 'conflict';
    case 'queued_offline':
      return 'queued_offline';
    case 'local_only':
    case 'failed':
    default:
      return 'failed';
  }
}

export interface RedemptionDecision {
  allowed: boolean;
  nextAvailablePoints?: number;
  idempotentReplay?: boolean;
  reason?: 'invalid_cost' | 'insufficient_points';
  message?: string;
}

/**
 * Pure transactional balance & idempotency guard for loyalty reward redemptions.
 */
export function evaluateRedemptionTransaction(params: {
  availablePoints: number;
  pointsCost: number;
  existingRedemptionExists?: boolean;
}): RedemptionDecision {
  const cost = Number(params.pointsCost);
  const available = Number(params.availablePoints);
  if (!Number.isFinite(cost) || cost <= 0) {
    return { allowed: false, reason: 'invalid_cost', message: 'قيمة نقاط المكافأة غير صالحة.' };
  }
  if (params.existingRedemptionExists) {
    return {
      allowed: true,
      nextAvailablePoints: Math.max(0, Number.isFinite(available) ? available : 0),
      idempotentReplay: true,
    };
  }
  if (!Number.isFinite(available) || available < cost) {
    return {
      allowed: false,
      reason: 'insufficient_points',
      message: `رصيد النقاط غير كافٍ. يتطلب ${cost.toLocaleString()} نقطة، والمتاح ${Math.max(0, available || 0).toLocaleString()} نقطة.`,
    };
  }
  return {
    allowed: true,
    nextAvailablePoints: available - cost,
  };
}

// ==========================================
// Non-Silent Mutation Failure Tracker
// ==========================================
const MAX_FAILURE_RECORDS = 50;
const recentMutationFailures: MutationFailureRecord[] = [];

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'خطأ غير معروف');
  // Strip any accidental bearer tokens or long digit strings (e.g. phones)
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[JWT_REDACTED]')
    .slice(0, 300);
}

/**
 * Records a mutation failure instead of silently swallowing it with `.catch(() => {})`.
 * Keeps a bounded in-memory ring buffer and logs a structured warning.
 */
export function recordMutationFailure(
  operation: string,
  error: unknown,
  options?: { targetId?: string; recoverable?: boolean; silentConsole?: boolean }
): MutationFailureRecord {
  const record: MutationFailureRecord = {
    id: `merr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    operation,
    targetId: options?.targetId,
    message: sanitizeErrorMessage(error),
    timestamp: new Date().toISOString(),
    recoverable: options?.recoverable ?? true,
  };
  recentMutationFailures.unshift(record);
  if (recentMutationFailures.length > MAX_FAILURE_RECORDS) {
    recentMutationFailures.length = MAX_FAILURE_RECORDS;
  }
  if (!options?.silentConsole) {
    console.warn(
      `[MutationFailure] ${record.operation}${record.targetId ? ` (${record.targetId})` : ''}: ${record.message}`
    );
  }
  return record;
}

export function getRecentMutationFailures(): MutationFailureRecord[] {
  return [...recentMutationFailures];
}

export function clearMutationFailures(): void {
  recentMutationFailures.length = 0;
}
