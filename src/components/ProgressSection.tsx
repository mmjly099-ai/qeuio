import React from 'react';
import { CheckCircle, Clock, AlertCircle, User, PauseCircle } from 'lucide-react';
import { motion } from 'motion/react';
import { Shipment, ShipmentCustomer } from '../types';
import { calculateShipmentProgress } from '../utils/formatters';
import { resolveEffectiveShipmentForCustomer } from '../utils/stageEngine';

interface ProgressSectionProps {
  shipment: Shipment;
  matchedCustomer?: ShipmentCustomer | null;
}

export const ProgressSection: React.FC<ProgressSectionProps> = ({ shipment, matchedCustomer }) => {
  const effectiveShipment = resolveEffectiveShipmentForCustomer(shipment, matchedCustomer);
  const isCustomerSpecific = Boolean(
    matchedCustomer &&
      matchedCustomer.id !== 'primary' &&
      matchedCustomer.id !== shipment.customerId
  );
  const effectiveStageNumber = effectiveShipment.currentStageNumber || 1;
  const effectiveStageName = effectiveShipment.currentStage || 'تجهيز الطلب';
  const effectiveStatus = effectiveShipment.status || 'current';
  const isDelivered = Boolean(
    effectiveStatus === 'completed' ||
      (effectiveStageNumber >= 8 &&
        effectiveStatus !== 'paused' &&
        effectiveStatus !== 'delayed' &&
        effectiveStatus !== 'current')
  );

  // Calculate percentage
  let percentage: number;
  if (isDelivered) {
    percentage = 100;
  } else {
    percentage = calculateShipmentProgress(effectiveShipment);
  }

  const totalStages = effectiveShipment.stages?.length || 8;
  const completedStages = isDelivered ? totalStages : Math.max(0, effectiveStageNumber - 1);

  return (
    <div id="shipment-progress-section" className="w-full bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200/80 dark:border-[#C5A059]/30 transition-colors">
      
      {/* Header with Title & Percentage */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-6 bg-[#C5A059] rounded-full" />
            <h2 className="text-lg font-black text-[#1A3668] dark:text-white">
              {isCustomerSpecific ? 'تقدم طردك' : 'تقدم الشحنة'}
            </h2>
            {isCustomerSpecific && matchedCustomer && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/30 flex items-center gap-1">
                <User className="w-3 h-3" />
                <span>خاص بالعميل: {matchedCustomer.name}</span>
              </span>
            )}
          </div>
          <p className="text-xs text-[#1A3668]/70 dark:text-slate-400 mt-1">
            إنجاز {completedStages} من أصل {totalStages} محطات رئيسية
          </p>
        </div>

        {/* Big Percentage Badge */}
        <div className="flex items-baseline gap-1 bg-[#1A3668]/10 dark:bg-white/10 px-4 py-2 rounded-2xl border border-[#C5A059]/30">
          <span className="text-2xl sm:text-3xl font-black text-[#1A3668] dark:text-white tracking-tight">
            {percentage}%
          </span>
          <span className="text-xs font-bold text-[#C5A059]">مكتمل</span>
        </div>
      </div>

      {/* Progress Bar with Luxury Gold and Navy */}
      <div className="relative w-full h-4 bg-white dark:bg-[#0B132B] rounded-full overflow-hidden p-0.5 border border-slate-300 dark:border-slate-700">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${percentage}%` }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
          className="h-full rounded-full bg-gradient-to-r from-[#1A3668] via-[#C5A059] to-[#C5A059] relative shadow-inner"
        >
          {/* Subtle shine bar */}
          <div className="absolute inset-0 bg-white/20 rounded-full animate-pulse" />
        </motion.div>
      </div>

      {/* Sub Info & Current Stage Indicator */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between text-xs font-semibold gap-2">
        <div className="flex items-center gap-2 text-[#1A3668]/80 dark:text-slate-300">
          <span className="w-2 h-2 rounded-full bg-[#C5A059] animate-pulse shrink-0" />
          <span>المرحلة الحالية:</span>
          <span className="text-[#1A3668] dark:text-white font-bold">
            {effectiveStageName} ({effectiveStageNumber}/{totalStages})
          </span>
        </div>

        {isDelivered ? (
          <span className="text-[#1A3668] dark:text-[#E6C275] bg-[#C5A059]/20 px-2.5 py-1 rounded-xl border border-[#C5A059]/40 flex items-center gap-1 font-bold">
            <CheckCircle className="w-3.5 h-3.5 text-[#C5A059]" />
            تم التسليم النهائي بنجاح
          </span>
        ) : effectiveStatus === 'delayed' ? (
          <span className="text-[#1A3668] dark:text-amber-300 bg-[#1A3668]/10 dark:bg-amber-950/40 px-2.5 py-1 rounded-xl border border-[#C5A059]/40 flex items-center gap-1 font-bold">
            <AlertCircle className="w-3.5 h-3.5 text-[#C5A059]" />
            يوجد تأخير لوجستي بسيط
          </span>
        ) : effectiveStatus === 'paused' ? (
          <span className="text-[#1A3668] dark:text-slate-200 bg-slate-200/70 dark:bg-white/10 px-2.5 py-1 rounded-xl border border-slate-300 dark:border-white/15 flex items-center gap-1 font-bold">
            <PauseCircle className="w-3.5 h-3.5 text-[#C5A059]" />
            الشحنة متوقفة مؤقتاً عند هذه المرحلة
          </span>
        ) : (
          <span className="text-[#1A3668] dark:text-slate-200 bg-[#1A3668]/10 dark:bg-white/10 px-2.5 py-1 rounded-xl border border-[#1A3668]/20 dark:border-white/15 flex items-center gap-1 font-bold">
            <Clock className="w-3.5 h-3.5 text-[#C5A059]" />
            مسار النقل نشط ومنتظم
          </span>
        )}
      </div>

    </div>
  );
};
