import { qConj, qRotate, type Quat, type Vec3 } from '../math.ts';
import { MAX_ANG_SPEED, stateQuat } from '../physics.ts';
import { HITBOX } from '../touch.ts';
import { FLIGHT, RL_SCALE } from './constants.ts';
import { CONTACT_POINTS, TYRE_COUNT } from './landing.ts';
import { SURFACE, addScaled3, cross3, dot3, norm3 } from './surfaces.ts';
import type { FlightState } from './flight.ts';

/**
 * The car between its first tyre touching a face and enough wheels being down to drive on it.
 *
 * After RocketSim (commit c2baacb8). A wheel is on a face while the ray down its suspension
 * reaches it (`btVehicleRL::rayCast`), and the car is on the ground with three wheels there
 * (`Car::_PreTickUpdate`, `isOnGround`). Until then it is a body in the air that something holds up
 * at one point: the hit turns it, its weight tips it onto the other wheels, and with a wheel in
 * reach the game pulls it in (the sticky force of `_UpdateWheels`) and, under throttle, turns it
 * square (`_UpdateAutoRoll`). Each wheel in reach pushes with its own spring, so the first ones sink
 * in and bring the others down (`btVehicleRL::updateSuspension`); the hitbox is reduced to one
 * inelastic contact at its lowest corner. The same for a pad, a wall, a curve and a ceiling.
 */
export const TOUCHDOWN = {
  /**
   * How far past its resting place a wheel still reaches a face: the ray's end (28.0 UU under the
   * pivot in front, 28.8 behind) less the resting height (17). A square car is caught from 11 UU out.
   */
  reach: 11 * RL_SCALE,
  /** Wheels in reach that make it a car on the ground: `isOnGround`. */
  wheelsToLand: 3,
  /** `CAR_AUTOROLL_FORCE` (UU/s²) into the face and `CAR_AUTOROLL_TORQUE` (rad/s²), with throttle and one to three wheels in reach. */
  autoRollAccel: 100 * RL_SCALE,
  autoRollTorque: 80,
  /**
   * The steepest the car can lean from a face and still be caught by it on its wheels (cos 75°). In
   * RocketSim a car rolled 75° is taken by a wall it closes on at 300 UU/s, and one rolled 80° is not.
   * Past this lean (on its side, back/taillights, nose, or roof) it stays on that face and slides
   * without auto-righting until the player turns or flips it back onto its wheels.
   */
  catchCos: Math.cos((75 * Math.PI) / 180),
} as const;

/** The hitbox's radii of gyration squared, about the car's X (pitch), Y (yaw) and Z (roll), as Bullet's box inertia. */
const GYRATION: Vec3 = (() => {
  const [w, h, l] = [0, 1, 2].map((i) => HITBOX.max[i] - HITBOX.min[i]);
  return [(l * l + h * h) / 12, (l * l + w * w) / 12, (w * w + h * h) / 12];
})();

const CORNERS = CONTACT_POINTS.slice(TYRE_COUNT);

/** Corners this close to the lowest carry the car together: both ends of an edge, not one of them. */
const SHARED_CONTACT = 0.03;

/** The most a car already deep in a face is moved out of it in a tick, u. */
const DEEP_STEP = 0.05;

const spinOf = (state: FlightState): Vec3 => [state.rot[4], state.rot[5], state.rot[6]];

/** The wheels let go of what they were on without a jump: in the air with the flip kept, as off a ledge. */
export function wheelsOff(state: FlightState): void {
  state.grounded = false;
  state.contact = null;
  state.contactVn = 0;
  state.contactDist = FLIGHT.carRestHeight;
  state.jumped = false;
  state.jumpHolding = false;
  state.hasFlip = true;
  state.flipTimer = Infinity;
}

/** Sets the car's spin, under its top rate. */
function setSpin(state: FlightState, w: Vec3): void {
  const sp = Math.hypot(w[0], w[1], w[2]);
  const k = sp > MAX_ANG_SPEED ? MAX_ANG_SPEED / sp : 1;
  state.rot[4] = w[0] * k; state.rot[5] = w[1] * k; state.rot[6] = w[2] * k;
}

/**
 * The Octane's wheels as RocketSim's vehicle has them (`CarConfig.cpp`, `RLConst.h` BTVehicle), here in
 * u and per unit of the car's mass (180). `hub` is where the ray starts, from the pivot; `ray`, how far
 * it reaches; `free`, its length where the spring carries nothing; `stop`, where the hard stop begins.
 */
const WHEELS = ([
  // ahead, across, spring at rest less the 12 UU of travel, radius, force scale
  [51.25, 25.9, 26.755, 12.5, 35.75], [51.25, -25.9, 26.755, 12.5, 35.75],
  [-33.75, 29.5, 25.055, 15, 54.265], [-33.75, -29.5, 25.055, 15, 54.265],
] as const).map(([ahead, across, rest, radius, scale]) => ({
  hub: [across * RL_SCALE, 20.755 * RL_SCALE, ahead * RL_SCALE] as Vec3,
  ray: (rest + 12 + radius - 2.5) * RL_SCALE,
  free: (rest + radius) * RL_SCALE,
  stop: (rest + radius - 2.5) * RL_SCALE,
  stiffness: (500 * scale) / 180,
  dampingIn: (25 * scale) / 180,
  dampingOut: (40 * scale) / 180,
}));
const TRAVEL = 12 * RL_SCALE;
/** Share of the depth past the hard stop pushed out per tick: Bullet's `m_erp`. */
const STOP_ERP = 0.2;
/** RocketSim's car rests 17 UU up; this game's, on its model's tyres, at `carRestHeight`: its wheels are that much shorter. */
const RIDE = 17 * RL_SCALE - FLIGHT.carRestHeight;

/** How long each wheel's ray is to a face with normal `n`, the pivot `d` out from it; Infinity out of reach. */
function wheelRays(q: Quat, n: Vec3, d: number): number[] {
  const lean = dot3(qRotate(q, [0, 1, 0]), n);
  return WHEELS.map((w) => {
    const height = d + RIDE * lean + dot3(qRotate(q, w.hub), n);
    const length = lean > 0 && height >= 0 ? height / lean : Infinity;
    return length <= w.ray ? length : Infinity;
  });
}

/** How many of the wheels reach a face with normal `n` from a pivot `d` out from it, the car in pose `q`. */
export function wheelsInReach(q: Quat, n: Vec3, d: number): number {
  return wheelRays(q, n, d).filter(Number.isFinite).length;
}

/** What a push of 1 along `n`, `arm` from the pivot, does: the spin it gives, and the speed it gives the point it is at. */
function pushAt(q: Quat, arm: Vec3, n: Vec3): { turn: Vec3; speed: number } {
  // About `arm × n`, against the hitbox's inertia in the car's own axes.
  const a = qRotate(qConj(q), cross3(arm, n));
  const body: Vec3 = [a[0] / GYRATION[0], a[1] / GYRATION[1], a[2] / GYRATION[2]];
  return { turn: qRotate(q, body), speed: 1 + dot3(a, body) };
}

/** One tick of the springs of the wheels in reach of a face, each pushing where its tyre is: `updateSuspension`. */
export function pushSprings(state: FlightState, n: Vec3, d: number, dt: number): void {
  const q = stateQuat(state.rot);
  const up = qRotate(q, [0, 1, 0]);
  const lean = dot3(up, n);
  const w = spinOf(state);
  let lift = 0;
  let spin = w;
  wheelRays(q, n, d).forEach((length, i) => {
    if (length === Infinity) return;
    const wheel = WHEELS[i];
    const arm = addScaled3(qRotate(q, wheel.hub), up, -length);
    const vn = dot3(state.vel, n) + dot3(cross3(w, arm), n);
    const slant = lean > 0.1 ? 1 / lean : 10;
    const rate = lean > 0.1 ? vn * slant : 0;
    const squeeze = Math.max(-TRAVEL, Math.min(TRAVEL, wheel.free - length));
    const accel = squeeze * wheel.stiffness * slant - rate * (rate < 0 ? wheel.dampingIn : wheel.dampingOut);
    // The springs only push.
    if (accel <= 0) return;
    const { turn, speed } = pushAt(q, arm, n);
    const stop = length < wheel.stop ? Math.max(0, (STOP_ERP * (wheel.stop - length)) / dt - vn) / speed / WHEELS.length : 0;
    const push = accel * dt + stop;
    lift += push;
    spin = addScaled3(spin, turn, push);
  });
  state.vel = addScaled3(state.vel, n, lift);
  setSpin(state, spin);
}

/**
 * Stops the hitbox's lowest corner at the face, `d` out from the pivot: the corner's speed into the
 * face goes into lifting the car and turning it, by where the corner is. Returns how far the corner
 * is from the face (0 when it was held there); one on its way out is let go.
 */
export function hitFace(state: FlightState, n: Vec3, d: number, dt: number): number {
  const q = stateQuat(state.rot);
  const arms = CORNERS.map((p) => qRotate(q, p));
  const low = Math.min(...arms.map((r) => dot3(r, n)));
  const gap = d + low;
  if (gap > 0) return gap;
  const held = arms.filter((r) => dot3(r, n) - low < SHARED_CONTACT);
  const r: Vec3 = [0, 1, 2].map((i) => held.reduce((sum, a) => sum + a[i], 0) / held.length) as Vec3;
  const w = spinOf(state);
  const vn = dot3(state.vel, n) + dot3(cross3(w, r), n);
  if (vn >= 0) return gap;
  const { turn, speed } = pushAt(q, r, n);
  const push = -vn / speed;
  state.vel = addScaled3(state.vel, n, push);
  setSpin(state, addScaled3(w, turn, push));
  // Out again by what it went in this tick; a car that leaned into the face deeper than that comes out over a few.
  state.pos = addScaled3(state.pos, n, Math.min(-gap, -vn * dt + DEEP_STEP));
  return 0;
}

/** Bullet's `m_restitutionVelocityThreshold`, 0.2 m/s (10 UU/s): slower than this a hit does not bounce. */
const REST_SPEED = 10 * RL_SCALE;
/** Sequential-impulse solver iterations for multi-point hitbox contact manifolds (after Bullet). */
const MANIFOLD_ITERS = 8;

/**
 * Resolves a single-point or multi-point (`arms`) hitbox contact against a surface with normal `n`
 * and penetration `depth`, using Bullet's clamped sequential-impulse solver with Coulomb friction.
 * With the wheels down (`wheelsUp`), velocity and spin stay in the driving plane. Returns the
 * greatest inward impact speed across the contact points (u/s).
 */
export function hitBodyManifold(
  state: FlightState,
  arms: readonly Vec3[],
  centroid: Vec3,
  n: Vec3,
  depth: number,
  wheelsUp: Vec3 | null,
  bounce: number,
): number {
  if (!arms.length) return 0;
  const q = stateQuat(state.rot);
  const out = wheelsUp ? norm3(addScaled3(n, wheelsUp, -dot3(n, wheelsUp))) : n;
  // A hair further than the face, so the points do not start the next tick in it.
  state.pos = addScaled3(state.pos, out, depth + 1e-4);

  const count = arms.length;
  let hardest = 0;
  const w0 = spinOf(state);
  for (let i = 0; i < count; i++) {
    const v = addScaled3(state.vel, cross3(w0, arms[i]), 1);
    const vn = dot3(v, out);
    if (vn < 0 && -vn > hardest) hardest = -vn;
  }
  if (hardest === 0) return 0;

  // High-speed impacts and grounded wall scrapes use the face centroid (matching RocketSim's
  // box-box impact); low-speed resting/sliding contacts solve all manifold corners via Bullet's
  // sequential-impulse solver.
  const active: readonly Vec3[] = wheelsUp || (count > 1 && hardest > REST_SPEED) ? [centroid] : arms;
  const nPts = active.length;
  const lambda = new Float64Array(nPts);
  const targetVn = new Float64Array(nPts);
  let activeHardest = 0;
  for (let i = 0; i < nPts; i++) {
    const v = addScaled3(state.vel, cross3(w0, active[i]), 1);
    const vn = dot3(v, out);
    if (vn < 0) {
      if (-vn > activeHardest) activeHardest = -vn;
      if (vn < -REST_SPEED) targetVn[i] = -vn * bounce;
    }
  }
  if (activeHardest === 0) return 0;

  const iters = nPts === 1 ? 1 : MANIFOLD_ITERS;
  let vel = state.vel;
  let spin = w0;
  for (let iter = 0; iter < iters; iter++) {
    for (let i = 0; i < nPts; i++) {
      const arm = active[i];
      const v = addScaled3(vel, cross3(spin, arm), 1);
      const vn = dot3(v, out);
      const { turn, speed } = pushAt(q, arm, out);
      const dLambda = (targetVn[i] - vn) / speed;
      const prev = lambda[i];
      const next = Math.max(0, prev + dLambda);
      const push = next - prev;
      if (push === 0) continue;
      lambda[i] = next;
      vel = addScaled3(vel, out, push);
      spin = addScaled3(spin, turn, push);

      const vAfter = addScaled3(vel, cross3(spin, arm), 1);
      const vnAfter = dot3(vAfter, out);
      const slide = addScaled3(vAfter, out, -vnAfter);
      const slip = Math.hypot(slide[0], slide[1], slide[2]);
      if (slip > 1e-6) {
        const along: Vec3 = [slide[0] / slip, slide[1] / slip, slide[2] / slip];
        const drag = pushAt(q, arm, along);
        const rub = Math.min(SURFACE.friction * push, slip / drag.speed);
        vel = addScaled3(vel, along, -rub);
        spin = addScaled3(spin, drag.turn, -rub);
      }
      if (wheelsUp) {
        spin = addScaled3([0, 0, 0], wheelsUp, dot3(spin, wheelsUp));
        vel = addScaled3(vel, wheelsUp, -dot3(vel, wheelsUp));
      }
    }
  }
  state.vel = vel;
  setSpin(state, spin);
  return activeHardest;
}

/**
 * The body hits something `arm` from its pivot, `depth` in, that faces it with normal `n`: out by the
 * depth, and Bullet's contact for the speed. Returns the speed the point came in at.
 */
export function hitBody(state: FlightState, arm: Vec3, n: Vec3, depth: number, wheelsUp: Vec3 | null, bounce: number): number {
  return hitBodyManifold(state, [arm], arm, n, depth, wheelsUp, bounce);
}

/**
 * What the game does to a car with a wheel in reach of a face, over one tick: the sticky force
 * `sticky` (u/s²) into it and, with `throttle`, the auto-roll, which grows with the lean.
 */
export function pullToFace(state: FlightState, n: Vec3, sticky: number, throttle: boolean, dt: number): void {
  state.vel = addScaled3(state.vel, n, -(sticky + (throttle ? TOUCHDOWN.autoRollAccel : 0)) * dt);
  if (!throttle) return;
  const up = qRotate(stateQuat(state.rot), [0, 1, 0]);
  turnToward(state, cross3(up, n), TOUCHDOWN.autoRollTorque * (1 - Math.max(0, dot3(up, n))), dt);
}

/** Turns the car about `axis` with `accel` rad/s² for one tick. */
export function turnToward(state: FlightState, axis: Vec3, accel: number, dt: number): void {
  if (dot3(axis, axis) < 1e-12) return;
  setSpin(state, addScaled3(spinOf(state), norm3(axis), accel * dt));
}

/**
 * Whether the wheels keep hold of a face the car is moving away from at `vn` (u/s), `d` out from it,
 * with `pull` (u/s², gravity included) into the face: the pull has to stop the car before the wheels
 * run out of reach. A jump (292 UU/s) always gets away; RocketSim's wall lets go between 150 and 200.
 */
export function wheelsHold(vn: number, d: number, pull: number): boolean {
  if (vn <= 0) return true;
  return pull > 0 && (vn * vn) / 2 < pull * (FLIGHT.carRestHeight + TOUCHDOWN.reach - d);
}
