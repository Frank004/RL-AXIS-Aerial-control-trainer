/**
 * The app, put together. Each part has one job and lives in its own module:
 *
 *   state.ts            what the running app remembers
 *   lifecycle.ts        listeners, frames and timers that end with their owner
 *   controller.ts       keyboard, mouse and controller input
 *   ui/*, ui-views.ts   what is drawn in the page
 *   nav/screens.ts      which screen and overlays are up
 *   nav/pad-nav.ts      moving through menus with a controller or the keyboard
 *   modes/*             matches and endless runs, free practice, review, Rings
 *   rings/lazy.ts       the Rings mode, fetched when first needed (rings/index.ts is the mode itself)
 *   actions.ts          what every button and field does
 *   render-views.ts     what the 3D scene shows this frame
 *   frame.ts            the frame loop
 *
 * This file only starts and stops them. `init` and `dispose` are idempotent: a second `init`
 * while running does nothing, and neither does a second `dispose`.
 */
import { bindUi } from './actions.ts';
import { createAudio, type AudioApi } from './audio.ts';
import { controller } from './controller.ts';
import { mount } from './dom.ts';
import { startLoop } from './frame.ts';
import { t } from './i18n.ts';
import { Scope } from './lifecycle.ts';
import { setScreen, pause } from './nav/screens.ts';
import { clearNotice, warnOnSaveError } from './notice.ts';
import { createLazyRings, importRings, type RingsLoader } from './rings/lazy.ts';
import { Scene3D } from './scene.ts';
import { S, initState, type SceneApi } from './state.ts';
import { store } from './store.ts';
import { deviceLine } from './ui-views.ts';
import { $, applyLanguage } from './ui/dom-util.ts';
import { placeGuide } from './ui/hud.ts';
import { renderOverlay } from './ui/overlays.ts';

export interface App {
  /** Start the app: build the scene, listen for input, begin the frame loop and load the models. */
  init(): void;
  /**
   * Stop the app and let go of everything it took: the frame loop, timers, every listener on the
   * window, the document, the page and the controller, a binding capture in progress, and the
   * scene's GPU resources. The page goes back to its loading state, so `init` can start it again.
   */
  dispose(): void;
  readonly running: boolean;
}

/** Replaceable parts, for tests only (no WebGL in a DOM test). The app passes none. */
export interface AppParts {
  makeScene?: (canvas: HTMLCanvasElement) => SceneApi;
  makeAudio?: () => AudioApi;
  /** Stands in for the `import()` of the Rings mode. */
  loadRings?: RingsLoader;
}

/** Sections the app fills and empties; `#loading` and `#overlay` are handled apart. */
const SECTIONS = ['menu', 'hud', 'practice', 'padpanel', 'result', 'summary', 'review'];

async function loadAll() {
  const scope = S.scope;
  const bar = $('load-bar'), label = $('load-label'), err = $('load-error'), retry = $('load-retry');
  err.hidden = true; retry.hidden = true; bar.style.width = '0%';
  label.textContent = t('load.title');
  try {
    await S.scene.load((done, total, what) => {
      if (scope.disposed) return;
      const pct = Math.round((100 * done) / total);
      bar.style.width = `${pct}%`;
      bar.parentElement!.setAttribute('aria-valuenow', String(pct));
      label.textContent = `${t('load.title')} · ${t(what === 'cars' ? 'load.cars' : 'load.arena')} ${done}/${total}`;
    });
    if (scope.disposed) return; // stopped while loading: this run has no menu to show
    S.scene.setCar(store.prefs.car);
    setScreen('menu');
    // Rings is not needed to show the menu. Fetch it once the menu is up and the browser is idle,
    // so opening it does not wait. A failure here says nothing: opening Rings tries again.
    scope.idle(() => { void S.rings.load(); });
  } catch (e) {
    if (scope.disposed) return;
    console.error(e);
    err.textContent = t('load.failed'); err.hidden = false;
    retry.textContent = t('load.retry'); retry.hidden = false;
    retry.focus();
  }
}

/** Put the page back the way index.html has it: every section empty and hidden, the loading card up. */
function resetPage() {
  for (const id of SECTIONS) { const el = $(id); mount(el); el.hidden = true; el.classList.remove('enter', 'intro'); }
  const overlay = $('overlay');
  mount(overlay); overlay.hidden = true; overlay.classList.remove('full');
  $('load-error').hidden = true; $('load-retry').hidden = true;
  $('load-bar').style.width = '0%';
  $('loading').hidden = false;
  delete $('ui').dataset.screen;
}

export function createApp(parts: AppParts = {}): App {
  let scope: Scope | null = null;

  return {
    get running() { return !!scope; },

    init() {
      if (scope) return;
      const run = scope = new Scope();
      applyLanguage(store.prefs.lang);
      document.documentElement.classList.toggle('reduced', store.prefs.reducedMotion);
      placeGuide();
      controller.init();
      const canvas = $<HTMLCanvasElement>('scene');
      const scene = parts.makeScene ? parts.makeScene(canvas) : new Scene3D(canvas);
      scene.motion = !store.prefs.reducedMotion;
      scene.effects = store.prefs.effects;
      scene.realistic = store.prefs.realistic;
      const audio = parts.makeAudio ? parts.makeAudio() : createAudio();
      audio.setEnabled(store.prefs.sound);
      // When Rings arrives, or fails to, the setup overlay that is waiting for it is drawn again.
      const rings = createLazyRings(scene.scene, parts.loadRings ?? importRings, () => {
        if (S.rings !== rings || S.overlays[S.overlays.length - 1] !== 'rings') return;
        S.overlayShown = ''; // another card: focus goes to its first control
        renderOverlay();
      }, {
        onRingHit: (speed) => audio.playRingHit(speed),
        onCarAction: (action, intensity) => {
          audio.playCarAction(action, intensity);
          if (action === 'jump') scene.jumpThrust(true);
          else if (action === 'double_jump') scene.jumpThrust(false);
        },
        onLanding: (strength) => scene.landDust(strength),
      });
      initState(run, scene, rings, audio);
      run.listen($('load-retry'), 'click', loadAll);
      const unlockAudio = () => audio.unlock();
      run.listen(window, 'pointerdown', unlockAudio, { passive: true });
      run.listen(window, 'keydown', unlockAudio, { passive: true });

      const ui = $('ui');
      ui.dataset.screen = S.screen;
      bindUi(ui, run);
      // Losing focus, hiding the tab or unplugging the controller pauses and drops held inputs.
      run.listen(window, 'blur', () => { controller.clear(); audio.setBoost(false); audio.setDrive(null); pause('pause.lost'); });
      run.listen(document, 'visibilitychange', () => { if (document.hidden) { controller.clear(); audio.setBoost(false); audio.setDrive(null); pause('pause.lost'); } });
      warnOnSaveError(ui);
      controller.onDisconnect = () => pause('pause.disc');
      controller.onChange = () => {
        const d = document.getElementById('menu-device');
        if (d && S.screen === 'menu') d.textContent = deviceLine(); else deviceLine();
        const topOv = S.overlays[S.overlays.length - 1];
        if ((topOv === 'settings' && !controller.capturing) || topOv === 'rings') renderOverlay();
        S.padKey = '';
      };
      startLoop();
      void loadAll();
    },

    dispose() {
      if (!scope) return;
      const run = scope;
      scope = null;
      run.dispose(); // frame loop, timers, listeners; a capture waiting on its signal ends here
      controller.dispose();
      store.onSaveError = null;
      clearNotice($('ui'));
      S.rings.dispose();
      S.audio.dispose();
      S.scene.dispose();
      resetPage();
    },
  };
}

/** Make the app and start it. Returns the handle, so the caller can stop and restart it. */
export function boot(): App {
  const app = createApp();
  app.init();
  return app;
}
