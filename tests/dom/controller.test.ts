import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { controller, bindingLabel, identify, keyLabel } from '../../src/app/controller.ts';
import { store } from '../../src/app/store.ts';

/**
 * The input layer against a real DOM event loop (happy-dom): key edges, dropped inputs and the
 * two binding captures with their cancellation. The same flows run end to end in tests/e2e.
 */

interface PadState { id: string; index: number; connected: boolean; mapping: string; buttons: number[]; axes: number[] }
let slots: (PadState | null)[] = [];
const snapshot = (p: PadState) => ({
  id: p.id, index: p.index, connected: p.connected, mapping: p.mapping, timestamp: 0, axes: [...p.axes],
  buttons: p.buttons.map((v) => ({ pressed: v > 0.5, touched: v > 0, value: v })),
});
function plug(index = 0): PadState {
  const p: PadState = { id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index, connected: true, mapping: 'standard', buttons: Array.from({ length: 17 }, () => 0), axes: [0, 0, 0, 0] };
  slots[index] = p;
  window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: snapshot(p) }));
  return p;
}
function unplug(index = 0) {
  const p = slots[index];
  slots[index] = null;
  window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: { ...(p ? snapshot(p) : {}), index, connected: false } }));
}
const key = (type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init }));
/** Let the capture loop (requestAnimationFrame) run until the condition holds. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 5 });

beforeAll(() => {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => slots.map((p) => (p ? snapshot(p) : null)) });
  controller.init();
});
beforeEach(() => {
  slots = [null, null, null, null];
  controller.padIndex = null;
  controller.clear();
  controller.poll(); // settle "already held" bookkeeping left by clear()
  controller.flushEdges();
  controller.onDisconnect = null;
  controller.onChange = null;
});
// oxlint-disable-next-line vitest/no-standalone-expect -- invariant checked after every test
afterEach(() => { expect(controller.capturing).toBe(false); });

describe('keyboard', () => {
  it('reports a menu key once per press and ignores auto-repeat for edges', () => {
    key('keydown', 'KeyX');
    expect(controller.took('confirm')).toBe(true);
    expect(controller.took('confirm')).toBe(false);
    key('keydown', 'KeyX', { repeat: true });
    expect(controller.took('confirm')).toBe(false);
    key('keyup', 'KeyX');
    key('keydown', 'KeyX');
    expect(controller.took('confirm')).toBe(true);
  });

  it('maps bound keys to held play inputs and arrows to the stick', () => {
    key('keydown', 'KeyQ');
    key('keydown', 'KeyF');
    key('keydown', 'ArrowRight');
    key('keydown', 'ArrowUp');
    const raw = controller.poll();
    expect(raw.rollLeft).toBe(1);
    expect(raw.boost).toBe(true);
    expect([raw.sx, raw.sy]).toEqual([1, 1]);
    key('keyup', 'KeyQ');
    expect(controller.poll().rollLeft).toBe(0);
  });

  it('clear() drops every held key and pending edge', () => {
    key('keydown', 'KeyQ');
    key('keydown', 'KeyW');
    key('keydown', 'Escape');
    controller.clear();
    const raw = controller.poll();
    expect(raw.rollLeft).toBe(0);
    expect(raw.sy).toBe(0);
    expect(controller.took('pause')).toBe(false);
    expect(controller.pollRingsControls()).toEqual({ gas: 0, brake: 0, jump: false, boost: 0, handbrake: 0 });
  });

  it('an auto-repeat does not bring back a key that clear() dropped; a new press does', () => {
    key('keydown', 'KeyQ');
    key('keydown', 'KeyW');
    expect(controller.poll().rollLeft).toBe(1);
    controller.clear(); // a pause: the keys are still physically down
    key('keydown', 'KeyQ', { repeat: true });
    key('keydown', 'KeyW', { repeat: true });
    const held = controller.poll();
    expect([held.rollLeft, held.sy]).toEqual([0, 0]);
    expect(controller.pollRingsControls().gas).toBe(0);
    key('keyup', 'KeyQ');
    key('keydown', 'KeyQ');
    expect(controller.poll().rollLeft).toBe(1);
    key('keyup', 'KeyQ'); key('keyup', 'KeyW');
  });

  it('a held key keeps acting while it repeats, and a repeat still keeps the page from scrolling', () => {
    key('keydown', 'KeyQ');
    key('keydown', 'KeyQ', { repeat: true });
    expect(controller.poll().rollLeft).toBe(1);
    key('keyup', 'KeyQ');
    const repeat = new KeyboardEvent('keydown', { code: 'ArrowDown', bubbles: true, cancelable: true, repeat: true });
    window.dispatchEvent(repeat);
    expect(repeat.defaultPrevented).toBe(true);
    expect(controller.took('down')).toBe(false);
  });

  it('an arrow pressed inside a field does not move the menu focus', () => {
    const input = document.createElement('input');
    input.type = 'number';
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', bubbles: true }));
    expect(controller.took('down')).toBe(false);
    expect(controller.took('confirm')).toBe(false); // typing "x" in a number box is typing
    input.remove();
  });
});

describe('controller connection', () => {
  it('adopts the first controller and reads its buttons through the profile bindings', () => {
    const changed = vi.fn<() => void>();
    controller.onChange = changed;
    const p = plug();
    expect(controller.padIndex).toBe(0);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(controller.deviceKind()).toBe('xbox');
    p.buttons[2] = 1; p.buttons[5] = 1; p.axes[0] = 0.75;
    const raw = controller.poll();
    expect(raw.rollLeft).toBe(1);
    expect(raw.boost).toBe(true);
    expect(raw.sx).toBe(0.75);
    expect(controller.lastDevice).toBe('pad');
  });

  it('a button edge fires once however long the button is held', () => {
    const p = plug();
    controller.poll(); // one frame at rest, as in the app's frame loop
    p.buttons[0] = 1;
    controller.poll();
    expect(controller.took('confirm')).toBe(true);
    controller.poll(); controller.poll();
    expect(controller.took('confirm')).toBe(false);
  });

  it('Reset is the button the player bound: one press, one edge, on that button only', () => {
    const p = plug();
    controller.poll();
    p.buttons[8] = 1; controller.poll(); // View / Share: the default
    expect(controller.took('reset')).toBe(true);
    controller.poll(); controller.poll(); // still held
    expect(controller.took('reset')).toBe(false);
    p.buttons[8] = 0; controller.poll();

    const before = store.profile.pad.reset;
    try {
      store.profile.pad.reset = { kind: 'button', index: 11 }; // right stick click
      p.buttons[8] = 1; controller.poll();
      expect(controller.took('reset')).toBe(false); // the old button no longer resets
      p.buttons[8] = 0; controller.poll();
      p.buttons[11] = 1; controller.poll();
      expect(controller.took('reset')).toBe(true);
      p.buttons[11] = 0; controller.poll();

      // a trigger that the controller reports as an axis works too
      store.profile.pad.reset = { kind: 'axis', index: 3, dir: 1 };
      p.axes[3] = 0.9; controller.poll();
      expect(controller.took('reset')).toBe(true);
      controller.poll();
      expect(controller.took('reset')).toBe(false);
      p.axes[3] = 0; controller.poll();
      p.axes[3] = -0.9; controller.poll(); // the other way is not the binding
      expect(controller.took('reset')).toBe(false);
      p.axes[3] = 0; controller.poll();

      store.profile.pad.reset = null; // cleared: nothing resets
      for (let i = 0; i < 17; i++) p.buttons[i] = 1;
      controller.poll();
      expect(controller.took('reset')).toBe(false);
    } finally { store.profile.pad.reset = before; }
  });

  it('Reset on the keyboard is the bound key, R unless changed', () => {
    key('keydown', 'KeyR');
    expect(controller.took('reset')).toBe(true);
    key('keydown', 'KeyR', { repeat: true });
    expect(controller.took('reset')).toBe(false);
    key('keyup', 'KeyR');
    // the key is left to the browser: Cmd/Ctrl+R must still reload the page
    for (const init of [{}, { metaKey: true }, { ctrlKey: true }]) {
      const e = new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true, cancelable: true, ...init });
      window.dispatchEvent(e);
      expect(e.defaultPrevented, JSON.stringify(init)).toBe(false);
      key('keyup', 'KeyR');
    }
    controller.flushEdges();
    const before = store.profile.keys.reset;
    try {
      store.profile.keys.reset = 'Backspace';
      key('keydown', 'KeyR'); key('keyup', 'KeyR');
      expect(controller.took('reset')).toBe(false);
      key('keydown', 'Backspace'); key('keyup', 'Backspace');
      expect(controller.took('reset')).toBe(true);
    } finally { store.profile.keys.reset = before; }
  });

  it('clear() with a button down does not fire it again until it is released and pressed', () => {
    const p = plug();
    p.buttons[1] = 1;
    controller.clear();
    controller.poll();
    expect(controller.took('back')).toBe(false);
    p.buttons[1] = 0; controller.poll();
    p.buttons[1] = 1; controller.poll();
    expect(controller.took('back')).toBe(true);
  });

  it('unplugging the active controller clears inputs and notifies; another index does not', () => {
    const gone = vi.fn<() => void>();
    controller.onDisconnect = gone;
    const p = plug();
    p.buttons[2] = 1;
    key('keydown', 'KeyQ');
    unplug(3);
    expect(gone).not.toHaveBeenCalled();
    expect(controller.padIndex).toBe(0);
    unplug(0);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(controller.padIndex).toBeNull();
    expect(controller.pad()).toBeNull();
    const raw = controller.poll();
    expect(raw.rollLeft).toBe(0); // the held key went with it
  });
});

describe('binding capture', () => {
  it('captureKey resolves with the pressed key and swallows it', async () => {
    const cap = controller.captureKey();
    expect(controller.capturing).toBe(true);
    key('keydown', 'KeyX');
    await expect(cap).resolves.toBe('KeyX');
    expect(controller.capturing).toBe(false);
    expect(controller.took('confirm')).toBe(false); // the captured key did not also act as a menu key
  });

  it('captureKey is cancelled by Escape, which does not count as a pause press', async () => {
    const cap = controller.captureKey();
    key('keydown', 'Escape');
    await expect(cap).resolves.toBeUndefined();
    expect(controller.capturing).toBe(false);
    expect(controller.took('pause')).toBe(false);
  });

  it('capturePad: neutral, press, release, then resolves with the button', async () => {
    const p = plug();
    p.buttons[0] = 1; // still down from the click that started the capture
    const phases: string[] = [];
    const cap = controller.capturePad((ph) => phases.push(ph));
    expect(controller.capturing).toBe(true);
    expect(phases).toEqual(['neutral']);
    p.buttons[0] = 0;
    await until(() => expect(phases).toEqual(['neutral', 'press']));
    p.buttons[10] = 1;
    await until(() => expect(phases).toEqual(['neutral', 'press', 'release']));
    p.buttons[10] = 0;
    await expect(cap).resolves.toEqual({ kind: 'button', index: 10 });
    expect(controller.capturing).toBe(false);
  });

  it('capturePad takes an axis direction but never the stick axes', async () => {
    const p = plug();
    const phases: string[] = [];
    const cap = controller.capturePad((ph) => phases.push(ph));
    await until(() => expect(phases).toContain('press'));
    p.axes[0] = 1; p.axes[1] = -1;
    await new Promise((r) => setTimeout(r, 30));
    expect(phases).not.toContain('release');
    p.axes[0] = 0; p.axes[1] = 0;
    p.axes[2] = -1;
    await until(() => expect(phases).toContain('release'));
    p.axes[2] = 0;
    await expect(cap).resolves.toEqual({ kind: 'axis', index: 2, dir: -1 });
  });

  it('capturePad is cancelled by Escape in any phase and stops polling', async () => {
    const p = plug();
    const phases: string[] = [];
    const cap = controller.capturePad((ph) => phases.push(ph));
    await until(() => expect(phases).toContain('press'));
    p.buttons[4] = 1;
    await until(() => expect(phases).toContain('release'));
    key('keydown', 'Escape');
    await expect(cap).resolves.toBeUndefined();
    expect(controller.capturing).toBe(false);
    // The button is still down and then released: a cancelled capture must not report anything more.
    const seen = phases.length;
    p.buttons[4] = 0;
    await new Promise((r) => setTimeout(r, 30));
    expect(phases).toHaveLength(seen);
    controller.poll();
    expect(controller.took('pause')).toBe(false);
  });

  it('capturePad with no controller stays pending until Escape', async () => {
    const phases: string[] = [];
    const cap = controller.capturePad((ph) => phases.push(ph));
    await new Promise((r) => setTimeout(r, 30));
    expect(phases).toEqual(['neutral']);
    expect(controller.capturing).toBe(true);
    key('keydown', 'Escape');
    await expect(cap).resolves.toBeUndefined();
  });

  it('while capturing, keys do not reach the game', async () => {
    const cap = controller.capturePad(() => {});
    key('keydown', 'KeyX');
    key('keydown', 'KeyQ');
    expect(controller.took('confirm')).toBe(false);
    expect(controller.poll().rollLeft).toBe(0);
    key('keydown', 'Escape');
    await cap;
  });
});

describe('labels', () => {
  it('names buttons after the controller family', () => {
    expect(identify('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
    expect(identify('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('ps5');
    expect(identify('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('ps4');
    expect(identify('Some Arcade Stick')).toBe('generic');
    expect(bindingLabel({ kind: 'button', index: 5 }, 'xbox')).toBe('RB');
    expect(bindingLabel({ kind: 'button', index: 5 }, 'ps5')).toBe('R1');
    expect(bindingLabel({ kind: 'button', index: 5 }, 'generic')).toBe('Button 5');
    expect(bindingLabel({ kind: 'axis', index: 3, dir: -1 }, 'xbox')).toBe('Axis 3−');
    expect(bindingLabel(null, 'xbox')).toBeNull();
    expect(keyLabel('KeyF')).toBe('F');
    expect(keyLabel('ShiftLeft')).toBe('Shift');
    expect(keyLabel(null)).toBeNull();
  });
});
