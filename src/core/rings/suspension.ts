import { FLIGHT } from './constants.ts';
import { LANDING } from './landing.ts';

/**
 * The car's suspension as it is drawn: how far the wheels hang below their place on the deck, and
 * how the body leans on its springs under the drive. Presentation only; the flight model is not
 * touched. The landing's dip is `LandingSettle.dip` (landing.ts) and is not repeated here.
 *
 * Lean is a torque balance on the four springs: an acceleration `a` of the body, `h` above the
 * ground, against springs `L` apart, whose natural frequency is `k`, holds it at
 * a·h / (k²·(L/2)²), with L the wheelbase in pitch and the track in roll.
 */

/** Between the left and right wheels of the car models (cars.ts): 0.96 and 1.0 out from the middle. */
const TRACK = 1.96;
/** The pivot, which is the centre of mass, above the ground. */
const HEIGHT = FLIGHT.carRestHeight;
const K2 = LANDING.springRate * LANDING.springRate;

/**
 * Where each tyre meets the ground at rest, from the pivot, in the car's frame: the axles of the car
 * models, as `landing.ts` holds them. Front left, front right, rear left, rear right.
 */
export const WHEELS: readonly (readonly [number, number, number])[] = [
  [0.96, -HEIGHT, 1.77], [-0.96, -HEIGHT, 1.77], [1.0, -HEIGHT, -0.81], [-1.0, -HEIGHT, -0.81],
];

export const SUSPENSION = {
  /** How far a wheel stretches downward as the car lifts off: `MAX_SUSPENSION_TRAVEL` (12 UU). */
  droop: LANDING.maxTravel,
  /** How far each wheel can compress upward into its wheel well on an angled or hard touchdown. */
  maxCompress: LANDING.maxTravel,
  /** Natural frequency (rad/s) and damping ratio for wheels retracting back to rest in mid-air. */
  retractRate: 16,
  retractDamping: 0.82,
  /** Lean (rad) per u/s² of acceleration. */
  pitchPerAccel: HEIGHT / (K2 * (FLIGHT.wheelbase / 2) ** 2),
  rollPerAccel: HEIGHT / (K2 * (TRACK / 2) ** 2),
  /** As far as the travel lets the body lean over the wheelbase and over the track. */
  maxPitch: LANDING.springAngle,
  maxRoll: Math.atan(LANDING.maxTravel / TRACK),
  /** A face tipped further than this from the car's underside is not one its wheels can reach (cos). */
  faceAlign: 0.2,
  /** The tyres, for where a tilted one meets a face: their radius (`TYRE.r` in touch.ts) and half width. */
  tyreRadius: 0.45,
  tyreHalfWidth: 0.2,
  /** A wheel this far past a face is under or beyond it, not resting on it. */
  under: 2 * LANDING.maxTravel,
} as const;

export interface Suspension {
  /** Body pitch (rad), positive with the nose down. */
  pitch: number;
  pitchRate: number;
  /** Body roll (rad), positive with the top toward the car's left: outward in a right turn. */
  roll: number;
  rollRate: number;
  /** How far each wheel sits below (> 0) or compressed above (< 0) its rest position (u), in the order of `WHEELS`. */
  droop: number[];
  droopRate: number[];
  /** Whether each wheel was touching a surface on the previous step (independent per wheel). */
  contact: boolean[];
}

export interface SuspensionInput {
  /** Acceleration the wheels give the body (u/s², gravity taken out), along the nose and to the right. */
  forwardAccel: number;
  rightAccel: number;
  /** The wheels are on a pad or a face. */
  grounded: boolean;
  /**
   * How far each wheel would have to hang, along the car's own down, to touch the face under it, in
   * the order of `WHEELS`; Infinity with none. A tilted car has a different gap at each.
   */
  gaps: number[];
}

export function makeSuspension(): Suspension {
  return {
    pitch: 0,
    pitchRate: 0,
    roll: 0,
    rollRate: 0,
    droop: [0, 0, 0, 0],
    droopRate: [0, 0, 0, 0],
    contact: [false, false, false, false],
  };
}

export function resetSuspension(s: Suspension): void {
  s.pitch = s.pitchRate = s.roll = s.rollRate = 0;
  s.droop.fill(0);
  s.droopRate.fill(0);
  s.contact.fill(false);
}

const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

/** Semi-implicit step of a spring toward `target`, damped as the game damps going in and coming out. */
function springRate(x: number, rate: number, target: number, compressing: boolean, h: number): number {
  const zeta = compressing ? LANDING.dampingIn : LANDING.dampingOut;
  return rate + (K2 * (target - x) - 2 * zeta * LANDING.springRate * rate) * h;
}

/** Plays the suspension forward by `dt` seconds of frame time. */
export function stepSuspension(s: Suspension, input: SuspensionInput, dt: number): void {
  const pitch = input.grounded ? clamp(-input.forwardAccel * SUSPENSION.pitchPerAccel, SUSPENSION.maxPitch) : 0;
  const roll = input.grounded ? clamp(input.rightAccel * SUSPENSION.rollPerAccel, SUSPENSION.maxRoll) : 0;

  // Decide per-wheel contact before substepping:
  // - Touching / compressing (`gap <= droop`): the ground pushes that wheel up independently.
  // - Separating on takeoff (`wasContact` and `0 < gap < droop`): the wheel stays on the deck briefly
  //   as the body lifts away ("se despegan"). Once clear of the deck, contact ends and the spring
  //   retracts the wheel back up to rest (`0`) in mid-air instead of hanging stretched out.
  const free = [false, false, false, false];
  for (let i = 0; i < WHEELS.length; i++) {
    const gap = input.gaps[i];
    if (gap <= s.droop[i] + 1e-6) {
      s.droop[i] = Math.max(-SUSPENSION.maxCompress, gap);
      s.droopRate[i] = 0;
      s.contact[i] = true;
    } else if (s.contact[i]) {
      if (gap < SUSPENSION.droop) {
        s.droop[i] = Math.max(-SUSPENSION.maxCompress, gap);
        s.droopRate[i] = 0;
      } else {
        // Left the deck: if taking off from rest on a long frame, still show full takeoff droop before retracting.
        if (s.droop[i] >= 0 && s.droop[i] < SUSPENSION.droop) s.droop[i] = SUSPENSION.droop;
        s.droopRate[i] = 0;
        s.contact[i] = false;
        free[i] = true;
      }
    } else {
      free[i] = true;
    }
  }

  const kR = SUSPENSION.retractRate;
  const kR2 = kR * kR;
  const cR = 2 * SUSPENSION.retractDamping * kR;
  let left = Math.max(0, dt);
  while (left > 0) {
    const h = Math.min(LANDING.substep, left);
    left -= h;
    s.pitchRate = springRate(s.pitch, s.pitchRate, pitch, Math.abs(pitch) > Math.abs(s.pitch), h);
    s.pitch += s.pitchRate * h;
    s.rollRate = springRate(s.roll, s.rollRate, roll, Math.abs(roll) > Math.abs(s.roll), h);
    s.roll += s.rollRate * h;
    for (let i = 0; i < WHEELS.length; i++) {
      if (!free[i]) continue;
      s.droopRate[i] += (-kR2 * s.droop[i] - cR * s.droopRate[i]) * h;
      s.droop[i] = Math.max(-SUSPENSION.maxCompress, Math.min(SUSPENSION.droop, s.droop[i] + s.droopRate[i] * h));
    }
  }

  // An impact can swing past the stops: the travel ends there.
  if (Math.abs(s.pitch) > SUSPENSION.maxPitch) { s.pitch = clamp(s.pitch, SUSPENSION.maxPitch); s.pitchRate = 0; }
  if (Math.abs(s.roll) > SUSPENSION.maxRoll) { s.roll = clamp(s.roll, SUSPENSION.maxRoll); s.rollRate = 0; }
}
