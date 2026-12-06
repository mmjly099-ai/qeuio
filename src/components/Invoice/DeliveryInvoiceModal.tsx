import React, { useRef, useState } from 'react';
import {
  FileText,
  X,
  Printer,
  Share2,
  CheckCircle2,
  Clock,
  AlertCircle,
  Phone,
  MapPin,
  Package,
  User,
  CreditCard,
  Building2,
  Calendar,
  Sparkles,
  ShieldCheck,
  QrCode,
  Copy,
  Check,
  ExternalLink,
  DollarSign,
  Wallet,
  Camera,
  ZoomIn,
  Download,
  Eye,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { DeliveryInvoice } from '../../types';
import { formatArabicDate } from '../../utils/formatters';
import { ImagePreviewModal } from '../ImagePreviewModal';
import { PdfPreviewModal } from '../PdfPreviewModal';
import { copyToClipboard } from '../../utils/siteUrl';

interface DeliveryInvoiceModalProps {
  invoice: DeliveryInvoice | null;
  isOpen: boolean;
  onClose: () => void;
  storeName?: string;
  logoUrl?: string;
}

export const DeliveryInvoiceModal: React.FC<DeliveryInvoiceModalProps> = ({
  invoice,
  isOpen,
  onClose,
  storeName = 'Darp',
  logoUrl,
}) => {
  const [copied, setCopied] = useState(false);
  const [isPreviewImageOpen, setIsPreviewImageOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);

  if (!isOpen || !invoice) return null;

  const proofFile = invoice.proofPdf || invoice.proofUrl || (invoice as any).proofPhoto || null;
  const isPdf =
    invoice.proofFileType === 'pdf' ||
    Boolean(invoice.proofPdf) ||
    Boolean(proofFile && proofFile.startsWith('data:application/pdf')) ||
    Boolean(invoice.proofFileName && invoice.proofFileName.toLowerCase().endsWith('.pdf'));

  const fileName = invoice.proofFileName || (isPdf ? `فاتورة-تسليم-${invoice.trackingNumber}.pdf` : `صورة-فاتورة-${invoice.trackingNumber}.png`);
  const fileSize = invoice.proofFileSize;
  const formattedFileSize = fileSize
    ? fileSize > 1024 * 1024
      ? `${(fileSize / (1024 * 1024)).toFixed(2)} ميجابايت`
      : `${Math.round(fileSize / 1024)} كيلوبايت`
    : null;

  const handleCopy = (text: string) => {
    copyToClipboard(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleWhatsAppShare = () => {
    const text = `🧾 *فاتورة تسليم طلب - ${storeName}*\n\n` +
      `🔢 *رقم الفاتورة:* ${invoice.invoiceNumber}\n` +
      `📦 *رقم الشحنة:* ${invoice.trackingNumber}\n` +
      `👤 *العميل:* ${invoice.customerName}\n` +
      `💰 *إجمالي المبلغ:* ${invoice.totalAmount.toLocaleString()} ريال\n` +
      `💵 *المبلغ المدفوع:* ${invoice.paidAmount.toLocaleString()} ريال\n` +
      `⏳ *المتبقي:* ${invoice.remainingAmount.toLocaleString()} ريال\n` +
      `💳 *طريقة الدفع:* ${getPaymentMethodLabel(invoice.paymentMethod)}\n` +
      `🚚 *المندوب:* ${invoice.agentName} (${invoice.agentPhone})\n` +
      `📅 *تاريخ التسليم:* ${formatArabicDate(invoice.deliveryDate)}\n\n` +
      `شكراً لاختياركم ${storeName}! ✨`;

    const url = `https://api.whatsapp.com/send?phone=${invoice.recipientPhone || invoice.customerPhone}&text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  function getPaymentMethodLabel(method: string) {
    switch (method) {
      case 'cash':
        return 'نقداً عند الاستلام (Cash)';
      case 'wallet':
        return 'محفظة إلكترونية (جوالي / كاش)';
      case 'bank_transfer':
        return 'تحويل بنكي / إيداع';
      case 'pos':
        return 'بطاقة شبكة / صراف آلي';
      default:
        return method;
    }
  }

  function getPaymentStatusBadge(status: string) {
    switch (status) {
      case 'paid':
        return (
          <span className="px-3 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>مدفوعة بالكامل</span>
          </span>
        );
      case 'partial':
        return (
          <span className="px-3 py-1 rounded-full text-xs font-black bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            <span>مدفوعة جزئياً</span>
          </span>
        );
      case 'unpaid':
      default:
        return (
          <span className="px-3 py-1 rounded-full text-xs font-black bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800 flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>غير مدفوعة</span>
          </span>
        );
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm overflow-y-auto print:p-0 print:bg-white print:static">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-2xl bg-white dark:bg-[#132240] rounded-3xl shadow-2xl border border-slate-200 dark:border-[#C5A059]/30 overflow-hidden my-auto print:border-none print:shadow-none print:w-full print:max-w-none"
      >
        {/* Top Control Bar (Hidden when printing) */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-50 dark:bg-[#0B132B] border-b border-slate-200 dark:border-slate-800 print:hidden">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[#1A3668]/10 dark:bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] flex items-center justify-center font-bold">
              <FileText className="w-4 h-4 text-[#C5A059]" />
            </div>
            <div>
              <h3 className="text-sm font-black text-[#1A3668] dark:text-white">فاتورة تسليم الطلب</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono" dir="ltr">{invoice.invoiceNumber}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#132240] hover:bg-slate-100 dark:hover:bg-[#1e345e] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#C5A059]/30 text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-xs active:scale-95"
              title="طباعة الفاتورة"
            >
              <Printer className="w-3.5 h-3.5 text-[#1A3668] dark:text-[#C5A059]" />
              <span className="hidden sm:inline">طباعة</span>
            </button>

            <button
              onClick={handleWhatsAppShare}
              className="px-3 py-1.5 rounded-xl bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] text-xs font-black transition-all flex items-center gap-1 cursor-pointer shadow-xs active:scale-95"
              title="مشاركة الفاتورة عبر واتساب"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">مشاركة واتساب</span>
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* PRINTABLE INVOICE CONTENT */}
        <div ref={printRef} className="p-6 sm:p-8 space-y-6 text-slate-800 dark:text-slate-100 bg-white dark:bg-[#132240] print:text-black print:bg-white print:p-8">
          
          {/* 1. Header & Brand */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b-2 border-slate-100 dark:border-slate-800 print:border-slate-300">
            <div className="flex items-center gap-3.5">
              <img
                src={logoUrl || '/logo.png'}
                alt={storeName}
                className="w-14 h-14 object-cover rounded-2xl border border-[#C5A059] shadow-xs"
                onError={(e) => {
                  if ((e.currentTarget as HTMLImageElement).src !== window.location.origin + '/logo.png') {
                    (e.currentTarget as HTMLImageElement).src = '/logo.png';
                  }
                }}
              />
              <div>
                <h2 className="text-xl font-black text-[#1A3668] dark:text-white print:text-black tracking-wide">
                  {storeName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 print:text-slate-600 mt-0.5">
                  الخدمات اللوجستية وتتبع الشحنات والتسليم
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#C5A059]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>سند تسليم إلكتروني معتمد</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="text-right sm:text-left w-full sm:w-auto">
              <div className="inline-block bg-slate-50 dark:bg-[#0B132B] print:bg-slate-100 p-3 rounded-2xl border border-slate-200/80 dark:border-[#C5A059]/30">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold mb-1">رقم الفاتورة المرجعي:</div>
                <div className="font-mono text-base font-black text-[#1A3668] dark:text-[#E6C275] print:text-black tracking-wider flex items-center gap-2 justify-end" dir="ltr">
                  <span>{invoice.invoiceNumber}</span>
                  <button
                    onClick={() => handleCopy(invoice.invoiceNumber)}
                    className="p-1 text-slate-400 hover:text-slate-600 print:hidden cursor-pointer"
                    title="نسخ رقم الفاتورة"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 flex items-center gap-1 justify-end">
                  <Calendar className="w-3 h-3" />
                  <span>{formatArabicDate(invoice.deliveryDate)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Status & Barcode Ribbon */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#1A3668]/5 dark:bg-[#0B132B] border border-[#1A3668]/10 dark:border-[#C5A059]/30">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">حالة السند:</span>
              <span className="px-3 py-1 rounded-full text-xs font-black bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>تم التسليم للعميل</span>
              </span>
              {getPaymentStatusBadge(invoice.paymentStatus)}
            </div>

            <div className="flex items-center gap-2 text-xs font-mono font-bold text-slate-600 dark:text-slate-300" dir="ltr">
              <span className="text-[11px] text-slate-400 font-sans">بوليصة الشحن:</span>
              <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 text-[#1A3668] dark:text-[#E6C275] font-black">
                {invoice.trackingNumber}
              </span>
            </div>
          </div>

          {/* 2. Customer & Recipient Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* Customer Box */}
            <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex items-center gap-2 text-xs font-black text-[#1A3668] dark:text-[#E6C275] pb-2 border-b border-slate-200 dark:border-slate-700">
                <User className="w-4 h-4 text-[#C5A059]" />
                <span>بيانات العميل صاحب الطلب</span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">الاسم:</span>
                  <span className="font-bold text-slate-800 dark:text-white">{invoice.customerName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">رقم الهاتف:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-white" dir="ltr">{invoice.customerPhone}</span>
                </div>
                {invoice.customerAddress && (
                  <div className="flex items-start justify-between gap-2 pt-1">
                    <span className="text-slate-500 dark:text-slate-400 shrink-0">العنوان:</span>
                    <span className="text-right font-medium text-slate-700 dark:text-slate-300">{invoice.customerAddress}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Recipient Box */}
            <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex items-center gap-2 text-xs font-black text-[#1A3668] dark:text-[#E6C275] pb-2 border-b border-slate-200 dark:border-slate-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>بيانات المستلم الفعلي ومكان التسليم</span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">مستلم الشحنة:</span>
                  <span className="font-bold text-slate-800 dark:text-white">
                    {invoice.recipientName || invoice.customerName}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">هاتف المستلم:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-white" dir="ltr">
                    {invoice.recipientPhone || invoice.customerPhone}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2 pt-1">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">موقع التسليم:</span>
                  <span className="text-right font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#C5A059] shrink-0 inline" />
                    <span>{invoice.deliveryLocation || invoice.customerAddress || 'صنعاء، اليمن'}</span>
                  </span>
                </div>
              </div>
            </div>

          </div>

          {/* 3. Shipment Details */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-black text-[#1A3668] dark:text-[#E6C275] pb-2 border-b border-slate-200 dark:border-slate-700 mb-3">
              <Package className="w-4 h-4 text-[#C5A059]" />
              <span>تفاصيل الطرد والشحنة</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700">
                <div className="text-[10px] text-slate-400 dark:text-slate-500">رقم البوليصة</div>
                <div className="font-mono font-bold text-[#1A3668] dark:text-[#E6C275] mt-1" dir="ltr">
                  {invoice.trackingNumber}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700">
                <div className="text-[10px] text-slate-400 dark:text-slate-500">رقم الطلب</div>
                <div className="font-mono font-bold text-slate-800 dark:text-white mt-1" dir="ltr">
                  {invoice.orderId || 'TS-ORD-2026'}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700">
                <div className="text-[10px] text-slate-400 dark:text-slate-500">عدد القطع</div>
                <div className="font-bold text-slate-800 dark:text-white mt-1">
                  {invoice.packagesCount || 1} طرد
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700">
                <div className="text-[10px] text-slate-400 dark:text-slate-500">طريقة التسليم</div>
                <div className="font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                  توصيل يدوي مباشر
                </div>
              </div>
            </div>
          </div>

          {/* 4. Financial Accounting Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            <div className="bg-[#1A3668] text-white px-4 py-2.5 flex items-center justify-between text-xs font-black">
              <div className="flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#C5A059]" />
                <span>البيانات المالية وطريقة السداد</span>
              </div>
              <span className="text-[11px] text-[#C5A059]">العملة: ريال يمني (YER)</span>
            </div>

            <div className="p-4 space-y-2.5 bg-white dark:bg-[#132240] text-xs">
              <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-600 dark:text-slate-400 font-medium">إجمالي قيمة الطلب:</span>
                <span className="font-black text-sm text-[#1A3668] dark:text-white">
                  {invoice.totalAmount.toLocaleString()} ريال
                </span>
              </div>

              {invoice.deliveryFee !== undefined && invoice.deliveryFee > 0 && (
                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">رسوم التوصيل الميداني:</span>
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    {invoice.deliveryFee.toLocaleString()} ريال
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>المبلغ المسدد / المدفوع:</span>
                </span>
                <span className="font-black text-sm text-emerald-600 dark:text-emerald-400">
                  {invoice.paidAmount.toLocaleString()} ريال
                </span>
              </div>

              <div className="flex items-center justify-between py-2 bg-slate-50 dark:bg-slate-800/60 px-3 rounded-xl">
                <span className="font-bold text-slate-800 dark:text-white">المبلغ المتبقي على العميل:</span>
                <span className={`font-black text-base ${invoice.remainingAmount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {invoice.remainingAmount > 0 ? `${invoice.remainingAmount.toLocaleString()} ريال` : '0 (خالٍ من الذمة)'}
                </span>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Wallet className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>طريقة السداد:</span>
                  <span className="font-bold text-[#1A3668] dark:text-[#E6C275]">
                    {getPaymentMethodLabel(invoice.paymentMethod)}
                  </span>
                </div>

                {invoice.paymentReference && (
                  <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span>رقم المرجع / الإيداع:</span>
                    <span className="font-mono font-bold" dir="ltr">{invoice.paymentReference}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4.5. Official Uploaded Delivery Invoice File (Proof of Delivery: PDF or Photo) */}
          {proofFile && (
            <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-700/60 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className={`w-8 h-8 rounded-xl ${isPdf ? 'bg-rose-600' : 'bg-emerald-600'} text-white flex items-center justify-center font-black shadow-xs`}>
                    {isPdf ? <FileText className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-emerald-900 dark:text-emerald-300 block">
                        {isPdf ? 'ملف PDF المعتمد لفاتورة تسليم الطلب' : 'صورة فاتورة تسليم الطلب المعتمدة'}
                      </span>
                      {isPdf && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border border-rose-300">
                          PDF
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-emerald-700 dark:text-emerald-400">
                      تم توثيق استلام الطرد وإرفاق فاتورة التسليم الرسمية
                      {formattedFileSize && ` • الحجم: ${formattedFileSize}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 print:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      if (isPdf) {
                        setIsPdfModalOpen(true);
                      } else {
                        setIsPreviewImageOpen(true);
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {isPdf ? <Eye className="w-3.5 h-3.5 text-[#C5A059]" /> : <ZoomIn className="w-3.5 h-3.5 text-[#C5A059]" />}
                    <span>{isPdf ? 'معاينة الـ PDF' : 'تكبير الصورة'}</span>
                  </button>
                  <a
                    href={proofFile}
                    download={fileName}
                    className="p-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 cursor-pointer"
                    title={isPdf ? 'تحميل ملف PDF' : 'تحميل صورة الفاتورة'}
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600" />
                  </a>
                </div>
              </div>

              {/* PDF or Photo Preview Card */}
              {isPdf ? (
                <div
                  onClick={() => setIsPdfModalOpen(true)}
                  className="group relative w-full p-4 rounded-xl bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 border border-rose-500/40 flex items-center justify-between cursor-pointer shadow-sm hover:border-rose-400 transition-all text-white"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-rose-600/20 text-rose-400 border border-rose-500/40 flex items-center justify-center shrink-0">
                      <FileText className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white truncate max-w-xs">{fileName}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                        <span className="text-emerald-400">سند تسليم رسمي معتمد</span>
                        {formattedFileSize && <span>• {formattedFileSize}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="px-3 py-1.5 rounded-xl bg-white/10 group-hover:bg-rose-600 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors">
                    <Eye className="w-3.5 h-3.5 text-[#E6C275]" />
                    <span>فتح وقراءة PDF</span>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => setIsPreviewImageOpen(true)}
                  className="group relative w-full h-52 sm:h-64 rounded-xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer shadow-sm"
                >
                  <img
                    src={proofFile}
                    alt="فاتورة تسليم الطلب الورقية"
                    className="max-h-full max-w-full object-contain group-hover:scale-[1.01] transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold print:hidden">
                    <div className="px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-xs flex items-center gap-1.5">
                      <ZoomIn className="w-4 h-4 text-[#C5A059]" />
                      <span>انقر للمعاينة والتكبير بالحجم الكامل</span>
                    </div>
                  </div>
                  <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-emerald-600/90 text-white text-[10px] font-black pointer-events-none">
                    ✓ سند تسليم أصلي معتمد
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 5. Proof of Delivery & Signatures */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            
            {/* Delivery Agent Badge */}
            <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-xs space-y-2">
              <div className="font-black text-[#1A3668] dark:text-[#E6C275] pb-2 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span>مندوب التوصيل المعتمد</span>
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">اسم المندوب:</span>
                <span className="font-bold text-slate-800 dark:text-white">{invoice.agentName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">رقم الهاتف:</span>
                <span className="font-mono font-bold text-slate-800 dark:text-white" dir="ltr">{invoice.agentPhone}</span>
              </div>
              <div className="pt-2 flex items-center gap-2 text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>تم التسليم والتحصيل بواسطة المندوب</span>
              </div>
            </div>

            {/* Recipient Signature & Proof */}
            <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 text-xs space-y-2">
              <div className="font-black text-[#1A3668] dark:text-[#E6C275] pb-2 border-b border-slate-200 dark:border-slate-700">
                <span>توقيع وإثبات الاستلام</span>
              </div>
              
              {invoice.signatureImage ? (
                <div className="h-16 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-700 p-1 flex items-center justify-center">
                  <img src={invoice.signatureImage} alt="توقيع المستلم" className="max-h-full object-contain" />
                </div>
              ) : (
                <div className="h-16 rounded-xl bg-white dark:bg-[#0B132B] border border-dashed border-slate-300 dark:border-[#C5A059]/40 flex flex-col items-center justify-center text-[11px] text-slate-400">
                  <span>توقيع إلكتروني معتمد</span>
                  <span className="font-mono text-[10px] text-[#C5A059]">✓ CONFIRMED RECEIPT</span>
                </div>
              )}

              <div className="text-[10px] text-center text-slate-400 dark:text-slate-500">
                أقر أنا المستلم باستلام الشحنة سليمة ومطابقة للمواصفات
              </div>
            </div>

          </div>

          {/* Notes (if any) */}
          {invoice.notes && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs">
              <span className="font-bold text-amber-900 dark:text-amber-300">ملاحظات التسليم: </span>
              <span className="text-amber-800 dark:text-amber-400">{invoice.notes}</span>
            </div>
          )}

          {/* Footer Official Stamp */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-400 dark:text-slate-500">
            <div className="flex items-center gap-1.5">
              <span>تم إصدار هذا السند إلكترونياً من نظام {storeName}</span>
              <span>•</span>
              <span>لا يتطلب ختماً ورقياً</span>
            </div>
            <div className="font-mono" dir="ltr">
              AUTH: {invoice.id}
            </div>
          </div>

        </div>

        {/* Bottom Footer Actions (Screen only) */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3 print:hidden">
          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
          >
            إغلاق
          </button>
          <button
            onClick={handlePrint}
            className="px-6 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#224482] text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-md cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#C5A059]" />
            <span>طباعة الفاتورة</span>
          </button>
        </div>
      </motion.div>

      {/* Lightbox Modal for Zooming Proof Photo */}
      {!isPdf && (
        <ImagePreviewModal
          isOpen={isPreviewImageOpen}
          onClose={() => setIsPreviewImageOpen(false)}
          imageUrl={proofFile}
          title="فاتورة تسليم الطلب الرسمية (إثبات التسليم)"
          trackingNumber={invoice.trackingNumber}
          customerName={invoice.customerName}
          deliveryDate={invoice.deliveryDate}
          recipientName={invoice.recipientName}
          notes={invoice.notes}
        />
      )}

      {/* Lightbox Modal for PDF Viewing */}
      {isPdf && (
        <PdfPreviewModal
          isOpen={isPdfModalOpen}
          onClose={() => setIsPdfModalOpen(false)}
          pdfUrl={proofFile}
          fileName={fileName}
          fileSize={fileSize}
          title="فاتورة تسليم الطلب الرسمية (ملف PDF)"
          trackingNumber={invoice.trackingNumber}
          customerName={invoice.customerName}
          deliveryDate={invoice.deliveryDate}
          recipientName={invoice.recipientName}
          notes={invoice.notes}
        />
      )}
    </div>
  );
};
