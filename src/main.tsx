import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { aplicarTema, lerTema } from './lib/aparelho';
import './styles.css';

aplicarTema(lerTema());

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service worker só no build: guarda o app para funcionar offline.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      const jaTinha = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (jaTinha) window.dispatchEvent(new Event('meus-gastos:atualizacao'));
      });
      reg.update().catch(() => {});
    } catch {
      // sem service worker o app continua funcionando, só não fica offline
    }
  });
}
