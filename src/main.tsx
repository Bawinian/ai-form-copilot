import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { LandingPage } from './components/LandingPage';
import { PrivacyPolicyPage } from './components/PrivacyPolicyPage';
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
            borderRadius: 16,
            border: '1px solid #fecaca',
            color: '#0f172a',
          }}
        >
          <h3 style={{ margin: '0 0 8px', color: '#b91c1c' }}>Something went wrong</h3>
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              fontSize: 12,
              background: '#fef2f2',
              padding: 12,
              borderRadius: 8,
              overflow: 'auto',
              maxHeight: 240,
            }}
          >
            {this.state.error.message}
            {'\n\n'}
            {this.state.error.stack}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 12,
              padding: '8px 14px',
              borderRadius: 8,
              border: 'none',
              background: '#4f46e5',
              color: '#fff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reload App
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

type AppRoute = 'landing' | 'app' | 'privacy';

function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/app') return 'app';
  if (clean === '/privacy') return 'privacy';
  return 'landing';
}

const RootRouter: React.FC = () => {
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = (nextPath: '/' | '/app' | '/privacy') => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(parseRoute(nextPath));
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  if (route === 'app') {
    return <App />;
  }
  if (route === 'privacy') {
    return (
      <PrivacyPolicyPage
        onBackHome={() => navigate('/')}
        onLaunchApp={() => navigate('/app')}
      />
    );
  }
  return (
    <LandingPage
      onLaunchApp={() => navigate('/app')}
      onOpenPrivacy={() => navigate('/privacy')}
    />
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <RootRouter />
    </AppErrorBoundary>
  </React.StrictMode>
);
