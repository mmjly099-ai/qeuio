import React, { useState, useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import {
  X,
  User,
  Phone,
  MapPin,
  ShoppingBag,
  Tag,
  Calendar,
  Package,
  DollarSign,
  FileText,
  Check,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Upload,
  Lock,
  PauseCircle,
  Check as CheckIcon,
} from 'lucide-react';
import { ShipmentCustomer, ShipmentStage, ShipmentStatus } from '../../types';
import { DEFAULT_STAGE_CONFIG } from '../../data/initialData';
import { buildCustomerStagesFromStageNumber } from '../../utils/stageEngine';

const STORE_OPTIONS = [
  'SHEIN',
  'Temu',
  'AliExpress',
  'Amazon',
  'Trendyol',
  'Zara',
  'ASOS',
  'Taobao',
  'Noon',
  'iHerb',
  'متجر آخر',
];

const getTodayDateStr = () => {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}/${mm}/${dd}`;
};

interface EditConsolidatedCustomerModalProps {
  customer: ShipmentCustomer;
  baseStages?: ShipmentStage[];
  shipmentOrigin?: string;
  shipmentDestination?: string;
  onClose: () => void;
  onSave: (updatedCustomer: ShipmentCustomer) => void;
}

export const EditConsolidatedCustomerModal: React.FC<EditConsolidatedCustomerModalProps> = ({
  customer,
  baseStages,
  shipmentOrigin,
  shipmentDestination,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(customer.name || '');
  const [phone, setPhone] = useState(customer.phone || '');
  const [orderLocation, setOrderLocation] = useState(customer.orderLocation || customer.deliveryAddress || '');

  // Store source
  const existingSource = customer.shipmentSource || customer.orderWebsite || '';
  const initialSourceIsStandard = STORE_OPTIONS.includes(existingSource);
  const [shipmentSource, setShipmentSource] = useState(
    initialSourceIsStandard
      ? (existingSource || 'SHEIN')
      : (existingSource ? 'متجر آخر' : 'SHEIN')
  );
  const [customSource, setCustomSource] = useState(
    !initialSourceIsStandard && existingSource ? existingSource : ''
  );

  const [customerOrderNumber, setCustomerOrderNumber] = useState(customer.customerOrderNumber || '');
  const [orderDate, setOrderDate] = useState(customer.orderDate || getTodayDateStr());
  const [packageDetails, setPackageDetails] = useState(customer.packageDetails || '');
  const [itemsCount, setItemsCount] = useState<number | ''>(customer.itemsCount ?? '');

  // Financials
  const [totalAmount, setTotalAmount] = useState<number | ''>(
    customer.totalAmount ?? customer.originalOrderPrice ?? ''
  );
  const [paidAmount, setPaidAmount] = useState<number | ''>(customer.paidAmount ?? '');
  const [commissionAmount, setCommissionAmount] = useState<number | ''>(customer.commissionAmount ?? '');
  const [shippingCostAmount, setShippingCostAmount] = useState<number | ''>(customer.shippingCostAmount ?? '');

  // Remaining calculated
  const calculatedRemaining = useMemo(() => {
    if (totalAmount === '') return '';
    const total = Number(totalAmount) || 0;
    const paid = paidAmount === '' ? 0 : Number(paidAmount) || 0;
    return Math.max(0, total - paid);
  }, [totalAmount, paidAmount]);

  // Stage & Status
  const initialStageNumber = customer.currentStageNumber || 1;
  const [currentStageNumber, setCurrentStageNumber] = useState<number>(initialStageNumber);
  const [isDelivered, setIsDelivered] = useState<boolean>(
    Boolean(customer.isDelivered || customer.status === 'completed')
  );
  const [isDelayed, setIsDelayed] = useState<boolean>(customer.status === 'delayed');
  const [isPaused, setIsPaused] = useState<boolean>(customer.status === 'paused');
  const [excludeFromAutoSync, setExcludeFromAutoSync] = useState<boolean>(
    Boolean(customer.excludeFromAutoSync || customer.isStageCustomized)
  );
  const [notes, setNotes] = useState(customer.notes || '');

  // Invoice state
  const [invoiceFile, setInvoiceFile] = useState<string | null>(customer.orderInvoicePdf || customer.orderInvoiceUrl || null);
  const [invoiceFileName, setInvoiceFileName] = useState(customer.orderInvoiceFileName || '');
  const [invoiceFileSize, setInvoiceFileSize] = useState(customer.orderInvoiceFileSize || 0);
  const [invoiceFileType, setInvoiceFileType] = useState<'image' | 'pdf'>(customer.orderInvoiceFileType || 'pdf');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const previewStages = useMemo(() => {
    const previewStatus: ShipmentStatus = isDelivered
      ? 'completed'
      : isDelayed
      ? 'delayed'
      : isPaused
      ? 'paused'
      : 'current';
    return buildCustomerStagesFromStageNumber(
      baseStages,
      currentStageNumber,
      previewStatus,
      customer.stages,
      new Date().toISOString(),
      shipmentOrigin,
      orderLocation || shipmentDestination,
      isDelivered
    );
  }, [baseStages, currentStageNumber, isDelivered, isDelayed, isPaused, customer.stages, shipmentOrigin, orderLocation, shipmentDestination]);

  const handlePhoneChange = (val: string) => {
    const normalized = val
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
      .replace(/[^\d+]/g, '');
    setPhone(normalized);
  };

  const handleInvoiceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    setInvoiceFileType(isPdf ? 'pdf' : 'image');
    setInvoiceFileName(file.name);
    setInvoiceFileSize(file.size);

    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setInvoiceFile(ev.target.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    const effectiveOrderNumber = customerOrderNumber.trim();
    const effectiveName = trimmedName || (effectiveOrderNumber ? `عميل #${effectiveOrderNumber}` : (customer.name || 'عميل مشترك'));
    const effectivePhone = trimmedPhone || customer.phone || `77${Math.floor(1000000 + Math.random() * 9000000)}`;

    const effectiveSource = shipmentSource === 'متجر آخر' ? (customSource.trim() || 'متجر آخر') : shipmentSource;
    const stageConf = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === currentStageNumber) || DEFAULT_STAGE_CONFIG[0];

    const calcTotal = totalAmount !== '' ? Number(totalAmount) : undefined;
    const calcPaid = paidAmount !== '' ? Number(paidAmount) : undefined;
    const calcCommission = commissionAmount !== '' ? Number(commissionAmount) : undefined;
    const calcShipping = shippingCostAmount !== '' ? Number(shippingCostAmount) : undefined;
    const calcRem = calcTotal !== undefined ? Math.max(0, calcTotal - (calcPaid || 0)) : undefined;

    const effectiveDelivered = Boolean(isDelivered || (currentStageNumber === 8 && !isPaused && !isDelayed));

    let finalStatus: ShipmentStatus = 'current';
    if (effectiveDelivered) {
      finalStatus = 'completed';
    } else if (isDelayed) {
      finalStatus = 'delayed';
    } else if (isPaused) {
      finalStatus = 'paused';
    }

    const stageChanged = currentStageNumber !== (customer.currentStageNumber || 1);
    const shouldLockStage = excludeFromAutoSync || stageChanged || isDelayed || isPaused || effectiveDelivered;
    const excludeReasonText = effectiveDelivered
      ? 'تم التسليم يدوياً'
      : isDelayed
      ? 'طرد متأخر'
      : isPaused
      ? 'إيقاف مؤقت لطرد العميل'
      : shouldLockStage
      ? `تخصيص المرحلة #${currentStageNumber} يدوياً`
      : undefined;

    const rebuiltStages = buildCustomerStagesFromStageNumber(
      baseStages,
      currentStageNumber,
      finalStatus,
      customer.stages,
      now,
      shipmentOrigin,
      orderLocation.trim() || shipmentDestination,
      effectiveDelivered
    );

    const isPdf = invoiceFileType === 'pdf' || (invoiceFile?.startsWith('data:application/pdf') ?? false);

    const updatedCustomer: ShipmentCustomer = {
      ...customer,
      name: effectiveName,
      phone: effectivePhone,
      orderLocation: orderLocation.trim() || undefined,
      deliveryAddress: orderLocation.trim() || undefined,
      shipmentSource: effectiveSource,
      orderWebsite: effectiveSource,
      customerOrderNumber: effectiveOrderNumber || undefined,
      orderDate: orderDate.trim() || undefined,
      packageDetails: packageDetails.trim() || undefined,
      itemsCount: itemsCount !== '' ? Number(itemsCount) : undefined,
      totalAmount: calcTotal,
      originalOrderPrice: calcTotal,
      paidAmount: calcPaid,
      remainingAmount: calcRem,
      commissionAmount: calcCommission,
      shippingCostAmount: calcShipping,
      notes: notes.trim() || undefined,
      currentStageNumber,
      currentStage: effectiveDelivered ? 'تم التسليم بنجاح' : stageConf.stageName,
      status: finalStatus,
      isDelivered: effectiveDelivered,
      deliveryDate: effectiveDelivered ? (customer.deliveryDate || now) : undefined,
      stages: rebuiltStages,
      isStageCustomized: shouldLockStage,
      excludeFromAutoSync: shouldLockStage,
      excludeReason: excludeReasonText,
      orderInvoiceUrl: invoiceFile || undefined,
      orderInvoicePdf: isPdf ? (invoiceFile || undefined) : undefined,
      orderInvoiceFileType: invoiceFile ? (isPdf ? 'pdf' : 'image') : undefined,
      orderInvoiceFileName: invoiceFile ? (invoiceFileName || `فاتورة-${effectiveName}`) : undefined,
      orderInvoiceFileSize: invoiceFile ? invoiceFileSize : undefined,
      orderInvoiceUploadedAt: invoiceFile ? (customer.orderInvoiceUploadedAt || now) : undefined,
      orderInvoiceNotes: invoiceFile ? customer.orderInvoiceNotes : undefined,
      updatedAt: now,
    };

    onSave(updatedCustomer);
  };

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-[#1A3668]/80 backdrop-blur-xs">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className="w-full max-w-2xl bg-[#F3F4F6] rounded-3xl shadow-2xl border border-slate-300 overflow-hidden text-right flex flex-col max-h-[92dvh]"
        dir="rtl"
      >
        {/* Header */}
        <div className="p-5 sm:p-6 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] font-black shadow-sm">
              <User className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black">تعديل بيانات العميل وطرد الطلب</h3>
                {customer.id === 'primary' && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#C5A059] text-[#1A3668]">
                    العميل الرئيسي
                  </span>
                )}
              </div>
              <p className="text-xs text-white/70">تحديث كافة الحقول المالية والموقع والمتجر والمرحلة</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* 1. Identity & Location */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                <User className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>اسم العميل <span className="text-red-500">*</span></span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسم العميل"
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>رقم الهاتف</span>
              </label>
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => handlePhoneChange(e.target.value)}
                placeholder="رقم الهاتف"
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>موقع / عنوان التسليم</span>
              </label>
              <input
                type="text"
                value={orderLocation}
                onChange={(e) => setOrderLocation(e.target.value)}
                placeholder="صنعاء - حدة، أو عدن..."
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
              />
            </div>
          </div>

          {/* 2. Store Source, Order Number, Order Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                <ShoppingBag className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>مصدر الشحنة / المتجر</span>
              </label>
              <select
                value={shipmentSource}
                onChange={(e) => setShipmentSource(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none cursor-pointer"
              >
                {STORE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    🛍️ {opt}
                  </option>
                ))}
              </select>
              {shipmentSource === 'متجر آخر' && (
                <input
                  type="text"
                  value={customSource}
                  onChange={(e) => setCustomSource(e.target.value)}
                  placeholder="اسم المتجر المخصص..."
                  className="w-full h-9 px-3 mt-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
                />
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-[#1A3668] flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>كود / رقم طلب العميل</span>
                </label>
                <button
                  type="button"
                  onClick={() => setCustomerOrderNumber(`ORD-${Math.floor(10000 + Math.random() * 90000)}`)}
                  className="text-[10px] text-[#C5A059] font-bold hover:underline cursor-pointer"
                >
                  ⚡ توليد كود
                </button>
              </div>
              <input
                type="text"
                value={customerOrderNumber}
                onChange={(e) => setCustomerOrderNumber(e.target.value)}
                placeholder="مثال: ORD-5821"
                className="w-full h-10 px-3 rounded-xl bg-white border border-[#C5A059] text-xs font-mono font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-[#1A3668] flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>تاريخ الطلب</span>
                </label>
                <button
                  type="button"
                  onClick={() => setOrderDate(getTodayDateStr())}
                  className="text-[10px] text-[#C5A059] hover:underline font-bold"
                >
                  اليوم
                </button>
              </div>
              <input
                type="text"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                placeholder="YYYY/MM/DD"
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none font-mono"
              />
            </div>
          </div>

          {/* 3. Package & Items & Stage */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                <Package className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>محتوى الطرد / التفاصيل</span>
              </label>
              <input
                type="text"
                value={packageDetails}
                onChange={(e) => setPackageDetails(e.target.value)}
                placeholder="مثال: ملابس، إلكترونيات..."
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1">
                عدد القطع
              </label>
              <input
                type="number"
                min="1"
                value={itemsCount}
                onChange={(e) => setItemsCount(e.target.value ? Number(e.target.value) : '')}
                placeholder="مثال: 2"
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>مرحلة طرد العميل</span>
              </label>
              <select
                value={currentStageNumber}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCurrentStageNumber(val);
                  if (val === 8 && !isPaused) setIsDelivered(true);
                  else if (val < 8) setIsDelivered(false);
                  setExcludeFromAutoSync(true);
                }}
                className="w-full h-10 px-3 rounded-xl bg-white border border-[#C5A059] text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none cursor-pointer"
              >
                {DEFAULT_STAGE_CONFIG.map((s) => (
                  <option key={s.stageNumber} value={s.stageNumber}>
                    المرحلة {s.stageNumber}: {s.stageName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3B. Saved 8-Stage Independent Timeline Preview & Quick Selector */}
          <div className="p-3.5 rounded-2xl bg-white border border-slate-300 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-black text-[#1A3668] flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-[#C5A059]" />
                <span>سجل المراحل الـ 8 الخاصة بالعميل (تُحفظ كاملة مع التواريخ)</span>
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#1A3668]/10 text-[#1A3668]">
                المرحلة المختارة: #{currentStageNumber}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {previewStages.map((st) => {
                const isSelected = st.stageNumber === currentStageNumber;
                const isDone = st.status === 'completed';
                return (
                  <button
                    key={st.stageNumber}
                    type="button"
                    onClick={() => {
                      setCurrentStageNumber(st.stageNumber);
                      if (st.stageNumber === 8 && !isPaused) setIsDelivered(true);
                      else if (st.stageNumber < 8) setIsDelivered(false);
                      setExcludeFromAutoSync(true);
                    }}
                    className={`p-2 rounded-xl border text-right transition-all cursor-pointer text-[11px] flex items-center justify-between gap-1 ${
                      isSelected
                        ? 'bg-[#1A3668] text-white border-[#C5A059] font-black shadow-xs'
                        : isDone
                        ? 'bg-[#C5A059]/15 text-[#1A3668] border-[#C5A059]/40 font-bold'
                        : 'bg-[#F3F4F6] text-slate-600 border-slate-200 hover:border-[#C5A059]'
                    }`}
                  >
                    <span className="truncate">
                      #{st.stageNumber} {st.stageName}
                    </span>
                    {isDone && !isSelected && <CheckIcon className="w-3 h-3 text-[#C5A059] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Financial Calculations */}
          <div className="p-3.5 rounded-2xl bg-white border border-slate-300 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-black text-[#1A3668]">
              <DollarSign className="w-4 h-4 text-emerald-600" />
              <span>الحسابات المالية للطلب</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                  إجمالي المبلغ (سعر الطلب)
                </label>
                <input
                  type="number"
                  min="0"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value ? Number(e.target.value) : '')}
                  placeholder="مثال: 15000"
                  className="w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                  المبلغ المدفوع مقدماً
                </label>
                <input
                  type="number"
                  min="0"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value ? Number(e.target.value) : '')}
                  placeholder="مثال: 10000"
                  className="w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                  المتبقي عند الاستلام
                </label>
                <div className="w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-black text-amber-700 flex items-center justify-between">
                  <span>{calculatedRemaining !== '' ? Number(calculatedRemaining).toLocaleString() : '0'}</span>
                  <span className="text-[10px] text-slate-400 font-normal">ر.ي (تلقائي)</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                  العمولة (اختياري)
                </label>
                <input
                  type="number"
                  min="0"
                  value={commissionAmount}
                  onChange={(e) => setCommissionAmount(e.target.value !== '' ? Number(e.target.value) : '')}
                  placeholder="0"
                  className="w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                  تكلفة الشحن (اختياري)
                </label>
                <input
                  type="number"
                  min="0"
                  value={shippingCostAmount}
                  onChange={(e) => setShippingCostAmount(e.target.value !== '' ? Number(e.target.value) : '')}
                  placeholder="0"
                  className="w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                />
              </div>
            </div>
          </div>

          {/* 5. Delivery, Delay, Pause & Smart Exclusion Lock Toggles */}
          <div className="p-3.5 rounded-2xl bg-white border border-slate-300 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#1A3668]">حالة طرد العميل والتسليم:</span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextState = !isDelivered;
                    setIsDelivered(nextState);
                    if (nextState) {
                      setCurrentStageNumber(8);
                      setIsPaused(false);
                      setIsDelayed(false);
                    }
                    setExcludeFromAutoSync(true);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors border ${
                    isDelivered
                      ? 'bg-[#1A3668] text-[#C5A059] border-[#C5A059]'
                      : 'bg-[#F3F4F6] text-[#1A3668] border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isDelivered ? 'تم التسليم بنجاح ✓' : 'طرد قيد الشحن'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !isDelayed;
                    setIsDelayed(next);
                    if (next) {
                      setIsPaused(false);
                      setIsDelivered(false);
                    }
                    setExcludeFromAutoSync(true);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors border ${
                    isDelayed
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : 'bg-[#F3F4F6] text-[#1A3668] border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>{isDelayed ? 'محدد كـ طرد متأخر' : 'لا يوجد تأخير'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !isPaused;
                    setIsPaused(next);
                    if (next) {
                      setIsDelayed(false);
                      setIsDelivered(false);
                    }
                    setExcludeFromAutoSync(true);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors border ${
                    isPaused
                      ? 'bg-[#1A3668] text-[#C5A059] border-[#C5A059]'
                      : 'bg-[#F3F4F6] text-[#1A3668] border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  <PauseCircle className="w-4 h-4 text-[#C5A059]" />
                  <span>{isPaused ? '⏸️ متوقف مؤقتاً' : 'إيقاف مؤقت'}</span>
                </button>
              </div>
            </div>

            {customer.id !== 'primary' && (
              <label className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#F3F4F6] border border-slate-300 cursor-pointer hover:border-[#C5A059]">
                <div className="text-right">
                  <div className="text-xs font-black text-[#1A3668] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>تثبيت مرحلة العميل واستثناؤه ذكياً من التحديث الجماعي والتلقائي</span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    يمنع التقدم التلقائي أو التحديث الجماعي من تغيير مرحلة هذا العميل أو طمس بياناته إلا إذا قمت بتحديده يدوياً
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={excludeFromAutoSync}
                  onChange={(e) => setExcludeFromAutoSync(e.target.checked)}
                  className="w-4 h-4 accent-[#1A3668] rounded cursor-pointer shrink-0"
                />
              </label>
            )}
          </div>

          {/* 6. Notes & Invoice Attachment */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>ملاحظات العميل</span>
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="أي ملاحظات خاصة بالتوصيل أو الحساب..."
                className="w-full p-2.5 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none resize-none"
              />
            </div>

            <div className="p-3 rounded-2xl bg-white border border-[#C5A059]/40 flex flex-col justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#C5A059] shrink-0" />
                <span className="text-xs font-bold text-[#1A3668] truncate">
                  {invoiceFile ? `فاتورة الشراء: ${invoiceFileName || 'مرفقة ✓'}` : 'فاتورة الشراء (اختياري)'}
                </span>
              </div>
              <div className="flex items-center gap-2 justify-end">
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={handleInvoiceFileChange}
                />
                {invoiceFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setInvoiceFile(null);
                      setInvoiceFileName('');
                      setInvoiceFileSize(0);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-red-200 text-red-600 bg-red-50 text-[11px] font-bold hover:bg-red-100 cursor-pointer"
                  >
                    حذف الفاتورة
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1 rounded-lg bg-[#C5A059] text-[#1A3668] text-xs font-bold flex items-center gap-1 hover:bg-[#b5914a] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{invoiceFile ? 'استبدال الفاتورة' : 'إرفاق فاتورة'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-[#1A3668] text-xs font-bold hover:bg-slate-200 cursor-pointer transition-colors"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#1A3668] text-white text-xs font-black shadow-md flex items-center gap-1.5 hover:bg-[#152c54] cursor-pointer transition-all border border-[#C5A059]/40"
            >
              <Check className="w-4 h-4 text-[#C5A059]" />
              <span>حفظ وتحديث العميل ✓</span>
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
