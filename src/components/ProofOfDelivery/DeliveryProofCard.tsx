import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ShieldCheck,
  CheckCircle2,
  ZoomIn,
  Download,
  Printer,
  Calendar,
  User,
  Package,
  FileText,
  Camera,
  Eye,
  FileCheck2,
  ExternalLink,
} from 'lucide-react';
import { Shipment, DeliveryInvoice, ShipmentCustomer } from '../../types';
import { ImagePreviewModal } from '../ImagePreviewModal';
import { PdfPreviewModal } from '../PdfPreviewModal';

interface DeliveryProofCardProps {
  shipment: Shipment;
  invoice?: DeliveryInvoice | null;
  onOpenInvoiceModal?: () => void;
  onOpenUploadModal?: () => void;
  isAdmin?: boolean;
  matchedCustomer?: ShipmentCustomer | null;
}

export const DeliveryProofCard: React.FC<DeliveryProofCardProps> = ({
  shipment,
  invoice,
  onOpenInvoiceModal,
  onOpenUploadModal,
  isAdmin = false,
  matchedCustomer,
}) => {
  const [isImagePreviewOpen, setIsImagePreviewOpen] = useState<boolean>(false);
  const [isPdfPreviewOpen, setIsPdfPreviewOpen] = useState<boolean>(false);

  // Determine proof file URL (Image or PDF)
  const proofFile =
    shipment.deliveryInvoicePdf ||
    shipment.deliveryInvoiceImage ||
    shipment.proofOfDeliveryImage ||
    invoice?.proofPdf ||
    invoice?.proofUrl ||
    (invoice as any)?.proofPhoto ||
    null;

  // Detect if file is PDF
  const isPdf =
    shipment.deliveryInvoiceFileType === 'pdf' ||
    invoice?.proofFileType === 'pdf' ||
    Boolean(shipment.deliveryInvoicePdf) ||
    Boolean(invoice?.proofPdf) ||
    Boolean(proofFile && proofFile.startsWith('data:application/pdf')) ||
    Boolean(shipment.deliveryInvoiceFileName && shipment.deliveryInvoiceFileName.toLowerCase().endsWith('.pdf')) ||
    Boolean(invoice?.proofFileName && invoice?.proofFileName.toLowerCase().endsWith('.pdf'));

  const fileName =
    shipment.deliveryInvoiceFileName ||
    invoice?.proofFileName ||
    (isPdf ? `فاتورة-تسليم-${shipment.trackingNumber}.pdf` : `صورة-فاتورة-${shipment.trackingNumber}.png`);

  const fileSize =
    shipment.deliveryInvoiceFileSize ||
    invoice?.proofFileSize;

  const formattedFileSize = fileSize
    ? fileSize > 1024 * 1024
      ? `${(fileSize / (1024 * 1024)).toFixed(2)} ميجابايت`
      : `${Math.round(fileSize / 1024)} كيلوبايت`
    : null;

  const isPrimaryMatched = Boolean(
    matchedCustomer &&
      (matchedCustomer.id === 'primary' ||
        (Boolean(shipment.customerId) && matchedCustomer.id === shipment.customerId))
  );

  // Check if shipment or individual matched customer is delivered
  const isCustomerDelivered = matchedCustomer
    ? Boolean(
        matchedCustomer.isDelivered ||
          matchedCustomer.status === 'completed' ||
          (matchedCustomer.currentStageNumber &&
            matchedCustomer.currentStageNumber >= 8 &&
            matchedCustomer.status !== 'paused' &&
            matchedCustomer.status !== 'delayed' &&
            matchedCustomer.status !== 'current')
      )
    : true;

  // Determine if shipment is delivered (للفردي/الرئيسي من البوليصة، وللمضاف داخل المجمعة من حالته المستقلة فقط)
  const isDelivered =
    matchedCustomer && !isPrimaryMatched
      ? isCustomerDelivered
      : Boolean(
          shipment.status === 'completed' ||
            (shipment.currentStageNumber >= 8 &&
              shipment.status !== 'paused' &&
              shipment.status !== 'delayed' &&
              shipment.status !== 'current') ||
            Boolean(shipment.deliveredAt) ||
            shipment.currentStage?.includes('تم التسليم') ||
            invoice?.deliveryStatus === 'delivered'
        );

  // شرط صريح وحاسم: لا تظهر هذه البطاقة نهائياً إلا إذا تم التسليم الفعلي للشحنة
  if (!isDelivered) {
    return null;
  }

  const effectiveCustomerName = matchedCustomer?.name || shipment.customerName || 'العميل';

  const recipientName =
    shipment.deliveredBy ||
    invoice?.recipientName ||
    effectiveCustomerName;

  const deliveryDate =
    (matchedCustomer && !isPrimaryMatched ? matchedCustomer.deliveryDate : undefined) ||
    shipment.deliveredAt ||
    shipment.deliveryDate ||
    invoice?.deliveryDate ||
    matchedCustomer?.updatedAt ||
    shipment.updatedAt;

  const notes =
    shipment.deliveryProofNotes ||
    invoice?.notes ||
    shipment.notes;

  const handleDownload = () => {
    if (!proofFile) return;
    const link = document.createElement('a');
    link.href = proofFile;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    if (!proofFile) return;

    if (isPdf) {
      const printWindow = window.open(proofFile, '_blank');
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
      return;
    }

    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
        <head>
          <meta charset="utf-8" />
          <title>فاتورة وإثبات تسليم الطلب - ${shipment.trackingNumber}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 24px; direction: rtl; text-align: right; }
            .header { border-bottom: 2px solid #1A3668; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; }
            .badge { background: #DEF7EC; color: #03543F; padding: 4px 12px; border-radius: 9999px; font-weight: bold; font-size: 13px; }
            .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 16px; font-size: 13px; }
            .box { background: #F8FAFC; border: 1px solid #E2E8F0; padding: 8px 12px; border-radius: 8px; }
            .img-box { text-align: center; border: 1px solid #E2E8F0; padding: 12px; border-radius: 12px; }
            img { max-width: 100%; max-height: 850px; object-fit: contain; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h2 style="margin:0; color:#1A3668;">Darp • إثبات وفاتورة تسليم الطلب</h2>
              <div style="font-size: 12px; color: #64748B; margin-top: 4px;">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-YE')}</div>
            </div>
            <div class="badge">✓ تم التسليم وتأكيد الاستلام</div>
          </div>
          <div class="grid">
            <div class="box"><strong>رقم الشحنة:</strong> ${shipment.trackingNumber}</div>
            <div class="box"><strong>اسم العميل:</strong> ${effectiveCustomerName}</div>
            <div class="box"><strong>المستلم:</strong> ${recipientName}</div>
            <div class="box"><strong>تاريخ التسليم:</strong> ${deliveryDate ? new Date(deliveryDate).toLocaleString('ar-YE') : '—'}</div>
          </div>
          ${notes ? `<div class="box" style="margin-bottom: 14px;"><strong>ملاحظات التسليم:</strong> ${notes}</div>` : ''}
          <div class="img-box">
            <img src="${proofFile}" alt="فاتورة تسليم الطلب" />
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

  const handleOpenPrimaryPreview = () => {
    if (isPdf) {
      setIsPdfPreviewOpen(true);
    } else {
      setIsImagePreviewOpen(true);
    }
  };

  return (
    <>
      <motion.div
        id="delivery-proof-card-section"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="relative overflow-hidden rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border-2 border-[#C5A059]/40 shadow-md p-5 sm:p-6 text-right transition-colors"
      >
        {/* Top Decorative Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-300 dark:border-[#C5A059]/30">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shadow-md shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-[#1A3668] dark:text-white">
                  {isPdf
                    ? 'إثبات تسليم الطلب الرسمي • وثيقة PDF معتمدة'
                    : 'إثبات تسليم الطلب الرسمي • فاتورة التسليم المعتمدة'}
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40">
                  <CheckCircle2 className="w-3 h-3 text-[#C5A059]" />
                  <span>مُعتمَد ومسلَّم</span>
                </span>
                {isPdf && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-[#1A3668] text-white border border-[#C5A059]/40">
                    <FileText className="w-3 h-3 text-[#C5A059]" />
                    <span>ملف PDF</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#1A3668]/80 dark:text-slate-300 mt-0.5">
                تم تسليم هذا الطلب وتأكيد الاستلام بموجب فاتورة تسليم الطلب الرسمية المرفوعة أدناه.
              </p>
            </div>
          </div>

          {/* Admin Fast Upload / Replace button */}
          {isAdmin && onOpenUploadModal && (
            <button
              type="button"
              onClick={onOpenUploadModal}
              className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#0B132B] hover:bg-slate-100 dark:hover:bg-slate-800 text-[#1A3668] dark:text-white text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>{proofFile ? 'تعديل / استبدال الفاتورة (PDF أو صورة)' : 'رفع فاتورة التسليم الآن'}</span>
            </button>
          )}
        </div>

        {/* Content Body: Proof File Preview + Metadata */}
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          
          {/* Proof File Box (Interactive PDF Card or Image Preview) */}
          <div className="lg:col-span-6 flex flex-col items-center w-full">
            {proofFile ? (
              isPdf ? (
                /* Interactive PDF File Card */
                <div
                  id="proof-pdf-interactive-wrapper"
                  onClick={() => setIsPdfPreviewOpen(true)}
                  className="group relative w-full max-w-md h-64 sm:h-72 rounded-2xl overflow-hidden bg-[#1A3668] border-2 border-[#C5A059]/50 shadow-xl cursor-pointer transition-all hover:scale-[1.01] hover:border-[#C5A059] p-5 flex flex-col justify-between text-white"
                  title="انقر لفتح واستعراض ملف الـ PDF بالحجم الكامل"
                >
                  {/* Decorative Background Pattern */}
                  <div className="absolute -top-12 -left-12 w-40 h-40 bg-[#C5A059]/10 rounded-full blur-2xl pointer-events-none" />

                  {/* Top Bar inside card */}
                  <div className="flex items-center justify-between z-10">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-xl bg-[#C5A059] text-[#1A3668] text-[10px] font-black shadow-md flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5" />
                        <span>وثيقة PDF معتمدة</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-white/10 text-white text-[10px] font-bold border border-white/20">
                        سند رسمي
                      </span>
                    </div>

                    <span className="font-mono text-xs text-[#C5A059] font-bold" dir="ltr">
                      {shipment.trackingNumber}
                    </span>
                  </div>

                  {/* Center PDF Visual Showcase */}
                  <div className="flex flex-col items-center justify-center my-auto text-center z-10 py-2">
                    <div className="w-16 h-16 rounded-3xl bg-white/10 text-[#C5A059] border border-[#C5A059]/40 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform mb-3">
                      <FileCheck2 className="w-9 h-9" />
                    </div>
                    <div className="font-bold text-sm text-white max-w-xs truncate" title={fileName}>
                      {fileName}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-1 flex items-center gap-2">
                      <span>فاتورة تسليم الطلب الرسمية</span>
                      {formattedFileSize && <span>• {formattedFileSize}</span>}
                    </div>
                  </div>

                  {/* Hover & Action Ribbon */}
                  <div className="pt-3 border-t border-white/15 flex items-center justify-between z-10 text-xs">
                    <div className="flex items-center gap-1.5 text-[#C5A059] font-bold text-[11px]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>جاهز للقراءة والطباعة</span>
                    </div>

                    <div className="px-3 py-1.5 rounded-xl bg-[#C5A059] text-[#1A3668] text-[11px] font-black flex items-center gap-1.5 transition-colors shadow-sm">
                      <Eye className="w-3.5 h-3.5" />
                      <span>فتح وقراءة الملف</span>
                    </div>
                  </div>
                </div>
              ) : (
                /* Interactive Image Box */
                <div
                  id="proof-image-interactive-wrapper"
                  onClick={() => setIsImagePreviewOpen(true)}
                  className="group relative w-full max-w-md h-64 sm:h-72 rounded-2xl overflow-hidden bg-slate-900 border-2 border-[#C5A059]/40 shadow-lg cursor-pointer transition-all hover:scale-[1.01] hover:border-[#C5A059]"
                  title="انقر لتكبير صورة فاتورة التسليم واستعراضها بالكامل"
                >
                  <img
                    src={proofFile}
                    alt="صورة فاتورة تسليم الطلب"
                    className="w-full h-full object-contain bg-slate-950/60 group-hover:opacity-95 transition-opacity"
                  />

                  {/* Top Badge: Verified Stamp */}
                  <div className="absolute top-3 right-3 pointer-events-none">
                    <span className="px-2.5 py-1 rounded-xl bg-[#1A3668] text-[#C5A059] border border-[#C5A059]/40 text-[10px] font-black shadow-md flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>فاتورة تسليم معتمدة</span>
                    </span>
                  </div>

                  {/* Hover Overlay Prompt */}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white text-xs font-bold backdrop-blur-xs">
                    <div className="px-4 py-2 rounded-2xl bg-[#1A3668]/90 border border-[#C5A059]/40 flex items-center gap-2 shadow-lg">
                      <ZoomIn className="w-4 h-4 text-[#C5A059]" />
                      <span>انقر للمعاينة والتكبير بالحجم الكامل</span>
                    </div>
                  </div>

                  {/* Bottom Bar inside image */}
                  <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-[#1A3668]/90 via-[#1A3668]/50 to-transparent p-2.5 flex items-center justify-between text-white text-[10px]">
                    <span className="font-mono text-slate-200" dir="ltr">
                      {shipment.trackingNumber}
                    </span>
                    <span className="text-[#C5A059] flex items-center gap-1 font-bold">
                      <ZoomIn className="w-3 h-3" />
                      <span>تكبير الصورة</span>
                    </span>
                  </div>
                </div>
              )
            ) : (
              <div className="w-full h-52 rounded-2xl border-2 border-dashed border-slate-300 bg-white flex flex-col items-center justify-center gap-2 p-4 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#F3F4F6] flex items-center justify-center text-[#1A3668]">
                  <FileText className="w-6 h-6 text-[#C5A059]" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[#1A3668]">
                    لم يتم رفع ملف فاتورة التسليم (PDF أو صورة) بعد
                  </div>
                  <p className="text-[11px] text-[#1A3668]/70 mt-1 max-w-sm">
                    تم تأكيد تسليم الطلب إلكترونياً. سيتم توثيق الفاتورة الرسمية عند قيام المندوب أو الإدارة برفعها.
                  </p>
                </div>
                {isAdmin && onOpenUploadModal && (
                  <button
                    type="button"
                    onClick={onOpenUploadModal}
                    className="mt-1 px-4 py-2 rounded-xl bg-[#1A3668] hover:bg-[#254d94] text-white text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <FileText className="w-4 h-4 text-[#C5A059]" />
                    <span>رفع ملف PDF أو صورة الفاتورة الآن</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Details & Action Controls */}
          <div className="lg:col-span-6 space-y-4">
            
            {/* Metadata Badges Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              
              <div className="p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <User className="w-3 h-3 text-[#C5A059]" />
                  <span>اسم المستلم الفعلي:</span>
                </div>
                <div className="font-bold text-[#1A3668] dark:text-white mt-1">
                  {recipientName}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-[#C5A059]" />
                  <span>تاريخ وتوقيت التسليم:</span>
                </div>
                <div className="font-bold text-[#1A3668] dark:text-white mt-1 text-[11px]">
                  {deliveryDate ? (
                    new Date(deliveryDate).toLocaleString('ar-YE', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  ) : (
                    'تم التوصيل'
                  )}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Package className="w-3 h-3 text-[#C5A059]" />
                  <span>رقم الشحنة:</span>
                </div>
                <div className="font-mono font-bold text-[#1A3668] dark:text-[#E6C275] mt-1" dir="ltr">
                  {shipment.trackingNumber}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700">
                <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-[#C5A059]" />
                  <span>نوع الوثيقة المرفوعة:</span>
                </div>
                <div className="font-bold text-[#1A3668] dark:text-white mt-1 flex items-center gap-1">
                  {isPdf ? (
                    <span>📄 ملف PDF رسمي محفوظ ومؤرشف</span>
                  ) : (
                    <span>📸 صورة سند رسمي معتمد</span>
                  )}
                </div>
              </div>

            </div>

            {/* Delivery Notes (if any) */}
            {notes && (
              <div className="p-3 rounded-2xl bg-[#1A3668]/10 dark:bg-[#0B132B] border border-[#C5A059]/40 text-xs">
                <span className="font-bold text-[#1A3668] dark:text-[#C5A059]">ملاحظات التوثيق: </span>
                <span className="text-[#1A3668]/80 dark:text-slate-200">{notes}</span>
              </div>
            )}

            {/* Action Buttons Toolbar */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {proofFile && (
                <>
                  <button
                    id="btn-view-proof-fullscreen"
                    type="button"
                    onClick={handleOpenPrimaryPreview}
                    className="flex-1 min-w-[140px] px-4 py-2.5 rounded-2xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 border border-[#C5A059]"
                  >
                    {isPdf ? (
                      <>
                        <Eye className="w-4 h-4 text-[#C5A059]" />
                        <span>عرض وقراءة ملف PDF</span>
                      </>
                    ) : (
                      <>
                        <ZoomIn className="w-4 h-4 text-[#C5A059]" />
                        <span>تكبير ومعاينة الصورة</span>
                      </>
                    )}
                  </button>

                  <button
                    id="btn-download-proof-image"
                    type="button"
                    onClick={handleDownload}
                    className="px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#0B132B] hover:bg-slate-100 dark:hover:bg-slate-800 text-[#1A3668] dark:text-white text-xs font-bold border border-slate-300 dark:border-slate-700 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    title={isPdf ? 'تحميل ملف PDF' : 'تحميل صورة الفاتورة'}
                  >
                    <Download className="w-4 h-4 text-[#C5A059]" />
                    <span className="hidden sm:inline">{isPdf ? 'تحميل PDF' : 'تحميل'}</span>
                  </button>

                  <button
                    id="btn-print-proof-image"
                    type="button"
                    onClick={handlePrint}
                    className="px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#0B132B] hover:bg-slate-100 dark:hover:bg-slate-800 text-[#1A3668] dark:text-white text-xs font-bold border border-slate-300 dark:border-slate-700 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    title="طباعة إثبات التسليم"
                  >
                    <Printer className="w-4 h-4 text-[#C5A059]" />
                    <span className="hidden sm:inline">طباعة</span>
                  </button>
                </>
              )}

              {onOpenInvoiceModal && (
                <button
                  id="btn-open-full-digital-invoice"
                  type="button"
                  onClick={onOpenInvoiceModal}
                  className="px-4 py-2.5 rounded-2xl bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] text-xs font-black shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <FileText className="w-4 h-4 text-[#1A3668]" />
                  <span>استعراض الفاتورة الرقمية</span>
                </button>
              )}
            </div>

          </div>

        </div>

      </motion.div>

      {/* Lightbox Modal for Image Zoom/Pan/Rotate */}
      {!isPdf && (
        <ImagePreviewModal
          isOpen={isImagePreviewOpen}
          onClose={() => setIsImagePreviewOpen(false)}
          imageUrl={proofFile}
          title="فاتورة وإثبات تسليم الطلب الرسمي"
          trackingNumber={shipment.trackingNumber}
          customerName={effectiveCustomerName}
          deliveryDate={deliveryDate}
          recipientName={recipientName}
          notes={notes}
        />
      )}

      {/* PDF Document Preview Modal */}
      {isPdf && (
        <PdfPreviewModal
          isOpen={isPdfPreviewOpen}
          onClose={() => setIsPdfPreviewOpen(false)}
          pdfUrl={proofFile}
          fileName={fileName}
          fileSize={fileSize}
          title="فاتورة تسليم الطلب الرسمية (ملف PDF)"
          trackingNumber={shipment.trackingNumber}
          customerName={effectiveCustomerName}
          deliveryDate={deliveryDate}
          recipientName={recipientName}
          notes={notes}
        />
      )}
    </>
  );
};
