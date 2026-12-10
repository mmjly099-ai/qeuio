import React from 'react';

export const LazyViewFallback: React.FC<{ label?: string }> = ({
  label = 'جاري التحميل...',
}) => (
  <div className="w-full py-16 flex flex-col items-center justify-center gap-3 text-center">
    <div className="w-10 h-10 rounded-2xl bg-[#1A3668] border border-[#C5A059]/60 flex items-center justify-center shadow-md">
      <div className="w-5 h-5 border-2 border-[#C5A059] border-t-transparent rounded-full animate-spin" />
    </div>
    <p className="text-xs font-bold text-[#1A3668] dark:text-[#E6C275]">{label}</p>
  </div>
);

export const SystemGuideModalPropsFallback: React.FC = () => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs">
    <div className="px-5 py-3 rounded-2xl bg-[#1A3668] text-white border border-[#C5A059] text-xs font-bold flex items-center gap-2.5 shadow-xl">
      <div className="w-4 h-4 border-2 border-[#C5A059] border-t-transparent rounded-full animate-spin" />
      <span>جاري فتح النافذة...</span>
    </div>
  </div>
);
