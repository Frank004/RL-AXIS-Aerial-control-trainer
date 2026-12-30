import { FLIGHT, RL_SCALE } from './constants.ts';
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

export const SUSPENSION = {
  /** How far a wheel with no load hangs: `MAX_SUSPENSION_TRAVEL` (12 UU). */
  droop: LANDING.maxTravel,
  /** Lean (rad) per u/s² of acceleration. */
  pitchPerAccel: HEIGHT / (K2 * (FLIGHT.wheelbase / 2) ** 2),
  rollPerAccel: HEIGHT / (K2 * (TRACK / 2) ** 2),
  /** As far as the travel lets the body lean over the wheelbase and over the track. */
  maxPitch: LANDING.springAngle,
  maxRoll: Math.atan(LANDING.maxTravel / TRACK),
  /** A face tipped further than this from the car's underside is not one its wheels can reach (cos). */
  faceAlign: 0.7,
  /** A pivot this far under its resting height is past the face, not resting on it. */
  under: 4 * RL_SCALE,
} as const;

export interface Suspension {
  /** Body pitch (rad), positive with the nose down. */
  pitch: number;
  pitchRate: number;
  /** Body roll (rad), positive with the top toward the car's left: outward in a right turn. */
  roll: number;
  rollRate: number;
  /** How far the wheels hang below their place on the ground (u). */
  droop: number;
  droopRate: number;
}

export interface SuspensionInput {
  /** Acceleration the wheels give the body (u/s², gravity taken out), along the nose and to the right. */
  forwardAccel: number;
  rightAccel: number;
  /** The wheels are on a pad or a face. */
  grounded: boolean;
  /** How far the pivot is above its resting height over the face under the car; Infinity with none. */
  clearance: number;
}

export function makeSuspension(): Suspension {
  return { pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, droop: 0, droopRate: 0 };
}

export function resetSuspension(s: Suspension): void {
  s.pitch = s.pitchRate = s.roll = s.rollRate = s.droop = s.droopRate = 0;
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
  const clearance = Math.max(0, input.clearance);
  // With the ground within reach the wheels stay on it: the body leaves first on a jump, and on the
  // way down the tyres touch first and the body comes down onto them.
  const tied = clearance < SUSPENSION.droop;
  let left = Math.max(0, dt);
  while (left > 0) {
    const h = Math.min(LANDING.substep, left);
    left -= h;
    s.pitchRate = springRate(s.pitch, s.pitchRate, pitch, Math.abs(pitch) > Math.abs(s.pitch), h);
    s.pitch += s.pitchRate * h;
    s.rollRate = springRate(s.roll, s.rollRate, roll, Math.abs(roll) > Math.abs(s.roll), h);
    s.roll += s.rollRate * h;
    if (!tied) {
      s.droopRate = springRate(s.droop, s.droopRate, SUSPENSION.droop, false, h);
      s.droop = Math.min(SUSPENSION.droop, s.droop + s.droopRate * h);
    }
  }
  if (tied) {
    s.droop = clearance;
    s.droopRate = 0;
  }
  // An impact can swing past the stops: the travel ends there.
  if (Math.abs(s.pitch) > SUSPENSION.maxPitch) { s.pitch = clamp(s.pitch, SUSPENSION.maxPitch); s.pitchRate = 0; }
  if (Math.abs(s.roll) > SUSPENSION.maxRoll) { s.roll = clamp(s.roll, SUSPENSION.maxRoll); s.rollRate = 0; }
}
