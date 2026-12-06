import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  FileText,
  Download,
  Printer,
  ExternalLink,
  ShieldCheck,
  Calendar,
  User,
  Package,
  AlertCircle,
  FileCheck2,
} from 'lucide-react';

interface PdfPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  pdfUrl: string | null;
  fileName?: string;
  fileSize?: number;
  title?: string;
  trackingNumber?: string;
  customerName?: string;
  deliveryDate?: string;
  recipientName?: string;
  notes?: string;
}

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  isOpen,
  onClose,
  pdfUrl,
  fileName = 'فاتورة-تسليم-الطلب.pdf',
  fileSize,
  title = 'فاتورة تسليم الطلب الرسمية (ملف PDF)',
  trackingNumber,
  customerName,
  deliveryDate,
  recipientName,
  notes,
}) => {
  const [loadError, setLoadError] = useState<boolean>(false);

  if (!isOpen || !pdfUrl) return null;

  const formattedSize = fileSize
    ? fileSize > 1024 * 1024
      ? `${(fileSize / (1024 * 1024)).toFixed(2)} ميجابايت`
      : `${Math.round(fileSize / 1024)} كيلوبايت`
    : null;

  const handleDownload = () => {
    try {
      const link = document.createElement('a');
      link.href = pdfUrl;
      link.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      window.open(pdfUrl, '_blank');
    }
  };

  const handlePrint = () => {
    try {
      const printWindow = window.open(pdfUrl, '_blank');
      if (printWindow) {
        printWindow.focus();
        setTimeout(() => {
          try {
            printWindow.print();
          } catch {}
        }, 800);
      } else {
        handleDownload();
      }
    } catch {
      handleDownload();
    }
  };

  const handleOpenNewTab = () => {
    const win = window.open();
    if (win) {
      win.document.write(
        `<iframe src="${pdfUrl}" frameborder="0" style="border:0; top:0; left:0; bottom:0; right:0; width:100%; height:100%;" allowfullscreen></iframe>`
      );
      win.document.title = `${fileName} - Darp`;
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-5xl h-[92vh] max-h-[900px] flex flex-col rounded-3xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden text-right"
          dir="rtl"
        >
          {/* Header */}
          <div className="px-5 py-3.5 bg-slate-800/95 border-b border-slate-700/80 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-600/20 text-rose-400 border border-rose-500/30 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    {title}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/40">
                    PDF
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-0.5 font-mono" dir="ltr">
                  <span>{fileName}</span>
                  {formattedSize && <span className="text-slate-500">• {formattedSize}</span>}
                  {trackingNumber && <span className="text-[#E6C275] font-bold">• {trackingNumber}</span>}
                </div>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownload}
                className="px-3 py-1.5 rounded-xl bg-slate-700/80 hover:bg-slate-700 text-white text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-600 cursor-pointer"
                title="تحميل ملف الـ PDF"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                <span className="hidden sm:inline">تحميل PDF</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="px-3 py-1.5 rounded-xl bg-slate-700/80 hover:bg-slate-700 text-white text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-600 cursor-pointer"
                title="طباعة ملف PDF"
              >
                <Printer className="w-4 h-4 text-[#C5A059]" />
                <span className="hidden sm:inline">طباعة</span>
              </button>

              <button
                type="button"
                onClick={handleOpenNewTab}
                className="px-3 py-1.5 rounded-xl bg-slate-700/80 hover:bg-slate-700 text-white text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-600 cursor-pointer"
                title="فتح في نافذة مستقلة"
              >
                <ExternalLink className="w-4 h-4 text-blue-400" />
                <span className="hidden md:inline">نافذة جديدة</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-slate-700/60 hover:bg-rose-600/80 text-slate-300 hover:text-white transition-all cursor-pointer"
                title="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* PDF Viewer Container */}
          <div className="flex-1 bg-slate-950 relative overflow-hidden flex flex-col items-center justify-center">
            {!loadError ? (
              <object
                data={`${pdfUrl}#toolbar=1&navpanes=0&scrollbar=1`}
                type="application/pdf"
                className="w-full h-full"
                onError={() => setLoadError(true)}
              >
                <iframe
                  src={`${pdfUrl}#toolbar=1`}
                  title={title}
                  className="w-full h-full border-0"
                  onError={() => setLoadError(true)}
                >
                  <div className="flex flex-col items-center justify-center h-full p-6 text-center text-slate-300">
                    <FileCheck2 className="w-16 h-16 text-rose-400 mb-3" />
                    <h4 className="text-base font-bold text-white mb-1">
                      ملف PDF لفاتورة تسليم الطلب جاهز للمعاينة
                    </h4>
                    <p className="text-xs text-slate-400 max-w-md mb-4">
                      متصفحك يحتاج إلى تنزيل الملف أو فتحه في تطبيق PDF الخارجي.
                    </p>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={handleDownload}
                        className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-md"
                      >
                        <Download className="w-4 h-4" />
                        <span>تحميل ملف PDF مباشرة</span>
                      </button>
                    </div>
                  </div>
                </iframe>
              </object>
            ) : (
              <div className="flex flex-col items-center justify-center p-8 text-center text-slate-300">
                <AlertCircle className="w-12 h-12 text-amber-400 mb-3" />
                <h4 className="text-sm font-bold text-white mb-1">
                  تعذر عرض ملف الـ PDF مباشرة داخل المتصفح
                </h4>
                <p className="text-xs text-slate-400 mb-4 max-w-md">
                  يمكنك تحميل ملف الفاتورة المعتمدة وحفظه على جهازك أو طباعته فوراً.
                </p>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-md"
                >
                  <Download className="w-4 h-4" />
                  <span>تحميل ملف الفاتورة PDF</span>
                </button>
              </div>
            )}
          </div>

          {/* Footer Details Bar */}
          <div className="px-5 py-3 bg-slate-900/90 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
            <div className="flex flex-wrap items-center gap-4 text-slate-300">
              <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
                <ShieldCheck className="w-4 h-4" />
                <span>إثبات تسليم معتمد بنظام Darp</span>
              </div>
              {recipientName && (
                <div className="flex items-center gap-1 text-slate-400">
                  <User className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>المستلم: <strong className="text-slate-200">{recipientName}</strong></span>
                </div>
              )}
              {customerName && (
                <div className="flex items-center gap-1 text-slate-400">
                  <span>العميل: <strong className="text-slate-200">{customerName}</strong></span>
                </div>
              )}
              {deliveryDate && (
                <div className="flex items-center gap-1 text-slate-400">
                  <Calendar className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>
                    التاريخ: {new Date(deliveryDate).toLocaleDateString('ar-YE')}
                  </span>
                </div>
              )}
            </div>

            {notes && (
              <div className="text-[11px] text-slate-400 truncate max-w-md">
                ملاحظات: <span className="text-slate-200">{notes}</span>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
