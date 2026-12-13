import React, { useState } from 'react';
import { Plus, X, Package, User, Phone, MapPin, Calendar, Clock, Sliders, FileText, Loader2, Sparkles, Users, Trash2, Zap } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ControlMode, Shipment, ShipmentStatus, ShipmentCustomer, Customer } from '../../types';
import { DEFAULT_STAGE_CONFIG } from '../../data/initialData';

interface AddShipmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddShipment: (data: any) => Promise<void>;
  savedCustomers?: Customer[];
}

export const AddShipmentModal: React.FC<AddShipmentModalProps> = ({
  isOpen,
  onClose,
  onAddShipment,
  savedCustomers = [],
}) => {
  const [trackingNumber, setTrackingNumber] = useState(`TS-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [shipmentSource, setShipmentSource] = useState('SHEIN');
  const [customSource, setCustomSource] = useState('');
  const [additionalCustomers, setAdditionalCustomers] = useState<Array<{
    name: string;
    phone: string;
    customerOrderNumber: string;
    orderLocation: string;
    shipmentSource: string;
    customSource?: string;
    orderDate: string;
    packageDetails: string;
    itemsCount?: number;
    totalAmount?: number | '';
    paidAmount?: number | '';
    currentStageNumber?: number;
    notes?: string;
  }>>([]);
  const [showMultiCustomer, setShowMultiCustomer] = useState(false);
  const [primaryOrderNumber, setPrimaryOrderNumber] = useState('');
  const [primaryTotalAmount, setPrimaryTotalAmount] = useState<number | ''>('');
  const [primaryPaidAmount, setPrimaryPaidAmount] = useState<number | ''>('');
  const [piecesCount, setPiecesCount] = useState<number | ''>(1);
  const [origin, setOrigin] = useState('Shenzhen, China');
  const [destination, setDestination] = useState('صنعاء، اليمن');
  const [currentStageNumber, setCurrentStageNumber] = useState<number>(1);
  const [status, setStatus] = useState<ShipmentStatus>('current');
  const [controlMode, setControlMode] = useState<ControlMode>('automatic');
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const getTodayStr = () => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}/${mm}/${dd}`;
  };

  const handleAddAdditionalCustomer = () => {
    setAdditionalCustomers([
      ...additionalCustomers,
      {
        name: '',
        phone: '',
        customerOrderNumber: '',
        orderLocation: destination || 'صنعاء، اليمن',
        shipmentSource: 'SHEIN',
        customSource: '',
        orderDate: getTodayStr(),
        packageDetails: '',
        itemsCount: 1,
        totalAmount: '',
        paidAmount: '',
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackingNumber.trim() || !customerName.trim() || !phone.trim()) {
      setError('يرجى تعبئة جميع الحقول الإلزامية');
      return;
    }

    const todayStr = getTodayStr();

    // Filter valid additional customers - each with their full separate dataset
    const validAdditionalCustomers: ShipmentCustomer[] = additionalCustomers
      .filter(
        (c) =>
          c.name.trim() ||
          c.phone.trim() ||
          c.customerOrderNumber?.trim() ||
          c.packageDetails?.trim() ||
          c.orderLocation?.trim()
      )
      .map((c, idx) => {
        const stageNum = c.currentStageNumber ? Number(c.currentStageNumber) : 1;
        const stageConf = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === stageNum) || DEFAULT_STAGE_CONFIG[0];
        const src = c.shipmentSource === 'متجر آخر' ? (c.customSource?.trim() || 'متجر آخر') : (c.shipmentSource || 'SHEIN');
        const tot = c.totalAmount !== '' && c.totalAmount !== undefined ? Number(c.totalAmount) : undefined;
        const paid = c.paidAmount !== '' && c.paidAmount !== undefined ? Number(c.paidAmount) : undefined;
        const rem = tot !== undefined ? Math.max(0, tot - (paid || 0)) : undefined;

        return {
          id: `cust-sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
          name: c.name.trim() || (c.customerOrderNumber?.trim() ? `عميل #${c.customerOrderNumber}` : `عميل مشترك #${idx + 2}`),
          phone: c.phone.trim() || `77${Math.floor(1000000 + Math.random() * 9000000)}`,
          customerOrderNumber: c.customerOrderNumber?.trim() || undefined,
          orderLocation: c.orderLocation?.trim() || destination.trim() || undefined,
          deliveryAddress: c.orderLocation?.trim() || destination.trim() || undefined,
          shipmentSource: src,
          orderWebsite: src,
          orderDate: c.orderDate?.trim() || todayStr,
          packageDetails: c.packageDetails?.trim() || undefined,
          itemsCount: c.itemsCount ? Number(c.itemsCount) : 1,
          totalAmount: tot,
          originalOrderPrice: tot,
          paidAmount: paid,
          remainingAmount: rem,
          currentStageNumber: stageNum,
          currentStage: stageConf.stageName,
          status: 'current',
          isDelivered: false,
          notes: c.notes?.trim() || undefined,
        };
      });

    try {
      setIsLoading(true);
      setError(null);

      const effectiveSource = shipmentSource === 'متجر آخر' ? customSource.trim() || 'متجر آخر' : shipmentSource;
      const primTot = primaryTotalAmount !== '' ? Number(primaryTotalAmount) : undefined;
      const primPaid = primaryPaidAmount !== '' ? Number(primaryPaidAmount) : undefined;
      const primRem = primTot !== undefined ? Math.max(0, primTot - (primPaid || 0)) : undefined;

      await onAddShipment({
        trackingNumber: trackingNumber.trim(),
        customerName: customerName.trim(),
        phone: phone.trim(),
        customerOrderNumber: primaryOrderNumber.trim() || undefined,
        orderLocation: destination.trim() || undefined,
        orderDate: todayStr,
        shipmentSource: effectiveSource,
        orderWebsite: effectiveSource,
        piecesCount: piecesCount ? Number(piecesCount) : undefined,
        totalAmount: primTot,
        paidAmount: primPaid,
        remainingAmount: primRem,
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
      setError(err.message || 'حدث خطأ أثناء إضافة الشحنة');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="w-full max-w-2xl bg-[#F3F4F6] rounded-3xl shadow-2xl overflow-hidden border border-slate-300 flex flex-col max-h-[90dvh] transition-colors"
        >
          {/* Header */}
          <div className="p-5 sm:p-6 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] font-black shadow-xs">
                <Plus className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">إضافة شحنة جديدة</h3>
                <p className="text-xs text-slate-200">
                  تسجيل بوليصة شحن وتوليد المراحل اللوجستية التلقائية
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
            {error && (
              <div className="p-3.5 rounded-2xl bg-white border border-red-300 text-red-700 text-xs font-semibold">
                {error}
              </div>
            )}

            {/* Quick Select from Saved Customers */}
            {savedCustomers && savedCustomers.length > 0 && (
              <div className="p-3 rounded-2xl bg-white border border-slate-300 flex flex-col sm:flex-row items-start sm:items-center gap-2.5 shadow-xs">
                <span className="text-xs font-black text-[#1A3668] flex items-center gap-1.5 shrink-0">
                  <Zap className="w-4 h-4 text-[#C5A059] fill-current" />
                  <span>اختيار سريع من سجل العملاء:</span>
                </span>
                <select
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const found = savedCustomers.find((c) => c.phone === e.target.value);
                    if (found) {
                      setCustomerName(found.name);
                      setPhone(found.phone);
                      if (found.address) setDestination(found.address);
                    }
                  }}
                  className="flex-1 w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] cursor-pointer shadow-xs focus:ring-2 focus:ring-[#C5A059]"
                >
                  <option value="">-- اضغط لاختيار عميل مسجل لتعبئة اسمه ورقمه وعنوانه فوراً ⚡ --</option>
                  {savedCustomers.map((sc, idx) => (
                    <option key={`sc-opt-${sc.id || sc.phone}-${idx}`} value={sc.phone}>
                      {sc.name} ({sc.phone}) {sc.address ? `• ${sc.address}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              
              {/* Tracking Number */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  رقم الشحنة <span className="text-[#C5A059]">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={trackingNumber}
                    onChange={(e) => setTrackingNumber(e.target.value)}
                    dir="ltr"
                    placeholder="TS-2026-00000"
                    className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white border border-slate-300 text-sm font-bold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                  <Package className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              {/* Customer Name */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  اسم العميل <span className="text-[#C5A059]">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="اسم العميل الكريم"
                    className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white border border-slate-300 text-sm font-bold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                  <User className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              {/* Customer Phone */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  رقم الهاتف (للتتبع والتحقق) <span className="text-[#C5A059]">*</span>
                </label>
                <div className="relative">
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    dir="ltr"
                    placeholder="0500000000 أو 770000000"
                    className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white border border-slate-300 text-sm font-bold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                  <Phone className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              {/* Shipment Source (مصدر الشحنة مثل SHEIN, Temu, AliExpress) */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  مصدر الشحنة / المتجر
                </label>
                <select
                  value={shipmentSource}
                  onChange={(e) => setShipmentSource(e.target.value)}
                  className="w-full h-11 px-3.5 text-right rounded-2xl bg-white border border-slate-300 text-xs sm:text-sm font-bold text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
                >
                  <option value="SHEIN">🛍️ SHEIN</option>
                  <option value="Temu">🛍️ Temu</option>
                  <option value="AliExpress">🛍️ AliExpress</option>
                  <option value="Amazon">🛍️ Amazon</option>
                  <option value="Trendyol">🛍️ Trendyol</option>
                  <option value="Zara">🛍️ Zara</option>
                  <option value="Taobao">🛍️ Taobao</option>
                  <option value="Noon">🛍️ Noon</option>
                  <option value="iHerb">🛍️ iHerb</option>
                  <option value="متجر آخر">🛍️ متجر آخر / مخصص</option>
                </select>
                {shipmentSource === 'متجر آخر' && (
                  <input
                    type="text"
                    value={customSource}
                    onChange={(e) => setCustomSource(e.target.value)}
                    placeholder="اكتب اسم المتجر أو المصدر..."
                    className="w-full h-10 px-3 mt-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                )}
              </div>

              {/* Pieces Count (عدد القطع للشحنة) */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  عدد القطع (إجمالي الشحنة)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="1"
                    value={piecesCount}
                    onChange={(e) => setPiecesCount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="مثال: 5 قطع"
                    className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white border border-slate-300 text-sm font-bold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                  <Package className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

            </div>

              {/* Primary Customer Order Number & Accounting */}
              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-2xl bg-white border border-slate-300 shadow-2xs">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-[#1A3668]">
                      رقم الطلب الخاص بالعميل الرئيسي
                    </label>
                    <button
                      type="button"
                      onClick={() => setPrimaryOrderNumber(`ORD-${Math.floor(10000 + Math.random() * 90000)}`)}
                      className="text-[10px] text-[#C5A059] font-black hover:underline cursor-pointer"
                    >
                      ⚡ توليد كود
                    </button>
                  </div>
                  <input
                    type="text"
                    value={primaryOrderNumber}
                    onChange={(e) => setPrimaryOrderNumber(e.target.value)}
                    dir="ltr"
                    className="w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-mono font-bold text-[#1A3668]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                    إجمالي المبلغ (العميل الرئيسي)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={primaryTotalAmount}
                    onChange={(e) => setPrimaryTotalAmount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="0.00 ر.س"
                    className="w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                    المدفوع مقدماً
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={primaryPaidAmount}
                    onChange={(e) => setPrimaryPaidAmount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="0.00 ر.س"
                    className="w-full h-9 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668]"
                  />
                </div>
              </div>

            {/* Consolidated Shipment / Multiple Customers Section */}
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-300 space-y-3.5 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#1A3668] border border-[#C5A059]/40 flex items-center justify-center text-[#C5A059] shadow-xs">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-black text-[#1A3668] flex items-center gap-1.5">
                      <span>شحنة مجمعة — بيانات مستقلة لكل عميل</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#C5A059]/20 text-[#1A3668] border border-[#C5A059]/40 font-bold">
                        {additionalCustomers.length} عملاء إضافيين
                      </span>
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      كل عميل يحصل على متجره ورقم طلبه ومدينته ومبلغه ومرحلته المستقلة تماماً
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAddAdditionalCustomer}
                  className="px-3.5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-xs cursor-pointer border border-[#C5A059] transition-all active:scale-95"
                >
                  <Plus className="w-4 h-4 text-[#C5A059]" />
                  <span>➕ إضافة عميل مستقل للشحنة</span>
                </button>
              </div>

              {additionalCustomers.length > 0 && (
                <div className="space-y-4 pt-3 border-t border-slate-200">
                  {additionalCustomers.map((cust, idx) => {
                    const custRem = cust.totalAmount !== '' && cust.totalAmount !== undefined
                      ? Math.max(0, Number(cust.totalAmount) - (Number(cust.paidAmount) || 0))
                      : null;

                    return (
                      <div
                        key={idx}
                        className="p-4 rounded-2xl bg-[#F8FAFC] border-2 border-slate-200 hover:border-[#C5A059]/60 transition-all space-y-3 relative shadow-xs"
                      >
                        {/* Top Header of Customer Card */}
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="w-6 h-6 rounded-lg bg-[#1A3668] text-white text-xs font-black flex items-center justify-center shadow-xs">
                              {idx + 2}
                            </span>
                            <span className="text-xs font-black text-[#1A3668]">
                              العميل الإضافي #{idx + 2} {cust.name ? `(${cust.name})` : ''}
                            </span>
                            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#C5A059]/20 text-[#1A3668] border border-[#C5A059]/40" dir="ltr">
                              {cust.customerOrderNumber || '—'}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleUpdateAdditionalCustomer(idx, 'customerOrderNumber', `ORD-${Math.floor(10000 + Math.random() * 90000)}`)}
                              className="text-[10px] text-[#C5A059] font-black hover:underline cursor-pointer flex items-center gap-0.5"
                              title="توليد كود طلب جديد"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>كود جديد</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveAdditionalCustomer(idx)}
                              className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="حذف هذا العميل"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Quick Saved Customer Fill */}
                        {savedCustomers && savedCustomers.length > 0 && (
                          <div className="flex items-center gap-2 bg-white p-2 rounded-xl border border-slate-200">
                            <span className="text-[10px] font-bold text-slate-500 shrink-0">اختيار مسجل:</span>
                            <select
                              onChange={(e) => {
                                if (!e.target.value) return;
                                const found = savedCustomers.find((c) => c.phone === e.target.value);
                                if (found) {
                                  handleUpdateAdditionalCustomer(idx, 'name', found.name);
                                  handleUpdateAdditionalCustomer(idx, 'phone', found.phone);
                                  if (found.address) handleUpdateAdditionalCustomer(idx, 'orderLocation', found.address);
                                  if (found.shipmentSource) handleUpdateAdditionalCustomer(idx, 'shipmentSource', found.shipmentSource);
                                }
                              }}
                              className="flex-1 h-7 px-2 rounded-lg bg-[#F8FAFC] border border-slate-200 text-[11px] font-bold text-[#1A3668]"
                            >
                              <option value="">-- اضغط لاختيار عميل مسجل لتعبئة بياناته فوراً ⚡ --</option>
                              {savedCustomers.map((sc, scIdx) => (
                                <option key={`sub-sc-opt-${sc.id || sc.phone}-${scIdx}`} value={sc.phone}>
                                  {sc.name} ({sc.phone}) {sc.address ? `• ${sc.address}` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {/* Row 1: Name, Phone, and Customer Order Number */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              اسم العميل <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={cust.name}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'name', e.target.value)}
                              placeholder="الاسم الكامل"
                              className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059]"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              رقم الهاتف للتتبع <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="tel"
                              required
                              dir="ltr"
                              value={cust.phone}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'phone', e.target.value)}
                              placeholder="770000000"
                              className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-mono font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059]"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              رقم الطلب الخاص بالعميل
                            </label>
                            <input
                              type="text"
                              dir="ltr"
                              value={cust.customerOrderNumber}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'customerOrderNumber', e.target.value)}
                              placeholder="ORD-XXXXX"
                              className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-mono font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059]"
                            />
                          </div>
                        </div>

                        {/* Row 2: Customer Store & Location */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {/* Store / Source */}
                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              متجر / مصدر طلب هذا العميل
                            </label>
                            <div className="space-y-1.5">
                              <select
                                value={cust.shipmentSource}
                                onChange={(e) => handleUpdateAdditionalCustomer(idx, 'shipmentSource', e.target.value)}
                                className="w-full h-8 px-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668]"
                              >
                                <option value="SHEIN">🛍️ SHEIN</option>
                                <option value="Temu">🛍️ Temu</option>
                                <option value="AliExpress">🛍️ AliExpress</option>
                                <option value="Amazon">🛍️ Amazon</option>
                                <option value="Trendyol">🛍️ Trendyol</option>
                                <option value="Zara">🛍️ Zara</option>
                                <option value="Noon">🛍️ Noon</option>
                                <option value="Taobao">🛍️ Taobao</option>
                                <option value="iHerb">🛍️ iHerb</option>
                                <option value="متجر آخر">🛍️ متجر آخر / مخصص</option>
                              </select>
                              {cust.shipmentSource === 'متجر آخر' && (
                                <input
                                  type="text"
                                  value={cust.customSource || ''}
                                  onChange={(e) => handleUpdateAdditionalCustomer(idx, 'customSource', e.target.value)}
                                  placeholder="اكتب اسم المتجر..."
                                  className="w-full h-7 px-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668]"
                                />
                              )}
                            </div>
                          </div>

                          {/* Customer Location */}
                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              موقع / مدينة استلام العميل
                            </label>
                            <div className="space-y-1">
                              <input
                                type="text"
                                value={cust.orderLocation}
                                onChange={(e) => handleUpdateAdditionalCustomer(idx, 'orderLocation', e.target.value)}
                                placeholder="مثال: صنعاء، شارع الستين"
                                className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668]"
                              />
                              <div className="flex flex-wrap gap-1">
                                {['صنعاء', 'عدن', 'تعز', 'حضرموت', 'إب', 'الحديدة'].map((city) => (
                                  <button
                                    key={city}
                                    type="button"
                                    onClick={() => handleUpdateAdditionalCustomer(idx, 'orderLocation', `${city}، اليمن`)}
                                    className="px-1.5 py-0.5 rounded text-[10px] bg-slate-200 hover:bg-[#C5A059] hover:text-[#1A3668] text-slate-700 font-bold cursor-pointer"
                                  >
                                    {city}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Row 3: Package Details, Items Count, and Start Stage */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              محتوى طرد هذا العميل
                            </label>
                            <input
                              type="text"
                              value={cust.packageDetails}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'packageDetails', e.target.value)}
                              placeholder="مثال: فستان وساعة وإكسسوارات"
                              className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-[#1A3668]"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              عدد القطع
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={cust.itemsCount || ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'itemsCount', e.target.value ? Number(e.target.value) : undefined)}
                              placeholder="1"
                              className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668]"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              مرحلة البداية لطرد العميل
                            </label>
                            <select
                              value={cust.currentStageNumber || 1}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'currentStageNumber', Number(e.target.value))}
                              className="w-full h-8 px-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-[#1A3668]"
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
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1 border-t border-slate-200">
                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              إجمالي المبلغ
                            </label>
                            <input
                              type="number"
                              min="0"
                              value={cust.totalAmount || ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'totalAmount', e.target.value ? Number(e.target.value) : '')}
                              placeholder="0.00"
                              className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668]"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              المبلغ المدفوع
                            </label>
                            <input
                              type="number"
                              min="0"
                              value={cust.paidAmount || ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'paidAmount', e.target.value ? Number(e.target.value) : '')}
                              placeholder="0.00"
                              className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668]"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              المتبقي تلقائياً
                            </label>
                            <div className="w-full h-8 px-2.5 rounded-lg bg-slate-100 border border-slate-200 flex items-center font-mono text-xs font-black text-rose-600">
                              {custRem !== null ? `${custRem} ر.س` : '—'}
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                              ملاحظات العميل
                            </label>
                            <input
                              type="text"
                              value={cust.notes || ''}
                              onChange={(e) => handleUpdateAdditionalCustomer(idx, 'notes', e.target.value)}
                              placeholder="ملاحظة خاصة..."
                              className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-[#1A3668]"
                            />
                          </div>
                        </div>

                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

              {/* Origin */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  المصدر
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    placeholder="Shenzhen, China"
                    className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white border border-slate-300 text-sm font-semibold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                  <MapPin className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              {/* Destination */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  الوجهة النهائية
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="صنعاء، اليمن"
                    className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white border border-slate-300 text-sm font-semibold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                  <MapPin className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              {/* Current Stage Selection */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  المرحلة الابتدائية
                </label>
                <select
                  value={currentStageNumber}
                  onChange={(e) => setCurrentStageNumber(Number(e.target.value))}
                  className="w-full h-11 px-3.5 rounded-2xl bg-white border border-slate-300 text-sm font-bold text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                >
                  {DEFAULT_STAGE_CONFIG.map((s) => (
                    <option key={s.stageNumber} value={s.stageNumber}>
                      {s.stageNumber}. {s.stageName} ({s.location})
                    </option>
                  ))}
                </select>
              </div>

              {/* Status */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  حالة الشحنة
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ShipmentStatus)}
                  className="w-full h-11 px-3.5 rounded-2xl bg-white border border-slate-300 text-sm font-bold text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                >
                  <option value="current">قيد التتبع والتقدم (Current)</option>
                  <option value="completed">مكتملة ومُسلّمة (Completed)</option>
                  <option value="delayed">يوجد تأخير (Delayed)</option>
                  <option value="paused">متوقفة مؤقتاً (Paused)</option>
                </select>
              </div>

              {/* Control Mode */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                  نمط تقدم المراحل
                </label>
                <select
                  value={controlMode}
                  onChange={(e) => setControlMode(e.target.value as ControlMode)}
                  className="w-full h-11 px-3.5 rounded-2xl bg-white border border-slate-300 text-sm font-bold text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                >
                  <option value="automatic">تلقائي حسب المدة الزمنية (Automatic)</option>
                  <option value="manual">يدوي بقرار الإدارة (Manual)</option>
                  <option value="paused">موقوف مؤقتاً (Paused)</option>
                </select>
              </div>

            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-bold text-[#1A3668] mb-1.5 text-right">
                ملاحظات إضافية
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ملاحظات حول البضاعة، الوزن، تعليمات التغليف..."
                rows={2}
                className="w-full p-3 rounded-2xl bg-white border border-slate-300 text-sm font-medium text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
              />
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-300 flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C5A059]" />
                <span className="text-xs text-[#1A3668] font-bold">
                  سيقوم النظام تلقائياً بتوليد مسار Timeline كامل من 8 مراحل وتحديد الموعد المتوقع.
                </span>
              </div>
            </div>

            {/* Submit */}
            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-[#1A3668] font-bold text-xs hover:bg-[#F3F4F6] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isLoading}
                className="px-6 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white font-black text-xs shadow-md flex items-center gap-2 cursor-pointer transition-colors border border-[#C5A059]"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#C5A059]" />
                    <span>جاري الإضافة...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 text-[#C5A059]" />
                    <span>إضافة الشحنة</span>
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
