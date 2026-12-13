import React from 'react';
import { MapPin, CheckCircle2, Clock, Navigation, AlertTriangle, Satellite } from 'lucide-react';
import { Shipment, ShipmentCustomer, RouteStation, ShipmentStatus } from '../types';
import { ROUTE_STATIONS_COORDINATES } from '../data/initialData';
import { formatArabicDateShort } from '../utils/formatters';
import { resolveEffectiveShipmentForCustomer } from '../utils/stageEngine';

interface JourneyStationsProps {
  shipment: Shipment;
  matchedCustomer?: ShipmentCustomer | null;
}

export const JourneyStations: React.FC<JourneyStationsProps> = ({ shipment: rawShipment, matchedCustomer }) => {
  const shipment = resolveEffectiveShipmentForCustomer(rawShipment, matchedCustomer);

  const stations = ROUTE_STATIONS_COORDINATES.map((st) => {
    const stageNum = st.stageNumber;
    const currentNum = shipment.currentStageNumber;

    const isCompleted = shipment.status === 'completed' || currentNum > stageNum;
    const isCurrent = shipment.status !== 'completed' && currentNum === stageNum;
    const isDelayed = isCurrent && shipment.status === 'delayed';

    let status: ShipmentStatus = isCompleted ? 'completed' : isCurrent ? (isDelayed ? 'delayed' : 'current') : 'pending';

    const matchedStage = shipment.stages?.find((s) => s.stageNumber === stageNum);

    let timing = '';
    if (isCompleted) {
      timing = matchedStage?.completedAt
        ? `اكتملت في: ${formatArabicDateShort(matchedStage.completedAt)}`
        : 'تم الرصد الفضائي والعبور ✓';
    } else if (isCurrent) {
      timing = isDelayed
        ? 'تأخير في المحطة الحالية ⚠️'
        : shipment.status === 'paused'
        ? 'متوقفة مؤقتاً عند هذه المحطة ⏸️'
        : 'الرصد الفضائي المباشر (الموقع الحالي) 🛰️';
    } else {
      timing = matchedStage?.estimatedAt
        ? `المتوقع: ${formatArabicDateShort(matchedStage.estimatedAt)}`
        : 'مجدولة على المسار الفضائي ⏳';
    }

    return {
      ...st,
      nameAr: matchedStage?.stageName || st.nameAr,
      location: matchedStage?.location || st.location,
      status,
      arrivalDate: timing,
      isAlWadiah: stageNum === 6,
    };
  });

  return (
    <div id="journey-stations-section" className="w-full">
      <div className="flex flex-wrap items-center justify-between mb-3.5 px-1 gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#1A3668] text-white flex items-center justify-center">
            <Satellite className="w-4 h-4 text-[#C5A059]" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-[#1A3668] dark:text-white">
              محطات التتبع الفضائي والأقمار الصناعية (8 محطات)
            </h3>
            <p className="text-xs text-[#1A3668]/70 dark:text-slate-400 font-medium">
              تتغير حالة ورصد كل محطة تلقائياً مع مسار تقدم شحنتك
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-[#1A3668]/60 dark:text-slate-400 font-medium hidden sm:inline">
            يشمل منفذ الوديعة الحدودي لمرحلة الشحن إلى اليمن
          </span>
          <span className="text-[11px] text-[#C5A059] font-bold sm:hidden flex items-center gap-1 bg-[#C5A059]/10 px-2 py-0.5 rounded-full border border-[#C5A059]/20">
            <span>مرر الشاشة لعرض كل المحطات ↔️</span>
          </span>
        </div>
      </div>

      {/* Responsive Grid / Mobile Horizontal Scroll */}
      <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5 overflow-x-auto pb-2 pt-1 no-scrollbar overscroll-x-contain">
        {stations.map((st, index) => {
          const isCompleted = st.status === 'completed';
          const isCurrent = st.status === 'current';
          const isDelayed = st.status === 'delayed';

          return (
            <div
              key={`${st.id || st.stageNumber}-${index}`}
              className={`min-w-[270px] sm:min-w-0 rounded-2xl p-4 transition-all flex flex-col justify-between ${
                isCurrent
                  ? 'bg-white dark:bg-[#132240] border-2 border-[#C5A059] shadow-sm ring-1 ring-[#C5A059]/30'
                  : isDelayed
                  ? 'bg-white dark:bg-[#132240] border-2 border-[#C5A059]/80 shadow-xs'
                  : isCompleted
                  ? 'bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700'
                  : 'bg-white/70 dark:bg-[#0B132B]/60 border border-slate-200 dark:border-slate-800 opacity-75'
              }`}
            >
              <div>
                {/* Station Tag & Status Badge */}
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md font-mono ${
                        isCurrent
                          ? 'bg-[#1A3668] text-white'
                          : 'bg-[#F3F4F6] dark:bg-[#132240] text-[#1A3668] dark:text-[#E6C275] border border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {String(index + 1).padStart(2, '0')} / 08
                    </span>
                    {st.isAlWadiah && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40">
                        منفذ حدودي 🛂
                      </span>
                    )}
                  </div>

                  {isCompleted ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1A3668] dark:text-[#E6C275] bg-[#C5A059]/20 px-2 py-0.5 rounded-md border border-[#C5A059]/40">
                      <CheckCircle2 className="w-3 h-3 text-[#C5A059]" />
                      مكتملة
                    </span>
                  ) : isCurrent ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white bg-[#1A3668] px-2.5 py-0.5 rounded-md border border-[#C5A059]/40">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#C5A059] animate-pulse" />
                      الموقع الحالي
                    </span>
                  ) : isDelayed ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#1A3668] dark:text-amber-300 bg-[#1A3668]/10 dark:bg-amber-950/40 px-2 py-0.5 rounded-md border border-[#C5A059]">
                      <AlertTriangle className="w-3 h-3 text-[#C5A059]" />
                      تأخير
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                      مجدولة
                    </span>
                  )}
                </div>

                {/* Station Name */}
                <h4 className="text-sm font-bold text-[#1A3668] dark:text-white mb-0.5 flex items-center gap-1.5">
                  <span>{st.nameAr}</span>
                </h4>
                <p className="text-[11px] text-[#1A3668]/60 dark:text-slate-400 font-medium font-sans mb-2" dir="ltr">
                  {st.nameEn}
                </p>

                {/* Satellite info pill */}
                {st.satelliteName && (
                  <div className="flex items-center gap-1 text-[10px] text-[#1A3668] dark:text-slate-200 bg-[#F3F4F6] dark:bg-[#132240] border border-slate-200 dark:border-slate-700 px-2 py-1 rounded-md mb-2 w-fit">
                    <Satellite className="w-3 h-3 text-[#C5A059]" />
                    <span className="font-semibold">{st.satelliteName}</span>
                    {st.coverageBand && (
                      <span className="text-[9px] text-slate-400">({st.coverageBand})</span>
                    )}
                  </div>
                )}

                <p className="text-xs text-[#1A3668]/80 dark:text-slate-300 font-normal leading-relaxed mb-3">
                  {st.description}
                </p>
              </div>

              {/* Coordinates & Timing Footer */}
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700/80 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#C5A059]" />
                    <span className="font-mono text-[10px]" dir="ltr">
                      {st.coordinates[0].toFixed(2)}°N, {st.coordinates[1].toFixed(2)}°E
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-[#1A3668] dark:text-slate-300 font-medium truncate">
                  <Clock className="w-3 h-3 text-[#C5A059] shrink-0" />
                  <span className="truncate">{st.arrivalDate}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
