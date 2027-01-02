import { makeBoost, stepBoost, type BoostState } from '../boost.ts';
import { DEG, RAD, pyrFromQ, qAxisAngle, qConj, qFromPYR, qMul, qNormalize, qRotate, type Quat, type Vec3 } from '../math.ts';
import { AIR_ACCEL, AIR_DAMP, DT, MAX_ANG_SPEED, makeState, stateQuat, stepRotation, type Controls, type RotState } from '../physics.ts';
import { BOOST_TANK, FLIGHT, curveAt } from './constants.ts';
import type { RingPlatform } from './course.ts';
import { SURFACE, addScaled3, cross3, curvatureRadius, dot3, qFromUpForward, sampleSurface, tangentOf, type Surface } from './surfaces.ts';
import { UNDER_WHEELS_COS, hitSolids } from './solid.ts';
import { TOUCHDOWN, hitFace, pullToFace, pushSprings, wheelsHold, wheelsInReach, wheelsOff } from './touchdown.ts';
import { CONTACT_POINTS, LANDING } from './landing.ts';
import { driveTick, type PlaneMotion } from './tyres.ts';

export { wheelSteerAngle } from './tyres.ts';

/** Instantaneous jump/flip/touchdown action triggered on a physics tick (for HUD/FX/tests). */
export type JumpAction = 'jump' | 'double_jump' | 'flip' | 'land' | 'bounce' | 'screech' | null;

/** Full 6-DoF car state including grounded platform contact, jump, double-jump, and flip timers. */
export interface FlightState {
  pos: Vec3;
  vel: Vec3;
  rot: RotState;
  /** True while wheels are resting on a platform deck or on a surface (`contact`). */
  grounded: boolean;
  /**
   * In the air: wheels in reach of a face the car is landing on, short of enough to drive on it. They
   * take its air control away, and jump is still the 2nd jump (RocketSim's `isOnGround` needs three).
   */
  wheels: number;
  /** The wall, ramp, ceiling or tube the wheels are on; null in the air and on a flat pad. */
  contact: Surface | null;
  /** Distance of the pivot from `contact`'s face: the resting height, more while the car falls away from it. */
  contactDist: number;
  /** The face the car last ran off the end of: its lip does not hit the car on the way out. */
  leftFace: Surface | null;
  /** The body was against something last tick: a hit is heard when it starts, not for as long as it lasts. */
  touching: boolean;
  /** Speed (u/s) at which the car is falling away from `contact`'s face. */
  contactVn: number;
  /** True if the current airborne phase began with a 1st jump (false if drove off ledge = unlimited flip). */
  jumped: boolean;
  /** True while the 1st jump is still pushing: always for its first 0.025 s, then while held up to 0.2 s. */
  jumpHolding: boolean;
  /** Seconds since the 1st jump began. */
  jumpHoldTime: number;
  /** True while a 2nd jump or directional flip is still available in mid-air. */
  hasFlip: boolean;
  /** Seconds left to use 2nd jump/flip (`Infinity` after driving off a ledge without jumping). */
  flipTimer: number;
  /** Remaining time of the flip's torque (> 0 while the flip turns the car). */
  flipActiveTime: number;
  /**
   * Direction of the flip in the car's frame, `(forward, right)` as RocketSim's `dodgeDir`
   * `(-pitch, yaw + roll)`, unit length; both zero on a stalled flip.
   */
  flipDir: [number, number];
  /** Seconds the pitch input stays off after the flip's torque ends. */
  flipPitchLock: number;
  /** Handbrake, analog: rises at 5/s while held and falls at 2/s when let go. */
  handbrakeVal: number;
  /** Previous tick's jump button state for clean rising-edge detection. */
  prevJumpDown: boolean;
  /** Shared RocketSim boost timer (`BOOST_MIN_TIME = 0.1 s` minimum burn from `core/boost.ts`). */
  boostState: BoostState;
  /** True on ticks where boost is actively firing (held or inside the 0.1 s minimum burn). */
  boosting: boolean;
  /**
   * Boost in the tank, 0..`BOOST_TANK.max`, or `Infinity` for the unlimited boost (the default).
   * As in RocketSim an empty tank stops the flame at once, minimum burn or not.
   */
  boost: number;
  /** Most recent jump/flip/landing event from the last tick. */
  lastAction: JumpAction;
  /** Counts the landings since this state was made; a change marks the tick the car touched down on. */
  landSeq: number;
  /**
   * World-frame rotation from the flat pose the wheels snapped to, to the pose the car hit the deck
   * in: `hitQ = landTilt * flatQ`. At most what the springs can take: a car tilted more is tipped onto
   * its wheels first (touchdown.ts). The scene plays the settle from this record (see landing.ts).
   */
  landTilt: Quat;
  /** World angular velocity (rad/s) the car hit the deck with. */
  landAngVel: Vec3;
  /** Downward speed (u/s, >= 0) the car hit the deck with. */
  landImpactSpeed: number;
  /** Normal speed (u/s, >= 0) on initial 1-2 wheel touchdown, for weighted tyre chirp audio. */
  touchImpactSpeed: number;
  /** How far over its resting height the car was when a pad took it (u): up to the wheels' reach, 0 on a flat landing. */
  landRise: number;
}

/** Processed driving + aerial controls for one fixed simulation tick. */
export interface FlightInput extends Controls {
  /** Stick X in [-1, 1] (right = +1), used for ground steering. */
  steer: number;
  /** Stick Y in [-1, 1] (up/forward = +1); kept for the HUD, the flip reads `pitch`, `yaw` and `roll`. */
  stickY: number;
  /** Gas / throttle pressure in [0, 1]. */
  gas: number;
  /** Brake / reverse pressure in [0, 1]. */
  brake: number;
  /** Jump button held state (rising edge triggers 1st jump, 2nd jump, or flip). */
  jump: boolean;
  /** Boost pressure in [0, 1]. */
  boost: number;
  /** Handbrake (powerslide / drift) pressure in [0, 1]. */
  handbrake?: number;
  /** Dodge deadzone threshold in [0.1, 0.95]. */
  dodgeDeadzone?: number;
}

/**
 * Dependency-injection contract for car movement physics (ground + jump/flip + aerial flight).
 *
 * Keeps `RingsSim` decoupled from concrete boost/driving implementations so `feat/boost`
 * can inject its own boost/flight service cleanly without rewriting Rings gameplay.
 */
export interface FlightModel {
  readonly id: string;
  step(state: FlightState, input: FlightInput, platforms?: readonly RingPlatform[], dt?: number, surfaces?: readonly Surface[]): void;
}

export function makeFlightState(
  pos: Vec3 = [0, 12, 0],
  vel: Vec3 = [0, 0, 0],
  q: Quat = [0, 0, 0, 1],
  grounded = false,
): FlightState {
  return {
    pos: [pos[0], pos[1], pos[2]],
    vel: [vel[0], vel[1], vel[2]],
    rot: makeState(q, [0, 0, 0]),
    grounded,
    wheels: 0,
    contact: null,
    contactDist: FLIGHT.carRestHeight,
    leftFace: null,
    touching: false,
    contactVn: 0,
    jumped: false,
    jumpHolding: false,
    jumpHoldTime: 0,
    hasFlip: true,
    flipTimer: Infinity,
    flipActiveTime: 0,
    flipDir: [0, 0],
    flipPitchLock: 0,
    handbrakeVal: 0,
    prevJumpDown: false,
    boostState: makeBoost(),
    boosting: false,
    boost: Infinity,
    lastAction: null,
    landSeq: 0,
    landTilt: [0, 0, 0, 1],
    landAngVel: [0, 0, 0],
    landImpactSpeed: 0,
    touchImpactSpeed: 0,
    landRise: 0,
  };
}

export function cloneFlightState(s: FlightState): FlightState {
  const rot = makeState();
  rot.set(s.rot);
  return {
    pos: [s.pos[0], s.pos[1], s.pos[2]],
    vel: [s.vel[0], s.vel[1], s.vel[2]],
    rot,
    grounded: s.grounded,
    wheels: s.wheels,
    contact: s.contact,
    contactDist: s.contactDist,
    leftFace: s.leftFace,
    touching: s.touching,
    contactVn: s.contactVn,
    jumped: s.jumped,
    jumpHolding: s.jumpHolding,
    jumpHoldTime: s.jumpHoldTime,
    hasFlip: s.hasFlip,
    flipTimer: s.flipTimer,
    flipActiveTime: s.flipActiveTime,
    flipDir: [s.flipDir[0], s.flipDir[1]],
    flipPitchLock: s.flipPitchLock,
    handbrakeVal: s.handbrakeVal,
    prevJumpDown: s.prevJumpDown,
    boostState: { boosting: s.boostState.boosting, boostingTime: s.boostState.boostingTime },
    boosting: s.boosting,
    boost: s.boost,
    lastAction: s.lastAction,
    landSeq: s.landSeq,
    landTilt: [s.landTilt[0], s.landTilt[1], s.landTilt[2], s.landTilt[3]],
    landAngVel: [s.landAngVel[0], s.landAngVel[1], s.landAngVel[2]],
    landImpactSpeed: s.landImpactSpeed,
    touchImpactSpeed: s.touchImpactSpeed,
    landRise: s.landRise,
  };
}

export function speedOf(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

const clamp01 = (v: number) => (v > 1 ? 1 : v < 0 ? 0 : v);
const WORLD_UP: Vec3 = [0, 1, 0];
/** Further out than this no point of the car reaches a face: from the pivot to the hitbox's furthest corner, and the wheels' reach. */
const CAR_REACH = Math.max(...CONTACT_POINTS.map((p) => Math.hypot(p[0], p[1], p[2]))) + TOUCHDOWN.reach;
const NO_SURFACES: readonly Surface[] = [];
/** A body hit slower than this (u/s) is the car leaning on something, not a bounce to be heard. */
const BOUNCE_SPEED = 2;
const clamp1 = (v: number) => (v > 1 ? 1 : v < -1 ? -1 : v);

/**
 * How fast the car slides sideways over the deck (u/s, >= 0): the part of its ground velocity
 * across its nose. Plain steering leaves a little (up to 105 UU/s); a powerslide, most of it.
 */
export function sideSpeed(state: FlightState): number {
  // Along the car's own side axis, so it reads the same on a pad, a wall, a curve or a ceiling.
  const side = qRotate(stateQuat(state.rot), [1, 0, 0]);
  return Math.abs(state.vel[0] * side[0] + state.vel[1] * side[1] + state.vel[2] * side[2]);
}

/** Forward speed over the ground (u/s): the velocity along the car's nose, negative in reverse. */
export function forwardSpeed(state: FlightState): number {
  const nose = qRotate(stateQuat(state.rot), [0, 0, 1]);
  return state.vel[0] * nose[0] + state.vel[1] * nose[1] + state.vel[2] * nose[2];
}

/** Returns the platform directly under horizontal position `(x, z)`, or null if off-deck. */
export function platformUnder(x: number, z: number, platforms: readonly RingPlatform[]): RingPlatform | null {
  for (const p of platforms) {
    const dx = x - p.center[0];
    const dz = z - p.center[2];
    const rad = -p.yawDeg * RAD;
    const c = Math.cos(rad), s = Math.sin(rad);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) <= p.halfWidth && Math.abs(lz) <= p.halfLength) {
      return p;
    }
  }
  return null;
}

/**
 * The direction of a flip from the controls, as RocketSim's `dodgeDir`: `(-pitch, yaw + roll)`
 * normalised, components under 0.1 dropped; `null` when there is no direction (a stall).
 */
export function flipDirection(pitch: number, yaw: number, roll: number): [number, number] | null {
  const side = clamp1(yaw) + clamp1(roll);
  const fwd = -clamp1(pitch);
  if (Math.abs(side) < FLIGHT.flipDirMin && Math.abs(fwd) < FLIGHT.flipDirMin) return null;
  const len = Math.hypot(fwd, side) || 1;
  let x = fwd / len, y = side / len;
  if (Math.abs(x) < FLIGHT.flipDirMin) x = 0;
  if (Math.abs(y) < FLIGHT.flipDirMin) y = 0;
  return [x, y];
}

/**
 * Records how the car met the ground, for the settle that plays it out (landing.ts): the tilt from
 * the pose the wheels take (`flat`) back to the pose it arrived in (`cameIn`), its spin, and the
 * speed into the ground.
 */
function recordLanding(state: FlightState, cameIn: Quat, flat: Quat, impactSpeed: number): void {
  state.landSeq++;
  state.landTilt = qNormalize(qMul(cameIn, qConj(flat)));
  state.landAngVel = [state.rot[4], state.rot[5], state.rot[6]];
  state.landImpactSpeed = impactSpeed;
  state.landRise = 0;
}

/** Puts the car on its wheels in pose `q`, still turning about its own up, its jump and flip given back. */
function wheelsDown(state: FlightState, q: Quat): void {
  state.rot[0] = q[0]; state.rot[1] = q[1]; state.rot[2] = q[2]; state.rot[3] = q[3];
  const up = qRotate(q, WORLD_UP);
  const turn = up[0] * state.rot[4] + up[1] * state.rot[5] + up[2] * state.rot[6];
  state.rot[4] = up[0] * turn; state.rot[5] = up[1] * turn; state.rot[6] = up[2] * turn;
  state.grounded = true;
  state.wheels = 0;
  state.jumped = false;
  state.jumpHolding = false;
  state.jumpHoldTime = 0;
  state.hasFlip = true;
  state.flipTimer = Infinity;
  state.flipActiveTime = 0;
  state.flipPitchLock = 0;
  state.flipDir = [0, 0];
}

/** Adds `dv` along the car's up to the velocity (RocketSim pushes jumps along `GetUpDir()`). */
function pushAlongUp(state: FlightState, dv: number): void {
  const up = qRotate(stateQuat(state.rot), [0, 1, 0]);
  state.vel[0] += up[0] * dv;
  state.vel[1] += up[1] * dv;
  state.vel[2] += up[2] * dv;
}

/**
 * Rocket League ground + jump/double-jump/flip + aerial flight model, after RocketSim.
 *
 * - **Grounded on platform**: `Car::_UpdateWheels`: throttle through the drive torque curve,
 *   full brake against the throttle's direction, coasting brake, the handbrake extending the
 *   steering and letting the car slide, and each tyre's friction turning the car as well as
 *   slowing it (tyres.ts).
 * - **1st Jump**: `_UpdateJump` with the RLBot wiki's numbers: an impulse along the car's up, then
 *   a full push for at least 0.025 s and while held up to 0.2 s, less the sticky force for the
 *   first 3 ticks.
 * - **2nd Jump / Flip**: `_UpdateDoubleJumpOrFlip`: within 1.25 s of the 1st jump ending (or any
 *   time after driving off a ledge), a second press with the controls past the dodge deadzone
 *   flips the car toward `(-pitch, yaw + roll)` with a 500 UU/s impulse scaled by speed, 0.65 s of
 *   torque and the fall damped; with them inside it, a double jump.
 * - **Air control**: Delegates rotation to `stepRotation` (RocketSim 120 Hz air torque/damping),
 *   with pitch locked for 0.3 s after a flip.
 */
export class RocketFlightModel implements FlightModel {
  readonly id = 'rocket-flight';

  step(state: FlightState, input: FlightInput, platforms: readonly RingPlatform[] = [], dt: number = DT, surfaces: readonly Surface[] = NO_SURFACES): void {
    state.lastAction = null;
    // Reuse main's RocketSim boost firing rule (`BOOST_MIN_TIME = 0.1 s` minimum burn). With a
    // tank (`Car::_UpdateBoost`): an empty one puts the flame out at once, and a tick of flame burns
    // `usedPerSecond * dt`, the push still given on the tick the tank runs dry.
    const boostHeld = clamp01(input.boost) > 0.05;
    if (state.boost > 0) {
      state.boosting = stepBoost(state.boostState, boostHeld, dt);
    } else {
      state.boostState.boosting = false;
      state.boostState.boostingTime = 0;
      state.boosting = false;
    }
    if (state.boosting) state.boost = Math.max(0, state.boost - BOOST_TANK.usedPerSecond * dt);
    const boost = state.boosting ? 1 : 0;
    const gas = clamp01(input.gas);
    const brake = clamp01(input.brake);
    const steer = clamp1(input.steer);
    const jumpPressed = input.jump && !state.prevJumpDown;
    state.prevJumpDown = input.jump;
    const dodgeDz = input.dodgeDeadzone ?? FLIGHT.defaultDodgeDeadzone;

    // The handbrake is analog in the game: it takes 0.2 s to come on and 0.5 s to go.
    const hbHeld = clamp01(input.handbrake ?? 0) > 0.05;
    state.handbrakeVal = clamp01(state.handbrakeVal + (hbHeld ? FLIGHT.handbrakeRise : -FLIGHT.handbrakeFall) * dt);

    const prevY = state.pos[1];
    const prevPos: Vec3 = [state.pos[0], state.pos[1], state.pos[2]];
    const prevQ = stateQuat(state.rot);
    const wasGrounded = state.grounded;
    const prevWheels = state.wheels;

    // 1. Handle 1st Jump from grounded state
    if (state.grounded && jumpPressed) {
      state.grounded = false;
      state.contact = null;
      state.jumped = true;
      state.jumpHolding = true;
      state.jumpHoldTime = 0;
      state.hasFlip = true;
      state.flipTimer = FLIGHT.doubleJumpWindowSec;
      pushAlongUp(state, FLIGHT.jumpImmediateForce);
      state.lastAction = 'jump';
    }

    if (state.grounded && state.contact) {
      this.stepSurface(state, state.contact, gas, brake, steer, boost, hbHeld, platforms, surfaces, dt);
    } else if (state.grounded) {
      this.stepGround(state, gas, brake, steer, boost, hbHeld, platforms, dt);
    } else {
      const canScreech = !wasGrounded && prevWheels === 0;
      this.stepAir(state, input, boost, gas - brake, jumpPressed, dodgeDz, platforms, prevY, canScreech, dt);
      if (!state.grounded && surfaces.length) this.touchSurfaces(state, prevPos, surfaces, boost > 0 ? 1 : gas - brake, canScreech && state.wheels === 0, dt);
    }

    // A face or pad that has come up under the car it is driving takes the wheels: a ramp standing on a pad.
    if (state.grounded) this.carryOn(state, state.contact, platforms, surfaces, FLIGHT.carRestHeight - 1e-3);

    // Whatever the wheels are doing, the body goes through nothing. What they are driving on is under it.
    const deck = state.grounded && !state.contact ? platformUnder(state.pos[0], state.pos[2], platforms) : null;
    const hit = hitSolids(state, prevPos, prevQ, [...surfaces, ...platforms].filter((p) => p !== state.contact && p !== deck));
    if (hit > BOUNCE_SPEED && !state.touching) state.lastAction ??= 'bounce';
    state.touching = hit > 0;
  }

  /**
   * Driving with the wheels on a surface: the flat deck's driving (`stepGround`) in the plane of
   * the face, whatever way it leans. Gravity pulls along the face, the sticky force holds the car
   * to it (see `SURFACE.stickyBase`), and a curved face turns the car as it follows it.
   */
  private stepSurface(
    state: FlightState,
    surface: Surface,
    gas: number,
    brake: number,
    steer: number,
    boost: number,
    hbHeld: boolean,
    platforms: readonly RingPlatform[],
    surfaces: readonly Surface[],
    dt: number,
  ): void {
    const n = sampleSurface(surface, state.pos).n;
    let f = tangentOf(qRotate(stateQuat(state.rot), [0, 0, 1]), n, state.vel);
    const r = cross3(f, n); // car right

    // Gravity along the face: it speeds the car down a slope and slows it up one.
    const gDotN = -FLIGHT.gravity * n[1];
    const gT: Vec3 = [-gDotN * n[0], -FLIGHT.gravity - gDotN * n[1], -gDotN * n[2]];
    const vel = addScaled3(state.vel, gT, dt);
    const throttle = boost > 0 ? 1 : gas - brake;
    const motion: PlaneMotion = { fwd: dot3(vel, f), right: dot3(vel, r), yaw: -dot3([state.rot[4], state.rot[5], state.rot[6]], n) };
    // Without throttle the tyres hold on to a leaning face by less.
    const grip = throttle === 0 ? curveAt(SURFACE.coastGripCurve, Math.max(0, n[1])) : 1;
    driveTick(motion, { throttle, boosting: boost > 0, steer, handbrakeHeld: hbHeld, handbrake: state.handbrakeVal, grip }, dt);
    let vT = addScaled3([f[0] * motion.fwd, f[1] * motion.fwd, f[2] * motion.fwd], r, motion.right);
    const sp = Math.hypot(motion.fwd, motion.right);
    // The car turns about the face's normal; the velocity stays put while it turns.
    const turn = motion.yaw * dt;
    f = addScaled3([f[0] * Math.cos(turn), f[1] * Math.cos(turn), f[2] * Math.cos(turn)], r, Math.sin(turn));

    // Across the face: the sticky force and, on a curve, the turn itself press the car in; its
    // weight pulls it off a face that leans over it. Pulled off, the wheels follow for their travel,
    // and a car caught with its wheels just in reach is drawn down to its resting height.
    const fullStick = Math.abs(throttle) >= FLIGHT.throttleDeadzone || Math.abs(motion.fwd) > FLIGHT.stoppingSpeed;
    const sticky = SURFACE.stickyBase + (fullStick ? 1 - Math.abs(n[1]) : 0);
    const turnRadius = sp > 1e-6 ? curvatureRadius(surface, [vT[0] / sp, vT[1] / sp, vT[2] / sp]) : Infinity;
    const away = gDotN - sticky * FLIGHT.gravity - (sp * sp) / turnRadius;
    const dist0 = state.contactDist;
    state.contactVn += away * dt;
    state.contactDist += state.contactVn * dt;
    if (state.contactDist <= FLIGHT.carRestHeight) {
      state.contactVn = 0;
      state.contactDist = FLIGHT.carRestHeight;
    }

    const moved = addScaled3(state.pos, vT, dt);
    const at = sampleSurface(surface, moved);
    if (at.edge > 0 || state.contactDist > FLIGHT.carRestHeight + SURFACE.travel) {
      // Off the end of the face, or fallen away from it.
      state.pos = addScaled3(moved, n, state.contactDist - dist0);
      state.vel = addScaled3(vT, n, state.contactVn);
      const q = qFromUpForward(n, f);
      state.rot[0] = q[0]; state.rot[1] = q[1]; state.rot[2] = q[2]; state.rot[3] = q[3];
      state.rot[4] = -n[0] * motion.yaw; state.rot[5] = -n[1] * motion.yaw; state.rot[6] = -n[2] * motion.yaw;
      wheelsOff(state);
      state.leftFace = at.edge > 0 ? surface : null;
      // A face that carries straight on (a ramp after its run-in, a pad after a ramp) takes the wheels at once.
      if (at.edge > 0) this.carryOn(state, surface, platforms, surfaces, SURFACE.touchDist);
      return;
    }

    // Still on the face: hold the pivot at its distance and keep the speed as the face turns under it.
    const n2 = at.n;
    state.pos = addScaled3(moved, n2, state.contactDist - at.d);
    if (sp > 1e-6) {
      const t = addScaled3(vT, n2, -dot3(vT, n2));
      const tl = Math.hypot(t[0], t[1], t[2]);
      vT = tl > 1e-6 ? [(t[0] * sp) / tl, (t[1] * sp) / tl, (t[2] * sp) / tl] : t;
    }
    state.vel = vT;
    const q = qFromUpForward(n2, tangentOf(f, n2, vT));
    state.rot[0] = q[0]; state.rot[1] = q[1]; state.rot[2] = q[2]; state.rot[3] = q[3];
    state.rot[4] = -n2[0] * motion.yaw; state.rot[5] = -n2[1] * motion.yaw; state.rot[6] = -n2[2] * motion.yaw;
  }

  /**
   * The wheels go from `from` (null on a pad) straight onto a face or pad that continues it, the pivot
   * within `reach` of it: having run off the end, or still on it when the next one rises through it.
   */
  private carryOn(state: FlightState, from: Surface | null, platforms: readonly RingPlatform[], surfaces: readonly Surface[], reach: number): void {
    const q = stateQuat(state.rot);
    const up = qRotate(q, [0, 1, 0]);
    for (const s of surfaces) {
      if (s === from || !s.drivable) continue;
      const sm = sampleSurface(s, state.pos);
      if (sm.edge > 0 || sm.d < 0 || sm.d > reach || (state.grounded && dot3(state.vel, sm.n) >= 0) || dot3(up, sm.n) < UNDER_WHEELS_COS) continue;
      this.takeSurface(state, s, sm.n, sm.d);
      return;
    }
    if (!from || up[1] < UNDER_WHEELS_COS || (state.grounded && state.vel[1] >= 0)) return;
    const deck = platformUnder(state.pos[0], state.pos[2], platforms);
    if (!deck) return;
    const restY = deck.surfaceY + FLIGHT.carRestHeight;
    if (state.pos[1] > deck.surfaceY + reach || state.pos[1] < restY + FLIGHT.carRestHeight - SURFACE.touchDist) return;
    const flatQ = qFromPYR(0, pyrFromQ(q).yaw, 0);
    state.pos[1] = restY;
    state.vel[1] = 0;
    state.rot[0] = flatQ[0]; state.rot[1] = flatQ[1]; state.rot[2] = flatQ[2]; state.rot[3] = flatQ[3];
    state.contact = null;
    state.contactDist = FLIGHT.carRestHeight;
    state.contactVn = 0;
    state.grounded = true;
  }

  /**
   * Puts the wheels on `surface`, `d` out from it: the car square to the face, its speed along it
   * kept. What is left of the way in, and the speed it comes at, are the suspension's (`contactDist`).
   */
  private takeSurface(state: FlightState, surface: Surface, n: Vec3, d: number): void {
    const cameIn = stateQuat(state.rot);
    const vn = dot3(state.vel, n);
    const vT = addScaled3(state.vel, n, -vn);
    const nose = qRotate(cameIn, [0, 0, 1]);
    const q = qFromUpForward(n, tangentOf(nose, n, vT));
    const dashDir = this.wavedashDir(state);
    recordLanding(state, cameIn, q, Math.max(0, -vn));
    wheelsDown(state, q);
    state.vel = vT;
    if (dashDir) this.applyWavedashBonus(state, n, nose, dashDir);
    state.contact = surface;
    state.contactDist = d;
    state.contactVn = vn;
  }

  /**
   * A car in the air coming at a drivable face on its wheels: the face catches them within their
   * reach, moving toward it or not (`touchDown`). Any other touch (roof or side first, a blocker, the
   * back or the rim of a slab) is the body's (solid.ts).
   */
  private touchSurfaces(state: FlightState, prevPos: Vec3, surfaces: readonly Surface[], throttle: number, canScreech: boolean, dt: number): void {
    for (const s of surfaces) {
      const sm = sampleSurface(s, state.pos);
      // Clear of the face it drove off, tail and all.
      if (s === state.leftFace && (sm.edge > CAR_REACH || Math.abs(sm.d) > CAR_REACH)) state.leftFace = null;
      if (!s.drivable || sm.edge > 0 || sm.d >= CAR_REACH) continue;
      // Which face the car came at: where it was a tick ago.
      if (sampleSurface(s, prevPos).d <= -SURFACE.thickness / 2) continue;
      if (dot3(qRotate(stateQuat(state.rot), [0, 1, 0]), sm.n) < TOUCHDOWN.catchCos) continue;
      if (this.touchDown(state, sm.n, sm.d, throttle, canScreech, dt)) {
        this.takeSurface(state, s, sm.n, Math.max(sm.d, FLIGHT.carRestHeight));
        state.lastAction = 'land';
        return;
      }
      hitFace(state, sm.n, sm.d, dt);
    }
  }

  /**
   * One tick of a car in the air with its wheels toward a pad or a face, `n` its normal and `d` how
   * far out from it the pivot is. With a wheel in reach the car is pulled in and, under throttle,
   * turned square, while that wheel's spring pushes back. True once three wheels are in reach and the
   * car is not on its way off: the wheels take it.
   */
  private touchDown(state: FlightState, n: Vec3, d: number, throttle: number, canScreech: boolean, dt: number): boolean {
    const wheels = wheelsInReach(stateQuat(state.rot), n, d);
    state.wheels = Math.max(state.wheels, wheels);
    const vn = dot3(state.vel, n);
    const driving = Math.abs(throttle) >= FLIGHT.throttleDeadzone;
    const sticky = (SURFACE.stickyBase + (driving || Math.abs(forwardSpeed(state)) > FLIGHT.stoppingSpeed ? 1 - Math.abs(n[1]) : 0)) * FLIGHT.gravity;
    if (wheels >= TOUCHDOWN.wheelsToLand && wheelsHold(vn, d, sticky + FLIGHT.gravity * n[1])) return true;
    // Initial 1-2 wheel touchdown while coming into the surface: fire a weighted rubber tyre chirp.
    if (canScreech && !state.jumpHolding && (wheels === 1 || wheels === 2) && vn <= -0.5) {
      state.lastAction ??= 'screech';
      state.touchImpactSpeed = -vn;
    }
    // For the first ticks of a jump `stepAir` has applied the flat deck's share of the sticky force.
    const applied = state.jumpHolding && state.jumpHoldTime < FLIGHT.stickySec + dt / 2 ? FLIGHT.stickyAccel : 0;
    if (wheels > 0) {
      pushSprings(state, n, d, dt);
      pullToFace(state, n, sticky - applied, driving && wheels < 4, dt);
    }
    return false;
  }

  private stepGround(
    state: FlightState,
    gas: number,
    brake: number,
    steer: number,
    boost: number,
    hbHeld: boolean,
    platforms: readonly RingPlatform[],
    dt: number,
  ): void {
    const q = stateQuat(state.rot);
    const pyr = pyrFromQ(q);
    // Forward horizontal unit vector in Three.js (`qFromPYR` yaw > 0 turns nose toward -X), and the car's right (body -X).
    const hr = pyr.yaw * RAD;
    const fx = -Math.sin(hr), fz = Math.cos(hr);
    const rx = -fz, rz = fx;

    const motion: PlaneMotion = { fwd: state.vel[0] * fx + state.vel[2] * fz, right: state.vel[0] * rx + state.vel[2] * rz, yaw: -state.rot[5] };
    driveTick(motion, { throttle: boost > 0 ? 1 : gas - brake, boosting: boost > 0, steer, handbrakeHeld: hbHeld, handbrake: state.handbrakeVal, grip: 1 }, dt);

    // The velocity stays put in the world while the car turns under it.
    state.vel[0] = fx * motion.fwd + rx * motion.right;
    state.vel[1] = 0;
    state.vel[2] = fz * motion.fwd + rz * motion.right;

    state.pos[0] += state.vel[0] * dt;
    state.pos[2] += state.vel[2] * dt;

    // Keep car flat on the platform with updated yaw
    const flatQ = qFromPYR(0, pyr.yaw + motion.yaw * DEG * dt, 0);
    state.rot[0] = flatQ[0]; state.rot[1] = flatQ[1]; state.rot[2] = flatQ[2]; state.rot[3] = flatQ[3];
    state.rot[4] = 0; state.rot[5] = -motion.yaw; state.rot[6] = 0;

    // Check if the car drove off the edge of the platform (authentic RL ceiling/ledge flip reset!)
    const deck = platformUnder(state.pos[0], state.pos[2], platforms);
    if (deck) {
      state.pos[1] = deck.surfaceY + FLIGHT.carRestHeight;
    } else {
      wheelsOff(state); // drove off ledge without jumping -> unlimited flip window!
    }
  }

  private stepAir(
    state: FlightState,
    input: FlightInput,
    boost: number,
    throttle: number,
    jumpPressed: boolean,
    dodgeDz: number,
    platforms: readonly RingPlatform[],
    prevY: number,
    canScreech: boolean,
    dt: number,
  ): void {
    // 1. The 1st jump's push: always for 0.025 s, then while held, up to 0.2 s. For the first
    // 3 ticks the sticky force still pulls the car back toward the deck.
    if (state.jumpHolding) {
      // Half a tick under each limit: the summed ticks miss 0.2 s by a rounding error, which
      // would otherwise give a 25th tick of push.
      const t = state.jumpHoldTime + dt / 2;
      if (t < FLIGHT.jumpMinSec || (input.jump && t < FLIGHT.jumpHoldMaxSec)) {
        pushAlongUp(state, (FLIGHT.jumpHoldAccel - (t < FLIGHT.stickySec ? FLIGHT.stickyAccel : 0)) * dt);
        state.jumpHoldTime += dt;
      } else {
        state.jumpHolding = false;
      }
    } else if (state.jumped && state.hasFlip && Number.isFinite(state.flipTimer)) {
      state.flipTimer = Math.max(0, state.flipTimer - dt);
      if (state.flipTimer <= 0) state.hasFlip = false;
    }

    // A flip turns the car from the tick after its press: `_UpdateAirTorque` runs before `_UpdateDoubleJumpOrFlip`.
    const turning = state.flipActiveTime > 0;
    const pitchLocked = state.flipPitchLock > 0;

    // 2. Second press: a flip toward the controls past the dodge deadzone, else a double jump.
    if (jumpPressed && state.hasFlip && !state.jumpHolding && state.flipTimer > 0) {
      state.hasFlip = false;
      const inputMagnitude = Math.abs(clamp1(input.yaw)) + Math.abs(clamp1(input.pitch)) + Math.abs(clamp1(input.roll));
      if (inputMagnitude < dodgeDz) {
        // Double jump: the same impulse as the 1st, along the car's up.
        pushAlongUp(state, FLIGHT.jumpImmediateForce);
        state.lastAction = 'double_jump';
      } else {
        const dir = flipDirection(input.pitch, input.yaw, input.roll);
        state.flipActiveTime = FLIGHT.flipDurationSec;
        state.flipPitchLock = FLIGHT.flipDurationSec + FLIGHT.flipPitchLockExtraSec;
        state.flipDir = dir ?? [0, 0];
        state.lastAction = 'flip';
        if (dir) this.dodgeImpulse(state, dir);
      }
    }

    // 3. Rotation: the flip's torque in the car's frame, or air control with pitch locked after a flip.
    const flipping = state.flipActiveTime > 0;
    if (flipping) {
      state.flipActiveTime = Math.max(0, state.flipActiveTime - dt);
    }
    if (state.flipPitchLock > 0) state.flipPitchLock = Math.max(0, state.flipPitchLock - dt);
    const [df, ds] = state.flipDir;
    if (turning && (df !== 0 || ds !== 0)) {
      // Flip cancel: pitch against the flip takes that much out of its pitch torque, and while it
      // does, air control is back: yaw and roll turn the car and the damping acts (pitch stays off).
      let pitchScale = 1;
      const pitch = clamp1(input.pitch);
      const cancelling = df !== 0 && pitch !== 0 && Math.sign(df) === Math.sign(pitch);
      if (cancelling) pitchScale = 1 - Math.abs(pitch);
      this.stepFlip(state, df * FLIGHT.flipTorquePitch * pitchScale, ds * FLIGHT.flipTorqueRoll, cancelling && state.wheels === 0 ? input : null, dt);
    } else if (state.wheels > 0) {
      // A wheel on a face: no air control and none of its damping (`_UpdateAirTorque`).
      this.stepFlip(state, 0, 0, null, dt);
    } else {
      const pitchIn = pitchLocked ? 0 : input.pitch;
      stepRotation(state.rot, pitchIn, input.yaw, input.roll, dt);
    }

    // 4. Aerial translation: world gravity, plus nose-axis boost and throttle.
    const q = stateQuat(state.rot);
    const nose = qRotate(q, [0, 0, 1]);
    let [vx, vy, vz] = state.vel;

    vy -= FLIGHT.gravity * dt;
    const noseAccel = boost * FLIGHT.boostAccelAir + throttle * (throttle < 0 ? FLIGHT.throttleAirReverseAccel : FLIGHT.throttleAirAccel);
    if (noseAccel !== 0) {
      const dv = noseAccel * dt;
      vx += nose[0] * dv;
      vy += nose[1] * dv;
      vz += nose[2] * dv;
    }

    // The fall is damped through a flip: from 0.15 s, always until 0.21 s and then only while falling.
    if (flipping) {
      const t = FLIGHT.flipDurationSec - state.flipActiveTime;
      if (t >= FLIGHT.flipZDampStartSec && (vy < 0 || t < FLIGHT.flipZDampEndSec)) {
        vy *= Math.pow(1 - FLIGHT.flipZDamp, dt / DT);
      }
    }

    const sp = Math.hypot(vx, vy, vz);
    if (sp > FLIGHT.maxSpeed) {
      const k = FLIGHT.maxSpeed / sp;
      vx *= k; vy *= k; vz *= k;
    }

    state.vel[0] = vx; state.vel[1] = vy; state.vel[2] = vz;
    state.pos[0] += vx * dt;
    state.pos[1] += vy * dt;
    state.pos[2] += vz * dt;

    // 5. Check landing on any platform surface
    const reached = state.wheels;
    state.wheels = 0;
    const deck = platformUnder(state.pos[0], state.pos[2], platforms);
    if (!deck) return;
    const restY = deck.surfaceY + FLIGHT.carRestHeight;
    const square = qRotate(q, [0, 1, 0])[1] >= Math.cos(LANDING.springAngle);
    // A car coming down flat is taken the tick its pivot is down; any other, by its wheels as they reach.
    if (square && !flipping && vy <= 0 && prevY >= restY - 1.4 && state.pos[1] <= restY) this.landOnPad(state, restY);
    else if (state.pos[1] > deck.surfaceY && (!square || flipping || reached > 0)) this.tipOntoPad(state, deck, flipping, boost > 0 ? 1 : throttle, canScreech, dt);
  }

  /** All four wheels take the pad, with the pose and spin the car came in with recorded for the settle. */
  private landOnPad(state: FlightState, restY: number): void {
    const q = stateQuat(state.rot);
    const nose = qRotate(q, [0, 0, 1]);
    const flatQ = qFromPYR(0, pyrFromQ(q).yaw, 0);
    const dashDir = this.wavedashDir(state);
    recordLanding(state, q, flatQ, Math.max(0, -state.vel[1]));
    state.landRise = Math.max(0, state.pos[1] - restY);
    wheelsDown(state, flatQ);
    state.pos[1] = restY;
    state.vel[1] = 0;
    if (dashDir) this.applyWavedashBonus(state, WORLD_UP, nose, dashDir);
    state.lastAction = 'land';
  }

  /** Returns the flip direction when the car is landing inside the wavedash window, otherwise null. */
  private wavedashDir(state: FlightState): [number, number] | null {
    const [df, ds] = state.flipDir;
    if (state.flipActiveTime <= 0 || (df === 0 && ds === 0)) return null;
    const elapsed = FLIGHT.flipDurationSec - state.flipActiveTime;
    return elapsed <= FLIGHT.wavedashWindowSec ? [df, ds] : null;
  }

  /** Adds the wavedash speed burst along the flip direction projected onto the landing surface. */
  private applyWavedashBonus(state: FlightState, n: Vec3, nose: Vec3, dir: [number, number]): void {
    const f = tangentOf(nose, n, state.vel);
    const r = cross3(f, n);
    const bx = f[0] * dir[0] + r[0] * dir[1];
    const by = f[1] * dir[0] + r[1] * dir[1];
    const bz = f[2] * dir[0] + r[2] * dir[1];
    const len = Math.hypot(bx, by, bz);
    if (len < 1e-6) return;
    const scale = FLIGHT.wavedashBonus / len;
    state.vel[0] += bx * scale;
    state.vel[1] += by * scale;
    state.vel[2] += bz * scale;
    const sp = speedOf(state.vel);
    if (sp > FLIGHT.maxSpeed) {
      const k = FLIGHT.maxSpeed / sp;
      state.vel[0] *= k;
      state.vel[1] *= k;
      state.vel[2] *= k;
    }
  }

  /**
   * A car coming down on a pad on one or two wheels, or in the middle of a flip: tipped onto its
   * wheels where it touches, and on the pad once three of them are in reach. Past `catchCos` (on
   * its side, back/taillights, nose, or roof) it is the body's, as on any face (solid.ts): it
   * stays there and slides on its speed, rubbing it off, and nothing turns it back over but the player.
   */
  private tipOntoPad(state: FlightState, deck: RingPlatform, _flipping: boolean, throttle: number, canScreech: boolean, dt: number): void {
    if (qRotate(stateQuat(state.rot), WORLD_UP)[1] < TOUCHDOWN.catchCos) return;
    const d = state.pos[1] - deck.surfaceY;
    if (this.touchDown(state, WORLD_UP, d, throttle, canScreech, dt)) {
      this.landOnPad(state, deck.surfaceY + FLIGHT.carRestHeight);
      return;
    }
    hitFace(state, WORLD_UP, d, dt);
  }

  /**
   * The flip's impulse: 500 UU/s along its direction over the ground, more sideways and backwards
   * the faster the car already goes (RocketSim after RLUtilities' dodge).
   */
  private dodgeImpulse(state: FlightState, dir: [number, number]): void {
    const q = stateQuat(state.rot);
    const nose = qRotate(q, [0, 0, 1]);
    const hLen = Math.hypot(nose[0], nose[2]);
    const hx = hLen > 1e-4 ? nose[0] / hLen : 0;
    const hz = hLen > 1e-4 ? nose[2] / hLen : 1;
    const rx = -hz; // car right over the ground
    const rz = hx;
    const forwardSpeed = state.vel[0] * nose[0] + state.vel[1] * nose[1] + state.vel[2] * nose[2];
    const ratio = Math.abs(forwardSpeed) / FLIGHT.maxSpeed;
    const backwards = Math.abs(forwardSpeed) < FLIGHT.flipBackwardSpeedThreshold ? dir[0] < 0 : (dir[0] >= 0) !== (forwardSpeed >= 0);
    const maxScaleX = backwards ? FLIGHT.flipBackwardMaxSpeedScale : FLIGHT.flipForwardMaxSpeedScale;
    let dvF = dir[0] * FLIGHT.dodgeImpulse * ((maxScaleX - 1) * ratio + 1);
    const dvS = dir[1] * FLIGHT.dodgeImpulse * ((FLIGHT.flipSideMaxSpeedScale - 1) * ratio + 1);
    if (backwards) dvF *= FLIGHT.flipBackwardScale;
    state.vel[0] += hx * dvF + rx * dvS;
    state.vel[2] += hz * dvF + rz * dvS;
  }

  /**
   * One tick of rotation under the flip's torque: angular acceleration about the car's axles (pitch,
   * nose down for a front flip) and about its nose (roll, right side down for a right flip). With
   * `air` the yaw and roll controls and the damping act as well (a cancelled flip; pitch stays off).
   *
   * RocketSim applies the torque, turns the car, and only then caps the spin at 5.5 rad/s
   * (`Car::_FinishPhysicsTick`), so for as long as the flip pushes the car turns by the capped spin
   * plus a tick of torque: 5.5 + 224 / 120 = 7.37 rad/s on a front flip, 7.67 on a side flip.
   */
  private stepFlip(state: FlightState, pitchAccel: number, rollAccel: number, air: Controls | null, dt: number): void {
    const q = stateQuat(state.rot);
    let [bx, by, bz]: Vec3 = [pitchAccel, 0, rollAccel];
    if (air) {
      // The same terms as `stepRotation`, with the pitch input off.
      const w = qRotate(qConj(q), [state.rot[4], state.rot[5], state.rot[6]]);
      const yaw = clamp1(air.yaw);
      bx -= w[0] * AIR_DAMP.pitch;
      by -= yaw * AIR_ACCEL.yaw + w[1] * AIR_DAMP.yaw * (1 - Math.abs(yaw));
      bz += clamp1(air.roll) * AIR_ACCEL.roll - w[2] * AIR_DAMP.roll;
    }
    const dw = qRotate(q, [bx * dt, by * dt, bz * dt]);
    const w: Vec3 = [state.rot[4] + dw[0], state.rot[5] + dw[1], state.rot[6] + dw[2]];
    const sp = Math.hypot(w[0], w[1], w[2]);
    if (sp > 1e-9) {
      const turned = qNormalize(qMul(qAxisAngle([w[0] / sp, w[1] / sp, w[2] / sp], sp * dt), q));
      state.rot[0] = turned[0]; state.rot[1] = turned[1]; state.rot[2] = turned[2]; state.rot[3] = turned[3];
    }
    const k = sp > MAX_ANG_SPEED ? MAX_ANG_SPEED / sp : 1;
    state.rot[4] = w[0] * k; state.rot[5] = w[1] * k; state.rot[6] = w[2] * k;
  }
}
