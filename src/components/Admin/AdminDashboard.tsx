import React, { useState, useEffect, lazy, Suspense } from 'react';
import {
  Package,
  Clock,
  CheckCircle,
  AlertTriangle,
  Truck,
  Search,
  Filter,
  Plus,
  Edit3,
  Trash2,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  LogOut,
  Sliders,
  Users,
  Bell,
  BellOff,
  Settings as SettingsIcon,
  MapPin,
  Send,
  Sparkles,
  Phone,
  Eye,
  EyeOff,
  Lock,
  KeyRound,
  CheckCheck,
  Home,
  Zap,
  Share2,
  Copy,
  Check,
  FileText,
  Camera,
  Receipt,
  MessageCircle,
  BarChart3,
  ShoppingBag,
  Gift,
  BookOpen,
  Gauge,
  RotateCcw,
  Cloud,
  Loader2,
  Download,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AdminUser,
  ControlMode,
  Shipment,
  ShipmentNotification,
  ShipmentStatus,
  StoreSettings,
  Customer,
  ShipmentCustomer,
  CloudSyncState,
  EnvironmentAlignmentResult,
  MigrationReport,
} from '../../types';
import { TrackingAPI, cleanPhoneNumber, isPhoneMatching } from '../../services/api';
import { FirebaseStore } from '../../services/firebase';
import { mergeShipmentsSafely } from '../../services/firestoreSyncHub';
import type {
  BackupProgressEvent,
  FirestoreBackupRunResult,
  LimitedReadCheckReport,
} from '../../services/firestoreBackup';
import type {
  FirestoreInvoiceCleanupPlan,
  FirestoreInvoiceCleanupProgress,
  FirestoreInvoiceCleanupResult,
} from '../../services/firestoreInvoiceCleanup';
import { LocalStore } from '../../services/storage';
import {
  ManualStageUpdateOptions,
  isPrivacyLeakingAlert,
  isForbiddenDelayNotification,
  updateConsolidatedSelectionStage,
  revertConsolidatedSelectionStage,
  buildCustomerStagesFromStageNumber,
} from '../../utils/stageEngine';
import { formatArabicDateShort, formatArabicDate, getStatusDetails } from '../../utils/formatters';
import { DEFAULT_STAGE_CONFIG } from '../../data/initialData';
import { getStageIconComponent, getStageEmoji } from '../../utils/stageIcons';
import { LazyViewFallback } from '../LazyViewFallback';
import { LazyViewErrorBoundary } from '../LazyViewErrorBoundary';
import { retryDynamicImport } from '../../utils/lazyWithRetry';

const UpdateStageModal = lazy(() =>
  retryDynamicImport(() =>
    import('./UpdateStageModal').then((m) => ({ default: m.UpdateStageModal }))
  )
);
const AddShipmentModal = lazy(() =>
  retryDynamicImport(() =>
    import('./AddShipmentModal').then((m) => ({ default: m.AddShipmentModal }))
  )
);
const AddOrderModal = lazy(() =>
  retryDynamicImport(() =>
    import('./AddOrderModal').then((m) => ({ default: m.AddOrderModal }))
  )
);
const EditShipmentModal = lazy(() =>
  retryDynamicImport(() =>
    import('./EditShipmentModal').then((m) => ({ default: m.EditShipmentModal }))
  )
);
const DeleteShipmentModal = lazy(() =>
  retryDynamicImport(() =>
    import('./DeleteShipmentModal').then((m) => ({ default: m.DeleteShipmentModal }))
  )
);
const ConsolidatedCustomersModal = lazy(() =>
  retryDynamicImport(() =>
    import('./ConsolidatedCustomersModal').then((m) => ({
      default: m.ConsolidatedCustomersModal,
    }))
  )
);
const CustomerRecordModal = lazy(() =>
  retryDynamicImport(() =>
    import('./CustomerRecordModal').then((m) => ({ default: m.CustomerRecordModal }))
  )
);
const AddCustomerModal = lazy(() =>
  retryDynamicImport(() =>
    import('./AddCustomerModal').then((m) => ({ default: m.AddCustomerModal }))
  )
);
const ShipmentAnalyticsReports = lazy(() =>
  retryDynamicImport(() =>
    import('./ShipmentAnalyticsReports').then((m) => ({ default: m.ShipmentAnalyticsReports }))
  )
);
const SystemStressTestModal = lazy(() =>
  retryDynamicImport(() =>
    import('./SystemStressTestModal').then((m) => ({ default: m.SystemStressTestModal }))
  )
);

interface AdminDashboardProps {
  currentUser: AdminUser;
  onLogout: () => void;
  onGoHome?: () => void;
  onViewShipmentAsCustomer: (trackingNumber: string, phone: string) => void;
  onOpenGuide?: () => void;
  onSettingsUpdated?: (settings: StoreSettings) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  onLogout,
  onGoHome,
  onViewShipmentAsCustomer,
  onOpenGuide,
  onSettingsUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<'shipments' | 'reports' | 'customers' | 'notifications' | 'stations' | 'settings'>('shipments');
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [notifications, setNotifications] = useState<ShipmentNotification[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [customersList, setCustomersList] = useState<Customer[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<string>('all');

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isAddOrderModalOpen, setIsAddOrderModalOpen] = useState(false);
  const [stageModalShipment, setStageModalShipment] = useState<Shipment | null>(null);
  const [editModalShipment, setEditModalShipment] = useState<Shipment | null>(null);
  const [deleteModalShipment, setDeleteModalShipment] = useState<Shipment | null>(null);
  const [isBatchDeleteModalOpen, setIsBatchDeleteModalOpen] = useState(false);
  const [selectedShipmentIds, setSelectedShipmentIds] = useState<Set<string>>(new Set());
  const [consolidatedModalShipment, setConsolidatedModalShipment] = useState<Shipment | null>(null);
  const [adminToast, setAdminToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(null);
  const [customerToDelete, setCustomerToDelete] = useState<{ id: string; name: string } | null>(null);
  const [isCloudConnected, setIsCloudConnected] = useState<boolean>(() => TrackingAPI.getCloudSyncState().isCloudConnected);
  const [isCloudSyncing, setIsCloudSyncing] = useState<boolean>(false);
  const [pendingCloudCount, setPendingCloudCount] = useState<number>(() => TrackingAPI.getPendingCloudSyncCount());
  const [envAlignment, setEnvAlignment] = useState<EnvironmentAlignmentResult | null>(null);
  const [isMigrating, setIsMigrating] = useState<boolean>(false);
  const [migrationReport, setMigrationReport] = useState<MigrationReport | null>(() => TrackingAPI.getLastMigrationReport());
  const [syncStatesMap, setSyncStatesMap] = useState(() => TrackingAPI.getAllShipmentSyncRecords());
  const [isExportingFirestoreBackup, setIsExportingFirestoreBackup] = useState<boolean>(false);
  const [firestoreBackupProgress, setFirestoreBackupProgress] = useState<BackupProgressEvent | null>(null);
  const [firestoreBackupResult, setFirestoreBackupResult] = useState<FirestoreBackupRunResult | null>(null);
  const [firestoreBackupError, setFirestoreBackupError] = useState<string | null>(null);
  const [isRunningLimitedReadCheck, setIsRunningLimitedReadCheck] = useState(false);
  const [limitedReadReport, setLimitedReadReport] = useState<LimitedReadCheckReport | null>(null);
  const [invoiceCleanupPlan, setInvoiceCleanupPlan] = useState<FirestoreInvoiceCleanupPlan | null>(null);
  const [confirmInvoiceCleanup, setConfirmInvoiceCleanup] = useState(false);
  const [isRunningInvoiceCleanup, setIsRunningInvoiceCleanup] = useState(false);
  const [invoiceCleanupProgress, setInvoiceCleanupProgress] = useState<FirestoreInvoiceCleanupProgress | null>(null);
  const [invoiceCleanupResult, setInvoiceCleanupResult] = useState<FirestoreInvoiceCleanupResult | null>(null);
  const [serverTotalShipmentsCount, setServerTotalShipmentsCount] = useState<number | null>(null);

  useEffect(() => {
    TrackingAPI.verifyEnvironmentAlignment()
      .then((res) => setEnvAlignment(res))
      .catch(() => {});
  }, []);

  const refreshSyncIndicators = () => {
    setPendingCloudCount(TrackingAPI.getPendingCloudSyncCount());
    setSyncStatesMap(TrackingAPI.getAllShipmentSyncRecords());
  };

  const renderCloudSyncBadge = (shipment: Shipment) => {
    const rec = syncStatesMap[shipment.id];
    const state: CloudSyncState | undefined = rec?.state || shipment.cloudSyncState;
    if (!state) return null;
    const map: Record<CloudSyncState, { label: string; cls: string }> = {
      local_only: {
        label: 'محلي فقط',
        cls: 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100',
      },
      uploading: {
        label: 'جارٍ الرفع',
        cls: 'bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200',
      },
      cloud_saved: {
        label: 'محفوظ سحابياً',
        cls: 'bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200',
      },
      published: {
        label: 'منشور للعميل',
        cls: 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200',
      },
      conflict: {
        label: 'تعارض إصدار',
        cls: 'bg-orange-100 dark:bg-orange-900/60 text-orange-900 dark:text-orange-200 ring-1 ring-orange-400/60',
      },
      queued_offline: {
        label: 'بانتظار الاتصال',
        cls: 'bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200',
      },
      failed: {
        label: 'فشل الحفظ',
        cls: 'bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-200',
      },
    };
    const info = map[state] || map.failed;
    const versionNum = rec?.syncVersion || shipment.version || shipment.syncVersion;
    const tooltip = rec?.error
      ? `${rec.error}${versionNum ? ` (v${versionNum})` : ''}`
      : versionNum
      ? `${info.label} — الإصدار v${versionNum}`
      : info.label;
    return (
      <span
        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${info.cls}`}
        title={tooltip}
      >
        {info.label}
      </span>
    );
  };

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setAdminToast({ message, type });
    setTimeout(() => setAdminToast(null), 4500);
  };

  const handleCloudSyncAction = async () => {
    if (envAlignment && !envAlignment.aligned) {
      showToast(envAlignment.mismatchReason || 'تم إيقاف المزامنة بسبب اختلاف مشروع Firebase بين الواجهة والخادم.', 'error');
      return;
    }
    try {
      setIsCloudSyncing(true);
      if (!TrackingAPI.getCloudSyncState().isCloudConnected) {
        await TrackingAPI.signInCloudAdminWithGoogle();
        setIsCloudConnected(true);
      }
      const res = await TrackingAPI.pushAllDataToCloud();
      refreshSyncIndicators();
      await loadAllData(false);
      showToast(res.message, res.cloudSynced ? 'success' : 'error');
    } catch (err: any) {
      showToast(err?.message || 'تعذر إتمام المصادقة السحابية عبر Google.', 'error');
    } finally {
      setIsCloudSyncing(false);
    }
  };

  const handleSafeMigrationAction = async (resume = false) => {
    if (envAlignment && !envAlignment.aligned) {
      showToast(envAlignment.mismatchReason || 'تم إيقاف الترحيل بسبب اختلاف مشروع Firebase.', 'error');
      return;
    }
    try {
      setIsMigrating(true);
      if (!TrackingAPI.getCloudSyncState().isCloudConnected) {
        await TrackingAPI.signInCloudAdminWithGoogle();
        setIsCloudConnected(true);
      }
      const report = await TrackingAPI.runSafeCloudMigration({ resume });
      setMigrationReport(report);
      refreshSyncIndicators();
      await loadAllData(false);
      const ok = report.failed === 0 && report.errors.length === 0;
      showToast(
        ok
          ? `اكتمل الترحيل الآمن: أُضيفت (${report.added})، حُدّثت (${report.updated})، متطابقة (${report.matched})، متعارضة (${report.conflicted}).`
          : `ترحيل جزئي: ناجحة (${report.added + report.updated + report.matched})، فاشلة (${report.failed}). يمكنك الاستئناف دون تكرار.`,
        ok ? 'success' : 'error'
      );
    } catch (err: any) {
      showToast(err?.message || 'تعذر تنفيذ الترحيل الآمن.', 'error');
    } finally {
      setIsMigrating(false);
    }
  };

  // Keep open child modals synchronized with live shipment updates (real-time / cloud / sibling mutations)
  useEffect(() => {
    if (consolidatedModalShipment) {
      const fresh = shipments.find((s) => s.id === consolidatedModalShipment.id);
      if (fresh && fresh !== consolidatedModalShipment) {
        setConsolidatedModalShipment(fresh);
      }
    }
    if (stageModalShipment) {
      const fresh = shipments.find((s) => s.id === stageModalShipment.id);
      if (fresh && fresh !== stageModalShipment) {
        setStageModalShipment(fresh);
      }
    }
    if (editModalShipment) {
      const fresh = shipments.find((s) => s.id === editModalShipment.id);
      if (fresh && fresh !== editModalShipment) {
        setEditModalShipment(fresh);
      }
    }
  }, [shipments]);

  const handleDownloadMigrationBackup = () => {
    const raw = TrackingAPI.getLastMigrationBackupJson();
    if (!raw) {
      showToast('لا توجد نسخة احتياطية محفوظة بعد. نفّذ الترحيل الآمن لإنشائها تلقائياً.', 'info');
      return;
    }
    const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `darp-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const triggerJsonFileDownload = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunLimitedFirestoreReadCheck = async (): Promise<LimitedReadCheckReport | null> => {
    if (!isCloudConnected || !FirebaseStore.hasVerifiedFirebaseAdminAuth()) {
      showToast('هذا الإجراء مخصص حصراً للمدير المصرح له بعد تسجيل الدخول بحساب Google.', 'error');
      return null;
    }
    setIsRunningLimitedReadCheck(true);
    setFirestoreBackupError(null);
    try {
      const { runLimitedFirestoreReadChecks } = await import('../../services/firestoreBackup');
      const report = await runLimitedFirestoreReadChecks({ pageSize: 3 });
      setLimitedReadReport(report);
      if (report.allPassed && report.authDiagnostic.isEligibleForAdminRules) {
        showToast('نجحت اختبارات القراءة المحدودة الثلاثة وصلاحيات الجلسة.', 'success');
      } else {
        const failedLabels = report.checks
          .filter((c) => !c.passed)
          .map((c) => `${c.collection} (${c.errorCode || 'error'})`)
          .join('، ');
        showToast(
          failedLabels
            ? `فشل اختبار القراءة المحدود في: ${failedLabels}`
            : 'توجد ملاحظة في Claims جلسة المدير. راجع تقرير الفحص.',
          'error'
        );
      }
      return report;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || 'تعذر تنفيذ اختبار القراءة المحدود.');
      setFirestoreBackupError(msg);
      showToast(msg, 'error');
      return null;
    } finally {
      setIsRunningLimitedReadCheck(false);
    }
  };

  const handleExportFullFirestoreBackup = async () => {
    if (!isCloudConnected || !FirebaseStore.hasVerifiedFirebaseAdminAuth()) {
      showToast('هذا الإجراء مخصص حصراً للمدير المصرح له بعد تسجيل الدخول بحساب Google.', 'error');
      return;
    }
    setIsExportingFirestoreBackup(true);
    setFirestoreBackupError(null);
    setFirestoreBackupProgress(null);
    try {
      const { runLimitedFirestoreReadChecks, exportFullFirestoreBackup } = await import(
        '../../services/firestoreBackup'
      );
      // Phase A.1 gate: always run limited read checks first; stop immediately if any check fails
      const precheck = await runLimitedFirestoreReadChecks({ pageSize: 3 });
      setLimitedReadReport(precheck);
      if (!precheck.authDiagnostic.isEligibleForAdminRules || !precheck.allPassed) {
        const reason = !precheck.authDiagnostic.isEligibleForAdminRules
          ? precheck.authDiagnostic.issues.join(' | ')
          : precheck.checks
              .filter((c) => !c.passed)
              .map((c) => `${c.collection}: [${c.errorCode || 'error'}] ${c.error || 'فشل'}`)
              .join(' | ');
        const stopMsg = `تم إيقاف التصدير الكامل قبل البدء بسبب فشل الفحص المحدود: ${reason}`;
        setFirestoreBackupError(stopMsg);
        showToast('فشل اختبار القراءة المحدود — تم إيقاف التصدير الكامل. راجع التقرير.', 'error');
        return;
      }

      const result = await exportFullFirestoreBackup({
        pageSize: 100,
        maxPagesPerCollection: 50,
        onProgress: (evt) => setFirestoreBackupProgress(evt),
      });
      setFirestoreBackupResult(result);
      if (result.manifest.isComplete && result.integrityCheck.passed) {
        triggerJsonFileDownload(result.backupJson, result.backupFilename);
        triggerJsonFileDownload(result.manifestJson, result.manifestFilename);
        showToast(
          `تم تصدير والتحقق من نسخة Firestore كاملة (${result.manifest.totalDocuments} مستند) بنجاح.`,
          'success'
        );
      } else {
        const failedNames = result.manifest.failedCollections.map((f) => f.name).join('، ');
        showToast(
          failedNames
            ? `النسخة غير مكتملة — تعذر تصدير: ${failedNames}`
            : 'اكتمل التصدير لكن فشل فحص السلامة الداخلية. راجع التقرير.',
          'error'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || 'تعذر تصدير نسخة Firestore.');
      setFirestoreBackupError(msg);
      showToast(msg, 'error');
    } finally {
      setIsExportingFirestoreBackup(false);
      setFirestoreBackupProgress(null);
    }
  };

  const handleBuildInvoiceCleanupDryRun = async () => {
    if (
      !firestoreBackupResult ||
      !firestoreBackupResult.manifest.isComplete ||
      !firestoreBackupResult.integrityCheck.passed
    ) {
      showToast('يجب أولاً تصدير نسخة Firestore كاملة واجتياز فحص SHA-256 قبل الجرد.', 'error');
      return;
    }
    try {
      const { buildFirestoreInvoiceCleanupPlanFromBackup } = await import(
        '../../services/firestoreInvoiceCleanup'
      );
      const payload = JSON.parse(firestoreBackupResult.backupJson);
      const plan = buildFirestoreInvoiceCleanupPlanFromBackup(
        payload,
        firestoreBackupResult.manifest.backupSha256
      );
      setInvoiceCleanupPlan(plan);
      setConfirmInvoiceCleanup(false);
      setInvoiceCleanupResult(null);
      showToast(
        plan.totalAffectedDocs === 0
          ? 'فحص Dry-Run: قاعدة Firestore نظيفة تماماً ولا تحتوي أي فواتير قديمة.'
          : `فحص Dry-Run جاهز: ${plan.totalAffectedDocs} مستند يحتوي حقول فواتير (~${(plan.totalEstimatedBytes / 1024).toFixed(1)} KB).`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحليل النسخة الاحتياطية.', 'error');
    }
  };

  const handleExecuteFirestoreInvoiceCleanup = async () => {
    if (!invoiceCleanupPlan || isRunningInvoiceCleanup) return;
    setIsRunningInvoiceCleanup(true);
    setInvoiceCleanupProgress(null);
    try {
      const { executeFirestoreInvoiceCleanup } = await import(
        '../../services/firestoreInvoiceCleanup'
      );
      const res = await executeFirestoreInvoiceCleanup(invoiceCleanupPlan, {
        batchSize: 10,
        delayBetweenBatchesMs: 350,
        onProgress: (evt) => setInvoiceCleanupProgress(evt),
      });
      setInvoiceCleanupResult(res);
      setConfirmInvoiceCleanup(false);
      if (res.totalOperationsFailed === 0) {
        showToast(
          `تم تنظيف Firestore بنجاح: حذف ${res.deletedInvoices} فاتورة وتنقية ${res.cleanedShipments} شحنة (~${(res.reclaimedEstimatedBytes / 1024).toFixed(1)} KB).`,
          'success'
        );
      } else {
        showToast(
          `اكتمل التنظيف مع ${res.totalOperationsFailed} أخطاء. راجع التفاصيل داخل التقرير.`,
          'error'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنفيذ تنظيف Firestore.', 'error');
    } finally {
      setIsRunningInvoiceCleanup(false);
      setInvoiceCleanupProgress(null);
    }
  };

  // Customer Record Modal
  const [activeCustomerRecord, setActiveCustomerRecord] = useState<Customer | null>(null);
  const [isStressTestModalOpen, setIsStressTestModalOpen] = useState(false);

  // Push Notification state
  const [broadcastTarget, setBroadcastTarget] = useState<string>('all');
  const [broadcastTitle, setBroadcastTitle] = useState<string>('');
  const [broadcastMessage, setBroadcastMessage] = useState<string>('');
  const [broadcastType, setBroadcastType] = useState<ShipmentNotification['type']>('admin_note');
  const [isSendingNotif, setIsSendingNotif] = useState(false);
  const [confirmNotifsAction, setConfirmNotifsAction] = useState<'privacy' | 'all' | null>(null);
  const [deletingNotifId, setDeletingNotifId] = useState<string | null>(null);
  const [isCleaningNotifs, setIsCleaningNotifs] = useState(false);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<StoreSettings | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Admin security credentials state
  const [adminEmail, setAdminEmail] = useState<string>('');
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmNewPassword, setConfirmNewPassword] = useState<string>('');
  const [passwordStatusMsg, setPasswordStatusMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [isAddCustomerModalOpen, setIsAddCustomerModalOpen] = useState(false);

  const loadAllData = async (showSpinner: boolean = false) => {
    try {
      if (showSpinner) setIsLoading(true);
      const [fetchedShipments, fetchedNotifs, fetchedSettings, fetchedCustomers] = await Promise.all([
        TrackingAPI.getAllShipments(),
        TrackingAPI.getNotifications(),
        TrackingAPI.getSettings(),
        TrackingAPI.getCustomers(),
      ]);
      setShipments(fetchedShipments);
      setConsolidatedModalShipment((prev) => {
        if (!prev) return null;
        return fetchedShipments.find((s) => s.id === prev.id) || prev;
      });
      setNotifications(fetchedNotifs);
      setSettings(fetchedSettings);
      setSettingsForm(fetchedSettings);
      setCustomersList((prev) => {
        const map = new Map<string, Customer>();
        for (const c of fetchedCustomers) {
          const key = cleanPhoneNumber(c.phone) || c.id;
          if (key) map.set(key, c);
        }
        for (const p of prev) {
          const key = cleanPhoneNumber(p.phone) || p.id;
          if (key && !map.has(key)) {
            map.set(key, p);
          }
        }
        return Array.from(map.values());
      });

      setAdminEmail(currentUser?.email || '');
      FirebaseStore.getShipmentsTotalCount()
        .then((cnt) => {
          if (typeof cnt === 'number' && cnt >= 0) setServerTotalShipmentsCount(cnt);
        })
        .catch(() => {});
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    } finally {
      if (showSpinner) setIsLoading(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordStatusMsg(null);

    if (!currentPassword) {
      setPasswordStatusMsg({ text: 'يرجى إدخال كلمة المرور الحالية', isError: true });
      return;
    }
    if (!newPassword) {
      setPasswordStatusMsg({ text: 'يرجى إدخال كلمة المرور الجديدة', isError: true });
      return;
    }
    if (newPassword.trim().length < 8) {
      setPasswordStatusMsg({ text: 'كلمة المرور الجديدة يجب ألا تقل عن 8 خانات للأمان', isError: true });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordStatusMsg({ text: 'كلمة المرور الجديدة وتأكيدها غير متطابقين', isError: true });
      return;
    }

    try {
      setIsUpdatingPassword(true);
      const res = await TrackingAPI.changeAdminPassword({
        currentPassword,
        newPassword,
        newEmail: adminEmail,
      });
      setPasswordStatusMsg({ text: res.message, isError: false });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err: any) {
      setPasswordStatusMsg({ text: err.message || 'حدث خطأ أثناء تغيير كلمة المرور', isError: true });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  useEffect(() => {
    loadAllData(true);

    let unsubscribeSnapshot: (() => void) | null = null;

    const attachLiveFirestoreListener = () => {
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = null;
      }
      // Shares the single centralized bounded onSnapshot hub with App.tsx (0 duplicate listeners)
      unsubscribeSnapshot = FirebaseStore.subscribeToShipments((liveShipments) => {
        if (Array.isArray(liveShipments)) {
          const deletedIds = LocalStore.getDeletedShipmentIds();
          setShipments((prevShipments) => {
            const base = mergeShipmentsSafely(LocalStore.getShipments(), prevShipments, deletedIds);
            const merged = mergeShipmentsSafely(base, liveShipments, deletedIds);
            LocalStore.saveShipments(merged);
            setConsolidatedModalShipment((prev) => {
              if (!prev) return null;
              return merged.find((s) => s.id === prev.id) || prev;
            });
            return merged;
          });
        }
      });
    };

    const runAutoFlush = async () => {
      const pending = TrackingAPI.getPendingCloudSyncCount();
      setPendingCloudCount(pending);
      if (FirebaseStore.isQuotaCooldownActive()) {
        return;
      }
      if (TrackingAPI.getCloudSyncState().isCloudConnected && pending > 0) {
        const res = await TrackingAPI.flushPendingCloudSync().catch(() => null);
        setPendingCloudCount(TrackingAPI.getPendingCloudSyncCount());
        if (res && res.synced > 0) {
          loadAllData(false);
        }
      }
    };

    let lastPeriodicSyncAt = 0;
    let periodicInFlight = false;
    const MIN_REFRESH_GAP_MS = 15000;

    const runPeriodicRefresh = async (force = false) => {
      if (periodicInFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && now - lastPeriodicSyncAt < MIN_REFRESH_GAP_MS) return;
      lastPeriodicSyncAt = now;
      periodicInFlight = true;
      try {
        await runAutoFlush();
        await TrackingAPI.triggerAutoTransitionCheck().catch(() => {});
        // B4-B: Skip redundant full collection re-reads while the centralized onSnapshot hub is active
        const hubStats = FirebaseStore.getShipmentSyncHubStats();
        if (force || hubStats.activeListeners === 0) {
          await loadAllData(false);
        }
      } finally {
        periodicInFlight = false;
      }
    };

    // Reduced fallback sync to 60s (live updates arrive via centralized onSnapshot hub)
    const interval = setInterval(() => {
      runPeriodicRefresh(false);
    }, 60000);

    // Throttled event-based refresh when tab, network, or screen wakes up
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runPeriodicRefresh(false);
      }
    };
    const handleFocus = () => {
      runPeriodicRefresh(false);
    };
    const handleOnline = () => {
      runPeriodicRefresh(true);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);

    // Attach shared live listener on auth connect — NO automatic bulk pushAllDataToCloud() on page open!
    const unsubscribeAuth = TrackingAPI.onCloudAuthChange((connected) => {
      setIsCloudConnected(connected);
      if (connected) {
        attachLiveFirestoreListener();
        setPendingCloudCount(TrackingAPI.getPendingCloudSyncCount());
      } else if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = null;
      }
    });

    return () => {
      if (unsubscribeSnapshot) unsubscribeSnapshot();
      unsubscribeAuth();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Filtered shipments
  const filteredShipments = shipments.filter((s) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesPrimary =
      !q ||
      s.trackingNumber.toLowerCase().includes(q) ||
      s.customerName.toLowerCase().includes(q) ||
      s.phone.includes(q);

    const matchesAdditional =
      !q ||
      (s.additionalCustomers &&
        s.additionalCustomers.some(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.phone.includes(q) ||
            (c.packageDetails && c.packageDetails.toLowerCase().includes(q))
        ));

    const matchesSearch = matchesPrimary || matchesAdditional;

    const matchesStatus =
      statusFilter === 'all'
        ? true
        : statusFilter === 'consolidated'
        ? !!(s.additionalCustomers && s.additionalCustomers.length > 0)
        : s.status === statusFilter;

    const matchesMode = modeFilter === 'all' || s.controlMode === modeFilter;

    return matchesSearch && matchesStatus && matchesMode;
  });

  // Calculate top KPI statistics
  const totalCount = shipments.length;
  const currentCount = shipments.filter((s) => s.status === 'current').length;
  const completedCount = shipments.filter((s) => s.status === 'completed').length;
  const delayedCount = shipments.filter((s) => s.status === 'delayed').length;
  const outForDeliveryCount = shipments.filter((s) => s.currentStageNumber === 7 || s.currentStageNumber === 8).length;

  // State for manual auto-transition check trigger
  const [isRunningAutoCheck, setIsRunningAutoCheck] = useState<boolean>(false);
  const [autoCheckResult, setAutoCheckResult] = useState<{ evaluated: number; message: string } | null>(null);

  // Handlers
  const handleStageUpdate = async (
    shipmentId: string,
    stageNumber: number,
    markAsDelivered?: boolean,
    syncAllCustomers?: boolean,
    targetStatus?: ShipmentStatus,
    customNotes?: string,
    options?: ManualStageUpdateOptions
  ) => {
    const adminName = currentUser?.name || 'مدير النظام';

    // ⚡ Optimistic UI update
    setShipments((prev) =>
      prev.map((s) => {
        if (s.id !== shipmentId) return s;
        if (options?.targetCustomerIds && options.targetCustomerIds.length > 0) {
          const res = updateConsolidatedSelectionStage(s, {
            targetCustomerIds: options.targetCustomerIds,
            targetStageNumber: stageNumber,
            markAsDelivered,
            targetStatus,
            customNotes,
            silent: options.silent,
            adminName,
          });
          return res.updatedShipment;
        }
        const stageConf = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === stageNumber) || DEFAULT_STAGE_CONFIG[0];
        const isCompleted = Boolean(markAsDelivered) || (targetStatus === 'completed' && stageNumber === 8);
        return {
          ...s,
          currentStageNumber: stageNumber,
          currentStage: isCompleted ? 'تم التسليم بنجاح' : stageConf.stageName,
          status: isCompleted ? 'completed' : (targetStatus || 'current'),
          controlMode: targetStatus === 'paused' ? 'paused' : 'automatic',
          updatedAt: new Date().toISOString(),
        };
      })
    );

    try {
      const targetShipment = shipments.find((s) => s.id === shipmentId);
      const isSingleTargetInConsolidated =
        options?.targetCustomerIds &&
        options.targetCustomerIds.length === 1 &&
        (targetShipment?.additionalCustomers?.length || 0) > 0;

      let updated: Shipment;
      if (isSingleTargetInConsolidated) {
        const indRes = await TrackingAPI.updateIndividualConsolidatedOrder(
          shipmentId,
          options!.targetCustomerIds![0],
          {
            mode: 'individual',
            targetCustomerId: options!.targetCustomerIds![0],
            targetStageNumber: stageNumber,
            adminName,
            markAsDelivered,
            targetStatus,
            customNote: customNotes,
            silent: options?.silent,
          }
        );
        if (!indRes.success || !indRes.shipment) {
          throw new Error(indRes.error || 'تعذر تنفيذ التحديث الفردي للطلب');
        }
        updated = indRes.shipment;
      } else {
        updated = await TrackingAPI.updateShipmentStage(
          shipmentId,
          stageNumber,
          adminName,
          markAsDelivered,
          syncAllCustomers,
          targetStatus,
          customNotes,
          options
        );
      }

      setShipments((prev) => prev.map((s) => (s.id === shipmentId ? updated : s)));
      if ((updated.cloudSyncState === 'failed' || updated.cloudSyncState === 'conflict') && TrackingAPI.getCloudSyncState().isCloudConnected) {
        showToast(updated.lastSyncError || 'تعذر تأكيد الحفظ في قاعدة البيانات السحابية.', 'error');
      } else if (options?.silent) {
        showToast('تم تعديل المرحلة بصمت بدون إرسال إشعارات للعميل', 'success');
      } else if (isSingleTargetInConsolidated) {
        showToast('تم تحديث طلب العميل الفردي بشكل مستقل دون التأثير على الشحنة الرئيسية', 'success');
      } else {
        showToast('تم تحديث مرحلة الشحنة بنجاح', 'success');
      }
      loadAllData(false);
    } catch (err: any) {
      console.error('Failed to update stage:', err);
      showToast(err?.message || 'تعذر حفظ تحديث المرحلة في قاعدة البيانات.', 'error');
      loadAllData(false);
    }
  };

  const handleRevertPreviousStage = async (
    shipment: Shipment,
    syncAllCustomers: boolean = true,
    excludedCustomerIds?: string[],
    targetCustomerIds?: string[]
  ) => {
    const adminName = currentUser?.name || 'مدير النظام';

    if (targetCustomerIds && targetCustomerIds.length > 0) {
      // ⚡ Optimistic UI update for selected subset (primary and/or additional)
      setShipments((prev) =>
        prev.map((s) => {
          if (s.id !== shipment.id) return s;
          return revertConsolidatedSelectionStage(s, {
            targetCustomerIds,
            adminName,
          }).updatedShipment;
        })
      );

      try {
        const updated = await TrackingAPI.revertSelectedCustomersStage(
          shipment.id,
          targetCustomerIds,
          { adminName }
        );
        setShipments((prev) => prev.map((s) => (s.id === shipment.id ? updated : s)));
        showToast(
          `تم إرجاع (${targetCustomerIds.length}) عميل/طلب في الشحنة (${shipment.trackingNumber}) للسابقة بصمت بدون إشعارات`,
          'success'
        );
        loadAllData(false);
      } catch (err: any) {
        showToast(err?.message || 'تعذر إرجاع الطلبات المحددة للمرحلة السابقة', 'error');
        loadAllData(false);
      }
      return;
    }

    const prevStageNum =
      shipment.status === 'completed' && shipment.currentStageNumber === 8
        ? 7
        : Math.max(1, shipment.currentStageNumber - 1);
    const stageConf = DEFAULT_STAGE_CONFIG.find((sc) => sc.stageNumber === prevStageNum) || DEFAULT_STAGE_CONFIG[0];
    const wasPaused = shipment.status === 'paused' || shipment.controlMode === 'paused';

    // ⚡ Optimistic UI update
    setShipments((prev) =>
      prev.map((s) =>
        s.id === shipment.id
          ? {
              ...s,
              currentStageNumber: prevStageNum,
              currentStage: stageConf.stageName,
              status: wasPaused ? 'paused' : 'current',
              controlMode: wasPaused ? 'paused' : 'automatic',
              updatedAt: new Date().toISOString(),
            }
          : s
      )
    );

    try {
      const updated = await TrackingAPI.revertShipmentStage(
        shipment.id,
        prevStageNum,
        syncAllCustomers,
        adminName,
        undefined,
        excludedCustomerIds
      );
      setShipments((prev) => prev.map((s) => (s.id === shipment.id ? updated : s)));
      showToast(
        `تم إرجاع الشحنة (${shipment.trackingNumber}) إلى المرحلة #${prevStageNum} (${stageConf.stageName}) بصمت بدون إشعارات`,
        'success'
      );
      loadAllData(false);
    } catch (err: any) {
      showToast(err?.message || 'تعذر إرجاع الشحنة للمرحلة السابقة', 'error');
      loadAllData(false);
    }
  };

  const handleToggleShipmentDelay = async (shipment: Shipment) => {
    const isCurrentlyDelayed = shipment.status === 'delayed';
    const nextStatus: ShipmentStatus = isCurrentlyDelayed ? 'current' : 'delayed';

    // ⚡ Optimistic UI update
    setShipments((prev) =>
      prev.map((s) => (s.id === shipment.id ? { ...s, status: nextStatus } : s))
    );

    try {
      const updated = await TrackingAPI.toggleShipmentDelay(
        shipment.id,
        !isCurrentlyDelayed,
        !isCurrentlyDelayed ? 'تأخير لوجستي مسجل من لوحة التحكم' : undefined
      );
      setShipments((prev) => prev.map((s) => (s.id === shipment.id ? updated : s)));
    } catch (err) {
      console.error('Failed to toggle delay:', err);
      loadAllData(false);
    }
  };

  const handleRunAutoTransitionCheck = async () => {
    try {
      setIsRunningAutoCheck(true);
      const res = await TrackingAPI.triggerAutoTransitionCheck();
      await loadAllData(false);
      const msg =
        res.updatedCount > 0
          ? `تم فحص (${res.evaluatedCount}) شحنة بنجاح، وتم نقل (${res.updatedCount}) شحنة تلقائياً إلى مراحلها التالية لانقضاء مدتها الزمنية!`
          : `تم فحص (${res.evaluatedCount}) شحنة بنجاح: جميع الشحنات في مسارها الزمني الصحيح ومطابقة للمدد المحددة!`;
      setAutoCheckResult({
        evaluated: res.evaluatedCount,
        message: msg,
      });
      setTimeout(() => setAutoCheckResult(null), 7000);
    } catch {
      showToast('حدث خطأ أثناء فحص المراحل التلقائية.', 'error');
    } finally {
      setIsRunningAutoCheck(false);
    }
  };

  const handleAddShipment = async (data: any) => {
    try {
      const created = await TrackingAPI.createShipment(data);
      // ⚡ Optimistic UI update (0ms): Add directly to state
      setShipments((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      const syncState = TrackingAPI.getCloudSyncState();
      setPendingCloudCount(syncState.pendingCount);
      if (!syncState.isCloudConnected) {
        showToast('تم حفظ الشحنة محلياً — اربط حساب Google مرة واحدة من الشريط العلوي ليتم رفع كل شحنة تلقائياً', 'info');
      } else if (syncState.lastError) {
        showToast(`تم حفظ الشحنة (${created.trackingNumber}) في قائمة الانتظار: ${syncState.lastError}`, 'error');
      } else {
        showToast(`تم تسجيل الشحنة (${created.trackingNumber}) ورفعها تلقائياً لقاعدة البيانات بنجاح`, 'success');
      }
      // Non-blocking background sync
      loadAllData(false);
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ أثناء إنشاء الشحنة', 'error');
    }
  };

  const handleEditShipment = async (id: string, updates: Partial<Shipment>) => {
    // ⚡ Optimistic UI update
    setShipments((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...updates, updatedAt: new Date().toISOString() } : s))
    );

    try {
      const updated = await TrackingAPI.updateShipment(id, updates);
      setShipments((prev) => prev.map((s) => (s.id === id ? updated : s)));
      const syncState = TrackingAPI.getCloudSyncState();
      setPendingCloudCount(syncState.pendingCount);
      if (!syncState.isCloudConnected) {
        showToast('تم حفظ التعديل محلياً — اربط حساب Google مرة واحدة لتفعيل الرفع التلقائي للعملاء', 'info');
      } else if (syncState.lastError) {
        showToast(`تم حفظ التعديل وسيُعاد رفعه تلقائياً: ${syncState.lastError}`, 'error');
      } else {
        showToast('تم حفظ التحديث ورفعه تلقائياً لقاعدة البيانات بنجاح', 'success');
      }
      loadAllData(false);
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ أثناء تعديل الشحنة', 'error');
      loadAllData(false);
    }
  };

  const handleQuickStatusChange = async (shipmentId: string, newStatus: ShipmentStatus) => {
    // ⚡ Instant optimistic update
    setShipments((prev) =>
      prev.map((s) => {
        if (s.id !== shipmentId) return s;
        const nextMode: ControlMode =
          newStatus === 'paused' ? 'paused' : s.status === 'paused' && newStatus === 'current' ? 'automatic' : s.controlMode;
        return {
          ...s,
          status: newStatus,
          controlMode: nextMode,
          ...(newStatus === 'completed'
            ? { currentStageNumber: 8, currentStage: 'تم التسليم بنجاح' }
            : {}),
          updatedAt: new Date().toISOString(),
        };
      })
    );
    try {
      const updates: Partial<Shipment> = { status: newStatus };
      if (newStatus === 'paused') updates.controlMode = 'paused';
      await TrackingAPI.updateShipment(shipmentId, updates);
      showToast(`تم تغيير حالة الشحنة إلى (${getStatusDetails(newStatus).label}) بنجاح`, 'success');
      loadAllData(false);
    } catch (err: any) {
      showToast('تعذر تحديث حالة الشحنة، جاري إعادة المحاولة...', 'error');
      loadAllData(false);
    }
  };

  const handleConfirmDelete = async (
    targetIds: string[],
    actionType: 'permanent' | 'archive'
  ) => {
    try {
      if (actionType === 'permanent') {
        // ⚡ Optimistic Removal
        setShipments((prev) => prev.filter((s) => !targetIds.includes(s.id)));
        setSelectedShipmentIds((prev) => {
          const next = new Set(prev);
          targetIds.forEach((id) => next.delete(id));
          return next;
        });

        // Concurrent deletions
        await Promise.allSettled(targetIds.map((id) => TrackingAPI.deleteShipment(id)));
        showToast(
          targetIds.length > 1
            ? `تم حذف (${targetIds.length}) شحنات نهائياً بنجاح من قاعدة البيانات`
            : 'تم حذف الشحنة نهائياً بنجاح من قاعدة البيانات والسيرفر',
          'success'
        );
      } else {
        // Archive / Pause
        setShipments((prev) =>
          prev.map((s) => (targetIds.includes(s.id) ? { ...s, status: 'paused' as ShipmentStatus } : s))
        );
        await Promise.allSettled(
          targetIds.map((id) => TrackingAPI.updateShipment(id, { status: 'paused' }))
        );
        showToast(
          targetIds.length > 1
            ? `تم أرشفة وإيقاف (${targetIds.length}) شحنات بنجاح`
            : 'تم أرشفة وإيقاف الشحنة بنجاح في السجل',
          'info'
        );
      }
      setDeleteModalShipment(null);
      setIsBatchDeleteModalOpen(false);
      loadAllData(false);
    } catch (err: any) {
      showToast(err.message || 'حدث خطأ أثناء تنفيذ الحذف', 'error');
      loadAllData(false);
    }
  };

  const handleToggleSelectShipment = (id: string) => {
    setSelectedShipmentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    if (filteredShipments.length > 0 && filteredShipments.every((s) => selectedShipmentIds.has(s.id))) {
      setSelectedShipmentIds(new Set());
    } else {
      setSelectedShipmentIds(new Set(filteredShipments.map((s) => s.id)));
    }
  };

  const handleBatchStatusUpdate = async (newStatus: ShipmentStatus) => {
    const ids = Array.from(selectedShipmentIds);
    if (ids.length === 0) return;

    setShipments((prev) =>
      prev.map((s) => {
        if (!ids.includes(s.id)) return s;
        const nextMode: ControlMode =
          newStatus === 'paused' ? 'paused' : s.status === 'paused' && newStatus === 'current' ? 'automatic' : s.controlMode;
        return {
          ...s,
          status: newStatus,
          controlMode: nextMode,
          ...(newStatus === 'completed'
            ? { currentStageNumber: 8, currentStage: 'تم التسليم بنجاح' }
            : {}),
          updatedAt: new Date().toISOString(),
        };
      })
    );

    try {
      const updates: Partial<Shipment> = { status: newStatus };
      if (newStatus === 'paused') updates.controlMode = 'paused';
      await Promise.allSettled(ids.map((id) => TrackingAPI.updateShipment(id, updates)));
      showToast(`تم تحديث حالة (${ids.length}) شحنات إلى (${getStatusDetails(newStatus).label}) بنجاح`, 'success');
      setSelectedShipmentIds(new Set());
      loadAllData(false);
    } catch {
      showToast('حدث خطأ أثناء التحديث الجماعي لحالة الشحنات', 'error');
      loadAllData(false);
    }
  };

  const handleConfirmDeleteCustomer = async () => {
    if (!customerToDelete) return;
    const { id, name } = customerToDelete;
    setCustomersList((prev) => prev.filter((c) => c.id !== id && c.phone !== id));
    setCustomerToDelete(null);
    try {
      await TrackingAPI.deleteCustomer(id);
      showToast(`تم حذف العميل (${name}) من سجل العملاء بنجاح`, 'success');
      loadAllData(false);
    } catch {
      showToast('حدث خطأ أثناء حذف العميل', 'error');
      loadAllData(false);
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle || !broadcastMessage) {
      showToast('يرجى كتابة عنوان الإشعار والرسالة', 'error');
      return;
    }

    try {
      setIsSendingNotif(true);
      await TrackingAPI.sendNotification({
        shipmentId: broadcastTarget === 'all' ? 'global' : broadcastTarget,
        trackingNumber: broadcastTarget === 'all' ? 'الجميع' : shipments.find((s) => s.id === broadcastTarget)?.trackingNumber || '',
        title: broadcastTitle,
        message: broadcastMessage,
        type: broadcastType,
        notificationKey: `manual-broadcast-${Date.now()}`,
      });
      setBroadcastTitle('');
      setBroadcastMessage('');
      showToast('تم إرسال الإشعار بنجاح!', 'success');
      await loadAllData();
    } catch (err: any) {
      showToast(err.message || 'فشل إرسال الإشعار', 'error');
    } finally {
      setIsSendingNotif(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsForm) return;

    try {
      setIsSavingSettings(true);
      const updated = await TrackingAPI.updateSettings(settingsForm);
      setSettings(updated);
      setSettingsForm(updated);
      onSettingsUpdated?.(updated);
      showToast('تم حفظ الإعدادات بنجاح!', 'success');
    } catch (err: any) {
      showToast(err.message || 'فشل حفظ الإعدادات', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleToggleGlobalNotifications = async (enabled: boolean) => {
    const base = settingsForm || settings;
    if (!base) return;
    const optimistic: StoreSettings = { ...base, notificationsEnabled: enabled };
    setSettings(optimistic);
    setSettingsForm(optimistic);
    onSettingsUpdated?.(optimistic);
    try {
      const updated = await TrackingAPI.updateSettings(optimistic);
      setSettings(updated);
      setSettingsForm(updated);
      onSettingsUpdated?.(updated);
      showToast(
        enabled
          ? 'تم تفعيل إشعارات العملاء للجميع بنجاح'
          : 'تم تفعيل وضع الصمت السري — تم إخفاء وكتم جميع الإشعارات عن العملاء بدون علمهم',
        enabled ? 'success' : 'info'
      );
    } catch (err: any) {
      showToast(err.message || 'تعذر تحديث حالة الإشعارات', 'error');
    }
  };

  const handleToggleShipmentSilentNotifications = async (shipment: Shipment) => {
    const nextSilent = !shipment.silentNotifications;
    setShipments((prev) =>
      prev.map((s) => (s.id === shipment.id ? { ...s, silentNotifications: nextSilent } : s))
    );
    try {
      const updated = await TrackingAPI.toggleShipmentSilentNotifications(shipment.id, nextSilent);
      setShipments((prev) => prev.map((s) => (s.id === shipment.id ? updated : s)));
      showToast(
        nextSilent
          ? `تم كتم إشعارات الشحنة (${shipment.trackingNumber}) صامتاً بدون علم العميل`
          : `تم إعادة تفعيل إشعارات الشحنة (${shipment.trackingNumber})`,
        nextSilent ? 'info' : 'success'
      );
    } catch (err: any) {
      showToast(err.message || 'تعذر تغيير وضع الإشعارات للشحنة', 'error');
      loadAllData(false);
    }
  };

  const handleDeleteNotification = async (id: string) => {
    setDeletingNotifId(id);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    try {
      await TrackingAPI.deleteNotification(id);
      showToast('تم حذف الإشعار نهائياً', 'success');
    } catch {
      showToast('تعذر حذف الإشعار', 'error');
      loadAllData(false);
    } finally {
      setDeletingNotifId(null);
    }
  };

  const handleBulkDeleteNotifications = async (mode: 'privacy' | 'all') => {
    setIsCleaningNotifs(true);
    setConfirmNotifsAction(null);
    if (mode === 'all') {
      setNotifications([]);
    } else {
      setNotifications((prev) =>
        prev.filter((n) => !isPrivacyLeakingAlert(n) && !isForbiddenDelayNotification(n))
      );
    }
    try {
      const res = await TrackingAPI.clearNotifications(mode);
      showToast(
        mode === 'all'
          ? `تم مسح جميع الإشعارات (${res.deletedCount}) نهائياً بدون أثر عند العملاء`
          : `تم فحص وتنظيف إشعارات الخصوصية والأسماء (${res.deletedCount} محذوفة)`,
        'success'
      );
      await loadAllData(false);
    } catch {
      showToast('حدث خطأ أثناء تنظيف الإشعارات', 'error');
      loadAllData(false);
    } finally {
      setIsCleaningNotifs(false);
    }
  };

  return (
    <div id="admin-dashboard-container" className="w-full max-w-7xl mx-auto px-4 py-6 space-y-6">
      
      {/* Top Admin Navigation & Info Bar */}
      <div className="bg-[#1A3668] text-white rounded-3xl p-5 sm:p-7 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-[#C5A059]/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-center gap-3 relative z-10">
          <div className="w-12 h-12 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] shadow-sm">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black">لوحة التحكم اللوجستية</h1>
              <span className="text-[10px] font-bold px-2 py-0.5 bg-[#C5A059] text-[#1A3668] rounded-md">
                Admin Panel
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              مرحباً، <strong className="text-white">{currentUser.name}</strong> ({currentUser.email})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 relative z-10 w-full sm:w-auto justify-end flex-wrap">
          <button
            onClick={handleCloudSyncAction}
            disabled={isCloudSyncing}
            className={`px-3.5 py-2.5 rounded-2xl font-black text-xs shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer border ${
              isCloudConnected
                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border-emerald-400/50'
                : 'bg-amber-400 hover:bg-amber-300 text-[#1A3668] border-amber-200'
            }`}
            title={
              isCloudConnected
                ? 'المزامنة التلقائية مفعّلة — كل شحنة وتعديل يُرفع فوراً لقاعدة البيانات (اضغط لإعادة الفحص)'
                : 'اربط حساب Google الإداري مرة واحدة لتفعيل الرفع التلقائي لكل شحنة جديدة'
            }
          >
            {isCloudSyncing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Cloud className="w-4 h-4" />
            )}
            <span>
              {isCloudSyncing
                ? 'جاري الرفع التلقائي...'
                : isCloudConnected
                ? pendingCloudCount > 0
                  ? `جاري مزامنة (${pendingCloudCount})`
                  : 'مزامنة تلقائية مفعّلة'
                : 'ربط السحابة (مرة واحدة)'}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('reports')}
            className={`px-3.5 py-2.5 rounded-2xl font-black text-xs shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer border border-[#C5A059] ${
              activeTab === 'reports'
                ? 'bg-[#C5A059] text-[#1A3668]'
                : 'bg-white hover:bg-slate-100 text-[#1A3668]'
            }`}
            title="عرض التقارير البيانية والإحصائيات اليومية"
          >
            <BarChart3 className="w-4 h-4 text-[#1A3668]" />
            <span>التقارير البيانية 📊</span>
          </button>

          <button
            onClick={() => setIsAddCustomerModalOpen(true)}
            className="px-3.5 py-2.5 rounded-2xl bg-white hover:bg-slate-100 text-[#1A3668] font-black text-xs shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer border border-[#C5A059]"
            title="إضافة عميل جديد مباشرة إلى قاعدة البيانات"
          >
            <Users className="w-4 h-4 text-[#C5A059]" />
            <span>إضافة عميل ⚡</span>
          </button>

          <button
            onClick={() => setIsAddOrderModalOpen(true)}
            className="px-4 py-2.5 rounded-2xl bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] font-black text-xs shadow-md flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer border border-[#1A3668]"
            title="تسجيل وإضافة طلب جديد بكافة التفاصيل والأسعار والموقع"
          >
            <ShoppingBag className="w-4 h-4 text-[#1A3668]" />
            <span>إضافة طلب جديد ✨</span>
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer border border-white/20"
            title="تسجيل بوليصة شحن عامة"
          >
            <Plus className="w-4 h-4 text-[#C5A059]" />
            <span>إضافة شحنة</span>
          </button>

          <button
            onClick={() => setIsStressTestModalOpen(true)}
            className="px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-[#C5A059]/20 to-[#C5A059]/30 hover:bg-[#C5A059]/40 text-[#E6C275] font-black text-xs shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer border border-[#C5A059]/50"
            title="فحص سرعة وضغط السيرفر مع أكثر من 100 عميل متزامن"
          >
            <Gauge className="w-4 h-4 text-[#C5A059]" />
            <span>فحص السرعة والضغط ⚡</span>
          </button>

          {isCloudConnected && FirebaseStore.hasVerifiedFirebaseAdminAuth() && (
            <>
              <button
                type="button"
                onClick={handleRunLimitedFirestoreReadCheck}
                disabled={isRunningLimitedReadCheck || isExportingFirestoreBackup}
                className="px-3 py-2.5 rounded-2xl bg-sky-600/85 hover:bg-sky-600 text-white font-black text-xs shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer border border-sky-300/40 disabled:opacity-65"
                title="فحص جلسة Firebase ID Token واختبار قراءة محدود (settings/store_config + 3 شحنات + 3 عملاء) قبل التصدير الكامل"
              >
                {isRunningLimitedReadCheck ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>{isRunningLimitedReadCheck ? 'جارٍ الفحص...' : 'فحص القراءة المحدود'}</span>
              </button>

              <button
                type="button"
                onClick={handleExportFullFirestoreBackup}
                disabled={isExportingFirestoreBackup || isRunningLimitedReadCheck}
                className="px-3.5 py-2.5 rounded-2xl bg-emerald-600/90 hover:bg-emerald-600 text-white font-black text-xs shadow-sm flex items-center gap-1.5 active:scale-95 transition-all cursor-pointer border border-emerald-300/40 disabled:opacity-65"
                title="تصدير نسخة احتياطية كاملة ومقسّمة بالصفحات من Cloud Firestore عبر Firebase Web SDK مع SHA-256 وManifest خالي من البيانات الشخصية"
              >
                {isExportingFirestoreBackup ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>
                  {isExportingFirestoreBackup && firestoreBackupProgress
                    ? `جارٍ التصدير (${firestoreBackupProgress.index}/${firestoreBackupProgress.total}): ${firestoreBackupProgress.collection}`
                    : isExportingFirestoreBackup
                    ? 'جارٍ الفحص والتصدير...'
                    : 'تصدير نسخة Firestore كاملة'}
                </span>
              </button>
            </>
          )}

          <button
            onClick={() => loadAllData(true)}
            disabled={isLoading}
            className="px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-bold border border-white/10"
            title="تحديث البيانات اللحظية"
          >
            <RefreshCw className={`w-4 h-4 text-[#C5A059] ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{isLoading ? 'جاري التحديث...' : 'تحديث البيانات'}</span>
          </button>

          {onGoHome && (
            <button
              onClick={onGoHome}
              className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-colors flex items-center gap-1.5 text-xs font-bold cursor-pointer"
              title="العودة لواجهة تتبع الشحنات"
            >
              <Home className="w-4 h-4" />
              <span className="hidden sm:inline">الرئيسية</span>
            </button>
          )}

          <button
            onClick={onLogout}
            className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-colors flex items-center gap-1.5 text-xs font-bold cursor-pointer border border-white/20"
            title="تسجيل الخروج"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </div>

      {/* Firebase Project Mismatch Guard Banner */}
      {envAlignment && !envAlignment.aligned && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-500 rounded-2xl p-4 flex items-start gap-3 shadow-sm">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-xs sm:text-sm text-rose-900 dark:text-rose-200">
            <p className="font-black">تحذير أمان: اختلاف بيئة Firebase بين لوحة الإدارة وخادم التتبع!</p>
            <p className="mt-1">{envAlignment.mismatchReason}</p>
            <p className="mt-1 text-[11px] opacity-90">
              تم إيقاف المزامنة مؤقتاً لمنع رفع الشحنات إلى قاعدة بيانات مختلفة عن التي يبحث فيها العملاء.
            </p>
          </div>
        </div>
      )}

      {/* Phase A / A.1 Firestore Backup & Limited Read Check Report Banner */}
      {isCloudConnected && (limitedReadReport || firestoreBackupResult || firestoreBackupError) && (
        <div
          className={`rounded-2xl p-4 border text-xs space-y-2.5 shadow-xs ${
            firestoreBackupError ||
            (limitedReadReport &&
              (!limitedReadReport.allPassed ||
                !limitedReadReport.authDiagnostic.isEligibleForAdminRules)) ||
            (firestoreBackupResult &&
              (!firestoreBackupResult.manifest.isComplete ||
                !firestoreBackupResult.integrityCheck.passed))
              ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-400 dark:border-rose-500/50 text-rose-950 dark:text-rose-100'
              : 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-400 dark:border-emerald-500/50 text-emerald-950 dark:text-emerald-100'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="font-black text-xs sm:text-sm flex items-center gap-2">
              {firestoreBackupError ||
              (limitedReadReport &&
                (!limitedReadReport.allPassed ||
                  !limitedReadReport.authDiagnostic.isEligibleForAdminRules)) ||
              (firestoreBackupResult &&
                (!firestoreBackupResult.manifest.isComplete ||
                  !firestoreBackupResult.integrityCheck.passed)) ? (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              ) : (
                <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>
                {firestoreBackupError
                  ? 'توقف/فشل تصدير نسخة Firestore الاحتياطية'
                  : firestoreBackupResult
                  ? firestoreBackupResult.manifest.isComplete &&
                    firestoreBackupResult.integrityCheck.passed
                    ? 'اكتمل تصدير نسخة Firestore الاحتياطية والتحقق من سلامتها'
                    : 'تنبيه: نسخة Firestore غير مكتملة (لا تُعتمد كنسخة كاملة)'
                  : limitedReadReport?.allPassed &&
                    limitedReadReport.authDiagnostic.isEligibleForAdminRules
                  ? 'نجحت اختبارات القراءة المحدودة الثلاثة — يمكنك بدء التصدير الكامل'
                  : 'فشل اختبار القراءة المحدود أو تحقق Claims المدير'}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {firestoreBackupResult && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      triggerJsonFileDownload(
                        firestoreBackupResult.backupJson,
                        firestoreBackupResult.backupFilename
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-white/10 border border-current/25 font-bold cursor-pointer"
                  >
                    تنزيل Backup JSON ({(firestoreBackupResult.manifest.backupBytes / 1024).toFixed(1)} KB)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerJsonFileDownload(
                        firestoreBackupResult.manifestJson,
                        firestoreBackupResult.manifestFilename
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-white/10 border border-current/25 font-bold cursor-pointer"
                  >
                    تنزيل Manifest (بدون PII)
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setFirestoreBackupResult(null);
                  setFirestoreBackupError(null);
                  setLimitedReadReport(null);
                }}
                className="px-2 py-1.5 rounded-lg opacity-75 hover:opacity-100 cursor-pointer font-bold"
              >
                إخفاء
              </button>
            </div>
          </div>

          {firestoreBackupError && <p className="font-semibold">{firestoreBackupError}</p>}

          {limitedReadReport && (
            <div className="bg-white/70 dark:bg-black/25 rounded-xl p-2.5 text-[11px] space-y-1.5 border border-current/15">
              <div className="font-black flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>تشخيص جلسة Firebase ID Token (بدون طباعة الرمز):</span>
                <span className="font-mono text-[10px]">
                  project={limitedReadReport.authDiagnostic.projectMatchesExpected ? '✓' : '✕'} |{' '}
                  db={limitedReadReport.authDiagnostic.databaseMatchesExpected ? '✓' : '✕'} |{' '}
                  email_verified={limitedReadReport.authDiagnostic.emailVerifiedTokenClaim ? '✓' : '✕'} |{' '}
                  admin_exact={limitedReadReport.authDiagnostic.emailMatchesAdminExact ? '✓' : '✕'} |{' '}
                  aud={limitedReadReport.authDiagnostic.tokenAudienceMatchesProject ? '✓' : '✕'} |{' '}
                  expired={limitedReadReport.authDiagnostic.tokenIsExpired ? 'نعم ✕' : 'لا ✓'} |{' '}
                  provider={limitedReadReport.authDiagnostic.signInProvider || 'unknown'}
                </span>
              </div>
              {limitedReadReport.authDiagnostic.issues.length > 0 && (
                <ul className="list-disc list-inside text-rose-700 dark:text-rose-300 space-y-0.5">
                  {limitedReadReport.authDiagnostic.issues.map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                </ul>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1">
                {limitedReadReport.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className={`rounded-lg p-2 border text-[10px] ${
                      chk.passed
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-300/60'
                        : 'bg-rose-100/90 dark:bg-rose-950/50 border-rose-400/60'
                    }`}
                  >
                    <div className="font-black">
                      {chk.passed ? '✓' : '✕'} {chk.label}
                    </div>
                    <div className="font-mono opacity-85 mt-0.5">
                      docs: {chk.count} | {chk.transport} | {chk.durationMs}ms
                    </div>
                    {!chk.passed && (
                      <div className="text-rose-700 dark:text-rose-200 font-mono mt-0.5 break-words">
                        [{chk.errorCode || 'error'}] {chk.error}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {firestoreBackupResult && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[11px] bg-white/60 dark:bg-black/20 rounded-xl p-2.5">
                <div>
                  <span className="font-bold">المجموعات المكتملة: </span>
                  <span>
                    {firestoreBackupResult.manifest.completedRequiredCount} /{' '}
                    {firestoreBackupResult.manifest.requiredCollectionsCount}
                  </span>
                </div>
                <div>
                  <span className="font-bold">إجمالي المستندات: </span>
                  <span>{firestoreBackupResult.manifest.totalDocuments}</span>
                </div>
                <div>
                  <span className="font-bold">طريقة الاتصال: </span>
                  <span className="font-mono text-[10px]">
                    {firestoreBackupResult.manifest.authMethod}
                  </span>
                </div>
                <div>
                  <span className="font-bold">فحص السلامة المعزول: </span>
                  <span>
                    {firestoreBackupResult.integrityCheck.passed ? 'ناجح ✓' : 'فشل ✕'} (بدون PII/Token:{' '}
                    {firestoreBackupResult.integrityCheck.manifestContainsNoPiiKeys &&
                    firestoreBackupResult.integrityCheck.noAuthTokensDetected
                      ? 'نعم'
                      : 'لا'}
                    )
                  </span>
                </div>
                <div className="sm:col-span-4 font-mono text-[10px] break-all opacity-90">
                  SHA-256: {firestoreBackupResult.manifest.backupSha256}
                </div>
              </div>

              {firestoreBackupResult.manifest.failedCollections.length > 0 && (
                <div className="bg-rose-100/80 dark:bg-rose-900/40 rounded-xl p-2.5 text-[11px] space-y-1">
                  <p className="font-black">المسارات التي تعذر تصديرها:</p>
                  <ul className="list-disc list-inside space-y-0.5">
                    {firestoreBackupResult.manifest.failedCollections.map((fc, fcIdx) => (
                      <li key={`${fc.name}-${fcIdx}`}>
                        <span className="font-mono font-bold">{fc.name}</span> ({fc.status}
                        {fc.errorCode ? ` / ${fc.errorCode}` : ''}): {fc.error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 text-[10px]">
                {firestoreBackupResult.manifest.collections.map((c, cIdx) => (
                  <span
                    key={`${c.name}-${cIdx}`}
                    className={`px-2 py-0.5 rounded-md font-mono font-bold border ${
                      c.status === 'complete'
                        ? 'bg-emerald-100/80 dark:bg-emerald-900/40 border-emerald-300/60'
                        : c.status === 'partial_owner_only'
                        ? 'bg-amber-100/80 dark:bg-amber-900/40 border-amber-300/60'
                        : 'bg-rose-100/80 dark:bg-rose-900/40 border-rose-300/60'
                    }`}
                    title={c.error || c.note || `${c.pagesFetched} page(s) via ${c.transport}`}
                  >
                    {c.name}: {c.count} ({c.pagesFetched}p · {c.transport})
                    {c.status === 'partial_owner_only'
                      ? ' [owner-get فقط]'
                      : c.status !== 'complete'
                      ? ' (!)'
                      : ''}
                  </span>
                ))}
              </div>
              <p className="text-[10px] opacity-80">
                ملاحظة مستقلة عن <span className="font-mono font-bold">admins</span>: قواعد الأمان تمنع{' '}
                <span className="font-mono">list</span> على المجموعة (<span className="font-mono">allow list: if false</span>)؛ قراءة مستند المدير الحالي عبر <span className="font-mono">get</span> لا تعني تصدير كامل المجموعة.
              </p>

              {/* B4-A Gated Firestore Legacy Invoice Cleanup (requires complete verified backup) */}
              {firestoreBackupResult.manifest.isComplete &&
                firestoreBackupResult.integrityCheck.passed && (
                  <div className="mt-2 pt-2.5 border-t border-current/15 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-[11px]">
                        تنظيف الفواتير القديمة من Firestore (B4-A — محمي بالنسخة المتحققة):
                      </span>
                      <button
                        type="button"
                        onClick={handleBuildInvoiceCleanupDryRun}
                        disabled={isRunningInvoiceCleanup}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-60"
                      >
                        فحص Dry-Run للفواتير القديمة (0 قراءة)
                      </button>
                    </div>

                    {invoiceCleanupPlan && (
                      <div className="bg-white/80 dark:bg-black/30 rounded-xl p-3 border border-amber-400/50 space-y-2 text-[11px]">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <span className="font-black block">مستندات /invoices</span>
                            <span className="font-mono">{invoiceCleanupPlan.standaloneInvoiceIds.length}</span>
                          </div>
                          <div>
                            <span className="font-black block">شحنات /shipments</span>
                            <span className="font-mono">{invoiceCleanupPlan.shipmentOps.length}</span>
                          </div>
                          <div>
                            <span className="font-black block">مرايا التتبع العام</span>
                            <span className="font-mono">
                              {invoiceCleanupPlan.publicTrackingOps.length +
                                invoiceCleanupPlan.publicPhoneTrackingOps.length}
                            </span>
                          </div>
                          <div>
                            <span className="font-black block">الحجم المسترد (تقديري)</span>
                            <span className="font-mono">
                              {(invoiceCleanupPlan.totalEstimatedBytes / 1024).toFixed(1)} KB
                            </span>
                          </div>
                        </div>

                        {invoiceCleanupPlan.totalAffectedDocs === 0 ? (
                          <p className="font-bold text-emerald-700 dark:text-emerald-300">
                            ✓ قاعدة Firestore خالية تماماً من الفواتير القديمة وحقولها.
                          </p>
                        ) : !confirmInvoiceCleanup ? (
                          <button
                            type="button"
                            onClick={() => setConfirmInvoiceCleanup(true)}
                            disabled={isRunningInvoiceCleanup}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-black text-[11px] cursor-pointer disabled:opacity-60"
                          >
                            طلب حذف {invoiceCleanupPlan.totalAffectedDocs} مستند/حقل فاتورة قديم نهائياً
                          </button>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-400 rounded-lg p-2">
                            <span className="font-black text-rose-800 dark:text-rose-200">
                              تأكيد نهائي: سيتم حذف الفواتير القديمة فقط والإبقاء على جميع الشحنات والبيانات المالية.
                            </span>
                            <button
                              type="button"
                              onClick={handleExecuteFirestoreInvoiceCleanup}
                              disabled={isRunningInvoiceCleanup}
                              className="px-3 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-black cursor-pointer disabled:opacity-60 flex items-center gap-1"
                            >
                              {isRunningInvoiceCleanup && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>
                                {isRunningInvoiceCleanup && invoiceCleanupProgress
                                  ? `جارٍ التنظيف (${invoiceCleanupProgress.completed}/${invoiceCleanupProgress.total})...`
                                  : 'نعم، نفّذ التنظيف الآن'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmInvoiceCleanup(false)}
                              disabled={isRunningInvoiceCleanup}
                              className="px-2.5 py-1 rounded-md bg-slate-200 dark:bg-white/10 font-bold cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        )}

                        {invoiceCleanupResult && (
                          <div className="rounded-lg p-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-400/50 space-y-1">
                            <p className="font-black">
                              نتيجة التنفيذ: حُذفت {invoiceCleanupResult.deletedInvoices} فاتورة | نُقّيت{' '}
                              {invoiceCleanupResult.cleanedShipments} شحنة | نُقّيت{' '}
                              {invoiceCleanupResult.cleanedPublicTracking +
                                invoiceCleanupResult.cleanedPublicPhoneTracking}{' '}
                              مرآة عامة | أخطاء: {invoiceCleanupResult.totalOperationsFailed} | المساحة المستردة: ~
                              {(invoiceCleanupResult.reclaimedEstimatedBytes / 1024).toFixed(1)} KB
                            </p>
                            {invoiceCleanupResult.errors.length > 0 && (
                              <ul className="list-disc list-inside text-rose-700 dark:text-rose-300 font-mono text-[10px]">
                                {invoiceCleanupResult.errors.map((e, idx) => (
                                  <li key={`${e.collection}-${e.docId}-${idx}`}>
                                    {e.collection}/{e.docId}: {e.message}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
            </>
          )}
        </div>
      )}

      {/* Safe Migration Report Summary Banner */}
      {migrationReport && (
        <div className="bg-slate-50 dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="text-[#1A3668] dark:text-slate-200">
            <span className="font-black">آخر ترحيل آمن: </span>
            <span>
              مقروءة ({migrationReport.totalRead}) • مضافة ({migrationReport.added}) • محدّثة ({migrationReport.updated}) • متطابقة ({migrationReport.matched}) • متعارضة ({migrationReport.conflicted}) • فاشلة ({migrationReport.failed})
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadMigrationBackup}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-white/10 border border-slate-300 dark:border-white/20 font-bold text-[#1A3668] dark:text-white cursor-pointer"
            >
              تنزيل النسخة الاحتياطية
            </button>
            {migrationReport.resumableRemaining > 0 && (
              <button
                type="button"
                onClick={() => handleSafeMigrationAction(true)}
                disabled={isMigrating}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-[#1A3668] font-black cursor-pointer disabled:opacity-60"
              >
                {isMigrating ? 'جارٍ الاستئناف...' : `استئناف (${migrationReport.resumableRemaining})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMigrationReport(null)}
              className="px-2 py-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 cursor-pointer"
            >
              إخفاء
            </button>
          </div>
        </div>
      )}

      {/* One-time Auto-Sync Activation Banner when Google cloud auth is not linked on this browser */}
      {!isCloudConnected && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-500/40 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-400 text-[#1A3668] flex items-center justify-center shrink-0 mt-0.5">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-200">
                فعّل الربط السحابي مرة واحدة فقط لترتفع كل شحنة جديدة تلقائياً دون الحاجة لأي زر
              </p>
              <p className="text-[11px] text-amber-800 dark:text-amber-300/90 mt-0.5">
                {pendingCloudCount > 0
                  ? `يوجد حالياً (${pendingCloudCount}) شحنة بانتظار الرفع التلقائي إلى قاعدة البيانات فور ربط حساب Google (${currentUser.email}).`
                  : `بعد ربط حساب Google (${currentUser.email}) ستبقى الجلسة محفوظة على هذا المتصفح وتُرفع الشحنات والتعديلات تلقائياً للجميع.`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={handleCloudSyncAction}
              disabled={isCloudSyncing || isMigrating}
              className="px-4 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white font-black text-xs shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-70"
            >
              {isCloudSyncing ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#C5A059]" />
              ) : (
                <Cloud className="w-4 h-4 text-[#C5A059]" />
              )}
              <span>{isCloudSyncing ? 'جاري الربط والرفع...' : 'ربط Google وتفعيل الرفع التلقائي'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSafeMigrationAction(false)}
              disabled={isMigrating || isCloudSyncing}
              className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-white/10 hover:bg-amber-100 text-[#1A3668] dark:text-amber-100 border border-amber-400/60 font-bold text-xs cursor-pointer disabled:opacity-70"
            >
              {isMigrating ? 'جارٍ الترحيل...' : 'ترحيل آمن + نسخة احتياطية'}
            </button>
          </div>
        </div>
      )}

      {/* KPI Cards (5 Metrics Luxury Palette: Navy #1A3668, Gold #C5A059, Off-White #F3F4F6) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        
        {/* 1. Total Shipments */}
        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs flex items-center gap-3 transition-colors">
          <div className="w-11 h-11 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[#1A3668]/70 dark:text-slate-300 block">إجمالي الشحنات</span>
            <span className="text-xl font-black text-[#1A3668] dark:text-white">
              {serverTotalShipmentsCount !== null && serverTotalShipmentsCount > totalCount
                ? serverTotalShipmentsCount
                : totalCount}
            </span>
            {serverTotalShipmentsCount !== null && serverTotalShipmentsCount > totalCount && (
              <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 block">
                جزئي: محمّل {totalCount} من {serverTotalShipmentsCount}
              </span>
            )}
          </div>
        </div>

        {/* 2. Current Active Shipments */}
        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs flex items-center gap-3 transition-colors">
          <div className="w-11 h-11 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[#1A3668]/70 dark:text-slate-300 block">الشحنات الحالية</span>
            <span className="text-xl font-black text-[#1A3668] dark:text-white">{currentCount}</span>
          </div>
        </div>

        {/* 3. Completed Shipments */}
        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs flex items-center gap-3 transition-colors">
          <div className="w-11 h-11 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
            <CheckCircle className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[#1A3668]/70 dark:text-slate-300 block">الشحنات المكتملة</span>
            <span className="text-xl font-black text-[#1A3668] dark:text-white">{completedCount}</span>
          </div>
        </div>

        {/* 4. Delayed Shipments */}
        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs flex items-center gap-3 transition-colors">
          <div className="w-11 h-11 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[#1A3668]/70 dark:text-slate-300 block">الشحنات المتأخرة</span>
            <span className="text-xl font-black text-[#1A3668] dark:text-white">{delayedCount}</span>
          </div>
        </div>

        {/* 5. In Delivery Step */}
        <div className="p-4 rounded-3xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 shadow-xs col-span-2 sm:col-span-1 flex items-center gap-3 transition-colors">
          <div className="w-11 h-11 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-semibold text-[#1A3668]/70 dark:text-slate-300 block">في التوصيل</span>
            <span className="text-xl font-black text-[#1A3668] dark:text-white">{outForDeliveryCount}</span>
          </div>
        </div>

      </div>

      {/* Tabs Navigation */}
      <div className="bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-2 shadow-xs border border-slate-300 dark:border-[#C5A059]/30 flex items-center gap-1 overflow-x-auto no-scrollbar transition-colors">
        {[
          { id: 'shipments', label: 'إدارة الشحنات', icon: Package, count: shipments.length },
          { id: 'reports', label: 'التقارير البيانية والإحصائيات', icon: BarChart3 },
          { id: 'customers', label: 'سجل العملاء', icon: Users, count: customersList.length || new Set(shipments.map((s) => s.phone)).size },
          { id: 'notifications', label: 'الإشعارات', icon: Bell, count: notifications.length },
          { id: 'stations', label: 'المحطات والمسار', icon: MapPin },
          { id: 'settings', label: 'الإعدادات العامة', icon: SettingsIcon },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 rounded-2xl font-bold text-xs sm:text-sm transition-all flex items-center gap-2 shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-[#1A3668] text-white shadow-xs'
                  : 'text-[#1A3668] dark:text-slate-200 hover:bg-white dark:hover:bg-[#0B132B]'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-[#C5A059]' : 'text-[#C5A059]'}`} />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full ${
                    isActive ? 'bg-[#C5A059] text-[#1A3668] font-black' : 'bg-white dark:bg-[#0B132B] text-[#1A3668] dark:text-[#F3F4F6] border border-slate-200 dark:border-[#C5A059]/30'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SHIPMENTS MANAGEMENT */}
      {activeTab === 'shipments' && (
        <div className="bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-300 dark:border-[#C5A059]/30 space-y-5 transition-colors">
          
          {/* Search & Filter Bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            
            {/* Search Input */}
            <div className="relative w-full sm:w-80">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم الشحنة، العميل، الهاتف..."
                className="w-full h-11 px-3.5 pr-10 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs sm:text-sm font-semibold text-[#1A3668] dark:text-[#F3F4F6] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
              />
              <Search className="w-4 h-4 text-[#C5A059] absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>

            {/* Filter Dropdowns */}
            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              
              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-11 px-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
              >
                <option value="all">جميع الحالات</option>
                <option value="consolidated">📦 الشحنات المجمعة (Multi-Customer)</option>
                <option value="current">الحالية (Current)</option>
                <option value="completed">المكتملة (Completed)</option>
                <option value="delayed">المتأخرة (Delayed)</option>
                <option value="paused">المتوقفة (Paused)</option>
              </select>

              {/* Control Mode Filter */}
              <select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value)}
                className="h-11 px-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
              >
                <option value="all">كل الأنماط</option>
                <option value="automatic">تلقائي (Auto)</option>
                <option value="manual">يدوي (Manual)</option>
                <option value="paused">موقوف (Paused)</option>
              </select>
            </div>

          </div>

          {/* Batch Actions Floating Bar */}
          {selectedShipmentIds.size > 0 && (
            <div className="p-3.5 rounded-2xl bg-[#1A3668] text-white flex flex-wrap items-center justify-between gap-3 shadow-lg border border-[#C5A059]/40 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#C5A059] text-[#1A3668] font-black flex items-center justify-center text-xs shadow-xs">
                  {selectedShipmentIds.size}
                </div>
                <div>
                  <span className="text-xs font-black block">
                    تم تحديد {selectedShipmentIds.size} شحنات
                  </span>
                  <span className="text-[10px] text-slate-300">
                    يمكنك تنفيذ إجراءات جماعية سريعة (حذف، تغيير حالة) بنقرة واحدة
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Batch Delete */}
                <button
                  type="button"
                  onClick={() => setIsBatchDeleteModalOpen(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف الشحنات المحددة ({selectedShipmentIds.size})</span>
                </button>

                {/* Quick Status Batch */}
                <div className="flex items-center gap-1 bg-white/10 p-1 rounded-xl">
                  <span className="text-[10px] text-[#C5A059] px-1 font-bold">تغيير الحالة:</span>
                  <button
                    type="button"
                    onClick={() => handleBatchStatusUpdate('completed')}
                    className="px-2 py-1 rounded-lg bg-emerald-600/80 hover:bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                  >
                    مكتملة
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchStatusUpdate('current')}
                    className="px-2 py-1 rounded-lg bg-blue-600/80 hover:bg-blue-600 text-white text-[10px] font-bold cursor-pointer"
                  >
                    قيد التتبع
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchStatusUpdate('delayed')}
                    className="px-2 py-1 rounded-lg bg-amber-600/80 hover:bg-amber-600 text-white text-[10px] font-bold cursor-pointer"
                  >
                    متأخرة
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchStatusUpdate('paused')}
                    className="px-2 py-1 rounded-lg bg-slate-600/80 hover:bg-slate-600 text-white text-[10px] font-bold cursor-pointer"
                  >
                    موقوفة
                  </button>
                </div>

                {/* Deselect All */}
                <button
                  type="button"
                  onClick={() => setSelectedShipmentIds(new Set())}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-bold cursor-pointer transition-colors"
                >
                  إلغاء التحديد
                </button>
              </div>
            </div>
          )}

          {/* Shipments Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-300 dark:border-[#C5A059]/30 bg-white dark:bg-[#0B132B]">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#F3F4F6] dark:bg-[#132240] text-[#1A3668] dark:text-[#E6C275] font-bold border-b border-slate-300 dark:border-slate-700">
                <tr>
                  <th className="p-3.5 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={
                        filteredShipments.length > 0 &&
                        filteredShipments.every((s) => selectedShipmentIds.has(s.id))
                      }
                      onChange={handleToggleSelectAll}
                      className="w-4 h-4 text-[#1A3668] rounded border-slate-300 focus:ring-[#C5A059] cursor-pointer"
                      title="تحديد الكل"
                    />
                  </th>
                  <th className="p-3.5">رقم الشحنة</th>
                  <th className="p-3.5">العميل & الهاتف</th>
                  <th className="p-3.5">المرحلة الحالية</th>
                  <th className="p-3.5">الحالة</th>
                  <th className="p-3.5">نمط التحكم</th>
                  <th className="p-3.5">الموعد المتوقع</th>
                  <th className="p-3.5 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredShipments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500 dark:text-slate-400 font-semibold">
                      لا توجد شحنات مطابقة لخيارات البحث
                    </td>
                  </tr>
                ) : (
                  filteredShipments.map((s, sIdx) => {
                    const statusInfo = getStatusDetails(s.status);
                    const isSelected = selectedShipmentIds.has(s.id);
                    return (
                      <tr key={`ship-${s.id}-${sIdx}`} className={`hover:bg-[#F3F4F6]/50 dark:hover:bg-[#132240]/60 transition-colors ${isSelected ? 'bg-[#C5A059]/10 dark:bg-[#C5A059]/15' : ''}`}>
                        
                        {/* Checkbox Selection */}
                        <td className="p-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectShipment(s.id)}
                            className="w-4 h-4 text-[#1A3668] rounded border-slate-300 focus:ring-[#C5A059] cursor-pointer"
                          />
                        </td>
                        
                        {/* Tracking # */}
                        <td className="p-3.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold font-mono text-[#1A3668] dark:text-[#E6C275]" dir="ltr">
                              {s.trackingNumber}
                            </span>
                            {renderCloudSyncBadge(s)}
                            {s.piecesCount && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-slate-200 flex items-center gap-0.5" title={`إجمالي عدد القطع: ${s.piecesCount}`}>
                                <Package className="w-2.5 h-2.5 text-[#C5A059]" />
                                <span>{s.piecesCount} قطع</span>
                              </span>
                            )}
                            {s.isExpedited && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-[#C5A059] text-[#1A3668] flex items-center gap-1 shadow-xs" title={s.expediteReason || 'مستعجل'}>
                                <Zap className="w-2.5 h-2.5 fill-current" />
                                <span>مستعجل</span>
                              </span>
                            )}
                            {s.silentNotifications && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-300/60 dark:border-rose-700/60 flex items-center gap-1" title="إشعارات العملاء مكتومة صامتاً لهذه الشحنة">
                                <BellOff className="w-2.5 h-2.5" />
                                <span>صامت</span>
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Customer */}
                        <td className="p-3.5">
                          <span className="font-bold text-[#1A3668] dark:text-white block">{s.customerName}</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono" dir="ltr">{s.phone}</span>
                          {s.additionalCustomers && s.additionalCustomers.length > 0 ? (
                            <div className="mt-1 flex items-center gap-1 flex-wrap">
                              <button
                                onClick={() => setConsolidatedModalShipment(s)}
                                className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#C5A059]/15 text-[#1A3668] dark:text-[#E6C275] hover:bg-[#C5A059]/30 transition-colors flex items-center gap-1 cursor-pointer border border-[#C5A059]/30"
                                title="عرض وإدارة عملاء وطلبات الشحنة المجمعة"
                              >
                                <Users className="w-3 h-3 text-[#C5A059]" />
                                <span>
                                  {1 + s.additionalCustomers.length} عملاء ({s.orders?.length || 1 + s.additionalCustomers.length} طلب)
                                </span>
                              </button>
                              {(() => {
                                const overrideCount =
                                  (s.primaryOrderOverride?.isExceptionalOverride ? 1 : 0) +
                                  s.additionalCustomers.filter(
                                    (ac) =>
                                      Boolean(ac.isExceptionalOverride) ||
                                      (ac.currentStageNumber || 1) !== s.currentStageNumber ||
                                      Boolean(ac.status && ac.status !== s.status)
                                  ).length;
                                const isSynced =
                                  s.consolidatedSyncStatus !== 'out_of_sync' &&
                                  s.consolidatedSyncStatus !== 'partial' &&
                                  overrideCount === 0;
                                return (
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black border ${
                                      isSynced
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                                        : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                                    }`}
                                  >
                                    {isSynced
                                      ? 'مُوحَّدة ✓'
                                      : overrideCount > 0
                                      ? `استثناء فردي (${overrideCount})`
                                      : 'غير متزامنة'}
                                  </span>
                                );
                              })()}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-slate-300">
                                شحنة فردية
                              </span>
                              <button
                                onClick={() => setConsolidatedModalShipment(s)}
                                className="text-[10px] text-[#C5A059] hover:underline flex items-center gap-0.5 cursor-pointer transition-colors"
                                title="تحويلها إلى مجمعة بإضافة عملاء آخرين"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>إضافة عملاء</span>
                              </button>
                            </div>
                          )}
                        </td>

                        {/* Stage & Current Station */}
                        <td className="p-3.5">
                          <div className="flex items-center gap-2">
                            {(() => {
                              const curConf = DEFAULT_STAGE_CONFIG.find((c) => c.stageNumber === s.currentStageNumber);
                              const StageIcon = getStageIconComponent(
                                s.stages?.find((st) => st.stageNumber === s.currentStageNumber)?.icon || curConf?.icon,
                                s.currentStageNumber
                              );
                              const stageEmoji = getStageEmoji(s.currentStageNumber, curConf?.icon);
                              return (
                                <div className="w-8 h-8 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0 relative border border-[#C5A059]/30">
                                  <StageIcon className="w-4 h-4" />
                                  <span className="absolute -bottom-1 -right-1 text-[8px] select-none">{stageEmoji}</span>
                                </div>
                              );
                            })()}
                            <div>
                              <span className="font-bold text-[#1A3668] dark:text-white block">
                                {s.currentStage}
                              </span>
                              <div className="flex items-center gap-1 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                <span className="bg-[#F3F4F6] dark:bg-[#132240] text-[#1A3668] dark:text-[#E6C275] px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">
                                  مرحلة {s.currentStageNumber}/8
                                </span>
                                <span className="text-[#C5A059] font-bold truncate max-w-[130px]" title={s.currentLocation}>
                                  📍 {s.currentLocation}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Status Badge with Quick Dropdown */}
                        <td className="p-3.5">
                          <select
                            value={s.status}
                            onChange={(e) => handleQuickStatusChange(s.id, e.target.value as ShipmentStatus)}
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#C5A059] ${statusInfo.badgeClass}`}
                            title="تغيير سريع لحالة الشحنة بنقرة واحدة"
                          >
                            <option value="current">قيد التتبع</option>
                            <option value="completed">مكتملة ومُسلّمة</option>
                            <option value="delayed">يوجد تأخير</option>
                            <option value="paused">متوقفة مؤقتاً</option>
                          </select>
                        </td>

                        {/* Mode */}
                        <td className="p-3.5">
                          <span className="text-[11px] font-semibold text-[#1A3668] dark:text-slate-200 bg-[#F3F4F6] dark:bg-[#132240] px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700">
                            {s.controlMode === 'automatic' ? 'تلقائي' : s.controlMode === 'manual' ? 'يدوي' : 'موقوف'}
                          </span>
                        </td>

                        {/* ETA */}
                        <td className="p-3.5 text-slate-600 dark:text-slate-300 font-medium">
                          {formatArabicDateShort(s.estimatedDelivery)}
                        </td>

                        {/* Actions */}
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1 flex-wrap max-w-[280px] mx-auto">
                            
                            {/* Update Stage Primary Button */}
                            <button
                              onClick={() => setStageModalShipment(s)}
                              className="px-2.5 py-1.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer shadow-xs border border-[#C5A059]"
                              title="تحديث المرحلة اللوجستية والتحكم بالحالة"
                            >
                              <RefreshCw className="w-3.5 h-3.5 text-[#C5A059]" />
                              <span>المرحلة</span>
                            </button>

                            {/* Quick Silent Revert to Previous Stage (No Notifications) */}
                            {(s.currentStageNumber > 1 || s.status === 'completed') && (
                              <button
                                onClick={() => handleRevertPreviousStage(s)}
                                className="p-1.5 rounded-xl bg-white dark:bg-[#132240] text-[#1A3668] dark:text-[#E6C275] border border-slate-200 dark:border-slate-700 hover:border-[#C5A059] hover:bg-[#C5A059]/10 transition-colors cursor-pointer"
                                title="إرجاع صامت للمرحلة السابقة (بدون إشعارات)"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Consolidated Customers Management */}
                            <button
                              onClick={() => setConsolidatedModalShipment(s)}
                              className="px-2 py-1.5 rounded-xl bg-white dark:bg-[#132240] text-[#1A3668] dark:text-white border border-[#C5A059] hover:bg-[#F3F4F6] dark:hover:bg-[#0B132B] transition-colors flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                              title="إدارة وإضافة عملاء الشحنة"
                            >
                              <Users className="w-3.5 h-3.5 text-[#C5A059]" />
                              <span>{1 + (s.additionalCustomers?.length || 0)} عملاء</span>
                            </button>

                            {/* Quick Delay Toggle Button */}
                            <button
                              onClick={() => handleToggleShipmentDelay(s)}
                              className={`p-1.5 rounded-xl transition-colors cursor-pointer border ${
                                s.status === 'delayed'
                                  ? 'bg-[#C5A059] text-[#1A3668] border-[#1A3668] shadow-xs'
                                  : 'bg-white dark:bg-[#132240] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-[#C5A059]'
                              }`}
                              title={s.status === 'delayed' ? 'إلغاء التأخير واستئناف الشحنة كطبيعية' : 'تسجيل تأخير لوجستي فوري'}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </button>

                            {/* Stealth Mute Notifications Toggle */}
                            <button
                              onClick={() => handleToggleShipmentSilentNotifications(s)}
                              className={`p-1.5 rounded-xl transition-colors cursor-pointer border ${
                                s.silentNotifications
                                  ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                                  : 'bg-white dark:bg-[#132240] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-[#C5A059]'
                              }`}
                              title={s.silentNotifications ? 'إشعارات الشحنة مكتومة صامتاً (بدون علم العميل) — اضغط للتفعيل' : 'كتم إشعارات هذه الشحنة صامتاً بدون علم العميل'}
                            >
                              {s.silentNotifications ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                            </button>

                            {/* View as Customer */}
                            <button
                              onClick={() => onViewShipmentAsCustomer(s.trackingNumber, s.phone)}
                              className="p-1.5 rounded-xl bg-white dark:bg-[#132240] text-[#1A3668] dark:text-white border border-slate-200 dark:border-slate-700 hover:text-[#C5A059] hover:border-[#C5A059] transition-colors cursor-pointer"
                              title="معاينة في صفحة التتبع كعميل"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {/* Edit Shipment */}
                            <button
                              onClick={() => setEditModalShipment(s)}
                              className="p-1.5 rounded-xl bg-white text-[#1A3668] border border-slate-200 hover:text-[#C5A059] hover:border-[#C5A059] transition-colors cursor-pointer"
                              title="تعديل بيانات الشحنة"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            {/* Delete Shipment */}
                            <button
                              onClick={() => setDeleteModalShipment(s)}
                              className="p-1.5 rounded-xl bg-white dark:bg-[#132240] text-red-500 border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/40 hover:border-red-400 transition-colors cursor-pointer"
                              title="حذف الشحنة من النظام"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>

                          </div>
                        </td>

                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

        </div>
      )}

      {/* TAB: REPORTS & ANALYTICS VISUALIZER (Recharts, Lazy-loaded) */}
      {activeTab === 'reports' && (
        <LazyViewErrorBoundary viewName="تقارير وتحليلات الشحن">
          <Suspense fallback={<LazyViewFallback label="جاري تحميل تقارير وتحليلات الشحن..." />}>
            <ShipmentAnalyticsReports shipments={shipments} />
          </Suspense>
        </LazyViewErrorBoundary>
      )}

      {/* TAB 2: CUSTOMERS RECORDS */}
      {activeTab === 'customers' && (
        <div className="bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-300 dark:border-[#C5A059]/30 space-y-5 transition-colors">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-300 dark:border-[#C5A059]/20">
            <div>
              <h2 className="text-lg font-black text-[#1A3668] dark:text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-[#C5A059]" />
                <span>سجل العملاء وملفات الفواتير والعمليات</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                اضغط على أي عميل لعرض سجل شحناته وفواتير التسليم والمبالغ المسددة والمتبقية
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-xs font-bold text-slate-500 dark:text-slate-300">
                {(() => {
                  const keys = new Set<string>();
                  customersList.forEach((c) => {
                    const k = cleanPhoneNumber(c.phone) || c.id;
                    if (k) keys.add(k);
                  });
                  shipments.forEach((s) => {
                    const k = cleanPhoneNumber(s.phone);
                    if (k) keys.add(k);
                    s.additionalCustomers?.forEach((ac) => {
                      const ack = cleanPhoneNumber(ac.phone);
                      if (ack) keys.add(ack);
                    });
                  });
                  return Math.max(customersList.length, keys.size);
                })()} عميل مسجل
              </div>
              <button
                type="button"
                onClick={() => setIsAddCustomerModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-[#1A3668] hover:bg-[#152c54] text-white text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer transition-all border border-[#C5A059]"
              >
                <Plus className="w-4 h-4 text-[#C5A059]" />
                <span>إضافة عميل جديد ⚡</span>
              </button>
            </div>
          </div>

          {/* Customer Search */}
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-[#C5A059] absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={customerSearchQuery}
              onChange={(e) => setCustomerSearchQuery(e.target.value)}
              placeholder="ابحث باسم العميل أو رقم هاتفه..."
              className="w-full h-11 pr-10 pl-4 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs sm:text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
            />
          </div>

          {/* Customers Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(() => {
              const allCustMap = new Map<string, Customer>();

              // 1. Explicitly saved/registered customers
              for (const c of customersList) {
                const key = cleanPhoneNumber(c.phone) || c.id;
                if (key) allCustMap.set(key, c);
              }

              // 2. Aggregate from all shipments (primary and consolidated)
              for (const s of shipments) {
                if (s.phone && s.customerName) {
                  const key = cleanPhoneNumber(s.phone);
                  if (key && !allCustMap.has(key)) {
                    allCustMap.set(key, {
                      id: s.customerId || `cust-${key.slice(-6)}`,
                      name: s.customerName,
                      phone: s.phone,
                      orderLocation: s.orderLocation || s.destination,
                      address: s.orderLocation || s.destination,
                      createdAt: s.createdAt,
                      lastShipment: s.trackingNumber,
                      totalShipments: 1,
                    });
                  }
                }
                if (s.additionalCustomers && Array.isArray(s.additionalCustomers)) {
                  for (const ac of s.additionalCustomers) {
                    if (ac.phone && ac.name) {
                      const key = cleanPhoneNumber(ac.phone);
                      if (key && !allCustMap.has(key)) {
                        allCustMap.set(key, {
                          id: ac.id || `cust-${key.slice(-6)}`,
                          name: ac.name,
                          phone: ac.phone,
                          orderLocation: ac.orderLocation || ac.deliveryAddress || s.orderLocation || s.destination,
                          address: ac.orderLocation || ac.deliveryAddress || s.orderLocation || s.destination,
                          createdAt: s.createdAt,
                          lastShipment: s.trackingNumber,
                          totalShipments: 1,
                        });
                      }
                    }
                  }
                }
              }

              return Array.from(allCustMap.values());
            })()
              .filter((c) => {
                if (!customerSearchQuery.trim()) return true;
                const q = customerSearchQuery.trim().toLowerCase();
                const cleanPhone = cleanPhoneNumber(q);
                return (
                  c.name.toLowerCase().includes(q) ||
                  (cleanPhone && cleanPhoneNumber(c.phone).includes(cleanPhone)) ||
                  c.phone.includes(q)
                );
              })
              .map((cust, custIdx) => {
                const custShipments = shipments.filter(
                  (s) =>
                    isPhoneMatching(s.phone, cust.phone) ||
                    s.clientName === cust.name ||
                    (s.additionalCustomers &&
                      s.additionalCustomers.some((ac) => isPhoneMatching(ac.phone, cust.phone)))
                );
                const lastShipment = custShipments[0];

                return (
                  <div
                    key={`cust-card-${cust.id || cust.phone}-${custIdx}`}
                    className="p-4 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 hover:border-[#C5A059] transition-all space-y-3 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold text-xs shrink-0">
                          <Users className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-sm font-black text-[#1A3668] dark:text-white">
                            {cust.name}
                          </h4>
                          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono" dir="ltr">
                            {cust.phone}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#1A3668]/10 text-[#1A3668] dark:text-[#C5A059] border border-[#1A3668]/20 dark:border-[#C5A059]/30">
                          {custShipments.length} شحنة
                        </span>
                      </div>
                    </div>

                    {(cust.orderLocation || cust.address) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        📍 موقع الطلب: {cust.orderLocation || cust.address}
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-200 dark:border-[#C5A059]/20 flex items-center justify-between gap-1.5 text-xs flex-wrap">
                      <button
                        onClick={() => setActiveCustomerRecord(cust)}
                        className="px-2.5 py-1.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer border border-[#C5A059]"
                        title="عرض الملف المالي وفواتير العميل"
                      >
                        <FileText className="w-3 h-3 text-[#C5A059]" />
                        <span>الملف والفواتير</span>
                      </button>

                      <div className="flex items-center gap-1">
                        {/* WhatsApp direct chat */}
                        <a
                          href={`https://wa.me/${cust.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`مرحباً ${cust.name}، معك إدارة نظام وخدمات التتبع Darp...`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-xl bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] transition-colors cursor-pointer"
                          title="مراسلة العميل مباشرة عبر واتساب"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </a>

                        {/* Track button if has shipment */}
                        {lastShipment && (
                          <button
                            onClick={() => onViewShipmentAsCustomer(lastShipment.trackingNumber, cust.phone)}
                            className="p-1.5 rounded-xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 text-[#1A3668] dark:text-white hover:border-[#C5A059] hover:text-[#C5A059] transition-colors cursor-pointer"
                            title="تتبع شحنة العميل"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {/* Delete customer */}
                        <button
                          onClick={() => setCustomerToDelete({ id: cust.id, name: cust.name })}
                          className="p-1.5 rounded-xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-700 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:border-red-400 transition-colors cursor-pointer"
                          title="حذف العميل من السجل"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* TAB 3: NOTIFICATIONS CENTER & STEALTH CONTROL */}
      {activeTab === 'notifications' && (
        <div className="space-y-6">
          {/* Master Stealth Notification Control Banner */}
          <div className={`rounded-3xl p-5 sm:p-6 border shadow-sm transition-colors ${
            settings?.notificationsEnabled === false
              ? 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-300 dark:border-rose-700/60'
              : 'bg-white dark:bg-[#132240] border-slate-300 dark:border-[#C5A059]/30'
          }`}>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border ${
                  settings?.notificationsEnabled === false
                    ? 'bg-rose-600 text-white border-rose-700'
                    : 'bg-[#1A3668] text-[#C5A059] border-[#C5A059]/40'
                }`}>
                  {settings?.notificationsEnabled === false ? (
                    <BellOff className="w-6 h-6" />
                  ) : (
                    <Bell className="w-6 h-6" />
                  )}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-black text-[#1A3668] dark:text-white">
                      التحكم الصامت بإشعارات العملاء (بدون علمهم)
                    </h2>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                      settings?.notificationsEnabled === false
                        ? 'bg-rose-600 text-white border-rose-700'
                        : 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700'
                    }`}>
                      {settings?.notificationsEnabled === false ? 'الوضع الصامت السري مفعّل 🤫' : 'الإشعارات العامة مفعّلة 🔔'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {settings?.notificationsEnabled === false
                      ? 'جميع الإشعارات مخفية ومكتومة تماماً عن جميع العملاء ولن يظهر لهم أي إشعار أو إشارة على كتمها. يمكنك إدارتها أو حذفها هنا بسرية تامة.'
                      : 'يمكنك إيقاف الإشعارات للجميع بنقرة واحدة أو كتم شحنات محددة صامتاً دون أن يلاحظ العميل أي تغيير أو إشعار مكتوم.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleGlobalNotifications(settings?.notificationsEnabled === false)}
                  className={`px-4 py-2.5 rounded-2xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer shadow-xs border ${
                    settings?.notificationsEnabled === false
                      ? 'bg-[#1A3668] hover:bg-[#132649] text-white border-[#C5A059]'
                      : 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700'
                  }`}
                >
                  {settings?.notificationsEnabled === false ? (
                    <>
                      <Bell className="w-4 h-4 text-[#C5A059]" />
                      <span>إعادة تفعيل الإشعارات للعملاء</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="w-4 h-4" />
                      <span>كتم جميع الإشعارات صامتاً (بدون علمهم)</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Per-Shipment Stealth Mute Quick Controls */}
            {shipments.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700/70">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-black text-[#1A3668] dark:text-[#E6C275]">
                    كتم الإشعارات لشحنة محددة فقط ({shipments.filter((s) => s.silentNotifications).length} شحنة مكتومة حالياً):
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                  {shipments.map((s, sIdx) => (
                    <button
                      key={`mute-ship-${s.id || 'ship'}-${sIdx}`}
                      type="button"
                      onClick={() => handleToggleShipmentSilentNotifications(s)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                        s.silentNotifications
                          ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                          : 'bg-[#F3F4F6] dark:bg-[#0B132B] text-[#1A3668] dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-[#C5A059]'
                      }`}
                      title={s.silentNotifications ? 'اضغط لإلغاء الكتم الصامت' : 'اضغط لكتم إشعارات هذه الشحنة سراً'}
                    >
                      {s.silentNotifications ? (
                        <BellOff className="w-3 h-3 shrink-0" />
                      ) : (
                        <Bell className="w-3 h-3 text-[#C5A059] shrink-0" />
                      )}
                      <span className="font-mono" dir="ltr">{s.trackingNumber}</span>
                      <span className="opacity-80">({s.customerName})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Notifications Log */}
            <div className="lg:col-span-2 bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-300 dark:border-[#C5A059]/30 space-y-4 transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-300 dark:border-[#C5A059]/20">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-black text-[#1A3668] dark:text-white">سجل الإشعارات</h2>
                  <span className="px-2 py-0.5 rounded-lg text-xs font-bold bg-white dark:bg-[#0B132B] text-[#1A3668] dark:text-[#C5A059] border border-slate-200 dark:border-[#C5A059]/30">
                    {notifications.length} إشعار
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {confirmNotifsAction === 'all' ? (
                    <div className="flex items-center gap-1.5 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 rounded-xl border border-red-300 dark:border-red-700">
                      <span className="text-[11px] font-bold text-red-700 dark:text-red-300">حذف الكل نهائياً؟</span>
                      <button
                        type="button"
                        disabled={isCleaningNotifs}
                        onClick={() => handleBulkDeleteNotifications('all')}
                        className="px-2 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        تأكيد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmNotifsAction(null)}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-[#0B132B] text-slate-600 dark:text-slate-300 text-[11px] font-bold border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isCleaningNotifs}
                        onClick={() => handleBulkDeleteNotifications('privacy')}
                        className="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-300 text-[11px] font-black flex items-center gap-1.5 border border-amber-300 dark:border-amber-700 cursor-pointer"
                        title="فحص وحذف أي إشعار يحتوي على أسماء عملاء أو استثناءات"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>
                          تنظيف الخصوصية ({notifications.filter((n) => isPrivacyLeakingAlert(n) || isForbiddenDelayNotification(n)).length})
                        </span>
                      </button>

                      {notifications.some((n) => n.deliveryStatus === 'failed' && n.shipmentId) && (
                        <button
                          type="button"
                          disabled={isCleaningNotifs}
                          onClick={async () => {
                            const failedShipIds = Array.from(
                              new Set(
                                notifications
                                  .filter((n) => n.deliveryStatus === 'failed' && n.shipmentId && n.shipmentId !== 'global')
                                  .map((n) => n.shipmentId)
                              )
                            );
                            if (failedShipIds.length === 0) return;
                            setIsCleaningNotifs(true);
                            try {
                              let sentTotal = 0;
                              for (const sid of failedShipIds) {
                                const res = await TrackingAPI.retryFailedNotifications(sid, currentUser?.name || 'مدير النظام');
                                sentTotal += res.sentCount || 0;
                              }
                              showToast(`تمت إعادة إرسال (${sentTotal}) إشعار فاشل بنجاح بدون تكرار`, 'success');
                              await loadAllData(false);
                            } catch {
                              showToast('حدث خطأ أثناء إعادة إرسال الإشعارات الفاشلة', 'error');
                            } finally {
                              setIsCleaningNotifs(false);
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>إعادة إرسال الفاشلة ({notifications.filter((n) => n.deliveryStatus === 'failed').length})</span>
                        </button>
                      )}

                      {notifications.length > 0 && (
                        <button
                          type="button"
                          disabled={isCleaningNotifs}
                          onClick={() => setConfirmNotifsAction('all')}
                          className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/60 text-red-600 dark:text-red-400 text-[11px] font-black flex items-center gap-1 border border-red-200 dark:border-red-800 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف جميع الإشعارات</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">لا توجد إشعارات حالياً</p>
                ) : (
                  notifications.map((n, nIdx) => {
                    const shipIsMuted = shipments.some((s) => s.id === n.shipmentId && s.silentNotifications);
                    return (
                      <div key={`notif-${n.id || nIdx}-${nIdx}`} className="p-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 flex items-start gap-3 shadow-xs">
                        <div className="w-9 h-9 rounded-xl bg-[#1A3668] flex items-center justify-center shrink-0">
                          {shipIsMuted || settings?.notificationsEnabled === false ? (
                            <BellOff className="w-4 h-4 text-rose-300" />
                          ) : (
                            <Bell className="w-4 h-4 text-[#C5A059]" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <h4 className="text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white truncate">{n.title}</h4>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">{formatArabicDate(n.createdAt)}</span>
                              <button
                                type="button"
                                disabled={deletingNotifId === n.id}
                                onClick={() => handleDeleteNotification(n.id)}
                                className="p-1 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                                title="حذف هذا الإشعار نهائياً"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mb-1.5">{n.message}</p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {n.trackingNumber && (
                              <span className="text-[10px] font-mono text-[#1A3668] dark:text-[#C5A059] bg-[#F3F4F6] dark:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 px-2 py-0.5 rounded-md" dir="ltr">
                                {n.trackingNumber}
                              </span>
                            )}
                            {n.orderNumber && (
                              <span className="text-[10px] font-mono font-bold text-[#1A3668] dark:text-[#E6C275] bg-[#C5A059]/15 border border-[#C5A059]/40 px-2 py-0.5 rounded-md" dir="ltr">
                                طلب #{n.orderNumber}
                              </span>
                            )}
                            {n.targetCustomerPhone && (
                              <span className="text-[10px] font-mono text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#132240] border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-md" dir="ltr">
                                {n.targetCustomerPhone}
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-black px-2 py-0.5 rounded-md border ${
                                n.deliveryStatus === 'failed'
                                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700'
                                  : n.deliveryStatus === 'pending'
                                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                                  : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                              }`}
                            >
                              {n.deliveryStatus === 'failed'
                                ? 'فشل الإرسال ✕'
                                : n.deliveryStatus === 'pending'
                                ? 'قيد الإرسال'
                                : 'تم الإرسال ✓'}
                            </span>
                            {n.deliveryStatus === 'failed' && n.shipmentId && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const res = await TrackingAPI.retryFailedNotifications(n.shipmentId, currentUser?.name || 'مدير النظام');
                                    showToast(`تمت إعادة الإرسال (${res.sentCount} نجاح / ${res.failedCount} فشل)`, res.failedCount > 0 ? 'error' : 'success');
                                    await loadAllData(false);
                                  } catch {
                                    showToast('تعذر إعادة الإرسال', 'error');
                                  }
                                }}
                                className="text-[10px] font-black px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white cursor-pointer flex items-center gap-1"
                              >
                                <RefreshCw className="w-2.5 h-2.5" />
                                <span>إعادة المحاولة</span>
                              </button>
                            )}
                            {(shipIsMuted || settings?.notificationsEnabled === false) && (
                              <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-2 py-0.5 rounded-md">
                                مخفي عن العميل
                              </span>
                            )}
                          </div>
                          {n.deliveryStatus === 'failed' && n.errorMessage && (
                            <p className="text-[10px] text-rose-700 dark:text-rose-300 mt-1 font-semibold">
                              سبب الفشل: {n.errorMessage}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Broadcast Notification Form */}
            <div className="bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-300 dark:border-[#C5A059]/30 space-y-4 transition-colors">
              <div className="flex items-center gap-2 pb-3 border-b border-slate-300 dark:border-[#C5A059]/20">
                <Send className="w-5 h-5 text-[#C5A059]" />
                <h3 className="text-base font-black text-[#1A3668] dark:text-white">إرسال إشعار فوري</h3>
              </div>

              {(settings?.notificationsEnabled === false ||
                (broadcastTarget !== 'all' && shipments.some((s) => s.id === broadcastTarget && s.silentNotifications))) && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <BellOff className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {settings?.notificationsEnabled === false
                      ? 'الوضع الصامت السري العام مفعّل — قم بإعادة تفعيل الإشعارات من الأعلى إذا أردت الإرسال للعملاء.'
                      : 'هذه الشحنة مكتومة صامتاً حالياً — ألغِ كتمها أولاً إذا أردت إرسال إشعار لها.'}
                  </span>
                </div>
              )}

              <form onSubmit={handleSendNotification} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1 text-right">
                    المستهدف
                  </label>
                  <select
                    value={broadcastTarget}
                    onChange={(e) => setBroadcastTarget(e.target.value)}
                    className="w-full h-10 px-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-semibold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
                  >
                    <option value="all">جميع الشحنات (تعميم عام)</option>
                    {shipments.map((s, sIdx) => (
                      <option key={`opt-ship-${s.id}-${sIdx}`} value={s.id}>
                        {s.trackingNumber} - {s.customerName}{s.silentNotifications ? ' (صامت)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1 text-right">
                    نوع الإشعار
                  </label>
                  <select
                    value={broadcastType}
                    onChange={(e) => setBroadcastType(e.target.value as any)}
                    className="w-full h-10 px-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-semibold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059] cursor-pointer"
                  >
                    <option value="admin_note">ملاحظة إدارية (Admin Note)</option>
                    <option value="stage_change">تحديث مرحلة (Stage Update)</option>
                    <option value="delivery">تنبيه توصيل (Delivery)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1 text-right">
                    عنوان الإشعار
                  </label>
                  <input
                    type="text"
                    value={broadcastTitle}
                    onChange={(e) => setBroadcastTitle(e.target.value)}
                    placeholder="مثال: تنبيه هام حول الشحنة"
                    className="w-full h-10 px-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-semibold text-[#1A3668] dark:text-[#F3F4F6] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1 text-right">
                    نص الرسالة
                  </label>
                  <textarea
                    value={broadcastMessage}
                    onChange={(e) => setBroadcastMessage(e.target.value)}
                    placeholder="اكتب تفاصيل التحديث هنا..."
                    rows={3}
                    className="w-full p-3 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-xs font-medium text-[#1A3668] dark:text-[#F3F4F6] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSendingNotif}
                  className="w-full h-11 rounded-2xl bg-[#1A3668] hover:bg-[#132649] text-white font-bold text-xs shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer border border-[#C5A059]"
                >
                  <Send className="w-4 h-4 text-[#C5A059]" />
                  <span>إرسال الإشعار للعميل</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: STATIONS INSPECTOR */}
      {activeTab === 'stations' && (
        <div className="bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-300 dark:border-[#C5A059]/30 space-y-4 transition-colors">
          <div className="flex items-center justify-between pb-3 border-b border-slate-300 dark:border-[#C5A059]/20">
            <div>
              <h2 className="text-lg font-black text-[#1A3668] dark:text-white">المسار المعتمد والمحطات اللوجستية</h2>
              <p className="text-xs text-slate-500 dark:text-slate-300">قائمة الـ 8 مراحل القياسية لرحلة الشحن مع الرموز والمدد المعتمدة</p>
            </div>
            <span className="text-xs font-bold px-3 py-1 bg-[#C5A059]/20 text-[#1A3668] dark:text-[#C5A059] border border-[#C5A059]/40 rounded-xl">
              Shenzhen → Riyadh → Sana'a
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {DEFAULT_STAGE_CONFIG.map((conf) => {
              const StageIcon = getStageIconComponent(conf.icon, conf.stageNumber);
              const emoji = getStageEmoji(conf.stageNumber, conf.icon);
              const duration = settings?.defaultStageDurations?.[conf.stageNumber] ?? conf.durationDays;

              return (
                <div key={conf.stageNumber} className="p-4 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 space-y-2.5 shadow-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-9 h-9 rounded-2xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold text-xs relative shadow-xs border border-[#C5A059]/30">
                        <StageIcon className="w-4 h-4" />
                        <span className="absolute -bottom-1 -right-1 text-[10px]">{emoji}</span>
                      </div>
                      <span className="text-xs font-bold text-slate-400">#{conf.stageNumber}</span>
                    </div>
                    <span className="text-[11px] font-bold text-[#1A3668] dark:text-[#C5A059] bg-[#C5A059]/20 border border-[#C5A059]/30 px-2 py-0.5 rounded-md">
                      {duration} أيام
                    </span>
                  </div>
                  <h4 className="text-sm font-black text-[#1A3668] dark:text-white">{conf.stageName}</h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-medium leading-relaxed">{conf.description}</p>
                  <div className="pt-2 border-t border-slate-200 dark:border-[#C5A059]/20 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#C5A059]" />
                    <span>{conf.location}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: GENERAL SETTINGS */}
      {activeTab === 'settings' && settingsForm && (
        <div className="bg-[#F3F4F6] dark:bg-[#132240] rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-300 dark:border-[#C5A059]/30 max-w-3xl mx-auto space-y-6 transition-colors">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-300 dark:border-[#C5A059]/20">
            <div className="w-10 h-10 rounded-2xl bg-[#1A3668] border border-[#C5A059] flex items-center justify-center text-[#C5A059]">
              <SettingsIcon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-[#1A3668] dark:text-white">إعدادات النظام والمتجر</h2>
              <p className="text-xs text-slate-500 dark:text-slate-300">إدارة معلومات المتجر، قنوات التواصل، والمدد اللوجستية</p>
            </div>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              
              {/* Store Name */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  اسم المتجر
                </label>
                <input
                  type="text"
                  value={settingsForm.storeName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, storeName: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
              </div>

              {/* Logo URL */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  رابط شعار المتجر (Logo URL)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={settingsForm.logoUrl || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, logoUrl: e.target.value })}
                    dir="ltr"
                    placeholder="https://... أو اتركه فارغاً"
                    className="flex-1 h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                  <div className="w-11 h-11 rounded-2xl border border-slate-300 dark:border-[#C5A059]/30 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                    <img
                      src={
                        settingsForm.logoUrl &&
                        !/^(javascript:|vbscript:|data:text\/|data:image\/svg)/i.test(
                          settingsForm.logoUrl.trim()
                        )
                          ? settingsForm.logoUrl
                          : '/logo.png'
                      }
                      alt="Logo preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        if ((e.currentTarget as HTMLImageElement).src !== window.location.origin + '/logo.png') {
                          (e.currentTarget as HTMLImageElement).src = '/logo.png';
                        }
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* WhatsApp Number */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  رقم WhatsApp لخدمة العملاء
                </label>
                <input
                  type="text"
                  value={settingsForm.whatsappNumber}
                  onChange={(e) => setSettingsForm({ ...settingsForm, whatsappNumber: e.target.value })}
                  dir="ltr"
                  className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
              </div>

              {/* Shipping Manager Phone */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  رقم مسؤول الشحن
                </label>
                <input
                  type="text"
                  value={settingsForm.shippingManagerPhone || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, shippingManagerPhone: e.target.value })}
                  dir="ltr"
                  className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
              </div>

              {/* Instagram Username */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  اسم مستخدم Instagram (Username)
                </label>
                <input
                  type="text"
                  value={settingsForm.instagramUsername || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, instagramUsername: e.target.value })}
                  dir="ltr"
                  placeholder="top_store_ye"
                  className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
              </div>

              {/* Phone */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  رقم الهاتف المباشر
                </label>
                <input
                  type="text"
                  value={settingsForm.phoneNumber}
                  onChange={(e) => setSettingsForm({ ...settingsForm, phoneNumber: e.target.value })}
                  dir="ltr"
                  className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
              </div>

              {/* Instagram */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  حساب Instagram
                </label>
                <input
                  type="text"
                  value={settingsForm.instagramHandle}
                  onChange={(e) => setSettingsForm({ ...settingsForm, instagramHandle: e.target.value })}
                  dir="ltr"
                  className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
              </div>

              {/* Default Control Mode */}
              <div>
                <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                  النمط الافتراضي لتقدم المراحل
                </label>
                <select
                  value={settingsForm.defaultControlMode}
                  onChange={(e) => setSettingsForm({ ...settingsForm, defaultControlMode: e.target.value as any })}
                  className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                >
                  <option value="automatic">تلقائي (Automatic)</option>
                  <option value="manual">يدوي (Manual)</option>
                  <option value="paused">موقوف مؤقتاً (Paused)</option>
                </select>
              </div>

              {/* Auto Transition Checkbox & Test Button */}
              <div className="sm:col-span-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="auto-transition-checkbox"
                    checked={settingsForm.enableAutoTransition}
                    onChange={(e) => setSettingsForm({ ...settingsForm, enableAutoTransition: e.target.checked })}
                    className="w-5 h-5 rounded-lg text-[#1A3668] focus:ring-[#C5A059] cursor-pointer"
                  />
                  <div>
                    <label htmlFor="auto-transition-checkbox" className="text-xs font-black text-[#1A3668] dark:text-white cursor-pointer block">
                      تفعيل النقل التلقائي الذكي للمراحل حسب عدد الأيام وتاريخ البداية (startedAt)
                    </label>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      عند تفعيله، يتم انتقال الشحنات تلقائياً بمجرد انقضاء مدة كل مرحلة
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRunAutoTransitionCheck}
                  disabled={isRunningAutoCheck}
                  className="px-3.5 py-1.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors shrink-0 cursor-pointer border border-[#C5A059]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#C5A059] ${isRunningAutoCheck ? 'animate-spin' : ''}`} />
                  <span>فحص الآن</span>
                </button>
              </div>

              {/* Security Option: Require Phone Verification for Tracking */}
              <div className="sm:col-span-2 flex items-start sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="require-phone-verification-checkbox"
                    checked={settingsForm.requirePhoneVerification ?? true}
                    onChange={(e) => setSettingsForm({ ...settingsForm, requirePhoneVerification: e.target.checked })}
                    className="w-5 h-5 rounded-lg text-[#1A3668] focus:ring-[#C5A059] cursor-pointer"
                  />
                  <div>
                    <label htmlFor="require-phone-verification-checkbox" className="text-xs font-black text-[#1A3668] dark:text-white cursor-pointer block flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[#C5A059]" />
                      <span>إلزام إدخال رقم الهاتف مع رقم الشحنة للتحقق (موصى به وإلزامي للأمان)</span>
                    </label>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {(settingsForm.requirePhoneVerification ?? true)
                        ? 'مفعل (إلزامي): يشترط إدخال رقم الشحنة ورقم الهاتف المسجل معاً لعرض تفاصيل الطرد المخصص للعميل.'
                        : 'غير مفعل: يسمح بالبحث برقم الشحنة مباشرة.'}
                    </span>
                  </div>
                </div>
                <span className={`text-[11px] font-black px-2.5 py-1 rounded-xl shrink-0 ${
                  (settingsForm.requirePhoneVerification ?? true)
                    ? 'bg-[#C5A059]/20 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-300'
                }`}>
                  {(settingsForm.requirePhoneVerification ?? true) ? 'مفعل إلزامي 🔒' : 'غير مفعل 🔓'}
                </span>
              </div>

              {/* Stealth Mode: Global Customer Notifications Control */}
              <div className="sm:col-span-2 flex items-start sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="global-notifications-enabled-checkbox"
                    checked={settingsForm.notificationsEnabled !== false}
                    onChange={(e) => setSettingsForm({ ...settingsForm, notificationsEnabled: e.target.checked })}
                    className="w-5 h-5 rounded-lg text-[#1A3668] focus:ring-[#C5A059] cursor-pointer"
                  />
                  <div>
                    <label htmlFor="global-notifications-enabled-checkbox" className="text-xs font-black text-[#1A3668] dark:text-white cursor-pointer flex items-center gap-1.5">
                      {settingsForm.notificationsEnabled === false ? (
                        <BellOff className="w-4 h-4 text-rose-500" />
                      ) : (
                        <Bell className="w-4 h-4 text-[#C5A059]" />
                      )}
                      <span>تفعيل إشعارات العملاء (أو إيقافها صامتاً بدون علمهم)</span>
                    </label>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {settingsForm.notificationsEnabled === false
                        ? 'مكتوم سراً: لن يرى العملاء أي إشعارات في التطبيق ولن تُرسل لهم تنبيهات جديدة دون أن يعلموا.'
                        : 'مفعل: تصل تحديثات المراحل والإشعارات العامة للعملاء بشكل طبيعي (باستثناء الشحنات المكتومة).'}
                    </span>
                  </div>
                </div>
                <span className={`text-[11px] font-black px-2.5 py-1 rounded-xl shrink-0 ${
                  settingsForm.notificationsEnabled === false
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-300'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-300'
                }`}>
                  {settingsForm.notificationsEnabled === false ? 'مكتوم سراً 🤫' : 'مفعل 🔔'}
                </span>
              </div>

              {autoCheckResult && (
                <div className="sm:col-span-2 p-3.5 rounded-2xl bg-[#C5A059]/15 border border-[#C5A059]/40 text-[#1A3668] dark:text-[#C5A059] text-xs font-bold flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-[#C5A059] shrink-0" />
                  <span>{autoCheckResult.message}</span>
                </div>
              )}

              {/* Stage Durations Customization */}
              <div className="sm:col-span-2 p-4 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-black text-[#1A3668] dark:text-white flex items-center gap-1.5">
                      <span>⏱️ تخصيص مدد المراحل اللوجستية الـ 8 (بالأيام)</span>
                      <span className="text-[11px] font-bold text-[#1A3668] dark:text-[#C5A059] bg-[#C5A059]/20 border border-[#C5A059]/30 px-2 py-0.5 rounded-md">
                        مجموع الرحلة:{' '}
                        {Object.values(settingsForm.defaultStageDurations || {}).reduce((a: number, b: any) => a + Number(b || 0), 0)}{' '}
                        يوماً
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      يحدد عدد الأيام اللازمة لانتقال الشحنة تلقائياً من كل محطة إلى المحطة التالية
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 pt-2">
                  {DEFAULT_STAGE_CONFIG.map((conf) => {
                    const StageIcon = getStageIconComponent(conf.icon, conf.stageNumber);
                    const emoji = getStageEmoji(conf.stageNumber, conf.icon);
                    const currentDays = settingsForm.defaultStageDurations?.[conf.stageNumber] ?? conf.durationDays;

                    return (
                      <div
                        key={conf.stageNumber}
                        className="p-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#132240] border border-slate-300 dark:border-[#C5A059]/30 flex items-center justify-between gap-2 shadow-2xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0 text-xs relative border border-[#C5A059]/30">
                            <StageIcon className="w-3.5 h-3.5" />
                            <span className="absolute -bottom-1 -right-1 text-[8px]">{emoji}</span>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-[#1A3668] truncate">
                              #{conf.stageNumber} {conf.stageName}
                            </div>
                            <div className="text-[9px] text-slate-500 truncate">{conf.location}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            min="1"
                            max="60"
                            value={currentDays}
                            onChange={(e) => {
                              const val = Math.max(1, parseInt(e.target.value) || 1);
                              setSettingsForm({
                                ...settingsForm,
                                defaultStageDurations: {
                                  ...(settingsForm.defaultStageDurations || {}),
                                  [conf.stageNumber]: val,
                                },
                              });
                            }}
                            className="w-12 h-8 text-center rounded-lg bg-white border border-slate-300 text-xs font-bold text-[#1A3668] focus:outline-none focus:ring-1 focus:ring-[#C5A059]"
                          />
                          <span className="text-[10px] text-slate-500">يوم</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

            </div>

            {/* Submit */}
            <div className="pt-4 border-t border-slate-300 flex items-center justify-end">
              <button
                type="submit"
                disabled={isSavingSettings}
                className="px-6 py-2.5 rounded-2xl bg-[#1A3668] hover:bg-[#132649] text-white font-bold text-xs shadow-md flex items-center gap-2 transition-colors cursor-pointer border border-[#C5A059]"
              >
                <CheckCheck className="w-4 h-4 text-[#C5A059]" />
                <span>{isSavingSettings ? 'جاري الحفظ...' : 'حفظ إعدادات المتجر'}</span>
              </button>
            </div>
          </form>

          {/* Admin Security & Password Section */}
          <div className="pt-6 border-t border-slate-300 dark:border-[#C5A059]/20">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-300 dark:border-[#C5A059]/20 mb-4">
              <div className="w-10 h-10 rounded-2xl bg-[#1A3668] border border-[#C5A059] flex items-center justify-center text-[#C5A059]">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#1A3668] dark:text-white">أمان لوحة التحكم وكلمة المرور</h3>
                <p className="text-xs text-slate-500 dark:text-slate-300">تغيير كلمة مرور الدخول وتحديث البريد الإلكتروني للإدارة</p>
              </div>
            </div>

            {passwordStatusMsg && (
              <div
                className={`p-3.5 rounded-2xl mb-4 text-xs font-bold flex items-center gap-2 ${
                  passwordStatusMsg.isError
                    ? 'bg-white dark:bg-[#0B132B] border border-red-300 dark:border-red-500/40 text-red-700 dark:text-red-400'
                    : 'bg-[#C5A059]/15 border border-[#C5A059]/40 text-[#1A3668] dark:text-[#C5A059]'
                }`}
              >
                {passwordStatusMsg.isError ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-red-500" />
                ) : (
                  <CheckCheck className="w-4 h-4 shrink-0 text-[#C5A059]" />
                )}
                <span>{passwordStatusMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleUpdatePassword} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Admin Email */}
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                    البريد الإلكتروني للمسؤول
                  </label>
                  <input
                    type="email"
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    dir="ltr"
                    className="w-full h-11 px-3.5 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                  />
                </div>

                {/* Current Password */}
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                    كلمة المرور الحالية
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentPass ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      dir="ltr"
                      className="w-full h-11 px-3.5 pl-10 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPass(!showCurrentPass)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showCurrentPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* New Password */}
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                    كلمة المرور الجديدة
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPass ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      dir="ltr"
                      className="w-full h-11 px-3.5 pl-10 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPass(!showNewPass)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Confirm New Password */}
                <div>
                  <label className="block text-xs font-bold text-[#1A3668] dark:text-white mb-1.5 text-right">
                    تأكيد كلمة المرور الجديدة
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPass ? 'text' : 'password'}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      dir="ltr"
                      className="w-full h-11 px-3.5 pl-10 rounded-2xl bg-white dark:bg-[#0B132B] border border-slate-300 dark:border-[#C5A059]/30 text-sm font-bold text-[#1A3668] dark:text-[#F3F4F6] focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                    />
                    <Lock className="w-4 h-4 text-[#C5A059] absolute left-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end pt-2">
                <button
                  type="submit"
                  disabled={isUpdatingPassword}
                  className="px-5 py-2.5 rounded-2xl bg-[#1A3668] hover:bg-[#132649] text-white font-black text-xs shadow-sm flex items-center gap-2 transition-colors cursor-pointer border border-[#C5A059] disabled:opacity-70"
                >
                  <KeyRound className="w-4 h-4 text-[#C5A059]" />
                  <span>{isUpdatingPassword ? 'جاري التحديث...' : 'تحديث كلمة المرور'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Stage Modal with Confirmation */}
      {!!stageModalShipment && (
        <Suspense fallback={null}>
          <UpdateStageModal
            isOpen={!!stageModalShipment}
            onClose={() => setStageModalShipment(null)}
            shipment={stageModalShipment}
            onConfirmUpdate={handleStageUpdate}
            onRevertPreviousStage={handleRevertPreviousStage}
          />
        </Suspense>
      )}

      {/* Add Shipment Modal */}
      {isAddModalOpen && (
        <Suspense fallback={null}>
          <AddShipmentModal
            isOpen={isAddModalOpen}
            onClose={() => setIsAddModalOpen(false)}
            onAddShipment={handleAddShipment}
            savedCustomers={customersList}
          />
        </Suspense>
      )}

      {/* Add Order Modal */}
      {isAddOrderModalOpen && (
        <Suspense fallback={null}>
          <AddOrderModal
            isOpen={isAddOrderModalOpen}
            onClose={() => setIsAddOrderModalOpen(false)}
            onAddOrder={handleAddShipment}
            savedCustomers={customersList}
            onOpenAddCustomer={() => {
              setIsAddOrderModalOpen(false);
              setIsAddCustomerModalOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Edit Shipment Modal */}
      {!!editModalShipment && (
        <Suspense fallback={null}>
          <EditShipmentModal
            isOpen={!!editModalShipment}
            onClose={() => setEditModalShipment(null)}
            shipment={editModalShipment}
            onUpdateShipment={handleEditShipment}
          />
        </Suspense>
      )}

      {/* Consolidated Customers Management Modal */}
      {!!consolidatedModalShipment && (
        <Suspense fallback={null}>
          <ConsolidatedCustomersModal
            shipment={consolidatedModalShipment}
            onClose={() => setConsolidatedModalShipment(null)}
            savedCustomers={customersList}
            currentUser={currentUser}
            onShipmentUpdated={(updated) => {
              LocalStore.saveShipment(updated);
              setShipments((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
              setConsolidatedModalShipment(updated);
              // ⚡ Sync full customer details into customersList optimistically for 0ms latency
              setCustomersList((prev) => {
                const prevMap = new Map(prev.map((c) => [c.phone, c]));
                if (updated.phone && updated.customerName) {
                  const existingPrimary = prevMap.get(updated.phone);
                  prevMap.set(updated.phone, {
                    ...(existingPrimary || {}),
                    id: updated.customerId || existingPrimary?.id || `cust-${updated.phone.replace(/\D/g, '').slice(-6)}`,
                    name: updated.customerName,
                    phone: updated.phone,
                    address: updated.orderLocation || updated.destination || existingPrimary?.address || '',
                    orderLocation: updated.orderLocation || existingPrimary?.orderLocation,
                    shipmentSource: updated.shipmentSource || updated.orderWebsite || existingPrimary?.shipmentSource,
                    notes: updated.notes ?? existingPrimary?.notes,
                    createdAt: existingPrimary?.createdAt || updated.createdAt || new Date().toISOString(),
                    lastShipment: updated.trackingNumber,
                    totalShipments: existingPrimary?.totalShipments || 1,
                    totalAmount: updated.totalAmount ?? existingPrimary?.totalAmount ?? 0,
                    totalPaid: updated.paidAmount ?? existingPrimary?.totalPaid ?? 0,
                    totalRemaining: updated.remainingAmount ?? existingPrimary?.totalRemaining ?? 0,
                  });
                }
                for (const ac of updated.additionalCustomers || []) {
                  if (ac.phone) {
                    const existingSub = prevMap.get(ac.phone);
                    prevMap.set(ac.phone, {
                      ...(existingSub || {}),
                      id: ac.id,
                      name: ac.name,
                      phone: ac.phone,
                      address: ac.orderLocation || ac.deliveryAddress || updated.destination || existingSub?.address || '',
                      orderLocation: ac.orderLocation || ac.deliveryAddress || existingSub?.orderLocation,
                      shipmentSource: ac.shipmentSource || ac.orderWebsite || existingSub?.shipmentSource,
                      notes: ac.notes ?? existingSub?.notes,
                      createdAt: existingSub?.createdAt || new Date().toISOString(),
                      lastShipment: updated.trackingNumber,
                      totalShipments: existingSub?.totalShipments || 1,
                      totalAmount: ac.totalAmount ?? existingSub?.totalAmount ?? 0,
                      totalPaid: ac.paidAmount ?? existingSub?.totalPaid ?? 0,
                      totalRemaining: ac.remainingAmount ?? existingSub?.totalRemaining ?? 0,
                    });
                  }
                }
                return Array.from(prevMap.values());
              });
            }}
            onViewAsCustomer={onViewShipmentAsCustomer}
          />
        </Suspense>
      )}

      {/* Add New Customer Directly to Database Modal */}
      {isAddCustomerModalOpen && (
        <Suspense fallback={null}>
          <AddCustomerModal
            isOpen={isAddCustomerModalOpen}
            onClose={() => setIsAddCustomerModalOpen(false)}
            activeShipments={shipments}
            onCustomerAdded={async (newCust, targetShipmentId) => {
              setCustomersList((prev) => {
                const cleanTarget = cleanPhoneNumber(newCust.phone);
                const existsIdx = prev.findIndex(
                  (c) => c.id === newCust.id || (cleanTarget && cleanPhoneNumber(c.phone) === cleanTarget)
                );
                if (existsIdx >= 0) {
                  const updated = [...prev];
                  updated[existsIdx] = { ...updated[existsIdx], ...newCust };
                  return updated;
                }
                return [newCust, ...prev];
              });
              if (targetShipmentId) {
                const targetShip =
                  shipments.find((s) => s.id === targetShipmentId) ||
                  LocalStore.getShipments().find((s) => s.id === targetShipmentId);
                if (!targetShip) {
                  showToast('تعذر العثور على الشحنة المستهدفة لإدخال العميل', 'error');
                  return;
                }

                const nowIso = new Date().toISOString();
                const existingList = targetShip.additionalCustomers || [];
                const custLoc = newCust.orderLocation || newCust.address || targetShip.destination;
                const newAddition: ShipmentCustomer = {
                  id: `cust-sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  name: newCust.name,
                  phone: newCust.phone,
                  orderLocation: newCust.orderLocation || newCust.address || undefined,
                  deliveryAddress: newCust.orderLocation || newCust.address || undefined,
                  shipmentSource: newCust.shipmentSource || 'SHEIN',
                  orderWebsite: newCust.shipmentSource || 'SHEIN',
                  packageDetails: newCust.notes || newCust.address || undefined,
                  notes: newCust.notes || undefined,
                  currentStageNumber: 1,
                  currentStage: 'تجهيز الطلب',
                  status: 'current',
                  isDelivered: false,
                  isStageCustomized: targetShip.currentStageNumber !== 1,
                  excludeFromAutoSync: targetShip.currentStageNumber !== 1,
                  excludeReason: targetShip.currentStageNumber !== 1 ? 'مرحلة مخصصة عند الإضافة (#1)' : undefined,
                  stages: buildCustomerStagesFromStageNumber(
                    targetShip.stages,
                    1,
                    'current',
                    undefined,
                    nowIso,
                    targetShip.origin,
                    custLoc,
                    false
                  ),
                  updatedAt: nowIso,
                };

                const nextList = [...existingList, newAddition];
                const optimisticShipment: Shipment = {
                  ...targetShip,
                  additionalCustomers: nextList,
                  updatedAt: nowIso,
                };

                LocalStore.saveShipment(optimisticShipment);
                setShipments((prev) => prev.map((s) => (s.id === targetShipmentId ? optimisticShipment : s)));
                setConsolidatedModalShipment((prev) => (prev && prev.id === targetShipmentId ? optimisticShipment : prev));

                try {
                  const savedShipment = await TrackingAPI.updateShipment(targetShipmentId, {
                    additionalCustomers: nextList,
                    trackingNumber: targetShip.trackingNumber,
                    customerName: targetShip.customerName,
                    phone: targetShip.phone,
                  });
                  LocalStore.saveShipment(savedShipment);
                  setShipments((prev) => prev.map((s) => (s.id === targetShipmentId ? savedShipment : s)));
                  setConsolidatedModalShipment((prev) => (prev && prev.id === targetShipmentId ? savedShipment : prev));
                  showToast(`تم إدخال العميل (${newCust.name}) إلى الشحنة (${targetShip.trackingNumber}) بنجاح`, 'success');
                } catch (err: any) {
                  console.error('Failed to attach customer to shipment:', err);
                  showToast(err?.message || 'حدث خطأ أثناء إدخال العميل في الشحنة على الخادم', 'error');
                }
              }
            }}
          />
        </Suspense>
      )}

      {/* Customer Record Drawer / Modal */}
      {!!activeCustomerRecord && (
        <Suspense fallback={null}>
          <CustomerRecordModal
            customer={activeCustomerRecord}
            isOpen={!!activeCustomerRecord}
            onClose={() => setActiveCustomerRecord(null)}
            onOpenShipment={onViewShipmentAsCustomer}
          />
        </Suspense>
      )}

      {/* Delete Shipment Modal (Single and Batch) */}
      {(!!deleteModalShipment || isBatchDeleteModalOpen) && (
        <Suspense fallback={null}>
          <DeleteShipmentModal
            isOpen={!!deleteModalShipment || isBatchDeleteModalOpen}
            onClose={() => {
              setDeleteModalShipment(null);
              setIsBatchDeleteModalOpen(false);
            }}
            shipment={deleteModalShipment}
            batchShipments={
              isBatchDeleteModalOpen
                ? shipments.filter((s) => selectedShipmentIds.has(s.id))
                : undefined
            }
            onConfirmDelete={handleConfirmDelete}
          />
        </Suspense>
      )}

      {/* Delete Customer Confirmation Modal */}
      {customerToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-[#132240] rounded-3xl p-6 shadow-2xl border border-red-200 dark:border-red-900/50 space-y-4 text-right">
            <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
              <div className="w-10 h-10 rounded-2xl bg-red-100 dark:bg-red-950/60 flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#1A3668] dark:text-white">
                  حذف العميل من السجل
                </h3>
                <p className="text-xs text-slate-400">تأكيد إزالة العميل وبياناته</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              هل أنت متأكد من حذف العميل <strong className="text-[#1A3668] dark:text-white">({customerToDelete.name})</strong> نهائياً من دليل وسجلات العملاء؟
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCustomerToDelete(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteCustomer}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* System Concurrency & Stress Test Modal */}
      {isStressTestModalOpen && (
        <Suspense fallback={null}>
          <SystemStressTestModal
            isOpen={isStressTestModalOpen}
            onClose={() => setIsStressTestModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Floating Admin Toast Notification */}
      {adminToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-5 py-3 rounded-2xl shadow-2xl border text-xs font-bold transition-all bg-[#1A3668] text-white border-[#C5A059] animate-in fade-in slide-in-from-bottom-3 duration-200">
          {adminToast.type === 'success' && <Check className="w-4 h-4 text-[#C5A059]" />}
          {adminToast.type === 'error' && <AlertTriangle className="w-4 h-4 text-red-400" />}
          {adminToast.type === 'info' && <Bell className="w-4 h-4 text-blue-400" />}
          <span>{adminToast.message}</span>
        </div>
      )}

    </div>
  );
};
