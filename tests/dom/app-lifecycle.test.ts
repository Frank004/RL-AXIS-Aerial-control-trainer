import indexHtml from '../../index.html?raw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { manualFrames, trackListeners, type Frames } from './lifecycle-helpers.ts';
import { createApp, type App } from '../../src/app/game.ts';
import type { AudioApi, CarSoundAction, DriveAudioState } from '../../src/app/audio.ts';
import { controller } from '../../src/app/controller.ts';
import { createRingsRuntime, type RingsFrame, type RingsWorldLike } from '../../src/app/rings/index.ts';
import { STALL_MS, type RingsFactory } from '../../src/app/rings/lazy.ts';
import { S, type SceneApi } from '../../src/app/state.ts';
import { store } from '../../src/app/store.ts';
import { startMatch } from '../../src/app/modes/arcade.ts';
import { getLang, t } from '../../src/app/i18n.ts';
import { RingsSim, formatRingsTime, type RingsConfig, type RingsEvent } from '../../src/core/rings/index.ts';

/**
 * AXIS-06: the whole app, started and stopped in a DOM without WebGL. The 3D scene and the Rings
 * world are stand-ins (the two replaceable parts `createApp` and `createRingsRuntime` accept);
 * everything else is the real thing: state, screens, overlays, modes, actions, the frame loop.
 *
 * Animation frames are driven by hand, so "one frame loop" is a count. The same start/stop cycle
 * runs against the real renderer in tests/e2e/lifecycle.spec.ts.
 */
const PAGE = (() => {
  const doc = new DOMParser().parseFromString(indexHtml, 'text/html');
  for (const script of doc.querySelectorAll('script')) script.remove();
  return doc.body.innerHTML;
})();

/** A scene that draws nothing. `load` resolves when the test says so. */
function fakeScene() {
  const loads: { finish(): void; fail(): void }[] = [];
  const calls = { dispose: 0, made: 0 };
  const make = (): SceneApi => {
    calls.made++;
    const base: Record<string, unknown> = {
      scene: new THREE.Scene(),
      motion: true,
      effects: true,
      landscape: true,
      lowDetail: false,
      realisticOn: false,
      load: (onProgress: (done: number, total: number, label: 'cars' | 'arena') => void) => new Promise<void>((resolve, reject) => {
        loads.push({ finish: () => { onProgress(3, 3, 'arena'); resolve(); }, fail: () => reject(new Error('models unavailable')) });
      }),
      ballAnchor: () => null,
      dispose: () => { calls.dispose++; },
    };
    // Every other member of the scene is a setter the app calls and forgets: accept it and do nothing.
    return new Proxy(base, { get: (o, k: string) => (k in o ? o[k] : () => undefined) }) as unknown as SceneApi;
  };
  return { make, loads, calls };
}

const FRAME: RingsFrame = { playerPos: [0, 0, 0], playerQuat: [0, 0, 0, 1], camPos: [0, 5, -10], camLook: [0, 0, 0], fov: 58 };
function fakeWorld() {
  const calls = { dispose: 0, active: [] as boolean[] };
  const world: RingsWorldLike = {
    setActive: (on) => { calls.active.push(on); },
    setLowDetail: () => {},
    setLandscape: () => {}, setMist: () => {},
    setRealistic: () => {},
    sync: () => FRAME,
    dispose: () => { calls.dispose++; },
  };
  return { world, calls };
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const act = (section: string, name: string, v?: string) => $(section).querySelector<HTMLElement>(`[data-act="${name}"]${v === undefined ? '' : `[data-v="${v}"]`}`)!;
const key = (type: 'keydown' | 'keyup', code: string) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function fakeAudio() {
  const calls = {
    made: 0,
    dispose: 0,
    enabled: [] as boolean[],
    boost: [] as boolean[],
    drive: [] as (DriveAudioState | null)[],
    actions: [] as CarSoundAction[],
    ringHits: [] as (number | undefined)[],
  };
  const make = (): AudioApi => {
    calls.made++;
    return {
      setEnabled: (v) => { calls.enabled.push(v); },
      unlock: () => {},
      setBoost: (v) => { calls.boost.push(v); },
      setDrive: (v) => { calls.drive.push(v); },
      playCarAction: (a) => { calls.actions.push(a); },
      playRingHit: (speed) => { calls.ringHits.push(speed); },
      dispose: () => { calls.dispose++; },
    };
  };
  return { make, calls };
}

let frames: Frames;
let scene: ReturnType<typeof fakeScene>;
let audio: ReturnType<typeof fakeAudio>;
let world: ReturnType<typeof fakeWorld>;
/** Events the next Rings frame hands to the app, in place of the simulation's own. */
let ringsEvents: RingsEvent[] = [];
let app: App;
/** Stands in for the `import()` of the Rings mode. By default the code is there at once. */
let ringsLoad: () => Promise<RingsFactory>;
/** How many times the Rings mode was made. */
let ringsMade = 0;
/** What the app left for an idle moment. Nothing is idle until the test says so. */
let idle: Map<number, () => void>;
const runIdle = () => { const due = [...idle.values()]; idle.clear(); for (const fn of due) fn(); };

/** The Rings mode the app gets when its code "arrives": the real runtime over a stand-in world. */
const ringsFactory: RingsFactory = (s, hooks) => {
  ringsMade++;
  return createRingsRuntime(s, {
    ...hooks,
    makeWorld: () => world.world,
    makeSim: (cfg: RingsConfig) => {
      const sim = new RingsSim(cfg);
      const drain = sim.drainEvents.bind(sim);
      sim.drainEvents = () => (ringsEvents.length ? ringsEvents.splice(0) : drain());
      return sim;
    },
  });
};
function makeApp(): App {
  return createApp({ makeScene: scene.make, makeAudio: audio.make, loadRings: () => ringsLoad() });
}
/**
 * Start the app and let its models "load": it lands on the main menu. With `rings`, the idle
 * moment the app waits for comes too, and the Rings mode is in.
 */
async function start(rings = true) {
  app.init();
  scene.loads[scene.loads.length - 1].finish();
  await settle();
  if (rings) { runIdle(); await settle(); }
  frames.step(2);
}

beforeEach(() => {
  localStorage.clear();
  store.resetProfile(); store.resetStats();
  Object.assign(store.prefs, { lang: 'en', reducedMotion: true, ringsMap: 'beach', ringsMode: 'normal', ringsStartLevel: 1, level: 'easy', guideMode: 'learn', timerSec: 0 });
  document.body.innerHTML = PAGE;
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [null, null, null, null] });
  // happy-dom has no canvas drawing and no layout: the stick instruments get a context that accepts
  // anything, and focusing an element does not need to scroll to it.
  const ctx = new Proxy({}, { get: () => () => undefined });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
  if (!('scrollIntoView' in Element.prototype)) Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: () => {} });
  frames = manualFrames();
  idle = new Map();
  let nextIdle = 1;
  vi.stubGlobal('requestIdleCallback', (fn: () => void) => { idle.set(nextIdle, fn); return nextIdle++; });
  vi.stubGlobal('cancelIdleCallback', (id: number) => { idle.delete(id); });
  ringsLoad = () => Promise.resolve(ringsFactory);
  ringsMade = 0;
  scene = fakeScene();
  audio = fakeAudio();
  world = fakeWorld();
  ringsEvents = [];
  app = makeApp();
});
afterEach(() => {
  app.dispose();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('app init and dispose', () => {
  it('starts on the loading screen and lands on the menu when the models are in', async () => {
    app.init();
    expect(app.running).toBe(true);
    expect($('ui').dataset.screen).toBe('loading');
    expect($('loading').hidden).toBe(false);
    expect($('menu').hidden).toBe(true);
    scene.loads[0].finish();
    await settle();
    expect($('ui').dataset.screen).toBe('menu');
    expect($('loading').hidden).toBe(true);
    expect(act('menu', 'start')).not.toBeNull();
    expect(document.title).toBe(`AXIS — ${t('app.subtitle')}`);
  });

  it('init twice is one app: one scene, one frame loop, one set of listeners', async () => {
    const win = trackListeners(window), doc = trackListeners(document), ui = trackListeners($('ui'));
    app.init();
    const once = [win.live, doc.live, ui.live];
    app.init();
    app.init();
    expect([win.live, doc.live, ui.live]).toEqual(once);
    expect(scene.calls.made).toBe(1);
    expect(frames.queue.size).toBe(1);
    frames.step(5);
    expect(frames.queue.size).toBe(1);
  });

  it('start and stop, five times over: listeners and the frame loop never pile up, and nothing is left after a stop', async () => {
    const targets = [trackListeners(window), trackListeners(document), trackListeners($('ui')), trackListeners($('load-retry'))];
    const live = () => targets.map((x) => x.live);
    let once: number[] | null = null;
    for (let i = 0; i < 5; i++) {
      await start();
      once ??= live();
      expect(live(), `listeners after start ${i + 1}`).toEqual(once);
      expect(once.every((n) => n > 0)).toBe(true);
      expect(frames.queue.size, `frame loops after start ${i + 1}`).toBe(1);
      frames.step(10);
      expect(frames.queue.size).toBe(1);
      expect($('ui').dataset.screen).toBe('menu');

      app.dispose();
      expect(app.running).toBe(false);
      expect(live(), `listeners after stop ${i + 1}`).toEqual([0, 0, 0, 0]);
      expect(frames.queue.size, `frames after stop ${i + 1}`).toBe(0);
      app.dispose(); // twice: nothing more
      expect(scene.calls.dispose).toBe(i + 1);
      expect(audio.calls.dispose).toBe(i + 1);
      expect(world.calls.dispose).toBe(i + 1);
      frames.step(3);
      expect(frames.queue.size).toBe(0);
    }
    expect(scene.calls.made).toBe(5);
  });

  it('a stop puts the page back in its loading state and drops what the app had hooked', async () => {
    await start();
    act('menu', 'settings').click();
    expect($('overlay').hidden).toBe(false);
    const onSaveError = store.onSaveError;
    expect(onSaveError).not.toBeNull();

    app.dispose();
    expect($('loading').hidden).toBe(false);
    for (const id of ['menu', 'hud', 'practice', 'padpanel', 'result', 'summary', 'review', 'overlay']) {
      expect($(id).hidden, id).toBe(true);
      expect($(id).childNodes.length, id).toBe(0);
    }
    expect($('ui').dataset.screen).toBeUndefined();
    expect(store.onSaveError).toBeNull();
    expect(controller.onChange).toBeNull();
    expect(controller.onDisconnect).toBeNull();
  });

  it('after a stop nothing reacts; after the next start one click is one action', async () => {
    await start();
    app.dispose();
    key('keydown', 'KeyX');
    window.dispatchEvent(new Event('blur'));
    $('ui').dispatchEvent(new Event('click', { bubbles: true }));
    frames.step(3);
    expect($('menu').childNodes.length).toBe(0);
    key('keyup', 'KeyX');

    for (let i = 0; i < 3; i++) { await start(); app.dispose(); }
    await start();
    act('menu', 'settings').click();
    act('overlay', 'set-tab', 'interface').click();
    act('overlay', 'lang').click(); // with a listener registered twice this would toggle back
    expect(getLang()).toBe('es');
    expect(document.documentElement.lang).toBe('es');
    expect(document.title).toBe(`AXIS — ${t('app.subtitle')}`);
    act('overlay', 'lang').click();
    expect(getLang()).toBe('en');
  });

  it('a stop while the models are loading: the load that finishes later shows nothing', async () => {
    app.init();
    app.dispose();
    scene.loads[0].finish();
    await settle();
    expect($('menu').hidden).toBe(true);
    expect($('menu').childNodes.length).toBe(0);
    expect($('loading').hidden).toBe(false);
    expect(frames.queue.size).toBe(0);

    // ...and neither does one that fails later: no error card from a run that is gone.
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    app.init();
    app.dispose();
    scene.loads[1].fail();
    await settle();
    expect($('load-error').hidden).toBe(true);
    expect(error).not.toHaveBeenCalled();

    await start();
    expect($('ui').dataset.screen).toBe('menu');
  });

  it('a failed load offers a retry, and the retry works', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    app.init();
    scene.loads[0].fail();
    await settle();
    expect(error).toHaveBeenCalledTimes(1);
    expect($('load-error').hidden).toBe(false);
    expect($('load-retry').hidden).toBe(false);
    $('load-retry').click();
    expect($('load-error').hidden).toBe(true);
    scene.loads[1].finish();
    await settle();
    expect($('ui').dataset.screen).toBe('menu');
  });
});

describe('binding captures and the app', () => {
  const openControls = () => { act('menu', 'settings').click(); act('overlay', 'set-tab', 'controls').click(); };

  it('Escape cancels a capture: its listener and loop are gone and the settings work again', async () => {
    await start();
    openControls();
    const win = trackListeners(window);
    const loop = frames.queue.size;
    act('overlay', 'bind-pad', 'boost').click();
    expect(controller.capturing).toBe(true);
    expect($('cap-status').textContent).toBe(`${t('dev.none')} (${t('set.capture.cancel')})`);
    expect(win.live).toBe(1);
    expect(frames.queue.size).toBe(loop + 1);

    key('keydown', 'Escape');
    await settle();
    expect(controller.capturing).toBe(false);
    expect(win.live).toBe(0);
    expect(frames.queue.size).toBe(loop);
    expect($('cap-status').textContent).toBe(t('set.keys'));
    act('overlay', 'set-tab', 'interface').click();
    expect(act('overlay', 'set-tab', 'interface').getAttribute('aria-selected')).toBe('true');
    frames.step(3);
    expect(frames.queue.size).toBe(loop);
  });

  it('a tap anywhere gives a capture up, and does nothing else: without a keyboard there is no Escape', async () => {
    await start();
    openControls();
    const saved = JSON.stringify(store.profile);
    const win = trackListeners(window);
    const loop = frames.queue.size;
    for (const [bind, tap] of [['bind-pad', () => act('overlay', 'set-tab', 'interface')], ['bind-key', () => act('overlay', 'bind-key', 'jump')], ['bind-pad', () => $('overlay').querySelector<HTMLElement>('h3')!]] as const) {
      act('overlay', bind, 'boost').click();
      expect(controller.capturing).toBe(true);
      tap().click(); // on a tab, on another slot, on a heading: the wait ends and the tap is spent
      await settle();
      expect(controller.capturing).toBe(false);
      expect(win.live).toBe(0);
      expect(frames.queue.size).toBe(loop);
      expect(act('overlay', 'set-tab', 'controls').getAttribute('aria-selected')).toBe('true');
      expect($('cap-status').textContent).toBe(t('set.keys'));
      expect(JSON.stringify(store.profile)).toBe(saved);
    }
    // and the page works again at once
    act('overlay', 'set-tab', 'interface').click();
    expect(act('overlay', 'set-tab', 'interface').getAttribute('aria-selected')).toBe('true');
  });

  it('a key capture cancelled with Escape leaves the binding and the screen as they were', async () => {
    await start();
    openControls();
    const before = store.profile.keys.boost;
    const win = trackListeners(window);
    act('overlay', 'bind-key', 'boost').click();
    expect($('cap-status').textContent).toBe(t('set.capture.key'));
    expect(win.live).toBe(1);
    key('keydown', 'Escape');
    await settle();
    expect(win.live).toBe(0);
    expect(store.profile.keys.boost).toBe(before);
    expect($('overlay').hidden).toBe(false);
    expect($('cap-status').textContent).toBe(t('set.keys'));

    act('overlay', 'bind-key', 'boost').click();
    key('keydown', 'KeyG');
    await settle();
    expect(store.profile.keys.boost).toBe('KeyG');
    expect(controller.capturing).toBe(false);
  });

  it('stopping the app during a capture ends it: no listener, no loop, and the next start is usable', async () => {
    await start();
    openControls();
    const win = trackListeners(window);
    const saved = JSON.stringify(store.profile.pad);
    act('overlay', 'bind-pad', 'boost').click();
    expect(controller.capturing).toBe(true);

    app.dispose();
    await settle();
    expect(controller.capturing).toBe(false);
    expect(win.live).toBe(0);
    expect(frames.queue.size).toBe(0);
    expect(JSON.stringify(store.profile.pad)).toBe(saved);
    expect($('overlay').childNodes.length).toBe(0); // the cancelled capture did not redraw a screen that is gone

    await start();
    openControls();
    act('overlay', 'set-tab', 'gameplay').click();
    expect(act('overlay', 'set-tab', 'gameplay').getAttribute('aria-selected')).toBe('true');
  });
});

describe('switching modes', () => {
  const visible = () => ['loading', 'menu', 'hud', 'practice', 'padpanel', 'result', 'summary', 'review', 'overlay'].filter((id) => !$(id).hidden);
  const toMenu = () => { key('keydown', 'Escape'); key('keyup', 'Escape'); frames.step(); act('overlay', 'menu').click(); frames.step(); };

  it('each mode shows its own sections and leaves nothing of the previous one behind', async () => {
    await start();
    expect(visible()).toEqual(['menu']);

    act('menu', 'practice').click();
    frames.step(2);
    expect($('ui').dataset.screen).toBe('practice');
    expect(visible()).toEqual(['practice', 'padpanel']);
    expect(S.round).toBeNull();
    expect(S.match).toBeNull();

    toMenu();
    expect(visible()).toEqual(['menu']);
    act('menu', 'start').click();
    frames.step(2);
    expect($('ui').dataset.screen).toBe('arcade');
    expect(visible()).toEqual(['hud', 'padpanel']);
    expect($('h-round').textContent).toBe('1/10');
    expect(S.match).not.toBeNull();

    toMenu();
    expect(S.match).toBeNull();
    expect(S.round).toBeNull();
    act('menu', 'rings').click();
    expect(visible()).toEqual(['menu', 'overlay']);
    act('overlay', 'rings-go').click();
    frames.step(2);
    expect($('ui').dataset.screen).toBe('rings');
    expect(visible()).toEqual(['hud']);
    expect($('r-level').textContent).toBe('1/20');
    expect(S.rings.running).toBe(true);
    expect(world.calls.active[world.calls.active.length - 1]).toBe(true);

    toMenu();
    expect(S.rings.running).toBe(false);
    expect(world.calls.active[world.calls.active.length - 1]).toBe(false);
    expect(visible()).toEqual(['menu']);
    act('menu', 'endless').click();
    frames.step(2);
    expect(visible()).toEqual(['hud', 'padpanel']);
    expect($('h-lives')).not.toBeNull();
    expect(S.match?.endless).toBeDefined();
  });

  it('the same seed gives the same match before and after visiting the other modes', async () => {
    await start();
    startMatch(20261213);
    const first = JSON.stringify(S.match!.spec);
    frames.step(3);

    toMenu();
    act('menu', 'practice').click();
    frames.step(30);
    toMenu();
    act('menu', 'rings').click();
    act('overlay', 'rings-go').click();
    frames.step(30);
    toMenu();
    act('menu', 'endless').click();
    frames.step(30);
    toMenu();

    startMatch(20261213);
    expect(JSON.stringify(S.match!.spec)).toBe(first);
    startMatch(20261214);
    expect(JSON.stringify(S.match!.spec)).not.toBe(first);
  });

  it('a round played with the same inputs ends on the same error whatever was played before it', async () => {
    await start();
    const play = () => {
      startMatch(77);
      const sim = S.round!.sim;
      // Fixed steps and a fixed input, straight into the round's simulator: no frame timing involved.
      while (!sim.done) sim.advance(1 / 120, () => ({ sx: 0.4, sy: -0.3, rollLeft: 0, rollRight: 0.5, airRoll: false, boost: false }));
      return sim.finalErrorDeg;
    };
    const before = play();
    toMenu();
    act('menu', 'rings').click();
    act('overlay', 'rings-go').click();
    frames.step(20);
    toMenu();
    act('menu', 'practice').click();
    frames.step(20);
    toMenu();
    expect(play()).toBe(before);
  });
});

describe('Rings from start to summary', () => {
  it('finishing the course saves the time and shows the summary; Play again starts a new run', async () => {
    await start();
    act('menu', 'rings').click();
    act('overlay', 'rings-go').click();
    frames.step(3);
    expect(store.ringsBest('normal', 'beach')).toBeUndefined();

    ringsEvents = [{ type: 'finish', elapsedSec: 83.4, deaths: 2, mapId: 'beach', mode: 'normal', route: 'course', ranked: true }];
    frames.step();
    expect($('ui').dataset.screen).toBe('summary');
    const card = $('summary').querySelector('.rings-summary')!;
    expect(card.querySelector('h2')!.textContent).toBe(`${t('rings.sum.title')} · ${t('rings.map.beach')}`);
    const tiles = [...card.querySelectorAll('.tile')].map((x) => [x.querySelector('label')!.textContent, x.querySelector('b')!.textContent]);
    expect(tiles).toEqual([
      [t('rings.hud.time'), formatRingsTime(83.4)],
      [t('rings.hud.deaths'), '2'],
      [t('sum.newRecord'), formatRingsTime(83.4)],
    ]);
    expect(store.ringsBest('normal', 'beach')).toMatchObject({ timeSec: 83.4, deaths: 2 });
    expect($('hud').hidden).toBe(true);
    expect(world.calls.active[world.calls.active.length - 1]).toBe(false);
    expect(document.activeElement).toBe(act('summary', 'rings-again'));

    act('summary', 'rings-again').click();
    frames.step(2);
    expect($('ui').dataset.screen).toBe('rings');
    expect($('r-deaths').textContent).toBe('0');
    expect(S.rings.lastRun).toBeNull();

    // A slower finish is not a record: the best time stays.
    ringsEvents = [{ type: 'finish', elapsedSec: 99, deaths: 0, mapId: 'beach', mode: 'normal', route: 'course', ranked: true }];
    frames.step();
    const second = [...$('summary').querySelectorAll('.tile')].map((x) => x.querySelector('b')!.textContent);
    expect(second).toEqual([formatRingsTime(99), '0', formatRingsTime(83.4)]);
    act('summary', 'menu').click();
    expect($('ui').dataset.screen).toBe('menu');
    expect(S.rings.running).toBe(false);
  });

  it('Reset by key asks first: one press shows the question, a second resets; left alone the question goes away; the screen button does not ask', async () => {
    await start();
    act('menu', 'rings').click();
    act('overlay', 'rings-go').click();
    frames.step(3);
    const banner = $('r-banner');
    const tapReset = () => { key('keydown', 'KeyR'); key('keyup', 'KeyR'); frames.step(); };

    tapReset();
    expect(banner.dataset.kind).toBe('ask');
    expect(banner.querySelector('.rings-ask')!.textContent).toBe(t('rings.resetAsk'));
    expect(banner.querySelector('small')!.textContent).toBe(t('rings.resetAsk.sub', 'R'));
    expect($('r-deaths').textContent).toBe('0');

    frames.step(200); // over three seconds with no second press
    expect(banner.dataset.kind).toBe('ready');
    expect($('r-deaths').textContent).toBe('0');

    tapReset(); // so this one asks again
    expect(banner.dataset.kind).toBe('ask');
    expect($('r-deaths').textContent).toBe('0');
    tapReset();
    expect(banner.dataset.kind).toBe('fail');
    expect(banner.querySelector('.miss')!.textContent).toBe(t('rings.reason.manual'));
    expect($('r-deaths').textContent).toBe('1');

    frames.step(200); // back on the pad
    expect(banner.dataset.kind).toBe('ready');
    tapReset(); // a press from before the reset does not count towards the next one
    expect(banner.dataset.kind).toBe('ask');
    frames.step(200);
    act('hud', 'rings-reset').click();
    frames.step();
    expect($('r-deaths').textContent).toBe('2');
    act('hud', 'pause').click();
  });

  it('an Endless finish keeps its own best, apart from the level-by-level one, and the summary names the route', async () => {
    await start();
    store.prefs.ringsRoute = 'endless';
    act('menu', 'rings').click();
    act('overlay', 'rings-go').click();
    frames.step(3);
    expect($('hud').querySelector('.rings-clock label')!.textContent).toBe(`${t('rings.map.beach')} · ${t('rings.route.endless')}`);

    ringsEvents = [{ type: 'finish', elapsedSec: 640.5, deaths: 11, mapId: 'beach', mode: 'normal', route: 'endless', ranked: true }];
    frames.step();
    expect($('ui').dataset.screen).toBe('summary');
    const card = $('summary').querySelector('.rings-summary')!;
    expect(card.querySelector('header .dim')!.textContent).toBe(t('rings.route.endless'));
    expect(store.ringsBest('normal', 'beach', 'endless')).toMatchObject({ timeSec: 640.5, deaths: 11 });
    expect(store.ringsBest('normal', 'beach')).toBeUndefined();
    expect(store.stats.rings['endless:beach']).toBeDefined();
    act('summary', 'menu').click();
  });

  it('plays ring collision, jump/flip/land, boost, and driving audio during Rings play', async () => {
    await start();
    act('menu', 'rings').click();
    act('overlay', 'rings-go').click();
    frames.step(2);

    ringsEvents = [
      { type: 'ring_hit', level: 1, ringIndex: 0, impactSpeed: 22.5 },
      { type: 'jump_action', action: 'jump' },
      { type: 'jump_action', action: 'flip' },
      { type: 'jump_action', action: 'land' },
    ];
    frames.step();
    expect(audio.calls.ringHits).toEqual([22.5]);
    expect(audio.calls.actions).toEqual(['jump', 'flip', 'land']);

    // Gas on the start platform drives continuous engine audio
    key('keydown', store.profile.keys.gas!);
    frames.step(3);
    expect(audio.calls.drive.at(-1)?.active).toBe(true);
    expect(audio.calls.drive.at(-1)?.throttle).toBeGreaterThan(0);
    key('keyup', store.profile.keys.gas!);

    key('keydown', store.profile.keys.boost!);
    frames.step(2);
    expect(audio.calls.boost.at(-1)).toBe(true);

    key('keyup', store.profile.keys.boost!);
    frames.step(10);
    expect(audio.calls.boost.at(-1)).toBe(false);
  });
});

describe('Rings arrives after the menu', () => {
  /** A fetch of the Rings mode that ends when the test says so. */
  function heldLoad() {
    const calls: { arrive(): void; fail(): void }[] = [];
    ringsLoad = () => new Promise<RingsFactory>((resolve, reject) => {
      calls.push({ arrive: () => resolve(ringsFactory), fail: () => reject(new Error('rings unavailable')) });
    });
    return calls;
  }
  const loadCard = () => $('overlay').querySelector<HTMLElement>('.rings-load');

  it('the menu is up without Rings: it is fetched at the first idle moment, once, and made once', async () => {
    const calls = heldLoad();
    await start(false);
    expect($('ui').dataset.screen).toBe('menu');
    expect(calls.length).toBe(0); // nothing asked for it on the way to the menu
    expect(S.rings.state).toBe('idle');
    expect(idle.size).toBe(1);
    frames.step(20); // every per-frame reader runs with the mode absent
    expect(S.rings.running).toBe(false);

    runIdle();
    expect(S.rings.state).toBe('loading');
    void S.rings.load(); void S.rings.load(true); // joining the fetch in flight is not a second one
    expect(calls.length).toBe(1);
    calls[0].arrive();
    await settle();
    expect(S.rings.state).toBe('ready');
    expect(ringsMade).toBe(1);
    await S.rings.load();
    expect(calls.length).toBe(1);
    expect(ringsMade).toBe(1);

    act('menu', 'rings').click();
    expect(loadCard()).toBeNull();
    expect(act('overlay', 'rings-go')).not.toBeNull();
  });

  it('opened before it is in: the overlay says it is loading, then becomes the setup with the focus on it', async () => {
    const calls = heldLoad();
    await start(false);
    act('menu', 'rings').click();
    expect(calls.length).toBe(1); // opening asks for it without waiting for the idle moment
    expect(loadCard()!.dataset.state).toBe('loading');
    expect(loadCard()!.querySelector('[role="status"]')!.textContent).toContain(t('load.title'));
    expect(act('overlay', 'rings-go')).toBeNull();
    expect(document.activeElement).toBe(act('overlay', 'close'));
    frames.step(5);
    runIdle(); // the idle moment comes while it is loading: still one fetch
    expect(calls.length).toBe(1);

    calls[0].arrive();
    await settle();
    expect(loadCard()).toBeNull();
    expect(act('overlay', 'rings-go')).not.toBeNull();
    expect($('overlay').contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe($('overlay').querySelector('[data-focus]'));
    act('overlay', 'rings-go').click();
    frames.step(3);
    expect($('ui').dataset.screen).toBe('rings');
    expect(S.rings.running).toBe(true);
  });

  it('closed while loading: the mode arriving later opens nothing', async () => {
    const calls = heldLoad();
    await start(false);
    act('menu', 'rings').click();
    act('overlay', 'close').click();
    expect($('overlay').hidden).toBe(true);
    act('menu', 'settings').click();
    const settings = $('overlay').firstElementChild;
    calls[0].arrive();
    await settle();
    expect(S.rings.state).toBe('ready');
    expect($('overlay').firstElementChild).toBe(settings); // the overlay that is up was not redrawn
    expect(loadCard()).toBeNull();
  });

  it('a fetch that fails offers Retry, and Retry works; the failure is reported once', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = heldLoad();
    await start(false);
    act('menu', 'rings').click();
    calls[0].fail();
    await settle();
    expect(error).toHaveBeenCalledTimes(1);
    expect(S.rings.state).toBe('failed');
    expect(loadCard()!.dataset.state).toBe('failed');
    expect(loadCard()!.querySelector('[role="alert"]')!.textContent).toBe(t('load.failed'));
    expect(act('overlay', 'rings-retry').textContent).toBe(t('load.retry'));
    expect(document.activeElement).toBe(act('overlay', 'rings-retry'));
    expect(act('overlay', 'close')).not.toBeNull(); // the way back is still there
    frames.step(5);

    act('overlay', 'rings-retry').click();
    expect(calls.length).toBe(2);
    expect(loadCard()!.dataset.state).toBe('loading');
    calls[1].arrive();
    await settle();
    expect(act('overlay', 'rings-go')).not.toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    expect(ringsMade).toBe(1);
  });

  it('a mode that cannot be made once its code is in is a failure with Retry, not a card that loads for ever', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    ringsLoad = () => Promise.resolve<RingsFactory>((s, hooks) => {
      if (broken) throw new Error('no world');
      return ringsFactory(s, hooks);
    });
    await start(false);
    act('menu', 'rings').click();
    await settle();
    expect(S.rings.state).toBe('failed');
    expect(S.rings.error).toBe('no world');
    expect(error).toHaveBeenCalledTimes(1);
    expect(loadCard()!.dataset.state).toBe('failed');
    expect(act('overlay', 'rings-retry')).not.toBeNull();

    broken = false;
    act('overlay', 'rings-retry').click();
    await settle();
    expect(S.rings.state).toBe('ready');
    expect(S.rings.error).toBeNull();
    expect(act('overlay', 'rings-go')).not.toBeNull();
    expect(ringsMade).toBe(1);
  });

  it('a fetch that does not answer: after a while the card offers to reload the page, and the mode arriving late still opens the setup', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const calls = heldLoad();
      await start(false);
      act('menu', 'rings').click();
      vi.advanceTimersByTime(STALL_MS - 1);
      expect(loadCard()!.dataset.state).toBe('loading');
      vi.advanceTimersByTime(1);
      expect(S.rings.state).toBe('stalled');
      expect(loadCard()!.dataset.state).toBe('stalled');
      expect(loadCard()!.querySelector('[role="status"]')!.textContent).toBe(t('load.slow'));
      expect(act('overlay', 'reload').textContent).toBe(t('load.reload'));
      expect(document.activeElement).toBe(act('overlay', 'reload'));
      expect(act('overlay', 'close')).not.toBeNull();

      // Closed and opened again: the same fetch is still the one awaited.
      act('overlay', 'close').click();
      act('menu', 'rings').click();
      expect(calls.length).toBe(1);
      expect(loadCard()!.dataset.state).toBe('stalled');

      calls[0].arrive();
      await settle();
      expect(S.rings.state).toBe('ready');
      expect(loadCard()).toBeNull();
      expect(act('overlay', 'rings-go')).not.toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a fetch that answers in time, or an app that stops, leaves no clock running', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const calls = heldLoad();
      await start(false);
      const before = vi.getTimerCount();
      act('menu', 'rings').click();
      expect(vi.getTimerCount()).toBe(before + 1);
      calls[0].arrive();
      await settle();
      expect(vi.getTimerCount()).toBe(before);

      app.dispose();
      app = makeApp();
      const again = heldLoad();
      await start(false);
      act('menu', 'rings').click();
      expect(again.length).toBe(1);
      app.dispose();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a background fetch that fails says nothing, and opening Rings tries again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = heldLoad();
    await start(false);
    runIdle();
    calls[0].fail();
    await settle();
    expect(error).not.toHaveBeenCalled();
    expect(S.rings.state).toBe('failed');
    expect($('overlay').hidden).toBe(true);
    expect($('ui').dataset.screen).toBe('menu');

    act('menu', 'rings').click();
    expect(calls.length).toBe(2);
    expect(loadCard()!.dataset.state).toBe('loading'); // not the stale failure
    calls[1].arrive();
    await settle();
    expect(act('overlay', 'rings-go')).not.toBeNull();
  });

  it('a stop before the idle moment cancels it; a stop during the fetch makes no mode, then or later', async () => {
    const calls = heldLoad();
    await start(false);
    expect(idle.size).toBe(1);
    app.dispose();
    expect(idle.size).toBe(0);
    expect(calls.length).toBe(0);

    await start(false);
    act('menu', 'rings').click();
    expect(calls.length).toBe(1);
    const stopped = S.rings;
    app.dispose();
    calls[0].arrive();
    await settle();
    expect(ringsMade).toBe(0);
    expect(world.calls.dispose).toBe(0);
    expect(stopped.state).toBe('loading'); // it never became ready
    expect(stopped.running).toBe(false);
    expect($('overlay').hidden).toBe(true);
    expect($('overlay').childNodes.length).toBe(0);

    // ...and neither does a fetch that fails after the stop: no report, no card.
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await start(false);
    act('menu', 'rings').click();
    app.dispose();
    calls[1].fail();
    await settle();
    expect(error).not.toHaveBeenCalled();
    expect($('overlay').childNodes.length).toBe(0);

    // The next start is a whole app with its own Rings; the late arrival of the old fetch did not touch it.
    await start(false);
    act('menu', 'rings').click();
    expect(loadCard()!.dataset.state).toBe('loading');
    calls[2].arrive();
    await settle();
    expect(ringsMade).toBe(1);
    act('overlay', 'rings-go').click();
    frames.step(3);
    expect(S.rings.running).toBe(true);
    app.dispose();
    expect(world.calls.dispose).toBe(1);
  });

  it('started and stopped five times with Rings in: one mode per start, each one disposed', async () => {
    for (let i = 0; i < 5; i++) {
      await start();
      expect(S.rings.state).toBe('ready');
      expect(idle.size).toBe(0);
      app.dispose();
      app.dispose();
    }
    expect(ringsMade).toBe(5);
    expect(world.calls.dispose).toBe(5);
  });
});
