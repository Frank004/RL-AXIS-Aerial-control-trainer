import { MAX_ANG_SPEED } from '../physics.ts';
import { HITBOX } from '../touch.ts';
import { FLIGHT, RL_SCALE, curveAt } from './constants.ts';

/**
 * One tick of driving, in the plane of whatever the car is on: RocketSim's `Car::_UpdateWheels` for
 * the throttle, brake, steering and grip, and `btVehicleRL::calcFrictionImpulses` for what the four
 * tyres do with them (commit c2baacb8). Each tyre works against its own sideways speed and pushes
 * where it is, so the car is turned by its wheels: it takes a moment to start turning, swings its
 * tail in a powerslide and keeps swinging when the wheels are straightened.
 */

/** The Octane's wheels from the pivot, ahead and to the right (`CarConfig.cpp`); the first two steer. */
const WHEELS = ([[51.25, 25.9], [51.25, -25.9], [-33.75, 29.5], [-33.75, -29.5]] as const).map(([x, y]) => [x * RL_SCALE, y * RL_SCALE] as const);

/** The pivot's height over the tyres' contact with the ground, at rest: 17 UU. */
const ARM_UP = 17 * RL_SCALE;

/** The hitbox's radii of gyration squared: turning, rolling and pitching. */
const [TURN2, ROLL2, PITCH2] = (() => {
  const [w, h, l] = [0, 1, 2].map((i) => HITBOX.max[i] - HITBOX.min[i]);
  return [(l * l + w * w) / 12, (w * w + h * h) / 12, (l * l + h * h) / 12];
})();

/** Share of a tyre's sideways slip taken out per second: `resolveSingleBilateral`'s 0.2 by the friction scale, mass / 3 (180 / 3). */
const SIDE_RATE = 0.2 * 60;
/** The same for a braking tyre's roll, up to the brake: `ROLLING_FRICTION_SCALE_MAGIC` / 3. */
const ROLL_RATE = 113.73963 / 3;

/** The car's motion in the plane it drives on. */
export interface PlaneMotion {
  /** Speed along the nose, u/s. */
  fwd: number;
  /** Speed to the car's right, u/s. */
  right: number;
  /** Turn rate, rad/s, nose to the right. */
  yaw: number;
}

export interface DriveInput {
  /** -1 (full brake or reverse) to 1; boost is full throttle. */
  throttle: number;
  boosting: boolean;
  /** Steering stick, right positive. */
  steer: number;
  /** The handbrake button, and how far on the brake is. */
  handbrakeHeld: boolean;
  handbrake: number;
  /** What is left of the grip: less than 1 on a leaning face without throttle. */
  grip: number;
}

/**
 * How far the front wheels turn at full lock (radians): RocketSim's steer angle for the forward
 * speed `absFwd` (u/s), opened toward the powerslide angle as the handbrake `hb` in [0, 1] comes on.
 */
export function wheelSteerAngle(absFwd: number, hb: number): number {
  const angle = curveAt(FLIGHT.steerCurve, absFwd);
  return hb > 0 ? angle + (curveAt(FLIGHT.powerslideSteerCurve, absFwd) - angle) * hb : angle;
}

/** Drives `m` for one tick. */
export function driveTick(m: PlaneMotion, input: DriveInput, dt: number): void {
  const absFwd = Math.abs(m.fwd);
  const { throttle, handbrake: hb, grip } = input;

  // Throttle, brake and reverse. With the handbrake button down the throttle goes straight to the
  // wheels and nothing brakes.
  let engine = throttle;
  let brake = 0;
  if (!input.handbrakeHeld) {
    if (Math.abs(throttle) >= FLIGHT.throttleDeadzone) {
      if (absFwd > FLIGHT.stoppingSpeed && Math.sign(throttle) !== Math.sign(m.fwd)) {
        // Driving against the motion is a full brake, with no drive until the car has stopped.
        brake = 1;
        engine = 0;
      }
    } else {
      // Coasting: a light brake, a full one when nearly stopped.
      engine = 0;
      brake = absFwd < FLIGHT.stoppingSpeed ? 1 : FLIGHT.coastingBrake;
    }
  }
  const drive = (engine * FLIGHT.throttleAccel * curveAt(FLIGHT.driveTorqueCurve, absFwd)) / WHEELS.length;
  const maxBrake = (brake * FLIGHT.brakeAccel) / WHEELS.length;
  const rawSteer = wheelSteerAngle(absFwd, hb) * input.steer;
  // While sliding backwards with handbrake engaged, ease out the front-wheel reverse steer kick so
  // holding powerslide + steer whips smoothly through a 180° recovery instead of fighting the spin.
  const steerAngle = m.fwd < 0 && hb > 0 ? rawSteer * (1 - hb) : rawSteer;

  let dFwd = 0, dRight = 0, dYaw = 0;
  for (let i = 0; i < WHEELS.length; i++) {
    const [x, y] = WHEELS[i];
    const c = i < 2 ? Math.cos(steerAngle) : 1, s = i < 2 ? Math.sin(steerAngle) : 0;
    // The tyre's own speed over the ground, along its roll and across it.
    const vx = m.fwd - m.yaw * y, vy = m.right + m.yaw * x;
    const roll = c * vx + s * vy, side = c * vy - s * vx;

    const slip = Math.abs(side) > FLIGHT.slipMinSpeed ? Math.abs(side) / (Math.abs(side) + Math.abs(roll)) : 0;
    let lat = 1 - (1 - FLIGHT.latFrictionAtSlip) * slip;
    let long = 1;
    if (hb > 0) {
      lat *= (FLIGHT.handbrakeLatFriction - 1) * hb + 1;
      long = (FLIGHT.handbrakeLongFriction[0] + (FLIGHT.handbrakeLongFriction[1] - FLIGHT.handbrakeLongFriction[0]) * slip - 1) * hb + 1;
    }

    const turnArm = c * x + s * y;
    const inertia = 1 + (turnArm * turnArm) / TURN2 + ARM_UP * ARM_UP * ((c * c) / ROLL2 + (s * s) / PITCH2);
    const push = (-SIDE_RATE * side * lat * grip * dt) / inertia;
    // Cap per-wheel rolling friction rate so all four wheels together never overshoot zero in one tick.
    const rollRate = Math.min(ROLL_RATE, 1 / (WHEELS.length * dt));
    const along = (maxBrake > 0 ? Math.max(-maxBrake, Math.min(maxBrake, -roll * rollRate)) : drive) * long * grip * dt;

    const pf = c * along - s * push, pr = s * along + c * push;
    dFwd += pf;
    dRight += pr;
    dYaw += (x * pr - y * pf) / TURN2;
  }
  // Steer-driven powerslide yaw torque while moving at speed: carries cleanly through 360° drifts
  // and lets a 180° backwards landing whip straight back into the direction of travel.
  const groundSpeed = Math.hypot(m.fwd, m.right);
  if (hb > 0 && Math.abs(input.steer) > 0.01 && groundSpeed > FLIGHT.stoppingSpeed) {
    const speedFactor = Math.min(1, groundSpeed / FLIGHT.powerslideYawFullSpeed);
    dYaw += input.steer * FLIGHT.powerslideYawAccel * hb * speedFactor * dt;
  }
  m.fwd += dFwd + (input.boosting ? FLIGHT.boostAccelGround * dt : 0);
  m.right += dRight;
  m.yaw = Math.max(-MAX_ANG_SPEED, Math.min(MAX_ANG_SPEED, m.yaw + dYaw));

  // At rest: what is left is under a hundredth of a unit a second.
  if (maxBrake > 0 && Math.abs(m.fwd) < 0.01 && Math.abs(m.right) < 0.01 && Math.abs(m.yaw) < 0.01) m.fwd = m.right = m.yaw = 0;
  const sp = Math.hypot(m.fwd, m.right);
  if (sp > FLIGHT.maxSpeed) {
    m.fwd *= FLIGHT.maxSpeed / sp;
    m.right *= FLIGHT.maxSpeed / sp;
  }
}
