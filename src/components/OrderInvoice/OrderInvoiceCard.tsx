import React, { useState } from 'react';
import {
  FileText,
  Download,
  Eye,
  ZoomIn,
  Upload,
  Calendar,
  DollarSign,
  Receipt,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { Shipment, ShipmentCustomer } from '../../types';
import { formatArabicDate } from '../../utils/formatters';
import { PdfPreviewModal } from '../PdfPreviewModal';
import { ImagePreviewModal } from '../ImagePreviewModal';

interface OrderInvoiceCardProps {
  shipment: Shipment;
  matchedCustomer?: ShipmentCustomer | null;
  onOpenUploadModal?: () => void;
  isAdmin?: boolean;
}

export const OrderInvoiceCard: React.FC<OrderInvoiceCardProps> = ({
  shipment,
  matchedCustomer,
  onOpenUploadModal,
  isAdmin = false,
}) => {
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);

  // إذا كان العميل يملك فاتورة شراء خاصة به نستخدمها، وإلا نستخدم فاتورة الشحنة العامة
  const hasCustomerInvoice = Boolean(matchedCustomer?.orderInvoicePdf || matchedCustomer?.orderInvoiceUrl);
  const orderFile = hasCustomerInvoice
    ? (matchedCustomer?.orderInvoicePdf || matchedCustomer?.orderInvoiceUrl || null)
    : (shipment.orderInvoicePdf || shipment.orderInvoiceUrl || null);

  const isPdf = hasCustomerInvoice
    ? (matchedCustomer?.orderInvoiceFileType === 'pdf' ||
       Boolean(matchedCustomer?.orderInvoicePdf) ||
       Boolean(orderFile && orderFile.startsWith('data:application/pdf')) ||
       Boolean(matchedCustomer?.orderInvoiceFileName && matchedCustomer.orderInvoiceFileName.toLowerCase().endsWith('.pdf')))
    : (shipment.orderInvoiceFileType === 'pdf' ||
       Boolean(shipment.orderInvoicePdf) ||
       Boolean(orderFile && orderFile.startsWith('data:application/pdf')) ||
       Boolean(shipment.orderInvoiceFileName && shipment.orderInvoiceFileName.toLowerCase().endsWith('.pdf')));

  const orderNumber =
    matchedCustomer?.customerOrderNumber ||
    shipment.customerOrderNumber ||
    shipment.orderNumber ||
    shipment.orderId ||
    shipment.trackingNumber;
  const rawFileName = hasCustomerInvoice ? matchedCustomer?.orderInvoiceFileName : shipment.orderInvoiceFileName;
  const targetCustomerName = matchedCustomer?.name || shipment.customerName;
  const fileName =
    rawFileName ||
    (isPdf
      ? `فاتورة-شراء-${targetCustomerName}-${orderNumber}.pdf`
      : `فاتورة-شراء-${targetCustomerName}-${orderNumber}.png`);

  const fileSize = hasCustomerInvoice ? matchedCustomer?.orderInvoiceFileSize : shipment.orderInvoiceFileSize;
  const formattedFileSize = fileSize
    ? fileSize > 1024 * 1024
      ? `${(fileSize / (1024 * 1024)).toFixed(2)} ميجابايت`
      : `${Math.round(fileSize / 1024)} كيلوبايت`
    : null;

  const notes = hasCustomerInvoice ? matchedCustomer?.orderInvoiceNotes : shipment.orderInvoiceNotes;
  const uploadedAt = hasCustomerInvoice ? matchedCustomer?.orderInvoiceUploadedAt : shipment.orderInvoiceUploadedAt;
  const effectiveTotalAmount = matchedCustomer
    ? matchedCustomer.totalAmount ?? matchedCustomer.originalOrderPrice ?? shipment.totalAmount
    : shipment.totalAmount;
  const effectiveOrderDate = matchedCustomer?.orderDate || (shipment.createdAt ? formatArabicDate(shipment.createdAt) : 'غير محدد');

  // شرط صريح: لا تظهر خانة وبطاقة فاتورة الطلب نهائياً إذا لم يتم إرفاق أو إضافة الفاتورة
  if (!orderFile) {
    return null;
  }

  return (
    <div
      id="order-invoice-card"
      className="w-full bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200/80 dark:border-[#C5A059]/30 transition-colors"
    >
      {/* Top Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-300/70 dark:border-[#C5A059]/20">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] flex items-center justify-center font-black">
            <Receipt className="w-5 h-5 text-[#C5A059]" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-black text-[#1A3668] dark:text-white">
                فاتورة الطلب الأصلية (Order Invoice)
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40">
                فاتورة الشراء المعتمدة
              </span>
              {!isAdmin && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-slate-300 border border-[#1A3668]/20 dark:border-white/15">
                  صادرة من الإدارة (للعرض والتحميل فقط)
                </span>
              )}
            </div>
            <p className="text-xs text-[#1A3668]/70 dark:text-slate-400 mt-0.5">
              وثيقة الشراء وبيانات المنتجات المحجوزة لدى المتجر والمرفقة رسمياً من إدارة النظام
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          {isAdmin && onOpenUploadModal && (
            <button
              type="button"
              onClick={onOpenUploadModal}
              className="px-3.5 py-1.5 rounded-xl bg-[#1A3668] text-white border border-[#C5A059]/40 hover:bg-[#132649] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Upload className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>{orderFile ? 'تعديل فاتورة الطلب' : 'رفع فاتورة الطلب'}</span>
            </button>
          )}

          {orderFile && (
            <a
              href={orderFile}
              download={fileName}
              className="px-3 py-1.5 rounded-xl bg-[#1A3668] text-white border border-[#C5A059]/40 hover:bg-[#132649] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="تحميل فاتورة الطلب"
            >
              <Download className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>تحميل</span>
            </a>
          )}
        </div>
      </div>

      {/* Meta Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <div className="p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700">
          <span className="text-[10px] text-[#1A3668]/70 dark:text-slate-400 block mb-0.5">رقم الطلب / الفاتورة</span>
          <span className="text-xs font-black text-[#1A3668] dark:text-[#E6C275] font-mono">
            {orderNumber}
          </span>
        </div>

        <div className="p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700">
          <span className="text-[10px] text-[#1A3668]/70 dark:text-slate-400 block mb-0.5">تاريخ تسجيل الطلب</span>
          <span className="text-xs font-bold text-[#1A3668] dark:text-slate-200">
            {effectiveOrderDate}
          </span>
        </div>

        <div className="p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700">
          <span className="text-[10px] text-[#1A3668]/70 dark:text-slate-400 block mb-0.5">إجمالي قيمة الفاتورة</span>
          <span className="text-xs font-black text-[#1A3668] dark:text-[#E6C275]">
            {effectiveTotalAmount ? `${effectiveTotalAmount.toLocaleString()} ر.س` : 'مسجلة في الوثيقة'}
          </span>
        </div>

        <div className="p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700">
          <span className="text-[10px] text-[#1A3668]/70 dark:text-slate-400 block mb-0.5">حالة ملف الفاتورة</span>
          <span className="text-xs font-bold flex items-center gap-1 text-[#1A3668] dark:text-slate-200">
            {orderFile ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>مرفقة ({isPdf ? 'PDF' : 'صورة'})</span>
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>بانتظار الإرفاق من الإدارة</span>
              </>
            )}
          </span>
        </div>
      </div>

      {/* Invoice Document Body */}
      {orderFile ? (
        <div className="space-y-3">
          {isPdf ? (
            /* PDF Document Card */
            <div
              onClick={() => setIsPdfModalOpen(true)}
              className="group relative w-full p-4 sm:p-5 rounded-2xl bg-[#1A3668] border border-[#C5A059]/40 hover:border-[#C5A059] transition-all cursor-pointer shadow-md text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#C5A059]/20 text-[#C5A059] border border-[#C5A059]/30 flex items-center justify-center shrink-0">
                  <FileText className="w-7 h-7" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white group-hover:text-[#C5A059] transition-colors">
                      {fileName}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#C5A059] text-[#1A3668] text-[10px] font-black">
                      PDF
                    </span>
                  </div>
                  <div className="text-[11px] text-white/70 mt-1 flex items-center gap-3 flex-wrap">
                    <span>فاتورة شراء إلكترونية معتمدة</span>
                    {formattedFileSize && <span>• الحجم: {formattedFileSize}</span>}
                    {uploadedAt && (
                      <span>• الرفع: {formatArabicDate(uploadedAt)}</span>
                    )}
                  </div>
                  {notes && (
                    <div className="text-[11px] text-[#C5A059] mt-1 bg-white/10 px-2 py-0.5 rounded-md max-w-lg">
                      {notes}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsPdfModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] text-xs font-black flex items-center gap-1.5 transition-all shadow-xs"
                >
                  <Eye className="w-4 h-4 text-[#1A3668]" />
                  <span>معاينة وقراءة الـ PDF</span>
                </button>
              </div>
            </div>
          ) : (
            /* Image Document Card */
            <div
              onClick={() => setIsImageModalOpen(true)}
              className="group relative w-full h-64 sm:h-72 rounded-2xl overflow-hidden bg-[#1A3668]/5 border border-slate-300 flex items-center justify-center cursor-pointer shadow-sm"
            >
              <img
                src={orderFile}
                alt="فاتورة الطلب الأصلية"
                className="max-h-full max-w-full object-contain group-hover:scale-[1.01] transition-transform duration-200"
              />
              <div className="absolute inset-0 bg-[#1A3668]/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold">
                <div className="px-4 py-2 rounded-xl bg-[#1A3668]/90 border border-[#C5A059]/50 backdrop-blur-xs flex items-center gap-2 text-white">
                  <ZoomIn className="w-4 h-4 text-[#C5A059]" />
                  <span>انقر لمعاينة وتكبير فاتورة الطلب</span>
                </div>
              </div>
              <div className="absolute bottom-3 right-3 px-3 py-1 rounded-lg bg-[#1A3668] text-[#C5A059] border border-[#C5A059]/30 text-[11px] font-black">
                ✓ فاتورة الشراء الأصلية
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Empty State (Admin Only since non-admin returns null when empty) */
        <div className="p-6 rounded-2xl bg-[#F3F4F6] border border-dashed border-slate-300 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#1A3668]/10 text-[#1A3668] flex items-center justify-center mb-2">
            <FileText className="w-6 h-6 text-[#C5A059]" />
          </div>
          <h4 className="text-xs font-bold text-[#1A3668] mb-1">
            لم يتم إرفاق ملف فاتورة الطلب الأصلية بعد
          </h4>
          <p className="text-[11px] text-[#1A3668]/70 max-w-md">
            يمكن لإدارة النظام رفع ملف فاتورة الطلب (PDF أو صورة) ليتمكن العميل من مطابقة مشترياته وأسعار المنتجات في أي وقت.
          </p>
          {isAdmin && onOpenUploadModal && (
            <button
              type="button"
              onClick={onOpenUploadModal}
              className="mt-3 px-4 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer border border-[#C5A059]/40"
            >
              <Upload className="w-4 h-4 text-[#C5A059]" />
              <span>رفع فاتورة الطلب الآن (PDF أو صورة)</span>
            </button>
          )}
        </div>
      )}

      {/* Lightbox Modals */}
      {isPdf && (
        <PdfPreviewModal
          isOpen={isPdfModalOpen}
          onClose={() => setIsPdfModalOpen(false)}
          pdfUrl={orderFile || ''}
          fileName={fileName}
          fileSize={fileSize}
          title={`فاتورة الشراء #${orderNumber}`}
          trackingNumber={shipment.trackingNumber}
          customerName={targetCustomerName}
          deliveryDate={shipment.createdAt}
          recipientName={targetCustomerName}
          notes={notes || 'فاتورة شراء المنتجات وقيمة الطلب المعتمدة لدى Darp'}
        />
      )}

      {!isPdf && orderFile && (
        <ImagePreviewModal
          isOpen={isImageModalOpen}
          onClose={() => setIsImageModalOpen(false)}
          imageUrl={orderFile}
          title={`فاتورة الشراء #${orderNumber}`}
          trackingNumber={shipment.trackingNumber}
          customerName={targetCustomerName}
          deliveryDate={shipment.createdAt}
          recipientName={targetCustomerName}
          notes={notes || 'فاتورة شراء المنتجات وقيمة الطلب المعتمدة لدى Darp'}
        />
      )}
    </div>
  );
};
