import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AppProvider } from './context/AppContext.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { OfflineProvider } from './context/OfflineContext.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import './index.css';

/* ── Capture PWA Install Prompt Early ─────────────────────────────── */
window.__deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__deferredInstallPrompt = e;
});
window.addEventListener('appinstalled', () => {
  window.__deferredInstallPrompt = null;
});

/* ── Register Service Worker ──────────────────────────────────────── */
if ('serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    // Avoid stale SW caching in local development
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => reg.unregister());
    }).catch(() => {});
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          console.log('[SW] Registered, scope:', reg.scope);
          reg.update().catch(() => {});

          // When a new SW is waiting, tell it to skip waiting immediately
          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            if (newWorker) {
              newWorker.addEventListener('statechange', () => {
                if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                  newWorker.postMessage({ type: 'SKIP_WAITING' });
                }
              });
            }
          });
        })
        .catch((err) => console.warn('[SW] Registration failed:', err));
    });
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <OfflineProvider>
          <AuthProvider>
            <AppProvider>
              <App />
            </AppProvider>
          </AuthProvider>
        </OfflineProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
);
