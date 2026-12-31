import type { Vec3 } from '../math.ts';
import { cross3, dot3 } from './surfaces.ts';

/**
 * Course pieces that end the attempt on contact: the beams across a gate, a hammer swinging over a
 * platform, a rotor turning in a tube.
 *
 * A hazard is a box or a drum, still or moving. A moving one turns about a pivot, at a steady rate
 * (`spin`) or back and forth like a pendulum (`swing`). Where it is depends only on the time since
 * the car was placed on the level, so every attempt meets the same pattern and a run can be learnt.
 */
export interface HazardMotion {
  kind: 'spin' | 'swing';
  pivot: Vec3;
  /** Unit axis through the pivot. */
  axis: Vec3;
  /** `spin`: turn rate, rad/s. `swing`: the widest angle either way, rad. */
  amount: number;
  /** `swing` only: seconds for a full swing there and back. */
  periodSec?: number;
  /** Angle (`spin`) or point in the swing (`swing`) at time 0, rad. */
  phase: number;
}

export interface Hazard {
  role: 'beam' | 'hammer' | 'arm' | 'rotor';
  shape: 'box' | 'drum';
  /** Resting place and frame (unit vectors). A drum is a cylinder, round in the `u`-`v` plane, its axis along `n`. */
  center: Vec3;
  u: Vec3;
  v: Vec3;
  n: Vec3;
  /** Box: half sizes along `u`, `v`, `n`. Drum: radius, radius, half length. */
  half: Vec3;
  motion?: HazardMotion;
}

export interface HazardPose {
  center: Vec3;
  u: Vec3;
  v: Vec3;
  n: Vec3;
}

/** The angle a moving hazard has turned by at `t` seconds. */
export function hazardAngle(m: HazardMotion, t: number): number {
  if (m.kind === 'spin') return m.phase + m.amount * t;
  return m.amount * Math.sin((Math.PI * 2 * t) / (m.periodSec ?? 1) + m.phase);
}

/** Rodrigues' rotation of `v` about the unit `axis`. */
function rotateAbout(v: Vec3, axis: Vec3, c: number, s: number): Vec3 {
  const k = dot3(axis, v) * (1 - c);
  const x = cross3(axis, v);
  return [v[0] * c + x[0] * s + axis[0] * k, v[1] * c + x[1] * s + axis[1] * k, v[2] * c + x[2] * s + axis[2] * k];
}

/** Where the hazard is at `t` seconds. */
export function hazardPose(h: Hazard, t: number): HazardPose {
  const m = h.motion;
  if (!m) return h;
  const a = hazardAngle(m, t);
  const c = Math.cos(a), s = Math.sin(a);
  const arm = rotateAbout([h.center[0] - m.pivot[0], h.center[1] - m.pivot[1], h.center[2] - m.pivot[2]], m.axis, c, s);
  return {
    center: [m.pivot[0] + arm[0], m.pivot[1] + arm[1], m.pivot[2] + arm[2]],
    u: rotateAbout(h.u, m.axis, c, s),
    v: rotateAbout(h.v, m.axis, c, s),
    n: rotateAbout(h.n, m.axis, c, s),
  };
}

/** Whether a ball of `radius` at `p` touches the hazard at `t` seconds. */
export function hazardHits(h: Hazard, t: number, p: Vec3, radius: number): boolean {
  const pose = hazardPose(h, t);
  const rel: Vec3 = [p[0] - pose.center[0], p[1] - pose.center[1], p[2] - pose.center[2]];
  const a = dot3(rel, pose.u), b = dot3(rel, pose.v), c = dot3(rel, pose.n);
  if (h.shape === 'box') {
    const ex = Math.max(0, Math.abs(a) - h.half[0]);
    const ey = Math.max(0, Math.abs(b) - h.half[1]);
    const ez = Math.max(0, Math.abs(c) - h.half[2]);
    return ex * ex + ey * ey + ez * ez <= radius * radius;
  }
  const er = Math.max(0, Math.hypot(a, b) - h.half[0]);
  const ez = Math.max(0, Math.abs(c) - h.half[2]);
  return er * er + ez * ez <= radius * radius;
}

/** How a hazard throws the car back: livelier than a slab (0.3), so a touch reads as a hit. */
export const HAZARD_RESTITUTION = 0.6;

export interface HazardTouch {
  /** Unit direction from the hazard to the car. */
  n: Vec3;
  /** How far the car's ball is inside the hazard. */
  depth: number;
  /** Velocity of the hazard where the car touches it (zero for one that stands still). */
  vel: Vec3;
}

/** The point of the hazard nearest to `rel`, both in the hazard's own frame. */
function nearestLocal(h: Hazard, rel: Vec3): Vec3 {
  if (h.shape === 'box') {
    return [Math.max(-h.half[0], Math.min(h.half[0], rel[0])), Math.max(-h.half[1], Math.min(h.half[1], rel[1])), Math.max(-h.half[2], Math.min(h.half[2], rel[2]))];
  }
  const r = Math.hypot(rel[0], rel[1]);
  const k = r > h.half[0] ? h.half[0] / r : 1;
  return [rel[0] * k, rel[1] * k, Math.max(-h.half[2], Math.min(h.half[2], rel[2]))];
}

/** Where and how a ball of `radius` at `p` touches the hazard at `t` seconds; null when it does not. */
export function hazardTouch(h: Hazard, t: number, p: Vec3, radius: number, dt: number): HazardTouch | null {
  const pose = hazardPose(h, t);
  const rel: Vec3 = [p[0] - pose.center[0], p[1] - pose.center[1], p[2] - pose.center[2]];
  const local: Vec3 = [dot3(rel, pose.u), dot3(rel, pose.v), dot3(rel, pose.n)];
  const near = nearestLocal(h, local);
  let d: Vec3 = [local[0] - near[0], local[1] - near[1], local[2] - near[2]];
  let dist = Math.hypot(d[0], d[1], d[2]);
  if (dist > radius) return null;
  if (dist < 1e-6) {
    // The centre is inside: push out along the way to the hazard's middle, or its face.
    const l = Math.hypot(local[0], local[1], local[2]);
    d = l > 1e-6 ? [local[0] / l, local[1] / l, local[2] / l] : [0, 0, 1];
    dist = 0;
  } else {
    d = [d[0] / dist, d[1] / dist, d[2] / dist];
  }
  const world = (q: HazardPose, v: Vec3): Vec3 => [
    q.center[0] + q.u[0] * v[0] + q.v[0] * v[1] + q.n[0] * v[2],
    q.center[1] + q.u[1] * v[0] + q.v[1] * v[1] + q.n[1] * v[2],
    q.center[2] + q.u[2] * v[0] + q.v[2] * v[1] + q.n[2] * v[2],
  ];
  let vel: Vec3 = [0, 0, 0];
  if (h.motion) {
    const now = world(pose, near), before = world(hazardPose(h, t - dt), near);
    vel = [(now[0] - before[0]) / dt, (now[1] - before[1]) / dt, (now[2] - before[2]) / dt];
  }
  return {
    n: [pose.u[0] * d[0] + pose.v[0] * d[1] + pose.n[0] * d[2], pose.u[1] * d[0] + pose.v[1] * d[1] + pose.n[1] * d[2], pose.u[2] * d[0] + pose.v[2] * d[1] + pose.n[2] * d[2]],
    depth: radius - dist,
    vel,
  };
}

/** The furthest any part of the hazard gets from `center` over its motion: for culling and clearance checks. */
export function hazardReach(h: Hazard): { center: Vec3; radius: number } {
  const size = h.shape === 'box' ? Math.hypot(h.half[0], h.half[1], h.half[2]) : Math.hypot(h.half[0], h.half[2]);
  if (!h.motion) return { center: h.center, radius: size };
  const arm = Math.hypot(h.center[0] - h.motion.pivot[0], h.center[1] - h.motion.pivot[1], h.center[2] - h.motion.pivot[2]);
  return { center: h.motion.pivot, radius: arm + size };
}

/** Moves a hazard as a rigid body: `point` and `dir` map a position and a direction. */
export function moveHazard(h: Hazard, point: (p: Vec3) => Vec3, dir: (v: Vec3) => Vec3): Hazard {
  return {
    ...h,
    center: point(h.center),
    u: dir(h.u),
    v: dir(h.v),
    n: dir(h.n),
    motion: h.motion ? { ...h.motion, pivot: point(h.motion.pivot), axis: dir(h.motion.axis) } : undefined,
  };
}
