import * as THREE from 'three';
import { drain, type Slices } from './rings-steps.ts';
import { mix, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, tube } from './gauntlet-forms.ts';
import { hash, vary, type ChunkLook } from './gauntlet-meadow.ts';
import type { WoodsLook } from './gauntlet-grove.ts';
import type { RingsLevel } from '../../core/rings/index.ts';
import { fineLand, type FineLand } from './fine-land.ts';

/**
 * The land beside the course: some way from the line turf rises out of the simulator's floor and
 * rolls away in hills, planted all over. The floor stays bare under the course; the land is what
 * makes the props on it stand in a country and not on a table.
 *
 * Its height at a place depends only on how far that place is from the course, seen from above, so
 * it follows any course however it turns, and two stretches built apart meet without a seam.
 */

export interface LandLook {
  chunk: ChunkLook;
  /** How far from the course the land begins, and how much further its edge wanders. */
  near: number; wander: number;
  /** How far the land runs on from its edge, and how high it has climbed by then. */
  width: number; rise: number;
  /** How high the first rise from the floor is. */
  bank: number;
  /** What grows on it: models one unit tall, their foot at the origin. */
  plants: readonly THREE.BufferGeometry[];
  /** The share of the land's cells that grow something, and the heights of what grows. */
  density: number; size: readonly [number, number];
  /**
   * It comes down to the floor wherever it ends: on its far side and where another level's land takes over. For a course
   * that comes back round behind its own land, and sees it from there. Left out, it ends at its highest.
   */
  closed?: boolean;
  /** Made in more and smaller faces, its rises and its edge running in curves (mid poly, fine-land.ts). Left out, a cell is two big faces. */
  fine?: FineLand;
}

/** A point of the course seen from above. */
export type Plan = readonly [number, number];

/** The levels a level is joined to on the Endless route: the one that ends on its first pad and the one that starts on its last. */
export interface Beside {
  before?: RingsLevel; after?: RingsLevel;
  /** Levels further on and further back that may be in the picture with this one: its land leaves their way open. */
  others?: readonly RingsLevel[];
}

/** How many of the next level's stretches of land a level on the Endless route builds with its own. */
const AHEAD = 5;
/** How far the land runs straight on past the last ring of a course that nothing is joined to, into the fog, and how far back behind its first (u). */
const ONWARD = { ahead: 500, behind: 200 };

/** The line a level's land follows, and which of that line's stretches are the level's own to build. */
export interface Way {
  line: Plan[];
  /** The stretch of the level a stretch of the line belongs to, or -1 when another level builds it. */
  stretchOf: (j: number) => number;
  /** The joined levels the line runs through. */
  before: RingsLevel | null; after: RingsLevel | null;
}

/**
 * The whole way the land beside `level` has to follow: through the levels joined to it, so that
 * theirs and its own meet as one country and neither closes over the other's rings, and where no
 * level is joined, straight on past the pad, so that the land runs out of sight and does not close
 * round the end of the course.
 *
 * A level builds the land on past its last ring and beside the first few stretches of the next
 * level, so that land is there ahead long before that level is made ready; its own first few are
 * left to the level before it in the same way.
 */
export function wayOf(level: RingsLevel, beside: Beside | null): Way {
  const rings = level.rings, n = rings.length;
  const usable = (l: RingsLevel | undefined): RingsLevel | null => (l && l.rings.length > 1 ? l : null);
  const before = usable(beside?.before), after = usable(beside?.after);
  const plan = (r: RingsLevel['rings'][number]): Plan => [r.center[0], r.center[2]];
  const onward = (from: V3, to: V3, far: number): Plan => {
    const dx = to[0] - from[0], dz = to[2] - from[2], d = Math.hypot(dx, dz);
    const ux = d > 1 ? dx / d : 0, uz = d > 1 ? dz / d : 1;
    return [from[0] + ux * far, from[2] + uz * far];
  };
  const lead: Plan[] = before ? before.rings.map(plan) : [onward(rings[0].center, level.startPlatform.center, ONWARD.behind)];
  const tail: Plan[] = after ? after.rings.map(plan) : [onward(rings[n - 1].center, level.endPlatform.center, ONWARD.ahead)];
  const lent = (l: RingsLevel): number => Math.min(AHEAD, Math.floor((l.rings.length - 1) / 2));
  const given = before ? lent(level) : 0, taken = after ? lent(after) : 0;
  return {
    line: [...lead, ...rings.map(plan), ...tail],
    stretchOf: (j) => {
      const k = j - lead.length;
      if (k < 0) return k === -1 && !before ? 0 : -1;
      if (k < n - 1) return k < given ? -1 : k;
      return (after ? k - n < taken : k === n - 1) ? n - 2 : -1;
    },
    before, after,
  };
}

/** A place the land keeps clear of: round something that stands there, or a point of another level's way. */
export interface Block { x: number; z: number; r: number; pass?: boolean }

/** The size of a cell of land. */
export const LAND_CELL = 60;
const S = LAND_CELL;
/** How high closed land stands at each corner in from where it ends, as a share of its height. */
const DOWN = [0, 0.4, 0.78, 1] as const;
/** The fewest cells a piece of land may have: anything smaller is a scrap and is left out. */
const SCRAP = 12;
/** The sun's direction on the ground, for the shade under what grows. */
export const SHADE: readonly [number, number] = [-0.55, 0.83];

const smooth = (t: number): number => t * t * (3 - 2 * t);
/** A value between 0 and 1 that changes smoothly over the plane. */
export function drift(a: number, b: number, seed: number): number {
  const i = Math.floor(a), j = Math.floor(b), u = smooth(a - i), v = smooth(b - j);
  const at = (p: number, q: number): number => hash(p * 57.3 + q * 131.9 + seed * 7.7);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

/**
 * The land along `line`, standing on the floor at `y`. Only the cells nearest a stretch of the line
 * that `own` accepts are built, so a course can be given out piece by piece; `put` is handed each
 * plant. Nothing is built within `r` of a `block`.
 */
export function land(
  f: Form, line: readonly Plan[], L: LandLook, seed: number, y: number,
  put: (model: THREE.BufferGeometry, m: THREE.Matrix4) => void,
  own: (stretch: number) => boolean = () => true,
  blocks: readonly Block[] = [],
): void {
  drain(landSlices(f, line, L, seed, y, put, own, blocks));
}

/** Rows of the land's grid done at a stretch before the work can be left off. */
const LAND_ROWS = 6;

/** `land` as work that can be left off and taken up again, a few rows of its grid at a time. */
export function* landSlices(
  f: Form, line: readonly Plan[], L: LandLook, seed: number, y: number,
  put: (model: THREE.BufferGeometry, m: THREE.Matrix4) => void,
  own: (stretch: number) => boolean = () => true,
  blocks: readonly Block[] = [],
): Slices {
  const C = L.chunk;
  const reach = L.near + L.wander + L.width + S * 2;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let j = 0; j + 1 < line.length; j++) {
    if (!own(j)) continue;
    for (const p of [line[j], line[j + 1]]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  }
  if (x0 > x1) return;
  const ix0 = Math.floor((x0 - reach) / S), iz0 = Math.floor((z0 - reach) / S);
  const W = Math.ceil((x1 + reach) / S) - ix0 + 1, H = Math.ceil((z1 + reach) / S) - iz0 + 1;
  // The stretches of the line near enough to this ground to shape it: a long line is mostly somewhere else.
  const span = L.near + L.wander + L.width * 1.2 + S * 3;
  const gx0 = ix0 * S - span, gx1 = (ix0 + W) * S + span, gz0 = iz0 * S - span, gz1 = (iz0 + H) * S + span;
  const close: number[] = [];
  for (let j = 0; j + 1 < line.length; j++) {
    const p = line[j], q = line[j + 1];
    if (Math.max(p[0], q[0]) >= gx0 && Math.min(p[0], q[0]) <= gx1 && Math.max(p[1], q[1]) >= gz0 && Math.min(p[1], q[1]) <= gz1) close.push(j);
  }

  // Every corner of the grid: where it is, how far past the bank's line, which stretch is nearest, and the way out from the course.
  const px = new Float32Array(W * H), pz = new Float32Array(W * H), py = new Float32Array(W * H);
  const past = new Float32Array(W * H), gx = new Float32Array(W * H), gz = new Float32Array(W * H);
  const nearest = new Int32Array(W * H);
  for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) {
    if (a === 0 && b % LAND_ROWS === LAND_ROWS - 1) yield;
    const ix = ix0 + a, iz = iz0 + b, k = b * W + a, n = ix * 127.1 + iz * 311.7;
    const x = (ix + (hash(n) - 0.5) * 0.5) * S, z = (iz + (hash(n + 1.7) - 0.5) * 0.5) * S;
    let best = Infinity, bx = 0, bz = 0, bj = 0;
    for (const j of close) {
      const p = line[j], q = line[j + 1];
      const ux = q[0] - p[0], uz = q[1] - p[1];
      const t = Math.max(0, Math.min(1, ((x - p[0]) * ux + (z - p[1]) * uz) / (ux * ux + uz * uz || 1)));
      const cx = p[0] + ux * t, cz = p[1] + uz * t, d = Math.hypot(x - cx, z - cz);
      if (d < best) { best = d; bx = cx; bz = cz; bj = j; }
    }
    let over = best - (L.near + L.wander * drift(x / 260, z / 260, seed));
    for (const s of blocks) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d - s.r >= over) continue;
      over = d - s.r;
      if (s.pass) { best = d; bx = s.x; bz = s.z; } // its edge is drawn back toward the way it leaves open
    }
    px[k] = x; pz[k] = z; past[k] = over; nearest[k] = bj;
    gx[k] = (x - bx) / (best || 1); gz[k] = (z - bz) / (best || 1);
  }
  // A cell is land when all four of its corners are past the bank's line and it is not too far out.
  const cell = (a: number, b: number): number => {
    if (a < 0 || b < 0 || a + 1 >= W || b + 1 >= H) return 0;
    const k = b * W + a;
    const lo = Math.min(past[k], past[k + 1], past[k + W], past[k + W + 1]);
    return lo < 0 ? -1 : lo < L.width ? 1 : 0;
  };
  // A scrap of land cut off from the rest, between two hollows or in the crook of a course, is left out: a few
  // triangles lying alone on the floor look like a mistake.
  const keep = new Uint8Array(W * H);
  {
    const seen = new Uint8Array(W * H), stack: number[] = [];
    for (let b = 0; b + 1 < H; b++) for (let a = 0; a + 1 < W; a++) {
      const first = b * W + a;
      if (seen[first] || cell(a, b) !== 1) continue;
      const group: number[] = [];
      stack.push(first); seen[first] = 1;
      while (stack.length) {
        const k = stack.pop()!, ca = k % W, cb = (k - ca) / W;
        group.push(k);
        for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const na = ca + da, nb = cb + db, nk = nb * W + na;
          if (na < 0 || nb < 0 || na + 1 >= W || nb + 1 >= H || seen[nk] || cell(na, nb) !== 1) continue;
          seen[nk] = 1; stack.push(nk);
        }
      }
      if (group.length >= SCRAP) for (const k of group) keep[k] = 1;
    }
  }
  // A corner beside a cell the land's edge runs through is brought back onto that edge and laid on the floor: the land
  // grows out of the floor there, with no step for a shadow to get under.
  yield;
  const edge = new Uint8Array(W * H);
  // Closed land: how many corners in from its nearest end each corner is.
  const inner = L.closed ? new Uint8Array(W * H).fill(DOWN.length) : null;
  if (inner) {
    const built = (a: number, b: number): boolean => cell(a, b) === 1 && keep[b * W + a] === 1 && own(nearest[b * W + a]);
    for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) {
      // A side the course or a hollow lies on is a bank, and is finished as one.
      const end = (i: number, j: number): boolean => !built(i, j) && cell(i, j) >= 0;
      if (end(a, b) || end(a - 1, b) || end(a, b - 1) || end(a - 1, b - 1)) inner[b * W + a] = 0;
    }
    for (let step = 1; step < DOWN.length; step++) for (let b = 1; b + 1 < H; b++) for (let a = 1; a + 1 < W; a++) {
      const k = b * W + a;
      if (inner[k] < step) continue;
      for (let j = -W; j <= W; j += W) for (let i = -1; i <= 1; i++) if (inner[k + j + i] === step - 1) inner[k] = Math.min(inner[k], step);
    }
  }
  for (let b = 0; b < H; b++) for (let a = 0; a < W; a++) {
    const k = b * W + a;
    if (past[k] < 0) continue;
    if (cell(a, b) < 0 || cell(a - 1, b) < 0 || cell(a, b - 1) < 0 || cell(a - 1, b - 1) < 0) {
      edge[k] = 1;
      px[k] -= gx[k] * past[k]; pz[k] -= gz[k] * past[k];
      py[k] = y + 0.3;
    } else {
      const u = Math.min(1.2, past[k] / L.width);
      const h = L.bank + L.rise * (Math.pow(u, 0.85) * (0.35 + 0.95 * drift(px[k] / 170, pz[k] / 170, seed + 1)) + 0.22 * (drift(px[k] / 80 + 40, pz[k] / 80, seed + 3) - 0.35) * Math.min(1, u * 4));
      py[k] = y + Math.max(L.bank * 0.6, h);
      if (inner) {
        // Down to the floor at every end of this piece of land, whoever builds what lies past it.
        if (inner[k] === 0) { edge[k] = 1; py[k] = y + 0.3; } else py[k] = y + (py[k] - y) * DOWN[Math.min(inner[k], DOWN.length - 1)];
      }
    }
  }
  if (L.fine) {
    yield;
    yield* fineLand({ f, L, fine: L.fine, seed, y, put, W, H, ix0, iz0, px, py, pz, past, gx, gz, edge, built: (a, b) => cell(a, b) === 1 && keep[b * W + a] === 1 && own(nearest[b * W + a]) });
    return;
  }
  const at = (k: number): V3 => [px[k], py[k], pz[k]];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  yield;
  for (let b = 0; b + 1 < H; b++) for (let a = 0; a + 1 < W; a++) {
    if (a === 0 && b % LAND_ROWS === LAND_ROWS - 1) yield;
    const k = b * W + a;
    if (cell(a, b) !== 1 || !keep[k] || !own(nearest[k])) continue;
    const n = (ix0 + a) * 53.1 + (iz0 + b) * 11.3 + seed * 29;
    const k00 = k, k10 = k + 1, k01 = k + W, k11 = k + W + 1;
    const hem = edge[k00] + edge[k10] + edge[k01] + edge[k11] > 0;
    const turf = (i: number, j: number, l: number, salt: number): void => {
      const t = hash(n + salt);
      const base = hem ? (t < 0.5 ? C.side : C.hem) : t < 0.4 ? C.top : t < 0.7 ? C.topLo : C.topHi;
      f.flat(at(i), at(j), at(l), vary(base, 0.06, n + salt + 1));
    };
    const cut = (((ix0 + a + iz0 + b) % 2) + 2) % 2 === 1;
    if (cut) { turf(k00, k01, k11, 0); turf(k00, k11, k10, 1); } else { turf(k00, k01, k10, 0); turf(k01, k11, k10, 1); }
    // What grows in this cell, and the shade under it.
    if (hem || !L.plants.length || hash(n + 5) > L.density) continue;
    const s = 0.3 + hash(n + 6) * 0.4, t = 0.3 + hash(n + 7) * 0.4;
    const far = Math.min(1, past[k] / L.width);
    const size = L.size[0] + (L.size[1] - L.size[0]) * hash(n + 8) * (0.45 + 0.55 * far);
    // The height on the cell's own two triangles.
    const ground = (cs: number, ct: number): V3 => {
      const P = (i: number, w: number): V3 => [px[i] * w, py[i] * w, pz[i] * w];
      const add = (p0: V3, p1: V3, p2: V3): V3 => [p0[0] + p1[0] + p2[0], p0[1] + p1[1] + p2[1], p0[2] + p1[2] + p2[2]];
      if (cut) return ct >= cs ? add(P(k00, 1 - ct), P(k01, ct - cs), P(k11, cs)) : add(P(k00, 1 - cs), P(k11, ct), P(k10, cs - ct));
      return cs + ct <= 1 ? add(P(k00, 1 - cs - ct), P(k10, cs), P(k01, ct)) : add(P(k11, cs + ct - 1), P(k10, 1 - ct), P(k01, 1 - cs));
    };
    const o = ground(s, t);
    const model = L.plants[Math.floor(hash(n + 9) * L.plants.length)];
    q.setFromAxisAngle(up, hash(n + 10) * Math.PI * 2);
    put(model, m.compose(v.set(o[0], o[1] - size * 0.02, o[2]), q, sc.setScalar(size)).clone());
    const r = (size * 0.24) / S, shade = darken(C.topLo, 0.34);
    const cs = s + SHADE[0] * r * 0.6, ct = t + SHADE[1] * r * 0.6;
    const c0 = ground(cs, ct);
    const ring: V3[] = [];
    for (let i = 0; i < 6; i++) {
      const w = (i / 6) * Math.PI * 2;
      const g = ground(cs + Math.cos(w) * r, ct + Math.sin(w) * r * 1.3);
      ring.push([g[0], g[1] + 0.7, g[2]]);
    }
    for (let i = 0; i < 6; i++) f.flat([c0[0], c0[1] + 0.7, c0[2]], ring[(i + 1) % 6], ring[i], shade);
  }
}

/** A model for the land from a builder that draws a thing 100 units tall with its foot at the origin: one unit tall, the dark of its own hollows painted in. */
export function farModel(make: (f: Form) => void): THREE.BufferGeometry {
  const f = new Form();
  make(f);
  f.bake({ cell: 2.5, shadow: 0.25, occlusion: 0.5 });
  const g = f.build();
  g.scale(0.01, 0.01, 0.01);
  // One model serves every level: a level that is put away must leave it be.
  g.userData.shared = true;
  return g;
}

/** A pine of few faces: a trunk and two skirts of needles, the lower the wider. */
export function farPine(look: WoodsLook, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    const s = 100, r = s * (0.2 + hash(seed) * 0.06);
    tube(f, [[0, -2, 0], [0, s * 0.3, 0]], s * 0.035, 3, look.barkLo, { faceted: true });
    const a = vary(look.leaf, 0.12, seed), b = vary(look.leafLo, 0.1, seed + 1);
    lathe(f, [
      { r: 0, y: s * 0.16, c: darken(b, 0.3) },
      { r, y: s * 0.14, c: b, hard: true },
      { r: r * 0.42, y: s * 0.52, c: a, hard: true },
      { r: r * 0.7, y: s * 0.46, c: b, hard: true },
      { r: 0, y: s, c: lighten(look.leafHi, 0.05) },
    ], 5, { turn: seed });
  });
}

/** A round-headed tree of few faces: a trunk and a mass of leaves. */
export function farRound(look: WoodsLook, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    const s = 100, r = s * (0.3 + hash(seed) * 0.08);
    tube(f, [[0, -2, 0], [0, s * 0.5, 0]], s * 0.05, 3, look.barkLo, { faceted: true });
    const leaf = (h: number): RGB => mix(look.leafLo, hash(seed + 2) > 0.5 ? look.leaf : look.leafHi, h * 0.5 + 0.5);
    geo(f, [0, s * 0.68, 0], r, s * 0.34, r, 0, leaf, { yaw: seed });
  });
}

/** A palm of few faces: a bent trunk and a star of leaves. */
export function farPalm(look: WoodsLook, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    const s = 100, a = hash(seed) * Math.PI * 2, bend = s * 0.2;
    const top: V3 = [Math.cos(a) * bend, s, Math.sin(a) * bend];
    tube(f, [[0, -2, 0], [Math.cos(a) * bend * 0.3, s * 0.55, Math.sin(a) * bend * 0.3], top], (t) => s * (0.05 - 0.02 * t), 3, (t) => mix(look.barkLo, look.bark, t), { faceted: true });
    for (let i = 0; i < 5; i++) {
      const b = (i / 5) * Math.PI * 2 + seed, l = s * 0.42, w = l * 0.2;
      const dx = Math.cos(b), dz = Math.sin(b), wx = -dz * w, wz = dx * w;
      const mid: V3 = [top[0] + dx * l * 0.55, top[1] + l * 0.16, top[2] + dz * l * 0.55];
      const tip: V3 = [top[0] + dx * l, top[1] - l * 0.34, top[2] + dz * l];
      f.sheet(top, [mid[0] + wx, mid[1], mid[2] + wz], tip, [mid[0] - wx, mid[1], mid[2] - wz], look.leaf, i % 2 ? look.leafHi : look.leaf, look.leafLo, look.leaf);
    }
  });
}
