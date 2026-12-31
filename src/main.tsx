import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles/tokens.css';
import './ui/styles/global.css';
import { App } from './App';
import { isTauriRuntime } from './platform';

if (typeof navigator !== 'undefined') {
  if (isTauriRuntime()) {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then(async (regs) => {
          if (regs.length === 0) return;
          await Promise.all(regs.map((r) => r.unregister()));
          if (typeof caches !== 'undefined') {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
          }
          window.location.reload();
        })
        .catch(() => {
          // Best-effort cleanup of legacy Service Worker caches in Tauri WebView
        });
    }
  } else if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {
      // Best-effort persistence hint for browsers / iOS Home Screen PWAs
    });
  }
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
