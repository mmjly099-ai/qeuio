import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Download,
  Printer,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  User,
  Package,
} from 'lucide-react';

interface ImagePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageUrl: string | null;
  title?: string;
  trackingNumber?: string;
  customerName?: string;
  deliveryDate?: string;
  recipientName?: string;
  notes?: string;
}

export const ImagePreviewModal: React.FC<ImagePreviewModalProps> = ({
  isOpen,
  onClose,
  imageUrl,
  title = 'صورة فاتورة وإثبات تسليم الطلب',
  trackingNumber,
  customerName,
  deliveryDate,
  recipientName,
  notes,
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);

  if (!isOpen || !imageUrl) return null;

  const handleZoomIn = () => setZoom((prev) => Math.min(prev + 0.25, 3));
  const handleZoomOut = () => setZoom((prev) => Math.max(prev - 0.25, 0.5));
  const handleReset = () => {
    setZoom(1);
    setRotation(0);
  };
  const handleRotate = () => setRotation((prev) => (prev + 90) % 360);

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = imageUrl;
    link.download = `Delivery-Proof-${trackingNumber || 'invoice'}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
        <head>
          <meta charset="utf-8" />
          <title>إثبات وفاتورة تسليم الطلب - ${trackingNumber || 'Darp'}</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans Arabic", sans-serif;
              padding: 24px;
              color: #111827;
              direction: rtl;
              text-align: right;
            }
            .header {
              border-bottom: 2px solid #1A3668;
              padding-bottom: 12px;
              margin-bottom: 20px;
              display: flex;
              justify-content: space-between;
              align-items: center;
            }
            .title { font-size: 20px; font-weight: bold; color: #1A3668; }
            .meta { font-size: 13px; color: #4B5563; margin-top: 4px; }
            .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 20px; font-size: 13px; }
            .box { background: #F3F4F6; padding: 10px 14px; border-radius: 8px; border: 1px solid #E5E7EB; }
            .img-container { text-align: center; margin-top: 16px; border: 1px solid #E5E7EB; padding: 12px; border-radius: 12px; }
            img { max-width: 100%; max-height: 800px; object-fit: contain; border-radius: 6px; }
            .badge { display: inline-block; background: #DEF7EC; color: #03543F; padding: 4px 10px; border-radius: 12px; font-weight: bold; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <div class="title">Darp • سند وإثبات تسليم الطلب الرسمي</div>
              <div class="meta">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-YE')}</div>
            </div>
            <div class="badge">✓ تم التسليم والاستلام رسمياً</div>
          </div>
          <div class="grid">
            <div class="box"><strong>رقم الشحنة:</strong> ${trackingNumber || '—'}</div>
            <div class="box"><strong>اسم العميل:</strong> ${customerName || '—'}</div>
            <div class="box"><strong>المستلم الفعلي:</strong> ${recipientName || customerName || '—'}</div>
            <div class="box"><strong>تاريخ التسليم:</strong> ${deliveryDate ? new Date(deliveryDate).toLocaleString('ar-YE') : '—'}</div>
          </div>
          ${notes ? `<div class="box" style="margin-bottom: 16px;"><strong>ملاحظات:</strong> ${notes}</div>` : ''}
          <div class="img-container">
            <img src="${imageUrl}" alt="فاتورة تسليم الطلب" />
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 400);
  };

  return (
    <AnimatePresence>
      <div
        id="image-preview-modal-overlay"
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          id="image-preview-modal-content"
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-4xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden text-white"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex items-center justify-between px-5 py-3.5 bg-slate-900/90 border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xs sm:text-sm font-black text-white">{title}</h3>
                  <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-700/50">
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    <span>مُعتمد ومسلَّم</span>
                  </span>
                </div>
                {trackingNumber && (
                  <p className="text-[11px] text-slate-400 font-mono" dir="ltr">
                    {trackingNumber}
                  </p>
                )}
              </div>
            </div>

            {/* Quick Action Buttons */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                id="img-btn-zoom-in"
                type="button"
                onClick={handleZoomIn}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                title="تكبير الصورة (+)"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                id="img-btn-zoom-out"
                type="button"
                onClick={handleZoomOut}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                title="تصغير الصورة (-)"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                id="img-btn-rotate"
                type="button"
                onClick={handleRotate}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                title="تدوير الصورة 90 درجة"
              >
                <RotateCw className="w-4 h-4" />
              </button>
              {(zoom !== 1 || rotation !== 0) && (
                <button
                  id="img-btn-reset"
                  type="button"
                  onClick={handleReset}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-300 transition-colors cursor-pointer"
                  title="إعادة تعيين العرض"
                >
                  إعادة
                </button>
              )}
              <div className="w-px h-6 bg-slate-800 mx-1 hidden sm:block" />
              <button
                id="img-btn-download"
                type="button"
                onClick={handleDownload}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                title="تحميل الصورة"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                id="img-btn-print"
                type="button"
                onClick={handlePrint}
                className="p-2 rounded-xl bg-[#1A3668] hover:bg-[#254d94] text-[#E6C275] transition-colors cursor-pointer"
                title="طباعة إثبات التسليم"
              >
                <Printer className="w-4 h-4" />
              </button>
              <button
                id="img-btn-close"
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-slate-800 hover:bg-rose-900/60 text-slate-300 hover:text-rose-300 transition-colors cursor-pointer ml-1"
                title="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Interactive Image Display Area */}
          <div className="relative flex-1 overflow-auto bg-slate-950/90 flex items-center justify-center p-4 min-h-[340px] max-h-[68vh]">
            <div
              className="transition-transform duration-200 ease-out inline-block max-w-full"
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transformOrigin: 'center center',
              }}
            >
              <img
                src={imageUrl}
                alt="فاتورة وإثبات تسليم الطلب"
                className="max-h-[64vh] w-auto max-w-full rounded-2xl shadow-2xl border border-slate-800 object-contain select-none"
                draggable={false}
              />
            </div>

            {/* Official Watermark Stamp in Corner */}
            <div className="absolute bottom-4 right-4 pointer-events-none opacity-85 select-none">
              <div className="border-2 border-emerald-500/60 bg-emerald-950/70 backdrop-blur-xs px-3 py-1.5 rounded-xl rotate-[-4deg] text-right shadow-lg">
                <div className="text-[10px] font-black text-emerald-300 tracking-wider">
                  Darp DELIVERED
                </div>
                <div className="text-[9px] font-bold text-emerald-400">
                  تم الاستلام والتسليم الرسمي ✓
                </div>
              </div>
            </div>
          </div>

          {/* Modal Footer Metadata Bar */}
          <div className="px-5 py-3 bg-slate-900 border-t border-slate-800 shrink-0 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              {recipientName && (
                <div className="flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span className="text-slate-400">المستلم:</span>
                  <span className="font-bold text-white">{recipientName}</span>
                </div>
              )}
              {deliveryDate && (
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span className="text-slate-400">وقت التسليم:</span>
                  <span className="font-mono text-slate-200">
                    {new Date(deliveryDate).toLocaleString('ar-YE', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              )}
              {trackingNumber && (
                <div className="flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span className="text-slate-400">الشحنة:</span>
                  <span className="font-mono font-bold text-[#E6C275]" dir="ltr">
                    {trackingNumber}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span>يمكنك تكبير وتدوير وطباعة صورة الفاتورة كإثبات رسمي</span>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
