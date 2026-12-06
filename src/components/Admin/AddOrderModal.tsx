import React, { useState, useMemo } from 'react';
import {
  Plus,
  X,
  Package,
  User,
  Phone,
  Calendar,
  Clock,
  MapPin,
  Globe,
  DollarSign,
  Receipt,
  FileText,
  Loader2,
  Sparkles,
  Users,
  Trash2,
  Search,
  ChevronDown,
  UserPlus,
  CheckCircle2,
  Tag,
  ShieldCheck,
  CreditCard,
  Building,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ControlMode, ShipmentStatus, ShipmentCustomer, Customer } from '../../types';
import { DEFAULT_STAGE_CONFIG } from '../../data/initialData';

interface AddOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddOrder: (data: any) => Promise<void>;
  savedCustomers?: Customer[];
  onOpenAddCustomer?: () => void;
}

const POPULAR_WEBSITES = [
  'SHEIN',
  'Temu',
  'AliExpress',
  'Amazon',
  'Trendyol',
  'Zara',
  'ASOS',
  'Noon',
  'Taobao',
  'iHerb',
  'متجر آخر',
];

export const AddOrderModal: React.FC<AddOrderModalProps> = ({
  isOpen,
  onClose,
  onAddOrder,
  savedCustomers = [],
  onOpenAddCustomer,
}) => {
  // Current date formatted YYYY/MM/DD
  const todayDateStr = useMemo(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}/${mm}/${dd}`;
  }, []);

  // Form State
  // 1. Customer & Search
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [destination, setDestination] = useState('صنعاء، اليمن');

  // 2. Order Identity
  const [customerOrderNumber, setCustomerOrderNumber] = useState('');
  const [sharedTrackingNumber, setSharedTrackingNumber] = useState(
    `TS-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`
  );
  const [orderDate, setOrderDate] = useState(todayDateStr);
  const [piecesCount, setPiecesCount] = useState<number | ''>(1);
  const [orderWebsite, setOrderWebsite] = useState('SHEIN');
  const [customWebsite, setCustomWebsite] = useState('');

  // 3. Price & Financial Details
  const [originalOrderPrice, setOriginalOrderPrice] = useState<number | ''>('');
  const [commissionAmount, setCommissionAmount] = useState<number | ''>('');
  const [shippingCostAmount, setShippingCostAmount] = useState<number | ''>('');
  const [customsAmount, setCustomsAmount] = useState<number | ''>('');
  const [discountAmount, setDiscountAmount] = useState<number | ''>('');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');

  // 4. Logistics & Advanced
  const [origin, setOrigin] = useState('Shenzhen, China');
  const [currentStageNumber, setCurrentStageNumber] = useState<number>(1);
  const [status, setStatus] = useState<ShipmentStatus>('current');
  const [controlMode, setControlMode] = useState<ControlMode>('automatic');
  const [notes, setNotes] = useState('');

  // 5. Multi-customer (Shared consolidated parcel)
  const [additionalCustomers, setAdditionalCustomers] = useState<
    Array<{
      name: string;
      phone: string;
      customerOrderNumber?: string;
      orderLocation?: string;
      shipmentSource?: string;
      orderDate?: string;
      packageDetails: string;
      itemsCount?: number;
      originalPrice?: number;
      paidAmount?: number;
      currentStageNumber?: number;
      notes?: string;
    }>
  >([]);
  const [showMultiCustomer, setShowMultiCustomer] = useState(false);

  // Modal UI state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  // Filtered customer list for search
  const filteredCustomers = savedCustomers.filter((c) => {
    if (!customerSearchQuery.trim()) return true;
    const q = customerSearchQuery.trim().toLowerCase();
    const cleanQ = q.replace(/[^\d]/g, '');
    const cleanPhone = c.phone.replace(/[^\d]/g, '');
    return (
      c.name.toLowerCase().includes(q) ||
      (cleanQ.length > 2 && cleanPhone.includes(cleanQ))
    );
  });

  // Calculate Total & Remaining Price dynamically
  const origPriceNum = Number(originalOrderPrice) || 0;
  const commNum = Number(commissionAmount) || 0;
  const shipNum = Number(shippingCostAmount) || 0;
  const customsNum = Number(customsAmount) || 0;
  const discountNum = Number(discountAmount) || 0;

  const totalCalculated = Math.max(0, origPriceNum + commNum + shipNum + customsNum - discountNum);
  const paidNum = Number(paidAmount) || 0;
  const remainingCalculated = Math.max(0, totalCalculated - paidNum);

  // Quick Customer Select Handler
  const handleSelectCustomer = (c: Customer) => {
    setSelectedCustomerId(c.id);
    setCustomerName(c.name);
    setPhone(c.phone);
    if (c.address) setDestination(c.address);
    setCustomerSearchQuery('');
  };

  const handleClearSelectedCustomer = () => {
    setSelectedCustomerId('');
    setCustomerName('');
    setPhone('');
    setCustomerSearchQuery('');
  };

  // Additional Customer Handlers
  const handleAddAdditionalCustomer = () => {
    setAdditionalCustomers([
      ...additionalCustomers,
      {
        name: '',
        phone: '',
        customerOrderNumber: '',
        orderLocation: destination || 'صنعاء، اليمن',
        shipmentSource: orderWebsite === 'متجر آخر' ? (customWebsite || 'SHEIN') : orderWebsite,
        orderDate: todayDateStr,
        packageDetails: '',
        itemsCount: 1,
        originalPrice: undefined,
        paidAmount: undefined,
        currentStageNumber: 1,
        notes: '',
      },
    ]);
  };

  const handleUpdateAdditionalCustomer = (index: number, field: string, val: any) => {
    const updated = [...additionalCustomers];
    let sanitizedVal = val;
    if (field === 'phone' && typeof val === 'string') {
      sanitizedVal = val.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString()).replace(/[^\d+]/g, '');
    }
    updated[index] = { ...updated[index], [field]: sanitizedVal };
    setAdditionalCustomers(updated);
  };

  const handleRemoveAdditionalCustomer = (index: number) => {
    setAdditionalCustomers(additionalCustomers.filter((_, i) => i !== index));
  };

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sharedTrackingNumber.trim()) {
      setError('يرجى التأكد من وجود رقم الشحنة (المشترك بين العملاء)');
      return;
    }

    if (!customerName.trim() || !phone.trim()) {
      setError('يرجى تحديد أو إدخال بيانات العميل (الاسم ورقم الهاتف)');
      return;
    }

    const effectiveWebsite = orderWebsite === 'متجر آخر' ? customWebsite.trim() || 'متجر آخر' : orderWebsite;

    // Filter valid additional customers with individual separate data
    const validAdditionalCustomers: ShipmentCustomer[] = additionalCustomers
      .filter(
        (c) =>
          c.name.trim() ||
          c.phone.trim() ||
          c.customerOrderNumber?.trim() ||
          c.packageDetails.trim() ||
          c.orderLocation?.trim()
      )
      .map((c, idx) => {
        const stageNum = c.currentStageNumber ? Number(c.currentStageNumber) : 1;
        const stageConf = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === stageNum) || DEFAULT_STAGE_CONFIG[0];
        const tot = c.originalPrice !== undefined && c.originalPrice !== null && (c.originalPrice as any) !== '' ? Number(c.originalPrice) : undefined;
        const paid = c.paidAmount !== undefined && c.paidAmount !== null && (c.paidAmount as any) !== '' ? Number(c.paidAmount) : undefined;
        const rem = tot !== undefined ? Math.max(0, tot - (paid || 0)) : undefined;
        return {
          id: `cust-sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
          name: c.name.trim() || (c.customerOrderNumber?.trim() ? `عميل #${c.customerOrderNumber.trim()}` : `عميل مشترك #${idx + 2}`),
          phone: c.phone.trim() || `77${Math.floor(1000000 + Math.random() * 9000000)}`,
          customerOrderNumber: c.customerOrderNumber?.trim() || undefined,
          orderLocation: c.orderLocation?.trim() || destination.trim() || undefined,
          deliveryAddress: c.orderLocation?.trim() || destination.trim() || undefined,
          shipmentSource: c.shipmentSource || effectiveWebsite,
          orderWebsite: c.shipmentSource || effectiveWebsite,
          orderDate: c.orderDate || todayDateStr,
          packageDetails: c.packageDetails?.trim() || undefined,
          itemsCount: c.itemsCount ? Number(c.itemsCount) : 1,
          currentStageNumber: stageNum,
          currentStage: stageConf.stageName,
          status: 'current',
          isDelivered: false,
          totalAmount: tot,
          originalOrderPrice: tot,
          paidAmount: paid,
          remainingAmount: rem,
          notes: c.notes?.trim() || undefined,
        };
      });

    try {
      setIsSubmitting(true);
      setError(null);

      await onAddOrder({
        trackingNumber: sharedTrackingNumber.trim(),
        customerId: selectedCustomerId || undefined,
        customerName: customerName.trim(),
        phone: phone.trim(),
        customerOrderNumber: customerOrderNumber.trim() || undefined,
        orderNumber: customerOrderNumber.trim() || sharedTrackingNumber.trim(),
        orderDate: orderDate.trim() || todayDateStr,
        orderWebsite: effectiveWebsite,
        piecesCount: piecesCount ? Number(piecesCount) : 1,
        // Financials
        originalOrderPrice: origPriceNum > 0 ? origPriceNum : undefined,
        commissionAmount: commNum > 0 ? commNum : undefined,
        shippingCostAmount: shipNum > 0 ? shipNum : undefined,
        customsAmount: customsNum > 0 ? customsNum : undefined,
        discountAmount: discountNum > 0 ? discountNum : undefined,
        totalAmount: totalCalculated > 0 ? totalCalculated : undefined,
        paidAmount: paidNum > 0 ? paidNum : undefined,
        remainingAmount: remainingCalculated > 0 ? remainingCalculated : 0,
        // Logistics & Multiple Customers
        additionalCustomers: validAdditionalCustomers,
        origin: origin.trim(),
        destination: destination.trim(),
        currentStageNumber,
        status,
        controlMode,
        notes: notes.trim(),
      });

      onClose();
    } catch (err: any) {
      setError(err.message || 'حدث خطأ أثناء حفظ الطلب والشحنة');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="w-full max-w-xl bg-white dark:bg-[#0B132B] rounded-3xl shadow-2xl overflow-hidden border border-slate-300 dark:border-[#C5A059]/30 flex flex-col max-h-[92dvh] my-auto transition-colors"
        >
          {/* Header (Exactly like user design: Navy bar with "إضافة طلب جديد" in center) */}
          <div className="px-6 py-4.5 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30 shrink-0">
            <button
              onClick={onClose}
              type="button"
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-base sm:text-lg font-black text-white text-center flex-1 pr-6">
              إضافة طلب جديد
            </h3>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-6">
            {error && (
              <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-bold text-center">
                {error}
              </div>
            )}

            {/* SECTION 1: بيانات العميل والطلب */}
            <div className="rounded-2xl border border-slate-200 dark:border-[#C5A059]/20 p-4 sm:p-5 bg-white dark:bg-[#132240] space-y-4 shadow-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-700">
                <h4 className="text-sm font-black text-[#1A3668] dark:text-[#C5A059]">
                  بيانات العميل والطلب
                </h4>
              </div>

              {/* 1.1 العميل (البحث + زر إضافة عميل) */}
              <div className="space-y-2">
                <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                  العميل
                </label>

                {/* Search Bar + Add Customer Button (Matching Screenshot Layout) */}
                <div className="flex items-center gap-2">
                  {onOpenAddCustomer && (
                    <button
                      type="button"
                      onClick={onOpenAddCustomer}
                      className="h-11 px-4 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs shrink-0 cursor-pointer shadow-xs transition-colors"
                    >
                      إضافة عميل
                    </button>
                  )}

                  <div className="relative flex-1">
                    <input
                      type="text"
                      value={customerSearchQuery}
                      onChange={(e) => setCustomerSearchQuery(e.target.value)}
                      placeholder="ابحث بالرقم أو الاسم أو الهاتف"
                      className="w-full h-11 px-3.5 text-center sm:text-right rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs sm:text-sm font-semibold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                {/* Dropdown: اختر العميل */}
                <div className="relative">
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        handleClearSelectedCustomer();
                        return;
                      }
                      const found = savedCustomers.find((c) => c.id === val || c.phone === val);
                      if (found) {
                        handleSelectCustomer(found);
                      }
                    }}
                    className="w-full h-11 px-3.5 pr-8 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs sm:text-sm font-bold text-center sm:text-right text-[#1A3668] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer appearance-none shadow-xs"
                  >
                    <option value="">
                      {customerName ? `${customerName} (${phone}) ✓` : 'اختر العميل'}
                    </option>
                    {filteredCustomers.map((c, idx) => (
                      <option key={`cust-opt-${c.id || c.phone}-${idx}`} value={c.id}>
                        {c.name} - {c.phone} {c.address ? `(${c.address})` : ''}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* If selected, display name / phone fields for confirmation or manual edit */}
                {(!selectedCustomerId || customerSearchQuery) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="اسم العميل (إذا لم يكن بالقائمة)"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#C5A059]"
                      />
                    </div>
                    <div>
                      <input
                        type="tel"
                        dir="ltr"
                        value={phone}
                        onChange={(e) => {
                          const sanitized = e.target.value
                            .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
                            .replace(/[^\d+]/g, '');
                          setPhone(sanitized);
                        }}
                        placeholder="رقم الهاتف (مثال: 782155547)"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#C5A059]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 1.2 رقم طلب العميل */}
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                  رقم طلب العميل
                </label>
                <input
                  type="text"
                  value={customerOrderNumber}
                  onChange={(e) => setCustomerOrderNumber(e.target.value)}
                  placeholder="مثال: #ORD-98231 أو رقم الطلب الداخلي"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs"
                />
              </div>

              {/* 1.3 رقم الشحنة (مشترك بين العملاء) */}
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                  رقم الشحنة (مشترك بين العملاء)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={sharedTrackingNumber}
                    onChange={(e) => setSharedTrackingNumber(e.target.value)}
                    dir="ltr"
                    placeholder="TS-2026-00000"
                    className="w-full h-11 px-3.5 pr-3.5 pl-10 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs font-mono"
                  />
                  <Package className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* 1.4 تاريخ الطلب */}
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                  تاريخ الطلب
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    dir="ltr"
                    placeholder="2026/09/22"
                    className="w-full h-11 px-3.5 text-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs font-mono"
                  />
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* 1.5 عدد القطع */}
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                  عدد القطع
                </label>
                <input
                  type="number"
                  min="1"
                  value={piecesCount}
                  onChange={(e) => setPiecesCount(e.target.value ? Number(e.target.value) : '')}
                  className="w-full h-11 px-3.5 text-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs"
                />
              </div>

              {/* 1.6 طلب من موقع */}
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                  طلب من موقع
                </label>
                <div className="relative">
                  <select
                    value={orderWebsite}
                    onChange={(e) => setOrderWebsite(e.target.value)}
                    className="w-full h-11 px-3.5 text-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs sm:text-sm font-black text-[#1A3668] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer appearance-none shadow-xs"
                  >
                    {POPULAR_WEBSITES.map((site) => (
                      <option key={site} value={site}>
                        {site}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {orderWebsite === 'متجر آخر' && (
                  <input
                    type="text"
                    value={customWebsite}
                    onChange={(e) => setCustomWebsite(e.target.value)}
                    placeholder="اكتب اسم المتجر أو الموقع..."
                    className="w-full h-10 px-3 mt-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                )}
              </div>
            </div>

            {/* SECTION 2: تفاصيل السعر (المبلغ الأصلي، العمولة، الشحن، الخ) */}
            <div className="rounded-2xl border border-slate-200 dark:border-[#C5A059]/20 p-4 sm:p-5 bg-white dark:bg-[#132240] space-y-4 shadow-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-700">
                <h4 className="text-sm font-black text-[#1A3668] dark:text-[#C5A059]">
                  تفاصيل السعر
                </h4>
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  (ريال يمني / دولار)
                </span>
              </div>

              {/* 2.1 قيمة الطلب الأصلية */}
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                  قيمة الطلب الأصلية
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={originalOrderPrice}
                  onChange={(e) => setOriginalOrderPrice(e.target.value ? Number(e.target.value) : '')}
                  placeholder="0.00"
                  className="w-full h-11 px-3.5 text-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs"
                />
              </div>

              {/* 2.2 العمولة والشحن في صف واحد */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                    العمولة
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={commissionAmount}
                    onChange={(e) => setCommissionAmount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="0.00"
                    className="w-full h-11 px-3 text-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                    تكلفة الشحن
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={shippingCostAmount}
                    onChange={(e) => setShippingCostAmount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="0.00"
                    className="w-full h-11 px-3 text-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs"
                  />
                </div>
              </div>

              {/* 2.3 الجمارك والخصم */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                    الجمارك / رسوم
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={customsAmount}
                    onChange={(e) => setCustomsAmount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="0.00"
                    className="w-full h-11 px-3 text-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-black text-[#1A3668] dark:text-[#C5A059] text-right">
                    الخصم (إن وجد)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="0.00"
                    className="w-full h-11 px-3 text-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059] shadow-xs"
                  />
                </div>
              </div>

              {/* 2.4 ملخص الإجمالي والمدفوع والمتبقي */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B132B] border border-slate-200 dark:border-slate-700/60 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-600 dark:text-slate-300">
                    المبلغ الإجمالي المحسوب:
                  </span>
                  <span className="font-black text-sm text-[#1A3668] dark:text-[#C5A059]">
                    {totalCalculated.toLocaleString()}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <div className="flex-1">
                    <label className="block text-[11px] font-bold text-[#1A3668] dark:text-[#C5A059] mb-1">
                      المبلغ المدفوع (مقدماً)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value ? Number(e.target.value) : '')}
                      placeholder="0.00"
                      className="w-full h-11 px-3 text-center rounded-xl border border-[#C5A059]/60 dark:border-[#C5A059]/50 bg-white dark:bg-[#132240] text-sm font-bold text-[#1A3668] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  <div className="flex-1">
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      المبلغ المتبقي للتحصيل
                    </label>
                    <div className="w-full h-11 flex items-center justify-center rounded-xl border border-[#C5A059]/40 bg-[#C5A059]/10 dark:bg-[#C5A059]/15 text-sm font-black text-[#1A3668] dark:text-[#E6C275]">
                      {remainingCalculated.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* SECTION 3: شحنة مشتركة / عملاء إضافيون (اختياري) */}
            <div className="rounded-2xl border border-slate-200 dark:border-[#C5A059]/20 p-4 sm:p-5 bg-white dark:bg-[#132240] space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#C5A059]" />
                  <span className="text-xs font-black text-[#1A3668] dark:text-white">
                    عملاء إضافيون لنفس الشحنة المشتركة (اختياري)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAddAdditionalCustomer}
                  className="px-2.5 py-1 rounded-lg bg-[#1A3668] hover:bg-[#132649] text-white text-[11px] font-bold flex items-center gap-1 border border-[#C5A059] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>إضافة عميل</span>
                </button>
              </div>

              {additionalCustomers.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                  {additionalCustomers.map((ac, idx) => {
                    const custTot = ac.originalPrice !== undefined && ac.originalPrice !== null && (ac.originalPrice as any) !== '' ? Number(ac.originalPrice) : null;
                    const custPaid = ac.paidAmount !== undefined && ac.paidAmount !== null && (ac.paidAmount as any) !== '' ? Number(ac.paidAmount) : 0;
                    const custRem = custTot !== null ? Math.max(0, custTot - custPaid) : null;

                    return (
                      <div
                        key={idx}
                        className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0B132B] border border-slate-200 dark:border-slate-700 space-y-3 text-xs"
                      >
                        {/* Header */}
                        <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                          <span className="font-black text-[#1A3668] dark:text-[#C5A059] flex items-center gap-1.5">
                            <span className="w-5 h-5 rounded-full bg-[#1A3668] text-white flex items-center justify-center text-[10px]">
                              {idx + 2}
                            </span>
                            <span>بيانات العميل المشترك #{idx + 2} (مستقلة بالكامل)</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveAdditionalCustomer(idx)}
                            className="text-red-500 hover:text-red-700 p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer transition-colors"
                            title="حذف هذا العميل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Row 1: Name, Phone, and Order Number */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              اسم العميل <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={ac.name}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'name', e.target.value)}
                              placeholder="اسم العميل"
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-bold text-[#1A3668] dark:text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              رقم الهاتف <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="tel"
                              dir="ltr"
                              value={ac.phone}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'phone', e.target.value)}
                              placeholder="مثال: 771234567"
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-bold text-[#1A3668] dark:text-white"
                            />
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-[11px] font-bold text-[#1A3668] dark:text-slate-300">
                                رقم طلب العميل
                              </label>
                              <button
                                type="button"
                                onClick={() => handleUpdateAdditionalCustomer(idx, 'customerOrderNumber', `ORD-${Math.floor(10000 + Math.random() * 90000)}`)}
                                className="text-[10px] text-[#C5A059] font-bold hover:underline"
                              >
                                ⚡ توليد
                              </button>
                            </div>
                            <input
                              type="text"
                              value={ac.customerOrderNumber || ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'customerOrderNumber', e.target.value)}
                              placeholder="مثال: #ORD-78912"
                              className="w-full h-8 px-2.5 rounded-lg border border-[#C5A059]/60 dark:border-[#C5A059]/40 bg-white dark:bg-[#132240] text-xs font-mono font-bold text-[#1A3668] dark:text-[#E6C275]"
                            />
                          </div>
                        </div>

                        {/* Row 2: Store / Website & City Destination */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              مصدر الشحنة / المتجر
                            </label>
                            <select
                              value={ac.shipmentSource || orderWebsite}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'shipmentSource', e.target.value)}
                              className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-bold text-[#1A3668] dark:text-white cursor-pointer"
                            >
                              {POPULAR_WEBSITES.map((site) => (
                                <option key={site} value={site}>
                                  🛍️ {site}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              مدينة / عنوان استلام هذا العميل
                            </label>
                            <input
                              type="text"
                              value={ac.orderLocation || ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'orderLocation', e.target.value)}
                              placeholder="مثال: صنعاء، عدن، تعز..."
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-bold text-[#1A3668] dark:text-white"
                            />
                            <div className="flex items-center gap-1 mt-1 flex-wrap">
                              {['صنعاء', 'عدن', 'تعز', 'حضرموت', 'إب'].map((city) => (
                                <button
                                  key={city}
                                  type="button"
                                  onClick={() => handleUpdateAdditionalCustomer(idx, 'orderLocation', `${city}، اليمن`)}
                                  className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-[#C5A059]/20 transition-colors"
                                >
                                  {city}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Row 3: Package Details, Items Count, and Start Stage */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              محتوى طرد هذا العميل
                            </label>
                            <input
                              type="text"
                              value={ac.packageDetails}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'packageDetails', e.target.value)}
                              placeholder="مثال: فستان وساعة وإكسسوارات"
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-semibold text-[#1A3668] dark:text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              عدد القطع
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={ac.itemsCount || ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'itemsCount', e.target.value ? Number(e.target.value) : undefined)}
                              placeholder="1"
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-bold text-center text-[#1A3668] dark:text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              مرحلة البداية لطرد العميل
                            </label>
                            <select
                              value={ac.currentStageNumber || 1}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'currentStageNumber', Number(e.target.value))}
                              className="w-full h-8 px-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-[11px] font-bold text-[#1A3668] dark:text-white cursor-pointer"
                            >
                              {DEFAULT_STAGE_CONFIG.map((s) => (
                                <option key={s.stageNumber} value={s.stageNumber}>
                                  م{s.stageNumber}: {s.stageName} {s.stageNumber === 1 ? '🌟(البداية)' : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Row 4: Pricing & Customer Notes */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              إجمالي المبلغ
                            </label>
                            <input
                              type="number"
                              min="0"
                              value={ac.originalPrice ?? ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'originalPrice', e.target.value ? Number(e.target.value) : '')}
                              placeholder="0.00"
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-bold text-center text-[#1A3668] dark:text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              المبلغ المدفوع
                            </label>
                            <input
                              type="number"
                              min="0"
                              value={ac.paidAmount ?? ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'paidAmount', e.target.value ? Number(e.target.value) : '')}
                              placeholder="0.00"
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-bold text-center text-[#1A3668] dark:text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              المتبقي تلقائياً
                            </label>
                            <div className="w-full h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center font-mono text-xs font-black text-rose-600 dark:text-rose-400">
                              {custRem !== null ? `${custRem.toLocaleString()} ر.س` : '—'}
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] dark:text-slate-300 mb-1">
                              ملاحظات خاصة بالعميل
                            </label>
                            <input
                              type="text"
                              value={ac.notes || ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'notes', e.target.value)}
                              placeholder="ملاحظة حول الطرد..."
                              className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#132240] text-xs font-semibold text-[#1A3668] dark:text-white"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SECTION 4: الملاحظات والوجهة (تفاصيل لوجستية سريعة) */}
            <div className="rounded-2xl border border-slate-200 dark:border-[#C5A059]/20 p-4 bg-white dark:bg-[#132240] space-y-3 shadow-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    الوجهة / عنوان التوصيل
                  </label>
                  <input
                    type="text"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="صنعاء، اليمن"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    المرحلة الابتدائية للطرد
                  </label>
                  <select
                    value={currentStageNumber}
                    onChange={(e) => setCurrentStageNumber(Number(e.target.value))}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-white"
                  >
                    {DEFAULT_STAGE_CONFIG.map((s) => (
                      <option key={s.stageNumber} value={s.stageNumber}>
                        م{s.stageNumber}: {s.stageName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  ملاحظات الطلب (تفاصيل المنتجات، المقاسات، ملاحظات العميل)
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="تفاصيل الطلب أو القطع..."
                  rows={2}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-base sm:text-xs font-semibold text-[#1A3668] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#C5A059]"
                />
              </div>
            </div>

            {/* Sticky Submit Buttons Toolbar */}
            <div className="sticky bottom-0 bg-white/95 dark:bg-[#0B132B]/95 backdrop-blur-md pt-3 pb-1 sm:pt-4 sm:pb-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 -mx-4 -mb-4 px-4 sm:-mx-6 sm:-mb-6 sm:px-6 z-10">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B132B] text-[#1A3668] dark:text-white font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors active:scale-95"
              >
                إلغاء
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 sm:flex-initial px-6 py-3 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white font-black text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer transition-colors border border-[#C5A059] active:scale-95"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#C5A059]" />
                    <span>جاري حفظ الطلب...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 text-[#C5A059]" />
                    <span>حفظ وإضافة الطلب</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
