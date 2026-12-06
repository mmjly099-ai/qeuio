import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Upload,
  FileText,
  Camera,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Eye,
  RefreshCw,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Shipment, ShipmentCustomer, AdminUser } from '../../types';
import { TrackingAPI } from '../../services/api';
import { PdfPreviewModal } from '../PdfPreviewModal';

interface UploadOrderInvoiceModalProps {
  shipment: Shipment | null;
  targetCustomer?: ShipmentCustomer | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updatedShipment: Shipment) => void;
  currentUser?: AdminUser;
}

export const UploadOrderInvoiceModal: React.FC<UploadOrderInvoiceModalProps> = ({
  shipment,
  targetCustomer,
  isOpen,
  onClose,
  onSuccess,
  currentUser,
}) => {
  const [fileDataUrl, setFileDataUrl] = useState<string | null>(null);
  const [fileType, setFileType] = useState<'image' | 'pdf'>('pdf');
  const [fileName, setFileName] = useState<string>('');
  const [fileSize, setFileSize] = useState<number>(0);
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isPreviewPdfOpen, setIsPreviewPdfOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setIsCameraActive(false);
  }, []);

  useEffect(() => {
    if (shipment && isOpen) {
      const existingFile = targetCustomer
        ? (targetCustomer.orderInvoicePdf || targetCustomer.orderInvoiceUrl || null)
        : (shipment.orderInvoicePdf || shipment.orderInvoiceUrl || null);
      setFileDataUrl(existingFile);
      const inferredType = targetCustomer
        ? (targetCustomer.orderInvoiceFileType || (existingFile?.startsWith('data:application/pdf') ? 'pdf' : 'image'))
        : (shipment.orderInvoiceFileType || (existingFile?.startsWith('data:application/pdf') ? 'pdf' : 'image'));
      setFileType(inferredType);
      setFileName((targetCustomer ? targetCustomer.orderInvoiceFileName : shipment.orderInvoiceFileName) || '');
      setFileSize((targetCustomer ? targetCustomer.orderInvoiceFileSize : shipment.orderInvoiceFileSize) || 0);
      setNotes((targetCustomer ? targetCustomer.orderInvoiceNotes : shipment.orderInvoiceNotes) || '');
      setErrorMsg(null);
      setIsCameraActive(false);
    }
  }, [shipment, isOpen, targetCustomer]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Listen for paste event (Ctrl+V / Cmd+V)
  useEffect(() => {
    if (!isOpen) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.indexOf('image') !== -1 || item.type === 'application/pdf') {
          const blob = item.getAsFile();
          if (blob) {
            processFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen]);

  const processFile = (file: File) => {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (!isPdf && !isImage) {
      setErrorMsg('يرجى اختيار ملف PDF أو صورة صالحة (PNG, JPG, WEBP).');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setErrorMsg('حجم الملف كبير جداً، الحد الأقصى المسموح به هو 25 ميجابايت.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setFileDataUrl(result);
      setFileType(isPdf ? 'pdf' : 'image');
      setFileName(file.name);
      setFileSize(file.size);
      setErrorMsg(null);
      stopCamera();
    };
    reader.onerror = () => {
      setErrorMsg('تعذر قراءة الملف، يرجى المحاولة مرة أخرى.');
    };
    reader.readAsDataURL(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  // Camera handling for paper order receipts
  const startCamera = async () => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      setIsCameraActive(true);
    } catch {
      setErrorMsg('تعذر الوصول إلى الكاميرا. يرجى التأكد من منح الإذن أو رفع الملف يدوياً.');
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 1280;
    canvas.height = videoRef.current.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    setFileDataUrl(dataUrl);
    setFileType('image');
    setFileName(`فاتورة-الطلب-${shipment?.orderNumber || shipment?.trackingNumber || 'file'}.jpg`);
    setFileSize(Math.round((dataUrl.length * 3) / 4));
    stopCamera();
  };

  // Submit Upload
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipment) return;
    if (!fileDataUrl) {
      setErrorMsg('يرجى اختيار أو رفع ملف فاتورة الطلب أولاً.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      let res;
      if (targetCustomer) {
        res = await TrackingAPI.uploadCustomerOrderInvoice(
          shipment.id,
          targetCustomer.id,
          fileDataUrl,
          {
            fileType,
            fileName:
              fileName ||
              (fileType === 'pdf'
                ? `فاتورة-شراء-${targetCustomer.name}-${shipment.trackingNumber}.pdf`
                : `صورة-فاتورة-شراء-${targetCustomer.name}-${shipment.trackingNumber}.jpg`),
            fileSize,
            notes: notes.trim() || undefined,
          },
          currentUser
        );
      } else {
        res = await TrackingAPI.uploadOrderInvoice(
          shipment.id,
          fileDataUrl,
          {
            fileType,
            fileName:
              fileName ||
              (fileType === 'pdf'
                ? `فاتورة-الطلب-${shipment.trackingNumber}.pdf`
                : `صورة-فاتورة-الطلب-${shipment.trackingNumber}.jpg`),
            fileSize,
            notes: notes.trim() || undefined,
          },
          currentUser
        );
      }

      if (res.success && res.shipment) {
        onSuccess(res.shipment);
        onClose();
      } else {
        setErrorMsg(res.error || 'حدث خطأ أثناء حفظ فاتورة الطلب.');
      }
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Remove existing order invoice
  const handleRemove = async () => {
    if (!shipment) return;
    if (!confirm('هل أنت متأكد من رغبتك في إزالة ملف فاتورة الشراء؟')) return;
    setIsSubmitting(true);
    try {
      let res;
      if (targetCustomer) {
        res = await TrackingAPI.removeCustomerOrderInvoice(shipment.id, targetCustomer.id, currentUser);
      } else {
        res = await TrackingAPI.removeOrderInvoice(shipment.id, currentUser);
      }
      if (res.success && res.shipment) {
        onSuccess(res.shipment);
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const formattedFileSize = fileSize
    ? fileSize > 1024 * 1024
      ? `${(fileSize / (1024 * 1024)).toFixed(2)} ميجابايت`
      : `${Math.round(fileSize / 1024)} كيلوبايت`
    : null;

  if (!isOpen || !shipment) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#1A3668]/70 backdrop-blur-xs overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 1, y: 0 }}
        className="w-full max-w-xl bg-[#F3F4F6] rounded-3xl shadow-2xl border border-slate-300 overflow-hidden text-right my-8"
      >
        {/* Header */}
        <div className="p-5 sm:p-6 bg-[#1A3668] text-white flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-bold">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black">
                  {targetCustomer ? `إرفاق فاتورة الشراء للعميل: ${targetCustomer.name}` : 'رفع ملف فاتورة الطلب الأصلية (Order Invoice)'}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#C5A059] text-[#1A3668]">
                  فاتورة الشراء
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                شحنة #{shipment.trackingNumber} • {targetCustomer ? `${targetCustomer.name} (${targetCustomer.phone})` : shipment.customerName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Notice explaining difference between Order Invoice and Delivery Invoice */}
        <div className="px-6 py-2.5 bg-white border-b border-slate-200 flex items-center gap-2 text-xs text-[#1A3668]">
          <CheckCircle2 className="w-4 h-4 text-[#C5A059] shrink-0" />
          <span>
            <strong>تنويه:</strong> هذا الملف خاص بـ <u>فاتورة شراء المنتجات الأصلية</u>، وهو متاح للإدارة فقط ومحمي من عبث العملاء.
          </span>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-white border border-[#C5A059] text-[#1A3668] text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#C5A059] shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Camera View */}
          {isCameraActive && (
            <div className="space-y-2">
              <div className="relative rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center border border-slate-300">
                <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={capturePhoto}
                  className="flex-1 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  التقاط الصورة الآن
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-[#1A3668] text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {/* Upload Dropzone */}
          {!isCameraActive && (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`relative p-6 rounded-2xl border-2 border-dashed transition-all cursor-pointer text-center flex flex-col items-center justify-center gap-2 ${
                isDragging
                  ? 'border-[#C5A059] bg-[#C5A059]/10'
                  : fileDataUrl
                  ? 'border-[#C5A059] bg-white'
                  : 'border-slate-300 bg-white hover:border-[#C5A059]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf,image/*"
                onChange={handleFileChange}
                className="hidden"
              />

              {fileDataUrl ? (
                <div className="w-full">
                  {fileType === 'pdf' ? (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-[#F3F4F6] border border-slate-300 shadow-xs">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-black shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="text-right">
                          <span className="text-xs font-black text-[#1A3668] block truncate max-w-xs">
                            {fileName || 'فاتورة-الطلب.pdf'}
                          </span>
                          <span className="text-[10px] text-[#C5A059] font-bold">
                            ملف PDF جاهز • {formattedFileSize || 'معتمد'}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsPreviewPdfOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#1A3668] text-white hover:bg-[#132649] text-xs font-bold flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span>معاينة</span>
                      </button>
                    </div>
                  ) : (
                    <div className="relative h-44 rounded-xl overflow-hidden bg-white border border-slate-300 flex items-center justify-center">
                      <img src={fileDataUrl} alt="فاتورة الطلب" className="max-h-full max-w-full object-contain" />
                      <div className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-[#1A3668] text-[#C5A059] text-[10px] font-black border border-[#C5A059]">
                        ✓ صورة الفاتورة
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-[#1A3668]/70 mt-2">
                    انقر هنا أو اسحب ملفاً جديداً لاستبدال الفاتورة
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-center gap-2 mb-1">
                    <div className="w-10 h-10 rounded-2xl bg-[#F3F4F6] text-[#1A3668] border border-slate-300 flex items-center justify-center">
                      <Upload className="w-5 h-5 text-[#C5A059]" />
                    </div>
                    <div className="w-10 h-10 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center">
                      <FileText className="w-5 h-5" />
                    </div>
                  </div>
                  <div className="text-xs font-bold text-[#1A3668]">
                    اسحب وأفلت ملف PDF أو صورة فاتورة الطلب هنا
                  </div>
                  <p className="text-[11px] text-[#1A3668]/70">
                    أو انقر لاختيار ملف من جهازك (يدعم PDF, PNG, JPG حتى 25 ميجابايت)
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
                    <span>يمكنك أيضاً استخدام الحافظة واللصق (Ctrl + V)</span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Extra capture options */}
          {!isCameraActive && (
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={startCamera}
                className="text-xs text-[#1A3668] hover:underline flex items-center gap-1.5 cursor-pointer font-bold"
              >
                <Camera className="w-4 h-4 text-[#C5A059]" />
                <span>تصوير الفاتورة الورقية بالكاميرا</span>
              </button>

              {fileDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setFileDataUrl(null);
                    setFileName('');
                    setFileSize(0);
                  }}
                  className="text-xs text-[#1A3668] hover:underline flex items-center gap-1 cursor-pointer font-bold"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>تفريغ الملف المختار</span>
                </button>
              )}
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-[#1A3668] mb-1">
              ملاحظات أو وصف للفاتورة (اختياري):
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: فاتورة شراء متجر أمازون / بضاعة ملابس 3 قطع"
              className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs text-[#1A3668] focus:outline-none focus:border-[#C5A059] text-right"
            />
          </div>

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
            <div>
              {(shipment.orderInvoiceUrl || shipment.orderInvoicePdf) && (
                <button
                  type="button"
                  onClick={handleRemove}
                  disabled={isSubmitting}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-[#1A3668] hover:bg-[#1A3668] hover:text-white text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>حذف الفاتورة الحالية</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-[#1A3668] hover:bg-slate-100 text-xs font-bold transition-all cursor-pointer"
              >
                إلغاء
              </button>

              <button
                type="submit"
                disabled={isSubmitting || !fileDataUrl}
                className="px-5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-md disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#C5A059]" />
                    <span>جاري الحفظ...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />
                    <span>حفظ فاتورة الطلب</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </motion.div>

      {/* PDF Lightbox Preview */}
      {fileType === 'pdf' && fileDataUrl && (
        <PdfPreviewModal
          isOpen={isPreviewPdfOpen}
          onClose={() => setIsPreviewPdfOpen(false)}
          pdfUrl={fileDataUrl}
          fileName={fileName}
          fileSize={fileSize}
          title={`معاينة فاتورة الطلب #${shipment.orderNumber || shipment.trackingNumber}`}
          trackingNumber={shipment.trackingNumber}
          customerName={shipment.customerName}
          notes={notes}
        />
      )}
    </div>
  );
};
