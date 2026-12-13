import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Package,
  Search,
  Sparkles,
  ArrowRight,
  RotateCcw,
  AlertCircle,
  Phone,
  MessageSquare,
  Instagram,
  Heart,
  AlertTriangle,
  Bot,
  Lock,
  FileText,
  CheckCircle2,
  Layers,
  ShieldCheck,
  BookOpen,
} from 'lucide-react';
import { Header } from './components/Header';
import { BottomNavigation, BottomNavTabType } from './components/BottomNavigation';
import { TrackingSearch } from './components/TrackingSearch';
import { ShipmentHeader } from './components/ShipmentHeader';
import { ProgressSection } from './components/ProgressSection';
import { JourneyStations } from './components/JourneyStations';
import { Timeline } from './components/Timeline';
import { ShipmentEventHistory } from './components/ShipmentEventHistory';
import { SystemGuideModalPropsFallback, LazyViewFallback } from './components/LazyViewFallback';
import { LazyViewErrorBoundary } from './components/LazyViewErrorBoundary';
import { retryDynamicImport } from './utils/lazyWithRetry';
import { OfflineStatusBanner } from './components/OfflineStatusBanner';
import { ShipmentDetailsSkeleton } from './components/Skeletons/ShipmentDetailsSkeleton';

// B2 Code Splitting: Load heavy views, Leaflet map, Recharts admin dashboard & modals on demand
const RouteMap = lazy(() =>
  retryDynamicImport(() =>
    import('./components/RouteMap').then((m) => ({ default: m.RouteMap }))
  )
);
const MyShipmentsView = lazy(() =>
  retryDynamicImport(() =>
    import('./components/MyShipments/MyShipmentsView').then((m) => ({
      default: m.MyShipmentsView,
    }))
  )
);
const CustomerServiceView = lazy(() =>
  retryDynamicImport(() =>
    import('./components/CustomerService/CustomerServiceView').then((m) => ({
      default: m.CustomerServiceView,
    }))
  )
);
const NotificationsModal = lazy(() =>
  retryDynamicImport(() =>
    import('./components/NotificationsModal').then((m) => ({ default: m.NotificationsModal }))
  )
);
const AIAssistantModal = lazy(() =>
  retryDynamicImport(() =>
    import('./components/AIAssistantModal').then((m) => ({ default: m.AIAssistantModal }))
  )
);
const ExpediteShipmentModal = lazy(() =>
  retryDynamicImport(() =>
    import('./components/ExpediteShipmentModal').then((m) => ({
      default: m.ExpediteShipmentModal,
    }))
  )
);
const AdminLoginModal = lazy(() =>
  retryDynamicImport(() =>
    import('./components/Admin/AdminLoginModal').then((m) => ({ default: m.AdminLoginModal }))
  )
);
const AdminDashboard = lazy(() =>
  retryDynamicImport(() =>
    import('./components/Admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
  )
);
const SystemGuideModal = lazy(() =>
  retryDynamicImport(() =>
    import('./components/SystemGuideModal').then((m) => ({ default: m.SystemGuideModal }))
  )
);
import { TrackingAPI, cleanPhoneNumber, isPhoneMatching } from './services/api';
import { FirebaseStore } from './services/firebase';
import {
  hasShipmentContentChanged,
  mergeShipmentsSafely,
} from './services/firestoreSyncHub';
import { LocalStore } from './services/storage';
import {
  evaluateShipmentStatus,
  resolveEffectiveShipmentForCustomer,
  isForbiddenDelayNotification,
  isPrivacyLeakingAlert,
  filterNotificationsForCustomer,
} from './utils/stageEngine';
import { AdminUser, Shipment, ShipmentCustomer, ShipmentEvent, ShipmentNotification, StoreSettings } from './types';
import { DEFAULT_SETTINGS, DEFAULT_STAGE_CONFIG } from './data/initialData';

export const App: React.FC = () => {
  // Customer Login / Phone State
  const [customerPhone, setCustomerPhone] = useState<string>(() => {
    try {
      return localStorage.getItem('topstore_customer_phone') || '';
    } catch {
      return '';
    }
  });

  // Associated shipments for the active customer
  const [associatedShipments, setAssociatedShipments] = useState<Shipment[]>([]);
  // All system shipments (only populated for authenticated admin)
  const [allShipments, setAllShipments] = useState<Shipment[]>(() => {
    try {
      return TrackingAPI.getCurrentAdmin() ? LocalStore.getShipments() || [] : [];
    } catch {
      return [];
    }
  });
  const [customerShipments, setCustomerShipments] = useState<Shipment[]>([]);
  // Dark Mode State (persisted in localStorage)
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('topstore_dark_mode');
    if (saved !== null) {
      return saved === 'true';
    }
    return false;
  });

  // Navigation & View State
  const [currentView, setCurrentView] = useState<'search' | 'details' | 'my_shipments' | 'customer_service' | 'admin'>('search');
  const [bottomNavTab, setBottomNavTab] = useState<BottomNavTabType>('home');

  // Search & Active Shipment State
  const [activeShipment, setActiveShipment] = useState<Shipment | null>(null);
  const [matchedCustomer, setMatchedCustomer] = useState<ShipmentCustomer | null>(null);
  const [activeEvents, setActiveEvents] = useState<ShipmentEvent[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [initialTracking, setInitialTracking] = useState<string>('');
  const [initialPhone, setInitialPhone] = useState<string>('');

  // App-wide Data (initialized from cache immediately for 0ms startup)
  const [notifications, setNotifications] = useState<ShipmentNotification[]>(() => {
    try {
      return LocalStore.getNotifications() || [];
    } catch {
      return [];
    }
  });
  const [settings, setSettings] = useState<StoreSettings>(() => {
    try {
      return LocalStore.getSettings() || DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [adminUser, setAdminUser] = useState<AdminUser | null>(() => {
    try {
      return TrackingAPI.getCurrentAdmin() || null;
    } catch {
      return null;
    }
  });

  // Modals & States
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isAIAssistantOpen, setIsAIAssistantOpen] = useState(false);
  const [hasOpenedAI, setHasOpenedAI] = useState(false);
  const [isExpediteModalOpen, setIsExpediteModalOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshFeedback, setRefreshFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isAIAssistantOpen && !hasOpenedAI) {
      setHasOpenedAI(true);
    }
  }, [isAIAssistantOpen, hasOpenedAI]);

  // Secret footer multiple-taps detection to open admin login
  const footerClicksRef = useRef<number[]>([]);
  const handleSecretFooterClick = () => {
    if (!adminUser) {
      const now = Date.now();
      footerClicksRef.current = [...footerClicksRef.current.filter((t) => now - t < 2500), now];
      if (footerClicksRef.current.length >= 3) {
        footerClicksRef.current = [];
        setIsAdminLoginOpen(true);
      }
    }
  };

  // Apply dark mode class to documentElement
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('topstore_dark_mode', 'true');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('topstore_dark_mode', 'false');
    }
  }, [isDarkMode]);

  const handleToggleDarkMode = () => {
    setIsDarkMode((prev) => !prev);
  };

  const customerPhoneRef = useRef(customerPhone);
  useEffect(() => {
    customerPhoneRef.current = customerPhone;
  }, [customerPhone]);

  const adminUserRef = useRef(adminUser);
  useEffect(() => {
    adminUserRef.current = adminUser;
  }, [adminUser]);

  const currentViewRef = useRef(currentView);
  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  const activeShipmentRef = useRef(activeShipment);
  useEffect(() => {
    activeShipmentRef.current = activeShipment;
  }, [activeShipment]);

  // Initial Load: Fast Non-Blocking Parallel Background Synchronization (Admin-gated for full dataset)
  useEffect(() => {
    const scopePhone = customerPhoneRef.current;
    TrackingAPI.getSettings().then((appSettings) => {
      if (appSettings) setSettings(appSettings);
    }).catch(() => {});

    TrackingAPI.getNotifications(
      undefined,
      !adminUserRef.current && scopePhone ? { phone: scopePhone } : undefined
    ).then((appNotifs) => {
      if (Array.isArray(appNotifs)) setNotifications(appNotifs);
    }).catch(() => {});

    if (adminUserRef.current) {
      TrackingAPI.ensureServerAdminSession()
        .then((verified) => {
          if (!verified) {
            setAdminUser(null);
            return [];
          }
          setAdminUser(verified);
          return TrackingAPI.getAllShipments();
        })
        .then((shipmentsList) => {
          if (Array.isArray(shipmentsList) && shipmentsList.length > 0) {
            setAllShipments(shipmentsList);
          }
        })
        .catch(() => {});
    }
  }, []);

  // Declaratively keep matchedCustomer synchronized whenever activeShipment updates
  // (avoids illegal setState inside setActiveShipment updaters and covers all sync paths).
  useEffect(() => {
    if (!activeShipment) return;
    setMatchedCustomer((prevCust) => {
      if (!prevCust) return null;
      if (prevCust.id === 'primary' || (Boolean(activeShipment.customerId) && prevCust.id === activeShipment.customerId)) {
        return {
          ...prevCust,
          name: activeShipment.customerName,
          phone: activeShipment.phone,
          orderLocation: activeShipment.orderLocation || activeShipment.destination,
          deliveryAddress: activeShipment.orderLocation || activeShipment.destination,
          shipmentSource: activeShipment.shipmentSource || activeShipment.orderWebsite,
          orderWebsite: activeShipment.orderWebsite || activeShipment.shipmentSource,
          customerOrderNumber: activeShipment.customerOrderNumber || activeShipment.orderNumber,
          itemsCount: activeShipment.piecesCount,
          totalAmount: activeShipment.totalAmount ?? activeShipment.originalOrderPrice,
          paidAmount: activeShipment.paidAmount,
          remainingAmount: activeShipment.remainingAmount,
          orderDate: activeShipment.orderDate,
          currentStageNumber: activeShipment.currentStageNumber,
          currentStage: activeShipment.currentStage,
          status: activeShipment.status,
          isDelivered: activeShipment.status === 'completed',
          deliveryDate: activeShipment.deliveryDate || activeShipment.deliveredAt,
          stages: activeShipment.stages,
        };
      }
      const freshSub = activeShipment.additionalCustomers?.find(
        (c) => c.id === prevCust.id || isPhoneMatching(c.phone, prevCust.phone)
      );
      if (freshSub) {
        const custStageNum = Math.max(
          1,
          Math.min(8, Number(freshSub.currentStageNumber || activeShipment.currentStageNumber || 1))
        );
        const stageCfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === custStageNum);
        const rawCustStatus = freshSub.status;
        const isCustDelivered = Boolean(
          freshSub.isDelivered ||
            rawCustStatus === 'completed' ||
            (custStageNum >= 8 &&
              rawCustStatus !== 'paused' &&
              rawCustStatus !== 'delayed' &&
              rawCustStatus !== 'current')
        );
        const custStatus = isCustDelivered
          ? ('completed' as const)
          : rawCustStatus && rawCustStatus !== 'completed'
          ? rawCustStatus
          : activeShipment.status === 'completed'
          ? ('current' as const)
          : activeShipment.status || ('current' as const);
        const trimmedName = freshSub.currentStage?.trim();
        const pointsElsewhere = Boolean(
          trimmedName &&
            DEFAULT_STAGE_CONFIG.some(
              (cfg) => cfg.stageName === trimmedName && cfg.stageNumber !== custStageNum
            )
        );
        return {
          ...prevCust,
          ...freshSub,
          currentStageNumber: custStageNum,
          currentStage: isCustDelivered
            ? 'تم التسليم بنجاح'
            : !pointsElsewhere && trimmedName && trimmedName !== 'تم التسليم بنجاح'
            ? trimmedName
            : stageCfg?.stageName || activeShipment.currentStage,
          status: custStatus,
          isDelivered: isCustDelivered,
          stages: freshSub.stages && freshSub.stages.length > 0 ? freshSub.stages : prevCust.stages,
        };
      }
      return prevCust;
    });
  }, [activeShipment]);

  // B4-B Phase 9B (On-Demand): Do NOT auto-fetch customer shipments on app mount.
  // Shipments are loaded strictly when the customer opens "شحناتي" or explicitly logs in by phone.
  useEffect(() => {
    if (!customerPhone) {
      setCustomerShipments([]);
    }
  }, [customerPhone]);

  // Real-time Cloud Synchronization via Firebase Firestore (Admin only)
  useEffect(() => {
    if (!adminUser) {
      return;
    }
    // Subscribes to the single shared bounded onSnapshot hub (zero duplicate listeners, zero writes)
    const unsubscribe = FirebaseStore.subscribeToShipments((cloudShipments) => {
      if (Array.isArray(cloudShipments)) {
        const deletedIds = LocalStore.getDeletedShipmentIds();
        const localList = LocalStore.getShipments();
        const filtered = mergeShipmentsSafely(localList, cloudShipments, deletedIds);
        LocalStore.saveShipments(filtered);
        setAllShipments(filtered);
        TrackingAPI.invalidateCustomerShipmentsCache();

        const currentCustPhone = customerPhoneRef.current;
        if (currentCustPhone && currentViewRef.current === 'my_shipments') {
          TrackingAPI.getShipmentsByPhone(currentCustPhone, { force: true, compact: true })
            .then((res) => {
              if (res.success) setCustomerShipments(res.shipments);
            })
            .catch(() => {});
        }

        setActiveShipment((prev) => {
          if (!prev) return null;
          if (deletedIds.includes(prev.id)) return null;
          const fresh = filtered.find(
            (s) => s.id === prev.id || s.trackingNumber.toUpperCase() === prev.trackingNumber.toUpperCase()
          );
          if (fresh) {
            if (fresh.currentStageNumber !== prev.currentStageNumber || fresh.updatedAt !== prev.updatedAt) {
              TrackingAPI.getEvents(fresh.id).then((evts) => setActiveEvents(evts)).catch(() => {});
            }
            return fresh;
          }
          return prev;
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [adminUser]);

  // Periodic background sync (60s when visible) + throttled focus/visibility refresh (min 15s gap)
  useEffect(() => {
    let lastRunAt = 0;
    let inFlight = false;
    const MIN_GAP_MS = 15000;

    const runBackgroundSync = () => {
      if (inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastRunAt < MIN_GAP_MS) return;
      lastRunAt = now;
      inFlight = true;
      setTimeout(() => { inFlight = false; }, 1000);
      TrackingAPI.getSettings().then(setSettings).catch(() => {});

      const currentPhone = customerPhoneRef.current;
      TrackingAPI.getNotifications(
        undefined,
        !adminUserRef.current && currentPhone ? { phone: currentPhone } : undefined
      )
        .then(setNotifications)
        .catch(() => {});

      if (adminUserRef.current) {
        TrackingAPI.triggerAutoTransitionCheck()
          .then((autoRes) => {
            if (autoRes && autoRes.updatedCount > 0) {
              setAllShipments(autoRes.shipments);
            }
          })
          .catch(() => {});

        // Admin live shipments arrive via the single centralized onSnapshot hub (no redundant syncWithServer poll)
      } else if (currentPhone && currentViewRef.current === 'my_shipments') {
        // B4-B Phase 9B: Only refresh customer shipments while the customer is actively on "شحناتي"
        TrackingAPI.getShipmentsByPhone(currentPhone, { compact: true })
          .then((res) => {
            if (res.success) setCustomerShipments(res.shipments);
          })
          .catch(() => {});
      }
    };

    const interval = setInterval(runBackgroundSync, 60000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runBackgroundSync();
      }
    };
    window.addEventListener('focus', runBackgroundSync);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', runBackgroundSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Live real-time ticker for active shipment when user is watching the shipment details
  useEffect(() => {
    if (
      currentView !== 'details' ||
      !activeShipment ||
      activeShipment.status === 'completed' ||
      activeShipment.controlMode === 'manual' ||
      activeShipment.controlMode === 'paused'
    ) {
      return;
    }

    const checkCurrentShipment = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const currentSettings = LocalStore.getSettings() || undefined;
      const res = evaluateShipmentStatus(activeShipment, currentSettings);
      if (res.hasChanged) {
        setActiveShipment(res.updatedShipment);
        LocalStore.saveShipment(res.updatedShipment);
        const visibleEvts = (res.events && res.events.length > 0 ? res.events : res.newEvent ? [res.newEvent] : []).filter(
          (e) => !e.isPrivateAdmin && !isPrivacyLeakingAlert(e)
        );
        if (visibleEvts.length > 0) {
          visibleEvts.forEach((e) => LocalStore.saveEvent(e));
          setActiveEvents((prev) => [...visibleEvts, ...prev]);
        }
        if (currentSettings?.notificationsEnabled !== false && !activeShipment.silentNotifications) {
          if (res.notifications && res.notifications.length > 0) {
            res.notifications.forEach((n) => LocalStore.saveNotification(n));
            setNotifications((prev) => [...res.notifications!, ...prev]);
          } else if (res.newNotification) {
            LocalStore.saveNotification(res.newNotification);
            setNotifications((prev) => [res.newNotification!, ...prev]);
          }
        }
        // Skip redundant writes if meaningful shipment content did not actually change
        if (hasShipmentContentChanged(activeShipment, res.updatedShipment)) {
          if (!FirebaseStore.isQuotaCooldownActive()) {
            FirebaseStore.saveShipment(res.updatedShipment).catch(() => {});
          }
          if (adminUserRef.current?.token) {
            fetch(`/api/shipments/${encodeURIComponent(res.updatedShipment.id)}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${adminUserRef.current.token}`,
              },
              body: JSON.stringify(res.updatedShipment),
            }).catch(() => {});
          }
        }
      }
    };

    const liveInterval = setInterval(checkCurrentShipment, 15000);
    return () => clearInterval(liveInterval);
  }, [
    currentView,
    activeShipment?.id,
    activeShipment?.currentStageNumber,
    activeShipment?.status,
    activeShipment?.controlMode,
  ]);

  // Detect Admin URL Route (#admin, /admin, ?admin)
  useEffect(() => {
    const handleUrlRoute = () => {
      if (typeof window === 'undefined') return;
      const hash = (window.location.hash || '').toLowerCase();
      const pathname = (window.location.pathname || '').toLowerCase();
      const search = (window.location.search || '').toLowerCase();
      const isAdminRoute =
        hash === '#admin' ||
        hash.startsWith('#admin') ||
        pathname === '/admin' ||
        pathname.startsWith('/admin') ||
        search.includes('admin');

      if (isAdminRoute) {
        const savedAdmin = TrackingAPI.getCurrentAdmin();
        if (savedAdmin) {
          setAdminUser(savedAdmin);
          setCurrentView('admin');
        } else {
          // Keep current view clean for visitors and open login prompt only
          setIsAdminLoginOpen(true);
        }
      }

      // Direct tracking link detection: ?tracking=...&phone=... (& optional orderId / customerId)
      const urlParams = new URLSearchParams(window.location.search);
      const trackingParam = urlParams.get('tracking') || urlParams.get('t') || urlParams.get('track') || '';
      const phoneParam = urlParams.get('phone') || urlParams.get('p') || '';
      const orderIdParam = urlParams.get('orderId') || urlParams.get('order') || undefined;
      const customerIdParam = urlParams.get('customerId') || undefined;

      if (trackingParam) setInitialTracking(trackingParam);
      if (phoneParam) setInitialPhone(phoneParam);

      if (trackingParam && phoneParam) {
        TrackingAPI.verifyShipment(trackingParam, phoneParam, {
          orderId: orderIdParam,
          customerId: customerIdParam,
        })
          .then(async (result) => {
            if (result.success && result.shipment) {
              setSearchError(null);
              setActiveShipment(result.shipment);
              setMatchedCustomer(result.matchedCustomer || null);
              const events = result.events || (await TrackingAPI.getEvents(result.shipment.id));
              setActiveEvents(events);
              setCurrentView('details');
              setBottomNavTab('home');
            } else if (result.error) {
              setSearchError(result.error);
              setActiveShipment(null);
              setMatchedCustomer(null);
              setCurrentView('search');
            }
          })
          .catch(() => {});
      }
    };

    handleUrlRoute();
    const handleKeyDown = (e: KeyboardEvent) => {
      // Secret owner shortcut: Ctrl+Shift+A / Cmd+Shift+A / Alt+A opens Admin Login
      if (
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'A' || e.key === 'a')) ||
        (e.altKey && (e.key === 'A' || e.key === 'a' || e.key === 'ش'))
      ) {
        e.preventDefault();
        const currentAdmin = adminUserRef.current || TrackingAPI.getCurrentAdmin();
        if (currentAdmin) {
          setCurrentView('admin');
          window.scrollTo(0, 0);
        } else {
          setIsAdminLoginOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('hashchange', handleUrlRoute);
    window.addEventListener('popstate', handleUrlRoute);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('hashchange', handleUrlRoute);
      window.removeEventListener('popstate', handleUrlRoute);
    };
  }, []);

  // Active shipment detail refresh pulse (60s when visible, throttled on focus)
  // Keyed on activeShipment?.id (not object ref) so updates don't reset the throttle window.
  useEffect(() => {
    const activeId = activeShipment?.id;
    if (!activeId) {
      return;
    }
    let lastSyncAt = 0;
    let inFlight = false;
    const MIN_GAP_MS = 15000;

    const syncShipments = async () => {
      const currentShip = activeShipmentRef.current;
      if (!currentShip || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSyncAt < MIN_GAP_MS) return;
      lastSyncAt = now;
      inFlight = true;

      try {
        if (adminUserRef.current) {
          const fresh = await TrackingAPI.getShipmentById(currentShip.id);
          if (
            fresh &&
            (fresh.currentStageNumber !== currentShip.currentStageNumber ||
              fresh.status !== currentShip.status ||
              fresh.updatedAt !== currentShip.updatedAt ||
              JSON.stringify(fresh.additionalCustomers) !== JSON.stringify(currentShip.additionalCustomers))
          ) {
            setActiveShipment(fresh);
            const evts = await TrackingAPI.getEvents(fresh.id);
            setActiveEvents(evts);
          }
        } else {
          const scopePhone = matchedCustomer?.phone || currentShip.phone || customerPhoneRef.current;
          if (scopePhone) {
            const verifyRes = await TrackingAPI.verifyShipment(currentShip.trackingNumber, scopePhone, {
              orderId: matchedCustomer?.orderId || currentShip.orderId,
              customerId: matchedCustomer?.id || currentShip.customerId,
            });
            if (verifyRes.success && verifyRes.shipment) {
              const fresh = verifyRes.shipment;
              if (
                fresh.currentStageNumber !== currentShip.currentStageNumber ||
                fresh.status !== currentShip.status ||
                fresh.updatedAt !== currentShip.updatedAt
              ) {
                setActiveShipment(fresh);
                setMatchedCustomer(verifyRes.matchedCustomer || null);
                if (verifyRes.events) setActiveEvents(verifyRes.events);
              }
            }
          }
        }
      } catch {
        // Silent background catch
      } finally {
        inFlight = false;
      }
    };

    const intervalId = setInterval(syncShipments, 60000);
    window.addEventListener('focus', syncShipments);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', syncShipments);
    };
  }, [activeShipment?.id, matchedCustomer?.phone, matchedCustomer?.id, matchedCustomer?.orderId]);

  // Synchronize associated shipments and loyalty balance for the verified customer
  useEffect(() => {
    const phoneToQuery = matchedCustomer?.phone || activeShipment?.phone || customerPhone;
    if (!phoneToQuery) {
      setAssociatedShipments([]);
      return;
    }

    // B4-B Phase 9B (On-Demand): Populate associated shipments from already-loaded state only (0 extra reads)
    if (customerShipments.length > 0) {
      setAssociatedShipments(customerShipments.filter((s) => s.id !== activeShipment?.id));
    } else {
      setAssociatedShipments([]);
    }
  }, [activeShipment?.id, customerShipments]);

  // Secure Shipment Search
  const handleSearch = async (trackingNumber: string, phone: string) => {
    setIsSearching(true);
    setSearchError(null);

    try {
      const result = await TrackingAPI.verifyShipment(trackingNumber, phone);
      if (result.success && result.shipment) {
        const cleanPh = cleanPhoneNumber(phone);
        if (cleanPh) {
          setCustomerPhone(cleanPh);
          try {
            localStorage.setItem('topstore_customer_phone', cleanPh);
            localStorage.setItem('topstore_my_shipments_phone', cleanPh);
          } catch {}
        }

        setActiveShipment(result.shipment);
        setMatchedCustomer(result.matchedCustomer || null);
        const events =
          result.events ||
          (await TrackingAPI.getEvents(result.shipment.id).catch(() => []));
        setActiveEvents(events);
        
        // Fetch strictly scoped shipment notifications
        const notifs =
          result.notifications ||
          (await TrackingAPI.getNotifications(result.shipment.id, {
            phone: result.matchedCustomer?.phone || cleanPh || result.shipment.phone,
            orderId: result.matchedOrder?.orderId || result.matchedCustomer?.orderId || result.shipment.orderId,
            customerId: result.matchedCustomer?.id || result.shipment.customerId,
          }).catch(() => []));
        if (notifs.length > 0) {
          setNotifications(notifs);
        }

        setCurrentView('details');
        setBottomNavTab('home');
        window.scrollTo(0, 0);
      } else {
        setSearchError(result.error || 'لم يتم العثور على الشحنة. تأكد من صحة رقم الشحنة ورقم الهاتف.');
      }
    } catch (err: any) {
      setSearchError(err.message || 'تعذر إتمام البحث عن الشحنة حالياً. يرجى المحاولة مرة أخرى.');
    } finally {
      setIsSearching(false);
    }
  };

  // Direct login with Phone Number (دخول برقم الهاتف لعرض الشحنات والمكافآت)
  const handleLoginWithPhone = async (phoneToLogin: string) => {
    setIsSearching(true);
    setSearchError(null);

    try {
      const cleaned = cleanPhoneNumber(phoneToLogin);
      if (!cleaned || cleaned.length < 5) {
        setSearchError('يرجى إدخال رقم هاتف صحيح مكون من 6 أرقام على الأقل.');
        return;
      }

      const res = await TrackingAPI.getShipmentsByPhone(cleaned);
      if (!res.success) {
        setSearchError(
          res.error || 'تعذر الاتصال بالخادم حالياً، يرجى المحاولة مرة أخرى.'
        );
        return;
      }
      if (!res.shipments || res.shipments.length === 0) {
        setSearchError('لم يتم العثور على أي شحنات أو طلبات مسجلة بهذا الرقم. يرجى التأكد من الرقم أو استخدام خيار "تتبع برقم الشحنة".');
        return;
      }

      setCustomerPhone(res.phone);
      try {
        localStorage.setItem('topstore_customer_phone', res.phone);
        localStorage.setItem('topstore_my_shipments_phone', res.phone);
      } catch {}

      if (res.shipments.length === 1) {
        await handleSelectShipmentFromList(res.shipments[0]);
      } else {
        setCurrentView('my_shipments');
        setBottomNavTab('my_shipments');
        window.scrollTo(0, 0);
      }
    } catch (err: any) {
      setSearchError(err.message || 'حدث خطأ أثناء تسجيل الدخول بالهاتف.');
    } finally {
      setIsSearching(false);
    }
  };

  // Customer logout (الخروج والعودة لواجهة تسجيل الدخول)
  const handleCustomerLogout = () => {
    if (customerPhone) {
      TrackingAPI.invalidateCustomerShipmentsCache(customerPhone);
    }
    setCustomerPhone('');
    setCustomerShipments([]);
    setActiveShipment(null);
    setMatchedCustomer(null);
    setAssociatedShipments([]);
    try {
      localStorage.removeItem('topstore_customer_phone');
      localStorage.removeItem('topstore_my_shipments_phone');
    } catch {}
    setCurrentView('search');
    setBottomNavTab('home');
    window.scrollTo(0, 0);
  };

  // Select shipment from My Shipments view
  const handleSelectShipmentFromList = async (shipment: Shipment) => {
    setActiveShipment(shipment);
    setIsRefreshing(true);

    // Auto-match customer if consolidated shipment (respecting multi-order orderId on same phone)
    const effectivePhone = customerPhone || shipment.phone;
    const targetOrderId = shipment.orderId || shipment.orders?.[0]?.orderId;
    let resolvedMatch: ShipmentCustomer | null = null;
    if (shipment.additionalCustomers && shipment.additionalCustomers.length > 0) {
      const matchingSubs = effectivePhone
        ? shipment.additionalCustomers.filter((c) => isPhoneMatching(c.phone, effectivePhone))
        : [];
      if (targetOrderId) {
        resolvedMatch =
          matchingSubs.find(
            (c) =>
              c.orderId === targetOrderId ||
              c.customerOrderNumber === shipment.customerOrderNumber
          ) || null;
      }
      if (!resolvedMatch && effectivePhone && !isPhoneMatching(shipment.phone, effectivePhone)) {
        resolvedMatch = matchingSubs[0] || null;
      }
    }
    setMatchedCustomer(resolvedMatch);

    const scopedOrderId = resolvedMatch?.orderId || targetOrderId;
    const scopedCustomerId = resolvedMatch?.id || shipment.customerId;

    try {
      const events = await TrackingAPI.getEvents(shipment.id);
      const filteredEvents = scopedOrderId
        ? events.filter((e) => !e.orderId || e.orderId === scopedOrderId)
        : events;
      setActiveEvents(filteredEvents);
      const notifs = await TrackingAPI.getNotifications(shipment.id, {
        phone: effectivePhone,
        orderId: scopedOrderId,
        customerId: scopedCustomerId,
      });
      if (notifs.length > 0) {
        setNotifications((prev) => {
          const others = prev.filter((n) => n.shipmentId !== shipment.id);
          return [...notifs, ...others];
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsRefreshing(false);
    }

    setCurrentView('details');
    setBottomNavTab('home');
    window.scrollTo(0, 0);
  };

  // Refresh active shipment data (تحديث البيانات اللحظي)
  const handleRefreshShipment = async () => {
    if (!activeShipment) return;
    setIsRefreshing(true);
    try {
      let updated: Shipment | null = null;
      if (adminUser) {
        updated = await TrackingAPI.refreshShipmentData(activeShipment.id);
      } else {
        const scopePhone = matchedCustomer?.phone || activeShipment.phone || customerPhone;
        const verifyRes = await TrackingAPI.verifyShipment(activeShipment.trackingNumber, scopePhone, {
          orderId: matchedCustomer?.orderId || activeShipment.orderId,
          customerId: matchedCustomer?.id || activeShipment.customerId,
        });
        if (verifyRes.success && verifyRes.shipment) {
          updated = verifyRes.shipment;
          setMatchedCustomer(verifyRes.matchedCustomer || null);
          if (verifyRes.events) setActiveEvents(verifyRes.events);
        }
      }
      if (updated) {
        setActiveShipment(updated);
        if (adminUser) {
          const events = await TrackingAPI.getEvents(updated.id);
          setActiveEvents(events);
        }
        setRefreshFeedback('تم تحديث بيانات الشحنة بنجاح وحفظ أحدث الحالات اللحظية ✓');
        setTimeout(() => setRefreshFeedback(null), 3500);
      }
    } catch (err) {
      console.error('Refresh error:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  // Mark notification as read
  const handleMarkNotifAsRead = async (id: string) => {
    await TrackingAPI.markNotificationRead(id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
  };

  // Bottom Navigation Switcher (World-class responsive tab switching)
  const handleSelectBottomNav = (tab: BottomNavTabType) => {
    setBottomNavTab(tab);
    if (tab === 'home') {
      setCurrentView('search');
      window.scrollTo(0, 0);
    } else if (tab === 'my_shipments') {
      setCurrentView('my_shipments');
      window.scrollTo(0, 0);
    } else if (tab === 'notifications') {
      setIsNotificationsOpen(true);
    } else if (tab === 'ai_assistant') {
      setIsAIAssistantOpen(true);
    } else if (tab === 'customer_service') {
      setCurrentView('customer_service');
      window.scrollTo(0, 0);
    } else if (tab === 'admin') {
      if (adminUser && adminUser.role === 'admin') {
        setCurrentView('admin');
        window.scrollTo(0, 0);
      } else {
        setIsAdminLoginOpen(true);
      }
    }
  };

  const handleAdminLoginSuccess = (user: AdminUser) => {
    setAdminUser(user);
    setIsAdminLoginOpen(false);
    setCurrentView('admin');
    TrackingAPI.getAllShipments().then((list) => {
      if (Array.isArray(list) && list.length > 0) {
        setAllShipments(list);
      }
    }).catch(() => {});
  };

  const handleAdminLogout = () => {
    TrackingAPI.logoutAdmin();
    setAdminUser(null);
    setCurrentView('search');
    setBottomNavTab('home');
    if (typeof window !== 'undefined' && window.location.hash.includes('admin')) {
      try {
        history.replaceState(null, '', window.location.pathname);
      } catch {}
    }
  };

  const handleViewShipmentFromAdmin = (trackingNumber: string, phone: string) => {
    handleSearch(trackingNumber, phone);
  };

  const customerVisibleNotifications = React.useMemo(() => {
    // Global stealth mute: hide all notifications from customers without letting them know
    if (settings?.notificationsEnabled === false) {
      return [];
    }

    const mutedShipmentIds = new Set<string>();
    const allKnown = [
      ...(allShipments || []),
      ...(customerShipments || []),
      ...(associatedShipments || []),
      ...(activeShipment ? [activeShipment] : []),
    ];
    for (const s of allKnown) {
      if (s?.id && s.silentNotifications === true) {
        mutedShipmentIds.add(s.id);
      }
    }

    const unmuted = (notifications || []).filter(
      (n) =>
        !isForbiddenDelayNotification(n) &&
        !isPrivacyLeakingAlert(n) &&
        (n as any)?.type !== 'review' &&
        !mutedShipmentIds.has(n.shipmentId)
    );

    const allowedIds = new Set<string>();
    if (activeShipment?.id) allowedIds.add(activeShipment.id);
    for (const cs of customerShipments) {
      if (cs?.id) allowedIds.add(cs.id);
    }
    for (const asShip of associatedShipments) {
      if (asShip?.id) allowedIds.add(asShip.id);
    }

    return filterNotificationsForCustomer(unmuted, {
      shipmentId: activeShipment?.id,
      allowedShipmentIds: allowedIds.size > 0 ? allowedIds : undefined,
      customerId: matchedCustomer?.id || activeShipment?.customerId,
      orderId: matchedCustomer?.orderId || activeShipment?.orderId,
      phone: matchedCustomer?.phone || activeShipment?.phone || customerPhone,
    });
  }, [
    notifications,
    settings?.notificationsEnabled,
    allShipments,
    activeShipment,
    matchedCustomer?.id,
    matchedCustomer?.orderId,
    matchedCustomer?.phone,
    customerPhone,
    customerShipments,
    associatedShipments,
  ]);

  const effectiveActiveShipment = React.useMemo(
    () => (activeShipment ? resolveEffectiveShipmentForCustomer(activeShipment, matchedCustomer) : null),
    [activeShipment, matchedCustomer]
  );

  const unreadCount = customerVisibleNotifications.filter((n) => !n.isRead).length;
  const isCustomerLoggedIn = Boolean(customerPhone && customerPhone.length >= 5) || activeShipment !== null;
  const showBottomNav = currentView !== 'search' && currentView !== 'admin' && !isAdminLoginOpen;

  return (
    <div className={`min-h-screen w-full max-w-[100vw] overflow-x-hidden bg-[#F3F4F6] dark:bg-[#0B132B] flex flex-col text-[#1A3668] dark:text-slate-100 font-sans selection:bg-[#C5A059] selection:text-white ${showBottomNav ? 'pb-20 sm:pb-8' : 'pb-8'} transition-colors duration-200`}>
      
      {/* Offline Status & Cloud Reconnect Banner */}
      <OfflineStatusBanner
        onReconnect={() => {
          if (adminUser) {
            TrackingAPI.syncWithServer().catch(() => {});
            TrackingAPI.getAllShipments().then((list) => {
              if (Array.isArray(list) && list.length > 0) setAllShipments(list);
            }).catch(() => {});
          } else if (customerPhone && currentView === 'my_shipments') {
            TrackingAPI.getShipmentsByPhone(customerPhone, { force: true, compact: true }).then((res) => {
              if (res.success) setCustomerShipments(res.shipments);
            }).catch(() => {});
          }
        }}
      />

      {/* Global Luxury Header */}
      <Header
        settings={settings}
        storeName={settings?.storeName || 'Darp'}
        logoUrl={settings?.logoUrl || '/logo.png'}
        unreadCount={unreadCount}
        currentView={currentView}
        isDarkMode={isDarkMode}
        onToggleDarkMode={handleToggleDarkMode}
        onOpenAIAssistant={() => setIsAIAssistantOpen(true)}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onOpenMyShipments={() => {
          setCurrentView('my_shipments');
          setBottomNavTab('my_shipments');
        }}
        onOpenCustomerService={() => {
          setCurrentView('customer_service');
          setBottomNavTab('customer_service');
        }}
        onOpenAdmin={() => {
          if (adminUser) {
            setCurrentView('admin');
          } else {
            setIsAdminLoginOpen(true);
          }
        }}
        onGoHome={() => {
          setCurrentView('search');
          setBottomNavTab('home');
        }}
        isAdminLoggedIn={!!adminUser}
        adminUser={adminUser}
        customerPhone={customerPhone}
        onLogoutCustomer={handleCustomerLogout}
        onLogoutAdmin={handleAdminLogout}
        onSecretAdminTrigger={() => setIsAdminLoginOpen(true)}
      />

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-6">
        
        {/* VIEW 1: SEARCH PAGE */}
        {currentView === 'search' && (
          <motion.div
            key="search-view"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="py-3 sm:py-8 space-y-6"
          >
            {/* Tracking Search Input Card */}
            <TrackingSearch
              onSearch={handleSearch}
              onLoginWithPhone={handleLoginWithPhone}
              onOpenMyShipments={() => {
                setCurrentView('my_shipments');
                setBottomNavTab('my_shipments');
                window.scrollTo(0, 0);
              }}
              isLoading={isSearching}
              error={searchError}
              initialTracking={initialTracking}
              initialPhone={initialPhone || customerPhone}
              requirePhoneVerification={settings?.requirePhoneVerification ?? true}
              logoUrl={settings?.logoUrl || '/logo.png'}
              onOpenGuide={() => setIsGuideOpen(true)}
            />

            {/* Skeleton Screen displayed immediately while fetching from Firebase/API */}
            {isSearching && (
              <div className="space-y-4 pt-6 border-t border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between px-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#C5A059] animate-pulse" />
                    <span className="text-xs font-bold text-[#1A3668] dark:text-[#E6C275]">
                      جاري فحص خوادم وقاعدة بيانات Darp واسترجاع تفاصيل الطلب والمسار...
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 font-medium">
                    تحميل هيكل الطلب اللحظي
                  </span>
                </div>
                <ShipmentDetailsSkeleton />
              </div>
            )}
          </motion.div>
        )}

        {/* VIEW 2: SHIPMENT DETAILS & TRACKING RESULTS */}
        {currentView === 'details' && (
          !activeShipment || isSearching ? (
            <div className="space-y-6 py-4">
              <div className="flex items-center gap-2 px-2 text-xs font-bold text-[#1A3668] dark:text-[#E6C275]">
                <span className="w-2.5 h-2.5 rounded-full bg-[#C5A059] animate-pulse" />
                <span>جاري تحميل بيانات الطلب من قاعدة البيانات...</span>
              </div>
              <ShipmentDetailsSkeleton />
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="space-y-6"
            >
              {/* Live Background Syncing Indicator */}
              {isRefreshing && (
                <div className="p-3 sm:p-3.5 rounded-2xl bg-[#1A3668]/95 dark:bg-[#132240]/95 backdrop-blur-md border border-[#C5A059]/40 text-white flex items-center justify-between shadow-md text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="w-2 h-2 rounded-full bg-[#C5A059] animate-pulse shrink-0" />
                    <span className="font-bold text-[#E6C275]">
                      جاري مزامنة أحدث الحالات اللوجستية مباشرة مع قاعدة البيانات...
                    </span>
                  </div>
                  <span className="text-[10px] bg-[#C5A059]/20 text-[#E6C275] border border-[#C5A059]/40 px-2 py-0.5 rounded-full font-bold">
                    مزامنة حية ✓
                  </span>
                </div>
              )}
            {/* Top Return / Search Again Bar & Action Controls */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => {
                    setCurrentView('search');
                    setBottomNavTab('home');
                  }}
                  className="min-h-[42px] text-xs font-bold text-[#1A3668] dark:text-[#E6C275] bg-white dark:bg-[#132240] hover:bg-slate-50 dark:hover:bg-[#1A3668] px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#C5A059]/30 shadow-xs transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer touch-manipulation"
                >
                  <ArrowRight className="w-4 h-4 text-[#C5A059]" />
                  <span>العودة للبحث</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                {/* Always-active Refresh Shipment Data Button */}
                <button
                  id="refresh-shipment-data-btn"
                  onClick={handleRefreshShipment}
                  disabled={isRefreshing}
                  className="text-xs font-bold text-white bg-[#1A3668] hover:bg-[#132649] dark:bg-[#132240] dark:hover:bg-[#1A3668] px-4 py-2 rounded-xl border border-[#C5A059] shadow-xs transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer disabled:opacity-75"
                  title="تحديث بيانات الطلب وحالته اللحظية"
                >
                  <RotateCcw className={`w-3.5 h-3.5 text-[#C5A059] ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>{isRefreshing ? 'جاري التحديث...' : 'تحديث البيانات'}</span>
                </button>
              </div>
            </div>

            {/* Refresh / Update Feedback Banner */}
            <AnimatePresence>
              {refreshFeedback && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="bg-[#1A3668] dark:bg-[#132240] text-white px-4 py-2.5 rounded-2xl border border-[#C5A059] shadow-md flex items-center justify-between gap-3 text-xs font-bold"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#C5A059] shrink-0" />
                    <span>{refreshFeedback}</span>
                  </div>
                  <button
                    onClick={() => setRefreshFeedback(null)}
                    className="text-slate-300 hover:text-white text-xs cursor-pointer px-1"
                  >
                    ✕
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* 1. Comprehensive Shipment & Customer Header */}
            <ShipmentHeader
              shipment={effectiveActiveShipment || activeShipment}
              matchedCustomer={matchedCustomer}
              onRefresh={handleRefreshShipment}
              isRefreshing={isRefreshing}
              onOpenExpediteModal={() => setIsExpediteModalOpen(true)}
            />

            {/* 2. Dynamic Progress Section */}
            <ProgressSection
              shipment={effectiveActiveShipment || activeShipment}
              matchedCustomer={matchedCustomer}
            />

            {/* 4. Professional 8-Stage Timeline */}
            <Timeline
              shipment={effectiveActiveShipment || activeShipment}
              matchedCustomer={matchedCustomer}
            />

            {/* 5. Interactive Satellite Route Map (Lazy-loaded with Leaflet) */}
            <LazyViewErrorBoundary viewName="خريطة المسار" compact>
              <Suspense fallback={<div className="h-[320px] rounded-3xl bg-slate-100 dark:bg-[#132240] animate-pulse border border-slate-200 dark:border-[#C5A059]/20" />}>
                <RouteMap
                  shipment={effectiveActiveShipment || activeShipment}
                  matchedCustomer={matchedCustomer}
                />
              </Suspense>
            </LazyViewErrorBoundary>

            {/* 6. Journey Stations Carousel */}
            <JourneyStations
              shipment={effectiveActiveShipment || activeShipment}
              matchedCustomer={matchedCustomer}
            />

            {/* 7. Shipment Event History */}
            <ShipmentEventHistory
              events={(activeEvents || []).filter((e) => {
                if (!e || e.isPrivateAdmin || isPrivacyLeakingAlert(e) || (e as any)?.type === 'customer_review') {
                  return false;
                }
                if (matchedCustomer) {
                  if (e.orderId && matchedCustomer.orderId && e.orderId !== matchedCustomer.orderId) return false;
                  if (e.targetCustomerId && matchedCustomer.id && e.targetCustomerId !== matchedCustomer.id) return false;
                  if (e.targetCustomerPhone && matchedCustomer.phone && !isPhoneMatching(e.targetCustomerPhone, matchedCustomer.phone)) {
                    return false;
                  }
                }
                return true;
              })}
            />

            {/* 8. Dedicated Customer Assistance Card inside Shipment Details */}
            <div className="bg-[#F3F4F6] rounded-3xl p-6 border border-slate-200 shadow-md flex flex-col sm:flex-row items-center justify-between gap-4 text-right transition-colors">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-[#1A3668]">هل تحتاج مساعدة بخصوص هذه الشحنة؟</h4>
                  <p className="text-xs text-slate-500 mt-0.5">فريق خدمة العملاء ومساعد الذكاء الاصطناعي متواجدون لمساعدتك فوراً</p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setIsGuideOpen(true)}
                  className="flex-1 sm:flex-initial px-4 py-2.5 rounded-2xl bg-white dark:bg-[#132240] hover:bg-slate-100 text-[#1A3668] dark:text-[#E6C275] text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs border border-slate-300 dark:border-[#C5A059]/40 active:scale-95"
                  title="عرض دليل استخدام وتتبع الشحنات"
                >
                  <BookOpen className="w-4 h-4 text-[#C5A059]" />
                  <span>دليل الاستخدام 📖</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAIAssistantOpen(true)}
                  className="flex-1 sm:flex-initial px-4 py-2.5 rounded-2xl bg-[#1A3668] hover:bg-[#132649] active:scale-95 text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs border border-[#C5A059]"
                >
                  <Sparkles className="w-4 h-4 text-[#C5A059]" />
                  <span>سؤال مساعد AI</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const clean = (settings.whatsappNumber || '784960100').replace(/[^0-9]/g, '');
                    const intl = clean.startsWith('967') ? clean : `967${clean}`;
                    const text = encodeURIComponent(`مرحباً Darp، أود الاستفسار عن شحنتي رقم ${activeShipment.trackingNumber}`);
                    window.open(`https://wa.me/${intl}?text=${text}`, '_blank');
                  }}
                  className="flex-1 sm:flex-initial px-4 py-2.5 rounded-2xl bg-[#C5A059] hover:bg-[#b08d47] active:scale-95 text-[#1A3668] text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>مراسلة واتساب</span>
                </button>
              </div>
            </div>

          </motion.div>
          )
        )}

        {/* VIEW 3: MY SHIPMENTS SECTION */}
        {currentView === 'my_shipments' && (
          <motion.div
            key="my-shipments-view"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
          >
            <LazyViewErrorBoundary
              viewName="شحناتي"
              onGoBack={() => {
                setCurrentView('search');
                setBottomNavTab('home');
                window.scrollTo(0, 0);
              }}
            >
              <Suspense fallback={<LazyViewFallback label="جاري تحميل شحناتك..." />}>
                <MyShipmentsView
                  settings={settings}
                  notifications={customerVisibleNotifications}
                  initialCustomerPhone={customerPhone}
                  onLogoutCustomer={handleCustomerLogout}
                  onSelectShipment={handleSelectShipmentFromList}
                  onGoHome={() => {
                    setCurrentView('search');
                    setBottomNavTab('home');
                    window.scrollTo(0, 0);
                  }}
                />
              </Suspense>
            </LazyViewErrorBoundary>
          </motion.div>
        )}

        {/* VIEW 4: CUSTOMER SERVICE SECTION */}
        {currentView === 'customer_service' && (
          <motion.div
            key="customer-service-view"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
          >
            <LazyViewErrorBoundary
              viewName="خدمة العملاء"
              onGoBack={() => {
                setCurrentView('search');
                setBottomNavTab('home');
                window.scrollTo(0, 0);
              }}
            >
              <Suspense fallback={<LazyViewFallback label="جاري تحميل خدمة العملاء..." />}>
                <CustomerServiceView
                  settings={settings}
                  onOpenGuide={() => setIsGuideOpen(true)}
                />
              </Suspense>
            </LazyViewErrorBoundary>
          </motion.div>
        )}

        {/* VIEW 5: ADMIN DASHBOARD */}
        {currentView === 'admin' && (
          adminUser && adminUser.role === 'admin' ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3 }}
            >
              <LazyViewErrorBoundary
                viewName="لوحة التحكم اللوجستية"
                onGoBack={() => {
                  setCurrentView('search');
                  setBottomNavTab('home');
                  if (typeof window !== 'undefined' && window.location.hash.includes('admin')) {
                    try {
                      history.replaceState(null, '', window.location.pathname);
                    } catch {}
                  }
                }}
              >
                <Suspense fallback={<LazyViewFallback label="جاري تحميل لوحة التحكم اللوجستية..." />}>
                  <AdminDashboard
                    currentUser={adminUser}
                    onLogout={handleAdminLogout}
                    onViewShipmentAsCustomer={handleViewShipmentFromAdmin}
                    onSettingsUpdated={(updated) => setSettings(updated)}
                    onGoHome={() => {
                      setCurrentView('search');
                      setBottomNavTab('home');
                      if (typeof window !== 'undefined' && window.location.hash.includes('admin')) {
                        try {
                          history.replaceState(null, '', window.location.pathname);
                        } catch {}
                      }
                    }}
                  />
                </Suspense>
              </LazyViewErrorBoundary>
            </motion.div>
          ) : (
            <div className="py-12 text-center max-w-md mx-auto bg-white dark:bg-[#132240] p-8 rounded-3xl border border-slate-200 dark:border-[#C5A059]/30 shadow-xl transition-colors">
              <div className="w-16 h-16 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center mx-auto mb-4 shadow-md border border-[#C5A059]/40">
                <Lock className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-black text-[#1A3668] dark:text-white mb-2">لوحة التحكم اللوجستية</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
                هذه الصفحة محمية ومخصصة لإدارة العمليات فقط. يرجى تسجيل الدخول للوصول.
              </p>
              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsAdminLoginOpen(true)}
                  className="w-full py-3.5 px-4 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer border border-[#C5A059]"
                >
                  تسجيل دخول الإدارة
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentView('search');
                    setBottomNavTab('home');
                    if (typeof window !== 'undefined' && window.location.hash.includes('admin')) {
                      try {
                        history.replaceState(null, '', window.location.pathname);
                      } catch {}
                    }
                  }}
                  className="w-full py-3 px-4 rounded-xl bg-slate-100 dark:bg-[#0B132B] hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-all cursor-pointer border border-transparent dark:border-slate-800"
                >
                  العودة لتتبع الشحنات
                </button>
              </div>
            </div>
          )
        )}

      </main>

      {/* Footer */}
      <footer className="w-full border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#132240] py-6 mt-12 mb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:mb-0 text-center text-xs text-slate-500 dark:text-slate-400 transition-colors">
        <div className="max-w-5xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-black text-[#1A3668] dark:text-white">{settings?.storeName || 'Darp'}</span>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <span>نظام تتبع الشحنات اللوجستي والذكي</span>
          </div>

          <div className="flex items-center gap-4 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setCurrentView('my_shipments');
                setBottomNavTab('my_shipments');
              }}
              className="text-slate-500 dark:text-slate-400 hover:text-[#1A3668] dark:hover:text-white cursor-pointer"
            >
              شحناتي
            </button>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <button
              type="button"
              onClick={() => {
                setCurrentView('customer_service');
                setBottomNavTab('customer_service');
              }}
              className="text-slate-500 dark:text-slate-400 hover:text-[#1A3668] dark:hover:text-white cursor-pointer"
            >
              خدمة العملاء
            </button>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <button
              type="button"
              onClick={() => setIsAIAssistantOpen(true)}
              className="text-[#C5A059] font-bold hover:underline cursor-pointer flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              <span>مساعد الذكاء الاصطناعي</span>
            </button>
            {/* Admin Portal access strictly for the owner */}
            {adminUser && adminUser.role === 'admin' && (
              <>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentView('admin');
                    window.scrollTo(0, 0);
                  }}
                  className="text-[#C5A059] hover:underline text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  title="إدارة الشحنات"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>إدارة الشحنات</span>
                </button>
              </>
            )}
          </div>

          <p
            onClick={handleSecretFooterClick}
            className="text-slate-400 dark:text-slate-500 select-none cursor-default"
            title="Darp Tracking System"
          >
            جميع الحقوق محفوظة © {new Date().getFullYear()} {settings?.storeName || 'Darp'}
          </p>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation */}
      {showBottomNav && (
        <BottomNavigation
          activeTab={bottomNavTab}
          unreadNotifsCount={unreadCount}
          onSelectTab={handleSelectBottomNav}
          isAdmin={adminUser?.role === 'admin'}
          isDarkMode={isDarkMode}
        />
      )}

      {/* Floating AI Assistant Quick Trigger Button (Shown only when in shipment/customer views with bottom nav) */}
      {showBottomNav && (
        <div className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-30">
          <button
            type="button"
            onClick={() => setIsAIAssistantOpen(true)}
            className="group relative flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-[#1A3668] via-[#24467E] to-[#1A3668] hover:from-[#132649] hover:to-[#1a3668] text-white shadow-xl hover:shadow-2xl active:scale-95 transition-all duration-200 border-2 border-[#C5A059]/70 cursor-pointer"
            title="مساعد Darp بالذكاء الاصطناعي"
            aria-label="فتح المساعد الذكي"
          >
            <div className="relative">
              <Bot className="w-5 h-5 text-[#C5A059]" />
              <span className="absolute -top-1 -right-1 flex h-2 w-2">
                <span className="animate-pulse absolute inline-flex h-full w-full rounded-full bg-[#C5A059] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#C5A059]"></span>
              </span>
            </div>
            <span className="text-xs font-black tracking-wide hidden md:inline">
              مساعد Darp
            </span>
            <span className="text-[10px] bg-[#C5A059] text-[#1A3668] px-1.5 py-0.5 rounded-full font-black">
              AI
            </span>
          </button>
        </div>
      )}

      {/* Notifications Modal (Lazy-loaded on first open) */}
      {isNotificationsOpen && (
        <LazyViewErrorBoundary viewName="الإشعارات" compact>
          <Suspense fallback={null}>
            <NotificationsModal
              isOpen={isNotificationsOpen}
              onClose={() => setIsNotificationsOpen(false)}
              notifications={customerVisibleNotifications}
              onMarkAsRead={handleMarkNotifAsRead}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      )}

      {/* AI Assistant Modal (Lazy-loaded on first open, kept mounted afterward to preserve chat) */}
      {(isAIAssistantOpen || hasOpenedAI) && (
        <LazyViewErrorBoundary viewName="المساعد الذكي" compact>
          <Suspense fallback={isAIAssistantOpen ? <SystemGuideModalPropsFallback /> : null}>
            <AIAssistantModal
              isOpen={isAIAssistantOpen}
              onClose={() => setIsAIAssistantOpen(false)}
              activeShipment={effectiveActiveShipment || activeShipment}
              settings={settings}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      )}

      {/* Expedite Shipment Modal (Lazy-loaded on open) */}
      {isExpediteModalOpen && (
        <LazyViewErrorBoundary viewName="استعجال الشحنة" compact>
          <Suspense fallback={null}>
            <ExpediteShipmentModal
              isOpen={isExpediteModalOpen}
              onClose={() => setIsExpediteModalOpen(false)}
              shipment={activeShipment}
              customerName={matchedCustomer?.name || activeShipment?.customerName}
              customerPhone={matchedCustomer?.phone || activeShipment?.phone}
              settings={settings}
              onShipmentExpedited={(updated) => {
                setActiveShipment(updated);
                TrackingAPI.getEvents(updated.id).then(setActiveEvents);
                TrackingAPI.getNotifications(updated.id, {
                  phone: matchedCustomer?.phone || activeShipment?.phone || customerPhone,
                  orderId: matchedCustomer?.orderId || activeShipment?.orderId,
                  customerId: matchedCustomer?.id || activeShipment?.customerId,
                }).then(setNotifications);
              }}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      )}

      {/* Admin Login Modal (Lazy-loaded on open) */}
      {isAdminLoginOpen && (
        <LazyViewErrorBoundary viewName="تسجيل دخول الإدارة">
          <Suspense fallback={null}>
            <AdminLoginModal
              isOpen={isAdminLoginOpen}
              onClose={() => {
                setIsAdminLoginOpen(false);
                if (!adminUser && currentView === 'admin') {
                  setCurrentView('search');
                  setBottomNavTab('home');
                  if (typeof window !== 'undefined' && window.location.hash.includes('admin')) {
                    try {
                      history.replaceState(null, '', window.location.pathname);
                    } catch {}
                  }
                }
              }}
              onLoginSuccess={handleAdminLoginSuccess}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      )}

      {/* Customer Usage & Tracking Guide Modal (Lazy-loaded on open) */}
      {isGuideOpen && (
        <LazyViewErrorBoundary viewName="دليل الاستخدام" compact>
          <Suspense fallback={null}>
            <SystemGuideModal
              isOpen={isGuideOpen}
              onClose={() => setIsGuideOpen(false)}
              settings={settings}
            />
          </Suspense>
        </LazyViewErrorBoundary>
      )}

    </div>
  );
};

export default App;

