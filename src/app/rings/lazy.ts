/**
 * Rings, loaded when it is first needed.
 *
 * The mode itself (rings/index.ts: the world, the views and the simulation under core/rings) is
 * not part of what the browser fetches to show the menu. The app holds this stand-in from the
 * start instead. It is a `RingsRuntime` like the real one, so nothing that reads it every frame
 * has to ask whether the mode is there: until it is, there is no run, no frame and no HUD.
 *
 * This file is on the start-up path, so it takes only types from rings/index.ts. The one value it
 * takes is the `import()` in `importRings`.
 */
import type * as THREE from 'three';
import type { CarSoundAction, DriveAudioState } from '../audio.ts';
import { diagNote } from '../diag.ts';
import { html } from '../dom.ts';
import { t } from '../i18n.ts';
import type { RingsRuntime } from './index.ts';

/** `stalled`: the fetch has gone on for longer than `STALL_MS` and is still awaited; it becomes `ready` if it arrives. */
export type RingsLoadState = 'idle' | 'loading' | 'stalled' | 'ready' | 'failed';

/** How long the mode's code is waited for before the card offers a way out (ms). A phone that left the page while it was fetching may never get an answer. */
export const STALL_MS = 20000;

/** Optional callbacks the app wires into the Rings runtime once loaded. */
export interface RingsHooks {
  onRingHit?: (impactSpeed: number) => void;
  onCarAction?: (action: CarSoundAction, intensity?: number) => void;
  onLanding?: (strength: number) => void;
}

/** Makes the mode for a scene, once its code is in. */
export type RingsFactory = (scene: THREE.Scene, hooks?: RingsHooks) => RingsRuntime;
/** Fetches the mode's code. */
export type RingsLoader = () => Promise<RingsFactory>;

export const importRings: RingsLoader = () => import('./index.ts').then((m) => m.createRingsRuntime);

export interface LazyRings extends RingsRuntime {
  readonly state: RingsLoadState;
  /** Why the last load failed, in a few words; null when none has. */
  readonly error: string | null;
  /**
   * Fetch the mode, or join the fetch already going; after a failure, try again. `report` logs a
   * failure to the console: for a load the player asked for, not for one started in the background.
   * The promise never rejects: it settles when `state` is `ready` or `failed`, or when the app stopped.
   * A mode that cannot be made once its code is in is a failure like a fetch that fails.
   */
  load(report?: boolean): Promise<void>;
}

/**
 * `onChange` runs each time `state` changes, never after `dispose`. A fetch that ends after
 * `dispose` makes nothing: the factory is not called.
 */
export function createLazyRings(scene: THREE.Scene, loader: RingsLoader, onChange: () => void, hooks?: RingsHooks): LazyRings {
  let rt: RingsRuntime | null = null;
  let state: RingsLoadState = 'idle';
  let pending: Promise<void> | null = null;
  let reportPending = false;
  let disposed = false;
  let error: string | null = null;
  let watch: ReturnType<typeof setTimeout> | undefined;

  // A card that cannot be drawn must not leave the load unsettled: the state stands, and the console has the reason.
  const set = (s: RingsLoadState) => {
    state = s;
    diagNote('rings', error ? s + ' (' + error.slice(0, 60) + ')' : s);
    try { onChange(); } catch (e) { console.error(e); diagNote('rings', s + ', card not drawn (' + (e instanceof Error ? e.message : String(e)).slice(0, 60) + ')'); }
  };
  const unwatch = () => { clearTimeout(watch); watch = undefined; };

  return {
    get state() { return state; },
    get error() { return error; },

    load(report = false) {
      if (disposed || rt) return Promise.resolve();
      reportPending ||= report;
      if (pending) return pending;
      error = null;
      set('loading');
      unwatch();
      watch = setTimeout(() => { watch = undefined; if (!disposed && state === 'loading') set('stalled'); }, STALL_MS);
      // The fetch starts now; a loader that throws is a failed fetch like any other, and so is a mode that cannot be made.
      const mine = pending = new Promise<RingsFactory>((resolve) => { resolve(loader()); })
        .then((make) => { if (!disposed) rt = make(scene, hooks); })
        .then(
          () => {
            if (disposed) return;
            unwatch();
            pending = null;
            reportPending = false;
            set('ready');
          },
          (e: unknown) => {
            if (disposed) return;
            unwatch();
            pending = null;
            error = e instanceof Error ? e.message : String(e);
            if (reportPending) console.error(e);
            reportPending = false;
            set('failed');
          },
        );
      return mine;
    },

    get running() { return !!rt?.running; },
    get mapId() { return rt?.mapId ?? null; },
    get lastRun() { return rt?.lastRun ?? null; },
    start() { rt?.start(); },
    stop() { rt?.stop(); },
    setActive(on) { return rt ? rt.setActive(on) : null; },
    setupView(o) {
      if (rt) return rt.setupView(o);
      // The code is on its way, or did not arrive: the same words and Retry as the first load.
      if (state === 'failed') return html`<div class="card rings-load" data-state="failed">
        <header><h2>${t('rings.title')}</h2>${o.backButton}</header>
        <p class="error" role="alert">${t('load.failed')}</p>
        <div class="stack"><button class="btn primary" data-act="rings-retry" data-focus>${t('load.retry')}</button></div>
      </div>`;
      // Still awaited after a long while: asking again would only join the same fetch, so the way out is the page again.
      if (state === 'stalled') return html`<div class="card rings-load" data-state="stalled">
        <header><h2>${t('rings.title')}</h2>${o.backButton}</header>
        <p class="msg" role="status">${t('load.slow')}</p>
        <div class="stack"><button class="btn primary" data-act="reload" data-focus>${t('load.reload')}</button></div>
      </div>`;
      return html`<div class="card rings-load" data-state="loading">
        <header><h2>${t('rings.title')}</h2>${o.backButton}</header>
        <p class="msg" role="status">${t('load.title')}…</p>
      </div>`;
    },
    hudView() { return rt ? rt.hudView() : null; },
    refreshHud() { rt?.refreshHud(); },
    summaryView(navHint) { return rt ? rt.summaryView(navHint) : null; },
    update(dt, stick, controls) { return rt ? rt.update(dt, stick, controls) : null; },
    reset() { rt?.reset(); },
    toggleCamera() { rt?.toggleCamera(); },
    frame(timeSec, dtSec, lowDetail, realistic) { return rt ? rt.frame(timeSec, dtSec, lowDetail, realistic) : null; },
    boosting() { return !!rt && rt.boosting(); },
    supersonic() { return !!rt && rt.supersonic(); },
    driving(): DriveAudioState | null { return rt ? rt.driving() : null; },
    wheels() { return rt ? rt.wheels() : null; },

    dispose() {
      if (disposed) return;
      disposed = true;
      unwatch();
      pending = null;
      rt?.dispose();
      rt = null;
    },
  };
}
