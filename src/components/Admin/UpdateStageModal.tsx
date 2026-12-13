import React, { useState, useEffect, useMemo } from 'react';
import { RefreshCw, X, AlertTriangle, CheckCircle, Sparkles, Loader2, ArrowLeft, Users, RotateCcw, BellOff, UserX, Lock, Check } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Shipment, ShipmentStatus } from '../../types';
import { DEFAULT_STAGE_CONFIG } from '../../data/initialData';
import { getStageIconComponent, getStageEmoji } from '../../utils/stageIcons';
import { ManualStageUpdateOptions, shouldSmartExcludeCustomer } from '../../utils/stageEngine';

type ConsolidatedUpdateScope = 'all' | 'exclude_selected' | 'master_only' | 'specific_customers';

interface UpdateStageModalProps {
  isOpen: boolean;
  onClose: () => void;
  shipment: Shipment | null;
  onConfirmUpdate: (
    shipmentId: string,
    stageNumber: number,
    markAsDelivered?: boolean,
    syncAllCustomers?: boolean,
    targetStatus?: ShipmentStatus,
    customNotes?: string,
    options?: ManualStageUpdateOptions
  ) => Promise<void>;
  onRevertPreviousStage?: (
    shipment: Shipment,
    syncAllCustomers?: boolean,
    excludedCustomerIds?: string[],
    targetCustomerIds?: string[]
  ) => Promise<void>;
}

export const UpdateStageModal: React.FC<UpdateStageModalProps> = ({
  isOpen,
  onClose,
  shipment,
  onConfirmUpdate,
  onRevertPreviousStage,
}) => {
  const [selectedStage, setSelectedStage] = useState<number>(shipment?.currentStageNumber || 1);
  const [targetStatus, setTargetStatus] = useState<ShipmentStatus>(shipment?.status || 'current');
  const [customNotes, setCustomNotes] = useState<string>('');
  const [markAsDelivered, setMarkAsDelivered] = useState<boolean>(true);
  const [updateScope, setUpdateScope] = useState<ConsolidatedUpdateScope>('all');
  const [excludedCustomerIds, setExcludedCustomerIds] = useState<string[]>([]);
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>(['primary']);
  const [silentMode, setSilentMode] = useState<boolean>(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isRevertingQuick, setIsRevertingQuick] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const additionalCustomers = shipment?.additionalCustomers || [];

  const smartExcludeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ac of additionalCustomers) {
      const check = shouldSmartExcludeCustomer(ac);
      if (check.exclude) {
        map.set(ac.id, check.reason || 'مرحلة مخصصة');
      }
    }
    return map;
  }, [additionalCustomers]);

  useEffect(() => {
    if (isOpen && shipment) {
      setSelectedStage(shipment.currentStageNumber || 1);
      setTargetStatus(shipment.status === 'completed' ? 'current' : shipment.status || 'current');
      setCustomNotes('');
      setMarkAsDelivered(shipment.status === 'completed' || shipment.currentStageNumber === 8);
      setSilentMode(shipment.status === 'paused' || Boolean(shipment.silentNotifications));
      setShowConfirmDialog(false);
      setErrorMsg(null);

      // Smart detection: pre-populate suggested exclusions if any customer has customized/delivered/delayed/paused stage
      const subs = shipment.additionalCustomers || [];
      const smartIds = subs
        .filter((ac) => shouldSmartExcludeCustomer(ac).exclude)
        .map((ac) => ac.id);
      setExcludedCustomerIds(smartIds);
      setSelectedTargetIds(['primary']);
      setUpdateScope(smartIds.length > 0 ? 'exclude_selected' : 'all');
    }
  }, [isOpen, shipment?.id]);

  if (!isOpen || !shipment) return null;

  const targetStageConfig = DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === selectedStage);
  const hasAnySelectedRevertible =
    updateScope === 'specific_customers' &&
    selectedTargetIds.some((id) => {
      if (id === 'primary') {
        return shipment.currentStageNumber > 1 || shipment.status === 'completed';
      }
      const sub = additionalCustomers.find((ac) => ac.id === id);
      return sub ? (sub.currentStageNumber || 1) > 1 || Boolean(sub.isDelivered) || sub.status === 'completed' : false;
    });
  const canRevertPrevious =
    updateScope === 'specific_customers'
      ? hasAnySelectedRevertible
      : shipment.currentStageNumber > 1 || shipment.status === 'completed';
  const prevStageNumber =
    shipment.status === 'completed' && shipment.currentStageNumber === 8
      ? 7
      : Math.max(1, shipment.currentStageNumber - 1);
  const prevStageConfig = DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === prevStageNumber);

  const effectiveExcludedIds = updateScope === 'exclude_selected' ? excludedCustomerIds : [];
  const includedAdditionalCount =
    updateScope === 'master_only'
      ? 0
      : Math.max(0, additionalCustomers.length - effectiveExcludedIds.length);
  const excludedNames = additionalCustomers
    .filter((ac) => effectiveExcludedIds.includes(ac.id))
    .map((ac) => ac.name);
  const selectedTargetNames = [
    ...(selectedTargetIds.includes('primary') ? [`${shipment.customerName} (رئيسي)`] : []),
    ...additionalCustomers.filter((ac) => selectedTargetIds.includes(ac.id)).map((ac) => ac.name),
  ];

  const toggleExcludedCustomer = (id: string) => {
    setExcludedCustomerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleTargetCustomer = (id: string) => {
    setSelectedTargetIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const applySmartExclusions = () => {
    const smartIds = additionalCustomers
      .filter((ac) => shouldSmartExcludeCustomer(ac).exclude)
      .map((ac) => ac.id);
    setExcludedCustomerIds(smartIds);
    setUpdateScope('exclude_selected');
  };

  const handleSelectStage = (stageNum: number) => {
    setSelectedStage(stageNum);
    // When stepping back to an earlier stage or reverting a completed shipment, auto-enable silent mode (no notifications)
    const isSteppingBack = stageNum < shipment.currentStageNumber || (shipment.status === 'completed' && stageNum < 8);
    if (isSteppingBack) {
      setSilentMode(true);
      if (targetStatus === 'completed') {
        setTargetStatus(shipment.status === 'paused' ? 'paused' : 'current');
      }
    }
  };

  const handleQuickSilentRevert = async () => {
    if (!onRevertPreviousStage || isRevertingQuick || isLoading) return;
    if (updateScope === 'specific_customers' && selectedTargetIds.length === 0) {
      setErrorMsg('يرجى تحديد عميل أو طلب واحد على الأقل لتنفيذ الإرجاع.');
      return;
    }
    try {
      setIsRevertingQuick(true);
      setErrorMsg(null);
      await onRevertPreviousStage(
        shipment,
        updateScope !== 'master_only',
        updateScope === 'exclude_selected' ? excludedCustomerIds : undefined,
        updateScope === 'specific_customers' ? selectedTargetIds : undefined
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'حدث خطأ أثناء إرجاع الشحنة للمرحلة السابقة.');
    } finally {
      setIsRevertingQuick(false);
    }
  };

  const handleProceedClick = () => {
    if (updateScope === 'specific_customers' && selectedTargetIds.length === 0) {
      setErrorMsg('يرجى تحديد عميل أو طلب واحد على الأقل لتطبيق التحديث عليه.');
      return;
    }
    setErrorMsg(null);
    setShowConfirmDialog(true);
  };

  const handleFinalConfirm = async () => {
    if (isLoading) return;
    if (updateScope === 'specific_customers' && selectedTargetIds.length === 0) {
      setErrorMsg('يرجى تحديد عميل أو طلب واحد على الأقل لتطبيق التحديث عليه.');
      setShowConfirmDialog(false);
      return;
    }
    try {
      setIsLoading(true);
      setErrorMsg(null);
      const isCompleted = selectedStage === 8 ? markAsDelivered : false;
      const effectiveStatus: ShipmentStatus = isCompleted
        ? 'completed'
        : targetStatus === 'completed'
        ? 'current'
        : targetStatus;

      const syncAll = updateScope !== 'master_only';

      await onConfirmUpdate(
        shipment.id,
        selectedStage,
        selectedStage === 8 ? markAsDelivered : false,
        syncAll,
        effectiveStatus,
        customNotes.trim() || undefined,
        {
          silent: silentMode,
          excludedCustomerIds: updateScope === 'exclude_selected' ? excludedCustomerIds : undefined,
          targetCustomerIds: updateScope === 'specific_customers' ? selectedTargetIds : undefined,
        }
      );
      setShowConfirmDialog(false);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'حدث خطأ أثناء تحديث المرحلة.');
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
          className="w-full max-w-xl bg-[#F3F4F6] rounded-3xl shadow-2xl overflow-hidden border border-slate-300 flex flex-col max-h-[90dvh] transition-colors"
        >
          {/* Header */}
          <div className="p-5 sm:p-6 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] shadow-xs">
                <RefreshCw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">تحديث مرحلة الشحنة</h3>
                <p className="text-xs text-[#C5A059] font-mono font-bold" dir="ltr">
                  {shipment.trackingNumber} — {shipment.customerName}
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

          {/* Stage Selector Content */}
          <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
            <div className="p-3.5 rounded-2xl bg-white border border-slate-300 text-[#1A3668] text-xs font-semibold flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C5A059] shrink-0" />
                <span>
                  المرحلة الحالية: <strong className="text-[#1A3668] font-black">{shipment.currentStage}</strong> (المرحلة {shipment.currentStageNumber})
                </span>
              </div>
              <span className="text-[11px] px-2.5 py-1 rounded-lg bg-[#1A3668] text-[#C5A059] font-bold">
                {shipment.status === 'completed' ? '✅ مكتملة ومُسلّمة' : shipment.status === 'paused' ? '⏸️ متوقفة مؤقتاً' : '⚡ نشطة'}
              </span>
            </div>

            {/* Quick Silent Revert Bar */}
            {canRevertPrevious && onRevertPreviousStage && (
              <div className="p-3.5 rounded-2xl bg-[#1A3668]/5 border border-[#1A3668]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-right">
                  <div className="text-xs font-black text-[#1A3668] flex items-center gap-1.5">
                    <BellOff className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>إرجاع سريع للمرحلة السابقة (بدون إشعارات)</span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {updateScope === 'specific_customers'
                      ? `إرجاع (${selectedTargetIds.length}) عميل/طلب محدد خطوة واحدة للخلف بصمت دون إرسال إشعارات`
                      : `إرجاع إلى #${prevStageNumber} (${prevStageConfig?.stageName}) مباشرة دون إرسال أي إشعار للعميل`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleQuickSilentRevert}
                  disabled={isRevertingQuick || isLoading}
                  className="px-3.5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black flex items-center justify-center gap-1.5 shrink-0 cursor-pointer border border-[#C5A059] disabled:opacity-60"
                >
                  {isRevertingQuick ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C5A059]" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5 text-[#C5A059]" />
                  )}
                  <span>
                    {updateScope === 'specific_customers'
                      ? `إرجاع المحددين (${selectedTargetIds.length})`
                      : `إرجاع للمرحلة #${prevStageNumber}`}
                  </span>
                </button>
              </div>
            )}

            <label className="block text-xs font-black text-[#1A3668] uppercase tracking-wider text-right">
              اختر المرحلة اللوجستية المستهدفة (مع الرموز والمدد):
            </label>

            <div className="space-y-2">
              {DEFAULT_STAGE_CONFIG.map((conf) => {
                const isSelected = selectedStage === conf.stageNumber;
                const isCurrent = shipment.currentStageNumber === conf.stageNumber;
                const StageIcon = getStageIconComponent(conf.icon, conf.stageNumber);
                const emoji = getStageEmoji(conf.stageNumber, conf.icon);

                return (
                  <div
                    key={conf.stageNumber}
                    onClick={() => handleSelectStage(conf.stageNumber)}
                    className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? 'bg-white border-[#C5A059] ring-2 ring-[#C5A059] shadow-sm'
                        : isCurrent
                        ? 'bg-white border-[#1A3668]/50'
                        : 'bg-white border-slate-300 hover:border-[#C5A059]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-10 h-10 rounded-2xl font-bold text-xs flex items-center justify-center relative ${
                          isSelected
                            ? 'bg-[#C5A059] text-[#1A3668] shadow-xs'
                            : 'bg-[#F3F4F6] border border-slate-300 text-[#1A3668]'
                        }`}
                      >
                        <StageIcon className="w-5 h-5 stroke-[2]" />
                        <span className="absolute -bottom-1 -right-1 text-[10px]">
                          {emoji}
                        </span>
                      </div>
                      <div className="text-right">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-400">
                            #{conf.stageNumber}
                          </span>
                          <span className="text-sm font-black text-[#1A3668]">
                            {conf.stageName}
                          </span>
                          {isCurrent && (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#1A3668] text-white">
                              الحالية
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-slate-500 font-medium block mt-0.5">
                          {conf.location} • مدة {conf.durationDays} يوم
                        </span>
                      </div>
                    </div>

                    <div
                      className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                        isSelected
                          ? 'border-[#C5A059] bg-[#C5A059]'
                          : 'border-slate-400 bg-white'
                      }`}
                    >
                      {isSelected && <div className="w-2 h-2 rounded-full bg-[#1A3668]" />}
                    </div>
                  </div>
                );
              })}
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Consolidated Shipment Smart Update Scope Option */}
            {additionalCustomers.length > 0 && (
              <div className="p-4 rounded-2xl bg-white border border-slate-300 space-y-3 shadow-xs">
                <div className="text-xs font-black text-[#1A3668] flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#C5A059]" />
                    <span>نطاق التحديث الذكي (شحنة مجمعة — {additionalCustomers.length + 1} عملاء):</span>
                  </div>
                  <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-[#C5A059]/20 text-[#1A3668] font-black border border-[#C5A059]">
                    {updateScope === 'all'
                      ? 'تحديث كامل لجميع العملاء'
                      : updateScope === 'exclude_selected'
                      ? `تحديث ذكي (استثناء ${excludedCustomerIds.length})`
                      : updateScope === 'specific_customers'
                      ? `عملاء محددون (${selectedTargetIds.length})`
                      : 'تحديث البوليصة فقط'}
                  </span>
                </div>

                {/* Smart Auto-Suggestion Banner */}
                {smartExcludeMap.size > 0 && (
                  <div className="p-2.5 rounded-xl bg-[#1A3668]/5 border border-[#C5A059]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 text-[#1A3668] font-bold">
                      <Sparkles className="w-3.5 h-3.5 text-[#C5A059] shrink-0" />
                      <span>
                        رصد النظام الذكي <strong>({smartExcludeMap.size})</strong> عميل لديه مرحلة مخصصة أو مُسلّم/متأخر
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={applySmartExclusions}
                      className="px-2.5 py-1 rounded-lg bg-[#1A3668] text-[#C5A059] font-black hover:bg-[#132649] transition-colors cursor-pointer shrink-0"
                    >
                      تطبيق الاستثناء الذكي
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setUpdateScope('all')}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                      updateScope === 'all'
                        ? 'bg-[#1A3668] text-white border-[#C5A059] font-bold shadow-xs'
                        : 'bg-[#F3F4F6] text-slate-700 border-slate-300 hover:border-[#C5A059]'
                    }`}
                  >
                    <div className="font-bold flex items-center gap-1">
                      <span className="text-[#C5A059]">✨</span>
                      <span>تحديث كامل</span>
                    </div>
                    <div className="text-[11px] opacity-85 mt-0.5">
                      تطبيق المرحلة على كل العملاء ({additionalCustomers.length + 1})
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUpdateScope('exclude_selected')}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                      updateScope === 'exclude_selected'
                        ? 'bg-[#1A3668] text-white border-[#C5A059] font-bold shadow-xs'
                        : 'bg-[#F3F4F6] text-slate-700 border-slate-300 hover:border-[#C5A059]'
                    }`}
                  >
                    <div className="font-bold flex items-center gap-1">
                      <UserX className="w-3.5 h-3.5 text-[#C5A059]" />
                      <span>استثناء عميل</span>
                    </div>
                    <div className="text-[11px] opacity-85 mt-0.5">
                      تحديث الكل مع استثناء عملاء محددين
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUpdateScope('specific_customers')}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                      updateScope === 'specific_customers'
                        ? 'bg-[#1A3668] text-white border-[#C5A059] font-bold shadow-xs'
                        : 'bg-[#F3F4F6] text-slate-700 border-slate-300 hover:border-[#C5A059]'
                    }`}
                  >
                    <div className="font-bold flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-[#C5A059]" />
                      <span>عملاء / طلبات محددة</span>
                    </div>
                    <div className="text-[11px] opacity-85 mt-0.5">
                      تحديث طلب أو عملاء معينين فقط (رئيسي أو إضافي)
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUpdateScope('master_only')}
                    className={`p-3 rounded-xl border text-right transition-all cursor-pointer ${
                      updateScope === 'master_only'
                        ? 'bg-[#1A3668] text-white border-[#C5A059] font-bold shadow-xs'
                        : 'bg-[#F3F4F6] text-slate-700 border-slate-300 hover:border-[#C5A059]'
                    }`}
                  >
                    <div className="font-bold flex items-center gap-1">
                      <span className="text-[#C5A059]">👤</span>
                      <span>البوليصة فقط</span>
                    </div>
                    <div className="text-[11px] opacity-85 mt-0.5">
                      الاحتفاظ بمراحل كل الإضافيين كما هي
                    </div>
                  </button>
                </div>

                {/* Smart Customer Exclusion Checklist */}
                {updateScope === 'exclude_selected' && (
                  <div className="p-3 rounded-xl bg-[#F3F4F6] border border-slate-300 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-black text-[#1A3668]">
                        اختر العملاء المستثنين (ستُحفظ مراحلهم وبياناتهم الحالية دون تغيير):
                      </span>
                      <div className="flex items-center gap-1.5">
                        {smartExcludeMap.size > 0 && (
                          <button
                            type="button"
                            onClick={applySmartExclusions}
                            className="px-2 py-0.5 rounded-md bg-[#C5A059]/25 text-[#1A3668] font-bold hover:bg-[#C5A059]/40 cursor-pointer"
                          >
                            المخصصون تلقائياً
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setExcludedCustomerIds(additionalCustomers.map((c) => c.id))}
                          className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-[#1A3668] font-bold hover:bg-slate-100 cursor-pointer"
                        >
                          استثناء الكل
                        </button>
                        <button
                          type="button"
                          onClick={() => setExcludedCustomerIds([])}
                          className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-600 font-bold hover:bg-slate-100 cursor-pointer"
                        >
                          إلغاء الكل
                        </button>
                      </div>
                    </div>

                    {/* Primary owner note */}
                    <div className="px-2.5 py-2 rounded-lg bg-white/80 border border-slate-200 flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-2 font-bold text-[#1A3668]">
                        <span className="px-1.5 py-0.5 rounded bg-[#1A3668] text-[#C5A059] text-[10px]">رئيسي</span>
                        <span>{shipment.customerName}</span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-bold">يتبع بوليصة الشحنة العامة (#{selectedStage})</span>
                    </div>

                    <div className="max-h-44 overflow-y-auto space-y-1.5 pr-0.5">
                      {additionalCustomers.map((ac, acIdx) => {
                        const isExcluded = excludedCustomerIds.includes(ac.id);
                        const smartReason = smartExcludeMap.get(ac.id);
                        return (
                          <label
                            key={`excl-ac-${ac.id || 'ac'}-${acIdx}`}
                            onClick={() => toggleExcludedCustomer(ac.id)}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all text-xs ${
                              isExcluded
                                ? 'bg-amber-50 border-[#C5A059] shadow-2xs'
                                : 'bg-white border-slate-200 hover:border-[#1A3668]/40'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                  isExcluded
                                    ? 'bg-[#1A3668] border-[#1A3668] text-[#C5A059]'
                                    : 'bg-white border-slate-400'
                                }`}
                              >
                                {isExcluded && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                              <div className="min-w-0 text-right">
                                <div className="font-black text-[#1A3668] flex items-center gap-1.5 flex-wrap">
                                  <span className="truncate">{ac.name}</span>
                                  {ac.customerOrderNumber && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[#F3F4F6] text-slate-600 border border-slate-200">
                                      {ac.customerOrderNumber}
                                    </span>
                                  )}
                                  {smartReason && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#C5A059]/20 text-[#1A3668] font-bold inline-flex items-center gap-0.5">
                                      <Lock className="w-2.5 h-2.5 text-[#C5A059]" />
                                      {smartReason}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  المرحلة الحالية: #{ac.currentStageNumber || 1} ({ac.currentStage || 'تجهيز الطلب'})
                                </div>
                              </div>
                            </div>

                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-lg shrink-0 ${
                                isExcluded
                                  ? 'bg-[#1A3668] text-[#C5A059]'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {isExcluded ? 'مُستثنى (محفوظ)' : `سيُحدَّث إلى #${selectedStage}`}
                            </span>
                          </label>
                        );
                      })}
                    </div>

                    <div className="text-[11px] font-bold text-[#1A3668] flex items-center justify-between pt-1 border-t border-slate-200">
                      <span>سيتم تحديث الشحنة و({includedAdditionalCount}) عميل إضافي</span>
                      <span className="text-amber-700">مُستثنى ومحفوظ: {excludedCustomerIds.length} عميل</span>
                    </div>
                  </div>
                )}

                {/* Arbitrary Subset Customer/Order Checklist (includes Primary + Additional) */}
                {updateScope === 'specific_customers' && (
                  <div className="p-3 rounded-xl bg-[#F3F4F6] border border-slate-300 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-black text-[#1A3668]">
                        حدد الطلبات / العملاء المطلوب تحديثهم (والبقية يُحفظون كما هم):
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedTargetIds([
                              'primary',
                              ...additionalCustomers.map((c) => c.id),
                            ])
                          }
                          className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-[#1A3668] font-bold hover:bg-slate-100 cursor-pointer"
                        >
                          تحديد الكل
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedTargetIds([])}
                          className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-600 font-bold hover:bg-slate-100 cursor-pointer"
                        >
                          إلغاء الكل
                        </button>
                      </div>
                    </div>

                    <div className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5">
                      {/* Primary Owner Entry */}
                      {(() => {
                        const isPrimaryChecked = selectedTargetIds.includes('primary');
                        return (
                          <label
                            key="primary"
                            onClick={() => toggleTargetCustomer('primary')}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all text-xs ${
                              isPrimaryChecked
                                ? 'bg-[#1A3668]/5 border-[#1A3668] shadow-2xs'
                                : 'bg-white border-slate-200 hover:border-[#1A3668]/40'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                  isPrimaryChecked
                                    ? 'bg-[#1A3668] border-[#1A3668] text-[#C5A059]'
                                    : 'bg-white border-slate-400'
                                }`}
                              >
                                {isPrimaryChecked && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                              <div className="min-w-0 text-right">
                                <div className="font-black text-[#1A3668] flex items-center gap-1.5 flex-wrap">
                                  <span className="px-1.5 py-0.5 rounded bg-[#1A3668] text-[#C5A059] text-[10px]">
                                    رئيسي
                                  </span>
                                  <span className="truncate">{shipment.customerName}</span>
                                  {(shipment.customerOrderNumber || shipment.orderNumber) && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[#F3F4F6] text-slate-600 border border-slate-200">
                                      {shipment.customerOrderNumber || shipment.orderNumber}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  المرحلة الحالية: #{shipment.currentStageNumber} ({shipment.currentStage})
                                </div>
                              </div>
                            </div>

                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-lg shrink-0 ${
                                isPrimaryChecked
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {isPrimaryChecked ? `سيُحدَّث إلى #${selectedStage}` : 'محفوظ كما هو'}
                            </span>
                          </label>
                        );
                      })()}

                      {additionalCustomers.map((ac, acIdx) => {
                        const isChecked = selectedTargetIds.includes(ac.id);
                        const smartReason = smartExcludeMap.get(ac.id);
                        return (
                          <label
                            key={`sel-ac-${ac.id || 'ac'}-${acIdx}`}
                            onClick={() => toggleTargetCustomer(ac.id)}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all text-xs ${
                              isChecked
                                ? 'bg-[#1A3668]/5 border-[#1A3668] shadow-2xs'
                                : 'bg-white border-slate-200 hover:border-[#1A3668]/40'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                  isChecked
                                    ? 'bg-[#1A3668] border-[#1A3668] text-[#C5A059]'
                                    : 'bg-white border-slate-400'
                                }`}
                              >
                                {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                              <div className="min-w-0 text-right">
                                <div className="font-black text-[#1A3668] flex items-center gap-1.5 flex-wrap">
                                  <span className="truncate">{ac.name}</span>
                                  {ac.customerOrderNumber && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[#F3F4F6] text-slate-600 border border-slate-200">
                                      {ac.customerOrderNumber}
                                    </span>
                                  )}
                                  {smartReason && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#C5A059]/20 text-[#1A3668] font-bold inline-flex items-center gap-0.5">
                                      <Lock className="w-2.5 h-2.5 text-[#C5A059]" />
                                      {smartReason}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  المرحلة الحالية: #{ac.currentStageNumber || 1} ({ac.currentStage || 'تجهيز الطلب'})
                                </div>
                              </div>
                            </div>

                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-lg shrink-0 ${
                                isChecked
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {isChecked ? `سيُحدَّث إلى #${selectedStage}` : 'محفوظ كما هو'}
                            </span>
                          </label>
                        );
                      })}
                    </div>

                    <div className="text-[11px] font-bold text-[#1A3668] flex items-center justify-between pt-1 border-t border-slate-200">
                      <span>المحدد للتحديث: ({selectedTargetIds.length}) من ({additionalCustomers.length + 1})</span>
                      <span className="text-slate-600">
                        {selectedTargetIds.includes('primary')
                          ? 'يشمل صاحب البوليصة الرئيسي'
                          : 'البوليصة الرئيسية تبقى كما هي'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Special Options if Stage 8 is selected */}
            {selectedStage === 8 && (
              <div className="p-4 rounded-2xl bg-white border border-slate-300 space-y-3 shadow-xs">
                <div className="text-xs font-black text-[#1A3668]">
                  خيارات المرحلة 8 (التوصيل للعميل):
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setMarkAsDelivered(false)}
                    className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                      !markAsDelivered
                        ? 'bg-[#1A3668] text-white border-[#C5A059] font-bold shadow-xs'
                        : 'bg-[#F3F4F6] border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="font-bold">🛵 جاري التوصيل (نشطة)</div>
                    <div className="text-[11px] text-slate-400">مع المندوب للتسليم اليوم</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMarkAsDelivered(true)}
                    className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                      markAsDelivered
                        ? 'bg-[#1A3668] text-[#C5A059] font-bold shadow-xs border-[#C5A059]'
                        : 'bg-[#F3F4F6] border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="font-bold">✅ تم التسليم بنجاح</div>
                    <div className="text-[11px] opacity-80">إغلاق الشحنة كمكتملة</div>
                  </button>
                </div>
              </div>
            )}

            {/* Shipment Status & Delay Control */}
            <div className="p-4 rounded-2xl bg-white border border-slate-300 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-[#1A3668]">
                  حالة الشحنة والتأخير (Shipment Status & Delay):
                </span>
                <span className="text-[11px] text-slate-500 font-bold">تحكم فوري بالحالة</span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setTargetStatus('current')}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer text-xs font-black ${
                    targetStatus === 'current'
                      ? 'bg-[#1A3668] text-white border-[#C5A059] shadow-xs'
                      : 'bg-[#F3F4F6] text-slate-700 border-slate-300 hover:border-[#1A3668]'
                  }`}
                >
                  ⚡ نشطة وطبيعية
                </button>

                <button
                  type="button"
                  onClick={() => setTargetStatus('delayed')}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer text-xs font-black ${
                    targetStatus === 'delayed'
                      ? 'bg-[#C5A059] text-[#1A3668] border-[#1A3668] shadow-xs'
                      : 'bg-[#F3F4F6] text-[#1A3668] border-slate-300 hover:border-[#C5A059]'
                  }`}
                >
                  ⚠️ يوجد تأخير
                </button>

                <button
                  type="button"
                  onClick={() => setTargetStatus('paused')}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer text-xs font-black ${
                    targetStatus === 'paused'
                      ? 'bg-[#1A3668] text-[#C5A059] border-[#C5A059] shadow-xs'
                      : 'bg-[#F3F4F6] text-slate-700 border-slate-300 hover:border-slate-400'
                  }`}
                >
                  ⏸️ إيقاف مؤقت
                </button>
              </div>

              {/* Silent Update Toggle (No Notifications) */}
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F3F4F6] border border-slate-300 cursor-pointer hover:border-[#C5A059] transition-colors">
                <div className="text-right">
                  <div className="text-xs font-black text-[#1A3668] flex items-center gap-1.5">
                    <BellOff className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>تحديث صامت بدون إشعارات</span>
                  </div>
                  <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                    يعدّل المرحلة أو يُرجعها بدون إنشاء أو إرسال أي إشعار للعميل
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={silentMode}
                  onChange={(e) => setSilentMode(e.target.checked)}
                  className="w-4 h-4 accent-[#1A3668] rounded cursor-pointer shrink-0"
                />
              </label>

              {/* Note / Delay Reason input */}
              <div>
                <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                  {targetStatus === 'delayed' ? 'سبب التأخير اللوجستي (اختياري، يظهر للعميل في الإشعار):' : 'ملاحظة التحديث / السجل (اختياري):'}
                </label>
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder={targetStatus === 'delayed' ? 'مثال: إجراءات جمركية إضافية في المنفذ، جاري التخليص السريع' : 'مثال: تم فرز وتجهيز الطرود بنجاح'}
                  className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-semibold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="p-4 bg-white border-t border-slate-300 flex items-center justify-end gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-[#1A3668] font-bold text-xs hover:bg-[#F3F4F6] transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              onClick={handleProceedClick}
              className="px-5 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white font-black text-xs transition-colors flex items-center gap-2 cursor-pointer border border-[#C5A059]"
            >
              <span>متابعة التحديث</span>
              <ArrowLeft className="w-3.5 h-3.5 text-[#C5A059]" />
            </button>
          </div>

          {/* Mandatory Confirmation Modal */}
          {showConfirmDialog && (
            <div className="absolute inset-0 bg-black/70 z-60 backdrop-blur-xs flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-[#F3F4F6] rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-300 text-center"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#1A3668] text-[#C5A059] mx-auto flex items-center justify-center mb-4 border border-[#C5A059]/40 shadow-xs">
                  {silentMode ? <BellOff className="w-7 h-7" /> : <AlertTriangle className="w-7 h-7" />}
                </div>

                <h4 className="text-lg font-black text-[#1A3668] mb-2">
                  هل أنت متأكد من تحديث مرحلة الشحنة؟
                </h4>

                <p className="text-xs sm:text-sm text-slate-700 leading-relaxed mb-4">
                  سيتم نقل الشحنة <strong>({shipment.trackingNumber})</strong> إلى مرحلة{' '}
                  <strong className="text-[#1A3668] font-black underline decoration-[#C5A059]">({targetStageConfig?.stageName})</strong>
                  {selectedStage === 8 && markAsDelivered ? ' وتأكيد التسليم النهائي كـ مكتملة' : ''}
                  {silentMode
                    ? ' بشكل صامت (بدون إنشاء أو إرسال أي إشعارات للعميل).'
                    : '، وتسجيل حركة في سجل الشحنة وإرسال إشعار فوري للعميل.'}
                </p>

                {additionalCustomers.length > 0 && (
                  <div className="mb-5 p-3 rounded-2xl bg-white border border-slate-300 text-right text-xs space-y-1.5">
                    {updateScope === 'all' && (
                      <>
                        <div className="font-bold text-[#1A3668]">
                          ✨ الخيار الأول (تحديث الشحنة بالكامل): سيتم تحديث جميع عملاء الشحنة ({additionalCustomers.length + 1} طلبات) على جدول زمني موحد.
                        </div>
                        <div className="text-[11px] text-slate-600">
                          ملاحظة: سيتم توحيد وإزالة أي استثناءات فردية سابقة لتسير جميع الطلبات بنفس المرحلة.
                        </div>
                      </>
                    )}
                    {updateScope === 'master_only' && (
                      <div className="font-bold text-[#1A3668]">
                        👤 بوليصة الشحنة فقط: سيتم الاحتفاظ بمراحل جميع العملاء الإضافيين دون تغيير.
                      </div>
                    )}
                    {updateScope === 'exclude_selected' && (
                      <>
                        <div className="font-bold text-[#1A3668]">
                          🛡️ تحديث ذكي: تحديث البوليصة + ({includedAdditionalCount}) عميل، مع استثناء ({excludedNames.length}) عميل:
                        </div>
                        {excludedNames.length > 0 && (
                          <div className="text-[11px] text-amber-800 font-semibold">
                            المُستثنون (تُحفظ مراحلهم وبياناتهم): {excludedNames.join('، ')}
                          </div>
                        )}
                      </>
                    )}
                    {updateScope === 'specific_customers' && (
                      <>
                        <div className="font-bold text-[#1A3668]">
                          {selectedTargetIds.length === 1
                            ? `🎯 الخيار الثاني (تحديث فردي استثنائي): 1 طلب فقط — لا يؤثر على المرحلة الرئيسية أو باقي العملاء (${additionalCustomers.length} طلب):`
                            : `🎯 تحديث طلبات محددة فقط (${selectedTargetIds.length} من ${additionalCustomers.length + 1} طلبات):`}
                        </div>
                        {selectedTargetNames.length > 0 && (
                          <div className="text-[11px] text-emerald-800 font-semibold">
                            المستهدف بالتحديث: {selectedTargetNames.join('، ')}
                          </div>
                        )}
                        {selectedTargetIds.length === 1 && (
                          <div className="text-[11px] text-amber-800 font-semibold">
                            🔒 لن يتأثر المسار الرئيسي للشحنة أو مؤقتات بقية العملاء إطلاقاً.
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-center gap-3">
                  <button
                    onClick={() => setShowConfirmDialog(false)}
                    disabled={isLoading}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-[#1A3668] font-bold text-xs hover:bg-[#F3F4F6] cursor-pointer"
                  >
                    تراجع
                  </button>
                  <button
                    onClick={handleFinalConfirm}
                    disabled={isLoading}
                    className="px-6 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white font-black text-xs shadow-md flex items-center gap-2 cursor-pointer border border-[#C5A059]"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-[#C5A059]" />
                        <span>جاري التحديث...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle className="w-4 h-4 text-[#C5A059]" />
                        <span>نعم، تأكيد وتحديث</span>
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
