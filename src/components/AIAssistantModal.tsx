import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Sparkles,
  Send,
  X,
  Bot,
  User,
  RotateCcw,
  Package,
  ShieldCheck,
  Clock,
  ExternalLink,
  ChevronLeft,
  Copy,
  Check,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Shipment, StoreSettings, AIChatMessage } from '../types';
import { TrackingAPI } from '../services/api';
import { copyToClipboard } from '../utils/siteUrl';

interface AIAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentShipment?: Shipment | null;
  activeShipment?: Shipment | null;
  settings?: StoreSettings | null;
  isDarkMode?: boolean;
}

export const AIAssistantModal: React.FC<AIAssistantModalProps> = ({
  isOpen,
  onClose,
  currentShipment: propCurrentShipment,
  activeShipment: propActiveShipment,
  settings,
  isDarkMode = false,
}) => {
  const currentShipment = propCurrentShipment || propActiveShipment || null;
  const [messages, setMessages] = useState<AIChatMessage[]>([
    {
      id: 'welcome-msg',
      role: 'model',
      text: `مرحباً بك! أنا **مساعد Darp الذكي** 🤖✨\n\nيسعدني مساعدتك في كل ما يخص تتبع شحناتك، مواعيد الشحن الجوي والبحري، مراحل التخليص الجمركي، أو التواصل مع فريق الدعم.\n\n${
        currentShipment
          ? `🔍 **أنا متصل حالياً ببيانات شحنتك رقم (${currentShipment.trackingNumber})** — يمكنك سؤالي عن موقعها الحالي وموعد وصولها المتوقع!`
          : '💡 يمكنك سؤالي مباشرة أو إدخال رقم الشحنة ورقم هاتفك المسجل للاستفسار عنها.'
      }`,
      timestamp: new Date().toLocaleTimeString('ar-YE', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const quickQuestions = [
    {
      title: 'مدة الشحن الجوي والبحري',
      icon: Clock,
      prompt: 'كم تستغرق مدة الشحن الجوي السريع والبحري الاقتصادي من الصين إلى اليمن؟',
    },
    {
      title: 'خطوات وإجراءات التخليص الجمركي',
      icon: ShieldCheck,
      prompt: 'ما هي مراحل وإجراءات التخليص الجمركي للشحنات وكيف تتم متابعتها؟',
    },
    ...(currentShipment
      ? [
          {
            title: `حلل حالة شحنتي (${currentShipment.trackingNumber})`,
            icon: Package,
            prompt: `اشرح لي بالتفصيل أين تقع شحنتي رقم ${currentShipment.trackingNumber} الآن وما هو المسار المتبقي حتى وصولها؟`,
          },
        ]
      : [
          {
            title: 'كيف أتبع شحناتي المسجلة برقمي؟',
            icon: Package,
            prompt: 'كيف يمكنني البحث عن كافة شحناتي ومتابعة حالاتها برقم الهاتف؟',
          },
        ]),
    {
      title: 'طريقة احتساب وزن وتكلفة الشحن',
      icon: Package,
      prompt: 'كيف يتم احتساب تكلفة الشحن بين الوزن الفعلي والوزن الحجمي في Darp؟',
    },
    {
      title: 'أرقام التواصل مع مسؤول الشحن والجمارك',
      icon: ExternalLink,
      prompt: 'ما هي أرقام التواصل مع خدمة العملاء ومسؤول الشحن والتخليص الجمركي؟',
    },
  ];

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
        scrollToBottom();
      }, 200);
    }
  }, [isOpen, messages]);

  const handleSendMessage = async (customPrompt?: string) => {
    const textToSend = customPrompt || inputMessage.trim();
    if (!textToSend || isLoading) return;

    const userMsg: AIChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: textToSend,
      timestamp: new Date().toLocaleTimeString('ar-YE', { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customPrompt) setInputMessage('');
    setIsLoading(true);

    try {
      // Build history
      const history = messages
        .filter((m) => m.id !== 'welcome-msg')
        .map((m) => ({
          role: m.role,
          text: m.text,
        }));

      const reply = await TrackingAPI.askAIAssistant({
        message: textToSend,
        history,
        currentShipment,
        settings,
      });

      const aiMsg: AIChatMessage = {
        id: `ai-${Date.now()}`,
        role: 'model',
        text: reply,
        timestamp: new Date().toLocaleTimeString('ar-YE', { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      console.error(err);
      const errorMsg: AIChatMessage = {
        id: `error-${Date.now()}`,
        role: 'model',
        text: 'عذراً، حدث تعذر مؤقت في الاتصال بالمساعد الذكي. يمكنك المحاولة مجدداً أو التواصل مباشرة مع خدمة العملاء.',
        timestamp: new Date().toLocaleTimeString('ar-YE', { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    copyToClipboard(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleResetChat = () => {
    setMessages([
      {
        id: 'welcome-msg-reset',
        role: 'model',
        text: 'تم بدء محادثة جديدة! تفضل بطرح أي سؤال وسأجيبك فوراً.',
        timestamp: new Date().toLocaleTimeString('ar-YE', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ duration: 0.2 }}
          className="w-full max-w-2xl h-[92dvh] sm:h-[85vh] max-h-[720px] rounded-3xl shadow-2xl flex flex-col overflow-hidden border bg-white dark:bg-[#132240] border-slate-200 dark:border-[#C5A059]/30 text-[#1A3668] dark:text-slate-100 transition-colors"
        >
          {/* Header */}
          <div
            className="px-5 py-4 border-b border-[#C5A059]/30 bg-[#1A3668] text-white flex items-center justify-between shrink-0"
          >
            <div className="flex items-center gap-3">
              <div className="relative w-10 h-10 rounded-2xl bg-white/10 border border-white/20 text-[#C5A059] flex items-center justify-center shadow-md shrink-0">
                <Sparkles className="w-5 h-5 text-[#C5A059] animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-black text-base text-white">
                    مساعد Darp الذكي
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#C5A059] text-[#1A3668]">
                    Gemini AI
                  </span>
                </div>
                <p className="text-xs text-slate-300">
                  مستشارك اللوجستي الذكي لتتبع الشحنات والاستفسارات
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetChat}
                title="بدء محادثة جديدة"
                className="p-2 rounded-xl text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-[#C5A059]" />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5 text-[#C5A059]" />
              </button>
            </div>
          </div>

          {/* Active Context Banner if viewing a shipment */}
          {currentShipment && (
            <div
              className="px-4 py-2 text-xs flex items-center justify-between border-b bg-[#C5A059]/10 dark:bg-[#C5A059]/15 border-[#C5A059]/25 text-[#1A3668] dark:text-[#E6C275]"
            >
              <div className="flex items-center gap-2">
                <Package className="w-3.5 h-3.5 text-[#C5A059]" />
                <span>
                  مفعل مع الشحنة:{' '}
                  <strong className="font-bold text-[#1A3668] dark:text-white">
                    {currentShipment.trackingNumber}
                  </strong>{' '}
                  ({currentShipment.currentLocation})
                </span>
              </div>
              <span className="text-[10px] font-semibold opacity-80">بيانات حية</span>
            </div>
          )}

          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {messages.map((msg, idx) => {
              const isAI = msg.role === 'model';
              return (
                <div
                  key={`${msg.id || 'msg'}-${idx}`}
                  className={`flex gap-3 ${isAI ? 'justify-start' : 'justify-end'}`}
                >
                  {isAI && (
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#1A3668] to-[#2A4D8E] text-[#C5A059] flex items-center justify-center shrink-0 shadow-xs mt-1">
                      <Bot className="w-4 h-4" />
                    </div>
                  )}

                  <div className={`max-w-[85%] sm:max-w-[80%] flex flex-col ${isAI ? 'items-start' : 'items-end'}`}>
                    <div
                      className={`p-3.5 rounded-2xl text-sm leading-relaxed relative group ${
                        isAI
                          ? isDarkMode
                            ? 'bg-slate-800 text-slate-100 border border-slate-700 rounded-tr-none'
                            : 'bg-slate-50 text-slate-800 border border-slate-100 rounded-tr-none shadow-xs'
                          : 'bg-gradient-to-r from-[#1A3668] to-[#24488A] text-white rounded-tl-none shadow-sm'
                      }`}
                    >
                      <div className="markdown-body text-sm">
                        <ReactMarkdown>{msg.text}</ReactMarkdown>
                      </div>

                      {/* Copy response button for AI */}
                      {isAI && (
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.text, msg.id)}
                          className={`absolute top-2 left-2 p-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity text-xs ${
                            isDarkMode
                              ? 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                              : 'bg-white text-slate-500 hover:text-slate-800 shadow-xs'
                          }`}
                          title="نسخ الإجابة"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1 px-1">{msg.timestamp}</span>
                  </div>

                  {!isAI && (
                    <div className="w-8 h-8 rounded-xl bg-[#C5A059] text-white flex items-center justify-center shrink-0 shadow-xs mt-1">
                      <User className="w-4 h-4" />
                    </div>
                  )}
                </div>
              );
            })}

            {isLoading && (
              <div className="flex gap-3 justify-start items-center">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#1A3668] to-[#2A4D8E] text-[#C5A059] flex items-center justify-center shrink-0 shadow-xs">
                  <Bot className="w-4 h-4" />
                </div>
                <div
                  className={`p-3.5 rounded-2xl rounded-tr-none flex items-center gap-2 border ${
                    isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-100'
                  }`}
                >
                  <Sparkles className="w-4 h-4 text-[#C5A059] animate-spin" />
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    جاري التفكير وصياغة الإجابة...
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick Suggestions */}
          {messages.length <= 3 && !isLoading && (
            <div
              className={`px-4 py-2.5 border-t flex flex-wrap gap-2 shrink-0 ${
                isDarkMode ? 'bg-slate-800/40 border-slate-800' : 'bg-slate-50/70 border-slate-100'
              }`}
            >
              {quickQuestions.map((q, idx) => {
                const IconComponent = q.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(q.prompt)}
                    className={`text-xs font-semibold px-3 py-1.5 rounded-xl border flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                      isDarkMode
                        ? 'bg-[#0B132B] border-slate-700 text-slate-300 hover:border-[#C5A059] hover:text-[#C5A059]'
                        : 'bg-white border-slate-200 text-[#1A3668] hover:border-[#C5A059] hover:bg-[#C5A059]/5'
                    }`}
                  >
                    <IconComponent className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>{q.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Input Footer */}
          <div
            className="p-3.5 sm:p-4 border-t shrink-0 bg-white dark:bg-[#132240] border-slate-200 dark:border-slate-800"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-2"
            >
              <input
                ref={inputRef}
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                placeholder="اسأل مساعد Darp عن أي استفسار أو شحنة، وسيجيبك فوراً..."
                disabled={isLoading}
                className="flex-1 px-4 py-3 rounded-2xl text-base sm:text-sm border border-slate-300 dark:border-slate-700 bg-[#F3F4F6] dark:bg-[#0B132B] text-[#1A3668] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C5A059] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-all"
              />

              <button
                type="submit"
                disabled={!inputMessage.trim() || isLoading}
                className={`px-5 py-3 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer border ${
                  !inputMessage.trim() || isLoading
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 border-transparent cursor-not-allowed'
                    : 'bg-[#1A3668] hover:bg-[#132649] text-white border-[#C5A059] shadow-md active:scale-95'
                }`}
              >
                <span className="hidden sm:inline">إرسال</span>
                <Send className="w-4 h-4 text-[#C5A059] rtl:-scale-x-100" />
              </button>
            </form>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
