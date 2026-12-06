import React from 'react';
import { SkeletonBase } from './SkeletonBase';

export const RouteMapSkeleton: React.FC = () => {
  return (
    <div
      id="route-map-skeleton"
      className="bg-[#1A3668]/5 dark:bg-[#132240] rounded-3xl p-4 sm:p-5 border border-slate-200 dark:border-[#C5A059]/30 shadow-md space-y-4"
    >
      {/* Map Controls Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <SkeletonBase className="w-8 h-8 rounded-xl" variant="gold" />
          <SkeletonBase className="h-5 w-36 rounded-lg" />
        </div>

        <div className="flex items-center gap-2">
          <SkeletonBase className="h-8 w-24 rounded-xl" />
          <SkeletonBase className="h-8 w-24 rounded-xl" />
          <SkeletonBase className="h-8 w-8 rounded-xl" />
        </div>
      </div>

      {/* Map Viewport Placeholder */}
      <div className="relative w-full h-[280px] sm:h-[360px] rounded-2xl overflow-hidden bg-slate-200 dark:bg-[#0B132B] border border-slate-300 dark:border-slate-800 flex items-center justify-center">
        {/* Radar Map Pulse Simulation */}
        <div className="relative flex items-center justify-center">
          <span className="absolute w-24 h-24 rounded-full bg-[#C5A059]/20 animate-ping" />
          <span className="absolute w-16 h-16 rounded-full bg-[#C5A059]/30 animate-pulse" />
          <div className="w-10 h-10 rounded-2xl bg-[#1A3668] border border-[#C5A059] flex items-center justify-center text-xs font-bold text-[#E6C275] shadow-lg">
            ✈️
          </div>
        </div>

        {/* Bottom Station Overlay */}
        <div className="absolute bottom-3 inset-x-3 sm:inset-x-6 p-3 rounded-xl bg-[#1A3668]/80 backdrop-blur-md border border-[#C5A059]/40 flex items-center justify-between gap-2">
          <div className="space-y-1">
            <SkeletonBase className="h-3.5 w-32 rounded bg-white/20" />
            <SkeletonBase className="h-3 w-48 rounded bg-white/15" />
          </div>
          <SkeletonBase className="h-6 w-20 rounded-lg bg-[#C5A059]/30" />
        </div>
      </div>

      {/* Horizontal Stations Strip Skeleton */}
      <div className="flex items-center gap-2 overflow-x-hidden pt-1">
        {[1, 2, 3, 4, 5, 6].map((st) => (
          <SkeletonBase key={st} className="h-8 w-28 rounded-xl shrink-0" />
        ))}
      </div>
    </div>
  );
};
