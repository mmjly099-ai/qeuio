import React, { useState } from 'react';
import { HelpCircle, X, ChevronDown, MessageSquare, Phone, Instagram, Send, Sparkles, ExternalLink } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { StoreSettings } from '../types';

interface HelpCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings?: StoreSettings | null;
}

interface FAQItem {
  id: string;
  question: string;
  answer: string;
}

const FAQS: FAQItem[] = [
  {
    id: 'faq-1',
    question: 'كيف أعرف رقم الشحنة الخاص بي؟',
    answer:
      'يتم إرسال رقم الشحنة (مثال: TS-2026-00125) فور إتمام الطلب وتجهيزه عبر رسالة WhatsApp أو رسالة نصية قصيرة SMS، كما يظهر في فاتورة الشراء الإلكترونية.',
  },
  {
    id: 'faq-2',
    question: 'متى تصل شحنتي المتوقعة؟',
    answer:
      'يستغرق الشحن الدولي من المصدر (الصين) إلى السعودية ثم اليمن في المتوسط بين 12 إلى 18 يوماً تشمل الشحن الجوي والتخليص الجمركي والنقل البري والتوصيل النهائي.',
  },
  {
    id: 'faq-3',
    question: 'ماذا يعني (التخليص الجمركي)؟',
    answer:
      'مرحلة التخليص الجمركي تعني أن الشحنة تخضع للإجراءات النظامية الرسمية والمطابقة الفنية ودفع الرسوم في المطار أو المنفذ الجمركي، وتستغرق عادة من يوم إلى يومين عمل.',
  },
  {
    id: 'faq-4',
    question: 'ماذا يعني تنبيه (يوجد تأخير)؟',
    answer:
      'قد يحدث تأخير طفيف نتيجة فترات المواسم والأعياد أو تدقيق الجمارك أو إجراءات الطيران، وهو إجراء تنظيمي طبيعي ونعمل على تسريع وصولها إليكم بأعلى درجات الأمان.',
  },
  {
    id: 'faq-5',
    question: 'متى يتم التوصيل إلى عنواني؟',
    answer:
      'بمجرد وصول الشحنة إلى مرحلة (التوصيل إلى العميل)، سيتواصل معكم مندوب Darp المعتمد هاتفياً لتأكيد اللوكيشن وتسليم الطرد إلى باب منزلك.',
  },
  {
    id: 'faq-6',
    question: 'كيف أتواصل مع خدمة عملاء Darp؟',
    answer:
      'يمكنكم التواصل معنا مباشرة عبر زر المحادثة الفورية في WhatsApp، أو الاتصال بالرقم المباشر، أو متابعة حسابنا الرسمي على Instagram.',
  },
];

export const HelpCenterModal: React.FC<HelpCenterModalProps> = ({
  isOpen,
  onClose,
  settings,
}) => {
  const [openFaqId, setOpenFaqId] = useState<string | null>('faq-1');

  if (!isOpen) return null;

  const handleWhatsappClick = () => {
    const rawNumber = (settings?.whatsappNumber || '+967770000000').replace(/[^0-9]/g, '');
    const text = encodeURIComponent('مرحباً Darp، أود الاستفسار بخصوص تتبع شحنتي.');
    window.open(`https://wa.me/${rawNumber}?text=${text}`, '_blank');
  };

  const handlePhoneClick = () => {
    const rawPhone = settings?.phoneNumber || '920000000';
    window.location.href = `tel:${rawPhone}`;
  };

  const handleInstagramClick = () => {
    const url = settings?.instagramUrl || 'https://www.instagram.com/top_stoer_ye?stkn=ZGhzeGJmbzBrb2py';
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="w-full max-w-2xl bg-white dark:bg-[#132240] rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-[#C5A059]/30 flex flex-col max-h-[92dvh] transition-colors"
        >
          {/* Header */}
          <div className="p-4 sm:p-6 bg-[#1A3668] text-white flex items-center justify-between border-b border-[#C5A059]/20">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#C5A059] flex items-center justify-center text-[#1A3668] shadow-xs">
                <HelpCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black">مركز المساعدة والدعم</h3>
                <p className="text-xs text-slate-300">
                  إجابات شاملة لجميع استفسارات الشحن والتوصيل
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-white transition-colors cursor-pointer"
              aria-label="إغلاق مركز المساعدة"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Content */}
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-6">
            
            {/* Quick Contact Buttons (Dynamic from Settings) */}
            <div>
              <h4 className="text-xs font-bold text-slate-400 dark:text-slate-400 uppercase tracking-wider mb-3 text-right">
                قنوات التواصل المباشر مع خدمة العملاء
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                
                {/* WhatsApp Button */}
                <button
                  type="button"
                  onClick={handleWhatsappClick}
                  className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 transition-all flex items-center justify-between group text-right cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center">
                      <MessageSquare className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-xs font-black block">WhatsApp</span>
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold" dir="ltr">
                        {settings?.whatsappNumber || '+967 770 000 000'}
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 opacity-60 group-hover:opacity-100" />
                </button>

                {/* Direct Call Button */}
                <button
                  type="button"
                  onClick={handlePhoneClick}
                  className="p-3.5 rounded-2xl bg-[#1A3668]/5 dark:bg-[#0B132B] hover:bg-[#1A3668]/10 dark:hover:bg-[#132240] border border-slate-200 dark:border-[#C5A059]/30 text-[#1A3668] dark:text-[#E6C275] transition-all flex items-center justify-between group text-right cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#1A3668] text-[#C5A059] flex items-center justify-center shadow-xs">
                      <Phone className="w-4 h-4 text-[#C5A059]" />
                    </div>
                    <div>
                      <span className="text-xs font-black block">اتصال مباشر</span>
                      <span className="text-[11px] text-[#1A3668] dark:text-[#E6C275] font-semibold" dir="ltr">
                        {settings?.phoneNumber || '920000000'}
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-[#C5A059] opacity-70 group-hover:opacity-100" />
                </button>

                {/* Instagram Button */}
                <button
                  type="button"
                  onClick={handleInstagramClick}
                  className="p-3.5 rounded-2xl bg-pink-50 dark:bg-pink-950/30 hover:bg-pink-100 dark:hover:bg-pink-950/50 border border-pink-200 dark:border-pink-900/50 text-pink-900 dark:text-pink-200 transition-all flex items-center justify-between group text-right cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 via-rose-500 to-purple-600 text-white flex items-center justify-center">
                      <Instagram className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-xs font-black block">Instagram</span>
                      <span className="text-[11px] text-pink-700 dark:text-pink-300 font-semibold" dir="ltr">
                        {settings?.instagramHandle || '@top_stoer_ye'}
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400 opacity-60 group-hover:opacity-100" />
                </button>

              </div>
            </div>

            {/* FAQ Accordion */}
            <div>
              <h4 className="text-xs font-bold text-slate-400 dark:text-slate-400 uppercase tracking-wider mb-3 text-right">
                الأسئلة الشائعة حول الشحن والتتبع
              </h4>

              <div className="space-y-2.5">
                {FAQS.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div
                      key={faq.id}
                      className={`rounded-2xl border transition-all overflow-hidden ${
                        isOpen
                          ? 'bg-[#F7F8FA] dark:bg-slate-800/80 border-[#C5A059]/40 dark:border-[#C5A059]/60 shadow-xs'
                          : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full p-4 flex items-center justify-between text-right font-bold text-sm text-[#1A3668] dark:text-slate-100 gap-3 cursor-pointer"
                      >
                        <span>{faq.question}</span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                            isOpen ? 'rotate-180 text-[#C5A059]' : ''
                          }`}
                        />
                      </button>

                      <AnimatePresence>
                        {isOpen && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="px-4 pb-4 pt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-200/50 dark:border-slate-700/50"
                          >
                            {faq.answer}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>

          {/* Footer */}
          <div className="p-4 bg-[#F7F8FA] dark:bg-[#0B132B] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              فريق دعم {settings?.storeName || 'Darp'} متواجد على مدار 24/7 لخدمتكم
            </span>
            <button
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-[#1A3668] hover:bg-[#132649] active:scale-95 text-white font-black text-xs transition-colors cursor-pointer shadow-xs border border-[#C5A059]/40"
            >
              إغلاق
            </button>
          </div>

        </motion.div>
      </div>
    </AnimatePresence>
  );
};
