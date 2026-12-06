import type { Shipment, ShipmentCustomer, ShipmentOrder } from '../types';

/**
 * Exhaustive list of deprecated invoice-only fields removed as part of B4-A.
 * Financial / accounting fields (originalOrderPrice, commissionAmount, shippingCostAmount,
 * customsAmount, discountAmount, totalAmount, paidAmount, remainingAmount) are intentionally
 * NOT included here and are always preserved.
 */
export const LEGACY_SHIPMENT_INVOICE_FIELDS = Object.freeze([
  'orderInvoiceUrl',
  'orderInvoicePdf',
  'orderInvoiceFileType',
  'orderInvoiceFileName',
  'orderInvoiceFileSize',
  'orderInvoiceUploadedAt',
  'orderInvoiceNotes',
  'deliveryInvoiceId',
  'deliveryInvoice',
  'deliveryInvoiceImage',
  'proofOfDeliveryImage',
  'deliveryInvoicePdf',
  'deliveryInvoiceFileType',
  'deliveryInvoiceFileName',
  'deliveryInvoiceFileSize',
  'deliveryProofNotes',
] as const);

export const LEGACY_CUSTOMER_INVOICE_FIELDS = Object.freeze([
  'orderInvoiceUrl',
  'orderInvoicePdf',
  'orderInvoiceFileType',
  'orderInvoiceFileName',
  'orderInvoiceFileSize',
  'orderInvoiceUploadedAt',
  'orderInvoiceNotes',
  'deliveryInvoiceId',
] as const);

export const LEGACY_ORDER_INVOICE_FIELDS = Object.freeze([
  'deliveryInvoiceId',
] as const);

const SHIPMENT_INVOICE_FIELD_SET = new Set<string>(LEGACY_SHIPMENT_INVOICE_FIELDS);
const CUSTOMER_INVOICE_FIELD_SET = new Set<string>(LEGACY_CUSTOMER_INVOICE_FIELDS);
const ORDER_INVOICE_FIELD_SET = new Set<string>(LEGACY_ORDER_INVOICE_FIELDS);

export const LEGACY_INVOICE_STORAGE_KEYS = Object.freeze([
  'topstore_invoices_v1',
  'darp_invoices_v1',
  'darp_delivery_invoices',
  'topstore_invoices',
] as const);

function omitKeys<T extends Record<string, any>>(obj: T, blocked: Set<string>): T {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (blocked.has(key)) continue;
    out[key] = value;
  }
  return out as T;
}

export function stripInvoiceFieldsFromCustomer<T extends Partial<ShipmentCustomer>>(
  customer: T
): T {
  if (!customer || typeof customer !== 'object') return customer;
  return omitKeys(customer as Record<string, any>, CUSTOMER_INVOICE_FIELD_SET) as T;
}

export function stripInvoiceFieldsFromOrder<T extends Partial<ShipmentOrder>>(order: T): T {
  if (!order || typeof order !== 'object') return order;
  return omitKeys(order as Record<string, any>, ORDER_INVOICE_FIELD_SET) as T;
}

/**
 * Deterministically strips all deprecated invoice fields and invoice Base64 blobs
 * from a shipment and its nested consolidated customers/orders.
 * Legacy documents containing invoice fields are read safely without errors and
 * will never re-write invoice fields on save or sync.
 */
export function stripInvoiceFieldsFromShipment<T extends Partial<Shipment>>(shipment: T): T {
  if (!shipment || typeof shipment !== 'object') return shipment;
  const cleaned = omitKeys(shipment as Record<string, any>, SHIPMENT_INVOICE_FIELD_SET);

  if (Array.isArray(cleaned.additionalCustomers)) {
    cleaned.additionalCustomers = cleaned.additionalCustomers.map((ac: any) =>
      stripInvoiceFieldsFromCustomer(ac)
    );
  }
  if (Array.isArray(cleaned.orders)) {
    cleaned.orders = cleaned.orders.map((ord: any) => stripInvoiceFieldsFromOrder(ord));
  }
  if (cleaned.primaryOrderOverride && typeof cleaned.primaryOrderOverride === 'object') {
    cleaned.primaryOrderOverride = stripInvoiceFieldsFromOrder(cleaned.primaryOrderOverride);
  }

  return cleaned as T;
}

export function stripInvoiceFieldsFromShipments<T extends Partial<Shipment>>(
  shipments: T[]
): T[] {
  if (!Array.isArray(shipments)) return [];
  return shipments.map((s) => stripInvoiceFieldsFromShipment(s));
}

function utf8ByteLength(value: unknown): number {
  const str = JSON.stringify(value);
  if (!str) return 0;
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

export interface InvoiceFieldInspection {
  hasInvoiceFields: boolean;
  hasBase64Invoice: boolean;
  fieldsFound: string[];
  estimatedBytes: number;
  base64Bytes: number;
}

export function inspectShipmentInvoiceFields(
  shipment: Record<string, any> | null | undefined
): InvoiceFieldInspection {
  const fieldsFound: string[] = [];
  let estimatedBytes = 0;
  let base64Bytes = 0;

  if (!shipment || typeof shipment !== 'object') {
    return {
      hasInvoiceFields: false,
      hasBase64Invoice: false,
      fieldsFound,
      estimatedBytes,
      base64Bytes,
    };
  }

  const checkObj = (obj: Record<string, any>, blocked: Set<string>, prefix: string) => {
    for (const key of blocked) {
      if (key in obj && obj[key] !== undefined && obj[key] !== null && obj[key] !== '') {
        fieldsFound.push(prefix ? `${prefix}.${key}` : key);
        const val = obj[key];
        const sz = utf8ByteLength(val);
        estimatedBytes += sz;
        if (typeof val === 'string' && val.startsWith('data:')) {
          base64Bytes += sz;
        }
      }
    }
  };

  checkObj(shipment, SHIPMENT_INVOICE_FIELD_SET, '');

  if (Array.isArray(shipment.additionalCustomers)) {
    shipment.additionalCustomers.forEach((ac: any, idx: number) => {
      if (ac && typeof ac === 'object') {
        checkObj(ac, CUSTOMER_INVOICE_FIELD_SET, `additionalCustomers[${idx}]`);
      }
    });
  }

  if (Array.isArray(shipment.orders)) {
    shipment.orders.forEach((ord: any, idx: number) => {
      if (ord && typeof ord === 'object') {
        checkObj(ord, ORDER_INVOICE_FIELD_SET, `orders[${idx}]`);
      }
    });
  }

  if (shipment.primaryOrderOverride && typeof shipment.primaryOrderOverride === 'object') {
    checkObj(shipment.primaryOrderOverride, ORDER_INVOICE_FIELD_SET, 'primaryOrderOverride');
  }

  return {
    hasInvoiceFields: fieldsFound.length > 0,
    hasBase64Invoice: base64Bytes > 0,
    fieldsFound,
    estimatedBytes,
    base64Bytes,
  };
}

export interface DryRunInvoiceCleanupPlan {
  totalShipmentsScanned: number;
  affectedShipmentsCount: number;
  affectedShipmentIds: string[];
  totalInvoiceFieldBytes: number;
  totalBase64Bytes: number;
  fieldOccurrences: Record<string, number>;
  dryRun: true;
}

/**
 * Pure read-only dry-run planner for cleaning legacy invoice fields from shipments.
 * Does NOT perform any network calls or database mutations.
 */
export function buildDryRunInvoiceCleanupPlan(
  shipments: Array<Record<string, any>>
): DryRunInvoiceCleanupPlan {
  const affectedShipmentIds: string[] = [];
  const fieldOccurrences: Record<string, number> = {};
  let totalInvoiceFieldBytes = 0;
  let totalBase64Bytes = 0;

  for (const s of shipments || []) {
    if (!s || typeof s !== 'object') continue;
    const info = inspectShipmentInvoiceFields(s);
    if (info.hasInvoiceFields) {
      affectedShipmentIds.push(String(s.id || 'unknown'));
      totalInvoiceFieldBytes += info.estimatedBytes;
      totalBase64Bytes += info.base64Bytes;
      for (const f of info.fieldsFound) {
        const normalized = f.replace(/\[\d+\]/g, '[]');
        fieldOccurrences[normalized] = (fieldOccurrences[normalized] || 0) + 1;
      }
    }
  }

  return {
    totalShipmentsScanned: Array.isArray(shipments) ? shipments.length : 0,
    affectedShipmentsCount: affectedShipmentIds.length,
    affectedShipmentIds,
    totalInvoiceFieldBytes,
    totalBase64Bytes,
    fieldOccurrences,
    dryRun: true,
  };
}

/**
 * Removes legacy invoice cache keys from browser localStorage ONLY.
 * Leaves all shipments, customers, accounting, notifications, settings, and auth untouched.
 */
export function purgeLegacyInvoiceLocalStorage(): { removedKeys: string[] } {
  const removedKeys: string[] = [];
  if (typeof localStorage === 'undefined') return { removedKeys };
  for (const key of LEGACY_INVOICE_STORAGE_KEYS) {
    try {
      if (localStorage.getItem(key) !== null) {
        localStorage.removeItem(key);
        removedKeys.push(key);
      }
    } catch {
      // Ignore storage access errors in restricted iframes
    }
  }
  return { removedKeys };
}
