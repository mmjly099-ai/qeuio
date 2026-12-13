import React from 'react';
import {
  Check,
  Clock,
  Calendar,
  MapPin,
  AlertTriangle,
  Zap,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { Shipment, ShipmentCustomer, ShipmentStage } from '../types';
import { formatArabicDateShort } from '../utils/formatters';
import { getStageIconComponent, getStageEmoji } from '../utils/stageIcons';
import { resolveEffectiveShipmentForCustomer } from '../utils/stageEngine';

interface TimelineProps {
  shipment: Shipment;
  matchedCustomer?: ShipmentCustomer | null;
}

export const Timeline: React.FC<TimelineProps> = ({ shipment, matchedCustomer }) => {
  const effectiveShipment = resolveEffectiveShipmentForCustomer(shipment, matchedCustomer);
  const stages: ShipmentStage[] = effectiveShipment.stages || shipment.stages || [];

  const isCustomerSpecific = Boolean(
    matchedCustomer &&
      matchedCustomer.id !== 'primary' &&
      matchedCustomer.id !== shipment.customerId
  );
  const effectiveStatus = effectiveShipment.status || 'current';
  const effectiveStageNum = effectiveShipment.currentStageNumber || 1;
  const isCustDelivered = Boolean(
    effectiveStatus === 'completed' ||
      (effectiveStageNum >= 8 &&
        effectiveStatus !== 'paused' &&
        effectiveStatus !== 'delayed' &&
        effectiveStatus !== 'current')
  );

  return (
    <div id="shipment-timeline-section" className="w-full bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200/80 dark:border-[#C5A059]/30 transition-colors">
      
      {/* Section Header */}
      <div className="flex items-center justify-between mb-6 pb-3 border-b border-slate-300/70 dark:border-[#C5A059]/20">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-6 bg-[#C5A059] rounded-full" />
            <h2 className="text-lg font-black text-[#1A3668] dark:text-white">
              {isCustomerSpecific ? `مراحل مسار طرد ${matchedCustomer?.name}` : 'مراحل مسار الشحنة'}
            </h2>
          </div>
          <p className="text-xs text-[#1A3668]/70 dark:text-slate-400 mt-1">
            {isCustomerSpecific && matchedCustomer
              ? `المسار الزمني المستقل لطرد العميل (طلب #${matchedCustomer.customerOrderNumber || '—'}) من المتجر حتى التسليم`
              : 'التفاصيل الكاملة لخطوات انتقال طردك من المصدر حتى عنوان التسليم مع التتبع الزمني'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-white dark:bg-[#0B132B] text-[#1A3668] dark:text-[#E6C275] border border-slate-200 dark:border-[#C5A059]/40 flex items-center gap-1 shadow-2xs">
            <Lock className="w-3 h-3 text-[#C5A059]" />
            <span>تحديث رسمي معتمد من الإدارة</span>
          </span>
          <span className="text-xs font-bold px-3 py-1 rounded-xl bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-[#E6C275] border border-[#1A3668]/20 dark:border-white/15 hidden sm:inline-block">
            8 مراحل معتمدة
          </span>
        </div>
      </div>

      {/* Timeline Steps Container */}
      <div className="relative pr-2 sm:pr-4">
        {stages.map((stage, index) => {
          const IconComponent = getStageIconComponent(stage.icon, stage.stageNumber);
          const stageEmoji = getStageEmoji(stage.stageNumber, stage.icon);
          const isCompleted = isCustDelivered || stage.stageNumber < effectiveStageNum;
          const isDelayed =
            !isCustDelivered &&
            stage.stageNumber === effectiveStageNum &&
            effectiveStatus === 'delayed';
          const isPausedStage =
            !isCustDelivered &&
            stage.stageNumber === effectiveStageNum &&
            effectiveStatus === 'paused';
          const isCurrent =
            !isCustDelivered &&
            stage.stageNumber === effectiveStageNum &&
            !isDelayed;
          const isPending = !isCustDelivered && stage.stageNumber > effectiveStageNum;
          const isLast = index === stages.length - 1;

          // Calculate elapsed days for current stage
          let daysElapsedInStage = 0;
          let remainingDaysInStage = stage.durationDays;
          if ((isCurrent || isDelayed) && stage.startedAt) {
            const startMs = new Date(stage.startedAt).getTime();
            const diffDays = Math.max(0, Math.floor((Date.now() - startMs) / 86400000));
            daysElapsedInStage = diffDays;
            remainingDaysInStage = Math.max(0, stage.durationDays - diffDays);
          }

          return (
            <div key={`stage-${stage.stageNumber}-${index}`} className="relative flex items-start gap-4 sm:gap-6 pb-7 last:pb-2">
              
              {/* Connecting Vertical Line */}
              {!isLast && (
                <div
                  className={`absolute right-[19px] sm:right-[23px] top-11 bottom-0 w-0.5 transition-colors ${
                    isCompleted ? 'bg-[#C5A059]' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                />
              )}

              {/* Stage Node Icon & Badge */}
              <div className="relative z-10 shrink-0">
                {isCompleted ? (
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shadow-xs border border-[#C5A059]/50 relative group">
                    <Check className="w-5 h-5 stroke-[2.5]" />
                    <span className="absolute -bottom-1 -right-1 text-[10px] select-none">
                      {stageEmoji}
                    </span>
                  </div>
                ) : isCurrent || isDelayed ? (
                  <div className="relative">
                    {/* Live Tracking Radar Pulse Wave */}
                    <span className="absolute -inset-1.5 rounded-2xl bg-[#C5A059] opacity-40 animate-ping pointer-events-none" />
                    <div
                      className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center shadow-lg relative bg-gradient-to-br from-[#1A3668] to-[#25467A] text-white border-2 border-[#C5A059] ring-4 ring-[#C5A059]/30`}
                    >
                      <IconComponent className="w-5 h-5 stroke-[2] animate-pulse text-[#E6C275]" />
                      <span className="absolute -bottom-1 -right-1 text-[11px] select-none">
                        {stageEmoji}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-white dark:bg-[#0B132B] text-slate-400 dark:text-slate-500 flex items-center justify-center border border-slate-300 dark:border-slate-700 relative">
                    <IconComponent className="w-4 h-4 opacity-70" />
                    <span className="absolute -bottom-1 -right-1 text-[9px] opacity-60 select-none">
                      {stageEmoji}
                    </span>
                  </div>
                )}
              </div>

              {/* Stage Content Card */}
              <div
                className={`flex-1 rounded-2xl p-4 sm:p-5 transition-all ${
                  isCurrent
                    ? 'bg-white dark:bg-[#0B132B] border-2 border-[#C5A059] shadow-sm'
                    : isDelayed
                    ? 'bg-white dark:bg-[#0B132B] border-2 border-[#C5A059]/80 shadow-sm'
                    : isCompleted
                    ? 'bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700'
                    : 'bg-white/80 dark:bg-[#0B132B]/70 border border-slate-200 dark:border-slate-800 opacity-80'
                }`}
              >
                {/* Stage Header (Name & Status Badge) */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-lg flex items-center gap-1 ${
                        isCurrent
                          ? 'bg-[#1A3668] text-white'
                          : isCompleted
                          ? 'bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40'
                          : 'bg-slate-100 dark:bg-slate-800 text-[#1A3668] dark:text-slate-300'
                      }`}
                    >
                      <span>المرحلة {stage.stageNumber}</span>
                      <span>{stageEmoji}</span>
                    </span>
                    <h3
                      className={`text-base sm:text-lg font-black ${
                        isCurrent || isDelayed
                          ? 'text-[#1A3668] dark:text-white'
                          : isCompleted
                          ? 'text-[#1A3668] dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {stage.stageName}
                    </h3>
                  </div>

                  {/* Badges */}
                  <div className="flex items-center gap-1.5">
                    {/* Duration Badge */}
                    <span
                      className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#F3F4F6] dark:bg-[#132240] text-[#1A3668] dark:text-slate-300 border border-slate-300 dark:border-slate-700"
                      title={`متوقع عدد الأيام: ${stage.durationDays} أيام`}
                    >
                      متوقع: {stage.durationDays} {stage.durationDays === 1 ? 'يوم' : stage.durationDays === 2 ? 'يومان' : 'أيام'}
                    </span>

                    {isCurrent && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#1A3668] dark:bg-[#C5A059] text-white dark:text-[#1A3668] text-xs font-bold border border-[#C5A059]/40">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#C5A059] dark:bg-[#1A3668] animate-pulse shrink-0" />
                        {isPausedStage ? 'متوقفة عند هذه المرحلة' : 'المرحلة الحالية'}
                      </span>
                    )}
                    {isDelayed && (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#1A3668]/10 dark:bg-amber-950/40 text-[#1A3668] dark:text-amber-300 text-xs font-bold border border-[#C5A059]">
                        <AlertTriangle className="w-3 h-3 text-[#C5A059]" />
                        يوجد تأخير
                      </span>
                    )}
                    {isCompleted && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] text-[11px] font-bold border border-[#C5A059]/40">
                        <Check className="w-3 h-3 text-[#C5A059]" />
                        مكتملة
                      </span>
                    )}
                    {isPending && (
                      <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                        قادمة
                      </span>
                    )}
                  </div>
                </div>

                {/* Stage Description */}
                <p
                  className={`text-xs sm:text-sm leading-relaxed mb-3 ${
                    isCurrent || isDelayed
                      ? 'text-[#1A3668]/90 dark:text-slate-200 font-normal'
                      : isCompleted
                      ? 'text-[#1A3668]/80 dark:text-slate-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {stage.description}
                </p>

                {/* Progress bar for current stage if duration > 1 */}
                {(isCurrent || isDelayed) && stage.startedAt && (
                  <div className="mb-3 p-3 rounded-xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-slate-700 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-[#1A3668] dark:text-white font-bold">
                      <Clock className="w-4 h-4 shrink-0 text-[#C5A059]" />
                      <span>
                        المدة المنقضية في هذه المرحلة: {daysElapsedInStage} من أصل {stage.durationDays} أيام
                      </span>
                    </div>
                    {remainingDaysInStage > 0 ? (
                      <span className="text-[#1A3668]/70 dark:text-slate-400 font-medium">
                        (متبقي متوقع: {remainingDaysInStage} {remainingDaysInStage === 1 ? 'يوم' : remainingDaysInStage === 2 ? 'يومان' : 'أيام'})
                      </span>
                    ) : (
                      <span className="text-[#1A3668] dark:text-[#E6C275] font-black">
                        (جاهزة للانتقال للمرحلة التالية)
                      </span>
                    )}
                  </div>
                )}

                {/* Delay Notice Banner if delayed */}
                {isDelayed && (
                  <div className="mb-3 p-3 rounded-xl bg-[#1A3668]/10 dark:bg-amber-950/40 border border-[#C5A059] text-[#1A3668] dark:text-amber-200 text-xs font-medium flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#C5A059] shrink-0 mt-0.5" />
                    <span>
                      قد تتأخر الشحنة قليلًا بسبب الإجراءات اللوجستية أو الجمركية المعتادة.
                    </span>
                  </div>
                )}

                {/* Stage Meta Footnotes (Location & Dates) */}
                <div className="flex flex-wrap items-center justify-between text-xs gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
                  <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
                    <MapPin className="w-3.5 h-3.5 text-[#C5A059] shrink-0" />
                    <span>{stage.location}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {isCompleted && stage.completedAt && (
                      <div className="flex items-center gap-1.5 text-[#1A3668] dark:text-slate-300 font-medium">
                        <Calendar className="w-3.5 h-3.5 shrink-0 text-[#C5A059]" />
                        <span>اكتملت في: {formatArabicDateShort(stage.completedAt)}</span>
                      </div>
                    )}

                    {(isCurrent || isDelayed) && stage.startedAt && (
                      <div className="flex items-center gap-1.5 text-[#1A3668] dark:text-slate-300 font-medium">
                        <Clock className="w-3.5 h-3.5 shrink-0 text-[#C5A059]" />
                        <span>بدأت في: {formatArabicDateShort(stage.startedAt)}</span>
                      </div>
                    )}

                    {stage.estimatedAt && !isCompleted && (
                      <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                        <span>المتوقع: {formatArabicDateShort(stage.estimatedAt)}</span>
                      </div>
                    )}
                  </div>
                </div>

              </div>

            </div>
          );
        })}
      </div>

    </div>
  );
};
