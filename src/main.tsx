import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { initMaterialRippleEngine } from './services/androidFeel';
import './index.css';

initMaterialRippleEngine();

function reportClientError(payload: Record<string, unknown>) {
  if (!import.meta.env.DEV) return;
  try {
    void fetch('/api/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // ignore reporting failures
  }
}

if (import.meta.env.DEV) {
  window.addEventListener('error', (event) => {
    reportClientError({
      type: 'window.error',
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error?.stack,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    reportClientError({
      type: 'unhandledrejection',
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    reportClientError({
      type: 'react.ErrorBoundary',
      message: error.message,
      stack: error.stack,
      componentStack: info.componentStack,
    });
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            padding: 24,
            fontFamily: 'system-ui, sans-serif',
            maxWidth: 420,
            margin: '40px auto',
            background: '#fff',
            borderRadius: 18,
            border: '1px solid #e2e8f0',
            color: '#0f172a',
            boxShadow: '0 10px 28px rgba(15, 23, 42, 0.08)',
          }}
        >
          <h3 style={{ margin: '0 0 8px', color: '#1e293b' }}>FormBuddy hit a quick hiccup</h3>
          <p style={{ margin: '0 0 14px', fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
            Don&apos;t worry — your saved My Info and chats are still safely stored on this device. Tap reload to pick right back up.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: '10px 18px',
              borderRadius: 999,
              border: 'none',
              background: '#4f46e5',
              color: '#fff',
              fontWeight: 700,
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            Reload FormBuddy
          </button>
          <details style={{ marginTop: 14, fontSize: 12, color: '#64748b' }}>
            <summary style={{ cursor: 'pointer' }}>Technical details</summary>
            <pre
              style={{
                whiteSpace: 'pre-wrap',
                fontSize: 11,
                background: '#f8fafc',
                padding: 10,
                borderRadius: 8,
                overflow: 'auto',
                maxHeight: 160,
                marginTop: 8,
              }}
            >
              {this.state.error.message}
            </pre>
          </details>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
