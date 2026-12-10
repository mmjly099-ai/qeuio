import { eq } from 'drizzle-orm';
import {
  db,
  isCloudSqlConfigured,
  isTransientPgConnectionError,
  formatSafePgError,
  withPgRetry,
} from './index.ts';
import {
  users,
  shipments,
  shipmentEvents,
  customers,
  appState,
} from './schema.ts';
import type { Shipment, ShipmentEvent, Customer } from '../types.ts';

function normalizeDigits(str: string): string {
  if (!str) return '';
  return String(str)
    .replace(/[\u0660-\u0669]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 48))
    .replace(/[\u06F0-\u06F9]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x06F0 + 48))
    .replace(/[\u200B-\u200F\uFEFF\u202A-\u202E\u2060-\u206F]/g, '');
}

function cleanTrackKey(tracking: string): string {
  return normalizeDigits(tracking)
    .trim()
    .toUpperCase()
    .replace(/[\s#\-_\.:\/\\]/g, '');
}

function cleanPhoneKey(phone: string): string {
  let digits = normalizeDigits(phone).replace(/\D/g, '');
  for (const prefix of ['00967', '967', '00966', '966', '00971', '971', '00968', '968', '00965', '965']) {
    if (digits.startsWith(prefix)) {
      digits = digits.slice(prefix.length);
      break;
    }
  }
  return digits.replace(/^0+/, '');
}

export interface PersistedStoreSnapshot {
  shipments: Shipment[];
  events: Record<string, ShipmentEvent[]>;
  customers: Customer[];
  stateEntries: Record<string, any>;
}

const APP_STATE_KEYS = [
  'settings',
  'notifications',
  'invoices',
  'agents',
  'auditLogs',
  'pointsLedger',
  'rewards',
  'redemptions',
  'referrals',
  'loyaltySettings',
  'deletedShipmentIds',
] as const;

export async function getOrCreateUser(uid: string, email: string) {
  if (!isCloudSqlConfigured()) return null;
  try {
    const result = await withPgRetry(() =>
      db
        .insert(users)
        .values({
          uid,
          email,
          role:
            process.env.ADMIN_EMAIL &&
            email.toLowerCase() === process.env.ADMIN_EMAIL.trim().toLowerCase()
              ? 'admin'
              : 'viewer',
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email,
            updatedAt: new Date(),
          },
        })
        .returning()
    );
    return result[0] ?? null;
  } catch (error) {
    const log = isTransientPgConnectionError(error) ? console.warn : console.error;
    log('Database query failed (getOrCreateUser):', formatSafePgError(error));
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function loadSnapshotFromPg(): Promise<PersistedStoreSnapshot | null> {
  if (!isCloudSqlConfigured()) return null;
  try {
    const [shipRows, eventRows, custRows, stateRows] = await withPgRetry(() =>
      Promise.all([
        db.select().from(shipments),
        db.select().from(shipmentEvents),
        db.select().from(customers),
        db.select().from(appState),
      ])
    );

    const eventsMap: Record<string, ShipmentEvent[]> = {};
    for (const row of eventRows) {
      const evt = row.payload as ShipmentEvent;
      if (!eventsMap[row.shipmentId]) eventsMap[row.shipmentId] = [];
      eventsMap[row.shipmentId].push(evt);
    }

    const stateEntries: Record<string, any> = {};
    for (const row of stateRows) {
      stateEntries[row.key] = row.value;
    }

    return {
      shipments: shipRows.map((r) => r.payload as Shipment),
      events: eventsMap,
      customers: custRows.map((r) => r.payload as Customer),
      stateEntries,
    };
  } catch (error) {
    const log = isTransientPgConnectionError(error) ? console.warn : console.error;
    log('Database query failed (loadSnapshotFromPg):', formatSafePgError(error));
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertShipmentInPg(
  shipment: Shipment,
  eventsList?: ShipmentEvent[]
): Promise<void> {
  if (!isCloudSqlConfigured() || !shipment?.id) return;
  try {
    const nowIso = new Date().toISOString();
    const row = {
      id: String(shipment.id),
      trackingNumber: String(shipment.trackingNumber || ''),
      trackingNumberClean: cleanTrackKey(shipment.trackingNumber || ''),
      customerId: shipment.customerId ? String(shipment.customerId) : null,
      customerName: String(shipment.customerName || 'عميل Darp'),
      phone: String(shipment.phone || ''),
      phoneClean: cleanPhoneKey(shipment.phone || ''),
      status: String(shipment.status || 'current'),
      currentStageNumber: Math.max(1, Math.min(8, Number(shipment.currentStageNumber || 1))),
      currentStage: String(shipment.currentStage || ''),
      origin: String(shipment.origin || ''),
      destination: String(shipment.destination || ''),
      syncVersion: Math.max(1, Number(shipment.syncVersion || 1)),
      payload: shipment as Record<string, any>,
      createdAt: String(shipment.createdAt || nowIso),
      updatedAt: String(shipment.updatedAt || nowIso),
    };

    await withPgRetry(() =>
      db
        .insert(shipments)
        .values(row)
        .onConflictDoUpdate({
          target: shipments.id,
          set: {
            trackingNumber: row.trackingNumber,
            trackingNumberClean: row.trackingNumberClean,
            customerId: row.customerId,
            customerName: row.customerName,
            phone: row.phone,
            phoneClean: row.phoneClean,
            status: row.status,
            currentStageNumber: row.currentStageNumber,
            currentStage: row.currentStage,
            origin: row.origin,
            destination: row.destination,
            syncVersion: row.syncVersion,
            payload: row.payload,
            updatedAt: row.updatedAt,
          },
        })
    );

    if (Array.isArray(eventsList) && eventsList.length > 0) {
      for (const evt of eventsList) {
        if (!evt?.id) continue;
        const evtTime = String((evt as any).timestamp || (evt as any).eventTime || (evt as any).createdAt || nowIso);
        await withPgRetry(() =>
          db
            .insert(shipmentEvents)
            .values({
              id: String(evt.id),
              shipmentId: row.id,
              payload: evt as Record<string, any>,
              createdAt: evtTime,
            })
            .onConflictDoUpdate({
              target: shipmentEvents.id,
              set: {
                payload: evt as Record<string, any>,
                createdAt: evtTime,
              },
            })
        );
      }
    }
  } catch (error) {
    const log = isTransientPgConnectionError(error) ? console.warn : console.error;
    log(`Database query failed (upsertShipmentInPg, id=${shipment.id}):`, formatSafePgError(error));
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteShipmentInPg(shipmentId: string): Promise<void> {
  if (!isCloudSqlConfigured() || !shipmentId) return;
  try {
    await withPgRetry(() => db.delete(shipments).where(eq(shipments.id, shipmentId)));
  } catch (error) {
    const log = isTransientPgConnectionError(error) ? console.warn : console.error;
    log(`Database query failed (deleteShipmentInPg, id=${shipmentId}):`, formatSafePgError(error));
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function syncFullStateToPg(data: Record<string, any>): Promise<{
  shipmentsCount: number;
  customersCount: number;
  eventsCount: number;
}> {
  if (!isCloudSqlConfigured()) {
    return { shipmentsCount: 0, customersCount: 0, eventsCount: 0 };
  }
  try {
    const nowIso = new Date().toISOString();
    const shipList: Shipment[] = Array.isArray(data.shipments) ? data.shipments : [];
    const custList: Customer[] = Array.isArray(data.customers) ? data.customers : [];
    const eventsObj: Record<string, ShipmentEvent[]> =
      data.events && typeof data.events === 'object' ? data.events : {};

    // Upsert shipments
    const validShipIds = new Set<string>();
    for (const s of shipList) {
      if (!s?.id) continue;
      validShipIds.add(String(s.id));
      await upsertShipmentInPg(s);
    }

    // Remove deleted shipments that are no longer in memory
    const deletedIds: string[] = Array.isArray(data.deletedShipmentIds)
      ? data.deletedShipmentIds
      : [];
    for (const delId of deletedIds) {
      if (delId && !validShipIds.has(delId)) {
        await withPgRetry(() => db.delete(shipments).where(eq(shipments.id, delId)));
      }
    }

    // Upsert events for existing shipments
    let eventsCount = 0;
    for (const [shipId, evtList] of Object.entries(eventsObj)) {
      if (!validShipIds.has(shipId) || !Array.isArray(evtList)) continue;
      for (const evt of evtList) {
        if (!evt?.id) continue;
        const evtTime = String((evt as any).timestamp || (evt as any).eventTime || (evt as any).createdAt || nowIso);
        await withPgRetry(() =>
          db
            .insert(shipmentEvents)
            .values({
              id: String(evt.id),
              shipmentId: shipId,
              payload: evt as Record<string, any>,
              createdAt: evtTime,
            })
            .onConflictDoUpdate({
              target: shipmentEvents.id,
              set: {
                payload: evt as Record<string, any>,
                createdAt: evtTime,
              },
            })
        );
        eventsCount++;
      }
    }

    // Upsert customers
    let customersCount = 0;
    for (const c of custList) {
      if (!c?.id) continue;
      const cRow = {
        id: String(c.id),
        name: String(c.name || 'عميل Darp'),
        phone: String(c.phone || ''),
        phoneClean: cleanPhoneKey(c.phone || ''),
        payload: c as Record<string, any>,
        updatedAt: String(c.updatedAt || c.createdAt || nowIso),
      };
      await withPgRetry(() =>
        db
          .insert(customers)
          .values(cRow)
          .onConflictDoUpdate({
            target: customers.id,
            set: {
              name: cRow.name,
              phone: cRow.phone,
              phoneClean: cRow.phoneClean,
              payload: cRow.payload,
              updatedAt: cRow.updatedAt,
            },
          })
      );
      customersCount++;
    }

    // Upsert app_state slices
    for (const key of APP_STATE_KEYS) {
      if (data[key] === undefined) continue;
      await withPgRetry(() =>
        db
          .insert(appState)
          .values({
            key,
            value: data[key],
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: appState.key,
            set: {
              value: data[key],
              updatedAt: new Date(),
            },
          })
      );
    }

    return {
      shipmentsCount: validShipIds.size,
      customersCount,
      eventsCount,
    };
  } catch (error) {
    const log = isTransientPgConnectionError(error) ? console.warn : console.error;
    log('Database query failed (syncFullStateToPg):', formatSafePgError(error));
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveAppStateEntry(key: string, value: unknown): Promise<void> {
  if (!isCloudSqlConfigured() || !key) return;
  try {
    await withPgRetry(() =>
      db
        .insert(appState)
        .values({
          key,
          value: value as Record<string, any>,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: appState.key,
          set: {
            value: value as Record<string, any>,
            updatedAt: new Date(),
          },
        })
    );
  } catch (error) {
    const log = isTransientPgConnectionError(error) ? console.warn : console.error;
    log(`Database query failed (saveAppStateEntry key=${key}):`, formatSafePgError(error));
  }
}

