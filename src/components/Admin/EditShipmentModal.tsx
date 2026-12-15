import React, { useState, useEffect } from 'react';
import {
  Edit3,
  X,
  Package,
  User,
  Phone,
  MapPin,
  Loader2,
  Sliders,
  CheckCircle2,
  Users,
  Plus,
  Trash2,
  Clock,
  Calendar,
  DollarSign,
  AlertTriangle,
  Zap,
  Bell,
  FileText,
  Copy,
  Check,
  Building,
  Navigation,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ControlMode, Shipment, ShipmentStatus, ShipmentCustomer, ShipmentStage } from '../../types';
import { DEFAULT_STAGE_CONFIG } from '../../data/initialData';
import { copyToClipboard } from '../../utils/siteUrl';
import { buildCustomerStagesFromStageNumber } from '../../utils/stageEngine';

interface EditShipmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  shipment: Shipment | null;
  onUpdateShipment: (id: string, updates: Partial<Shipment>) => Promise<void>;
}

type TabType = 'basic' | 'logistics' | 'financial' | 'customers' | 'notes';

export const EditShipmentModal: React.FC<EditShipmentModalProps> = ({
  isOpen,
  onClose,
  shipment,
  onUpdateShipment,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('basic');
  
  // Basic info state
  const [trackingNumber, setTrackingNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [shipmentSource, setShipmentSource] = useState('SHEIN');
  const [customSource, setCustomSource] = useState('');
  const [customerOrderNumber, setCustomerOrderNumber] = useState('');
  const [piecesCount, setPiecesCount] = useState<number | ''>('');
  const [isExpedited, setIsExpedited] = useState(false);
  const [expediteReason, setExpediteReason] = useState('');

  // Logistics & Stages state
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [currentLocation, setCurrentLocation] = useState('');
  const [currentStageNumber, setCurrentStageNumber] = useState(1);
  const [currentStage, setCurrentStage] = useState('');
  const [syncStageToAllCustomers, setSyncStageToAllCustomers] = useState(false);
  const [status, setStatus] = useState<ShipmentStatus>('current');
  const [controlMode, setControlMode] = useState<ControlMode>('automatic');
  const [estimatedDelivery, setEstimatedDelivery] = useState('');
  const [createdAtDate, setCreatedAtDate] = useState('');

  // Financial state
  const [originalOrderPrice, setOriginalOrderPrice] = useState<number | ''>('');
  const [commissionAmount, setCommissionAmount] = useState<number | ''>('');
  const [shippingCostAmount, setShippingCostAmount] = useState<number | ''>('');
  const [customsAmount, setCustomsAmount] = useState<number | ''>('');
  const [discountAmount, setDiscountAmount] = useState<number | ''>('');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');

  // Consolidated Customers state
  const [additionalCustomers, setAdditionalCustomers] = useState<ShipmentCustomer[]>([]);

  // Notes & Notifications
  const [notes, setNotes] = useState('');
  const [silentNotifications, setSilentNotifications] = useState(false);

  // Status & error state
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedTracking, setCopiedTracking] = useState(false);

  useEffect(() => {
    setActiveTab('basic');
  }, [shipment?.id]);

  useEffect(() => {
    if (shipment && !isLoading) {
      setTrackingNumber(shipment.trackingNumber || '');
      setCustomerName(shipment.customerName || '');
      setPhone(shipment.phone || '');
      
      const src = shipment.shipmentSource || shipment.orderWebsite || 'SHEIN';
      if (['SHEIN', 'Temu', 'AliExpress', 'Amazon', 'Trendyol', 'Zara', 'Taobao', 'ASOS', 'Noon', 'iHerb'].includes(src)) {
        setShipmentSource(src);
        setCustomSource('');
      } else {
        setShipmentSource('متجر آخر');
        setCustomSource(src);
      }

      setCustomerOrderNumber(shipment.customerOrderNumber || shipment.orderNumber || '');
      setPiecesCount(shipment.piecesCount ?? '');
      setIsExpedited(Boolean(shipment.isExpedited));
      setExpediteReason(shipment.expediteReason || '');

      setOrigin(shipment.origin || '');
      setDestination(shipment.destination || '');
      setCurrentLocation(shipment.currentLocation || '');
      setCurrentStageNumber(shipment.currentStageNumber || 1);
      setCurrentStage(shipment.currentStage || 'تجهيز الطلب');
      setStatus(shipment.status || 'current');
      setControlMode(shipment.controlMode || 'automatic');
      
      const est = shipment.estimatedDelivery ? shipment.estimatedDelivery.slice(0, 10) : '';
      setEstimatedDelivery(est);
      const created = shipment.createdAt ? shipment.createdAt.slice(0, 10) : '';
      setCreatedAtDate(created);

      setOriginalOrderPrice(shipment.originalOrderPrice ?? '');
      setCommissionAmount(shipment.commissionAmount ?? '');
      setShippingCostAmount(shipment.shippingCostAmount ?? '');
      setCustomsAmount(shipment.customsAmount ?? '');
      setDiscountAmount(shipment.discountAmount ?? '');
      setPaidAmount(shipment.paidAmount ?? '');

      setAdditionalCustomers(shipment.additionalCustomers || []);
      setNotes(shipment.notes || '');
      setSilentNotifications(Boolean(shipment.silentNotifications));
      setSyncStageToAllCustomers(false);
      setErrorMessage(null);
    }
  }, [shipment, shipment?.updatedAt]);

  if (!isOpen || !shipment) return null;

  // Auto calculate total
  const numOrig = typeof originalOrderPrice === 'number' ? originalOrderPrice : 0;
  const numComm = typeof commissionAmount === 'number' ? commissionAmount : 0;
  const numShip = typeof shippingCostAmount === 'number' ? shippingCostAmount : 0;
  const numCust = typeof customsAmount === 'number' ? customsAmount : 0;
  const numDisc = typeof discountAmount === 'number' ? discountAmount : 0;
  const computedTotal = Math.max(0, numOrig + numComm + numShip + numCust - numDisc);
  const numPaid = typeof paidAmount === 'number' ? paidAmount : 0;
  const computedRemaining = Math.max(0, computedTotal - numPaid);

  const handleCopy = (text: string) => {
    copyToClipboard(text);
    setCopiedTracking(true);
    setTimeout(() => setCopiedTracking(false), 2000);
  };

  const handleAddDaysToEta = (days: number) => {
    const base = new Date();
    base.setDate(base.getDate() + days);
    setEstimatedDelivery(base.toISOString().slice(0, 10));
  };

  const handleStageSelect = (stageNum: number) => {
    setCurrentStageNumber(stageNum);
    const conf = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === stageNum);
    if (conf) {
      setCurrentStage(conf.stageName);
      if (!currentLocation || currentLocation === shipment.currentLocation) {
        setCurrentLocation(conf.location);
      }
    }
    if (stageNum === 8 && status !== 'completed') {
      setStatus('completed');
    } else if (stageNum < 8 && status === 'completed') {
      setStatus('current');
    }
  };

  const handleAddCustomer = () => {
    setAdditionalCustomers([
      ...additionalCustomers,
      {
        id: `cust-sub-${Date.now()}`,
        name: '',
        phone: '',
        packageDetails: '',
        itemsCount: undefined,
        currentStageNumber: currentStageNumber,
        currentStage: currentStage,
        isDelivered: false,
      },
    ]);
  };

  const handleUpdateCustomerFields = (index: number, patch: Partial<ShipmentCustomer>) => {
    setAdditionalCustomers((prev) =>
      prev.map((cust, i) => (i === index ? { ...cust, ...patch } : cust))
    );
  };

  const handleUpdateCustomer = (index: number, field: keyof ShipmentCustomer, val: any) => {
    handleUpdateCustomerFields(index, { [field]: val });
  };

  const handleRemoveCustomer = (index: number) => {
    setAdditionalCustomers((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!customerName.trim()) {
      setErrorMessage('يرجى إدخال اسم العميل الرئيسي');
      setActiveTab('basic');
      return;
    }

    if (!phone.trim()) {
      setErrorMessage('يرجى إدخال رقم هاتف العميل الرئيسي');
      setActiveTab('basic');
      return;
    }

    if (!trackingNumber.trim()) {
      setErrorMessage('رقم الشحنة مطلوب ولا يمكن تركه فارغاً');
      setActiveTab('basic');
      return;
    }

    try {
      setIsLoading(true);
      const nowIso = new Date().toISOString();

      const validAdditionalCustomers = additionalCustomers
        .filter(
          (c) =>
            c.name?.trim() ||
            c.phone?.trim() ||
            c.customerOrderNumber?.trim() ||
            c.packageDetails?.trim() ||
            c.orderLocation?.trim() ||
            c.notes?.trim() ||
            (c.totalAmount !== undefined && (c.totalAmount as unknown) !== '')
        )
        .map((c, idx) => {
          const shouldSync = syncStageToAllCustomers && !(c.isStageCustomized || c.excludeFromAutoSync);
          const stageNum = shouldSync
            ? currentStageNumber
            : Math.max(1, Math.min(8, Number(c.currentStageNumber || currentStageNumber || 1)));
          const stageCfg = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === stageNum) || DEFAULT_STAGE_CONFIG[0];
          const isDeliv = shouldSync
            ? status === 'completed'
            : Boolean(c.isDelivered || c.status === 'completed');
          const custStatus: ShipmentStatus = shouldSync
            ? status
            : isDeliv
            ? 'completed'
            : c.status && c.status !== 'completed'
            ? c.status
            : 'current';
          const stageLabel = isDeliv ? 'تم التسليم بنجاح' : (shouldSync ? currentStage : (c.currentStage || stageCfg.stageName));
          const resolvedName =
            (c.name || '').trim() ||
            (c.customerOrderNumber?.trim() ? `عميل #${c.customerOrderNumber.trim()}` : `عميل مشترك #${idx + 2}`);
          const resolvedPhone =
            (c.phone || '').trim() || `77${Math.floor(1000000 + Math.random() * 9000000)}`;
          return {
            ...c,
            id: c.id || `cust-sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
            name: resolvedName,
            phone: resolvedPhone,
            currentStageNumber: stageNum,
            currentStage: stageLabel,
            status: custStatus,
            isDelivered: isDeliv,
            deliveryDate: isDeliv ? (c.deliveryDate || nowIso) : undefined,
            ...(shouldSync
              ? {
                  isStageCustomized: false,
                  excludeFromAutoSync: false,
                  excludeReason: undefined,
                  isExceptionalOverride: false,
                  differsFromMasterStage: false,
                }
              : {}),
            stages: buildCustomerStagesFromStageNumber(
              shipment.stages,
              stageNum,
              custStatus,
              c.stages,
              nowIso,
              origin.trim() || shipment.origin,
              c.orderLocation || destination.trim() || shipment.destination,
              isDeliv
            ),
            updatedAt: nowIso,
          };
        });

      const effectiveSource =
        shipmentSource === 'متجر آخر' ? customSource.trim() || 'متجر آخر' : shipmentSource;

      // Update stages array based on stage selection
      const updatedStages: ShipmentStage[] = (shipment.stages || []).map((st) => {
        if (st.stageNumber < currentStageNumber) {
          return { ...st, status: 'completed', completedAt: st.completedAt || nowIso };
        }
        if (st.stageNumber === currentStageNumber) {
          return { ...st, status: status, startedAt: st.startedAt || nowIso };
        }
        return { ...st, status: 'pending', completedAt: null };
      });

      const updates: Partial<Shipment> = {
        trackingNumber: trackingNumber.trim(),
        customerName: customerName.trim(),
        phone: phone.trim(),
        shipmentSource: effectiveSource,
        orderWebsite: effectiveSource,
        customerOrderNumber: customerOrderNumber.trim() || undefined,
        piecesCount: piecesCount ? Number(piecesCount) : undefined,
        isExpedited,
        expediteReason: isExpedited ? expediteReason.trim() : undefined,
        expeditedAt: isExpedited ? shipment.expeditedAt || nowIso : undefined,

        origin: origin.trim(),
        destination: destination.trim(),
        currentLocation: currentLocation.trim(),
        currentStageNumber,
        currentStage,
        status,
        controlMode,
        stages: updatedStages.length > 0 ? updatedStages : shipment.stages,
        estimatedDelivery: estimatedDelivery ? new Date(estimatedDelivery).toISOString() : shipment.estimatedDelivery,
        createdAt: createdAtDate ? new Date(createdAtDate).toISOString() : shipment.createdAt,

        // Financials
        originalOrderPrice: originalOrderPrice ? Number(originalOrderPrice) : undefined,
        commissionAmount: commissionAmount ? Number(commissionAmount) : undefined,
        shippingCostAmount: shippingCostAmount ? Number(shippingCostAmount) : undefined,
        customsAmount: customsAmount ? Number(customsAmount) : undefined,
        discountAmount: discountAmount ? Number(discountAmount) : undefined,
        totalAmount: computedTotal > 0 ? computedTotal : undefined,
        paidAmount: paidAmount ? Number(paidAmount) : undefined,
        remainingAmount: computedRemaining > 0 ? computedRemaining : undefined,

        additionalCustomers: validAdditionalCustomers,
        primaryOrderOverride: syncStageToAllCustomers
          ? (null as any)
          : shipment.primaryOrderOverride
          ? {
              ...shipment.primaryOrderOverride,
              customerName: customerName.trim(),
              customerPhone: phone.trim(),
              orderNumber:
                customerOrderNumber.trim() || shipment.primaryOrderOverride.orderNumber,
              updatedAt: nowIso,
            }
          : undefined,
        notes: notes.trim(),
        silentNotifications,
      };

      await onUpdateShipment(shipment.id, updates);
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'حدث خطأ غير متوقع أثناء تحديث بيانات الشحنة');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="w-full max-w-2xl bg-[#F8FAFC] dark:bg-[#0E1A35] rounded-3xl shadow-2xl overflow-hidden border border-slate-300 dark:border-[#C5A059]/40 flex flex-col max-h-[92dvh] transition-colors"
        >
          {/* Header */}
          <div className="p-4 sm:p-5 bg-gradient-to-r from-[#1A3668] to-[#132649] text-white flex items-center justify-between border-b border-[#C5A059]/40">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] font-black shadow-xs">
                <Edit3 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black text-white">تعديل وتطوير بيانات الشحنة</h3>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-xs text-[#E6C275] font-mono font-bold" dir="ltr">
                    {trackingNumber || shipment.trackingNumber}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(trackingNumber || shipment.trackingNumber)}
                    className="text-[10px] text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    {copiedTracking ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            </div>

            <button
              onClick={onClose}
              disabled={isLoading}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Tabs Bar */}
          <div className="flex items-center gap-1 p-2 bg-slate-100 dark:bg-[#0B132B] border-b border-slate-200 dark:border-slate-800 overflow-x-auto text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveTab('basic')}
              className={`px-3 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'basic'
                  ? 'bg-[#1A3668] text-[#C5A059] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#132240]'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>البيانات الأساسية</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('logistics')}
              className={`px-3 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'logistics'
                  ? 'bg-[#1A3668] text-[#C5A059] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#132240]'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>المسار والمراحل والوصول</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('financial')}
              className={`px-3 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'financial'
                  ? 'bg-[#1A3668] text-[#C5A059] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#132240]'
              }`}
            >
              <DollarSign className="w-3.5 h-3.5" />
              <span>المالية والأسعار</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('customers')}
              className={`px-3 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'customers'
                  ? 'bg-[#1A3668] text-[#C5A059] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#132240]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>العملاء المشتركون ({1 + additionalCustomers.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('notes')}
              className={`px-3 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'notes'
                  ? 'bg-[#1A3668] text-[#C5A059] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#132240]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>الملاحظات</span>
            </button>
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div className="mx-5 mt-3 p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="font-bold">{errorMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
            
            {/* TAB 1: BASIC INFO */}
            {activeTab === 'basic' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  
                  {/* Tracking Number */}
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-[#1A3668] dark:text-white">
                        رقم الشحنة / كود التتبع (قابل للتعديل)
                      </label>
                      <span className="text-[10px] text-slate-400">
                        تعديل الرقم سيغير كود التتبع لدى العميل
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        value={trackingNumber}
                        onChange={(e) => setTrackingNumber(e.target.value.toUpperCase().trim())}
                        required
                        dir="ltr"
                        className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/40 text-sm font-mono font-bold text-[#1A3668] dark:text-[#E6C275] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      />
                      <Package className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Customer Name */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      اسم العميل الرئيسي
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        required
                        className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      />
                      <User className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Phone */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      رقم الهاتف (العميل الرئيسي)
                    </label>
                    <div className="relative">
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        required
                        dir="ltr"
                        className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      />
                      <Phone className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Shipment Source */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      مصدر الشحنة / المتجر
                    </label>
                    <select
                      value={shipmentSource}
                      onChange={(e) => setShipmentSource(e.target.value)}
                      className="w-full h-11 px-3.5 text-right rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs sm:text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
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
                        placeholder="اسم المتجر المخصص..."
                        className="w-full h-10 px-3 mt-1.5 rounded-xl border border-slate-300 dark:border-[#C5A059]/30 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      />
                    )}
                  </div>

                  {/* Customer Order Number */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      رقم الطلب الداخلي / في المتجر
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={customerOrderNumber}
                        onChange={(e) => setCustomerOrderNumber(e.target.value)}
                        placeholder="مثال: #ORD-98214"
                        dir="ltr"
                        className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-semibold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      />
                      <FileText className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Pieces Count */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      إجمالي عدد القطع
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        value={piecesCount}
                        onChange={(e) => setPiecesCount(e.target.value ? Number(e.target.value) : '')}
                        placeholder="مثال: 4"
                        className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      />
                      <Package className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Expedited Shipment Check */}
                  <div className="flex flex-col justify-end">
                    <label className="p-3 rounded-2xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isExpedited}
                        onChange={(e) => setIsExpedited(e.target.checked)}
                        className="w-4 h-4 text-[#C5A059] rounded-md border-amber-300 focus:ring-[#C5A059]"
                      />
                      <div>
                        <span className="text-xs font-black text-[#1A3668] dark:text-white flex items-center gap-1">
                          <Zap className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>شحنة مستعجلة (VIP Expedited)</span>
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                          تمنح أولوية قصوى وتنبيهات مستعجلة
                        </span>
                      </div>
                    </label>
                  </div>

                  {isExpedited && (
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1 text-right">
                        سبب أو ملاحظات الاستعجال
                      </label>
                      <input
                        type="text"
                        value={expediteReason}
                        onChange={(e) => setExpediteReason(e.target.value)}
                        placeholder="مثال: موعد مناسبة زفاف أو طلب عاجل جداً"
                        className="w-full h-10 px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#0B132B] text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6]"
                      />
                    </div>
                  )}

                </div>
              </div>
            )}

            {/* TAB 2: LOGISTICS, STAGE, AND ROUTE */}
            {activeTab === 'logistics' && (
              <div className="space-y-4">
                
                {/* 8-Stage Selection */}
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-black text-[#1A3668] dark:text-white flex items-center gap-1.5">
                      <Sliders className="w-4 h-4 text-[#C5A059]" />
                      <span>المرحلة اللوجستية الحالية (1 - 8)</span>
                    </label>
                    <span className="px-2 py-0.5 rounded-lg text-xs font-black bg-[#1A3668] text-[#C5A059] border border-[#C5A059]/40">
                      مرحلة {currentStageNumber}: {currentStage}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {DEFAULT_STAGE_CONFIG.map((st) => (
                      <button
                        key={st.stageNumber}
                        type="button"
                        onClick={() => handleStageSelect(st.stageNumber)}
                        className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer flex flex-col justify-between ${
                          currentStageNumber === st.stageNumber
                            ? 'bg-[#1A3668] border-[#C5A059] text-white shadow-xs'
                            : 'bg-[#F8FAFC] dark:bg-[#132240] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#C5A059]'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className={`text-[10px] font-bold ${currentStageNumber === st.stageNumber ? 'text-[#C5A059]' : 'text-slate-400'}`}>
                            م{st.stageNumber}
                          </span>
                          {currentStageNumber === st.stageNumber && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#C5A059]" />
                          )}
                        </div>
                        <span className="text-xs font-black leading-tight block">
                          {st.stageName}
                        </span>
                      </button>
                    ))}
                  </div>

                  {additionalCustomers.length > 0 && (
                    <label className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-bold text-[#1A3668] dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncStageToAllCustomers}
                        onChange={(e) => setSyncStageToAllCustomers(e.target.checked)}
                        className="w-4 h-4 text-[#C5A059] rounded-md border-slate-300 focus:ring-[#C5A059]"
                      />
                      <span>تحديث كافة العملاء المشتركين ({additionalCustomers.length}) إلى نفس هذه المرحلة تلقائياً</span>
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Origin */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      مدينة ومصدر الانطلاق
                    </label>
                    <input
                      type="text"
                      value={origin}
                      onChange={(e) => setOrigin(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  {/* Destination */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      الوجهة النهائية
                    </label>
                    <input
                      type="text"
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  {/* Current Station / Location */}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      المحطة أو الموقع الجغرافي الحالي (Station)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={currentLocation}
                        onChange={(e) => setCurrentLocation(e.target.value)}
                        className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      />
                      <MapPin className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>

                    {/* Quick Preset Buttons */}
                    <div className="flex flex-wrap gap-1.5 mt-2 text-[11px]">
                      <span className="text-slate-400 self-center font-bold">محطات سريعة:</span>
                      {[
                        { label: '🇨🇳 شنتشن', val: 'مستودع التجميع، شنتشن' },
                        { label: '✈️ مطار باوان', val: 'مطار شنتشن باوان الدولي' },
                        { label: '🇸🇦 الرياض', val: 'مطار الملك خالد الدولي، الرياض' },
                        { label: '📦 جمارك الرياض', val: 'جمارك مطار الملك خالد الدولي' },
                        { label: '🚚 منفذ الوديعة', val: 'منفذ الوديعة الحدودي' },
                        { label: '🇾🇪 صنعاء', val: 'مركز التوزيع والتسليم، صنعاء' },
                        { label: '🇾🇪 عدن', val: 'مركز التوزيع والتسليم، عدن' },
                        { label: '🇾🇪 تعز', val: 'مركز التوزيع، تعز' },
                      ].map((item) => (
                        <button
                          key={item.val}
                          type="button"
                          onClick={() => setCurrentLocation(item.val)}
                          className="px-2 py-1 bg-white dark:bg-[#132240] border border-slate-300 dark:border-slate-700 hover:border-[#C5A059] rounded-lg text-slate-700 dark:text-slate-200 font-bold transition-colors cursor-pointer"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Estimated Delivery Date (ETA) */}
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-[#1A3668] dark:text-white">
                        تاريخ الوصول المتوقع (ETA)
                      </label>
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <span className="text-slate-400 font-bold">إضافة سريعة:</span>
                        <button
                          type="button"
                          onClick={() => handleAddDaysToEta(3)}
                          className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold hover:bg-[#C5A059] hover:text-[#1A3668] cursor-pointer"
                        >
                          +3 أيام
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddDaysToEta(7)}
                          className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold hover:bg-[#C5A059] hover:text-[#1A3668] cursor-pointer"
                        >
                          +7 أيام
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddDaysToEta(12)}
                          className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold hover:bg-[#C5A059] hover:text-[#1A3668] cursor-pointer"
                        >
                          +12 يوم
                        </button>
                      </div>
                    </div>
                    <div className="relative">
                      <input
                        type="date"
                        value={estimatedDelivery}
                        onChange={(e) => setEstimatedDelivery(e.target.value)}
                        className="w-full h-11 px-3.5 pl-9 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                      />
                      <Calendar className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Status */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      حالة الشحنة العامة
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as ShipmentStatus)}
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    >
                      <option value="current">قيد التتبع والتقدم (Current)</option>
                      <option value="completed">مكتملة ومُسلّمة (Completed)</option>
                      <option value="delayed">يوجد تأخير لوجستي (Delayed)</option>
                      <option value="paused">متوقفة مؤقتاً (Paused)</option>
                    </select>
                  </div>

                  {/* Control Mode */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      نمط إدارة التقدم
                    </label>
                    <select
                      value={controlMode}
                      onChange={(e) => setControlMode(e.target.value as ControlMode)}
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    >
                      <option value="automatic">تلقائي مع الجدول الزمني (Automatic)</option>
                      <option value="manual">يدوي بالكامل (Manual)</option>
                      <option value="paused">موقوف مؤقتاً (Paused)</option>
                    </select>
                  </div>

                </div>
              </div>
            )}

            {/* TAB 3: FINANCIAL & PRICING */}
            {activeTab === 'financial' && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
                  <span className="font-bold">حاسبة الأسعار والرسوم اللوجستية:</span>
                  <div className="flex items-center gap-3 font-mono font-black">
                    <span>الإجمالي: {computedTotal} ر.س</span>
                    <span className="text-emerald-600 dark:text-emerald-400">المدفوع: {numPaid} ر.س</span>
                    <span className="text-rose-600 dark:text-rose-400">المتبقي: {computedRemaining} ر.س</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {/* Original Order Price */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      قيمة الطلب الأصلية (سعر المنتجات)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={originalOrderPrice}
                      onChange={(e) => setOriginalOrderPrice(e.target.value ? Number(e.target.value) : '')}
                      placeholder="0.00"
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  {/* Commission */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      عمولة الوساطة / المتجر
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={commissionAmount}
                      onChange={(e) => setCommissionAmount(e.target.value ? Number(e.target.value) : '')}
                      placeholder="0.00"
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  {/* Shipping Cost */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      تكلفة الشحن والنقل
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={shippingCostAmount}
                      onChange={(e) => setShippingCostAmount(e.target.value ? Number(e.target.value) : '')}
                      placeholder="0.00"
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  {/* Customs */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      الرسوم الجمركية والضريبية
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={customsAmount}
                      onChange={(e) => setCustomsAmount(e.target.value ? Number(e.target.value) : '')}
                      placeholder="0.00"
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  {/* Discount */}
                  <div>
                    <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                      مبلغ الخصم أو العرض
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={discountAmount}
                      onChange={(e) => setDiscountAmount(e.target.value ? Number(e.target.value) : '')}
                      placeholder="0.00"
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  {/* Paid Amount */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-[#1A3668] dark:text-white">
                        المبلغ المدفوع مقدماً
                      </label>
                      <button
                        type="button"
                        onClick={() => setPaidAmount(computedTotal)}
                        className="text-[10px] text-[#C5A059] font-bold hover:underline cursor-pointer"
                      >
                        سداد بالكامل
                      </button>
                    </div>
                    <input
                      type="number"
                      min="0"
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value ? Number(e.target.value) : '')}
                      placeholder="0.00"
                      className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                </div>
              </div>
            )}

            {/* TAB 4: CONSOLIDATED CUSTOMERS */}
            {activeTab === 'customers' && (
              <div className="space-y-3.5">
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-black text-[#1A3668] dark:text-white flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-[#C5A059]" />
                        <span>عملاء الشحنة المجمعة ({additionalCustomers.length + 1} عملاء)</span>
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        العميل الرئيسي هو ({customerName || 'محدد في البيانات الأساسية'})، ويمكنك إضافة عملاء إضافيين لطرد الشحنة:
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddCustomer}
                      className="px-3 py-1.5 rounded-xl bg-[#1A3668] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs hover:bg-[#132649] cursor-pointer border border-[#C5A059]"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                      <span>إضافة عميل مشترك</span>
                    </button>
                  </div>

                  {additionalCustomers.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                      لا يوجد عملاء إضافيون (هذه شحنة فردية). اضغط على "إضافة عميل مشترك" إذا كانت بوليصة مجمعة.
                    </div>
                  ) : (
                    <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      {additionalCustomers.map((cust, idx) => (
                        <div
                          key={`edit-sub-${cust.id || 'cust'}-${idx}`}
                          className="p-3.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#132240] border border-slate-200 dark:border-slate-700/60 space-y-2.5"
                        >
                          {/* Header of customer item */}
                          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-700">
                            <div className="flex items-center gap-2">
                              <span className="w-5 h-5 rounded-md bg-[#1A3668] text-white text-[11px] font-black flex items-center justify-center">
                                {idx + 2}
                              </span>
                              <span className="text-xs font-black text-[#1A3668] dark:text-white">
                                العميل #{idx + 2}: {cust.name || 'بدون اسم'}
                              </span>
                              <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/30" dir="ltr">
                                {cust.customerOrderNumber || '—'}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveCustomer(idx)}
                              className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                              title="حذف هذا العميل"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Row 1: Name, Phone, and Order Number */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                اسم العميل
                              </label>
                              <input
                                type="text"
                                value={cust.name}
                                onChange={(e) => handleUpdateCustomer(idx, 'name', e.target.value)}
                                placeholder="الاسم الكامل"
                                className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#1A3668] dark:text-[#F3F4F6]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                رقم الهاتف
                              </label>
                              <input
                                type="tel"
                                dir="ltr"
                                value={cust.phone}
                                onChange={(e) => handleUpdateCustomer(idx, 'phone', e.target.value)}
                                placeholder="770000000"
                                className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-[#1A3668] dark:text-[#F3F4F6]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                رقم الطلب الخاص بالعميل
                              </label>
                              <input
                                type="text"
                                dir="ltr"
                                value={cust.customerOrderNumber || ''}
                                onChange={(e) => handleUpdateCustomer(idx, 'customerOrderNumber', e.target.value)}
                                placeholder="ORD-XXXXX"
                                className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-[#1A3668] dark:text-[#F3F4F6]"
                              />
                            </div>
                          </div>

                          {/* Row 2: Store & City/Location */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                متجر / مصدر طلب هذا العميل
                              </label>
                              <input
                                type="text"
                                value={cust.shipmentSource || cust.orderWebsite || ''}
                                onChange={(e) => {
                                  handleUpdateCustomerFields(idx, {
                                    shipmentSource: e.target.value,
                                    orderWebsite: e.target.value,
                                  });
                                }}
                                placeholder="SHEIN, Temu, AliExpress, إلخ"
                                className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                موقع / مدينة استلام العميل
                              </label>
                              <input
                                type="text"
                                value={cust.orderLocation || cust.deliveryAddress || ''}
                                onChange={(e) => {
                                  handleUpdateCustomerFields(idx, {
                                    orderLocation: e.target.value,
                                    deliveryAddress: e.target.value,
                                  });
                                }}
                                placeholder="صنعاء، عدن، تعز..."
                                className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6]"
                              />
                            </div>
                          </div>

                          {/* Row 3: Package, Pieces, Stage & Delivery */}
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                تفاصيل ومحتوى طرده
                              </label>
                              <input
                                type="text"
                                value={cust.packageDetails || ''}
                                onChange={(e) => handleUpdateCustomer(idx, 'packageDetails', e.target.value)}
                                placeholder="مثال: فستان وساعة"
                                className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#1A3668] dark:text-[#F3F4F6]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                القطع & التسليم
                              </label>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min="1"
                                  value={cust.itemsCount || ''}
                                  onChange={(e) => handleUpdateCustomer(idx, 'itemsCount', e.target.value ? Number(e.target.value) : undefined)}
                                  placeholder="قطع"
                                  className="w-14 h-8 px-1 text-center rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-[#1A3668] dark:text-[#F3F4F6]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const now = new Date().toISOString();
                                    const nextDelivered = !cust.isDelivered;
                                    const nextStageNum = nextDelivered ? 8 : (cust.currentStageNumber && cust.currentStageNumber < 8 ? cust.currentStageNumber : 7);
                                    const stageConf = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === nextStageNum) || DEFAULT_STAGE_CONFIG[0];
                                    const nextStatus: ShipmentStatus = nextDelivered ? 'completed' : 'current';
                                    handleUpdateCustomerFields(idx, {
                                      isDelivered: nextDelivered,
                                      currentStageNumber: nextStageNum,
                                      currentStage: nextDelivered ? 'تم التسليم بنجاح' : stageConf.stageName,
                                      status: nextStatus,
                                      deliveryDate: nextDelivered ? (cust.deliveryDate || now) : undefined,
                                      stages: buildCustomerStagesFromStageNumber(
                                        shipment.stages,
                                        nextStageNum,
                                        nextStatus,
                                        cust.stages,
                                        now,
                                        origin || shipment.origin,
                                        cust.orderLocation || destination || shipment.destination,
                                        nextDelivered
                                      ),
                                      isStageCustomized: true,
                                      excludeFromAutoSync: true,
                                      excludeReason: nextDelivered ? 'تم التسليم يدوياً' : `تخصيص المرحلة #${nextStageNum}`,
                                      updatedAt: now,
                                    });
                                  }}
                                  className={`h-8 px-2 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer shrink-0 ${
                                    cust.isDelivered
                                      ? 'bg-[#1A3668] text-[#C5A059]'
                                      : 'bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                  }`}
                                  title="تبديل حالة تسليم هذا العميل"
                                >
                                  <CheckCircle2 className="w-3 h-3 text-[#C5A059]" />
                                  <span>{cust.isDelivered ? 'مُسلّم' : 'في الطريق'}</span>
                                </button>
                              </div>
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                مرحلة هذا العميل
                              </label>
                              <select
                                value={cust.currentStageNumber || currentStageNumber}
                                onChange={(e) => {
                                  const num = Number(e.target.value);
                                  const now = new Date().toISOString();
                                  const stageObj = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === num) || DEFAULT_STAGE_CONFIG[0];
                                  const nextDelivered = num === 8 && cust.isDelivered;
                                  const nextStatus: ShipmentStatus = nextDelivered
                                    ? 'completed'
                                    : cust.status === 'completed'
                                    ? 'current'
                                    : cust.status || 'current';
                                  const isCustom = num !== currentStageNumber;
                                  handleUpdateCustomerFields(idx, {
                                    currentStageNumber: num,
                                    currentStage: nextDelivered ? 'تم التسليم بنجاح' : stageObj.stageName,
                                    isDelivered: Boolean(nextDelivered),
                                    status: nextStatus,
                                    deliveryDate: nextDelivered ? (cust.deliveryDate || now) : undefined,
                                    stages: buildCustomerStagesFromStageNumber(
                                      shipment.stages,
                                      num,
                                      nextStatus,
                                      cust.stages,
                                      now,
                                      origin || shipment.origin,
                                      cust.orderLocation || destination || shipment.destination,
                                      Boolean(nextDelivered)
                                    ),
                                    isStageCustomized: isCustom,
                                    excludeFromAutoSync: isCustom,
                                    excludeReason: isCustom ? `تخصيص المرحلة #${num}` : undefined,
                                    ...(isCustom ? {} : { isExceptionalOverride: false, exceptionalNote: undefined }),
                                    updatedAt: now,
                                  });
                                }}
                                className="w-full h-8 px-1 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-[#1A3668] dark:text-[#F3F4F6]"
                              >
                                {DEFAULT_STAGE_CONFIG.map((s) => (
                                  <option key={s.stageNumber} value={s.stageNumber}>
                                    م{s.stageNumber}: {s.stageName}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {/* Row 4: Pricing */}
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-200 dark:border-slate-700">
                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                إجمالي المبلغ
                              </label>
                              <input
                                type="number"
                                min="0"
                                value={cust.totalAmount ?? cust.originalOrderPrice ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value !== '' ? Number(e.target.value) : undefined;
                                  const paid = cust.paidAmount !== undefined ? Number(cust.paidAmount) : 0;
                                  handleUpdateCustomerFields(idx, {
                                    totalAmount: val,
                                    originalOrderPrice: val,
                                    remainingAmount: val !== undefined ? Math.max(0, val - paid) : undefined,
                                  });
                                }}
                                placeholder="0.00"
                                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                المدفوع
                              </label>
                              <input
                                type="number"
                                min="0"
                                value={cust.paidAmount ?? ''}
                                onChange={(e) => {
                                  const paid = e.target.value !== '' ? Number(e.target.value) : undefined;
                                  const tot = cust.totalAmount ?? cust.originalOrderPrice;
                                  handleUpdateCustomerFields(idx, {
                                    paidAmount: paid,
                                    remainingAmount:
                                      tot !== undefined ? Math.max(0, Number(tot) - (paid || 0)) : undefined,
                                  });
                                }}
                                placeholder="0.00"
                                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6]"
                              />
                            </div>

                            <div className="col-span-2 sm:col-span-1">
                              <label className="block text-[10px] font-bold text-[#1A3668] dark:text-white mb-1">
                                المتبقي
                              </label>
                              <div className="w-full h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center font-mono text-xs font-black text-rose-600 dark:text-rose-400">
                                {(() => {
                                  const tot = cust.totalAmount ?? cust.originalOrderPrice;
                                  const paid = cust.paidAmount;
                                  if (tot === undefined || tot === null || (tot as any) === '') return '—';
                                  return `${Math.max(0, Number(tot) - (Number(paid) || 0))} ر.س`;
                                })()}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 5: NOTES & NOTIFICATIONS */}
            {activeTab === 'notes' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                    ملاحظات وسجل الشحنة الإداري
                  </label>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={4}
                    placeholder="اكتب أي تفاصيل لوجستية، ملاحظات جمركية، أو تعليمات التوصيل..."
                    className="w-full p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-medium text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                </div>

                <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40">
                  <label className="flex items-center gap-2.5 text-xs text-[#1A3668] dark:text-slate-200 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={silentNotifications}
                      onChange={(e) => setSilentNotifications(e.target.checked)}
                      className="w-4 h-4 text-[#1A3668] rounded-md border-amber-300 focus:ring-[#C5A059]"
                    />
                    <div className="flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-[#C5A059]" />
                      <span>كتم إشعارات العملاء لهذه الشحنة صامتاً (بدون علم العميل)</span>
                    </div>
                  </label>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-3 flex items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-400">
                  التبويب النشط: {activeTab === 'basic' ? 'البيانات الأساسية' : activeTab === 'logistics' ? 'المسار والمراحل' : activeTab === 'financial' ? 'المالية' : activeTab === 'customers' ? 'العملاء' : 'الملاحظات'}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isLoading}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B132B] text-[#1A3668] dark:text-[#F3F4F6] font-bold text-xs hover:bg-[#F3F4F6] dark:hover:bg-[#132240] cursor-pointer"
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
                      <span>جاري حفظ وتحديث الشحنة...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />
                      <span>حفظ كافة التعديلات والتزامن</span>
                    </>
                  )}
                </button>
              </div>
            </div>

          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
