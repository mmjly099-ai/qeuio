import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  INITIAL_DEMO_SHIPMENTS,
  INITIAL_DEMO_EVENTS,
  INITIAL_DEMO_NOTIFICATIONS,
  DEFAULT_SETTINGS,
  DEFAULT_STAGE_CONFIG,
  DEFAULT_DELIVERY_AGENTS,
  INITIAL_DEMO_INVOICES,
  INITIAL_DEMO_POINTS_LEDGER,
  INITIAL_DEMO_REDEMPTIONS,
  INITIAL_DEMO_REFERRALS,
} from '../src/data/initialData';
import { DEFAULT_LOYALTY_SETTINGS, INITIAL_DEMO_REWARDS } from '../src/utils/loyaltyEngine';
import {
  evaluateShipmentStatus,
  evaluateAllShipments,
  buildCustomerStagesFromStageNumber,
  shouldSmartExcludeCustomer,
  isForbiddenDelayNotification,
  isPrivacyLeakingAlert,
  ensureConsolidatedOrders,
  syncConsolidatedMasterStage,
  sanitizeShipmentForCustomer,
  filterNotificationsForCustomer,
  resolveEffectiveShipmentForCustomer,
  updateIndividualOrderStage,
  computeConsolidatedSyncStatus,
} from '../src/utils/stageEngine';
import {
  Shipment,
  ShipmentStatus,
  ShipmentEvent,
  ShipmentNotification,
  StoreSettings,
  ShipmentCustomer,
  ShipmentOrder,
  ConsolidatedShipmentMetrics,
  Customer,
  DeliveryInvoice,
  DeliveryAgent,
  AuditLog,
  PointsLedgerEntry,
  LoyaltyReward,
  RewardRedemption,
  CustomerReferral,
  LoyaltySettings,
} from '../src/types';
import { isCloudSqlConfigured } from '../src/db/index.ts';
import { loadSnapshotFromPg, syncFullStateToPg } from '../src/db/repository.ts';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'store.json');
const TMP_DB_PATH = path.join(os.tmpdir(), 'darp-store.json');
const IS_SERVERLESS_RO = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

interface DatabaseSchema {
  shipments: Shipment[];
  events: Record<string, ShipmentEvent[]>;
  notifications: ShipmentNotification[];
  settings: StoreSettings;
  invoices: DeliveryInvoice[];
  agents: DeliveryAgent[];
  customers: Customer[];
  auditLogs: AuditLog[];
  pointsLedger?: PointsLedgerEntry[];
  rewards?: LoyaltyReward[];
  redemptions?: RewardRedemption[];
  referrals?: CustomerReferral[];
  loyaltySettings?: LoyaltySettings;
  deletedShipmentIds?: string[];
}

export function normalizeNumeralsAndText(str: string): string {
  if (!str) return '';
  return str
    .replace(/[\u0660-\u0669]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 48))
    .replace(/[\u06F0-\u06F9]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x06F0 + 48))
    .replace(/[\u200B-\u200F\uFEFF\u202A-\u202E\u2060-\u206F]/g, '');
}

export const cleanTrackingNumber = (tracking: string): string => {
  if (!tracking) return '';
  return normalizeNumeralsAndText(tracking)
    .trim()
    .toUpperCase()
    .replace(/[\s#\-_\.:\/\\]/g, '');
};

export const cleanPhoneNumber = (phone: string): string => {
  if (!phone) return '';
  const normalized = normalizeNumeralsAndText(phone);
  let digits = normalized.replace(/\D/g, '');

  if (digits.startsWith('00967')) digits = digits.slice(5);
  else if (digits.startsWith('967')) digits = digits.slice(3);
  else if (digits.startsWith('00966')) digits = digits.slice(5);
  else if (digits.startsWith('966')) digits = digits.slice(3);
  else if (digits.startsWith('00971')) digits = digits.slice(5);
  else if (digits.startsWith('971')) digits = digits.slice(3);
  else if (digits.startsWith('00968')) digits = digits.slice(5);
  else if (digits.startsWith('968')) digits = digits.slice(3);
  else if (digits.startsWith('00965')) digits = digits.slice(5);
  else if (digits.startsWith('965')) digits = digits.slice(3);

  digits = digits.replace(/^0+/, '');
  return digits;
};

export const isPhoneMatching = (storedPhone: string, inputPhone: string): boolean => {
  const c1 = cleanPhoneNumber(storedPhone);
  const c2 = cleanPhoneNumber(inputPhone);
  if (!c1 || !c2) return false;
  if (c1 === c2) return true;

  if (c1.length >= 7 && c2.length >= 7 && c1.slice(-7) === c2.slice(-7)) return true;
  if (c1.length >= 8 && c2.length >= 8 && c1.slice(-8) === c2.slice(-8)) return true;

  if (c1.length >= 6 && c2.endsWith(c1)) return true;
  if (c2.length >= 6 && c1.endsWith(c2)) return true;
  if (c1.length >= 7 && c2.includes(c1)) return true;
  if (c2.length >= 7 && c1.includes(c2)) return true;

  return false;
};

export const isTrackingMatching = (storedTracking: string, inputTracking: string): boolean => {
  const cleanTarget = cleanTrackingNumber(storedTracking);
  const cleanQuery = cleanTrackingNumber(inputTracking);
  if (!cleanTarget || !cleanQuery) return false;
  if (cleanTarget === cleanQuery) return true;

  if (cleanQuery.length >= 3 && cleanTarget.endsWith(cleanQuery)) return true;
  if (cleanTarget.length >= 3 && cleanQuery.endsWith(cleanTarget)) return true;

  const targetDigits = cleanTarget.replace(/\D/g, '');
  const queryDigits = cleanQuery.replace(/\D/g, '');
  if (targetDigits && queryDigits) {
    if (targetDigits === queryDigits) return true;
    if (queryDigits.length >= 4 && targetDigits.endsWith(queryDigits)) return true;
    if (targetDigits.length >= 4 && queryDigits.endsWith(targetDigits)) return true;
  }
  return false;
};

export class ServerDatabase {
  private data: DatabaseSchema;
  private dbPath: string;
  private dataDir: string;
  private readonly allowCloudSql: boolean;
  private pgHydrated = false;
  private pgHydratingPromise: Promise<void> | null = null;
  private pgSyncChain: Promise<void> = Promise.resolve();

  constructor(customDbPath?: string) {
    this.allowCloudSql = !customDbPath;
    const isServerlessRo = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
    if (customDbPath) {
      this.dbPath = customDbPath;
    } else if (isServerlessRo) {
      this.dbPath = TMP_DB_PATH;
    } else {
      this.dbPath = DB_PATH;
    }
    this.dataDir = path.dirname(this.dbPath);
    this.data = this.loadData();
  }

  /**
   * Lazily hydrate from PostgreSQL Cloud SQL on the first incoming request.
   * Never executed eagerly at module import time (no startup probe).
   */
  public async ensureHydratedFromCloudSql(): Promise<void> {
    if (!this.allowCloudSql || this.pgHydrated || !isCloudSqlConfigured()) return;
    if (this.pgHydratingPromise) return this.pgHydratingPromise;

    this.pgHydratingPromise = (async () => {
      try {
        const snap = await loadSnapshotFromPg();
        if (!snap) {
          this.pgHydrated = true;
          return;
        }
        const hasPgData =
          snap.shipments.length > 0 ||
          snap.customers.length > 0 ||
          Object.keys(snap.stateEntries).length > 0;

        if (hasPgData) {
          const deletedSet = new Set<string>(
            Array.isArray(snap.stateEntries.deletedShipmentIds)
              ? snap.stateEntries.deletedShipmentIds
              : this.data.deletedShipmentIds || []
          );
          if (snap.shipments.length > 0) {
            this.data.shipments = snap.shipments.filter((s) => s?.id && !deletedSet.has(s.id));
          }
          if (Object.keys(snap.events).length > 0) {
            this.data.events = { ...this.data.events, ...snap.events };
          }
          if (snap.customers.length > 0) {
            this.data.customers = snap.customers;
          }
          const st = snap.stateEntries;
          if (st.settings) this.data.settings = { ...this.data.settings, ...st.settings };
          if (Array.isArray(st.notifications)) this.data.notifications = st.notifications;
          if (Array.isArray(st.invoices)) this.data.invoices = st.invoices;
          if (Array.isArray(st.agents)) this.data.agents = st.agents;
          if (Array.isArray(st.auditLogs)) this.data.auditLogs = st.auditLogs;
          if (Array.isArray(st.pointsLedger)) this.data.pointsLedger = st.pointsLedger;
          if (Array.isArray(st.rewards)) this.data.rewards = st.rewards;
          if (Array.isArray(st.redemptions)) this.data.redemptions = st.redemptions;
          if (Array.isArray(st.referrals)) this.data.referrals = st.referrals;
          if (st.loyaltySettings) this.data.loyaltySettings = st.loyaltySettings;
          if (Array.isArray(st.deletedShipmentIds)) {
            this.data.deletedShipmentIds = st.deletedShipmentIds;
          }
        } else {
          // First run on an empty PostgreSQL database: seed existing store data once.
          await syncFullStateToPg(this.data as unknown as Record<string, any>);
        }
        this.pgHydrated = true;
      } catch (err) {
        console.error('Lazy Cloud SQL hydration failed (falling back to local snapshot):', err);
      } finally {
        this.pgHydratingPromise = null;
      }
    })();

    return this.pgHydratingPromise;
  }

  private scheduleCloudSqlPersist(snapshot: DatabaseSchema): void {
    if (!this.allowCloudSql || !this.pgHydrated || !isCloudSqlConfigured()) return;
    const cloned = JSON.parse(JSON.stringify(snapshot));
    this.pgSyncChain = this.pgSyncChain
      .then(async () => {
        await syncFullStateToPg(cloned);
      })
      .catch((err) => {
        console.error('Cloud SQL write-through sync failed:', err);
      });
  }

  public async flushCloudSql(): Promise<void> {
    if (!this.allowCloudSql || !isCloudSqlConfigured()) return;
    await this.pgSyncChain;
  }

  private isReadOnlyFsError(err: any): boolean {
    const code = err?.code;
    return code === 'EROFS' || code === 'EACCES' || code === 'EPERM';
  }

  private ensureDataDir(): void {
    if (!fs.existsSync(this.dataDir)) {
      try {
        fs.mkdirSync(this.dataDir, { recursive: true });
      } catch (e) {
        if (this.isReadOnlyFsError(e) && this.dbPath !== TMP_DB_PATH) {
          this.dbPath = TMP_DB_PATH;
          this.dataDir = path.dirname(this.dbPath);
          try {
            if (!fs.existsSync(this.dataDir)) {
              fs.mkdirSync(this.dataDir, { recursive: true });
            }
          } catch {}
        } else {
          console.error('Failed to create data directory:', e);
        }
      }
    }
  }

  private extractInitialCustomers(shipments: Shipment[]): Customer[] {
    const customerMap = new Map<string, Customer>();

    for (const s of shipments) {
      const cleanPhone = cleanPhoneNumber(s.phone);
      if (cleanPhone) {
        let existing = customerMap.get(cleanPhone);
        if (!existing) {
          existing = {
            id: s.customerId || `cust-${cleanPhone.slice(-6)}`,
            name: s.customerName || 'عميل Darp',
            phone: s.phone,
            address: s.destination || '',
            createdAt: s.createdAt || new Date().toISOString(),
            lastShipment: s.trackingNumber,
            totalShipments: 1,
            totalAmount: s.totalAmount || 0,
            totalPaid: s.paidAmount || 0,
            totalRemaining: s.remainingAmount || 0,
          };
          customerMap.set(cleanPhone, existing);
        } else {
          existing.totalShipments = (existing.totalShipments || 0) + 1;
          existing.lastShipment = s.trackingNumber;
          if (s.totalAmount) existing.totalAmount = (existing.totalAmount || 0) + s.totalAmount;
          if (s.paidAmount) existing.totalPaid = (existing.totalPaid || 0) + s.paidAmount;
          if (s.remainingAmount) existing.totalRemaining = (existing.totalRemaining || 0) + s.remainingAmount;
        }
      }

      if (s.additionalCustomers && Array.isArray(s.additionalCustomers)) {
        for (const sub of s.additionalCustomers) {
          const subClean = cleanPhoneNumber(sub.phone);
          if (subClean && !customerMap.has(subClean)) {
            customerMap.set(subClean, {
              id: sub.id || `cust-${subClean.slice(-6)}`,
              name: sub.name,
              phone: sub.phone,
              address: s.destination || '',
              createdAt: s.createdAt || new Date().toISOString(),
              lastShipment: s.trackingNumber,
              totalShipments: 1,
              totalAmount: 0,
              totalPaid: 0,
              totalRemaining: 0,
            });
          }
        }
      }
    }

    return Array.from(customerMap.values());
  }

  private loadData(): DatabaseSchema {
    this.ensureDataDir();
    const readCandidatePath =
      fs.existsSync(this.dbPath)
        ? this.dbPath
        : this.dbPath === TMP_DB_PATH && fs.existsSync(DB_PATH)
        ? DB_PATH
        : null;
    if (readCandidatePath) {
      try {
        let fileContent = fs.readFileSync(readCandidatePath, 'utf-8');
        let needsBrandMigration = false;
        if (/TOP STORE|توب ستور|Top Store|top store/i.test(fileContent)) {
          fileContent = fileContent.replace(/TOP STORE|توب ستور|Top Store|top store/gi, 'Darp');
          needsBrandMigration = true;
        }
        const parsed = JSON.parse(fileContent);
        if (parsed && Array.isArray(parsed.shipments)) {
          if (Array.isArray(parsed.events)) {
            const eventMap: Record<string, ShipmentEvent[]> = {};
            parsed.events.forEach((e: ShipmentEvent) => {
              if (!eventMap[e.shipmentId]) eventMap[e.shipmentId] = [];
              eventMap[e.shipmentId].push(e);
            });
            parsed.events = eventMap;
          }
          if (!Array.isArray(parsed.invoices)) {
            parsed.invoices = INITIAL_DEMO_INVOICES;
          }
          if (!Array.isArray(parsed.agents)) {
            parsed.agents = DEFAULT_DELIVERY_AGENTS;
          }
          if (!Array.isArray(parsed.customers) || parsed.customers.length === 0) {
            parsed.customers = this.extractInitialCustomers(parsed.shipments);
          } else {
            const shipmentCusts = this.extractInitialCustomers(parsed.shipments);
            const existingPhones = new Set(parsed.customers.map((c: Customer) => cleanPhoneNumber(c.phone)));
            for (const sc of shipmentCusts) {
              const scPhone = cleanPhoneNumber(sc.phone);
              if (scPhone && !existingPhones.has(scPhone)) {
                parsed.customers.push(sc);
                existingPhones.add(scPhone);
              }
            }
          }
          if (!Array.isArray(parsed.auditLogs)) {
            parsed.auditLogs = [];
          }
          if (!Array.isArray(parsed.pointsLedger)) {
            parsed.pointsLedger = INITIAL_DEMO_POINTS_LEDGER;
          }
          if (!Array.isArray(parsed.rewards)) {
            parsed.rewards = INITIAL_DEMO_REWARDS;
          }
          if (!Array.isArray(parsed.redemptions)) {
            parsed.redemptions = INITIAL_DEMO_REDEMPTIONS;
          }
          if (!Array.isArray(parsed.referrals)) {
            parsed.referrals = INITIAL_DEMO_REFERRALS;
          }
          if (!parsed.loyaltySettings) {
            parsed.loyaltySettings = DEFAULT_LOYALTY_SETTINGS;
          }
          if (!Array.isArray(parsed.deletedShipmentIds)) {
            parsed.deletedShipmentIds = [];
          }

          // Sanitize forbidden delay notifications, privacy-leaking alerts, and legacy review fields
          let needsSanitizePersist = needsBrandMigration;
          if (Array.isArray(parsed.notifications)) {
            const cleanedNotifs = parsed.notifications.filter(
              (n: any) => !isForbiddenDelayNotification(n) && !isPrivacyLeakingAlert(n) && n?.type !== 'review'
            );
            if (cleanedNotifs.length !== parsed.notifications.length) {
              parsed.notifications = cleanedNotifs;
              needsSanitizePersist = true;
            }
          } else {
            parsed.notifications = INITIAL_DEMO_NOTIFICATIONS;
            needsSanitizePersist = true;
          }

          // Non-destructive normalization: strip legacy reviews and ensure consolidated orders array is populated
          parsed.shipments = parsed.shipments.map((s: any) => {
            let cleanS = s;
            if (s && ('review' in s || 'rating' in s)) {
              const { review: _r, rating: _rat, ...rest } = s;
              needsSanitizePersist = true;
              cleanS = rest;
            }
            if (cleanS && (!Array.isArray(cleanS.orders) || cleanS.orders.length === 0)) {
              const normalizedOrders = ensureConsolidatedOrders(cleanS, parsed.settings);
              cleanS = { ...cleanS, orders: normalizedOrders };
              needsSanitizePersist = true;
            }
            return cleanS;
          });

          if (Array.isArray(parsed.pointsLedger)) {
            const cleanedLedger = parsed.pointsLedger.filter(
              (e: any) => e?.type !== 'review_reward' && e?.source !== 'review'
            );
            if (cleanedLedger.length !== parsed.pointsLedger.length) {
              parsed.pointsLedger = cleanedLedger;
              needsSanitizePersist = true;
            }
          }

          if (parsed.events && typeof parsed.events === 'object' && !Array.isArray(parsed.events)) {
            for (const shipId of Object.keys(parsed.events)) {
              if (Array.isArray(parsed.events[shipId])) {
                const cleanedEvts = parsed.events[shipId].filter(
                  (e: any) => e?.type !== 'customer_review' && !e?.isPrivateAdmin && !isPrivacyLeakingAlert(e)
                );
                if (cleanedEvts.length !== parsed.events[shipId].length) {
                  parsed.events[shipId] = cleanedEvts;
                  needsSanitizePersist = true;
                }
              }
            }
          }

          if (parsed.loyaltySettings && 'pointsForReview' in parsed.loyaltySettings) {
            delete parsed.loyaltySettings.pointsForReview;
            needsSanitizePersist = true;
          }

          if (needsSanitizePersist) {
            try {
              fs.writeFileSync(this.dbPath, JSON.stringify(parsed, null, 2), 'utf-8');
            } catch (writeErr) {
              console.warn('Could not persist sanitized store.json:', writeErr);
            }
          }
          return parsed;
        }
      } catch (err) {
        console.error('Error reading database file, resetting to initial demo data:', err);
      }
    }

    const initialEvents: Record<string, ShipmentEvent[]> = {};
    if (Array.isArray(INITIAL_DEMO_EVENTS)) {
      INITIAL_DEMO_EVENTS.forEach((e) => {
        if (!initialEvents[e.shipmentId]) initialEvents[e.shipmentId] = [];
        initialEvents[e.shipmentId].push(e);
      });
    }

    // Default Seed
    const initial: DatabaseSchema = {
      shipments: INITIAL_DEMO_SHIPMENTS,
      events: initialEvents,
      notifications: INITIAL_DEMO_NOTIFICATIONS,
      settings: DEFAULT_SETTINGS,
      invoices: INITIAL_DEMO_INVOICES,
      agents: DEFAULT_DELIVERY_AGENTS,
      customers: this.extractInitialCustomers(INITIAL_DEMO_SHIPMENTS),
      pointsLedger: INITIAL_DEMO_POINTS_LEDGER,
      rewards: INITIAL_DEMO_REWARDS,
      redemptions: INITIAL_DEMO_REDEMPTIONS,
      referrals: INITIAL_DEMO_REFERRALS,
      loyaltySettings: DEFAULT_LOYALTY_SETTINGS,
      auditLogs: [
        {
          id: 'audit-001',
          action: 'delivery_invoice_created',
          targetType: 'invoice',
          targetId: 'INV-2026-0820-001',
          performedBy: 'أسامة السعيدي (مندوب)',
          details: 'تم إنشاء فاتورة تسليم وتسليم الشحنة TS-2026-00152 بنجاح',
          timestamp: '2026-08-20T17:00:00.000Z',
        },
      ],
    };
    this.saveData(initial);
    return initial;
  }

  private saveData(dataToSave?: DatabaseSchema): void {
    this.ensureDataDir();
    const data = dataToSave || this.data;
    const writeToTarget = (targetPath: string) => {
      const tmpPath = `${targetPath}.${process.pid}.tmp`;
      const serialized = JSON.stringify(data);
      try {
        fs.writeFileSync(tmpPath, serialized, 'utf-8');
        fs.renameSync(tmpPath, targetPath);
      } catch (err) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {}
        throw err;
      }
    };
    try {
      writeToTarget(this.dbPath);
    } catch (err) {
      if (this.isReadOnlyFsError(err) && this.dbPath !== TMP_DB_PATH) {
        this.dbPath = TMP_DB_PATH;
        this.dataDir = path.dirname(TMP_DB_PATH);
        this.ensureDataDir();
        try {
          writeToTarget(this.dbPath);
          return;
        } catch (tmpErr) {
          console.error('Failed to write fallback database file:', tmpErr);
          return;
        }
      }
      try {
        fs.writeFileSync(this.dbPath, JSON.stringify(data), 'utf-8');
      } catch (fallbackErr) {
        console.error('Failed to write database file:', fallbackErr || err);
      }
    }
    this.scheduleCloudSqlPersist(data);
  }

  public autoEvaluateAllShipments(nowTimestamp: number = Date.now()): number {
    if (!Array.isArray(this.data.shipments) || this.data.shipments.length === 0) {
      return 0;
    }
    const prevShipments = this.data.shipments;
    const evalRes = evaluateAllShipments(prevShipments, this.data.settings, nowTimestamp);
    if (evalRes.updatedCount > 0) {
      const changedShipments: Shipment[] = [];
      for (let i = 0; i < evalRes.updatedShipments.length; i++) {
        if (evalRes.updatedShipments[i] !== prevShipments[i]) {
          changedShipments.push(evalRes.updatedShipments[i]);
        }
      }

      this.data.shipments = evalRes.updatedShipments;

      // Persist any generated events (skipping private/privacy-leaking ones)
      if (evalRes.events && evalRes.events.length > 0) {
        if (!this.data.events) this.data.events = {};
        for (const evt of evalRes.events) {
          if (evt.isPrivateAdmin || isPrivacyLeakingAlert(evt)) continue;
          if (!this.data.events[evt.shipmentId]) {
            this.data.events[evt.shipmentId] = [];
          }
          this.data.events[evt.shipmentId].unshift(evt);
        }
      }

      // Persist any generated per-customer notifications idempotently
      if (evalRes.notifications && evalRes.notifications.length > 0 && this.data.settings?.notificationsEnabled !== false) {
        if (!Array.isArray(this.data.notifications)) this.data.notifications = [];
        for (const notif of evalRes.notifications) {
          const targetShip = this.data.shipments.find((s) => s.id === notif.shipmentId);
          if (
            !targetShip?.silentNotifications &&
            !isForbiddenDelayNotification(notif) &&
            !isPrivacyLeakingAlert(notif) &&
            (notif as any)?.type !== 'review'
          ) {
            this.addNotification(notif);
          }
        }
      }

      // Sync customer records ONLY for changed shipments without redundant disk writes per customer
      for (const s of changedShipments) {
        this.syncCustomersFromShipment(s, true);
      }

      this.saveData();
    }
    return evalRes.updatedCount;
  }

  public getShipments(): Shipment[] {
    this.autoEvaluateAllShipments();
    return this.data.shipments;
  }

  public getShipmentById(id: string): Shipment | undefined {
    this.autoEvaluateAllShipments();
    return this.data.shipments.find((s) => s.id === id);
  }

  public syncCustomersFromShipment(s: Shipment, skipSave: boolean = false): void {
    if (!s) return;
    const now = new Date().toISOString();
    // Primary customer
    if (s.phone && s.customerName) {
      const primaryLoc = s.orderLocation || s.destination || '';
      const primarySrc = s.shipmentSource || s.orderWebsite || '';
      this.saveCustomer(
        {
          id: s.customerId || `cust-${cleanPhoneNumber(s.phone).slice(-6)}`,
          name: s.customerName,
          phone: s.phone,
          ...(primaryLoc ? { address: primaryLoc, orderLocation: primaryLoc } : {}),
          ...(primarySrc ? { shipmentSource: primarySrc } : {}),
          ...(s.notes ? { notes: s.notes } : {}),
          createdAt: s.createdAt || now,
          lastShipment: s.trackingNumber,
        },
        true
      );
    }
    // Additional customers
    if (s.additionalCustomers && Array.isArray(s.additionalCustomers)) {
      for (const ac of s.additionalCustomers) {
        if (ac.phone && ac.name) {
          const acLoc = ac.orderLocation || ac.deliveryAddress || s.destination || '';
          const acSrc = ac.shipmentSource || ac.orderWebsite || '';
          this.saveCustomer(
            {
              id: ac.id || `cust-${cleanPhoneNumber(ac.phone).slice(-6)}`,
              name: ac.name,
              phone: ac.phone,
              ...(acLoc ? { address: acLoc, orderLocation: ac.orderLocation || ac.deliveryAddress || acLoc } : {}),
              ...(acSrc ? { shipmentSource: acSrc } : {}),
              ...(ac.notes ? { notes: ac.notes } : {}),
              createdAt: now,
              lastShipment: s.trackingNumber,
            },
            true
          );
        }
      }
    }
    if (!skipSave) {
      this.saveData();
    }
  }

  public saveShipment(shipment: Shipment): Shipment {
    const now = new Date().toISOString();
    const preparedBase: Shipment = {
      ...shipment,
      id: shipment.id || `ship-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customerId: shipment.customerId || `cust-${cleanPhoneNumber(shipment.phone || '').slice(-6) || Date.now()}`,
      orderId: shipment.orderId || `ord-${shipment.id || Date.now()}-primary`,
      orderNumber: shipment.orderNumber || shipment.customerOrderNumber || `ORD-${cleanTrackingNumber(shipment.trackingNumber || '').slice(-5) || '101'}`,
      customerOrderNumber: shipment.customerOrderNumber || shipment.orderNumber || `ORD-${cleanTrackingNumber(shipment.trackingNumber || '').slice(-5) || '101'}`,
      createdAt: shipment.createdAt || now,
      updatedAt: now,
    };

    if (Array.isArray(preparedBase.additionalCustomers)) {
      preparedBase.additionalCustomers = preparedBase.additionalCustomers.map((ac, idx) => ({
        ...ac,
        id: ac.id || `cust-sub-${Date.now()}-${idx}`,
        orderId: ac.orderId || `ord-${preparedBase.id}-${ac.id || idx + 2}`,
        customerOrderNumber: ac.customerOrderNumber || `ORD-${cleanTrackingNumber(preparedBase.trackingNumber).slice(-4) || '10'}-${idx + 2}`,
      }));
    }

    const activeStage = (preparedBase.stages || []).find((st) => st.stageNumber === (preparedBase.currentStageNumber || 1));
    const normalizedOrders = ensureConsolidatedOrders(preparedBase, this.data.settings);
    const normalizedShipment: Shipment = {
      ...preparedBase,
      orders: normalizedOrders,
      stageStartedAt: preparedBase.stageStartedAt || activeStage?.startedAt || preparedBase.createdAt,
      stageEstimatedAt: preparedBase.stageEstimatedAt || activeStage?.estimatedAt || null,
      stageDurationDays: preparedBase.stageDurationDays || activeStage?.durationDays || 1,
      consolidatedSyncStatus: 'synced',
      lastSyncedAt: now,
    };

    const existingIndex = this.data.shipments.findIndex((s) => s.id === normalizedShipment.id);
    if (existingIndex >= 0) {
      this.data.shipments[existingIndex] = normalizedShipment;
    } else {
      this.data.shipments.unshift(normalizedShipment);
    }
    // Remove from deleted list if re-added explicitly
    if (Array.isArray(this.data.deletedShipmentIds)) {
      this.data.deletedShipmentIds = this.data.deletedShipmentIds.filter((id) => id !== normalizedShipment.id);
    }
    this.syncCustomersFromShipment(normalizedShipment);
    this.saveData();
    return normalizedShipment;
  }

  public updateShipment(id: string, updates: Partial<Shipment>): Shipment | null {
    const idx = this.data.shipments.findIndex((s) => s.id === id);
    if (idx === -1) {
      const deletedIds = this.getDeletedShipmentIds();
      if (!deletedIds.includes(id) && updates && updates.trackingNumber) {
        return this.saveShipment({
          ...(updates as Shipment),
          id,
        });
      }
      return null;
    }
    const current = this.data.shipments[idx];
    const now = new Date().toISOString();
    const sanitizedUpdates: Partial<Shipment> = { ...updates };

    if (sanitizedUpdates.status === 'paused' && sanitizedUpdates.controlMode === undefined) {
      sanitizedUpdates.controlMode = 'paused';
    } else if (
      current.status === 'paused' &&
      sanitizedUpdates.status === 'current' &&
      sanitizedUpdates.controlMode === undefined
    ) {
      sanitizedUpdates.controlMode = 'automatic';
    }

    if (Array.isArray(sanitizedUpdates.additionalCustomers)) {
      const prevSubMap = new Map<string, ShipmentCustomer>();
      (current.additionalCustomers || []).forEach((ec) => {
        if (ec.id) prevSubMap.set(ec.id, ec);
      });
      sanitizedUpdates.additionalCustomers = sanitizedUpdates.additionalCustomers.map((ac, acIdx) => {
        const prev = ac.id ? prevSubMap.get(ac.id) : undefined;
        const rawStageNum = Math.max(1, Math.min(8, Number(ac.currentStageNumber || prev?.currentStageNumber || 1)));
        const custStatus: ShipmentStatus = ac.isDelivered ? 'completed' : (ac.status || prev?.status || 'current');
        const isCustDelivered = Boolean(
          ac.isDelivered !== undefined
            ? ac.isDelivered
            : (custStatus === 'completed' || (rawStageNum >= 8 && custStatus !== 'paused' && custStatus !== 'delayed' && custStatus !== 'current'))
        );
        const stageNum = isCustDelivered ? 8 : rawStageNum;
        const stageCfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === stageNum) || DEFAULT_STAGE_CONFIG[0];
        const trimmedName = ac.currentStage?.trim();
        const pointsElsewhere = Boolean(
          trimmedName && DEFAULT_STAGE_CONFIG.some((cfg) => cfg.stageName === trimmedName && cfg.stageNumber !== stageNum)
        );
        const safeStageName = isCustDelivered
          ? 'تم التسليم بنجاح'
          : !pointsElsewhere && trimmedName && trimmedName !== 'تم التسليم بنجاح'
          ? trimmedName
          : stageCfg.stageName;

        const safeName = (ac.name || '').trim() || prev?.name || (ac.customerOrderNumber?.trim() ? `عميل #${ac.customerOrderNumber.trim()}` : `عميل مشترك #${acIdx + 2}`);
        const safePhone = (ac.phone || '').trim() || prev?.phone || '';

        const nextId = ac.id || prev?.id || `cust-sub-${Date.now()}-${acIdx}`;
        return {
          ...(prev || {}),
          ...ac,
          id: nextId,
          orderId: ac.orderId || prev?.orderId || `ord-${id}-${nextId}`,
          customerOrderNumber:
            ac.customerOrderNumber?.trim() ||
            prev?.customerOrderNumber ||
            `ORD-${cleanTrackingNumber(sanitizedUpdates.trackingNumber || current.trackingNumber).slice(-4) || '10'}-${acIdx + 2}`,
          name: safeName,
          phone: safePhone,
          currentStageNumber: stageNum,
          currentStage: safeStageName,
          status: isCustDelivered ? 'completed' : custStatus,
          isDelivered: isCustDelivered,
          stages: buildCustomerStagesFromStageNumber(
            sanitizedUpdates.stages || current.stages,
            stageNum,
            isCustDelivered ? 'completed' : custStatus,
            ac.stages || prev?.stages,
            now,
            sanitizedUpdates.origin || current.origin,
            ac.orderLocation || ac.deliveryAddress || sanitizedUpdates.destination || current.destination,
            isCustDelivered,
            this.data.settings
          ),
          updatedAt: now,
        };
      });
    }

    const updated: Shipment = {
      ...current,
      ...sanitizedUpdates,
      updatedAt: now,
    };

    if ((sanitizedUpdates as any).primaryOrderOverride === null) {
      delete updated.primaryOrderOverride;
    }

    if (updated.status === 'completed' && sanitizedUpdates.status === 'completed') {
      updated.currentStageNumber = 8;
      updated.currentStage = 'تم التسليم بنجاح';
      updated.deliveredAt = updated.deliveredAt || now;
      updated.deliveryDate = updated.deliveryDate || now;
      updated.currentLocation =
        updated.orderLocation || updated.destination || updated.currentLocation;
      if (!sanitizedUpdates.stages) {
        updated.stages = buildCustomerStagesFromStageNumber(
          updated.stages,
          8,
          'completed',
          updated.stages,
          now,
          updated.origin,
          updated.orderLocation || updated.destination,
          true,
          this.data.settings
        );
      }
      if (!sanitizedUpdates.additionalCustomers && Array.isArray(updated.additionalCustomers) && updated.additionalCustomers.length > 0) {
        updated.additionalCustomers = updated.additionalCustomers.map((ac) =>
          !shouldSmartExcludeCustomer(ac).exclude
            ? {
                ...ac,
                currentStageNumber: 8,
                currentStage: 'تم التسليم بنجاح',
                status: 'completed' as ShipmentStatus,
                isDelivered: true,
                deliveryDate: ac.deliveryDate || now,
                stages: buildCustomerStagesFromStageNumber(
                  updated.stages,
                  8,
                  'completed',
                  ac.stages,
                  now,
                  updated.origin,
                  ac.orderLocation || ac.deliveryAddress || updated.destination,
                  true,
                  this.data.settings
                ),
                updatedAt: now,
              }
            : ac
        );
      }
    } else if (updated.status !== 'completed') {
      delete updated.deliveredAt;
      delete updated.deliveryDate;
      const effStageNum = Math.max(1, Math.min(8, Number(updated.currentStageNumber || 1)));
      const masterCfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === effStageNum) || DEFAULT_STAGE_CONFIG[0];
      const masterStageTrimmed = updated.currentStage?.trim();
      const masterPointsElsewhere = Boolean(
        masterStageTrimmed &&
          DEFAULT_STAGE_CONFIG.some((cfg) => cfg.stageName === masterStageTrimmed && cfg.stageNumber !== effStageNum)
      );
      if (!masterStageTrimmed || masterStageTrimmed === 'تم التسليم بنجاح' || masterPointsElsewhere) {
        updated.currentStage = masterCfg.stageName;
      }
    }

    const activeMasterStage = (updated.stages || []).find((st) => st.stageNumber === (updated.currentStageNumber || 1));
    updated.orders = ensureConsolidatedOrders(updated, this.data.settings);
    updated.consolidatedSyncStatus = computeConsolidatedSyncStatus(
      updated.currentStageNumber,
      updated.orders
    );
    updated.stageStartedAt = updated.stageStartedAt || activeMasterStage?.startedAt || updated.createdAt;
    updated.stageEstimatedAt = updated.stageEstimatedAt || activeMasterStage?.estimatedAt || null;
    updated.stageDurationDays = updated.stageDurationDays || activeMasterStage?.durationDays || 1;
    updated.lastSyncedAt = now;

    this.data.shipments[idx] = updated;
    this.syncCustomersFromShipment(updated);
    this.saveData();
    return updated;
  }

  public deleteShipment(id: string): boolean {
    const initialLength = this.data.shipments.length;
    this.data.shipments = this.data.shipments.filter((s) => s.id !== id);
    delete this.data.events[id];
    this.data.notifications = this.data.notifications.filter((n) => n.shipmentId !== id);

    if (!Array.isArray(this.data.deletedShipmentIds)) {
      this.data.deletedShipmentIds = [];
    }
    if (!this.data.deletedShipmentIds.includes(id)) {
      this.data.deletedShipmentIds.push(id);
    }

    this.saveData();
    return this.data.shipments.length < initialLength;
  }

  public getDeletedShipmentIds(): string[] {
    return Array.isArray(this.data.deletedShipmentIds) ? this.data.deletedShipmentIds : [];
  }

  public syncShipments(clientShipments: Shipment[]): Shipment[] {
    if (!Array.isArray(clientShipments)) return this.data.shipments;
    let modified = false;
    const deletedSet = new Set(this.data.deletedShipmentIds || []);

    for (const clientShipment of clientShipments) {
      if (!clientShipment || !clientShipment.id) continue;
      // Do NOT restore shipments that were deleted on server!
      if (deletedSet.has(clientShipment.id)) continue;

      this.syncCustomersFromShipment(clientShipment);
      const existingIdx = this.data.shipments.findIndex((s) => s.id === clientShipment.id);
      if (existingIdx === -1) {
        this.data.shipments.unshift(clientShipment);
        modified = true;
      } else {
        // If client shipment was updated more recently
        const existing = this.data.shipments[existingIdx];
        const clientTime = new Date(clientShipment.updatedAt || 0).getTime();
        const serverTime = new Date(existing.updatedAt || 0).getTime();
        if (clientTime >= serverTime) {
          this.data.shipments[existingIdx] = {
            ...existing,
            ...clientShipment,
            deliveryInvoiceImage: clientShipment.deliveryInvoiceImage || existing.deliveryInvoiceImage,
            proofOfDeliveryImage: clientShipment.proofOfDeliveryImage || existing.proofOfDeliveryImage,
            orderInvoiceUrl: clientShipment.orderInvoiceUrl || existing.orderInvoiceUrl,
            orderInvoicePdf: clientShipment.orderInvoicePdf || existing.orderInvoicePdf,
          };
          modified = true;
        }
      }
    }

    if (modified) {
      this.saveData();
    }
    return this.data.shipments;
  }

  /**
   * Dispatch isolated per-customer notifications with idempotency and failure isolation.
   * One customer notification failure never blocks the remaining customers.
   */
  public async dispatchConsolidatedNotifications(
    shipmentId: string,
    specs: ShipmentNotification[],
    dispatcherFn?: (notif: ShipmentNotification) => void | Promise<void>
  ): Promise<{
    results: ShipmentNotification[];
    sentCount: number;
    failedCount: number;
    skippedCount: number;
  }> {
    const results: ShipmentNotification[] = [];
    let sentCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    if (!Array.isArray(specs) || specs.length === 0) {
      return { results, sentCount, failedCount, skippedCount };
    }

    if (this.data.settings?.notificationsEnabled === false) {
      return { results, sentCount, failedCount, skippedCount: specs.length };
    }

    const targetShip = this.data.shipments.find((s) => s.id === shipmentId);
    if (targetShip?.silentNotifications === true) {
      return { results, sentCount, failedCount, skippedCount: specs.length };
    }

    if (!Array.isArray(this.data.notifications)) {
      this.data.notifications = [];
    }

    for (const rawSpec of specs) {
      if (
        !rawSpec ||
        isForbiddenDelayNotification(rawSpec) ||
        isPrivacyLeakingAlert(rawSpec) ||
        (rawSpec as any)?.type === 'review'
      ) {
        skippedCount++;
        continue;
      }

      const key = rawSpec.notificationKey;
      if (key) {
        const alreadySent = this.data.notifications.find(
          (n) => n.notificationKey === key && n.deliveryStatus !== 'failed'
        );
        if (alreadySent) {
          skippedCount++;
          continue;
        }
      }

      const existingFailedIdx = key
        ? this.data.notifications.findIndex(
            (n) => n.notificationKey === key && n.deliveryStatus === 'failed'
          )
        : -1;

      const attemptTime = new Date().toISOString();
      const baseNotif: ShipmentNotification = {
        ...rawSpec,
        deliveryStatus: 'pending',
        retryCount:
          existingFailedIdx >= 0
            ? (this.data.notifications[existingFailedIdx].retryCount || 0)
            : 0,
      };

      try {
        if (dispatcherFn) {
          await dispatcherFn(baseNotif);
        }
        const sentNotif: ShipmentNotification = {
          ...baseNotif,
          deliveryStatus: 'sent',
          sentAt: attemptTime,
          errorMessage: undefined,
        };
        if (existingFailedIdx >= 0) {
          this.data.notifications[existingFailedIdx] = sentNotif;
        } else {
          this.data.notifications.unshift(sentNotif);
        }
        results.push(sentNotif);
        sentCount++;
      } catch (err: any) {
        const prevRetries =
          existingFailedIdx >= 0
            ? this.data.notifications[existingFailedIdx].retryCount || 0
            : 0;
        const failedNotif: ShipmentNotification = {
          ...baseNotif,
          deliveryStatus: 'failed',
          sentAt: attemptTime,
          errorMessage: err?.message || 'تعذر إرسال الإشعار للعميل',
          retryCount: prevRetries + 1,
        };
        if (existingFailedIdx >= 0) {
          this.data.notifications[existingFailedIdx] = failedNotif;
        } else {
          this.data.notifications.unshift(failedNotif);
        }
        results.push(failedNotif);
        failedCount++;
      }
    }

    this.saveData();
    return { results, sentCount, failedCount, skippedCount };
  }

  /**
   * Centralized Master Shipment stage update:
   * Atomically updates Master Shipment AND ALL linked orders on ONE unified schedule clock,
   * dispatches isolated personalized per-customer notifications, and logs AuditLog.
   */
  public async advanceConsolidatedMasterStage(
    shipmentId: string,
    options: {
      mode?: 'bulk';
      targetStageNumber: number;
      adminName?: string;
      markAsDelivered?: boolean;
      targetStatus?: ShipmentStatus;
      customNotes?: string;
      silent?: boolean;
      force?: boolean;
    },
    dispatcherFn?: (notif: ShipmentNotification) => void | Promise<void>
  ): Promise<{
    success: boolean;
    mode?: 'bulk';
    hasChanged?: boolean;
    shipment?: Shipment;
    affectedOrdersCount?: number;
    untouchedOrdersCount?: number;
    notifications?: ShipmentNotification[];
    sentCount?: number;
    failedCount?: number;
    skippedDuplicates?: number;
    error?: string;
  }> {
    if ((options as any)?.mode === 'individual' || (options as any)?.targetOrderId || (options as any)?.targetCustomerId) {
      return {
        success: false,
        error: 'مسار التحديث الجماعي يرفض وضع التحديث الفردي',
      };
    }

    const idx = this.data.shipments.findIndex((s) => s.id === shipmentId);
    if (idx === -1) {
      return { success: false, error: 'الشحنة غير موجودة' };
    }

    const current = this.data.shipments[idx];
    const adminName = options.adminName || 'مدير النظام';
    const settings = this.getSettings();
    const notificationsDisabled = settings.notificationsEnabled === false || Boolean(current.silentNotifications);

    const priorOrders = ensureConsolidatedOrders(current, settings);
    const exceptionalClearedCount = priorOrders.filter((o) => o.isExceptionalOverride).length;

    const evalRes = syncConsolidatedMasterStage(current, {
      ...options,
      adminName,
      settings,
      notificationsDisabled,
    });

    if (!evalRes.hasChanged) {
      return {
        success: true,
        mode: 'bulk',
        hasChanged: false,
        shipment: evalRes.updatedShipment,
        affectedOrdersCount: 0,
        untouchedOrdersCount: (evalRes.updatedShipment.orders || []).length,
        notifications: [],
        sentCount: 0,
        failedCount: 0,
        skippedDuplicates: 0,
      };
    }

    this.data.shipments[idx] = evalRes.updatedShipment;
    this.syncCustomersFromShipment(evalRes.updatedShipment);

    if (evalRes.events && evalRes.events.length > 0) {
      if (!this.data.events) this.data.events = {};
      if (!this.data.events[shipmentId]) this.data.events[shipmentId] = [];
      for (const evt of evalRes.events) {
        if (!evt.isPrivateAdmin && !isPrivacyLeakingAlert(evt)) {
          this.data.events[shipmentId].unshift(evt);
        }
      }
    }

    const dispatchRes =
      options.silent || notificationsDisabled
        ? { results: [], sentCount: 0, failedCount: 0, skippedCount: 0 }
        : await this.dispatchConsolidatedNotifications(
            shipmentId,
            evalRes.notifications || [],
            dispatcherFn
          );

    const totalUpdatedOrders = (evalRes.updatedShipment.orders || []).length;
    this.addAuditLog(
      'CONSOLIDATED_MASTER_STAGE_UPDATE',
      'shipment',
      shipmentId,
      adminName,
      `تحديث مركزي للشحنة المجمعة (${evalRes.updatedShipment.trackingNumber}) إلى المرحلة #${evalRes.updatedShipment.currentStageNumber} (${evalRes.updatedShipment.currentStage}) — الطلبات المتزامنة: ${totalUpdatedOrders}${
        exceptionalClearedCount > 0 ? ` (توحيد ${exceptionalClearedCount} استثناء فردي سابق)` : ''
      }، إشعارات مرسلة: ${dispatchRes.sentCount}، فاشلة: ${dispatchRes.failedCount}`
    );

    this.saveData();

    return {
      success: true,
      mode: 'bulk',
      hasChanged: true,
      shipment: evalRes.updatedShipment,
      affectedOrdersCount: totalUpdatedOrders,
      untouchedOrdersCount: 0,
      notifications: dispatchRes.results,
      sentCount: dispatchRes.sentCount,
      failedCount: dispatchRes.failedCount,
      skippedDuplicates: dispatchRes.skippedCount,
    };
  }

  /**
   * Mode 2 — Strict Single-Order Exceptional Override inside a consolidated shipment:
   * Updates ONLY 1 specified customer's order without modifying Master Shipment stage/timers
   * or any sibling customer's order/timers. Logs 1 scoped event, sends at most 1 notification.
   */
  public async updateIndividualOrderInShipment(
    shipmentId: string,
    targetIdentifier: string,
    options: {
      mode: 'individual';
      targetOrderId?: string;
      targetCustomerId?: string;
      targetStageNumber: number;
      adminName?: string;
      markAsDelivered?: boolean;
      targetStatus?: ShipmentStatus;
      customNote?: string;
      silent?: boolean;
    },
    dispatcherFn?: (notif: ShipmentNotification) => void | Promise<void>
  ): Promise<{
    success: boolean;
    statusCode?: number;
    mode?: 'individual';
    hasChanged?: boolean;
    shipment?: Shipment;
    updatedOrder?: ShipmentOrder;
    affectedOrdersCount?: number;
    untouchedOrdersCount?: number;
    events?: ShipmentEvent[];
    notifications?: ShipmentNotification[];
    sentCount?: number;
    failedCount?: number;
    skippedDuplicates?: number;
    error?: string;
  }> {
    if (
      options?.mode !== 'individual' ||
      Array.isArray((options as any)?.targetOrderIds) ||
      Array.isArray((options as any)?.targetCustomerIds)
    ) {
      return {
        success: false,
        statusCode: 400,
        error: 'مسار التحديث الفردي يقبل طلب عميل واحد فقط (mode=individual)',
      };
    }

    const idx = this.data.shipments.findIndex((s) => s.id === shipmentId);
    if (idx === -1) {
      return { success: false, statusCode: 404, error: 'الشحنة غير موجودة' };
    }

    const current = this.data.shipments[idx];
    const settings = this.getSettings();
    const existingOrders = ensureConsolidatedOrders(current, settings);
    const trimmedTarget = (targetIdentifier || '').trim();
    const matchedTarget = existingOrders.find(
      (o) =>
        o.orderId === trimmedTarget ||
        o.id === trimmedTarget ||
        o.orderNumber === trimmedTarget ||
        o.customerId === trimmedTarget ||
        (trimmedTarget === 'primary' && o.isPrimary) ||
        (options.targetOrderId &&
          (o.orderId === options.targetOrderId ||
            o.id === options.targetOrderId ||
            o.orderNumber === options.targetOrderId)) ||
        (options.targetCustomerId &&
          (o.customerId === options.targetCustomerId ||
            (options.targetCustomerId === 'primary' && o.isPrimary)))
    );

    if (!matchedTarget) {
      return {
        success: false,
        statusCode: 404,
        error: 'لم يتم العثور على طلب العميل المحدد داخل هذه الشحنة',
      };
    }

    const adminName = (options.adminName || 'مدير النظام').trim();
    const notificationsDisabled =
      settings.notificationsEnabled === false || Boolean(current.silentNotifications);

    const res = updateIndividualOrderStage(current, {
      mode: 'individual',
      targetOrderId: matchedTarget.orderId,
      targetCustomerId: matchedTarget.customerId,
      targetStageNumber: options.targetStageNumber,
      adminName,
      markAsDelivered: options.markAsDelivered,
      targetStatus: options.targetStatus,
      customNote: options.customNote,
      silent: options.silent,
      notificationsDisabled,
      settings,
    });

    if (!res.hasChanged || !res.updatedOrder) {
      return {
        success: false,
        statusCode: 400,
        error: 'تعذر تنفيذ التحديث الفردي لطلب العميل المحدد',
      };
    }

    this.data.shipments[idx] = res.updatedShipment;
    this.syncCustomersFromShipment(res.updatedShipment);

    if (res.events && res.events.length > 0) {
      if (!this.data.events) this.data.events = {};
      if (!this.data.events[shipmentId]) this.data.events[shipmentId] = [];
      for (const evt of res.events) {
        if (!evt.isPrivateAdmin && !isPrivacyLeakingAlert(evt)) {
          this.data.events[shipmentId].unshift(evt);
        }
      }
    }

    const dispatchRes =
      options.silent || notificationsDisabled
        ? { results: [], sentCount: 0, failedCount: 0, skippedCount: 0 }
        : await this.dispatchConsolidatedNotifications(
            shipmentId,
            res.notifications || [],
            dispatcherFn
          );

    const noteSuffix = options.customNote?.trim()
      ? ` — ملاحظة: ${options.customNote.trim()}`
      : '';
    this.addAuditLog(
      'INDIVIDUAL_ORDER_EXCEPTIONAL_UPDATE',
      'shipment',
      shipmentId,
      adminName,
      `تحديث فردي استثنائي للطلب (${res.updatedOrder.orderNumber} / العميل: ${res.updatedOrder.customerName}) إلى المرحلة #${res.updatedOrder.currentStageNumber} (${res.updatedOrder.currentStage}) — المرحلة الرئيسية محفوظة عند #${res.updatedShipment.currentStageNumber}، الطلبات غير المتأثرة: ${res.untouchedOrdersCount}${noteSuffix}`
    );

    this.saveData();

    return {
      success: true,
      statusCode: 200,
      mode: 'individual',
      hasChanged: true,
      shipment: res.updatedShipment,
      updatedOrder: res.updatedOrder,
      affectedOrdersCount: 1,
      untouchedOrdersCount: res.untouchedOrdersCount,
      events: res.events,
      notifications: dispatchRes.results,
      sentCount: dispatchRes.sentCount,
      failedCount: dispatchRes.failedCount,
      skippedDuplicates: dispatchRes.skippedCount,
    };
  }

  /**
   * Retry ONLY failed notifications for a shipment without re-sending already sent notifications.
   */
  public async retryFailedNotifications(
    shipmentId: string,
    adminName: string = 'مدير النظام',
    dispatcherFn?: (notif: ShipmentNotification) => void | Promise<void>
  ): Promise<{
    success: boolean;
    totalRetried: number;
    sentCount: number;
    failedCount: number;
    notifications: ShipmentNotification[];
  }> {
    if (!Array.isArray(this.data.notifications)) {
      return { success: true, totalRetried: 0, sentCount: 0, failedCount: 0, notifications: [] };
    }

    const failedIndices: number[] = [];
    this.data.notifications.forEach((n, index) => {
      if (n.shipmentId === shipmentId && n.deliveryStatus === 'failed') {
        failedIndices.push(index);
      }
    });

    if (failedIndices.length === 0) {
      return { success: true, totalRetried: 0, sentCount: 0, failedCount: 0, notifications: [] };
    }

    let sentCount = 0;
    let failedCount = 0;
    const retriedList: ShipmentNotification[] = [];

    for (const nIdx of failedIndices) {
      const target = this.data.notifications[nIdx];
      const attemptTime = new Date().toISOString();
      try {
        if (dispatcherFn) {
          await dispatcherFn(target);
        }
        const updatedNotif: ShipmentNotification = {
          ...target,
          deliveryStatus: 'sent',
          sentAt: attemptTime,
          errorMessage: undefined,
          retryCount: (target.retryCount || 0) + 1,
        };
        this.data.notifications[nIdx] = updatedNotif;
        retriedList.push(updatedNotif);
        sentCount++;
      } catch (err: any) {
        const updatedNotif: ShipmentNotification = {
          ...target,
          deliveryStatus: 'failed',
          sentAt: attemptTime,
          errorMessage: err?.message || 'استمر فشل إرسال الإشعار',
          retryCount: (target.retryCount || 0) + 1,
        };
        this.data.notifications[nIdx] = updatedNotif;
        retriedList.push(updatedNotif);
        failedCount++;
      }
    }

    this.addAuditLog(
      'RETRY_FAILED_NOTIFICATIONS',
      'shipment',
      shipmentId,
      adminName,
      `إعادة محاولة إرسال الإشعارات الفاشلة (${failedIndices.length}): نجح ${sentCount}، فشل ${failedCount}`
    );

    this.saveData();
    return {
      success: true,
      totalRetried: failedIndices.length,
      sentCount,
      failedCount,
      notifications: retriedList,
    };
  }

  /**
   * Compute live metrics, schedule countdown, child order sync status, and notification summary for a consolidated shipment.
   */
  public getConsolidatedMetrics(
    shipmentId: string,
    nowTimestamp: number = Date.now()
  ): (ConsolidatedShipmentMetrics & { auditLogs: AuditLog[] }) | null {
    const shipment = this.data.shipments.find((s) => s.id === shipmentId);
    if (!shipment) return null;

    const orders = ensureConsolidatedOrders(shipment, this.data.settings);
    const activeStage = (shipment.stages || []).find(
      (st) => st.stageNumber === shipment.currentStageNumber
    );
    const stageStartedAt = shipment.stageStartedAt || activeStage?.startedAt || shipment.createdAt || null;
    const stageEstimatedAt = shipment.stageEstimatedAt || activeStage?.estimatedAt || null;
    const stageDurationDays = shipment.stageDurationDays || activeStage?.durationDays || 1;

    const estMs = stageEstimatedAt ? new Date(stageEstimatedAt).getTime() : NaN;
    const remainingTimeMs =
      shipment.status === 'completed'
        ? 0
        : !isNaN(estMs)
        ? Math.max(0, estMs - nowTimestamp)
        : Math.max(0, stageDurationDays * 86400000);
    const isOverdue =
      shipment.status !== 'completed' && !isNaN(estMs) && nowTimestamp > estMs;

    const outOfSyncOrderIds = orders
      .filter(
        (ord) =>
          ord.currentStageNumber !== shipment.currentStageNumber ||
          Boolean(ord.isExceptionalOverride)
      )
      .map((ord) => ord.orderId);
    const syncStatus: 'synced' | 'partial' | 'out_of_sync' =
      outOfSyncOrderIds.length === 0
        ? 'synced'
        : outOfSyncOrderIds.length < orders.length
        ? 'partial'
        : 'out_of_sync';

    const shipNotifs = (this.data.notifications || []).filter((n) => n.shipmentId === shipmentId);
    const notificationsSummary = {
      total: shipNotifs.length,
      sent: shipNotifs.filter((n) => !n.deliveryStatus || n.deliveryStatus === 'sent').length,
      failed: shipNotifs.filter((n) => n.deliveryStatus === 'failed').length,
      pending: shipNotifs.filter((n) => n.deliveryStatus === 'pending').length,
    };

    const uniqueCustomerKeys = new Set(
      orders.map((o) => cleanPhoneNumber(o.customerPhone) || o.customerId)
    );

    const auditLogs = (this.data.auditLogs || []).filter((l) => l.targetId === shipmentId);

    return {
      shipmentId: shipment.id,
      masterTrackingNumber: shipment.trackingNumber,
      customersCount: uniqueCustomerKeys.size,
      ordersCount: orders.length,
      currentStageNumber: shipment.currentStageNumber,
      currentStage: shipment.currentStage,
      stageStartedAt,
      stageEstimatedAt,
      stageDurationDays,
      remainingTimeMs,
      isOverdue,
      syncStatus,
      outOfSyncOrderIds,
      notificationsSummary,
      orders,
      auditLogs,
    };
  }

  /**
   * Secure Multi-Customer Tracking Search with Ownership Verification & Strict Data Sanitization:
   * - Verifies trackingNumber + phone (+ optional requestedOrderId / requestedCustomerId)
   * - Rejects cross-customer orderId / customerId tampering with HTTP 403
   * - Strips all sibling customers (additionalCustomers, co-customer orders) and internal notes
   * - Scopes notifications strictly to the authenticated customer & order
   */
  public searchShipment(
    trackingNumber?: string,
    phone?: string,
    requestedOrderId?: string,
    requestedCustomerId?: string
  ): {
    success: boolean;
    statusCode?: number;
    shipment?: Shipment;
    shipments?: Shipment[];
    matchedCustomer?: ShipmentCustomer;
    matchedOrder?: ShipmentOrder;
    deliveryInvoice?: DeliveryInvoice;
    events?: ShipmentEvent[];
    notifications?: ShipmentNotification[];
    error?: string;
  } {
    this.autoEvaluateAllShipments();
    const cleanTracking = trackingNumber ? cleanTrackingNumber(trackingNumber) : '';
    const cleanPhone = phone ? cleanPhoneNumber(phone) : '';
    const isPhoneRequired = this.data.settings?.requirePhoneVerification !== false;

    if (!cleanTracking) {
      return {
        success: false,
        statusCode: 400,
        error: 'يرجى إدخال رقم الشحنة للبحث.',
      };
    }

    if (!cleanPhone && isPhoneRequired) {
      return {
        success: false,
        statusCode: 400,
        error: 'يرجى إدخال رقم الهاتف المسجل مع رقم الشحنة (إلزامي للتحقق من بيانات طردك).',
      };
    }

    const all = this.data.shipments;

    // Find all shipments matching the tracking number (or customer's own order number verified with phone)
    let trackingMatches = all.filter((s) => isTrackingMatching(s.trackingNumber, trackingNumber!));
    if (trackingMatches.length === 0 && cleanPhone) {
      trackingMatches = all.filter((s) => {
        if (
          isPhoneMatching(s.phone, phone!) &&
          (isTrackingMatching(s.customerOrderNumber || '', trackingNumber!) ||
            isTrackingMatching(s.orderNumber || '', trackingNumber!))
        ) {
          return true;
        }
        if (Array.isArray(s.additionalCustomers)) {
          return s.additionalCustomers.some(
            (ac) =>
              isPhoneMatching(ac.phone, phone!) &&
              isTrackingMatching(ac.customerOrderNumber || '', trackingNumber!)
          );
        }
        return false;
      });
    }
    if (trackingMatches.length === 0) {
      return {
        success: false,
        statusCode: 404,
        error: 'لم نتمكن من العثور على الشحنة برقم التتبع المدخل. يرجى التأكد من صحة رقم الشحنة.',
      };
    }

    let matchedShipment: Shipment | undefined;
    let matchedCustomerInfo: ShipmentCustomer | undefined;

    // Match by phone
    if (cleanPhone) {
      for (const s of trackingMatches) {
        // Check primary customer (respecting isolated primaryOrderOverride if present)
        if (isPhoneMatching(s.phone, phone!)) {
          matchedShipment = s;
          const pOverride = s.primaryOrderOverride?.isExceptionalOverride ? s.primaryOrderOverride : undefined;
          const pStatus: ShipmentStatus = pOverride?.status || s.status;
          const pIsDelivered = Boolean(pOverride ? pOverride.isDelivered || pOverride.status === 'completed' : s.status === 'completed');
          const pStageNum = pIsDelivered ? 8 : Math.max(1, Math.min(8, Number(pOverride?.currentStageNumber || s.currentStageNumber || 1)));
          const pCfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === pStageNum);
          matchedCustomerInfo = {
            id: s.customerId || 'primary',
            orderId: pOverride?.orderId || s.orderId || `ord-${s.id}-primary`,
            name: s.customerName,
            phone: s.phone,
            customerOrderNumber: s.customerOrderNumber || s.orderNumber,
            shipmentSource: s.shipmentSource || s.orderWebsite,
            orderWebsite: s.orderWebsite || s.shipmentSource,
            orderLocation: s.orderLocation || s.destination,
            deliveryAddress: s.orderLocation || s.destination,
            orderDate: s.orderDate,
            totalAmount: s.totalAmount ?? s.originalOrderPrice,
            paidAmount: s.paidAmount,
            remainingAmount: s.remainingAmount,
            itemsCount: s.piecesCount,
            currentStageNumber: pStageNum,
            currentStage: pIsDelivered ? 'تم التسليم بنجاح' : (pOverride?.currentStage || pCfg?.stageName || s.currentStage),
            status: pIsDelivered ? 'completed' : pStatus,
            isDelivered: pIsDelivered,
            deliveryDate: pIsDelivered ? (pOverride?.deliveryDate || s.deliveryDate || s.deliveredAt) : undefined,
            stages: pOverride?.stages && pOverride.stages.length > 0 ? pOverride.stages : s.stages,
            ...(pOverride
              ? {
                  isExceptionalOverride: true,
                  exceptionalOverrideAt: pOverride.exceptionalOverrideAt,
                  exceptionalOverrideBy: pOverride.exceptionalOverrideBy,
                  exceptionalNote: pOverride.exceptionalNote,
                  differsFromMasterStage: pOverride.differsFromMasterStage,
                }
              : {}),
          };
          break;
        }

        // Check additional customers in consolidated shipment
        if (s.additionalCustomers && s.additionalCustomers.length > 0) {
          const found = s.additionalCustomers.find((c) => isPhoneMatching(c.phone, phone!));
          if (found) {
            matchedShipment = s;
            const rawStageNum = found.currentStageNumber || s.currentStageNumber || 1;
            const rawCustStatus = found.status;
            const isCustDelivered = Boolean(
              found.isDelivered ||
                rawCustStatus === 'completed' ||
                (rawStageNum >= 8 &&
                  rawCustStatus !== 'paused' &&
                  rawCustStatus !== 'delayed' &&
                  rawCustStatus !== 'current')
            );
            const custStageNum = isCustDelivered ? 8 : Math.max(1, Math.min(8, Number(rawStageNum)));
            const stageCfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === custStageNum);
            const custStatus: ShipmentStatus = isCustDelivered
              ? 'completed'
              : rawCustStatus && rawCustStatus !== 'completed'
              ? rawCustStatus
              : s.status === 'completed'
              ? 'current'
              : s.status || 'current';
            const trimmedStage = found.currentStage?.trim();
            const pointsElsewhere = Boolean(
              trimmedStage &&
                DEFAULT_STAGE_CONFIG.some(
                  (cfg) => cfg.stageName === trimmedStage && cfg.stageNumber !== custStageNum
                )
            );
            matchedCustomerInfo = {
              ...found,
              orderId: found.orderId || `ord-${s.id}-${found.id}`,
              currentStageNumber: custStageNum,
              currentStage: isCustDelivered
                ? 'تم التسليم بنجاح'
                : !pointsElsewhere && trimmedStage && trimmedStage !== 'تم التسليم بنجاح'
                ? trimmedStage
                : stageCfg?.stageName || s.currentStage,
              status: custStatus,
              isDelivered: isCustDelivered,
            };
            break;
          }
        }
      }
    }

    // If phone verification is explicitly disabled and no phone was provided, allow fallback
    if (!matchedShipment && !isPhoneRequired && !cleanPhone) {
      matchedShipment = trackingMatches[0];
      matchedCustomerInfo = {
        id: matchedShipment.customerId || 'primary',
        orderId: matchedShipment.orderId || `ord-${matchedShipment.id}-primary`,
        name: matchedShipment.customerName,
        phone: matchedShipment.phone,
        customerOrderNumber: matchedShipment.customerOrderNumber || matchedShipment.orderNumber,
        orderLocation: matchedShipment.orderLocation || matchedShipment.destination,
        shipmentSource: matchedShipment.shipmentSource || matchedShipment.orderWebsite,
        itemsCount: matchedShipment.piecesCount,
        currentStageNumber: matchedShipment.currentStageNumber,
        currentStage: matchedShipment.status === 'completed' ? 'تم التسليم بنجاح' : matchedShipment.currentStage,
        status: matchedShipment.status,
        isDelivered: matchedShipment.status === 'completed',
        deliveryDate: matchedShipment.deliveryDate || matchedShipment.deliveredAt,
        stages: matchedShipment.stages,
      };
    }

    if (!matchedShipment || !matchedCustomerInfo) {
      return {
        success: false,
        statusCode: 403,
        error: 'رقم الهاتف المدخل غير مطابق لرقم الهاتف المسجل في هذه الشحنة. يرجى التأكد من كتابة الرقم المسجل بدقة أو التواصل مع المتجر.',
      };
    }

    const shipmentOrders = ensureConsolidatedOrders(matchedShipment, this.data.settings);
    const matchedOrder =
      shipmentOrders.find(
        (o) =>
          o.customerId === matchedCustomerInfo!.id ||
          isPhoneMatching(o.customerPhone, matchedCustomerInfo!.phone)
      ) || shipmentOrders[0];

    // Strict ownership verification: reject attempts to tamper with another customer's orderId or customerId
    if (
      requestedOrderId &&
      matchedOrder &&
      requestedOrderId !== matchedOrder.orderId &&
      requestedOrderId !== matchedOrder.id &&
      requestedOrderId !== matchedOrder.orderNumber
    ) {
      return {
        success: false,
        statusCode: 403,
        error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
      };
    }

    if (
      requestedCustomerId &&
      requestedCustomerId !== matchedCustomerInfo.id &&
      requestedCustomerId !== matchedOrder?.customerId
    ) {
      return {
        success: false,
        statusCode: 403,
        error: 'غير مصرح لك بالوصول إلى بيانات عميل آخر.',
      };
    }

    const sanitizedShipment = sanitizeShipmentForCustomer(
      matchedShipment,
      matchedCustomerInfo,
      matchedOrder
    );

    const events = this.getEvents(matchedShipment.id).filter((e) => {
      if (e.orderId && matchedOrder?.orderId && e.orderId !== matchedOrder.orderId) return false;
      if (e.targetCustomerId && e.targetCustomerId !== matchedCustomerInfo!.id) return false;
      if (e.targetCustomerPhone && !isPhoneMatching(e.targetCustomerPhone, matchedCustomerInfo!.phone)) return false;
      return true;
    });

    const notifs = filterNotificationsForCustomer(this.getNotifications(matchedShipment.id), {
      shipmentId: matchedShipment.id,
      customerId: matchedCustomerInfo.id,
      orderId: matchedOrder?.orderId,
      phone: matchedCustomerInfo.phone,
    });

    // Look up delivery invoice strictly scoped to this customer
    const invoice = this.data.invoices.find(
      (inv) =>
        (inv.shipmentId === matchedShipment!.id || inv.trackingNumber === matchedShipment!.trackingNumber) &&
        (isPhoneMatching(inv.customerPhone, matchedCustomerInfo!.phone) ||
          isPhoneMatching(inv.recipientPhone, matchedCustomerInfo!.phone))
    );

    return {
      success: true,
      statusCode: 200,
      shipment: sanitizedShipment,
      matchedCustomer: { ...matchedCustomerInfo, notes: undefined, packageDetails: undefined },
      matchedOrder: sanitizedShipment.orders?.[0],
      deliveryInvoice: invoice,
      events,
      notifications: notifs,
    };
  }

  /**
   * Direct Order-ID Ownership Access Check (used by GET /api/orders/:orderId)
   */
  public getScopedOrderAccess(params: {
    orderId: string;
    phone?: string;
    trackingNumber?: string;
    customerId?: string;
  }): {
    success: boolean;
    statusCode: number;
    shipment?: Shipment;
    order?: ShipmentOrder;
    matchedCustomer?: ShipmentCustomer;
    notifications?: ShipmentNotification[];
    error?: string;
  } {
    this.autoEvaluateAllShipments();
    const { orderId, phone, trackingNumber, customerId } = params;
    if (!orderId) {
      return { success: false, statusCode: 400, error: 'معرف الطلب مطلوب.' };
    }

    for (const s of this.data.shipments) {
      const orders = ensureConsolidatedOrders(s, this.data.settings);
      const ord = orders.find(
        (o) => o.orderId === orderId || o.id === orderId || o.orderNumber === orderId
      );
      if (ord) {
        const phoneOk = Boolean(phone && isPhoneMatching(ord.customerPhone, phone));
        const trackOk = !trackingNumber || isTrackingMatching(s.trackingNumber, trackingNumber);
        const custOk = !customerId || customerId === ord.customerId;

        if (!phoneOk || !trackOk || !custOk) {
          return {
            success: false,
            statusCode: 403,
            error: 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
          };
        }

        const matchedCust: ShipmentCustomer | undefined = ord.isPrimary
          ? {
              id: s.customerId || 'primary',
              orderId: ord.orderId,
              name: s.customerName,
              phone: s.phone,
              customerOrderNumber: ord.orderNumber,
              currentStageNumber: ord.currentStageNumber,
              currentStage: ord.currentStage,
              status: ord.status,
              isDelivered: ord.isDelivered,
              stages: ord.stages,
            }
          : s.additionalCustomers?.find(
              (c) => c.id === ord.customerId || isPhoneMatching(c.phone, ord.customerPhone)
            );

        const sanitizedShipment = sanitizeShipmentForCustomer(s, matchedCust, ord);
        const notifs = filterNotificationsForCustomer(this.getNotifications(s.id), {
          shipmentId: s.id,
          customerId: ord.customerId,
          orderId: ord.orderId,
          phone: ord.customerPhone,
        });

        return {
          success: true,
          statusCode: 200,
          shipment: sanitizedShipment,
          order: sanitizedShipment.orders?.[0],
          matchedCustomer: matchedCust ? { ...matchedCust, notes: undefined, packageDetails: undefined } : undefined,
          notifications: notifs,
        };
      }
    }

    return {
      success: false,
      statusCode: 403,
      error: 'غير مصرح لك بالوصول إلى هذا الطلب أو أنه غير مرتبط برقم هاتفك.',
    };
  }

  /**
   * Returns all shipments matching a customer's phone, strictly sanitized so no co-customer PII is included.
   */
  public getCustomerScopedShipmentsByPhone(
    phone: string,
    requestedOrderId?: string
  ): {
    success: boolean;
    statusCode: number;
    phone: string;
    shipments: Shipment[];
    stats: {
      total: number;
      current: number;
      delayed: number;
      completed: number;
      pending: number;
    };
    error?: string;
  } {
    this.autoEvaluateAllShipments();
    const cleanPh = cleanPhoneNumber(phone);
    if (!cleanPh || cleanPh.length < 5) {
      return {
        success: false,
        statusCode: 400,
        phone,
        shipments: [],
        stats: { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 },
        error: 'يرجى إدخال رقم هاتف صحيح للتحقق من شحناتك.',
      };
    }

    if (requestedOrderId) {
      const check = this.getScopedOrderAccess({ orderId: requestedOrderId, phone });
      if (!check.success) {
        return {
          success: false,
          statusCode: 403,
          phone: cleanPh,
          shipments: [],
          stats: { total: 0, current: 0, delayed: 0, completed: 0, pending: 0 },
          error: check.error || 'غير مصرح لك بالوصول إلى بيانات طلب عميل آخر.',
        };
      }
      const list = check.shipment ? [check.shipment] : [];
      return {
        success: true,
        statusCode: 200,
        phone: cleanPh,
        shipments: list,
        stats: {
          total: list.length,
          current: list.filter((s) => s.status === 'current').length,
          delayed: list.filter((s) => s.status === 'delayed').length,
          completed: list.filter((s) => s.status === 'completed').length,
          pending: list.filter((s) => s.status === 'pending').length,
        },
      };
    }

    const sanitizedList: Shipment[] = [];
    for (const s of this.data.shipments) {
      const orders = ensureConsolidatedOrders(s, this.data.settings);
      const isPrimaryMatch = isPhoneMatching(s.phone, phone);
      const subMatch = s.additionalCustomers?.find((c) => isPhoneMatching(c.phone, phone));
      if (!isPrimaryMatch && !subMatch) continue;

      const matchedOrd = orders.find(
        (o) =>
          (isPrimaryMatch && o.isPrimary) ||
          (subMatch && (o.customerId === subMatch.id || isPhoneMatching(o.customerPhone, subMatch.phone))) ||
          isPhoneMatching(o.customerPhone, phone)
      );

      sanitizedList.push(sanitizeShipmentForCustomer(s, subMatch || null, matchedOrd || null));
    }

    return {
      success: true,
      statusCode: 200,
      phone: cleanPh,
      shipments: sanitizedList,
      stats: {
        total: sanitizedList.length,
        current: sanitizedList.filter((s) => s.status === 'current').length,
        delayed: sanitizedList.filter((s) => s.status === 'delayed').length,
        completed: sanitizedList.filter((s) => s.status === 'completed').length,
        pending: sanitizedList.filter((s) => s.status === 'pending').length,
      },
    };
  }

  // ==========================================
  // Customers Management
  // ==========================================
  public getCustomers(search?: string): Customer[] {
    const customerMap = new Map<string, Customer>();

    // 1. Registered and explicitly saved customers
    for (const c of this.data.customers || []) {
      const clean = cleanPhoneNumber(c.phone);
      const key = clean || c.id;
      if (key) {
        customerMap.set(key, { ...c });
      }
    }

    // 2. Aggregate customers from shipments (primary & consolidated)
    for (const s of this.data.shipments || []) {
      if (s.phone && s.customerName) {
        const clean = cleanPhoneNumber(s.phone);
        if (clean) {
          const existing = customerMap.get(clean);
          if (!existing) {
            customerMap.set(clean, {
              id: s.customerId || `cust-${clean.slice(-6)}`,
              name: s.customerName,
              phone: s.phone,
              address: s.destination || '',
              createdAt: s.createdAt || new Date().toISOString(),
              lastShipment: s.trackingNumber,
              totalShipments: 1,
              totalAmount: s.totalAmount || 0,
              totalPaid: s.paidAmount || 0,
              totalRemaining: s.remainingAmount || 0,
            });
          } else {
            existing.totalShipments = (existing.totalShipments || 0) + 1;
            if (!existing.lastShipment) existing.lastShipment = s.trackingNumber;
            if (!existing.address && s.destination) existing.address = s.destination;
            if (s.totalAmount) existing.totalAmount = (existing.totalAmount || 0) + s.totalAmount;
            if (s.paidAmount) existing.totalPaid = (existing.totalPaid || 0) + s.paidAmount;
            if (s.remainingAmount) existing.totalRemaining = (existing.totalRemaining || 0) + s.remainingAmount;
          }
        }
      }

      if (s.additionalCustomers && Array.isArray(s.additionalCustomers)) {
        for (const ac of s.additionalCustomers) {
          if (ac.phone && ac.name) {
            const clean = cleanPhoneNumber(ac.phone);
            if (clean) {
              const existing = customerMap.get(clean);
              if (!existing) {
                customerMap.set(clean, {
                  id: ac.id || `cust-${clean.slice(-6)}`,
                  name: ac.name,
                  phone: ac.phone,
                  address: s.destination || '',
                  createdAt: s.createdAt || new Date().toISOString(),
                  lastShipment: s.trackingNumber,
                  totalShipments: 1,
                  totalAmount: 0,
                  totalPaid: 0,
                  totalRemaining: 0,
                });
              } else {
                existing.totalShipments = (existing.totalShipments || 0) + 1;
                if (!existing.lastShipment) existing.lastShipment = s.trackingNumber;
              }
            }
          }
        }
      }
    }

    let list = Array.from(customerMap.values());

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      const cleanQ = cleanPhoneNumber(q);
      const cleanTrackQ = cleanTrackingNumber(q);

      list = list.filter((c) => {
        if (c.name && c.name.toLowerCase().includes(q)) return true;
        if (cleanQ && (cleanPhoneNumber(c.phone).includes(cleanQ) || isPhoneMatching(c.phone, cleanQ))) return true;
        if (cleanTrackQ && c.lastShipment && cleanTrackingNumber(c.lastShipment).includes(cleanTrackQ)) return true;
        // Search in shipments linked to this customer
        const hasMatchingShipment = this.data.shipments.some(
          (s) =>
            (s.customerId === c.id || isPhoneMatching(s.phone, c.phone)) &&
            (cleanTrackingNumber(s.trackingNumber).includes(cleanTrackQ) ||
              (s.orderNumber && s.orderNumber.toLowerCase().includes(q)))
        );
        if (hasMatchingShipment) return true;
        return false;
      });
    }
    return list;
  }

  public getCustomerById(id: string): Customer | undefined {
    return this.getCustomers().find((c) => c.id === id);
  }

  public getCustomerByPhone(phone: string): Customer | undefined {
    return this.getCustomers().find((c) => isPhoneMatching(c.phone, phone));
  }

  public findOrCreateCustomer(name: string, phone: string, address?: string): Customer {
    const clean = cleanPhoneNumber(phone);
    let customer = this.data.customers.find((c) => isPhoneMatching(c.phone, clean) || cleanPhoneNumber(c.phone) === clean);

    if (!customer) {
      customer = {
        id: `cust-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
        name: name.trim() || 'عميل Darp',
        phone: phone.trim(),
        address: address?.trim() || '',
        createdAt: new Date().toISOString(),
        lastShipment: '',
        totalShipments: 0,
        totalAmount: 0,
        totalPaid: 0,
        totalRemaining: 0,
      };
      this.data.customers.unshift(customer);
      this.saveData();
    } else {
      let changed = false;
      if (name && (!customer.name || customer.name === 'عميل TOP STORE' || customer.name === 'عميل Darp')) {
        customer.name = name.trim();
        changed = true;
      }
      if (address && !customer.address) {
        customer.address = address.trim();
        changed = true;
      }
      if (changed) this.saveData();
    }

    return customer;
  }

  public saveCustomer(customer: Customer, skipSave: boolean = false): Customer {
    const clean = cleanPhoneNumber(customer.phone);
    const idx = this.data.customers.findIndex(
      (c) => c.id === customer.id || (clean && cleanPhoneNumber(c.phone) === clean) || isPhoneMatching(c.phone, customer.phone)
    );
    if (idx >= 0) {
      this.data.customers[idx] = { ...this.data.customers[idx], ...customer };
    } else {
      this.data.customers.unshift(customer);
    }
    if (!skipSave) {
      this.saveData();
    }
    return customer;
  }

  public deleteCustomer(idOrPhone: string): boolean {
    const prevLen = this.data.customers.length;
    const cleanTarget = cleanPhoneNumber(idOrPhone);
    this.data.customers = this.data.customers.filter(
      (c) => c.id !== idOrPhone && c.phone !== idOrPhone && (!cleanTarget || cleanPhoneNumber(c.phone) !== cleanTarget)
    );
    if (this.data.customers.length !== prevLen) {
      this.saveData();
      return true;
    }
    return false;
  }

  // ==========================================
  // Delivery Invoices Management
  // ==========================================
  public getInvoices(filters?: {
    customerId?: string;
    shipmentId?: string;
    trackingNumber?: string;
    agentId?: string;
    paymentStatus?: string;
    paymentMethod?: string;
    search?: string;
  }): DeliveryInvoice[] {
    let list = this.data.invoices || [];

    if (filters) {
      if (filters.customerId) {
        list = list.filter((i) => i.customerId === filters.customerId);
      }
      if (filters.shipmentId) {
        list = list.filter((i) => i.shipmentId === filters.shipmentId);
      }
      if (filters.trackingNumber) {
        list = list.filter((i) => isTrackingMatching(i.trackingNumber, filters.trackingNumber!));
      }
      if (filters.agentId) {
        list = list.filter((i) => i.agentId === filters.agentId);
      }
      if (filters.paymentStatus) {
        list = list.filter((i) => i.paymentStatus === filters.paymentStatus);
      }
      if (filters.paymentMethod) {
        list = list.filter((i) => i.paymentMethod === filters.paymentMethod);
      }
      if (filters.search && filters.search.trim()) {
        const q = filters.search.trim().toLowerCase();
        const cleanQ = cleanPhoneNumber(q);
        const cleanTrackQ = cleanTrackingNumber(q);
        list = list.filter(
          (i) =>
            i.invoiceNumber.toLowerCase().includes(q) ||
            (cleanTrackQ && cleanTrackingNumber(i.trackingNumber).includes(cleanTrackQ)) ||
            (i.orderId && i.orderId.toLowerCase().includes(q)) ||
            i.customerName.toLowerCase().includes(q) ||
            (cleanQ && cleanPhoneNumber(i.customerPhone).includes(cleanQ)) ||
            i.agentName.toLowerCase().includes(q)
        );
      }
    }

    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getInvoiceById(id: string): DeliveryInvoice | undefined {
    return this.data.invoices.find((i) => i.id === id || i.deliveryInvoiceId === id || i.invoiceNumber === id);
  }

  public getInvoiceByShipmentId(shipmentId: string, phone?: string): DeliveryInvoice | undefined {
    if (phone) {
      return this.data.invoices.find(
        (i) =>
          (i.shipmentId === shipmentId || isTrackingMatching(i.trackingNumber, shipmentId)) &&
          (isPhoneMatching(i.customerPhone, phone) || isPhoneMatching(i.recipientPhone, phone))
      );
    }
    return this.data.invoices.find((i) => i.shipmentId === shipmentId || isTrackingMatching(i.trackingNumber, shipmentId));
  }

  public getInvoicesByCustomerId(customerId: string): DeliveryInvoice[] {
    const customer = this.getCustomerById(customerId);
    return this.data.invoices.filter((i) => {
      if (i.customerId === customerId) return true;
      if (customer && isPhoneMatching(i.customerPhone, customer.phone)) return true;
      return false;
    });
  }

  public createDeliveryInvoice(
    invoiceData: Partial<DeliveryInvoice> & { isCorrection?: boolean; targetCustomerId?: string },
    user?: { id: string; name: string }
  ): { success: boolean; invoice?: DeliveryInvoice; shipment?: Shipment; error?: string } {
    if (!invoiceData.shipmentId && !invoiceData.trackingNumber) {
      return { success: false, error: 'معرف الشحنة أو رقم التتبع مطلوب لإنشاء الفاتورة' };
    }

    const shipment = this.data.shipments.find(
      (s) => s.id === invoiceData.shipmentId || isTrackingMatching(s.trackingNumber, invoiceData.trackingNumber || '')
    );

    if (!shipment) {
      return { success: false, error: 'تعذر العثور على الشحنة المحددة' };
    }

    const customerPhone = invoiceData.customerPhone || shipment.phone;
    const customerName = invoiceData.customerName || shipment.customerName;
    const customerAddress = invoiceData.customerAddress || shipment.destination;

    // Check duplicate invoice prevention (unless administrative correction)
    const existingIdx = this.data.invoices.findIndex(
      (inv) =>
        inv.shipmentId === shipment.id &&
        isPhoneMatching(inv.customerPhone, customerPhone)
    );

    if (existingIdx >= 0 && !invoiceData.isCorrection) {
      return {
        success: false,
        error: 'توجد فاتورة تسليم مسجلة مسبقاً لهذه الشحنة والعميل. لتعديلها يرجى استخدام التصحيح الإداري.',
        invoice: this.data.invoices[existingIdx],
      };
    }

    // Link or create Customer
    const customer = this.findOrCreateCustomer(customerName, customerPhone, customerAddress);

    // Calculate amounts safely
    const totalAmount = Number(invoiceData.totalAmount ?? (shipment.totalAmount || 0));
    const paidAmount = Number(invoiceData.paidAmount ?? (shipment.paidAmount || 0));
    const remainingAmount = Math.max(0, totalAmount - paidAmount);
    const deliveryFee = Number(invoiceData.deliveryFee ?? 1500);

    const paymentStatus: 'paid' | 'partial' | 'unpaid' =
      remainingAmount === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';

    const nowIso = new Date().toISOString();
    const invoiceId =
      invoiceData.id ||
      invoiceData.deliveryInvoiceId ||
      `inv-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;

    // Generate readable official invoice number: e.g. INV-2026-0904-00125
    const year = new Date().getFullYear();
    const invoiceNumber =
      invoiceData.invoiceNumber ||
      `INV-${year}-${cleanTrackingNumber(shipment.trackingNumber).slice(-5) || String(Date.now()).slice(-5)}`;

    const deliveryInvoice: DeliveryInvoice = {
      id: invoiceId,
      deliveryInvoiceId: invoiceId,
      customerId: customer.id,
      orderId: invoiceData.orderId || shipment.orderNumber || `ORD-${cleanTrackingNumber(shipment.trackingNumber).slice(-5)}`,
      shipmentId: shipment.id,
      trackingNumber: shipment.trackingNumber,
      invoiceNumber,

      customerName,
      customerPhone,
      customerAddress,

      agentId: invoiceData.agentId || 'agent-01',
      agentName: invoiceData.agentName || 'أسامة السعيدي (مندوب)',
      agentPhone: invoiceData.agentPhone || '775210943',
      agentSignature: invoiceData.agentSignature || undefined,

      recipientName: invoiceData.recipientName || customerName,
      recipientPhone: invoiceData.recipientPhone || customerPhone,
      recipientSignature: invoiceData.recipientSignature || undefined,

      orderDate: invoiceData.orderDate || shipment.createdAt?.split('T')[0] || nowIso.split('T')[0],
      orderLocation: invoiceData.orderLocation || shipment.destination || 'صنعاء، اليمن',
      itemsCount: Number(invoiceData.itemsCount ?? (shipment.piecesCount || 1)),

      totalAmount,
      paidAmount,
      remainingAmount,
      deliveryFee,
      paymentMethod: invoiceData.paymentMethod || 'cash',
      paymentReference: invoiceData.paymentReference || undefined,
      paymentStatus,

      deliveryDate: invoiceData.deliveryDate || nowIso,
      deliveryStatus: invoiceData.deliveryStatus || 'delivered',
      proofUrl: invoiceData.proofUrl || undefined,
      proofUploadedAt: invoiceData.proofUrl ? nowIso : undefined,

      notes: invoiceData.notes || '',
      createdAt: nowIso,
      createdBy: user?.name || invoiceData.agentName || 'مدير نظام Darp',
      updatedAt: nowIso,
    };

    if (existingIdx >= 0) {
      this.data.invoices[existingIdx] = {
        ...this.data.invoices[existingIdx],
        ...deliveryInvoice,
        updatedAt: nowIso,
      };
    } else {
      this.data.invoices.unshift(deliveryInvoice);
    }

    // Update customer stats
    customer.lastShipment = shipment.trackingNumber;
    customer.totalShipments = (customer.totalShipments || 0) + 1;
    customer.totalAmount = (customer.totalAmount || 0) + totalAmount;
    customer.totalPaid = (customer.totalPaid || 0) + paidAmount;
    customer.totalRemaining = (customer.totalRemaining || 0) + remainingAmount;
    this.saveCustomer(customer);

    // Update Shipment: scope delivery accurately for consolidated sub-customer vs primary/whole shipment
    const isDelivered = deliveryInvoice.deliveryStatus === 'delivered';
    if (isDelivered) {
      const subs = shipment.additionalCustomers || [];
      const isPrimaryExplicit =
        invoiceData.targetCustomerId === 'primary' ||
        (Boolean(shipment.customerId) && invoiceData.targetCustomerId === shipment.customerId);
      const targetSub = !isPrimaryExplicit
        ? invoiceData.targetCustomerId
          ? subs.find((c) => c.id === invoiceData.targetCustomerId)
          : !isPhoneMatching(shipment.phone, customerPhone)
          ? subs.find(
              (c) =>
                isPhoneMatching(c.phone, customerPhone) ||
                isPhoneMatching(c.phone, deliveryInvoice.recipientPhone)
            )
          : undefined
        : undefined;
      const isSubCustomerOnly = Boolean(targetSub && subs.length > 0);

      if (isSubCustomerOnly && targetSub) {
        const updatedSubs = subs.map((c) => {
          if (c.id !== targetSub.id) return c;
          return {
            ...c,
            isDelivered: true,
            status: 'completed' as ShipmentStatus,
            currentStageNumber: 8,
            currentStage: 'تم التسليم بنجاح',
            deliveryInvoiceId: deliveryInvoice.id,
            deliveryDate: deliveryInvoice.deliveryDate,
            isStageCustomized: true,
            excludeFromAutoSync: true,
            excludeReason: 'تم التسليم وإصدار فاتورة التسليم',
            stages: buildCustomerStagesFromStageNumber(
              shipment.stages,
              8,
              'completed',
              c.stages,
              deliveryInvoice.deliveryDate,
              shipment.origin,
              c.orderLocation || c.deliveryAddress || shipment.destination,
              true
            ),
            updatedAt: nowIso,
          };
        });

        this.updateShipment(shipment.id, { additionalCustomers: updatedSubs });
      } else {
        const deliveredLocation =
          shipment.orderLocation || shipment.destination || shipment.currentLocation;
        const rebuiltStages = buildCustomerStagesFromStageNumber(
          shipment.stages,
          8,
          'completed',
          shipment.stages,
          deliveryInvoice.deliveryDate,
          shipment.origin,
          deliveredLocation,
          true
        );
        const updatedSubs =
          subs.length > 0
            ? subs.map((ac) => {
                if (shouldSmartExcludeCustomer(ac).exclude) {
                  return ac;
                }
                return {
                  ...ac,
                  isDelivered: true,
                  status: 'completed' as ShipmentStatus,
                  currentStageNumber: 8,
                  currentStage: 'تم التسليم بنجاح',
                  deliveryInvoiceId: ac.deliveryInvoiceId || deliveryInvoice.id,
                  deliveryDate: ac.deliveryDate || deliveryInvoice.deliveryDate,
                  stages: buildCustomerStagesFromStageNumber(
                    rebuiltStages,
                    8,
                    'completed',
                    ac.stages,
                    deliveryInvoice.deliveryDate,
                    shipment.origin,
                    ac.orderLocation || ac.deliveryAddress || shipment.destination,
                    true
                  ),
                  updatedAt: nowIso,
                };
              })
            : undefined;

        this.updateShipment(shipment.id, {
          status: 'completed',
          currentStageNumber: 8,
          currentStage: 'تم التسليم بنجاح',
          currentLocation: deliveredLocation,
          deliveryInvoiceId: deliveryInvoice.id,
          deliveredAt: deliveryInvoice.deliveryDate,
          deliveryDate: deliveryInvoice.deliveryDate,
          ...(deliveryInvoice.proofUrl
            ? {
                deliveryInvoiceImage: deliveryInvoice.proofUrl,
                proofOfDeliveryImage: deliveryInvoice.proofUrl,
              }
            : {}),
          totalAmount,
          paidAmount,
          remainingAmount,
          stages: rebuiltStages,
          ...(updatedSubs ? { additionalCustomers: updatedSubs } : {}),
        });

        this.addEvent(shipment.id, {
          id: `evt-del-${Date.now()}`,
          shipmentId: shipment.id,
          type: 'delivery',
          title: 'تم تسليم الطلب',
          description: `تم تسليم الطلب بنجاح بواسطة المندوب ${deliveryInvoice.agentName}.`,
          stage: 'المرحلة 8: التوصيل إلى العميل',
          createdAt: nowIso,
          createdBy: user?.name || deliveryInvoice.agentName,
        });

        const notifKey = `${shipment.id}_delivery_completed`;
        const existingNotif = this.data.notifications.find((n) => n.notificationKey === notifKey);
        if (!existingNotif && !shipment.silentNotifications) {
          this.addNotification({
            id: `notif-del-${Date.now()}`,
            shipmentId: shipment.id,
            trackingNumber: shipment.trackingNumber,
            title: '🎉 تم تسليم طلبك',
            message: 'تم تسليم طلبك بنجاح. شكرًا لاختيارك Darp ❤️',
            type: 'delivery',
            createdAt: nowIso,
            isRead: false,
            notificationKey: notifKey,
          });
        }
      }
    }

    // Add ShipmentEvent: delivery_invoice_created
    this.addEvent(shipment.id, {
      id: `evt-inv-${Date.now()}`,
      shipmentId: shipment.id,
      type: 'delivery_invoice_created',
      title: 'تم إنشاء فاتورة تسليم',
      description: `تم إصدار فاتورة تسليم الطلب رقم (${deliveryInvoice.invoiceNumber}) بمبلغ إجمالي ${totalAmount.toLocaleString()} ريال، المدفوع ${paidAmount.toLocaleString()} ريال، المتبقي ${remainingAmount.toLocaleString()} ريال.`,
      stage: 'المرحلة 8: التوصيل إلى العميل',
      createdAt: nowIso,
      createdBy: user?.name || deliveryInvoice.agentName,
    });

    // Add Audit Log
    this.addAuditLog(
      invoiceData.isCorrection ? 'delivery_invoice_corrected' : 'delivery_invoice_created',
      'invoice',
      deliveryInvoice.id,
      user?.name || deliveryInvoice.agentName,
      `إصدار فاتورة تسليم برقم ${deliveryInvoice.invoiceNumber} للشحنة ${shipment.trackingNumber} - العميل: ${customerName} (${customerPhone}) - المتبقي: ${remainingAmount} ريال`
    );

    this.saveData();

    return {
      success: true,
      invoice: deliveryInvoice,
      shipment: this.getShipmentById(shipment.id) || shipment,
    };
  }

  // ==========================================
  // Agents Management
  // ==========================================
  public getAgents(): DeliveryAgent[] {
    return this.data.agents || DEFAULT_DELIVERY_AGENTS;
  }

  public saveAgent(agent: DeliveryAgent): DeliveryAgent {
    if (!this.data.agents) this.data.agents = [];
    const idx = this.data.agents.findIndex((a) => a.id === agent.id);
    if (idx >= 0) {
      this.data.agents[idx] = agent;
    } else {
      this.data.agents.push(agent);
    }
    this.saveData();
    return agent;
  }

  // ==========================================
  // Delivery Invoice Image & Proof Upload
  // ==========================================
  public uploadDeliveryInvoiceImage(
    shipmentId: string,
    imageDataUrl: string,
    deliveryData?: {
      deliveryDate?: string;
      recipientName?: string;
      recipientPhone?: string;
      notes?: string;
      markAsDelivered?: boolean;
      targetCustomerId?: string;
      fileType?: 'image' | 'pdf';
      fileName?: string;
      fileSize?: number;
    },
    user?: { id: string; name: string }
  ): { success: boolean; shipment?: Shipment; invoice?: DeliveryInvoice; error?: string } {
    const shipment = this.data.shipments.find((s) => s.id === shipmentId || isTrackingMatching(s.trackingNumber, shipmentId));
    if (!shipment) {
      return { success: false, error: 'الشحنة غير موجودة' };
    }

    const nowIso = new Date().toISOString();
    const deliveryDate = deliveryData?.deliveryDate || nowIso;
    const recipientName = deliveryData?.recipientName || shipment.customerName;
    const recipientPhone = deliveryData?.recipientPhone || shipment.phone;
    const shouldMarkDelivered = deliveryData?.markAsDelivered !== false;

    const subs = shipment.additionalCustomers || [];
    const isPrimaryExplicit =
      deliveryData?.targetCustomerId === 'primary' ||
      (Boolean(shipment.customerId) && deliveryData?.targetCustomerId === shipment.customerId);
    const targetSub = !isPrimaryExplicit
      ? deliveryData?.targetCustomerId
        ? subs.find((c) => c.id === deliveryData.targetCustomerId)
        : !isPhoneMatching(shipment.phone, recipientPhone)
        ? subs.find((c) => isPhoneMatching(c.phone, recipientPhone))
        : undefined
      : undefined;
    const isSubCustomerOnly = Boolean(targetSub && subs.length > 0);

    const isPdf =
      deliveryData?.fileType === 'pdf' ||
      imageDataUrl.startsWith('data:application/pdf') ||
      Boolean(deliveryData?.fileName && deliveryData.fileName.toLowerCase().endsWith('.pdf'));

    const fileType: 'image' | 'pdf' = isPdf ? 'pdf' : 'image';
    const fileName =
      deliveryData?.fileName || (isPdf ? `فاتورة-تسليم-${shipment.trackingNumber}.pdf` : `صورة-فاتورة-${shipment.trackingNumber}.png`);

    const proofUpdates: Partial<Shipment> = {
      deliveryInvoiceImage: imageDataUrl,
      proofOfDeliveryImage: imageDataUrl,
      ...(isPdf ? { deliveryInvoicePdf: imageDataUrl } : {}),
      deliveryInvoiceFileType: fileType,
      deliveryInvoiceFileName: fileName,
      ...(deliveryData?.fileSize ? { deliveryInvoiceFileSize: deliveryData.fileSize } : {}),
      ...(deliveryData?.notes ? { deliveryProofNotes: deliveryData.notes } : {}),
      deliveredBy: user?.name || 'فريق تسليم Darp',
    };

    if (shouldMarkDelivered) {
      if (isSubCustomerOnly && targetSub) {
        proofUpdates.additionalCustomers = subs.map((c) => {
          if (c.id !== targetSub.id) return c;
          return {
            ...c,
            isDelivered: true,
            status: 'completed' as ShipmentStatus,
            currentStageNumber: 8,
            currentStage: 'تم التسليم بنجاح',
            deliveryDate,
            isStageCustomized: true,
            excludeFromAutoSync: true,
            excludeReason: 'تم التسليم وإثبات الاستلام',
            stages: buildCustomerStagesFromStageNumber(
              shipment.stages,
              8,
              'completed',
              c.stages,
              deliveryDate,
              shipment.origin,
              c.orderLocation || c.deliveryAddress || shipment.destination,
              true
            ),
            updatedAt: nowIso,
          };
        });
      } else {
        const deliveredLocation =
          shipment.orderLocation || shipment.destination || shipment.currentLocation;
        const rebuiltStages = buildCustomerStagesFromStageNumber(
          shipment.stages,
          8,
          'completed',
          shipment.stages,
          deliveryDate,
          shipment.origin,
          deliveredLocation,
          true
        );
        proofUpdates.status = 'completed';
        proofUpdates.currentStageNumber = 8;
        proofUpdates.currentStage = 'تم التسليم بنجاح';
        proofUpdates.currentLocation = deliveredLocation;
        proofUpdates.deliveredAt = deliveryDate;
        proofUpdates.deliveryDate = deliveryDate;
        proofUpdates.stages = rebuiltStages;
        if (subs.length > 0) {
          proofUpdates.additionalCustomers = subs.map((sub) => {
            if (shouldSmartExcludeCustomer(sub).exclude) {
              return sub;
            }
            return {
              ...sub,
              isDelivered: true,
              status: 'completed' as ShipmentStatus,
              currentStageNumber: 8,
              currentStage: 'تم التسليم بنجاح',
              deliveryDate: sub.deliveryDate || deliveryDate,
              stages: buildCustomerStagesFromStageNumber(
                rebuiltStages,
                8,
                'completed',
                sub.stages,
                deliveryDate,
                shipment.origin,
                sub.orderLocation || sub.deliveryAddress || shipment.destination,
                true
              ),
              updatedAt: nowIso,
            };
          });
        }
      }
    }

    // Find or update DeliveryInvoice scoped to customer if applicable
    let invoice = this.data.invoices.find(
      (i) =>
        (i.shipmentId === shipment.id || isTrackingMatching(i.trackingNumber, shipment.trackingNumber)) &&
        (!isSubCustomerOnly ||
          isPhoneMatching(i.customerPhone, targetSub!.phone) ||
          isPhoneMatching(i.recipientPhone, targetSub!.phone))
    );
    if (invoice) {
      invoice.proofUrl = imageDataUrl;
      invoice.proofUploadedAt = nowIso;
      invoice.proofFileType = fileType;
      invoice.proofFileName = fileName;
      if (deliveryData?.fileSize) invoice.proofFileSize = deliveryData.fileSize;
      if (isPdf) {
        invoice.proofPdf = imageDataUrl;
      } else {
        invoice.proofPhoto = imageDataUrl;
      }
      if (recipientName) invoice.recipientName = recipientName;
      if (recipientPhone) invoice.recipientPhone = recipientPhone;
      invoice.deliveryDate = deliveryDate;
      if (shouldMarkDelivered) {
        invoice.deliveryStatus = 'delivered';
      }
      if (deliveryData?.notes) {
        invoice.notes = invoice.notes ? `${invoice.notes} - ${deliveryData.notes}` : deliveryData.notes;
      }
      invoice.updatedAt = nowIso;
      if (!isSubCustomerOnly) {
        proofUpdates.deliveryInvoiceId = invoice.id;
      }
      this.updateShipment(shipment.id, proofUpdates);
    } else {
      // Auto-create connected official delivery invoice
      const invRes = this.createDeliveryInvoice(
        {
          shipmentId: shipment.id,
          trackingNumber: shipment.trackingNumber,
          customerId: isSubCustomerOnly ? targetSub!.id : shipment.customerId,
          customerName: isSubCustomerOnly ? targetSub!.name : shipment.customerName,
          customerPhone: isSubCustomerOnly ? targetSub!.phone : shipment.phone,
          customerAddress: isSubCustomerOnly
            ? targetSub!.orderLocation || targetSub!.deliveryAddress || shipment.destination
            : shipment.destination,
          recipientName: recipientName || (isSubCustomerOnly ? targetSub!.name : shipment.customerName),
          recipientPhone: recipientPhone || (isSubCustomerOnly ? targetSub!.phone : shipment.phone),
          totalAmount: (isSubCustomerOnly ? targetSub!.totalAmount : shipment.totalAmount) || 0,
          paidAmount: (isSubCustomerOnly ? targetSub!.paidAmount : shipment.paidAmount) || 0,
          paymentStatus: 'paid',
          deliveryStatus: shouldMarkDelivered ? 'delivered' : 'partial',
          deliveryDate,
          proofUrl: imageDataUrl,
          proofPdf: isPdf ? imageDataUrl : undefined,
          proofPhoto: !isPdf ? imageDataUrl : undefined,
          proofFileType: fileType,
          proofFileName: fileName,
          proofFileSize: deliveryData?.fileSize,
          targetCustomerId: isSubCustomerOnly ? targetSub!.id : deliveryData?.targetCustomerId,
          notes:
            deliveryData?.notes ||
            (isPdf
              ? 'تم إرفاق ملف PDF لفاتورة تسليم الطلب كإثبات استلام رسمي.'
              : 'تم إرفاق صورة فاتورة تسليم الطلب كإثبات استلام رسمي.'),
        },
        user
      );
      if (invRes.success && invRes.invoice) {
        invoice = invRes.invoice;
        if (!isSubCustomerOnly) {
          proofUpdates.deliveryInvoiceId = invoice.id;
        }
      }
      this.updateShipment(shipment.id, proofUpdates);
    }

    const updatedShipment = this.getShipmentById(shipment.id) || shipment;

    // Record timeline event scoped cleanly so sub-customer proof does not pollute other customers in consolidated shipments
    this.addEvent(shipment.id, {
      id: `evt-proof-${Date.now()}`,
      shipmentId: shipment.id,
      type: 'delivery',
      title: isPdf ? '📄 تم رفع ملف PDF لفاتورة تسليم الطلب (إثبات التسليم)' : '📸 تم رفع صورة فاتورة تسليم الطلب (إثبات التسليم)',
      description: isPdf
        ? `تم توثيق ورفع ملف PDF رسمي لفاتورة التسليم (${fileName}) وتأكيد استلام الطلب رسمياً.`
        : 'تم توثيق ورفع صورة فاتورة التسليم الموقعة وتأكيد استلام الطلب رسمياً.',
      stage: 'المرحلة 8: التوصيل إلى العميل',
      createdAt: nowIso,
      createdBy: user?.name || 'مدير نظام Darp',
      imageUrl: !isPdf ? imageDataUrl : undefined,
      ...(isSubCustomerOnly && targetSub
        ? { isPrivateAdmin: true, targetCustomerId: targetSub.id, targetCustomerPhone: targetSub.phone }
        : {}),
    });

    // Record audit log
    this.addAuditLog(
      isPdf ? 'UPLOAD_DELIVERY_INVOICE_PDF' : 'UPLOAD_DELIVERY_INVOICE_IMAGE',
      'shipment',
      shipment.id,
      user?.name || 'مدير النظام',
      isPdf
        ? `تم رفع ملف PDF لفاتورة تسليم الطلب (${fileName}) وتوثيق الاستلام للشحنة ${shipment.trackingNumber}`
        : `تم رفع صورة فاتورة تسليم الطلب وتوثيق الاستلام للشحنة ${shipment.trackingNumber}`
    );

    this.saveData();
    return { success: true, shipment: updatedShipment, invoice };
  }

  public removeDeliveryInvoiceImage(
    shipmentId: string,
    user?: { id: string; name: string }
  ): { success: boolean; shipment?: Shipment } {
    const shipment = this.data.shipments.find((s) => s.id === shipmentId || isTrackingMatching(s.trackingNumber, shipmentId));
    if (!shipment) {
      return { success: false };
    }
    shipment.deliveryInvoiceImage = undefined;
    shipment.proofOfDeliveryImage = undefined;
    shipment.updatedAt = new Date().toISOString();

    const invoice = this.data.invoices.find((i) => i.shipmentId === shipment.id);
    if (invoice) {
      invoice.proofUrl = undefined;
      invoice.updatedAt = shipment.updatedAt;
    }

    this.updateShipment(shipment.id, shipment);

    this.addAuditLog(
      'REMOVE_DELIVERY_INVOICE_IMAGE',
      'shipment',
      shipment.id,
      user?.name || 'مدير النظام',
      `تم إزالة صورة فاتورة تسليم الطلب من الشحنة ${shipment.trackingNumber}`
    );

    this.saveData();
    return { success: true, shipment };
  }

  // ==========================================
  // Order Invoice (Purchase Bill - PDF / Image)
  // ==========================================
  public uploadOrderInvoice(
    shipmentId: string,
    fileDataUrl: string,
    metadata?: {
      fileType?: 'image' | 'pdf';
      fileName?: string;
      fileSize?: number;
      notes?: string;
    },
    user?: { id: string; name: string }
  ): { success: boolean; shipment?: Shipment; error?: string } {
    const shipment = this.data.shipments.find((s) => s.id === shipmentId);
    if (!shipment) {
      return { success: false, error: 'الشحنة غير موجودة' };
    }

    const nowIso = new Date().toISOString();
    const isPdf =
      metadata?.fileType === 'pdf' ||
      fileDataUrl.startsWith('data:application/pdf') ||
      Boolean(metadata?.fileName && metadata.fileName.toLowerCase().endsWith('.pdf'));

    const fileType: 'image' | 'pdf' = isPdf ? 'pdf' : 'image';
    const fileName =
      metadata?.fileName ||
      (isPdf
        ? `فاتورة-الطلب-${shipment.orderNumber || shipment.orderId || shipment.trackingNumber}.pdf`
        : `صورة-فاتورة-الطلب-${shipment.orderNumber || shipment.orderId || shipment.trackingNumber}.png`);

    shipment.orderInvoiceUrl = fileDataUrl;
    if (isPdf) {
      shipment.orderInvoicePdf = fileDataUrl;
    } else {
      shipment.orderInvoicePdf = undefined;
    }
    shipment.orderInvoiceFileType = fileType;
    shipment.orderInvoiceFileName = fileName;
    if (metadata?.fileSize) {
      shipment.orderInvoiceFileSize = metadata.fileSize;
    }
    if (metadata?.notes) {
      shipment.orderInvoiceNotes = metadata.notes;
    }
    shipment.orderInvoiceUploadedAt = nowIso;
    shipment.updatedAt = nowIso;

    // Add Timeline Event
    this.addEvent(shipment.id, {
      id: `evt-order-inv-${Date.now()}`,
      shipmentId: shipment.id,
      type: 'order_invoice_uploaded',
      title: isPdf ? '📄 إرفاق ملف PDF لفاتورة الطلب الأصلية' : '🧾 إرفاق صورة فاتورة الطلب الأصلية',
      description: isPdf
        ? `تم إرفاق ملف PDF لفاتورة شراء الطلب الأصلية: ${fileName}`
        : `تم إرفاق صورة فاتورة شراء الطلب الأصلية: ${fileName}`,
      stage: shipment.currentStage || 'تجهيز الطلب',
      createdAt: nowIso,
      createdBy: user?.name || 'مدير النظام',
      imageUrl: !isPdf ? fileDataUrl : undefined,
    });

    this.addAuditLog(
      'UPLOAD_ORDER_INVOICE',
      'shipment',
      shipment.id,
      user?.name || 'مدير النظام',
      `تم رفع ${isPdf ? 'ملف PDF' : 'صورة'} فاتورة الطلب للشحنة ${shipment.trackingNumber}`
    );

    this.saveData();
    return { success: true, shipment };
  }

  public removeOrderInvoice(
    shipmentId: string,
    user?: { id: string; name: string }
  ): { success: boolean; shipment?: Shipment; error?: string } {
    const shipment = this.data.shipments.find((s) => s.id === shipmentId);
    if (!shipment) {
      return { success: false, error: 'الشحنة غير موجودة' };
    }

    shipment.orderInvoiceUrl = undefined;
    shipment.orderInvoicePdf = undefined;
    shipment.orderInvoiceFileType = undefined;
    shipment.orderInvoiceFileName = undefined;
    shipment.orderInvoiceFileSize = undefined;
    shipment.orderInvoiceUploadedAt = undefined;
    shipment.orderInvoiceNotes = undefined;
    shipment.updatedAt = new Date().toISOString();

    this.addAuditLog(
      'REMOVE_ORDER_INVOICE',
      'shipment',
      shipment.id,
      user?.name || 'مدير النظام',
      `تم إزالة فاتورة الطلب من الشحنة ${shipment.trackingNumber}`
    );

    this.saveData();
    return { success: true, shipment };
  }

  // ==========================================
  // Audit Logs Management
  // ==========================================
  public getAuditLogs(): AuditLog[] {
    return this.data.auditLogs || [];
  }

  public addAuditLog(
    action: string,
    targetType: 'shipment' | 'invoice' | 'customer' | 'settings',
    targetId: string,
    performedBy: string,
    details: string
  ): AuditLog {
    if (!this.data.auditLogs) this.data.auditLogs = [];
    const log: AuditLog = {
      id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      action,
      targetType,
      targetId,
      performedBy,
      details,
      timestamp: new Date().toISOString(),
    };
    this.data.auditLogs.unshift(log);
    this.saveData();
    return log;
  }

  public getEvents(shipmentId: string): ShipmentEvent[] {
    return (this.data.events[shipmentId] || []).filter(
      (e) => !e.isPrivateAdmin && !isPrivacyLeakingAlert(e) && (e as any)?.type !== 'customer_review'
    );
  }

  public addEvent(shipmentId: string, event: ShipmentEvent): ShipmentEvent[] {
    if (event.isPrivateAdmin || isPrivacyLeakingAlert(event)) {
      return this.getEvents(shipmentId);
    }
    if (!this.data.events[shipmentId]) {
      this.data.events[shipmentId] = [];
    }
    this.data.events[shipmentId].unshift(event);
    this.saveData();
    return this.getEvents(shipmentId);
  }

  public getNotifications(shipmentId?: string): ShipmentNotification[] {
    const safeList = (this.data.notifications || []).filter(
      (n) => !isForbiddenDelayNotification(n) && !isPrivacyLeakingAlert(n) && (n as any)?.type !== 'review'
    );
    if (shipmentId) {
      return safeList.filter((n) => n.shipmentId === shipmentId);
    }
    return safeList;
  }

  public addNotification(notif: ShipmentNotification): ShipmentNotification {
    if (
      isForbiddenDelayNotification(notif) ||
      isPrivacyLeakingAlert(notif) ||
      (notif as any)?.type === 'review' ||
      this.data.settings?.notificationsEnabled === false
    ) {
      return notif;
    }
    if (notif.shipmentId && notif.shipmentId !== 'global') {
      const targetShip = this.data.shipments.find((s) => s.id === notif.shipmentId);
      if (targetShip?.silentNotifications === true) {
        return notif;
      }
    }
    if (!Array.isArray(this.data.notifications)) {
      this.data.notifications = [];
    }
    if (notif.notificationKey) {
      const existingSent = this.data.notifications.find(
        (n) => n.notificationKey === notif.notificationKey && n.deliveryStatus !== 'failed'
      );
      if (existingSent) {
        return existingSent;
      }
    }
    const enrichedNotif: ShipmentNotification = {
      ...notif,
      deliveryStatus: notif.deliveryStatus || 'sent',
      sentAt: notif.sentAt || new Date().toISOString(),
    };
    this.data.notifications.unshift(enrichedNotif);
    this.saveData();
    return enrichedNotif;
  }

  public deleteNotification(id: string): boolean {
    const initialLen = (this.data.notifications || []).length;
    this.data.notifications = (this.data.notifications || []).filter((n) => n.id !== id);
    if (this.data.notifications.length !== initialLen) {
      this.saveData();
      return true;
    }
    return false;
  }

  public deleteNotificationsBulk(mode: 'all' | 'privacy' = 'all', shipmentId?: string): number {
    const list = this.data.notifications || [];
    const next = list.filter((n) => {
      if (shipmentId && n.shipmentId !== shipmentId) return true;
      if (mode === 'all') return false;
      return !isPrivacyLeakingAlert(n) && !isForbiddenDelayNotification(n);
    });
    const deletedCount = list.length - next.length;
    if (deletedCount > 0) {
      this.data.notifications = next;
      this.saveData();
    }
    return deletedCount;
  }

  public getSettings(): StoreSettings {
    let changed = false;
    if (!this.data.settings.logoUrl) {
      this.data.settings.logoUrl = '/logo.png';
      changed = true;
    }
    if (!this.data.settings.storeName || this.data.settings.storeName === 'TOP STORE' || this.data.settings.storeName === 'توب ستور') {
      this.data.settings.storeName = 'Darp';
      changed = true;
    }
    if (this.data.settings.announcement && /TOP STORE|توب ستور/.test(this.data.settings.announcement)) {
      this.data.settings.announcement = this.data.settings.announcement.replace(/TOP STORE|توب ستور/g, 'Darp');
      changed = true;
    }
    if (changed) {
      this.saveData();
    }
    return this.data.settings;
  }

  public updateSettings(settings: Partial<StoreSettings>): StoreSettings {
    this.data.settings = {
      ...this.data.settings,
      ...settings,
    };
    this.saveData();
    return this.data.settings;
  }

  // ==========================================
  // TOP POINTS Loyalty Engine Database Methods
  // ==========================================
  public getPointsLedger(customerIdOrPhone?: string): PointsLedgerEntry[] {
    const list = this.data.pointsLedger || [];
    if (!customerIdOrPhone) return list;
    const cleanPhone = cleanPhoneNumber(customerIdOrPhone);
    return list.filter((e) => {
      if (e.customerId === customerIdOrPhone) return true;
      if (cleanPhone && e.customerPhone && isPhoneMatching(e.customerPhone, cleanPhone)) return true;
      return false;
    });
  }

  public addPointsLedgerEntry(entry: PointsLedgerEntry): PointsLedgerEntry {
    if (!this.data.pointsLedger) this.data.pointsLedger = [];

    // Idempotency check using referenceId
    if (entry.referenceId) {
      const existing = this.data.pointsLedger.find((e) => e.referenceId === entry.referenceId);
      if (existing) {
        return existing;
      }
    }

    this.data.pointsLedger.unshift(entry);

    // Update customer cached points & tier if matching customer found
    const targetCust = this.data.customers.find((c) =>
      c.id === entry.customerId || (entry.customerPhone && isPhoneMatching(c.phone, entry.customerPhone))
    );
    if (targetCust) {
      const earned = entry.points > 0 ? entry.points : 0;
      const deducted = entry.points < 0 ? Math.abs(entry.points) : 0;
      targetCust.lifetimePoints = (targetCust.lifetimePoints || 0) + earned;
      targetCust.availablePoints = Math.max(0, (targetCust.availablePoints || 0) + entry.points);
      targetCust.usedPoints = (targetCust.usedPoints || 0) + deducted;
      targetCust.lastPointsActivityAt = entry.createdAt;
      this.saveCustomer(targetCust);
    }

    this.saveData();
    return entry;
  }

  public cancelPointsLedgerEntry(id: string, reason: string, adminUser: string): boolean {
    if (!this.data.pointsLedger) return false;
    const idx = this.data.pointsLedger.findIndex((e) => e.id === id);
    if (idx === -1) return false;

    const entry = this.data.pointsLedger[idx];
    if (entry.status === 'cancelled') return true;

    entry.status = 'cancelled';
    entry.reason = reason;

    // Adjust customer points back
    const targetCust = this.data.customers.find((c) =>
      c.id === entry.customerId || (entry.customerPhone && isPhoneMatching(c.phone, entry.customerPhone))
    );
    if (targetCust) {
      if (entry.points > 0) {
        targetCust.lifetimePoints = Math.max(0, (targetCust.lifetimePoints || 0) - entry.points);
        targetCust.availablePoints = Math.max(0, (targetCust.availablePoints || 0) - entry.points);
      } else if (entry.points < 0) {
        targetCust.usedPoints = Math.max(0, (targetCust.usedPoints || 0) - Math.abs(entry.points));
        targetCust.availablePoints = (targetCust.availablePoints || 0) + Math.abs(entry.points);
      }
      this.saveCustomer(targetCust);
    }

    this.addAuditLog('points_transaction_cancelled', 'customer', entry.customerId, adminUser, `إلغاء حركة نقاط (${entry.points}) بسبب: ${reason}`);
    this.saveData();
    return true;
  }

  public getRewards(): LoyaltyReward[] {
    return this.data.rewards || INITIAL_DEMO_REWARDS;
  }

  public saveReward(reward: LoyaltyReward): LoyaltyReward {
    if (!this.data.rewards) this.data.rewards = [];
    const idx = this.data.rewards.findIndex((r) => r.id === reward.id);
    if (idx >= 0) {
      this.data.rewards[idx] = reward;
    } else {
      this.data.rewards.push(reward);
    }
    this.saveData();
    return reward;
  }

  public deleteReward(id: string): boolean {
    if (!this.data.rewards) return false;
    const initialLen = this.data.rewards.length;
    this.data.rewards = this.data.rewards.filter((r) => r.id !== id);
    if (this.data.rewards.length !== initialLen) {
      this.saveData();
      return true;
    }
    return false;
  }

  public getRedemptions(customerIdOrPhone?: string): RewardRedemption[] {
    const list = this.data.redemptions || [];
    if (!customerIdOrPhone) return list;
    const cleanPhone = cleanPhoneNumber(customerIdOrPhone);
    return list.filter((r) => {
      if (r.customerId === customerIdOrPhone) return true;
      if (cleanPhone && r.customerPhone && isPhoneMatching(r.customerPhone, cleanPhone)) return true;
      return false;
    });
  }

  public saveRedemption(redemption: RewardRedemption): RewardRedemption {
    if (!this.data.redemptions) this.data.redemptions = [];
    const idx = this.data.redemptions.findIndex((r) => r.id === redemption.id);
    if (idx >= 0) {
      this.data.redemptions[idx] = redemption;
    } else {
      this.data.redemptions.unshift(redemption);
    }

    // Increment reward redemption counter
    if (this.data.rewards) {
      const rew = this.data.rewards.find((r) => r.id === redemption.rewardId);
      if (rew) {
        rew.totalRedeemedCount = (rew.totalRedeemedCount || 0) + 1;
      }
    }

    this.saveData();
    return redemption;
  }

  public getReferrals(referrerCodeOrPhone?: string): CustomerReferral[] {
    const list = this.data.referrals || [];
    if (!referrerCodeOrPhone) return list;
    const cleanPhone = cleanPhoneNumber(referrerCodeOrPhone);
    return list.filter((r) => {
      if (r.referrerCode === referrerCodeOrPhone) return true;
      if (cleanPhone && isPhoneMatching(r.referrerPhone, cleanPhone)) return true;
      return false;
    });
  }

  public saveReferral(referral: CustomerReferral): CustomerReferral {
    if (!this.data.referrals) this.data.referrals = [];
    const idx = this.data.referrals.findIndex((r) => r.id === referral.id);
    if (idx >= 0) {
      this.data.referrals[idx] = referral;
    } else {
      this.data.referrals.unshift(referral);
    }
    this.saveData();
    return referral;
  }

  public getLoyaltySettings(): LoyaltySettings {
    const current = this.data.loyaltySettings || DEFAULT_LOYALTY_SETTINGS;
    return {
      ...DEFAULT_LOYALTY_SETTINGS,
      ...current,
      pointsCalculationMode: current.pointsCalculationMode || 'per_piece',
      pointsPerPiece: current.pointsPerPiece !== undefined ? current.pointsPerPiece : 100,
    };
  }

  public updateLoyaltySettings(settings: Partial<LoyaltySettings>): LoyaltySettings {
    this.data.loyaltySettings = {
      ...(this.data.loyaltySettings || DEFAULT_LOYALTY_SETTINGS),
      ...settings,
    };
    this.saveData();
    return this.data.loyaltySettings;
  }
}

export const serverDb = new ServerDatabase();
