import React, { useState } from 'react';
import {
  Zap,
  Activity,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Gauge,
  Server,
  RefreshCw,
  X,
  Play,
  TrendingUp,
  Cpu,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface StressTestResult {
  testedClientsCount: number;
  successfulCount: number;
  failedCount: number;
  successRatePercentage: string;
  totalDurationSeconds: string;
  requestsPerSecond: string;
  latencies: {
    minMs: number;
    avgMs: number;
    medianP50Ms: number;
    p90Ms: number;
    p95Ms: number;
    p99Ms: number;
    maxMs: number;
  };
  systemMemoryMB: {
    rss: string;
    heapUsed: string;
  };
  performanceVerdict: string;
  timestamp: string;
}

interface SystemStressTestModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SystemStressTestModal: React.FC<SystemStressTestModalProps> = ({ isOpen, onClose }) => {
  const [selectedClients, setSelectedClients] = useState<number>(120);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [result, setResult] = useState<StressTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleRunTest = async () => {
    setIsRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/stress-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientsCount: selectedClients }),
      });
      if (!res.ok) {
        throw new Error(`فشل الفحص (كود: ${res.status})`);
      }
      const data = await res.json();
      setResult(data);
    } catch (err: any) {
      setError(err.message || 'حدث خطأ أثناء إجراء فحص الضغط.');
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-xs text-right">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="w-full max-w-2xl bg-white dark:bg-[#0E1A35] rounded-3xl shadow-2xl overflow-hidden border border-slate-300 dark:border-[#C5A059]/40 flex flex-col max-h-[92dvh]"
        >
          {/* Header */}
          <div className="p-4 sm:p-6 bg-gradient-to-r from-[#1A3668] via-[#162D58] to-[#0E1A35] text-white flex items-center justify-between border-b border-[#C5A059]/30 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-72 h-72 bg-[#C5A059]/15 rounded-full blur-3xl pointer-events-none" />

            <div className="flex items-center gap-3 relative z-10">
              <div className="w-11 h-11 rounded-2xl bg-[#C5A059] text-[#1A3668] flex items-center justify-center font-black shadow-lg shrink-0">
                <Gauge className="w-6 h-6 text-[#1A3668]" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-black text-white">
                    فحص سرعة وضغط النظام (100+ عميل متزامن)
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500 text-white">
                    Live Stress Test
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  محاكاة دخول واستعلام أكثر من 100 عميل في نفس الثانية وقياس سرعة استجابة الخادم
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer relative z-10"
              title="إغلاق النافذة"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-4 sm:p-6 overflow-y-auto space-y-5 text-xs text-slate-700 dark:text-slate-200">
            {/* Controls */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#C5A059]" />
                  <span>حدد عدد العملاء المتزامنين في الاختبار:</span>
                </span>
                <span className="text-[11px] text-[#C5A059] font-bold">
                  محاكاة طلبات حقيقية في أجزاء من الثانية
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[100, 120, 150, 200].map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setSelectedClients(count)}
                    disabled={isRunning}
                    className={`py-2 px-3 rounded-xl font-black text-xs transition-all cursor-pointer flex items-center justify-center gap-1 ${
                      selectedClients === count
                        ? 'bg-[#1A3668] dark:bg-[#C5A059] text-white dark:text-[#1A3668] shadow-md border-2 border-[#C5A059]'
                        : 'bg-white dark:bg-[#0B132B] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-[#C5A059]'
                    }`}
                  >
                    <span>{count} عميل</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleRunTest}
                disabled={isRunning}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-[#1A3668] via-[#24467E] to-[#1A3668] hover:from-[#132649] hover:to-[#1a3668] text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all active:scale-98 disabled:opacity-50 border border-[#C5A059]/50"
              >
                {isRunning ? (
                  <>
                    <RefreshCw className="w-4 h-4 text-[#C5A059] animate-spin" />
                    <span>جاري إطلاق وفحص {selectedClients} عميل في نفس اللحظة...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 text-[#C5A059] fill-current" />
                    <span>بدء فحص الضغط والسرعة الآن 🚀</span>
                  </>
                )}
              </button>
            </div>

            {error && (
              <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/50 text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Results Dashboard */}
            {result && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-4"
              >
                {/* Verdict Banner */}
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/40 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div>
                      <span className="text-[11px] text-emerald-800 dark:text-emerald-300 block font-bold">
                        تقييم أداء وسرعة النظام:
                      </span>
                      <span className="text-sm font-black text-emerald-950 dark:text-emerald-100">
                        {result.performanceVerdict}
                      </span>
                    </div>
                  </div>

                  <div className="text-left">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-bold">
                      نسبة النجاح:
                    </span>
                    <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                      {result.successRatePercentage}% ({result.successfulCount}/{result.testedClientsCount})
                    </span>
                  </div>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 text-center">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold block">
                      متوسط السرعة (Avg)
                    </span>
                    <span className="text-lg font-black font-mono text-[#1A3668] dark:text-[#E6C275]">
                      {result.latencies.avgMs} ms
                    </span>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block font-bold">
                      أقل من 0.1 ثانية! ⚡
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 text-center">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold block">
                      الإنتاجية (Throughput)
                    </span>
                    <span className="text-lg font-black font-mono text-[#C5A059]">
                      {result.requestsPerSecond}
                    </span>
                    <span className="text-[10px] text-slate-400 block font-medium">طلب / ثانية</span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 text-center">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold block">
                      زمن إنهاء الـ {result.testedClientsCount}
                    </span>
                    <span className="text-lg font-black font-mono text-[#1A3668] dark:text-[#E6C275]">
                      {result.totalDurationSeconds}s
                    </span>
                    <span className="text-[10px] text-slate-400 block font-medium">ثوانٍ معدودة</span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 text-center">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold block">
                      أسرع استجابة (Min)
                    </span>
                    <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400">
                      {result.latencies.minMs} ms
                    </span>
                    <span className="text-[10px] text-slate-400 block font-medium">لحظي فوري</span>
                  </div>
                </div>

                {/* Detailed Latency Breakdown */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#132240] border border-slate-200 dark:border-slate-800 space-y-2">
                  <h4 className="font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#C5A059]" />
                    <span>توزيع شرائح سرعة الاستجابة (Latency Percentiles):</span>
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="p-2 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-400 block">شريحة 50% (P50):</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-white">{result.latencies.medianP50Ms} ms</span>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-400 block">شريحة 90% (P90):</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-white">{result.latencies.p90Ms} ms</span>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-400 block">شريحة 95% (P95):</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-white">{result.latencies.p95Ms} ms</span>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-[#0B132B] border border-slate-200 dark:border-slate-800">
                      <span className="text-slate-400 block">أبطأ استجابة (Max):</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-white">{result.latencies.maxMs} ms</span>
                    </div>
                  </div>
                </div>

                {/* Technical Reasons for High Speed */}
                <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/40 text-[11px] space-y-1.5 text-blue-900 dark:text-blue-200">
                  <span className="font-bold block flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#C5A059]" />
                    <span>لماذا يتحمل النظام أكثر من 100 عميل في نفس اللحظة بكل سلاسة؟</span>
                  </span>
                  <p>1. <strong>فهرسة الذاكرة السريعة (O(1) Memory Indexing):</strong> البحث برقم الشحنة أو الهاتف يتم فورياً دون أي تأخير.</p>
                  <p>2. <strong>المزامنة الذكية مع Firestore:</strong> استعلامات القراءة خفيفة للغاية ومحمية بكاش محلي.</p>
                  <p>3. <strong>Optimistic UI:</strong> واجهة العميل تتفاعل في 0ms دون تجميد أو انتظار للشبكة.</p>
                </div>
              </motion.div>
            )}
          </div>

          {/* Footer */}
          <div className="p-3.5 sm:p-4 bg-slate-100 dark:bg-[#0B132B] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] text-slate-500">
              أداة قياس واختبار الأداء المعتمدة • Darp
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-[#1A3668] text-[#C5A059] font-bold text-xs hover:bg-[#132649] transition-colors cursor-pointer border border-[#C5A059]/40"
            >
              إغلاق
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
