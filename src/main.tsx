import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './design.css';
import { installTapSave } from './ui/tapSave';
import { registerSW } from 'virtual:pwa-register';

// Keep the installed app current: check for a new version on launch, whenever the
// app comes back to the front, and hourly; when one is ready, switch to it straight away.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh: () => void updateSW(true),
  onRegisteredSW: (_url, reg) => {
    if (!reg) return;
    const check = () => void reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
    setInterval(check, 60 * 60 * 1000);
  }
});

installTapSave();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
