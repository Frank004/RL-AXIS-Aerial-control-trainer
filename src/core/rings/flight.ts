import { makeBoost, stepBoost, type BoostState } from '../boost.ts';
import { DEG, RAD, pyrFromQ, qConj, qFromPYR, qMul, qNormalize, qRotate, type Quat, type Vec3 } from '../math.ts';
import { DT, MAX_ANG_SPEED, makeState, stateQuat, stepRotation, type Controls, type RotState } from '../physics.ts';
import { BOOST_TANK, FLIGHT, curveAt } from './constants.ts';
import type { RingPlatform } from './course.ts';
import { SURFACE, addScaled3, cross3, curvatureRadius, dot3, qFromUpForward, sampleSurface, tangentOf, type Surface } from './surfaces.ts';

/** Instantaneous jump/flip action triggered on a physics tick (for HUD/FX/tests). */
export type JumpAction = 'jump' | 'double_jump' | 'flip' | 'land' | 'bounce' | null;

/** Full 6-DoF car state including grounded platform contact, jump, double-jump, and flip timers. */
export interface FlightState {
  pos: Vec3;
  vel: Vec3;
  rot: RotState;
  /** True while wheels are resting on a platform deck or on a surface (`contact`). */
  grounded: boolean;
  /** The wall, ramp, ceiling or tube the wheels are on; null in the air and on a flat pad. */
  contact: Surface | null;
  /** Distance of the pivot from `contact`'s face: the resting height, more while the car falls away from it. */
  contactDist: number;
  /** The face the car last ran off the end of: its lip does not hit the car on the way out. */
  leftFace: Surface | null;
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
   * in: `hitQ = landTilt * flatQ`. The deck is reached at full speed and the wheels take the tilt
   * on the same tick; the scene plays the settle from this record (see landing.ts).
   */
  landTilt: Quat;
  /** World angular velocity (rad/s) the car hit the deck with. */
  landAngVel: Vec3;
  /** Downward speed (u/s, >= 0) the car hit the deck with. */
  landImpactSpeed: number;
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
    contact: null,
    contactDist: FLIGHT.carRestHeight,
    leftFace: null,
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
    contact: s.contact,
    contactDist: s.contactDist,
    leftFace: s.leftFace,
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
  };
}

export function speedOf(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

const clamp01 = (v: number) => (v > 1 ? 1 : v < 0 ? 0 : v);
const NO_SURFACES: readonly Surface[] = [];
/** Running off one face onto the next, the wheels carry on if the two are within this of each other (cos 37°). */
const CARRY_ON_COS = 0.8;
const clamp1 = (v: number) => (v > 1 ? 1 : v < -1 ? -1 : v);

/**
 * How fast the car slides sideways over the deck (u/s, >= 0): the part of its ground velocity
 * across its nose. Plain steering leaves none (the tyres take it out every tick); a powerslide does.
 */
export function sideSpeed(state: FlightState): number {
  const nose = qRotate(stateQuat(state.rot), [0, 0, 1]);
  const hLen = Math.hypot(nose[0], nose[2]);
  if (hLen < 1e-4) return 0;
  // Car right over the ground, perpendicular to the nose's horizontal direction.
  return Math.abs((state.vel[0] * -nose[2] + state.vel[2] * nose[0]) / hLen);
}

/**
 * How far the front wheels turn at full lock (radians): RocketSim's steer angle for the forward
 * speed `absFwd` (u/s), opened toward the powerslide angle as the handbrake `hb` in [0, 1] comes on.
 */
export function wheelSteerAngle(absFwd: number, hb: number): number {
  const angle = curveAt(FLIGHT.steerCurve, absFwd);
  return hb > 0 ? angle + (curveAt(FLIGHT.powerslideSteerCurve, absFwd) - angle) * hb : angle;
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
 *
 * `dashing`: it landed with a flip still turning it (a wavedash). The game has no rule for that:
 * the flip's push is already in the speed and stays, its torque stops with the wheels down, and the
 * spin it had built carries the car onto its wheels. The car arrives here a tick or two into the
 * flip, before that spin has built, so the settle is given the spin the flip was driving it to.
 */
function recordLanding(state: FlightState, cameIn: Quat, flat: Quat, impactSpeed: number, dashing: boolean): void {
  state.landSeq++;
  const tilt = qNormalize(qMul(cameIn, qConj(flat)));
  state.landTilt = tilt;
  state.landAngVel = [state.rot[4], state.rot[5], state.rot[6]];
  state.landImpactSpeed = impactSpeed;
  if (!dashing) return;
  const sign = tilt[3] < 0 ? -1 : 1;
  const len = Math.hypot(tilt[0], tilt[1], tilt[2]);
  if (len < 1e-6) return;
  // Closing the tilt at the game's top spin.
  const k = (-sign * MAX_ANG_SPEED) / len;
  state.landAngVel = [tilt[0] * k, tilt[1] * k, tilt[2] * k];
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
 *   steering and letting the car slide; the four wheels' friction reduced to the car's forward and
 *   sideways speed on a flat deck.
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
      this.stepAir(state, input, boost, gas - brake, jumpPressed, dodgeDz, platforms, prevY, dt);
      if (!state.grounded && surfaces.length) this.touchSurfaces(state, prevPos, surfaces);
    }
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
    let r = cross3(f, n); // car right

    // Gravity along the face: it speeds the car down a slope and slows it up one.
    const gDotN = -FLIGHT.gravity * n[1];
    const gT: Vec3 = [-gDotN * n[0], -FLIGHT.gravity - gDotN * n[1], -gDotN * n[2]];
    const vel = addScaled3(state.vel, gT, dt);
    let vFwd = dot3(vel, f);
    let vRight = dot3(vel, r);
    const absFwd = Math.abs(vFwd);
    const hb = state.handbrakeVal;

    const slipOf = (fwd: number, right: number) => (Math.abs(right) > FLIGHT.slipMinSpeed ? Math.abs(right) / (Math.abs(right) + Math.abs(fwd)) : 0);
    const slip = slipOf(vFwd, vRight);

    // Throttle, brake, boost: as on the flat deck.
    const throttle = boost > 0 ? 1 : gas - brake;
    let engine = throttle;
    let brakeAmt = 0;
    if (!hbHeld) {
      if (Math.abs(throttle) >= FLIGHT.throttleDeadzone) {
        if (absFwd > FLIGHT.stoppingSpeed && Math.sign(throttle) !== Math.sign(vFwd)) {
          brakeAmt = 1;
          engine = 0;
        }
      } else {
        engine = 0;
        brakeAmt = absFwd < FLIGHT.stoppingSpeed ? 1 : FLIGHT.coastingBrake;
      }
    }
    const longFriction = hb > 0 ? (FLIGHT.handbrakeLongFriction[0] + (FLIGHT.handbrakeLongFriction[1] - FLIGHT.handbrakeLongFriction[0]) * slip - 1) * hb + 1 : 1;
    vFwd += engine * FLIGHT.throttleAccel * curveAt(FLIGHT.driveTorqueCurve, absFwd) * longFriction * dt;
    if (brakeAmt > 0) {
      const dec = brakeAmt * FLIGHT.brakeAccel * longFriction * dt;
      if (Math.abs(vFwd) <= dec) vFwd = 0;
      else vFwd -= Math.sign(vFwd) * dec;
    }
    if (boost > 0) vFwd += FLIGHT.boostAccelGround * dt;

    // Steering turns the car about the face's normal; the velocity stays put while it turns.
    const w = addScaled3([f[0] * vFwd, f[1] * vFwd, f[2] * vFwd], r, vRight);
    if (Math.abs(steer) > 1e-3 && Math.abs(vFwd) > 1e-6) {
      const a = ((vFwd * Math.tan(wheelSteerAngle(absFwd, hb) * steer)) / FLIGHT.wheelbase) * dt;
      const c = Math.cos(a), s = Math.sin(a);
      f = [f[0] * c + r[0] * s, f[1] * c + r[1] * s, f[2] * c + r[2] * s];
      r = cross3(f, n);
    }
    vFwd = dot3(w, f);
    vRight = dot3(w, r);

    let latFriction = 1 - (1 - FLIGHT.latFrictionAtSlip) * slipOf(vFwd, vRight);
    if (hb > 0) latFriction *= (FLIGHT.handbrakeLatFriction - 1) * hb + 1;
    vRight *= 1 - latFriction;

    let sp = Math.hypot(vFwd, vRight);
    if (sp > FLIGHT.maxSpeed) {
      const k = FLIGHT.maxSpeed / sp;
      vFwd *= k; vRight *= k;
      sp = FLIGHT.maxSpeed;
    }
    let vT = addScaled3([f[0] * vFwd, f[1] * vFwd, f[2] * vFwd], r, vRight);

    // Across the face: the sticky force and, on a curve, the turn itself press the car in; its
    // weight pulls it off a face that leans over it. Pulled off, the wheels follow for their travel.
    const fullStick = Math.abs(throttle) >= FLIGHT.throttleDeadzone || Math.abs(vFwd) > FLIGHT.stoppingSpeed;
    const sticky = SURFACE.stickyBase + (fullStick ? 1 - Math.abs(n[1]) : 0);
    const turnRadius = sp > 1e-6 ? curvatureRadius(surface, [vT[0] / sp, vT[1] / sp, vT[2] / sp]) : Infinity;
    const away = gDotN - sticky * FLIGHT.gravity - (sp * sp) / turnRadius;
    const dist0 = state.contactDist;
    if (away <= 0) {
      state.contactVn = 0;
      state.contactDist = FLIGHT.carRestHeight;
    } else {
      state.contactVn += away * dt;
      state.contactDist += state.contactVn * dt;
    }

    const moved = addScaled3(state.pos, vT, dt);
    const at = sampleSurface(surface, moved);
    const slidOff = !fullStick && n[1] < SURFACE.restMinUp;
    if (at.edge > 0 || slidOff || state.contactDist > FLIGHT.carRestHeight + SURFACE.travel) {
      // Off the end of the face, or fallen away from it: in the air with the flip kept, as off a ledge.
      state.pos = addScaled3(moved, n, state.contactDist - dist0);
      state.vel = addScaled3(vT, n, state.contactVn);
      const q = qFromUpForward(n, f);
      state.rot[0] = q[0]; state.rot[1] = q[1]; state.rot[2] = q[2]; state.rot[3] = q[3];
      state.rot[4] = 0; state.rot[5] = 0; state.rot[6] = 0;
      state.grounded = false;
      state.contact = null;
      state.contactVn = 0;
      state.contactDist = FLIGHT.carRestHeight;
      state.jumped = false;
      state.jumpHolding = false;
      state.hasFlip = true;
      state.flipTimer = Infinity;
      state.leftFace = at.edge > 0 ? surface : null;
      // A face that carries straight on (a ramp after its run-in, a pad after a ramp) takes the wheels at once.
      if (at.edge > 0 && !slidOff) this.carryOn(state, surface, platforms, surfaces);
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
    state.rot[4] = 0; state.rot[5] = 0; state.rot[6] = 0;
  }

  /** Having run off the end of `from`, the wheels go straight onto a face or pad that continues it. */
  private carryOn(state: FlightState, from: Surface, platforms: readonly RingPlatform[], surfaces: readonly Surface[]): void {
    const q = stateQuat(state.rot);
    const up = qRotate(q, [0, 1, 0]);
    for (const s of surfaces) {
      if (s === from || !s.drivable) continue;
      const sm = sampleSurface(s, state.pos);
      if (sm.edge > 0 || sm.d < 0 || sm.d > SURFACE.touchDist || dot3(up, sm.n) < CARRY_ON_COS) continue;
      this.takeSurface(state, s, sm.n, sm.d);
      return;
    }
    if (up[1] < CARRY_ON_COS) return;
    const deck = platformUnder(state.pos[0], state.pos[2], platforms);
    if (!deck) return;
    const restY = deck.surfaceY + FLIGHT.carRestHeight;
    if (Math.abs(state.pos[1] - restY) > SURFACE.touchDist - FLIGHT.carRestHeight) return;
    const flatQ = qFromPYR(0, pyrFromQ(q).yaw, 0);
    state.pos[1] = restY;
    state.vel[1] = 0;
    state.rot[0] = flatQ[0]; state.rot[1] = flatQ[1]; state.rot[2] = flatQ[2]; state.rot[3] = flatQ[3];
    state.grounded = true;
  }

  /** Puts the wheels on `surface`: the car square to the face, its speed across the face gone. */
  private takeSurface(state: FlightState, surface: Surface, n: Vec3, d: number): void {
    const cameIn = stateQuat(state.rot);
    const nose = qRotate(cameIn, [0, 0, 1]);
    const vn = dot3(state.vel, n);
    const vT = addScaled3(state.vel, n, -vn);
    const q = qFromUpForward(n, tangentOf(nose, n, vT));
    // As on a pad: the wheels take the face at once, and the pose it was reached in plays out on the springs.
    // On a face the sticky force pulls the wheels on at once: the tilt closes at the car's top spin, as in a wavedash.
    recordLanding(state, cameIn, q, Math.max(0, -vn), true);
    state.pos = addScaled3(state.pos, n, FLIGHT.carRestHeight - d);
    state.vel = vT;
    state.rot[0] = q[0]; state.rot[1] = q[1]; state.rot[2] = q[2]; state.rot[3] = q[3];
    state.rot[4] = 0; state.rot[5] = 0; state.rot[6] = 0;
    state.grounded = true;
    state.contact = surface;
    state.contactDist = FLIGHT.carRestHeight;
    state.contactVn = 0;
    state.jumped = false;
    state.jumpHolding = false;
    state.jumpHoldTime = 0;
    state.hasFlip = true;
    state.flipTimer = Infinity;
    state.flipActiveTime = 0;
    state.flipPitchLock = 0;
    state.flipDir = [0, 0];
  }

  /**
   * A car in the air against the course's surfaces. Coming at a drivable face wheels first, the
   * wheels take it; any other touch (roof or side first, a blocker, the back of a slab) bounces.
   */
  private touchSurfaces(state: FlightState, prevPos: Vec3, surfaces: readonly Surface[]): void {
    const back = SURFACE.thickness + SURFACE.touchDist;
    for (const s of surfaces) {
      const sm = sampleSurface(s, state.pos);
      if (sm.edge > SURFACE.touchDist || sm.d >= SURFACE.touchDist || sm.d <= -back) {
        if (s === state.leftFace) state.leftFace = null;
        continue;
      }
      // Just off the end of the face it was driving on, the car is flying on from it, not hitting it.
      if (s === state.leftFace && sm.edge > 0) continue;
      const vn = dot3(state.vel, sm.n);
      // Which face the car came at: where it was a tick ago.
      const front = sampleSurface(s, prevPos).d > -SURFACE.thickness / 2;
      if (front) {
        if (vn >= 0) continue;
        if (s.drivable && sm.edge === 0 && dot3(qRotate(stateQuat(state.rot), [0, 1, 0]), sm.n) >= SURFACE.attachCos) {
          this.takeSurface(state, s, sm.n, sm.d);
          state.lastAction = 'land';
          return;
        }
        state.pos = addScaled3(state.pos, sm.n, SURFACE.touchDist - sm.d);
      } else {
        if (vn <= 0) continue;
        state.pos = addScaled3(state.pos, sm.n, -back - sm.d);
      }
      // The hit takes sliding speed in proportion to how hard it is (Coulomb friction on the bounce's impulse).
      const vT = addScaled3(state.vel, sm.n, -vn);
      const slide = Math.hypot(vT[0], vT[1], vT[2]);
      const keep = slide > 1e-6 ? Math.max(0, 1 - (SURFACE.friction * (1 + SURFACE.restitution) * Math.abs(vn)) / slide) : 0;
      state.vel = addScaled3([vT[0] * keep, vT[1] * keep, vT[2] * keep], sm.n, -vn * SURFACE.restitution);
      state.lastAction = 'bounce';
    }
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
    let yawDeg = pyr.yaw;

    // Forward horizontal unit vector in Three.js (`qFromPYR` yaw > 0 turns nose toward -X)
    let hr = yawDeg * RAD;
    let fx = -Math.sin(hr);
    let fz = Math.cos(hr);
    let rx = -Math.cos(hr); // car right = body -X
    let rz = -Math.sin(hr);

    let vFwd = state.vel[0] * fx + state.vel[2] * fz;
    let vRight = state.vel[0] * rx + state.vel[2] * rz;
    const absFwd = Math.abs(vFwd);
    const hb = state.handbrakeVal;

    // Sideways slip, as RocketSim's friction curve input: the share of the wheels' motion that is sideways.
    const slipOf = (fwd: number, right: number) => (Math.abs(right) > FLIGHT.slipMinSpeed ? Math.abs(right) / (Math.abs(right) + Math.abs(fwd)) : 0);
    const slip = slipOf(vFwd, vRight);

    // Throttle, brake and reverse (`_UpdateWheels`). Boost holds the throttle fully on. With the
    // handbrake button down the throttle goes straight to the wheels and nothing brakes.
    const throttle = boost > 0 ? 1 : gas - brake;
    let engine = throttle;
    let brakeAmt = 0;
    if (!hbHeld) {
      if (Math.abs(throttle) >= FLIGHT.throttleDeadzone) {
        if (absFwd > FLIGHT.stoppingSpeed && Math.sign(throttle) !== Math.sign(vFwd)) {
          // Driving against the motion is a full brake, with no drive until the car has stopped.
          brakeAmt = 1;
          engine = 0;
        }
      } else {
        // Coasting: a light brake, a full one when nearly stopped.
        engine = 0;
        brakeAmt = absFwd < FLIGHT.stoppingSpeed ? 1 : FLIGHT.coastingBrake;
      }
    }
    // With the handbrake on, the drive and the brake lose their grip in proportion to the slide.
    const longFriction = hb > 0 ? (FLIGHT.handbrakeLongFriction[0] + (FLIGHT.handbrakeLongFriction[1] - FLIGHT.handbrakeLongFriction[0]) * slip - 1) * hb + 1 : 1;
    const driveScale = curveAt(FLIGHT.driveTorqueCurve, absFwd);
    vFwd += engine * FLIGHT.throttleAccel * driveScale * longFriction * dt;
    if (brakeAmt > 0) {
      const dec = brakeAmt * FLIGHT.brakeAccel * longFriction * dt;
      if (Math.abs(vFwd) <= dec) vFwd = 0;
      else vFwd -= Math.sign(vFwd) * dec;
    }
    if (boost > 0) vFwd += FLIGHT.boostAccelGround * dt;

    // The velocity stays put in the world while the car turns under it.
    const wx = fx * vFwd + rx * vRight;
    const wz = fz * vFwd + rz * vRight;

    // Steering: the front wheels turn by the angle the speed allows, further with the handbrake,
    // and the car turns about its wheelbase. Reversing turns it the other way, as in the game.
    if (Math.abs(steer) > 1e-3 && Math.abs(vFwd) > 1e-6) {
      const yawRate = (vFwd * Math.tan(wheelSteerAngle(absFwd, hb) * steer)) / FLIGHT.wheelbase;
      yawDeg += yawRate * DEG * dt;
      hr = yawDeg * RAD;
      fx = -Math.sin(hr);
      fz = Math.cos(hr);
      rx = -Math.cos(hr);
      rz = -Math.sin(hr);
    }
    vFwd = wx * fx + wz * fz;
    vRight = wx * rx + wz * rz;

    // Sideways friction: each tick the tyres take out the slide, all of it when there is little,
    // a fifth of it in a full slide, and a tenth of that with the handbrake fully on.
    let latFriction = 1 - (1 - FLIGHT.latFrictionAtSlip) * slipOf(vFwd, vRight);
    if (hb > 0) latFriction *= (FLIGHT.handbrakeLatFriction - 1) * hb + 1;
    vRight *= 1 - latFriction;

    const sp = Math.hypot(vFwd, vRight);
    if (sp > FLIGHT.maxSpeed) {
      const k = FLIGHT.maxSpeed / sp;
      vFwd *= k; vRight *= k;
    }

    state.vel[0] = fx * vFwd + rx * vRight;
    state.vel[1] = 0;
    state.vel[2] = fz * vFwd + rz * vRight;

    state.pos[0] += state.vel[0] * dt;
    state.pos[2] += state.vel[2] * dt;

    // Keep car flat on the platform with updated yaw
    const flatQ = qFromPYR(0, yawDeg, 0);
    state.rot[0] = flatQ[0]; state.rot[1] = flatQ[1]; state.rot[2] = flatQ[2]; state.rot[3] = flatQ[3];
    state.rot[4] = 0; state.rot[5] = 0; state.rot[6] = 0;

    // Check if the car drove off the edge of the platform (authentic RL ceiling/ledge flip reset!)
    const deck = platformUnder(state.pos[0], state.pos[2], platforms);
    if (deck) {
      state.pos[1] = deck.surfaceY + FLIGHT.carRestHeight;
    } else {
      state.grounded = false;
      state.jumped = false;
      state.jumpHolding = false;
      state.hasFlip = true;
      state.flipTimer = Infinity; // drove off ledge without jumping -> unlimited flip window!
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
    if (flipping && (df !== 0 || ds !== 0)) {
      // Flip cancel: pitch against the flip takes that much out of its pitch torque, and while it
      // does, air control is back: yaw and roll turn the car and the damping acts (pitch stays off).
      let pitchScale = 1;
      const pitch = clamp1(input.pitch);
      const cancelling = df !== 0 && pitch !== 0 && Math.sign(df) === Math.sign(pitch);
      if (cancelling) pitchScale = 1 - Math.abs(pitch);
      this.applyFlipTorque(state, df * FLIGHT.flipTorquePitch * pitchScale, ds * FLIGHT.flipTorqueRoll, dt, !cancelling);
      if (cancelling) stepRotation(state.rot, 0, input.yaw, input.roll, dt);
    } else {
      const pitchIn = state.flipPitchLock > 0 ? 0 : input.pitch;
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
    const deck = platformUnder(state.pos[0], state.pos[2], platforms);
    if (deck) {
      const restY = deck.surfaceY + FLIGHT.carRestHeight;
      if (vy <= 0 && prevY >= restY - 1.4 && state.pos[1] <= restY) {
        state.pos[1] = restY;
        state.vel[1] = 0;
        state.grounded = true;
        state.jumped = false;
        state.jumpHolding = false;
        state.jumpHoldTime = 0;
        state.hasFlip = true;
        state.flipTimer = Infinity;
        const dashing = state.flipActiveTime > 0;
        state.flipActiveTime = 0;
        state.flipPitchLock = 0;
        state.flipDir = [0, 0];
        const flatQ = qFromPYR(0, pyrFromQ(q).yaw, 0);
        // Record the pose and spin the deck was hit with before the wheels take over.
        recordLanding(state, q, flatQ, -vy, dashing);
        state.rot[0] = flatQ[0]; state.rot[1] = flatQ[1]; state.rot[2] = flatQ[2]; state.rot[3] = flatQ[3];
        state.rot[4] = 0; state.rot[5] = 0; state.rot[6] = 0;
        state.lastAction = 'land';
      }
    }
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
   * The flip's torque: angular acceleration about the car's axles (pitch, nose down for a front
   * flip) and about its nose (roll, right side down for a right flip). With `integrate`, and no
   * air damping, the spin is capped at the car's 5.5 rad/s and the pose integrated as
   * `stepRotation` does; without it only the spin is added, for `stepRotation` to finish the tick.
   */
  private applyFlipTorque(state: FlightState, pitchAccel: number, rollAccel: number, dt: number, integrate: boolean): void {
    const q = stateQuat(state.rot);
    const bodyX = qRotate(q, [1, 0, 0]); // pitch axis: positive tips the nose down (see physics.ts)
    const bodyZ = qRotate(q, [0, 0, 1]); // roll axis: positive rolls right
    let ax = state.rot[4] + (bodyX[0] * pitchAccel + bodyZ[0] * rollAccel) * dt;
    let ay = state.rot[5] + (bodyX[1] * pitchAccel + bodyZ[1] * rollAccel) * dt;
    let az = state.rot[6] + (bodyX[2] * pitchAccel + bodyZ[2] * rollAccel) * dt;
    if (!integrate) {
      state.rot[4] = ax; state.rot[5] = ay; state.rot[6] = az;
      return;
    }
    const sp2 = ax * ax + ay * ay + az * az;
    if (sp2 > MAX_ANG_SPEED * MAX_ANG_SPEED) {
      const k = MAX_ANG_SPEED / Math.sqrt(sp2);
      ax *= k; ay *= k; az *= k;
    }
    state.rot[4] = ax; state.rot[5] = ay; state.rot[6] = az;
    const sp = Math.sqrt(ax * ax + ay * ay + az * az);
    if (sp > 1e-9) {
      const half = sp * dt * 0.5;
      const k = Math.sin(half) / sp;
      const dx = ax * k, dy = ay * k, dz = az * k, dw = Math.cos(half);
      const [x, y, z, w] = q;
      const nx = dw * x + dx * w + dy * z - dz * y;
      const ny = dw * y - dx * z + dy * w + dz * x;
      const nz = dw * z + dx * y - dy * x + dz * w;
      const nw = dw * w - dx * x - dy * y - dz * z;
      const n = 1 / Math.hypot(nx, ny, nz, nw);
      state.rot[0] = nx * n; state.rot[1] = ny * n; state.rot[2] = nz * n; state.rot[3] = nw * n;
    }
  }
}
