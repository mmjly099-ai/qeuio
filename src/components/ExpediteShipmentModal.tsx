import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Zap, X, AlertCircle, CheckCircle2, MessageSquare, Send, Clock, ShieldAlert } from 'lucide-react';
import { Shipment, StoreSettings } from '../types';
import { TrackingAPI } from '../services/api';

interface ExpediteShipmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  shipment: Shipment | null;
  customerName?: string;
  customerPhone?: string;
  settings?: StoreSettings;
  onShipmentExpedited?: (updatedShipment: Shipment) => void;
}

const PRESET_REASONS = [
  'موعد مناسبة أو سفر قريب ومستعجل',
  'بضاعة تجارية مرتبطة بطلبات عملاء عاجلة',
  'أرغب في أولوية قصوى عند التخليص والتسليم',
  'أخرى (ملاحظة مخصصة)',
];

export const ExpediteShipmentModal: React.FC<ExpediteShipmentModalProps> = ({
  isOpen,
  onClose,
  shipment,
  customerName,
  customerPhone,
  settings,
  onShipmentExpedited,
}) => {
  const [selectedReason, setSelectedReason] = useState<string>(PRESET_REASONS[0]);
  const [customNote, setCustomNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen || !shipment) return null;

  const displayName = customerName || shipment.customerName;
  const displayPhone = customerPhone || shipment.phone;
  const isAlreadyExpedited = !!shipment.isExpedited;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMsg(null);

    const reasonToSave = selectedReason === 'أخرى (ملاحظة مخصصة)' ? customNote.trim() || 'طلب استعجال من العميل' : selectedReason;

    try {
      const res = await TrackingAPI.expediteShipment(shipment.id, reasonToSave, displayPhone);
      if (res.success && res.shipment) {
        setIsSuccess(true);
        if (onShipmentExpedited) {
          onShipmentExpedited(res.shipment);
        }
        setTimeout(() => {
          setIsSuccess(false);
          onClose();
        }, 2200);
      } else {
        setErrorMsg(res.error || 'تعذر إرسال طلب الاستعجال، يرجى المحاولة مرة أخرى.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'حدث خطأ أثناء إرسال طلب الاستعجال.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendWhatsApp = () => {
    const clean = (settings?.whatsappNumber || '784960100').replace(/[^0-9]/g, '');
    const intl = clean.startsWith('967') ? clean : `967${clean}`;
    const reasonText = selectedReason === 'أخرى (ملاحظة مخصصة)' ? customNote || 'طلب استعجال فوري' : selectedReason;
    const msg = encodeURIComponent(
      `⚡ مرحباً فريق ${settings?.storeName || 'Darp'}\n` +
      `أود طلب استعجال شحنتي بأولوية قصوى:\n` +
      `📦 رقم الشحنة: ${shipment.trackingNumber}\n` +
      `👤 اسم العميل: ${displayName}\n` +
      `📱 رقم الهاتف: ${displayPhone}\n` +
      `📍 المرحلة الحالية: ${shipment.currentStage}\n` +
      `⚠️ سبب الاستعجال: ${reasonText}\n\n` +
      `يرجى التكرم بتسريع الإجراءات والتسليم مع الشكر.`
    );
    window.open(`https://wa.me/${intl}?text=${msg}`, '_blank');
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ duration: 0.2 }}
          className="w-full max-w-lg bg-white dark:bg-[#132240] rounded-3xl shadow-2xl border border-[#C5A059]/40 overflow-hidden text-right font-sans flex flex-col max-h-[92dvh]"
        >
          {/* Header */}
          <div className="p-4 sm:p-6 bg-gradient-to-r from-[#1A3668] via-[#224580] to-[#1A3668] text-white relative border-b border-[#C5A059]/30 shrink-0">
            <button
              onClick={onClose}
              className="absolute left-4 top-4 p-2 rounded-xl bg-white/15 hover:bg-white/25 active:scale-95 text-white transition-colors cursor-pointer"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#C5A059]/20 border border-[#C5A059]/40 flex items-center justify-center text-[#C5A059] shadow-inner shrink-0">
                <Zap className="w-6 h-6 fill-current animate-pulse" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-white">
                  طلب استعجال الشحن (أولوية قصوى)
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  رفع أولوية معالجة ونقل وتسليم الشحنة
                </p>
              </div>
            </div>
          </div>

          {/* Body */}
          <div className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
            {/* Shipment and Customer Info Card */}
            <div className="p-4 rounded-2xl bg-[#C5A059]/10 dark:bg-[#C5A059]/15 border border-[#C5A059]/30 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">رقم الشحنة:</span>
                <span className="font-mono font-black text-[#1A3668] dark:text-slate-100 text-sm" dir="ltr">
                  {shipment.trackingNumber}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">اسم العميل:</span>
                <span className="font-bold text-[#1A3668] dark:text-[#E6C275]">
                  {displayName}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">رقم الهاتف:</span>
                <span className="font-mono font-bold text-slate-700 dark:text-slate-300" dir="ltr">
                  {displayPhone}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-[#C5A059]/20">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">المرحلة الحالية:</span>
                <span className="font-bold text-[#C5A059]">
                  {shipment.currentStage}
                </span>
              </div>
            </div>

            {/* Already Expedited Notice */}
            {isAlreadyExpedited && !isSuccess && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 flex items-center gap-2.5 text-emerald-800 dark:text-emerald-300 text-xs">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <span className="font-bold block">هذه الشحنة مصنفة ومطلوبة كشحنة مستعجلة بالفعل!</span>
                  <span className="text-[11px] opacity-90">
                    تم إدراجها ضمن قائمة الأولوية القصوى. يمكنك أيضاً تأكيد الطلب مباشرة عبر واتساب.
                  </span>
                </div>
              </div>
            )}

            {/* Success State */}
            {isSuccess ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="p-6 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-center space-y-2"
              >
                <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-md">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-black text-emerald-800 dark:text-emerald-200">
                  تم تسجيل طلب استعجال الشحنة بنجاح!
                </h4>
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  تمت ترقية حالة الشحنة إلى أولوية قصوى وتم إشعار فريق العمليات اللوجستية.
                </p>
              </motion.div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {errorMsg && (
                  <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                    سبب أو دافع الاستعجال:
                  </label>
                  <div className="space-y-2">
                    {PRESET_REASONS.map((r) => (
                      <label
                        key={r}
                        className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                          selectedReason === r
                            ? 'bg-[#C5A059]/15 dark:bg-[#C5A059]/25 border-[#C5A059] text-[#1A3668] dark:text-[#E6C275] font-bold'
                            : 'bg-white dark:bg-[#0B132B] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <input
                          type="radio"
                          name="expedite_reason"
                          checked={selectedReason === r}
                          onChange={() => setSelectedReason(r)}
                          className="text-[#C5A059] focus:ring-[#C5A059]"
                        />
                        <span>{r}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {selectedReason === 'أخرى (ملاحظة مخصصة)' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      اكتب سبب الاستعجال بالتفصيل:
                    </label>
                    <textarea
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      placeholder="يرجى كتابة تفاصيل سبب رغبتك في استعجال الشحنة..."
                      rows={2}
                      className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#0B132B] border border-slate-200 dark:border-slate-700 text-base sm:text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>
                )}

                <div className="pt-2 flex flex-col sm:flex-row items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full sm:flex-1 min-h-[46px] py-3 px-4 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold shadow-md transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer border border-[#C5A059]/50"
                  >
                    <Zap className="w-4 h-4 fill-current text-[#C5A059]" />
                    <span>{isSubmitting ? 'جاري تسجيل الطلب...' : 'تأكيد استعجال الشحنة في النظام'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSendWhatsApp}
                    className="w-full sm:flex-1 min-h-[46px] py-3 px-4 rounded-xl bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] text-xs font-black shadow-md transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>إرسال الطلب عبر واتساب</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
