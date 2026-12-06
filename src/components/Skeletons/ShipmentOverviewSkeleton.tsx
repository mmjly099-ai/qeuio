import React from 'react';
import { SkeletonBase } from './SkeletonBase';

export const ShipmentOverviewSkeleton: React.FC = () => {
  return (
    <div
      id="shipment-overview-skeleton"
      className="bg-white dark:bg-[#132240] rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-[#C5A059]/30 shadow-md space-y-6"
    >
      {/* Top Bar: Badges & Route */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <SkeletonBase className="w-12 h-12 rounded-2xl shrink-0" variant="gold" />
          <div className="space-y-2">
            <SkeletonBase className="h-5 w-44 rounded-lg" />
            <SkeletonBase className="h-3.5 w-28 rounded-md" />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <SkeletonBase className="h-7 w-28 rounded-xl" variant="gold" />
          <SkeletonBase className="h-7 w-24 rounded-xl" />
        </div>
      </div>

      {/* Grid of Key Info (4 cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="p-3.5 rounded-2xl bg-[#F8F9FA] dark:bg-[#0B132B]/60 border border-slate-200/80 dark:border-slate-800 space-y-2"
          >
            <div className="flex items-center justify-between">
              <SkeletonBase className="h-3 w-16 rounded" />
              <SkeletonBase className="w-4 h-4 rounded-full" />
            </div>
            <SkeletonBase className="h-5 w-24 rounded-lg" />
          </div>
        ))}
      </div>

      {/* Destination & Location Strip */}
      <div className="p-4 rounded-2xl bg-[#F8F9FA] dark:bg-[#0B132B]/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 flex-1 min-w-[200px]">
          <SkeletonBase className="w-8 h-8 rounded-xl shrink-0" variant="gold" />
          <div className="space-y-1.5 flex-1">
            <SkeletonBase className="h-3 w-28 rounded" />
            <SkeletonBase className="h-4 w-4/5 rounded" />
          </div>
        </div>
        <SkeletonBase className="h-8 w-32 rounded-xl" />
      </div>
    </div>
  );
};
