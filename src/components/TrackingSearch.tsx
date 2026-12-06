import React, { useState } from 'react';
import { Search, Phone, Hash, ShieldCheck, ArrowLeft, AlertCircle, Loader2, Package, Layers, BookOpen } from 'lucide-react';
import { motion } from 'motion/react';


interface TrackingSearchProps {
  onSearch: (trackingNumber: string, phone: string) => Promise<void> | void;
  onLoginWithPhone?: (phone: string) => Promise<void> | void;
  onOpenMyShipments?: () => void;
  onOpenGuide?: () => void;
  isLoading: boolean;
  error?: string | null;
  initialTracking?: string;
  initialPhone?: string;
  requirePhoneVerification?: boolean;
  logoUrl?: string;
}

export const TrackingSearch: React.FC<TrackingSearchProps> = ({
  onSearch,
  onLoginWithPhone,
  onOpenMyShipments,
  onOpenGuide,
  isLoading,
  error,
  initialTracking = '',
  initialPhone = '',
  requirePhoneVerification = true,
  logoUrl,
}) => {
  const [searchMode, setSearchMode] = useState<'tracking_number' | 'phone_shipments'>('tracking_number');
  const [trackingNumber, setTrackingNumber] = useState(initialTracking);
  const [phone, setPhone] = useState(initialPhone);
  const [fieldErrors, setFieldErrors] = useState<{ tracking?: string; phone?: string }>({});

  React.useEffect(() => {
    if (initialTracking) {
      setTrackingNumber(initialTracking);
      setSearchMode('tracking_number');
    }
  }, [initialTracking]);

  React.useEffect(() => {
    if (initialPhone) setPhone(initialPhone);
  }, [initialPhone]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPh = phone.trim();

    if (searchMode === 'phone_shipments') {
      if (!cleanPh) {
        setFieldErrors({ phone: 'يرجى إدخال رقم هاتفك المسجل لعرض طلباتك' });
        return;
      }
      setFieldErrors({});
      if (onLoginWithPhone) {
        onLoginWithPhone(cleanPh);
      } else if (onOpenMyShipments) {
        onOpenMyShipments();
      }
      return;
    }

    const cleanTrack = trackingNumber.trim();
    const errors: { tracking?: string; phone?: string } = {};

    if (!cleanTrack) {
      errors.tracking = 'يرجى إدخال رقم الطلب (بوليصة التتبع)';
    }
    if (!cleanPh && requirePhoneVerification) {
      errors.phone = 'يرجى إدخال رقم الهاتف المسجل في الطلب (إلزامي للتحقق)';
    }

    if (errors.tracking || errors.phone) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    onSearch(cleanTrack, cleanPh);
  };

  return (
    <div className="w-full max-w-xl mx-auto space-y-4">
      {/* Search Master Card */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-4 sm:p-8 shadow-sm border border-slate-200/80 dark:border-[#C5A059]/30 relative overflow-hidden transition-colors"
      >
        {/* Subtle Luxury Top Accent Bar */}
        <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1A3668] via-[#C5A059] to-[#1A3668]" />

        {/* Title & Description & App Logo */}
        <div className="text-center mb-6 flex flex-col items-center">
          {/* Main App Logo in Interface */}
          <div className="relative mb-3.5 group">
            <div className="absolute -inset-1 bg-[#C5A059]/20 rounded-2xl blur-xs group-hover:bg-[#C5A059]/30 transition duration-300"></div>
            <img
              src={logoUrl || '/logo.png'}
              alt="Darp Logo"
              width={96}
              height={96}
              loading="eager"
              decoding="async"
              className="relative w-20 h-20 sm:w-24 sm:h-24 object-cover rounded-2xl border-2 border-[#C5A059] shadow-lg group-hover:scale-102 transition-all duration-300"
              onError={(e) => {
                if ((e.currentTarget as HTMLImageElement).src !== '/logo.png') {
                  (e.currentTarget as HTMLImageElement).src = '/logo.png';
                }
              }}
            />
          </div>

          <div className="inline-flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-[#E6C275] text-xs font-bold mb-3 border border-[#1A3668]/20 dark:border-[#C5A059]/30">
            <ShieldCheck className="w-4 h-4 text-[#C5A059]" />
            <span>بوابة عملاء top store اللوجستية</span>
          </div>
          
          <h1 className="text-2xl sm:text-3xl font-black text-[#1A3668] dark:text-white tracking-tight mb-2 flex items-center justify-center gap-2">
            <span>تتبع طلبك مع</span>
            <span className="text-[#C5A059]">Darp</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#1A3668]/80 dark:text-slate-300 font-medium max-w-md mx-auto">
            {searchMode === 'tracking_number'
              ? 'أدخل رقم بوليصة الطلب ورقم الهاتف لمتابعة المسار والبيانات اللوجستية مباشرة'
              : 'استعرض جميع طلباتك وطرودك المسجلة برقم هاتفك وتحديثاتها اللحظية'}
          </p>
        </div>

        {/* Mode Toggle Switcher with Tactile Touch Feel */}
        <div className="grid grid-cols-2 p-1.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 mb-6 gap-1 shadow-inner relative">
          <button
            type="button"
            onClick={() => {
              setSearchMode('tracking_number');
              setFieldErrors({});
            }}
            className={`relative min-h-[48px] py-2.5 px-3 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer z-10 touch-manipulation active:scale-[0.98] ${
              searchMode === 'tracking_number'
                ? 'text-[#E6C275]'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#1A3668] dark:hover:text-white'
            }`}
          >
            {searchMode === 'tracking_number' && (
              <motion.div
                layoutId="searchModeIndicator"
                transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                className="absolute inset-0 rounded-xl bg-[#1A3668] border border-[#C5A059]/50 shadow-md -z-10"
              />
            )}
            <Package className="w-4 h-4 text-[#C5A059]" />
            <span>تتبع برقم الطلب 📦</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSearchMode('phone_shipments');
              setFieldErrors({});
            }}
            className={`relative min-h-[48px] py-2.5 px-3 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center justify-center gap-2 cursor-pointer z-10 touch-manipulation active:scale-[0.98] ${
              searchMode === 'phone_shipments'
                ? 'text-[#E6C275]'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#1A3668] dark:hover:text-white'
            }`}
          >
            {searchMode === 'phone_shipments' && (
              <motion.div
                layoutId="searchModeIndicator"
                transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                className="absolute inset-0 rounded-xl bg-[#1A3668] border border-[#C5A059]/50 shadow-md -z-10"
              />
            )}
            <Layers className="w-4 h-4 text-[#C5A059]" />
            <span>قسم طلباتي 📱</span>
          </button>
        </div>

        {/* Tracking Search Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          
          {/* Tracking Number Input - only shown if searchMode is 'tracking_number' */}
          {searchMode === 'tracking_number' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="tracking-number-input"
                  className="block text-xs sm:text-sm font-bold text-[#1A3668] dark:text-slate-200 text-right"
                >
                  <span>رقم الطلب (بوليصة التتبع)</span>
                  <span className="text-[#C5A059] mr-1">*</span>
                </label>
                <span className="text-[11px] text-[#C5A059] font-bold">
                  إلزامي
                </span>
              </div>
              <div className="relative">
                <input
                  id="tracking-number-input"
                  type="text"
                  placeholder="أدخل رقم الطلب أو بوليصة التتبع"
                  value={trackingNumber}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck="false"
                  enterKeyHint="search"
                  onChange={(e) => {
                    setTrackingNumber(e.target.value);
                    if (fieldErrors.tracking) setFieldErrors((prev) => ({ ...prev, tracking: undefined }));
                  }}
                  dir="ltr"
                  className={`w-full min-h-[50px] px-4 pl-11 rounded-2xl bg-white dark:bg-[#0B132B] border text-[#1A3668] dark:text-white font-bold text-sm sm:text-base focus:bg-white dark:focus:bg-[#0B132B] focus:outline-none focus:ring-2 focus:ring-[#C5A059] transition-all text-left placeholder:text-[#1A3668]/40 dark:placeholder:text-slate-500 touch-manipulation ${
                    fieldErrors.tracking ? 'border-[#C5A059] ring-1 ring-[#C5A059]' : 'border-slate-300 dark:border-slate-700'
                  }`}
                />
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                  <Hash className="w-5 h-5 text-[#C5A059]" />
                </div>
              </div>
              {fieldErrors.tracking && (
                <p className="text-xs text-red-600 dark:text-red-400 font-bold mt-1 text-right">{fieldErrors.tracking}</p>
              )}
            </div>
          )}

          {/* Phone Number Input */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="phone-number-input"
                className="block text-xs sm:text-sm font-bold text-[#1A3668] dark:text-slate-200 text-right"
              >
                <span>{searchMode === 'tracking_number' ? 'رقم هاتفك المسجل في الطلب' : 'رقم هاتفك المسجل لعرض طلباتك'}</span>
                <span className="text-[#C5A059] mr-1">*</span>
              </label>
              <span className="text-[11px] text-[#C5A059] font-bold">
                إلزامي للتحقق
              </span>
            </div>
            <div className="relative">
              <input
                id="phone-number-input"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                enterKeyHint="search"
                placeholder="أدخل رقم هاتفك المسجل"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                }}
                dir="ltr"
                className={`w-full min-h-[50px] px-4 pl-11 rounded-2xl bg-white dark:bg-[#0B132B] border text-[#1A3668] dark:text-white font-bold text-sm sm:text-base focus:bg-white dark:focus:bg-[#0B132B] focus:outline-none focus:ring-2 focus:ring-[#C5A059] transition-all text-left placeholder:text-[#1A3668]/40 dark:placeholder:text-slate-500 touch-manipulation ${
                  fieldErrors.phone ? 'border-[#C5A059] ring-1 ring-[#C5A059]' : 'border-slate-300 dark:border-slate-700'
                }`}
              />
              <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none">
                <Phone className="w-5 h-5 text-[#C5A059]" />
              </div>
            </div>
            {fieldErrors.phone && (
              <p className="text-xs text-red-600 dark:text-red-400 font-bold mt-1 text-right">{fieldErrors.phone}</p>
            )}
          </div>

          {/* Security Note */}
          <div className="p-3 rounded-2xl bg-white/70 dark:bg-[#0B132B]/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#C5A059] shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-[#1A3668] dark:text-[#E6C275]">
                خصوصية وأمان البيانات:
              </span>{' '}
              يتم التحقق من مطابقة رقم الهاتف لبيانات البوليصة لضمان خصوصية الطلب والعميل.
            </div>
          </div>

          {/* Error Message banner if any */}
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 text-xs sm:text-sm font-bold flex items-center gap-2 text-right"
            >
              <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
              <span>{error}</span>
            </motion.div>
          )}

          {/* Submit CTA Button with instant touch response */}
          <motion.button
            id="submit-tracking-search-btn"
            type="submit"
            disabled={isLoading}
            whileTap={{ scale: 0.96 }}
            className="relative overflow-hidden w-full min-h-[52px] h-14 rounded-2xl bg-gradient-to-r from-[#1A3668] via-[#214378] to-[#1A3668] text-white border-2 border-[#C5A059] font-black text-sm sm:text-base shadow-lg hover:shadow-2xl transition-all disabled:opacity-75 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer touch-manipulation select-none"
          >
            {/* Animated Golden Light Sweep */}
            <span className="absolute inset-0 w-1/2 h-full bg-gradient-to-r from-transparent via-white/10 to-transparent -skew-x-12 animate-pulse pointer-events-none" />

            {isLoading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin text-[#C5A059]" />
                <span>جاري البحث واسترجاع البيانات...</span>
              </>
            ) : searchMode === 'phone_shipments' ? (
              <>
                <Layers className="w-5 h-5 text-[#C5A059]" />
                <span>استعراض كافة طلباتي 🚀</span>
                <ArrowLeft className="w-4 h-4 text-[#C5A059]" />
              </>
            ) : (
              <>
                <Search className="w-5 h-5 text-[#C5A059]" />
                <span>تتبع الطلب وعرض التفاصيل</span>
                <ArrowLeft className="w-4 h-4 text-[#C5A059]" />
              </>
            )}
          </motion.button>
        </form>

        {/* Single Small Customer Guide Button */}
        {onOpenGuide && (
          <div className="mt-3.5 pt-3.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-center">
            <button
              type="button"
              onClick={onOpenGuide}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold text-[#1A3668] dark:text-[#E6C275] bg-white dark:bg-[#0B132B] hover:bg-slate-50 dark:hover:bg-[#152445] border border-slate-200 dark:border-[#C5A059]/30 transition-all cursor-pointer shadow-2xs active:scale-95"
              title="دليل استخدام وتتبع الطلبات"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>دليل استخدام وتتبع الطلبات</span>
            </button>
          </div>
        )}

      </motion.div>
    </div>
  );
};
