import type { Quat, Vec3 } from '../math.ts';
import { RL_SCALE } from './constants.ts';

/**
 * Solid course pieces other than the flat pads: slabs the car can drive on in any orientation
 * (floor, side wall, ceiling), curved slabs (launch ramps, turning walls, tubes) and plain
 * blockers (panels).
 *
 * Two shapes cover all of them:
 * - a **quad**: a flat rectangle with a frame `u` (length), `v` (width), `n` (the face that is driven on);
 * - an **arc**: a patch of a cylinder, driven on its inside (the face toward the axis).
 *
 * A slab has a thickness behind its face. The face takes the wheels when they come within their
 * reach of it (touchdown.ts); anything else (the roof, the back or rim of the slab, a blocker) is the
 * car's body hitting something solid (solid.ts).
 */
export interface QuadSurface {
  kind: 'quad';
  role: 'floor' | 'wall' | 'ceiling' | 'panel';
  center: Vec3;
  /** Unit vectors: `u` along the length, `v` along the width, `n = u × v` out of the driven face. */
  u: Vec3;
  v: Vec3;
  n: Vec3;
  halfU: number;
  halfV: number;
  /** False for a blocker: both faces bounce the car. */
  drivable: boolean;
  /** For a panel: the way round it, as an in-plane unit vector, drawn as an arrow. */
  arrow?: Vec3;
}

export interface ArcSurface {
  kind: 'arc';
  role: 'ramp' | 'curve' | 'tube';
  /** A point on the cylinder's axis, at the middle of the patch's length. */
  origin: Vec3;
  /** Unit axis of the cylinder. */
  axis: Vec3;
  /** Unit vector from the axis to where the patch begins (angle 0); angles grow toward `axis × e0`. */
  e0: Vec3;
  radius: number;
  /** Angle covered, rad, from 0; `2π` is a whole tube. */
  sweep: number;
  /** Half the patch's length along the axis. */
  halfLen: number;
  drivable: true;
  /**
   * Drawn see-through: a curve that goes over the car's head, as the curve under an arena's roof is,
   * so a car under it stays in sight from above and behind. It is as solid as any other slab.
   */
  glass?: true;
}

export type Surface = QuadSurface | ArcSurface;

export const SURFACE = {
  /** Thickness of a slab behind its driven face. */
  thickness: 1.2,
  /** Running off the end of a face, how far out the pivot can be for the next one to take the wheels at once. */
  touchDist: 0.9,
  /** A touch that is not on the wheels bounces: RocketSim `CARWORLD_COLLISION_RESTITUTION`. */
  restitution: 0.3,
  /** Friction of the car's body on the world through a bounce: RocketSim `CARWORLD_COLLISION_FRICTION`. */
  friction: 0.3,
  /** How far the wheels can follow a face the car is falling away from (`MAX_SUSPENSION_TRAVEL`, 12 UU). */
  travel: 12 * RL_SCALE,
  /**
   * RocketSim `Car::_UpdateWheels` sticky force: with a wheel on a face, the car is pushed into it
   * by `gravity * (stickyBase + (1 - |normal.up|))`, the second part only while driving (`fullStick`).
   * On a wall that is 1.5 g into the wall; on a ceiling 0.5 g, less than its weight: the car drops off.
   */
  stickyBase: 0.5,
  /**
   * `NON_STICKY_FRICTION_FACTOR_CURVE`: the share of the tyres' grip left without throttle, by the
   * face's normal up. On a wall it is a tenth, so the car stays on it and slides down.
   */
  coastGripCurve: [[0, 0.1], [0.7075, 0.5], [1, 1]] as const,
} as const;

export const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function norm3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
/** `a + b * k`. */
export const addScaled3 = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** Where a point stands relative to a surface. */
export interface SurfaceSample {
  /** Signed distance from the driven face, positive on its side. */
  d: number;
  /** Unit normal of the face at the nearest point, out of the driven side. */
  n: Vec3;
  /** How far the point is outside the patch's outline, measured along the face (0 over the patch). */
  edge: number;
}

const TAU = Math.PI * 2;

export function sampleSurface(s: Surface, p: Vec3): SurfaceSample {
  if (s.kind === 'quad') {
    const rel: Vec3 = [p[0] - s.center[0], p[1] - s.center[1], p[2] - s.center[2]];
    const edge = Math.max(0, Math.abs(dot3(rel, s.u)) - s.halfU, Math.abs(dot3(rel, s.v)) - s.halfV);
    return { d: dot3(rel, s.n), n: s.n, edge };
  }
  const rel: Vec3 = [p[0] - s.origin[0], p[1] - s.origin[1], p[2] - s.origin[2]];
  const along = dot3(rel, s.axis);
  const radial = addScaled3(rel, s.axis, -along);
  const r = Math.hypot(radial[0], radial[1], radial[2]);
  if (r < 1e-6) return { d: s.radius, n: [-s.e0[0], -s.e0[1], -s.e0[2]], edge: 0 };
  const e1 = cross3(s.axis, s.e0);
  let ang = Math.atan2(dot3(radial, e1), dot3(radial, s.e0));
  if (ang < 0) ang += TAU;
  // Past the end of the sweep, the nearer of its two ends is the edge.
  const over = s.sweep >= TAU - 1e-9 || ang <= s.sweep ? 0 : Math.min(ang - s.sweep, TAU - ang) * s.radius;
  const edge = Math.max(0, Math.abs(along) - s.halfLen, over);
  return { d: s.radius - r, n: [-radial[0] / r, -radial[1] / r, -radial[2] / r], edge };
}

/** The radius the car turns on when it follows the face along `dir` (unit, in the face): `Infinity` on a quad or along an arc's axis. */
export function curvatureRadius(s: Surface, dir: Vec3): number {
  if (s.kind === 'quad') return Infinity;
  const along = dot3(dir, s.axis);
  const around = 1 - along * along;
  return around < 1e-9 ? Infinity : s.radius / around;
}

/** The rotation of a car with its wheels on a face: up along `up`, nose along `fwd` (unit, perpendicular). */
export function qFromUpForward(up: Vec3, fwd: Vec3): Quat {
  // Body axes: Z the nose, Y the roof, X = Y × Z (the car's left).
  const x = cross3(up, fwd);
  const m00 = x[0], m10 = x[1], m20 = x[2];
  const m01 = up[0], m11 = up[1], m21 = up[2];
  const m02 = fwd[0], m12 = fwd[1], m22 = fwd[2];
  const tr = m00 + m11 + m22;
  let q: Quat;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  }
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** `v` with its part along the unit `n` removed, as a unit vector; `fallback` when nothing is left. */
export function tangentOf(v: Vec3, n: Vec3, fallback: Vec3): Vec3 {
  const t = addScaled3(v, n, -dot3(v, n));
  const l = Math.hypot(t[0], t[1], t[2]);
  if (l > 1e-4) return [t[0] / l, t[1] / l, t[2] / l];
  const f = addScaled3(fallback, n, -dot3(fallback, n));
  const fl = Math.hypot(f[0], f[1], f[2]);
  if (fl > 1e-4) return [f[0] / fl, f[1] / fl, f[2] / fl];
  // Any direction in the face.
  return norm3(cross3(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
}
