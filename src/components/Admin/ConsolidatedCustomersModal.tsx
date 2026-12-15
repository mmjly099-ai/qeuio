import React, { useState, useRef, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Users,
  X,
  Phone,
  Package,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
  ExternalLink,
  MessageCircle,
  Copy,
  Check,
  Search,
  ArrowRight,
  Layers,
  ChevronDown,
  AlertTriangle,
  Zap,
  FileText,
  MapPin,
  ShoppingBag,
  Tag,
  Calendar,
  DollarSign,
  Edit2,
  Save,
  User,
  Info,
  Sparkles,
  Maximize2,
  Minimize2,
  Lock,
  Bell,
  BellOff,
  UserX,
  PauseCircle,
  RotateCcw,
  RefreshCw,
  ShieldCheck,
  History,
} from 'lucide-react';
import {
  Shipment,
  ShipmentCustomer,
  ShipmentStage,
  ShipmentStatus,
  Customer,
  AdminUser,
  ConsolidatedShipmentMetrics,
  AuditLog,
} from '../../types';
import { TrackingAPI } from '../../services/api';
import { DEFAULT_STAGE_CONFIG } from '../../data/initialData';
import { getStageIconComponent, getStageEmoji } from '../../utils/stageIcons';
import { getUnifiedTrackingUrl, copyToClipboard } from '../../utils/siteUrl';
import { formatArabicDate, formatArabicDateShort } from '../../utils/formatters';
import {
  buildCustomerStagesFromStageNumber,
  shouldSmartExcludeCustomer,
  updateConsolidatedSelectionStage,
  revertConsolidatedSelectionStage,
  ensureConsolidatedOrders,
} from '../../utils/stageEngine';
import { EditConsolidatedCustomerModal } from './EditConsolidatedCustomerModal';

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

export const generateCustomerOrderNumber = () => {
  return `ORD-${Math.floor(10000 + Math.random() * 90000)}`;
};

interface ConsolidatedCustomersModalProps {
  shipment: Shipment | null;
  onClose: () => void;
  onShipmentUpdated: (updated: Shipment) => void;
  onViewAsCustomer: (trackingNumber: string, phone: string) => void;
  savedCustomers?: Customer[];
  currentUser?: AdminUser;
}

export const ConsolidatedCustomersModal: React.FC<ConsolidatedCustomersModalProps> = ({
  shipment,
  onClose,
  onShipmentUpdated,
  onViewAsCustomer,
  savedCustomers = [],
  currentUser,
}) => {
  const [activeTab, setActiveTab] = useState<'editor' | 'list'>('editor');
  const [isMaximized, setIsMaximized] = useState(false);
  const [isAdding, setIsAdding] = useState(true);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newOrderLocation, setNewOrderLocation] = useState('');
  const [newShipmentSource, setNewShipmentSource] = useState('SHEIN');
  const [newCustomSource, setNewCustomSource] = useState('');
  const [newCustomerOrderNumber, setNewCustomerOrderNumber] = useState('');
  const [newOrderDate, setNewOrderDate] = useState(getTodayDateStr());
  const [newPackageDetails, setNewPackageDetails] = useState('');
  const [newItemsCount, setNewItemsCount] = useState<number | ''>('');
  const [newTotalAmount, setNewTotalAmount] = useState<number | ''>('');
  const [newPaidAmount, setNewPaidAmount] = useState<number | ''>('');
  const [newNotes, setNewNotes] = useState('');
  const [newStartStage, setNewStartStage] = useState<number>(1); // Default is Stage 1 (from the beginning)
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [copiedOrderNumber, setCopiedOrderNumber] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [formValidationNotice, setFormValidationNotice] = useState<string | null>(null);
  const [editingCustomerStageId, setEditingCustomerStageId] = useState<string | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<ShipmentCustomer | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Auto-calculated remaining amount
  const newCalculatedRemaining = useMemo(() => {
    if (newTotalAmount === '') return '';
    const total = Number(newTotalAmount) || 0;
    const paid = newPaidAmount === '' ? 0 : Number(newPaidAmount) || 0;
    return Math.max(0, total - paid);
  }, [newTotalAmount, newPaidAmount]);

  // Smart Bulk Update Dialog State (Full vs Exclude Customers vs Specific Targets)
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkTargetStage, setBulkTargetStage] = useState<number>(1);
  const [bulkScope, setBulkScope] = useState<'all' | 'exclude_selected' | 'specific_customers'>('all');
  const [bulkExcludedIds, setBulkExcludedIds] = useState<string[]>([]);
  const [bulkSelectedTargetIds, setBulkSelectedTargetIds] = useState<string[]>(['primary']);
  const [bulkSilent, setBulkSilent] = useState<boolean>(false);
  const [inlineSilent, setInlineSilent] = useState<boolean>(true);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const [isMasterPanelCollapsed, setIsMasterPanelCollapsed] = useState<boolean>(false);
  const [inlineDraft, setInlineDraft] = useState<{
    targetId: string;
    name: string;
    phone: string;
    customerOrderNumber: string;
    orderLocation: string;
    shipmentSource: string;
    packageDetails: string;
    itemsCount: string;
    totalAmount: string;
    paidAmount: string;
    notes: string;
    excludeFromAutoSync: boolean;
  } | null>(null);
  const [consolidatedMetrics, setConsolidatedMetrics] = useState<(ConsolidatedShipmentMetrics & { auditLogs?: AuditLog[] }) | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [isLoadingMetrics, setIsLoadingMetrics] = useState(false);
  const [masterTargetStage, setMasterTargetStage] = useState<number>(shipment?.currentStageNumber || 1);
  const [masterSilent, setMasterSilent] = useState<boolean>(false);
  const [masterCustomNote, setMasterCustomNote] = useState<string>('');
  const [showMasterConfirmModal, setShowMasterConfirmModal] = useState<boolean>(false);
  const [isMasterUpdating, setIsMasterUpdating] = useState<boolean>(false);
  const [isRetryingNotifs, setIsRetryingNotifs] = useState<boolean>(false);
  const [showAuditLogs, setShowAuditLogs] = useState<boolean>(false);

  // Mode 2 — Strict Single-Order Exceptional Override + Mandatory Confirmation state
  const [individualUpdateTarget, setIndividualUpdateTarget] = useState<{
    targetId: string;
    orderId: string;
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    isPrimary: boolean;
    currentStageNumber: number;
    currentStage: string;
    status?: ShipmentStatus;
  } | null>(null);
  const [indTargetStage, setIndTargetStage] = useState<number>(1);
  const [indTargetStatus, setIndTargetStatus] = useState<ShipmentStatus>('current');
  const [indCustomNote, setIndCustomNote] = useState<string>('');
  const [indSilent, setIndSilent] = useState<boolean>(false);
  const [showIndConfirmStep, setShowIndConfirmStep] = useState<boolean>(false);
  const [isIndUpdating, setIsIndUpdating] = useState<boolean>(false);

  const loadConsolidatedMetrics = async (targetShipmentId?: string) => {
    const sid = targetShipmentId || shipment?.id;
    if (!sid) return;
    try {
      setIsLoadingMetrics(true);
      const [metricsData, logsData] = await Promise.all([
        TrackingAPI.getConsolidatedMetrics(sid),
        TrackingAPI.getAuditLogs(sid),
      ]);
      if (metricsData) {
        setConsolidatedMetrics(metricsData);
        if (Array.isArray(metricsData.auditLogs) && metricsData.auditLogs.length > 0) {
          setAuditLogs(metricsData.auditLogs);
        } else {
          setAuditLogs(logsData || []);
        }
      } else {
        setAuditLogs(logsData || []);
      }
    } catch {
      // Non-fatal; local fallback metrics remain active
    } finally {
      setIsLoadingMetrics(false);
    }
  };

  useEffect(() => {
    setFormValidationNotice(null);
    setConfirmRemoveId(null);
    setEditingCustomerStageId(null);
    setInlineDraft(null);
    setIsBulkModalOpen(false);
    setShowMasterConfirmModal(false);
    setIndividualUpdateTarget(null);
    setShowIndConfirmStep(false);
    setMasterTargetStage(shipment?.currentStageNumber || 1);
    if (shipment?.id) {
      loadConsolidatedMetrics(shipment.id);
    }
  }, [shipment?.id, shipment?.currentStageNumber]);

  const normalizedOrders = useMemo(
    () => (!shipment ? [] : ensureConsolidatedOrders(shipment)),
    [shipment]
  );

  const liveMetricsSummary = useMemo(() => {
    if (!shipment) {
      return {
        masterTrackingNumber: '',
        customersCount: 0,
        ordersCount: 0,
        currentStageNumber: 1,
        currentStage: '',
        stageStartedAt: null as string | null,
        stageEstimatedAt: null as string | null,
        stageDurationDays: 1,
        remainingTimeMs: null as number | null,
        isOverdue: false,
        syncStatus: 'synced' as 'synced' | 'partial' | 'out_of_sync',
        outOfSyncOrderIds: [] as string[],
        notificationsSummary: { total: 0, sent: 0, failed: 0, pending: 0 },
      };
    }
    const activeStage = shipment.stages?.find((st) => st.stageNumber === shipment.currentStageNumber);
    const stageStartedAt =
      shipment.stageStartedAt ?? activeStage?.startedAt ?? consolidatedMetrics?.stageStartedAt ?? shipment.updatedAt ?? shipment.createdAt ?? null;
    const stageEstimatedAt =
      shipment.stageEstimatedAt ?? activeStage?.estimatedAt ?? consolidatedMetrics?.stageEstimatedAt ?? null;
    const stageDurationDays =
      shipment.stageDurationDays ?? activeStage?.durationDays ?? consolidatedMetrics?.stageDurationDays ?? 1;
    const remainingTimeMs =
      stageEstimatedAt
        ? new Date(stageEstimatedAt).getTime() - Date.now()
        : consolidatedMetrics?.remainingTimeMs ?? null;
    const isOverdue =
      remainingTimeMs !== null ? remainingTimeMs < 0 && shipment.status !== 'completed' : Boolean(consolidatedMetrics?.isOverdue);
    const outOfSyncOrderIds = normalizedOrders
      .filter(
        (o) =>
          o.currentStageNumber !== shipment.currentStageNumber ||
          o.status !== shipment.status ||
          Boolean(o.isExceptionalOverride) ||
          Boolean(o.differsFromMasterStage)
      )
      .map((o) => o.orderId);
    const syncStatus: 'synced' | 'partial' | 'out_of_sync' =
      outOfSyncOrderIds.length === 0
        ? 'synced'
        : outOfSyncOrderIds.length < normalizedOrders.length
        ? 'partial'
        : 'out_of_sync';

    const uniquePhonesCount =
      new Set(
        [shipment.phone, ...(shipment.additionalCustomers || []).map((c) => c.phone)]
          .map((p) => (p || '').replace(/\D/g, '').replace(/^00/, '').slice(-9))
          .filter(Boolean)
      ).size || (1 + (shipment.additionalCustomers?.length || 0));

    return {
      masterTrackingNumber: consolidatedMetrics?.masterTrackingNumber || shipment.trackingNumber,
      customersCount: consolidatedMetrics?.customersCount ?? uniquePhonesCount,
      ordersCount: consolidatedMetrics?.ordersCount ?? normalizedOrders.length,
      currentStageNumber: shipment.currentStageNumber,
      currentStage: shipment.currentStage,
      stageStartedAt,
      stageEstimatedAt,
      stageDurationDays,
      remainingTimeMs,
      isOverdue,
      syncStatus,
      outOfSyncOrderIds,
      notificationsSummary: consolidatedMetrics?.notificationsSummary || {
        total: 0,
        sent: 0,
        failed: 0,
        pending: 0,
      },
    };
  }, [consolidatedMetrics, shipment, normalizedOrders]);

  if (!shipment) return null;

  const formatCountdownArabic = (ms: number | null, overdue: boolean) => {
    if (shipment.status === 'completed' || shipment.currentStageNumber === 8) {
      return 'مكتملة ومُسلّمة ✓';
    }
    if (ms === null) return 'غير محدد';
    const absMs = Math.abs(ms);
    const totalHours = Math.floor(absMs / (1000 * 60 * 60));
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    const parts: string[] = [];
    if (days > 0) parts.push(`${days} يوم`);
    if (hours > 0 || days === 0) parts.push(`${hours} ساعة`);
    return overdue ? `متأخر بـ ${parts.join(' و ')}` : `متبقي ${parts.join(' و ')}`;
  };

  const handleAdvanceMasterConsolidated = async () => {
    if (isMasterUpdating) return;
    setIsMasterUpdating(true);
    setFormValidationNotice(null);
    try {
      const adminName = currentUser?.name || 'مدير النظام';
      const isDelivered = masterTargetStage === 8;
      const res = await TrackingAPI.advanceConsolidatedMasterStage(shipment.id, {
        targetStageNumber: masterTargetStage,
        adminName,
        markAsDelivered: isDelivered,
        targetStatus: isDelivered ? 'completed' : 'current',
        customNotes: masterCustomNote.trim() || undefined,
        silent: masterSilent,
        force: true,
      });
      if (!res.success || !res.shipment) {
        setFormValidationNotice(res.error || 'تعذر تنفيذ التحديث الموحد للشحنة المجمعة');
        return;
      }
      onShipmentUpdated(res.shipment);
      setShowMasterConfirmModal(false);
      setMasterCustomNote('');
      setSuccessToast(
        masterSilent
          ? `✓ تم تحديث الشحنة المجمعة بالكامل وتوحيد (${res.ordersUpdatedCount || res.affectedOrdersCount || normalizedOrders.length}) طلب للمرحلة #${masterTargetStage} بصمت`
          : `✓ تم توحيد (${res.ordersUpdatedCount || res.affectedOrdersCount || normalizedOrders.length}) طلب للمرحلة #${masterTargetStage} — أُرسل ${res.notificationsSentCount || 0} إشعار مخصص${(res.notificationsFailedCount || 0) > 0 ? ` (فشل ${res.notificationsFailedCount})` : ''}`
      );
      setTimeout(() => setSuccessToast(null), 4500);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      setFormValidationNotice(err?.message || 'حدث خطأ أثناء تحديث الشحنة المجمعة بالكامل');
    } finally {
      setIsMasterUpdating(false);
    }
  };

  const openIndividualOrderModal = (
    cust: typeof allCustomers[number],
    linkedOrder?: typeof normalizedOrders[number]
  ) => {
    const orderId = linkedOrder?.orderId || (cust.isPrimary ? shipment.orderId || `ord-${shipment.id}-primary` : cust.id);
    const targetId = cust.isPrimary ? 'primary' : cust.id;
    setIndividualUpdateTarget({
      targetId,
      orderId,
      orderNumber: cust.customerOrderNumber || linkedOrder?.orderNumber || 'بدون رقم',
      customerName: cust.name,
      customerPhone: cust.phone,
      isPrimary: cust.isPrimary,
      currentStageNumber: cust.currentStageNumber,
      currentStage: cust.currentStage,
      status: cust.status,
    });
    setIndTargetStage(cust.currentStageNumber || shipment.currentStageNumber || 1);
    setIndTargetStatus(cust.isDelivered ? 'completed' : cust.status || 'current');
    setIndCustomNote(cust.exceptionalNote || '');
    setIndSilent(false);
    setShowIndConfirmStep(false);
    setFormValidationNotice(null);
  };

  const handleConfirmIndividualOrderUpdate = async () => {
    if (!individualUpdateTarget || isIndUpdating) return;
    setIsIndUpdating(true);
    setFormValidationNotice(null);
    try {
      const adminName = currentUser?.name || 'مدير النظام';
      const isCompleted =
        indTargetStage === 8 &&
        indTargetStatus !== 'delayed' &&
        indTargetStatus !== 'paused' &&
        indTargetStatus !== 'current';
      const effectiveStatus: ShipmentStatus = isCompleted
        ? 'completed'
        : indTargetStatus === 'completed'
        ? 'current'
        : indTargetStatus;

      const res = await TrackingAPI.updateIndividualConsolidatedOrder(
        shipment.id,
        individualUpdateTarget.orderId,
        {
          mode: 'individual',
          targetOrderId: individualUpdateTarget.orderId,
          targetCustomerId: individualUpdateTarget.targetId,
          targetStageNumber: indTargetStage,
          adminName,
          markAsDelivered: isCompleted,
          targetStatus: effectiveStatus,
          customNote: indCustomNote.trim() || undefined,
          silent: indSilent,
        }
      );

      if (!res.success || !res.shipment) {
        setFormValidationNotice(res.error || 'تعذر تنفيذ التحديث الفردي للطلب المحدد');
        return;
      }

      onShipmentUpdated(res.shipment);
      const updatedCustName = individualUpdateTarget.customerName;
      setIndividualUpdateTarget(null);
      setShowIndConfirmStep(false);
      setSuccessToast(
        indSilent
          ? `✓ تم تحديث طلب (${updatedCustName}) بشكل فردي استثنائي (#${indTargetStage}) بصمت دون التأثير على الشحنة الرئيسية`
          : `✓ تم تحديث طلب (${updatedCustName}) للمرحلة #${indTargetStage} وإرسال إشعار خاص للعميل فقط`
      );
      setTimeout(() => setSuccessToast(null), 4500);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      setFormValidationNotice(err?.message || 'حدث خطأ أثناء تنفيذ التحديث الفردي للطلب');
    } finally {
      setIsIndUpdating(false);
    }
  };

  const handleRetryFailedNotifs = async () => {
    if (isRetryingNotifs) return;
    setIsRetryingNotifs(true);
    try {
      const res = await TrackingAPI.retryFailedNotifications(
        shipment.id,
        currentUser?.name || 'مدير النظام'
      );
      if (res.success) {
        setSuccessToast(
          `✓ تم إعادة إرسال (${res.sentCount}) إشعار بنجاح${res.failedCount > 0 ? `، المتبقي فشل: ${res.failedCount}` : ' دون تكرار الإشعارات المرسلة'}`
        );
      } else {
        setFormValidationNotice(res.error || 'تعذر إعادة إرسال الإشعارات الفاشلة');
      }
      setTimeout(() => setSuccessToast(null), 4000);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      setFormValidationNotice(err?.message || 'حدث خطأ أثناء إعادة المحاولة');
    } finally {
      setIsRetryingNotifs(false);
    }
  };

  const allCustomers: Array<{
    id: string;
    orderId?: string;
    isPrimary: boolean;
    name: string;
    phone: string;
    orderLocation?: string;
    shipmentSource?: string;
    customerOrderNumber?: string;
    orderDate?: string;
    packageDetails?: string;
    itemsCount?: number;
    totalAmount?: number;
    paidAmount?: number;
    remainingAmount?: number;
    commissionAmount?: number;
    shippingCostAmount?: number;
    notes?: string;
    currentStageNumber: number;
    currentStage: string;
    status?: ShipmentStatus;
    isDelivered?: boolean;
    deliveryDate?: string;
    stages?: ShipmentStage[];
    isStageCustomized?: boolean;
    excludeFromAutoSync?: boolean;
    excludeReason?: string;
    isExceptionalOverride?: boolean;
    exceptionalOverrideAt?: string;
    exceptionalOverrideBy?: string;
    exceptionalNote?: string;
    differsFromMasterStage?: boolean;
  }> = [
    (() => {
      const pOverride = shipment.primaryOrderOverride?.isExceptionalOverride
        ? shipment.primaryOrderOverride
        : undefined;
      const effStageNum = pOverride
        ? pOverride.currentStageNumber
        : shipment.currentStageNumber;
      const effStage = pOverride
        ? pOverride.currentStage
        : shipment.currentStage;
      const effStatus = pOverride ? pOverride.status : shipment.status;
      const effDelivered = pOverride
        ? Boolean(pOverride.isDelivered || pOverride.status === 'completed')
        : shipment.status === 'completed';

      return {
        id: shipment.customerId || 'primary',
        orderId: pOverride?.orderId || shipment.orderId || `ord-${shipment.id}-primary`,
        isPrimary: true,
        name: shipment.customerName,
        phone: shipment.phone,
        orderLocation: shipment.orderLocation || shipment.destination,
        shipmentSource: shipment.shipmentSource || shipment.orderWebsite || 'SHEIN',
        customerOrderNumber: shipment.customerOrderNumber || shipment.orderNumber || shipment.orderId,
        orderDate: shipment.orderDate,
        packageDetails: shipment.notes || 'العميل الرئيسي المسجل للبوليصة',
        itemsCount: shipment.piecesCount,
        totalAmount: shipment.totalAmount || shipment.originalOrderPrice,
        paidAmount: shipment.paidAmount,
        remainingAmount: shipment.remainingAmount,
        commissionAmount: shipment.commissionAmount,
        shippingCostAmount: shipment.shippingCostAmount,
        notes: shipment.notes,
        currentStageNumber: effStageNum,
        currentStage: effStage,
        status: effStatus,
        isDelivered: effDelivered,
        deliveryDate: effDelivered
          ? pOverride?.deliveryDate || shipment.deliveryDate || shipment.deliveredAt
          : undefined,
        stages: pOverride?.stages && pOverride.stages.length > 0 ? pOverride.stages : shipment.stages,
        isExceptionalOverride: Boolean(pOverride?.isExceptionalOverride),
        exceptionalOverrideAt: pOverride?.exceptionalOverrideAt,
        exceptionalOverrideBy: pOverride?.exceptionalOverrideBy,
        exceptionalNote: pOverride?.exceptionalNote,
        differsFromMasterStage: Boolean(
          pOverride?.differsFromMasterStage ||
            effStageNum !== shipment.currentStageNumber
        ),
      };
    })(),
    ...(shipment.additionalCustomers || []).map((c) => {
      const stageNum = c.currentStageNumber || 1;
      const stageConf = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === stageNum) || DEFAULT_STAGE_CONFIG[0];
      const tot = c.totalAmount || c.originalOrderPrice;
      const paid = c.paidAmount;
      const rem = c.remainingAmount !== undefined
        ? c.remainingAmount
        : (tot !== undefined && paid !== undefined ? Math.max(0, tot - paid) : undefined);

      return {
        id: c.id,
        orderId: c.orderId || `ord-${shipment.id}-${c.id}`,
        isPrimary: false,
        name: c.name,
        phone: c.phone,
        orderLocation: c.orderLocation || c.deliveryAddress,
        shipmentSource: c.shipmentSource || c.orderWebsite || '',
        customerOrderNumber: c.customerOrderNumber,
        orderDate: c.orderDate,
        packageDetails: c.packageDetails,
        itemsCount: c.itemsCount,
        totalAmount: tot,
        paidAmount: paid,
        remainingAmount: rem,
        commissionAmount: c.commissionAmount,
        shippingCostAmount: c.shippingCostAmount,
        notes: c.notes,
        currentStageNumber: stageNum,
        currentStage: c.currentStage || stageConf.stageName,
        status: c.status,
        isDelivered: c.isDelivered,
        deliveryDate: c.deliveryDate,
        stages: c.stages,
        isStageCustomized: c.isStageCustomized,
        excludeFromAutoSync: c.excludeFromAutoSync,
        excludeReason: c.excludeReason,
        isExceptionalOverride: c.isExceptionalOverride,
        exceptionalOverrideAt: c.exceptionalOverrideAt,
        exceptionalOverrideBy: c.exceptionalOverrideBy,
        exceptionalNote: c.exceptionalNote,
        differsFromMasterStage: Boolean(
          c.differsFromMasterStage || stageNum !== shipment.currentStageNumber
        ),
      };
    }),
  ];

  const filteredCustomers = allCustomers.filter(
    (c) =>
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.phone.includes(searchTerm) ||
      (c.customerOrderNumber && c.customerOrderNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (c.orderLocation && c.orderLocation.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (c.packageDetails && c.packageDetails.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  // Normalize phone input (convert Arabic digits to English and trim)
  const handlePhoneChange = (val: string) => {
    const normalized = val
      .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
      .replace(/[^\d+]/g, '');
    setNewPhone(normalized);
  };

  const handleAddCustomer = async (e?: React.FormEvent, keepOpen: boolean = false) => {
    if (e) e.preventDefault();
    if (isSaving) return;
    setFormValidationNotice(null);

    const trimmedName = newName.trim();
    const trimmedPhone = newPhone.trim();
    const effectiveOrderNumber = newCustomerOrderNumber.trim();

    // Flexible Unrestricted Editor: Only show notice if completely blank across all fields
    if (
      !trimmedName &&
      !trimmedPhone &&
      !newPackageDetails.trim() &&
      newTotalAmount === '' &&
      newPaidAmount === '' &&
      !effectiveOrderNumber &&
      !newOrderLocation.trim() &&
      !newNotes.trim()
    ) {
      setFormValidationNotice('يرجى كتابة اسم العميل، أو رقم الهاتف، أو كود الطلب، أو تفاصيل الطرد للمتابعة');
      return;
    }

    const effectiveName =
      trimmedName ||
      (effectiveOrderNumber ? `عميل #${effectiveOrderNumber}` : `عميل مشترك #${(shipment.additionalCustomers?.length || 0) + 2}`);
    const effectivePhone = trimmedPhone || `77${Math.floor(1000000 + Math.random() * 9000000)}`;

    const currentList = shipment.additionalCustomers || [];
    const stageConf = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === newStartStage) || DEFAULT_STAGE_CONFIG[0];

    const effectiveSource =
      newShipmentSource === 'متجر آخر' ? newCustomSource.trim() || 'متجر آخر' : newShipmentSource.trim() || 'SHEIN';
    const cleanId = effectivePhone.replace(/\D/g, '').slice(-6) || String(Date.now()).slice(-6);

    const calcTotal = newTotalAmount !== '' ? Number(newTotalAmount) : undefined;
    const calcPaid = newPaidAmount !== '' ? Number(newPaidAmount) : undefined;
    const calcRem = calcTotal !== undefined ? Math.max(0, calcTotal - (calcPaid || 0)) : undefined;

    const now = new Date().toISOString();
    const isCustomStartStage = newStartStage !== shipment.currentStageNumber;
    const startStatus: ShipmentStatus = newStartStage === 8 ? 'completed' : 'current';

    const newCustomer: ShipmentCustomer = {
      id: `cust-sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: effectiveName,
      phone: effectivePhone,
      orderLocation: newOrderLocation.trim() || undefined,
      deliveryAddress: newOrderLocation.trim() || undefined,
      shipmentSource: effectiveSource,
      orderWebsite: effectiveSource,
      customerOrderNumber: effectiveOrderNumber || undefined,
      orderDate: newOrderDate.trim() || undefined,
      packageDetails: newPackageDetails.trim() || undefined,
      itemsCount: newItemsCount ? Number(newItemsCount) : undefined,
      totalAmount: calcTotal,
      originalOrderPrice: calcTotal,
      paidAmount: calcPaid,
      remainingAmount: calcRem,
      notes: newNotes.trim() || undefined,
      currentStageNumber: newStartStage,
      currentStage: newStartStage === 8 ? 'تم التسليم بنجاح' : stageConf.stageName,
      status: startStatus,
      isDelivered: newStartStage === 8,
      deliveryDate: newStartStage === 8 ? now : undefined,
      stages: buildCustomerStagesFromStageNumber(
        shipment.stages,
        newStartStage,
        startStatus,
        undefined,
        now,
        shipment.origin,
        newOrderLocation.trim() || shipment.destination,
        newStartStage === 8
      ),
      isStageCustomized: isCustomStartStage,
      excludeFromAutoSync: isCustomStartStage,
      excludeReason: isCustomStartStage ? `مرحلة مخصصة عند الإضافة (#${newStartStage})` : undefined,
      updatedAt: now,
    };

    const nextCustomersList = [...currentList, newCustomer];
    const updatedShipment: Shipment = {
      ...shipment,
      additionalCustomers: nextCustomersList,
      updatedAt: now,
    };

    // ⚡ 1. INSTANT OPTIMISTIC UPDATE WITH FRESH updatedAt so real-time snapshots never overwrite it
    onShipmentUpdated(updatedShipment);
    setSuccessToast(
      effectiveOrderNumber
        ? `✓ تم حفظ وإضافة العميل (${effectiveName}) برقم الطلب [${effectiveOrderNumber}] بنجاح!`
        : `✓ تم حفظ وإضافة العميل (${effectiveName}) إلى الشحنة بنجاح!`
    );
    setTimeout(() => setSuccessToast(null), 3500);

    // Reset input fields
    setNewName('');
    setNewPhone('');
    setNewOrderLocation('');
    setNewCustomSource('');
    setNewCustomerOrderNumber('');
    setNewOrderDate(getTodayDateStr());
    setNewPackageDetails('');
    setNewItemsCount('');
    setNewTotalAmount('');
    setNewPaidAmount('');
    setNewNotes('');
    setNewStartStage(1);

    if (keepOpen) {
      setTimeout(() => {
        nameInputRef.current?.focus();
      }, 50);
    } else {
      setActiveTab('list');
    }

    // ⚡ 2. Persist reliably to LocalStore, Server DB & Cloud Firestore
    try {
      setIsSaving(true);
      const [savedShipment] = await Promise.all([
        TrackingAPI.updateShipment(shipment.id, {
          additionalCustomers: nextCustomersList,
          trackingNumber: shipment.trackingNumber,
          customerName: shipment.customerName,
          phone: shipment.phone,
        }),
        TrackingAPI.saveCustomer({
          id: `cust-${cleanId}`,
          name: effectiveName,
          phone: effectivePhone,
          orderLocation: newOrderLocation.trim() || undefined,
          address: newOrderLocation.trim() || undefined,
          shipmentSource: effectiveSource,
          notes: newNotes.trim() || undefined,
          createdAt: now,
          lastShipment: shipment.trackingNumber,
          totalShipments: 1,
          totalAmount: calcTotal || 0,
          totalPaid: calcPaid || 0,
          totalRemaining: calcRem || 0,
        }).catch((e) => console.warn('Customer directory save warning:', e)),
      ]);
      if (savedShipment && savedShipment.id) {
        onShipmentUpdated(savedShipment);
      }
    } catch (err: any) {
      console.error('Customer save error:', err);
      setFormValidationNotice(err?.message || 'حدث خطأ أثناء مزامنة العميل مع الخادم، يرجى المحاولة مرة أخرى');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveEditedCustomer = async (updatedCust: ShipmentCustomer) => {
    const now = new Date().toISOString();
    const prevShipment = shipment;
    setFormValidationNotice(null);

    // 1. If editing the primary customer of the shipment
    if (updatedCust.id === 'primary' || updatedCust.id === shipment.customerId) {
      const targetStageNum = updatedCust.currentStageNumber || shipment.currentStageNumber || 1;
      const isDelivered = Boolean(updatedCust.isDelivered || updatedCust.status === 'completed');
      const nextStatus: ShipmentStatus = isDelivered
        ? 'completed'
        : (updatedCust.status || (shipment.status === 'completed' ? 'current' : shipment.status));
      const rebuiltPrimaryStages = buildCustomerStagesFromStageNumber(
        shipment.stages,
        targetStageNum,
        nextStatus,
        updatedCust.stages || shipment.stages,
        now,
        shipment.origin,
        updatedCust.orderLocation || shipment.destination,
        isDelivered
      );
      const stageConf = DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === targetStageNum) || DEFAULT_STAGE_CONFIG[0];
      const nextStageName = isDelivered ? 'تم التسليم بنجاح' : (updatedCust.currentStage || stageConf.stageName);

      const shouldKeepPrimaryOverride = Boolean(
        updatedCust.excludeFromAutoSync ||
          (updatedCust.isExceptionalOverride && updatedCust.excludeFromAutoSync !== false)
      );

      const primaryUpdates: Partial<Shipment> = {
        customerName: updatedCust.name,
        phone: updatedCust.phone,
        orderLocation: updatedCust.orderLocation || shipment.orderLocation,
        destination: updatedCust.orderLocation || shipment.destination,
        shipmentSource: updatedCust.shipmentSource || shipment.shipmentSource,
        orderWebsite: updatedCust.shipmentSource || shipment.orderWebsite,
        customerOrderNumber: updatedCust.customerOrderNumber ?? shipment.customerOrderNumber,
        orderNumber: updatedCust.customerOrderNumber ?? shipment.orderNumber,
        orderDate: updatedCust.orderDate ?? shipment.orderDate,
        piecesCount: updatedCust.itemsCount !== undefined ? updatedCust.itemsCount : shipment.piecesCount,
        totalAmount: updatedCust.totalAmount !== undefined ? updatedCust.totalAmount : shipment.totalAmount,
        originalOrderPrice: updatedCust.totalAmount !== undefined ? updatedCust.totalAmount : shipment.originalOrderPrice,
        paidAmount: updatedCust.paidAmount !== undefined ? updatedCust.paidAmount : shipment.paidAmount,
        remainingAmount: updatedCust.remainingAmount !== undefined ? updatedCust.remainingAmount : shipment.remainingAmount,
        commissionAmount: updatedCust.commissionAmount !== undefined ? updatedCust.commissionAmount : shipment.commissionAmount,
        shippingCostAmount: updatedCust.shippingCostAmount !== undefined ? updatedCust.shippingCostAmount : shipment.shippingCostAmount,
        notes: updatedCust.notes !== undefined ? updatedCust.notes : (updatedCust.packageDetails !== undefined ? updatedCust.packageDetails : shipment.notes),
        currentStageNumber: shouldKeepPrimaryOverride ? shipment.currentStageNumber : targetStageNum,
        currentStage: shouldKeepPrimaryOverride ? shipment.currentStage : nextStageName,
        currentLocation: shouldKeepPrimaryOverride ? shipment.currentLocation : (stageConf.location || shipment.currentLocation),
        status: shouldKeepPrimaryOverride ? shipment.status : nextStatus,
        controlMode: nextStatus === 'paused' ? 'paused' : (shipment.controlMode === 'paused' ? 'automatic' : shipment.controlMode),
        stages: shouldKeepPrimaryOverride ? shipment.stages : rebuiltPrimaryStages,
        primaryOrderOverride: shouldKeepPrimaryOverride
          ? {
              ...(shipment.primaryOrderOverride || {}),
              id: shipment.primaryOrderOverride?.id || shipment.orderId || `ord-${shipment.id}-primary`,
              orderId: shipment.primaryOrderOverride?.orderId || shipment.orderId || `ord-${shipment.id}-primary`,
              shipmentId: shipment.id,
              masterTrackingNumber: shipment.trackingNumber,
              customerId: shipment.customerId || 'primary',
              customerName: updatedCust.name,
              customerPhone: updatedCust.phone,
              orderNumber: updatedCust.customerOrderNumber ?? shipment.customerOrderNumber ?? shipment.orderNumber ?? shipment.trackingNumber,
              isPrimary: true,
              currentStageNumber: targetStageNum,
              currentStage: nextStageName,
              status: nextStatus,
              isDelivered,
              deliveryDate: isDelivered ? (updatedCust.deliveryDate || now) : undefined,
              stages: rebuiltPrimaryStages,
              stageStartedAt: rebuiltPrimaryStages.find((st) => st.stageNumber === targetStageNum)?.startedAt || now,
              stageEstimatedAt: rebuiltPrimaryStages.find((st) => st.stageNumber === targetStageNum)?.estimatedAt || null,
              stageCompletedAt: isDelivered ? now : null,
              stageDurationDays: stageConf.durationDays || 1,
              orderLocation: updatedCust.orderLocation || shipment.orderLocation || shipment.destination,
              shipmentSource: updatedCust.shipmentSource || shipment.shipmentSource || 'SHEIN',
              packageDetails: updatedCust.packageDetails ?? shipment.notes,
              itemsCount: updatedCust.itemsCount !== undefined ? updatedCust.itemsCount : shipment.piecesCount,
              totalAmount: updatedCust.totalAmount !== undefined ? updatedCust.totalAmount : shipment.totalAmount,
              paidAmount: updatedCust.paidAmount !== undefined ? updatedCust.paidAmount : shipment.paidAmount,
              remainingAmount: updatedCust.remainingAmount !== undefined ? updatedCust.remainingAmount : shipment.remainingAmount,
              notes: updatedCust.notes !== undefined ? updatedCust.notes : shipment.notes,
              isExceptionalOverride: true,
              exceptionalOverrideAt: now,
              exceptionalOverrideBy: currentUser?.name || 'مدير النظام',
              exceptionalNote: updatedCust.exceptionalNote ?? shipment.primaryOrderOverride?.exceptionalNote,
              differsFromMasterStage: targetStageNum !== shipment.currentStageNumber || nextStatus !== shipment.status,
              excludeFromAutoSync: true,
              createdAt: shipment.primaryOrderOverride?.createdAt || shipment.createdAt || now,
              updatedAt: now,
            }
          : (null as any),
        ...(isDelivered && !shouldKeepPrimaryOverride
          ? {
              deliveredAt: shipment.deliveredAt || now,
              deliveryDate: updatedCust.deliveryDate || shipment.deliveryDate || now,
            }
          : {}),
      };

      const updatedShipment: Shipment = {
        ...shipment,
        ...primaryUpdates,
        updatedAt: now,
      };
      if (!shouldKeepPrimaryOverride) {
        delete updatedShipment.primaryOrderOverride;
      }
      if (!isDelivered && !shouldKeepPrimaryOverride) {
        delete updatedShipment.deliveredAt;
        delete updatedShipment.deliveryDate;
      }

      onShipmentUpdated(updatedShipment);

      try {
        setIsSaving(true);
        const cleanId = updatedCust.phone.replace(/\D/g, '').slice(-6) || String(Date.now()).slice(-6);
        const [savedShip] = await Promise.all([
          TrackingAPI.updateShipment(shipment.id, primaryUpdates),
          TrackingAPI.saveCustomer({
            id: shipment.customerId || `cust-${cleanId}`,
            name: updatedCust.name,
            phone: updatedCust.phone,
            orderLocation: updatedCust.orderLocation || updatedCust.deliveryAddress,
            address: updatedCust.orderLocation || updatedCust.deliveryAddress || shipment.destination,
            shipmentSource: updatedCust.shipmentSource,
            notes: updatedCust.notes,
            createdAt: shipment.createdAt || now,
            lastShipment: shipment.trackingNumber,
            totalShipments: 1,
            totalAmount: updatedCust.totalAmount || 0,
            totalPaid: updatedCust.paidAmount || 0,
            totalRemaining: updatedCust.remainingAmount || 0,
          }).catch(() => null),
        ]);
        if (savedShip && savedShip.id) {
          if (
            (savedShip.cloudSyncState === 'conflict' || savedShip.cloudSyncState === 'failed') &&
            TrackingAPI.getCloudSyncState().isCloudConnected
          ) {
            onShipmentUpdated(prevShipment);
            setFormValidationNotice(savedShip.lastSyncError || 'تعذر تأكيد حفظ تعديل العميل في قاعدة البيانات.');
            return;
          }
          onShipmentUpdated(savedShip);
        }
        setEditingCustomer(null);
        setSuccessToast(`✓ تم حفظ كافة بيانات ومراحل العميل الرئيسي (${updatedCust.name}) بنجاح`);
        setTimeout(() => setSuccessToast(null), 3500);
        await loadConsolidatedMetrics(shipment.id);
      } catch (err: any) {
        onShipmentUpdated(prevShipment);
        setFormValidationNotice(err?.message || 'حدث خطأ أثناء حفظ تعديل العميل الرئيسي على الخادم.');
      } finally {
        setIsSaving(false);
      }
      return;
    }

    // 2. If editing an additional customer — preserve ALL customer fields and full 8-stage timeline
    const currentList = shipment.additionalCustomers || [];
    const enrichedCust: ShipmentCustomer = {
      ...updatedCust,
      stages:
        updatedCust.stages && updatedCust.stages.length > 0
          ? updatedCust.stages
          : buildCustomerStagesFromStageNumber(
              shipment.stages,
              updatedCust.currentStageNumber || 1,
              updatedCust.status || 'current',
              undefined,
              now,
              shipment.origin,
              updatedCust.orderLocation || shipment.destination,
              updatedCust.isDelivered
            ),
      updatedAt: now,
    };
    const updatedList = currentList.map((c) => (c.id === enrichedCust.id ? enrichedCust : c));

    const updatedShipment: Shipment = {
      ...shipment,
      additionalCustomers: updatedList,
      updatedAt: now,
    };

    onShipmentUpdated(updatedShipment);

    try {
      setIsSaving(true);
      const cleanId = enrichedCust.phone.replace(/\D/g, '').slice(-6) || String(Date.now()).slice(-6);
      const [savedShip] = await Promise.all([
        TrackingAPI.updateShipment(shipment.id, {
          additionalCustomers: updatedList,
        }),
        TrackingAPI.saveCustomer({
          id: enrichedCust.id || `cust-${cleanId}`,
          name: enrichedCust.name,
          phone: enrichedCust.phone,
          orderLocation: enrichedCust.orderLocation || enrichedCust.deliveryAddress,
          address: enrichedCust.orderLocation || enrichedCust.deliveryAddress || shipment.destination,
          shipmentSource: enrichedCust.shipmentSource,
          notes: enrichedCust.notes,
          createdAt: now,
          lastShipment: shipment.trackingNumber,
          totalShipments: 1,
          totalAmount: enrichedCust.totalAmount || 0,
          totalPaid: enrichedCust.paidAmount || 0,
          totalRemaining: enrichedCust.remainingAmount || 0,
        }).catch(() => null),
      ]);
      if (savedShip && savedShip.id) {
        if (
          (savedShip.cloudSyncState === 'conflict' || savedShip.cloudSyncState === 'failed') &&
          TrackingAPI.getCloudSyncState().isCloudConnected
        ) {
          onShipmentUpdated(prevShipment);
          setFormValidationNotice(savedShip.lastSyncError || 'تعذر تأكيد حفظ تعديل العميل في قاعدة البيانات.');
          return;
        }
        onShipmentUpdated(savedShip);
      }
      setEditingCustomer(null);
      setSuccessToast(`✓ تم حفظ كافة بيانات ومراحل العميل (${enrichedCust.name}) بنجاح`);
      setTimeout(() => setSuccessToast(null), 3500);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      onShipmentUpdated(prevShipment);
      setFormValidationNotice(err?.message || 'حدث خطأ أثناء حفظ تعديل العميل على الخادم.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateCustomerStage = async (
    customerId: string,
    targetStage: number,
    isDelivered?: boolean,
    customStatus?: ShipmentStatus,
    silent: boolean = inlineSilent,
    orderId?: string
  ) => {
    const isCompleted =
      targetStage === 8 &&
      isDelivered !== false &&
      customStatus !== 'delayed' &&
      customStatus !== 'paused' &&
      customStatus !== 'current';
    const isConsolidated = (shipment.additionalCustomers?.length || 0) > 0;
    const adminName = currentUser?.name || 'مدير النظام';
    const prevShipment = shipment;
    setFormValidationNotice(null);

    const optResult = updateConsolidatedSelectionStage(shipment, {
      targetCustomerIds: [customerId],
      targetStageNumber: targetStage,
      markAsDelivered: isDelivered !== undefined ? isDelivered : isCompleted,
      targetStatus: customStatus || (isCompleted ? 'completed' : 'current'),
      silent,
      adminName,
    });

    if (optResult.hasChanged) {
      onShipmentUpdated(optResult.updatedShipment);
    }
    setEditingCustomerStageId(null);

    try {
      if (isConsolidated) {
        const indRes = await TrackingAPI.updateIndividualConsolidatedOrder(
          shipment.id,
          orderId || customerId,
          {
            mode: 'individual',
            targetOrderId: orderId,
            targetCustomerId: customerId,
            targetStageNumber: targetStage,
            markAsDelivered: isDelivered !== undefined ? isDelivered : isCompleted,
            targetStatus: customStatus || (isCompleted ? 'completed' : 'current'),
            silent,
            adminName,
          }
        );
        if (!indRes.success || !indRes.shipment) {
          onShipmentUpdated(prevShipment);
          setFormValidationNotice(indRes.error || 'تعذر تأكيد حفظ تحديث مرحلة الطلب.');
          return;
        }
        onShipmentUpdated(indRes.shipment);
      } else {
        const serverShip = await TrackingAPI.updateSelectedCustomersStage(
          shipment.id,
          [customerId],
          targetStage,
          {
            isDelivered,
            customStatus,
            silent,
            adminName,
          }
        );
        if (serverShip && serverShip.id) {
          onShipmentUpdated(serverShip);
        }
      }
      setSuccessToast(
        `✓ تم تحديث وحفظ مرحلة الطلب (#${targetStage})${silent ? ' بصمت' : ''}`
      );
      setTimeout(() => setSuccessToast(null), 3000);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      onShipmentUpdated(prevShipment);
      setFormValidationNotice(err?.message || 'حدث خطأ أثناء حفظ تحديث مرحلة الطلب.');
    }
  };

  const handleRevertCustomerStage = async (customerId: string) => {
    const prevShipment = shipment;
    setFormValidationNotice(null);
    const optResult = revertConsolidatedSelectionStage(shipment, {
      targetCustomerIds: [customerId],
      adminName: currentUser?.name || 'مدير النظام',
    });

    if (optResult.hasChanged) {
      onShipmentUpdated(optResult.updatedShipment);
    }
    setEditingCustomerStageId(null);

    try {
      const serverShip = await TrackingAPI.revertSelectedCustomersStage(
        shipment.id,
        [customerId],
        { adminName: currentUser?.name || 'مدير النظام' }
      );
      if (serverShip && serverShip.id) {
        onShipmentUpdated(serverShip);
      }
      setSuccessToast('✓ تم إرجاع الطلب للمرحلة السابقة بصمت بدون إشعارات');
      setTimeout(() => setSuccessToast(null), 3000);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      onShipmentUpdated(prevShipment);
      setFormValidationNotice(err?.message || 'تعذر إرجاع مرحلة الطلب وحفظ التغيير.');
    }
  };

  const handleToggleCustomerDelay = async (customerId: string, currentStatus?: string) => {
    const now = new Date().toISOString();
    const prevShipment = shipment;
    setFormValidationNotice(null);
    const isDelayed = currentStatus === 'delayed';
    const nextStatus: ShipmentStatus = isDelayed ? 'current' : 'delayed';
    const isPrimaryTarget =
      customerId === 'primary' ||
      (Boolean(shipment.customerId) && customerId === shipment.customerId);

    if (isPrimaryTarget) {
      const effPrimaryStage = shipment.primaryOrderOverride?.isExceptionalOverride
        ? shipment.primaryOrderOverride.currentStageNumber
        : shipment.currentStageNumber || 1;
      const optResult = updateConsolidatedSelectionStage(shipment, {
        targetCustomerIds: ['primary'],
        targetStageNumber: effPrimaryStage,
        markAsDelivered: false,
        targetStatus: nextStatus,
        silent: true,
        adminName: currentUser?.name || 'مدير النظام',
      });
      if (optResult.hasChanged) {
        onShipmentUpdated(optResult.updatedShipment);
      }
    } else {
      const currentList = shipment.additionalCustomers || [];
      const updatedList = currentList.map((c) => {
        if (c.id === customerId) {
          const stageNum = c.currentStageNumber || shipment.currentStageNumber || 1;
          const differsInStage = stageNum !== (shipment.currentStageNumber || 1);
          return {
            ...c,
            status: nextStatus,
            stages: buildCustomerStagesFromStageNumber(
              shipment.stages,
              stageNum,
              nextStatus,
              c.stages,
              now,
              shipment.origin,
              c.orderLocation || shipment.destination,
              false
            ),
            isStageCustomized: !isDelayed ? true : (differsInStage ? c.isStageCustomized : false),
            excludeFromAutoSync: !isDelayed ? true : (differsInStage ? c.excludeFromAutoSync : false),
            excludeReason: !isDelayed ? 'طرد متأخر' : (differsInStage ? c.excludeReason : undefined),
            updatedAt: now,
          };
        }
        return c;
      });

      onShipmentUpdated({
        ...shipment,
        additionalCustomers: updatedList,
        updatedAt: now,
      });
    }

    try {
      const serverShip = await TrackingAPI.toggleCustomerDelay(
        shipment.id,
        customerId,
        !isDelayed,
        undefined,
        currentUser?.name || 'مدير النظام'
      );
      if (serverShip && serverShip.id) {
        onShipmentUpdated(serverShip);
      }
      setSuccessToast(!isDelayed ? '✓ تم تسجيل التأخير لهذا الطرد فقط وحفظه بنجاح' : '✓ تم إلغاء التأخير واستئناف الطرد بنجاح');
      setTimeout(() => setSuccessToast(null), 3000);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      onShipmentUpdated(prevShipment);
      setFormValidationNotice(err?.message || 'تعذر حفظ حالة التأخير على الخادم.');
    }
  };

  const openSmartBulkUpdate = (defaultStage: number) => {
    const subs = shipment.additionalCustomers || [];
    const smartIds = subs
      .filter((ac) => shouldSmartExcludeCustomer(ac).exclude)
      .map((ac) => ac.id);
    setBulkTargetStage(defaultStage);
    setBulkExcludedIds(smartIds);
    setBulkSelectedTargetIds(['primary']);
    setBulkScope(smartIds.length > 0 ? 'exclude_selected' : 'all');
    setBulkSilent(false);
    setIsBulkModalOpen(true);
  };

  const handleConfirmBulkUpdate = async () => {
    if (bulkScope === 'specific_customers' && bulkSelectedTargetIds.length === 0) {
      setFormValidationNotice('يرجى تحديد عميل أو طلب واحد على الأقل لتنفيذ التحديث.');
      return;
    }
    setIsSaving(true);
    try {
      let updated: Shipment;
      if (bulkScope === 'specific_customers') {
        updated = await TrackingAPI.updateSelectedCustomersStage(
          shipment.id,
          bulkSelectedTargetIds,
          bulkTargetStage,
          {
            isDelivered: bulkTargetStage === 8,
            customStatus: bulkTargetStage === 8 ? 'completed' : 'current',
            silent: bulkSilent,
            adminName: currentUser?.name || 'مدير النظام',
          }
        );
        setSuccessToast(
          `✓ تم تحديث (${bulkSelectedTargetIds.length}) عميل/طلب للمرحلة #${bulkTargetStage} وحفظ بيانات البقية`
        );
      } else {
        const excluded = bulkScope === 'exclude_selected' ? bulkExcludedIds : undefined;
        updated = await TrackingAPI.updateShipmentStage(
          shipment.id,
          bulkTargetStage,
          currentUser?.name || 'مدير النظام',
          bulkTargetStage === 8,
          true,
          bulkTargetStage === 8 ? 'completed' : 'current',
          undefined,
          {
            silent: bulkSilent,
            excludedCustomerIds: excluded,
          }
        );
        const excludedCount = excluded ? excluded.length : 0;
        setSuccessToast(
          excludedCount > 0
            ? `✓ تم تحديث الشحنة للمرحلة #${bulkTargetStage} مع استثناء (${excludedCount}) عميل وحفظ بياناتهم`
            : `✓ تم تحديث الشحنة وجميع العملاء للمرحلة #${bulkTargetStage} بنجاح`
        );
      }
      onShipmentUpdated(updated);
      setIsBulkModalOpen(false);
      await loadConsolidatedMetrics(shipment.id);
      setTimeout(() => setSuccessToast(null), 3500);
    } catch (err: any) {
      setFormValidationNotice(err?.message || 'حدث خطأ أثناء تحديث الشحنة والعملاء');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveCustomer = async (customerId: string) => {
    const prevShipment = shipment;
    setFormValidationNotice(null);
    const currentList = shipment.additionalCustomers || [];
    const updatedList = currentList.filter((c) => c.id !== customerId);

    onShipmentUpdated({
      ...shipment,
      additionalCustomers: updatedList,
      updatedAt: new Date().toISOString(),
    });
    setConfirmRemoveId(null);

    try {
      const saved = await TrackingAPI.updateShipment(shipment.id, {
        additionalCustomers: updatedList,
      });
      if (
        (saved.cloudSyncState === 'conflict' || saved.cloudSyncState === 'failed') &&
        TrackingAPI.getCloudSyncState().isCloudConnected
      ) {
        onShipmentUpdated(prevShipment);
        setFormValidationNotice(saved.lastSyncError || 'تعذر تأكيد حذف العميل في قاعدة البيانات.');
        return;
      }
      onShipmentUpdated(saved);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      onShipmentUpdated(prevShipment);
      setFormValidationNotice(err?.message || 'تعذر حفظ حذف العميل في قاعدة البيانات.');
    }
  };

  const handleToggleDelivered = async (
    customerSubId: string,
    currentStatus: boolean,
    orderId?: string
  ) => {
    const prevShipment = shipment;
    setFormValidationNotice(null);
    const isPrimaryTarget =
      customerSubId === 'primary' ||
      (Boolean(shipment.customerId) && customerSubId === shipment.customerId);
    const resolvedTargetId = isPrimaryTarget ? 'primary' : customerSubId;
    const isConsolidated = (shipment.additionalCustomers?.length || 0) > 0;
    const adminName = currentUser?.name || 'مدير النظام';

    const nextDelivered = !currentStatus;
    let targetStageNum = 8;
    if (!nextDelivered) {
      if (isPrimaryTarget) {
        const effCurStage = shipment.primaryOrderOverride?.isExceptionalOverride
          ? shipment.primaryOrderOverride.currentStageNumber
          : shipment.currentStageNumber;
        targetStageNum = effCurStage && effCurStage < 8 ? effCurStage : 7;
      } else {
        const found = (shipment.additionalCustomers || []).find((c) => c.id === customerSubId);
        targetStageNum = found?.currentStageNumber && found.currentStageNumber < 8 ? found.currentStageNumber : 7;
      }
    }

    const optResult = updateConsolidatedSelectionStage(shipment, {
      targetCustomerIds: [resolvedTargetId],
      targetStageNumber: targetStageNum,
      markAsDelivered: nextDelivered,
      targetStatus: nextDelivered ? 'completed' : 'current',
      silent: inlineSilent,
      adminName,
    });
    if (optResult.hasChanged) {
      onShipmentUpdated(optResult.updatedShipment);
    }

    try {
      if (isConsolidated) {
        const indRes = await TrackingAPI.updateIndividualConsolidatedOrder(
          shipment.id,
          orderId || resolvedTargetId,
          {
            mode: 'individual',
            targetOrderId: orderId,
            targetCustomerId: resolvedTargetId,
            targetStageNumber: targetStageNum,
            markAsDelivered: nextDelivered,
            targetStatus: nextDelivered ? 'completed' : 'current',
            silent: inlineSilent,
            adminName,
          }
        );
        if (!indRes.success || !indRes.shipment) {
          onShipmentUpdated(prevShipment);
          setFormValidationNotice(indRes.error || 'تعذر تأكيد تحديث حالة التسليم في قاعدة البيانات.');
          return;
        }
        onShipmentUpdated(indRes.shipment);
      } else {
        const serverShip = await TrackingAPI.updateSelectedCustomersStage(
          shipment.id,
          [resolvedTargetId],
          targetStageNum,
          {
            isDelivered: nextDelivered,
            customStatus: nextDelivered ? 'completed' : 'current',
            silent: inlineSilent,
            adminName,
          }
        );
        if (serverShip && serverShip.id) {
          onShipmentUpdated(serverShip);
        }
      }
      setSuccessToast(nextDelivered ? '✓ تم تأكيد تسليم الطرد بنجاح' : '✓ تم إلغاء حالة التسليم بنجاح');
      setTimeout(() => setSuccessToast(null), 3000);
      await loadConsolidatedMetrics(shipment.id);
    } catch (err: any) {
      onShipmentUpdated(prevShipment);
      setFormValidationNotice(err?.message || 'تعذر حفظ تغيير حالة التسليم على الخادم.');
    }
  };

  const copyTrackingLink = async (phone: string) => {
    const link = getUnifiedTrackingUrl(shipment.trackingNumber, phone);
    await copyToClipboard(link);
    setCopiedPhone(phone);
    setTimeout(() => setCopiedPhone(null), 2500);
  };

  const openWhatsApp = (cust: typeof allCustomers[0]) => {
    const clean = cust.phone.replace(/\D/g, '');
    const intl = clean.startsWith('967') || clean.startsWith('966') ? clean : `967${clean.replace(/^0+/, '')}`;
    const link = getUnifiedTrackingUrl(shipment.trackingNumber, cust.phone);

    let msg = `مرحباً ${cust.name} 👋✨\n`;
    msg += `تحديث بخصوص طلبك وشحنتك لدى Darp:\n`;
    msg += `📦 رقم بوليصة الشحنة: ${shipment.trackingNumber}\n`;
    if (cust.customerOrderNumber) {
      msg += `🏷️ كود/رقم الطلب: ${cust.customerOrderNumber}\n`;
    }
    if (cust.shipmentSource) {
      msg += `🛍️ مصدر الطلب/المتجر: ${cust.shipmentSource}\n`;
    }
    if (cust.packageDetails) {
      msg += `📋 تفاصيل ومحتوى الطرد: ${cust.packageDetails}\n`;
    }
    if (cust.itemsCount) {
      msg += `🔢 عدد القطع: ${cust.itemsCount} قطع\n`;
    }
    msg += `📍 المرحلة الحالية: المرحلة ${cust.currentStageNumber} (${cust.currentStage})\n`;
    if (cust.remainingAmount && cust.remainingAmount > 0) {
      msg += `💰 المبلغ المتبقي عند الاستلام: ${cust.remainingAmount.toLocaleString()} ر.ي\n`;
    }
    msg += `\n🔗 لمتابعة مسار شحنتك المباشر في أي وقت:\n${link}\n\nنتشرف بخدمتك دائماً! 🤍`;
    window.open(`https://wa.me/${intl}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1A3668]/70 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className={`w-full bg-[#F3F4F6] shadow-2xl overflow-hidden border border-slate-300 flex flex-col transition-all duration-200 ${
            isMaximized
              ? 'fixed inset-2 sm:inset-3 z-50 rounded-2xl max-h-none h-[calc(100dvh-1rem)] sm:h-[calc(100dvh-1.5rem)]'
              : 'max-w-5xl xl:max-w-6xl rounded-3xl max-h-[94dvh] h-[92dvh]'
          }`}
        >
          {/* Header */}
          <div className="p-4 sm:p-5 bg-[#1A3668] text-white flex items-center justify-between border-b border-white/10 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] shrink-0 font-bold shadow-sm">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-black">إدارة عملاء الشحنة المجمعة</h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#C5A059] text-[#1A3668]">
                    {allCustomers.length} عملاء
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5 flex items-center gap-1 font-mono" dir="ltr">
                  <span>{shipment.trackingNumber}</span>
                  <span className="text-slate-400">•</span>
                  <span className="font-sans text-[11px] text-[#C5A059]">مرحلة الشحنة العامة: {shipment.currentStage} (#{shipment.currentStageNumber})</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Stealth per-shipment notifications mute button */}
              <button
                type="button"
                onClick={async () => {
                  const nextSilent = !shipment.silentNotifications;
                  const optimistic = { ...shipment, silentNotifications: nextSilent };
                  onShipmentUpdated(optimistic);
                  setSuccessToast(
                    nextSilent
                      ? 'تم كتم إشعارات هذه الشحنة صامتاً عن جميع عملائها بدون علمهم'
                      : 'تم تفعيل إشعارات هذه الشحنة مجدداً'
                  );
                  setTimeout(() => setSuccessToast(null), 3000);
                  try {
                    const saved = await TrackingAPI.toggleShipmentSilentNotifications(shipment.id, nextSilent);
                    if (saved && saved.id) onShipmentUpdated(saved);
                  } catch {}
                }}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer border ${
                  shipment.silentNotifications
                    ? 'bg-rose-500/20 text-rose-200 border-rose-400/50 hover:bg-rose-500/30'
                    : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                }`}
                title={shipment.silentNotifications ? 'إشعارات الشحنة مكتومة صامتاً — اضغط للتفعيل' : 'كتم إشعارات هذه الشحنة بدون علم العملاء'}
              >
                {shipment.silentNotifications ? (
                  <>
                    <BellOff className="w-3.5 h-3.5 text-rose-300" />
                    <span className="hidden sm:inline">صامت سري</span>
                  </>
                ) : (
                  <>
                    <Bell className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span className="hidden sm:inline">كتم الإشعارات</span>
                  </>
                )}
              </button>

              {/* Maximize / Minimize button */}
              <button
                type="button"
                onClick={() => setIsMaximized(!isMaximized)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                title={isMaximized ? 'تصغير حجم النافذة' : 'تكبير النافذة ملء الشاشة (نافذة واسعة وغير مقيدة)'}
              >
                {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                title="إغلاق النافذة"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Navigation Tabs Bar */}
          <div className="px-4 sm:px-6 pt-3 bg-white border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className={`px-4 py-2.5 text-xs font-black rounded-t-xl transition-all flex items-center gap-2 border-b-2 cursor-pointer ${
                  activeTab === 'editor'
                    ? 'border-[#C5A059] text-[#1A3668] bg-[#F3F4F6]'
                    : 'border-transparent text-slate-500 hover:text-[#1A3668]'
                }`}
              >
                <Plus className="w-4 h-4 text-[#C5A059]" />
                <span>محرر إضافة عميل وطلب للشحنة</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#C5A059]/20 text-[#1A3668] font-bold">
                  محرر حر واسع ⚡
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('list')}
                className={`px-4 py-2.5 text-xs font-black rounded-t-xl transition-all flex items-center gap-2 border-b-2 cursor-pointer ${
                  activeTab === 'list'
                    ? 'border-[#C5A059] text-[#1A3668] bg-[#F3F4F6]'
                    : 'border-transparent text-slate-500 hover:text-[#1A3668]'
                }`}
              >
                <Users className="w-4 h-4 text-[#C5A059]" />
                <span>قائمة ومتابعة عملاء الشحنة</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#1A3668] text-white font-mono">
                  {allCustomers.length}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2 pb-2 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => openSmartBulkUpdate(shipment.currentStageNumber)}
                disabled={isSaving}
                className="h-8 px-3 rounded-lg bg-[#C5A059] hover:bg-[#b5914a] text-[#1A3668] font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                title="تحديث مرحلة الشحنة كاملة أو مع استثناء عملاء محددين"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>تحديث ذكي للكل / استثناء عميل (#{shipment.currentStageNumber})</span>
              </button>
            </div>
          </div>

          {/* Success Toast for Instant Action */}
          <AnimatePresence>
            {successToast && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="mx-4 sm:mx-6 mt-3 p-3 rounded-2xl bg-white border border-[#C5A059] text-[#1A3668] text-xs font-bold flex items-center justify-between gap-2 shadow-xs shrink-0"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#C5A059] shrink-0" />
                  <span>{successToast}</span>
                </div>
                <span className="text-[10px] text-[#1A3668] bg-[#C5A059]/20 px-2 py-0.5 rounded-full font-bold">
                  تحديث فوري 0ms
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Tab 1: Comprehensive Unrestricted Add Customer & Order Editor */}
          {activeTab === 'editor' && (
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#F3F4F6]">
              <motion.form
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                onSubmit={(e) => handleAddCustomer(e, false)}
                className="bg-white rounded-3xl p-5 sm:p-7 border border-[#C5A059]/40 space-y-5 text-right shadow-sm"
              >
                {/* Editor Header Banner */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold shadow-xs">
                    <Tag className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-[#1A3668]">
                        محرر إضافة عميل وطلب للشحنة المجمعة
                      </span>
                      <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-300">
                        محرر حر غير مقيد ⚡
                      </span>
                    </div>
                    <span className="text-[11px] text-[#1A3668]/70">
                      تسجيل فوري مع رقم طلب مخصص لكل عميل وتكامل مباشر مع الحسابات والتتبع
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setNewCustomerOrderNumber(generateCustomerOrderNumber())}
                    className="px-2.5 py-1 rounded-xl bg-[#1A3668] hover:bg-[#152c54] text-[#C5A059] text-[11px] font-bold border border-[#C5A059]/40 flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                    title="توليد رقم طلب فريد جديد للعميل"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>توليد كود طلب جديد</span>
                  </button>
                  <span className="text-[11px] bg-[#C5A059]/20 text-[#1A3668] border border-[#C5A059]/40 px-2.5 py-0.5 rounded-full font-bold">
                    حفظ تلقائي بالسجل ✓
                  </span>
                </div>
              </div>

              {/* Form Validation Notice */}
              {formValidationNotice && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{formValidationNotice}</span>
                </div>
              )}

              {/* Quick Select from Saved Customers Directory */}
              {savedCustomers && savedCustomers.length > 0 && (
                <div className="p-3 rounded-2xl bg-gradient-to-r from-[#1A3668]/5 via-[#C5A059]/10 to-[#1A3668]/5 border border-[#C5A059]/40 flex flex-col sm:flex-row items-start sm:items-center gap-2.5">
                  <span className="text-xs font-black text-[#1A3668] flex items-center gap-1.5 shrink-0">
                    <Zap className="w-4 h-4 text-[#C5A059] fill-current" />
                    <span>استيراد سريع من سجل العملاء:</span>
                  </span>
                  <select
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const found = savedCustomers.find((c) => c.phone === e.target.value);
                      if (found) {
                        setNewName(found.name);
                        setNewPhone(found.phone);
                        if (found.orderLocation || found.address) {
                          setNewOrderLocation(found.orderLocation || found.address || '');
                        }
                        if (found.notes) setNewNotes(found.notes);
                        if (found.shipmentSource) {
                          setNewShipmentSource(found.shipmentSource);
                        }
                      }
                    }}
                    className="flex-1 w-full h-9 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] cursor-pointer shadow-xs focus:ring-2 focus:ring-[#C5A059]"
                  >
                    <option value="">-- اختر عميلاً مسجلاً مسبقاً لاستيراد بياناته بضغطة واحدة --</option>
                    {savedCustomers.map((sc, scIdx) => (
                      <option key={`sc-${sc.id || sc.phone}-${scIdx}`} value={sc.phone}>
                        {sc.name} ({sc.phone}) {sc.orderLocation || sc.address ? `- ${sc.orderLocation || sc.address}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* 1. Primary Highlight: Customer Order Number & Core Identity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* 🌟 Dedicated Customer Order Number */}
                <div className="p-2.5 rounded-2xl bg-gradient-to-b from-[#1A3668]/5 to-transparent border-2 border-[#C5A059] shadow-2xs">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-black text-[#1A3668] flex items-center gap-1">
                      <Tag className="w-3.5 h-3.5 text-[#C5A059]" />
                      <span>رقم طلب العميل (كود الطلب)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setNewCustomerOrderNumber(generateCustomerOrderNumber())}
                      className="text-[10px] text-[#C5A059] font-black hover:underline cursor-pointer flex items-center gap-0.5"
                      title="توليد رقم عشوائي جديد"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>توليد</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={newCustomerOrderNumber}
                    onChange={(e) => setNewCustomerOrderNumber(e.target.value)}
                    placeholder="اكتب رقم أو كود طلب العميل..."
                    className="w-full h-9 px-3 rounded-xl bg-white border border-[#C5A059] text-xs font-mono font-black text-[#1A3668] focus:ring-2 focus:ring-[#1A3668] outline-none"
                  />
                  <span className="text-[10px] text-[#1A3668]/70 block mt-1">
                    أدخل رقم طلب العميل كيفما تشاء (كتابة يدوية حرة)
                  </span>
                </div>

                {/* Customer Name (Unrestricted) */}
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>اسم العميل</span>
                  </label>
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="مثال: سارة محمد (اختياري)"
                    className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                  />
                  <span className="text-[10px] text-slate-400 block mt-0.5">
                    إذا تُرِك فارغاً سيُسمى برقم الطلب
                  </span>
                </div>

                {/* Phone (Unrestricted) */}
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>رقم هاتف العميل</span>
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={newPhone}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    placeholder="770000000 أو 782155547"
                    className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                  />
                  <span className="text-[10px] text-slate-400 block mt-0.5">
                    اختياري لإرسال تحديثات الواتساب
                  </span>
                </div>

                {/* Order Location / Delivery City */}
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>موقع / عنوان التسليم</span>
                  </label>
                  <input
                    type="text"
                    value={newOrderLocation}
                    onChange={(e) => setNewOrderLocation(e.target.value)}
                    placeholder="صنعاء - حدة، أو عدن..."
                    className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                  />
                  <div className="flex items-center gap-1 mt-1 flex-wrap">
                    {['صنعاء', 'عدن', 'تعز', 'حضرموت', 'إب'].map((city) => (
                      <button
                        key={city}
                        type="button"
                        onClick={() => setNewOrderLocation(city)}
                        className="px-1.5 py-0.5 rounded bg-slate-200 hover:bg-[#C5A059]/30 text-[10px] font-bold text-[#1A3668] transition-colors cursor-pointer"
                      >
                        {city}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 2. Store & Order Identity (Unrestricted, Type Any Store Directly!) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                    <ShoppingBag className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>مصدر الشحنة / المتجر (كتابة حرة)</span>
                  </label>
                  <input
                    type="text"
                    value={newShipmentSource}
                    onChange={(e) => setNewShipmentSource(e.target.value)}
                    placeholder="اكتب اسم المتجر مباشرة..."
                    className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                  />
                  <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                    {['SHEIN', 'Temu', 'AliExpress', 'Amazon', 'Trendyol', 'Zara', 'Noon'].map((store) => (
                      <button
                        key={store}
                        type="button"
                        onClick={() => setNewShipmentSource(store)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer ${
                          newShipmentSource === store
                            ? 'bg-[#1A3668] text-[#C5A059]'
                            : 'bg-slate-200 hover:bg-slate-300 text-[#1A3668]'
                        }`}
                      >
                        {store}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-[#1A3668] flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#C5A059]" />
                      <span>تاريخ الطلب</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setNewOrderDate(getTodayDateStr())}
                      className="text-[10px] text-[#C5A059] hover:underline font-bold"
                    >
                      اليوم
                    </button>
                  </div>
                  <input
                    type="text"
                    value={newOrderDate}
                    onChange={(e) => setNewOrderDate(e.target.value)}
                    placeholder="YYYY/MM/DD"
                    className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>مرحلة بداية طرد العميل</span>
                  </label>
                  <select
                    value={newStartStage}
                    onChange={(e) => setNewStartStage(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-[#C5A059] text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none cursor-pointer"
                  >
                    {DEFAULT_STAGE_CONFIG.map((s) => (
                      <option key={s.stageNumber} value={s.stageNumber}>
                        المرحلة {s.stageNumber}: {s.stageName} {s.stageNumber === 1 ? '🌟 (من البداية)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 3. Package & Items */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                    <Package className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>محتوى الطلب / تفاصيل الطرد</span>
                  </label>
                  <input
                    type="text"
                    value={newPackageDetails}
                    onChange={(e) => setNewPackageDetails(e.target.value)}
                    placeholder="مثال: فستانين + حقيبة يد + إكسسوارات"
                    className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1A3668] mb-1">
                    عدد القطع (اختياري)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={newItemsCount}
                    onChange={(e) => setNewItemsCount(e.target.value ? Number(e.target.value) : '')}
                    placeholder="مثال: 3"
                    className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                  />
                </div>
              </div>

              {/* 4. Financial Calculations */}
              <div className="p-3.5 rounded-2xl bg-[#F3F4F6] border border-slate-300 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-black text-[#1A3668]">
                  <DollarSign className="w-4 h-4 text-emerald-600" />
                  <span>البيانات المالية والحسابية للطلب (اختياري ومحرر)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                      إجمالي مبلغ الطلب (سعر الطلب)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={newTotalAmount}
                      onChange={(e) => setNewTotalAmount(e.target.value ? Number(e.target.value) : '')}
                      placeholder="مثال: 15000"
                      className="w-full h-9 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                      المبلغ المدفوع مقدماً
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={newPaidAmount}
                      onChange={(e) => setNewPaidAmount(e.target.value ? Number(e.target.value) : '')}
                      placeholder="مثال: 10000"
                      className="w-full h-9 px-3 rounded-xl bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-2 focus:ring-[#C5A059] outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#1A3668] mb-1">
                      المبلغ المتبقي عند الاستلام
                    </label>
                    <div className="w-full h-9 px-3 rounded-xl bg-white border border-slate-300 text-xs font-black text-amber-700 flex items-center justify-between">
                      <span>{newCalculatedRemaining !== '' ? Number(newCalculatedRemaining).toLocaleString() : '0'}</span>
                      <span className="text-[10px] text-slate-400 font-normal">ر.ي (تلقائي)</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 5. Notes */}
              <div className="pt-1">
                <label className="block text-xs font-bold text-[#1A3668] mb-1 flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>ملاحظات إضافية عن العميل (اختياري)</span>
                </label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="مثال: يفضل التوصيل مساءً، عميل دائم VIP"
                  className="w-full h-10 px-3 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-bold text-[#1A3668] focus:bg-white focus:ring-2 focus:ring-[#C5A059] outline-none"
                />
              </div>

              {/* Action Buttons Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-200">
                <div className="text-[11px] text-[#1A3668]/80 flex items-center gap-1.5 font-bold">
                  <Info className="w-3.5 h-3.5 text-[#C5A059] shrink-0" />
                  <span>
                    رقم الطلب الحالي: <strong className="font-mono text-[#1A3668] bg-[#C5A059]/20 px-1.5 py-0.5 rounded">{newCustomerOrderNumber}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('list')}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-[#1A3668] text-xs font-bold cursor-pointer hover:bg-slate-100 transition-colors"
                  >
                    عرض قائمة العملاء ({allCustomers.length})
                  </button>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={(e) => handleAddCustomer(e, true)}
                    className="px-4 py-2 rounded-xl bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] text-xs font-black shadow-xs flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-60"
                    title="حفظ العميل ومتابعة إضافة عميل آخر دون إغلاق النموذج"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{isSaving ? 'جاري الحفظ...' : 'حفظ وإضافة آخر ⚡'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#152c54] text-white text-xs font-black shadow-md flex items-center gap-1.5 cursor-pointer transition-all border border-[#C5A059]/40 disabled:opacity-60"
                  >
                    <Check className="w-4 h-4 text-[#C5A059]" />
                    <span>{isSaving ? 'جاري الحفظ...' : 'تأكيد إضافة العميل والطلب ✓'}</span>
                  </button>
                </div>
              </div>
            </motion.form>
          </div>
        )}

        {/* Tab 2: Customers List & Tracking */}
        {activeTab === 'list' && (
          <div className="flex-1 flex flex-col min-h-0 bg-[#F3F4F6]">
            {/* Search Toolbar & Quick Add Trigger */}
            <div className="p-3 sm:p-4 bg-white border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="بحث برقم طلب العميل (مثال: #ORD-...)، الاسم، أو الهاتف..."
                  className="w-full h-10 px-3.5 pr-9 rounded-xl bg-[#F3F4F6] border border-slate-300 text-xs font-semibold text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => setIsMasterPanelCollapsed((v) => !v)}
                  className="h-10 px-3 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 text-[#1A3668] border border-slate-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  title={isMasterPanelCollapsed ? 'إظهار لوحة التحكم المركزي والمؤشرات' : 'طي لوحة التحكم لتوسيع قائمة العملاء'}
                >
                  <ChevronDown className={`w-4 h-4 text-[#C5A059] transition-transform ${isMasterPanelCollapsed ? '' : 'rotate-180'}`} />
                  <span>{isMasterPanelCollapsed ? 'عرض التحكم المركزي' : 'طي التحكم المركزي'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('editor')}
                  className="h-10 px-4 rounded-xl bg-[#1A3668] hover:bg-[#152c54] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                >
                  <Plus className="w-4 h-4 text-[#C5A059]" />
                  <span>+ إضافة عميل جديد</span>
                </button>
              </div>
            </div>

            {/* Unified Scrollable Area: Master Control Card + Customers List (Unfrozen) */}
            <div className="flex-1 overflow-y-auto min-h-0 p-4 sm:p-6 space-y-4 text-right">
              {/* Master Consolidated Control, Schedule, Notification Status & Audit Log Card */}
              <div className="p-4 sm:p-5 rounded-3xl bg-white border-2 border-[#1A3668]/20 shadow-sm space-y-4 text-right">
                <div className={`flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${!isMasterPanelCollapsed ? 'pb-3 border-b border-slate-200' : ''}`}>
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-xs sm:text-sm font-black text-[#1A3668]">
                          التحكم المركزي والمزامنة الموحدة للشحنة المجمعة
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                            liveMetricsSummary.syncStatus === 'synced'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                              : 'bg-amber-50 text-amber-800 border-amber-300'
                          }`}
                        >
                          {liveMetricsSummary.syncStatus === 'synced'
                            ? 'متزامنة بالكامل ✓'
                            : liveMetricsSummary.syncStatus === 'partial'
                            ? `تحديثات استثنائية فردية (${liveMetricsSummary.outOfSyncOrderIds.length} طلب)`
                            : `غير متزامنة (${liveMetricsSummary.outOfSyncOrderIds.length} طلب)`}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        البوليصة الرئيسية: <strong className="font-mono text-[#1A3668]">{liveMetricsSummary.masterTrackingNumber}</strong> • كل عميل معزول برقم طلبه المستقل وقابل للتحرير المباشر
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => loadConsolidatedMetrics(shipment.id)}
                      disabled={isLoadingMetrics}
                      className="px-2.5 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 text-[#1A3668] text-[11px] font-bold border border-slate-300 flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#C5A059] ${isLoadingMetrics ? 'animate-spin' : ''}`} />
                      <span>تحديث المؤشرات</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isMasterPanelCollapsed) setIsMasterPanelCollapsed(false);
                        setShowAuditLogs((v) => !v);
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-[#F3F4F6] hover:bg-slate-200 text-[#1A3668] text-[11px] font-bold border border-slate-300 flex items-center gap-1 cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5 text-[#C5A059]" />
                      <span>سجل التدقيق ({auditLogs.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsMasterPanelCollapsed((v) => !v)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#1A3668]/5 hover:bg-[#1A3668]/10 text-[#1A3668] text-[11px] font-bold border border-[#1A3668]/20 flex items-center gap-1 cursor-pointer"
                      title={isMasterPanelCollapsed ? 'توسيع المؤشرات وأدوات التحديث الموحد' : 'طي المؤشرات للتركيز على تحرير العملاء'}
                    >
                      <ChevronDown className={`w-3.5 h-3.5 text-[#C5A059] transition-transform ${isMasterPanelCollapsed ? '' : 'rotate-180'}`} />
                      <span>{isMasterPanelCollapsed ? 'توسيع' : 'طي'}</span>
                    </button>
                  </div>
                </div>

                {!isMasterPanelCollapsed && (
                  <>
                    {/* Metrics Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-[11px]">
                      <div className="p-2.5 rounded-2xl bg-[#F3F4F6] border border-slate-200">
                        <span className="text-slate-500 block">العملاء / الطلبات</span>
                        <strong className="text-[#1A3668] font-black text-xs mt-0.5 block">
                          {liveMetricsSummary.customersCount} عملاء • {liveMetricsSummary.ordersCount} طلبات
                        </strong>
                      </div>

                      <div className="p-2.5 rounded-2xl bg-[#F3F4F6] border border-slate-200">
                        <span className="text-slate-500 block">المرحلة الرئيسية</span>
                        <strong className="text-[#1A3668] font-black text-xs mt-0.5 block truncate" title={liveMetricsSummary.currentStage}>
                          #{liveMetricsSummary.currentStageNumber} {liveMetricsSummary.currentStage}
                        </strong>
                      </div>

                      <div className="p-2.5 rounded-2xl bg-[#F3F4F6] border border-slate-200">
                        <span className="text-slate-500 block">تاريخ بدء المرحلة</span>
                        <strong className="text-[#1A3668] font-bold text-[11px] mt-0.5 block">
                          {liveMetricsSummary.stageStartedAt ? formatArabicDateShort(liveMetricsSummary.stageStartedAt) : '—'}
                        </strong>
                      </div>

                      <div className="p-2.5 rounded-2xl bg-[#F3F4F6] border border-slate-200">
                        <span className="text-slate-500 block">مدة المرحلة / العد التنازلي</span>
                        <strong className={`font-black text-[11px] mt-0.5 block ${liveMetricsSummary.isOverdue ? 'text-rose-700' : 'text-[#1A3668]'}`}>
                          {liveMetricsSummary.stageDurationDays} يوم • {formatCountdownArabic(liveMetricsSummary.remainingTimeMs, liveMetricsSummary.isOverdue)}
                        </strong>
                      </div>

                      <div className="p-2.5 rounded-2xl bg-[#F3F4F6] border border-slate-200 col-span-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-slate-500 block">حالة تسليم الإشعارات المستقلة</span>
                            <div className="flex items-center gap-2 mt-0.5 font-black text-[11px]">
                              <span className="text-emerald-700">تم: {liveMetricsSummary.notificationsSummary.sent}</span>
                              <span className="text-rose-700">فشل: {liveMetricsSummary.notificationsSummary.failed}</span>
                              <span className="text-slate-600">الإجمالي: {liveMetricsSummary.notificationsSummary.total}</span>
                            </div>
                          </div>
                          {liveMetricsSummary.notificationsSummary.failed > 0 && (
                            <button
                              type="button"
                              onClick={handleRetryFailedNotifs}
                              disabled={isRetryingNotifs}
                              className="px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-60"
                            >
                              <RefreshCw className={`w-3 h-3 ${isRetryingNotifs ? 'animate-spin' : ''}`} />
                              <span>إعادة إرسال الفاشلة</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Mode 1 — Full Consolidated Shipment Update Control (requires confirmation) */}
                    <div className="p-3 rounded-2xl bg-[#1A3668]/5 border border-[#C5A059]/40 space-y-2.5">
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 flex-1">
                          <span className="text-xs font-black text-[#1A3668] shrink-0">
                            الخيار الأول — تحديث الشحنة بالكامل (جميع الطلبات):
                          </span>
                          <select
                            value={masterTargetStage}
                            onChange={(e) => setMasterTargetStage(Number(e.target.value))}
                            className="h-9 px-3 rounded-xl bg-white border border-[#C5A059] text-xs font-bold text-[#1A3668] outline-none"
                          >
                            {DEFAULT_STAGE_CONFIG.map((s) => (
                              <option key={`master-opt-${s.stageNumber}`} value={s.stageNumber}>
                                المرحلة #{s.stageNumber}: {s.stageName}
                              </option>
                            ))}
                          </select>
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1A3668] cursor-pointer px-2">
                            <input
                              type="checkbox"
                              checked={masterSilent}
                              onChange={(e) => setMasterSilent(e.target.checked)}
                              className="w-3.5 h-3.5 accent-[#1A3668]"
                            />
                            <span>تحديث صامت بدون إشعارات</span>
                          </label>
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowMasterConfirmModal(true)}
                          disabled={isMasterUpdating}
                          className="h-9 px-4 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black border border-[#C5A059] flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60 shadow-xs"
                        >
                          <Zap className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>
                            {isMasterUpdating
                              ? 'جاري التوحيد والتحديث...'
                              : 'تحديث الشحنة بالكامل (توحيد جميع الطلبات)'}
                          </span>
                        </button>
                      </div>

                      <input
                        type="text"
                        value={masterCustomNote}
                        onChange={(e) => setMasterCustomNote(e.target.value)}
                        placeholder="ملاحظة اختيارية للتحديث الكامل للشحنة (تُسجَّل في السجل الإداري والتنفيذ الجماعي)..."
                        className="w-full h-9 px-3 rounded-xl bg-white border border-slate-300 text-xs font-medium text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#C5A059]"
                      />
                    </div>

                    {/* Collapsible Audit Log */}
                    {showAuditLogs && (
                      <div className="p-3 rounded-2xl bg-[#F3F4F6] border border-slate-200 space-y-2 max-h-44 overflow-y-auto">
                        <div className="text-[11px] font-black text-[#1A3668] flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>سجل التدقيق الإداري للشحنة المجمعة</span>
                        </div>
                        {auditLogs.length === 0 ? (
                          <p className="text-[11px] text-slate-500">لا توجد سجلات تدقيق مسجلة بعد.</p>
                        ) : (
                          auditLogs.slice(0, 10).map((log, logIdx) => (
                            <div key={`${log.id || 'log'}-${logIdx}`} className="p-2 rounded-xl bg-white border border-slate-200 text-[11px] flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                              <div>
                                <span className="font-black text-[#1A3668]">{log.details}</span>
                                <span className="text-[10px] text-slate-500 block">بواسطة: {log.performedBy}</span>
                              </div>
                              <span className="text-[10px] text-slate-500 font-mono shrink-0">
                                {formatArabicDate(log.timestamp)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Customers Cards List */}
              <div className="space-y-3.5 text-right">
            {filteredCustomers.length === 0 ? (
              <div className="p-8 text-center bg-white rounded-2xl border border-slate-300 text-slate-400">
                لا توجد نتائج مطابقة لبحثك في هذه الشحنة.
              </div>
            ) : (
              filteredCustomers.map((cust, index) => {
                const StageIcon = getStageIconComponent('', cust.currentStageNumber);
                const emoji = getStageEmoji(cust.currentStageNumber);
                const targetId = cust.isPrimary ? 'primary' : cust.id;
                const isEditingStage = editingCustomerStageId === targetId;
                const linkedOrder = cust.isPrimary
                  ? normalizedOrders.find((o) => o.isPrimary)
                  : normalizedOrders.find(
                      (o) =>
                        !o.isPrimary &&
                        ((cust.orderId && o.orderId === cust.orderId) || o.customerId === cust.id)
                    );
                const isOrderInSync = linkedOrder
                  ? linkedOrder.currentStageNumber === shipment.currentStageNumber &&
                    !liveMetricsSummary.outOfSyncOrderIds.includes(linkedOrder.orderId)
                  : cust.currentStageNumber === shipment.currentStageNumber;

                return (
                  <div
                    key={`cust-${cust.isPrimary ? 'primary' : 'sub'}-${cust.id || index}-${index}`}
                    className={`p-4 rounded-2xl border transition-all space-y-3 ${
                      cust.isPrimary
                        ? 'bg-white border-2 border-[#1A3668]'
                        : 'bg-white border border-[#C5A059]/40 hover:border-[#C5A059]'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      {/* Customer Info */}
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-xs font-bold ${
                            cust.isPrimary
                              ? 'bg-[#1A3668] text-[#C5A059]'
                              : 'bg-[#C5A059]/20 text-[#1A3668]'
                          }`}
                        >
                          {index + 1}
                        </div>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-black text-sm text-[#1A3668]">{cust.name}</h4>

                            {/* Customer Order Number High-Visibility Tag */}
                            <div
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#1A3668] text-[#C5A059] border border-[#C5A059]/40 font-mono text-xs font-black shadow-xs"
                              title="رقم الطلب الخاص بالعميل"
                            >
                              <Tag className="w-3.5 h-3.5 text-[#C5A059]" />
                              <span>{cust.customerOrderNumber || 'بدون رقم طلب'}</span>
                              {cust.customerOrderNumber && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    copyToClipboard(cust.customerOrderNumber || '');
                                    setCopiedOrderNumber(cust.customerOrderNumber || '');
                                    setTimeout(() => setCopiedOrderNumber(null), 2000);
                                  }}
                                  className="hover:text-white transition-colors cursor-pointer mr-0.5"
                                  title="نسخ رقم طلب العميل"
                                >
                                  {copiedOrderNumber === cust.customerOrderNumber ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3 text-[#C5A059]/70" />
                                  )}
                                </button>
                              )}
                            </div>

                            {cust.isPrimary ? (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#1A3668] text-white">
                                العميل الرئيسي
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#C5A059]/20 text-[#1A3668] border border-[#C5A059]/30">
                                عميل مجمع
                              </span>
                            )}

                            {/* Current Stage Badge with Icon & Emoji */}
                            <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#F3F4F6] text-[#1A3668] font-bold text-xs border border-slate-200">
                              <span className="text-xs">{emoji}</span>
                              <span>المرحلة {cust.currentStageNumber}: {cust.currentStage}</span>
                            </div>

                            {cust.isDelivered ? (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#C5A059]/20 text-[#1A3668] border border-[#C5A059]/40 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-[#C5A059]" />
                                تم التسليم
                              </span>
                            ) : cust.status === 'delayed' ? (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                متأخر
                              </span>
                            ) : cust.status === 'paused' ? (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#1A3668]/10 text-[#1A3668] border border-[#1A3668]/30 flex items-center gap-1">
                                <PauseCircle className="w-3 h-3 text-[#1A3668]" />
                                متوقف مؤقتاً
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#F3F4F6] text-[#1A3668]/80 border border-slate-200 flex items-center gap-1">
                                <Clock className="w-3 h-3 text-[#C5A059]" />
                                قيد النقل
                              </span>
                            )}

                            {linkedOrder && (
                              <span
                                className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-slate-100 text-[#1A3668] border border-slate-300"
                                title="معرف سجل الطلب المستقل المرتبط بالعميل"
                                dir="ltr"
                              >
                                {linkedOrder.orderId}
                              </span>
                            )}

                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border flex items-center gap-1 ${
                                isOrderInSync && !cust.isExceptionalOverride
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                  : 'bg-amber-50 text-amber-800 border-amber-300'
                              }`}
                            >
                              <span>
                                {isOrderInSync && !cust.isExceptionalOverride
                                  ? 'متزامن ✓'
                                  : cust.differsFromMasterStage || cust.currentStageNumber !== shipment.currentStageNumber
                                  ? `مختلف عن الرئيسية (#${shipment.currentStageNumber})`
                                  : 'استثناء فردي'}
                              </span>
                            </span>

                            {(cust.isExceptionalOverride || linkedOrder?.isExceptionalOverride) && (
                              <span
                                className="px-2 py-0.5 rounded-md text-[10px] font-black bg-[#1A3668] text-[#C5A059] border border-[#C5A059] flex items-center gap-1"
                                title="تحديث فردي استثنائي معزول عن جدول الشحنة الرئيسية"
                              >
                                <Lock className="w-2.5 h-2.5" />
                                <span>استثناء فردي</span>
                              </span>
                            )}

                            {!cust.isPrimary && !cust.isExceptionalOverride && (cust.isStageCustomized || cust.excludeFromAutoSync) && (
                              <span
                                className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#1A3668] text-[#C5A059] border border-[#C5A059]/50 flex items-center gap-1"
                                title={cust.excludeReason || 'مرحلة مخصصة ومستثناة من التحديث الجماعي التلقائي'}
                              >
                                <Lock className="w-2.5 h-2.5" />
                                <span>{cust.excludeReason || 'مرحلة مخصصة'}</span>
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 mt-2 text-xs text-slate-600 flex-wrap">
                            <span className="flex items-center gap-1 font-mono text-[#1A3668] bg-[#F3F4F6] px-2 py-0.5 rounded-md border border-slate-200" dir="ltr">
                              <Phone className="w-3.5 h-3.5 text-[#C5A059]" />
                              {cust.phone}
                            </span>

                            {cust.shipmentSource && (
                              <span className="flex items-center gap-1 font-bold text-[#1A3668] bg-[#C5A059]/15 px-2 py-0.5 rounded-md border border-[#C5A059]/30">
                                <ShoppingBag className="w-3.5 h-3.5 text-[#C5A059]" />
                                <span>{cust.shipmentSource}</span>
                              </span>
                            )}

                            {cust.customerOrderNumber && (
                              <span className="flex items-center gap-1 font-mono text-[#1A3668] bg-[#F3F4F6] px-2 py-0.5 rounded-md border border-slate-200 font-bold">
                                <Tag className="w-3.5 h-3.5 text-[#C5A059]" />
                                <span>{cust.customerOrderNumber}</span>
                              </span>
                            )}

                            {cust.orderLocation && (
                              <span className="flex items-center gap-1 text-[#1A3668] bg-[#F3F4F6] px-2 py-0.5 rounded-md border border-slate-200">
                                <MapPin className="w-3.5 h-3.5 text-[#C5A059]" />
                                <span>{cust.orderLocation}</span>
                              </span>
                            )}

                            {cust.packageDetails && (
                              <span className="flex items-center gap-1 text-[#1A3668] bg-[#F3F4F6] px-2 py-0.5 rounded-md border border-slate-200">
                                <Package className="w-3.5 h-3.5 text-[#C5A059]" />
                                <span>{cust.packageDetails}</span>
                              </span>
                            )}

                            {cust.itemsCount && (
                              <span className="font-bold text-[#1A3668] bg-[#F3F4F6] px-2 py-0.5 rounded-md border border-slate-200">
                                {cust.itemsCount} قطع
                              </span>
                            )}

                            {cust.orderDate && (
                              <span className="flex items-center gap-1 text-slate-500 font-mono text-[11px]">
                                <Calendar className="w-3 h-3 text-[#C5A059]" />
                                <span>{cust.orderDate}</span>
                              </span>
                            )}
                          </div>

                          {/* Exceptional Override Attribution & Custom Note */}
                          {(cust.isExceptionalOverride || cust.exceptionalNote || cust.exceptionalOverrideBy) && (
                            <div className="mt-2 p-2.5 rounded-xl bg-[#1A3668]/5 border border-[#C5A059]/40 text-[11px] space-y-1">
                              <div className="flex flex-wrap items-center gap-2 font-bold text-[#1A3668]">
                                <span className="px-1.5 py-0.5 rounded bg-[#1A3668] text-[#C5A059] text-[10px]">
                                  تحديث فردي معزول عن الشحنة الرئيسية
                                </span>
                                {cust.exceptionalOverrideBy && (
                                  <span>بواسطة: {cust.exceptionalOverrideBy}</span>
                                )}
                                {cust.exceptionalOverrideAt && (
                                  <span className="text-slate-500 font-normal">
                                    • {formatArabicDate(cust.exceptionalOverrideAt)}
                                  </span>
                                )}
                              </div>
                              {cust.exceptionalNote && (
                                <div className="text-[#1A3668] font-semibold">
                                  📝 ملاحظة الاستثناء: {cust.exceptionalNote}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Financials & Notes Line */}
                          {(cust.totalAmount !== undefined || cust.notes) && (
                            <div className="flex items-center gap-2 mt-2 text-xs flex-wrap">
                              {cust.totalAmount !== undefined && (
                                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[11px]">
                                  <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>الإجمالي: {cust.totalAmount.toLocaleString()} ر.ي</span>
                                  {cust.paidAmount !== undefined && (
                                    <>
                                      <span>|</span>
                                      <span>المدفوع: {cust.paidAmount.toLocaleString()}</span>
                                    </>
                                  )}
                                  {cust.remainingAmount !== undefined && (
                                    <>
                                      <span>|</span>
                                      <span className={cust.remainingAmount > 0 ? 'text-amber-700 font-black' : 'text-emerald-700'}>
                                        المتبقي: {cust.remainingAmount.toLocaleString()} ر.ي
                                      </span>
                                    </>
                                  )}
                                </div>
                              )}

                              {cust.notes && (
                                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-[11px]">
                                  <FileText className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span className="truncate max-w-xs">{cust.notes}</span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0 flex-wrap">
                        {/* Edit Customer Details */}
                        <button
                          onClick={() => {
                            if (cust.isPrimary) {
                              setEditingCustomer({
                                id: 'primary',
                                orderId: cust.orderId,
                                name: shipment.customerName,
                                phone: shipment.phone,
                                orderLocation: shipment.orderLocation || shipment.destination,
                                deliveryAddress: shipment.orderLocation || shipment.destination,
                                shipmentSource: shipment.shipmentSource || shipment.orderWebsite || 'SHEIN',
                                orderWebsite: shipment.orderWebsite || shipment.shipmentSource || 'SHEIN',
                                customerOrderNumber: shipment.customerOrderNumber || shipment.orderNumber || shipment.orderId,
                                orderDate: shipment.orderDate,
                                packageDetails: shipment.notes || 'العميل الرئيسي المسجل للبوليصة',
                                itemsCount: shipment.piecesCount,
                                totalAmount: shipment.totalAmount || shipment.originalOrderPrice,
                                originalOrderPrice: shipment.originalOrderPrice || shipment.totalAmount,
                                paidAmount: shipment.paidAmount,
                                remainingAmount: shipment.remainingAmount,
                                commissionAmount: shipment.commissionAmount,
                                shippingCostAmount: shipment.shippingCostAmount,
                                notes: shipment.notes,
                                currentStageNumber: cust.currentStageNumber,
                                currentStage: cust.currentStage,
                                status: cust.status,
                                isDelivered: cust.isDelivered,
                                deliveryDate: cust.deliveryDate,
                                stages: cust.stages,
                                isStageCustomized: Boolean(cust.isExceptionalOverride),
                                excludeFromAutoSync: Boolean(cust.isExceptionalOverride),
                                isExceptionalOverride: cust.isExceptionalOverride,
                                exceptionalOverrideAt: cust.exceptionalOverrideAt,
                                exceptionalOverrideBy: cust.exceptionalOverrideBy,
                                exceptionalNote: cust.exceptionalNote,
                              });
                            } else {
                              const found = shipment.additionalCustomers?.find((c) => c.id === cust.id);
                              if (found) setEditingCustomer(found);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-[#F3F4F6] hover:bg-slate-200 text-[#1A3668] border border-slate-300 transition-colors flex items-center gap-1 cursor-pointer"
                          title="تعديل بيانات العميل ومبالغه وملاحظاته"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>تعديل</span>
                        </button>

                        {/* Dedicated Mode 2 Individual Exceptional Order Update Button */}
                        <button
                          type="button"
                          onClick={() => openIndividualOrderModal(cust, linkedOrder)}
                          className="px-3 py-1.5 rounded-xl text-xs font-black bg-[#C5A059] hover:bg-[#b59049] text-[#1A3668] border border-[#1A3668]/30 transition-colors flex items-center gap-1 cursor-pointer shadow-xs"
                          title="الخيار الثاني: تحديث هذا الطلب وحده كتحديث استثنائي مع ملاحظة وتأكيد بدون التأثير على الشحنة الرئيسية أو بقية العملاء"
                        >
                          <Zap className="w-3.5 h-3.5 text-[#1A3668]" />
                          <span>تحديث هذا الطلب</span>
                        </button>

                        {/* Quick Inline Free Editor & Stage Updater Button (enabled for BOTH Primary & Additional customers) */}
                        <button
                          onClick={() => {
                            if (isEditingStage) {
                              setEditingCustomerStageId(null);
                              setInlineDraft(null);
                            } else {
                              setEditingCustomerStageId(targetId);
                              setInlineDraft({
                                targetId,
                                name: cust.name || '',
                                phone: cust.phone || '',
                                customerOrderNumber: cust.customerOrderNumber || '',
                                orderLocation: cust.orderLocation || '',
                                shipmentSource: cust.shipmentSource || 'SHEIN',
                                packageDetails: cust.packageDetails || '',
                                itemsCount: cust.itemsCount !== undefined ? String(cust.itemsCount) : '',
                                totalAmount: cust.totalAmount !== undefined ? String(cust.totalAmount) : '',
                                paidAmount: cust.paidAmount !== undefined ? String(cust.paidAmount) : '',
                                notes: cust.notes || '',
                                excludeFromAutoSync: Boolean(
                                  cust.isPrimary
                                    ? cust.isExceptionalOverride
                                    : (cust.excludeFromAutoSync || cust.isStageCustomized || cust.isExceptionalOverride)
                                ),
                              });
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-[#1A3668] hover:bg-[#152c54] text-white transition-colors flex items-center gap-1 cursor-pointer"
                          title="تحرير سريع مباشر لبيانات ومبالغ ومرحلة هذا العميل داخل القائمة"
                        >
                          <StageIcon className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>{cust.isPrimary ? 'تحرير سريع للرئيسي' : 'تحرير سريع'}</span>
                          <ChevronDown className={`w-3 h-3 transition-transform ${isEditingStage ? 'rotate-180' : ''}`} />
                        </button>

                        {/* Toggle Delivery Status */}
                        <button
                          onClick={() =>
                            handleToggleDelivered(
                              targetId,
                              !!cust.isDelivered,
                              linkedOrder?.orderId || cust.orderId
                            )
                          }
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer border ${
                            cust.isDelivered
                              ? 'bg-white border-slate-300 text-[#1A3668]'
                              : 'bg-[#C5A059] border-[#C5A059] text-[#1A3668]'
                          }`}
                          title="تغيير حالة تسليم طرد هذا العميل"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{cust.isDelivered ? 'إلغاء التسليم' : 'تم التسليم'}</span>
                        </button>

                        {/* Toggle Delay Status for Customer */}
                        {!cust.isDelivered && (
                          <button
                            onClick={() => handleToggleCustomerDelay(targetId, cust.status)}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer border ${
                              cust.status === 'delayed'
                                ? 'bg-[#1A3668] text-[#C5A059] border-[#C5A059]'
                                : 'bg-white text-[#1A3668] border-slate-300 hover:bg-[#F3F4F6]'
                            }`}
                            title={cust.status === 'delayed' ? 'إلغاء تأخير طرد هذا العميل' : 'تسجيل تأخير لطرد هذا العميل'}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-[#C5A059]" />
                            <span>{cust.status === 'delayed' ? 'إلغاء التأخير' : 'تسجيل تأخير'}</span>
                          </button>
                        )}

                        {/* WhatsApp Share */}
                        <button
                          onClick={() => openWhatsApp(cust)}
                          className="p-2 rounded-xl bg-[#1A3668] text-[#C5A059] hover:bg-[#152c54] transition-colors cursor-pointer"
                          title="إرسال رسالة تتبع شاملة للعميل عبر واتساب"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </button>

                        {/* Copy Link */}
                        <button
                          onClick={() => copyTrackingLink(cust.phone)}
                          className="p-2 rounded-xl bg-white border border-slate-300 text-[#1A3668] hover:bg-slate-100 transition-colors cursor-pointer"
                          title="نسخ رابط التتبع المباشر للعميل"
                        >
                          {copiedPhone === cust.phone ? (
                            <Check className="w-4 h-4 text-[#C5A059]" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>

                        {/* View as customer */}
                        <button
                          onClick={() => {
                            onClose();
                            onViewAsCustomer(shipment.trackingNumber, cust.phone);
                          }}
                          className="p-2 rounded-xl bg-[#C5A059]/20 text-[#1A3668] hover:bg-[#C5A059]/30 transition-colors cursor-pointer"
                          title="معاينة صفحة التتبع كعميل"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </button>

                        {/* Remove if not primary */}
                        {!cust.isPrimary && (
                          confirmRemoveId === cust.id ? (
                            <div className="flex items-center gap-1 bg-red-50 border border-red-200 rounded-xl px-2 py-1">
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomer(cust.id)}
                                className="text-[11px] font-black text-red-700 hover:underline cursor-pointer"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveId(null)}
                                className="text-[11px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
                              >
                                إلغاء
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(cust.id)}
                              className="p-2 rounded-xl bg-white border border-slate-300 text-[#1A3668] hover:bg-[#1A3668] hover:text-white transition-colors cursor-pointer"
                              title="حذف هذا العميل من الشحنة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {/* Inline Individual Customer Stage Changer Dropdown / Stepper (for Primary & Additional) */}
                    {isEditingStage && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="p-3 bg-[#F3F4F6] rounded-xl border border-slate-300 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[#1A3668]">
                              {cust.isPrimary
                                ? `تحديد مرحلة البوليصة الرئيسية (${cust.name}):`
                                : `تحديد مرحلة خاصة بطرد (${cust.name}):`}
                            </span>
                            <select
                              value={cust.currentStageNumber}
                              onChange={(e) =>
                                handleUpdateCustomerStage(
                                  targetId,
                                  Number(e.target.value),
                                  undefined,
                                  undefined,
                                  inlineSilent,
                                  linkedOrder?.orderId || cust.orderId
                                )
                              }
                              disabled={isSaving}
                              className="h-8 px-2.5 rounded-lg bg-white border border-slate-300 font-bold text-[#1A3668]"
                            >
                              {DEFAULT_STAGE_CONFIG.map((s) => (
                                <option key={s.stageNumber} value={s.stageNumber}>
                                  المرحلة {s.stageNumber}: {s.stageName}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateCustomerStage(
                                  targetId,
                                  cust.currentStageNumber,
                                  false,
                                  'current',
                                  inlineSilent,
                                  linkedOrder?.orderId || cust.orderId
                                )
                              }
                              disabled={isSaving}
                              className={`px-2 py-1 rounded-lg border font-bold cursor-pointer ${
                                cust.status === 'current'
                                  ? 'bg-[#1A3668] text-white border-[#C5A059]'
                                  : 'bg-white text-[#1A3668] border-slate-300'
                              }`}
                            >
                              ⚡ نشط
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateCustomerStage(
                                  targetId,
                                  cust.currentStageNumber,
                                  false,
                                  'paused',
                                  true,
                                  linkedOrder?.orderId || cust.orderId
                                )
                              }
                              disabled={isSaving}
                              className={`px-2 py-1 rounded-lg border font-bold cursor-pointer ${
                                cust.status === 'paused'
                                  ? 'bg-[#1A3668] text-[#C5A059] border-[#C5A059]'
                                  : 'bg-white text-[#1A3668] border-slate-300'
                              }`}
                            >
                              ⏸️ إيقاف مؤقت
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1A3668] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={inlineSilent}
                              onChange={(e) => setInlineSilent(e.target.checked)}
                              className="w-3.5 h-3.5 accent-[#1A3668]"
                            />
                            <BellOff className="w-3.5 h-3.5 text-[#C5A059]" />
                            <span>تحديث صامت بدون إشعارات</span>
                          </label>

                          <div className="flex flex-wrap items-center gap-2">
                            {(cust.currentStageNumber > 1 || cust.isDelivered || cust.status === 'completed') && (
                              <button
                                type="button"
                                onClick={() => handleRevertCustomerStage(targetId)}
                                disabled={isSaving}
                                className="px-2.5 py-1.5 rounded-lg bg-[#1A3668] text-white border border-[#C5A059] font-bold flex items-center gap-1 hover:bg-[#132649] cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5 text-[#C5A059]" />
                                <span>إرجاع صامت للسابقة</span>
                              </button>
                            )}
                            {cust.currentStageNumber < 8 && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateCustomerStage(
                                    targetId,
                                    cust.currentStageNumber + 1,
                                    undefined,
                                    undefined,
                                    inlineSilent,
                                    linkedOrder?.orderId || cust.orderId
                                  )
                                }
                                disabled={isSaving}
                                className="px-3 py-1.5 rounded-lg bg-[#C5A059] text-[#1A3668] font-bold flex items-center gap-1 hover:opacity-90 cursor-pointer"
                              >
                                <span>الانتقال للمرحلة التالية (#{cust.currentStageNumber + 1})</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setEditingCustomerStageId(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[#1A3668] font-bold cursor-pointer"
                            >
                              إغلاق
                            </button>
                          </div>
                        </div>

                        {cust.isPrimary && (
                          <div className="text-[11px] text-slate-600 font-semibold">
                            💡 تحديث طلب العميل الرئيسي بشكل فردي يتم كتحديث استثنائي معزول ولا يغيّر المسار الرئيسي للشحنة أو مواعيد باقي العملاء.
                          </div>
                        )}

                        {/* Direct Inline Free Customer Fields Editor */}
                        {inlineDraft && inlineDraft.targetId === targetId && (
                          <div className="pt-3 mt-2 border-t border-slate-300 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-xs font-black text-[#1A3668] flex items-center gap-1.5">
                                <Edit2 className="w-3.5 h-3.5 text-[#C5A059]" />
                                <span>تحرير مباشر لبيانات ومبالغ العميل</span>
                              </span>
                              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1A3668] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={inlineDraft.excludeFromAutoSync}
                                  onChange={(e) =>
                                    setInlineDraft({ ...inlineDraft, excludeFromAutoSync: e.target.checked })
                                  }
                                  className="w-3.5 h-3.5 accent-[#1A3668]"
                                />
                                <span>تثبيت المرحلة واستثناؤها من المزامنة التلقائية</span>
                              </label>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">اسم العميل</label>
                                <input
                                  type="text"
                                  value={inlineDraft.name}
                                  onChange={(e) => setInlineDraft({ ...inlineDraft, name: e.target.value })}
                                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">رقم الهاتف</label>
                                <input
                                  type="tel"
                                  dir="ltr"
                                  value={inlineDraft.phone}
                                  onChange={(e) =>
                                    setInlineDraft({
                                      ...inlineDraft,
                                      phone: e.target.value
                                        .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
                                        .replace(/[^\d+]/g, ''),
                                    })
                                  }
                                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-mono font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">رقم طلب العميل</label>
                                <input
                                  type="text"
                                  value={inlineDraft.customerOrderNumber}
                                  onChange={(e) =>
                                    setInlineDraft({ ...inlineDraft, customerOrderNumber: e.target.value })
                                  }
                                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-[#C5A059] text-xs font-mono font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">موقع التسليم</label>
                                <input
                                  type="text"
                                  value={inlineDraft.orderLocation}
                                  onChange={(e) => setInlineDraft({ ...inlineDraft, orderLocation: e.target.value })}
                                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">المتجر / المصدر</label>
                                <input
                                  type="text"
                                  value={inlineDraft.shipmentSource}
                                  onChange={(e) => setInlineDraft({ ...inlineDraft, shipmentSource: e.target.value })}
                                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">إجمالي المبلغ</label>
                                <input
                                  type="number"
                                  min="0"
                                  value={inlineDraft.totalAmount}
                                  onChange={(e) => setInlineDraft({ ...inlineDraft, totalAmount: e.target.value })}
                                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">المدفوع</label>
                                <input
                                  type="number"
                                  min="0"
                                  value={inlineDraft.paidAmount}
                                  onChange={(e) => setInlineDraft({ ...inlineDraft, paidAmount: e.target.value })}
                                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">محتوى الطرد / القطع</label>
                                <div className="flex gap-1.5">
                                  <input
                                    type="text"
                                    value={inlineDraft.packageDetails}
                                    onChange={(e) =>
                                      setInlineDraft({ ...inlineDraft, packageDetails: e.target.value })
                                    }
                                    placeholder="التفاصيل"
                                    className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                  />
                                  <input
                                    type="number"
                                    min="1"
                                    value={inlineDraft.itemsCount}
                                    onChange={(e) => setInlineDraft({ ...inlineDraft, itemsCount: e.target.value })}
                                    placeholder="القطع"
                                    className="w-14 h-8 px-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                              <input
                                type="text"
                                value={inlineDraft.notes}
                                onChange={(e) => setInlineDraft({ ...inlineDraft, notes: e.target.value })}
                                placeholder="ملاحظات العميل..."
                                className="flex-1 h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:ring-1 focus:ring-[#C5A059] outline-none"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const tot = inlineDraft.totalAmount !== '' ? Number(inlineDraft.totalAmount) : undefined;
                                  const paid = inlineDraft.paidAmount !== '' ? Number(inlineDraft.paidAmount) : undefined;
                                  const rem = tot !== undefined ? Math.max(0, tot - (paid || 0)) : undefined;
                                  const items = inlineDraft.itemsCount !== '' ? Number(inlineDraft.itemsCount) : undefined;
                                  const baseCust = cust.isPrimary
                                    ? {
                                        id: 'primary',
                                        orderId: cust.orderId,
                                        name: shipment.customerName,
                                        phone: shipment.phone,
                                        orderDate: shipment.orderDate,
                                        commissionAmount: shipment.commissionAmount,
                                        shippingCostAmount: shipment.shippingCostAmount,
                                        currentStageNumber: cust.currentStageNumber,
                                        currentStage: cust.currentStage,
                                        status: cust.status,
                                        isDelivered: cust.isDelivered,
                                        deliveryDate: cust.deliveryDate,
                                        stages: cust.stages,
                                        isExceptionalOverride: cust.isExceptionalOverride,
                                        exceptionalOverrideAt: cust.exceptionalOverrideAt,
                                        exceptionalOverrideBy: cust.exceptionalOverrideBy,
                                        exceptionalNote: cust.exceptionalNote,
                                        differsFromMasterStage: cust.differsFromMasterStage,
                                      }
                                    : shipment.additionalCustomers?.find((c) => c.id === cust.id) || {
                                        id: cust.id,
                                        orderId: cust.orderId,
                                        name: cust.name,
                                        phone: cust.phone,
                                        currentStageNumber: cust.currentStageNumber,
                                        currentStage: cust.currentStage,
                                        status: cust.status,
                                        isDelivered: cust.isDelivered,
                                        stages: cust.stages,
                                      };

                                  await handleSaveEditedCustomer({
                                    ...baseCust,
                                    name: inlineDraft.name.trim() || baseCust.name,
                                    phone: inlineDraft.phone.trim() || baseCust.phone,
                                    customerOrderNumber: inlineDraft.customerOrderNumber.trim() || undefined,
                                    orderLocation: inlineDraft.orderLocation.trim() || undefined,
                                    deliveryAddress: inlineDraft.orderLocation.trim() || undefined,
                                    shipmentSource: inlineDraft.shipmentSource.trim() || 'SHEIN',
                                    orderWebsite: inlineDraft.shipmentSource.trim() || 'SHEIN',
                                    packageDetails: inlineDraft.packageDetails.trim() || undefined,
                                    itemsCount: items,
                                    totalAmount: tot,
                                    originalOrderPrice: tot,
                                    paidAmount: paid,
                                    remainingAmount: rem,
                                    notes: inlineDraft.notes.trim() || undefined,
                                    excludeFromAutoSync: inlineDraft.excludeFromAutoSync,
                                    isStageCustomized: inlineDraft.excludeFromAutoSync,
                                    isExceptionalOverride: inlineDraft.excludeFromAutoSync
                                      ? Boolean(baseCust.isExceptionalOverride || cust.isPrimary)
                                      : false,
                                  });
                                  setEditingCustomerStageId(null);
                                  setInlineDraft(null);
                                }}
                                className="h-8 px-4 rounded-lg bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black border border-[#C5A059] flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                              >
                                <Save className="w-3.5 h-3.5 text-[#C5A059]" />
                                <span>حفظ التعديلات الفورية ✓</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </div>
                );
              })
            )}
              </div>
            </div>
          </div>
        )}

          {/* Footer */}
          <div className="p-3 sm:p-4 bg-white border-t border-slate-200 flex items-center justify-between text-xs shrink-0">
            <span className="text-[#1A3668]/70">
              💡 يمكنك تحديث الشحنة كاملة لجميع عملائها معاً، أو تحرير بيانات ومرحلة كل عميل بحرية كاملة داخل القائمة.
            </span>
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#1A3668] text-white font-bold hover:bg-[#132649] transition-colors cursor-pointer shrink-0"
            >
              إغلاق
            </button>
          </div>
        </motion.div>
      </div>

      {/* Edit Customer Modal */}
      {editingCustomer && (
        <EditConsolidatedCustomerModal
          customer={editingCustomer}
          baseStages={shipment.stages}
          shipmentOrigin={shipment.origin}
          shipmentDestination={shipment.destination}
          onClose={() => setEditingCustomer(null)}
          onSave={handleSaveEditedCustomer}
        />
      )}

      {/* Smart Bulk Stage Update Modal (Full Shipment vs Exclude Selected Customers) */}
      {isBulkModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-[#1A3668]/80 backdrop-blur-xs">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="w-full max-w-xl bg-[#F3F4F6] rounded-3xl shadow-2xl border border-slate-300 overflow-hidden text-right flex flex-col max-h-[90dvh]"
            dir="rtl"
          >
            <div className="p-5 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-black">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-black">التحديث الذكي للشحنة المجمعة</h4>
                  <p className="text-xs text-[#C5A059]">
                    اختر تحديث الشحنة كاملة أو استثناء عملاء محددين مع حفظ كافة بياناتهم ومراحلهم
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Target Stage Selector */}
              <div>
                <label className="block text-xs font-black text-[#1A3668] mb-1.5">
                  المرحلة المستهدفة لتطبيقها على الشحنة:
                </label>
                <select
                  value={bulkTargetStage}
                  onChange={(e) => setBulkTargetStage(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl bg-white border border-[#C5A059] text-xs font-black text-[#1A3668] outline-none"
                >
                  {DEFAULT_STAGE_CONFIG.map((s) => (
                    <option key={s.stageNumber} value={s.stageNumber}>
                      المرحلة #{s.stageNumber}: {s.stageName} ({s.location})
                    </option>
                  ))}
                </select>
              </div>

              {/* Scope Choice: All vs Exclude Customers vs Specific Targets */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => setBulkScope('all')}
                  className={`p-3.5 rounded-2xl border text-right transition-all cursor-pointer ${
                    bulkScope === 'all'
                      ? 'bg-[#1A3668] text-white border-[#C5A059] shadow-sm'
                      : 'bg-white text-[#1A3668] border-slate-300 hover:border-[#C5A059]'
                  }`}
                >
                  <div className="text-xs font-black flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#C5A059]" />
                    <span>تحديث كامل للجميع</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-1">
                    نقل البوليصة وجميع العملاء ({allCustomers.length}) للمرحلة #{bulkTargetStage}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setBulkScope('exclude_selected')}
                  className={`p-3.5 rounded-2xl border text-right transition-all cursor-pointer ${
                    bulkScope === 'exclude_selected'
                      ? 'bg-[#1A3668] text-white border-[#C5A059] shadow-sm'
                      : 'bg-white text-[#1A3668] border-slate-300 hover:border-[#C5A059]'
                  }`}
                >
                  <div className="text-xs font-black flex items-center gap-1.5">
                    <UserX className="w-4 h-4 text-[#C5A059]" />
                    <span>استثناء عملاء</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-1">
                    تحديث البقية، مع حفظ مراحل وبيانات المستثنين
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setBulkScope('specific_customers')}
                  className={`p-3.5 rounded-2xl border text-right transition-all cursor-pointer ${
                    bulkScope === 'specific_customers'
                      ? 'bg-[#1A3668] text-white border-[#C5A059] shadow-sm'
                      : 'bg-white text-[#1A3668] border-slate-300 hover:border-[#C5A059]'
                  }`}
                >
                  <div className="text-xs font-black flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#C5A059]" />
                    <span>تحديث عملاء محددين</span>
                  </div>
                  <p className="text-[11px] opacity-80 mt-1">
                    تحديد طلبات بعينها (رئيسي أو إضافي) فقط
                  </p>
                </button>
              </div>

              {/* Exclusion Checklist */}
              {bulkScope === 'exclude_selected' && (
                <div className="p-3.5 rounded-2xl bg-white border border-slate-300 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-black text-[#1A3668]">
                      حدد العملاء المستثنين من التحديث ({bulkExcludedIds.length}):
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const smartIds = (shipment.additionalCustomers || [])
                            .filter((ac) => shouldSmartExcludeCustomer(ac).exclude)
                            .map((ac) => ac.id);
                          setBulkExcludedIds(smartIds);
                        }}
                        className="px-2 py-1 rounded-lg bg-[#C5A059]/20 text-[#1A3668] font-bold cursor-pointer"
                      >
                        ✨ الاستثناء الذكي
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkExcludedIds((shipment.additionalCustomers || []).map((c) => c.id))}
                        className="px-2 py-1 rounded-lg bg-[#F3F4F6] text-[#1A3668] font-bold cursor-pointer border border-slate-200"
                      >
                        استثناء الكل
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkExcludedIds([])}
                        className="px-2 py-1 rounded-lg bg-[#F3F4F6] text-slate-600 font-bold cursor-pointer border border-slate-200"
                      >
                        إلغاء الكل
                      </button>
                    </div>
                  </div>

                  {(shipment.additionalCustomers || []).length === 0 ? (
                    <div className="p-3 rounded-xl bg-[#F3F4F6] text-xs text-slate-500 text-center">
                      لا يوجد عملاء إضافيون في هذه الشحنة حالياً.
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto space-y-1.5">
                      {(shipment.additionalCustomers || []).map((ac, acIdx) => {
                        const isExcluded = bulkExcludedIds.includes(ac.id);
                        const smart = shouldSmartExcludeCustomer(ac);
                        return (
                          <div
                            key={`${ac.id || 'ac'}-${acIdx}`}
                            onClick={() =>
                              setBulkExcludedIds((prev) =>
                                prev.includes(ac.id) ? prev.filter((x) => x !== ac.id) : [...prev, ac.id]
                              )
                            }
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all text-xs ${
                              isExcluded
                                ? 'bg-amber-50 border-[#C5A059]'
                                : 'bg-[#F3F4F6] border-slate-200 hover:border-[#1A3668]/40'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                  isExcluded ? 'bg-[#1A3668] border-[#1A3668] text-[#C5A059]' : 'bg-white border-slate-400'
                                }`}
                              >
                                {isExcluded && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                              <div className="min-w-0">
                                <div className="font-black text-[#1A3668] flex items-center gap-1.5 flex-wrap">
                                  <span className="truncate">{ac.name}</span>
                                  {smart.exclude && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#C5A059]/20 text-[#1A3668] font-bold">
                                      🔒 {smart.reason}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  مرحلته الحالية: #{ac.currentStageNumber || 1} ({ac.currentStage || 'تجهيز الطلب'})
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-lg shrink-0 ${
                                isExcluded ? 'bg-[#1A3668] text-[#C5A059]' : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {isExcluded ? 'مستثنى' : `يتحدث إلى #${bulkTargetStage}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Specific Customers/Orders Selection Checklist (Primary + Additional) */}
              {bulkScope === 'specific_customers' && (
                <div className="p-3.5 rounded-2xl bg-white border border-slate-300 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-black text-[#1A3668]">
                      حدد الطلبات المطلوب تحديثها ({bulkSelectedTargetIds.length}):
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setBulkSelectedTargetIds([
                            'primary',
                            ...(shipment.additionalCustomers || []).map((c) => c.id),
                          ])
                        }
                        className="px-2 py-1 rounded-lg bg-[#F3F4F6] text-[#1A3668] font-bold cursor-pointer border border-slate-200"
                      >
                        تحديد الكل
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkSelectedTargetIds([])}
                        className="px-2 py-1 rounded-lg bg-[#F3F4F6] text-slate-600 font-bold cursor-pointer border border-slate-200"
                      >
                        إلغاء الكل
                      </button>
                    </div>
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1.5">
                    {allCustomers.map((c, cIdx) => {
                      const tId = c.isPrimary ? 'primary' : c.id;
                      const isChecked = bulkSelectedTargetIds.includes(tId);
                      return (
                        <div
                          key={`${tId || 'cust'}-${cIdx}`}
                          onClick={() =>
                            setBulkSelectedTargetIds((prev) =>
                              prev.includes(tId) ? prev.filter((x) => x !== tId) : [...prev, tId]
                            )
                          }
                          className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer transition-all text-xs ${
                            isChecked
                              ? 'bg-[#1A3668]/5 border-[#1A3668]'
                              : 'bg-[#F3F4F6] border-slate-200 hover:border-[#1A3668]/40'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                isChecked ? 'bg-[#1A3668] border-[#1A3668] text-[#C5A059]' : 'bg-white border-slate-400'
                              }`}
                            >
                              {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                            <div className="min-w-0">
                              <div className="font-black text-[#1A3668] flex items-center gap-1.5 flex-wrap">
                                {c.isPrimary && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#1A3668] text-[#C5A059] text-[10px]">
                                    رئيسي
                                  </span>
                                )}
                                <span className="truncate">{c.name}</span>
                                {c.customerOrderNumber && (
                                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-white text-slate-600 border border-slate-200">
                                    {c.customerOrderNumber}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                مرحلته الحالية: #{c.currentStageNumber} ({c.currentStage})
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[10px] font-black px-2 py-0.5 rounded-lg shrink-0 ${
                              isChecked ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {isChecked ? `يتحدث إلى #${bulkTargetStage}` : 'محفوظ'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Silent Toggle */}
              <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white border border-slate-300 cursor-pointer">
                <div className="text-right">
                  <div className="text-xs font-black text-[#1A3668] flex items-center gap-1.5">
                    <BellOff className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>تحديث صامت بدون إشعارات</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    تعديل المرحلة وتنفيذ الاستثناء بدون إرسال إشعارات جديدة للعملاء
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={bulkSilent}
                  onChange={(e) => setBulkSilent(e.target.checked)}
                  className="w-4 h-4 accent-[#1A3668] rounded cursor-pointer shrink-0"
                />
              </label>
            </div>

            <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsBulkModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-[#1A3668] text-xs font-bold hover:bg-[#F3F4F6] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkUpdate}
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black border border-[#C5A059] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Check className="w-4 h-4 text-[#C5A059]" />
                <span>{isSaving ? 'جاري التنفيذ...' : 'تأكيد وتنفيذ التحديث'}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Mode 1 — Mandatory Confirmation Dialog for Full Consolidated Shipment Update */}
      {showMasterConfirmModal && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-[#1A3668]/80 backdrop-blur-xs">
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-md bg-[#F3F4F6] rounded-3xl shadow-2xl border border-[#C5A059]/60 overflow-hidden text-right p-6 space-y-4"
            dir="rtl"
          >
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0 border border-[#C5A059]/40">
                <Zap className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-base font-black text-[#1A3668]">
                  تأكيد تحديث الشحنة بالكامل (الخيار الأول)
                </h4>
                <p className="text-xs text-slate-500">
                  شحنة رقم: <strong className="font-mono text-[#1A3668]">{shipment.trackingNumber}</strong>
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white border border-slate-300 space-y-2 text-xs">
              <div className="font-black text-[#1A3668]">
                المرحلة المستهدفة: #{masterTargetStage} — {DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === masterTargetStage)?.stageName}
              </div>
              <div className="font-bold text-emerald-700">
                ✓ عدد الطلبات المتأثرة: {normalizedOrders.length} طلبات (جميع العملاء: الرئيسي والإضافيون)
              </div>
              <div className="text-[11px] text-amber-800 font-semibold">
                ⚠️ سيتم توحيد الجدول الزمني والمؤقت لجميع طلبات الشحنة وإزالة أي استثناءات فردية سابقة.
              </div>
              {masterCustomNote.trim() && (
                <div className="text-[11px] text-[#1A3668] bg-[#F3F4F6] p-2 rounded-xl border border-slate-200">
                  ملاحظة التحديث: {masterCustomNote.trim()}
                </div>
              )}
              <div className="text-[11px] font-bold text-slate-600">
                {masterSilent
                  ? '🔇 وضع صامت: لن يتم إرسال أي إشعارات للعملاء.'
                  : '🔔 سيتم إرسال إشعار خاص ومستقل لكل عميل عن طلبه فقط.'}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowMasterConfirmModal(false)}
                disabled={isMasterUpdating}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-[#1A3668] text-xs font-bold hover:bg-slate-100 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleAdvanceMasterConsolidated}
                disabled={isMasterUpdating}
                className="px-5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black border border-[#C5A059] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Check className="w-4 h-4 text-[#C5A059]" />
                <span>{isMasterUpdating ? 'جاري التنفيذ...' : 'نعم، تحديث الشحنة بالكامل'}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Mode 2 — Strict Single-Order Exceptional Override + Mandatory Confirmation Modal */}
      {individualUpdateTarget && (
        <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-[#1A3668]/80 backdrop-blur-xs">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="w-full max-w-lg bg-[#F3F4F6] rounded-3xl shadow-2xl border border-[#C5A059]/60 overflow-hidden text-right flex flex-col max-h-[90dvh]"
            dir="rtl"
          >
            <div className="p-5 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-black">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-black">
                    الخيار الثاني — التحديث الفردي الاستثنائي للطلب
                  </h4>
                  <p className="text-xs text-[#C5A059]">
                    العميل: {individualUpdateTarget.customerName} • طلب {individualUpdateTarget.orderNumber}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIndividualUpdateTarget(null);
                  setShowIndConfirmStep(false);
                }}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!showIndConfirmStep ? (
              <>
                <div className="p-5 overflow-y-auto space-y-4 flex-1">
                  <div className="p-3.5 rounded-2xl bg-white border border-slate-300 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-[#1A3668]">
                        العميل المستهدف: {individualUpdateTarget.customerName}
                      </span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#1A3668] text-[#C5A059]">
                        {individualUpdateTarget.orderNumber}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 flex flex-wrap gap-3">
                      <span>المرحلة الحالية للطلب: <strong>#{individualUpdateTarget.currentStageNumber} ({individualUpdateTarget.currentStage})</strong></span>
                      <span>•</span>
                      <span>المرحلة الرئيسية للشحنة: <strong>#{shipment.currentStageNumber} ({shipment.currentStage})</strong></span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-black text-[#1A3668] mb-1.5">
                      المرحلة الجديدة الخاصة بهذا الطلب فقط:
                    </label>
                    <select
                      value={indTargetStage}
                      onChange={(e) => {
                        const nextNum = Number(e.target.value);
                        setIndTargetStage(nextNum);
                        if (nextNum === 8) {
                          setIndTargetStatus('completed');
                        } else if (indTargetStatus === 'completed') {
                          setIndTargetStatus('current');
                        }
                      }}
                      className="w-full h-11 px-3 rounded-xl bg-white border border-[#C5A059] text-xs font-black text-[#1A3668] outline-none"
                    >
                      {DEFAULT_STAGE_CONFIG.map((s) => (
                        <option key={`ind-stg-${s.stageNumber}`} value={s.stageNumber}>
                          المرحلة #{s.stageNumber}: {s.stageName} ({s.location})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-black text-[#1A3668] mb-1.5">
                      حالة الطلب الفردي:
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      {([
                        { id: 'current', label: '⚡ نشط' },
                        { id: 'delayed', label: '⚠️ متأخر' },
                        { id: 'paused', label: '⏸️ متوقف' },
                        { id: 'completed', label: '✅ تم التسليم' },
                      ] as const).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            setIndTargetStatus(st.id);
                            if (st.id === 'completed') setIndTargetStage(8);
                          }}
                          className={`p-2 rounded-xl border font-bold cursor-pointer transition-all ${
                            indTargetStatus === st.id
                              ? 'bg-[#1A3668] text-[#C5A059] border-[#C5A059]'
                              : 'bg-white text-[#1A3668] border-slate-300'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-black text-[#1A3668] mb-1.5">
                      ملاحظة خاصة بهذا التحديث الفردي (تظهر للعميل في سجل طلبه وتُوثَّق باسمك):
                    </label>
                    <textarea
                      value={indCustomNote}
                      onChange={(e) => setIndCustomNote(e.target.value)}
                      rows={2}
                      placeholder="مثال: تم فرز وتخليص طرد العميل بشكل مستقل بناءً على أولوية جمركية خاصة..."
                      className="w-full p-3 rounded-xl bg-white border border-slate-300 text-xs font-medium text-[#1A3668] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                  </div>

                  <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white border border-slate-300 cursor-pointer">
                    <div className="text-right">
                      <div className="text-xs font-black text-[#1A3668] flex items-center gap-1.5">
                        <BellOff className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span>تحديث صامت بدون إرسال إشعار للعميل</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        عند إيقافه، يُرسل إشعار لهذا العميل وحده ولا يُرسل لأي عميل آخر
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={indSilent}
                      onChange={(e) => setIndSilent(e.target.checked)}
                      className="w-4 h-4 accent-[#1A3668] rounded cursor-pointer shrink-0"
                    />
                  </label>
                </div>

                <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIndividualUpdateTarget(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-[#1A3668] text-xs font-bold hover:bg-[#F3F4F6] cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowIndConfirmStep(true)}
                    className="px-5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black border border-[#C5A059] flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>متابعة لتأكيد التحديث الفردي</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#C5A059] rotate-180" />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="p-5 space-y-3 text-xs">
                  <div className="p-4 rounded-2xl bg-white border border-[#C5A059] space-y-2">
                    <div className="text-sm font-black text-[#1A3668]">
                      هل أنت متأكد من تنفيذ التحديث الفردي الاستثنائي؟
                    </div>
                    <div className="font-bold text-emerald-700">
                      ✓ سيتم تحديث طلب واحد (1) فقط: {individualUpdateTarget.customerName} ({individualUpdateTarget.orderNumber}) إلى المرحلة #{indTargetStage} ({DEFAULT_STAGE_CONFIG.find((s) => s.stageNumber === indTargetStage)?.stageName})
                    </div>
                    <div className="font-bold text-amber-800">
                      🔒 لن يتأثر المسار الرئيسي للشحنة (#{shipment.currentStageNumber}) أو مراحل ومؤقتات باقي العملاء ({Math.max(0, normalizedOrders.length - 1)} طلبات) إطلاقاً.
                    </div>
                    <div className="text-slate-600 font-semibold">
                      👤 المنفذ: {currentUser?.name || 'مدير النظام'} • {indSilent ? '🔇 بصمت بدون إشعار' : '🔔 إشعار مخصص لهذا العميل وحده'}
                    </div>
                    {indCustomNote.trim() && (
                      <div className="p-2 rounded-xl bg-[#F3F4F6] border border-slate-200 text-[#1A3668]">
                        📝 الملاحظة: {indCustomNote.trim()}
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowIndConfirmStep(false)}
                    disabled={isIndUpdating}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-[#1A3668] text-xs font-bold hover:bg-[#F3F4F6] cursor-pointer"
                  >
                    رجوع للتعديل
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmIndividualOrderUpdate}
                    disabled={isIndUpdating}
                    className="px-5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-black border border-[#C5A059] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-4 h-4 text-[#C5A059]" />
                    <span>{isIndUpdating ? 'جاري التنفيذ...' : 'نعم، تأكيد التحديث الفردي للطلب فقط'}</span>
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

