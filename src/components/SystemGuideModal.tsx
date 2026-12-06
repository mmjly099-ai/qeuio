import React, { useState } from 'react';
import {
  BookOpen,
  X,
  Search,
  Package,
  Truck,
  CheckCircle2,
  MapPin,
  Sparkles,
  Zap,
  Phone,
  MessageSquare,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  FileText,
  Receipt,
  Smartphone,
  Clock,
  ShieldCheck,
  Instagram,
  Copy,
  Check,
  Plane,
  Building2,
  Calendar,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { StoreSettings } from '../types';
import { DEFAULT_STAGE_CONFIG } from '../data/initialData';
import { getStageIconComponent, getStageEmoji } from '../utils/stageIcons';
import { copyToClipboard } from '../utils/siteUrl';

interface SystemGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings?: StoreSettings | null;
}

type GuideTab = 'tracking' | 'stages' | 'invoices' | 'expedite' | 'faq';

export const SystemGuideModal: React.FC<SystemGuideModalProps> = ({
  isOpen,
  onClose,
  settings,
}) => {
  const [activeTab, setActiveTab] = useState<GuideTab>('tracking');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>('faq-1');
  const [copiedDemoTracking, setCopiedDemoTracking] = useState(false);

  if (!isOpen) return null;

  const handleCopyDemo = () => {
    copyToClipboard('TS202688921');
    setCopiedDemoTracking(true);
    setTimeout(() => setCopiedDemoTracking(false), 2000);
  };

  const handleWhatsapp = () => {
    const rawNumber = (settings?.whatsappNumber || '784960100').replace(/[^0-9]/g, '');
    const intlNumber = rawNumber.startsWith('967') ? rawNumber : `967${rawNumber.replace(/^0+/, '')}`;
    const text = encodeURIComponent('مرحباً خدمة عملاء Darp، أود الاستفسار بخصوص شحنتي.');
    window.open(`https://wa.me/${intlNumber}?text=${text}`, '_blank');
  };

  const handleCall = () => {
    const rawPhone = settings?.phoneNumber || '781930996';
    window.location.href = `tel:${rawPhone}`;
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="w-full max-w-3xl bg-[#F8FAFC] dark:bg-[#0E1A35] rounded-3xl shadow-2xl overflow-hidden border border-slate-300 dark:border-[#C5A059]/40 flex flex-col max-h-[92dvh] transition-colors"
        >
          {/* Header */}
          <div className="p-4 sm:p-6 bg-gradient-to-r from-[#1A3668] via-[#162D58] to-[#0E1A35] text-white flex items-center justify-between border-b border-[#C5A059]/30 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-72 h-72 bg-[#C5A059]/15 rounded-full blur-3xl pointer-events-none" />

            <div className="flex items-center gap-3.5 relative z-10">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#C5A059] to-[#99732B] flex items-center justify-center text-[#1A3668] font-black shadow-lg">
                <BookOpen className="w-6 h-6 text-[#1A3668]" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-black text-white">
                    دليل استخدام وتتبع الشحنات للعملاء
                  </h2>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-[#C5A059] text-[#1A3668]">
                    Darp
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  دليلك الإرشادي السهل لمعرفة طريقة التتبع ومراحل وصول طلبك حتى باب بيتك
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer relative z-10"
              title="إغلاق الدليل"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Bar / Tabs */}
          <div className="p-2 sm:p-3 bg-slate-100 dark:bg-[#0B132B] border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs font-bold">
            {[
              { id: 'tracking', label: 'كيف أتتبع شحنتي؟', icon: Search },
              { id: 'stages', label: 'مراحل التوصيل الـ 8', icon: Truck },
              { id: 'invoices', label: 'الفواتير وإثبات التسليم', icon: Receipt },
              { id: 'expedite', label: 'الشحن المستعجل والمكافآت', icon: Zap },
              { id: 'faq', label: 'الأسئلة الشائعة والدعم', icon: HelpCircle },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as GuideTab)}
                  className={`px-3 sm:px-4 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                    isActive
                      ? 'bg-[#1A3668] text-[#C5A059] shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#132240]'
                  }`}
                >
                  <Icon className="w-4 h-4 text-[#C5A059]" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Body Content */}
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 text-right">
            
            {/* TAB 1: HOW TO TRACK */}
            {activeTab === 'tracking' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Search className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-emerald-950 dark:text-emerald-200">
                      طريقتان سهلتان لتتبع مشترياتك في Darp
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      صممنا لك نظام تتبع ذكي يتيح لك معرفة موقع وحالة طردك في أي ثانية برقم الشحنة أو برقم هاتفك المسجل.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Way 1: By Tracking Number */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-2xs">
                    <div className="flex items-center gap-2 text-[#1A3668] dark:text-[#E6C275] font-black text-xs">
                      <div className="w-6 h-6 rounded-lg bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold text-xs">
                        1
                      </div>
                      <span>التتبع المباشر برقم الشحنة (بوليصة التتبع)</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      عند شحن طلبك، نرسل لك كود تتبع خاص بطردك (مثال: <span className="font-mono font-bold text-[#1A3668] dark:text-[#E6C275]" dir="ltr">TS202688921</span>).
                    </p>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                      <span className="font-bold text-[#1A3668] dark:text-white block">خطوات التتبع:</span>
                      <p>1. أدخل رقم الشحنة في حقل البحث بالصفحة الرئيسية.</p>
                      <p>2. أدخل رقم هاتفك للتحقق من هويتك كعميل وحماية خصوصية طردك.</p>
                      <p>3. اضغط على زر "تتبع الشحنة وعرض التفاصيل".</p>
                    </div>
                  </div>

                  {/* Way 2: By Phone / My Shipments */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2.5 shadow-2xs">
                    <div className="flex items-center gap-2 text-[#1A3668] dark:text-[#E6C275] font-black text-xs">
                      <div className="w-6 h-6 rounded-lg bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-bold text-xs">
                        2
                      </div>
                      <span>عرض جميع شحناتك برقم الهاتف (شحناتي)</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      إذا كان لديك عدة طلبات أو نسيت رقم البوليصة، يمكنك استخدام ميزة <strong className="text-[#1A3668] dark:text-white">"شحناتي"</strong>:
                    </p>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
                      <span className="font-bold text-[#1A3668] dark:text-white block">طريقة الاستخدام:</span>
                      <p>1. اختر خيار "البحث برقم الهاتف فقط" أو ادخل تبويب "شحناتي".</p>
                      <p>2. اكتب رقم هاتفك المسجل (مثلاً: 770000000 أو 780000000).</p>
                      <p>3. ستظهر لك فورياً قائمة بكافة طلباتك السابقة والحالية دون الحاجة لأي كلمة مرور!</p>
                    </div>
                  </div>

                  {/* Additional Note: Multi-customer Shipments */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2 text-xs md:col-span-2">
                    <h4 className="font-black text-[#1A3668] dark:text-[#E6C275] flex items-center gap-2">
                      <Package className="w-4 h-4 text-[#C5A059]" />
                      <span>ماذا إذا كانت شحنتي ضمن بوليصة مجمعة؟</span>
                    </h4>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                      في حال كانت مشترياتك مشحونة ضمن طرد جماعي مجمع مع عملاء آخرين، سيتعرف النظام تلقائياً على رقم هاتفك وسيعرض لك تفاصيل طردك الخاص والمرحلة الخاصة به بشكل مستقل وبكل دقة!
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: THE 8 STAGES EXPLAINED */}
            {activeTab === 'stages' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-[#1A3668]/10 dark:bg-[#C5A059]/10 border border-[#C5A059]/30 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-[#1A3668] dark:text-[#E6C275]">
                      رحلة طردك عبر المراحل الـ 8 من الصين إلى باب بيتك
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      يمر طلبك بـ 8 محطات دقيقة لتضمن لك Darp وصول مشترياتك بأعلى درجات الأمان والسرعة:
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {DEFAULT_STAGE_CONFIG.map((st) => {
                    const StageIcon = getStageIconComponent(st.icon, st.stageNumber);
                    const emoji = getStageEmoji(st.stageNumber, st.icon);
                    return (
                      <div
                        key={st.stageNumber}
                        className="p-3.5 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shadow-2xs hover:border-[#C5A059] transition-all"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-10 h-10 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0 relative border border-[#C5A059]/30">
                            <StageIcon className="w-5 h-5" />
                            <span className="absolute -bottom-1 -right-1 text-xs">{emoji}</span>
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black text-[#1A3668] dark:text-white">
                                {st.stageNumber}. {st.stageName}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#C5A059]/15 text-[#1A3668] dark:text-[#E6C275]">
                                📍 {st.location}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                              {st.description}
                            </p>
                          </div>
                        </div>

                        <div className="text-left shrink-0">
                          <span className="text-[10px] text-slate-400 font-bold block">الوقت التقديري:</span>
                          <span className="text-xs font-black font-mono text-[#C5A059]">
                            {st.durationDays} أيام
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 3: INVOICES & PROOF OF DELIVERY */}
            {activeTab === 'invoices' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/40 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-blue-950 dark:text-blue-200">
                      معاينة وتحميل فواتير الشراء وإثباتات التسليم الرسمية
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      نوفر لك الشفافية التامة؛ حيث يمكنك عرض وطباعة فواتير مشترياتك وإثبات التسليم بضغطة زر:
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 text-[#1A3668] dark:text-white font-black">
                      <FileText className="w-4 h-4 text-[#C5A059]" />
                      <span>فاتورة الشراء الأصلية للطلب</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                      ستجد في صفحة تفاصيل الشحنة بطاقة خاصة بفاتورة طلبك من المتجر (SHEIN أو Temu أو غيرها)، يمكنك معاينتها بجودة عالية أو تنزيلها كملف PDF رسمي.
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 text-[#1A3668] dark:text-white font-black">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      <span>إثبات التسليم (Proof of Delivery)</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                      عند استلامك للطرد من المندوب، يتم توثيق التسليم بإشعار رسمي وصورة إثبات استلامك يمكنك الاحتفاظ بها في أي وقت.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: VIP EXPEDITE & LOYALTY REWARDS */}
            {activeTab === 'expedite' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center shrink-0">
                    <Zap className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-amber-950 dark:text-amber-200">
                      خدمة الشحن المستعجل (VIP) ونقاط الولاء
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      مميزات حصرية لعملاء متجر Darp لتسريع شحناتك وكسب مكافآت مستمرة:
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 text-xs">
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 text-[#1A3668] dark:text-white font-black">
                      <Zap className="w-4 h-4 text-[#C5A059]" />
                      <span>طلب شحن مستعجل (VIP Expedited)</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                      إذا كان لديك مناسبة عاجلة (زواج، مناسبة خاصة، أو سفر)، يمكنك الضغط على زر <strong className="text-[#C5A059]">"طلب استعجال الشحنة"</strong> في صفحة تتبع شحنتك، وسيقوم فريق العمليات بمنح طردك أولوية قصوى في الشحن والتخليص والتوصيل!
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: FAQS & CONTACT */}
            {activeTab === 'faq' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-100 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
                    <HelpCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-[#1A3668] dark:text-[#E6C275]">
                      الأسئلة الشائعة وتواصل العملاء
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      إجابات سريعة ومباشرة على أكثر تساؤلات العملاء شيوعاً:
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {[
                    {
                      id: 'faq-1',
                      q: 'كيف أعرف رقم الشحنة الخاص بي؟',
                      a: 'يتم إرسال رقم الشحنة (مثال: TS-2026-00125 أو TS202688921) فور تجهيز طردك وشحنه عبر رسالة واتساب أو رسالة نصية SMS، كما يظهر في فاتورة الشراء الإلكترونية، أو يمكنك إدخال رقم هاتفك فقط في تبويب "شحناتي" وستظهر جميع شحناتك فوراً.',
                    },
                    {
                      id: 'faq-2',
                      q: 'كم يستغرق وصول الشحنة حتى استلامها في اليمن؟',
                      a: 'يستغرق الشحن الدولي من المصدر (الصين) إلى السعودية ثم اليمن في المتوسط بين 12 إلى 18 يوماً، تشمل الشحن الجوي والتخليص الجمركي والنقل البري والتوصيل النهائي لباب منزلك.',
                    },
                    {
                      id: 'faq-3',
                      q: 'ماذا تعني حالة "التخليص الجمركي"؟',
                      a: 'مرحلة التخليص الجمركي تعني أن الشحنة تخضع للإجراءات النظامية الرسمية وفحص المطابقة والبيان الجمركي في المطار، وتستغرق عادة من يوم إلى يومين عمل.',
                    },
                    {
                      id: 'faq-4',
                      q: 'ماذا أفعل إذا ظهر لي تنبيه "يوجد تأخير لوجستي"؟',
                      a: 'قد يحدث تأخير طفيف نتيجة فترات المواسم والأعياد أو تدقيق الجمارك أو إجراءات الطيران. فريقنا يتابع كل طرد على مدار الساعة ونعمل على تسريع وصولها، ويمكنك التواصل مع خدمة العملاء في أي وقت للتأكيد.',
                    },
                    {
                      id: 'faq-5',
                      q: 'متى يتواصل معي المندوب لتسليم الطلب؟',
                      a: 'بمجرد وصول الشحنة إلى المرحلة 8 (التسليم النهائي للعميل)، سيتواصل معك مندوب Darp المعتمد هاتفياً أو عبر الواتساب لتأكيد العنوان والوقت المناسب لتسليم الطلب إلى باب بيتك.',
                    },
                  ].map((faq) => {
                    const isOpen = expandedFaqId === faq.id;
                    return (
                      <div
                        key={faq.id}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#132240] overflow-hidden transition-all shadow-2xs"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedFaqId(isOpen ? null : faq.id)}
                          className="w-full p-4 flex items-center justify-between gap-3 text-right text-xs font-black text-[#1A3668] dark:text-white cursor-pointer hover:bg-slate-50 dark:hover:bg-[#0B132B]/50 transition-colors"
                        >
                          <span>{faq.q}</span>
                          {isOpen ? <ChevronUp className="w-4 h-4 text-[#C5A059]" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                        </button>
                        {isOpen && (
                          <div className="p-4 pt-0 text-xs text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-[#0B132B]/30">
                            {faq.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Direct Contact Buttons */}
                <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-black text-[#1A3668] dark:text-white">
                      لديك استفسار حول شحنتك أو موقع التسليم؟
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      فريق خدمة عملاء Darp في خدمتك يومياً
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleWhatsapp}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>واتساب خدمة العملاء</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCall}
                      className="px-4 py-2 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors border border-[#C5A059]"
                    >
                      <Phone className="w-4 h-4 text-[#C5A059]" />
                      <span>اتصال هاتفي</span>
                    </button>
                  </div>
                </div>

              </div>
            )}

          </div>

          {/* Footer */}
          <div className="p-3.5 sm:p-4 bg-white dark:bg-[#0B132B] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <span className="font-bold text-[#1A3668] dark:text-[#E6C275]">Darp</span>
              <span>•</span>
              <span className="text-[11px]">دليل استخدام وتتبع شحنات العملاء</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-[#1A3668] text-[#C5A059] font-bold text-xs hover:bg-[#132649] cursor-pointer transition-colors border border-[#C5A059]/40"
            >
              إغلاق الدليل
            </button>
          </div>

        </motion.div>
      </div>
    </AnimatePresence>
  );
};
