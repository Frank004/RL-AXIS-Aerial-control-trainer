import { NEUTRAL_RAW, type RawInput } from '../core/input.ts';
import { store, ACTIONS, type ActionId, type PadBinding } from './store.ts';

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
  !!a && !!b && a.kind === b.kind && a.index === b.index && (a.kind !== 'axis' || a.dir === (b as any).dir);

class Controller {
  private keys = new Set<string>();
  padIndex: number | null = null;
  lastDevice: 'pad' | 'keyboard' = 'keyboard';
  /** Raw stick straight from the device, for the diagnostics view. */
  diag = { rawX: 0, rawY: 0 };
  private prevButtons: boolean[] = [];
  private edges = new Set<ActionId | 'confirm' | 'back' | 'up' | 'down' | 'left' | 'right'>();
  private navHeld = { up: false, down: false, left: false, right: false };
  /** When a held direction next repeats. Infinity: held since before the menu opened, so it never does. */
  private navNext = { up: 0, down: 0, left: 0, right: 0 };
  onDisconnect: (() => void) | null = null;
  onChange: (() => void) | null = null;
  capturing = false;

  init() {
    addEventListener('keydown', (e) => {
      if (this.capturing) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) e.preventDefault();
      if (!e.repeat) {
        this.lastDevice = 'keyboard';
        for (const a of ACTIONS) if (store.profile.keys[a] === e.code) this.edges.add(a);
        // arrow keys also move menu focus (unless a slider or select is using them)
        const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
        if (!field && e.code === 'ArrowUp') this.edges.add('up');
        if (!field && e.code === 'ArrowDown') this.edges.add('down');
      }
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('gamepadconnected', (e) => { if (this.padIndex === null) this.padIndex = e.gamepad.index; this.onChange?.(); });
    addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index === this.padIndex) { this.padIndex = null; this.clear(); this.onDisconnect?.(); }
      this.onChange?.();
    });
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
    this.keys.clear(); this.edges.clear();
    // treat everything as already held so a button still down does not fire again
    this.prevButtons = Array.from({ length: 32 }, () => true);
    this.navHeld = { up: true, down: true, left: true, right: true };
    this.navNext = { up: Infinity, down: Infinity, left: Infinity, right: Infinity };
  }

  /** A menu just appeared: a direction still held from play must be let go before it moves anything. */
  holdNav() {
    this.navHeld = { up: true, down: true, left: true, right: true };
    this.navNext = { up: Infinity, down: Infinity, left: Infinity, right: Infinity };
    for (const k of ['up', 'down', 'left', 'right'] as const) this.edges.delete(k);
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
      const pressed = p.buttons.map((b) => b.pressed);
      const edge = (i: number) => pressed[i] && !this.prevButtons[i];
      if (pressed.some((v, i) => v && !this.prevButtons[i]) || Math.hypot(x, y) > 0.5) this.lastDevice = 'pad';
      for (const a of ['pause', 'hint'] as ActionId[]) {
        const b = pr.pad[a];
        if (b?.kind === 'button' && edge(b.index)) this.edges.add(a);
      }
      if (edge(0)) this.edges.add('confirm');
      if (edge(1)) this.edges.add('back');
      // Menus follow the D-pad and either stick, whichever one is set for pitch and yaw.
      // A stick counts in one direction at a time (its stronger axis), so a slanted push
      // cannot move twice or cancel itself out.
      let nx = p.axes[0] ?? 0, ny = -(p.axes[1] ?? 0);
      const rx = p.axes[2] ?? 0, ry = -(p.axes[3] ?? 0);
      if (p.mapping === 'standard' && Math.hypot(rx, ry) > Math.hypot(nx, ny)) { nx = rx; ny = ry; }
      if (Math.hypot(x, y) > Math.hypot(nx, ny)) { nx = x; ny = y; }
      const vert = Math.abs(ny) >= Math.abs(nx);
      const on = (v: number, held: boolean) => v > (held ? 0.35 : 0.6); // let go well below the push point
      const h = this.navHeld;
      const nav = {
        up: pressed[12] || (vert && on(ny, h.up)), down: pressed[13] || (vert && on(-ny, h.down)),
        left: pressed[14] || (!vert && on(-nx, h.left)), right: pressed[15] || (!vert && on(nx, h.right)),
      };
      const now = performance.now();
      for (const k of ['up', 'down', 'left', 'right'] as const) {
        if (nav[k] && !h[k]) { this.edges.add(k); this.navNext[k] = now + 420; }
        else if (nav[k] && now >= this.navNext[k]) { this.edges.add(k); this.navNext[k] = now + 130; } // held: repeat
        h[k] = !!nav[k];
      }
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
    return raw;
  }

  /** True once per press. */
  took(a: ActionId | 'confirm' | 'back' | 'up' | 'down' | 'left' | 'right'): boolean { return this.edges.delete(a); }
  flushEdges() { this.edges.clear(); }

  /** Which roll actions exist for the device in use (the guide only suggests buttons the player has). */
  boundRolls() {
    const pr = store.profile;
    const usePad = this.lastDevice === 'pad' && !!this.pad();
    const has = (a: ActionId) => (usePad ? !!pr.pad[a] : !!pr.keys[a]);
    return { left: has('rollLeft'), right: has('rollRight'), mod: has('airRoll') };
  }

  actionLabel(a: ActionId): string | null {
    const pr = store.profile;
    const kind = this.deviceKind();
    if (this.lastDevice === 'pad' && kind) return bindingLabel(pr.pad[a], kind) ?? keyLabel(pr.keys[a]);
    return keyLabel(pr.keys[a]);
  }

  duplicatesOf(a: ActionId, source: 'pad' | 'key'): ActionId[] {
    const pr = store.profile;
    return ACTIONS.filter((o) => o !== a && (source === 'pad' ? sameBinding(pr.pad[a], pr.pad[o]) : !!pr.keys[a] && pr.keys[a] === pr.keys[o]));
  }

  /**
   * Capture a controller binding: wait for neutral, take the first new button or the
   * first axis crossing the threshold, then wait for release. Escape cancels.
   */
  capturePad(onPhase: (phase: 'neutral' | 'press' | 'release') => void): Promise<PadBinding | undefined> {
    this.capturing = true;
    return new Promise((resolve) => {
      let phase: 'neutral' | 'press' | 'release' = 'neutral';
      let found: PadBinding = null;
      let base: number[] = [];
      onPhase(phase);
      const finish = (v: PadBinding | undefined) => { removeEventListener('keydown', esc, true); this.capturing = false; this.clear(); resolve(v); };
      const esc = (e: KeyboardEvent) => { if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); done = true; finish(undefined); } };
      let done = false;
      addEventListener('keydown', esc, true);
      const stickAxes = new Set([store.profile.axisX, store.profile.axisY]);
      const tick = () => {
        if (done) return;
        const p = this.pad();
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
          } else {
            const f = found!;
            const held = f.kind === 'button' ? p.buttons[f.index].value > 0.3 : Math.abs(p.axes[f.index] - (base[f.index] ?? 0)) > 0.3;
            if (!held) { done = true; finish(found); return; }
          }
        }
        requestAnimationFrame(tick);
      };
      tick();
    });
  }

  captureKey(): Promise<string | undefined> {
    this.capturing = true;
    return new Promise((resolve) => {
      const h = (e: KeyboardEvent) => {
        e.preventDefault(); e.stopPropagation();
        removeEventListener('keydown', h, true);
        this.capturing = false; this.clear();
        resolve(e.code === 'Escape' ? undefined : e.code);
      };
      addEventListener('keydown', h, true);
    });
  }
}

export const controller = new Controller();
