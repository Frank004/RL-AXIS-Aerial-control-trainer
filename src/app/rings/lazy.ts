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
import { html } from '../dom.ts';
import { t } from '../i18n.ts';
import type { RingsRuntime } from './index.ts';

export type RingsLoadState = 'idle' | 'loading' | 'ready' | 'failed';

/** Optional callbacks the app wires into the Rings runtime once loaded. */
export interface RingsHooks {
  onRingHit?: (impactSpeed: number) => void;
  onCarAction?: (action: CarSoundAction) => void;
}

/** Makes the mode for a scene, once its code is in. */
export type RingsFactory = (scene: THREE.Scene, hooks?: RingsHooks) => RingsRuntime;
/** Fetches the mode's code. */
export type RingsLoader = () => Promise<RingsFactory>;

export const importRings: RingsLoader = () => import('./index.ts').then((m) => m.createRingsRuntime);

export interface LazyRings extends RingsRuntime {
  readonly state: RingsLoadState;
  /**
   * Fetch the mode, or join the fetch already going; after a failure, try again. `report` logs a
   * failure to the console: for a load the player asked for, not for one started in the background.
   * The promise never rejects: it settles when `state` is `ready` or `failed`, or when the app stopped.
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

  const set = (s: RingsLoadState) => { state = s; onChange(); };

  return {
    get state() { return state; },

    load(report = false) {
      if (disposed || rt) return Promise.resolve();
      reportPending ||= report;
      if (pending) return pending;
      set('loading');
      // The fetch starts now; a loader that throws is a failed fetch like any other.
      const mine = pending = new Promise<RingsFactory>((resolve) => { resolve(loader()); }).then(
        (make) => {
          if (disposed) return;
          rt = make(scene, hooks);
          pending = null;
          set('ready');
        },
        (e: unknown) => {
          if (disposed) return;
          pending = null;
          if (reportPending) console.error(e);
          reportPending = false;
          set('failed');
        },
      );
      return mine;
    },

    get running() { return !!rt?.running; },
    get lastRun() { return rt?.lastRun ?? null; },
    start() { rt?.start(); },
    stop() { rt?.stop(); },
    setActive(on) { return rt ? rt.setActive(on) : null; },
    setupView(o) {
      if (rt) return rt.setupView(o);
      // The code is on its way, or did not arrive: the same words and Retry as the first load.
      return html`<div class="card rings-load" data-state="${state === 'failed' ? 'failed' : 'loading'}">
        <header><h2>${t('rings.title')}</h2>${o.backButton}</header>
        ${state === 'failed'
          ? html`<p class="error" role="alert">${t('load.failed')}</p>
            <div class="stack"><button class="btn primary" data-act="rings-retry" data-focus>${t('load.retry')}</button></div>`
          : html`<p class="msg" role="status">${t('load.title')}…</p>`}
      </div>`;
    },
    hudView() { return rt ? rt.hudView() : null; },
    refreshHud() { rt?.refreshHud(); },
    summaryView(navHint) { return rt ? rt.summaryView(navHint) : null; },
    update(dt, stick, controls) { return rt ? rt.update(dt, stick, controls) : null; },
    reset() { rt?.reset(); },
    toggleCamera() { rt?.toggleCamera(); },
    frame(timeSec, dtSec, lowDetail) { return rt ? rt.frame(timeSec, dtSec, lowDetail) : null; },
    boosting() { return !!rt && rt.boosting(); },
    supersonic() { return !!rt && rt.supersonic(); },
    driving(): DriveAudioState | null { return rt ? rt.driving() : null; },
    wheels() { return rt ? rt.wheels() : null; },

    dispose() {
      if (disposed) return;
      disposed = true;
      pending = null;
      rt?.dispose();
      rt = null;
    },
  };
}
