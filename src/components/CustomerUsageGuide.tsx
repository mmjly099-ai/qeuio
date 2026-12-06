import React, { useState } from 'react';
import {
  BookOpen,
  Search,
  Truck,
  Package,
  Zap,
  Receipt,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Phone,
  MessageSquare,
  ShieldCheck,
  CheckCircle2,
  Clock,
  MapPin,
  Sparkles,
  Info,
  ExternalLink,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { StoreSettings } from '../types';
import { DEFAULT_STAGE_CONFIG } from '../data/initialData';
import { getStageIconComponent, getStageEmoji } from '../utils/stageIcons';
import { copyToClipboard } from '../utils/siteUrl';

interface CustomerUsageGuideProps {
  settings?: StoreSettings | null;
  onOpenFullModal?: () => void;
  defaultExpanded?: boolean;
}

export const CustomerUsageGuide: React.FC<CustomerUsageGuideProps> = ({
  settings,
  onOpenFullModal,
  defaultExpanded = false,
}) => {
  const [isSectionOpen, setIsSectionOpen] = useState(defaultExpanded);
  const [activeStepTab, setActiveStepTab] = useState<'tracking' | 'stages' | 'consolidated' | 'expedite' | 'faq'>('tracking');
  const [copiedDemo, setCopiedDemo] = useState(false);
  const [openFaq, setOpenFaq] = useState<string | null>('faq-1');

  const handleCopyDemo = () => {
    copyToClipboard('TS202688921');
    setCopiedDemo(true);
    setTimeout(() => setCopiedDemo(false), 2000);
  };

  const handleWhatsapp = () => {
    const rawNumber = (settings?.whatsappNumber || '784960100').replace(/[^0-9]/g, '');
    const intlNumber = rawNumber.startsWith('967') ? rawNumber : `967${rawNumber.replace(/^0+/, '')}`;
    const text = encodeURIComponent('مرحباً خدمة عملاء Darp، أود الاستفسار بخصوص شحنتي وطريقة تتبعها.');
    window.open(`https://wa.me/${intlNumber}?text=${text}`, '_blank');
  };

  const handleCall = () => {
    const rawPhone = settings?.phoneNumber || '781930996';
    window.location.href = `tel:${rawPhone}`;
  };

  return (
    <section
      id="customer-usage-guide-section"
      className="w-full bg-white dark:bg-[#0E1A35] rounded-3xl border border-slate-200 dark:border-[#C5A059]/30 shadow-md overflow-hidden transition-all text-right"
      aria-label="دليل استخدام وتتبع الشحنات للعملاء"
    >
      {/* Header Banner - Toggleable Card */}
      <div className="p-4 sm:p-6 bg-gradient-to-r from-[#1A3668] via-[#1F3D73] to-[#122447] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-[#C5A059]/15 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-start sm:items-center gap-3.5 relative z-10">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#C5A059] to-[#99732B] flex items-center justify-center text-[#1A3668] font-black shadow-lg shrink-0">
            <BookOpen className="w-6 h-6 text-[#1A3668]" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-white">
                دليل استخدام وتتبع الطلبات للعملاء
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#C5A059] text-[#1A3668]">
                دليل العملاء 📖
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed max-w-xl">
              دليلك الإرشادي السهل لمعرفة كيفية تتبع طلبك، مراحل وصول طردك الـ 8، وطريقة معرفة موعد التسليم خطوة بخطوة.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 relative z-10 self-end sm:self-center">
          {onOpenFullModal && (
            <button
              type="button"
              onClick={onOpenFullModal}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#E6C275] border border-[#C5A059]/40 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
              title="عرض دليل تتبع الطلبات في نافذة مستقلة"
            >
              <span>عرض الدليل كاملاً 📑</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsSectionOpen(!isSectionOpen)}
            className="p-2.5 rounded-xl bg-[#C5A059] hover:bg-[#D4B26F] text-[#1A3668] font-black text-xs transition-all cursor-pointer flex items-center gap-1.5 shadow-sm active:scale-95"
            aria-expanded={isSectionOpen}
            aria-controls="guide-content-panel"
          >
            <span>{isSectionOpen ? 'طي الدليل' : 'فتح الدليل والشرح'}</span>
            {isSectionOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Guide Interactive Content Panel */}
      <AnimatePresence initial={false}>
        {isSectionOpen && (
          <motion.div
            id="guide-content-panel"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.35, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            {/* Steps Navigation Bar */}
            <div className="p-2.5 sm:p-3 bg-slate-100 dark:bg-[#0B132B] border-y border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs font-bold">
              {[
                { id: 'tracking', label: '1. كيف أبحث وأتتبع؟', icon: Search },
                { id: 'stages', label: '2. مراحل التوصيل الـ 8', icon: Truck },
                { id: 'consolidated', label: '3. الشحنات المجمعة', icon: Package },
                { id: 'expedite', label: '4. الاستعجال والإشعارات', icon: Zap },
                { id: 'faq', label: '5. الأسئلة الشائعة والدعم', icon: HelpCircle },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = activeStepTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveStepTab(tab.id as any)}
                    className={`px-3 sm:px-4 py-2 rounded-xl transition-all cursor-pointer flex items-center gap-2 shrink-0 ${
                      isActive
                        ? 'bg-[#1A3668] text-[#C5A059] shadow-sm font-black'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#132240]'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-[#C5A059]" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Step Body */}
            <div className="p-4 sm:p-6 space-y-5">
              
              {/* TAB 1: HOW TO TRACK */}
              {activeStepTab === 'tracking' && (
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
                        صممنا لك نظام تتبع ذكي يتيح لك معرفة موقع وحالة طردك في أي وقت سواء كان لديك رقم الشحنة أو برقم هاتفك المسجل فقط.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Method 1: Tracking Number */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-[#1A3668] dark:text-[#E6C275] font-black text-xs">
                          <span className="w-6 h-6 rounded-lg bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-bold text-xs">
                            1
                          </span>
                          <span>التتبع برقم الطلب (بوليصة التتبع)</span>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                          الأسلوب الأسرع
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        عند تجهيز طلبك في مستودعاتنا، يصلك كود تتبع خاص بطلبك (مثال: <span className="font-mono font-bold text-[#1A3668] dark:text-[#E6C275]" dir="ltr">TS202688921</span>).
                      </p>

                      <div className="p-3 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5 text-slate-700 dark:text-slate-300">
                        <div className="font-bold text-[#1A3668] dark:text-[#E6C275] flex items-center gap-1.5 text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>خطوات الاستخدام:</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">1. أدخل كود الطلب في حقل البحث بالصفحة الرئيسية.</p>
                        <p className="text-[11px] leading-relaxed">2. أدخل رقم هاتفك للتحقق لحماية خصوصية تفاصيل طلبك.</p>
                        <p className="text-[11px] leading-relaxed">3. اضغط على "تتبع الطلب وعرض التفاصيل" لتظهر لك الخريطة والجدول الزمني فوراً!</p>
                      </div>

                      {/* Demo copy button */}
                      <button
                        type="button"
                        onClick={handleCopyDemo}
                        className="w-full py-2 px-3 rounded-xl bg-slate-200 dark:bg-[#1A3668] hover:bg-slate-300 dark:hover:bg-[#234582] text-xs font-bold text-[#1A3668] dark:text-white flex items-center justify-center gap-2 cursor-pointer transition-colors"
                      >
                        {copiedDemo ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-[#C5A059]" />}
                        <span>{copiedDemo ? 'تم نسخ الكود التجريبي!' : 'تجربة رقم طلب توضيحي (TS202688921)'}</span>
                      </button>
                    </div>

                    {/* Method 2: Phone Number */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-[#1A3668] dark:text-[#E6C275] font-black text-xs">
                          <span className="w-6 h-6 rounded-lg bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-bold text-xs">
                            2
                          </span>
                          <span>عرض كل طلباتك برقم الجوال (طلباتي)</span>
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                          بدون كلمة سر
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        إذا كان لديك أكثر من طلب أو فقدت رقم الطلب، توفر لك Darp تبويب <strong className="text-[#1A3668] dark:text-white">"طلباتي"</strong>:
                      </p>

                      <div className="p-3 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5 text-slate-700 dark:text-slate-300">
                        <div className="font-bold text-[#1A3668] dark:text-[#E6C275] flex items-center gap-1.5 text-[11px]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#C5A059]" />
                          <span>خطوات الاستخدام:</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">1. اضغط على خيار "البحث برقم الهاتف فقط" أو اذهب لقسم "طلباتي".</p>
                        <p className="text-[11px] leading-relaxed">2. أدخل رقم هاتفك المسجل (مثلاً: 770000000 أو 780000000).</p>
                        <p className="text-[11px] leading-relaxed">3. ستعرض لك المنظومة بطاقات بجميع طلباتك (السارية والمكتملة) بضغطة زر واحدة!</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: THE 8 STAGES EXPLAINED */}
              {activeStepTab === 'stages' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-[#1A3668]/10 dark:bg-[#C5A059]/10 border border-[#C5A059]/30 flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0">
                      <Truck className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-[#1A3668] dark:text-[#E6C275]">
                        رحلة وصول طردك عبر المراحل الـ 8 المعتمدة
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        يمر طلبك بـ 8 محطات واضحة لتصل مشترياتك بأعلى معايير الحماية والسرعة حتى باب بيتك في اليمن:
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {DEFAULT_STAGE_CONFIG.map((st) => {
                      const StageIcon = getStageIconComponent(st.icon, st.stageNumber);
                      const emoji = getStageEmoji(st.stageNumber, st.icon);
                      return (
                        <div
                          key={st.stageNumber}
                          className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shadow-2xs hover:border-[#C5A059] transition-all"
                        >
                          <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shrink-0 relative border border-[#C5A059]/30">
                              <StageIcon className="w-5 h-5" />
                              <span className="absolute -bottom-1 -right-1 text-xs">{emoji}</span>
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-black text-[#1A3668] dark:text-white">
                                  {st.stageNumber}. {st.stageName}
                                </span>
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#C5A059]/15 text-[#1A3668] dark:text-[#E6C275]">
                                  📍 {st.location}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                {st.description}
                              </p>
                            </div>
                          </div>

                          <div className="text-left shrink-0">
                            <span className="text-[10px] text-slate-400 font-bold block">المدة:</span>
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

              {/* TAB 3: CONSOLIDATED SHIPMENTS */}
              {activeStepTab === 'consolidated' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center shrink-0">
                      <Package className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-amber-950 dark:text-amber-200">
                        كيف نضمن وصول شحنتك المجمعة بدقة وخصوصية؟
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        نوفر في Darp خدمة تجميع الطرود في حاويات وشحنات كبرى لتوفير تكلفة الشحن على العملاء، مع تخصيص كامل لكل عميل.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="w-8 h-8 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center font-black">
                        1
                      </div>
                      <h4 className="font-black text-[#1A3668] dark:text-white">طردك مسجل باسمك وهاتفك</h4>
                      <p className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed">
                        حتى لو كانت البوليصة تضم طلبات لعدة عملاء، فإن اسمك ورقم هاتفك وبيانات طردك مفصولة ومحمية ومخصصة لك تماماً.
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="w-8 h-8 rounded-xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-black">
                        2
                      </div>
                      <h4 className="font-black text-[#1A3668] dark:text-white">تتبع مستقل لكل عميل</h4>
                      <p className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed">
                        عند إدخال رقم هاتفك للتحقق، يبرز لك النظام حالتك أنت فقط؛ فإذا استلمت طردك تظهر لك حالة التسليم الخاصة بك بكل وضوح.
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black">
                        3
                      </div>
                      <h4 className="font-black text-[#1A3668] dark:text-white">حماية تامة وخصوصية</h4>
                      <p className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed">
                        لا يمكن لأي عميل آخر في الشحنة المجمعة الاطلاع على رقم هاتفك أو اسمك أو عنوان تسليمك؛ فبياناتك مشفرة ومحمية لدينا.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: EXPEDITE & NOTIFICATIONS */}
              {activeStepTab === 'expedite' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/40 flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                      <Zap className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-indigo-950 dark:text-indigo-200">
                        خدمة الاستعجال والتحديثات الفورية عبر الواتساب
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        إذا كان لديك مناسبة عاجلة أو رغبت في الحصول على طردك بأسرع وقت، يمكنك الاستفادة من المزايا التالية:
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-center gap-2 text-[#1A3668] dark:text-white font-black">
                        <Zap className="w-4 h-4 text-[#C5A059]" />
                        <span>زر استعجال الشحن (Expedite)</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                        في صفحة تفاصيل الشحنة، اضغط على زر "استعجال الشحن ⚡"، واختر سبب الاستعجال (مناسبة، سفر، أو عمل)، وسيتم إرسال إشعار مباشر لغرفة العمليات لمنح طردك الأولوية في كل نقطة تفتيش ونقل.
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-center gap-2 text-[#1A3668] dark:text-white font-black">
                        <MessageSquare className="w-4 h-4 text-emerald-500" />
                        <span>إشعارات الواتساب التلقائية</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                        تصلك رسالة واتساب آلية عند كل انتقال لمرحلة جديدة (عند وصول الطرد إلى المطار، وعند التخليص الجمركي، وحين يخرج المندوب للتوصيل لمنزلك).
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: FAQS & CONTACT */}
              {activeStepTab === 'faq' && (
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    {[
                      {
                        id: 'faq-1',
                        q: 'أين أجد رقم الطلب الخاص بي؟',
                        a: 'يصلك رقم الطلب أو بوليصة التتبع (مثال: TS202688921) عبر رسالة الواتساب فور استلامنا للطلب وشحنه، أو يمكنك البحث برقم هاتفك مباشرة في خانة "طلباتي".',
                      },
                      {
                        id: 'faq-2',
                        q: 'كم يوماً يستغرق وصول الطلب حتى باب بيتي؟',
                        a: 'المتوسط المعتاد من الصين أو أمريكا إلى اليمن هو 12 إلى 18 يوماً، ويتضمن ذلك الشحن الدولي والتخليص الجمركي والنقل البري حتى تسليمك.',
                      },
                      {
                        id: 'faq-3',
                        q: 'كيف أعرف من هو مندوب التوصيل وموعد حضوره؟',
                        a: 'عند وصول الطلب للمرحلة 7 أو 8، يظهر لك اسم المندوب وهاتفه مباشرة في صفحة التتبع، وسيقوم المندوب بالاتصال بك لتأكيد موقعك وساعة التسليم.',
                      },
                      {
                        id: 'faq-4',
                        q: 'هل يمكنني تعديل رقم هاتفي أو عنوان التسليم؟',
                        a: 'نعم بالتأكيد! يمكنك التواصل فورياً مع خدمة عملاء Darp عبر الواتساب وسيتم تعديل العنوان أو الهاتف المعتمد في السجل في لحظات.',
                      },
                    ].map((faq) => {
                      const isOpen = openFaq === faq.id;
                      return (
                        <div
                          key={faq.id}
                          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#132240] overflow-hidden transition-all shadow-2xs"
                        >
                          <button
                            type="button"
                            onClick={() => setOpenFaq(isOpen ? null : faq.id)}
                            className="w-full p-3.5 flex items-center justify-between gap-3 text-right text-xs font-black text-[#1A3668] dark:text-white cursor-pointer hover:bg-slate-100 dark:hover:bg-[#0B132B]/50 transition-colors"
                          >
                            <span>{faq.q}</span>
                            {isOpen ? <ChevronUp className="w-4 h-4 text-[#C5A059]" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                          </button>
                          {isOpen && (
                            <div className="p-3.5 pt-0 text-xs text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-200 dark:border-slate-800/60 bg-white/60 dark:bg-[#0B132B]/40">
                              {faq.a}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Customer Service Fast Action Buttons */}
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#132240] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-black text-[#1A3668] dark:text-white">
                        تحتاج مساعدة إضافية في تتبع طردك؟
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        فريق دعم وخدمة عملاء Darp جاهز لمساعدتك مباشرة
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
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
};
