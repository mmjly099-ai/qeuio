import React from 'react';
import { SkeletonBase } from './SkeletonBase';
import { ProgressSectionSkeleton } from './ProgressSectionSkeleton';
import { RouteMapSkeleton } from './RouteMapSkeleton';
import { TimelineSkeleton } from './TimelineSkeleton';

export const ShipmentDetailsSkeleton: React.FC = () => {
  return (
    <div id="shipment-details-skeleton" className="space-y-6 animate-in fade-in duration-300">
      {/* 1. Top Return & Actions Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <SkeletonBase className="h-9 w-28 rounded-xl" />
          <SkeletonBase className="h-9 w-24 rounded-xl" />
        </div>
        <div className="flex items-center gap-2">
          <SkeletonBase className="h-9 w-24 rounded-xl" />
          <SkeletonBase className="h-9 w-20 rounded-xl" />
        </div>
      </div>

      {/* 2. Comprehensive Shipment & Customer Header Skeleton */}
      <div className="bg-[#1A3668] rounded-3xl p-5 sm:p-7 border border-[#C5A059]/30 shadow-md space-y-4">
        <div className="flex items-center justify-between pb-4 border-b border-white/10 flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <SkeletonBase className="w-12 h-12 rounded-2xl shrink-0" variant="gold" />
            <div className="space-y-1.5">
              <SkeletonBase className="h-4 w-28 rounded" />
              <SkeletonBase className="h-7 w-48 rounded-lg" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBase className="h-10 w-28 rounded-xl" variant="gold" />
            <SkeletonBase className="h-10 w-24 rounded-xl" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <SkeletonBase className="h-16 rounded-2xl" />
          <SkeletonBase className="h-16 rounded-2xl" />
          <SkeletonBase className="h-16 rounded-2xl" />
          <SkeletonBase className="h-16 rounded-2xl" />
        </div>
      </div>

      {/* Customer Info Card Skeleton */}
      <div className="bg-white dark:bg-[#132240] rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-[#C5A059]/30 space-y-3">
        <SkeletonBase className="h-5 w-40 rounded-lg" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <SkeletonBase className="h-14 rounded-2xl" />
          <SkeletonBase className="h-14 rounded-2xl" />
          <SkeletonBase className="h-14 rounded-2xl" />
        </div>
      </div>

      {/* 3. Progress Section Skeleton */}
      <ProgressSectionSkeleton />

      {/* 4. Route Map Skeleton */}
      <RouteMapSkeleton />

      {/* 5. Timeline Skeleton */}
      <TimelineSkeleton />
    </div>
  );
};
