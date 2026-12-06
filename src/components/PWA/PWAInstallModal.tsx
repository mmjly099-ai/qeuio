import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Download,
  Smartphone,
  Share,
  PlusSquare,
  CheckCircle2,
  Sparkles,
  Zap,
  Bell,
  ShieldCheck,
  Monitor,
  Laptop,
  Check,
} from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({ isOpen, onClose }) => {
  const { isInstallable, isInstalled, isIOS, isApple, isAndroid, isWindows, platformName, install } = usePWAInstall();
  const [activePlatformTab, setActivePlatformTab] = useState<'android' | 'apple' | 'windows'>(
    isApple ? 'apple' : isWindows ? 'windows' : 'android'
  );

  useEffect(() => {
    if (isApple) {
      setActivePlatformTab('apple');
    } else if (isWindows) {
      setActivePlatformTab('windows');
    } else {
      setActivePlatformTab('android');
    }
  }, [isApple, isWindows]);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    const success = await install();
    if (success) {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm text-right">
        {/* Backdrop click */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0"
          onClick={onClose}
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.92, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 20 }}
          transition={{ type: 'spring', damping: 25, stiffness: 300 }}
          className="relative w-full max-w-lg bg-white dark:bg-[#111C35] rounded-3xl shadow-2xl overflow-hidden border border-[#C5A059]/30 z-10 max-h-[92vh] flex flex-col"
        >
          {/* Top Header with App Banner */}
          <div className="relative p-5 sm:p-6 bg-gradient-to-br from-[#1A3668] via-[#122549] to-[#0A152A] text-white overflow-hidden shrink-0">
            <div className="absolute top-0 right-0 w-48 h-48 bg-[#C5A059]/15 rounded-full blur-2xl pointer-events-none" />
            <div className="absolute -bottom-8 -left-8 w-40 h-40 bg-[#3B82F6]/15 rounded-full blur-xl pointer-events-none" />

            <div className="relative flex items-start justify-between">
              <div className="flex items-center gap-3.5">
                <img
                  src="/logo.png"
                  alt="Darp"
                  className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl shadow-lg border-2 border-[#C5A059] object-cover"
                />
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#C5A059] text-[#1A3668]">
                      تطبيق رسمي
                    </span>
                    <span className="text-xs text-emerald-400 flex items-center gap-1 font-bold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      يعمل على كافة الأجهزة
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-black text-white mt-1 leading-snug">
                    نظام تتبع الشحنات اللوجستي
                  </h3>
                  <p className="text-xs text-[#C5A059] font-bold">Darp (درب للشحن)</p>
                </div>
              </div>

              <button
                onClick={onClose}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Platform Selector Tabs */}
          <div className="p-2 sm:p-2.5 bg-slate-100 dark:bg-[#0B132B] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1.5 shrink-0 text-xs font-bold">
            <button
              type="button"
              onClick={() => setActivePlatformTab('android')}
              className={`flex-1 py-2 px-2 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activePlatformTab === 'android'
                  ? 'bg-[#1A3668] text-[#C5A059] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-[#132240]'
              }`}
            >
              <Smartphone className="w-4 h-4 text-emerald-500" />
              <span>أندرويد (Android)</span>
              {isAndroid && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="جهازك الحالي" />}
            </button>

            <button
              type="button"
              onClick={() => setActivePlatformTab('apple')}
              className={`flex-1 py-2 px-2 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activePlatformTab === 'apple'
                  ? 'bg-[#1A3668] text-[#C5A059] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-[#132240]'
              }`}
            >
              <Smartphone className="w-4 h-4 text-[#C5A059]" />
              <span>أبل (Apple / iOS)</span>
              {isApple && <span className="w-1.5 h-1.5 rounded-full bg-[#C5A059]" title="جهازك الحالي" />}
            </button>

            <button
              type="button"
              onClick={() => setActivePlatformTab('windows')}
              className={`flex-1 py-2 px-2 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activePlatformTab === 'windows'
                  ? 'bg-[#1A3668] text-[#C5A059] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-[#132240]'
              }`}
            >
              <Monitor className="w-4 h-4 text-blue-500" />
              <span>ويندوز (Windows)</span>
              {isWindows && <span className="w-1.5 h-1.5 rounded-full bg-blue-400" title="جهازك الحالي" />}
            </button>
          </div>

          {/* Modal Body */}
          <div className="p-5 overflow-y-auto space-y-4 flex-1">
            {isInstalled ? (
              <div className="text-center py-6 space-y-3">
                <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h4 className="text-lg font-bold text-slate-800 dark:text-white">
                  التطبيق مثبت بالفعل على جهازك!
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  يمكنك تشغيله بسلاسة تامة ومتابعة شحناتك في أي وقت سواء كنت متصلاً بالإنترنت أو غير متصل.
                </p>
              </div>
            ) : (
              <>
                {/* Highlights Banner */}
                <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                  <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                    <Zap className="w-4 h-4 text-[#C5A059] mx-auto mb-1" />
                    <span className="font-bold text-slate-800 dark:text-white block">فائق السرعة</span>
                    <span className="text-[10px] text-slate-500">سلاسة 60fps</span>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                    <ShieldCheck className="w-4 h-4 text-emerald-500 mx-auto mb-1" />
                    <span className="font-bold text-slate-800 dark:text-white block">خفيف الحجم</span>
                    <span className="text-[10px] text-slate-500">أقل من 2 ميجا</span>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                    <Bell className="w-4 h-4 text-blue-500 mx-auto mb-1" />
                    <span className="font-bold text-slate-800 dark:text-white block">إشعارات حية</span>
                    <span className="text-[10px] text-slate-500">تحديثات فورية</span>
                  </div>
                </div>

                {/* TAB 1: ANDROID FLOW */}
                {activePlatformTab === 'android' && (
                  <div className="space-y-3.5">
                    <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 rounded-2xl p-3.5 text-xs">
                      <p className="font-black text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5 mb-1">
                        <Smartphone className="w-4 h-4 text-emerald-600" />
                        <span>يدعم جميع إصدارات أندرويد (قديمة وحديثة):</span>
                      </p>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                        يعمل التطبيق على سامسونج، شاومي، هواوي، ريلمي، وإنفينيكس وكافة أجهزة أندرويد بتوافق تام وبأعلى أداء وسرعة.
                      </p>
                    </div>

                    {isInstallable ? (
                      <button
                        onClick={handleInstallClick}
                        className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-emerald-600 to-[#1A3668] hover:from-emerald-700 hover:to-[#122549] text-white font-black text-sm shadow-lg flex items-center justify-center gap-2.5 transition-all cursor-pointer active:scale-98 border border-emerald-400/40"
                      >
                        <Download className="w-5 h-5 text-[#C5A059]" />
                        <span>تثبيت التطبيق الآن على أندرويد 🤖</span>
                      </button>
                    ) : (
                      <div className="space-y-2 text-xs">
                        <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                          <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                            1
                          </span>
                          <div>
                            <p className="font-bold text-slate-800 dark:text-white">من متصفح Chrome أو متصفح جهازك</p>
                            <p className="text-slate-500 text-[11px]">اضغط على زر النقاط الثلاث (⋮) في أعلى زاوية المتصفح.</p>
                          </div>
                        </div>

                        <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                          <span className="w-6 h-6 rounded-lg bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-bold text-xs shrink-0">
                            2
                          </span>
                          <div>
                            <p className="font-bold text-slate-800 dark:text-white">اختر "تثبيت التطبيق" أو "الإضافة للشاشة الرئيسية"</p>
                            <p className="text-slate-500 text-[11px]">Install App / Add to Home Screen</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: APPLE (iOS/Safari) FLOW */}
                {activePlatformTab === 'apple' && (
                  <div className="space-y-3.5">
                    <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/40 rounded-2xl p-3.5 text-xs">
                      <p className="font-black text-amber-900 dark:text-amber-200 flex items-center gap-1.5 mb-1">
                        <Smartphone className="w-4 h-4 text-[#C5A059]" />
                        <span>يدعم هواتف iPhone و iPad وأجهزة Mac:</span>
                      </p>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                        متوافق مع جميع إصدارات iOS و Safari مع دعم للشاشات الكاملة (Full Screen) وإيماءات اللمس السلسة.
                      </p>
                    </div>

                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                        <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Share className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-800 dark:text-white">1. اضغط زر المشاركة (Share) في Safari</p>
                          <p className="text-slate-500 text-[11px]">الأيقونة المربعة مع السهم للأعلى بأسفل شاشة الآيفون.</p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                        <div className="w-7 h-7 rounded-lg bg-[#C5A059]/15 text-[#C5A059] flex items-center justify-center shrink-0 mt-0.5">
                          <PlusSquare className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-800 dark:text-white">2. اختر "إضافة إلى الصفحة الرئيسية"</p>
                          <p className="text-slate-500 text-[11px]" dir="ltr">Tap "Add to Home Screen"</p>
                        </div>
                      </div>

                      <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                        <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0 mt-0.5">
                          <Check className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-800 dark:text-white">3. اضغط "إضافة (Add)" في الزاوية العلوية</p>
                          <p className="text-slate-500 text-[11px]">سيظهر تطبيق Darp بأيقونة ذهبية رسمية على شاشتك الرئيسية.</p>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 3: WINDOWS (PC/Laptops) FLOW */}
                {activePlatformTab === 'windows' && (
                  <div className="space-y-3.5">
                    <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/40 rounded-2xl p-3.5 text-xs">
                      <p className="font-black text-blue-900 dark:text-blue-200 flex items-center gap-1.5 mb-1">
                        <Monitor className="w-4 h-4 text-blue-600" />
                        <span>يدعم ويندوز 10 وويندوز 11 وكافة الحواسيب:</span>
                      </p>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                        يمكن تشغيله كتطبيق سطح مكتب خفيف ومستقل مع اختصار مباشر على شريط المهام وقائمة Start.
                      </p>
                    </div>

                    {isInstallable ? (
                      <button
                        onClick={handleInstallClick}
                        className="w-full py-3.5 px-5 rounded-2xl bg-gradient-to-r from-blue-600 via-[#1A3668] to-[#122549] text-white font-black text-sm shadow-lg flex items-center justify-center gap-2.5 transition-all cursor-pointer active:scale-98 border border-blue-400/40"
                      >
                        <Laptop className="w-5 h-5 text-[#C5A059]" />
                        <span>تثبيت التطبيق على جهاز الكمبيوتر 💻</span>
                      </button>
                    ) : (
                      <div className="space-y-2 text-xs">
                        <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                          <span className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                            1
                          </span>
                          <div>
                            <p className="font-bold text-slate-800 dark:text-white">عبر متصفح Microsoft Edge أو Google Chrome</p>
                            <p className="text-slate-500 text-[11px]">ستلاحظ ظهور أيقونة التثبيت (⊞) داخل شريط العنوان في الأعلى.</p>
                          </div>
                        </div>

                        <div className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60">
                          <span className="w-6 h-6 rounded-lg bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-bold text-xs shrink-0">
                            2
                          </span>
                          <div>
                            <p className="font-bold text-slate-800 dark:text-white">اضغط "تثبيت Darp"</p>
                            <p className="text-slate-500 text-[11px]">سيفتح التطبيق في نافذة مستقلة دون إطارات المتصفح لراحة تامة.</p>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer Close Button */}
          <div className="p-3.5 bg-slate-100 dark:bg-[#0B132B] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs shrink-0">
            <span className="text-[11px] text-slate-500">
              متوافق مع كافة الأنظمة 100% • Darp
            </span>
            <button
              onClick={onClose}
              className="px-5 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
