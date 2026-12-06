import {
  Shipment,
  ShipmentStage,
  ShipmentEvent,
  ShipmentNotification,
  StoreSettings,
  RouteStation,
  DeliveryInvoice,
  DeliveryAgent,
  PointsLedgerEntry,
  RewardRedemption,
  CustomerReferral,
} from '../types';

export const DEFAULT_STAGE_CONFIG = [
  {
    stageNumber: 1,
    stageName: 'تجهيز الطلب',
    icon: 'Package',
    description: 'تم استلام وتجهيز الطلب وفحصه في مستودع الشحن',
    durationDays: 1,
    location: 'Shenzhen, China',
  },
  {
    stageNumber: 2,
    stageName: 'الشحن الخارجي',
    icon: 'Plane',
    description: 'تم شحن الطرد دولياً عبر الخطوط الجوية المعتمدة',
    durationDays: 5,
    location: "Bao'an Airport, Shenzhen",
  },
  {
    stageNumber: 3,
    stageName: 'الوصول إلى الرياض',
    icon: 'PlaneLanding',
    description: 'وصلت الشحنة إلى مطار الملك خالد الدولي بالرياض',
    durationDays: 2,
    location: 'مطار الملك خالد الدولي، الرياض',
  },
  {
    stageNumber: 4,
    stageName: 'التخليص الجمركي',
    icon: 'ShieldCheck',
    description: 'جاري فحص الشحنة وإنهاء إجراءات التخليص والبيان الجمركي',
    durationDays: 2,
    location: 'جمارك مطار الرياض',
  },
  {
    stageNumber: 5,
    stageName: 'الاستلام في السعودية',
    icon: 'Building2',
    description: 'تم استلام الشحنة في مستودعات الرياض وتجهيزها للنقل',
    durationDays: 3,
    location: 'مستودع التوزيع، الرياض',
  },
  {
    stageNumber: 6,
    stageName: 'الشحن إلى اليمن',
    icon: 'Truck',
    description: 'انطلاق رحلة الشحن البري وعبور منفذ الوديعة الحدودي إلى اليمن',
    durationDays: 3,
    location: 'منفذ الوديعة البري الحدودي',
  },
  {
    stageNumber: 7,
    stageName: 'الفرز والتجهيز',
    icon: 'Boxes',
    description: 'وصول الشحنة إلى المركز اللوجستي وفرزها للتجهيز والتوزيع',
    durationDays: 2,
    location: '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن',
  },
  {
    stageNumber: 8,
    stageName: 'التوصيل إلى العميل',
    icon: 'Bike',
    description: 'الشحنة مع مندوب التوصيل للتسليم إلى عنوان العميل',
    durationDays: 1,
    location: '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن',
  },
];

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'Darp',
  storeTagline: 'نظام تتبع الطلبات اللوجستي',
  logoUrl: '/logo.png',
  primaryColor: '#1A3668',
  goldColor: '#C5A059',
  backgroundColor: '#F7F8FA',
  whatsappNumber: '784960100',
  shippingManagerPhone: '781930996',
  instagramUsername: 'top_stoer_ye',
  instagramUrl: 'https://www.instagram.com/top_stoer_ye?stkn=ZGhzeGJmbzBrb2py',
  phoneNumber: '781930996',
  instagramHandle: '@top_stoer_ye',
  defaultStageDurations: {
    1: 1,
    2: 5,
    3: 2,
    4: 2,
    5: 3,
    6: 3,
    7: 2,
    8: 1,
  },
  defaultControlMode: 'automatic',
  enableAutoTransition: true,
  notificationsEnabled: true,
  requirePhoneVerification: true, // إلزامي: يتطلب إدخال رقم الهاتف ورقم الشحنة معاً للتحقق
  announcement: 'أهلاً بكم في نظام تتبع طلبات Darp — تتبع دقيق ومحدث لحظياً',
};

export const ROUTE_STATIONS_COORDINATES: RouteStation[] = [
  {
    id: 'station-1',
    nameAr: 'مستودع شنتشن، الصين',
    nameEn: 'Shenzhen Logistics Hub',
    stageNumber: 1,
    location: 'Shenzhen Warehouse, China',
    coordinates: [22.5431, 114.0579],
    status: 'completed',
    description: 'مركز التجميع والتغليف وفحص الجودة في شنتشن',
    satelliteName: 'BeiDou-3 (BDS Geo-1)',
    coverageBand: 'B1I / B3I',
    arrivalDate: 'المرحلة 1: تجهيز الطلب',
  },
  {
    id: 'station-2',
    nameAr: 'مطار شنتشن باوان الدولي',
    nameEn: "Bao'an Intl Airport (SZX)",
    stageNumber: 2,
    location: "Bao'an International Airport, Shenzhen",
    coordinates: [22.6393, 113.8107],
    status: 'completed',
    description: 'مغادرة الرحلة الجوية الدولية لأسطول الشحن الجوي',
    satelliteName: 'BeiDou / FlightRadar SAT',
    coverageBand: 'ADS-B Satellite Link',
    arrivalDate: 'المرحلة 2: الشحن الخارجي',
  },
  {
    id: 'station-3',
    nameAr: 'مطار الملك خالد الدولي، الرياض',
    nameEn: 'King Khalid Airport (RUH)',
    stageNumber: 3,
    location: 'مطار الملك خالد الدولي، الرياض، السعودية',
    coordinates: [24.9576, 46.6988],
    status: 'current',
    description: 'وصول الشحنة والتفريغ الآمن في صالة الشحن الجوي',
    satelliteName: 'Arabsat-6A / BADR-7',
    coverageBand: 'Ku-Band Telemetry',
    arrivalDate: 'المرحلة 3: الوصول إلى الرياض',
  },
  {
    id: 'station-4',
    nameAr: 'جمارك مطار الرياض الدولي',
    nameEn: 'Riyadh Cargo Customs',
    stageNumber: 4,
    location: 'جمارك الشحن الجوي، مطار الرياض',
    coordinates: [24.9450, 46.7150],
    status: 'pending',
    description: 'إجراءات التدقيق والتخليص والبيان الجمركي المعتمد',
    satelliteName: 'SaudiSat-5A / GPS L5',
    coverageBand: 'Government Secure Link',
    arrivalDate: 'المرحلة 4: التخليص الجمركي',
  },
  {
    id: 'station-5',
    nameAr: 'مستودعات التوزيع، الرياض',
    nameEn: 'Riyadh Central Logistics Hub',
    stageNumber: 5,
    location: 'المستودع الرئيسي للشحن، جنوب الرياض',
    coordinates: [24.6850, 46.7350],
    status: 'pending',
    description: 'الاستلام في المستودع اللوجستي وتجهيز أسطول النقل البري',
    satelliteName: 'Arabsat / SpaceNet Geo',
    coverageBand: 'C-Band Logistics Sat',
    arrivalDate: 'المرحلة 5: الاستلام في السعودية',
  },
  {
    id: 'station-6',
    nameAr: 'منفذ الوديعة البري الحدودي',
    nameEn: 'Al-Wadiah Border Port',
    stageNumber: 6,
    location: 'منفذ الوديعة الحدودي، الحدود السعودية اليمنية',
    coordinates: [17.2605, 47.1120],
    status: 'pending',
    description: 'المنفذ الحدودي البري الرئيسي - إنهاء إجراءات العبور والانطلاق إلى اليمن',
    satelliteName: 'Arabsat-6A / GPS Border Link',
    coverageBand: 'Ka-Band Sat Link',
    arrivalDate: 'المرحلة 6: الشحن إلى اليمن',
  },
  {
    id: 'station-7',
    nameAr: 'مركز الفرز والتجهيز، صنعاء',
    nameEn: "Sana'a Central Sorting Hub",
    stageNumber: 7,
    location: '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن',
    coordinates: [15.3464, 44.1689],
    status: 'pending',
    description: 'وصول الشحنة إلى مركز الفرز والتجهيز - 85W9+HHC قاعة قصر العامرية، معين، صنعاء',
    satelliteName: 'Nilesat 301 / Arabsat SAT',
    coverageBand: 'Regional Telemetry Link',
    arrivalDate: 'المرحلة 7: الفرز والتجهيز',
  },
  {
    id: 'station-8',
    nameAr: 'التوصيل النهائي للعميل، صنعاء',
    nameEn: "Sana'a Final Delivery Destination",
    stageNumber: 8,
    location: '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن',
    coordinates: [15.3464, 44.1689],
    status: 'pending',
    description: 'الشحنة مع مندوب التوصيل للتسليم للعميل - 85W9+HHC قاعة قصر العامرية، معين، صنعاء',
    satelliteName: 'GPS High-Precision / Galileo',
    coverageBand: 'Dual-Frequency GNSS',
    arrivalDate: 'المرحلة 8: التوصيل إلى العميل',
  },
];

export const SAMPLE_DELIVERY_INVOICE_IMAGE = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1050" width="800" height="1050">
  <defs>
    <linearGradient id="headerGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1A3668"/>
      <stop offset="100%" stop-color="#0f2244"/>
    </linearGradient>
    <filter id="shadow" x="-5%" y="-5%" width="110%" height="110%">
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-opacity="0.12"/>
    </filter>
  </defs>

  <!-- Background Paper -->
  <rect width="800" height="1050" fill="#f8fafc"/>
  <rect x="25" y="25" width="750" height="1000" rx="16" fill="#ffffff" stroke="#cbd5e1" stroke-width="2" filter="url(#shadow)"/>

  <!-- Header Banner -->
  <rect x="35" y="35" width="730" height="145" rx="12" fill="url(#headerGrad)"/>
  
  <circle cx="95" cy="107" r="38" fill="#ffffff" fill-opacity="0.1"/>
  <text x="95" y="117" font-family="'Segoe UI', Tajawal, sans-serif" font-size="32" font-weight="900" fill="#C5A059" text-anchor="middle">TS</text>
  
  <text x="730" y="85" font-family="'Segoe UI', Tajawal, sans-serif" font-size="26" font-weight="900" fill="#ffffff" text-anchor="end">نظام Darp — درب للشحن</text>
  <text x="730" y="115" font-family="'Segoe UI', Tajawal, sans-serif" font-size="16" font-weight="bold" fill="#C5A059" text-anchor="end">سند وفاتورة تسليم الطلب الرسمية (إثبات التسليم الفعلي)</text>
  <text x="730" y="145" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" fill="#cbd5e1" text-anchor="end">صنعاء • شارع الستين - عصر • خدمة التوصيل السريع</text>

  <rect x="55" y="150" width="220" height="24" rx="6" fill="#C5A059" fill-opacity="0.2"/>
  <text x="165" y="166" font-family="monospace" font-size="12" font-weight="bold" fill="#ffffff" text-anchor="middle">INV: INV-2026-0820-001</text>

  <!-- Section 1: Customer & Shipment Info -->
  <rect x="55" y="205" width="690" height="140" rx="10" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.5"/>
  <rect x="55" y="205" width="690" height="34" rx="10" fill="#1A3668" fill-opacity="0.06"/>
  <text x="725" y="228" font-family="'Segoe UI', Tajawal, sans-serif" font-size="14" font-weight="900" fill="#1A3668" text-anchor="end">بيانات الشحنة والعميل</text>

  <text x="725" y="265" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569" text-anchor="end">اسم العميل: <tspan font-weight="bold" fill="#1e293b">عميل Darp</tspan></text>
  <text x="725" y="295" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569" text-anchor="end">رقم الهاتف: <tspan font-weight="bold" font-family="monospace" fill="#1e293b" dir="ltr">771234567</tspan></text>
  <text x="725" y="325" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569" text-anchor="end">العنوان: <tspan font-weight="bold" fill="#1e293b">صنعاء، مديرية معين، شارع الستين - عصر</tspan></text>

  <text x="75" y="265" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569">رقم الشحنة: <tspan font-weight="bold" font-family="monospace" fill="#1A3668">TS-2026-00152</tspan></text>
  <text x="75" y="295" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569">رقم الطلب: <tspan font-weight="bold" font-family="monospace" fill="#1A3668">ORD-10025</tspan></text>
  <text x="75" y="325" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569">تاريخ التسليم: <tspan font-weight="bold" fill="#059669">2026-08-20</tspan></text>

  <!-- Section 2: Items & Financial Table -->
  <rect x="55" y="365" width="690" height="240" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
  <rect x="55" y="365" width="690" height="38" rx="10" fill="#1A3668"/>
  <text x="725" y="390" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#ffffff" text-anchor="end">البيان والتفاصيل</text>
  <text x="350" y="390" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#ffffff" text-anchor="middle">الكمية</text>
  <text x="95" y="390" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#ffffff">الإجمالي (ر.س)</text>

  <text x="725" y="435" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#1e293b" text-anchor="end">فستان سهرة وتطريز فاخر + ساعة يد</text>
  <text x="350" y="435" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#1e293b" text-anchor="middle">2</text>
  <text x="95" y="435" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#1e293b">30,000</text>

  <line x1="55" y1="465" x2="745" y2="465" stroke="#e2e8f0" stroke-width="1"/>

  <text x="725" y="500" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569" text-anchor="end">خدمة الشحن اللوجستي والتوصيل للعنوان</text>
  <text x="350" y="500" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569" text-anchor="middle">1</text>
  <text x="95" y="500" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#059669">شامل مجاناً</text>

  <line x1="55" y1="530" x2="745" y2="530" stroke="#e2e8f0" stroke-width="1"/>

  <rect x="55" y="530" width="690" height="75" rx="0" fill="#f8fafc"/>
  <text x="725" y="560" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#1e293b" text-anchor="end">إجمالي الفاتورة: 30,000 ر.س</text>
  <text x="725" y="590" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#059669" text-anchor="end">المدفوع مسبقاً: 20,000 ر.س  |  المتبقي للتحصيل عند الاستلام: 10,000 ر.س (تم استلامها نقداً)</text>

  <!-- Section 3: Delivery Confirmation & Signatures -->
  <rect x="55" y="630" width="690" height="230" rx="10" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"/>
  <rect x="55" y="630" width="690" height="34" rx="10" fill="#059669" fill-opacity="0.1"/>
  <text x="725" y="653" font-family="'Segoe UI', Tajawal, sans-serif" font-size="14" font-weight="900" fill="#059669" text-anchor="end">✓ إقرار استلام العميل المعتمد (إثبات التسليم الفعلي)</text>

  <text x="725" y="695" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" fill="#334155" text-anchor="end">أقر أنا العميل المستلم بأنني قد استلمت الطرد الموضح أعلاه بحالة ممتازة ومطابقة للمواصفات.</text>

  <text x="725" y="745" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" fill="#475569" text-anchor="end">توقيع المستلم:</text>
  <path d="M 520 765 Q 560 740 600 765 T 640 760 T 680 755" fill="none" stroke="#1A3668" stroke-width="3" stroke-linecap="round"/>

  <text x="250" y="745" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" fill="#475569" text-anchor="end">ختم وتوقيع مندوب التوصيل:</text>
  <circle cx="160" cy="780" r="38" fill="none" stroke="#059669" stroke-width="2.5" stroke-dasharray="4 2"/>
  <text x="160" y="776" font-family="'Segoe UI', Tajawal, sans-serif" font-size="10" font-weight="bold" fill="#059669" text-anchor="middle">Darp</text>
  <text x="160" y="792" font-family="'Segoe UI', Tajawal, sans-serif" font-size="11" font-weight="900" fill="#059669" text-anchor="middle">تم التسليم</text>

  <!-- Footer -->
  <rect x="55" y="885" width="690" height="75" rx="8" fill="#1A3668" fill-opacity="0.04"/>
  <text x="400" y="915" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" font-weight="bold" fill="#1A3668" text-anchor="middle">وثيقة تسليم رسمية صادرة إلكترونياً من نظام Darp اللوجستي</text>
  <text x="400" y="940" font-family="'Segoe UI', Tajawal, sans-serif" font-size="11" fill="#64748b" text-anchor="middle">للاستفسارات والدعم: 784960100 • 781930996 | صنعاء، شارع الستين - عصر</text>
</svg>
`);

// Sample Original Purchase Order Invoice (فاتورة الطلب الأصلية المعتمدة للشراء)
export const SAMPLE_ORDER_INVOICE_IMAGE = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1050" width="800" height="1050">
  <defs>
    <linearGradient id="orderHeaderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1e3a8a"/>
      <stop offset="100%" stop-color="#1A3668"/>
    </linearGradient>
    <filter id="cardShadow" x="-5%" y="-5%" width="110%" height="110%">
      <feDropShadow dx="0" dy="4" stdDeviation="6" flood-opacity="0.12"/>
    </filter>
  </defs>

  <!-- Background Paper -->
  <rect width="800" height="1050" fill="#f8fafc"/>
  <rect x="25" y="25" width="750" height="1000" rx="16" fill="#ffffff" stroke="#93c5fd" stroke-width="2" filter="url(#cardShadow)"/>

  <!-- Top Blue Header -->
  <rect x="35" y="35" width="730" height="150" rx="12" fill="url(#orderHeaderGrad)"/>
  
  <circle cx="95" cy="110" r="38" fill="#ffffff" fill-opacity="0.12"/>
  <text x="95" y="120" font-family="'Segoe UI', Tajawal, sans-serif" font-size="30" font-weight="900" fill="#fbbf24" text-anchor="middle">TS</text>
  
  <text x="730" y="85" font-family="'Segoe UI', Tajawal, sans-serif" font-size="26" font-weight="900" fill="#ffffff" text-anchor="end">Darp — نظام التتبع والشحن</text>
  <text x="730" y="118" font-family="'Segoe UI', Tajawal, sans-serif" font-size="16" font-weight="bold" fill="#93c5fd" text-anchor="end">فاتورة شراء وحجز الطلب الأصلية (PURCHASE ORDER)</text>
  <text x="730" y="148" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" fill="#e2e8f0" text-anchor="end">وثيقة تأكيد المنتجات المحجوزة والأسعار المعتمدة من المتجر</text>

  <rect x="55" y="152" width="220" height="24" rx="6" fill="#3b82f6" fill-opacity="0.4"/>
  <text x="165" y="168" font-family="monospace" font-size="12" font-weight="bold" fill="#ffffff" text-anchor="middle">ORDER: ORD-10025</text>

  <!-- Difference Notice Banner -->
  <rect x="55" y="200" width="690" height="38" rx="8" fill="#eff6ff" stroke="#bfdbfe" stroke-width="1"/>
  <text x="725" y="224" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" font-weight="bold" fill="#1d4ed8" text-anchor="end">ℹ️ هذه هي فاتورة شراء وحجز المنتجات الأصلية (تختلف عن فاتورة وسند تسليم الطرد للعميل)</text>

  <!-- Order & Buyer Information -->
  <rect x="55" y="250" width="690" height="135" rx="10" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.5"/>
  <rect x="55" y="250" width="690" height="32" rx="10" fill="#1e3a8a" fill-opacity="0.08"/>
  <text x="725" y="272" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="900" fill="#1e3a8a" text-anchor="end">بيانات الطلب والمشتري</text>

  <text x="725" y="310" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569" text-anchor="end">اسم العميل: <tspan font-weight="bold" fill="#0f172a">عميل Darp</tspan></text>
  <text x="725" y="340" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569" text-anchor="end">رقم الهاتف: <tspan font-weight="bold" font-family="monospace" fill="#0f172a">771234567</tspan></text>
  <text x="725" y="370" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569" text-anchor="end">حساب المتجر: <tspan font-weight="bold" fill="#0f172a">متجر Darp الإلكتروني</tspan></text>

  <text x="75" y="310" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569">رقم الطلب: <tspan font-weight="bold" font-family="monospace" fill="#1d4ed8">ORD-10025</tspan></text>
  <text x="75" y="340" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569">رقم التتبع اللوجستي: <tspan font-weight="bold" font-family="monospace" fill="#1d4ed8">TS-2026-00152</tspan></text>
  <text x="75" y="370" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#475569">تاريخ الطلب: <tspan font-weight="bold" fill="#0f172a">2026-08-05</tspan></text>

  <!-- Items Table -->
  <rect x="55" y="405" width="690" height="280" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
  <rect x="55" y="405" width="690" height="38" rx="10" fill="#1e3a8a"/>
  <text x="725" y="430" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#ffffff" text-anchor="end">المنتج والوصف</text>
  <text x="450" y="430" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#ffffff" text-anchor="middle">الكمية</text>
  <text x="280" y="430" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#ffffff" text-anchor="middle">السعر الإفرادي</text>
  <text x="95" y="430" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#ffffff">الإجمالي (ر.س)</text>

  <!-- Item 1 -->
  <text x="725" y="475" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#1e293b" text-anchor="end">فستان سهرة مخملي فاخر (مطرز يدوي)</text>
  <text x="725" y="495" font-family="'Segoe UI', Tajawal, sans-serif" font-size="11" fill="#64748b" text-anchor="end">المقاس: M • اللون: كحلي ملكي</text>
  <text x="450" y="485" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#1e293b" text-anchor="middle">1</text>
  <text x="280" y="485" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#1e293b" text-anchor="middle">18,000</text>
  <text x="95" y="485" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#1e293b">18,000</text>

  <line x1="55" y1="515" x2="745" y2="515" stroke="#e2e8f0" stroke-width="1"/>

  <!-- Item 2 -->
  <text x="725" y="550" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#1e293b" text-anchor="end">ساعة يد نسائية كلاسيكية مطلية بالذهب</text>
  <text x="725" y="570" font-family="'Segoe UI', Tajawal, sans-serif" font-size="11" fill="#64748b" text-anchor="end">ماركة معتمدة • ضمان سنة ضد الماء</text>
  <text x="450" y="560" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#1e293b" text-anchor="middle">1</text>
  <text x="280" y="560" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" fill="#1e293b" text-anchor="middle">12,000</text>
  <text x="95" y="560" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="bold" fill="#1e293b">12,000</text>

  <line x1="55" y1="590" x2="745" y2="590" stroke="#e2e8f0" stroke-width="1"/>

  <!-- Total Bar -->
  <rect x="55" y="590" width="690" height="95" rx="0" fill="#f8fafc"/>
  <text x="725" y="625" font-family="'Segoe UI', Tajawal, sans-serif" font-size="14" font-weight="900" fill="#1e293b" text-anchor="end">إجمالي قيمة مشتريات الطلب: 30,000 ر.س</text>
  <text x="725" y="655" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" fill="#059669" text-anchor="end">الدفعة المقدمة (عربون مؤكد): 20,000 ر.س | المتبقي عند استلام الطرد: 10,000 ر.س</text>
  <text x="725" y="675" font-family="'Segoe UI', Tajawal, sans-serif" font-size="11" fill="#64748b" text-anchor="end">طريقة الدفع المعتمدة: حوالة مصرفية مسبقة + كاش عند التسليم</text>

  <!-- Official Stamp & Seal of Purchase -->
  <rect x="55" y="705" width="690" height="160" rx="10" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5"/>
  <text x="725" y="740" font-family="'Segoe UI', Tajawal, sans-serif" font-size="13" font-weight="900" fill="#1e3a8a" text-anchor="end">اعتماد وتجهيز الطلب لدى متجر Darp</text>
  <text x="725" y="770" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" fill="#475569" text-anchor="end">تم التحقق من المنتجات ومطابقتها للمواصفات المطلوبة وجاري شحنها إلى اليمن.</text>

  <circle cx="170" cy="785" r="45" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-dasharray="5 3"/>
  <text x="170" y="775" font-family="'Segoe UI', Tajawal, sans-serif" font-size="11" font-weight="900" fill="#2563eb" text-anchor="middle">Darp</text>
  <text x="170" y="792" font-family="'Segoe UI', Tajawal, sans-serif" font-size="11" font-weight="bold" fill="#2563eb" text-anchor="middle">طلب معتمد</text>
  <text x="170" y="808" font-family="monospace" font-size="9" fill="#2563eb" text-anchor="middle">VERIFIED</text>

  <!-- Footer -->
  <rect x="55" y="890" width="690" height="70" rx="8" fill="#1e3a8a" fill-opacity="0.05"/>
  <text x="400" y="920" font-family="'Segoe UI', Tajawal, sans-serif" font-size="12" font-weight="bold" fill="#1e3a8a" text-anchor="middle">فاتورة شراء إلكترونية صادرة من متجر Darp</text>
  <text x="400" y="942" font-family="'Segoe UI', Tajawal, sans-serif" font-size="11" fill="#64748b" text-anchor="middle">إنستغرام: top_stoer_ye@ | واتساب: 784960100 | هاتف: 781930996</text>
</svg>
`);

// Generate Default Demo Shipment
export const INITIAL_DEMO_SHIPMENTS: Shipment[] = [
  {
    id: 'ship-consolidated-8801',
    trackingNumber: 'TS-2026-8801',
    customerId: 'cust-consol-8801',
    customerName: 'Darp (شحنة مجمعة تجريبية)',
    phone: '770000000',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'الشحن الخارجي',
    currentStageNumber: 2,
    status: 'current',
    currentLocation: "Bao'an International Airport, Shenzhen",
    createdAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    updatedAt: new Date().toISOString(),
    estimatedDelivery: new Date(Date.now() + 14 * 86400000).toISOString(),
    controlMode: 'automatic',
    notes: 'شحنة مجمعة تجريبية تحتوي على طرود مشتركة لعملاء Darp مع تتبع تلقائي للمراحل',
    stages: generateDefaultStagesForShipment('Shenzhen, China', 'صنعاء، اليمن', 2, new Date(Date.now() - 3 * 86400000).toISOString()),
    additionalCustomers: [
      {
        id: 'cust-sub-8801-1',
        name: 'ريم عبدالله المذحجي',
        phone: '771122334',
        customerOrderNumber: 'ORD-8801-A',
        orderLocation: 'صنعاء - حدة',
        deliveryAddress: 'صنعاء - شارع حدة - جوار فندق شيراتون',
        shipmentSource: 'SHEIN',
        orderWebsite: 'SHEIN',
        orderDate: '2026/08/28',
        packageDetails: '3 فساتين صيفية وأطقم أنيقة + حذاء رياضي',
        itemsCount: 4,
        totalAmount: 24500,
        originalOrderPrice: 24500,
        paidAmount: 20000,
        remainingAmount: 4500,
        currentStageNumber: 2,
        currentStage: 'الشحن الخارجي',
        status: 'current',
        isDelivered: false,
        notes: 'طرد ملابس فاخرة مفحوص ومغلف بعناية فائقة',
      },
      {
        id: 'cust-sub-8801-2',
        name: 'خالد عمر الصنعاني',
        phone: '772233445',
        customerOrderNumber: 'ORD-8801-B',
        orderLocation: 'صنعاء - الستين',
        deliveryAddress: 'صنعاء - شارع الستين - عصر',
        shipmentSource: 'Temu',
        orderWebsite: 'Temu',
        orderDate: '2026/08/29',
        packageDetails: 'إلكترونيات ذكية ومستلزمات منزلية',
        itemsCount: 6,
        totalAmount: 18200,
        originalOrderPrice: 18200,
        paidAmount: 15000,
        remainingAmount: 3200,
        currentStageNumber: 2,
        currentStage: 'الشحن الخارجي',
        status: 'current',
        isDelivered: false,
        notes: 'إلكترونيات مغلفة بفقاعات حماية ضد الصدمات',
      },
      {
        id: 'cust-sub-8801-3',
        name: 'أروى حميد الذماري',
        phone: '773344556',
        customerOrderNumber: 'ORD-8801-C',
        orderLocation: 'ذمار - وسط المدينة',
        deliveryAddress: 'ذمار - شارع المعارض',
        shipmentSource: 'AliExpress',
        orderWebsite: 'AliExpress',
        orderDate: '2026/08/30',
        packageDetails: 'ساعات يد نسائية وإكسسوارات مطلية',
        itemsCount: 3,
        totalAmount: 12000,
        originalOrderPrice: 12000,
        paidAmount: 12000,
        remainingAmount: 0,
        currentStageNumber: 2,
        currentStage: 'الشحن الخارجي',
        status: 'current',
        isDelivered: false,
        notes: 'تم الدفع بالكامل عبر الكريمي',
      },
    ],
  },
  {
    id: 'ship-auto-test-2026',
    trackingNumber: 'TS-AUTO-2026',
    customerId: 'cust-auto-001',
    customerName: 'عميل اختبار التحديث التلقائي',
    phone: '771234567',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'تجهيز الطلب',
    currentStageNumber: 1,
    status: 'current',
    currentLocation: 'Shenzhen, China',
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    updatedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    estimatedDelivery: new Date(Date.now() + 17 * 86400000).toISOString(),
    controlMode: 'automatic',
    notes: 'شحنة تجريبية لاختبار انتقال المراحل التلقائي عند انتهاء المدة الزمنية',
    stages: generateDefaultStagesForShipment('Shenzhen, China', 'صنعاء، اليمن', 1, new Date(Date.now() - 2 * 86400000).toISOString()),
  },
  {
    id: 'ship-test-0904',
    trackingNumber: 'TS-26-0904-0001',
    customerId: 'cust-test-001',
    customerName: 'عميل اختبار النظام',
    phone: '771234567',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'تجهيز الطلب',
    currentStageNumber: 1,
    status: 'current',
    currentLocation: 'Shenzhen, China',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    estimatedDelivery: new Date(Date.now() + 19 * 86400000).toISOString(),
    controlMode: 'manual',
    notes: 'شحنة اختبار الجودة والمراحل TS-26-0904-0001',
    stages: generateDefaultStagesForShipment('Shenzhen, China', 'صنعاء، اليمن', 1, new Date().toISOString()),
  },
  {
    id: 'ship-001',
    trackingNumber: 'TS-2026-00125',
    customerId: 'cust-001',
    customerName: 'عميل Darp',
    phone: '771234567',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'الوصول إلى الرياض',
    currentStageNumber: 3,
    status: 'current',
    currentLocation: 'مطار الملك خالد الدولي، الرياض',
    createdAt: '2026-08-26T08:00:00.000Z',
    updatedAt: '2026-08-31T15:30:00.000Z',
    estimatedDelivery: '2026-09-11T18:00:00.000Z',
    controlMode: 'automatic',
    notes: 'شحنة إلكترونيات ممتازة - تغليف فاخر مخصص',
    orderNumber: 'ORD-10042',
    totalAmount: 45000,
    paidAmount: 45000,
    orderInvoiceUrl: SAMPLE_ORDER_INVOICE_IMAGE,
    orderInvoiceFileType: 'image',
    orderInvoiceFileName: 'فاتورة-شراء-الطلب-ORD-10042.png',
    orderInvoiceUploadedAt: '2026-08-26T08:30:00.000Z',
    orderInvoiceNotes: 'فاتورة شراء المنتجات الأصلية المحجوزة لدى متجر Darp',
    stages: [
      {
        stageNumber: 1,
        stageName: 'تجهيز الطلب',
        icon: 'Package',
        status: 'completed',
        description: 'تم تجهيز الطلب وفحصه في مستودع شنتشن',
        startedAt: '2026-08-26T08:00:00.000Z',
        completedAt: '2026-08-27T09:00:00.000Z',
        estimatedAt: '2026-08-27T08:00:00.000Z',
        location: 'Shenzhen, China',
        durationDays: 1,
      },
      {
        stageNumber: 2,
        stageName: 'الشحن الخارجي',
        icon: 'Plane',
        status: 'completed',
        description: 'غادرت الشحنة الصين على متن الرحلة الجوية SV-882',
        startedAt: '2026-08-27T09:00:00.000Z',
        completedAt: '2026-08-31T14:30:00.000Z',
        estimatedAt: '2026-09-01T09:00:00.000Z',
        location: "Bao'an Airport, Shenzhen",
        durationDays: 5,
      },
      {
        stageNumber: 3,
        stageName: 'الوصول إلى الرياض',
        icon: 'PlaneLanding',
        status: 'current',
        description: 'وصلت الشحنة بنجاح إلى مطار الملك خالد الدولي وجاري تفريغ الحاويات',
        startedAt: '2026-08-31T14:30:00.000Z',
        completedAt: null,
        estimatedAt: '2026-09-02T18:00:00.000Z',
        location: 'مطار الملك خالد الدولي، الرياض',
        durationDays: 2,
      },
      {
        stageNumber: 4,
        stageName: 'التخليص الجمركي',
        icon: 'ShieldCheck',
        status: 'pending',
        description: 'إجراءات التدقيق والتخليص الجمركي المسبق',
        startedAt: null,
        completedAt: null,
        estimatedAt: '2026-09-04T18:00:00.000Z',
        location: 'جمارك مطار الرياض',
        durationDays: 2,
      },
      {
        stageNumber: 5,
        stageName: 'الاستلام في السعودية',
        icon: 'Building2',
        status: 'pending',
        description: 'الاستلام في مستودع الشحن بالرياض والتحضير للنقل البري',
        startedAt: null,
        completedAt: null,
        estimatedAt: '2026-09-07T18:00:00.000Z',
        location: 'مستودع التوزيع، الرياض',
        durationDays: 3,
      },
      {
        stageNumber: 6,
        stageName: 'الشحن إلى اليمن',
        icon: 'Truck',
        status: 'pending',
        description: 'انطلاق رحلة الشحن البري وعبور منفذ الوديعة الحدودي إلى اليمن',
        startedAt: null,
        completedAt: null,
        estimatedAt: '2026-09-10T18:00:00.000Z',
        location: 'منفذ الوديعة البري الحدودي',
        durationDays: 3,
      },
      {
        stageNumber: 7,
        stageName: 'الفرز والتجهيز',
        icon: 'Boxes',
        status: 'pending',
        description: 'فرز الشحنة وتجهيزها في المركز اللوجستي',
        startedAt: null,
        completedAt: null,
        estimatedAt: '2026-09-12T18:00:00.000Z',
        location: '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن',
        durationDays: 2,
      },
      {
        stageNumber: 8,
        stageName: 'التوصيل إلى العميل',
        icon: 'Bike',
        status: 'pending',
        description: 'تسليم الشحنة بواسطة مندوب Darp المعتمد',
        startedAt: null,
        completedAt: null,
        estimatedAt: '2026-09-13T18:00:00.000Z',
        location: '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن',
        durationDays: 1,
      },
    ],
  },
  {
    id: 'ship-002',
    trackingNumber: 'TS-2026-00131',
    customerId: 'cust-001',
    customerName: 'عميل Darp',
    phone: '771234567',
    origin: 'Guangzhou, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'التخليص الجمركي',
    currentStageNumber: 4,
    status: 'delayed',
    currentLocation: 'جمارك مطار الرياض',
    createdAt: '2026-08-18T10:00:00.000Z',
    updatedAt: '2026-08-31T12:00:00.000Z',
    estimatedDelivery: '2026-09-06T18:00:00.000Z',
    controlMode: 'manual',
    notes: 'تأخير مؤقت بسبب فحص إضافي بالجمارك - جاري المتابعة العاجلة',
    stages: generateDefaultStagesForShipment('Guangzhou, China', 'صنعاء، اليمن', 4, '2026-08-18T10:00:00.000Z'),
  },
  {
    id: 'ship-003',
    trackingNumber: 'TS-2026-00147',
    customerId: 'cust-001',
    customerName: 'عميل Darp',
    phone: '771234567',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'الشحن إلى اليمن',
    currentStageNumber: 6,
    status: 'current',
    currentLocation: 'منفذ الوديعة البري الحدودي',
    createdAt: '2026-08-15T09:00:00.000Z',
    updatedAt: '2026-08-31T14:00:00.000Z',
    estimatedDelivery: '2026-09-04T18:00:00.000Z',
    controlMode: 'automatic',
    notes: 'شحنة في مسار النقل البري السريع',
    stages: generateDefaultStagesForShipment('Shenzhen, China', 'صنعاء، اليمن', 6, '2026-08-15T09:00:00.000Z'),
  },
  {
    id: 'ship-004',
    trackingNumber: 'TS-2026-00152',
    customerId: 'cust-001',
    customerName: 'عميل Darp',
    phone: '771234567',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'التوصيل إلى العميل',
    currentStageNumber: 8,
    status: 'completed',
    currentLocation: '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن',
    createdAt: '2026-08-05T09:00:00.000Z',
    updatedAt: '2026-08-20T17:00:00.000Z',
    estimatedDelivery: '2026-08-20T18:00:00.000Z',
    controlMode: 'manual',
    notes: 'تم التسليم بنجاح مع توقيع العميل',
    deliveryInvoiceId: 'INV-2026-0820-001',
    deliveryDate: '2026-08-20T17:00:00.000Z',
    orderLocation: 'صنعاء - معين',
    orderNumber: 'ORD-10025',
    totalAmount: 30000,
    paidAmount: 20000,
    remainingAmount: 10000,
    deliveryInvoiceImage: SAMPLE_DELIVERY_INVOICE_IMAGE,
    proofOfDeliveryImage: SAMPLE_DELIVERY_INVOICE_IMAGE,
    orderInvoiceUrl: SAMPLE_ORDER_INVOICE_IMAGE,
    orderInvoiceFileType: 'image',
    orderInvoiceFileName: 'فاتورة-شراء-الطلب-ORD-10025.png',
    orderInvoiceUploadedAt: '2026-08-05T09:30:00.000Z',
    orderInvoiceNotes: 'فاتورة شراء معتمدة ومطابقة لمحتويات الشحنة',
    stages: generateCompletedStagesForShipment('Shenzhen, China', 'صنعاء، اليمن', '2026-08-05T09:00:00.000Z'),
  },
  {
    id: 'ship-005',
    trackingNumber: 'TS-2026-00188',
    customerId: 'cust-002',
    customerName: 'محمد أحمد السعيد',
    phone: '0555123456',
    origin: 'Guangzhou, China',
    destination: 'عدن، اليمن',
    currentStage: 'التخليص الجمركي',
    currentStageNumber: 4,
    status: 'current',
    currentLocation: 'جمارك مطار الرياض',
    createdAt: '2026-08-20T10:00:00.000Z',
    updatedAt: '2026-08-30T11:00:00.000Z',
    estimatedDelivery: '2026-09-08T18:00:00.000Z',
    controlMode: 'automatic',
    notes: 'شحنة ملابس وإكسسوارات',
    stages: generateDefaultStagesForShipment('Guangzhou, China', 'عدن، اليمن', 4, '2026-08-20T10:00:00.000Z'),
  },
  {
    id: 'ship-006',
    trackingNumber: 'TS-2026-00099',
    customerId: 'cust-003',
    customerName: 'سارة خالد المنصوري',
    phone: '0567890123',
    origin: 'Shenzhen, China',
    destination: 'صنعاء، اليمن',
    currentStage: 'التوصيل إلى العميل',
    currentStageNumber: 8,
    status: 'completed',
    currentLocation: '85W9+HHC قاعة قصر العامرية، مديرية معين، صنعاء، شارع الستين - عصر - جوار ال حسين للحديد - خلف، صنعاء، اليمن',
    createdAt: '2026-08-10T09:00:00.000Z',
    updatedAt: '2026-08-25T17:00:00.000Z',
    estimatedDelivery: '2026-08-25T18:00:00.000Z',
    controlMode: 'manual',
    notes: 'تم التسليم بنجاح مع توقيع العميل',
    stages: generateCompletedStagesForShipment('Shenzhen, China', 'صنعاء، اليمن', '2026-08-10T09:00:00.000Z'),
  }
];

export const INITIAL_DEMO_EVENTS: ShipmentEvent[] = [
  {
    id: 'evt-001',
    shipmentId: 'ship-001',
    type: 'creation',
    title: 'تم إنشاء بوليصة الشحن',
    description: 'تم تسجيل الشحنة رقم TS-2026-00125 في نظام Darp وتجهيز الباركود',
    stage: 'تجهيز الطلب',
    createdAt: '2026-08-26T08:00:00.000Z',
    createdBy: 'نظام Darp',
  },
  {
    id: 'evt-002',
    shipmentId: 'ship-001',
    type: 'stage_change',
    title: 'اكتمال تجهيز وفحص الطرد',
    description: 'تم فحص جودة المنتجات والتغليف المقوى في مستودع شنتشن',
    stage: 'تجهيز الطلب',
    createdAt: '2026-08-27T09:00:00.000Z',
    createdBy: 'فريق التجهيز - شنتشن',
  },
  {
    id: 'evt-003',
    shipmentId: 'ship-001',
    type: 'stage_change',
    title: 'غادرت الشحنة الصين',
    description: 'تم تسليم الشحنة للخطوط الجوية وأقلعت الرحلة الجوية من مطار باوان الدولي',
    stage: 'الشحن الخارجي',
    createdAt: '2026-08-29T20:20:00.000Z',
    createdBy: 'النظام اللوجستي الدولي',
  },
  {
    id: 'evt-004',
    shipmentId: 'ship-001',
    type: 'stage_change',
    title: 'وصلت الشحنة إلى الرياض',
    description: 'هبطت الرحلة الجوية في مطار الملك خالد الدولي بالرياض وتم تفريغ الشحنة بأمان',
    stage: 'الوصول إلى الرياض',
    createdAt: '2026-08-31T18:30:00.000Z',
    createdBy: 'فريق الاستقبال - مطار الرياض',
  },
];

export const INITIAL_DEMO_NOTIFICATIONS: ShipmentNotification[] = [
  {
    id: 'notif-001',
    shipmentId: 'ship-001',
    trackingNumber: 'TS-2026-00125',
    title: '🔄 تحديث شحنتك',
    message: 'وصلت شحنتك إلى الرياض بنجاح وهي الآن في مطار الملك خالد الدولي.',
    type: 'stage_change',
    createdAt: '2026-08-31T18:35:00.000Z',
    isRead: false,
    notificationKey: 'ship-001-stage-3-started',
  },
  {
    id: 'notif-002',
    shipmentId: 'ship-001',
    trackingNumber: 'TS-2026-00125',
    title: '✈️ مغادرة الشحنة',
    message: 'غادرت شحنتك مطار شنتشن وهي في طريقها إلى المملكة العربية السعودية.',
    type: 'stage_change',
    createdAt: '2026-08-29T20:25:00.000Z',
    isRead: true,
    notificationKey: 'ship-001-stage-2-started',
  },
  {
    id: 'notif-003',
    shipmentId: 'ship-001',
    trackingNumber: 'TS-2026-00125',
    title: '📦 بدء معالجة الشحنة',
    message: 'تم استلام طلبك وبدء تجهيز الشحنة في مستودع Darp الرئيسي.',
    type: 'stage_change',
    createdAt: '2026-08-26T08:15:00.000Z',
    isRead: true,
    notificationKey: 'ship-001-stage-1-started',
  },
];

export function generateDefaultStagesForShipment(
  origin: string,
  destination: string,
  currentStageNum: number = 1,
  startDateStr?: string,
  customDurations?: { [key: number]: number }
): ShipmentStage[] {
  const baseTime = startDateStr ? new Date(startDateStr).getTime() : Date.now();
  let cumulativeDays = 0;

  return DEFAULT_STAGE_CONFIG.map((conf) => {
    const durationDays = customDurations?.[conf.stageNumber] ?? conf.durationDays;
    const stageStart = new Date(baseTime + cumulativeDays * 86400000);
    cumulativeDays += durationDays;
    const stageEnd = new Date(baseTime + cumulativeDays * 86400000);

    let status: Shipment['status'] = 'pending';
    let startedAt: string | null = null;
    let completedAt: string | null = null;
    const estimatedAt: string = stageEnd.toISOString();

    if (conf.stageNumber < currentStageNum) {
      status = 'completed';
      startedAt = stageStart.toISOString();
      completedAt = stageEnd.toISOString();
    } else if (conf.stageNumber === currentStageNum) {
      status = 'current';
      startedAt = stageStart.toISOString();
      completedAt = null;
    } else {
      status = 'pending';
      startedAt = null;
      completedAt = null;
    }

    return {
      stageNumber: conf.stageNumber,
      stageName: conf.stageName,
      icon: conf.icon,
      status,
      description: conf.description,
      startedAt,
      completedAt,
      estimatedAt,
      location:
        conf.stageNumber === 1
          ? origin
          : conf.stageNumber === 7 || conf.stageNumber === 8
          ? conf.location
          : conf.location,
      durationDays,
    };
  });
}

export function generateCompletedStagesForShipment(
  origin: string,
  destination: string,
  startDateStr: string
): ShipmentStage[] {
  const baseTime = new Date(startDateStr).getTime();
  let cumulativeDays = 0;

  return DEFAULT_STAGE_CONFIG.map((conf) => {
    const stageStart = new Date(baseTime + cumulativeDays * 86400000);
    cumulativeDays += conf.durationDays;
    const stageEnd = new Date(baseTime + cumulativeDays * 86400000);

    return {
      stageNumber: conf.stageNumber,
      stageName: conf.stageName,
      icon: conf.icon,
      status: 'completed',
      description: conf.description,
      startedAt: stageStart.toISOString(),
      completedAt: stageEnd.toISOString(),
      estimatedAt: stageEnd.toISOString(),
      location:
        conf.stageNumber === 1
          ? origin
          : conf.stageNumber === 7 || conf.stageNumber === 8
          ? conf.location
          : conf.location,
      durationDays: conf.durationDays,
    };
  });
}

export const DEFAULT_DELIVERY_AGENTS: DeliveryAgent[] = [
  {
    id: 'agent-01',
    name: 'أسامة السعيدي',
    phone: '775210943',
    vehicle: 'دراجة نارية / تويوتا',
    notes: 'مندوب التوصيل السريع - صنعاء',
  },
  {
    id: 'agent-02',
    name: 'محمد الخولاني',
    phone: '771234567',
    vehicle: 'فان توزيع مغلق',
    notes: 'مندوب التوصيل - عدن وباقي المحافظات',
  },
  {
    id: 'agent-03',
    name: 'أحمد الرازحي',
    phone: '784960100',
    vehicle: 'دراجة نارية',
    notes: 'مندوب التوصيل المركزي',
  },
];

export const INITIAL_DEMO_INVOICES: DeliveryInvoice[] = [
  {
    id: 'inv-demo-001',
    deliveryInvoiceId: 'inv-demo-001',
    customerId: 'cust-001',
    orderId: 'ORD-10025',
    shipmentId: 'ship-004',
    trackingNumber: 'TS-2026-00152',
    invoiceNumber: 'INV-2026-0820-001',
    customerName: 'عميل Darp',
    customerPhone: '771234567',
    customerAddress: 'صنعاء، مديرية معين، شارع الستين - عصر',
    agentId: 'agent-01',
    agentName: 'أسامة السعيدي',
    agentPhone: '775210943',
    recipientName: 'عميل Darp',
    recipientPhone: '771234567',
    orderDate: '2026-08-05',
    orderLocation: 'صنعاء - معين',
    itemsCount: 3,
    totalAmount: 30000,
    paidAmount: 20000,
    remainingAmount: 10000,
    deliveryFee: 1500,
    paymentMethod: 'wallet',
    paymentReference: 'TX-984210-KURAIMI',
    paymentStatus: 'partial',
    deliveryDate: '2026-08-20T17:00:00.000Z',
    deliveryStatus: 'delivered',
    proofPhoto: SAMPLE_DELIVERY_INVOICE_IMAGE,
    proofUrl: SAMPLE_DELIVERY_INVOICE_IMAGE,
    notes: 'تم استلام وتفتيش الطرد بالكامل والدفع الجزئي عبر محفظة الكريمي والمتبقي 10,000 ريال',
    createdAt: '2026-08-20T17:00:00.000Z',
    createdBy: 'أسامة السعيدي',
  },
];

export const INITIAL_DEMO_POINTS_LEDGER: PointsLedgerEntry[] = [
  {
    id: 'ledger-demo-001',
    customerId: 'cust-001',
    customerPhone: '771234567',
    customerName: 'عميل Darp',
    type: 'first_order_bonus',
    points: 100,
    status: 'available',
    source: 'system',
    description: 'مكافأة أول طلب ترحيبي في Darp 🎁',
    createdAt: '2026-08-01T10:00:00.000Z',
    createdBy: 'system',
    referenceId: 'welcome-cust-001',
  },
  {
    id: 'ledger-demo-002',
    customerId: 'cust-001',
    customerPhone: '771234567',
    customerName: 'عميل Darp',
    type: 'delivery_reward',
    points: 100,
    status: 'available',
    source: 'shipment',
    shipmentId: 'ship-004',
    trackingNumber: 'TS-2026-00152',
    description: 'مكافأة استلام الشحنة رقم TS-2026-00152',
    referenceId: 'delivery-reward-ship-004',
    createdAt: '2026-08-20T17:05:00.000Z',
    createdBy: 'system',
  },
  {
    id: 'ledger-demo-004',
    customerId: 'cust-001',
    customerPhone: '771234567',
    customerName: 'عميل Darp',
    type: 'referral_inviter_bonus',
    points: 300,
    status: 'available',
    source: 'referral',
    description: 'مكافأة دعوة صديقة واستلامها لأول طلب بنجاح 👥',
    createdAt: '2026-08-25T14:00:00.000Z',
    createdBy: 'system',
  },
  {
    id: 'ledger-demo-005',
    customerId: 'cust-001',
    customerPhone: '771234567',
    customerName: 'عميل Darp',
    type: 'social_share',
    points: 30,
    status: 'available',
    source: 'share',
    description: 'مشاركة رابط متجر Darp مع الأصدقاء',
    createdAt: '2026-08-26T09:15:00.000Z',
    createdBy: 'customer',
  },
];

export const INITIAL_DEMO_REDEMPTIONS: RewardRedemption[] = [
  {
    id: 'red-demo-001',
    rewardId: 'rew-500',
    rewardTitle: 'قسيمة خصم 500 ريال يمني',
    customerId: 'cust-001',
    customerPhone: '771234567',
    customerName: 'عميل Darp',
    pointsSpent: 500,
    voucherCode: 'TOP-REW-5001XY',
    discountValue: 500,
    status: 'active',
    createdAt: '2026-08-27T10:00:00.000Z',
  },
];

export const INITIAL_DEMO_REFERRALS: CustomerReferral[] = [
  {
    id: 'ref-demo-001',
    referrerCustomerId: 'cust-001',
    referrerPhone: '771234567',
    referrerName: 'عميل Darp',
    referrerCode: 'TOP-123456',
    referredCustomerId: 'cust-002',
    referredPhone: '0555123456',
    referredName: 'محمد أحمد السعيد',
    status: 'rewarded',
    rewardPointsGivenToReferrer: 300,
    rewardPointsGivenToReferred: 100,
    firstShipmentId: 'ship-002',
    firstShipmentTracking: 'TS-2026-00188',
    createdAt: '2026-08-15T10:00:00.000Z',
    deliveredAt: '2026-08-20T10:00:00.000Z',
    rewardedAt: '2026-08-20T10:05:00.000Z',
  },
];

