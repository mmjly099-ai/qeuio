import React, { useState, useEffect } from 'react';
import { WifiOff, Wifi, CheckCircle2, RefreshCw, Zap } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface OfflineStatusBannerProps {
  onReconnect?: () => void;
}

export const OfflineStatusBanner: React.FC<OfflineStatusBannerProps> = ({ onReconnect }) => {
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (typeof navigator !== 'undefined') {
      return navigator.onLine;
    }
    return true;
  });

  const [showRestoredNotice, setShowRestoredNotice] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setShowRestoredNotice(true);
      if (onReconnect) {
        onReconnect();
      }
      const timer = setTimeout(() => {
        setShowRestoredNotice(false);
      }, 4500);
      return () => clearTimeout(timer);
    };

    const handleOffline = () => {
      setIsOnline(false);
      setShowRestoredNotice(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [onReconnect]);

  return (
    <aside aria-label="حالة الاتصال بالإنترنت">
      <AnimatePresence>
        {!isOnline && (
          <motion.div
            key="offline-banner"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
            className="sticky top-0 inset-x-0 z-50 bg-gradient-to-r from-[#1A3668] via-[#24457F] to-[#1A3668] text-white border-b-2 border-[#C5A059] shadow-lg px-3 sm:px-4 py-2 text-xs"
          >
            <div className="max-w-5xl mx-auto flex items-center justify-between gap-2.5 flex-wrap">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0 border border-amber-400/40">
                  <WifiOff className="w-3.5 h-3.5 animate-pulse" />
                </div>
                <div>
                  <span className="font-black text-[#E6C275]">
                    وضع العمل بدون إنترنت (مفعل):
                  </span>{' '}
                  <span className="text-slate-100 font-medium text-[11px] sm:text-xs">
                    التطبيق يعمل بكامل سرعته وكافة الشحنات والبيانات متاحة ومحفوظة محلياً ⚡
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 self-end sm:self-auto text-[10px] sm:text-xs">
                <span className="px-2 py-0.5 rounded-md bg-[#C5A059]/20 text-[#E6C275] border border-[#C5A059]/40 font-bold">
                  تخزين محلي فوري ✓
                </span>
              </div>
            </div>
          </motion.div>
        )}

        {isOnline && showRestoredNotice && (
          <motion.div
            key="restored-banner"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
            className="sticky top-0 inset-x-0 z-50 bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-900 text-white border-b border-emerald-400 shadow-md px-3 sm:px-4 py-2 text-xs"
          >
            <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                  <Wifi className="w-3.5 h-3.5 text-emerald-300" />
                </div>
                <div>
                  <span className="font-black text-emerald-200">
                    تمت استعادة الاتصال بالإنترنت!
                  </span>{' '}
                  <span className="text-emerald-100 text-[11px] sm:text-xs">
                    جاري المزامنة التلقائية مع خوادم وقاعدة بيانات Darp...
                  </span>
                </div>
              </div>

              <span className="text-[10px] bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 px-2 py-0.5 rounded-full font-bold">
                متصل الآن ✓
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  );
};
