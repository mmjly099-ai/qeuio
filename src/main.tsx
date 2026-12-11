import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import { initializeStorage } from './services/storage';

// 0ms instant cache priming: initialize local storage before app render
initializeStorage();

// Ignore benign WebSocket closing errors from Vite HMR in iframe dev environment
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = typeof reason === 'string' ? reason : reason?.message || '';
    if (msg.includes('WebSocket') || msg.includes('ws://') || msg.includes('wss://')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  window.addEventListener('error', (event) => {
    const msg = event?.message || '';
    if (msg.includes('WebSocket') || msg.includes('ws://') || msg.includes('wss://')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      const key = 'darp_vite_preload_reloaded';
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        window.location.reload();
      }
    } catch {
      // ignore storage restrictions
    }
  });
}

// Safe service worker handling (ensures AI Studio iframe preview never gets blocked)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const isIframe = window.self !== window.top;
  if (isIframe) {
    // Inside AI Studio iframe: clean up any stale service workers to allow instant preview
    try {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const reg of registrations) {
          reg.unregister();
        }
      });
    } catch {}
  } else if (import.meta.env.PROD) {
    // In standalone production / mobile browser: register full PWA offline service worker
    try {
      let hasReloadedForSw = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hasReloadedForSw) {
          hasReloadedForSw = true;
          window.location.reload();
        }
      });

      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          updateSW(true).catch(() => {});
        },
        onRegistered(r) {
          if (r) {
            r.update().catch(() => {});
            setInterval(() => {
              r.update().catch(() => {});
            }, 5 * 60 * 1000);
          }
        },
      });
    } catch {}
  }
}

// Error Boundary to prevent blank screen and allow instant recovery
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: any }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error('Application error caught by boundary:', error, errorInfo);
  }

  handleReload = () => {
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then((regs) => {
          for (const reg of regs) reg.unregister();
        });
      }
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#1A3668',
            color: '#ffffff',
            padding: '24px',
            textAlign: 'center',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            direction: 'rtl',
          }}
        >
          <div
            style={{
              maxWidth: '420px',
              width: '100%',
              background: 'rgba(255,255,255,0.08)',
              borderRadius: '24px',
              padding: '32px 24px',
              border: '1px solid rgba(197, 160, 89, 0.4)',
              boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            }}
          >
            <div style={{ fontSize: '36px', marginBottom: '16px' }}>📦</div>
            <h1
              style={{
                fontSize: '20px',
                fontWeight: 'bold',
                color: '#E6C275',
                marginBottom: '8px',
              }}
            >
              نظام تتبع Darp
            </h1>
            <p
              style={{
                fontSize: '13px',
                color: '#e2e8f0',
                marginBottom: '24px',
                lineHeight: '1.6',
              }}
            >
              تم تحديث النظام. انقر أدناه لتنشيط التطبيق وعرض شحناتك فوراً:
            </p>
            <button
              onClick={this.handleReload}
              style={{
                width: '100%',
                padding: '14px 20px',
                backgroundColor: '#C5A059',
                color: '#1A3668',
                border: 'none',
                borderRadius: '16px',
                fontWeight: '900',
                fontSize: '14px',
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(197, 160, 89, 0.3)',
              }}
            >
              🔄 تحديث وفتح التطبيق فوراً
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
