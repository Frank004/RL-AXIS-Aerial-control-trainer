import { makeBoost, stepBoost, type BoostState } from '../boost.ts';
import { DEG, RAD, pyrFromQ, qConj, qFromPYR, qMul, qNormalize, qRotate, type Quat, type Vec3 } from '../math.ts';
import { DT, makeState, stateQuat, stepRotation, type Controls, type RotState } from '../physics.ts';
import { FLIGHT } from './constants.ts';
import type { RingPlatform } from './course.ts';

/** Instantaneous jump/flip action triggered on a physics tick (for HUD/FX/tests). */
export type JumpAction = 'jump' | 'double_jump' | 'flip' | 'land' | null;

/** Full 6-DoF car state including grounded platform contact, jump, double-jump, and flip timers. */
export interface FlightState {
  pos: Vec3;
  vel: Vec3;
  rot: RotState;
  /** True while wheels are resting on a platform deck. */
  grounded: boolean;
  /** True if the current airborne phase began with a 1st jump (false if drove off ledge = unlimited flip). */
  jumped: boolean;
  /** True while still holding 1st jump within `jumpHoldMaxSec`. */
  jumpHolding: boolean;
  jumpHoldTime: number;
  /** True while a 2nd jump or directional flip is still available in mid-air. */
  hasFlip: boolean;
  /** Seconds left to use 2nd jump/flip (`Infinity` after driving off a ledge without jumping). */
  flipTimer: number;
  /** Remaining duration of an active flip animation (> 0 while flipping). */
  flipActiveTime: number;
  /** Body-frame flip direction `(pitchSign, rollSign)` during an active flip. */
  flipDir: [number, number];
  /** Previous tick's jump button state for clean rising-edge detection. */
  prevJumpDown: boolean;
  /** Shared RocketSim boost timer (`BOOST_MIN_TIME = 0.1 s` minimum burn from `core/boost.ts`). */
  boostState: BoostState;
  /** True on ticks where boost is actively firing (held or inside the 0.1 s minimum burn). */
  boosting: boolean;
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
  /** Stick X in [-1, 1] (right = +1), used for ground steering and flip direction. */
  steer: number;
  /** Stick Y in [-1, 1] (up/forward = +1), used for front/back flip direction. */
  stickY: number;
  /** Gas / throttle pressure in [0, 1]. */
  gas: number;
  /** Brake / reverse pressure in [0, 1]. */
  brake: number;
  /** Jump button held state (rising edge triggers 1st jump, 2nd jump, or flip). */
  jump: boolean;
  /** Boost pressure in [0, 1]. */
  boost: number;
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
  step(state: FlightState, input: FlightInput, platforms?: readonly RingPlatform[], dt?: number): void;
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
    jumped: false,
    jumpHolding: false,
    jumpHoldTime: 0,
    hasFlip: true,
    flipTimer: Infinity,
    flipActiveTime: 0,
    flipDir: [0, 0],
    prevJumpDown: false,
    boostState: makeBoost(),
    boosting: false,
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
    jumped: s.jumped,
    jumpHolding: s.jumpHolding,
    jumpHoldTime: s.jumpHoldTime,
    hasFlip: s.hasFlip,
    flipTimer: s.flipTimer,
    flipActiveTime: s.flipActiveTime,
    flipDir: [s.flipDir[0], s.flipDir[1]],
    prevJumpDown: s.prevJumpDown,
    boostState: { boosting: s.boostState.boosting, boostingTime: s.boostState.boostingTime },
    boosting: s.boosting,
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
const clamp1 = (v: number) => (v > 1 ? 1 : v < -1 ? -1 : v);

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
 * Rocket League ground + jump/double-jump/flip + aerial flight model.
 *
 * - **Grounded on platform**: Gas/Brake throttle, steering, lateral grip, ground boost.
 * - **1st Jump**: Immediate upward impulse + hold-jump boost up to 0.20 s.
 * - **2nd Jump (Double Jump)**: Pressing jump again within 1.25 s with stick below dodge deadzone.
 * - **Flip / Dodge**: Pressing jump again within 1.25 s (or anytime after driving off a ledge!)
 *   with stick >= dodge deadzone applies directional impulse, damps vertical fall, and executes a 360° flip.
 * - **Air control**: Delegates rotation directly to `stepRotation` (RocketSim 120 Hz air torque/damping).
 */
export class RocketFlightModel implements FlightModel {
  readonly id = 'rocket-flight';

  step(state: FlightState, input: FlightInput, platforms: readonly RingPlatform[] = [], dt: number = DT): void {
    state.lastAction = null;
    // Reuse main's RocketSim boost firing rule (`BOOST_MIN_TIME = 0.1 s` minimum burn, infinite boost).
    const boostHeld = clamp01(input.boost) > 0.05;
    state.boosting = stepBoost(state.boostState, boostHeld, dt);
    const boost = state.boosting ? 1 : 0;
    const gas = clamp01(input.gas);
    const brake = clamp01(input.brake);
    const steer = clamp1(input.steer);
    const stickY = clamp1(input.stickY);
    const jumpPressed = input.jump && !state.prevJumpDown;
    state.prevJumpDown = input.jump;
    const dodgeDz = input.dodgeDeadzone ?? FLIGHT.defaultDodgeDeadzone;

    const prevY = state.pos[1];

    // 1. Handle 1st Jump from grounded state
    if (state.grounded && jumpPressed) {
      state.grounded = false;
      state.jumped = true;
      state.jumpHolding = true;
      state.jumpHoldTime = 0;
      state.hasFlip = true;
      state.flipTimer = FLIGHT.doubleJumpWindowSec;
      state.vel[1] = FLIGHT.jumpImmediateForce;
      state.lastAction = 'jump';
    }

    if (state.grounded) {
      this.stepGround(state, gas, brake, steer, boost, platforms, dt);
    } else {
      this.stepAir(state, input, boost, gas - brake, steer, stickY, jumpPressed, dodgeDz, platforms, prevY, dt);
    }
  }

  private stepGround(
    state: FlightState,
    gas: number,
    brake: number,
    steer: number,
    boost: number,
    platforms: readonly RingPlatform[],
    dt: number,
  ): void {
    const q = stateQuat(state.rot);
    const pyr = pyrFromQ(q);
    let yawDeg = pyr.yaw;

    // Forward horizontal unit vector in Three.js (`qFromPYR` yaw > 0 turns nose toward -X)
    const hr = yawDeg * RAD;
    let fx = -Math.sin(hr);
    let fz = Math.cos(hr);
    let rx = -Math.cos(hr); // car right = body -X
    let rz = -Math.sin(hr);

    let vFwd = state.vel[0] * fx + state.vel[2] * fz;
    let vRight = state.vel[0] * rx + state.vel[2] * rz;

    // Speed-sensitive steering (reverses steering direction when driving backward, just like RL)
    const speedFrac = Math.min(1, Math.abs(vFwd) / (FLIGHT.maxThrottleSpeed * 0.45));
    if (Math.abs(steer) > 1e-3 && speedFrac > 0.02) {
      const dirSign = vFwd >= -0.2 ? 1 : -1;
      const highSpeedDamp = 1 - 0.35 * Math.min(1, Math.abs(vFwd) / FLIGHT.maxSpeed);
      yawDeg += steer * dirSign * FLIGHT.steerRate * (0.35 + 0.65 * speedFrac) * highSpeedDamp * DEG * dt;
      const nhr = yawDeg * RAD;
      fx = -Math.sin(nhr);
      fz = Math.cos(nhr);
      rx = -Math.cos(nhr);
      rz = -Math.sin(nhr);
    }

    // Throttle, braking, reverse, coasting, and ground boost
    const netDrive = gas - brake;
    if (boost > 0) {
      vFwd += FLIGHT.boostAccelGround * boost * dt;
    }
    if (netDrive > 0.01) {
      if (vFwd < 0) {
        vFwd = Math.min(0, vFwd + FLIGHT.brakeAccel * netDrive * dt);
      } else if (vFwd < FLIGHT.maxThrottleSpeed) {
        vFwd = Math.min(FLIGHT.maxThrottleSpeed, vFwd + FLIGHT.throttleAccel * netDrive * dt);
      }
    } else if (netDrive < -0.01) {
      const mag = -netDrive;
      if (vFwd > 0) {
        vFwd = Math.max(0, vFwd - FLIGHT.brakeAccel * mag * dt);
      } else {
        vFwd = Math.max(-FLIGHT.maxReverseSpeed, vFwd - FLIGHT.throttleAccel * 0.85 * mag * dt);
      }
    } else if (boost <= 0) {
      // Passive coasting deceleration
      const dec = FLIGHT.coastDecel * dt;
      if (Math.abs(vFwd) <= dec) vFwd = 0;
      else vFwd -= Math.sign(vFwd) * dec;
    }

    vFwd = Math.max(-FLIGHT.maxReverseSpeed, Math.min(FLIGHT.maxSpeed, vFwd));
    vRight *= Math.max(0, 1 - FLIGHT.lateralGrip * dt);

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
    steer: number,
    stickY: number,
    jumpPressed: boolean,
    dodgeDz: number,
    platforms: readonly RingPlatform[],
    prevY: number,
    dt: number,
  ): void {
    // 1. Continue 1st-jump hold acceleration up to 0.20 s
    if (state.jumpHolding) {
      if (input.jump && state.jumpHoldTime < FLIGHT.jumpHoldMaxSec) {
        state.vel[1] += FLIGHT.jumpHoldAccel * dt;
        state.jumpHoldTime += dt;
      } else {
        state.jumpHolding = false;
      }
    } else if (state.jumped && state.hasFlip && Number.isFinite(state.flipTimer)) {
      state.flipTimer = Math.max(0, state.flipTimer - dt);
      if (state.flipTimer <= 0) state.hasFlip = false;
    }

    // 2. Handle 2nd Jump (Double Jump) or Directional Flip / Dodge
    if (jumpPressed && state.hasFlip && !state.jumpHolding && state.flipTimer > 0) {
      state.hasFlip = false;
      const stickMag = Math.hypot(steer, stickY);
      if (stickMag < dodgeDz) {
        // Double Jump!
        state.vel[1] += FLIGHT.jumpImmediateForce;
        state.lastAction = 'double_jump';
      } else {
        // Directional Flip / Dodge!
        const nf = stickY / stickMag; // +1 = front flip, -1 = back flip
        const ns = steer / stickMag;  // +1 = right side flip, -1 = left side flip
        const q = stateQuat(state.rot);
        const nose = qRotate(q, [0, 0, 1]);
        const hLen = Math.hypot(nose[0], nose[2]);
        const hx = hLen > 1e-4 ? nose[0] / hLen : 0;
        const hz = hLen > 1e-4 ? nose[2] / hLen : 1;
        // Right vector in horizontal plane (cross(up, forward) -> [-hz, 0, hx] wait: body -X when nose=+Z is (-1,0,0) = (-hz, 0, hx))
        const rx = -hz;
        const rz = hx;

        // Horizontal dodge impulse along (forward * nf + right * ns)
        const dirX = hx * nf + rx * ns;
        const dirZ = hz * nf + rz * ns;
        state.vel[0] += dirX * FLIGHT.dodgeImpulse;
        state.vel[2] += dirZ * FLIGHT.dodgeImpulse;
        // Rocket League vertical velocity kill on flip (stabilizes drop during dodge)
        state.vel[1] = state.vel[1] < 0 ? state.vel[1] * 0.15 : state.vel[1] * 0.65;

        state.flipActiveTime = FLIGHT.flipDurationSec;
        state.flipDir = [nf, ns];
        state.lastAction = 'flip';
      }
    }

    // 3. Rotation: active flip torque OR normal RocketSim air control
    if (state.flipActiveTime > 0) {
      const elapsed = FLIGHT.flipDurationSec - state.flipActiveTime;
      state.flipActiveTime = Math.max(0, state.flipActiveTime - dt);
      const [nf, ns] = state.flipDir;
      if (elapsed < FLIGHT.flipTorqueSec) {
        // Apply body-frame flip angular velocity (supports flip-cancel if player pulls opposite pitch!)
        const cancelPitch = Math.sign(input.pitch) === Math.sign(nf) && Math.abs(input.pitch) > 0.5 ? 0.25 : 1;
        const q = stateQuat(state.rot);
        const bodyRight = qRotate(q, [-1, 0, 0]); // pitch axis
        const bodyFwd = qRotate(q, [0, 0, 1]);    // roll axis
        // Front flip (nf > 0) pitches nose down (-pitch); right flip (ns > 0) rolls right (+roll)
        const pRate = -nf * 9.8 * cancelPitch;
        const rRate = ns * 11.2;
        const targetWx = bodyRight[0] * pRate + bodyFwd[0] * rRate;
        const targetWy = bodyRight[1] * pRate + bodyFwd[1] * rRate;
        const targetWz = bodyRight[2] * pRate + bodyFwd[2] * rRate;
        const blend = Math.min(1, 22 * dt);
        state.rot[4] += (targetWx - state.rot[4]) * blend;
        state.rot[5] += (targetWy - state.rot[5]) * blend;
        state.rot[6] += (targetWz - state.rot[6]) * blend;
        // Cap flip angular speed and integrate orientation using exponential map
        let ax = state.rot[4], ay = state.rot[5], az = state.rot[6];
        const sp = Math.hypot(ax, ay, az);
        if (sp > FLIGHT.flipMaxAngSpeed) {
          const k = FLIGHT.flipMaxAngSpeed / sp;
          ax *= k; ay *= k; az *= k;
          state.rot[4] = ax; state.rot[5] = ay; state.rot[6] = az;
        }
        if (sp > 1e-9) {
          const useSp = Math.min(sp, FLIGHT.flipMaxAngSpeed);
          const half = useSp * dt * 0.5;
          const k = Math.sin(half) / useSp;
          const dx = ax * k, dy = ay * k, dz = az * k, dw = Math.cos(half);
          const [x, y, z, w] = q;
          const nx = dw * x + dx * w + dy * z - dz * y;
          const ny = dw * y - dx * z + dy * w + dz * x;
          const nz = dw * z + dx * y - dy * x + dz * w;
          const nw = dw * w - dx * x - dy * y - dz * z;
          const n = 1 / Math.hypot(nx, ny, nz, nw);
          state.rot[0] = nx * n; state.rot[1] = ny * n; state.rot[2] = nz * n; state.rot[3] = nw * n;
        }
      } else {
        // Tail end of flip smoothly returns control to normal RocketSim damping
        stepRotation(state.rot, input.pitch, input.yaw, input.roll, dt);
      }
    } else {
      stepRotation(state.rot, input.pitch, input.yaw, input.roll, dt);
    }

    // 4. Aerial translation: world gravity, plus nose-axis boost and throttle.
    const q = stateQuat(state.rot);
    const nose = qRotate(q, [0, 0, 1]);
    let [vx, vy, vz] = state.vel;

    vy -= FLIGHT.gravity * dt;
    const noseAccel = boost * FLIGHT.boostAccelAir + throttle * FLIGHT.throttleAirAccel;
    if (noseAccel !== 0) {
      const dv = noseAccel * dt;
      vx += nose[0] * dv;
      vy += nose[1] * dv;
      vz += nose[2] * dv;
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
        state.flipActiveTime = 0;
        const flatQ = qFromPYR(0, pyrFromQ(q).yaw, 0);
        // Record the pose and spin the deck was hit with before the wheels take over.
        state.landSeq++;
        state.landTilt = qNormalize(qMul(q, qConj(flatQ)));
        state.landAngVel = [state.rot[4], state.rot[5], state.rot[6]];
        state.landImpactSpeed = -vy;
        state.rot[0] = flatQ[0]; state.rot[1] = flatQ[1]; state.rot[2] = flatQ[2]; state.rot[3] = flatQ[3];
        state.rot[4] = 0; state.rot[5] = 0; state.rot[6] = 0;
        state.lastAction = 'land';
      }
    }
  }
}
