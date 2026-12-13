import './fonts.css';
import './style.css';
import { boot } from './app/game.ts';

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
