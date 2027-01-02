import * as THREE from 'three';
import { rgb, type RGB } from './rings-props.ts';
import type { GauntletWorldId } from './gauntlet-worlds.ts';
import type { RingsMapId } from '../../core/rings/index.ts';

/**
 * The far scenery of a world: rows of flat shapes right round the horizon, each fading into the
 * sky at its foot. It is not touched by light or fog and it travels with the camera, so however far
 * the car flies there is still a forest, a range of hills or a line of palms in the distance.
 *
 * Under a bright sky the nearest row is the darkest. Under the dark skies of the generated maps the
 * far rows are the paler ones, as hills are by night, and only the nearest is darker than the sky.
 */

/** A world with a horizon of its own: each of the Gauntlet's four, and each generated map. */
export type HorizonId = GauntletWorldId | `map-${Exclude<RingsMapId, 'gauntlet'>}`;

type Shape = 'peak' | 'pine' | 'round' | 'palm' | 'mesa' | 'spire' | 'cone' | 'stack' | 'pillar';
interface Row {
  r: number; dark: number; count: number; shapes: Shape[]; w: [number, number]; h: [number, number]; ridge: number;
  /** This row's own colour, where the world's one shade will not do. */
  shade?: number;
  /** A row that hangs from this height instead of standing on the floor: a cavern's roof. */
  roof?: number;
  /** In how many bunches its shapes stand, with nothing between one and the next, in place of evenly all round. */
  bunches?: number;
  /** A wall right round, this high, in place of shapes that stand apart: a cavern has no horizon. It is lost in the dark toward its top. */
  wall?: number;
  /** How high its shapes are lost in the dark: they have no top. */
  lost?: number;
}

// The rows stand taller than the land beside the course and are clear at their foot, so they rise out of the haze
// over it: ranges and great trees. What the land hides was never drawn dark, so nothing is left cut in pieces.
const ROWS: Record<HorizonId, { shade: number; glow?: number; low?: boolean; rows: Row[] }> = {
  meadow: { shade: 0x2f8a4a, rows: [
    { r: 1560, dark: 0.3, count: 22, shapes: ['peak', 'round'], w: [190, 340], h: [450, 850], ridge: 330 },
    { r: 1330, dark: 0.5, count: 40, shapes: ['round'], w: [110, 200], h: [380, 620], ridge: 300 },
    { r: 1120, dark: 0.72, count: 64, shapes: ['round', 'round', 'pine'], w: [44, 90], h: [300, 480], ridge: 250 },
  ] },
  grove: { shade: 0x0c3a2c, rows: [
    { r: 1560, dark: 0.34, count: 20, shapes: ['peak'], w: [210, 380], h: [450, 850], ridge: 330 },
    { r: 1330, dark: 0.6, count: 80, shapes: ['pine', 'pine', 'round'], w: [52, 92], h: [380, 620], ridge: 300 },
    { r: 1120, dark: 0.86, count: 110, shapes: ['pine', 'pine', 'pine', 'round'], w: [36, 66], h: [300, 480], ridge: 250 },
  ] },
  jungle: { shade: 0x5a2a14, rows: [
    { r: 1560, dark: 0.3, count: 15, shapes: ['mesa', 'peak'], w: [210, 380], h: [450, 850], ridge: 330 },
    { r: 1330, dark: 0.55, count: 54, shapes: ['round', 'palm'], w: [80, 140], h: [380, 620], ridge: 300 },
    { r: 1120, dark: 0.8, count: 84, shapes: ['palm', 'palm', 'round'], w: [48, 84], h: [300, 480], ridge: 250 },
  ] },
  dream: { shade: 0x8a4aa8, rows: [
    { r: 1560, dark: 0.24, count: 18, shapes: ['round', 'peak'], w: [210, 380], h: [450, 850], ridge: 330 },
    { r: 1330, dark: 0.42, count: 40, shapes: ['round'], w: [120, 210], h: [380, 620], ridge: 300 },
    { r: 1120, dark: 0.6, count: 60, shapes: ['round'], w: [50, 100], h: [300, 480], ridge: 250 },
  ] },
  // The generated maps: night skies, so far ranges a little paler than the sky and a near row darker than it.
  'map-beach': { shade: 0x0a2f48, low: true, rows: [
    { r: 1560, dark: 0.5, count: 12, shapes: ['peak', 'round'], w: [260, 460], h: [420, 760], ridge: 250, shade: 0x2f7ea3 },
    { r: 1330, dark: 0.7, count: 30, shapes: ['stack', 'round', 'palm'], w: [80, 150], h: [330, 560], ridge: 240, shade: 0x1b5778 },
    { r: 1120, dark: 0.9, count: 70, shapes: ['palm', 'palm', 'round'], w: [48, 84], h: [290, 470], ridge: 230 },
  ] },
  'map-ice': { shade: 0x060f1c, low: true, rows: [
    { r: 1560, dark: 0.55, count: 20, shapes: ['peak'], w: [210, 400], h: [520, 980], ridge: 330, shade: 0x4c7fb4 },
    { r: 1330, dark: 0.75, count: 30, shapes: ['peak', 'peak', 'spire'], w: [120, 240], h: [380, 700], ridge: 290, shade: 0x234a78 },
    { r: 1120, dark: 0.92, count: 70, shapes: ['pine', 'spire', 'pine'], w: [34, 64], h: [280, 470], ridge: 240 },
  ] },
  'map-forest': { shade: 0x040f0a, low: true, rows: [
    { r: 1560, dark: 0.5, count: 18, shapes: ['peak'], w: [230, 420], h: [480, 900], ridge: 330, shade: 0x2c6650 },
    { r: 1330, dark: 0.75, count: 84, shapes: ['pine', 'pine', 'round'], w: [50, 90], h: [380, 640], ridge: 300, shade: 0x164634 },
    { r: 1120, dark: 0.93, count: 116, shapes: ['pine', 'pine', 'pine', 'round'], w: [34, 62], h: [300, 500], ridge: 250 },
  ] },
  'map-fire': { shade: 0x080303, glow: 0xff6a1e, low: true, rows: [
    { r: 1560, dark: 0.6, count: 11, shapes: ['cone', 'cone', 'peak'], w: [280, 480], h: [460, 880], ridge: 300, shade: 0x6a2418 },
    { r: 1330, dark: 0.78, count: 30, shapes: ['peak', 'spire', 'mesa'], w: [110, 220], h: [360, 640], ridge: 280, shade: 0x40140f },
    { r: 1120, dark: 0.93, count: 76, shapes: ['spire', 'spire', 'stack'], w: [30, 64], h: [270, 500], ridge: 230 },
  ] },
  'map-caves': { shade: 0x06040c, low: true, rows: [
    // Inside the rock: a wall behind everything, pillars from floor to roof before it, and teeth above and below.
    { r: 1560, dark: 0.72, count: 0, shapes: [], w: [0, 0], h: [0, 0], ridge: 0, shade: 0x46386f, wall: 620 },
    { r: 1400, dark: 0.82, count: 26, shapes: ['pillar'], w: [70, 190], h: [900, 1000], ridge: 170, shade: 0x2c2249, lost: 560 },
    { r: 1240, dark: 0.86, count: 84, shapes: ['spire'], w: [36, 84], h: [260, 560], ridge: 250, shade: 0x1d1634, roof: 760, bunches: 9 },
    { r: 1120, dark: 0.94, count: 80, shapes: ['spire'], w: [30, 60], h: [200, 400], ridge: 190 },
  ] },
  'map-jungle': { shade: 0x06140a, low: true, rows: [
    { r: 1560, dark: 0.5, count: 13, shapes: ['mesa', 'peak'], w: [240, 420], h: [480, 900], ridge: 340, shade: 0x22492b },
    { r: 1330, dark: 0.75, count: 56, shapes: ['round', 'palm'], w: [84, 150], h: [380, 640], ridge: 310, shade: 0x15391f },
    { r: 1120, dark: 0.93, count: 90, shapes: ['palm', 'palm', 'round'], w: [48, 86], h: [300, 500], ridge: 260 },
  ] },
};

const hash = (n: number): number => { const v = Math.sin(n * 91.7 + 13.3) * 43758.5453; return v - Math.floor(v); };

/** The radius of the nearest row, before `placeBackdrop` sizes it. */
const NEAREST = 1120;
/** And of the farthest. */
const FARTHEST = 1560;

/**
 * Stands `backdrop` round the camera at the distance where the fog has all but closed. What is
 * nearer shows in front of it, mist and all; what is farther is lost in the fog anyway and is
 * hidden behind it, so no pale shape of a far thing is cut out of the dark rows.
 */
export function placeBackdrop(backdrop: THREE.Object3D, x: number, z: number, fogNear: number, fogFar: number, eye = 0): void {
  const k = sizeAt(fogNear, fogFar);
  // A horizon stays at the height of the eye: a car that has climbed far above the floor still has ranges round it,
  // rising out of the haze below, and is not left looking down on their tops.
  backdrop.position.set(x, Math.max(0, eye - LEVEL_EYE) * 0.85, z);
  backdrop.scale.setScalar(k);
}

/** How much the rows are drawn in, so that the nearest stands where the fog has all but closed. */
const sizeAt = (fogNear: number, fogFar: number): number => (fogNear + (fogFar - fogNear) * 0.86) / NEAREST;

/** How far off the farthest row stands: what is behind it does not show at all. */
export function lastRow(fogNear: number, fogFar: number): number {
  return Math.max(fogFar, FARTHEST * sizeAt(fogNear, fogFar));
}

/** The height of the eye up to which the far rows stand on the floor (u). */
const LEVEL_EYE = 120;

/** The far scenery of `world`, see-through at its foot and in its farther rows, so it sits on whatever sky is behind it. Its middle belongs where the camera is. */
/** The name of a horizon's mesh. */
export const HORIZON = 'horizon';

/** A wall of rock round the whole horizon: folds that catch a little light, hollows lost in the dark, ways that lead on into it, and haze lying against it. */
function wall(row: Row, ri: number, shade: RGB, foot: number, rise: number, pos: number[], col: number[]): void {
  const cols = 132, rows = 9, top = row.wall ?? 0, TURN = Math.PI * 2, near = (a: number, n: number, s: number): number => { const x = (((a % 1) + 1) % 1) * n, i = Math.floor(x), k = x - i, u = k * k * (3 - 2 * k); return hash(s + (i % n) * 7.1) * (1 - u) + hash(s + ((i + 1) % n) * 7.1) * u; };
  const haze = rgb(0x6d5d9c);
  const at = (i: number, j: number): { a: number; y: number } => ({ a: (i + (j % 2) * 0.5 + (hash(ri * 50 + (i % cols) * 3.3 + j * 17) - 0.5) * 0.6) / cols, y: (j === 0 ? -4 : (j + (j < rows ? (hash(ri * 70 + (i % cols) * 5.1 + j * 9) - 0.5) * 0.6 : 0)) / rows) * (j === 0 ? 1 : top) });
  const put = (p: { a: number; y: number }, tone: number, mist: number): void => {
    pos.push(Math.cos(p.a * TURN) * row.r, p.y, Math.sin(p.a * TURN) * row.r);
    const up = 1 - Math.max(0, Math.min(1, (p.y - top * 0.5) / (top * 0.5))), c = [0, 1, 2].map((k) => shade[k] * tone * (1 - mist) + haze[k] * mist);
    col.push(c[0], c[1], c[2], row.dark * Math.max(0, Math.min(1, (p.y - foot) / rise)) * up * up * (3 - 2 * up));
  };
  // The ways on: round-headed hollows in it, each darker than what is round it.
  const ways = Array.from({ length: 9 }, (_, i) => ({ a: (i + hash(i * 3.7 + 5) * 0.7) / 9, w: 0.012 + hash(i * 5.3) * 0.013, h: 190 + hash(i * 7.1) * 170 }));
  const face = (p: { a: number; y: number }, q: { a: number; y: number }, r: { a: number; y: number }, n: number): void => {
    const a = (p.a + q.a + r.a) / 3, y = (p.y + q.y + r.y) / 3, fold = near(a + y * 0.00002, 30, 11), great = near(a, 11, 23);
    let tone = 0.5 + 0.55 * fold + 0.35 * (great - 0.5) + (hash(n) - 0.5) * 0.3;
    for (const w of ways) { const d = a - w.a - Math.round(a - w.a), k = Math.hypot(d / w.w, Math.max(0, y - w.h * 0.45) / (w.h * 0.55)); if (k < 1) tone *= 0.16; else if (k < 1.5) tone *= 1.12; }
    const mist = 0.4 * Math.max(0, near(a + 0.03, 8, 41) - 0.45) * 1.8 * Math.max(0, 1 - Math.abs(y - top * 0.3) / (top * 0.3));
    for (const v of [p, q, r]) put(v, Math.max(0.1, tone), mist);
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
    // Past the last column the turn goes on from one, not from nothing.
    if (i + 1 === cols) { b.a = at(0, j).a + 1; d.a = at(0, j + 1).a + 1; }
    const n = j * 300 + i * 2.1;
    if (j % 2) { face(a, b, d, n); face(a, d, c, n + 1); } else { face(a, b, c, n); face(b, d, c, n + 1); }
  }
}

export function buildBackdrop(world: HorizonId): THREE.Mesh {
  const def = ROWS[world];
  const glow: RGB | null = def.glow === undefined ? null : rgb(def.glow);
  const pos: number[] = [], col: number[] = [];
  def.rows.forEach((row, ri) => {
    const shade = rgb(row.shade ?? def.shade);
    // Where a row's foot begins to show and how far up it is whole: lower where the land beside the course is lower.
    const foot = def.low ? 40 : 110, rise = def.low ? 150 : 240, tall = def.low ? 0.72 : 1;
    // A flat triangle on the row's circle: `u` is along the horizon, `v` is height; it thins out low down, where the
    // floor's haze is. A row that hangs from a roof is the same turned over, thinning out towards the roof.
    const tri = (u0: number, v0: number, u1: number, v1: number, u2: number, v2: number, k: number, lit: RGB | null = null): void => {
      for (const [u, v] of [[u0, v0], [u1, v1], [u2, v2]]) {
        const a = u / row.r, c = lit ?? shade;
        pos.push(Math.cos(a) * row.r, row.roof === undefined ? v : row.roof - v, Math.sin(a) * row.r);
        col.push(c[0] * k, c[1] * k, c[2] * k, (lit ? 0.9 : row.dark) * Math.max(0, Math.min(1, (v - foot) / rise)) * (row.lost ? Math.max(0, Math.min(1, (row.lost - v) / (row.lost * 0.6))) : 1));
      }
    };
    const around = Math.PI * 2 * row.r;
    if (row.wall) { wall(row, ri, shade, foot, rise, pos, col); return; }
    /** How much of the row there is at a turn: all of it unless it stands in bunches, then 1 in the middle of one and 0 between two. */
    const full = (turn: number): number => {
      if (!row.bunches) return 1;
      const k = (((turn % 1) + 1) % 1) * row.bunches, i = Math.floor(k), half = 0.2 + hash(ri * 30 + i) * 0.22;
      return Math.max(0, Math.min(1, (1 - Math.abs(k - i - 0.5) / half) * 2));
    };
    // An unbroken line of growth along the foot of the row.
    const steps = Math.round(around / 40);
    for (let i = 0; i < steps; i++) {
      const u0 = (i / steps) * around, u1 = ((i + 1) / steps) * around;
      const h0 = row.ridge * tall * (0.6 + hash(ri * 100 + i) * 0.6) * (0.4 + 0.6 * full(i / steps)), h1 = row.ridge * tall * (0.6 + hash(ri * 100 + ((i + 1) % steps)) * 0.6) * (0.4 + 0.6 * full((i + 1) / steps));
      tri(u0, -4, u1, -4, u1, h1, 1); tri(u0, -4, u1, h1, u0, h0, 1);
    }
    for (let i = 0; i < row.count; i++) {
      const n = ri * 1000 + i;
      const turn = (i + hash(n) * 0.8) / row.count, u = turn * around, here = full(turn);
      if (!here) continue;
      const w = row.w[0] + hash(n + 1) * (row.w[1] - row.w[0]), h = (row.h[0] + hash(n + 2) * (row.h[1] - row.h[0])) * tall * (0.6 + 0.4 * here);
      const shape = row.shapes[Math.floor(hash(n + 3) * row.shapes.length)];
      if (shape === 'peak') {
        const top = u + (hash(n + 4) - 0.5) * w * 0.5;
        // A lit side and a side in shade.
        tri(u - w, 0, top + w * 0.12, 0, top, h, 1.12); tri(top + w * 0.12, 0, u + w, 0, top, h, 0.9);
        tri(top - w * 0.1, h * 0.8, top + w * 0.1, h * 0.8, top, h, 1.5);
      } else if (shape === 'pine') {
        for (let t = 0; t < 4; t++) { const y0 = h * (0.12 + t * 0.2), ww = w * (1 - t * 0.2); tri(u - ww, y0, u + ww, y0, u, Math.min(h, y0 + h * 0.42), t % 2 ? 1 : 0.92); }
        tri(u - w * 0.14, 0, u + w * 0.14, 0, u, h * 0.3, 0.8);
      } else if (shape === 'round') {
        for (let s = 0; s < 6; s++) { const a0 = (s / 6) * Math.PI, a1 = ((s + 1) / 6) * Math.PI; tri(u, 0, u + Math.cos(a0) * w, Math.sin(a0) * h, u + Math.cos(a1) * w, Math.sin(a1) * h, s < 3 ? 0.92 : 1.06); }
      } else if (shape === 'spire') {
        const top = u + (hash(n + 4) - 0.5) * w * 0.8;
        tri(u - w * 0.55, 0, u + w * 0.1, 0, top, h, 1.12); tri(u + w * 0.1, 0, u + w * 0.55, 0, top, h, 0.88);
      } else if (shape === 'pillar') {
        // Drawn in at its middle, where what grew up met what grew down; its lit side and its side in shade.
        const at = [0, 0.16, 0.42, 0.7, 1].map((t, j) => ({ y: h * t, w: w * [1, 0.62, 0.4, 0.52, 1.1][j] * (0.85 + 0.3 * hash(n + 7 + j)), x: u + (hash(n + 12 + j) - 0.5) * w * 0.2 }));
        for (let j = 0; j + 1 < at.length; j++) {
          const a = at[j], b = at[j + 1];
          tri(a.x - a.w, a.y, a.x + a.w * 0.1, a.y, b.x - b.w, b.y, 1.25); tri(a.x + a.w * 0.1, a.y, b.x + b.w * 0.1, b.y, b.x - b.w, b.y, 1.15);
          tri(a.x + a.w * 0.1, a.y, a.x + a.w, a.y, b.x + b.w, b.y, 0.72); tri(a.x + a.w * 0.1, a.y, b.x + b.w, b.y, b.x + b.w * 0.1, b.y, 0.8);
        }
      } else if (shape === 'cone') {
        // A mountain with its top off, and what is in it shining up out of the hollow.
        const c = w * 0.2, dip = h - w * 0.16;
        tri(u - w, 0, u + w * 0.1, 0, u - c, h, 1.1); tri(u + w * 0.1, 0, u + w, 0, u + c, h * 0.97, 0.9); tri(u + w * 0.1, 0, u + c, h * 0.97, u - c, h, 1);
        if (glow) { tri(u - c, h, u + c, h * 0.97, u, dip, 1, glow); tri(u - c * 0.5, h, u + c * 0.5, h, u, h + w * 0.5, 0.5, glow); }
      } else if (shape === 'stack') {
        const lean = (hash(n + 4) - 0.5) * w * 0.4, top = h * (0.84 + hash(n + 5) * 0.16);
        tri(u - w * 0.7, 0, u + w * 0.7, 0, u + w * 0.5 + lean, top, 0.92); tri(u - w * 0.7, 0, u + w * 0.5 + lean, top, u - w * 0.5 + lean, h, 1.1);
      } else if (shape === 'mesa') {
        tri(u - w, 0, u + w, 0, u + w * 0.8, h, 0.95); tri(u - w, 0, u + w * 0.8, h, u - w * 0.78, h, 1.08);
      } else {
        const lean = (hash(n + 5) - 0.5) * w * 0.9, top = u + lean;
        tri(u - w * 0.07, 0, u + w * 0.07, 0, top, h, 0.85);
        for (let s = 0; s < 6; s++) { const a = (s / 5) * Math.PI * 1.3 - 0.47; const l = w * (0.8 + hash(n + 6 + s) * 0.4); tri(top, h - 2, top + Math.cos(a) * l, h + Math.sin(a) * l * 0.5 - l * 0.28, top + Math.cos(a) * l * 0.5, h + Math.sin(a) * l * 0.5 + l * 0.12, 1); }
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  m.renderOrder = -10;
  m.name = HORIZON;
  return m;
}
