import type { Vec3 } from '../math.ts';
import { RING_GEOM } from './constants.ts';
import type { IceObstacle, RingGate } from './course.ts';

export type ResetReason = 'miss_wall' | 'water' | 'obstacle' | 'oob' | 'manual';

export type StepCheckResult =
  | { kind: 'none' }
  | { kind: 'pass'; centerDist: number }
  | { kind: 'reset'; reason: ResetReason };

export interface RingImpact {
  ringIndex: number;
  normal: Vec3;
  impactSpeed: number;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

/**
 * Resolves solid 3D torus collisions between the car sphere and every ring frame in the level.
 * Separates penetration and bounces velocity along the contact normal so hitting a ring acts
 * like a solid physical object impact instead of cancelling the run.
 */
export function resolveRingImpacts(
  pos: Vec3,
  vel: Vec3,
  rings: readonly RingGate[],
): RingImpact | null {
  let strongest: RingImpact | null = null;
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    const tubeR = Math.max(RING_GEOM.minTubeRadius, ring.radius * RING_GEOM.tubeRatio);
    const hitR = tubeR + RING_GEOM.carRadius;
    const maxBound = ring.radius + hitR;

    const dx = pos[0] - ring.center[0];
    const dy = pos[1] - ring.center[1];
    const dz = pos[2] - ring.center[2];
    if (dx * dx + dy * dy + dz * dz > maxBound * maxBound) continue;

    const nx = ring.normal[0], ny = ring.normal[1], nz = ring.normal[2];
    const axial = dx * nx + dy * ny + dz * nz;
    if (Math.abs(axial) > hitR) continue;

    // Project offset onto the ring's plane to locate the nearest point on the torus centerline.
    const px = dx - nx * axial;
    const py = dy - ny * axial;
    const pz = dz - nz * axial;
    const radial = Math.hypot(px, py, pz);

    let cx: number, cy: number, cz: number;
    if (radial > 1e-4) {
      const s = ring.radius / radial;
      cx = ring.center[0] + px * s;
      cy = ring.center[1] + py * s;
      cz = ring.center[2] + pz * s;
    } else {
      const ax = Math.abs(ny) < 0.9 ? 0 : 1;
      const ay = Math.abs(ny) < 0.9 ? 1 : 0;
      const ox = -nz * ay;
      const oy = nz * ax;
      const oz = nx * ay - ny * ax;
      const olen = Math.hypot(ox, oy, oz) || 1;
      cx = ring.center[0] + (ox / olen) * ring.radius;
      cy = ring.center[1] + (oy / olen) * ring.radius;
      cz = ring.center[2] + (oz / olen) * ring.radius;
    }

    const tx = pos[0] - cx;
    const ty = pos[1] - cy;
    const tz = pos[2] - cz;
    const tubeDist = Math.hypot(tx, ty, tz);
    if (tubeDist >= hitR) continue;

    let hnx: number, hny: number, hnz: number;
    if (tubeDist > 1e-5) {
      hnx = tx / tubeDist;
      hny = ty / tubeDist;
      hnz = tz / tubeDist;
    } else {
      hnx = -nx;
      hny = -ny;
      hnz = -nz;
    }

    const pen = hitR - tubeDist + 0.02;
    pos[0] += hnx * pen;
    pos[1] += hny * pen;
    pos[2] += hnz * pen;

    const vn = vel[0] * hnx + vel[1] * hny + vel[2] * hnz;
    let impactSpeed = 0;
    if (vn < 0) {
      impactSpeed = -vn;
      const vtX = vel[0] - vn * hnx;
      const vtY = vel[1] - vn * hny;
      const vtZ = vel[2] - vn * hnz;
      const bounce = -vn * RING_GEOM.rimRestitution;
      vel[0] = vtX * RING_GEOM.rimTangentialKeep + hnx * bounce;
      vel[1] = vtY * RING_GEOM.rimTangentialKeep + hny * bounce;
      vel[2] = vtZ * RING_GEOM.rimTangentialKeep + hnz * bounce;
    }

    if (!strongest || impactSpeed > strongest.impactSpeed) {
      strongest = { ringIndex: i, normal: [hnx, hny, hnz], impactSpeed };
    }
  }
  return strongest;
}

/**
 * Evaluates a single movement step (`prevPos -> nextPos`) against:
 *  1. The ocean/floor kill plane (`y <= waterY`).
 *  2. The active ring's hollow TriggerVolume plane:
 *     - Forward crossing within `innerHole` -> `'pass'`
 *     - Solid rim impacts are resolved physically before this check and never reset
 *     - Wide forward crossing far outside the rim up to `missWallRadius` -> `'miss_wall'` reset
 *  3. World spire/trunk/rock obstacles in the active level.
 *  4. Off-course distance leash from the current segment.
 */
export function evaluateStep(
  prevPos: Vec3,
  nextPos: Vec3,
  ring: RingGate,
  obstacles: readonly IceObstacle[],
  corridorAnchor: Vec3,
  hadRimImpact = false,
): StepCheckResult {
  // 1. Ocean / lava / forest kill floor
  if (nextPos[1] <= RING_GEOM.waterY + RING_GEOM.carRadius) {
    return { kind: 'reset', reason: 'water' };
  }

  // 2. Active ring plane crossing (hollow TriggerVolume model)
  const d0 = dot(sub(prevPos, ring.center), ring.normal);
  const d1 = dot(sub(nextPos, ring.center), ring.normal);
  if (d0 < 0 && d1 >= 0) {
    const denom = d1 - d0;
    const t = denom > 1e-6 ? -d0 / denom : 0.5;
    const hit: Vec3 = [
      prevPos[0] + (nextPos[0] - prevPos[0]) * t,
      prevPos[1] + (nextPos[1] - prevPos[1]) * t,
      prevPos[2] + (nextPos[2] - prevPos[2]) * t,
    ];
    const radial = len(sub(hit, ring.center));
    const tubeR = Math.max(RING_GEOM.minTubeRadius, ring.radius * RING_GEOM.tubeRatio);
    const innerHole = Math.max(RING_GEOM.carRadius * 1.4, ring.radius - tubeR - RING_GEOM.carRadius * 0.45 + RING_GEOM.passMargin);

    if (radial <= innerHole) {
      return { kind: 'pass', centerDist: radial };
    }
    const rimOuterClearance = ring.radius + tubeR + RING_GEOM.carRadius + RING_GEOM.rimMissMargin;
    if (!hadRimImpact && radial > rimOuterClearance && radial <= ring.radius * RING_GEOM.missWallMult) {
      return { kind: 'reset', reason: 'miss_wall' };
    }
  }

  // 3. Direct collision with spire/rock/tree/hanging obstacles (vertical tapered cone approximation)
  for (const ob of obstacles) {
    const yRel = ob.hanging ? ob.base[1] - nextPos[1] : nextPos[1] - ob.base[1];
    if (yRel < -RING_GEOM.carRadius || yRel > ob.height + RING_GEOM.carRadius) continue;
    const frac = Math.max(0, Math.min(1, yRel / Math.max(1, ob.height)));
    const rAtY = ob.baseRadius * (1 - 0.85 * frac) + RING_GEOM.carRadius;
    const dx = nextPos[0] - ob.base[0];
    const dz = nextPos[2] - ob.base[2];
    if (dx * dx + dz * dz <= rAtY * rAtY) {
      return { kind: 'reset', reason: 'obstacle' };
    }
  }

  // 4. Off-course leash (distance to segment between previous anchor and target ring)
  if (distToSegment(nextPos, corridorAnchor, ring.center) > RING_GEOM.offCourseDist) {
    return { kind: 'reset', reason: 'oob' };
  }

  return { kind: 'none' };
}

/** Distance from point `p` to line segment `a -> b`. */
export function distToSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const ab2 = abx * abx + aby * aby + abz * abz;
  if (ab2 < 1e-6) return Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / ab2));
  return Math.hypot(p[0] - (a[0] + abx * t), p[1] - (a[1] + aby * t), p[2] - (a[2] + abz * t));
}
