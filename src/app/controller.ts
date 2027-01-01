import { applyDeadzone, NEUTRAL_RAW, TRIGGER_DEADZONE, type RawInput } from '../core/input.ts';
import { freeLookAxis } from '../core/rings/camera.ts';
import { store, ACTIONS, SHARED_ACTIONS, type ActionId, type PadBinding } from './store.ts';
import { Scope } from './lifecycle.ts';
import { ScreenInput } from './screen-input.ts';

export type DeviceKind = 'xbox' | 'ps4' | 'ps5' | 'generic';

/** Identify the controller family from the Gamepad id string (vendor/product ids or name). */
export function identify(id: string): DeviceKind {
  const s = id.toLowerCase();
  if (/dualsense|0ce6|0df2|ps5/.test(s)) return 'ps5';
  if (/dualshock|05c4|09cc|0ba0|ps4/.test(s)) return 'ps4';
  if (/054c|playstation|sony/.test(s)) return /wireless controller/.test(s) ? 'ps4' : 'ps5';
  if (/xbox|xinput|045e|microsoft/.test(s)) return 'xbox';
  if (/wireless controller/.test(s)) return 'ps4'; // how DualShock 4 reports on several browsers
  return 'generic';
}

const XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Xbox'];
const PS = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'PS', 'Touchpad'];
const PS5 = PS.map((n) => (n === 'Share' ? 'Create' : n));

export function bindingLabel(b: PadBinding, kind: DeviceKind): string | null {
  if (!b) return null;
  if (b.kind === 'axis') return `Axis ${b.index}${b.dir > 0 ? '+' : '−'}`;
  const names = kind === 'xbox' ? XBOX : kind === 'ps5' ? PS5 : kind === 'ps4' ? PS : null;
  return names?.[b.index] ?? `Button ${b.index}`;
}
export function keyLabel(code: string | null): string | null {
  if (!code) return null;
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace('ShiftLeft', 'Shift').replace('ShiftRight', 'R Shift').replace('ControlLeft', 'Ctrl').replace('Escape', 'Esc').replace('Arrow', '');
}

const sameBinding = (a: PadBinding, b: PadBinding) =>
  !!a && !!b && a.index === b.index && (a.kind === 'axis' ? b.kind === 'axis' && a.dir === b.dir : b.kind === 'button');

/** Something that happened once: a bound action or a menu move, read with `took`. */
type Edge = ActionId | 'confirm' | 'back' | 'cycle' | 'up' | 'down' | 'left' | 'right' | 'stickUp' | 'stickDown' | 'stickLeft' | 'stickRight' | 'ringsCam';

class Controller {
  private keys = new Set<string>();
  padIndex: number | null = null;
  lastDevice: 'pad' | 'keyboard' = 'keyboard';
  /** Raw stick straight from the device, for the diagnostics view. */
  diag = { rawX: 0, rawY: 0 };
  private prevButtons: boolean[] = [];
  /** Reset's controller binding was down on the last poll. Its own flag: the binding can be a trigger read as an axis. */
  private resetHeld = false;
  private mouseBoost = false;
  /** The on-screen stick and buttons, fed by ui/screen-controls.ts. */
  readonly screen = new ScreenInput();
  private coarsePointer: MediaQueryList | null = null;
  private edges = new Set<Edge>();
  /** Analog stick. Kept apart from the D-pad so a stick still tilted after an aerial cannot swallow the pad. */
  private navHeld = { up: false, down: false, left: false, right: false };
  private navNext = { up: 0, down: 0, left: 0, right: 0 };
  private dpadHeld = { up: false, down: false, left: false, right: false };
  private dpadNext = { up: 0, down: 0, left: 0, right: 0 };
  onDisconnect: (() => void) | null = null;
  onChange: (() => void) | null = null;
  capturing = false;
  /** Listeners of this controller: set by `init`, dropped by `dispose`. */
  private scope: Scope | null = null;
  /** Ends the capture in progress, if any, as cancelled. */
  private cancelCapture: (() => void) | null = null;

  /** Start listening to the keyboard, the mouse and controller connections. Calling it again does nothing. */
  init() {
    if (this.scope) return;
    const scope = this.scope = new Scope();
    scope.listen(window, 'keydown', (e) => {
      if (this.capturing) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) e.preventDefault();
      if (this.isActionKey(e)) e.preventDefault();
      if (!e.repeat) {
        this.lastDevice = 'keyboard';
        for (const a of ACTIONS) if (store.profile.keys[a] === e.code) this.edges.add(a);
        // arrow keys also move menu focus (unless a slider or select is using them)
        const typing = e.target instanceof HTMLInputElement && !['checkbox', 'radio', 'range'].includes(e.target.type);
        const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
        if (!field && e.code === 'ArrowUp') this.edges.add('up');
        if (!field && e.code === 'ArrowDown') this.edges.add('down');
        if (!field && e.code === 'ArrowLeft') this.edges.add('left');
        if (!field && e.code === 'ArrowRight') this.edges.add('right');
        // T steps to the next option. X confirms. A number box can still type those letters.
        if (!typing && e.code === 'KeyT') { e.preventDefault(); this.edges.add('cycle'); }
        if (!typing && e.code === 'KeyX') { e.preventDefault(); this.edges.add('confirm'); }
        if (!typing && e.code === 'KeyC') this.edges.add('ringsCam');
        // Held from here until keyup. An auto-repeat is not a new press: a key that a pause
        // dropped stays dropped until it is pressed again.
        this.keys.add(e.code);
      }
    });
    scope.listen(window, 'keyup', (e) => { if (!this.capturing && this.isActionKey(e)) e.preventDefault(); this.keys.delete(e.code); });
    scope.listen(window, 'pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0 && e.target instanceof HTMLCanvasElement) this.mouseBoost = true; });
    scope.listen(window, 'pointerup', (e) => { if (e.pointerType === 'mouse' && e.button === 0) this.mouseBoost = false; });
    scope.listen(window, 'blur', () => { this.mouseBoost = false; });
    scope.listen(window, 'gamepadconnected', (e) => { if (this.padIndex === null) this.padIndex = e.gamepad.index; this.onChange?.(); });
    scope.listen(window, 'gamepaddisconnected', (e) => {
      if (e.gamepad.index === this.padIndex) { this.padIndex = null; this.clear(); this.onDisconnect?.(); }
      this.onChange?.();
    });
  }

  /**
   * Stop listening and forget everything held: a capture in progress is cancelled, the callbacks
   * are dropped and no controller is selected. `init` starts it again. Calling it twice does nothing more.
   */
  /** Give up the capture in progress, if there is one: its promise resolves `undefined`, as with Escape. */
  stopCapture() { this.cancelCapture?.(); }

  dispose() {
    this.cancelCapture?.();
    this.scope?.dispose();
    this.scope = null;
    this.onDisconnect = null; this.onChange = null;
    this.padIndex = null; this.lastDevice = 'keyboard';
    this.diag.rawX = 0; this.diag.rawY = 0;
    this.clear();
  }

  /**
   * A key bound to a play action, pressed over a button or select: it must play, not click or open the control. A text or number box keeps its keys.
   * Pause, Hint and Reset are single presses, not held play inputs: their keys keep what the browser does with them, so Cmd/Ctrl+R still reloads the page.
   */
  private isActionKey(e: KeyboardEvent): boolean {
    const el = e.target;
    if (el instanceof HTMLInputElement && !['checkbox', 'radio', 'range'].includes(el.type)) return false;
    return ACTIONS.some((a) => store.profile.keys[a] === e.code && a !== 'pause' && a !== 'hint' && a !== 'reset');
  }

  pad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    if (this.padIndex !== null && pads[this.padIndex]?.connected) return pads[this.padIndex];
    for (const p of pads) if (p && p.connected) { this.padIndex = p.index; this.onChange?.(); return p; }
    return null;
  }
  deviceKind(): DeviceKind | null { const p = this.pad(); return p ? identify(p.id) : null; }
  deviceName(): string { return this.pad()?.id ?? ''; }

  /** Drop every held input (focus loss, disconnect, entering settings). */
  clear() {
    this.keys.clear(); this.edges.clear(); this.mouseBoost = false;
    this.screen.releaseAll();
    // treat everything as already held so a button still down does not fire again
    this.prevButtons = Array.from({ length: 32 }, () => true);
    this.resetHeld = true;
    this.blockDir(this.navHeld, this.navNext);
    this.blockDir(this.dpadHeld, this.dpadNext);
  }

  /** A menu just appeared: a stick still held from play must be let go. The D-pad stays live. */
  holdNav() {
    this.blockDir(this.navHeld, this.navNext);
    for (const k of ['stickUp', 'stickDown', 'stickLeft', 'stickRight'] as const) this.edges.delete(k);
  }

  private blockDir(held: { up: boolean; down: boolean; left: boolean; right: boolean }, next: { up: number; down: number; left: number; right: number }) {
    held.up = held.down = held.left = held.right = true;
    next.up = next.down = next.left = next.right = Infinity;
  }

  private pulseDir(
    on: { up: boolean; down: boolean; left: boolean; right: boolean },
    held: { up: boolean; down: boolean; left: boolean; right: boolean },
    next: { up: number; down: number; left: number; right: number },
    emit: (k: 'up' | 'down' | 'left' | 'right') => void,
  ) {
    const now = performance.now();
    for (const k of ['up', 'down', 'left', 'right'] as const) {
      if (on[k] && !held[k]) { emit(k); next[k] = now + 420; }
      else if (on[k] && now >= next[k]) { emit(k); next[k] = now + 130; }
      held[k] = on[k];
    }
  }

  private bindValue(p: Gamepad, b: PadBinding): number {
    if (!b) return 0;
    if (b.kind === 'button') return p.buttons[b.index]?.value ?? 0;
    return Math.max(0, (p.axes[b.index] ?? 0) * b.dir);
  }

  /** Poll once per frame: updates edges and returns the current physical input. */
  poll(): RawInput {
    const pr = store.profile;
    const raw: RawInput = { ...NEUTRAL_RAW };
    const p = this.pad();
    if (p) {
      const x = p.axes[pr.axisX] ?? 0, y = -(p.axes[pr.axisY] ?? 0); // Gamepad API: down is +, we want up +
      this.diag.rawX = x; this.diag.rawY = y;
      raw.sx = x; raw.sy = y;
      raw.rollLeft = this.bindValue(p, pr.pad.rollLeft);
      raw.rollRight = this.bindValue(p, pr.pad.rollRight);
      raw.airRoll = this.bindValue(p, pr.pad.airRoll) > 0.5;
      raw.boost = this.bindValue(p, pr.pad.boost) > 0.5;
      const pressed = p.buttons.map((b) => b.pressed);
      const edge = (i: number) => pressed[i] && !this.prevButtons[i];
      if (pressed.some((v, i) => v && !this.prevButtons[i]) || Math.hypot(x, y) > 0.5) this.lastDevice = 'pad';
      for (const a of ['pause', 'hint'] as ActionId[]) {
        const b = pr.pad[a];
        if (b?.kind === 'button' && edge(b.index)) this.edges.add(a);
      }
      if (edge(0)) this.edges.add('confirm'); // Cross / A
      if (edge(1)) this.edges.add('back'); // Circle / B
      if (edge(3)) { this.edges.add('cycle'); this.edges.add('ringsCam'); } // Triangle / Y
      // Reset is whatever the player bound it to, a button or a trigger: one press, one edge.
      const resetDown = this.bindValue(p, pr.pad.reset) > 0.5;
      if (resetDown && !this.resetHeld) this.edges.add('reset');
      this.resetHeld = resetDown;
      // D-pad is its own control (buttons 12–15). The stick is separate, one axis at a time,
      // so a slanted push cannot move twice and a stick left over from an aerial cannot block the pad.
      const dpad = { up: !!pressed[12], down: !!pressed[13], left: !!pressed[14], right: !!pressed[15] };
      let nx = p.axes[0] ?? 0, ny = -(p.axes[1] ?? 0);
      const rx = p.axes[2] ?? 0, ry = -(p.axes[3] ?? 0);
      if (p.mapping === 'standard' && Math.hypot(rx, ry) > Math.hypot(nx, ny)) { nx = rx; ny = ry; }
      if (Math.hypot(x, y) > Math.hypot(nx, ny)) { nx = x; ny = y; }
      const vert = Math.abs(ny) >= Math.abs(nx);
      const on = (v: number, held: boolean) => v > (held ? 0.35 : 0.6);
      const hs = this.navHeld;
      const stick = {
        up: vert && on(ny, hs.up), down: vert && on(-ny, hs.down),
        left: !vert && on(-nx, hs.left), right: !vert && on(nx, hs.right),
      };
      this.pulseDir(dpad, this.dpadHeld, this.dpadNext, (k) => this.edges.add(k));
      const stickEdge = { up: 'stickUp', down: 'stickDown', left: 'stickLeft', right: 'stickRight' } as const;
      this.pulseDir(stick, this.navHeld, this.navNext, (k) => this.edges.add(stickEdge[k]));
      this.prevButtons = pressed;
    } else { this.diag.rawX = 0; this.diag.rawY = 0; }

    const k = this.keys;
    const kx = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    const ky = (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0) - (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0);
    if (kx || ky) { raw.sx = kx; raw.sy = ky; this.diag.rawX = kx; this.diag.rawY = ky; }
    const key = (a: ActionId) => { const c = pr.keys[a]; return !!c && (k.has(c) || (c === 'ShiftLeft' && k.has('ShiftRight'))); };
    if (key('rollLeft')) raw.rollLeft = 1;
    if (key('rollRight')) raw.rollRight = 1;
    if (key('airRoll')) raw.airRoll = true;
    if (key('boost')) raw.boost = true;
    // The on-screen stick takes over while a thumb has it pushed, as the keys do.
    const s = this.screen;
    if (s.x || s.y) { raw.sx = s.x; raw.sy = s.y; this.diag.rawX = s.x; this.diag.rawY = s.y; }
    if (s.held('roll')) { if (store.prefs.screenRoll === 'right') raw.rollRight = 1; else raw.rollLeft = 1; }
    if (s.held('boost')) raw.boost = true;
    return raw;
  }

  /** A touch screen played with its on-screen controls alone: there are no keys or pad buttons to name. */
  onScreenOnly(): boolean {
    if (!store.prefs.screenControls || this.pad() || typeof matchMedia === 'undefined') return false;
    return (this.coarsePointer ??= matchMedia('(hover: none) and (pointer: coarse)')).matches;
  }

  /** True once per press. */
  took(a: Edge): boolean { return this.edges.delete(a); }
  flushEdges() { this.edges.clear(); }

  /** Down right now: the ring camera button (Triangle / Y) or its key. `took` only gives the press. */
  held(_a: 'ringsCam'): boolean {
    return !!this.pad()?.buttons[3]?.pressed || this.keys.has('KeyC');
  }

  /**
   * The stick free to look around with, raw and up +: the one that is not the flight stick. Right,
   * unless pitch and yaw use it. Only a standard pad: elsewhere axes 2 and 3 may be triggers.
   */
  freeLookStick(): { x: number; y: number } {
    const p = this.pad();
    const first = freeLookAxis(store.profile.axisX, store.profile.axisY);
    if (!p || p.mapping !== 'standard' || first === null) return { x: 0, y: 0 };
    return { x: p.axes[first] ?? 0, y: -(p.axes[first + 1] ?? 0) };
  }

  /**
   * Poll Rings-specific driving & flight bindings (`gas`, `brake`, `jump`, `boost`) directly
   * from the user's remappable profile in Settings -> Controls.
   * Left mouse click on the 3D canvas also triggers boost as a KBM convenience.
   */
  pollRingsControls(): { gas: number; brake: number; jump: boolean; boost: number; handbrake: number } {
    const pr = store.profile;
    const p = this.pad();
    const k = this.keys;
    const keyDown = (a: ActionId) => {
      const c = pr.keys[a];
      return !!c && (k.has(c) || (c === 'ShiftLeft' && k.has('ShiftRight')));
    };
    const padVal = (a: ActionId) => (p ? applyDeadzone(this.bindValue(p, pr.pad[a]), TRIGGER_DEADZONE) : 0);

    const s = this.screen;
    const gas = Math.min(1, Math.max(padVal('gas'), keyDown('gas') || s.held('gas') ? 1 : 0));
    const brake = Math.min(1, Math.max(padVal('brake'), keyDown('brake') ? 1 : 0));
    const jump = (p ? this.bindValue(p, pr.pad.jump) > 0.5 : false) || keyDown('jump') || s.held('jump');
    const boost = Math.min(1, Math.max(padVal('boost'), keyDown('boost') || this.mouseBoost || s.held('boost') ? 1 : 0));
    const handbrake = Math.min(1, Math.max(padVal('handbrake'), keyDown('handbrake') || s.held('handbrake') ? 1 : 0));
    return { gas, brake, jump, boost, handbrake };
  }

  /** Which roll actions exist for the device in use (the guide only suggests buttons the player has). */
  boundRolls() {
    if (this.onScreenOnly()) { const right = store.prefs.screenRoll === 'right'; return { left: !right, right, mod: false }; } // the only roll on screen
    const pr = store.profile;
    const usePad = this.lastDevice === 'pad' && !!this.pad();
    const has = (a: ActionId) => (usePad ? !!pr.pad[a] : !!pr.keys[a]);
    return { left: has('rollLeft'), right: has('rollRight'), mod: has('airRoll') };
  }

  actionLabel(a: ActionId): string | null {
    if (this.onScreenOnly()) return null;
    const pr = store.profile;
    const kind = this.deviceKind();
    if (this.lastDevice === 'pad' && kind) return bindingLabel(pr.pad[a], kind) ?? keyLabel(pr.keys[a]);
    return keyLabel(pr.keys[a]);
  }

  duplicatesOf(a: ActionId, source: 'pad' | 'key'): ActionId[] {
    const pr = store.profile;
    const shared = (o: ActionId) => SHARED_ACTIONS.some(([x, y]) => (x === a && y === o) || (x === o && y === a));
    return ACTIONS.filter((o) => o !== a && !shared(o) && (source === 'pad' ? sameBinding(pr.pad[a], pr.pad[o]) : !!pr.keys[a] && pr.keys[a] === pr.keys[o]));
  }

  /**
   * Capture a controller binding: wait for neutral, take the first new button or the
   * first axis crossing the threshold, then wait for release. `onPhase` is called on every change
   * of phase, and again when the controller goes away or comes back, so the prompt can say so
   * (ask `pad()`). Escape cancels, and so does
   * aborting `signal`: either way the promise resolves `undefined`, the key listener is removed
   * and the polling loop ends.
   */
  capturePad(onPhase: (phase: 'neutral' | 'press' | 'release') => void, signal?: AbortSignal): Promise<PadBinding | undefined> {
    if (signal?.aborted) return Promise.resolve(undefined);
    this.cancelCapture?.(); // one capture at a time
    this.capturing = true;
    return new Promise((resolve) => {
      let phase: 'neutral' | 'press' | 'release' = 'neutral';
      let found: PadBinding = null;
      let base: number[] = [];
      const scope = new Scope();
      const finish = (v: PadBinding | undefined) => {
        if (scope.disposed) return;
        scope.dispose();
        this.cancelCapture = null; this.capturing = false; this.clear();
        resolve(v);
      };
      this.cancelCapture = () => finish(undefined);
      let present = !!this.pad();
      onPhase(phase);
      scope.listen(window, 'keydown', (e) => { if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(undefined); } }, { capture: true });
      signal?.addEventListener('abort', () => finish(undefined), { once: true, signal: scope.signal });
      const stickAxes = new Set([store.profile.axisX, store.profile.axisY]);
      const tick = () => {
        if (scope.disposed) return;
        const p = this.pad();
        if (!!p !== present) { present = !!p; onPhase(phase); }
        if (p) {
          const anyBtn = p.buttons.some((b) => b.value > 0.5);
          if (phase === 'neutral') {
            if (!anyBtn) { base = [...p.axes]; phase = 'press'; onPhase(phase); }
          } else if (phase === 'press') {
            const bi = p.buttons.findIndex((b) => b.value > 0.5);
            if (bi >= 0) found = { kind: 'button', index: bi };
            else {
              const ai = p.axes.findIndex((v, i) => !stickAxes.has(i) && Math.abs(v - (base[i] ?? 0)) > 0.6);
              if (ai >= 0) found = { kind: 'axis', index: ai, dir: p.axes[ai] - (base[ai] ?? 0) > 0 ? 1 : -1 };
            }
            if (found) { phase = 'release'; onPhase(phase); }
          } else if (found) {
            const f = found;
            const held = f.kind === 'button' ? p.buttons[f.index].value > 0.3 : Math.abs(p.axes[f.index] - (base[f.index] ?? 0)) > 0.3;
            if (!held) { finish(found); return; }
          }
        }
        scope.frame(tick);
      };
      tick();
    });
  }

  /** Capture the next key pressed. Escape cancels, and so does aborting `signal`; both resolve `undefined`. */
  captureKey(signal?: AbortSignal): Promise<string | undefined> {
    if (signal?.aborted) return Promise.resolve(undefined);
    this.cancelCapture?.(); // one capture at a time
    this.capturing = true;
    return new Promise((resolve) => {
      const scope = new Scope();
      const finish = (v: string | undefined) => {
        if (scope.disposed) return;
        scope.dispose();
        this.cancelCapture = null; this.capturing = false; this.clear();
        resolve(v);
      };
      this.cancelCapture = () => finish(undefined);
      scope.listen(window, 'keydown', (e) => {
        e.preventDefault(); e.stopPropagation();
        finish(e.code === 'Escape' ? undefined : e.code);
      }, { capture: true });
      signal?.addEventListener('abort', () => finish(undefined), { once: true, signal: scope.signal });
    });
  }
}

export const controller = new Controller();
