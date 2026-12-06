import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  UploadCloud,
  Camera,
  RotateCw,
  Trash2,
  CheckCircle2,
  Calendar,
  User,
  Phone,
  AlertCircle,
  ShieldCheck,
  FileText,
  Eye,
} from 'lucide-react';
import { Shipment, DeliveryInvoice } from '../../types';
import { TrackingAPI } from '../../services/api';
import { PdfPreviewModal } from '../PdfPreviewModal';

interface UploadDeliveryProofModalProps {
  isOpen: boolean;
  onClose: () => void;
  shipment: Shipment | null;
  onSuccess: (updatedShipment: Shipment, invoice?: DeliveryInvoice) => void;
  currentUser?: { id: string; name: string } | null;
}

export const UploadDeliveryProofModal: React.FC<UploadDeliveryProofModalProps> = ({
  isOpen,
  onClose,
  shipment,
  onSuccess,
  currentUser,
}) => {
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [fileType, setFileType] = useState<'image' | 'pdf'>('image');
  const [fileName, setFileName] = useState<string>('');
  const [fileSize, setFileSize] = useState<number>(0);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState<boolean>(false);

  const [rotation, setRotation] = useState<number>(0);
  const [selectedTargetCustomerId, setSelectedTargetCustomerId] = useState<string>('primary');
  const [recipientName, setRecipientName] = useState<string>('');
  const [recipientPhone, setRecipientPhone] = useState<string>('');
  const [deliveryDate, setDeliveryDate] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [markAsDelivered, setMarkAsDelivered] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  // Initialize modal state whenever opened
  useEffect(() => {
    if (shipment && isOpen) {
      const existingProof =
        shipment.deliveryInvoicePdf ||
        shipment.deliveryInvoiceImage ||
        shipment.proofOfDeliveryImage ||
        shipment.deliveryInvoice?.proofPdf ||
        shipment.deliveryInvoice?.proofUrl ||
        null;

      const isExistingPdf =
        shipment.deliveryInvoiceFileType === 'pdf' ||
        shipment.deliveryInvoice?.proofFileType === 'pdf' ||
        Boolean(shipment.deliveryInvoicePdf) ||
        Boolean(existingProof && existingProof.startsWith('data:application/pdf')) ||
        Boolean(shipment.deliveryInvoiceFileName && shipment.deliveryInvoiceFileName.toLowerCase().endsWith('.pdf'));

      setFilePreview(existingProof);
      setFileType(isExistingPdf ? 'pdf' : 'image');
      setFileName(
        shipment.deliveryInvoiceFileName ||
        shipment.deliveryInvoice?.proofFileName ||
        (isExistingPdf ? `فاتورة-تسليم-${shipment.trackingNumber}.pdf` : `صورة-فاتورة-${shipment.trackingNumber}.png`)
      );
      setFileSize(shipment.deliveryInvoiceFileSize || shipment.deliveryInvoice?.proofFileSize || 0);
      setRotation(0);
      setSelectedTargetCustomerId('primary');
      setRecipientName(shipment.customerName || '');
      setRecipientPhone(shipment.phone || '');
      setNotes(shipment.deliveryProofNotes || '');
      setMarkAsDelivered(shipment.status !== 'completed');
      setErrorMsg(null);

      const now = new Date();
      now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
      setDeliveryDate(now.toISOString().slice(0, 16));
    }
  }, [shipment, isOpen]);

  const handleSelectTargetCustomer = (targetId: string) => {
    setSelectedTargetCustomerId(targetId);
    if (!shipment) return;
    if (targetId === 'primary') {
      setRecipientName(shipment.customerName || '');
      setRecipientPhone(shipment.phone || '');
      setMarkAsDelivered(shipment.status !== 'completed');
    } else {
      const sub = shipment.additionalCustomers?.find((c) => c.id === targetId);
      if (sub) {
        setRecipientName(sub.name || '');
        setRecipientPhone(sub.phone || '');
        setMarkAsDelivered(!sub.isDelivered && sub.status !== 'completed');
      }
    }
  };

  // Handle file selection (Image or PDF)
  const processSelectedFile = (file: File) => {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (!isPdf && !isImage) {
      setErrorMsg('نوع الملف غير مدعوم. يرجى اختيار صورة (JPG, PNG, WEBP) أو ملف PDF لفاتورة الطلب.');
      return;
    }

    // Limit to 25MB
    if (file.size > 25 * 1024 * 1024) {
      setErrorMsg('حجم الملف كبير جداً (أقصى حد مسموح به هو 25 ميجابايت).');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      setFilePreview(result);
      setFileType(isPdf ? 'pdf' : 'image');
      setFileName(file.name);
      setFileSize(file.size);
      setRotation(0);
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processSelectedFile(file);
  };

  // Drag and Drop support
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processSelectedFile(file);
  };

  // Clipboard Paste support (Ctrl+V)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!isOpen) return;
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1 || items[i].type.indexOf('pdf') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            processSelectedFile(file);
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen]);

  const handleRotate = () => {
    setRotation((prev) => (prev + 90) % 360);
  };

  const handleClearFile = () => {
    setFilePreview(null);
    setFileName('');
    setFileSize(0);
    setRotation(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipment) return;

    if (!filePreview) {
      setErrorMsg('يرجى اختيار أو رفع ملف PDF أو صورة فاتورة تسليم الطلب أولاً.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await TrackingAPI.uploadDeliveryInvoiceImage(
        shipment.id,
        filePreview,
        {
          deliveryDate: deliveryDate ? new Date(deliveryDate).toISOString() : new Date().toISOString(),
          recipientName: recipientName.trim() || shipment.customerName,
          recipientPhone: recipientPhone.trim() || shipment.phone,
          notes: notes.trim() || undefined,
          markAsDelivered,
          targetCustomerId:
            shipment.additionalCustomers && shipment.additionalCustomers.length > 0
              ? selectedTargetCustomerId
              : undefined,
          fileType,
          fileName: fileName || (fileType === 'pdf' ? `فاتورة-تسليم-${shipment.trackingNumber}.pdf` : `صورة-فاتورة-${shipment.trackingNumber}.png`),
          fileSize,
        },
        currentUser || { id: 'admin-1', name: 'مدير نظام Darp' }
      );

      if (res.success && res.shipment) {
        onSuccess(res.shipment, res.invoice);
        onClose();
      } else {
        setErrorMsg(res.error || 'فشل حفظ ملف الفاتورة. يرجى المحاولة مرة أخرى.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'حدث خطأ أثناء رفع ملف الفاتورة.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete existing proof
  const handleRemoveExistingProof = async () => {
    if (!shipment) return;
    if (!confirm('هل أنت متأكد من حذف إثبات وفاتورة التسليم من هذه الشحنة؟')) return;

    setIsSubmitting(true);
    try {
      const res = await TrackingAPI.removeDeliveryInvoiceImage(
        shipment.id,
        currentUser || { id: 'admin-1', name: 'مدير نظام Darp' }
      );
      if (res.success && res.shipment) {
        onSuccess(res.shipment);
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'فشل حذف ملف الفاتورة.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen || !shipment) return null;

  const formattedFileSize = fileSize
    ? fileSize > 1024 * 1024
      ? `${(fileSize / (1024 * 1024)).toFixed(2)} ميجابايت`
      : `${Math.round(fileSize / 1024)} كيلوبايت`
    : null;

  return (
    <>
      <AnimatePresence>
        <div
          id="upload-proof-modal-overlay"
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#1A3668]/70 backdrop-blur-xs overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            id="upload-proof-modal-content"
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            className="w-full max-w-xl bg-[#F3F4F6] rounded-3xl shadow-2xl border border-slate-300 overflow-hidden my-auto text-right"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-[#1A3668] text-white border-b border-[#C5A059]/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-black shadow-md shrink-0">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black">
                    رفع فاتورة تسليم الطلب (ملف PDF أو صورة)
                  </h3>
                  <p className="text-[11px] text-[#C5A059] font-mono mt-0.5" dir="ltr">
                    {shipment.trackingNumber} • {shipment.customerName}
                  </p>
                </div>
              </div>

              <button
                id="upload-proof-btn-close"
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 max-h-[80dvh] flex-1 overflow-y-auto text-[#1A3668]">
              {errorMsg && (
                <div className="p-3 rounded-2xl bg-white border border-[#C5A059] text-[#1A3668] text-xs font-bold flex items-center gap-2 shadow-xs">
                  <AlertCircle className="w-4 h-4 text-[#C5A059] shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Instruction Banner */}
              <div className="p-3.5 rounded-2xl bg-white border border-slate-300 text-xs text-[#1A3668] flex items-start gap-2.5 shadow-xs">
                <ShieldCheck className="w-4 h-4 text-[#C5A059] shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">توثيق تسليم الطلب للعميل:</span>
                  <span className="text-slate-600">
                    يمكنك الآن رفع ملف PDF لفاتورة الطلب أو صورة الفاتورة الموقعة من العميل. سيتم عرضها مباشرة في صفحة تتبع العميل كإثبات رسمي معتمد.
                  </span>
                </div>
              </div>

              {/* File Drop-zone / Preview */}
              <div className="space-y-2">
                <label className="text-xs font-black text-[#1A3668] flex items-center justify-between">
                  <span>ملف أو صورة فاتورة تسليم الطلب (PDF / Image):</span>
                  {filePreview && (
                    <div className="flex items-center gap-2 text-[11px]">
                      {fileType === 'image' && (
                        <button
                          type="button"
                          onClick={handleRotate}
                          className="text-slate-600 hover:text-[#1A3668] flex items-center gap-1 cursor-pointer font-bold"
                        >
                          <RotateCw className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>تدوير</span>
                        </button>
                      )}
                      {fileType === 'pdf' && (
                        <button
                          type="button"
                          onClick={() => setIsPdfModalOpen(true)}
                          className="text-[#1A3668] hover:text-[#C5A059] font-black flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>معاينة الـ PDF</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleClearFile}
                        className="text-red-600 hover:text-red-700 flex items-center gap-1 cursor-pointer font-bold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف الملف</span>
                      </button>
                    </div>
                  )}
                </label>

                {filePreview ? (
                  fileType === 'pdf' ? (
                    /* PDF Document Preview Card */
                    <div className="p-4 rounded-2xl bg-[#1A3668] text-white border border-[#C5A059] shadow-md">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-2xl bg-white/10 text-[#C5A059] border border-[#C5A059]/40 flex items-center justify-center shrink-0">
                            <FileText className="w-7 h-7" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs sm:text-sm text-white truncate max-w-[200px] sm:max-w-xs">
                                {fileName || 'فاتورة-تسليم-الطلب.pdf'}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#C5A059] text-[#1A3668]">
                                PDF
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-300 mt-0.5 flex items-center gap-2">
                              <span className="text-[#C5A059] flex items-center gap-1 font-bold">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>تم تجهيز ملف الـ PDF</span>
                              </span>
                              {formattedFileSize && <span>• {formattedFileSize}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setIsPdfModalOpen(true)}
                            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#C5A059]" />
                            <span>معاينة</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3 py-1.5 rounded-xl bg-[#C5A059] hover:bg-[#b5914a] text-[#1A3668] text-xs font-black transition-all cursor-pointer"
                          >
                            تغيير
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Image Preview */
                    <div className="relative w-full h-56 rounded-2xl overflow-hidden bg-white border border-[#C5A059] shadow-inner flex items-center justify-center p-2">
                      <img
                        src={filePreview}
                        alt="معاينة فاتورة التسليم"
                        className="max-h-full max-w-full object-contain rounded-lg transition-transform duration-200"
                        style={{ transform: `rotate(${rotation}deg)` }}
                      />
                      <div className="absolute top-2 right-2 px-2.5 py-0.5 rounded-full bg-[#1A3668] text-[#C5A059] border border-[#C5A059]/40 text-[10px] font-black flex items-center gap-1 shadow-xs">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>تم تجهيز الصورة</span>
                      </div>
                    </div>
                  )
                ) : (
                  <div
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={`w-full h-44 rounded-2xl border-2 border-dashed transition-all flex flex-col items-center justify-center gap-2.5 p-4 text-center cursor-pointer ${
                      isDragOver
                        ? 'border-[#C5A059] bg-[#C5A059]/10'
                        : 'border-slate-300 bg-white hover:border-[#C5A059]'
                    }`}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <div className="w-12 h-12 rounded-2xl bg-[#F3F4F6] text-[#1A3668] flex items-center justify-center">
                      <UploadCloud className="w-6 h-6 text-[#C5A059]" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-[#1A3668] block">
                        اسحب وأفلت ملف PDF أو صورة الفاتورة هنا، أو انقر للاختيار
                      </span>
                      <span className="text-[11px] text-slate-500 mt-0.5 block">
                        يدعم ملفات PDF، وصور JPG, PNG، والتصوير بالكاميرا، واللصق المباشر (Ctrl+V)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        className="px-3.5 py-1.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-[11px] font-bold flex items-center gap-1.5 shadow-xs cursor-pointer border border-[#C5A059]/40"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span>اختيار ملف PDF أو صورة</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          cameraInputRef.current?.click();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-[#F3F4F6] text-[#1A3668] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span>التقاط بالكاميرا</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Hidden Inputs */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf,image/*"
                  onChange={handleFileInputChange}
                  className="hidden"
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileInputChange}
                  className="hidden"
                />
              </div>

              {/* Target customer selector inside consolidated shipments */}
              {shipment.additionalCustomers && shipment.additionalCustomers.length > 0 && (
                <div className="p-3 rounded-2xl bg-white border border-[#C5A059]/40 space-y-1.5">
                  <label className="text-[11px] font-black text-[#1A3668] block">
                    العميل المستهدف بهذه الوثيقة والتسليم (شحنة مجمعة):
                  </label>
                  <select
                    value={selectedTargetCustomerId}
                    onChange={(e) => handleSelectTargetCustomer(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-[#F3F4F6] text-xs font-bold text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  >
                    <option value="primary">
                      العميل الرئيسي: {shipment.customerName} ({shipment.phone}) — مع العملاء غير المستثنين
                    </option>
                    {shipment.additionalCustomers.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name} ({sub.phone}) {sub.isDelivered ? '✓ مُسلّم' : `— المرحلة ${sub.currentStageNumber || 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Recipient & Delivery Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    اسم المستلم الفعلي:
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="اسم الشخص المستلم"
                      className="w-full h-10 px-3 pr-8 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      required
                    />
                    <User className="w-3.5 h-3.5 text-[#C5A059] absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    هاتف المستلم:
                  </label>
                  <div className="relative">
                    <input
                      type="tel"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value)}
                      placeholder="771234567"
                      className="w-full h-10 px-3 pr-8 rounded-xl border border-slate-300 bg-white text-xs font-mono font-bold text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      dir="ltr"
                    />
                    <Phone className="w-3.5 h-3.5 text-[#C5A059] absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    تاريخ ووقت التسليم الفعلي:
                  </label>
                  <div className="relative">
                    <input
                      type="datetime-local"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                      className="w-full h-10 px-3 pr-8 rounded-xl border border-slate-300 bg-white text-xs font-mono text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                    <Calendar className="w-3.5 h-3.5 text-[#C5A059] absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    ملاحظات التسليم:
                  </label>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    placeholder="ملاحظات حول الطرد، مكان التسليم، طريقة الدفع..."
                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-xs resize-none text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                </div>
              </div>

              {/* Checkbox: Mark as Delivered Stage 8 */}
              <div className="p-3 rounded-2xl bg-white border border-[#C5A059]/40 flex items-center justify-between gap-3 shadow-xs">
                <div>
                  <span className="text-xs font-bold text-[#1A3668] block">
                    تأكيد تسليم الشحنة وإكمال المرحلة 8 (التوصيل إلى العميل)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    تحديث حالة الشحنة إلى "مكتملة" وإشعار العميل باكتمال التوصيل
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={markAsDelivered}
                  onChange={(e) => setMarkAsDelivered(e.target.checked)}
                  className="w-5 h-5 rounded-md accent-[#1A3668] cursor-pointer"
                />
              </div>

              {/* Bottom Modal Actions */}
              <div className="pt-3 border-t border-slate-300 flex items-center justify-between gap-2">
                <div>
                  {(shipment.deliveryInvoiceImage || shipment.proofOfDeliveryImage || shipment.deliveryInvoicePdf) && (
                    <button
                      type="button"
                      onClick={handleRemoveExistingProof}
                      disabled={isSubmitting}
                      className="text-xs font-bold text-red-600 hover:text-red-700 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف الإثبات السابق</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-[#F3F4F6] text-[#1A3668] text-xs font-bold transition-all cursor-pointer"
                  >
                    إلغاء
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmitting || !filePreview}
                    className="px-5 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black shadow-md transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 border border-[#C5A059]/40"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />
                    <span>{isSubmitting ? 'جارٍ الحفظ والنشر...' : 'حفظ ونشر إثبات الفاتورة للعميل'}</span>
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </div>
      </AnimatePresence>

      {/* PDF Viewer Lightbox */}
      <PdfPreviewModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        pdfUrl={filePreview}
        fileName={fileName}
        fileSize={fileSize}
        trackingNumber={shipment.trackingNumber}
        customerName={shipment.customerName}
        recipientName={recipientName}
        deliveryDate={deliveryDate}
        notes={notes}
      />
    </>
  );
};
