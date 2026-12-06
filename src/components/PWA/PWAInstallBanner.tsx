import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Download, X, Smartphone, Sparkles } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { PWAInstallModal } from './PWAInstallModal';
import bannerLogo from '../../assets/images/regenerated_image_1791394118911.webp';

interface PWAInstallBannerProps {
  logoUrl?: string;
}

export const PWAInstallBanner: React.FC<PWAInstallBannerProps> = ({ logoUrl }) => {
  const { isInstalled, isInstallable, isIOS, install } = usePWAInstall();
  const [isDismissed, setIsDismissed] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    // Check if dismissed recently
    const dismissedTime = localStorage.getItem('topstore_pwa_banner_dismissed');
    if (dismissedTime) {
      const elapsed = Date.now() - parseInt(dismissedTime, 10);
      // Dismiss for 3 days
      if (elapsed < 3 * 24 * 60 * 60 * 1000) {
        setIsDismissed(true);
        return;
      }
    }
    setIsDismissed(false);
  }, []);

  if (isInstalled || isDismissed) {
    return (
      <PWAInstallModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    );
  }

  const handleDismiss = () => {
    setIsDismissed(true);
    localStorage.setItem('topstore_pwa_banner_dismissed', Date.now().toString());
  };

  const handleInstall = async () => {
    if (isInstallable) {
      const success = await install();
      if (!success) {
        setIsModalOpen(true);
      }
    } else {
      setIsModalOpen(true);
    }
  };

  return (
    <>
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
          className="w-full bg-gradient-to-r from-[#1A3668] via-[#152B52] to-[#1A3668] text-white border-b border-[#C5A059]/30 shadow-md relative overflow-hidden"
        >
          {/* Subtle background glow */}
          <div className="absolute -top-12 left-1/4 w-32 h-32 bg-[#C5A059]/15 rounded-full blur-2xl pointer-events-none" />

          <div className="max-w-6xl mx-auto px-4 py-2.5 sm:py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={bannerLogo}
                alt="Darp Logo"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl shadow-md border border-[#C5A059] object-cover shrink-0"
                onError={(e) => {
                  if ((e.currentTarget as HTMLImageElement).src !== bannerLogo) {
                    (e.currentTarget as HTMLImageElement).src = bannerLogo;
                  }
                }}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs sm:text-sm font-black text-white truncate">
                    نظام تتبع الشحنات اللوجستي
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-[#C5A059] text-[#1A3668] font-bold">
                    مجاناً
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-300 truncate">
                  ثبّت التطبيق على شاشة هاتفك لتتبع شحناتك وإشعاراتك فوراً
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleInstall}
                className="flex items-center gap-1.5 px-3 sm:px-4 py-1.5 rounded-full bg-[#C5A059] hover:bg-[#B38F48] text-[#1A3668] font-bold text-xs shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-95"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت الآن</span>
              </button>

              <button
                onClick={handleDismiss}
                className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="إغلاق الإشعار"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      <PWAInstallModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </>
  );
};
