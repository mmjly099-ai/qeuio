import React from 'react';
import { SkeletonBase } from './SkeletonBase';

export const TimelineSkeleton: React.FC = () => {
  return (
    <div
      id="timeline-skeleton"
      className="w-full bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200/80 dark:border-[#C5A059]/30 space-y-6"
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-300/70 dark:border-[#C5A059]/20">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-6 bg-[#C5A059]/60 rounded-full animate-pulse" />
            <SkeletonBase className="h-5 w-40 rounded-lg" />
          </div>
          <SkeletonBase className="h-3 w-56 rounded" />
        </div>

        <div className="flex items-center gap-2">
          <SkeletonBase className="h-7 w-28 rounded-xl" variant="gold" />
        </div>
      </div>

      {/* 4 Representative Timeline Step Skeletons */}
      <div className="relative pr-2 sm:pr-4 space-y-6">
        {[1, 2, 3, 4].map((step, index) => {
          const isCurrent = index === 1;

          return (
            <div key={step} className="relative flex items-start gap-4 sm:gap-6">
              {/* Connecting Vertical Line */}
              {index < 3 && (
                <div className="absolute right-[19px] sm:right-[23px] top-11 bottom-0 w-0.5 bg-slate-300 dark:bg-slate-700 -mb-6" />
              )}

              {/* Stage Node Icon */}
              <div className="relative z-10 shrink-0">
                {isCurrent ? (
                  <div className="relative">
                    <span className="absolute -inset-1 rounded-2xl bg-[#C5A059]/30 animate-ping pointer-events-none" />
                    <SkeletonBase className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl" variant="gold" />
                  </div>
                ) : (
                  <SkeletonBase className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl" />
                )}
              </div>

              {/* Stage Card */}
              <div
                className={`flex-1 rounded-2xl p-4 sm:p-5 border transition-all space-y-3 ${
                  isCurrent
                    ? 'bg-white dark:bg-[#0B132B] border-2 border-[#C5A059]/60 shadow-md'
                    : 'bg-white/80 dark:bg-[#0B132B]/70 border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Stage Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SkeletonBase className="h-5 w-20 rounded-lg" variant={isCurrent ? 'gold' : 'default'} />
                    <SkeletonBase className="h-5 w-32 rounded-lg" />
                  </div>
                  <SkeletonBase className="h-5 w-24 rounded-lg" />
                </div>

                {/* Subtitle / Details */}
                <div className="space-y-1.5">
                  <SkeletonBase className="h-3.5 w-4/5 rounded" />
                  <SkeletonBase className="h-3 w-1/2 rounded" />
                </div>

                {/* Location / Meta Tag */}
                <div className="flex items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <SkeletonBase className="w-4 h-4 rounded-full shrink-0" />
                  <SkeletonBase className="h-3 w-48 rounded" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
