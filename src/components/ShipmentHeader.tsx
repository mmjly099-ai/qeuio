import React, { useState } from 'react';
import {
  Package,
  ArrowLeft,
  Calendar,
  MapPin,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Zap,
  Users,
  Share2,
  Check,
  User,
  Phone,
  Layers,
  Copy,
  FileText,
  Navigation,
  RefreshCw,
  ShoppingBag,
  Award,
} from 'lucide-react';
import { Shipment, ShipmentCustomer } from '../types';
import { formatArabicDateShort, getStatusDetails } from '../utils/formatters';
import { resolveEffectiveShipmentForCustomer } from '../utils/stageEngine';
import { getUnifiedTrackingUrl, copyToClipboard } from '../utils/siteUrl';

interface ShipmentHeaderProps {
  shipment: Shipment;
  matchedCustomer?: ShipmentCustomer | null;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  onOpenExpediteModal?: () => void;
}

export const ShipmentHeader: React.FC<ShipmentHeaderProps> = ({
  shipment,
  matchedCustomer,
  onRefresh,
  isRefreshing = false,
  onOpenExpediteModal,
}) => {
  const [hasCopiedLink, setHasCopiedLink] = useState(false);
  const [hasCopiedTrack, setHasCopiedTrack] = useState(false);

  const effectiveShipment = resolveEffectiveShipmentForCustomer(shipment, matchedCustomer);
  const isConsolidated = !!(shipment.additionalCustomers && shipment.additionalCustomers.length > 0);
  const isCompleted =
    effectiveShipment.status === 'completed' ||
    (effectiveShipment.currentStageNumber >= 8 &&
      effectiveShipment.status !== 'paused' &&
      effectiveShipment.status !== 'delayed' &&
      effectiveShipment.status !== 'current') ||
    effectiveShipment.stages?.find((s) => s.stageNumber === 8)?.status === 'completed' ||
    !!effectiveShipment.deliveredAt;
  const statusInfo = getStatusDetails(isCompleted ? 'completed' : effectiveShipment.status);

  // Customer Data Resolution
  const effectiveCustomerName = matchedCustomer?.name || shipment.customerName;
  const effectiveCustomerPhone = matchedCustomer?.phone || shipment.phone;
  const effectiveOrderLocation =
    matchedCustomer?.orderLocation ||
    matchedCustomer?.deliveryAddress ||
    shipment.orderLocation ||
    shipment.destination;
  const effectivePackageDetails = matchedCustomer?.packageDetails || shipment.notes;
  const effectiveItemsCount = matchedCustomer?.itemsCount || shipment.piecesCount;
  const effectiveOrderNumber =
    matchedCustomer?.customerOrderNumber ||
    shipment.customerOrderNumber ||
    shipment.orderId ||
    shipment.orderNumber;
  const effectiveSource =
    matchedCustomer?.shipmentSource ||
    matchedCustomer?.orderWebsite ||
    shipment.shipmentSource ||
    shipment.orderWebsite ||
    'SHEIN';

  const handleShareTrackingLink = async () => {
    const activePhone = matchedCustomer?.phone || shipment.phone;
    const url = getUnifiedTrackingUrl(shipment.trackingNumber, activePhone);
    await copyToClipboard(url);
    setHasCopiedLink(true);
    setTimeout(() => setHasCopiedLink(false), 2400);
  };

  const handleCopyTrackingNumber = async () => {
    await copyToClipboard(shipment.trackingNumber);
    setHasCopiedTrack(true);
    setTimeout(() => setHasCopiedTrack(false), 2400);
  };

  return (
    <div id="shipment-comprehensive-header" className="w-full space-y-4">
      {/* 1. Main Shipment Master Card */}
      <div className="w-full bg-[#1A3668] text-white rounded-3xl p-5 sm:p-7 shadow-lg border border-[#C5A059]/30 relative overflow-hidden">
        {/* Decorative Luxury Gold Glows */}
        <div className="absolute top-0 right-0 w-72 h-72 bg-[#C5A059]/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />
        <div className="absolute bottom-0 left-0 w-60 h-60 bg-[#C5A059]/5 rounded-full blur-2xl pointer-events-none" />

        {/* Top Header Row: Tracking Number, Badges, and Action Buttons */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/10 relative z-10">
          {/* Tracking Number & Type */}
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl overflow-hidden flex items-center justify-center border border-[#C5A059] shrink-0 shadow-md">
              <img
                src="/logo.png"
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
                <span className="text-xs font-semibold text-slate-300">
                  بوليصة تتبع الطلب
                </span>
                <button
                  type="button"
                  onClick={handleCopyTrackingNumber}
                  className="text-[10px] text-[#C5A059] hover:text-[#E6C275] flex items-center gap-1 font-bold cursor-pointer"
                  title="نسخ رقم بوليصة الطلب"
                >
                  {hasCopiedTrack ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{hasCopiedTrack ? 'تم النسخ' : 'نسخ'}</span>
                </button>
              </div>

              <div className="flex items-center gap-2.5 mt-0.5 flex-wrap">
                <span
                  className="text-xl sm:text-2xl font-black tracking-wider text-white font-mono select-all"
                  dir="ltr"
                >
                  {shipment.trackingNumber}
                </span>

                {isConsolidated ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#C5A059] text-[#1A3668] shadow-xs flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    <span>شحنة مجمعة</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/10 text-white border border-white/20 flex items-center gap-1">
                    <Package className="w-3 h-3 text-[#C5A059]" />
                    <span>فردية</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Current Stage Status Pill & Action Buttons */}
          <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
            {/* Status Pill */}
            <div className="px-3.5 py-2 rounded-2xl bg-white/10 border border-[#C5A059]/40 backdrop-blur-sm flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${statusInfo.dotClass}`} />
              <div className="text-right">
                <span className="text-[10px] text-slate-300 block font-medium">المرحلة الحالية:</span>
                <span className="text-xs sm:text-sm font-bold text-[#E6C275]">
                  {isCompleted ? 'تم التسليم بنجاح' : (effectiveShipment.currentStage || 'جاري المعالجة')}
                </span>
              </div>
            </div>

            {/* Expedite Shipment Button */}
            {onOpenExpediteModal && (
              <button
                id="header-expedite-btn"
                type="button"
                onClick={onOpenExpediteModal}
                className="px-3.5 py-2 rounded-2xl text-xs font-bold transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer shadow-xs bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] font-black"
                title="طلب استعجال وصول الطلب"
              >
                <Zap className="w-3.5 h-3.5 fill-current text-[#1A3668]" />
                <span>{shipment.isExpedited ? 'طلب مستعجل ⚡' : 'استعجال الطلب ⚡'}</span>
              </button>
            )}

            {/* Share Tracking Link */}
            <button
              id="share-tracking-link-btn"
              type="button"
              onClick={handleShareTrackingLink}
              className={`px-3 py-2 rounded-2xl text-xs font-bold transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer shadow-xs border ${
                hasCopiedLink
                  ? 'bg-[#C5A059] text-[#1A3668] border-[#C5A059]'
                  : 'bg-white/10 hover:bg-white/20 text-white border-white/15'
              }`}
              title="مشاركة رابط تتبع الطلب"
            >
              {hasCopiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#1A3668]" />
                  <span>تم نسخ الرابط!</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>مشاركة الرابط</span>
                </>
              )}
            </button>

            {/* Refresh Button */}
            {onRefresh && (
              <button
                id="refresh-shipment-btn"
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-all active:scale-95 disabled:opacity-50 cursor-pointer border border-white/15"
                title="تحديث بيانات الطلب اللحظية"
                aria-label="تحديث بيانات الطلب"
              >
                <RefreshCw className={`w-4 h-4 text-[#C5A059] ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {/* Organized 4-Item Grid of Core Logistics Data */}
        <div className="py-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 relative z-10">
          {/* Card 1: Current Location */}
          <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#C5A059]/20 text-[#C5A059] flex items-center justify-center shrink-0 mt-0.5">
              <Navigation className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] text-slate-300 font-medium block">الموقع اللوجستي الحالي</span>
              <span className="text-sm font-bold text-white truncate block">
                {isCompleted
                  ? (effectiveOrderLocation || effectiveShipment.currentLocation || 'تم التسليم للعميل')
                  : (effectiveShipment.currentLocation || 'مطار الرياض الدولي')}
              </span>
              <span className="text-[10px] text-[#C5A059] font-medium block mt-0.5">
                {isCompleted
                  ? 'مكتملة ومُسلّمة (8 من 8)'
                  : effectiveShipment.status === 'paused'
                  ? `المرحلة ${effectiveShipment.currentStageNumber || 1} من 8 (متوقفة مؤقتاً)`
                  : effectiveShipment.status === 'delayed'
                  ? `المرحلة ${effectiveShipment.currentStageNumber || 1} من 8 (تأخير مؤقت)`
                  : `المرحلة ${effectiveShipment.currentStageNumber || 1} من 8`}
              </span>
            </div>
          </div>

          {/* Card 2: Estimated Delivery */}
          <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/10 text-[#C5A059] flex items-center justify-center shrink-0 mt-0.5">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] text-slate-300 font-medium block">الموعد المتوقع للتسليم</span>
              <span className="text-sm font-bold text-white block">
                {formatArabicDateShort(effectiveShipment.estimatedDelivery)}
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                حسب جدول خط الشحن
              </span>
            </div>
          </div>

          {/* Card 3: International Transit Route */}
          <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/10 text-[#C5A059] flex items-center justify-center shrink-0 mt-0.5">
              <MapPin className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] text-slate-300 font-medium block">مسار خط الشحن</span>
              <div className="flex items-center gap-1.5 text-xs font-bold text-white mt-0.5 truncate">
                <span>{shipment.origin || 'شنتشن'}</span>
                <ArrowLeft className="w-3 h-3 text-[#C5A059] shrink-0" />
                <span>{effectiveOrderLocation || shipment.destination || 'صنعاء'}</span>
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                شحن جوي ثم بري مباشر
              </span>
            </div>
          </div>

          {/* Card 4: Total Package / Pieces Specs */}
          <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#C5A059]/20 text-[#C5A059] flex items-center justify-center shrink-0 mt-0.5">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] text-slate-300 font-medium block">مواصفات الطرود والقطع</span>
              <span className="text-sm font-bold text-white block">
                {effectiveItemsCount ? `${effectiveItemsCount} قطعة` : 'طرد قياسي'}
              </span>
              <span className="text-[10px] text-[#C5A059] font-medium block mt-0.5">
                {isConsolidated ? 'حاوية شحن مجمعة' : 'شحنة مفردة خاصة'}
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Status & Update Timestamp */}
        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between text-xs text-slate-300 gap-2 relative z-10">
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-[#C5A059]" />
            <span>تاريخ آخر تحديث لوجستي:</span>
            <span className="font-semibold text-white">
              {formatArabicDateShort(effectiveShipment.updatedAt)}
            </span>
          </div>

          {effectiveShipment.status === 'delayed' && (
            <div className="flex items-center gap-1.5 text-[#C5A059] font-bold bg-[#C5A059]/15 px-2.5 py-1 rounded-xl border border-[#C5A059]/30">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>يوجد تأخير لوجستي بسيط جاري متابعته مع الجمارك</span>
            </div>
          )}
        </div>
      </div>

      {/* 2. Comprehensive Customer & Order Location Details Card (بيانات العميل وموقع الطلب كاملة) */}
      <div
        id="customer-order-details-card"
        className="w-full bg-white dark:bg-[#132240] rounded-3xl p-5 sm:p-6 shadow-sm border border-slate-200 dark:border-[#C5A059]/30 transition-colors"
      >
        {/* Card Title */}
        <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold shadow-xs">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-[#1A3668] dark:text-white">
                بيانات الطلب والعميل
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                المعلومات المسجلة ومصدر الشحنة وموقع التسليم
              </p>
            </div>
          </div>

          <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-[#E6C275] border border-[#1A3668]/15 dark:border-[#C5A059]/30">
            {isConsolidated ? 'طرد العميل ضمن الشحنة' : 'العميل المسجل'}
          </span>
        </div>

        {/* Customer & Order Location Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 text-right">
          {/* Item 1: Customer Name */}
          <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200/80 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <User className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>اسم العميل المستلم:</span>
            </div>
            <div className="text-sm font-black text-[#1A3668] dark:text-white">
              {effectiveCustomerName}
            </div>
          </div>

          {/* Item 2: Customer Phone */}
          <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200/80 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <Phone className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>رقم الهاتف المسجل:</span>
            </div>
            <div className="font-mono text-sm font-black text-[#1A3668] dark:text-[#E6C275]" dir="ltr">
              {effectiveCustomerPhone}
            </div>
          </div>

          {/* Item 3: Order Location (موقع الطلب والتسليم) */}
          <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200/80 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <MapPin className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>موقع الطلب والتسليم:</span>
            </div>
            <div className="text-sm font-black text-[#1A3668] dark:text-white truncate">
              {effectiveOrderLocation || 'صنعاء، اليمن'}
            </div>
          </div>

          {/* Item 4: Shipment Source (مصدر الشحنة والمتجر) */}
          <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200/80 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <ShoppingBag className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>مصدر الشحنة / المتجر:</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="px-2.5 py-0.5 rounded-lg bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40 text-xs sm:text-sm font-black inline-flex items-center gap-1 shadow-2xs">
                <span>🛍️</span>
                <span>{effectiveSource}</span>
              </span>
            </div>
          </div>

          {/* Item 4: Package & Order Details */}
          {effectivePackageDetails && (
            <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200/80 dark:border-slate-800 space-y-1 sm:col-span-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <ShoppingBag className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>محتوى وتفاصيل طرد العميل:</span>
              </div>
              <div className="text-xs sm:text-sm font-bold text-[#1A3668] dark:text-slate-200">
                {effectivePackageDetails}
              </div>
            </div>
          )}

          {/* Item 5: Order Number if available */}
          {effectiveOrderNumber && (
            <div className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200/80 dark:border-slate-800 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <FileText className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>رقم الطلب الخاص بالعميل:</span>
              </div>
              <div className="font-mono text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white" dir="ltr">
                {effectiveOrderNumber}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
