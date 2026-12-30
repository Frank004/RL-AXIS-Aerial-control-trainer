import { mix, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, tube } from './gauntlet-forms.ts';
import { hash, vary, type ChunkLook } from './gauntlet-meadow.ts';
import type { WoodsLook } from './gauntlet-grove.ts';

/**
 * The land beside the course: on each side a bank of earth stands up out of the simulator's floor
 * and turf rolls away from it in hills, planted all over. The floor stays bare under the course;
 * the land is what makes the props on it stand in a country and not on a table.
 */

/** A point of the course in plan, and the unit vector to its left. */
export interface Rail { x: number; z: number; nx: number; nz: number }

/** Something that grows on the land: its foot at (x, y, z), its height `s`. */
export type Plant = (f: Form, x: number, y: number, z: number, s: number, seed: number) => void;

export interface LandLook {
  chunk: ChunkLook;
  /** How far from the course the bank stands, and how much further it wanders. */
  near: number; wander: number;
  /** How far the land runs on from its bank, and how high it has climbed by then. */
  width: number; rise: number;
  /** The height of the bank of earth. */
  bank: number;
  plants: readonly Plant[];
  /** The share of the land's cells that grow something, and the heights of what grows. */
  density: number; size: readonly [number, number];
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
/** A value between 0 and 1 that changes smoothly with `t`. */
function drift(t: number, seed: number): number {
  const i = Math.floor(t), u = smooth(t - i);
  return hash(i + seed * 17.3) * (1 - u) + hash(i + 1 + seed * 17.3) * u;
}
function drift2(a: number, b: number, seed: number): number {
  const i = Math.floor(a), j = Math.floor(b), u = smooth(a - i), v = smooth(b - j);
  const at = (p: number, q: number): number => hash(p * 57.3 + q * 131.9 + seed * 7.7);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

const COLS = [0, 0.05, 0.13, 0.24, 0.38, 0.55, 0.76, 1];

/** The land on one side of `rail` (`side` 1 is its left), standing on the floor at `y`. */
export function land(f: Form, rail: readonly Rail[], side: 1 | -1, y: number, L: LandLook, seed: number): void {
  const C = L.chunk, rows = rail.length, cols = COLS.length;
  const grid: V3[][] = [];
  const foot: V3[] = [];
  for (let i = 0; i < rows; i++) {
    const r = rail[i];
    const tx = -r.nz, tz = r.nx;
    const edge = L.near + L.wander * drift(i * 0.31, seed);
    const row: V3[] = [];
    for (let j = 0; j < cols; j++) {
      const n = i * 31 + j * 7 + seed * 101;
      const gap = (COLS[Math.min(j + 1, cols - 1)] - COLS[Math.max(j - 1, 0)]) * 0.5 * L.width;
      const d = COLS[j] * L.width + (j > 0 && j < cols - 1 ? (hash(n) - 0.5) * gap * 0.5 : 0);
      const along = j > 0 ? (hash(n + 3) - 0.5) * 14 : (hash(n + 3) - 0.5) * 6;
      const lat = (edge + d) * side;
      const u = COLS[j];
      const h = j === 0
        ? L.bank * (0.75 + 0.5 * hash(n + 5))
        : L.bank + L.rise * (Math.pow(u, 0.85) * (0.35 + 0.95 * drift2(i * 0.27, j * 0.55, seed)) + 0.22 * (drift2(i * 0.6 + 40, j * 0.9, seed + 3) - 0.35) * Math.min(1, u * 4));
      row.push([r.x + r.nx * lat + tx * along, y + Math.max(L.bank * 0.6, h), r.z + r.nz * lat + tz * along]);
    }
    grid.push(row);
    const out = (edge - 5 - hash(i + seed) * 5) * side;
    foot.push([r.x + r.nx * out, y - 0.5, r.z + r.nz * out]);
  }
  const turf = (a: V3, b: V3, c: V3, n: number): void => {
    const k = hash(n);
    const base = k < 0.4 ? C.top : k < 0.7 ? C.topLo : C.topHi;
    f.flat(a, b, c, vary(base, 0.06, n + 1));
  };
  for (let i = 0; i + 1 < rows; i++) {
    const a = grid[i], b = grid[i + 1];
    // The bank: earth below, a hem of turf hanging over it.
    const e0 = vary(C.earth[(i + seed) % C.earth.length], 0.1, i), e1 = vary(C.earth[(i + seed + 2) % C.earth.length], 0.1, i + 9);
    const m0: V3 = [(foot[i][0] + a[0][0]) / 2, y + (a[0][1] - y) * 0.55, (foot[i][2] + a[0][2]) / 2];
    const m1: V3 = [(foot[i + 1][0] + b[0][0]) / 2, y + (b[0][1] - y) * 0.55, (foot[i + 1][2] + b[0][2]) / 2];
    const wall = (p: V3, q: V3, r: V3, s: V3, c: RGB): void => { if (side > 0) f.quad(p, q, r, s, c); else f.quad(s, r, q, p, c); };
    wall(foot[i], m0, m1, foot[i + 1], darken(e0, 0.15));
    wall(m0, a[0], b[0], m1, i % 3 === 0 ? mix(e1, C.pebble, 0.5) : e1);
    for (let j = 0; j + 1 < cols; j++) {
      const n = i * 53 + j * 11 + seed * 29;
      const p = a[j], q = a[j + 1], r = b[j + 1], s = b[j];
      const hem = j === 0;
      // Two triangles a cell, cut one way and the other turn about, wound to face up on either side.
      const face = (a0: V3, b0: V3, c0: V3, k: number): void => {
        const [x, y2, z] = side > 0 ? [a0, b0, c0] : [a0, c0, b0];
        if (hem) f.flat(x, y2, z, C.side); else turf(x, y2, z, k);
      };
      if ((i + j) % 2) { face(p, s, r, n); face(p, r, q, n + 1); } else { face(p, s, q, n); face(s, r, q, n + 1); }
      // What grows in this cell.
      if (j < 1 || !L.plants.length) continue;
      const count = j < 3 ? 1 : 2;
      for (let k = 0; k < count; k++) {
        const m = n * 3 + k * 977;
        if (hash(m) > L.density) continue;
        const u = 0.15 + hash(m + 1) * 0.7, v = 0.15 + hash(m + 2) * 0.7;
        const at = (c: number): number => (p[c] * (1 - u) + q[c] * u) * (1 - v) + (s[c] * (1 - u) + r[c] * u) * v;
        const size = L.size[0] + (L.size[1] - L.size[0]) * hash(m + 3) * (0.5 + 0.5 * COLS[j + 1]);
        L.plants[Math.floor(hash(m + 4) * L.plants.length)](f, at(0), at(1) - 1.5, at(2), size, m);
      }
    }
  }
}

/** A pine of few faces for the land: a trunk and three skirts of needles, each wider than the one above. */
export const farPine = (look: WoodsLook): Plant => (f, x, y, z, s, seed) => {
  const r = s * (0.2 + hash(seed) * 0.06);
  const lean = (hash(seed + 1) - 0.5) * 0.08 * s;
  tube(f, [[x, y - 2, z], [x + lean * 0.3, y + s * 0.3, z]], s * 0.035, 4, look.barkLo, { faceted: true });
  const a = vary(look.leaf, 0.12, seed), b = vary(look.leafLo, 0.1, seed + 1);
  lathe(f, [
    { r: 0, y: s * 0.16, c: darken(b, 0.3) },
    { r: r, y: s * 0.14, c: b, hard: true },
    { r: r * 0.5, y: s * 0.42, c: a, hard: true },
    { r: r * 0.8, y: s * 0.38, c: b, hard: true },
    { r: r * 0.34, y: s * 0.68, c: a, hard: true },
    { r: r * 0.56, y: s * 0.64, c: a, hard: true },
    { r: 0, y: s, c: lighten(look.leafHi, 0.05) },
  ], 6, { o: [x + lean * 0.3, y, z], turn: seed });
};

/** A round-headed tree of few faces for the land: a trunk and one or two masses of leaves. */
export const farRound = (look: WoodsLook): Plant => (f, x, y, z, s, seed) => {
  const r = s * (0.3 + hash(seed) * 0.08);
  tube(f, [[x, y - 2, z], [x, y + s * 0.5, z]], s * 0.05, 4, look.barkLo, { faceted: true });
  const leaf = (h: number): RGB => mix(look.leafLo, hash(seed + 2) > 0.5 ? look.leaf : look.leafHi, h * 0.5 + 0.5);
  geo(f, [x, y + s * 0.68, z], r, s * 0.34, r, 0, leaf, { yaw: seed });
  if (hash(seed + 3) > 0.5) geo(f, [x + r * 0.6, y + s * 0.5, z + r * 0.3], r * 0.6, s * 0.2, r * 0.6, 0, leaf, { yaw: seed * 2 });
};

/** A palm of few faces for the land: a bent trunk and a star of leaves. */
export const farPalm = (look: WoodsLook): Plant => (f, x, y, z, s, seed) => {
  const a = hash(seed) * Math.PI * 2, bend = s * 0.2;
  const top: V3 = [x + Math.cos(a) * bend, y + s, z + Math.sin(a) * bend];
  tube(f, [[x, y - 2, z], [x + Math.cos(a) * bend * 0.3, y + s * 0.55, z + Math.sin(a) * bend * 0.3], top], (t) => s * (0.05 - 0.02 * t), 4, (t) => mix(look.barkLo, look.bark, t), { faceted: true });
  for (let i = 0; i < 6; i++) {
    const b = (i / 6) * Math.PI * 2 + seed, l = s * 0.42, w = l * 0.2;
    const dx = Math.cos(b), dz = Math.sin(b), px = -dz * w, pz = dx * w;
    const mid: V3 = [top[0] + dx * l * 0.55, top[1] + l * 0.16, top[2] + dz * l * 0.55];
    const tip: V3 = [top[0] + dx * l, top[1] - l * 0.34, top[2] + dz * l];
    f.sheet(top, [mid[0] + px, mid[1], mid[2] + pz], tip, [mid[0] - px, mid[1], mid[2] - pz], look.leaf, i % 2 ? look.leafHi : look.leaf, look.leafLo, look.leaf);
  }
};

/** A straight course along +z, for a composition: its rail from `z0` to `z1`. */
export function straightRail(z0: number, z1: number, step = 34): Rail[] {
  const out: Rail[] = [];
  for (let z = z0; z <= z1; z += step) out.push({ x: 0, z, nx: 1, nz: 0 });
  return out;
}
