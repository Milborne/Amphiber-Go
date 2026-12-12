import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

declare const __AMPHIBER_PLATFORM__: string;

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('AMPHIBER-GO entry point could not locate #root container.');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>
);

if (__AMPHIBER_PLATFORM__ === 'android') {
  void import('./platform/nativeBootstrap').then((m) => m.bootstrapNative()).catch(() => undefined);
}

// Offline support for the plain web build (itch.io and Capacitor already ship local files).
if (import.meta.env.PROD && __AMPHIBER_PLATFORM__ === 'web' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline cache is optional */
    });
  });
}
