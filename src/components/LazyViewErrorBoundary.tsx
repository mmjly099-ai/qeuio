import React from 'react';
import { AlertTriangle, RotateCcw, RefreshCw, ArrowRight } from 'lucide-react';

interface LazyViewErrorBoundaryProps {
  children: React.ReactNode;
  viewName?: string;
  compact?: boolean;
  onGoBack?: () => void;
}

interface LazyViewErrorBoundaryState {
  hasError: boolean;
  retryKey: number;
}

export class LazyViewErrorBoundary extends React.Component<
  LazyViewErrorBoundaryProps,
  LazyViewErrorBoundaryState
> {
  constructor(props: LazyViewErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, retryKey: 0 };
  }

  static getDerivedStateFromError(): Partial<LazyViewErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, errorInfo: unknown): void {
    console.warn(`[LazyViewErrorBoundary] ${this.props.viewName || 'View'} failed to load:`, error, errorInfo);
  }

  handleRetry = (): void => {
    this.setState((prev) => ({
      hasError: false,
      retryKey: prev.retryKey + 1,
    }));
  };

  handleHardReload = (): void => {
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then((regs) => {
          for (const reg of regs) reg.unregister();
        });
      }
    } catch {
      // ignore SW cleanup errors
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
    }

    if (this.props.compact) {
      return null;
    }

    return (
      <div
        dir="rtl"
        className="max-w-md mx-auto my-8 bg-white dark:bg-[#132240] rounded-3xl border border-slate-200 dark:border-[#C5A059]/30 shadow-xl p-6 sm:p-8 text-center"
      >
        <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-[#E6C275] border border-amber-200 dark:border-[#C5A059]/40 flex items-center justify-center mx-auto mb-4">
          <AlertTriangle className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-black text-[#1A3668] dark:text-white mb-2">
          تعذر تحميل {this.props.viewName || 'هذه الواجهة'} مؤقتاً
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-300 leading-relaxed mb-6">
          حدث انقطاع مؤقت أو تحديث أثناء تحميل الوحدة المطلوبة. يمكنك إعادة المحاولة مباشرة أو تحديث الصفحة.
        </p>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={this.handleRetry}
            className="w-full py-3 px-4 rounded-xl bg-[#1A3668] hover:bg-[#132649] text-white text-xs font-bold border border-[#C5A059] shadow-md flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 text-[#C5A059]" />
            <span>إعادة المحاولة الآن</span>
          </button>

          <button
            type="button"
            onClick={this.handleHardReload}
            className="w-full py-2.5 px-4 rounded-xl bg-[#C5A059]/15 hover:bg-[#C5A059]/25 text-[#1A3668] dark:text-[#E6C275] border border-[#C5A059]/40 text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>تحديث الصفحة</span>
          </button>

          {this.props.onGoBack && (
            <button
              type="button"
              onClick={this.props.onGoBack}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-[#0B132B] hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة للرئيسية</span>
            </button>
          )}
        </div>
      </div>
    );
  }
}
