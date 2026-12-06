import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { PWAInstallModal } from './PWAInstallModal';

interface PWAInstallButtonProps {
  className?: string;
  variant?: 'header' | 'floating' | 'card' | 'minimal';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className = '',
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [isModalOpen, setIsModalOpen] = useState(false);

  // If already installed, hide the button
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    // If native prompt is available on Android/Chrome, try it directly
    if (isInstallable) {
      const installed = await install();
      if (!installed) {
        setIsModalOpen(true);
      }
    } else {
      // Open the guided install modal (especially for iOS Safari or manual browser install)
      setIsModalOpen(true);
    }
  };

  return (
    <>
      {variant === 'header' && (
        <button
          onClick={handleClick}
          type="button"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-bold bg-[#C5A059] hover:bg-[#B38F48] text-[#1A3668] shadow-xs hover:shadow-md transition-all cursor-pointer active:scale-95 shrink-0 ${className}`}
          title="تثبيت التطبيق على جهازك"
          aria-label="تثبيت التطبيق"
        >
          <Download className="w-3.5 h-3.5 text-[#1A3668]" />
          <span>تثبيت</span>
        </button>
      )}

      {variant === 'card' && (
        <button
          onClick={handleClick}
          type="button"
          className={`w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#1A3668] via-[#152B52] to-[#1A3668] hover:from-[#132649] hover:to-[#152B52] text-white font-bold text-xs sm:text-sm shadow-md border border-[#C5A059]/40 flex items-center justify-between gap-3 transition-all cursor-pointer group active:scale-98 ${className}`}
          title="تثبيت موقع Darp كتطبيق على هاتفك"
        >
          <div className="flex items-center gap-2.5 text-right min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="block font-black text-white text-xs sm:text-sm truncate">
                تثبيت موقع Darp كتطبيق على هاتفك
              </span>
              <span className="block text-[11px] text-[#C5A059] font-medium truncate">
                تتبع شحناتك مباشرة بضغطة واحدة وبدون متصفح
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#C5A059] text-[#1A3668] font-black text-xs shrink-0 group-hover:bg-[#B38F48] transition-colors">
            <Download className="w-3.5 h-3.5" />
            <span>تثبيت</span>
          </div>
        </button>
      )}

      {variant === 'minimal' && (
        <button
          onClick={handleClick}
          className={`flex items-center gap-1 text-xs font-bold text-[#C5A059] hover:underline cursor-pointer ${className}`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>تثبيت التطبيق</span>
        </button>
      )}

      {variant === 'floating' && (
        <button
          onClick={handleClick}
          className={`fixed bottom-20 left-4 z-40 flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-[#1A3668] text-white font-bold text-xs shadow-xl border border-[#C5A059] hover:bg-[#122549] transition-all cursor-pointer active:scale-95 ${className}`}
        >
          <Download className="w-4 h-4 text-[#C5A059]" />
          <span>تثبيت التطبيق</span>
        </button>
      )}

      {/* Guided Modal */}
      <PWAInstallModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </>
  );
};
