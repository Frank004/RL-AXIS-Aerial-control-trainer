import { qAxisAngle, qMul, qNormalize, qRotate, type Quat, type Vec3 } from '../math.ts';
import { HITBOX } from '../touch.ts';
import { FLIGHT, RL_SCALE } from './constants.ts';
import type { FlightState } from './flight.ts';

/**
 * How the car settles onto a deck after a landing: the suspension of Rocket League, as RocketSim
 * sets it up, reduced to one spring under the body and one about the tilt it hit the deck with.
 *
 * In the game (and in RocketSim's `btVehicleRL::updateSuspension`) each wheel is a spring that
 * only pushes up, with one damping going in and another coming out; the car tips onto all four
 * wheels because the ones touching first push it over. The flight model here snaps the wheels flat
 * on the tick the deck is hit and records the pose it hit it in (`FlightState.landTilt`); this
 * module plays that pose out over the following frames. It changes what is drawn, never where the
 * car is: a landing counts, a level clears and the land sound fires on the sim's tick as before.
 */
export const LANDING = {
  /**
   * Natural frequency of the body on its springs (rad/s): the four `SUSPENSION_STIFFNESS` springs
   * with their force scales (36 - 1/4 front, 54 + 1/4 + 1.5/100 back) over `CAR_MASS_BT`, from
   * RocketSim's RLConst.h: sqrt(500 * 2 * (35.75 + 54.265) / 180).
   */
  springRate: Math.sqrt((500 * 2 * (35.75 + 54.265)) / 180),
  /** Damping ratio while the springs are compressing: `WHEELS_DAMPING_COMPRESSION` (25) over 2 * sqrt(k * m). */
  dampingIn: (25 * 2 * (35.75 + 54.265)) / (2 * Math.sqrt(500 * 2 * (35.75 + 54.265) * 180)),
  /** Damping ratio while they extend again: `WHEELS_DAMPING_RELAXATION` (40) over the same. */
  dampingOut: (40 * 2 * (35.75 + 54.265)) / (2 * Math.sqrt(500 * 2 * (35.75 + 54.265) * 180)),
  /** How far the body can sink into its springs: `MAX_SUSPENSION_TRAVEL` (12 UU). */
  maxTravel: 12 * RL_SCALE,
  /**
   * Landed on its roof or side, the car rolls back onto its wheels at the rate of the game's
   * auto-flip: `CAR_AUTOFLIP_TIME` (0.4 s) for a half turn, in proportion for less.
   */
  rollOverRate: Math.PI / 0.4,
  /** Past this tilt the roll-over rate applies; under it the springs do. */
  rollOverAngle: Math.PI / 2,
  /**
   * The springs can only take a tilt their travel allows: 12 UU over the Octane's 85 UU wheelbase,
   * about 8°. Tilted more, the car stands on one axle and tips over onto the other under gravity.
   */
  springAngle: Math.atan((12 * RL_SCALE) / (85 * RL_SCALE)),
  /**
   * How fast gravity tips the car about the axle it stands on (rad/s²): g * d / (k² + d²), with d
   * half the wheelbase from the pivot to that axle and k² = (L² + H²) / 12 the hitbox's radius of
   * gyration about the axles (the Octane's 120.507 by 38.6591 UU), all in RocketSim's units.
   */
  tipAccel: (650 * (85 / 2)) / ((120.507 ** 2 + 38.6591 ** 2) / 12 + (85 / 2) ** 2),
  /** Integration step (s) for the springs, so frames of any length play the same. */
  substep: 1 / 240,
} as const;

/** How far above their balance point the springs still carry the body: there their push is zero. */
const EXTEND_LIMIT = FLIGHT.gravity / (LANDING.springRate * LANDING.springRate);

/** Tyre and hitbox points, from the pivot, that must not sink into the deck. */
const CONTACT_POINTS: readonly Vec3[] = (() => {
  const [hx, , front] = HITBOX.max;
  const [, , rear] = HITBOX.min;
  const [, top] = HITBOX.max;
  const [, floor] = HITBOX.min;
  const rest = FLIGHT.carRestHeight;
  const pts: Vec3[] = [];
  // Tyre bottoms: the axles of the car models (cars.ts), at the resting height under the pivot.
  for (const x of [-1, 1]) {
    pts.push([x * 0.96, -rest, 1.77], [x * 1.0, -rest, -0.81]);
  }
  // Hitbox corners, for the nose, tail and roof when the car comes in steep.
  for (const x of [-hx, hx]) for (const y of [floor, top]) for (const z of [rear, front]) pts.push([x, y, z]);
  return pts;
})();

/** The settle in progress: a tilt about a world axis that the springs bring to zero, and the body's dip. */
export interface LandingSettle {
  /** False once the body sits still on its wheels; `step` and `tilt` are then free. */
  active: boolean;
  /** Unit world axis of the tilt. */
  axis: Vec3;
  /** Tilt left, rad, signed about `axis`. */
  angle: number;
  /** Rate of `angle`, rad/s. */
  angRate: number;
  /** How far the body sits below its resting height on the springs, u (never above `maxTravel`). */
  dip: number;
  /** Rate of `dip`, u/s, positive going down. */
  dipRate: number;
}

export function makeSettle(): LandingSettle {
  return { active: false, axis: [1, 0, 0], angle: 0, angRate: 0, dip: 0, dipRate: 0 };
}

/**
 * Starts the settle from the landing the flight model just recorded: the tilt the car hit the deck
 * with, the spin it carried about that tilt, and the fall the springs have to take.
 */
export function startSettle(s: LandingSettle, state: FlightState): void {
  const [x, y, z, w0] = state.landTilt;
  // Shortest way round: a quaternion and its negative are the same rotation.
  const w = w0 < 0 ? -w0 : w0;
  const sx = w0 < 0 ? -x : x, sy = w0 < 0 ? -y : y, sz = w0 < 0 ? -z : z;
  const sinHalf = Math.hypot(sx, sy, sz);
  const angle = 2 * Math.atan2(sinHalf, w);
  if (sinHalf > 1e-9) {
    s.axis = [sx / sinHalf, sy / sinHalf, sz / sinHalf];
  } else {
    s.axis = [1, 0, 0];
  }
  s.angle = angle;
  // The spin the car arrived with keeps going, about the tilt axis, until the springs take it.
  const [wx, wy, wz] = state.landAngVel;
  s.angRate = sinHalf > 1e-9 ? wx * s.axis[0] + wy * s.axis[1] + wz * s.axis[2] : 0;
  s.dip = 0;
  s.dipRate = Math.max(0, state.landImpactSpeed);
  s.active = true;
}

/** Plays the settle forward by `dt` seconds of frame time. */
export function stepSettle(s: LandingSettle, dt: number): void {
  if (!s.active) return;
  const k = LANDING.springRate;
  let left = Math.max(0, dt);
  while (left > 0) {
    const h = Math.min(LANDING.substep, left);
    left -= h;

    // Tilt: rolled past a right angle the car rolls over at the auto-flip rate; standing on one
    // axle it tips onto the other under gravity, keeping the spin it came with; within the springs'
    // travel they bring it down, overshooting a little as they damp.
    if (Math.abs(s.angle) > LANDING.rollOverAngle) {
      const dir = s.angle > 0 ? -1 : 1;
      s.angRate = dir * LANDING.rollOverRate;
      s.angle += s.angRate * h;
    } else if (Math.abs(s.angle) > LANDING.springAngle) {
      const dir = s.angle > 0 ? -1 : 1;
      s.angRate += dir * LANDING.tipAccel * h;
      s.angle += s.angRate * h;
    } else {
      const closing = s.angle * s.angRate < 0;
      const zeta = closing ? LANDING.dampingIn : LANDING.dampingOut;
      s.angRate += (-k * k * s.angle - 2 * zeta * k * s.angRate) * h;
      s.angle += s.angRate * h;
    }

    // Dip: `dip` is how far the body is from where the springs balance its weight. They only push
    // up, so lifted past the point where they carry no weight the body just falls back.
    if (s.dip > -EXTEND_LIMIT) {
      const zeta = s.dipRate > 0 ? LANDING.dampingIn : LANDING.dampingOut;
      s.dipRate += (-k * k * s.dip - 2 * zeta * k * s.dipRate) * h;
    } else {
      s.dipRate += FLIGHT.gravity * h;
    }
    s.dip += s.dipRate * h;
    if (s.dip > LANDING.maxTravel) {
      // Bottomed out: the travel is used up and the rest of the fall is taken by the stop.
      s.dip = LANDING.maxTravel;
      if (s.dipRate > 0) s.dipRate = 0;
    }
  }
  if (Math.abs(s.angle) < 1e-4 && Math.abs(s.angRate) < 1e-3 && Math.abs(s.dip) < 1e-4 && Math.abs(s.dipRate) < 1e-3) {
    s.active = false;
    s.angle = 0; s.angRate = 0; s.dip = 0; s.dipRate = 0;
  }
}

/** The tilt left to settle, as a world-frame rotation to apply over the sim's pose. */
export function settleTilt(s: LandingSettle): Quat {
  if (!s.active || Math.abs(s.angle) < 1e-9) return [0, 0, 0, 1];
  return qAxisAngle(s.axis, s.angle);
}

/** How far the car in pose `q` reaches toward a face whose unit normal is `n`: the distance its pivot must keep from it. */
export function reachToward(q: Quat, n: Vec3): number {
  let min = Infinity;
  for (const p of CONTACT_POINTS) {
    const r = qRotate(q, p);
    const d = r[0] * n[0] + r[1] * n[1] + r[2] * n[2];
    if (d < min) min = d;
  }
  return -min;
}

/** The lowest contact point of a car in pose `q`, as a height from its pivot (negative). */
export function lowestPoint(q: Quat): number {
  let min = Infinity;
  for (const p of CONTACT_POINTS) {
    const y = qRotate(q, p)[1];
    if (y < min) min = y;
  }
  return min;
}

/**
 * The pose to draw: the sim's pose with the settle's tilt over it, and the pivot held up so that
 * no tyre or corner goes under a deck at `deckY` (null when the car is not over one), less the
 * dip into the springs. Coming down tilted, the wheels that reach the deck first stop there while
 * the sim carries the pivot on to its resting height; then the tilt plays out and the body comes
 * down onto all four.
 */
export function presentedPose(
  s: LandingSettle,
  simQuat: Quat,
  simPos: Vec3,
  deckY: number | null,
): { quat: Quat; pos: Vec3 } {
  const quat = s.active ? qNormalize(qMul(settleTilt(s), simQuat)) : simQuat;
  let y = simPos[1];
  // Only a car above the deck is held up by it: one falling past a pad, or under it, is not.
  if (deckY !== null && (s.active || simPos[1] >= deckY)) {
    const floorY = deckY - lowestPoint(quat);
    if (floorY > y) y = floorY;
    y -= s.dip;
  }
  return { quat, pos: [simPos[0], y, simPos[2]] };
}
