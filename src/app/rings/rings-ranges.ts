import * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { hash } from './gauntlet-meadow.ts';
import { roundNoise, roundRidge, smooth } from './mid-shapes.ts';
import { drain, type Slices } from './rings-steps.ts';
import { sceneryDetail } from './scenery-detail.ts';
import type { RingsMapId } from '../../core/rings/index.ts';

/**
 * The middle distance of the Fire: a range of mountains with volcanoes alight in it, between the shades on
 * the horizon (rings-backdrop.ts), which stay as they are behind it, and the land beside the course. One mesh
 * carried along with the camera, as the horizon is. It is modelled: crests, spurs and gullies, each face painted
 * by how it is turned to the light, which comes from the left of whoever looks, whichever way that is.
 */

const TAU = Math.PI * 2;
/** Where the foot of everything begins to show and how far up it is whole: it rises out of the haze over the floor. */
const FOOT = 24, RISE = 95;

type Tint = readonly [number, number, number, number];
const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** Triangles with a colour and a strength at every corner, painted over one another in the order they come. */
class Paint {
  readonly pos: number[] = [];
  readonly col: number[] = [];

  tri(a: V3, b: V3, c: V3, ca: Tint, cb: Tint = ca, cc: Tint = ca): void {
    this.pos.push(...a, ...b, ...c);
    this.col.push(...ca, ...cb, ...cc);
  }

  /** A grid of points seen from the middle, its first row the one behind: each face lit by how it is turned, half by itself and half with its neighbours. */
  relief(rows: readonly (readonly V3[])[], closed: boolean, color: (p: V3, i: number, j: number) => RGB, o: { ambient?: number; power?: number; solid?: boolean } = {}): void {
    const m = rows.length, n = rows[0].length, last = closed ? n : n - 1;
    const nor: V3[] = Array.from({ length: m * n }, () => [0, 0, 0]);
    const faces: [number, number, number, V3][] = [];
    const P = (k: number): V3 => rows[Math.floor(k / n)][k % n];
    const face = (a: number, b: number, c: number): void => {
      const p = P(a), q = P(b), r = P(c);
      const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const l = Math.hypot(x, y, z);
      if (l < 1e-9) return;
      // Toward the eye, at the middle.
      const s = (x * p[0] + z * p[2] > 0 ? -1 : 1) / l;
      x *= s; y *= s; z *= s;
      faces.push([a, b, c, [x, y, z]]);
      for (const k of [a, b, c]) { nor[k][0] += x; nor[k][1] += y; nor[k][2] += z; }
    };
    for (let j = 0; j + 1 < m; j++) for (let i = 0; i < last; i++) {
      const k = (i + 1) % n, a = j * n + i, b = j * n + k, c = (j + 1) * n + k, d = (j + 1) * n + i;
      if ((i + j) % 2) { face(a, b, c); face(a, c, d); } else { face(a, b, d); face(b, c, d); }
    }
    for (const v of nor) { const l = Math.hypot(...v) || 1; v[0] /= l; v[1] /= l; v[2] /= l; }
    const ambient = o.ambient ?? 0.2, power = o.power ?? 1.35;
    for (const [a, b, c, fn] of faces) {
      const tint = (k: number): Tint => {
        const p = P(k), v = nor[k], r = Math.hypot(p[0], p[2]) || 1, ix = -p[0] / r, iz = -p[2] / r;
        // From the left, from above and a little from where the eye is.
        const lx = iz * 0.66 + ix * 0.42, ly = 0.58, lz = -ix * 0.66 + iz * 0.42;
        const d = (fn[0] * 0.6 + v[0] * 0.4) * lx + (fn[1] * 0.6 + v[1] * 0.4) * ly + (fn[2] * 0.6 + v[2] * 0.4) * lz;
        const light = ambient + power * Math.pow(clamp(d * 0.5 + 0.5), 3.2), c0 = color(p, k % n, Math.floor(k / n));
        return [c0[0] * light, c0[1] * light, c0[2] * light, o.solid ? 1 : clamp((p[1] - FOOT) / RISE)];
      };
      this.tri(P(a), P(b), P(c), tint(a), tint(b), tint(c));
    }
  }

  /** A soft round blot facing the middle: whole at its heart, gone at its uneven rim. */
  blot(c: V3, r: number, color: RGB, strength: number, seed: number, flat = 1): void {
    const l = Math.hypot(c[0], c[2]) || 1, tx = -c[2] / l, tz = c[0] / l, n = 18;
    const rim = (i: number, out = 1): V3 => {
      const a = (i / n) * TAU, k = r * out * (0.84 + 0.32 * roundNoise(i / n, 6, seed));
      return [c[0] + tx * Math.cos(a) * k, c[1] + Math.sin(a) * k * flat, c[2] + tz * Math.cos(a) * k];
    };
    const heart: Tint = [...color, strength], half: Tint = [...color, strength * 0.36], edge: Tint = [...color, 0];
    for (let i = 0; i < n; i++) {
      const a = rim(i, 0.45), b = rim(i + 1, 0.45), d = rim(i + 1, 1.1), e = rim(i, 1.1);
      this.tri(c, a, b, heart, half, half);
      this.tri(a, e, d, half, edge, edge); this.tri(a, d, b, half, edge, half);
    }
  }
}

interface RangeLook {
  /** How far off its crest stands, and how far its foot comes toward the eye. */
  r: number; depth: number;
  /** Points round the horizon and rows down its side. */
  cols: number; rows: number;
  /** Great peaks in the whole round, how high the lowest and the highest are, and how pointed (1 round hills, 3 needles). */
  peaks: number; h: readonly [number, number]; sharp: number;
  /** How deep the spurs cut, as a share of its height. */
  spur: number;
  low: RGB; high: RGB;
  /** What lies on its heights (snow, moss), from this share of the highest peak up. */
  cap?: { color: RGB; from: number };
  seed: number;
}

/** A range of mountains right round: a broken crest with spurs running down from it. */
function range(p: Paint, L: RangeLook): void {
  // Its mountains, each with a top of its own: great ones and, between them, lesser.
  const tops = Array.from({ length: L.peaks * 2 }, (_, i) => {
    const great = i % 2 === 0, n = L.seed + i * 4.7;
    return { at: (i + (hash(n) - 0.5) * 0.9) / (L.peaks * 2), h: (great ? 0.62 + 0.38 * hash(n + 1) : 0.3 + 0.3 * hash(n + 1)), w: ((great ? 1.5 : 0.95) + 0.5 * hash(n + 2)) / (L.peaks * 2) };
  });
  /** The mountain that stands highest at a place: how high, and how far to one side of its top the place is. */
  const over = (turn: number): { k: number; off: number; i: number } => {
    let best = { k: 0, off: 0, i: 0 };
    tops.forEach((m, i) => {
      let off = turn - m.at;
      off -= Math.round(off);
      const k = m.h * Math.pow(Math.max(0, 1 - Math.abs(off) / m.w), L.sharp);
      if (k > best.k) best = { k, off, i };
    });
    return best;
  };
  const rows: V3[][] = [];
  for (let j = 0; j <= L.rows; j++) {
    const t = j / L.rows, row: V3[] = [];
    for (let i = 0; i < L.cols; i++) {
      const n = L.seed + i * 3.1 + j * 17.7, turn = (i + (j ? (hash(n) - 0.5) * 0.6 : 0)) / L.cols, a = turn * TAU;
      const m = over(turn);
      // The spurs fan out from the top as they come down, with gullies between them.
      const fan = m.i * 3.7 + (m.off * L.peaks * 2) / (0.55 + t * 0.9);
      const spur = 1 - Math.abs((((fan * 2.6 + hash(L.seed + m.i) * 2) % 2) + 2) % 2 - 1);
      const broken = (roundRidge(turn, L.peaks * 7, L.seed + 31) - 0.5) * 0.13 + (roundNoise(turn, L.peaks * 17, L.seed + 57) - 0.5) * 0.07;
      const top = L.h[0] + (L.h[1] - L.h[0]) * Math.max(0, m.k + broken);
      const y = top * (Math.pow(1 - t, 1.15 + (1 - spur) * L.spur * 3) + L.spur * 0.5 * spur * Math.sin(t * Math.PI)) + (j && j < L.rows ? (hash(n + 1) - 0.5) * L.h[1] * 0.025 : 0);
      const r = L.r - L.depth * (t + (spur - 0.5) * 0.5 * Math.sin(t * Math.PI));
      row.push([Math.cos(a) * r, j === L.rows ? 0 : y, Math.sin(a) * r]);
    }
    rows.push(row);
  }
  p.relief(rows, true, (v, i, j) => {
    const k = clamp(v[1] / L.h[1]), base = mix(L.low, L.high, smooth(k * 1.15 + (hash(i * 1.7 + j * 5.3) - 0.5) * 0.16));
    return L.cap ? mix(base, L.cap.color, smooth((k - L.cap.from + (hash(i * 2.9 + j) - 0.5) * 0.12) * 9)) : base;
  });
}

interface VolcanoLook { turn: number; r: number; w: number; h: number; rock: RGB; ash: RGB; hot: RGB; lava: RGB; deep: RGB; smoke: RGB; streams: number; seed: number }

/** A volcano: a cone that steepens to a broken rim, ribbed by gullies, its crater alight, lava running out through a notch and down, and smoke leaning away from it. */
function volcano(p: Paint, L: VolcanoLook): void {
  const a0 = L.turn * TAU, C: V3 = [Math.cos(a0) * L.r, 0, Math.sin(a0) * L.r];
  const T: V3 = [-Math.sin(a0), 0, Math.cos(a0)], I: V3 = [-Math.cos(a0), 0, -Math.sin(a0)];
  const mouth = 0.17, notch = (hash(L.seed) - 0.5) * 0.9;
  /** A point of its side: `b` round it from the one that faces the eye, `t` of the way up. */
  const at = (b: number, t: number, out = 1): V3 => {
    const turn = b / TAU, rib = roundRidge(turn, 17, L.seed + 3) * 0.6 + roundRidge(turn, 7, L.seed + 9) * 0.4;
    const r = L.w * (mouth + (1 - mouth) * Math.pow(1 - t, 1.75)) * (0.9 + 0.2 * rib * (1 - t * 0.55)) * out;
    const rim = smooth((t - 0.86) / 0.14), dip = Math.exp(-(((b - notch) / 0.34) ** 2));
    const y = L.h * (t + rim * ((roundNoise(turn, 9, L.seed + 21) - 0.5) * 0.07 - dip * 0.05));
    return [C[0] + (T[0] * Math.sin(b) + I[0] * Math.cos(b)) * r, y, C[2] + (T[2] * Math.sin(b) + I[2] * Math.cos(b)) * r];
  };
  const mouthAt: V3 = [C[0], L.h * 0.97, C[2]];
  // Behind it: the light of the crater on its own smoke, then the smoke, the farthest first.
  const lean = hash(L.seed + 5) > 0.5 ? 1 : -1, puffs = 9;
  for (let i = puffs - 1; i >= 0; i--) {
    const k = i / (puffs - 1), off = lean * L.w * (0.9 * k * k + 0.1 * k) + (hash(L.seed + i * 3) - 0.5) * L.w * 0.12;
    const c: V3 = [C[0] + T[0] * off, L.h * (1.02 + 0.62 * k), C[2] + T[2] * off];
    p.blot(c, L.w * (0.17 + 0.36 * k), mix(mix(L.smoke, L.deep, 0.55), L.smoke, smooth(k * 2.2)), 0.8 * (1 - k * 0.8), L.seed + i * 11, 0.72);
  }
  p.blot(mouthAt, L.w * 0.52, L.lava, 0.5, L.seed, 0.8);
  // The crater's far wall, seen over the rim where that is low.
  const inner: V3[][] = [0, 1].map((j) => Array.from({ length: 9 }, (_, i) => { const q = at(Math.PI * (0.5 + i / 8), 1, 0.96); return [q[0], q[1] - L.h * (j ? 0.15 : 0.085), q[2]] as V3; }));
  for (let i = 0; i < 8; i++) {
    const top: Tint = [...L.deep, 1], low: Tint = [...L.hot, 1];
    p.tri(inner[0][i], inner[0][i + 1], inner[1][i + 1], top, top, low);
    p.tri(inner[0][i], inner[1][i + 1], inner[1][i], top, low, low);
  }
  // Where the lava runs: out through the notch, the others from lower down.
  const ways = Array.from({ length: L.streams }, (_, s) => {
    const from = s ? 0.66 - s * 0.1 : 1, to = s ? 0.12 + s * 0.06 : 0.1, steps = 11, pts: [number, number][] = [];
    let b = s ? notch + (s % 2 ? 0.5 : -0.55) + (hash(L.seed + s) - 0.5) * 0.3 : notch;
    for (let i = 0; i <= steps; i++) { pts.push([b, from + (to - from) * (i / steps)]); b += (hash(L.seed + s * 13 + i * 2.7) - 0.5) * 0.13; }
    return pts;
  });
  const near = (v: V3, b: number, t: number): number => {
    let g = 0;
    for (const w of ways) for (const [wb, wt] of w) { const d = Math.hypot((b - wb) * (1.25 - t), (t - wt) * 1.3); g = Math.max(g, Math.exp(-((d / 0.085) ** 2))); }
    return v[1] > 0 ? g : 0;
  };
  const cols = 22, tall = 10, span = Math.PI * 0.84;
  const grid = Array.from({ length: tall + 1 }, (_, j) => Array.from({ length: cols + 1 }, (_, i) => at((i / cols - 0.5) * span, Math.pow(1 - j / tall, 0.9))));
  p.relief(grid, false, (v, i, j) => {
    const t = Math.pow(1 - j / tall, 0.9), b = (i / cols - 0.5) * span;
    const rock = mix(mix(L.rock, L.ash, smooth(t * 1.1 + (hash(i * 3.3 + j * 1.9) - 0.5) * 0.3)), L.deep, 0.5 * smooth((t - 0.8) * 5));
    // The rim is lit from inside.
    return mix(rock, L.lava, Math.max(0.5 * near(v, b, t), 0.55 * smooth((t - 0.9) * 10)));
  }, { ambient: 0.24, power: 1.5 });
  for (const way of ways) {
    const n = way.length - 1;
    const edge = (i: number, s: number, wide: number): V3 => { const [b, t] = way[i], w = (0.02 + 0.03 * (i / n)) * wide * (1 + 0.5 * (hash(L.seed + i * 5.1) - 0.5)) / (0.35 + (1 - t)); return at(b + s * w, t, 1.02); };
    for (let i = 0; i < n; i++) {
      const c = (k: number): Tint => { const q = k / n; return [...(q < 0.35 ? mix(L.hot, L.lava, q / 0.35) : mix(L.lava, L.deep, (q - 0.35) / 0.65)), clamp((1 - q) * 4)] as unknown as Tint; };
      const c0 = c(i), c1 = c(i + 1);
      p.tri(edge(i, -1, 1), edge(i, 1, 1), edge(i + 1, 1, 1), c0, c0, c1);
      p.tri(edge(i, -1, 1), edge(i + 1, 1, 1), edge(i + 1, -1, 1), c0, c1, c1);
    }
  }
  p.blot([C[0] + I[0] * L.w * 0.2, L.h * 0.95, C[2] + I[2] * L.w * 0.2], L.w * 0.26, L.hot, 0.34, L.seed + 2, 0.55);
}

type Generated = Exclude<RingsMapId, 'gauntlet'>;

/** Each a piece at a time: a range is a few milliseconds of work. */
const MAKERS: Partial<Record<Generated, (p: Paint) => Slices>> = {
  *fire(p) {
    const hot = rgb(0xffc04a), lava = rgb(0xff5a14), deep = rgb(0xb8240c), smoke = rgb(0x4a2e2a), cone = { rock: rgb(0x43181a), ash: rgb(0x70392e), hot, lava, deep, smoke };
    range(p, { r: 1090, depth: 120, cols: 230, rows: 5, peaks: 12, h: [40, 250], sharp: 1.15, spur: 0.42, low: rgb(0x2c0f0c), high: rgb(0x5e2b20), seed: 3 });
    yield;
    [[0.045, 245, 400, 3, 7], [0.3, 200, 320, 2, 19], [0.55, 260, 420, 3, 29], [0.79, 210, 340, 2, 43]].forEach(([turn, w, h, streams, seed]) => volcano(p, { ...cone, turn, r: 1030, w, h, streams, seed }));
    yield;
    range(p, { r: 960, depth: 80, cols: 200, rows: 4, peaks: 17, h: [24, 120], sharp: 1.2, spur: 0.4, low: rgb(0x190908), high: rgb(0x3a1a14), seed: 11 });
  },
};

/** Whether a map has a middle distance of its own. */
export const hasRanges = (map: RingsMapId): boolean => map !== 'gauntlet' && !!MAKERS[map];

const made = new Map<Generated, THREE.BufferGeometry>();
const making = new Map<Generated, Slices>();

function* make(map: Generated): Slices {
  const p = new Paint();
  yield* MAKERS[map]!(p);
  yield;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(p.col, 4));
  made.set(map, g);
}

/** The making of it as work that can be left off and taken up again; `buildRanges` finishes whatever is left. */
export function* rangesSlices(map: RingsMapId): Slices {
  if (map === 'gauntlet' || sceneryDetail() !== 'mid' || !MAKERS[map] || made.has(map)) return;
  let work = making.get(map);
  if (!work) making.set(map, work = make(map));
  while (!work.next().done) yield;
}

export const RANGES = 'middle-ranges';
/** The middle distance of `map`, to be stood round the camera by `placeBackdrop` in front of its horizon. Its geometry is kept for the session. */
export function buildRanges(map: Generated): THREE.Mesh {
  if (!made.has(map)) drain(make(map));
  const m = new THREE.Mesh(made.get(map)!, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  m.renderOrder = -9; // over the horizon, under everything else
  m.name = RANGES;
  return m;
}
