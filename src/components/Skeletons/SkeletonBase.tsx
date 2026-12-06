import React from 'react';

interface SkeletonBaseProps {
  className?: string;
  variant?: 'default' | 'gold' | 'circular';
}

export const SkeletonBase: React.FC<SkeletonBaseProps> = ({
  className = 'h-4 w-full rounded-xl',
  variant = 'default',
}) => {
  if (variant === 'gold') {
    return (
      <div
        className={`relative overflow-hidden bg-[#C5A059]/15 dark:bg-[#C5A059]/10 rounded-2xl animate-pulse ${className}`}
      >
        <div className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-[#C5A059]/20 to-transparent animate-[shimmer_1.8s_infinite]" />
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden bg-slate-200/90 dark:bg-slate-800/80 rounded-2xl animate-pulse ${className}`}
    >
      <div className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/50 dark:via-white/5 to-transparent animate-[shimmer_1.8s_infinite]" />
    </div>
  );
};
