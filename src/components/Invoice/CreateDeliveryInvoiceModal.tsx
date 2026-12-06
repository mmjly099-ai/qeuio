import React, { useState, useEffect, useRef } from 'react';
import {
  FileText,
  X,
  CheckCircle2,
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
  DollarSign,
  Eraser,
  Camera,
  Upload,
  Clock,
  Send,
  Lock,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Shipment,
  ShipmentCustomer,
  DeliveryInvoice,
  DeliveryAgent,
  PaymentMethod,
  PaymentStatus,
  AdminUser,
} from '../../types';
import { TrackingAPI } from '../../services/api';
import { DEFAULT_DELIVERY_AGENTS } from '../../data/initialData';

interface CreateDeliveryInvoiceModalProps {
  shipment: Shipment | null;
  targetCustomer?: ShipmentCustomer | null;
  currentUser?: AdminUser | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (invoice: DeliveryInvoice) => void;
}

export const CreateDeliveryInvoiceModal: React.FC<CreateDeliveryInvoiceModalProps> = ({
  shipment,
  targetCustomer,
  currentUser,
  isOpen,
  onClose,
  onSuccess,
}) => {
  // Form State
  const [agents, setAgents] = useState<DeliveryAgent[]>(DEFAULT_DELIVERY_AGENTS);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(DEFAULT_DELIVERY_AGENTS[0].id);
  const [customAgentName, setCustomAgentName] = useState<string>('');
  const [customAgentPhone, setCustomAgentPhone] = useState<string>('');

  // Selected customer from shipment (if multi-customer)
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');

  // Recipient details
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [deliveryLocation, setDeliveryLocation] = useState('');

  // Financials
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [paidAmount, setPaidAmount] = useState<number>(0);
  const [deliveryFee, setDeliveryFee] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isCorrection, setIsCorrection] = useState<boolean>(false);

  // Status & Feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Digital Signature Canvas
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasSignature, setHasSignature] = useState(false);

  // Proof file upload (Image or PDF)
  const [proofFile, setProofFile] = useState<string | null>(null);
  const [proofFileType, setProofFileType] = useState<'image' | 'pdf'>('image');
  const [proofFileName, setProofFileName] = useState<string>('');
  const [proofFileSize, setProofFileSize] = useState<number>(0);

  // Initialize agents
  useEffect(() => {
    TrackingAPI.getAgents().then((res) => {
      if (res && res.length > 0) {
        setAgents(res);
        setSelectedAgentId(res[0].id);
      }
    });
  }, []);

  // When shipment or targetCustomer changes, populate defaults
  useEffect(() => {
    if (!shipment) return;

    const customer = targetCustomer || (shipment.additionalCustomers && shipment.additionalCustomers.length > 0 ? shipment.additionalCustomers[0] : null);

    const initialTotal = customer?.totalAmount || shipment.totalAmount || 0;
    const initialPaid = customer?.paidAmount || shipment.paidAmount || initialTotal;
    const initialLocation = customer?.deliveryAddress || shipment.destination || 'صنعاء، اليمن';
    const initialName = customer?.name || shipment.clientName || 'عميل المتجر';
    const initialPhone = customer?.phone || shipment.phone || '';

    setTotalAmount(initialTotal);
    setPaidAmount(initialPaid);
    setRecipientName(initialName);
    setRecipientPhone(initialPhone);
    setDeliveryLocation(initialLocation);
    setSelectedCustomerId(customer?.id || '');

    if (shipment.status === 'completed' || shipment.deliveryInvoiceId) {
      setIsCorrection(true);
    } else {
      setIsCorrection(false);
    }
  }, [shipment, targetCustomer]);

  // Derived financial calculation
  const remainingAmount = Math.max(0, totalAmount - paidAmount);
  const paymentStatus: PaymentStatus =
    remainingAmount <= 0
      ? 'paid'
      : paidAmount > 0
      ? 'partial'
      : 'unpaid';

  // Digital Signature Pad Canvas Handling
  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    ctx.beginPath();
    ctx.moveTo(clientX - rect.left, clientY - rect.top);
    setIsDrawing(true);
    setHasSignature(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1A3668';
    ctx.lineTo(clientX - rect.left, clientY - rect.top);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignature(false);
  };

  // Handle file upload for Proof of Delivery (PDF or Image)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (!isPdf && !isImage) {
      setErrorMsg('يرجى اختيار ملف PDF أو صورة صالحة (JPG, PNG).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setProofFile(reader.result as string);
      setProofFileType(isPdf ? 'pdf' : 'image');
      setProofFileName(file.name);
      setProofFileSize(file.size);
    };
    reader.readAsDataURL(file);
  };

  // Submit invoice
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipment) return;
    setErrorMsg(null);

    // Validation
    if (!recipientName.trim()) {
      setErrorMsg('يرجى إدخال اسم المستلم');
      return;
    }
    if (!recipientPhone.trim()) {
      setErrorMsg('يرجى إدخال رقم هاتف المستلم');
      return;
    }

    // Selected Agent
    let agentName = '';
    let agentPhone = '';
    let agentId = selectedAgentId;

    if (selectedAgentId === 'custom') {
      if (!customAgentName.trim()) {
        setErrorMsg('يرجى إدخال اسم المندوب');
        return;
      }
      agentName = customAgentName.trim();
      agentPhone = customAgentPhone.trim() || '770000000';
    } else {
      const found = agents.find((a) => a.id === selectedAgentId);
      agentName = found?.name || 'مندوب تسليم Darp';
      agentPhone = found?.phone || '775112233';
    }

    // Capture signature data URL if signed
    let signatureImage: string | undefined = undefined;
    if (hasSignature && canvasRef.current) {
      signatureImage = canvasRef.current.toDataURL('image/png');
    }

    setIsSubmitting(true);

    try {
      const activeCust = shipment.additionalCustomers?.find((c) => c.id === selectedCustomerId);
      const customerName = activeCust?.name || shipment.clientName;
      const customerPhone = activeCust?.phone || shipment.phone;
      const customerAddress = activeCust?.deliveryAddress || shipment.destination;

      const payload = {
        shipmentId: shipment.id,
        trackingNumber: shipment.trackingNumber,
        orderId: shipment.orderId || `ORD-${shipment.id.substring(0, 6)}`,
        customerId: activeCust?.id || shipment.customerId || `cust-${customerPhone}`,
        customerName,
        customerPhone,
        customerAddress,
        recipientName: recipientName.trim(),
        recipientPhone: recipientPhone.trim(),
        deliveryLocation: deliveryLocation.trim() || customerAddress,
        agentId,
        agentName,
        agentPhone,
        packagesCount: shipment.piecesCount || 1,
        totalAmount,
        paidAmount,
        remainingAmount,
        deliveryFee,
        paymentMethod,
        paymentStatus,
        paymentReference: paymentReference.trim() || undefined,
        signatureImage,
        proofUrl: proofFile || undefined,
        proofPhoto: proofFileType === 'image' ? proofFile || undefined : undefined,
        proofPdf: proofFileType === 'pdf' ? proofFile || undefined : undefined,
        proofFileType,
        proofFileName: proofFileName || undefined,
        proofFileSize: proofFileSize || undefined,
        notes: notes.trim() || undefined,
        isCorrection,
        targetCustomerId: activeCust?.id,
      };

      const res = await TrackingAPI.createDeliveryInvoice(payload, {
        id: currentUser?.id || 'admin-1',
        name: currentUser?.name || agentName,
      });

      if (res.success && res.invoice) {
        onSuccess(res.invoice);
        onClose();
      } else {
        setErrorMsg(res.error || 'فشل إصدار الفاتورة. يرجى مراجعة البيانات.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'حدث خطأ أثناء حفظ الفاتورة.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen || !shipment) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-2xl bg-white dark:bg-[#132240] rounded-3xl shadow-2xl border border-slate-200 dark:border-[#C5A059]/30 overflow-hidden my-auto max-h-[92dvh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-[#1A3668] to-[#254685] text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-black">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black">إصدار فاتورة تسليم الطلب</h3>
              <p className="text-[11px] text-slate-200 font-mono" dir="ltr">{shipment.trackingNumber}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-white/10 text-white/80 hover:text-white transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5 flex-1 max-h-[80dvh] overflow-y-auto text-slate-800 dark:text-slate-100">
          
          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* If already delivered warning */}
          {shipment.status === 'completed' && (
            <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2">
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <span className="font-bold">تنبيه:</span> هذه الشحنة تم تسليمها مسبقاً. سيتم تسجيل هذه الفاتورة كتعديل أو تصحيح إداري للمستند.
              </div>
            </div>
          )}

          {/* Multi-customer selection if shipment is consolidated */}
          {shipment.additionalCustomers && shipment.additionalCustomers.length > 1 && (
            <div className="p-3.5 rounded-2xl bg-[#1A3668]/5 dark:bg-slate-800/50 border border-[#1A3668]/10 dark:border-slate-700 space-y-2">
              <label className="text-xs font-black text-[#1A3668] dark:text-[#E6C275] block">
                هذه شحنة مجمعة، اختر العميل المستلم لهذه الفاتورة:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {shipment.additionalCustomers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId(c.id);
                      setRecipientName(c.name);
                      setRecipientPhone(c.phone);
                      setDeliveryLocation(c.deliveryAddress);
                      setTotalAmount(c.totalAmount || 0);
                      setPaidAmount(c.paidAmount || c.totalAmount || 0);
                    }}
                    className={`p-2.5 rounded-xl text-right text-xs border transition-all cursor-pointer ${
                      selectedCustomerId === c.id
                        ? 'bg-[#1A3668] text-white border-[#1A3668] shadow-sm'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="font-bold">{c.name}</div>
                    <div className="text-[11px] opacity-80 font-mono" dir="ltr">{c.phone}</div>
                    <div className="text-[10px] mt-1 font-semibold">{c.totalAmount?.toLocaleString()} ريال</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Section 1: Delivery Agent Selection */}
          <div className="space-y-2">
            <label className="text-xs font-black text-[#1A3668] dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#C5A059]" />
              <span>مندوب التوصيل المسؤول عن التسليم:</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {agents.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => setSelectedAgentId(agent.id)}
                  className={`p-2.5 rounded-xl text-right text-xs border transition-all cursor-pointer ${
                    selectedAgentId === agent.id
                      ? 'bg-[#1A3668] text-white border-[#1A3668] shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <div className="font-bold">{agent.name}</div>
                  <div className="text-[10px] opacity-80 font-mono" dir="ltr">{agent.phone}</div>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelectedAgentId('custom')}
                className={`p-2.5 rounded-xl text-center text-xs border transition-all cursor-pointer ${
                  selectedAgentId === 'custom'
                    ? 'bg-[#1A3668] text-white border-[#1A3668] shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                }`}
              >
                <div className="font-bold">+ مندوب آخر / مخصص</div>
                <div className="text-[10px] opacity-80">إدخال يدوي</div>
              </button>
            </div>

            {selectedAgentId === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <div>
                  <label className="text-[11px] text-slate-500 font-bold block mb-1">اسم المندوب:</label>
                  <input
                    type="text"
                    value={customAgentName}
                    onChange={(e) => setCustomAgentName(e.target.value)}
                    placeholder="مثال: يحيى المطري"
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 font-bold block mb-1">هاتف المندوب:</label>
                  <input
                    type="tel"
                    value={customAgentPhone}
                    onChange={(e) => setCustomAgentPhone(e.target.value)}
                    placeholder="770000000"
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    dir="ltr"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Recipient Information */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <h4 className="text-xs font-black text-[#1A3668] dark:text-[#E6C275] flex items-center gap-1.5">
              <User className="w-4 h-4 text-[#C5A059]" />
              <span>بيانات المستلم الفعلي وموقع التسليم</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                  اسم المستلم الفعلي:
                </label>
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
                  required
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                  رقم هاتف المستلم:
                </label>
                <input
                  type="tel"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono font-bold"
                  dir="ltr"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                مكان أو عنوان التسليم الفعلي:
              </label>
              <input
                type="text"
                value={deliveryLocation}
                onChange={(e) => setDeliveryLocation(e.target.value)}
                placeholder="صنعاء، الستين، جوار ..."
                className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
          </div>

          {/* Section 3: Financials & Payment Method */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <h4 className="text-xs font-black text-[#1A3668] dark:text-[#E6C275] flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#C5A059]" />
                <span>البيانات المالية والتحصيل</span>
              </div>
              <span className="text-[10px] text-slate-400 font-normal">العملة: ريال يمني (YER)</span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                  إجمالي قيمة الطلب:
                </label>
                <input
                  type="number"
                  min="0"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(Number(e.target.value) || 0)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
                  required
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                  المبلغ المسدد / المحصل:
                </label>
                <input
                  type="number"
                  min="0"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(Number(e.target.value) || 0)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-emerald-600"
                  required
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                  المتبقي (تلقائي):
                </label>
                <div className={`h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center text-xs font-black ${remainingAmount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {remainingAmount.toLocaleString()} ريال
                </div>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div className="space-y-1.5 pt-1">
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block">
                طريقة السداد:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'cash', label: '💵 نقداً (Cash)' },
                  { id: 'wallet', label: '📱 محفظة (جوالي/كاش)' },
                  { id: 'bank_transfer', label: '🏦 تحويل / إيداع' },
                  { id: 'pos', label: '💳 بطاقة / صراف' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMethod(m.id as PaymentMethod)}
                    className={`py-2 px-2.5 rounded-xl text-center text-xs font-bold border transition-all cursor-pointer ${
                      paymentMethod === m.id
                        ? 'bg-[#1A3668] text-white border-[#1A3668] shadow-xs'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {paymentMethod !== 'cash' && (
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                  رقم الحوالة أو السند المرجعي:
                </label>
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="مثال: حوالة الكريمي 12345678"
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                />
              </div>
            )}
          </div>

          {/* Section 4: Digital Signature Canvas */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black text-[#1A3668] dark:text-[#E6C275] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#C5A059]" />
                <span>توقيع المستلم (Touch Signature):</span>
              </label>
              {hasSignature && (
                <button
                  type="button"
                  onClick={clearSignature}
                  className="text-[11px] text-rose-500 hover:text-rose-600 flex items-center gap-1 cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>مسح التوقيع</span>
                </button>
              )}
            </div>

            <div className="relative rounded-2xl border-2 border-dashed border-slate-300 dark:border-[#C5A059]/40 bg-white dark:bg-[#0B132B] overflow-hidden touch-none">
              <canvas
                ref={canvasRef}
                width={500}
                height={120}
                className="w-full h-28 cursor-crosshair"
                onMouseDown={startDrawing}
                onMouseMove={draw}
                onMouseUp={stopDrawing}
                onMouseLeave={stopDrawing}
                onTouchStart={startDrawing}
                onTouchMove={draw}
                onTouchEnd={stopDrawing}
              />
              {!hasSignature && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-400 text-xs">
                  وقع هنا بإصبعك أو بالفأرة للاستلام ✍️
                </div>
              )}
            </div>
          </div>

          {/* Section 5: Proof File (PDF or Image) & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  فاتورة تسليم الطلب (ملف PDF أو صورة):
                </label>
                {proofFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setProofFile(null);
                      setProofFileName('');
                      setProofFileSize(0);
                    }}
                    className="text-[10px] text-rose-500 hover:text-rose-600 font-bold cursor-pointer"
                  >
                    حذف الملف
                  </button>
                )}
              </div>
              <label className="h-20 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex flex-col items-center justify-center gap-1 cursor-pointer hover:bg-slate-100 transition-all overflow-hidden relative p-2 text-center">
                {proofFile ? (
                  proofFileType === 'pdf' ? (
                    <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                      <FileText className="w-5 h-5 shrink-0" />
                      <div className="text-right">
                        <span className="text-[11px] font-bold block truncate max-w-[170px] text-slate-800 dark:text-slate-200">
                          {proofFileName || 'فاتورة-الطلب.pdf'}
                        </span>
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                          ✓ تم إرفاق ملف PDF
                        </span>
                      </div>
                    </div>
                  ) : (
                    <img src={proofFile} alt="فاتورة تسليم الطلب" className="w-full h-full object-contain" />
                  )
                ) : (
                  <>
                    <div className="flex items-center gap-1 text-slate-400">
                      <FileText className="w-4 h-4 text-rose-500" />
                      <Camera className="w-4 h-4 text-emerald-500" />
                    </div>
                    <span className="text-[10px] text-slate-600 dark:text-slate-400 font-medium">
                      رفع ملف PDF أو التقاط صورة الفاتورة
                    </span>
                  </>
                )}
                <input
                  type="file"
                  accept="application/pdf,.pdf,image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1">
                ملاحظات التسليم:
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder="أي ملاحظات خاصة بالتسليم أو حالة الطرد..."
                className="w-full p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs resize-none"
              />
            </div>
          </div>

          {/* Bottom Actions */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 text-xs font-bold transition-all cursor-pointer"
            >
              إلغاء
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#1A3668] to-[#244b91] hover:from-[#20407a] hover:to-[#2e5aa6] text-white text-xs font-black shadow-md transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />
              <span>{isSubmitting ? 'جارٍ إصدار الفاتورة...' : 'اعتماد وتسليم الطلب رسمياً'}</span>
            </button>
          </div>

        </form>
      </motion.div>
    </div>
  );
};
