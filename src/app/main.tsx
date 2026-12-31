import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline support and "Add to Home Screen". Only in production builds, so development always shows fresh code.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register('/sw.js'));
}

// A new release: the page names new built files. When the app comes back on screen (or every 10 minutes), compare; on the
// home screen, where nothing can be half typed or recorded, reload to the new version. Elsewhere it waits for home.
if (import.meta.env.PROD) {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src');
  let newer = false;
  const check = async () => {
    if (!mine || document.visibilityState !== 'visible') return;
    try {
      const html = await (await fetch('/', { cache: 'no-store' })).text();
      const live = /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1];
      newer = Boolean(live && live !== mine);
    } catch {
      return; // offline: keep the version we have
    }
    if (newer && location.pathname === '/') location.reload();
  };
  document.addEventListener('visibilitychange', () => void check());
  addEventListener('popstate', () => newer && location.pathname === '/' && location.reload());
  setInterval(() => void check(), 10 * 60_000);
}
