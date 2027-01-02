import type * as THREE from 'three';
import { mix, type RGB, type V3 } from './rings-props.ts';
import { darken, frond, geo, lathe, tube, type Form } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { TAU } from './fine-base.ts';

/** Shapes of the mid poly scenery that more than one of its parts uses. */

export const smooth = (t: number): number => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** A value from 0 to 1 that changes smoothly round a circle: `n` bumps in a whole turn, `a` in turns. */
export function roundNoise(a: number, n: number, seed: number): number {
  const x = (((a % 1) + 1) % 1) * n, i = Math.floor(x), u = smooth(x - i);
  return hash(seed + (i % n) * 7.13) * (1 - u) + hash(seed + ((i + 1) % n) * 7.13) * u;
}

/** The same with a crest at its middle: sharp ridges with round hollows between them. */
export const roundRidge = (a: number, n: number, seed: number): number => 1 - Math.abs(roundNoise(a, n, seed) * 2 - 1);

/**
 * A closed side: rings of points one over the other, each running the same way round. Things can be
 * laid on it (`ribbon`): a stream of lava, a seam of crystal, that keep to its faces.
 */
export class Skin {
  readonly rings: V3[][] = [];
  constructor(readonly rows: number, readonly sides: number, at: (turn: number, t: number, row: number) => V3, private readonly stagger = true) {
    for (let j = 0; j <= rows; j++) {
      const ring: V3[] = [];
      for (let i = 0; i < sides; i++) ring.push(at(((i + (stagger && j % 2 ? 0.5 : 0)) / sides) % 1, j / rows, j));
      this.rings.push(ring);
    }
  }

  /** A point on its faces: `turn` of the way round and `t` of the way up, `out` times as far from the axis. */
  at(turn: number, t: number, out = 1): V3 {
    const y = Math.max(0, Math.min(this.rows - 1e-6, t * this.rows)), j = Math.floor(y), v = y - j;
    const on = (row: number): V3 => {
      const x = ((((turn % 1) + 1) % 1) * this.sides - (this.stagger && row % 2 ? 0.5 : 0) + this.sides) % this.sides;
      const i = Math.floor(x), u = x - i, p = this.rings[row][i % this.sides], q = this.rings[row][(i + 1) % this.sides];
      return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
    };
    const a = on(j), b = on(j + 1);
    return [(a[0] + (b[0] - a[0]) * v) * out, a[1] + (b[1] - a[1]) * v, (a[2] + (b[2] - a[2]) * v) * out];
  }

  /** Draws it. `color` is given the way round, the way up, and a number of the face's own. `whole` paints each face one colour, so what lies on it ends at an edge. */
  draw(f: Form, color: (turn: number, t: number, n: number) => RGB, whole = false): void {
    const n = this.sides;
    for (let j = 0; j < this.rows; j++) for (let i = 0; i < n; i++) {
      const lo = this.rings[j], hi = this.rings[j + 1], k = (i + 1) % n, odd = this.stagger && j % 2 === 1;
      const u0 = (i + (odd ? 0.5 : 0)) / n, u1 = u0 + 1 / n, h0 = (i + (this.stagger && !odd ? 0.5 : 0)) / n, h1 = h0 + 1 / n;
      const t0 = j / this.rows, t1 = (j + 1) / this.rows, face = j * n * 2 + i * 2;
      const um = (u0 + u1 + h0 + h1) / 4, tm = [(t0 * 2 + t1) / 3, (t0 + t1 * 2) / 3];
      const faces = whole ? [color(um, tm[0], face), color(um, tm[1], face + 1)] : null;
      const c = (u: number, t: number, s: number): RGB => (faces ? faces[s] : color(u, t, face + s));
      // Where the rows are set half a side apart the faces are all alike, with no long diagonal running up the side.
      if (odd) {
        f.flat(lo[i], hi[k], lo[k], c(u0, t0, 0), c(h1, t1, 0), c(u1, t0, 0));
        f.flat(lo[i], hi[i], hi[k], c(u0, t0, 1), c(h0, t1, 1), c(h1, t1, 1));
      } else {
        f.flat(lo[i], hi[i], lo[k], c(u0, t0, 0), c(h0, t1, 0), c(u1, t0, 0));
        f.flat(lo[k], hi[i], hi[k], c(u1, t0, 1), c(h0, t1, 1), c(h1, t1, 1));
      }
    }
  }

  /** A band laid along its faces through `path` (way round, way up), `wide` of a turn to each side of it. */
  ribbon(f: Form, path: readonly (readonly [number, number])[], wide: (k: number) => number, color: (k: number) => RGB, out = 1.012): void {
    const n = path.length - 1;
    for (let i = 0; i < n; i++) {
      const [u0, t0] = path[i], [u1, t1] = path[i + 1], w0 = wide(i / n), w1 = wide((i + 1) / n), c0 = color(i / n), c1 = color((i + 1) / n);
      const a = this.at(u0 - w0, t0, out), b = this.at(u0 + w0, t0, out), c = this.at(u1 + w1, t1, out), d = this.at(u1 - w1, t1, out);
      // Seen from outside whichever way the path runs.
      if (t1 >= t0) { f.flat(a, d, c, c0, c1, c1); f.flat(a, c, b, c0, c1, c0); } else { f.flat(a, c, d, c0, c1, c1); f.flat(a, b, c, c0, c0, c1); }
    }
  }
}

/** A way down a side from `from` to `to` that wanders as it goes, in `steps`. */
export function wander(turn: number, from: number, to: number, steps: number, sway: number, seed: number): [number, number][] {
  const out: [number, number][] = [];
  let u = turn;
  for (let i = 0; i <= steps; i++) {
    out.push([u, from + (to - from) * (i / steps)]);
    u += (hash(seed + i * 3.7) - 0.5) * sway;
  }
  return out;
}

/** A tuft of `n` leaves standing out from a point: three faces a leaf, closed but for the foot it has in the ground. */
export function tuft(f: Form, x: number, y: number, z: number, h: number, color: RGB, seed: number, n = 6): void {
  const tip = mix(color, [1, 1, 1], 0.16), foot = mix(color, [0, 0, 0], 0.45);
  for (let i = 0; i < n; i++) {
    const a = ((i + hash(seed + i * 2.3) * 0.8) / n) * TAU, l = h * (0.55 + hash(seed + i * 3.1) * 0.5), out = l * (0.25 + hash(seed + i * 4.7) * 0.5), w = h * 0.075;
    const c = Math.cos(a), s = Math.sin(a), p: V3[] = [0, 1, 2].map((k) => { const b = a + (k / 3) * TAU; return [x + c * h * 0.06 + Math.cos(b) * w, y - h * 0.05, z + s * h * 0.06 + Math.sin(b) * w]; });
    const top: V3 = [x + c * out, y + l, z + s * out];
    for (let k = 0; k < 3; k++) f.flat(p[k], top, p[(k + 1) % 3], foot, tip, foot);
  }
}

/** A hexagonal column of cooled rock from `y0` up to `h`, its top a little tilted. `side` colours its faces, `cap` its top. */
export function prism(f: Form, x: number, z: number, r: number, y0: number, h: number, seed: number, side: (k: number, top: boolean) => RGB, cap: RGB, sides = 6): void {
  const tilt = r * 0.35, turn = hash(seed) * TAU, lean = hash(seed + 1) * TAU;
  const lo: V3[] = [], hi: V3[] = [];
  for (let i = 0; i < sides; i++) {
    const a = turn + (i / sides) * TAU, c = Math.cos(a), s = Math.sin(a), k = 0.9 + hash(seed + i * 2.3) * 0.2;
    lo.push([x + c * r * k * 1.06, y0, z + s * r * k * 1.06]);
    hi.push([x + c * r * k, h + Math.cos(a - lean) * tilt, z + s * r * k]);
  }
  for (let i = 0; i < sides; i++) {
    const k = (i + 1) % sides, a = side(i, false), b = side(i, true);
    f.quad(lo[i], hi[i], hi[k], lo[k], a, b, b, a);
    f.flat([x, h, z], hi[k], hi[i], vary(mix(cap, b, 0.15), 0.06, seed + i));
  }
}

export interface PeakLook {
  /** Where it stands, how wide its foot is and how high it rises. */
  o: V3; r: number; h: number;
  sides: number; rows: number;
  /** How many spurs run down it, how deep the gullies between them are, and how hollow its slopes (1 straight). */
  ridges: number; worn?: number; power?: number;
  seed: number;
  /** Which way its top leans, and how far. */
  lean?: readonly [number, number];
}
/** A mountain of rock or ice: spurs that come down from a broken top, with gullies worn between them. */
export function peak(L: PeakLook): Skin {
  const worn = L.worn ?? 0.34, power = L.power ?? 1.25, [lx, lz] = L.lean ?? [0, 0];
  return new Skin(L.rows, L.sides, (u, t, row) => {
    const a = u * TAU, ridge = roundRidge(u, L.ridges, L.seed), mid = Math.sin(Math.min(1, t * 1.1) * Math.PI);
    const r = row === L.rows ? 0 : L.r * (1 - t) ** power * (1 - (worn * mid + 0.06) * (1 - ridge)) * (0.93 + 0.14 * hash(L.seed + row * 3.1 + Math.round(u * L.sides * 2) * 1.7));
    const y = row === 0 ? -1.5 : L.h * (t + (ridge - 0.5) * 0.07 * mid);
    return [L.o[0] + Math.cos(a) * r + lx * t * t, L.o[1] + y, L.o[2] + Math.sin(a) * r + lz * t * t];
  });
}

/** What a conifer is painted with: its needles in shade and in light, what lies on them (snow) from the middle of a skirt up, and its bark. */
export interface NeedleLook { lo: RGB; hi: RGB; top: RGB; bark: RGB }
/** A conifer 100 tall for the land by the course: skirts with a jagged hem, each closed underneath and drawn up into the next. */
export function conifer(f: Form, L: NeedleLook, seed: number, o: { tiers?: number; sides?: number; wide?: number } = {}): void {
  const tiers = o.tiers ?? 4, sides = o.sides ?? 7, wide = (o.wide ?? 23) * (0.9 + hash(seed) * 0.25);
  tube(f, [[0, -3, 0], [0, 26, 0]], (t) => 3.6 - t, 4, L.bark, { faceted: true });
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1), y = 10 + k * 56, r = wide * (1 - 0.64 * k), th = 42 - 10 * k, turn = seed + i * 0.5;
    const short = (a: number): boolean => Math.round(((a - turn) / TAU) * sides) % 2 === 1;
    const lo = vary(L.lo, 0.1, seed + i), hi = vary(mix(L.hi, L.top, k * 0.35), 0.06, seed + i * 3);
    lathe(f, [
      { r: 0, y: th * 0.24, c: mix(lo, [0, 0, 0], 0.45) },
      { r, y: 0, c: lo, hard: true },
      { r: r * 0.44, y: th * 0.5, c: hi, hard: true },
      { r: 0, y: i === tiers - 1 ? 100 - y : th, c: L.top },
    ], sides, { o: [0, y, 0], turn, faceted: true, shape: (a, _y, j) => (j === 1 && short(a) ? 0.68 : 1), rise: (a, j) => (j === 1 && short(a) ? th * 0.13 : 0) });
  }
}

/** A tree with a round head 100 tall: a trunk that forks, and a crown of lumps of leaves set round one another. */
export function broadleaf(f: Form, L: NeedleLook, seed: number, o: { lumps?: number; flat?: number; wide?: number; few?: boolean } = {}): void {
  const a = hash(seed) * TAU, fork: V3 = [Math.cos(a) * 7, 48, Math.sin(a) * 7], lumps = o.lumps ?? 4, flat = o.flat ?? 0.8, wide = o.wide ?? 1;
  tube(f, [[0, -3, 0], [fork[0] * 0.3, 24, fork[2] * 0.3], fork], (t) => 5.6 - 2.6 * t, 5, (t) => mix(mix(L.bark, [0, 0, 0], 0.35), L.bark, t), { faceted: true });
  for (let i = 0; i < lumps; i++) {
    const b = a + (i / Math.max(1, lumps - 1)) * TAU, top = i === 0, d = top ? 0 : (19 + hash(seed + i) * 6) * wide, r = (top ? 25 : 15 + hash(seed + i * 3) * 6) * (0.5 + wide * 0.5);
    const c: V3 = [fork[0] + Math.cos(b) * d, top ? 100 - r * flat : 60 + hash(seed + i * 5) * 12, fork[2] + Math.sin(b) * d];
    if (!top) tube(f, [fork, [c[0], c[1] - r * flat * 0.5, c[2]]], (t) => 2.6 - 1.2 * t, 3, L.bark, { faceted: true });
    const tone = 0.45 + hash(seed + i * 7) * 0.55;
    geo(f, c, r, r * flat, r, top && !o.few ? 1 : 0, (v) => (v > 0.2 ? mix(L.hi, L.top, (v - 0.2) * tone) : mix(L.lo, L.hi, Math.max(0, v * 0.5 + 0.55) * tone)), { yaw: seed + i * 1.3, rough: 0.16 });
  }
}

export interface PalmLook { lo: RGB; hi: RGB; old: RGB; bark: RGB; barkLo: RGB; nut: RGB }
/** A palm 100 tall: a ringed trunk that bends, a cluster of nuts, and a full crown: leaves that arch over and a skirt of older ones hanging under them. */
export function fullPalm(f: Form, L: PalmLook, seed: number, leaves: number): void {
  const a = hash(seed) * TAU, bend = 16 + hash(seed + 1) * 14, at = (t: number): V3 => [Math.cos(a) * bend * t * t, -2 + 84 * t, Math.sin(a) * bend * t * t], top = at(1);
  tube(f, Array.from({ length: 9 }, (_, i) => at(i / 8)), (t) => 5.2 * (t < 0.01 ? 1.6 : 1 - 0.5 * t), 6, (t) => (Math.round(t * 8) % 2 ? L.bark : L.barkLo), { faceted: true });
  for (let i = 0; i < 3; i++) { const w = i * 2.1 + seed; geo(f, [top[0] + Math.cos(w) * 3.4, top[1] - 3, top[2] + Math.sin(w) * 3.4], 3.3, 3.6, 3.3, 0, () => L.nut, { yaw: w }); }
  const lower = Math.round(leaves * 0.7);
  for (let i = 0; i < lower; i++) frond(f, [top[0], top[1] - 1.5, top[2]], ((i + 0.5) / lower) * TAU + hash(seed + i * 3) * 0.4, 31 + hash(seed + i * 5) * 7, 12, 2 + hash(seed + i * 11) * 3, 30 + hash(seed + i * 13) * 8, mix(L.old, L.hi, hash(seed + i * 7) * 0.3), darken(L.lo, 0.2), 3);
  for (let i = 0; i < leaves; i++) frond(f, top, (i / leaves) * TAU + hash(seed + i * 4) * 0.4, 40 + hash(seed + i * 6) * 9, 14, 10 + hash(seed + i * 12) * 9, 15 + hash(seed + i * 14) * 13, mix(L.lo, L.hi, 0.5 + hash(seed + i * 8) * 0.5), L.lo, 4);
}

/** Stones scattered on a patch of ground ten across: `n` of them, the biggest `big` across. */
export function pebbles(f: Form, n: number, big: number, seed: number, lo: RGB, hi: RGB, cap?: RGB): void {
  for (let i = 0; i < n; i++) {
    const a = hash(seed + i) * TAU, d = 1.5 + hash(seed + i * 3) * 6.5, r = big * (0.35 + hash(seed + i * 5) * 0.65);
    geo(f, [Math.cos(a) * d, r * 0.3, Math.sin(a) * d], r, r * 0.72, r * 0.9, 0, (h) => (cap && h > 0.45 ? cap : mix(lo, hi, 0.5 + h * 0.4)), { yaw: a, from: -0.5, rough: 0.2 });
  }
}

export interface CliffLook {
  o: V3; r: number; h: number; sides: number; beds: number; seed: number;
  /** How wide its top is against its foot, how far it steps in at each ledge, and how deep the clefts down it are. */
  top: number; ledge?: number; cleft?: number;
  /** A bed's rock, by its number and the side it is on; `deep` in a cleft or right under a ledge. */
  wall: (bed: number, side: number, deep: boolean) => RGB;
  /** What lies on its ledges and its top. */
  lie: (bed: number, side: number) => RGB;
  /** The radius there is at a height from 0 to 1, in place of a straight side. */
  slim?: (t: number) => number;
  lean?: readonly [number, number];
}
/** A cliff that stands by itself: beds of rock of unlike height, each a sheer wall with a ledge over it, split by clefts that run from bed to bed. */
export function cliff(f: Form, L: CliffLook): Skin {
  const { sides, beds, seed } = L, ledge = L.ledge ?? 0.1, cleft = L.cleft ?? 0.16, [lx, lz] = L.lean ?? [0, 0];
  const marks = [0];
  for (let b = 0; b < beds; b++) marks.push(marks[b] + 0.45 + hash(seed + b * 4.3));
  const all = marks[beds], slim = L.slim ?? ((t: number) => 1 - (1 - L.top) * t);
  const side = (u: number): number => Math.round(u * sides) % sides;
  const skin = new Skin(beds * 2 - 1, sides, (u, _t, row) => {
    // Rows go in pairs: the foot of a wall, and its top, where the next one stands further in.
    const b = Math.floor(row / 2), up = row % 2 === 1, i = side(u), a = (i + (hash(seed + i * 2.9) - 0.5) * 0.45) / sides * TAU;
    const y = marks[b + (up ? 1 : 0)] / all, uneven = row === 0 || row === beds * 2 - 1 ? 0 : (hash(seed + i * 1.7 + marks[b + (up ? 1 : 0)] * 9) - 0.5) * (0.5 / beds);
    const k = L.r * slim(marks[b] / all) * (up ? 0.97 : 1 + (row === 0 ? 0.06 : 0)) * (1 - cleft * hash(seed + i * 5.1)) * (1 - ledge * hash(seed + b * 3.7 + i * 2.3));
    return [L.o[0] + Math.cos(a) * k + lx * y, L.o[1] + (row === 0 ? -1.5 : (y + uneven) * L.h), L.o[2] + Math.sin(a) * k + lz * y];
  }, false);
  const deep = (i: number): boolean => hash(seed + i * 5.1) > 0.62;
  skin.draw(f, (u, t, n) => {
    const row = Math.floor(t * (beds * 2 - 1)), b = Math.floor(row / 2), i = Math.floor(u * sides) % sides;
    return vary(row % 2 ? L.lie(b, i) : L.wall(b, i, deep(i)), 0.06, seed + n);
  }, true);
  const ring = skin.rings[beds * 2 - 1], mid: V3 = [L.o[0] + lx, L.o[1] + L.h + L.r * 0.13, L.o[2] + lz];
  ring.forEach((p, i) => { const c = vary(L.lie(beds - 1, i), 0.08, seed + i * 3); f.flat(mid, ring[(i + 1) % sides], p, c, c, c); });
  return skin;
}

const kept = new Map<string, THREE.BufferGeometry>();
/** A model more than one part of a map uses, made once: what grows on the land also stands on the islets. */
export function keep(name: string, make: () => THREE.BufferGeometry): () => THREE.BufferGeometry {
  return () => {
    let g = kept.get(name);
    if (!g) kept.set(name, g = make());
    return g;
  };
}
