import React, { useState, useMemo } from 'react';
import {
  Package,
  Layers,
  Search,
  Filter,
  ArrowRight,
  MapPin,
  Clock,
  Sparkles,
  ShoppingBag,
  CheckCircle2,
  Truck,
  Phone,
  User,
  ChevronLeft,
  ExternalLink,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Shipment, StoreSettings } from '../types';
import { formatArabicDateShort, getStatusDetails, calculateShipmentProgress } from '../utils/formatters';

interface FrontShipmentsSectionProps {
  shipments: Shipment[];
  customerPhone?: string;
  customerShipments?: Shipment[];
  onSelectShipment: (shipment: Shipment) => void;
  onOpenMyShipments: () => void;
  onSearchByPhone?: (phone: string) => void;
  isDarkMode?: boolean;
}

export const FrontShipmentsSection: React.FC<FrontShipmentsSectionProps> = ({
  shipments,
  customerPhone,
  customerShipments = [],
  onSelectShipment,
  onOpenMyShipments,
  onSearchByPhone,
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'my'>(customerPhone ? 'my' : 'all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'delivered'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [phoneInput, setPhoneInput] = useState('');

  // If customerPhone is provided and was previously on 'all', auto-adapt
  React.useEffect(() => {
    if (customerPhone && activeTab !== 'my' && customerShipments.length > 0) {
      setActiveTab('my');
    }
  }, [customerPhone, customerShipments.length]);

  // Determine which list to display
  const baseList = useMemo(() => {
    if (activeTab === 'my') {
      return customerShipments.length > 0 ? customerShipments : [];
    }
    return shipments;
  }, [activeTab, customerShipments, shipments]);

  // Filter list by status & search query
  const filteredList = useMemo(() => {
    let list = [...baseList];

    // Status Filter
    if (statusFilter === 'active') {
      list = list.filter((s) => s.status !== 'completed');
    } else if (statusFilter === 'delivered') {
      list = list.filter((s) => s.status === 'completed');
    }

    // Text Search Query
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((s) => {
        const trackMatch = s.trackingNumber.toLowerCase().includes(q);
        const nameMatch = s.customerName?.toLowerCase().includes(q);
        const phoneMatch = s.phone?.includes(q);
        const destMatch = s.destination?.toLowerCase().includes(q);
        const sourceMatch = s.shipmentSource?.toLowerCase().includes(q) || s.orderWebsite?.toLowerCase().includes(q);
        const stageMatch = s.currentStage?.toLowerCase().includes(q);
        return trackMatch || nameMatch || phoneMatch || destMatch || sourceMatch || stageMatch;
      });
    }

    return list;
  }, [baseList, statusFilter, searchQuery]);

  const handlePhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneInput.trim() && onSearchByPhone) {
      onSearchByPhone(phoneInput.trim());
    }
  };

  return (
    <section
      id="front-shipments-section"
      aria-label="قسم الشحنات والطرود المسجلة"
      className="w-full bg-white dark:bg-[#132240] rounded-3xl p-4 sm:p-7 border border-slate-200/90 dark:border-[#C5A059]/30 shadow-md space-y-5 transition-colors overflow-hidden relative"
    >
      {/* Top Header & Visual Brand Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1A3668] to-[#214378] text-[#E6C275] border border-[#C5A059]/40 flex items-center justify-center shrink-0 shadow-sm">
            <Package className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-[#1A3668] dark:text-white">
                قسم الشحنات والطرود (Darp)
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40">
                {baseList.length} شحنة
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              استعراض فوري للشحنات والطرود وحالاتها اللوجستية بدقة لحظية
            </p>
          </div>
        </div>

        {/* View Full My Shipments Screen CTA */}
        <button
          type="button"
          onClick={onOpenMyShipments}
          className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#1A3668] hover:bg-[#132649] active:scale-95 text-[#E6C275] border border-[#C5A059]/60 text-xs font-black shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer touch-manipulation select-none"
        >
          <Layers className="w-4 h-4 text-[#C5A059]" />
          <span>فتح قسم شحناتي بالكامل</span>
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Main Tabs Switcher: "جميع الشحنات النشطة" vs "شحناتي الخاصة" */}
      <div className="grid grid-cols-2 p-1.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 gap-1.5 shadow-inner">
        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`min-h-[46px] py-2 px-3 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer touch-manipulation select-none active:scale-[0.98] ${
            activeTab === 'all'
              ? 'bg-[#1A3668] text-[#E6C275] shadow-md border border-[#C5A059]/50'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#1A3668] dark:hover:text-white'
          }`}
        >
          <Truck className="w-4 h-4 text-[#C5A059]" />
          <span>شحنات قيد النقل والتوصيل ({shipments.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('my')}
          className={`min-h-[46px] py-2 px-3 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer touch-manipulation select-none active:scale-[0.98] ${
            activeTab === 'my'
              ? 'bg-[#1A3668] text-[#E6C275] shadow-md border border-[#C5A059]/50'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#1A3668] dark:hover:text-white'
          }`}
        >
          <User className="w-4 h-4 text-[#C5A059]" />
          <span>
            {customerPhone
              ? `شحناتي المسجلة (${customerShipments.length})`
              : 'شحناتي برقم الهاتف'}
          </span>
        </button>
      </div>

      {/* If "My Shipments" tab is active and no phone logged in, prompt quick phone lookup */}
      {activeTab === 'my' && !customerPhone && (
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-[#1A3668]/5 to-[#C5A059]/10 border border-[#C5A059]/30 text-right space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#1A3668] dark:text-[#E6C275]">
            <Phone className="w-4 h-4 text-[#C5A059]" />
            <span>أدخل رقم هاتفك لعرض جميع شحناتك المسجلة فوراً:</span>
          </div>
          <form onSubmit={handlePhoneSubmit} className="flex flex-col sm:flex-row gap-2">
            <input
              type="tel"
              placeholder="مثال: 782155547 أو 771234567"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              dir="ltr"
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-[#1A3668] dark:text-white font-bold text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A059] touch-manipulation"
            />
            <button
              type="submit"
              className="min-h-[46px] px-6 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] active:scale-95 text-[#E6C275] border border-[#C5A059]/50 font-bold text-xs shadow-xs transition-all cursor-pointer touch-manipulation flex items-center justify-center gap-1.5"
            >
              <Search className="w-4 h-4" />
              <span>استعراض شحناتي</span>
            </button>
          </form>
        </div>
      )}

      {/* Filter and Search Bar for the active list */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* Search input */}
        <div className="relative flex-1">
          <input
            type="text"
            placeholder="بحث برقم الشحنة، المتجر (SHEIN/Temu)، أو المدينة..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[44px] pr-10 pl-4 rounded-xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059] transition-all touch-manipulation"
          />
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-slate-600 px-1 cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>

        {/* Status Filter Tabs (Touch Ergonomic) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 select-none">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`min-h-[42px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer touch-manipulation active:scale-95 shrink-0 ${
              statusFilter === 'all'
                ? 'bg-[#1A3668] text-white dark:bg-[#C5A059] dark:text-[#1A3668] shadow-xs'
                : 'bg-[#F3F4F6] dark:bg-[#0B132B] text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            الكل
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('active')}
            className={`min-h-[42px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer touch-manipulation active:scale-95 shrink-0 ${
              statusFilter === 'active'
                ? 'bg-[#1A3668] text-white dark:bg-[#C5A059] dark:text-[#1A3668] shadow-xs'
                : 'bg-[#F3F4F6] dark:bg-[#0B132B] text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            قيد الشحن
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('delivered')}
            className={`min-h-[42px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer touch-manipulation active:scale-95 shrink-0 ${
              statusFilter === 'delivered'
                ? 'bg-[#1A3668] text-white dark:bg-[#C5A059] dark:text-[#1A3668] shadow-xs'
                : 'bg-[#F3F4F6] dark:bg-[#0B132B] text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            تم التسليم
          </button>
        </div>
      </div>

      {/* Shipment Cards Grid */}
      {filteredList.length === 0 ? (
        <div className="py-12 text-center rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-dashed border-slate-300 dark:border-slate-800 space-y-2">
          <Package className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-600 dark:text-slate-400">
            {activeTab === 'my' && !customerPhone
              ? 'أدخل رقم هاتفك أعلاه لعرض شحناتك المسجلة'
              : 'لا توجد شحنات مطابقة لخيارات البحث الحالية'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          {filteredList.map((item, idx) => {
            const statusInfo = getStatusDetails(item.status);
            const source = item.shipmentSource || item.orderWebsite || 'متجر معتمد';

            return (
              <motion.div
                key={`front-ship-${item.id || item.trackingNumber || 'item'}-${idx}`}
                onClick={() => onSelectShipment(item)}
                whileTap={{ scale: 0.98 }}
                className="group relative bg-[#F3F4F6] dark:bg-[#0B132B] hover:bg-white dark:hover:bg-[#152548] p-4 sm:p-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 hover:border-[#C5A059] shadow-xs hover:shadow-md transition-all cursor-pointer touch-manipulation select-none space-y-3"
              >
                {/* Top Row: Tracking Number & Store Source Badge */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm sm:text-base font-black text-[#1A3668] dark:text-white tracking-wide" dir="ltr">
                      {item.trackingNumber}
                    </span>
                    {item.isExpedited && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-500/30">
                        ⚡ مستعجل
                      </span>
                    )}
                  </div>

                  {/* Store / Source Badge */}
                  <span className="px-2.5 py-1 rounded-lg text-xs font-black bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40 flex items-center gap-1 shadow-2xs">
                    <ShoppingBag className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>{source}</span>
                  </span>
                </div>

                {/* Middle Info: Stage & Destination */}
                <div className="grid grid-cols-2 gap-2 text-right pt-1">
                  <div className="p-2 rounded-xl bg-white dark:bg-[#132240] border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block font-medium">المرحلة الحالية:</span>
                    <span className="text-xs font-bold text-[#1A3668] dark:text-slate-200 truncate block">
                      {item.currentStage || 'قيد النقل والتوصيل'}
                    </span>
                  </div>

                  <div className="p-2 rounded-xl bg-white dark:bg-[#132240] border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block font-medium">الوجهة والتسليم:</span>
                    <span className="text-xs font-bold text-[#1A3668] dark:text-slate-200 truncate block">
                      {item.destination || 'صنعاء، اليمن'}
                    </span>
                  </div>
                </div>

                {/* Progress bar visual indicator */}
                {(() => {
                  const progressPct = calculateShipmentProgress(item);
                  return (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        <span>مستوى الإنجاز ({progressPct}%)</span>
                        <span className="text-[#C5A059]">المرحلة {item.currentStageNumber || 1} من 8</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#1A3668] via-[#C5A059] to-[#E6C275] transition-all duration-300"
                          style={{ width: `${Math.max(5, progressPct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* Bottom Row: Customer & Quick Touch CTA */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800/80">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    <span>العميل: </span>
                    <span className="font-bold text-[#1A3668] dark:text-slate-200">
                      {item.customerName || 'عميل Darp'}
                    </span>
                  </div>

                  <div className="inline-flex items-center gap-1 text-xs font-black text-[#1A3668] dark:text-[#E6C275] group-hover:text-[#C5A059] transition-colors">
                    <span>تتبع الشحنة</span>
                    <ArrowRight className="w-3.5 h-3.5 transform group-hover:-translate-x-1 transition-transform" />
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Bottom Summary Bar with Quick Access */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          <span>بيانات حية مباشرة متصلة بأنظمة الشحن والمستودعات</span>
        </div>

        <button
          type="button"
          onClick={onOpenMyShipments}
          className="text-xs font-black text-[#1A3668] dark:text-[#E6C275] hover:underline cursor-pointer flex items-center gap-1.5"
        >
          <span>عرض جميع الشحنات والأرشيف الكامل ➔</span>
        </button>
      </div>
    </section>
  );
};
