import React, { useState, useEffect, useMemo } from 'react';
import {
  Package,
  Search,
  Filter,
  Phone,
  ArrowRight,
  CheckCircle2,
  Clock,
  AlertTriangle,
  PauseCircle,
  Sparkles,
  MapPin,
  Calendar,
  ChevronRight,
  Bell,
  RefreshCw,
  SlidersHorizontal,
  Layers,
  Lock,
  Zap,
  FileText,
  Home,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Shipment, ShipmentNotification, StoreSettings, DeliveryInvoice } from '../../types';
import { TrackingAPI, cleanPhoneNumber } from '../../services/api';
import { resolveEffectiveShipmentForCustomer } from '../../utils/stageEngine';
import { DeliveryInvoiceModal } from '../Invoice/DeliveryInvoiceModal';
import { MyShipmentsSkeleton } from '../Skeletons/MyShipmentsSkeleton';

const isPhoneMatching = (p1?: string, p2?: string): boolean => {
  if (!p1 || !p2) return false;
  const c1 = cleanPhoneNumber(p1);
  const c2 = cleanPhoneNumber(p2);
  if (!c1 || !c2) return false;
  return c1 === c2 || c1.endsWith(c2) || c2.endsWith(c1);
};

interface MyShipmentsViewProps {
  settings?: StoreSettings | null;
  notifications: ShipmentNotification[];
  onSelectShipment: (shipment: Shipment) => void;
  onGoHome: () => void;
  initialCustomerPhone?: string;
  onLogoutCustomer?: () => void;
}

export const MyShipmentsView: React.FC<MyShipmentsViewProps> = ({
  settings,
  notifications,
  onSelectShipment,
  onGoHome,
  initialCustomerPhone,
  onLogoutCustomer,
}) => {
  // Verification State
  const [phoneInput, setPhoneInput] = useState('');
  const [verifiedPhone, setVerifiedPhone] = useState<string>(() => {
    if (initialCustomerPhone) return initialCustomerPhone;
    try {
      return localStorage.getItem('topstore_customer_phone') || localStorage.getItem('topstore_my_shipments_phone') || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (initialCustomerPhone && initialCustomerPhone !== verifiedPhone) {
      setVerifiedPhone(initialCustomerPhone);
    }
  }, [initialCustomerPhone]);

  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Shipments & Stats
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [customerInvoices, setCustomerInvoices] = useState<DeliveryInvoice[]>([]);
  const [selectedInvoiceModal, setSelectedInvoiceModal] = useState<DeliveryInvoice | null>(null);
  const [stats, setStats] = useState({
    total: 0,
    current: 0,
    delayed: 0,
    completed: 0,
    pending: 0,
  });

  // Filter & Search & Sort State
  const [statusFilter, setStatusFilter] = useState<'all' | 'current' | 'delayed' | 'completed' | 'pending'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'priority' | 'date_desc' | 'status' | 'update'>('priority');
  const [pageLimit, setPageLimit] = useState(6);

  // Fetch shipments when verifiedPhone is set
  const fetchShipments = async (phoneToFetch: string, silent = false) => {
    if (!phoneToFetch) return;
    if (!silent) setIsLoading(true);
    setErrorMsg(null);

    try {
      const [res, invoices] = await Promise.all([
        TrackingAPI.getShipmentsByPhone(phoneToFetch),
        TrackingAPI.getInvoicesByCustomerPhone(phoneToFetch).catch(() => []),
      ]);
      setCustomerInvoices(invoices || []);
      if (res.success) {
        setShipments(res.shipments);
        setStats(res.stats);
        if (res.shipments.length === 0) {
          setErrorMsg('لا توجد شحنات مرتبطة بهذا الرقم.');
        }
      } else {
        setErrorMsg(res.error || 'تعذر جلب الشحنات. يرجى التأكد من رقم الهاتف.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'حدث خطأ أثناء الاتصال بقاعدة البيانات.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (verifiedPhone) {
      fetchShipments(verifiedPhone);
    }
  }, [verifiedPhone]);

  // Handle phone submission
  const handleVerifyPhone = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanPhoneNumber(phoneInput);
    if (!cleaned || cleaned.length < 5) {
      setErrorMsg('يرجى إدخال رقم هاتف صحيح مكون من 6 أرقام على الأقل.');
      return;
    }

    try {
      localStorage.setItem('topstore_my_shipments_phone', phoneInput.trim());
    } catch {
      // ignore
    }

    setVerifiedPhone(phoneInput.trim());
  };

  // Change / Switch phone
  const handleSwitchPhone = () => {
    try {
      localStorage.removeItem('topstore_my_shipments_phone');
    } catch {
      // ignore
    }
    setVerifiedPhone('');
    setPhoneInput('');
    setShipments([]);
    setErrorMsg(null);
  };

  // Count unread notifications per shipment
  const getShipmentUnreadNotifsCount = (shipmentId: string, trackingNumber?: string) => {
    return notifications.filter(
      (n) =>
        !n.isRead &&
        (n.shipmentId === shipmentId || (trackingNumber && n.trackingNumber === trackingNumber))
    ).length;
  };

  // Calculate shipment progress percentage
  const calculateProgress = (shipment: Shipment): number => {
    if (
      shipment.status === 'completed' ||
      (shipment.currentStageNumber >= 8 &&
        shipment.status !== 'paused' &&
        shipment.status !== 'delayed' &&
        shipment.status !== 'current')
    ) {
      return 100;
    }
    const completedStages = shipment.stages.filter((s) => s.status === 'completed').length;
    const currentWeight = shipment.status === 'current' ? 0.5 : 0;
    const ratio = (completedStages + currentWeight) / 8;
    return Math.min(Math.round(ratio * 100), 95);
  };

  // Format Arabic Date
  const formatDateAr = (dateStr?: string | null): string => {
    if (!dateStr) return 'قريباً';
    try {
      return new Date(dateStr).toLocaleDateString('ar-SA', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return dateStr;
    }
  };

  // Status Badge Metadata
  const getStatusBadge = (status: Shipment['status'], stageName: string) => {
    switch (status) {
      case 'completed':
        return {
          label: 'تم التسليم بنجاح',
          icon: CheckCircle2,
          bgClass: 'bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border-[#C5A059]/40',
          dotClass: 'bg-[#C5A059]',
          textColor: 'text-[#1A3668] dark:text-[#E6C275]',
        };
      case 'delayed':
        return {
          label: 'تأخير في المرحلة',
          icon: AlertTriangle,
          bgClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30',
          dotClass: 'bg-amber-500',
          textColor: 'text-amber-700 dark:text-amber-400',
        };
      case 'paused':
        return {
          label: 'متوقفة مؤقتاً',
          icon: PauseCircle,
          bgClass: 'bg-slate-100 dark:bg-[#0B132B] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700',
          dotClass: 'bg-slate-400',
          textColor: 'text-slate-600 dark:text-slate-400',
        };
      case 'pending':
        return {
          label: 'لم تبدأ بعد',
          icon: Clock,
          bgClass: 'bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-slate-200 border-[#1A3668]/20 dark:border-white/15',
          dotClass: 'bg-[#C5A059]',
          textColor: 'text-[#1A3668] dark:text-slate-200',
        };
      case 'current':
      default:
        return {
          label: 'قيد الشحن الدولي',
          icon: RefreshCw,
          bgClass: 'bg-[#1A3668]/10 dark:bg-[#132240] text-[#1A3668] dark:text-[#E6C275] border-[#1A3668]/20 dark:border-[#C5A059]/30',
          dotClass: 'bg-[#C5A059]',
          textColor: 'text-[#1A3668] dark:text-[#E6C275]',
        };
    }
  };

  // Filtered & Sorted Shipments using the customer's resolved stage/status inside consolidated shipments
  const resolvedShipments = useMemo(() => {
    return shipments.map((s) => {
      const matchedCust = isPhoneMatching(s.phone, verifiedPhone)
        ? undefined
        : s.additionalCustomers?.find((c) => isPhoneMatching(c.phone, verifiedPhone));
      const effectiveShipment = matchedCust ? resolveEffectiveShipmentForCustomer(s, matchedCust) : s;
      return { raw: s, matchedCust, effectiveShipment };
    });
  }, [shipments, verifiedPhone]);

  const filteredShipments = useMemo(() => {
    return resolvedShipments
      .filter(({ effectiveShipment }) => {
        // Status filter
        if (statusFilter !== 'all' && effectiveShipment.status !== statusFilter) return false;
        // Search query filter
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          const matchesTracking = effectiveShipment.trackingNumber.toLowerCase().includes(q);
          const matchesOrigin = effectiveShipment.origin.toLowerCase().includes(q);
          const matchesDest = effectiveShipment.destination.toLowerCase().includes(q);
          const matchesStage = effectiveShipment.currentStage.toLowerCase().includes(q);
          const matchesLocation = effectiveShipment.currentLocation?.toLowerCase().includes(q) || false;
          if (!matchesTracking && !matchesOrigin && !matchesDest && !matchesStage && !matchesLocation) {
            return false;
          }
        }
        return true;
      })
      .sort((entryA, entryB) => {
        const a = entryA.effectiveShipment;
        const b = entryB.effectiveShipment;
        if (sortBy === 'priority') {
          const priorityScore: Record<string, number> = {
            current: 1,
            delayed: 2,
            pending: 3,
            paused: 4,
            completed: 5,
          };
          const scoreA = priorityScore[a.status] || 99;
          const scoreB = priorityScore[b.status] || 99;
          if (scoreA !== scoreB) return scoreA - scoreB;
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        }
        if (sortBy === 'update') {
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        }
        if (sortBy === 'date_desc') {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        if (sortBy === 'status') {
          return a.status.localeCompare(b.status);
        }
        return 0;
      });
  }, [resolvedShipments, statusFilter, searchQuery, sortBy]);

  // Paginated View
  const displayedShipments = useMemo(() => {
    return filteredShipments.slice(0, pageLimit);
  }, [filteredShipments, pageLimit]);

  // -------------------------------------------------------------
  // VIEW A: PHONE VERIFICATION STEP (If not verified yet)
  // -------------------------------------------------------------
  if (!verifiedPhone) {
    return (
      <div id="my-shipments-verification-view" className="max-w-xl mx-auto py-6 sm:py-10">
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white dark:bg-[#132240] rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-[#C5A059]/30 shadow-xl space-y-6 text-right transition-colors"
        >
          {/* Header Icon & Title */}
          <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="w-13 h-13 rounded-2xl overflow-hidden flex items-center justify-center shadow-xs shrink-0 border border-[#C5A059]">
              <img
                src={settings?.logoUrl || '/logo.png'}
                alt="Darp"
                className="w-full h-full object-cover"
                onError={(e) => {
                  if ((e.currentTarget as HTMLImageElement).src !== window.location.origin + '/logo.png') {
                    (e.currentTarget as HTMLImageElement).src = '/logo.png';
                  }
                }}
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black text-[#1A3668] dark:text-white">شحناتي — Darp</h2>
                <span className="px-2 py-0.5 rounded-full bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] text-[11px] font-bold border border-[#C5A059]/30">
                  التحقق الآمن
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                استعرض جميع شحناتك المسجلة وحالاتها في مكان واحد
              </p>
            </div>
          </div>

          {/* Prompt Instructions */}
          <div className="p-4 rounded-2xl bg-[#F7F8FA] dark:bg-[#0B132B] border border-slate-200/80 dark:border-slate-700/60 text-xs text-slate-700 dark:text-slate-300 leading-relaxed flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-[#C5A059] dark:text-[#E6C275] shrink-0 mt-0.5" />
            <p>
              أدخل رقم الهاتف المرتبط بطلباتك لعرض كافة شحناتك وتحديثاتها الحية.
              نظام Darp يضمن الخصوصية التامة ولا يعرض أي بيانات لشخص آخر.
            </p>
          </div>

          {/* Phone Form */}
          <form onSubmit={handleVerifyPhone} className="space-y-4">
            <div>
              <label htmlFor="customer-phone-input" className="block text-xs font-bold text-[#1A3668] dark:text-slate-200 mb-2">
                أدخل رقم الهاتف المرتبط بشحناتك
              </label>
              <div className="relative">
                <input
                  id="customer-phone-input"
                  type="tel"
                  dir="ltr"
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  className="w-full h-13 px-4 pl-12 rounded-2xl bg-[#F7F8FA] dark:bg-[#0B132B] border border-slate-200 dark:border-slate-700 text-base font-bold text-[#1A3668] dark:text-white focus:bg-white dark:focus:bg-[#0B132B] focus:outline-none focus:ring-2 focus:ring-[#C5A059] focus:border-transparent transition-all"
                  autoFocus
                />
                <Phone className="w-5 h-5 text-[#C5A059] dark:text-[#E6C275] absolute left-4 top-1/2 -translate-y-1/2" />
              </div>

              {/* Quick Demo Phone Numbers */}
              <div className="flex items-center gap-1.5 flex-wrap pt-2 text-xs">
                <span className="text-[11px] text-slate-500 font-medium">أرقام مسجلة للتجربة السريعة:</span>
                <button
                  type="button"
                  onClick={() => setPhoneInput('782155547')}
                  className="px-2.5 py-1 rounded-lg bg-[#F3F4F6] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[#1A3668] dark:text-white font-mono text-[11px] hover:border-[#C5A059] cursor-pointer"
                >
                  782155547
                </button>
                <button
                  type="button"
                  onClick={() => setPhoneInput('771234567')}
                  className="px-2.5 py-1 rounded-lg bg-[#F3F4F6] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[#1A3668] dark:text-white font-mono text-[11px] hover:border-[#C5A059] cursor-pointer"
                >
                  771234567
                </button>
              </div>
            </div>

            {/* Error Message */}
            {errorMsg && (
              <motion.div
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </motion.div>
            )}

            {/* Submit Button */}
            <button
              id="verify-my-shipments-btn"
              type="submit"
              disabled={isLoading || !phoneInput.trim()}
              className="w-full h-12 bg-[#1A3668] hover:bg-[#132649] active:scale-[0.99] disabled:opacity-50 text-white font-bold text-sm rounded-2xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer border border-[#C5A059]/40"
            >
              {isLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-[#C5A059] dark:text-[#1A3668]" />
                  <span>جاري التحقق من الشحنات...</span>
                </>
              ) : (
                <>
                  <Package className="w-4 h-4 text-[#C5A059] dark:text-[#1A3668]" />
                  <span>عرض شحناتي</span>
                </>
              )}
            </button>

            {/* Direct Home Navigation in View A */}
            <button
              type="button"
              onClick={onGoHome}
              className="w-full py-2.5 text-xs font-bold text-[#1A3668] dark:text-[#E6C275] hover:underline flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
            >
              <Home className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>العودة للصفحة الرئيسية والتتبع برقم البوليصة</span>
            </button>
          </form>
        </motion.div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW B: LOADING SKELETON (When fetching from Firebase)
  // -------------------------------------------------------------
  if (isLoading && shipments.length === 0) {
    return <MyShipmentsSkeleton />;
  }

  // -------------------------------------------------------------
  // VIEW C: VERIFIED CUSTOMER SHIPMENTS DASHBOARD
  // -------------------------------------------------------------
  return (
    <div id="my-shipments-dashboard-view" className="space-y-6 pb-6 text-right">
      
      {/* 1. Header Bar: Title, Count, and Verified Phone */}
      <div className="bg-white dark:bg-[#132240] rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-[#C5A059]/30 shadow-md transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          
          {/* Title & Count */}
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#1A3668]/10 dark:bg-[#0B132B] text-[#1A3668] dark:text-[#E6C275] flex items-center justify-center shadow-xs shrink-0 border border-transparent dark:border-[#C5A059]/30">
              <Package className="w-5 h-5 text-[#C5A059] dark:text-[#E6C275]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black text-[#1A3668] dark:text-white">شحناتي — Darp</h1>
                <span className="px-2.5 py-0.5 rounded-full bg-[#C5A059] text-[#1A3668] font-black text-xs">
                  لديك {stats.total} {stats.total === 1 ? 'شحنة' : stats.total === 2 ? 'شحنتان' : stats.total <= 10 ? 'شحنات' : 'شحنة'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                متابعة مباشرة ومحدثة لجميع شحناتك المسجلة بالرقم{' '}
                <span className="font-mono font-bold text-[#1A3668] dark:text-[#E6C275]" dir="ltr">{verifiedPhone}</span>
              </p>
            </div>
          </div>

          {/* Action Buttons: Home & Refresh & Switch Phone */}
          <div className="flex items-center flex-wrap gap-2">
            <button
              id="go-home-btn"
              type="button"
              onClick={onGoHome}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#1A3668] to-[#25467A] hover:opacity-95 text-[#E6C275] border border-[#C5A059]/50 text-xs font-black shadow-xs transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
              title="العودة للصفحة الرئيسية للبحث والتتبع"
            >
              <Home className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>الرئيسية (بحث جديد)</span>
            </button>

            <button
              id="refresh-my-shipments-btn"
              type="button"
              onClick={() => {
                setIsRefreshing(true);
                fetchShipments(verifiedPhone, true);
              }}
              disabled={isRefreshing}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95 border border-transparent dark:border-slate-700 cursor-pointer"
              title="تحديث البيانات"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#C5A059]' : ''}`} />
              <span>تحديث</span>
            </button>

            <button
              id="switch-phone-btn"
              type="button"
              onClick={handleSwitchPhone}
              className="px-3 py-2 rounded-xl bg-[#F7F8FA] dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[#1A3668] dark:text-slate-200 text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5 text-[#C5A059] dark:text-[#E6C275]" />
              <span>تغيير رقم الهاتف</span>
            </button>
          </div>

        </div>

        {/* 2. Top Summary Metrics Cards (إحصائيات سريعة) */}
        {/* 4 Metric Quick Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-5 border-t border-slate-100 dark:border-slate-800">
          
          {/* Total Metric */}
          <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 text-right shadow-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1">
              <span className="text-xs font-bold">📦 إجمالي الشحنات</span>
              <Layers className="w-4 h-4 text-[#C5A059]" />
            </div>
            <div className="text-2xl font-black text-[#1A3668] dark:text-white">{stats.total}</div>
          </div>

          {/* In Transit Metric */}
          <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 text-right shadow-xs">
            <div className="flex items-center justify-between text-[#1A3668] dark:text-slate-200 mb-1">
              <span className="text-xs font-bold">🔄 قيد الشحن</span>
              <RefreshCw className="w-4 h-4 text-[#C5A059]" />
            </div>
            <div className="text-2xl font-black text-[#1A3668] dark:text-[#E6C275]">{stats.current}</div>
          </div>

          {/* Delayed Metric */}
          <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 text-right shadow-xs">
            <div className="flex items-center justify-between text-[#1A3668] dark:text-slate-200 mb-1">
              <span className="text-xs font-bold">⚠️ متأخرة</span>
              <AlertTriangle className="w-4 h-4 text-[#C5A059]" />
            </div>
            <div className="text-2xl font-black text-[#1A3668] dark:text-[#E6C275]">{stats.delayed}</div>
          </div>

          {/* Completed Metric */}
          <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 text-right shadow-xs">
            <div className="flex items-center justify-between text-[#1A3668] dark:text-slate-200 mb-1">
              <span className="text-xs font-bold">✅ تم التسليم</span>
              <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />
            </div>
            <div className="text-2xl font-black text-[#1A3668] dark:text-[#E6C275]">{stats.completed}</div>
          </div>

        </div>

      </div>

      {/* 3. Filter Pills, Search Input, and Sort Bar */}
      <div className="bg-white dark:bg-[#132240] rounded-2xl p-4 border border-slate-200 dark:border-[#C5A059]/30 shadow-xs space-y-3 transition-colors">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          
          {/* Status Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-[#1A3668] text-white border border-[#C5A059] shadow-xs'
                  : 'bg-slate-100 dark:bg-[#0B132B] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              الكل ({stats.total})
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('current')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                statusFilter === 'current'
                  ? 'bg-[#1A3668] text-white border border-[#C5A059] shadow-xs'
                  : 'bg-slate-100 dark:bg-[#0B132B] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <span>🔄 قيد الشحن</span>
              <span>({stats.current})</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('delayed')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                statusFilter === 'delayed'
                  ? 'bg-[#1A3668] text-white border border-[#C5A059] shadow-xs'
                  : 'bg-slate-100 dark:bg-[#0B132B] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <span>⚠️ متأخرة</span>
              <span>({stats.delayed})</span>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('completed')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                statusFilter === 'completed'
                  ? 'bg-[#1A3668] text-white border border-[#C5A059] shadow-xs'
                  : 'bg-slate-100 dark:bg-[#0B132B] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <span>✅ مكتملة</span>
              <span>({stats.completed})</span>
            </button>

            {stats.pending > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter('pending')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  statusFilter === 'pending'
                    ? 'bg-[#1A3668] text-white border border-[#C5A059] shadow-xs'
                    : 'bg-slate-100 dark:bg-[#0B132B] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span>⏳ لم تبدأ</span>
                <span>({stats.pending})</span>
              </button>
            )}
          </div>

          {/* Search & Sort Controls */}
          <div className="flex items-center gap-2 w-full md:w-auto">
            {/* Search Input */}
            <div className="relative flex-1 md:w-56">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم الشحنة..."
                className="w-full h-9 px-3 pr-8 rounded-xl bg-[#F7F8FA] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 placeholder:font-normal focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
            </div>

            {/* Sort Dropdown */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="h-9 px-2.5 rounded-xl bg-[#F7F8FA] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-[#1A3668] dark:text-slate-200 focus:bg-white dark:focus:bg-slate-800 focus:outline-none cursor-pointer"
            >
              <option value="priority">الترتيب: الافتراضي</option>
              <option value="update">حسب آخر تحديث</option>
              <option value="date_desc">حسب الأحدث أولاً</option>
              <option value="status">حسب الحالة</option>
            </select>
          </div>

        </div>
      </div>

      {/* 4. Shipment Cards Grid */}
      {filteredShipments.length === 0 ? (
        /* Empty State */
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white dark:bg-[#132240] rounded-3xl p-8 sm:p-12 border border-slate-200 dark:border-[#C5A059]/30 shadow-sm text-center max-w-lg mx-auto space-y-4 transition-colors"
        >
          <div className="w-16 h-16 rounded-3xl bg-[#1A3668]/10 dark:bg-[#0B132B] text-slate-400 dark:text-slate-400 flex items-center justify-center mx-auto shadow-inner border border-transparent dark:border-[#C5A059]/30">
            <Package className="w-8 h-8 text-[#C5A059]" />
          </div>
          <div>
            <h3 className="text-base font-black text-[#1A3668] dark:text-white">لا توجد شحنات مطابقة</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
              {searchQuery
                ? 'لم يتم العثور على أي شحنة برقم البحث المدخل في قائمة شحناتك.'
                : 'تأكد من استخدام رقم الهاتف الذي تم تسجيل الطلب به لدى Darp.'}
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={onGoHome}
              className="px-5 py-2.5 bg-[#1A3668] hover:bg-[#132649] active:scale-95 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer border border-[#C5A059]"
            >
              تتبع شحنة أخرى برقم البوليصة
            </button>
          </div>
        </motion.div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <AnimatePresence>
            {displayedShipments.map(({ raw: s, matchedCust, effectiveShipment: eff }, idx) => {
              const isCustDelivered = eff.status === 'completed';
              const custStageNum = eff.currentStageNumber || 1;
              const custStageName = eff.currentStage || 'تجهيز الطلب';
              const custLocationLabel = eff.currentLocation;
              const custStore = matchedCust
                ? (matchedCust.shipmentSource || matchedCust.orderWebsite || '')
                : (s.shipmentSource || s.orderWebsite || 'SHEIN');
              const custLocation = eff.destination || 'صنعاء، اليمن';
              const custOrderNumber = matchedCust
                ? (matchedCust.customerOrderNumber || '')
                : (s.customerOrderNumber || s.orderNumber || '');
              const custProgress = calculateProgress(eff);

              const badge = isCustDelivered
                ? { label: 'مكتملة ومُسلّمة', bgClass: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800', dotClass: 'bg-emerald-500', icon: CheckCircle2 }
                : getStatusBadge(eff.status, custStageName);
              const unreadNotifs = getShipmentUnreadNotifsCount(s.id, s.trackingNumber);
              const StatusIcon = badge.icon;

              return (
                <motion.div
                  key={`my-ship-${s.id}-${idx}`}
                  layout
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.25, delay: idx * 0.05 }}
                  onClick={() => onSelectShipment(s)}
                  className="group bg-white dark:bg-[#132240] rounded-[22px] p-5 border border-slate-200 dark:border-[#C5A059]/30 shadow-xs hover:shadow-md hover:border-[#C5A059] transition-all cursor-pointer flex flex-col justify-between relative overflow-hidden"
                >
                  {/* Subtle top indicator line */}
                  <div
                    className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#1A3668] via-[#C5A059] to-[#1A3668]"
                  />

                  {/* Top Row: Tracking Number + Notification Badge + Status */}
                  <div className="flex items-start justify-between gap-3 mb-3">
                    
                    {/* Tracking Number & Customer Order Number */}
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-base font-black text-[#1A3668] dark:text-[#E6C275] tracking-wider" dir="ltr">
                          {s.trackingNumber}
                        </span>

                        {custOrderNumber && (
                          <span className="font-mono text-[11px] font-black px-2 py-0.5 rounded-md bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40" dir="ltr">
                            {custOrderNumber}
                          </span>
                        )}

                        <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-white dark:bg-[#0B132B] text-[#1A3668] dark:text-[#E6C275] border border-slate-200 dark:border-[#C5A059]/30 flex items-center gap-1 shadow-2xs">
                          <span>🛍️</span>
                          <span>{custStore}</span>
                        </span>

                        {s.additionalCustomers && s.additionalCustomers.length > 0 ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#1A3668]/10 text-[#1A3668] dark:bg-white/10 dark:text-slate-200 border border-[#1A3668]/20 dark:border-white/15">
                            {matchedCust ? 'طردك ضمن شحنة مجمعة' : 'شحنة مجمعة'}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#1A3668]/10 text-[#1A3668] dark:bg-white/10 dark:text-slate-200 border border-[#1A3668]/20 dark:border-white/15">
                            شحنة فردية
                          </span>
                        )}

                        {s.isExpedited && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-[#C5A059] text-[#1A3668] flex items-center gap-1 shadow-xs">
                            <Zap className="w-3 h-3 fill-current" />
                            <span>مستعجلة</span>
                          </span>
                        )}

                        {unreadNotifs > 0 && (
                          <span
                            className="px-1.5 py-0.5 rounded-full bg-[#C5A059] text-[#1A3668] font-black text-[10px] flex items-center gap-0.5 shadow-xs animate-pulse"
                            title={`${unreadNotifs} إشعارات جديدة`}
                          >
                            <Bell className="w-3 h-3 fill-current" />
                            <span>{unreadNotifs}</span>
                          </span>
                        )}
                      </div>

                      {/* Route & Destination */}
                      <div className="flex items-center gap-1.5 mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        <span>{s.origin || 'شنتشن'}</span>
                        <ArrowRight className="w-3 h-3 text-[#C5A059] shrink-0" />
                        <span className="font-bold text-[#1A3668] dark:text-white">{custLocation}</span>
                      </div>
                    </div>

                    {/* Status Badge */}
                    <div
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border flex items-center gap-1.5 shrink-0 ${badge.bgClass}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass} animate-pulse`} />
                      <span>{badge.label}</span>
                    </div>

                  </div>

                  {/* Customer Package Contents Callout if available */}
                  {(matchedCust?.packageDetails || matchedCust?.itemsCount) && (
                    <div className="mb-2.5 px-3 py-1.5 rounded-xl bg-amber-500/10 dark:bg-[#C5A059]/10 border border-[#C5A059]/30 text-right flex items-center justify-between text-xs">
                      <span className="text-[#1A3668] dark:text-[#E6C275] font-bold truncate">
                        📦 {matchedCust.packageDetails || 'طردك المسجل'}
                      </span>
                      {matchedCust.itemsCount && (
                        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                          {matchedCust.itemsCount} قطع
                        </span>
                      )}
                    </div>
                  )}

                  {/* Stage & Location Row */}
                  <div className="bg-[#F3F4F6] dark:bg-[#0B132B] rounded-2xl p-3 mb-3 space-y-2 text-right border border-slate-200/80 dark:border-slate-800">
                    
                    {/* Current Stage */}
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">
                        {matchedCust ? 'مرحلة طردك:' : 'المرحلة الحالية:'}
                      </span>
                      <span className="font-bold text-[#1A3668] dark:text-[#E6C275] flex items-center gap-1">
                        <StatusIcon className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span>{custStageName}</span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">({custStageNum}/8)</span>
                      </span>
                    </div>

                    {/* Current Location on Map */}
                    {custLocationLabel && (
                      <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-200 dark:border-slate-800">
                        <span className="text-slate-500 dark:text-slate-400 font-medium">الموقع الحالي:</span>
                        <span className="font-bold text-[#1A3668] dark:text-slate-200 flex items-center gap-1 truncate max-w-[200px]" title={custLocationLabel}>
                          <MapPin className="w-3.5 h-3.5 text-[#C5A059] shrink-0" />
                          <span className="truncate">{custLocationLabel}</span>
                        </span>
                      </div>
                    )}

                    {/* Estimated Delivery */}
                    <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-200 dark:border-slate-800">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">الموعد المتوقع:</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span>{formatDateAr(eff.estimatedDelivery)}</span>
                      </span>
                    </div>

                  </div>

                  {/* Progress Bar & Percentage */}
                  <div className="space-y-1.5 mb-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {matchedCust ? 'نسبة تقدم طردك:' : 'نسبة تقدم الشحن:'}
                      </span>
                      <span className="font-mono font-black text-xs text-[#1A3668] dark:text-[#E6C275]">{custProgress}%</span>
                    </div>
                    <div className="w-full h-2.5 bg-white dark:bg-[#0B132B] rounded-full overflow-hidden p-0.5 border border-slate-200 dark:border-slate-700">
                      <div
                        className="h-full rounded-full transition-all duration-500 bg-gradient-to-r from-[#1A3668] via-[#C5A059] to-[#C5A059]"
                        style={{ width: `${custProgress}%` }}
                      />
                    </div>
                  </div>

                  {/* Bottom Action Footer */}
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        آخر تحديث: {formatDateAr(eff.updatedAt)}
                      </span>

                      {(() => {
                        const inv = customerInvoices.find(
                          (i) => i.shipmentId === s.id || i.trackingNumber === s.trackingNumber
                        );
                        if (!inv) return null;
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedInvoiceModal(inv);
                            }}
                            className="px-2.5 py-1 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-[11px] font-bold transition-all flex items-center gap-1 border border-[#C5A059] shadow-xs cursor-pointer"
                            title="عرض وطباعة فاتورة تسليم الطلب"
                          >
                            <FileText className="w-3 h-3 text-[#C5A059]" />
                            <span>فاتورة التسليم</span>
                          </button>
                        );
                      })()}
                    </div>

                    <button
                      type="button"
                      className="px-3.5 py-1.5 rounded-xl bg-[#1A3668] group-hover:bg-[#C5A059] text-white group-hover:text-[#1A3668] text-xs font-bold transition-colors flex items-center gap-1.5"
                    >
                      <span>تتبع الشحنة</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* 5. Load More Pagination Button */}
      {filteredShipments.length > pageLimit && (
        <div className="text-center pt-4">
          <button
            type="button"
            onClick={() => setPageLimit((prev) => prev + 6)}
            className="px-6 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 text-[#1A3668] dark:text-[#E6C275] border border-slate-200 dark:border-slate-700 text-xs font-bold rounded-2xl shadow-xs transition-all active:scale-95 cursor-pointer"
          >
            تحميل المزيد من الشحنات ({filteredShipments.length - pageLimit} متبقية)
          </button>
        </div>
      )}

      {/* Delivery Invoice View / Download Modal */}
      <DeliveryInvoiceModal
        invoice={selectedInvoiceModal}
        isOpen={!!selectedInvoiceModal}
        onClose={() => setSelectedInvoiceModal(null)}
        storeName={settings?.storeName}
        logoUrl={settings?.logoUrl}
      />

    </div>
  );
};
