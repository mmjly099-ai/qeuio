import React from 'react';
import { SkeletonBase } from './SkeletonBase';

export const ProgressSectionSkeleton: React.FC = () => {
  return (
    <div
      id="progress-section-skeleton"
      className="w-full bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200/80 dark:border-[#C5A059]/30 space-y-4"
    >
      {/* Header: Title & Percentage Badge */}
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-6 bg-[#C5A059]/60 rounded-full animate-pulse" />
            <SkeletonBase className="h-5 w-32 rounded-lg" />
          </div>
          <SkeletonBase className="h-3 w-40 rounded" />
        </div>

        <SkeletonBase className="h-11 w-28 rounded-2xl" variant="gold" />
      </div>

      {/* Progress Bar Container */}
      <div className="relative w-full h-4 bg-white dark:bg-[#0B132B] rounded-full overflow-hidden p-0.5 border border-slate-300 dark:border-slate-700">
        <SkeletonBase className="h-full w-2/3 rounded-full" variant="gold" />
      </div>

      {/* Footer Info */}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-[#C5A059] animate-pulse shrink-0" />
          <SkeletonBase className="h-3.5 w-44 rounded" />
        </div>
        <SkeletonBase className="h-6 w-32 rounded-xl" />
      </div>
    </div>
  );
};
