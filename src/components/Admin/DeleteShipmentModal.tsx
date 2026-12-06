import React, { useState } from 'react';
import {
  Trash2,
  AlertTriangle,
  X,
  Archive,
  ShieldAlert,
  Loader2,
  Package,
  Users,
  Copy,
  Check,
  Receipt,
  FileText,
  MapPin,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Shipment } from '../../types';
import { getStatusDetails } from '../../utils/formatters';
import { copyToClipboard } from '../../utils/siteUrl';

interface DeleteShipmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  shipment: Shipment | null;
  batchShipments?: Shipment[];
  onConfirmDelete: (
    targetIds: string[],
    actionType: 'permanent' | 'archive'
  ) => Promise<void>;
}

export const DeleteShipmentModal: React.FC<DeleteShipmentModalProps> = ({
  isOpen,
  onClose,
  shipment,
  batchShipments,
  onConfirmDelete,
}) => {
  const [deleteMode, setDeleteMode] = useState<'permanent' | 'archive'>('permanent');
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);

  if (!isOpen) return null;

  const isBatch = Boolean(batchShipments && batchShipments.length > 0);
  const targets = isBatch ? (batchShipments || []) : (shipment ? [shipment] : []);

  if (targets.length === 0) return null;

  const primaryShipment = targets[0];
  const totalSubCustomers = targets.reduce(
    (acc, s) => acc + (s.additionalCustomers?.length || 0),
    0
  );
  const hasInvoices = targets.some(
    (s) =>
      Boolean(s.orderInvoiceUrl || s.orderInvoicePdf) ||
      Boolean(s.deliveryInvoicePdf || s.deliveryInvoiceImage || s.proofOfDeliveryImage)
  );

  const handleCopy = (text: string) => {
    copyToClipboard(text);
    setCopiedTracking(true);
    setTimeout(() => setCopiedTracking(false), 2000);
  };

  const handleExecute = async () => {
    try {
      setIsDeleting(true);
      const ids = targets.map((s) => s.id);
      await onConfirmDelete(ids, deleteMode);
      onClose();
    } catch (err) {
      console.error('Error during deletion:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 15 }}
          className="w-full max-w-lg bg-[#F8FAFC] dark:bg-[#0E1A35] rounded-3xl shadow-2xl overflow-hidden border border-red-200 dark:border-red-900/50 flex flex-col max-h-[92dvh] transition-colors"
        >
          {/* Header */}
          <div className="p-5 bg-gradient-to-r from-red-600 via-rose-600 to-red-700 text-white flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center text-white shadow-inner">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-white">
                  {isBatch
                    ? `تأكيد إجراء الحذف لـ (${targets.length}) شحنات`
                    : 'تأكيد حذف الشحنة من النظام'}
                </h3>
                <p className="text-xs text-red-100 font-medium">
                  {deleteMode === 'permanent'
                    ? 'حذف نهائي لا رجعة فيه من السيرفر وقاعدة البيانات'
                    : 'أرشفة الشحنة وإيقاف تتبعها النشط'}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              disabled={isDeleting}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-right">
            
            {/* Warning Banner */}
            <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-red-100 dark:bg-red-900/60 flex items-center justify-center shrink-0 text-red-600 dark:text-red-300">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="text-xs text-red-800 dark:text-red-200 space-y-1">
                <span className="font-bold block">
                  {isBatch
                    ? `أنت على وشك حذف ${targets.length} شحنات دفعة واحدة!`
                    : `أنت على وشك حذف الشحنة رقم (${primaryShipment.trackingNumber})`}
                </span>
                <p className="leading-relaxed text-[11px] text-red-700 dark:text-red-300/90">
                  {deleteMode === 'permanent'
                    ? 'سيتم حذف الشحنة وكافة مراحلها وسجلاتها نهائياً من قاعدة البيانات والسيرفر ولن يتمكن العميل من تتبعها بعد الآن.'
                    : 'سيتم تحويل حالة الشحنة إلى موقوفة/مؤرشفة مع الاحتفاظ بكافة بياناتها وتاريخها للرجوع إليها مستقبلاً.'}
                </p>
              </div>
            </div>

            {/* Target Summary Card */}
            {!isBatch ? (
              <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700/60 pb-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      رقم الشحنة:
                    </span>
                    <span className="text-xs font-black font-mono text-[#1A3668] dark:text-[#E6C275]" dir="ltr">
                      {primaryShipment.trackingNumber}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(primaryShipment.trackingNumber)}
                    className="p-1 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    {copiedTracking ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-500" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>نسخ</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-400 text-[11px] block">العميل الرئيسي:</span>
                    <span className="font-bold text-[#1A3668] dark:text-white">
                      {primaryShipment.customerName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px] block">رقم الهاتف:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 font-bold" dir="ltr">
                      {primaryShipment.phone}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px] block">المرحلة الحالية:</span>
                    <span className="font-bold text-[#1A3668] dark:text-[#E6C275]">
                      {primaryShipment.currentStage} (م{primaryShipment.currentStageNumber}/8)
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[11px] block">الحالة الحالية:</span>
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      {getStatusDetails(primaryShipment.status).label}
                    </span>
                  </div>
                </div>

                {/* Sub customers note */}
                {primaryShipment.additionalCustomers && primaryShipment.additionalCustomers.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center gap-2 text-amber-800 dark:text-amber-200 text-[11px] font-semibold">
                    <Users className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      تحتوي على {primaryShipment.additionalCustomers.length} عملاء فرعيين إضافيين سيتم حذفهم مع هذه البوليصة.
                    </span>
                  </div>
                )}

                {/* Attached Invoices note */}
                {hasInvoices && (
                  <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 flex items-center gap-2 text-blue-800 dark:text-blue-200 text-[11px] font-semibold">
                    <Receipt className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>
                      يوجد فواتير شراء أو إثبات تسليم مرفقة بهذه الشحنة.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-[#1A3668] dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                  <span>الشحنات المحددة للحذف ({targets.length})</span>
                  <span className="text-slate-400 font-mono text-[11px]">
                    {totalSubCustomers > 0 ? `+ ${totalSubCustomers} عميل فرعي` : ''}
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                  {targets.map((s) => (
                    <div
                      key={s.id}
                      className="p-2 rounded-xl bg-slate-50 dark:bg-[#0B132B] flex items-center justify-between text-[11px] border border-slate-200 dark:border-slate-800"
                    >
                      <div className="flex items-center gap-2">
                        <Package className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span className="font-mono font-bold text-[#1A3668] dark:text-[#E6C275]" dir="ltr">
                          {s.trackingNumber}
                        </span>
                        <span className="text-slate-500 truncate max-w-[100px]">{s.customerName}</span>
                      </div>
                      <span className="text-slate-400 font-mono" dir="ltr">{s.phone}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Selection Options: Permanent Delete vs Archive */}
            <div>
              <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-2">
                نوع عملية الحذف:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeleteMode('permanent')}
                  className={`p-3 rounded-2xl text-right border transition-all cursor-pointer flex flex-col justify-between ${
                    deleteMode === 'permanent'
                      ? 'bg-red-50 dark:bg-red-950/40 border-red-500 text-red-900 dark:text-red-100 shadow-xs'
                      : 'bg-white dark:bg-[#132240] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-red-300'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-1">
                    <span className="text-xs font-black flex items-center gap-1.5">
                      <Trash2 className="w-4 h-4 text-red-500" />
                      <span>حذف نهائي فوري</span>
                    </span>
                    <span
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                        deleteMode === 'permanent' ? 'border-red-500 bg-red-500' : 'border-slate-300'
                      }`}
                    >
                      {deleteMode === 'permanent' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                    إزالة كاملة من قاعدة بيانات Firestore والسيرفر المحلي.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setDeleteMode('archive')}
                  className={`p-3 rounded-2xl text-right border transition-all cursor-pointer flex flex-col justify-between ${
                    deleteMode === 'archive'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-900 dark:text-amber-100 shadow-xs'
                      : 'bg-white dark:bg-[#132240] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-300'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-1">
                    <span className="text-xs font-black flex items-center gap-1.5">
                      <Archive className="w-4 h-4 text-amber-500" />
                      <span>أرشفة وإيقاف (آمن)</span>
                    </span>
                    <span
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                        deleteMode === 'archive' ? 'border-amber-500 bg-amber-500' : 'border-slate-300'
                      }`}
                    >
                      {deleteMode === 'archive' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                    إيقاف الشحنة وأرشفتها مع إمكانية استعادتها لاحقاً.
                  </p>
                </button>
              </div>
            </div>

            {/* Safety Confirmation Checkbox */}
            <div className="pt-2">
              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 font-semibold cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isConfirmed}
                  onChange={(e) => setIsConfirmed(e.target.checked)}
                  className="w-4 h-4 text-red-600 rounded-md border-slate-300 focus:ring-red-500 cursor-pointer"
                />
                <span>
                  أؤكد موافقتي على هذا الإجراء ({deleteMode === 'permanent' ? 'حذف نهائي' : 'أرشفة'})
                </span>
              </label>
            </div>

          </div>

          {/* Footer Actions */}
          <div className="p-4 sm:p-5 bg-white dark:bg-[#0B132B] border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isDeleting}
              className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#132240] text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              إلغاء التراجع
            </button>

            <button
              type="button"
              onClick={handleExecute}
              disabled={!isConfirmed || isDeleting}
              className={`px-6 py-2.5 rounded-xl font-black text-xs shadow-md flex items-center gap-2 cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                deleteMode === 'permanent'
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-amber-600 hover:bg-amber-700 text-white'
              }`}
            >
              {isDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري تنفيذ الحذف...</span>
                </>
              ) : (
                <>
                  {deleteMode === 'permanent' ? (
                    <Trash2 className="w-4 h-4" />
                  ) : (
                    <Archive className="w-4 h-4" />
                  )}
                  <span>
                    {deleteMode === 'permanent'
                      ? isBatch
                        ? `حذف ${targets.length} شحنات نهائياً`
                        : 'حذف الشحنة نهائياً'
                      : isBatch
                      ? `أرشفة ${targets.length} شحنات`
                      : 'أرشفة الشحنة'}
                  </span>
                </>
              )}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
