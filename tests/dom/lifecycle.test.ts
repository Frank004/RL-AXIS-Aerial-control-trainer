import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scope } from '../../src/app/lifecycle.ts';
import { manualFrames, trackListeners } from './lifecycle-helpers.ts';
import { controller } from '../../src/app/controller.ts';

/**
 * AXIS-06: whatever a part of the app registers (listeners, frames, timers) is gone after
 * `dispose`, starting and stopping it again never stacks a second copy, and a capture that is
 * cancelled lets go of its listener and its polling loop.
 *
 * Animation frames are driven by hand here, so "one loop" is a count and not a timing guess.
 */
const key = (type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init }));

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

beforeEach(() => {
  slots = [null, null, null, null];
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => slots.map((p) => (p ? snapshot(p) : null)) });
});
afterEach(() => { controller.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Scope', () => {
  it('removes its listeners on dispose and ignores registrations afterwards', () => {
    const scope = new Scope();
    const heard = vi.fn<() => void>();
    scope.listen(window, 'blur', heard);
    scope.listen(document, 'visibilitychange', heard);
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(heard).toHaveBeenCalledTimes(2);

    scope.dispose();
    expect(scope.disposed).toBe(true);
    expect(scope.signal.aborted).toBe(true);
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    scope.listen(window, 'blur', heard); // too late: not registered
    window.dispatchEvent(new Event('blur'));
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('cancels pending frames and timers, and schedules nothing once disposed', () => {
    vi.useFakeTimers();
    const frames = manualFrames();
    const scope = new Scope();
    const ran = vi.fn<() => void>();
    scope.frame(ran);
    scope.timeout(ran, 50);
    expect(scope.pendingFrames).toBe(1);
    expect(scope.pendingTimers).toBe(1);

    scope.dispose();
    expect(frames.queue.size).toBe(0);
    expect(scope.pendingFrames).toBe(0);
    expect(scope.pendingTimers).toBe(0);
    frames.step();
    vi.advanceTimersByTime(100);
    expect(scope.frame(ran)).toBe(0);
    expect(scope.timeout(ran, 1)).toBeUndefined();
    vi.advanceTimersByTime(100);
    expect(frames.queue.size).toBe(0);
    expect(ran).not.toHaveBeenCalled();
  });

  it('forgets a frame or a timer once it has run, or once it was cancelled by hand', () => {
    vi.useFakeTimers();
    const frames = manualFrames();
    const scope = new Scope();
    const ran = vi.fn<() => void>();
    scope.frame(ran);
    frames.step();
    scope.timeout(ran, 10);
    vi.advanceTimersByTime(10);
    expect(ran).toHaveBeenCalledTimes(2);
    expect([scope.pendingFrames, scope.pendingTimers]).toEqual([0, 0]);

    scope.cancelFrame(scope.frame(ran));
    scope.clearTimeout(scope.timeout(ran, 10));
    frames.step();
    vi.advanceTimersByTime(10);
    expect(ran).toHaveBeenCalledTimes(2);
    expect([scope.pendingFrames, scope.pendingTimers]).toEqual([0, 0]);
  });

  it('idle work runs once when the browser is idle, is cancelled by dispose, and falls back to a timer without requestIdleCallback', () => {
    vi.useFakeTimers();
    const waiting = new Map<number, { fn: () => void; timeout: number | undefined }>();
    let next = 1;
    vi.stubGlobal('requestIdleCallback', (fn: () => void, o?: { timeout?: number }) => { waiting.set(next, { fn, timeout: o?.timeout }); return next++; });
    vi.stubGlobal('cancelIdleCallback', (id: number) => { waiting.delete(id); });
    const ran = vi.fn<() => void>();

    const scope = new Scope();
    scope.idle(ran, 1500);
    expect(scope.pendingIdles).toBe(1);
    expect([...waiting.values()][0].timeout).toBe(1500); // it will not wait for ever on a busy page
    [...waiting.values()][0].fn();
    expect(ran).toHaveBeenCalledTimes(1);
    expect(scope.pendingIdles).toBe(0);

    waiting.clear();
    scope.idle(ran);
    scope.dispose();
    expect(waiting.size).toBe(0);
    expect(scope.pendingIdles).toBe(0);
    scope.idle(ran); // disposed: nothing is scheduled
    expect(waiting.size).toBe(0);
    expect(ran).toHaveBeenCalledTimes(1);

    // Safari has no requestIdleCallback: a short timer of the scope does the job, and ends with it.
    vi.stubGlobal('requestIdleCallback', undefined);
    const safari = new Scope();
    safari.idle(ran);
    expect(safari.pendingTimers).toBe(1);
    vi.advanceTimersByTime(250);
    expect(ran).toHaveBeenCalledTimes(2);
    safari.idle(ran);
    safari.dispose();
    vi.advanceTimersByTime(5000);
    expect(ran).toHaveBeenCalledTimes(2);
  });

  it('runs clean-ups once, last first, and at once when registered after dispose', () => {
    const scope = new Scope();
    const order: string[] = [];
    scope.onDispose(() => order.push('a'));
    scope.onDispose(() => order.push('b'));
    scope.dispose();
    scope.dispose();
    expect(order).toEqual(['b', 'a']);
    scope.onDispose(() => order.push('late'));
    expect(order).toEqual(['b', 'a', 'late']);
  });

  it('ends its child scopes with it; a child can end on its own first', () => {
    const scope = new Scope();
    const a = scope.child(), b = scope.child();
    a.dispose();
    expect(scope.disposed).toBe(false);
    scope.dispose();
    expect(b.disposed).toBe(true);
  });
});

describe('controller init and dispose', () => {
  it('registers the same listeners no matter how many times it is started, and none are left after dispose', () => {
    const win = trackListeners(window);
    controller.init();
    const once = win.live;
    expect(once).toBeGreaterThan(0);
    controller.init(); // already running: nothing new
    controller.init();
    expect(win.live).toBe(once);

    for (let i = 0; i < 5; i++) {
      controller.dispose();
      expect(win.live).toBe(0);
      controller.dispose(); // twice: nothing more
      expect(win.live).toBe(0);
      controller.init();
      expect(win.live).toBe(once);
    }
    expect(win.added).toBe(once * 6);
  });

  it('hears nothing after dispose and one press is one press after starting again', () => {
    controller.init();
    controller.dispose();
    key('keydown', 'KeyX');
    key('keydown', 'KeyQ');
    expect(controller.took('confirm')).toBe(false);
    expect(controller.poll().rollLeft).toBe(0);
    key('keyup', 'KeyX'); key('keyup', 'KeyQ');

    for (let i = 0; i < 3; i++) { controller.dispose(); controller.init(); }
    key('keydown', 'KeyQ');
    expect(controller.poll().rollLeft).toBe(1);
    key('keyup', 'KeyQ');
    expect(controller.poll().rollLeft).toBe(0);
  });

  it('dispose drops held inputs, the selected controller and the callbacks', () => {
    controller.init();
    const onChange = vi.fn<() => void>(), onDisconnect = vi.fn<() => void>();
    controller.onChange = onChange; controller.onDisconnect = onDisconnect;
    plug();
    expect(controller.padIndex).toBe(0);
    key('keydown', 'KeyQ');
    controller.dispose();
    expect(controller.padIndex).toBeNull();
    expect(controller.onChange).toBeNull();
    expect(controller.onDisconnect).toBeNull();
    expect(controller.lastDevice).toBe('keyboard');
    slots = [null, null, null, null];
    expect(controller.poll().rollLeft).toBe(0);
    onChange.mockClear();
    plug(); // a connection while stopped is not heard
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('cancelling a capture', () => {
  it('controller capture: abort removes the key listener, ends the polling loop and resolves undefined', async () => {
    const frames = manualFrames();
    controller.init();
    plug();
    const win = trackListeners(window);
    const phases: string[] = [];
    const abort = new AbortController();
    const result = controller.capturePad((ph) => phases.push(ph), abort.signal);
    expect(controller.capturing).toBe(true);
    expect(win.live).toBe(1); // the Escape listener
    expect(frames.queue.size).toBe(1); // the polling loop
    expect(frames.step()).toBe(1);
    expect(frames.queue.size).toBe(1);

    abort.abort();
    await expect(result).resolves.toBeUndefined();
    expect(controller.capturing).toBe(false);
    expect(win.live).toBe(0);
    expect(frames.queue.size).toBe(0);
    expect(frames.step()).toBe(0); // and it does not come back
    expect(phases).toEqual(['neutral', 'press']);

    // The input layer works again: a key is a key, not swallowed by the capture.
    key('keydown', 'KeyX');
    expect(controller.took('confirm')).toBe(true);
    key('keyup', 'KeyX');
  });

  it('controller capture: a button held when it is cancelled does not act afterwards', async () => {
    const frames = manualFrames();
    controller.init();
    const p = plug();
    const abort = new AbortController();
    const result = controller.capturePad(() => {}, abort.signal);
    frames.step();
    p.buttons[0] = 1; // found, now waiting for release
    frames.step();
    abort.abort();
    await expect(result).resolves.toBeUndefined();
    controller.poll();
    expect(controller.took('confirm')).toBe(false);
  });

  it('controller capture: the prompt is told when the controller goes away and when it comes back', async () => {
    const frames = manualFrames();
    controller.init();
    plug();
    const seen: string[] = [];
    const result = controller.capturePad((ph) => seen.push(`${ph}:${controller.pad() ? 'pad' : 'none'}`));
    frames.step();
    expect(seen).toEqual(['neutral:pad', 'press:pad']);
    slots[0] = null;
    window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad: { index: 0, connected: false } }));
    frames.step(); frames.step();
    expect(seen).toEqual(['neutral:pad', 'press:pad', 'press:none']); // once, not every frame
    expect(controller.capturing).toBe(true); // still waiting: reconnecting completes it
    const p = plug();
    frames.step();
    expect(seen[seen.length - 1]).toBe('press:pad');
    p.buttons[3] = 1; frames.step();
    p.buttons[3] = 0; frames.step();
    await expect(result).resolves.toEqual({ kind: 'button', index: 3 });
    expect(frames.queue.size).toBe(0);
  });

  it('key capture: abort removes its listener and resolves undefined', async () => {
    controller.init();
    const win = trackListeners(window);
    const abort = new AbortController();
    const result = controller.captureKey(abort.signal);
    expect(controller.capturing).toBe(true);
    expect(win.live).toBe(1);
    abort.abort();
    await expect(result).resolves.toBeUndefined();
    expect(controller.capturing).toBe(false);
    expect(win.live).toBe(0);
    key('keydown', 'KeyX'); // not captured: it is an ordinary press again
    expect(controller.took('confirm')).toBe(true);
    key('keyup', 'KeyX');
  });

  it('a signal that is already aborted starts nothing', async () => {
    const frames = manualFrames();
    controller.init();
    const win = trackListeners(window);
    const onPhase = vi.fn<() => void>();
    await expect(controller.capturePad(onPhase, AbortSignal.abort())).resolves.toBeUndefined();
    await expect(controller.captureKey(AbortSignal.abort())).resolves.toBeUndefined();
    expect(onPhase).not.toHaveBeenCalled();
    expect(controller.capturing).toBe(false);
    expect(win.added).toBe(0);
    expect(frames.queue.size).toBe(0);
  });

  it('Escape and completion free the same things as an abort, and the abort listener goes with them', async () => {
    const frames = manualFrames();
    controller.init();
    const p = plug();
    const win = trackListeners(window);
    const abort = new AbortController();
    const onAbort = vi.spyOn(abort.signal, 'addEventListener');

    const cancelled = controller.capturePad(() => {}, abort.signal);
    key('keydown', 'Escape');
    await expect(cancelled).resolves.toBeUndefined();
    expect([win.live, frames.queue.size, controller.capturing]).toEqual([0, 0, false]);

    const done = controller.capturePad(() => {}, abort.signal);
    frames.step();
    p.buttons[5] = 1; frames.step();
    p.buttons[5] = 0; frames.step();
    await expect(done).resolves.toEqual({ kind: 'button', index: 5 });
    expect([win.live, frames.queue.size, controller.capturing]).toEqual([0, 0, false]);

    // Each capture hung one listener on the caller's signal and took it away when it ended.
    const signals = onAbort.mock.calls.map((c) => (c[2] as AddEventListenerOptions).signal!);
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => s.aborted)).toBe(true);
  });

  it('disposing the controller cancels the capture in progress', async () => {
    const frames = manualFrames();
    controller.init();
    plug();
    const pad = controller.capturePad(() => {});
    frames.step();
    controller.dispose();
    await expect(pad).resolves.toBeUndefined();
    expect(frames.queue.size).toBe(0);

    controller.init();
    const keyCapture = controller.captureKey();
    controller.dispose();
    await expect(keyCapture).resolves.toBeUndefined();
    expect(controller.capturing).toBe(false);
  });
});
