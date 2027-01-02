import { qRotate, type Quat, type Vec3 } from '../math.ts';
import { stateQuat } from '../physics.ts';
import { HITBOX } from '../touch.ts';
import { FLIGHT, PLATFORM_GEOM } from './constants.ts';
import type { RingPlatform } from './course.ts';
import type { FlightState } from './flight.ts';
import { SURFACE, addScaled3, cross3, dot3, type Surface } from './surfaces.ts';
import { TOUCHDOWN, hitBodyManifold, wheelsOff } from './touchdown.ts';

/**
 * The car's body against the course's pieces, from any side. Every piece is a solid, not a face: a pad
 * and a flat slab are boxes, a curved slab a box bent round its axis. The wheels are touchdown.ts's;
 * this is what the hitbox does where they are not what touches: a wall across the way, a pad's
 * underside or end, the rim or the back of a slab.
 */
interface Solid {
  /** Half the thickness, and half of the other two sides; a bent side in rad, `Infinity` for a whole tube. */
  half: Vec3;
  /** Radius of the middle of a bent slab, for turning its angle into a length; 0 for a box. */
  bend: number;
  middle: Vec3;
  /** Across the thickness (out of the driven face), and the other two. For a bent slab: toward the middle of its sweep, along the sweep there, and its axis. */
  axes: [Vec3, Vec3, Vec3];
  /** The driven face takes wheels: a tyre on it is not a body hit. */
  drivable: boolean;
}

/** Points on the hitbox are at most this far apart: what an edge can sink in between them is half of it. */
const SPACING = 0.3;

/** The points of a box's six sides (or of one flat patch), `SPACING` apart. */
function pointsOf(min: Vec3, max: Vec3): Vec3[] {
  const steps = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / SPACING));
  const out: Vec3[] = [];
  for (let i = 0; i <= steps[0]; i++) for (let j = 0; j <= steps[1]; j++) for (let k = 0; k <= steps[2]; k++) {
    if (![i, j, k].some((c, a) => c === 0 || c === steps[a])) continue;
    out.push([i, j, k].map((c, a) => min[a] + ((max[a] - min[a]) * c) / (steps[a] || 1)) as Vec3);
  }
  return out;
}

const BODY = pointsOf([...HITBOX.min], [...HITBOX.max]);
/** The plane under the tyres (`CONTACT_POINTS`): it holds the car off a blocker or a slab's back, which take no wheels. */
const TYRES = pointsOf([-1, -FLIGHT.carRestHeight, -0.81], [1, -FLIGHT.carRestHeight, 1.77]);
const BODY_RADIUS = Math.max(...BODY.map((p) => Math.hypot(...p)));

/** Points this close to the deepest are in the face together, and the hit is at their middle. */
const SHARED_CONTACT = 0.03;
/** Pushing the car out of one piece can put it in another, or leave a second corner in: at most this many hits a tick. */
const MAX_HITS = 8;
/** A face within this of square to the car's up is one its wheels go onto (cos 37°), not one that stands in its way. */
export const UNDER_WHEELS_COS = 0.8;
/** A face whose normal has less than this along the plane the car drives in cannot turn it aside. */
const MIN_ACROSS = 0.2;

const solids = new WeakMap<Surface | RingPlatform, Solid>();

function solidOf(piece: Surface | RingPlatform): Solid {
  let s = solids.get(piece);
  if (!s) solids.set(piece, (s = makeSolid(piece)));
  return s;
}

function makeSolid(piece: Surface | RingPlatform): Solid {
  if ('surfaceY' in piece) {
    const half = PLATFORM_GEOM.thickness / 2;
    const yaw = (piece.yawDeg * Math.PI) / 180;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return {
      half: [half, piece.halfWidth, piece.halfLength], bend: 0, drivable: true,
      middle: [piece.center[0], piece.surfaceY - half, piece.center[2]],
      axes: [[0, 1, 0], [c, 0, s], [-s, 0, c]],
    };
  }
  const half = SURFACE.thickness / 2;
  if (piece.kind === 'quad') {
    return { half: [half, piece.halfU, piece.halfV], bend: 0, drivable: piece.drivable, middle: addScaled3(piece.center, piece.n, -half), axes: [piece.n, piece.u, piece.v] };
  }
  const e1 = cross3(piece.axis, piece.e0);
  const a = piece.sweep / 2, c = Math.cos(a), s = Math.sin(a);
  const whole = piece.sweep >= Math.PI * 2 - 1e-9;
  return {
    half: [half, whole ? Infinity : a, piece.halfLen], bend: piece.radius + half, drivable: true, middle: piece.origin,
    axes: [addScaled3([piece.e0[0] * c, piece.e0[1] * c, piece.e0[2] * c], e1, s), addScaled3([e1[0] * c, e1[1] * c, e1[2] * c], piece.e0, -s), piece.axis],
  };
}

/** Where a point is in a solid's own coordinates, each from the middle: `out[i]` beyond ±`half[i]` is outside. */
function place(s: Solid, p: Vec3, out: Vec3): number {
  const x = p[0] - s.middle[0], y = p[1] - s.middle[1], z = p[2] - s.middle[2];
  const [a, b, c] = s.axes;
  const i = x * a[0] + y * a[1] + z * a[2];
  const j = x * b[0] + y * b[1] + z * b[2];
  out[2] = x * c[0] + y * c[1] + z * c[2];
  if (!s.bend) { out[0] = i; out[1] = j; return 1; }
  const r = Math.hypot(i, j);
  out[0] = s.bend - r;
  out[1] = Math.atan2(j, i);
  return r;
}

/** The way out of the solid through side `axis`, on the `sign` side, at point `p`. */
function normalAt(s: Solid, p: Vec3, axis: number, sign: number): Vec3 {
  let n = s.axes[axis];
  if (s.bend && axis < 2) {
    const rel: Vec3 = [p[0] - s.middle[0], p[1] - s.middle[1], p[2] - s.middle[2]];
    const i = dot3(rel, s.axes[0]), j = dot3(rel, s.axes[1]), r = Math.hypot(i, j) || 1;
    // Out of the driven face is toward the axis; along the sweep, square to that.
    n = axis === 0 ? addScaled3([(-s.axes[0][0] * i) / r, (-s.axes[0][1] * i) / r, (-s.axes[0][2] * i) / r], s.axes[1], -j / r)
      : addScaled3([(-s.axes[0][0] * j) / r, (-s.axes[0][1] * j) / r, (-s.axes[0][2] * j) / r], s.axes[1], i / r);
  }
  return [n[0] * sign, n[1] * sign, n[2] * sign];
}

interface Hit {
  depth: number;
  n: Vec3;
  /** Centroid of the penetrating hitbox cluster, used for high-speed bounces and grounded wall scrapes. */
  arm: Vec3;
  /** Up to 4 extremal hitbox contact arms in the contact plane, solved via Bullet's sequential-impulse manifold when resting. */
  arms: Vec3[];
  /** In the driven face of something that takes wheels. */
  driven: boolean;
  /** It came up from under a car on its wheels. */
  under: boolean;
}

/**
 * Reduces a cluster of penetrating hitbox points to up to 4 extremal support points in the contact
 * plane perpendicular to `n` (1 for a corner, 2 for an edge, 4 for a flat face).
 */
function contactManifold(together: readonly { arm: Vec3 }[], n: Vec3): Vec3[] {
  if (together.length <= 1) return [together[0].arm];
  const a0 = together[0].arm;
  let bestSq = 0;
  let u: Vec3 = [0, 0, 0];
  for (let i = 1; i < together.length; i++) {
    const dx = together[i].arm[0] - a0[0], dy = together[i].arm[1] - a0[1], dz = together[i].arm[2] - a0[2];
    const dn = dx * n[0] + dy * n[1] + dz * n[2];
    const px = dx - n[0] * dn, py = dy - n[1] * dn, pz = dz - n[2] * dn;
    const sq = px * px + py * py + pz * pz;
    if (sq > bestSq) { bestSq = sq; u = [px, py, pz]; }
  }
  const uLen = Math.sqrt(bestSq);
  if (uLen <= 1e-4) return [a0];
  const t1: Vec3 = [u[0] / uLen, u[1] / uLen, u[2] / uLen];
  const t2 = cross3(n, t1);
  let min1 = Infinity, max1 = -Infinity, min2 = Infinity, max2 = -Infinity;
  let pMin1 = a0, pMax1 = a0;
  const bestDiag = [-Infinity, -Infinity, -Infinity, -Infinity];
  const diagArm: Vec3[] = [a0, a0, a0, a0];
  for (const h of together) {
    const c1 = dot3(h.arm, t1), c2 = dot3(h.arm, t2);
    if (c1 < min1) { min1 = c1; pMin1 = h.arm; }
    if (c1 > max1) { max1 = c1; pMax1 = h.arm; }
    if (c2 < min2) min2 = c2;
    if (c2 > max2) max2 = c2;
    const d0 = c1 + c2, d1 = c1 - c2, d2 = -c1 + c2, d3 = -c1 - c2;
    if (d0 > bestDiag[0]) { bestDiag[0] = d0; diagArm[0] = h.arm; }
    if (d1 > bestDiag[1]) { bestDiag[1] = d1; diagArm[1] = h.arm; }
    if (d2 > bestDiag[2]) { bestDiag[2] = d2; diagArm[2] = h.arm; }
    if (d3 > bestDiag[3]) { bestDiag[3] = d3; diagArm[3] = h.arm; }
  }
  const candidates = max2 - min2 > 0.1 ? diagArm : [pMin1, pMax1];
  const out: Vec3[] = [];
  for (const c of candidates) {
    if (out.every((e) => Math.hypot(c[0] - e[0], c[1] - e[1], c[2] - e[2]) > 0.05)) out.push(c);
  }
  return out.length ? out : [a0];
}

/** A driving car's nose goes this far into a face that rises ahead of it (u) before that lifts it: more is a hit, less the join of two pieces. */
const LIFT_DEPTH = 0.05;

const now: Vec3 = [0, 0, 0], was: Vec3 = [0, 0, 0];

/**
 * How deep the points `body` of the car are in `s`, or null when none is or they are left to the wheels.
 *
 * They go back out together, by the side that stood between them and the solid a tick ago, at
 * `prevPos`, `prevQ`. The nearest side would push a fast car on through a thin slab.
 */
function deepest(s: Solid, body: readonly Vec3[], state: FlightState, prevPos: Vec3, prevQ: Quat, wheelsUp: Vec3 | null): Hit | null {
  const q = stateQuat(state.rot);
  const held: { arm: Vec3; at: Vec3; depths: number[] }[] = [];
  // By side (axis * 2, + 1 on the positive one): how clear of it the least clear of the points was, and the deepest now.
  const clear = [0, 1, 2, 3, 4, 5].map(() => Infinity);
  const depth = [0, 1, 2, 3, 4, 5].map(() => 0);
  for (const point of body) {
    const arm = qRotate(q, point);
    const at = addScaled3(state.pos, arm, 1);
    const r = place(s, at, now);
    if (Math.abs(now[0]) >= s.half[0] || Math.abs(now[1]) >= s.half[1] || Math.abs(now[2]) >= s.half[2]) continue;
    const r0 = place(s, addScaled3(prevPos, qRotate(prevQ, point), 1), was);
    const depths = depth.map((_, side) => (s.half[side >> 1] - (side & 1 ? 1 : -1) * now[side >> 1]) * (side >> 1 === 1 ? r : 1));
    for (let side = 0; side < 6; side++) {
      depth[side] = Math.max(depth[side], depths[side]);
      clear[side] = Math.min(clear[side], ((side & 1 ? 1 : -1) * was[side >> 1] - s.half[side >> 1]) * (side >> 1 === 1 ? r0 : 1));
    }
    held.push({ arm, at, depths });
  }
  if (!held.length) return null;
  let out = 0, last = -Infinity;
  for (let side = 0; side < 6; side++) {
    // Clear of it a tick ago: how far through the tick they crossed it, the last one counts. Else the least deep then.
    const when = clear[side] >= 0 ? clear[side] / (clear[side] + depth[side]) : clear[side];
    if (when > last) { last = when; out = side; }
  }
  const driven = out === 1 && s.drivable;
  if (body === TYRES && (out > 1 || driven)) return null;
  const deep = depth[out];
  const together = held.filter((h) => deep - h.depths[out] < SHARED_CONTACT);
  const worst = together.reduce((a, b) => (b.depths[out] > a.depths[out] ? b : a));
  const n = normalAt(s, worst.at, out >> 1, out & 1 ? 1 : -1);
  const arm = [0, 1, 2].map((i) => together.reduce((sum, h) => sum + h.arm[i], 0) / together.length) as Vec3;
  const arms = wheelsUp ? [arm] : contactManifold(together, n);
  if (!wheelsUp) return { depth: deep, n, arm, arms, driven, under: false };
  const lean = dot3(n, wheelsUp);
  const across = Math.sqrt(Math.max(0, 1 - lean * lean));
  if (lean >= UNDER_WHEELS_COS) return deep > LIFT_DEPTH ? { depth: deep, n, arm, arms, driven, under: true } : null;
  return across < MIN_ACROSS ? null : { depth: deep / across, n, arm, arms, driven, under: false };
}

/** A point this close over a deck is on it, and one that has sunk in no deeper than this is still on its top (u). */
const TOUCH_OVER = 0.005;
const TOUCH_UNDER = 0.8;

/**
 * Whether any part of the car, tyres or body, is on top of `pad`: its wheels, its roof, its nose or one
 * corner over the edge. The pad's sides and its underside are not its deck.
 */
export function touchesDeck(state: FlightState, pad: RingPlatform): boolean {
  const s = solidOf(pad);
  if (!near(s, state.pos)) return false;
  const q = stateQuat(state.rot);
  for (const body of [TYRES, BODY]) {
    for (const point of body) {
      place(s, addScaled3(state.pos, qRotate(q, point), 1), now);
      const over = now[0] - s.half[0];
      if (over <= TOUCH_OVER && over >= -TOUCH_UNDER && Math.abs(now[1]) <= s.half[1] && Math.abs(now[2]) <= s.half[2]) return true;
    }
  }
  return false;
}

/** Whether any of the car can be in the solid from where its pivot is. */
function near(s: Solid, p: Vec3): boolean {
  const r = place(s, p, now);
  return Math.abs(now[0]) < s.half[0] + BODY_RADIUS && Math.abs(now[2]) < s.half[2] + BODY_RADIUS
    // Round a bend the angle says little close to the axis.
    && (s.half[1] === Infinity || (s.bend ? r < BODY_RADIUS * 2 || (Math.abs(now[1]) - s.half[1]) * (r - BODY_RADIUS) < BODY_RADIUS * 2 : Math.abs(now[1]) < s.half[1] + BODY_RADIUS));
}

/**
 * Puts the car back out of every piece its body has gone into since `prevPos`, `prevQ`, and gives it the
 * hit. `pieces` leaves out what it is driving on. Returns the hardest hit's speed (u/s).
 *
 * In the air the hit moves and turns the car as it would a loose box. With the wheels down (`wheelsUp`,
 * the car's up) they keep it in the plane it drives in: it is stopped and turned within that, unless what it hits lifts it off them.
 */
export function hitSolids(
  state: FlightState,
  prevPos: Vec3,
  prevQ: Quat,
  pieces: readonly (Surface | RingPlatform)[],
): number {
  const close = pieces.filter((p) => near(solidOf(p), state.pos));
  if (!close.length) return 0;
  let wheelsUp = state.grounded ? qRotate(stateQuat(state.rot), [0, 1, 0]) : null;
  let hardest = 0;
  for (let i = 0; i < MAX_HITS; i++) {
    let hit: Hit | null = null;
    let on: Surface | RingPlatform | null = null;
    for (const p of close) {
      for (const body of wheelsUp ? [BODY] : [BODY, TYRES]) {
        const h = deepest(solidOf(p), body, state, prevPos, prevQ, wheelsUp);
        if (h && (!hit || h.depth > hit.depth)) { hit = h; on = p; }
      }
    }
    if (!hit) break;
    if (hit.under) {
      // Too steep for the wheels to be on it before the nose is: off them, and it comes down on the face.
      wheelsOff(state);
      wheelsUp = null;
    }
    // On its wheels' side of a face that takes them (its tail over the edge it is leaving) the car leans on it, as in `hitFace`.
    const leaning = hit.driven && (on === state.leftFace || dot3(qRotate(stateQuat(state.rot), [0, 1, 0]), hit.n) >= TOUCHDOWN.catchCos);
    const speed = hitBodyManifold(state, hit.arms, hit.arm, hit.n, hit.depth, wheelsUp, leaning ? 0 : SURFACE.restitution);
    if (!leaning) hardest = Math.max(hardest, speed);
  }
  return hardest;
}
