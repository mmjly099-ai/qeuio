export type ShipmentStatus = 'completed' | 'current' | 'pending' | 'delayed' | 'paused';
export type ControlMode = 'automatic' | 'manual' | 'paused';
export type CloudSyncState =
  | 'local_only'
  | 'uploading'
  | 'cloud_saved'
  | 'published'
  | 'conflict'
  | 'queued_offline'
  | 'failed';

export type SaveOperationStatus =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'conflict'
  | 'failed'
  | 'queued_offline';

export interface MutationFailureRecord {
  id: string;
  operation: string;
  targetId?: string;
  message: string;
  timestamp: string;
  recoverable: boolean;
}

export interface ShipmentSyncRecord {
  shipmentId: string;
  state: CloudSyncState;
  operationStatus?: SaveOperationStatus;
  syncVersion: number;
  lastSyncOpId?: string;
  actorId?: string;
  updatedAt: string;
  verifiedReadBack?: boolean;
  publicLookupVerified?: boolean;
  conflictServerVersion?: number;
  conflictServerUpdatedAt?: string;
  conflictServerActorId?: string;
  error?: string | null;
}

export interface EnvironmentAlignmentResult {
  aligned: boolean;
  serverReachable: boolean;
  client: {
    projectId: string;
    appId: string;
    firestoreDatabaseId: string;
    authDomain: string;
  };
  server?: {
    projectId: string;
    firestoreDatabaseId: string;
    authDomain?: string;
    firestoreReachable?: boolean;
  };
  mismatchReason?: string;
}

export interface MigrationConflict {
  shipmentId: string;
  trackingNumber: string;
  reason: 'newer_cloud_version' | 'newer_cloud_timestamp' | 'duplicate_tracking_different_id';
  localUpdatedAt: string;
  cloudUpdatedAt: string;
  localVersion: number;
  cloudVersion: number;
  cloudShipmentId?: string;
}

export interface MigrationReport {
  runId: string;
  startedAt: string;
  finishedAt: string;
  backupKey: string;
  totalRead: number;
  added: number;
  updated: number;
  matched: number;
  skippedNewerCloud: number;
  conflicted: number;
  failed: number;
  verifiedPublicCount: number;
  resumableRemaining: number;
  conflicts: MigrationConflict[];
  failedIds: string[];
  errors: string[];
  targetTrackingChecked?: {
    trackingNumber: string;
    status: 'added' | 'updated' | 'matched' | 'conflicted' | 'failed' | 'not_found_locally';
    publicVerified: boolean;
  };
}

export interface ShipmentStage {
  stageNumber: number;
  stageName: string;
  icon: string;
  status: ShipmentStatus;
  description: string;
  startedAt: string | null;
  completedAt: string | null;
  estimatedAt: string | null;
  location: string;
  durationDays: number;
  coordinates?: [number, number]; // [lat, lng]
  latitude?: number;
  longitude?: number;
}

export interface ShipmentCustomer {
  id: string;
  orderId?: string;
  name: string;
  phone: string;
  packageDetails?: string; // تفاصيل أو كود طرد العميل (مثل: فستانين، أو كرتون إلكترونيات)
  itemsCount?: number; // عدد القطع الخاصة بهذا العميل
  currentStageNumber?: number; // رقم المرحلة الخاصة بالعميل (يبدأ من المرحلة 1)
  currentStage?: string; // اسم المرحلة الخاصة بطرد العميل
  status?: ShipmentStatus; // حالة طرد العميل
  notes?: string;
  isDelivered?: boolean; // تم التسليم للعميل بشكل فردي
  deliveryInvoiceId?: string; // معرف فاتورة التسليم إن وجدت
  deliveryDate?: string;
  deliveryAddress?: string;
  orderLocation?: string; // موقع الطلب
  customerOrderNumber?: string;
  orderWebsite?: string;
  shipmentSource?: string; // مصدر الشحنة (SHEIN, Temu, AliExpress, إلخ)
  orderDate?: string;
  originalOrderPrice?: number;
  commissionAmount?: number;
  shippingCostAmount?: number;
  remainingAmount?: number;
  totalAmount?: number;
  paidAmount?: number;
  // تفاصيل فاتورة الشراء / الطلب الخاصة بهذا العميل
  orderInvoiceUrl?: string;
  orderInvoicePdf?: string;
  orderInvoiceFileType?: 'image' | 'pdf';
  orderInvoiceFileName?: string;
  orderInvoiceFileSize?: number;
  orderInvoiceUploadedAt?: string;
  orderInvoiceNotes?: string;
  // سجل مراحل العميل المستقلة وحالة التخصيص والاستثناء الذكي والتحديث الفردي
  stages?: ShipmentStage[];
  isStageCustomized?: boolean;
  excludeFromAutoSync?: boolean;
  excludeReason?: string;
  isExceptionalOverride?: boolean;
  exceptionalOverrideAt?: string;
  exceptionalOverrideBy?: string;
  exceptionalNote?: string;
  differsFromMasterStage?: boolean;
  updatedAt?: string;
}

export interface ShipmentOrder {
  id: string;
  orderId: string;
  shipmentId: string;
  masterTrackingNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  orderNumber: string;
  isPrimary?: boolean;
  currentStageNumber: number;
  currentStage: string;
  status: ShipmentStatus;
  stages: ShipmentStage[];
  stageStartedAt: string | null;
  stageEstimatedAt: string | null;
  stageCompletedAt: string | null;
  stageDurationDays: number;
  isDelivered: boolean;
  deliveryDate?: string;
  deliveryInvoiceId?: string;
  orderLocation?: string;
  shipmentSource?: string;
  packageDetails?: string;
  itemsCount?: number;
  totalAmount?: number;
  paidAmount?: number;
  remainingAmount?: number;
  notes?: string;
  isExceptionalOverride?: boolean;
  exceptionalOverrideAt?: string;
  exceptionalOverrideBy?: string;
  exceptionalNote?: string;
  differsFromMasterStage?: boolean;
  excludeFromAutoSync?: boolean;
  excludeReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConsolidatedShipmentMetrics {
  shipmentId: string;
  masterTrackingNumber: string;
  customersCount: number;
  ordersCount: number;
  currentStageNumber: number;
  currentStage: string;
  stageStartedAt: string | null;
  stageEstimatedAt: string | null;
  stageDurationDays: number;
  remainingTimeMs: number | null;
  isOverdue: boolean;
  syncStatus: 'synced' | 'partial' | 'out_of_sync';
  outOfSyncOrderIds: string[];
  notificationsSummary: {
    total: number;
    sent: number;
    failed: number;
    pending: number;
  };
  orders: ShipmentOrder[];
}

export interface Shipment {
  id: string;
  trackingNumber: string;
  customerId: string;
  customerName: string;
  clientName?: string;
  orderId?: string;
  phone: string;
  piecesCount?: number; // عدد القطع للشحنة
  additionalCustomers?: ShipmentCustomer[]; // قائمة العملاء الإضافيين في الشحنات المجمعة
  orders?: ShipmentOrder[]; // سجل الطلبات الموحّد داخل الشحنة المجمعة
  primaryOrderOverride?: ShipmentOrder | null; // تحديث فردي استثنائي لطلب العميل الرئيسي دون تغيير المسار الرئيسي للشحنة
  stageStartedAt?: string | null;
  stageEstimatedAt?: string | null;
  stageDurationDays?: number;
  consolidatedSyncStatus?: 'synced' | 'partial' | 'out_of_sync';
  lastSyncedAt?: string;
  origin: string;
  destination: string;
  currentStage: string;
  currentStageNumber: number;
  status: ShipmentStatus;
  currentLocation: string;
  coordinates?: [number, number]; // الموقع الجغرافي الحالي للشحنة [lat, lng]
  latitude?: number;
  longitude?: number;
  originCoordinates?: [number, number];
  destinationCoordinates?: [number, number];
  createdAt: string;
  updatedAt: string;
  estimatedDelivery: string;
  controlMode: ControlMode;
  notes?: string;
  stages: ShipmentStage[];
  isExpedited?: boolean;
  expeditedAt?: string;
  expediteReason?: string;
  silentNotifications?: boolean; // كتم إشعارات العملاء لهذه الشحنة بدون علمهم
  // تفاصيل فاتورة الطلب الأصلية (فاتورة الشراء / طلب المتجر - صورة أو PDF)
  orderInvoiceUrl?: string; // رابط أو Data URL لصورة أو ملف PDF لفاتورة الطلب
  orderInvoicePdf?: string; // رابط أو Data URL لملف PDF لفاتورة الطلب
  orderInvoiceFileType?: 'image' | 'pdf'; // نوع ملف فاتورة الطلب
  orderInvoiceFileName?: string; // اسم ملف فاتورة الطلب
  orderInvoiceFileSize?: number; // حجم ملف فاتورة الطلب بالبايت
  orderInvoiceUploadedAt?: string; // تاريخ ووقت رفع فاتورة الطلب
  orderInvoiceNotes?: string; // ملاحظات حول فاتورة الطلب

  // تفاصيل فاتورة وإثبات التسليم (Proof of Delivery - عند التوصيل النهائي)
  deliveryInvoiceId?: string;
  deliveryInvoice?: DeliveryInvoice;
  deliveryInvoiceImage?: string; // صورة أو ملف فاتورة تسليم الطلب المرفوعة كإثبات تسليم رسمي
  proofOfDeliveryImage?: string; // مرادف لصورة إثبات التسليم
  deliveryInvoicePdf?: string; // رابط أو Data URL لملف PDF لفاتورة التسليم
  deliveryInvoiceFileType?: 'image' | 'pdf'; // نوع ملف فاتورة التسليم
  deliveryInvoiceFileName?: string; // اسم ملف فاتورة التسليم
  deliveryInvoiceFileSize?: number; // حجم الملف بالبايت
  deliveryProofNotes?: string; // ملاحظات توثيق التسليم
  deliveredAt?: string;
  deliveredBy?: string;
  deliveryDate?: string;
  orderLocation?: string;
  orderNumber?: string;
  customerOrderNumber?: string; // رقم طلب العميل (مثال: #ORD-1234 أو رقم الطلب الداخلي)
  orderDate?: string; // تاريخ الطلب
  orderWebsite?: string; // طلب من موقع (SHEIN, AliExpress, Amazon, Trendyol, Zara, إلخ)
  shipmentSource?: string; // مصدر الشحنة (SHEIN, Temu, AliExpress, Trendyol, Amazon, Taobao, إلخ)
  originalOrderPrice?: number; // قيمة الطلب الأصلية
  commissionAmount?: number; // العمولة
  shippingCostAmount?: number; // تكلفة الشحن
  customsAmount?: number; // الجمارك أو الرسوم
  discountAmount?: number; // الخصم إن وجد
  totalAmount?: number;
  paidAmount?: number;
  remainingAmount?: number;
  // Cloud Sync Verification & Versioning Metadata (never fake Published)
  cloudSyncState?: CloudSyncState;
  syncVersion?: number;
  version?: number;
  lastSyncOpId?: string;
  operationId?: string;
  actorId?: string;
  operationStatus?: SaveOperationStatus;
  lastSyncError?: string | null;
}

export type EventType = 
  | 'stage_change' 
  | 'delay' 
  | 'creation' 
  | 'note' 
  | 'delivery' 
  | 'delivery_invoice_created'
  | 'order_invoice_uploaded'
  | 'status_update'
  | 'paused'
  | 'resumed'
  | 'expedited';

export interface ShipmentEvent {
  id: string;
  shipmentId: string;
  type: EventType;
  title: string;
  description: string;
  stage: string;
  createdAt: string;
  createdBy: string;
  imageUrl?: string;
  isPrivateAdmin?: boolean;
  targetCustomerId?: string;
  targetCustomerPhone?: string;
  orderId?: string;
  stageNumber?: number;
  isExceptionalOverride?: boolean;
  exceptionalNote?: string;
}

export type NotificationType = 
  | 'stage_change' 
  | 'delay' 
  | 'completed' 
  | 'delivery' 
  | 'admin_note'
  | 'expedited'
  | 'system';

export interface ShipmentNotification {
  id: string;
  shipmentId: string;
  trackingNumber?: string;
  title: string;
  message: string;
  type: NotificationType;
  createdAt: string;
  isRead: boolean;
  notificationKey: string;
  targetCustomerId?: string;
  targetCustomerPhone?: string;
  orderId?: string;
  orderNumber?: string;
  stageNumber?: number;
  deliveryStatus?: 'sent' | 'failed' | 'pending';
  sentAt?: string;
  errorMessage?: string;
  retryCount?: number;
}

export type LoyaltyTierId = 'bronze' | 'silver' | 'gold' | 'vip';

export type PointsLedgerStatus = 'available' | 'pending' | 'redeemed' | 'cancelled' | 'expired';

export type PointsTransactionType =
  | 'delivery_reward'
  | 'first_order_bonus'
  | 'referral_inviter_bonus'
  | 'referral_invitee_bonus'
  | 'social_share'
  | 'tier_level_bonus'
  | 'seasonal_bonus'
  | 'admin_manual_grant'
  | 'admin_manual_deduct'
  | 'reward_redemption';

export interface PointsLedgerEntry {
  id: string;
  customerId: string;
  customerPhone: string;
  customerName?: string;
  type: PointsTransactionType;
  points: number; // Positive for earning, negative for deduction/redemption
  status: PointsLedgerStatus;
  source: 'shipment' | 'referral' | 'share' | 'admin' | 'system' | 'reward';
  shipmentId?: string;
  trackingNumber?: string;
  orderId?: string;
  description: string;
  referenceId?: string; // Idempotency key (e.g., `delivery-reward-${shipmentId}-${phone}`)
  basePoints?: number;
  piecesCount?: number; // عدد القطع المحتسبة
  pointsPerPiece?: number; // قيمة النقطة لكل قطعة
  tierBonusPoints?: number;
  tierAtTime?: LoyaltyTierId;
  createdAt: string;
  createdBy: string;
  reason?: string;
}

export interface LoyaltyTier {
  id: LoyaltyTierId;
  nameAr: string;
  nameEn: string;
  icon: string;
  minPoints: number;
  maxPoints: number | null;
  bonusMultiplier: number; // e.g. 0, 0.1 (10%), 0.2 (20%), 0.3 (30%)
  color: string;
  badgeEmoji: string;
  perks: string[];
}

export interface LoyaltyReward {
  id: string;
  title: string;
  description: string;
  pointsCost: number;
  discountValue: number;
  rewardType: 'discount_voucher' | 'free_shipping' | 'gift' | 'custom';
  minOrderValue?: number;
  maxRedemptionsPerCustomer?: number;
  startDate?: string;
  endDate?: string;
  isActive: boolean;
  imageUrl?: string;
  createdAt: string;
  totalRedeemedCount?: number;
}

export interface RewardRedemption {
  id: string;
  rewardId: string;
  rewardTitle: string;
  customerId: string;
  customerPhone: string;
  customerName: string;
  pointsSpent: number;
  voucherCode: string; // e.g. TOP-REW-7A9B
  discountValue: number;
  status: 'active' | 'used' | 'expired';
  usedAt?: string;
  usedInShipmentId?: string;
  expiresAt?: string;
  createdAt: string;
}

export interface CustomerReferral {
  id: string;
  referrerCustomerId: string;
  referrerPhone: string;
  referrerName: string;
  referrerCode: string;
  referredCustomerId?: string;
  referredPhone: string;
  referredName?: string;
  status: 'registered' | 'first_order_delivered' | 'rewarded';
  rewardPointsGivenToReferrer?: number;
  rewardPointsGivenToReferred?: number;
  firstShipmentId?: string;
  firstShipmentTracking?: string;
  createdAt: string;
  deliveredAt?: string;
  rewardedAt?: string;
}

export type PointsCalculationMode = 'per_piece' | 'fixed_order';

export interface LoyaltySettings {
  enabled: boolean;
  programName: string;
  programTagline: string;
  pointsCalculationMode?: PointsCalculationMode; // 'per_piece' (احتساب النقاط بعدد القطع) أو 'fixed_order' (قيمة ثابتة لكل طلب)
  pointsPerPiece?: number; // قيمة النقاط الممنوحة لكل قطعة (مثلاً: 50 نقطة لكل قطعة)
  pointsPerDelivery: number; // النقاط الأساسية للطلب الثابت أو الحد الأدنى عند غياب عدد القطع
  pointsForFirstOrder: number;
  pointsForReferralInviter: number;
  pointsForReferralInvitee: number;
  pointsForSocialShare: number;
  campaignActive: boolean;
  campaignName?: string;
  campaignMultiplier?: number;
  campaignStartDate?: string;
  campaignEndDate?: string;
  tiers: LoyaltyTier[];
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  orderLocation?: string; // موقع الطلب
  shipmentSource?: string; // مصدر الشحنة / المتجر (SHEIN, Temu, AliExpress, إلخ)
  createdAt: string;
  updatedAt?: string;
  lastShipment?: string;
  totalShipments?: number;
  totalAmount?: number;
  totalPaid?: number;
  totalRemaining?: number;
  notes?: string;

  // TOP POINTS Loyalty Fields
  lifetimePoints?: number;
  availablePoints?: number;
  usedPoints?: number;
  pendingPoints?: number;
  tier?: LoyaltyTierId;
  referralCode?: string;
  referredBy?: string;
  referredCount?: number;
  lastPointsActivityAt?: string;
}

export type PaymentMethod = 'cash' | 'wallet' | 'bank' | 'other';
export type PaymentStatus = 'paid' | 'partial' | 'unpaid';
export type DeliveryStatus = 'delivered' | 'partial' | 'pending';

export interface DeliveryAgent {
  id: string;
  name: string;
  phone: string;
  vehicle?: string;
  notes?: string;
}

export interface DeliveryInvoice {
  id: string;
  deliveryInvoiceId: string;
  customerId: string;
  orderId: string;
  shipmentId: string;
  trackingNumber: string;
  invoiceNumber: string;

  // بيانات العميل
  customerName: string;
  customerPhone: string;
  customerAddress: string;

  // بيانات المندوب
  agentId: string;
  agentName: string;
  agentPhone: string;
  agentSignature?: string; // Data URL Base64

  // بيانات المستلم
  recipientName: string;
  recipientPhone: string;
  recipientSignature?: string; // Data URL Base64
  signatureImage?: string; // التوقيع المباشر

  // بيانات الطلب
  orderDate: string;
  orderLocation: string;
  deliveryLocation?: string;
  itemsCount: number;
  packagesCount?: number;

  // المبالغ وطريقة الدفع
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  deliveryFee: number;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  paymentStatus: PaymentStatus;

  // بيانات التسليم والإثبات
  deliveryDate: string;
  deliveryStatus: DeliveryStatus;
  proofUrl?: string; // Data URL أو رابط صورة أو ملف إثبات التسليم
  proofPhoto?: string; // صورة فاتورة تسليم الطلب المعتمدة
  proofPdf?: string; // ملف PDF لفاتورة تسليم الطلب
  proofFileType?: 'image' | 'pdf'; // نوع الملف
  proofFileName?: string; // اسم الملف
  proofFileSize?: number; // حجم الملف بالبايت
  proofUploadedAt?: string;

  notes?: string;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
}

export interface AuditLog {
  id: string;
  action: string;
  targetType: 'shipment' | 'invoice' | 'customer' | 'settings';
  targetId: string;
  performedBy: string;
  details: string;
  timestamp: string;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'manager';
  token?: string;
}

export interface AdminCredentials {
  email: string;
  password: string;
  name?: string;
}

export interface StoreSettings {
  storeName: string;
  storeTagline: string;
  logoUrl: string;
  primaryColor: string;
  goldColor: string;
  backgroundColor: string;
  whatsappNumber: string; // e.g. "784960100"
  shippingManagerPhone: string; // e.g. "781930996"
  instagramUsername: string; // e.g. "top_stoer_ye"
  instagramUrl?: string; // e.g. "https://www.instagram.com/top_stoer_ye?stkn=ZGhzeGJmbzBrb2py"
  phoneNumber?: string;
  instagramHandle?: string;
  defaultStageDurations: { [key: number]: number };
  defaultControlMode: ControlMode;
  enableAutoTransition?: boolean;
  notificationsEnabled: boolean;
  announcement?: string;
  requirePhoneVerification?: boolean; // خيار الحماية: إذا كان غير مفعل، يمكن البحث برقم الشحنة فقط
  loyalty?: LoyaltySettings; // إعدادات نظام الولاء والنقاط TOP POINTS
}

export interface RouteStation {
  id: string;
  nameAr: string;
  nameEn: string;
  stageNumber: number;
  location: string;
  coordinates: [number, number]; // [lat, lng]
  status: ShipmentStatus;
  description: string;
  arrivalDate?: string;
  satelliteName?: string;
  coverageBand?: string;
}

export interface TrackingVerificationResult {
  success: boolean;
  statusCode?: number;
  shipment?: Shipment;
  matchedCustomer?: ShipmentCustomer;
  matchedOrder?: ShipmentOrder;
  deliveryInvoice?: DeliveryInvoice;
  events?: ShipmentEvent[];
  notifications?: ShipmentNotification[];
  error?: string;
}

export interface AIChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
}

