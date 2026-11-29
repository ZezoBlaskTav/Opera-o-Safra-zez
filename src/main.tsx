import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

const ASSET_RELOAD_KEY = 'operacaosafra_asset_reload_ts';

function tryRecoverStaleBuild() {
  try {
    const last = Number(sessionStorage.getItem(ASSET_RELOAD_KEY) || '0');
    if (Date.now() - last > 15000) {
      sessionStorage.setItem(ASSET_RELOAD_KEY, String(Date.now()));
      window.location.reload();
    }
  } catch {
    // Ignore storage errors
  }
}

window.addEventListener('vite:preloadError', () => {
  tryRecoverStaleBuild();
});

window.addEventListener(
  'error',
  (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName;
    const url =
      (target as HTMLLinkElement).href || (target as HTMLScriptElement).src || '';
    if ((tag === 'LINK' || tag === 'SCRIPT') && url.includes('/assets/index-')) {
      tryRecoverStaleBuild();
    }
  },
  true
);

(window as unknown as {gm_authFailure?: () => void}).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

const origError = console.error;
console.error = (...args: unknown[]) => {
  origError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
