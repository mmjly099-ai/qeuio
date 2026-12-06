import {
  Shipment,
  ShipmentEvent,
  ShipmentNotification,
  Customer,
  StoreSettings,
  AdminUser,
  AdminCredentials,
  DeliveryInvoice,
  DeliveryAgent,
  AuditLog,
  PointsLedgerEntry,
  LoyaltyReward,
  RewardRedemption,
  CustomerReferral,
  LoyaltySettings,
} from '../types';
import {
  INITIAL_DEMO_SHIPMENTS,
  INITIAL_DEMO_EVENTS,
  INITIAL_DEMO_NOTIFICATIONS,
  DEFAULT_SETTINGS,
  DEFAULT_DELIVERY_AGENTS,
  INITIAL_DEMO_INVOICES,
  INITIAL_DEMO_POINTS_LEDGER,
  INITIAL_DEMO_REDEMPTIONS,
  INITIAL_DEMO_REFERRALS,
} from '../data/initialData';
import { DEFAULT_LOYALTY_SETTINGS, INITIAL_DEMO_REWARDS } from '../utils/loyaltyEngine';
import {
  evaluateShipmentStatus,
  isForbiddenDelayNotification,
  isPrivacyLeakingAlert,
  arePhonesMatching,
  buildCustomerStagesFromStageNumber,
  shouldSmartExcludeCustomer,
} from '../utils/stageEngine';

const STORAGE_KEYS = {
  SHIPMENTS: 'topstore_shipments_v1',
  EVENTS: 'topstore_events_v1',
  NOTIFICATIONS: 'topstore_notifications_v1',
  SETTINGS: 'topstore_settings_v1',
  CUSTOMERS: 'topstore_customers_v1',
  ADMIN_AUTH: 'topstore_admin_auth_v1',
  ADMIN_CREDENTIALS: 'topstore_admin_credentials_v1',
  INVOICES: 'topstore_invoices_v1',
  AGENTS: 'topstore_agents_v1',
  AUDIT_LOGS: 'topstore_audit_logs_v1',
  POINTS_LEDGER: 'topstore_points_ledger_v1',
  REWARDS: 'topstore_rewards_v1',
  REDEMPTIONS: 'topstore_redemptions_v1',
  REFERRALS: 'topstore_referrals_v1',
  LOYALTY_SETTINGS: 'topstore_loyalty_settings_v1',
  DELETED_SHIPMENTS: 'topstore_deleted_shipment_ids_v1',
  DELETED_NOTIFICATIONS: 'topstore_deleted_notification_ids_v1',
};

const getStoredAdminHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
  const headers: Record<string, string> = { ...extra };
  if (typeof window === 'undefined') return headers;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_AUTH);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) {
        headers['Authorization'] = `Bearer ${parsed.token}`;
      }
    }
  } catch {
    // ignore storage read error
  }
  return headers;
};

// Initialize default storage data
export function initializeStorage() {
  if (typeof window === 'undefined') return;

  try {
    if (!localStorage.getItem(STORAGE_KEYS.SHIPMENTS)) {
    localStorage.setItem(STORAGE_KEYS.SHIPMENTS, JSON.stringify(INITIAL_DEMO_SHIPMENTS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.EVENTS)) {
    localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(INITIAL_DEMO_EVENTS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS)) {
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(INITIAL_DEMO_NOTIFICATIONS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.SETTINGS)) {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(DEFAULT_SETTINGS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.CUSTOMERS)) {
    const defaultCustomers: Customer[] = [
      {
        id: 'cust-001',
        name: 'عميل Darp',
        phone: '771234567',
        address: 'صنعاء، مديرية معين، شارع الستين - عصر',
        createdAt: '2026-08-26T08:00:00.000Z',
        lastShipment: 'TS-2026-00152',
        totalShipments: 1,
        totalAmount: 30000,
        totalPaid: 20000,
        totalRemaining: 10000,
      },
      {
        id: 'cust-002',
        name: 'محمد أحمد السعيد',
        phone: '773456789',
        address: 'صنعاء، حدة',
        createdAt: '2026-08-20T10:00:00.000Z',
        lastShipment: 'TS-2026-00188',
        totalShipments: 2,
        totalAmount: 50000,
        totalPaid: 50000,
        totalRemaining: 0,
      },
      {
        id: 'cust-003',
        name: 'سارة خالد المنصوري',
        phone: '779876543',
        address: 'عدن، المعلا',
        createdAt: '2026-08-10T09:00:00.000Z',
        lastShipment: 'TS-2026-00099',
        totalShipments: 4,
        totalAmount: 120000,
        totalPaid: 120000,
        totalRemaining: 0,
      },
    ];
    localStorage.setItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(defaultCustomers));
  }
  if (!localStorage.getItem(STORAGE_KEYS.INVOICES)) {
    localStorage.setItem(STORAGE_KEYS.INVOICES, JSON.stringify(INITIAL_DEMO_INVOICES));
  }
  if (!localStorage.getItem(STORAGE_KEYS.AGENTS)) {
    localStorage.setItem(STORAGE_KEYS.AGENTS, JSON.stringify(DEFAULT_DELIVERY_AGENTS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.AUDIT_LOGS)) {
    localStorage.setItem(
      STORAGE_KEYS.AUDIT_LOGS,
      JSON.stringify([
        {
          id: 'audit-001',
          action: 'delivery_invoice_created',
          targetType: 'invoice',
          targetId: 'INV-2026-0820-001',
          performedBy: 'أسامة السعيدي (مندوب)',
          details: 'تم إصدار فاتورة تسليم للشحنة TS-2026-00152',
          timestamp: '2026-08-20T17:00:00.000Z',
        },
      ])
    );
  }
  if (!localStorage.getItem(STORAGE_KEYS.POINTS_LEDGER)) {
    localStorage.setItem(STORAGE_KEYS.POINTS_LEDGER, JSON.stringify(INITIAL_DEMO_POINTS_LEDGER));
  }
  if (!localStorage.getItem(STORAGE_KEYS.REWARDS)) {
    localStorage.setItem(STORAGE_KEYS.REWARDS, JSON.stringify(INITIAL_DEMO_REWARDS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.REDEMPTIONS)) {
    localStorage.setItem(STORAGE_KEYS.REDEMPTIONS, JSON.stringify(INITIAL_DEMO_REDEMPTIONS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.REFERRALS)) {
    localStorage.setItem(STORAGE_KEYS.REFERRALS, JSON.stringify(INITIAL_DEMO_REFERRALS));
  }
  if (!localStorage.getItem(STORAGE_KEYS.LOYALTY_SETTINGS)) {
    localStorage.setItem(STORAGE_KEYS.LOYALTY_SETTINGS, JSON.stringify(DEFAULT_LOYALTY_SETTINGS));
  }

  // Purge legacy review storage and any forbidden delay notifications
  try {
    localStorage.removeItem('topstore_shipment_reviews_v1');

    const rawNotifs = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
    if (rawNotifs) {
      const parsedNotifs = JSON.parse(rawNotifs);
      if (Array.isArray(parsedNotifs)) {
        const cleanedNotifs = parsedNotifs.filter(
          (n: any) => !isForbiddenDelayNotification(n) && !isPrivacyLeakingAlert(n) && n?.type !== 'review'
        );
        if (cleanedNotifs.length !== parsedNotifs.length) {
          localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(cleanedNotifs));
        }
      }
    }

    const rawShipments = localStorage.getItem(STORAGE_KEYS.SHIPMENTS);
    if (rawShipments) {
      const parsedShipments = JSON.parse(rawShipments);
      if (Array.isArray(parsedShipments)) {
        let shipCleaned = false;
        const cleanedShipments = parsedShipments.map((s: any) => {
          if (s && ('review' in s || 'rating' in s)) {
            shipCleaned = true;
            const { review: _r, rating: _rat, ...rest } = s;
            return rest;
          }
          return s;
        });
        if (shipCleaned) {
          localStorage.setItem(STORAGE_KEYS.SHIPMENTS, JSON.stringify(cleanedShipments));
        }
      }
    }

    const rawLedger = localStorage.getItem(STORAGE_KEYS.POINTS_LEDGER);
    if (rawLedger) {
      const parsedLedger = JSON.parse(rawLedger);
      if (Array.isArray(parsedLedger)) {
        const cleanedLedger = parsedLedger.filter(
          (e: any) => e?.type !== 'review_reward' && e?.source !== 'review'
        );
        if (cleanedLedger.length !== parsedLedger.length) {
          localStorage.setItem(STORAGE_KEYS.POINTS_LEDGER, JSON.stringify(cleanedLedger));
        }
      }
    }

    const rawEvents = localStorage.getItem(STORAGE_KEYS.EVENTS);
    if (rawEvents) {
      const parsedEvents = JSON.parse(rawEvents);
      if (Array.isArray(parsedEvents)) {
        const cleanedEvents = parsedEvents.filter(
          (e: any) => e?.type !== 'customer_review' && !e?.isPrivateAdmin && !isPrivacyLeakingAlert(e)
        );
        if (cleanedEvents.length !== parsedEvents.length) {
          localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(cleanedEvents));
        }
      }
    }
  } catch {}
  } catch (err) {
    console.warn('Storage initialization notice:', err);
  }
}

export const LocalStore = {
  getDeletedShipmentIds(): string[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.DELETED_SHIPMENTS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  markShipmentDeleted(id: string): void {
    try {
      const list = this.getDeletedShipmentIds();
      if (!list.includes(id)) {
        list.push(id);
        localStorage.setItem(STORAGE_KEYS.DELETED_SHIPMENTS, JSON.stringify(list));
      }
      // Purge from local shipments cache immediately
      const current = this.getRawShipments();
      const filtered = current.filter((s) => s.id !== id);
      localStorage.setItem(STORAGE_KEYS.SHIPMENTS, JSON.stringify(filtered));
    } catch (err) {
      console.warn('Failed to mark shipment deleted in local storage:', err);
    }
  },

  clearDeletedShipmentId(id: string): void {
    try {
      const list = this.getDeletedShipmentIds().filter((d) => d !== id);
      localStorage.setItem(STORAGE_KEYS.DELETED_SHIPMENTS, JSON.stringify(list));
    } catch (err) {
      console.warn('Failed to clear deleted shipment ID in local storage:', err);
    }
  },

  getRawShipments(): Shipment[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SHIPMENTS);
      return data ? JSON.parse(data) : INITIAL_DEMO_SHIPMENTS;
    } catch {
      return INITIAL_DEMO_SHIPMENTS;
    }
  },

  getShipments(): Shipment[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SHIPMENTS);
      let shipments: Shipment[] = data ? JSON.parse(data) : INITIAL_DEMO_SHIPMENTS;

      // Filter out tombstones to prevent resurrecting deleted shipments
      const deletedIds = new Set(this.getDeletedShipmentIds());
      if (deletedIds.size > 0) {
        shipments = shipments.filter((s) => !deletedIds.has(s.id));
      }

      const SANAA_LOCATION =
        '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن';

      let hasUpdates = false;

      // Ensure stage 7 & 8 location is unified
      shipments = shipments.map((s) => {
        let modified = false;
        const updatedStages = s.stages.map((st) => {
          if (st.stageNumber === 7 || st.stageNumber === 8) {
            if (st.location !== SANAA_LOCATION) {
              modified = true;
              return { ...st, location: SANAA_LOCATION };
            }
          }
          return st;
        });

        let updatedCurrentLocation = s.currentLocation;
        if ((s.currentStageNumber === 7 || s.currentStageNumber === 8) && s.currentLocation !== SANAA_LOCATION) {
          updatedCurrentLocation = SANAA_LOCATION;
          modified = true;
        }

        if (modified) {
          hasUpdates = true;
          return {
            ...s,
            stages: updatedStages,
            currentLocation: updatedCurrentLocation,
          };
        }
        return s;
      });

      if (hasUpdates) {
        localStorage.setItem(STORAGE_KEYS.SHIPMENTS, JSON.stringify(shipments));
      }

      return shipments;
    } catch {
      return INITIAL_DEMO_SHIPMENTS;
    }
  },

  saveShipments(shipments: Shipment[]): void {
    const deletedIds = new Set(this.getDeletedShipmentIds());
    const valid = Array.isArray(shipments) ? shipments.filter((s) => !deletedIds.has(s.id)) : [];
    try {
      localStorage.setItem(STORAGE_KEYS.SHIPMENTS, JSON.stringify(valid));
    } catch (err) {
      // Fallback if base64 attachments exceed browser localStorage quota (~5MB)
      try {
        const compact = valid.map((s) => ({
          ...s,
          deliveryInvoiceImage: s.deliveryInvoiceImage?.startsWith('data:') ? undefined : s.deliveryInvoiceImage,
          deliveryInvoicePdf: s.deliveryInvoicePdf?.startsWith('data:') ? undefined : s.deliveryInvoicePdf,
          proofOfDeliveryImage: s.proofOfDeliveryImage?.startsWith('data:') ? undefined : s.proofOfDeliveryImage,
          orderInvoiceUrl: s.orderInvoiceUrl?.startsWith('data:') ? undefined : s.orderInvoiceUrl,
          orderInvoicePdf: s.orderInvoicePdf?.startsWith('data:') ? undefined : s.orderInvoicePdf,
          additionalCustomers: s.additionalCustomers?.map((ac) => ({
            ...ac,
            orderInvoiceUrl: ac.orderInvoiceUrl?.startsWith('data:') ? undefined : ac.orderInvoiceUrl,
            orderInvoicePdf: ac.orderInvoicePdf?.startsWith('data:') ? undefined : ac.orderInvoicePdf,
          })),
        }));
        localStorage.setItem(STORAGE_KEYS.SHIPMENTS, JSON.stringify(compact));
      } catch (innerErr) {
        console.warn('LocalStorage quota exceeded while caching shipments:', innerErr, err);
      }
    }
  },

  saveShipment(shipment: Shipment): void {
    if (!shipment || !shipment.id) return;
    const shipments = this.getShipments();
    const idx = shipments.findIndex((s) => s.id === shipment.id);
    if (idx !== -1) {
      shipments[idx] = shipment;
    } else {
      shipments.unshift(shipment);
    }
    this.saveShipments(shipments);
  },

  getEvents(shipmentId?: string, includePrivateAdmin: boolean = false): ShipmentEvent[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.EVENTS);
      const rawEvents: ShipmentEvent[] = data ? JSON.parse(data) : INITIAL_DEMO_EVENTS;
      const sanitized = (Array.isArray(rawEvents) ? rawEvents : []).filter(
        (e) => !isPrivacyLeakingAlert({ ...e, isPrivateAdmin: false }) && (e as any)?.type !== 'customer_review'
      );
      if (Array.isArray(rawEvents) && sanitized.length !== rawEvents.length) {
        localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(sanitized));
      }
      const events = sanitized.filter((e) => includePrivateAdmin || !e.isPrivateAdmin);
      if (shipmentId) {
        return events
          .filter((e) => e.shipmentId === shipmentId)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      }
      return events.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch {
      return INITIAL_DEMO_EVENTS;
    }
  },

  saveEvent(event: ShipmentEvent): void {
    if (event.isPrivateAdmin || isPrivacyLeakingAlert(event)) {
      return;
    }
    const events = this.getEvents(undefined, true);
    // Prevent exact duplicates
    if (!events.some((e) => e.id === event.id)) {
      events.unshift(event);
      localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(events));
    }
  },

  getDeletedNotificationIds(): string[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.DELETED_NOTIFICATIONS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  markNotificationsDeleted(ids: string[]): void {
    try {
      if (!Array.isArray(ids) || ids.length === 0) return;
      const existing = new Set(this.getDeletedNotificationIds());
      ids.forEach((id) => existing.add(id));
      const trimmed = Array.from(existing).slice(-500);
      localStorage.setItem(STORAGE_KEYS.DELETED_NOTIFICATIONS, JSON.stringify(trimmed));
    } catch {}
  },

  getNotifications(shipmentId?: string): ShipmentNotification[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
      const rawNotifs: ShipmentNotification[] = data ? JSON.parse(data) : INITIAL_DEMO_NOTIFICATIONS;
      const deletedIds = new Set(this.getDeletedNotificationIds());
      const notifs = (Array.isArray(rawNotifs) ? rawNotifs : []).filter(
        (n) =>
          !isForbiddenDelayNotification(n) &&
          !isPrivacyLeakingAlert(n) &&
          (n as any)?.type !== 'review' &&
          !deletedIds.has(n.id)
      );
      if (Array.isArray(rawNotifs) && notifs.length !== rawNotifs.length) {
        localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifs));
      }
      if (shipmentId) {
        return notifs
          .filter((n) => n.shipmentId === shipmentId)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      }
      return notifs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch {
      return INITIAL_DEMO_NOTIFICATIONS.filter(
        (n) => !isForbiddenDelayNotification(n) && !isPrivacyLeakingAlert(n)
      );
    }
  },

  saveNotification(notification: ShipmentNotification): void {
    if (
      isForbiddenDelayNotification(notification) ||
      isPrivacyLeakingAlert(notification) ||
      (notification as any)?.type === 'review'
    ) {
      return;
    }
    const settings = this.getSettings();
    if (settings.notificationsEnabled === false) {
      return;
    }
    if (notification.shipmentId && notification.shipmentId !== 'global') {
      const targetShipment = this.getRawShipments().find((s) => s.id === notification.shipmentId);
      if (targetShipment?.silentNotifications === true) {
        return;
      }
    }
    const notifs = this.getNotifications();
    // Check id or notificationKey to avoid duplicate notifications
    if (
      notifs.some(
        (n) =>
          n.id === notification.id ||
          (notification.notificationKey && n.notificationKey === notification.notificationKey)
      )
    ) {
      return;
    }
    notifs.unshift(notification);
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifs));
  },

  addNotification(notification: ShipmentNotification): void {
    this.saveNotification(notification);
  },

  deleteNotification(id: string): boolean {
    const raw = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
    const list: ShipmentNotification[] = raw ? JSON.parse(raw) : this.getNotifications();
    const next = (Array.isArray(list) ? list : []).filter((n) => n.id !== id);
    this.markNotificationsDeleted([id]);
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(next));
    return next.length !== (Array.isArray(list) ? list.length : 0);
  },

  clearNotifications(mode: 'all' | 'privacy' = 'all', shipmentId?: string): number {
    const raw = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
    const list: ShipmentNotification[] = raw ? JSON.parse(raw) : this.getNotifications();
    const safeList = Array.isArray(list) ? list : [];
    const removedIds: string[] = [];
    const next = safeList.filter((n) => {
      if (shipmentId && n.shipmentId !== shipmentId) return true;
      const shouldRemove =
        mode === 'all' || isPrivacyLeakingAlert(n) || isForbiddenDelayNotification(n);
      if (shouldRemove) {
        removedIds.push(n.id);
        return false;
      }
      return true;
    });
    if (removedIds.length > 0) {
      this.markNotificationsDeleted(removedIds);
    }
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(next));
    return safeList.length - next.length;
  },

  markNotificationAsRead(id: string): void {
    const notifs = this.getNotifications();
    const updated = notifs.map((n) => (n.id === id ? { ...n, isRead: true } : n));
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(updated));
  },

  getSettings(): StoreSettings {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      const parsed = data ? JSON.parse(data) : DEFAULT_SETTINGS;
      const isLegacyName = !parsed.storeName || parsed.storeName === 'TOP STORE' || parsed.storeName === 'توب ستور';
      const normalizedStoreName = isLegacyName ? 'Darp' : parsed.storeName;
      const normalizedAnnouncement =
        typeof parsed.announcement === 'string'
          ? parsed.announcement.replace(/TOP STORE|توب ستور/g, 'Darp')
          : DEFAULT_SETTINGS.announcement;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        storeName: normalizedStoreName,
        announcement: normalizedAnnouncement,
        logoUrl: parsed.logoUrl || DEFAULT_SETTINGS.logoUrl || '/logo.png',
        requirePhoneVerification: parsed.requirePhoneVerification !== undefined ? parsed.requirePhoneVerification : true,
      };
    } catch {
      return DEFAULT_SETTINGS;
    }
  },

  saveSettings(settings: StoreSettings): void {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  },

  getCustomers(): Customer[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CUSTOMERS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveCustomer(customer: Customer): void {
    const customers = this.getCustomers();
    const cleanPhone = (customer.phone || '').replace(/[^\d]/g, '').slice(-9);
    const idx = customers.findIndex(
      (c) => c.id === customer.id || (cleanPhone && (c.phone || '').replace(/[^\d]/g, '').slice(-9) === cleanPhone)
    );
    if (idx >= 0) {
      customers[idx] = { ...customers[idx], ...customer };
    } else {
      customers.unshift(customer);
    }
    localStorage.setItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(customers));
  },

  saveAllCustomers(customers: Customer[]): void {
    if (!Array.isArray(customers)) return;
    localStorage.setItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(customers));
  },

  deleteCustomer(idOrPhone: string): void {
    const cleanTarget = (idOrPhone || '').replace(/[^\d]/g, '').slice(-9);
    const customers = this.getCustomers().filter((c) => {
      if (c.id === idOrPhone) return false;
      if (c.phone === idOrPhone) return false;
      const cPhoneClean = (c.phone || '').replace(/[^\d]/g, '').slice(-9);
      if (cleanTarget && cPhoneClean === cleanTarget) return false;
      return true;
    });
    localStorage.setItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(customers));
  },

  getAdminAuth(): AdminUser | null {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ADMIN_AUTH);
      if (data) {
        const parsed = JSON.parse(data);
        if (parsed && parsed.email?.toLowerCase() === 'mmjly099@gmail.com') {
          return parsed;
        }
      }
      return null;
    } catch {
      return null;
    }
  },

  setAdminAuth(user: AdminUser | null): void {
    if (user) {
      localStorage.removeItem('topstore_admin_explicit_logout');
      localStorage.setItem(STORAGE_KEYS.ADMIN_AUTH, JSON.stringify(user));
    } else {
      localStorage.setItem('topstore_admin_explicit_logout', 'true');
      localStorage.removeItem(STORAGE_KEYS.ADMIN_AUTH);
    }
  },

  getAdminCredentials(): AdminCredentials {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ADMIN_CREDENTIALS);
      if (data) {
        const parsed = JSON.parse(data);
        if (parsed.password === 'admin123') {
          parsed.password = 'masnaamasnaa';
          localStorage.setItem(STORAGE_KEYS.ADMIN_CREDENTIALS, JSON.stringify(parsed));
        }
        if (!parsed.email || parsed.email === 'admin@topstore.com') {
          parsed.email = 'mmjly099@gmail.com';
          localStorage.setItem(STORAGE_KEYS.ADMIN_CREDENTIALS, JSON.stringify(parsed));
        }
        return parsed;
      }
      return {
        email: 'mmjly099@gmail.com',
        password: 'masnaamasnaa',
        name: 'مدير نظام Darp',
      };
    } catch {
      return {
        email: 'mmjly099@gmail.com',
        password: 'masnaamasnaa',
        name: 'مدير نظام Darp',
      };
    }
  },

  saveAdminCredentials(credentials: AdminCredentials): void {
    localStorage.setItem(STORAGE_KEYS.ADMIN_CREDENTIALS, JSON.stringify(credentials));
  },

  // ==========================================
  // Invoices Management
  // ==========================================
  getInvoices(filters?: {
    customerId?: string;
    shipmentId?: string;
    trackingNumber?: string;
    agentId?: string;
    paymentStatus?: string;
    paymentMethod?: string;
    search?: string;
  }): DeliveryInvoice[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.INVOICES);
      let list: DeliveryInvoice[] = data ? JSON.parse(data) : INITIAL_DEMO_INVOICES;

      if (filters) {
        if (filters.customerId) {
          list = list.filter((i) => i.customerId === filters.customerId);
        }
        if (filters.shipmentId) {
          list = list.filter((i) => i.shipmentId === filters.shipmentId);
        }
        if (filters.trackingNumber) {
          list = list.filter(
            (i) => i.trackingNumber.trim().toUpperCase() === filters.trackingNumber!.trim().toUpperCase()
          );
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
          list = list.filter(
            (i) =>
              i.invoiceNumber.toLowerCase().includes(q) ||
              i.trackingNumber.toLowerCase().includes(q) ||
              (i.orderId && i.orderId.toLowerCase().includes(q)) ||
              i.customerName.toLowerCase().includes(q) ||
              i.customerPhone.includes(q) ||
              i.agentName.toLowerCase().includes(q)
          );
        }
      }

      return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch {
      return INITIAL_DEMO_INVOICES;
    }
  },

  getInvoiceById(id: string): DeliveryInvoice | undefined {
    const list = this.getInvoices();
    return list.find((i) => i.id === id || i.deliveryInvoiceId === id || i.invoiceNumber === id);
  },

  getInvoiceByShipmentId(shipmentId: string, phone?: string): DeliveryInvoice | undefined {
    const list = this.getInvoices();
    if (phone) {
      return list.find(
        (i) =>
          (i.shipmentId === shipmentId || i.trackingNumber === shipmentId) &&
          (arePhonesMatching(i.customerPhone, phone) || arePhonesMatching(i.recipientPhone, phone))
      );
    }
    return list.find((i) => i.shipmentId === shipmentId || i.trackingNumber === shipmentId);
  },

  getInvoicesByCustomerId(customerId: string): DeliveryInvoice[] {
    const list = this.getInvoices();
    return list.filter((i) => i.customerId === customerId);
  },

  saveInvoice(
    invoice: DeliveryInvoice,
    user?: { id: string; name: string }
  ): DeliveryInvoice {
    const invoices = this.getInvoices();
    const idx = invoices.findIndex((i) => i.id === invoice.id || i.invoiceNumber === invoice.invoiceNumber);

    const nowIso = new Date().toISOString();
    const updatedInvoice = {
      ...invoice,
      updatedAt: nowIso,
    };

    if (idx >= 0) {
      invoices[idx] = updatedInvoice;
    } else {
      invoices.unshift(updatedInvoice);
    }
    localStorage.setItem(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));

    // Also update shipment/customer delivery status cleanly when marked delivered
    if (invoice.deliveryStatus === 'delivered' && invoice.shipmentId) {
      const shipment = this.getShipmentById(invoice.shipmentId);
      if (shipment) {
        const subs = shipment.additionalCustomers || [];
        const targetCustId = (invoice as DeliveryInvoice & { targetCustomerId?: string }).targetCustomerId;
        const isPrimaryExplicit =
          targetCustId === 'primary' ||
          (Boolean(shipment.customerId) && targetCustId === shipment.customerId);
        const targetSub = !isPrimaryExplicit
          ? targetCustId
            ? subs.find((c) => c.id === targetCustId)
            : !arePhonesMatching(shipment.phone, invoice.customerPhone)
            ? subs.find(
                (c) =>
                  arePhonesMatching(c.phone, invoice.customerPhone) ||
                  arePhonesMatching(c.phone, invoice.recipientPhone)
              )
            : undefined
          : undefined;
        const isSubCustomerOnly = Boolean(targetSub && subs.length > 0);
        const deliveredAtIso = invoice.deliveryDate || nowIso;

        if (isSubCustomerOnly && targetSub) {
          shipment.additionalCustomers = subs.map((c) => {
            if (c.id !== targetSub.id) return c;
            return {
              ...c,
              isDelivered: true,
              status: 'completed',
              currentStageNumber: 8,
              currentStage: 'تم التسليم بنجاح',
              deliveryInvoiceId: invoice.id,
              deliveryDate: deliveredAtIso,
              isStageCustomized: true,
              excludeFromAutoSync: true,
              excludeReason: 'تم التسليم وإصدار فاتورة التسليم',
              stages: buildCustomerStagesFromStageNumber(
                shipment.stages,
                8,
                'completed',
                c.stages,
                deliveredAtIso,
                shipment.origin,
                c.orderLocation || c.deliveryAddress || shipment.destination,
                true
              ),
              updatedAt: nowIso,
            };
          });
          shipment.updatedAt = nowIso;
          this.saveShipment(shipment);
        } else {
          const deliveredLocation =
            shipment.orderLocation || shipment.destination || shipment.currentLocation;
          const rebuiltStages = buildCustomerStagesFromStageNumber(
            shipment.stages,
            8,
            'completed',
            shipment.stages,
            deliveredAtIso,
            shipment.origin,
            deliveredLocation,
            true
          );

          shipment.status = 'completed';
          shipment.currentStageNumber = 8;
          shipment.currentStage = 'تم التسليم بنجاح';
          shipment.currentLocation = deliveredLocation;
          shipment.deliveryInvoiceId = invoice.id;
          shipment.deliveredAt = deliveredAtIso;
          shipment.deliveryDate = deliveredAtIso;
          if (invoice.proofUrl) {
            shipment.deliveryInvoiceImage = invoice.proofUrl;
            shipment.proofOfDeliveryImage = invoice.proofUrl;
          }
          shipment.totalAmount = invoice.totalAmount;
          shipment.paidAmount = invoice.paidAmount;
          shipment.remainingAmount = invoice.remainingAmount;
          shipment.stages = rebuiltStages;
          if (subs.length > 0) {
            shipment.additionalCustomers = subs.map((ac) => {
              if (shouldSmartExcludeCustomer(ac).exclude) {
                return ac;
              }
              return {
                ...ac,
                isDelivered: true,
                status: 'completed',
                currentStageNumber: 8,
                currentStage: 'تم التسليم بنجاح',
                deliveryInvoiceId: ac.deliveryInvoiceId || invoice.id,
                deliveryDate: ac.deliveryDate || deliveredAtIso,
                stages: buildCustomerStagesFromStageNumber(
                  rebuiltStages,
                  8,
                  'completed',
                  ac.stages,
                  deliveredAtIso,
                  shipment.origin,
                  ac.orderLocation || ac.deliveryAddress || shipment.destination,
                  true
                ),
                updatedAt: nowIso,
              };
            });
          }
          shipment.updatedAt = nowIso;
          this.saveShipment(shipment);

          this.addEvent({
            id: `evt-del-${Date.now()}`,
            shipmentId: shipment.id,
            type: 'delivery',
            title: 'تم تسليم الطلب',
            description: `تم تسليم الطلب بنجاح بواسطة المندوب ${invoice.agentName}.`,
            stage: 'المرحلة 8: التوصيل إلى العميل',
            createdAt: nowIso,
            createdBy: user?.name || invoice.agentName,
          });

          if (!shipment.silentNotifications) {
            this.addNotification({
              id: `notif-del-${Date.now()}`,
              shipmentId: shipment.id,
              trackingNumber: shipment.trackingNumber,
              title: '🎉 تم تسليم طلبك',
              message: 'تم تسليم طلبك بنجاح. شكرًا لاختيارك Darp ❤️',
              type: 'delivery',
              createdAt: nowIso,
              isRead: false,
              notificationKey: `${shipment.id}_delivery_completed`,
            });
          }
        }
      }
    }

    // Add invoice created event
    if (invoice.shipmentId) {
      this.addEvent({
        id: `evt-inv-${Date.now()}`,
        shipmentId: invoice.shipmentId,
        type: 'delivery_invoice_created',
        title: 'تم إنشاء فاتورة تسليم',
        description: `تم إصدار فاتورة تسليم الطلب رقم (${invoice.invoiceNumber}) بمبلغ ${invoice.totalAmount.toLocaleString()} ريال.`,
        stage: 'المرحلة 8: التوصيل إلى العميل',
        createdAt: nowIso,
        createdBy: user?.name || invoice.agentName,
      });
    }

    // Add audit log
    this.addAuditLog(
      'delivery_invoice_created',
      'invoice',
      invoice.id,
      user?.name || invoice.agentName,
      `إصدار فاتورة تسليم برقم ${invoice.invoiceNumber} للشحنة ${invoice.trackingNumber}`
    );

    // Sync to backend asynchronously
    fetch('/api/invoices', {
      method: 'POST',
      headers: getStoredAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ ...updatedInvoice, user }),
    }).catch((err) => console.warn('Server sync invoice error:', err));

    return updatedInvoice;
  },

  // ==========================================
  // Agents Management
  // ==========================================
  getAgents(): DeliveryAgent[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.AGENTS);
      return data ? JSON.parse(data) : DEFAULT_DELIVERY_AGENTS;
    } catch {
      return DEFAULT_DELIVERY_AGENTS;
    }
  },

  saveAgent(agent: DeliveryAgent): DeliveryAgent {
    const list = this.getAgents();
    const idx = list.findIndex((a) => a.id === agent.id);
    if (idx >= 0) {
      list[idx] = agent;
    } else {
      list.push(agent);
    }
    localStorage.setItem(STORAGE_KEYS.AGENTS, JSON.stringify(list));
    fetch('/api/agents', {
      method: 'POST',
      headers: getStoredAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(agent),
    }).catch(() => {});
    return agent;
  },

  // ==========================================
  // Audit Logs
  // ==========================================
  getAuditLogs(): AuditLog[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.AUDIT_LOGS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  addAuditLog(
    action: string,
    targetType: 'shipment' | 'invoice' | 'customer' | 'settings',
    targetId: string,
    performedBy: string,
    details: string
  ): AuditLog {
    const list = this.getAuditLogs();
    const log: AuditLog = {
      id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      action,
      targetType,
      targetId,
      performedBy,
      details,
      timestamp: new Date().toISOString(),
    };
    list.unshift(log);
    localStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(list));
    return log;
  },

  // ==========================================
  // TOP POINTS Loyalty Engine Storage Methods
  // ==========================================
  getPointsLedger(customerIdOrPhone?: string): PointsLedgerEntry[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.POINTS_LEDGER);
      const list: PointsLedgerEntry[] = data ? JSON.parse(data) : INITIAL_DEMO_POINTS_LEDGER;
      if (!customerIdOrPhone) return list;
      const cleanPhone = customerIdOrPhone.replace(/\D/g, '').slice(-9);
      return list.filter((e) => {
        if (e.customerId === customerIdOrPhone) return true;
        if (cleanPhone && e.customerPhone) {
          const entryClean = e.customerPhone.replace(/\D/g, '').slice(-9);
          if (entryClean && (cleanPhone === entryClean || cleanPhone.endsWith(entryClean) || entryClean.endsWith(cleanPhone))) {
            return true;
          }
        }
        return false;
      });
    } catch {
      return INITIAL_DEMO_POINTS_LEDGER;
    }
  },

  savePointsLedgerEntry(entry: PointsLedgerEntry): PointsLedgerEntry {
    initializeStorage();
    const list = this.getPointsLedger();

    // Idempotency: check if identical referenceId already exists
    if (entry.referenceId) {
      const existing = list.find((e) => e.referenceId === entry.referenceId);
      if (existing) {
        return existing;
      }
    }

    list.unshift(entry);
    localStorage.setItem(STORAGE_KEYS.POINTS_LEDGER, JSON.stringify(list));

    // Update customer cached loyalty fields in LocalStore
    try {
      const customers = this.getCustomers();
      const cleanPhone = (entry.customerPhone || '').replace(/\D/g, '').slice(-9);
      const custIdx = customers.findIndex((c) => {
        if (c.id === entry.customerId) return true;
        if (cleanPhone && c.phone) {
          const cClean = c.phone.replace(/\D/g, '').slice(-9);
          if (cClean && (cleanPhone === cClean || cleanPhone.endsWith(cClean) || cClean.endsWith(cleanPhone))) {
            return true;
          }
        }
        return false;
      });

      if (custIdx >= 0) {
        const cust = customers[custIdx];
        const earned = entry.points > 0 ? entry.points : 0;
        const deducted = entry.points < 0 ? Math.abs(entry.points) : 0;
        cust.lifetimePoints = (cust.lifetimePoints || 0) + earned;
        cust.availablePoints = Math.max(0, (cust.availablePoints || 0) + entry.points);
        cust.usedPoints = (cust.usedPoints || 0) + deducted;
        cust.lastPointsActivityAt = entry.createdAt;
        this.saveCustomer(cust);
      }
    } catch (err) {
      console.warn('Could not update customer points cache:', err);
    }

    // Sync to backend asynchronously
    fetch('/api/loyalty/ledger', {
      method: 'POST',
      headers: getStoredAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(entry),
    }).catch(() => {});

    return entry;
  },

  cancelPointsLedgerEntry(id: string, reason: string, adminUser: string): boolean {
    initializeStorage();
    const list = this.getPointsLedger();
    const idx = list.findIndex((e) => e.id === id);
    if (idx === -1) return false;

    const entry = list[idx];
    if (entry.status === 'cancelled') return true;

    entry.status = 'cancelled';
    entry.reason = reason;
    localStorage.setItem(STORAGE_KEYS.POINTS_LEDGER, JSON.stringify(list));

    // Revert customer balance
    try {
      const customers = this.getCustomers();
      const cleanPhone = (entry.customerPhone || '').replace(/\D/g, '').slice(-9);
      const cust = customers.find((c) => {
        if (c.id === entry.customerId) return true;
        if (cleanPhone && c.phone) {
          const cClean = c.phone.replace(/\D/g, '').slice(-9);
          if (cClean && (cleanPhone === cClean || cleanPhone.endsWith(cClean) || cClean.endsWith(cleanPhone))) {
            return true;
          }
        }
        return false;
      });

      if (cust) {
        if (entry.points > 0) {
          cust.lifetimePoints = Math.max(0, (cust.lifetimePoints || 0) - entry.points);
          cust.availablePoints = Math.max(0, (cust.availablePoints || 0) - entry.points);
        } else if (entry.points < 0) {
          cust.usedPoints = Math.max(0, (cust.usedPoints || 0) - Math.abs(entry.points));
          cust.availablePoints = (cust.availablePoints || 0) + Math.abs(entry.points);
        }
        this.saveCustomer(cust);
      }
    } catch (err) {
      console.warn('Could not revert customer points:', err);
    }

    this.addAuditLog('points_transaction_cancelled', 'customer', entry.customerId, adminUser, `إلغاء حركة نقاط (${entry.points}) بسبب: ${reason}`);

    fetch(`/api/loyalty/ledger/${encodeURIComponent(id)}/cancel`, {
      method: 'PUT',
      headers: getStoredAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ reason, adminUser }),
    }).catch(() => {});

    return true;
  },

  getRewards(): LoyaltyReward[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.REWARDS);
      return data ? JSON.parse(data) : INITIAL_DEMO_REWARDS;
    } catch {
      return INITIAL_DEMO_REWARDS;
    }
  },

  saveReward(reward: LoyaltyReward): LoyaltyReward {
    initializeStorage();
    const list = this.getRewards();
    const idx = list.findIndex((r) => r.id === reward.id);
    if (idx >= 0) {
      list[idx] = reward;
    } else {
      list.push(reward);
    }
    localStorage.setItem(STORAGE_KEYS.REWARDS, JSON.stringify(list));

    fetch('/api/loyalty/rewards', {
      method: 'POST',
      headers: getStoredAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(reward),
    }).catch(() => {});

    return reward;
  },

  deleteReward(id: string): boolean {
    initializeStorage();
    const list = this.getRewards();
    const initialLen = list.length;
    const filtered = list.filter((r) => r.id !== id);
    if (filtered.length !== initialLen) {
      localStorage.setItem(STORAGE_KEYS.REWARDS, JSON.stringify(filtered));
      fetch(`/api/loyalty/rewards/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getStoredAdminHeaders(),
      }).catch(() => {});
      return true;
    }
    return false;
  },

  getRedemptions(customerIdOrPhone?: string): RewardRedemption[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.REDEMPTIONS);
      const list: RewardRedemption[] = data ? JSON.parse(data) : INITIAL_DEMO_REDEMPTIONS;
      if (!customerIdOrPhone) return list;
      const cleanPhone = customerIdOrPhone.replace(/\D/g, '').slice(-9);
      return list.filter((r) => {
        if (r.customerId === customerIdOrPhone) return true;
        if (cleanPhone && r.customerPhone) {
          const rClean = r.customerPhone.replace(/\D/g, '').slice(-9);
          if (rClean && (cleanPhone === rClean || cleanPhone.endsWith(rClean) || rClean.endsWith(cleanPhone))) {
            return true;
          }
        }
        return false;
      });
    } catch {
      return INITIAL_DEMO_REDEMPTIONS;
    }
  },

  saveRedemption(redemption: RewardRedemption): RewardRedemption {
    initializeStorage();
    const list = this.getRedemptions();
    const idx = list.findIndex((r) => r.id === redemption.id);
    if (idx >= 0) {
      list[idx] = redemption;
    } else {
      list.unshift(redemption);
    }
    localStorage.setItem(STORAGE_KEYS.REDEMPTIONS, JSON.stringify(list));

    // Increment reward redemption counter in rewards list
    const rewards = this.getRewards();
    const rIdx = rewards.findIndex((r) => r.id === redemption.rewardId);
    if (rIdx >= 0) {
      rewards[rIdx].totalRedeemedCount = (rewards[rIdx].totalRedeemedCount || 0) + 1;
      localStorage.setItem(STORAGE_KEYS.REWARDS, JSON.stringify(rewards));
    }

    fetch('/api/loyalty/redemptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(redemption),
    }).catch(() => {});

    return redemption;
  },

  getReferrals(referrerCodeOrPhone?: string): CustomerReferral[] {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.REFERRALS);
      const list: CustomerReferral[] = data ? JSON.parse(data) : INITIAL_DEMO_REFERRALS;
      if (!referrerCodeOrPhone) return list;
      const cleanPhone = referrerCodeOrPhone.replace(/\D/g, '').slice(-9);
      return list.filter((r) => {
        if (r.referrerCode === referrerCodeOrPhone) return true;
        if (cleanPhone && r.referrerPhone) {
          const rClean = r.referrerPhone.replace(/\D/g, '').slice(-9);
          if (rClean && (cleanPhone === rClean || cleanPhone.endsWith(rClean) || rClean.endsWith(cleanPhone))) {
            return true;
          }
        }
        return false;
      });
    } catch {
      return INITIAL_DEMO_REFERRALS;
    }
  },

  saveReferral(referral: CustomerReferral): CustomerReferral {
    initializeStorage();
    const list = this.getReferrals();
    const idx = list.findIndex((r) => r.id === referral.id);
    if (idx >= 0) {
      list[idx] = referral;
    } else {
      list.unshift(referral);
    }
    localStorage.setItem(STORAGE_KEYS.REFERRALS, JSON.stringify(list));

    fetch('/api/loyalty/referrals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(referral),
    }).catch(() => {});

    return referral;
  },

  getLoyaltySettings(): LoyaltySettings {
    initializeStorage();
    try {
      const data = localStorage.getItem(STORAGE_KEYS.LOYALTY_SETTINGS);
      if (data) {
        const parsed = JSON.parse(data);
        return {
          ...DEFAULT_LOYALTY_SETTINGS,
          ...parsed,
          pointsCalculationMode: parsed.pointsCalculationMode || 'per_piece',
          pointsPerPiece: parsed.pointsPerPiece !== undefined ? parsed.pointsPerPiece : 100,
        };
      }
      return DEFAULT_LOYALTY_SETTINGS;
    } catch {
      return DEFAULT_LOYALTY_SETTINGS;
    }
  },

  saveLoyaltySettings(settings: LoyaltySettings): LoyaltySettings {
    initializeStorage();
    localStorage.setItem(STORAGE_KEYS.LOYALTY_SETTINGS, JSON.stringify(settings));

    fetch('/api/loyalty/settings', {
      method: 'PUT',
      headers: getStoredAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(settings),
    }).catch(() => {});

    return settings;
  },
};
