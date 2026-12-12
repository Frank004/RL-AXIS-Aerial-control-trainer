import type { Vec3 } from '../math.ts';
import { RING_GEOM } from './constants.ts';
import type { IceObstacle, RingGate } from './course.ts';

export type ResetReason = 'miss_wall' | 'rim' | 'water' | 'obstacle' | 'oob' | 'manual';

export type StepCheckResult =
  | { kind: 'none' }
  | { kind: 'pass'; centerDist: number }
  | { kind: 'reset'; reason: ResetReason };

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

/**
 * Evaluates a single movement step (`prevPos -> nextPos`) against:
 *  1. The ocean kill floor (`y <= waterY`) — Lethamyr's R=83,000 UU water TriggerVolume.
 *  2. The active ring's hollow TriggerVolume plane:
 *     - Forward crossing within `innerRadius` -> `'pass'`
 *     - Forward crossing outside `innerRadius` up to `missWallRadius` -> `'miss_wall'` reset
 *  3. Ice-spire obstacles in the active level.
 *  4. Off-course distance leash from the current segment.
 */
export function evaluateStep(
  prevPos: Vec3,
  nextPos: Vec3,
  ring: RingGate,
  obstacles: readonly IceObstacle[],
  corridorAnchor: Vec3,
): StepCheckResult {
  // 1. Ocean kill floor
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
    const tubeR = ring.radius * RING_GEOM.tubeRatio;
    const innerHole = Math.max(RING_GEOM.carRadius * 1.4, ring.radius - tubeR - RING_GEOM.carRadius * 0.45 + RING_GEOM.passMargin);

    if (radial <= innerHole) {
      return { kind: 'pass', centerDist: radial };
    }
    if (radial <= ring.radius + tubeR + RING_GEOM.carRadius) {
      return { kind: 'reset', reason: 'rim' };
    }
    if (radial <= ring.radius * RING_GEOM.missWallMult) {
      return { kind: 'reset', reason: 'miss_wall' };
    }
  }

  // 3. Direct collision with ice spire obstacles (vertical tapered cone/cylinder approximation)
  for (const ob of obstacles) {
    const yRel = nextPos[1] - ob.base[1];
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
