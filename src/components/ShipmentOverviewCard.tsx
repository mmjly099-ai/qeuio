import React from 'react';
import { Package, MapPin, RefreshCw, Calendar, Clock, Target, ShieldCheck, User, Users, CheckCircle2, Zap } from 'lucide-react';
import { Shipment, ShipmentCustomer } from '../types';
import { formatArabicDate, formatArabicDateShort, getStatusDetails } from '../utils/formatters';
import { resolveEffectiveShipmentForCustomer } from '../utils/stageEngine';

interface ShipmentOverviewCardProps {
  shipment: Shipment;
  matchedCustomer?: ShipmentCustomer | null;
  onOpenExpediteModal?: () => void;
}

export const ShipmentOverviewCard: React.FC<ShipmentOverviewCardProps> = ({
  shipment,
  matchedCustomer,
  onOpenExpediteModal,
}) => {
  const effectiveShipment = resolveEffectiveShipmentForCustomer(shipment, matchedCustomer);
  const statusInfo = getStatusDetails(effectiveShipment.status);
  const isConsolidated = !!(shipment.additionalCustomers && shipment.additionalCustomers.length > 0);
  const effectiveCustomerName = matchedCustomer?.name || shipment.customerName;
  const effectiveCustomerPhone = matchedCustomer?.phone || shipment.phone;
  const isCustCompleted = effectiveShipment.status === 'completed';
  const effectiveStage = effectiveShipment.currentStage;
  const effectiveDestination = effectiveShipment.destination || 'صنعاء، اليمن';

  const overviewItems = [
    {
      id: 'item-tracking',
      icon: Package,
      label: 'رقم الشحنة',
      value: shipment.trackingNumber,
      isMono: true,
      iconColor: 'text-[#1A3668]',
      bgColor: 'bg-[#1A3668]/10',
    },
    {
      id: 'item-location',
      icon: MapPin,
      label: 'الموقع الحالي',
      value: effectiveShipment.currentLocation || 'مطار الرياض الدولي',
      isMono: false,
      iconColor: 'text-[#C5A059]',
      bgColor: 'bg-[#C5A059]/15',
    },
    {
      id: 'item-status',
      icon: RefreshCw,
      label: 'الحالة الحالية',
      value: effectiveStage,
      isMono: false,
      badge: isCustCompleted ? 'تم التسليم بنجاح' : statusInfo.label,
      badgeClass: isCustCompleted ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : statusInfo.badgeClass,
      iconColor: 'text-[#1A3668]',
      bgColor: 'bg-[#1A3668]/10',
    },
    {
      id: 'item-type',
      icon: isConsolidated ? Users : Package,
      label: 'نوع الشحنة',
      value: isConsolidated ? 'شحنة مجمعة' : 'فردية',
      isMono: false,
      badge: isConsolidated ? 'شحنة مجمعة' : 'فردية',
      badgeClass: 'bg-[#C5A059]/20 text-[#1A3668] border-[#C5A059]/40',
      iconColor: 'text-[#C5A059]',
      bgColor: 'bg-[#C5A059]/15',
    },
    {
      id: 'item-eta',
      icon: Clock,
      label: 'الموعد المتوقع للتسليم',
      value: formatArabicDateShort(effectiveShipment.estimatedDelivery),
      isMono: false,
      iconColor: 'text-[#1A3668]',
      bgColor: 'bg-[#1A3668]/10',
    },
    {
      id: 'item-destination',
      icon: Target,
      label: 'الوجهة النهائية',
      value: effectiveDestination,
      isMono: false,
      iconColor: 'text-[#C5A059]',
      bgColor: 'bg-[#C5A059]/15',
    },
  ];

  return (
    <div id="shipment-overview-card" className="w-full bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200/80 dark:border-[#C5A059]/30 transition-colors">
      
      {/* Top Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-3 border-b border-slate-300/70 dark:border-[#C5A059]/20">
        <div className="flex items-center gap-2">
          <div className="w-2.5 h-6 bg-[#C5A059] rounded-full" />
          <h2 className="text-lg font-black text-[#1A3668] dark:text-white">ملخص الشحنة</h2>
        </div>

        {/* Classification Tag & Expedite Button */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Shipment Classification Badge */}
          {isConsolidated ? (
            <div className="flex items-center gap-1.5 text-xs font-black text-[#1A3668] dark:text-[#E6C275] bg-[#C5A059]/20 px-3 py-1.5 rounded-xl border border-[#C5A059]/40 shadow-xs">
              <Users className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>شحنة مجمعة</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-black text-[#1A3668] dark:text-slate-200 bg-[#1A3668]/10 dark:bg-white/10 px-3 py-1.5 rounded-xl border border-[#1A3668]/20 dark:border-white/15">
              <Package className="w-3.5 h-3.5 text-[#1A3668] dark:text-[#C5A059]" />
              <span>شحنة فردية</span>
            </div>
          )}

          {/* Expedite Shipment Action Button */}
          {onOpenExpediteModal && (
            <button
              type="button"
              id="expedite-shipment-btn"
              onClick={onOpenExpediteModal}
              className="px-3.5 py-1.5 rounded-xl text-xs font-black transition-all shadow-xs active:scale-95 flex items-center gap-1.5 cursor-pointer bg-[#1A3668] hover:bg-[#132649] dark:bg-[#C5A059] dark:hover:bg-[#b08d47] text-white dark:text-[#1A3668] border border-[#C5A059]/40"
              title="طلب استعجال وصول الشحنة"
            >
              <Zap className="w-3.5 h-3.5 fill-current text-[#C5A059] dark:text-[#1A3668]" />
              <span>{shipment.isExpedited ? 'شحنة مستعجلة ⚡' : 'استعجال الشحن ⚡'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Customer Associated with Shipment Banner */}
      <div className="mb-5 p-4 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold shrink-0 shadow-xs">
            <User className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-[#1A3668]/70 dark:text-slate-400 font-semibold">العميل المرتبط بالشحنة:</span>
              <span className="text-sm sm:text-base font-black text-[#1A3668] dark:text-white">
                {effectiveCustomerName}
              </span>
              <span className="font-mono text-xs font-bold text-[#1A3668] dark:text-[#E6C275] px-2 py-0.5 rounded-md bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-slate-700" dir="ltr">
                {effectiveCustomerPhone}
              </span>
              {matchedCustomer ? (
                matchedCustomer.customerOrderNumber ? (
                  <span className="text-xs font-mono font-bold text-[#1A3668] dark:text-[#C5A059] px-2 py-0.5 rounded-md bg-[#C5A059]/15 border border-[#C5A059]/30">
                    طلب: {matchedCustomer.customerOrderNumber}
                  </span>
                ) : null
              ) : (
                shipment.customerOrderNumber ? (
                  <span className="text-xs font-mono font-bold text-[#1A3668] dark:text-[#C5A059] px-2 py-0.5 rounded-md bg-[#C5A059]/15 border border-[#C5A059]/30">
                    طلب: {shipment.customerOrderNumber}
                  </span>
                ) : null
              )}
              {matchedCustomer ? (
                (matchedCustomer.shipmentSource || matchedCustomer.orderWebsite) ? (
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600">
                    🛍️ {matchedCustomer.shipmentSource || matchedCustomer.orderWebsite}
                  </span>
                ) : null
              ) : (
                (shipment.shipmentSource || shipment.orderWebsite) ? (
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600">
                    🛍️ {shipment.shipmentSource || shipment.orderWebsite}
                  </span>
                ) : null
              )}
              {matchedCustomer?.orderLocation && (
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600">
                  📍 {matchedCustomer.orderLocation}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-[#1A3668]/70 dark:text-slate-400 font-semibold">نوع الشحنة:</span>
              <span className="text-xs font-bold text-[#1A3668] dark:text-slate-200">
                {isConsolidated ? 'شحنة مجمعة (تحتوي على عدة عملاء)' : 'شحنة فردية (خاصة بهذا العميل)'}
              </span>
            </div>
          </div>
        </div>

        {shipment.isExpedited && (
          <div className="px-3 py-1.5 rounded-xl bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40 text-xs font-black flex items-center gap-1.5 self-start sm:self-auto">
            <Zap className="w-3.5 h-3.5 fill-current text-[#C5A059]" />
            <span>تم تفعيل أولوية الاستعجال</span>
          </div>
        )}
      </div>

      {/* Grid of 6 Overview Items */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
        {overviewItems.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.id}
              className="p-4 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300/80 dark:border-slate-700 hover:border-[#C5A059] dark:hover:border-[#C5A059] hover:shadow-xs transition-all flex items-start gap-3.5"
            >
              <div className={`w-10 h-10 rounded-xl ${item.bgColor} flex items-center justify-center shrink-0`}>
                <Icon className={`w-5 h-5 ${item.iconColor}`} />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-xs font-semibold text-[#1A3668]/70 dark:text-slate-400 block mb-0.5">
                  {item.label}
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-sm sm:text-base font-bold text-[#1A3668] dark:text-slate-100 truncate ${
                      item.isMono ? 'font-mono' : ''
                    }`}
                    dir={item.isMono ? 'ltr' : 'rtl'}
                  >
                    {item.value}
                  </span>
                  {item.badge && (
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${item.badgeClass}`}>
                      {item.badge}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Detailed Classification Section */}
      <div className="mt-5 pt-4 border-t border-slate-300/70 dark:border-slate-700">
        {isConsolidated ? (
          <div className="p-4 rounded-2xl bg-[#C5A059]/10 dark:bg-[#C5A059]/15 border border-[#C5A059]/30">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] shadow-xs shrink-0 font-bold">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-[#1A3668] dark:text-white">
                    شحنة مجمعة
                  </h3>
                  <p className="text-[11px] text-[#1A3668]/70 dark:text-slate-300">
                    هذه شحنة مجمعة مرتبطة بعدة عملاء تم دمج طرودهم معاً لتسريع الوصول
                  </p>
                </div>
              </div>

              <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#1A3668] text-[#C5A059] border border-[#C5A059]/40 self-start sm:self-auto">
                شحنة مجمعة
              </span>
            </div>

            {/* If a sub-customer or primary customer is active */}
            {matchedCustomer && (
              <div className="mt-3 p-3.5 rounded-xl bg-white dark:bg-[#0B132B] border border-[#C5A059]/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-[#1A3668] dark:text-white block">
                      طرد العميل: {effectiveCustomerName} ({effectiveCustomerPhone})
                    </span>
                    <span className="text-[11px] text-[#1A3668]/70 dark:text-slate-400">
                      {matchedCustomer.packageDetails ? `المحتويات: ${matchedCustomer.packageDetails}` : 'طرد مسجل ضمن الشحنة المجمعة'}
                      {matchedCustomer.itemsCount ? ` • عدد القطع: ${matchedCustomer.itemsCount}` : ''}
                    </span>
                  </div>
                </div>

                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded-lg shrink-0 ${
                    matchedCustomer.isDelivered
                      ? 'bg-[#C5A059]/25 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40'
                      : 'bg-[#1A3668] text-white border border-[#C5A059]/40'
                  }`}
                >
                  {matchedCustomer.isDelivered ? 'تم تسليم طردك ✓' : 'طردك في الطريق مع الشحنة المجمعة'}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-[#1A3668]/5 dark:bg-white/5 border border-[#1A3668]/20 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#1A3668] flex items-center justify-center text-[#C5A059] shadow-xs shrink-0">
                <Package className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs sm:text-sm font-black text-[#1A3668] dark:text-white">
                  شحنة فردية
                </h3>
                <p className="text-[11px] text-[#1A3668]/70 dark:text-slate-300">
                  هذه الشحنة فردية ومخصصة بالكامل للعميل <span className="font-bold text-[#1A3668] dark:text-white">{effectiveCustomerName}</span> برقم الهاتف <span className="font-mono font-bold text-[#1A3668] dark:text-[#E6C275]" dir="ltr">{effectiveCustomerPhone}</span>
                </p>
              </div>
            </div>

            <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#1A3668] text-white border border-[#C5A059]/40 self-start sm:self-auto">
              شحنة فردية
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
