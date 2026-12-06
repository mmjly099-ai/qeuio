import { deleteField, doc, writeBatch } from 'firebase/firestore';
import { db, hasVerifiedFirebaseAdminAuth } from './firebase';
import type { FirestoreFullBackupPayload } from './firestoreBackup';
import {
  LEGACY_CUSTOMER_INVOICE_FIELDS,
  LEGACY_ORDER_INVOICE_FIELDS,
  LEGACY_SHIPMENT_INVOICE_FIELDS,
  inspectShipmentInvoiceFields,
  stripInvoiceFieldsFromCustomer,
  stripInvoiceFieldsFromOrder,
  stripInvoiceFieldsFromShipment,
} from '../utils/invoiceSanitizer';

export interface ShipmentCleanupOp {
  id: string;
  topLevelKeysToDelete: string[];
  cleanedAdditionalCustomers?: any[];
  cleanedOrders?: any[];
  cleanedPrimaryOrderOverride?: any;
  estimatedBytes: number;
  base64Bytes: number;
}

export interface MirrorDocCleanupOp {
  id: string;
  updatePatch: Record<string, any>;
  estimatedBytes: number;
  base64Bytes: number;
}

export interface FirestoreInvoiceCleanupPlan {
  dryRun: true;
  createdAt: string;
  backupSha256: string;
  projectId: string;
  firestoreDatabaseId: string;
  standaloneInvoiceIds: string[];
  standaloneInvoicesBytes: number;
  shipmentOps: ShipmentCleanupOp[];
  publicTrackingOps: MirrorDocCleanupOp[];
  publicPhoneTrackingOps: MirrorDocCleanupOp[];
  totalAffectedDocs: number;
  totalEstimatedBytes: number;
  totalBase64Bytes: number;
  fieldOccurrences: Record<string, number>;
}

export interface FirestoreInvoiceCleanupProgress {
  phase: 'invoices' | 'shipments' | 'public_tracking' | 'public_phone_tracking';
  completed: number;
  total: number;
}

export interface FirestoreInvoiceCleanupResult {
  executedAt: string;
  backupSha256: string;
  deletedInvoices: number;
  cleanedShipments: number;
  cleanedPublicTracking: number;
  cleanedPublicPhoneTracking: number;
  totalOperationsSucceeded: number;
  totalOperationsFailed: number;
  reclaimedEstimatedBytes: number;
  errors: Array<{ collection: string; docId: string; message: string }>;
}

export interface FirestoreCleanupWriterOverride {
  deleteDoc: (collectionName: string, docId: string) => Promise<void>;
  updateDoc: (collectionName: string, docId: string, patch: Record<string, any>) => Promise<void>;
}

const CUSTOMER_KEY_SET = new Set<string>(LEGACY_CUSTOMER_INVOICE_FIELDS);
const ORDER_KEY_SET = new Set<string>(LEGACY_ORDER_INVOICE_FIELDS);
const SHIPMENT_KEY_SET = new Set<string>(LEGACY_SHIPMENT_INVOICE_FIELDS);

function utf8Bytes(val: unknown): number {
  const s = JSON.stringify(val);
  if (!s) return 0;
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length;
}

function hasAnyKey(obj: unknown, keySet: Set<string>): boolean {
  if (!obj || typeof obj !== 'object') return false;
  for (const k of Object.keys(obj as Record<string, unknown>)) {
    if (keySet.has(k)) return true;
  }
  return false;
}

/**
 * Builds a deterministic, PII-free, read-only Dry-Run cleanup plan directly from a
 * verified live Firestore backup payload (0 extra Firestore reads).
 */
export function buildFirestoreInvoiceCleanupPlanFromBackup(
  backupPayload: FirestoreFullBackupPayload,
  backupSha256: string
): FirestoreInvoiceCleanupPlan {
  const cols = backupPayload?.collections || {};
  const fieldOccurrences: Record<string, number> = {};

  // 1. Standalone /invoices docs
  const invoiceEntries = Array.isArray(cols.invoices) ? cols.invoices : [];
  const standaloneInvoiceIds: string[] = [];
  let standaloneInvoicesBytes = 0;
  let standaloneBase64Bytes = 0;

  for (const entry of invoiceEntries) {
    if (!entry?.id) continue;
    standaloneInvoiceIds.push(entry.id);
    standaloneInvoicesBytes += utf8Bytes(entry.data || {});
    const data = (entry.data || {}) as Record<string, unknown>;
    for (const v of Object.values(data)) {
      if (typeof v === 'string' && v.startsWith('data:')) {
        standaloneBase64Bytes += utf8Bytes(v);
      }
    }
  }

  // 2. Master /shipments docs
  const shipmentEntries = Array.isArray(cols.shipments) ? cols.shipments : [];
  const shipmentOps: ShipmentCleanupOp[] = [];
  let shipmentBytes = 0;
  let shipmentBase64 = 0;

  for (const entry of shipmentEntries) {
    if (!entry?.id || !entry.data || typeof entry.data !== 'object') continue;
    const raw = entry.data as Record<string, any>;
    const topLevelKeysToDelete = Object.keys(raw).filter((k) => SHIPMENT_KEY_SET.has(k));

    const hasSubCustKeys =
      Array.isArray(raw.additionalCustomers) &&
      raw.additionalCustomers.some((ac: any) => hasAnyKey(ac, CUSTOMER_KEY_SET));
    const hasOrderKeys =
      Array.isArray(raw.orders) && raw.orders.some((o: any) => hasAnyKey(o, ORDER_KEY_SET));
    const hasOverrideKeys = hasAnyKey(raw.primaryOrderOverride, ORDER_KEY_SET);

    if (topLevelKeysToDelete.length === 0 && !hasSubCustKeys && !hasOrderKeys && !hasOverrideKeys) {
      continue;
    }

    const inspection = inspectShipmentInvoiceFields(raw);
    for (const f of inspection.fieldsFound) {
      const norm = f.replace(/\[\d+\]/g, '[]');
      fieldOccurrences[norm] = (fieldOccurrences[norm] || 0) + 1;
    }

    const op: ShipmentCleanupOp = {
      id: entry.id,
      topLevelKeysToDelete,
      ...(hasSubCustKeys
        ? {
            cleanedAdditionalCustomers: raw.additionalCustomers.map((ac: any) =>
              stripInvoiceFieldsFromCustomer(ac)
            ),
          }
        : {}),
      ...(hasOrderKeys
        ? {
            cleanedOrders: raw.orders.map((o: any) => stripInvoiceFieldsFromOrder(o)),
          }
        : {}),
      ...(hasOverrideKeys
        ? {
            cleanedPrimaryOrderOverride: stripInvoiceFieldsFromOrder(raw.primaryOrderOverride),
          }
        : {}),
      estimatedBytes: inspection.estimatedBytes,
      base64Bytes: inspection.base64Bytes,
    };

    shipmentOps.push(op);
    shipmentBytes += inspection.estimatedBytes;
    shipmentBase64 += inspection.base64Bytes;
  }

  // 3. Public mirror: /public_tracking
  const publicTrackingEntries = Array.isArray(cols.public_tracking) ? cols.public_tracking : [];
  const publicTrackingOps: MirrorDocCleanupOp[] = [];
  let ptBytes = 0;
  let ptBase64 = 0;

  for (const entry of publicTrackingEntries) {
    if (!entry?.id || !entry.data || typeof entry.data !== 'object') continue;
    const raw = entry.data as Record<string, any>;
    const patch: Record<string, any> = {};
    let docEst = 0;
    let docB64 = 0;

    if (raw.shipment && typeof raw.shipment === 'object') {
      const info = inspectShipmentInvoiceFields(raw.shipment);
      const hasAnyRaw =
        hasAnyKey(raw.shipment, SHIPMENT_KEY_SET) ||
        (Array.isArray(raw.shipment.additionalCustomers) &&
          raw.shipment.additionalCustomers.some((ac: any) => hasAnyKey(ac, CUSTOMER_KEY_SET))) ||
        (Array.isArray(raw.shipment.orders) &&
          raw.shipment.orders.some((o: any) => hasAnyKey(o, ORDER_KEY_SET))) ||
        hasAnyKey(raw.shipment.primaryOrderOverride, ORDER_KEY_SET);
      if (hasAnyRaw) {
        patch.shipment = stripInvoiceFieldsFromShipment(raw.shipment);
        docEst += info.estimatedBytes;
        docB64 += info.base64Bytes;
      }
    }

    if (raw.matchedCustomer && typeof raw.matchedCustomer === 'object' && hasAnyKey(raw.matchedCustomer, CUSTOMER_KEY_SET)) {
      patch.matchedCustomer = stripInvoiceFieldsFromCustomer(raw.matchedCustomer);
      for (const k of LEGACY_CUSTOMER_INVOICE_FIELDS) {
        if (k in raw.matchedCustomer && raw.matchedCustomer[k]) {
          const b = utf8Bytes(raw.matchedCustomer[k]);
          docEst += b;
          if (typeof raw.matchedCustomer[k] === 'string' && raw.matchedCustomer[k].startsWith('data:')) {
            docB64 += b;
          }
        }
      }
    }

    if (Object.keys(patch).length > 0) {
      publicTrackingOps.push({
        id: entry.id,
        updatePatch: patch,
        estimatedBytes: docEst,
        base64Bytes: docB64,
      });
      ptBytes += docEst;
      ptBase64 += docB64;
    }
  }

  // 4. Public mirror: /public_phone_tracking
  const phoneTrackingEntries = Array.isArray(cols.public_phone_tracking)
    ? cols.public_phone_tracking
    : [];
  const publicPhoneTrackingOps: MirrorDocCleanupOp[] = [];
  let pptBytes = 0;
  let pptBase64 = 0;

  for (const entry of phoneTrackingEntries) {
    if (!entry?.id || !entry.data || typeof entry.data !== 'object') continue;
    const raw = entry.data as Record<string, any>;
    if (!Array.isArray(raw.shipments)) continue;

    let dirty = false;
    let docEst = 0;
    let docB64 = 0;
    const cleanedList = raw.shipments.map((item: any) => {
      if (!item || typeof item !== 'object') return item;
      const info = inspectShipmentInvoiceFields(item);
      if (info.hasInvoiceFields || hasAnyKey(item, SHIPMENT_KEY_SET)) {
        dirty = true;
        docEst += info.estimatedBytes;
        docB64 += info.base64Bytes;
        return stripInvoiceFieldsFromShipment(item);
      }
      return item;
    });

    if (dirty) {
      publicPhoneTrackingOps.push({
        id: entry.id,
        updatePatch: { shipments: cleanedList },
        estimatedBytes: docEst,
        base64Bytes: docB64,
      });
      pptBytes += docEst;
      pptBase64 += docB64;
    }
  }

  return {
    dryRun: true,
    createdAt: new Date().toISOString(),
    backupSha256,
    projectId: String(backupPayload?.projectId || ''),
    firestoreDatabaseId: String(backupPayload?.firestoreDatabaseId || ''),
    standaloneInvoiceIds,
    standaloneInvoicesBytes,
    shipmentOps,
    publicTrackingOps,
    publicPhoneTrackingOps,
    totalAffectedDocs:
      standaloneInvoiceIds.length +
      shipmentOps.length +
      publicTrackingOps.length +
      publicPhoneTrackingOps.length,
    totalEstimatedBytes: standaloneInvoicesBytes + shipmentBytes + ptBytes + pptBytes,
    totalBase64Bytes: standaloneBase64Bytes + shipmentBase64 + ptBase64 + pptBase64,
    fieldOccurrences,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildShipmentUpdatePatch(op: ShipmentCleanupOp, deleteSentinel: unknown): Record<string, any> {
  const patch: Record<string, any> = {};
  for (const k of op.topLevelKeysToDelete) {
    patch[k] = deleteSentinel;
  }
  if (op.cleanedAdditionalCustomers !== undefined) {
    patch.additionalCustomers = op.cleanedAdditionalCustomers;
  }
  if (op.cleanedOrders !== undefined) {
    patch.orders = op.cleanedOrders;
  }
  if (op.cleanedPrimaryOrderOverride !== undefined) {
    patch.primaryOrderOverride = op.cleanedPrimaryOrderOverride;
  }
  return patch;
}

/**
 * Executes a verified B4-A Firestore invoice cleanup in small quota-safe batches.
 * Requires a verified admin Google session AND a non-empty verified backup SHA-256.
 * NEVER touches financial, accounting, delivery, tracking, customer, or loyalty fields.
 */
export async function executeFirestoreInvoiceCleanup(
  plan: FirestoreInvoiceCleanupPlan,
  options?: {
    batchSize?: number;
    delayBetweenBatchesMs?: number;
    onProgress?: (evt: FirestoreInvoiceCleanupProgress) => void;
    writerOverride?: FirestoreCleanupWriterOverride;
    deleteSentinelOverride?: unknown;
  }
): Promise<FirestoreInvoiceCleanupResult> {
  if (!plan?.backupSha256 || plan.backupSha256.length < 32) {
    throw new Error('لا يمكن تنفيذ الحذف بدون بصمة SHA-256 لنسخة احتياطية كاملة ومتحقق منها.');
  }
  if (!options?.writerOverride && !hasVerifiedFirebaseAdminAuth()) {
    throw new Error('هذا الإجراء مخصص حصراً للمدير المصرح له. سجّل الدخول بحساب Google الإداري أولاً.');
  }

  const batchSize = Math.max(1, Math.min(20, options?.batchSize ?? 10));
  const delayMs = Math.max(0, options?.delayBetweenBatchesMs ?? 350);
  const deleteSentinel = options?.deleteSentinelOverride ?? deleteField();

  const total = plan.totalAffectedDocs;
  let completed = 0;
  let deletedInvoices = 0;
  let cleanedShipments = 0;
  let cleanedPublicTracking = 0;
  let cleanedPublicPhoneTracking = 0;
  let reclaimedEstimatedBytes = 0;
  const errors: Array<{ collection: string; docId: string; message: string }> = [];

  type PendingOp =
    | { phase: 'invoices'; collection: 'invoices'; id: string; kind: 'delete'; bytes: number }
    | {
        phase: 'shipments' | 'public_tracking' | 'public_phone_tracking';
        collection: 'shipments' | 'public_tracking' | 'public_phone_tracking';
        id: string;
        kind: 'update';
        patch: Record<string, any>;
        bytes: number;
      };

  const queue: PendingOp[] = [
    ...plan.standaloneInvoiceIds.map((id) => ({
      phase: 'invoices' as const,
      collection: 'invoices' as const,
      id,
      kind: 'delete' as const,
      bytes:
        plan.standaloneInvoiceIds.length > 0
          ? Math.round(plan.standaloneInvoicesBytes / plan.standaloneInvoiceIds.length)
          : 0,
    })),
    ...plan.shipmentOps.map((op) => ({
      phase: 'shipments' as const,
      collection: 'shipments' as const,
      id: op.id,
      kind: 'update' as const,
      patch: buildShipmentUpdatePatch(op, deleteSentinel),
      bytes: op.estimatedBytes,
    })),
    ...plan.publicTrackingOps.map((op) => ({
      phase: 'public_tracking' as const,
      collection: 'public_tracking' as const,
      id: op.id,
      kind: 'update' as const,
      patch: op.updatePatch,
      bytes: op.estimatedBytes,
    })),
    ...plan.publicPhoneTrackingOps.map((op) => ({
      phase: 'public_phone_tracking' as const,
      collection: 'public_phone_tracking' as const,
      id: op.id,
      kind: 'update' as const,
      patch: op.updatePatch,
      bytes: op.estimatedBytes,
    })),
  ];

  const markSuccess = (item: PendingOp) => {
    reclaimedEstimatedBytes += item.bytes;
    if (item.phase === 'invoices') deletedInvoices++;
    else if (item.phase === 'shipments') cleanedShipments++;
    else if (item.phase === 'public_tracking') cleanedPublicTracking++;
    else if (item.phase === 'public_phone_tracking') cleanedPublicPhoneTracking++;
  };

  for (let i = 0; i < queue.length; i += batchSize) {
    const chunk = queue.slice(i, i + batchSize);
    if (options?.writerOverride) {
      for (const item of chunk) {
        try {
          if (item.kind === 'delete') {
            await options.writerOverride.deleteDoc(item.collection, item.id);
          } else {
            await options.writerOverride.updateDoc(item.collection, item.id, item.patch);
          }
          markSuccess(item);
        } catch (err) {
          errors.push({
            collection: item.collection,
            docId: item.id,
            message: err instanceof Error ? err.message : String(err),
          });
        } finally {
          completed++;
          options.onProgress?.({ phase: item.phase, completed, total });
        }
      }
    } else {
      try {
        const batch = writeBatch(db);
        for (const item of chunk) {
          const ref = doc(db, item.collection, item.id);
          if (item.kind === 'delete') {
            batch.delete(ref);
          } else {
            batch.update(ref, item.patch);
          }
        }
        await batch.commit();
        for (const item of chunk) {
          markSuccess(item);
          completed++;
          options?.onProgress?.({ phase: item.phase, completed, total });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        for (const item of chunk) {
          errors.push({ collection: item.collection, docId: item.id, message: msg });
          completed++;
          options?.onProgress?.({ phase: item.phase, completed, total });
        }
      }
    }

    if (i + batchSize < queue.length && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  const totalOperationsSucceeded =
    deletedInvoices + cleanedShipments + cleanedPublicTracking + cleanedPublicPhoneTracking;

  return {
    executedAt: new Date().toISOString(),
    backupSha256: plan.backupSha256,
    deletedInvoices,
    cleanedShipments,
    cleanedPublicTracking,
    cleanedPublicPhoneTracking,
    totalOperationsSucceeded,
    totalOperationsFailed: errors.length,
    reclaimedEstimatedBytes,
    errors,
  };
}
