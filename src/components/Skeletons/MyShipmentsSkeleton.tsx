import React from 'react';
import { SkeletonBase } from './SkeletonBase';

export const MyShipmentsSkeleton: React.FC = () => {
  return (
    <div id="my-shipments-skeleton" className="space-y-6 pb-6 text-right animate-in fade-in duration-300">
      {/* 1. Header Bar */}
      <div className="bg-white dark:bg-[#132240] rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-[#C5A059]/30 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <SkeletonBase className="w-11 h-11 rounded-2xl shrink-0" variant="gold" />
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <SkeletonBase className="h-6 w-36 rounded-lg" />
                <SkeletonBase className="h-5 w-20 rounded-full" variant="gold" />
              </div>
              <SkeletonBase className="h-3.5 w-48 rounded" />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <SkeletonBase className="h-9 w-32 rounded-xl" variant="gold" />
            <SkeletonBase className="h-9 w-20 rounded-xl" />
            <SkeletonBase className="h-9 w-28 rounded-xl" />
          </div>
        </div>

        {/* 2. Top Summary Metrics Cards (4 cards) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-5 border-t border-slate-100 dark:border-slate-800">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="p-3.5 rounded-2xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 space-y-2"
            >
              <div className="flex items-center justify-between">
                <SkeletonBase className="h-3 w-20 rounded" />
                <SkeletonBase className="w-4 h-4 rounded-full" />
              </div>
              <SkeletonBase className="h-7 w-12 rounded-lg" variant={i === 1 ? 'gold' : 'default'} />
            </div>
          ))}
        </div>
      </div>

      {/* 3. Search & Filter Bar */}
      <div className="bg-white dark:bg-[#132240] rounded-3xl p-4 sm:p-5 border border-slate-200 dark:border-[#C5A059]/30 shadow-md flex flex-col sm:flex-row items-center justify-between gap-3">
        <SkeletonBase className="h-11 w-full sm:w-72 rounded-2xl" />
        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-hidden">
          {[1, 2, 3, 4].map((f) => (
            <SkeletonBase key={f} className="h-8 w-20 rounded-xl shrink-0" />
          ))}
        </div>
      </div>

      {/* 4. Grid of Shipment Cards (4 skeleton cards) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[1, 2, 3, 4].map((card) => (
          <div
            key={card}
            className="bg-white dark:bg-[#132240] rounded-3xl p-5 border border-slate-200 dark:border-[#C5A059]/30 shadow-sm space-y-4"
          >
            {/* Card Header: Tracking + Status */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SkeletonBase className="w-8 h-8 rounded-xl shrink-0" variant="gold" />
                <div className="space-y-1">
                  <SkeletonBase className="h-4 w-28 rounded" />
                  <SkeletonBase className="h-2.5 w-16 rounded" />
                </div>
              </div>
              <SkeletonBase className="h-6 w-24 rounded-full" />
            </div>

            {/* Route & Destination */}
            <div className="p-3 rounded-2xl bg-[#F8F9FA] dark:bg-[#0B132B]/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <SkeletonBase className="h-3.5 w-24 rounded" />
              <SkeletonBase className="w-4 h-4 rounded-full" />
              <SkeletonBase className="h-3.5 w-24 rounded" />
            </div>

            {/* Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <SkeletonBase className="h-3 w-28 rounded" />
                <SkeletonBase className="h-3 w-10 rounded" />
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <SkeletonBase className="h-full w-3/5 rounded-full" variant="gold" />
              </div>
            </div>

            {/* Card Footer: Pieces + Button */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              <SkeletonBase className="h-3 w-32 rounded" />
              <SkeletonBase className="h-8 w-24 rounded-xl" variant="gold" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
