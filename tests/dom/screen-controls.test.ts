import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { controller } from '../../src/app/controller.ts';
import { Scope } from '../../src/app/lifecycle.ts';
import { STICK_TRAVEL } from '../../src/app/screen-input.ts';
import { initState } from '../../src/app/state.ts';
import { store } from '../../src/app/store.ts';
import { decodePrefs, defaultPrefs } from '../../src/app/store-decode.ts';
import { syncScreenControls } from '../../src/app/ui/screen-controls.ts';

/** The on-screen controls in a real DOM event loop (happy-dom), and how they merge with the keyboard. */

let scope: Scope;
const q = (sel: string) => document.querySelector<HTMLElement>(sel)!;
const btn = (id: string) => q(`#screen-controls [data-b="${id}"]`);
const pointer = (el: Element, type: string, pointerId: number, x = 0, y = 0) =>
  el.dispatchEvent(new PointerEvent(type, { pointerId, clientX: x, clientY: y, bubbles: true, cancelable: true }));
const shown = () => [...document.querySelectorAll<HTMLElement>('#screen-controls [data-b]')].filter((e) => !e.hidden).map((e) => e.dataset.b);
const key = (type: 'keydown' | 'keyup', code: string) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));

beforeAll(() => {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
  controller.init();
});
beforeEach(() => {
  document.body.innerHTML = '<main id="ui"><section id="hud"></section></main>';
  scope = new Scope();
  initState(scope, {} as never, {} as never, {} as never);
  store.prefs.screenControls = true;
  controller.clear();
});
afterEach(() => { scope.dispose(); store.prefs.screenControls = false; store.prefs.screenRoll = 'left'; store.prefs.screenMirror = false; store.prefs.screenLayout = {}; store.prefs.screenSizes = defaultPrefs().screenSizes; });

describe('the setting', () => {
  it('is off from the factory and for stored prefs that never had it', () => {
    expect(decodePrefs({}).screenControls).toBe(false);
    expect(decodePrefs({ screenControls: 'yes' }).screenControls).toBe(false);
    expect(decodePrefs({ screenControls: true }).screenControls).toBe(true);
  });

  it('puts nothing in the page while off, and takes it all out when turned off', () => {
    store.prefs.screenControls = false;
    syncScreenControls('drive');
    expect(document.getElementById('screen-controls')).toBeNull();
    expect(document.documentElement.dataset.controls).toBeUndefined();
    store.prefs.screenControls = true;
    syncScreenControls('drive');
    expect(shown()).toEqual(['handbrake', 'roll', 'jump', 'gas', 'boost']);
    expect(document.documentElement.dataset.controls).toBe('drive');
    store.prefs.screenControls = false;
    syncScreenControls('drive');
    expect(document.getElementById('screen-controls')).toBeNull();
    expect(document.documentElement.dataset.controls).toBeUndefined();
  });

  it('goes away with the app', () => {
    syncScreenControls('air');
    expect(shown()).toEqual(['roll']);
    scope.dispose();
    expect(document.getElementById('screen-controls')).toBeNull();
    expect(document.documentElement.dataset.controls).toBeUndefined();
  });
});

describe('into the controller', () => {
  it('feeds the stick and Air Roll Left the way the keyboard does, and the driving buttons in Rings', () => {
    syncScreenControls('drive');
    pointer(q('.sc-zone'), 'pointerdown', 1, 100, 100);
    pointer(q('.sc-zone'), 'pointermove', 1, 100, 100 - STICK_TRAVEL);
    pointer(btn('gas'), 'pointerdown', 2);
    pointer(btn('jump'), 'pointerdown', 3);
    pointer(btn('handbrake'), 'pointerdown', 4);
    pointer(btn('roll'), 'pointerdown', 5);
    const raw = controller.poll();
    expect([raw.sx, raw.sy, raw.rollLeft, raw.airRoll, raw.boost]).toEqual([0, 1, 1, false, false]);
    expect(controller.pollRingsControls()).toEqual({ gas: 1, brake: 0, jump: true, boost: 0, handbrake: 1 });
    expect(btn('gas').classList.contains('down')).toBe(true);
    // A thumb on the controls moves no menu focus.
    for (const e of ['stickUp', 'up'] as const) expect(controller.took(e)).toBe(false);
  });

  it('rolls to the side chosen in Settings, and the button says which', () => {
    syncScreenControls('drive');
    expect(btn('roll').textContent).toBe('Air Roll L');
    store.prefs.screenRoll = 'right';
    syncScreenControls('drive');
    expect(btn('roll').textContent).toBe('Air Roll R');
    pointer(btn('roll'), 'pointerdown', 5);
    const raw = controller.poll();
    expect([raw.rollLeft, raw.rollRight]).toEqual([0, 1]);
  });

  it('lets a pushed stick take over the keys, and gives them back when it is lifted', () => {
    syncScreenControls('air');
    key('keydown', 'ArrowLeft');
    pointer(q('.sc-zone'), 'pointerdown', 1, 100, 100);
    expect(controller.poll().sx).toBe(-1);
    pointer(q('.sc-zone'), 'pointermove', 1, 100 + STICK_TRAVEL / 2, 100);
    expect(controller.poll().sx).toBe(0.5);
    pointer(q('.sc-zone'), 'pointerup', 1);
    expect(controller.poll().sx).toBe(-1);
    key('keyup', 'ArrowLeft');
  });

  it.each(['pointerup', 'pointercancel', 'lostpointercapture'])('releases on %s, only the finger that went', (type) => {
    syncScreenControls('drive');
    pointer(btn('gas'), 'pointerdown', 2);
    pointer(btn('jump'), 'pointerdown', 3);
    pointer(btn('jump'), type, 3);
    expect(controller.pollRingsControls()).toMatchObject({ gas: 1, jump: false });
    expect(btn('jump').classList.contains('down')).toBe(false);
    expect(btn('gas').classList.contains('down')).toBe(true);
  });

  it.each([
    ['the controller is cleared (focus lost, tab hidden, an overlay opening)', () => controller.clear()],
    ['the controls are hidden', () => syncScreenControls(null)],
  ])('releases everything when %s', (_why, drop) => {
    syncScreenControls('drive');
    pointer(q('.sc-zone'), 'pointerdown', 1, 100, 100);
    pointer(q('.sc-zone'), 'pointermove', 1, 100 + STICK_TRAVEL, 100);
    pointer(btn('gas'), 'pointerdown', 2);
    drop();
    expect(controller.poll().sx).toBe(0);
    expect(controller.pollRingsControls().gas).toBe(0);
    expect(btn('gas').classList.contains('down')).toBe(false);
    expect(q('.sc-knob').style.transform).toBe('');
  });
});

describe('the layout the player chose', () => {
  it('draws the controls again when it changes, and lets go of what was held', () => {
    syncScreenControls('drive');
    const factory = btn('gas').style.left;
    expect(document.documentElement.dataset.hand).toBeUndefined();
    pointer(btn('gas'), 'pointerdown', 2);
    store.prefs.screenMirror = true;
    syncScreenControls('drive');
    expect(btn('gas').style.left).not.toBe(factory);
    expect(q('.sc-zone').style.right).toBe('var(--sar)');
    expect(document.documentElement.dataset.hand).toBe('left');
    expect(controller.pollRingsControls().gas).toBe(0);
    syncScreenControls(null);
    expect(document.documentElement.dataset.hand).toBeUndefined();
  });

  it('asks a longer push of a larger stick', () => {
    store.prefs.screenSizes = { ...store.prefs.screenSizes, stick: 1.5 };
    syncScreenControls('air');
    expect(q('.sc-base').style.width).toBe('198px');
    pointer(q('.sc-zone'), 'pointerdown', 1, 100, 100);
    pointer(q('.sc-zone'), 'pointermove', 1, 100 + STICK_TRAVEL * 0.75, 100);
    expect(controller.poll().sx).toBeCloseTo(0.5);
  });
});
