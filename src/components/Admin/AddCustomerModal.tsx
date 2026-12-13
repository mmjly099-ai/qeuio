import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, UserPlus, Phone, MapPin, FileText, Check, Plus, Zap, CheckCircle2, Package, ShoppingBag } from 'lucide-react';
import { Customer, Shipment } from '../../types';
import { TrackingAPI } from '../../services/api';

interface AddCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCustomerAdded: (customer: Customer, targetShipmentId?: string) => void;
  activeShipments?: Shipment[];
}

export const AddCustomerModal: React.FC<AddCustomerModalProps> = ({
  isOpen,
  onClose,
  onCustomerAdded,
  activeShipments = [],
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [orderLocation, setOrderLocation] = useState('');
  const [address, setAddress] = useState('');
  const [shipmentSource, setShipmentSource] = useState('SHEIN');
  const [customSource, setCustomSource] = useState('');
  const [notes, setNotes] = useState('');
  const [targetShipmentId, setTargetShipmentId] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handlePhoneChange = (val: string) => {
    const normalized = val
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
      .replace(/[^\d+]/g, '');
    setPhone(normalized);
  };

  const handleSubmit = async (e?: React.FormEvent, keepOpen: boolean = false) => {
    if (e) e.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();

    if (!trimmedName || !trimmedPhone) {
      setFormError('يرجى إدخال اسم العميل ورقم هاتفه للبدء');
      return;
    }

    const cleanId = trimmedPhone.replace(/\D/g, '').slice(-6) || String(Date.now()).slice(-6);
    const effectiveSource = shipmentSource === 'متجر آخر' ? customSource.trim() || 'متجر آخر' : shipmentSource;

    const newCustomer: Customer = {
      id: `cust-${cleanId}`,
      name: trimmedName,
      phone: trimmedPhone,
      orderLocation: orderLocation.trim() || undefined,
      address: orderLocation.trim() || address.trim() || undefined,
      shipmentSource: effectiveSource,
      notes: notes.trim() || undefined,
      createdAt: new Date().toISOString(),
      totalShipments: targetShipmentId ? 1 : 0,
      totalAmount: 0,
      totalPaid: 0,
      totalRemaining: 0,
    };

    setIsSaving(true);
    try {
      // ⚡ 1. Save to database & stores
      const savedCustomer = await TrackingAPI.saveCustomer(newCustomer);

      // ⚡ 2. Propagate to parent state
      onCustomerAdded(savedCustomer, targetShipmentId || undefined);
      setToastMsg(`✓ تم حفظ العميل (${trimmedName}) بنجاح في النظام وقاعدة البيانات!`);

      setName('');
      setPhone('');
      setOrderLocation('');
      setAddress('');
      setShipmentSource('SHEIN');
      setCustomSource('');
      setNotes('');
      setTargetShipmentId('');

      if (keepOpen) {
        setTimeout(() => {
          nameInputRef.current?.focus();
        }, 50);
      } else {
        setTimeout(() => {
          onClose();
        }, 400);
      }
    } catch (err: any) {
      console.error('Error saving customer:', err);
      setFormError('تعذر حفظ العميل في الخادم، تم الاحتفاظ به محلياً');
      onCustomerAdded(newCustomer, targetShipmentId || undefined);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className="w-full max-w-lg bg-[#F3F4F6] rounded-3xl shadow-2xl border border-slate-300 overflow-hidden text-right"
        dir="rtl"
      >
        {/* Header */}
        <div className="p-5 sm:p-6 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center text-[#C5A059]">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black">إضافة عميل جديد</h3>
              <p className="text-xs text-white/70">تسجيل فوري وسريع في قاعدة بيانات ودليل العملاء</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Instant feedback notification */}
        <AnimatePresence>
          {formError && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="p-3 mx-5 mt-4 rounded-xl bg-red-100 dark:bg-red-950/60 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-bold flex items-center gap-2 shadow-xs"
            >
              <span>⚠️ {formError}</span>
            </motion.div>
          )}

          {toastMsg && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="p-3 mx-5 mt-4 rounded-xl bg-[#1A3668] border border-[#C5A059]/50 text-white text-xs font-bold flex items-center justify-between shadow-xs"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#C5A059] shrink-0" />
                <span>{toastMsg}</span>
              </div>
              <span className="text-[10px] text-[#1A3668] bg-[#C5A059] px-2 py-0.5 rounded-full font-black">
                محفوظ بالنظام ✓
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Form Body */}
        <form onSubmit={(e) => handleSubmit(e, false)} className="p-5 sm:p-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#1A3668] mb-1.5">
              اسم العميل <span className="text-red-500">*</span>
            </label>
            <input
              ref={nameInputRef}
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: سارة محمد أو شركة النور"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-300 text-sm font-semibold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#1A3668] mb-1.5 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>رقم الهاتف <span className="text-red-500">*</span></span>
            </label>
            <input
              type="tel"
              required
              dir="ltr"
              value={phone}
              onChange={(e) => handlePhoneChange(e.target.value)}
              placeholder="مثال: 782155547 أو 770000000"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-300 text-sm font-semibold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              يستخدم هذا الرقم لتتبع الشحنات وإصدار فواتير الاستلام فوراً
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#1A3668] mb-1.5 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>موقع الطلب والتسليم (المدينة / الحي / العنوان)</span>
            </label>
            <input
              type="text"
              value={orderLocation}
              onChange={(e) => {
                setOrderLocation(e.target.value);
                setAddress(e.target.value);
              }}
              placeholder="مثال: صنعاء - الأصبحي، أو عدن - المنصورة، أو شارع حدة"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-300 text-sm font-semibold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              يُسجل كموقع رئيسي لتسليم شحنات وطلبات العميل
            </p>
          </div>

          {/* Shipment Source (مصدر الشحنة مثل SHEIN, Temu, AliExpress) */}
          <div>
            <label className="block text-xs font-bold text-[#1A3668] mb-1.5 flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>مصدر الشحنة / المتجر (SHEIN, Temu, AliExpress, إلخ)</span>
            </label>
            <select
              value={shipmentSource}
              onChange={(e) => setShipmentSource(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-300 text-sm font-bold text-[#1A3668] focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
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

          <div>
            <label className="block text-xs font-bold text-[#1A3668] mb-1.5 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>ملاحظات إضافية (اختياري)</span>
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: عميل دائم VIP، يفضل التوصيل بالفترة المسائية"
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-slate-300 text-sm font-semibold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
            />
          </div>

          {/* Optional: Link to Active Shipment */}
          {activeShipments && activeShipments.length > 0 && (
            <div className="p-3 rounded-2xl bg-[#1A3668]/5 border border-[#1A3668]/15">
              <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>إرفاق هذا العميل بشحنة نشطة فوراً (اختياري):</span>
              </label>
              <select
                value={targetShipmentId}
                onChange={(e) => setTargetShipmentId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] cursor-pointer"
              >
                <option value="">-- حفظ في دليل العملاء فقط دون ربطه بشحنة الآن --</option>
                {activeShipments.map((s, sIdx) => (
                  <option key={`add-cust-ship-${s.id || 'ship'}-${sIdx}`} value={s.id}>
                    📦 {s.trackingNumber} — {s.customerName} ({s.currentStage})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#1A3668]/70 mt-1">
                عند اختيار شحنة، سيتم تسجيل العميل وتضمينه في قائمة عملاء الشحنة المجمعة تلقائياً.
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-300">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-[#1A3668] text-xs font-bold hover:bg-slate-200 cursor-pointer transition-colors disabled:opacity-50"
            >
              إلغاء
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={(e) => handleSubmit(e, true)}
                className="px-4 py-2.5 rounded-xl bg-[#C5A059] hover:bg-[#b5914a] text-[#1A3668] text-xs font-black shadow-xs flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
                title="حفظ العميل ومتابعة إضافة عميل آخر بسرعة"
              >
                <Plus className="w-4 h-4" />
                <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ وإضافة آخر ⚡'}</span>
              </button>

              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black shadow-md flex items-center gap-1.5 cursor-pointer transition-all border border-[#C5A059]/40 disabled:opacity-50"
              >
                <Check className="w-4 h-4 text-[#C5A059]" />
                <span>{isSaving ? 'جارٍ الحفظ بالنظام...' : 'تأكيد وحفظ العميل ✓'}</span>
              </button>
            </div>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
