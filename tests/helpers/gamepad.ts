import type { Page } from '@playwright/test';

/** Standard-mapping button indices (https://w3c.github.io/gamepad/#remapping). */
export const BTN = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, LS: 10, RS: 11,
  UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, HOME: 16,
} as const;

export const XBOX_ID = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)';
export const DUALSENSE_ID = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';

interface FakePadState { id: string; index: number; mapping: string; connected: boolean; buttons: number[]; axes: number[] }
interface FakePadHost {
  slots: (FakePadState | null)[];
  connect(index: number, id: string, buttons: number, axes: number, mapping: string): void;
  disconnect(index: number): void;
}
type HostWindow = Window & { __fakePads: FakePadHost };

/**
 * Runs in the page before any app code. Replaces `navigator.getGamepads` with a list the test
 * controls, and fires the same connection events a browser fires. Each call returns a fresh
 * snapshot, the way Chromium does, so the app cannot rely on a live object.
 */
export function GAMEPAD_INIT_SCRIPT() {
  const slots: (FakePadState | null)[] = [null, null, null, null];
  const snapshot = (p: FakePadState) => ({
    id: p.id, index: p.index, connected: p.connected, mapping: p.mapping, timestamp: performance.now(),
    axes: [...p.axes],
    buttons: p.buttons.map((v) => ({ pressed: v > 0.5, touched: v > 0, value: v })),
    vibrationActuator: null, hapticActuators: [],
  });
  const getGamepads = () => slots.map((p) => (p ? snapshot(p) : null));
  Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, writable: true, value: getGamepads });
  // A real controller on this machine must not reach the app: its events stop here.
  for (const type of ['gamepadconnected', 'gamepaddisconnected']) {
    window.addEventListener(type, (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }, true);
  }
  const fire = (type: string, p: FakePadState) => window.dispatchEvent(Object.assign(new Event(type), { gamepad: snapshot(p) }));
  const host: FakePadHost = {
    slots,
    connect(index, id, buttons, axes, mapping) {
      const p: FakePadState = { id, index, mapping, connected: true, buttons: Array.from({ length: buttons }, () => 0), axes: Array.from({ length: axes }, () => 0) };
      slots[index] = p;
      fire('gamepadconnected', p);
    },
    disconnect(index) {
      const p = slots[index];
      if (!p) return;
      slots[index] = null; // gone from the list before the event, as in a browser
      fire('gamepaddisconnected', { ...p, connected: false });
    },
  };
  (window as unknown as HostWindow).__fakePads = host;
}

/** Wait until the page has run `n` animation frames. The app reads its inputs once per frame. */
export async function frames(page: Page, n = 2): Promise<void> {
  await page.evaluate((count) => new Promise<void>((resolve) => {
    let i = 0;
    const step = () => { if (++i >= count) resolve(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), n);
}

/** Test-side handle of one fake controller. Install with the `pad` fixture. */
export class FakePad {
  constructor(private readonly page: Page, readonly index = 0) {}

  async connect(o: { id?: string; buttons?: number; axes?: number; mapping?: string } = {}): Promise<void> {
    await this.page.evaluate(([index, id, buttons, axes, mapping]) => (window as unknown as HostWindow).__fakePads.connect(index, id, buttons, axes, mapping),
      [this.index, o.id ?? XBOX_ID, o.buttons ?? 17, o.axes ?? 4, o.mapping ?? 'standard'] as const);
    await frames(this.page);
  }

  async disconnect(): Promise<void> {
    await this.page.evaluate((index) => (window as unknown as HostWindow).__fakePads.disconnect(index), this.index);
    await frames(this.page);
  }

  /** Set a button's analog value (1 fully down, 0 up) and keep it there. */
  async setButton(button: number, value: number): Promise<void> {
    await this.page.evaluate(([index, b, v]) => {
      const p = (window as unknown as HostWindow).__fakePads.slots[index];
      if (!p) throw new Error('fake gamepad is not connected');
      p.buttons[b] = v;
    }, [this.index, button, value] as const);
    await frames(this.page);
  }
  /** Press and keep holding. */
  hold(button: number): Promise<void> { return this.setButton(button, 1); }
  release(button: number): Promise<void> { return this.setButton(button, 0); }
  /**
   * One press: down for exactly one frame of the app, then up. The release is queued with
   * requestAnimationFrame right after the press, so it runs after the app's own frame callback
   * (queued earlier) has read the button. A longer hold would not be "one press" on a slow
   * machine: with software WebGL two frames can be more than 420 ms apart, and the D-pad repeat
   * would step twice.
   *
   * It first lets one frame of the app go by with the button up. A menu that has just opened takes
   * every button as already held until it has seen it released, so that one kept down from before
   * does not act again: a press that lands before the app's next frame would be taken for that and
   * dropped. No hand is that fast, but a test on a loaded machine is.
   */
  async tap(button: number): Promise<void> {
    await frames(this.page, 1);
    await this.page.evaluate(([index, b]) => new Promise<void>((resolve, reject) => {
      const p = (window as unknown as HostWindow).__fakePads.slots[index];
      if (!p) { reject(new Error('fake gamepad is not connected')); return; }
      p.buttons[b] = 1;
      requestAnimationFrame(() => { p.buttons[b] = 0; requestAnimationFrame(() => resolve()); });
    }), [this.index, button] as const);
    await frames(this.page);
  }

  async setAxis(axis: number, value: number): Promise<void> {
    await this.page.evaluate(([index, a, v]) => {
      const p = (window as unknown as HostWindow).__fakePads.slots[index];
      if (!p) throw new Error('fake gamepad is not connected');
      p.axes[a] = v;
    }, [this.index, axis, value] as const);
    await frames(this.page);
  }

  /** Everything back to rest. */
  async neutral(): Promise<void> {
    await this.page.evaluate((index) => {
      const p = (window as unknown as HostWindow).__fakePads.slots[index];
      if (!p) return;
      p.buttons.fill(0); p.axes.fill(0);
    }, this.index);
    await frames(this.page);
  }
}
