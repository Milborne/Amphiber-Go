import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('AMPHIBER-GO entry point could not locate #root container.');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Offline support for the plain web build (itch.io and Capacitor already ship local files).
if (import.meta.env.PROD && import.meta.env.VITE_PLATFORM !== 'itch' && import.meta.env.VITE_PLATFORM !== 'android' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline cache is optional */
    });
  });
}
