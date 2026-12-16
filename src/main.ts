import './fonts.css';
import './style.css';
import { inject } from '@vercel/analytics';
import { boot } from './app/game.ts';

// Page views on a Vercel deployment. `inject` adds `/_vercel/insights/script.js` from this
// origin, and that script posts to `/_vercel/insights`, so the Content-Security-Policy stays
// `script-src 'self'` and `connect-src 'self'`. The build copies `VERCEL=1` into
// `VITE_VERCEL_ANALYTICS`; local production builds leave it unset and do not request the path.
if (import.meta.env.VITE_VERCEL_ANALYTICS === '1') inject();

const app = boot();

declare global {
  interface Window {
    /**
     * Stop and restart the app from outside, for the end-to-end tests of its lifecycle
     * (tests/e2e/lifecycle.spec.ts). It reaches nothing else: no state, no storage, no simulation.
     */
    __axis?: { init(): void; dispose(): void; readonly running: boolean };
  }
}
window.__axis = { init: () => app.init(), dispose: () => app.dispose(), get running() { return app.running; } };
