import React from 'react';
import { History, Clock, FileText, CheckCircle2, AlertTriangle, ShieldCheck, User } from 'lucide-react';
import { ShipmentEvent } from '../types';
import { formatArabicDate } from '../utils/formatters';
import { isPrivacyLeakingAlert } from '../utils/stageEngine';

interface ShipmentEventHistoryProps {
  events: ShipmentEvent[];
}

export const ShipmentEventHistory: React.FC<ShipmentEventHistoryProps> = ({ events }) => {
  const visibleEvents = (events || []).filter(
    (e) => !e?.isPrivateAdmin && !isPrivacyLeakingAlert(e) && (e as any)?.type !== 'customer_review'
  );

  if (visibleEvents.length === 0) {
    return (
      <div id="shipment-events-section" className="w-full bg-white dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200 dark:border-[#C5A059]/30 text-center transition-colors">
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="w-2.5 h-6 bg-[#C5A059] rounded-full" />
          <h2 className="text-lg font-black text-[#1A3668] dark:text-white">سجل الشحنة</h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 py-6">لا توجد حركات مسجلة حتى الآن.</p>
      </div>
    );
  }

  const getEventIcon = (type: ShipmentEvent['type']) => {
    switch (type) {
      case 'delivery':
        return <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />;
      case 'delay':
        return <AlertTriangle className="w-4 h-4 text-amber-500" />;
      case 'creation':
        return <ShieldCheck className="w-4 h-4 text-[#1A3668] dark:text-[#C5A059]" />;
      default:
        return <Clock className="w-4 h-4 text-[#C5A059] dark:text-[#E6C275]" />;
    }
  };

  return (
    <div id="shipment-events-section" className="w-full bg-white dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200 dark:border-[#C5A059]/30 transition-colors">
      
      {/* Section Header */}
      <div className="flex items-center justify-between mb-5 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-2.5 h-6 bg-[#C5A059] rounded-full" />
          <h2 className="text-lg font-black text-[#1A3668] dark:text-white">سجل تحركات الشحنة</h2>
        </div>

        <span className="text-xs font-bold text-[#1A3668] dark:text-[#E6C275] bg-[#F7F8FA] dark:bg-[#0B132B] px-2.5 py-1 rounded-xl border border-slate-200 dark:border-[#C5A059]/30">
          {visibleEvents.length} سجل موثق
        </span>
      </div>

      {/* Events List */}
      <div className="space-y-3">
        {visibleEvents.map((event, index) => (
          <div
            key={`evt-${event.id || 'item'}-${index}`}
            className="p-4 rounded-2xl bg-[#F7F8FA] dark:bg-[#0B132B] hover:bg-white dark:hover:bg-[#0e1935] hover:shadow-xs border border-slate-200 dark:border-slate-800 transition-all flex items-start gap-3.5"
          >
            <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#132240] flex items-center justify-center shadow-xs border border-slate-200 dark:border-[#C5A059]/30 shrink-0 mt-0.5">
              {getEventIcon(event.type)}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                <h4 className="text-sm font-bold text-[#1A3668] dark:text-[#E6C275]">
                  {event.title}
                </h4>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[#C5A059] dark:text-[#E6C275]" />
                  {formatArabicDate(event.createdAt)}
                </span>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium leading-relaxed mb-2">
                {event.description}
              </p>

              {event.exceptionalNote && (
                <div className="mb-2 px-3 py-1.5 rounded-xl bg-[#C5A059]/10 dark:bg-[#C5A059]/15 border border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#E6C275]">
                  ملاحظة خاصة بالطلب: {event.exceptionalNote}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500">
                {event.isExceptionalOverride && (
                  <span className="bg-[#1A3668] text-[#C5A059] border border-[#C5A059]/40 font-bold px-2 py-0.5 rounded-md">
                    تحديث فردي خاص بالطلب
                  </span>
                )}
                {event.stage && (
                  <span className="bg-slate-200/60 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold px-2 py-0.5 rounded-md">
                    المرحلة: {event.stage}
                  </span>
                )}
                {event.createdBy && (
                  <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <User className="w-3 h-3" />
                    المسؤول: {event.createdBy}
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

    </div>
  );
};
