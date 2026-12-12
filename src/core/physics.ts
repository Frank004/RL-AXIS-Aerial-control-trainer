/**
 * Free-flight air-control rotation model.
 *
 * Ported from RocketSim (MIT License, Copyright (c) 2022 ZealanL)
 *   https://github.com/ZealanL/RocketSim
 *   commit c2baacb8f4b441dd8505e63c2aeb5a1679b60b02
 *   src/Sim/Car/Car.cpp  Car::_UpdateAirTorque  (air-control branch only)
 *   src/RLConst.h        CAR_AIR_CONTROL_TORQUE, CAR_AIR_CONTROL_DAMPING,
 *                        CAR_TORQUE_SCALE, CAR_MAX_ANG_SPEED
 * See THIRD_PARTY_NOTICES.md for the full license text.
 *
 * In RocketSim the torque is multiplied by the world inertia tensor before being
 * applied, so inertia cancels and (torque - damping) * CAR_TORQUE_SCALE is directly
 * the angular acceleration in rad/s^2. Only that rotational part is ported: there is
 * no translation, flip, jump or ground contact here.
 *
 * Boost. In RocketSim (and Rocket League) boost is a forward force only: _UpdateBoost
 * applies a central force along the nose and _UpdateAirTorque never reads it, so it does
 * not change how fast the car turns. This trainer has no translation, so the optional
 * boost here is an EXPERIMENT of our own, not a port: while boosting, the air-control
 * torque and the angular speed cap are both scaled by BOOST_ROTATION_GAIN. With boost at
 * 0 (the default) the step is bit-identical to the RocketSim port.
 *
 * Axis mapping. RocketSim uses forward=+X, right=+Y, up=+Z (a mirrored labelling of a
 * right-handed solver) with torque directions -right (pitch), +up (yaw), -forward (roll).
 * Mirroring flips the sense of every rotation, so in this right-handed frame
 * (nose=body +Z, roof=body +Y, true right=body -X) the same physical motion is:
 *   pitch about +right = body -X,  yaw about -up = body -Y,  roll about +forward = body +Z.
 */

export const SIM_VERSION = 'airsim-1.0.0+rocketsim.c2baacb';
export const TICK_RATE = 120;
export const DT = 1 / TICK_RATE;

const TORQUE_SCALE = ((2 * Math.PI) / (1 << 16)) * 1000; // CAR_TORQUE_SCALE
export const AIR_TORQUE = { pitch: 130, yaw: 95, roll: 400 }; // CAR_AIR_CONTROL_TORQUE
export const AIR_DAMPING = { pitch: 30, yaw: 20, roll: 50 }; // CAR_AIR_CONTROL_DAMPING
export const MAX_ANG_SPEED = 5.5; // CAR_MAX_ANG_SPEED, rad/s, on the whole vector
/**
 * Experimental, NOT from RocketSim: how much faster the car turns at full boost. Torque and the
 * angular speed cap are multiplied by 1 + (gain - 1) * boost; damping is left alone, so a boosted
 * spin still coasts the same way once the input is released.
 */
export const BOOST_ROTATION_GAIN = 1.25;

const TP = AIR_TORQUE.pitch * TORQUE_SCALE, TY = AIR_TORQUE.yaw * TORQUE_SCALE, TR = AIR_TORQUE.roll * TORQUE_SCALE;
const DP = AIR_DAMPING.pitch * TORQUE_SCALE, DY = AIR_DAMPING.yaw * TORQUE_SCALE, DR = AIR_DAMPING.roll * TORQUE_SCALE;

/** Angular acceleration (rad/s^2) at full input, per axis. */
export const AIR_ACCEL = { pitch: TP, yaw: TY, roll: TR };
/** Damping rate (1/s) per axis with no input on it: the spin decays as e^(-rate*t) and coasts about w/rate. */
export const AIR_DAMP = { pitch: DP, yaw: DY, roll: DR };

/** State layout: [qx, qy, qz, qw, wx, wy, wz]; q is body->world, w is world angular velocity (rad/s). */
export type RotState = Float64Array;
export const STATE_SIZE = 7;

export function makeState(q: ArrayLike<number> = [0, 0, 0, 1], w: ArrayLike<number> = [0, 0, 0]): RotState {
  const s = new Float64Array(STATE_SIZE);
  s[0] = q[0]; s[1] = q[1]; s[2] = q[2]; s[3] = q[3];
  s[4] = w[0]; s[5] = w[1]; s[6] = w[2];
  return s;
}

/** Processed controls, each in [-1, 1]. pitch>0 nose up, yaw>0 nose right, roll>0 roll right. */
export interface Controls { pitch: number; yaw: number; roll: number }

const clamp1 = (v: number) => (v > 1 ? 1 : v < -1 ? -1 : v);

/**
 * Advance one fixed tick in place. This single function drives the player car,
 * the guide search, the demo and the replay correction.
 * `boost` in [0, 1] is how much of the experimental boost gain applies this tick (0: pure RocketSim).
 */
export function stepRotation(s: RotState, pitchIn: number, yawIn: number, rollIn: number, dt: number = DT, boost = 0): void {
  const pitch = clamp1(pitchIn), yaw = clamp1(yawIn), roll = clamp1(rollIn);
  const g = boost > 0 ? 1 + (BOOST_ROTATION_GAIN - 1) * (boost > 1 ? 1 : boost) : 1;
  const maxSpeed = MAX_ANG_SPEED * g;
  const x = s[0], y = s[1], z = s[2], w = s[3];
  // rotation matrix columns = body axes in world
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  const m00 = 1 - 2 * (yy + zz), m10 = 2 * (xy + wz), m20 = 2 * (xz - wy); // body X
  const m01 = 2 * (xy - wz), m11 = 1 - 2 * (xx + zz), m21 = 2 * (yz + wx); // body Y (roof)
  const m02 = 2 * (xz + wy), m12 = 2 * (yz - wx), m22 = 1 - 2 * (xx + yy); // body Z (nose)

  let ax = s[4], ay = s[5], az = s[6];
  // angular velocity in body frame
  const lx = m00 * ax + m10 * ay + m20 * az;
  const ly = m01 * ax + m11 * ay + m21 * az;
  const lz = m02 * ax + m12 * ay + m22 * az;

  // (torque - damping) per body axis. Pitch/yaw damping fades with that axis' input; roll damping is always on.
  const bx = -pitch * TP * g - lx * DP * (1 - Math.abs(pitch));
  const by = -yaw * TY * g - ly * DY * (1 - Math.abs(yaw));
  const bz = roll * TR * g - lz * DR;

  ax += (m00 * bx + m01 * by + m02 * bz) * dt;
  ay += (m10 * bx + m11 * by + m12 * bz) * dt;
  az += (m20 * bx + m21 * by + m22 * bz) * dt;

  // limit on the magnitude of the full angular velocity vector
  const sp2 = ax * ax + ay * ay + az * az;
  if (sp2 > maxSpeed * maxSpeed) {
    const k = maxSpeed / Math.sqrt(sp2);
    ax *= k; ay *= k; az *= k;
  }
  s[4] = ax; s[5] = ay; s[6] = az;

  // integrate orientation with the updated velocity (semi-implicit Euler, exponential map)
  const sp = Math.sqrt(ax * ax + ay * ay + az * az);
  if (sp > 1e-9) {
    const half = sp * dt * 0.5;
    const k = Math.sin(half) / sp;
    const dx = ax * k, dy = ay * k, dz = az * k, dw = Math.cos(half);
    let nx = dw * x + dx * w + dy * z - dz * y;
    let ny = dw * y - dx * z + dy * w + dz * x;
    let nz = dw * z + dx * y - dy * x + dz * w;
    let nw = dw * w - dx * x - dy * y - dz * z;
    const n = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
    s[0] = nx * n; s[1] = ny * n; s[2] = nz * n; s[3] = nw * n;
  }
}

export function stateQuat(s: RotState): [number, number, number, number] { return [s[0], s[1], s[2], s[3]]; }
export function angSpeed(s: RotState): number { return Math.hypot(s[4], s[5], s[6]); }

/** Angle (radians) between the state's orientation and target quaternion components. */
export function errRad(s: RotState, tx: number, ty: number, tz: number, tw: number): number {
  let d = Math.abs(s[0] * tx + s[1] * ty + s[2] * tz + s[3] * tw);
  if (d > 1) d = 1;
  return 2 * Math.acos(d);
}
