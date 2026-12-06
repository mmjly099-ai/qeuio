import React, { useState } from 'react';
import {
  MessageSquare,
  Phone,
  Instagram,
  ChevronDown,
  Sparkles,
  HelpCircle,
  Clock,
  ShieldCheck,
  Truck,
  ExternalLink,
  BookOpen,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { StoreSettings } from '../../types';

interface CustomerServiceViewProps {
  settings?: StoreSettings | null;
  onOpenGuide?: () => void;
}

interface FAQItem {
  id: string;
  question: string;
  answer: string;
}

const FAQS: FAQItem[] = [
  {
    id: 'faq-1',
    question: 'كيف يمكنني معرفة رقم الشحنة الخاص بي؟',
    answer:
      'يتم إرسال رقم الشحنة (مثال: TS-2026-00125) فور إتمام الطلب وتجهيزه عبر رسالة واتساب أو رسالة نصية SMS، كما تجده في فاتورة الشراء الإلكترونية.',
  },
  {
    id: 'faq-2',
    question: 'ما هي مدة وصول الشحنة المتوقعة؟',
    answer:
      'يستغرق الشحن الدولي من المصدر (الصين) إلى السعودية ثم اليمن في المتوسط بين 12 إلى 18 يوماً عمل تشمل الشحن الجوي، التخليص الجمركي، النقل البري، والتوصيل النهائي للباب.',
  },
  {
    id: 'faq-3',
    question: 'ماذا تعني مرحلة (التخليص الجمركي)؟',
    answer:
      'مرحلة التخليص الجمركي تعني خضوع الشحنة للإجراءات النظامية الرسمية وفحص المطابقة الجمركية في المطار، وتستغرق عادة من يوم إلى يومين عمل.',
  },
  {
    id: 'faq-4',
    question: 'ماذا أفعل إذا ظهرت حالة (يوجد تأخير)؟',
    answer:
      'تحدث بعض التأخيرات الطفيفة أثناء فترات المواسم والأعياد أو تدقيق الجمارك. يمكنك التواصل الفوري مع خدمة العملاء أو مسؤول الشحن عبر الواتساب للاستفسار ومتابعة الإجراءات.',
  },
  {
    id: 'faq-5',
    question: 'متى يتم التواصل للتوصيل إلى عنواني؟',
    answer:
      'بمجرد وصول الشحنة إلى مرحلة (التوصيل إلى العميل)، سيتواصل معك مندوب Darp هاتفياً لتأكيد الموقع والوقت المناسب لتسليم الطلب.',
  },
];

export const CustomerServiceView: React.FC<CustomerServiceViewProps> = ({ settings, onOpenGuide }) => {
  const [openFaqId, setOpenFaqId] = useState<string | null>('faq-1');

  // Format international numbers
  const whatsappNum = settings?.whatsappNumber || '784960100';
  const shippingPhone = settings?.shippingManagerPhone || '781930996';
  const instagramName = settings?.instagramUsername || 'top_stoer_ye';
  const instagramUrl = settings?.instagramUrl || 'https://www.instagram.com/top_stoer_ye?stkn=ZGhzeGJmbzBrb2py';

  const cleanWhatsapp = whatsappNum.replace(/[^0-9]/g, '');
  const cleanShipping = shippingPhone.replace(/[^0-9]/g, '');

  const intlWhatsapp = cleanWhatsapp.startsWith('967') ? cleanWhatsapp : `967${cleanWhatsapp.replace(/^0+/, '')}`;
  const intlShipping = cleanShipping.startsWith('967') ? cleanShipping : `967${cleanShipping.replace(/^0+/, '')}`;

  const handleOpenWhatsapp = (number: string, defaultText = 'مرحباً خدمة عملاء Darp، لدي استفسار بخصوص شحنتي.') => {
    const url = `https://wa.me/${number}?text=${encodeURIComponent(defaultText)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleOpenShippingCall = () => {
    window.location.href = `tel:+${intlShipping}`;
  };

  const handleOpenInstagram = () => {
    window.open(instagramUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div id="customer-service-page" className="max-w-4xl mx-auto space-y-8 py-4">
      
      {/* 1. Header Banner */}
      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-gradient-to-br from-[#1A3668] via-[#1F3F7A] to-[#122448] dark:from-[#0B1120] dark:via-[#132347] dark:to-[#0B1120] text-white rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden text-right flex flex-col sm:flex-row items-center justify-between gap-6 border border-transparent dark:border-[#C5A059]/25"
      >
        {/* Background Subtle Pattern */}
        <div className="absolute top-0 left-0 w-64 h-64 bg-[#C5A059]/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#C5A059]/20 text-[#C5A059] dark:text-[#E6C275] border border-[#C5A059]/30 text-xs font-bold mb-3">
            <Sparkles className="w-3.5 h-3.5" />
            <span>خدمة عملاء VIP على مدار الساعة</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-black text-white leading-tight">
            💬 مركز خدمة العملاء والدعم اللوجستي
          </h1>
          <p className="text-sm sm:text-base text-slate-200 dark:text-slate-300 mt-2 font-medium">
            فريق Darp متواجد لمساعدتك ومتابعة كافة شحناتك واستفساراتك بصورة فورية.
          </p>
        </div>
      </motion.div>

      {/* 2. Three Main Contact Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        
        {/* CARD 1: WHATSAPP (784960100) */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="bg-white dark:bg-[#132240] rounded-3xl p-6 border border-slate-200 dark:border-[#C5A059]/30 shadow-sm hover:shadow-md transition-all flex flex-col justify-between text-right relative overflow-hidden"
        >
          {/* Top accent */}
          <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1A3668] via-[#C5A059] to-[#1A3668]" />

          <div>
            <div className="w-14 h-14 rounded-2xl bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-[#E6C275] flex items-center justify-center mb-4 shadow-xs border border-[#C5A059]/30">
              <MessageSquare className="w-7 h-7 text-[#C5A059]" />
            </div>

            <h3 className="text-lg font-black text-[#1A3668] dark:text-white">خدمة العملاء (واتساب)</h3>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-1 mb-4 leading-relaxed">
              تواصل معنا مباشرة عبر واتساب للرد الفوري على كافة الاستفسارات والطلبات
            </p>

            <div className="p-3 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 mb-5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold block mb-0.5">الرقم المباشر:</span>
              <span className="font-mono text-sm font-bold text-[#1A3668] dark:text-[#E6C275]" dir="ltr">
                {whatsappNum}
              </span>
            </div>
          </div>

          <button
            id="whatsapp-contact-btn"
            type="button"
            onClick={() => handleOpenWhatsapp(intlWhatsapp)}
            className="w-full h-12 rounded-2xl bg-[#1A3668] hover:bg-[#132649] active:scale-[0.99] text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer border border-[#C5A059]"
          >
            <MessageSquare className="w-4 h-4 text-[#C5A059]" />
            <span>مراسلة عبر واتساب</span>
          </button>
        </motion.div>

        {/* CARD 2: SHIPPING MANAGER (781930996) */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-white dark:bg-[#132240] rounded-3xl p-6 border border-slate-200 dark:border-[#C5A059]/30 shadow-sm hover:shadow-md transition-all flex flex-col justify-between text-right relative overflow-hidden"
        >
          {/* Top accent */}
          <div className="absolute top-0 inset-x-0 h-1.5 bg-[#C5A059]" />

          <div>
            <div className="w-14 h-14 rounded-2xl bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-[#E6C275] flex items-center justify-center mb-4 shadow-xs border border-[#C5A059]/30">
              <Truck className="w-7 h-7 text-[#C5A059]" />
            </div>

            <h3 className="text-lg font-black text-[#1A3668] dark:text-white">مسؤول الشحن والجمارك</h3>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-1 mb-4 leading-relaxed">
              للاستفسارات المتعلقة بالشحن والجمارك ومواعيد التوصيل والمنافذ الحدودية
            </p>

            <div className="p-3 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 mb-5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold block mb-0.5">رقم مسؤول الشحن:</span>
              <span className="font-mono text-sm font-bold text-[#1A3668] dark:text-[#E6C275]" dir="ltr">
                {shippingPhone}
              </span>
            </div>
          </div>

          {/* Two Action Buttons: Call & WhatsApp */}
          <div className="grid grid-cols-2 gap-2">
            <button
              id="shipping-call-btn"
              type="button"
              onClick={handleOpenShippingCall}
              className="h-12 rounded-2xl bg-[#C5A059] hover:bg-[#b08d47] active:scale-[0.99] text-[#1A3668] font-black text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Phone className="w-4 h-4 text-[#1A3668]" />
              <span>اتصال هاتفي</span>
            </button>

            <button
              id="shipping-whatsapp-btn"
              type="button"
              onClick={() => handleOpenWhatsapp(intlShipping, 'مرحباً مسؤول الشحن في Darp، أود الاستفسار عن الشحن والتوصيل.')}
              className="h-12 rounded-2xl bg-[#1A3668] hover:bg-[#132649] active:scale-[0.99] text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer border border-[#C5A059]"
            >
              <MessageSquare className="w-4 h-4 text-[#C5A059]" />
              <span>واتساب</span>
            </button>
          </div>
        </motion.div>

        {/* CARD 3: INSTAGRAM (top_store_ye) */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-white dark:bg-[#132240] rounded-3xl p-6 border border-slate-200 dark:border-[#C5A059]/30 shadow-sm hover:shadow-md transition-all flex flex-col justify-between text-right relative overflow-hidden"
        >
          {/* Top accent */}
          <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1A3668] via-[#C5A059] to-[#1A3668]" />

          <div>
            <div className="w-14 h-14 rounded-2xl bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-[#E6C275] flex items-center justify-center mb-4 shadow-xs border border-[#C5A059]/30">
              <Instagram className="w-7 h-7 text-[#C5A059]" />
            </div>

            <h3 className="text-lg font-black text-[#1A3668] dark:text-white">حساب Instagram الرسمي</h3>
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-1 mb-4 leading-relaxed">
              لمعرفة آخر التحديثات والمنتجات الحصرية وخدمات الشحن السريع والعروض
            </p>

            <div className="p-3 rounded-2xl bg-[#F3F4F6] dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800 mb-5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold block mb-0.5">اسم الحساب:</span>
              <span className="font-mono text-sm font-bold text-[#1A3668] dark:text-[#E6C275]" dir="ltr">
                @{instagramName}
              </span>
            </div>
          </div>

          <button
            id="instagram-contact-btn"
            type="button"
            onClick={handleOpenInstagram}
            className="w-full h-12 rounded-2xl bg-[#1A3668] hover:bg-[#132649] active:scale-[0.99] text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer border border-[#C5A059]"
          >
            <Instagram className="w-4 h-4 text-[#C5A059]" />
            <span>زيارة Instagram</span>
          </button>
        </motion.div>

      </div>

      {/* Customer Guide Banner */}
      {onOpenGuide && (
        <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-[#1A3668] via-[#16274a] to-[#0E1A35] text-white flex flex-col sm:flex-row items-center justify-between gap-4 border border-[#C5A059]/40 shadow-md">
          <div className="flex items-center gap-3.5 text-right w-full sm:w-auto">
            <div className="w-12 h-12 rounded-2xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-black shrink-0 shadow-sm">
              <BookOpen className="w-6 h-6 text-[#1A3668]" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-white">
                دليل استخدام وتتبع الشحنات للعملاء
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                تعرف على طريقة تتبع طلبك، شرح مراحل النقل الـ 8 من الصين لليمن، وتحميل الفواتير
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenGuide}
            className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-[#C5A059] hover:bg-[#b08d47] text-[#1A3668] font-black text-xs transition-all shadow-sm shrink-0 cursor-pointer"
          >
            فتح دليل الاستخدام 📖
          </button>
        </div>
      )}

      {/* 3. Frequently Asked Questions (FAQ) Section */}
      <div className="bg-white dark:bg-[#132240] rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-[#C5A059]/30 shadow-sm space-y-5 text-right transition-colors">
        
        <div className="flex items-center gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="w-10 h-10 rounded-xl bg-[#1A3668]/10 dark:bg-white/10 text-[#1A3668] dark:text-[#E6C275] flex items-center justify-center">
            <HelpCircle className="w-5 h-5 text-[#C5A059]" />
          </div>
          <div>
            <h3 className="text-lg font-black text-[#1A3668] dark:text-white">الأسئلة الشائعة</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">إجابات سريعة لأهم استفسارات الشحن والتتبع</p>
          </div>
        </div>

        <div className="space-y-3">
          {FAQS.map((faq) => {
            const isOpen = openFaqId === faq.id;
            return (
              <div
                key={faq.id}
                className={`rounded-2xl border transition-all ${
                  isOpen
                    ? 'border-[#C5A059] bg-[#F3F4F6] dark:bg-[#0B132B] shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#132240] hover:border-[#C5A059]/40'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                  className="w-full p-4 flex items-center justify-between gap-4 text-right cursor-pointer"
                >
                  <span className="text-xs sm:text-sm font-bold text-[#1A3668] dark:text-white">
                    {faq.question}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#C5A059] dark:text-[#E6C275] transition-transform duration-200 shrink-0 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <AnimatePresence>
                  {isOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="p-4 pt-0 text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-slate-800">
                        {faq.answer}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>

      </div>

    </div>
  );
};
