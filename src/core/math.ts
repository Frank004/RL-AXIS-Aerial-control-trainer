// Minimal quaternion / vector helpers. Quaternions are [x, y, z, w], body -> world.
export type Quat = [number, number, number, number];
export type Vec3 = [number, number, number];

export const RAD = Math.PI / 180;
export const DEG = 180 / Math.PI;

export const qIdentity = (): Quat => [0, 0, 0, 1];

export function qMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a, [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export const qConj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

export function qNormalize(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

export function qAxisAngle(axis: Vec3, angle: number): Quat {
  const l = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const s = Math.sin(angle / 2) / l;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

export function qRotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx),
  ];
}

/** Shortest rotation that carries unit vector `a` onto unit vector `b` (world frame). */
export function qBetween(a: Vec3, b: Vec3): Quat {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (d < -0.999999) {
    // Opposite: half a turn about any axis square to `a`.
    const p: Vec3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    return qAxisAngle([a[1] * p[2] - a[2] * p[1], a[2] * p[0] - a[0] * p[2], a[0] * p[1] - a[1] * p[0]], Math.PI);
  }
  return qNormalize([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], 1 + d]);
}

export const qDot = (a: Quat, b: Quat) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

/** Minimum angle between two full orientations, degrees. q and -q are the same orientation. */
export function angleBetweenDeg(a: Quat, b: Quat): number {
  const d = Math.min(1, Math.max(0, Math.abs(qDot(a, b))));
  return 2 * Math.acos(d) * DEG;
}

export function qSlerp(a: Quat, b: Quat, t: number): Quat {
  let d = qDot(a, b);
  let bb = b;
  if (d < 0) { d = -d; bb = [-b[0], -b[1], -b[2], -b[3]]; }
  if (d > 0.9995) {
    return qNormalize([
      a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t,
      a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t,
    ]);
  }
  const th = Math.acos(d), s = Math.sin(th);
  const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
}

/**
 * Car-frame convention (Three.js right-handed world): nose = body +Z, roof = body +Y.
 * The car's true right-hand side is therefore body -X.
 *   pitch > 0  nose up     -> rotation about body -X
 *   yaw   > 0  nose right  -> rotation about body -Y
 *   roll  > 0  roll right  -> rotation about body +Z
 */
export function qFromPYR(pitchDeg: number, yawDeg: number, rollDeg: number): Quat {
  const qy = qAxisAngle([0, -1, 0], yawDeg * RAD);
  const qp = qAxisAngle([-1, 0, 0], pitchDeg * RAD);
  const qr = qAxisAngle([0, 0, 1], rollDeg * RAD);
  return qNormalize(qMul(qMul(qy, qp), qr));
}

/** Inverse of qFromPYR (yaw, then pitch, then roll, intrinsic). Degrees. */
export function pyrFromQ(q: Quat): { pitch: number; yaw: number; roll: number } {
  const f = qRotate(q, [0, 0, 1]);
  const u = qRotate(q, [0, 1, 0]);
  const pitch = Math.asin(Math.max(-1, Math.min(1, f[1]))) * DEG;
  const yaw = Math.atan2(-f[0], f[2]) * DEG;
  // roll: compare actual up with the zero-roll up for this heading/pitch
  const q0 = qFromPYR(pitch, yaw, 0);
  const ul = qRotate(qConj(q0), u);
  const roll = Math.atan2(-ul[0], ul[1]) * DEG;
  return { pitch, yaw, roll };
}
