import {createRoot} from 'react-dom/client';
import './index.css';

// Existing station QR codes point to /?sn=... . Keep them opening the app
// directly while moving the public introduction to /.
const entryUrl = new URL(window.location.href);
const hasStationQr = entryUrl.searchParams.has('sn');
if (hasStationQr && entryUrl.pathname !== '/app') {
  entryUrl.pathname = '/app';
  window.history.replaceState(window.history.state, '', entryUrl);
}
const isAppRoute = entryUrl.pathname === '/app' || hasStationQr;
document.body.classList.toggle('overflow-hidden', isAppRoute);
document.body.classList.toggle('select-none', isAppRoute);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .catch(() => {
        // Ignore service worker registration errors in restricted preview frames
      });
  });
}

const root = createRoot(document.getElementById('root')!);
const route = isAppRoute ? import('./App.tsx') : import('./LandingPage.tsx');
void route.then(({ default: Page }) => root.render(<Page />)).catch(() =>
  root.render(<p role="alert" className="p-4">No se pudo cargar Señal Nativa. Volvé a abrir la página cuando tengas conexión.</p>)
);
