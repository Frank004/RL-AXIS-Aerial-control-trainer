import type { Controls } from './physics.ts';

/** Physical controller state, before any processing. Stick up = +y. */
export interface RawInput {
  sx: number; sy: number;
  rollLeft: number; rollRight: number; // 0..1
  airRoll: boolean; // generic modifier
  /** Boost button held. Only read when the Boost option is on. */
  boost: boolean;
}
export const NEUTRAL_RAW: RawInput = { sx: 0, sy: 0, rollLeft: 0, rollRight: 0, airRoll: false, boost: false };

export interface InputTuning {
  sensitivity: number;   // Aerial Sensitivity, 1.00 default
  deadzone: number;      // Controller Deadzone, 0.05 default
  invertPitch: boolean;
}
export const DEFAULT_TUNING: InputTuning = { sensitivity: 1, deadzone: 0.05, invertPitch: false };

/**
 * Deadzone shape used by this simulator: per-axis ("cross") deadzone with the live
 * range rescaled to 0..1. This is an initial assumption to be calibrated in-game.
 */
export function applyDeadzone(v: number, dz: number): number {
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return Math.sign(v) * Math.min(1, (a - dz) / (1 - dz));
}

/** The ground steer value: the stick's X with its own sensitivity, apart from the aerial one. */
export function steerValue(sx: number, deadzone: number, sensitivity: number): number {
  return Math.max(-1, Math.min(1, applyDeadzone(sx, deadzone) * sensitivity));
}

/** Trigger travel ignored at rest, so a trigger that does not return to exactly 0 does not roll the car. */
export const TRIGGER_DEADZONE = 0.05;

const clamp1 = (v: number) => (v > 1 ? 1 : v < -1 ? -1 : v);

export interface Effective extends Controls { ex: number; ey: number }

/**
 * Physical input -> simulator controls.
 * Precedence (initial simulator decision):
 *  - Directional roll follows button pressure (analog triggers), as stick axes do.
 *  - Both directional rolls pressed: they subtract.
 *  - Any directional roll held: it owns roll, and yaw stays on the stick,
 *    even if the generic Air Roll modifier is also held.
 *  - Otherwise the modifier redirects stick X from yaw to roll. Pitch is always kept.
 */
export function processInput(raw: RawInput, t: InputTuning): Effective {
  const ex = clamp1(applyDeadzone(raw.sx, t.deadzone) * t.sensitivity);
  const ey = clamp1(applyDeadzone(raw.sy, t.deadzone) * t.sensitivity);
  // Default: pushing the stick up tips the nose down. Invert flips it.
  const pitch = t.invertPitch ? ey : -ey;
  // Directional roll is proportional to how far the button is pressed: a trigger pulled
  // halfway rolls at half strength, a plain button or key is all or nothing.
  const l = applyDeadzone(raw.rollLeft, TRIGGER_DEADZONE), r = applyDeadzone(raw.rollRight, TRIGGER_DEADZONE);
  const dirActive = l > 0 || r > 0;
  let yaw = ex, roll = 0;
  if (dirActive) roll = clamp1(r - l);
  else if (raw.airRoll) { roll = ex; yaw = 0; }
  return { pitch, yaw, roll, ex, ey };
}

export function isNeutral(raw: RawInput, dz = 0.2): boolean {
  return Math.abs(raw.sx) < dz && Math.abs(raw.sy) < dz && raw.rollLeft < 0.2 && raw.rollRight < 0.2 && !raw.airRoll && !raw.boost;
}
