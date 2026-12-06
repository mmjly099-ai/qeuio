import type {
  Customer,
  MigrationConflict,
  MigrationReport,
  Shipment,
  ShipmentEvent,
  ShipmentNotification,
  StoreSettings,
} from '../types';
import { LocalStore } from './storage';
import { FirebaseStore } from './firebase';

const MIGRATION_BACKUP_KEY = 'darp_migration_backup_v1';
const MIGRATION_CHECKPOINT_KEY = 'darp_migration_checkpoint_v1';
const MIGRATION_REPORT_KEY = 'darp_migration_last_report_v1';

interface MigrationCheckpoint {
  runId: string;
  startedAt: string;
  completedIds: string[];
  backupKey: string;
}

function normalizeTrack(value?: string): string {
  return String(value || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
}

function readJsonStorage<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // quota or unavailable storage — do not crash migration
  }
}

function removeStorage(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function getLastMigrationReport(): MigrationReport | null {
  return readJsonStorage<MigrationReport>(MIGRATION_REPORT_KEY);
}

export function getLastMigrationBackupJson(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(MIGRATION_BACKUP_KEY);
  } catch {
    return null;
  }
}

export function getMigrationCheckpoint(): MigrationCheckpoint | null {
  return readJsonStorage<MigrationCheckpoint>(MIGRATION_CHECKPOINT_KEY);
}

export function clearMigrationCheckpoint(): void {
  removeStorage(MIGRATION_CHECKPOINT_KEY);
}

/**
 * Safe, backup-first, resumable local-to-Firestore migration engine.
 * - Creates a full JSON backup BEFORE touching any record.
 * - Never deletes local records.
 * - Never overwrites a newer cloud record with an older local record (records conflict instead).
 * - Deduplicates by stable `id` AND normalized `trackingNumber`.
 * - Persists checkpoint after each record so interrupted runs resume cleanly without duplication.
 */
export async function runSafeLocalToCloudMigration(options?: {
  resume?: boolean;
  targetTrackingNumber?: string;
  extraLocalShipments?: Shipment[];
  extraLocalCustomers?: Customer[];
  onShipmentStateChange?: (
    shipmentId: string,
    state: 'uploading' | 'cloud_saved' | 'published' | 'failed',
    meta?: { syncVersion?: number; operationId?: string; error?: string | null }
  ) => void;
}): Promise<MigrationReport> {
  const startedAt = new Date().toISOString();
  const prevCheckpoint = options?.resume ? getMigrationCheckpoint() : null;
  const runId = prevCheckpoint?.runId || `mig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const completedSet = new Set<string>(prevCheckpoint?.completedIds || []);

  // 1. Collect all local shipments & customers without mutating or deleting anything
  const deletedSet = new Set<string>(LocalStore.getDeletedShipmentIds());
  const localMap = new Map<string, Shipment>();
  const addLocal = (s: Shipment) => {
    if (!s || !s.id || !s.trackingNumber || deletedSet.has(s.id)) return;
    const prev = localMap.get(s.id);
    if (!prev) {
      localMap.set(s.id, s);
      return;
    }
    const prevVer = Number(prev.syncVersion || 0);
    const nextVer = Number(s.syncVersion || 0);
    const prevTs = new Date(prev.updatedAt || prev.createdAt || 0).getTime();
    const nextTs = new Date(s.updatedAt || s.createdAt || 0).getTime();
    if (nextVer > prevVer || (nextVer === prevVer && nextTs >= prevTs)) {
      localMap.set(s.id, s);
    }
  };

  LocalStore.getShipments().forEach(addLocal);
  (options?.extraLocalShipments || []).forEach(addLocal);
  const localShipments = Array.from(localMap.values());

  const localCustomers = [...LocalStore.getCustomers(), ...(options?.extraLocalCustomers || [])];
  const allEvents = LocalStore.getEvents();
  const eventsByShipment: Record<string, ShipmentEvent[]> = {};
  for (const evt of allEvents) {
    if (!evt?.shipmentId) continue;
    if (!eventsByShipment[evt.shipmentId]) eventsByShipment[evt.shipmentId] = [];
    eventsByShipment[evt.shipmentId].push(evt);
  }
  const allNotifs: ShipmentNotification[] = LocalStore.getNotifications();
  const settings: StoreSettings | null = LocalStore.getSettings();

  // 2. Create immutable local backup snapshot BEFORE any cloud write
  const backupKey = prevCheckpoint?.backupKey || `${MIGRATION_BACKUP_KEY}:${startedAt}`;
  writeJsonStorage(MIGRATION_BACKUP_KEY, {
    backupKey,
    runId,
    createdAt: startedAt,
    shipmentsCount: localShipments.length,
    customersCount: localCustomers.length,
    shipments: localShipments,
    customers: localCustomers,
  });

  const targetNorm = options?.targetTrackingNumber ? normalizeTrack(options.targetTrackingNumber) : '';
  const report: MigrationReport = {
    runId,
    startedAt,
    finishedAt: startedAt,
    backupKey,
    totalRead: localShipments.length,
    added: 0,
    updated: 0,
    matched: 0,
    skippedNewerCloud: 0,
    conflicted: 0,
    failed: 0,
    verifiedPublicCount: 0,
    resumableRemaining: 0,
    conflicts: [],
    failedIds: [],
    errors: [],
    targetTrackingChecked: targetNorm
      ? {
          trackingNumber: options!.targetTrackingNumber!,
          status: 'not_found_locally',
          publicVerified: false,
        }
      : undefined,
  };

  if (!FirebaseStore.hasVerifiedFirebaseAdminAuth()) {
    report.failed = localShipments.length;
    report.failedIds = localShipments.map((s) => s.id);
    report.resumableRemaining = localShipments.length;
    report.errors.push('يرجى تسجيل الدخول بحساب Google الإداري أولاً قبل بدء الترحيل السحابي.');
    report.finishedAt = new Date().toISOString();
    writeJsonStorage(MIGRATION_REPORT_KEY, report);
    return report;
  }

  // 3. Fetch existing cloud shipments to compare by stable ID & normalized tracking number
  let cloudShipments: Shipment[] = [];
  try {
    cloudShipments = await FirebaseStore.getAllShipments();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    report.failed = localShipments.length;
    report.failedIds = localShipments.map((s) => s.id);
    report.resumableRemaining = localShipments.length;
    report.errors.push(`تعذر قراءة السجلات الحالية من Firestore: ${msg}`);
    report.finishedAt = new Date().toISOString();
    writeJsonStorage(MIGRATION_REPORT_KEY, report);
    return report;
  }

  const cloudById = new Map<string, Shipment>();
  const cloudByTrack = new Map<string, Shipment>();
  for (const cs of cloudShipments) {
    if (!cs?.id) continue;
    cloudById.set(cs.id, cs);
    const norm = normalizeTrack(cs.trackingNumber);
    if (norm && !cloudByTrack.has(norm)) {
      cloudByTrack.set(norm, cs);
    }
  }

  const persistCheckpoint = () => {
    writeJsonStorage(MIGRATION_CHECKPOINT_KEY, {
      runId,
      startedAt,
      backupKey,
      completedIds: Array.from(completedSet),
    } satisfies MigrationCheckpoint);
  };

  // 4. Process each local shipment deterministically
  for (const localShip of localShipments) {
    const isTarget = Boolean(targetNorm && normalizeTrack(localShip.trackingNumber) === targetNorm);

    if (completedSet.has(localShip.id)) {
      report.matched++;
      if (isTarget && report.targetTrackingChecked) {
        report.targetTrackingChecked.status = 'matched';
        report.targetTrackingChecked.publicVerified = true;
      }
      continue;
    }

    const normTrack = normalizeTrack(localShip.trackingNumber);
    const existingById = cloudById.get(localShip.id);
    const existingByTrack = !existingById && normTrack ? cloudByTrack.get(normTrack) : undefined;

    // Duplicate tracking number with a DIFFERENT stable document ID -> record conflict, never duplicate!
    if (existingByTrack && existingByTrack.id !== localShip.id) {
      const conflict: MigrationConflict = {
        shipmentId: localShip.id,
        trackingNumber: localShip.trackingNumber,
        reason: 'duplicate_tracking_different_id',
        localUpdatedAt: localShip.updatedAt || localShip.createdAt || '',
        cloudUpdatedAt: existingByTrack.updatedAt || existingByTrack.createdAt || '',
        localVersion: Number(localShip.syncVersion || 0),
        cloudVersion: Number(existingByTrack.syncVersion || 0),
        cloudShipmentId: existingByTrack.id,
      };
      report.conflicts.push(conflict);
      report.conflicted++;
      completedSet.add(localShip.id);
      persistCheckpoint();
      if (isTarget && report.targetTrackingChecked) {
        report.targetTrackingChecked.status = 'conflicted';
      }
      continue;
    }

    if (existingById) {
      const localVer = Number(localShip.syncVersion || 0);
      const cloudVer = Number(existingById.syncVersion || 0);
      const localTs = new Date(localShip.updatedAt || localShip.createdAt || 0).getTime();
      const cloudTs = new Date(existingById.updatedAt || existingById.createdAt || 0).getTime();

      // Cloud has strictly newer version -> DO NOT overwrite!
      if (cloudVer > 0 && localVer > 0 && cloudVer > localVer) {
        report.skippedNewerCloud++;
        report.conflicted++;
        report.conflicts.push({
          shipmentId: localShip.id,
          trackingNumber: localShip.trackingNumber,
          reason: 'newer_cloud_version',
          localUpdatedAt: localShip.updatedAt || '',
          cloudUpdatedAt: existingById.updatedAt || '',
          localVersion: localVer,
          cloudVersion: cloudVer,
          cloudShipmentId: existingById.id,
        });
        completedSet.add(localShip.id);
        persistCheckpoint();
        if (isTarget && report.targetTrackingChecked) {
          report.targetTrackingChecked.status = 'conflicted';
        }
        continue;
      }

      // Same version (or unversioned) and cloud timestamp is strictly newer -> DO NOT overwrite!
      if (cloudVer === localVer && cloudTs > localTs) {
        report.skippedNewerCloud++;
        report.conflicted++;
        report.conflicts.push({
          shipmentId: localShip.id,
          trackingNumber: localShip.trackingNumber,
          reason: 'newer_cloud_timestamp',
          localUpdatedAt: localShip.updatedAt || '',
          cloudUpdatedAt: existingById.updatedAt || '',
          localVersion: localVer,
          cloudVersion: cloudVer,
          cloudShipmentId: existingById.id,
        });
        completedSet.add(localShip.id);
        persistCheckpoint();
        if (isTarget && report.targetTrackingChecked) {
          report.targetTrackingChecked.status = 'conflicted';
        }
        continue;
      }

      // Exact match (same version, timestamp, stage, status) -> check public tracking doc is readable
      const sameStage =
        existingById.currentStageNumber === localShip.currentStageNumber &&
        existingById.status === localShip.status;
      if (cloudVer === localVer && cloudTs === localTs && sameStage) {
        const allowOpen = settings?.requirePhoneVerification === false;
        const alreadyPublic = await FirebaseStore.verifyPublicTrackingReadable(
          existingById.trackingNumber,
          existingById.phone,
          allowOpen
        ).catch(() => false);

        if (alreadyPublic) {
          report.matched++;
          report.verifiedPublicCount++;
          options?.onShipmentStateChange?.(localShip.id, 'published', {
            syncVersion: cloudVer || 1,
            operationId: existingById.lastSyncOpId,
            error: null,
          });
          completedSet.add(localShip.id);
          persistCheckpoint();
          if (isTarget && report.targetTrackingChecked) {
            report.targetTrackingChecked.status = 'matched';
            report.targetTrackingChecked.publicVerified = true;
          }
          continue;
        }
        // Exists in /shipments but missing in /public_tracking -> republish cleanly!
      }
    }

    // Upload or update with strict read-after-write & public read-back verification
    options?.onShipmentStateChange?.(localShip.id, 'uploading');
    try {
      const baseVersion = Math.max(
        Number(localShip.syncVersion || 0),
        Number(existingById?.syncVersion || 0)
      );
      const res = await FirebaseStore.saveShipmentWithStatus(
        {
          ...localShip,
          syncVersion: baseVersion,
        },
        {
          allShipments: localShipments,
          events: eventsByShipment[localShip.id] || [],
          notifications: allNotifs.filter((n) => n.shipmentId === localShip.id),
          settings,
        }
      );

      if (res.ok && res.state === 'published') {
        if (existingById) report.updated++;
        else report.added++;
        report.verifiedPublicCount++;
        options?.onShipmentStateChange?.(localShip.id, 'published', {
          syncVersion: res.syncVersion,
          operationId: res.operationId,
          error: null,
        });
        completedSet.add(localShip.id);
        persistCheckpoint();
        if (isTarget && report.targetTrackingChecked) {
          report.targetTrackingChecked.status = existingById ? 'updated' : 'added';
          report.targetTrackingChecked.publicVerified = true;
        }
      } else {
        report.failed++;
        report.failedIds.push(localShip.id);
        const errMsg = res.error || `تعذر تأكيد نشر الشحنة ${localShip.trackingNumber}.`;
        if (report.errors.length < 10) report.errors.push(errMsg);
        options?.onShipmentStateChange?.(
          localShip.id,
          res.state === 'cloud_saved' ? 'cloud_saved' : 'failed',
          {
            syncVersion: res.syncVersion,
            operationId: res.operationId,
            error: errMsg,
          }
        );
        if (isTarget && report.targetTrackingChecked) {
          report.targetTrackingChecked.status = 'failed';
          report.targetTrackingChecked.publicVerified = false;
        }
      }
    } catch (err) {
      report.failed++;
      report.failedIds.push(localShip.id);
      const errMsg = err instanceof Error ? err.message : String(err);
      if (report.errors.length < 10) {
        report.errors.push(`${localShip.trackingNumber}: ${errMsg}`);
      }
      options?.onShipmentStateChange?.(localShip.id, 'failed', { error: errMsg });
      if (isTarget && report.targetTrackingChecked) {
        report.targetTrackingChecked.status = 'failed';
        report.targetTrackingChecked.publicVerified = false;
      }
    }
  }

  // 5. Sync customers best-effort (never fail already-verified shipments)
  if (localCustomers.length > 0) {
    await FirebaseStore.syncBatchCustomers(localCustomers).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err || 'خطأ غير معروف');
      report.errors.push(`customers: ${msg}`);
      console.warn('[Migration] Failed to sync batch customers:', msg);
    });
  }

  report.resumableRemaining = report.failedIds.length;
  if (report.resumableRemaining === 0) {
    clearMigrationCheckpoint();
  }
  report.finishedAt = new Date().toISOString();
  writeJsonStorage(MIGRATION_REPORT_KEY, report);
  return report;
}
