import * as THREE from 'three';
import type { Slices } from './rings-steps.ts';
import type { RGB, V3 } from './rings-props.ts';
import { darken, type Form } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { LAND_CELL as S, SHADE, drift, type LandLook } from './gauntlet-land.ts';

/** How land in mid poly is cut, painted and covered. */
export interface FineLand {
  /** Pieces a cell's side is cut in: on the bank by the course, behind it, and from there on. Each a whole number of times the next, or there would be slits where they meet. */
  cut: readonly [number, number, number];
  /** Its colour at a place: how high it stands (0 to 1 and a little over), how steep it is there (0 level), and two slow changes over the ground (0 to 1). */
  paint: (high: number, steep: number, a: number, b: number) => RGB;
  /** How many lesser plants stand round each one near the course, and how many small ones a piece of its first slopes carries, on the average. */
  more?: number; young?: number;
  /** Plants of fewer faces for the land further off, where the haze has begun. Left out, the same grow everywhere. */
  far?: readonly THREE.BufferGeometry[];
  /** Lifts and hollows of its own, in units, by where it is: the crests of dunes, terraces. */
  swell?: (x: number, z: number) => number;
  /** Low things that cover the ground near the course (grass, stones): models one unit across, how many of a near cell's four quarters have one, and how wide one is. */
  cover?: { models: readonly THREE.BufferGeometry[]; share: number; size: readonly [number, number] };
  /** What runs down it to its foot: the share of cells one starts in, how wide it is, and its colours at its middle, along its length, and at its bank. */
  stream?: { share: number; width: readonly [number, number]; middle: (k: number) => RGB; bank: RGB };
}

/** The grid `landSlices` has laid out, for this to draw. */
export interface LandGrid {
  f: Form; L: LandLook; fine: FineLand; seed: number; y: number;
  put: (model: THREE.BufferGeometry, m: THREE.Matrix4) => void;
  W: number; H: number; ix0: number; iz0: number;
  px: Float32Array; py: Float32Array; pz: Float32Array;
  /** How far each corner is past the line the land begins at, and the way out from the course there. */
  past: Float32Array; gx: Float32Array; gz: Float32Array;
  /** The corners laid on the floor. */
  edge: Uint8Array;
  /** Whether a cell of the grid is land this level builds. */
  built: (a: number, b: number) => boolean;
}

/** Rows of cells drawn at a stretch before the work can be left off. */
const ROWS = 2;
/** How far from its edge the land is cut finest, and how far it is cut finer than the rest (u). */
const NEAR = 60, MIDDLE = 150;
/** How far from its edge low things cover it (u). */
const COVERED = 130;
/** How far from its edge its first slopes carry small plants of their own, how tall those are, and how far plants stand in groves (u). */
const YOUNG = 110, YOUNG_SIZE = [15, 34] as const, GROVES = 200;
/** How far from its edge the plants are those of fewer faces, when it has some (u). */
const DISTANT = 130;

/** How much of the curve the ground takes seen from above: with the whole of it, it would fold over itself where its edge is drawn in. */
const BEND = 0.45;

/** A smooth way through four values, from the second to the third. */
const through = (p0: number, p1: number, p2: number, p3: number, t: number): number =>
  0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);

function normal(a: V3, b: V3, c: V3): V3 {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
const blend = (p: V3, wp: number, q: V3, wq: number, r: V3, wr: number): V3 => [p[0] * wp + q[0] * wq + r[0] * wr, p[1] * wp + q[1] * wq + r[1] * wr, p[2] * wp + q[2] * wq + r[2] * wr];

/**
 * The land beside a course in mid poly: one smooth ground through the corners of the grid, cut finer
 * near the course. Where two cells meet, what each draws depends only on the corners of the side they
 * share and on the coarser of the two, so they meet without a gap, also where another level builds one.
 */
export function* fineLand(G: LandGrid): Slices {
  const { f, L, fine, seed, y, W, H, px, py, pz, past, edge } = G;
  const known = (a: number, b: number): boolean => a >= 0 && b >= 0 && a < W && b < H && past[b * W + a] >= 0;
  const V = [px, py, pz] as const;
  /** A row of the grid at `s` of the way from corner `a` to the next, or null where the land does not reach. */
  const row = (a: number, b: number, s: number): V3 | null => {
    if (s >= 1) { a += 1; s = 0; }
    if (!known(a, b)) return null;
    const k = b * W + a;
    if (s <= 0) return [px[k], py[k], pz[k]];
    if (!known(a + 1, b)) return null;
    const before = known(a - 1, b), after = known(a + 2, b), out: V3 = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const v = V[c], p1 = v[k], p2 = v[k + 1];
      out[c] = through(before ? v[k - 1] : 2 * p1 - p2, p1, p2, after ? v[k + 2] : 2 * p2 - p1, s);
      if (c !== 1) out[c] = (p1 + (p2 - p1) * s) * (1 - BEND) + out[c] * BEND;
    }
    return out;
  };
  /** The ground at a place of a cell. */
  const on = (a: number, b: number, s: number, t: number): V3 => {
    const k = b * W + a;
    let p: V3;
    if (t <= 0) p = row(a, b, s)!;
    else if (t >= 1) p = row(a, b + 1, s)!;
    else {
      const p1 = row(a, b, s)!, p2 = row(a, b + 1, s)!, p0 = row(a, b - 1, s), p3 = row(a, b + 2, s);
      p = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        p[c] = through(p0 ? p0[c] : 2 * p1[c] - p2[c], p1[c], p2[c], p3 ? p3[c] : 2 * p2[c] - p1[c], t);
        if (c !== 1) p[c] = (p1[c] + (p2[c] - p1[c]) * t) * (1 - BEND) + p[c] * BEND;
      }
    }
    // Flat on the floor along the land's edge, and never under it.
    const rim = (edge[k] * (1 - s) + edge[k + 1] * s) * (1 - t) + (edge[k + W] * (1 - s) + edge[k + W + 1] * s) * t;
    if (rim >= 0.999) return [p[0], y + 0.3, p[2]];
    return [p[0], Math.max(y + 0.3, p[1] + (fine.swell ? fine.swell(p[0], p[2]) * (1 - rim) : 0)), p[2]];
  };
  const cutOf = (a: number, b: number): number => {
    const k = b * W + a, d = Math.min(past[k], past[k + 1], past[k + W], past[k + W + 1]);
    return fine.cut[d < NEAR ? 0 : d < MIDDLE ? 1 : 2];
  };
  /** A point of a side between two cells: on the straight pieces of the coarser one. */
  const side = (n: number, t: number, at: (t: number) => V3): V3 => {
    const x = t * n, i = Math.min(n - 1, Math.floor(x + 1e-6)), u = x - i, p = at(i / n);
    if (u < 1e-6) return p;
    const q = at((i + 1) / n);
    return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
  };
  const top = L.bank + L.rise;
  const tone = (p: V3, steep: number): RGB => fine.paint((p[1] - y) / top, steep, drift(p[0] / 130, p[2] / 130, seed + 5), drift(p[0] / 37 + 9, p[2] / 37, seed + 6));
  const face = (a: V3, b: V3, c: V3, n: number): void => {
    const up = normal(a, b, c)[1], steep = 1 - Math.abs(up);
    // Where the edge is drawn in, a corner of the grid may come past its neighbour: what is turned over there is turned back, or it would be a hole.
    if (up < 0) [b, c] = [c, b];
    f.flat(a, b, c, vary(tone(a, steep), 0.03, n), vary(tone(b, steep), 0.03, n), vary(tone(c, steep), 0.03, n));
  };
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), nv = new THREE.Vector3(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const starts: [number, number][] = [];

  for (let b = 0; b + 1 < H; b++) for (let a = 0; a + 1 < W; a++) {
    if (a === 0 && b % ROWS === ROWS - 1) yield;
    if (!G.built(a, b)) continue;
    const k = b * W + a, n = (G.ix0 + a) * 53.1 + (G.iz0 + b) * 11.3 + seed * 29, c = cutOf(a, b);
    const beside = (i: number, j: number): number => (known(i, j) && known(i + 1, j) && known(i, j + 1) && known(i + 1, j + 1) ? Math.min(c, cutOf(i, j)) : c);
    const south = beside(a, b - 1), north = beside(a, b + 1), west = beside(a - 1, b), east = beside(a + 1, b);
    const P: V3[] = [];
    for (let j = 0; j <= c; j++) for (let i = 0; i <= c; i++) {
      const s = i / c, t = j / c;
      P.push(j === 0 ? side(south, s, (x) => on(a, b, x, 0)) : j === c ? side(north, s, (x) => on(a, b, x, 1)) : i === 0 ? side(west, t, (x) => on(a, b, 0, x)) : i === c ? side(east, t, (x) => on(a, b, 1, x)) : on(a, b, s, t));
    }
    const corners = (i: number, j: number): [V3, V3, V3, V3] => [P[j * (c + 1) + i], P[j * (c + 1) + i + 1], P[(j + 1) * (c + 1) + i], P[(j + 1) * (c + 1) + i + 1]];
    const turned = (i: number, j: number): boolean => ((((G.ix0 + a + G.iz0 + b) * c + i + j) % 2) + 2) % 2 === 1;
    for (let j = 0; j < c; j++) for (let i = 0; i < c; i++) {
      const [k00, k10, k01, k11] = corners(i, j), h = n + j * 7.3 + i * 3.1;
      if (turned(i, j)) { face(k00, k01, k11, h); face(k00, k11, k10, h + 1); } else { face(k00, k01, k10, h); face(k01, k11, k10, h + 1); }
    }
    /** A place on the faces just drawn, and the way up from it. */
    const ground = (s: number, t: number): { p: V3; n: V3 } => {
      const x = Math.max(0, Math.min(c - 1e-6, s * c)), z = Math.max(0, Math.min(c - 1e-6, t * c)), i = Math.floor(x), j = Math.floor(z), cs = x - i, ct = z - j;
      const [k00, k10, k01, k11] = corners(i, j);
      if (turned(i, j)) return ct >= cs ? { p: blend(k00, 1 - ct, k01, ct - cs, k11, cs), n: normal(k00, k01, k11) } : { p: blend(k00, 1 - cs, k11, ct, k10, cs - ct), n: normal(k00, k11, k10) };
      return cs + ct <= 1 ? { p: blend(k00, 1 - cs - ct, k10, cs, k01, ct), n: normal(k00, k01, k10) } : { p: blend(k11, cs + ct - 1, k10, 1 - ct, k01, 1 - cs), n: normal(k01, k11, k10) };
    };
    const hem = edge[k] + edge[k + 1] + edge[k + W] + edge[k + W + 1] > 0;
    if (fine.stream && past[k] > 70 && past[k] < 190 && hash(n + 21) < fine.stream.share) starts.push([a, b]);
    if (fine.cover && past[k] < COVERED) {
      const C = fine.cover;
      for (let i = 0; i < 4; i++) {
        const w = n + 31 + i * 7.9;
        if (hash(w) > C.share) continue;
        const g = ground((i % 2) * 0.5 + 0.1 + hash(w + 1) * 0.3, (i > 1 ? 0.5 : 0) + 0.1 + hash(w + 2) * 0.3);
        // It lies along the slope it is on.
        q.setFromUnitVectors(up, nv.set(g.n[0], g.n[1], g.n[2])).multiply(spin.setFromAxisAngle(up, hash(w + 3) * Math.PI * 2));
        G.put(C.models[Math.floor(hash(w + 4) * C.models.length)], m.compose(v.set(...g.p), q, sc.setScalar(C.size[0] + (C.size[1] - C.size[0]) * hash(w + 5))).clone());
      }
    }
    if (fine.young && past[k] < YOUNG) for (let i = 0; i < 4; i++) {
      const w = n + 83 + i * 6.1;
      if (hash(w) * 4 > fine.young) continue;
      const g = ground((i % 2) * 0.48 + 0.06 + hash(w + 1) * 0.4, (i > 1 ? 0.48 : 0) + 0.06 + hash(w + 2) * 0.4).p, size = YOUNG_SIZE[0] + (YOUNG_SIZE[1] - YOUNG_SIZE[0]) * hash(w + 3);
      // On the land itself, not where it lies out flat on the floor.
      if (g[1] < y + 1.5) continue;
      q.setFromAxisAngle(up, hash(w + 4) * Math.PI * 2);
      G.put(L.plants[Math.floor(hash(w + 5) * L.plants.length)], m.compose(v.set(g[0], g[1] - size * 0.04, g[2]), q, sc.setScalar(size)).clone());
    }
    if (hem || !L.plants.length || hash(n + 5) > L.density) continue;
    const s = 0.3 + hash(n + 6) * 0.4, t = 0.3 + hash(n + 7) * 0.4, far = Math.min(1, past[k] / L.width);
    const size = L.size[0] + (L.size[1] - L.size[0]) * hash(n + 8) * (0.45 + 0.55 * far), o = ground(s, t).p;
    q.setFromAxisAngle(up, hash(n + 10) * Math.PI * 2);
    const kinds = fine.far && past[k] > DISTANT ? fine.far : L.plants;
    G.put(kinds[Math.floor(hash(n + 9) * kinds.length)], m.compose(v.set(o[0], o[1] - size * 0.02, o[2]), q, sc.setScalar(size)).clone());
    // Lesser ones beside it, each kept inside its own piece of land, so none comes nearer the course than that.
    if (past[k] < (fine.far ? DISTANT : GROVES)) for (let i = 0; i < 3; i++) {
      const w = n + 61 + i * 5.3;
      if (hash(w) * 3 > (fine.more ?? 0)) continue;
      const turn = (i + hash(w + 1) * 0.7) * 2.1, away = 0.2 + hash(w + 2) * 0.14, less = size * (0.42 + hash(w + 3) * 0.3);
      const at = ground(Math.max(0.1, Math.min(0.9, s + Math.cos(turn) * away)), Math.max(0.1, Math.min(0.9, t + Math.sin(turn) * away))).p;
      q.setFromAxisAngle(up, hash(w + 4) * Math.PI * 2);
      G.put(L.plants[Math.floor(hash(w + 5) * L.plants.length)], m.compose(v.set(at[0], at[1] - less * 0.03, at[2]), q, sc.setScalar(less)).clone());
    }
    // The shade under it, darkest at its middle.
    const r = (size * 0.24) / S, cs = s + SHADE[0] * r * 0.6, ct = t + SHADE[1] * r * 0.6, mid = ground(cs, ct).p, ring: V3[] = [];
    for (let i = 0; i < 8; i++) {
      const w = (i / 8) * Math.PI * 2, g = ground(cs + Math.cos(w) * r, ct + Math.sin(w) * r * 1.3).p;
      ring.push([g[0], g[1] + 0.8, g[2]]);
    }
    const dark = darken(tone(mid, 0), 0.5), light = darken(tone(mid, 0), 0.12);
    for (let i = 0; i < 8; i++) f.flat([mid[0], mid[1] + 1.1, mid[2]], ring[(i + 1) % 8], ring[i], dark, light, light);
  }
  if (fine.stream) { yield; streams(G, fine.stream, starts, on); }
}

/** Streams: each goes the way the land falls toward the course, wandering, and widens as it goes. */
function streams(G: LandGrid, look: NonNullable<FineLand['stream']>, starts: readonly [number, number][], on: (a: number, b: number, s: number, t: number) => V3): void {
  const { f, W, H, y, seed } = G;
  for (const [a0, b0] of starts) {
    const way: V3[] = [];
    let ga = a0 + 0.5, gb = b0 + 0.5;
    for (let i = 0; i < 26; i++) {
      const a = Math.floor(ga), b = Math.floor(gb);
      if (a < 0 || b < 0 || a + 1 >= W || b + 1 >= H || !G.built(a, b)) break;
      const p = on(a, b, ga - a, gb - b);
      way.push(p);
      if (p[1] < y + 1.2) break;
      const k = b * W + a, turn = (drift(p[0] / 45, p[2] / 45, seed + 8) - 0.5) * 2.6, cs = Math.cos(turn), sn = Math.sin(turn);
      ga += (-G.gx[k] * cs + G.gz[k] * sn) * 0.2;
      gb += (-G.gx[k] * sn - G.gz[k] * cs) * 0.2;
    }
    if (way.length < 6) continue;
    const last = way.length - 1, lines: V3[][] = [[], [], [], []];
    way.forEach((p, i) => {
      const p0 = way[Math.max(0, i - 1)], p1 = way[Math.min(last, i + 1)], l = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) || 1, k = i / last;
      const w = (look.width[0] + (look.width[1] - look.width[0]) * k) * (0.8 + 0.4 * hash(i * 3.3 + a0)) * Math.min(1, 0.25 + k * 4), nx = -(p1[2] - p0[2]) / l, nz = (p1[0] - p0[0]) / l;
      [-1.7, -1, 1, 1.7].forEach((s, c) => lines[c].push([p[0] + nx * w * s, p[1] + (Math.abs(s) > 1 ? 0.25 : 1.3), p[2] + nz * w * s]));
    });
    // Its faces look up, whichever way it runs.
    const band = (i: number, l: V3[], r: V3[], c0: RGB, c1: RGB): void => {
      if (normal(l[i], l[i + 1], r[i])[1] > 0) { f.flat(l[i], l[i + 1], r[i], c0, c1, c0); f.flat(l[i + 1], r[i + 1], r[i], c1, c1, c0); } else { f.flat(l[i], r[i], l[i + 1], c0, c0, c1); f.flat(l[i + 1], r[i], r[i + 1], c1, c0, c1); }
    };
    for (let i = 0; i < last; i++) {
      band(i, lines[0], lines[1], look.bank, look.bank);
      band(i, lines[1], lines[2], look.middle(i / last), look.middle((i + 1) / last));
      band(i, lines[2], lines[3], look.bank, look.bank);
    }
    // It ends in a round pool where the land runs out, lying as the last of its way does.
    const end = way[last], from = way[last - 1], d = Math.hypot(end[0] - from[0], end[2] - from[2]) || 1, fx = (end[0] - from[0]) / d, fz = (end[2] - from[2]) / d, fall = (end[1] - from[1]) / d;
    const r = Math.hypot(lines[2][last][0] - end[0], lines[2][last][2] - end[2]);
    for (const [k, lift, c] of [[1.7, 0.25, look.bank], [1, 1.3, look.middle(1)]] as const) {
      const at = (j: number): V3 => { const w = (j / 6 - 0.5) * Math.PI, a = Math.cos(w) * r * k * 1.3, b = Math.sin(w) * r * k; return [end[0] + fx * a - fz * b, Math.max(y + 0.35, end[1] + lift + fall * a), end[2] + fz * a + fx * b]; };
      for (let j = 0; j < 6; j++) f.flat([end[0], end[1] + lift, end[2]], at(j + 1), at(j), c);
    }
  }
}
