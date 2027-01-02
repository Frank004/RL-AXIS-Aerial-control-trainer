import * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, puffs, tube, type Turn } from './gauntlet-forms.ts';
import { blades, bloom, chunk, chunkPlan, hash, rock, vary, type ChunkLook } from './gauntlet-meadow.ts';
import type { Site, WorldSet } from './gauntlet-kit.ts';
import type { WoodsLook } from './gauntlet-grove.ts';
import { cloud, star } from './gauntlet-parts.ts';
import { farModel } from './gauntlet-land.ts';

/**
 * The dream world's own models: trees with a striped stem and a head wound like a sweet, round
 * houses under a roof of icing, a moon on a post, a rainbow that stands on two clouds, a bridge of
 * cloud, pinwheels, stars on poles, bubbles, and a castle of round towers for the skyline.
 */

const TAU = Math.PI * 2;

/** Ground like a cake: mint icing over layers of sponge and cream, with lumps of sugar in it. */
export const DREAM_CHUNK: ChunkLook = {
  top: rgb(0x8ff0c8), topHi: rgb(0xc8ffe2), topLo: rgb(0x62dcb2),
  side: rgb(0x5ad2a8), hem: rgb(0x3db490),
  earth: [rgb(0xf2c078), rgb(0xfff0c8), rgb(0xffc4de), rgb(0xfff6dc), rgb(0xc8b4ff)],
  stone: rgb(0xffffff), pebble: rgb(0xfff2c0),
};

/** The dream's two kinds of far tree, for the land. */
export const DREAM_LILAC: WoodsLook = {
  bark: rgb(0xf2dcc0), barkLo: rgb(0xd8b090), barkHi: rgb(0xffffff),
  leaf: rgb(0xa894ff), leafHi: rgb(0xd6ccff), leafLo: rgb(0x7a66dc),
  door: rgb(0x7ad8ff), frame: rgb(0xfff6dc), glow: rgb(0xfff38a), stone: rgb(0xfff6ea), moss: rgb(0x8ff0c8),
};
export const DREAM_SKY: WoodsLook = { ...DREAM_LILAC, leaf: rgb(0x6fd0ff), leafHi: rgb(0xc4efff), leafLo: rgb(0x3f9fe0) };

export const STAR_GOLD = rgb(0xffdc2e);
export const CREAM = rgb(0xfff6dc);
const WHITE = rgb(0xffffff);

export interface SweetLook { stemA: RGB; stemB: RGB; headA: RGB; headB: RGB }
export const SWEET_LILAC: SweetLook = { stemA: rgb(0xffffff), stemB: rgb(0x9c8cff), headA: rgb(0xb09cff), headB: rgb(0xffffff) };
export const SWEET_SKY: SweetLook = { stemA: rgb(0xffffff), stemB: rgb(0x5cc8ff), headA: rgb(0x6fd0ff), headB: rgb(0xfff38a) };
export const SWEET_MINT: SweetLook = { stemA: rgb(0xfff6dc), stemB: rgb(0x38c8a0), headA: rgb(0x5fe0b8), headB: rgb(0xffffff) };

/** A ball wound in two colours like a boiled sweet, darker underneath. */
export function woundBall(f: Form, c: V3, rx: number, ry: number, a: RGB, b: RGB, seed: number, sides = 16, stacks = 10, twist = 1): void {
  const outline: Turn[] = [];
  for (let j = 0; j <= stacks; j++) {
    const t = -Math.PI / 2 + (Math.PI * j) / stacks;
    outline.push({ r: Math.max(0, Math.cos(t)) * rx, y: Math.sin(t) * ry, c: WHITE });
  }
  lathe(f, outline, sides, { o: c, turn: seed, face: (_c, side, row) => {
    const base = twist ? ((side + row * 2) % 8 < 4 ? a : b) : (side % 2 ? a : b);
    return darken(base, 0.3 * (1 - row / (stacks - 1)) ** 1.6);
  } });
}

/**
 * A sweet tree: a fat stem in rings of two colours that leans toward `yaw`, a head wound like a
 * sweet with smaller ones budding from it, and a star standing on top.
 */
export function sweetTree(f: Form, o: V3, H: number, R: number, look: SweetLook, seed: number, lean = 0.14, yaw = 0, withStar = true): void {
  const bands = 7, r = R * 0.3;
  const stem = new Form();
  const outline: Turn[] = [{ r: r * 1.75, y: -0.5, c: look.stemA }, { r: r * 1.45, y: H * 0.05, c: look.stemA }];
  for (let i = 1; i <= bands; i++) { const t = i / bands; outline.push({ r: r * (1.2 - 0.34 * t + 0.1 * Math.sin(t * Math.PI)), y: H * (0.05 + 0.95 * t), c: look.stemA }); }
  lathe(stem, outline, 10, { turn: seed, face: (_c, _side, row) => (row % 2 ? look.stemB : row === 0 ? darken(look.stemA, 0.12) : look.stemA) });
  const sx = Math.cos(yaw) * lean, sz = Math.sin(yaw) * lean;
  f.append(stem, new THREE.Matrix4().set(1, sx, 0, o[0], 0, 1, 0, o[1], 0, sz, 1, o[2], 0, 0, 0, 1));
  const top: V3 = [o[0] + sx * H, o[1] + H + R * 0.62, o[2] + sz * H];
  woundBall(f, top, R, R * 0.86, look.headA, look.headB, seed);
  // A ruff of small ones under the head.
  for (let i = 0; i < 5; i++) {
    const a = seed * 1.7 + (i / 5) * TAU, k = R * (0.3 + (i % 2) * 0.07);
    geo(f, [top[0] + Math.cos(a) * R * 0.62, top[1] - R * 0.72, top[2] + Math.sin(a) * R * 0.62], k, k * 0.8, k, 1, (h) => mix(darken(look.headB, 0.22), look.headB, h * 0.5 + 0.5), { yaw: a });
  }
  if (withStar) star(f, [top[0], top[1] + R * 1.14, top[2]], R * 0.36, R * 0.16, STAR_GOLD);
}

/** A flat round thing set in a wall, looking toward `face`: a filling and a raised rim round it. */
function roundel(f: Form, c: V3, face: number, r: number, fill: RGB, rim: RGB, rimR: number, squash = 1): void {
  const ox = Math.cos(face), oz = Math.sin(face), rx = -oz, rz = ox;
  const P = (a: number, k: number, out: number): V3 => [c[0] + rx * Math.cos(a) * k + ox * out, c[1] + Math.sin(a) * k * squash, c[2] + rz * Math.cos(a) * k + oz * out];
  const n = 14, mid = P(0, 0, rimR * 0.3);
  const loop: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
    const shade = mix(darken(fill, 0.18), fill, Math.sin(a0) * 0.5 + 0.5);
    f.flat(mid, P(a0, r, 0), P(a1, r, 0), shade); f.flat(mid, P(a1, r, 0), P(a0, r, 0), shade);
    loop.push(P(a0, r, rimR * 0.4));
  }
  loop.push(loop[0], loop[1]);
  tube(f, loop, rimR, 5, rim, { faceted: true });
}

/**
 * A round house: a bulging wall, a roof like a dollop of icing that hangs over it in scallops, a
 * round door and two round lit windows, a chimney with its puff of smoke, and a star on the peak.
 * `R` is the wall's radius; the door looks toward `face`.
 */
export function roundHouse(f: Form, o: V3, R: number, wall: RGB, roof: RGB, seed: number, face = -Math.PI / 2): void {
  lathe(f, [
    { r: R * 1.02, y: -0.5, c: darken(wall, 0.25) },
    { r: R * 1.0, y: R * 0.1, c: darken(wall, 0.1) },
    { r: R * 1.12, y: R * 0.6, c: wall },
    { r: R * 0.98, y: R * 1.2, c: lighten(wall, 0.1) },
  ], 14, { o, turn: seed, face: (c, side) => vary(c, 0.04, side + seed) });
  const icing = lighten(roof, 0.55);
  lathe(f, [
    { r: R * 0.9, y: R * 1.16, c: darken(roof, 0.35) },
    { r: R * 1.4, y: R * 1.12, c: icing, hard: true },
    { r: R * 1.4, y: R * 1.3, c: icing, c2: roof, hard: true },
    { r: R * 1.22, y: R * 1.62, c: roof },
    { r: R * 0.82, y: R * 2.0, c: lighten(roof, 0.1) },
    { r: R * 0.38, y: R * 2.28, c: lighten(roof, 0.2) },
    { r: R * 0.14, y: R * 2.56, c: lighten(roof, 0.3) },
    { r: 0, y: R * 2.72, c: lighten(roof, 0.4) },
  ], 14, { o, turn: seed + 0.2, rise: (a, i) => (i === 1 ? -Math.abs(Math.sin(a * 3.5 + seed)) * R * 0.14 : 0), face: (c, side, row) => (row >= 2 ? vary(c, 0.05, side * 3 + row) : c) });
  star(f, [o[0], o[1] + R * 3.0, o[2]], R * 0.3, R * 0.14, STAR_GOLD);
  const dx = Math.cos(face), dz = Math.sin(face);
  roundel(f, [o[0] + dx * R * 1.1, o[1] + R * 0.46, o[2] + dz * R * 1.1], face, R * 0.36, rgb(0x7a5ad0), WHITE, R * 0.075, 1.2);
  geo(f, [o[0] + dx * R * 1.2 - dz * R * 0.18, o[1] + R * 0.44, o[2] + dz * R * 1.2 + dx * R * 0.18], R * 0.05, R * 0.05, R * 0.05, 0, () => STAR_GOLD);
  for (const s of [-1, 1]) {
    const a = face + s * 1.05;
    roundel(f, [o[0] + Math.cos(a) * R * 1.12, o[1] + R * 0.68, o[2] + Math.sin(a) * R * 1.12], a, R * 0.2, rgb(0xfff38a), WHITE, R * 0.055);
  }
  // The step, the chimney and its smoke.
  lathe(f, [{ r: R * 0.5, y: -0.5, c: darken(CREAM, 0.2) }, { r: R * 0.46, y: R * 0.07, c: CREAM, hard: true }, { r: 0, y: R * 0.07, c: WHITE }], 8, { o: [o[0] + dx * R * 1.3, o[1], o[2] + dz * R * 1.3], faceted: true });
  const cx = o[0] - dz * R * 0.7 - dx * R * 0.2, cz = o[2] + dx * R * 0.7 - dz * R * 0.2;
  lathe(f, [{ r: R * 0.16, y: R * 1.5, c: darken(CREAM, 0.2) }, { r: R * 0.16, y: R * 2.1, c: CREAM, hard: true }, { r: R * 0.22, y: R * 2.12, c: WHITE, hard: true }, { r: R * 0.22, y: R * 2.22, c: WHITE, hard: true }, { r: 0, y: R * 2.22, c: darken(CREAM, 0.4) }], 7, { o: [cx, o[1], cz] });
  puffs(f, [cx, o[1] + R * 2.54, cz], [{ x: 0, y: 0, z: 0, r: R * 0.2 }, { x: R * 0.22, y: R * 0.3, z: 0, r: R * 0.27 }, { x: R * 0.12, y: R * 0.72, z: R * 0.1, r: R * 0.34 }], 1, (h) => mix(rgb(0xe6dcff), WHITE, h));
}

/** A moon on a post: a bent post in rings of two colours, a fat horned moon, and a star hung from its upper horn. */
export function moonPost(f: Form, o: V3, H: number, M: number, post: RGB, seed: number, face = -Math.PI / 2): void {
  const rx = -Math.sin(face), rz = Math.cos(face);
  const n = 12, spine: V3[] = [];
  for (let i = 0; i <= n; i++) { const t = i / n; const s = Math.sin(t * Math.PI) * H * 0.07; spine.push([o[0] + rx * s, o[1] - 0.5 + (H + 0.5) * t, o[2] + rz * s]); }
  tube(f, spine, (t) => M * (0.2 - 0.07 * t), 8, (t) => (Math.floor(t * n) % 2 ? post : WHITE), { faceted: true });
  geo(f, [o[0], o[1] + H, o[2]], M * 0.24, M * 0.2, M * 0.24, 0, () => lighten(post, 0.3), { yaw: seed });
  const c: V3 = [o[0], o[1] + H + M * 1.1, o[2]];
  const horn: V3[] = [];
  const pale = rgb(0xfff2a0);
  for (let i = 0; i <= 14; i++) { const a = -2.0 + (4.0 * i) / 14; horn.push([c[0] - rx * Math.cos(a) * M, c[1] + Math.sin(a) * M, c[2] - rz * Math.cos(a) * M]); }
  tube(f, horn, (t) => M * (0.06 + 0.4 * Math.sin(t * Math.PI) ** 0.8), 8, (t, nrm) => mix(darken(pale, 0.16), lighten(pale, 0.3), Math.min(1, Math.max(0, nrm[1] * 0.5 + 0.5 + (t - 0.5) * 0.3))), { faceted: true, caps: pale });
  const tip = horn[14];
  tube(f, [tip, [tip[0], tip[1] - M * 0.7, tip[2]]], M * 0.02, 3, WHITE, { faceted: true });
  star(f, [tip[0], tip[1] - M * 0.95, tip[2]], M * 0.28, M * 0.12, STAR_GOLD);
}

const RAINBOW: RGB[] = [rgb(0xff8fae), rgb(0xffc46a), rgb(0xfff38a), rgb(0x86ecc0), rgb(0x6fd0ff), rgb(0xa894ff)];

/** A rainbow from `a` to `b`, `H` high at its crown, each foot in a cloud. */
export function rainbow(f: Form, a: V3, b: V3, H: number, w: number, seed: number): void {
  const cx = (a[0] + b[0]) / 2, cz = (a[2] + b[2]) / 2;
  const half = Math.hypot(b[0] - a[0], b[2] - a[2]) / 2;
  const ux = (b[0] - a[0]) / (2 * half), uz = (b[2] - a[2]) / (2 * half);
  RAINBOW.forEach((color, i) => {
    const pts: V3[] = [];
    const span = half - i * w, top = H - i * w;
    for (let k = 0; k <= 22; k++) {
      const t = Math.PI * (-0.04 + (1.08 * k) / 22);
      const base = a[1] + (b[1] - a[1]) * (k / 22);
      pts.push([cx - ux * Math.cos(t) * span, base + Math.sin(t) * top, cz - uz * Math.cos(t) * span]);
    }
    tube(f, pts, w * 0.58, 6, (_t, n) => mix(darken(color, 0.14), lighten(color, 0.16), n[1] * 0.5 + 0.5), { faceted: true });
  });
  const inset = RAINBOW.length * w * 0.5;
  cloud(f, [a[0] + ux * inset, a[1] + w * 1.2, a[2] + uz * inset], w * 9, WHITE, rgb(0xd8ccff), seed);
  cloud(f, [b[0] - ux * inset, b[1] + w * 1.2, b[2] - uz * inset], w * 9, WHITE, rgb(0xd8ccff), seed + 3);
}

/** A bridge of cloud from `a` to `b`, humped by `hump` in the middle, with a star standing on each end. */
export function cloudBridge(f: Form, a: V3, b: V3, r: number, hump: number, seed: number): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.max(5, Math.round(len / (r * 1.05)));
  const parts: { x: number; y: number; z: number; r: number; ry?: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, k = r * (0.82 + hash(seed + i) * 0.4);
    parts.push({ x: (b[0] - a[0]) * t, y: (b[1] - a[1]) * t + Math.sin(t * Math.PI) * hump - k * 0.25, z: (b[2] - a[2]) * t + (hash(seed + i * 3) - 0.5) * r * 0.6, r: k, ry: k * 0.72 });
    if (i % 2) parts.push({ x: (b[0] - a[0]) * t, y: (b[1] - a[1]) * t + Math.sin(t * Math.PI) * hump - k * 0.7, z: (b[2] - a[2]) * t + (hash(seed + i * 7) - 0.5) * r * 1.5, r: k * 0.7, ry: k * 0.5 });
  }
  puffs(f, a, parts, 1, (h) => mix(rgb(0xcfc0ff), WHITE, Math.min(1, h * 1.6)));
}

/** A pinwheel on a stick, its sails in two colours, looking toward `face`. */
export function pinwheel(f: Form, x: number, y: number, z: number, h: number, a: RGB, b: RGB, seed: number, face = -Math.PI / 2): void {
  const ox = Math.cos(face), oz = Math.sin(face), rx = -oz, rz = ox;
  tube(f, [[x, y - 0.5, z], [x, y + h, z]], h * 0.025, 5, WHITE, { faceted: true });
  const c: V3 = [x + ox * h * 0.05, y + h, z + oz * h * 0.05];
  const r = h * 0.36, n = 6;
  const P = (t: number, k: number, out: number): V3 => [c[0] + rx * Math.cos(t) * k + ox * out, c[1] + Math.sin(t) * k, c[2] + rz * Math.cos(t) * k + oz * out];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU + seed, col = i % 2 ? a : b;
    const tip = P(t, r, 0), wing = P(t + 0.62, r * 0.62, h * 0.05), fold = P(t + 0.2, r * 0.3, h * 0.07);
    f.flat(c, tip, wing, col); f.flat(c, wing, tip, darken(col, 0.2));
    f.flat(c, fold, tip, lighten(col, 0.25)); f.flat(c, tip, fold, darken(col, 0.1));
  }
  geo(f, [c[0] + ox * h * 0.05, c[1], c[2] + oz * h * 0.05], h * 0.05, h * 0.05, h * 0.05, 0, () => STAR_GOLD);
}

/** A star on a pole in rings of two colours. */
export function starPole(f: Form, x: number, y: number, z: number, h: number, pole: RGB): void {
  tube(f, [[x, y - 0.5, z], [x, y + h * 0.4, z], [x, y + h * 0.8, z]], h * 0.035, 6, (t) => (Math.floor(t * 8) % 2 ? pole : WHITE), { faceted: true });
  star(f, [x, y + h, z], h * 0.24, h * 0.1, STAR_GOLD);
}

/** A bubble: a pale ball with a spot of light on its shoulder. */
export function bubble(f: Form, c: V3, r: number, tint: RGB): void {
  geo(f, c, r, r, r, 1, (h) => mix(tint, WHITE, h * 0.4 + 0.5), { yaw: c[0] });
  geo(f, [c[0] - r * 0.42, c[1] + r * 0.5, c[2] - r * 0.6], r * 0.22, r * 0.16, r * 0.22, 0, () => WHITE);
}

/** A castle for the skyline: a mound, round towers of several heights under pointed roofs, a pennant on each. */
export function castle(f: Form, o: V3, s: number, wall: RGB, roofs: readonly RGB[], seed: number, sides = 8): void {
  lathe(f, [{ r: s * 1.5, y: 0, c: darken(DREAM_CHUNK.side, 0.2) }, { r: s * 1.2, y: s * 0.5, c: DREAM_CHUNK.top }, { r: s * 0.6, y: s * 0.8, c: DREAM_CHUNK.topHi }, { r: 0, y: s * 0.86, c: DREAM_CHUNK.topHi }], 10, { o, turn: seed, faceted: true });
  const towers: [number, number, number, number][] = [[0, 0, 0.34, 2.6], [-0.62, 0.1, 0.24, 1.7], [0.62, -0.1, 0.24, 1.9], [-0.3, -0.45, 0.2, 1.3], [0.34, 0.42, 0.2, 1.45]];
  towers.forEach(([x, z, r, h], i) => {
    const b: V3 = [o[0] + x * s, o[1] + s * 0.6, o[2] + z * s], R = r * s, T = h * s, roof = roofs[i % roofs.length];
    lathe(f, [
      { r: R * 1.1, y: 0, c: darken(wall, 0.22) }, { r: R, y: T * 0.15, c: wall }, { r: R, y: T * 0.74, c: lighten(wall, 0.06), hard: true },
      { r: R * 1.2, y: T * 0.78, c: WHITE, hard: true }, { r: R * 1.2, y: T * 0.84, c: WHITE, hard: true },
      { r: R * 1.32, y: T * 0.84, c: darken(roof, 0.25), hard: true }, { r: R * 0.6, y: T * 1.06, c: roof }, { r: 0, y: T * 1.36, c: lighten(roof, 0.3) },
    ], sides, { o: b, turn: seed + i, face: (c, side, row) => (row < 2 ? vary(c, 0.04, side + i * 9) : c) });
    const tip: V3 = [b[0], b[1] + T * 1.36, b[2]];
    tube(f, [tip, [tip[0], tip[1] + R * 0.9, tip[2]]], R * 0.05, 3, WHITE, { faceted: true });
    f.sheet([tip[0], tip[1] + R * 0.9, tip[2]], [tip[0] + R * 0.8, tip[1] + R * 0.72, tip[2]], [tip[0], tip[1] + R * 0.5, tip[2]], [tip[0], tip[1] + R * 0.7, tip[2]], STAR_GOLD);
  });
}

/** A far tree for the land: a white stem and a head wound like a sweet. */
export function farSweet(look: SweetLook, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    tube(f, [[0, -2, 0], [0, 55, 0]], 5, 3, look.stemA, { faceted: true });
    woundBall(f, [0, 72, 0], 30, 28, look.headA, look.headB, seed, 6, 4, 0);
  });
}

/** A post like a sweet tree's stem, in rings of two colours: what a pad stands on. */
export function candyPost(f: Form, o: V3, H: number, r: number, look: SweetLook, seed: number): void {
  const bands = Math.max(3, Math.round(H / (r * 1.3)));
  const outline: Turn[] = [{ r: r * 1.3, y: -0.5, c: look.stemA }, { r: r * 1.05, y: H * 0.04, c: look.stemA }];
  for (let i = 1; i <= bands; i++) outline.push({ r: r * (i === bands ? 1.12 : 1), y: H * (0.04 + (0.96 * i) / bands), c: look.stemA });
  lathe(f, outline, 10, { o, turn: seed, face: (_c, _side, row) => (row % 2 ? look.stemB : row === 0 ? darken(look.stemA, 0.12) : look.stemA) });
}

// ---------------------------------------------------------------------------------------------
// The dream's sets: what is put beside, over and under the course
// ---------------------------------------------------------------------------------------------

const SWEETS = [SWEET_LILAC, SWEET_SKY, SWEET_MINT];
export const ROOFS: RGB[] = [rgb(0x9c8cff), rgb(0x5cc8ff), rgb(0xff9ad0)];
const PINK = rgb(0xff9ad0), UNDER = rgb(0xd8ccff);
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Grass, flowers, sugar lumps and pinwheels on a chunk's top. Flowers and pinwheels look back along the course, at the car. */
function dress(f: Form, cx: number, cz: number, R: number, T: number, seed: number, n: number, yaw: number): void {
  const plan = chunkPlan(seed);
  const face: V3 = [-Math.sin(yaw) * 0.6, 0.75, -Math.cos(yaw) * 0.6];
  const back = Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + seed, d = (0.6 + 0.35 * ((i * 0.618) % 1)) * R * plan(a);
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (i % 4 === 3) bloom(f, x, T, z, 9, face, i % 2 ? PINK : WHITE, rgb(0xffe14a), DREAM_CHUNK.side, seed + i);
    else if (i % 5 === 1) rock(f, x, T, z, 2.6 + (i % 3), DREAM_CHUNK.stone, seed + i);
    else if (i % 7 === 2) pinwheel(f, x, T, z, 15 + (i % 3) * 4, i % 2 ? rgb(0x6fd0ff) : rgb(0xb09cff), i % 3 ? WHITE : rgb(0xfff38a), seed + i, back);
    else blades(f, x, T, z, 5 + (i % 4), DREAM_CHUNK.side, seed + i, 4);
  }
}

/** Where `o` looks when it looks toward the course and back along it, and the way straight out from the course. */
function bearings(s: Site, o: V3, fwd: number): { face: number; away: number } {
  const p = s.at(0, fwd, 0);
  const l = Math.hypot(p[0] - o[0], p[2] - o[2]) || 1;
  const tx = (p[0] - o[0]) / l, tz = (p[2] - o[2]) / l;
  return { face: Math.atan2(tz * 0.6 - Math.cos(s.yaw) * 0.8, tx * 0.6 - Math.sin(s.yaw) * 0.8), away: Math.atan2(-tz, -tx) };
}

/** A sweet tree as tall as there is room for: it leans away from the course, and is cut down until its head is clear. */
function roomyTree(s: Site, x: number, y: number, z: number, H: number, away: number, look: SweetLook, seed: number, withStar = true): void {
  for (let k = 0; k < 3; k++, H *= 0.7) {
    const R = clamp(H * 0.3, 12, 46), lean = 0.14;
    const head: V3 = [x + Math.cos(away) * lean * H, y + H + R * 0.62, z + Math.sin(away) * lean * H];
    if (!s.clear(head, R * 1.25)) continue;
    sweetTree(s.f, [x, y, z], H, R, look, seed, lean, away, withStar);
    return;
  }
}

/** A chunk with a round house, a sweet tree and a star on a pole. */
function houseChunk(s: Site, from: number): void {
  const R = 50 + s.h(11) * 8, fwd = (s.h(12) - 0.5) * 30;
  const lat = s.room(R * 1.1, from, fwd);
  if (lat < 0) return;
  const o = s.at(lat, fwd, 0), T = 14 + s.h(13) * 6, seed = s.seed(1);
  chunk(s.f, o, R, T, DREAM_CHUNK, seed);
  const { face, away } = bearings(s, o, fwd);
  roundHouse(s.f, [o[0] + Math.cos(away) * R * 0.2, T, o[2] + Math.sin(away) * R * 0.2], 22 + s.h(14) * 4, CREAM, ROOFS[seed % 3], seed, face);
  const a = face + 2;
  roomyTree(s, o[0] + Math.cos(a) * R * 0.62, T, o[2] + Math.sin(a) * R * 0.62, clamp(s.y - T + 10, 60, 130), away, SWEETS[(seed + 1) % 3], seed + 1);
  starPole(s.f, o[0] + Math.cos(face - 1.3) * R * 0.66, T, o[2] + Math.sin(face - 1.3) * R * 0.66, 26, rgb(0x5cc8ff));
  dress(s.f, o[0], o[2], R, T, seed, 14, s.yaw);
}

/** A chunk with a moon on its post, a sweet tree and a cloud come down to rest. */
function moonChunk(s: Site, from: number): void {
  const R = 42 + s.h(21) * 8, fwd = (s.h(22) - 0.5) * 30;
  const lat = s.room(R * 1.1, from, fwd);
  if (lat < 0) return;
  const o = s.at(lat, fwd, 0), T = 12 + s.h(23) * 5, seed = s.seed(2);
  chunk(s.f, o, R, T, DREAM_CHUNK, seed);
  const { face, away } = bearings(s, o, fwd);
  const H = clamp(s.y - T - 14, 50, 120), M = 15;
  const m: V3 = [o[0] + Math.cos(away) * R * 0.3, T, o[2] + Math.sin(away) * R * 0.3];
  if (s.clear([m[0], T + H + M * 1.1, m[2]], M * 1.7)) moonPost(s.f, m, H, M, rgb(0x9c8cff), seed, face);
  roomyTree(s, o[0] + Math.cos(face + 1.6) * R * 0.56, T, o[2] + Math.sin(face + 1.6) * R * 0.56, clamp(s.y * 0.6, 40, 80), away, SWEETS[seed % 3], seed + 1);
  cloud(s.f, [o[0] + Math.cos(face - 1.2) * R * 0.5, T + 6, o[2] + Math.sin(face - 1.2) * R * 0.5], 26, WHITE, UNDER, seed);
  dress(s.f, o[0], o[2], R, T, seed, 12, s.yaw);
}

/** A chunk of sweet trees of three heights. */
function treeChunk(s: Site, from: number, tall: boolean): void {
  const R = 48 + s.h(31) * 12, fwd = (s.h(32) - 0.5) * 30;
  const lat = s.room(R * 1.1, from, fwd);
  if (lat < 0) return;
  const o = s.at(lat, fwd, 0), T = 16 + s.h(33) * 8, seed = s.seed(3);
  chunk(s.f, o, R, T, DREAM_CHUNK, seed);
  const { face, away } = bearings(s, o, fwd);
  const H = tall ? clamp(s.y + 30, 130, 190) : clamp(s.y + 10, 80, 130);
  [1, 0.62, 0.44].forEach((share, i) => {
    const a = away + (i - 1) * 1.7, d = R * (i === 0 ? 0.16 : 0.58);
    roomyTree(s, o[0] + Math.cos(a) * d, T, o[2] + Math.sin(a) * d, H * share, away + (i - 1) * 1.3, SWEETS[(seed + i) % 3], seed + i, i === 0);
  });
  if (s.h(34) < 0.6) starPole(s.f, o[0] + Math.cos(face) * R * 0.62, T, o[2] + Math.sin(face) * R * 0.62, 22, rgb(0xb09cff));
  dress(s.f, o[0], o[2], R, T, seed, 14, s.yaw);
}

/** The dream's sets. */
export function dreamSet(): WorldSet {
  return {
    near: (s) => { const h = s.h(1); if (h < 0.4) houseChunk(s, 44); else if (h < 0.7) moonChunk(s, 44); else treeChunk(s, 44, false); },
    mid: (s) => { const h = s.h(2); if (h < 0.55) treeChunk(s, 130, true); else if (h < 0.8) houseChunk(s, 130); else moonChunk(s, 124); },
    far: (s) => {
      if (s.h(3) > 0.5) return;
      const size = 80 + s.h(4) * 20;
      const o = s.at(350 + s.h(5) * 130, (s.h(6) - 0.5) * 120, 50);
      if (s.clearPlan(o, size * 1.6)) castle(s.f, o, size, CREAM, ROOFS, s.seed(4));
    },
    crossing: (s) => {
      const fwd = 42;
      if (s.h(41) < 0.55) {
        // A rainbow over the course, each foot in a cloud on its own ground.
        const w = 6, base = 12, half = 120 + s.h(42) * 12;
        const H = s.hi + s.ringR + 24 + w * 6.5 - base;
        if (base + H > 320) return;
        const a = s.at(-half, fwd, 0), b = s.at(half, fwd, 0);
        if (!s.clearPlan(a, 40) || !s.clearPlan(b, 40)) return;
        const cx = (a[0] + b[0]) / 2, cz = (a[2] + b[2]) / 2, ux = (b[0] - a[0]) / (2 * half), uz = (b[2] - a[2]) / (2 * half);
        for (let k = 0; k <= 12; k++) {
          const t = (Math.PI * k) / 12;
          if (k > 0 && k < 12 && !s.clear([cx - ux * Math.cos(t) * (half - 5 * w), base + Math.sin(t) * (H - 5 * w), cz - uz * Math.cos(t) * (half - 5 * w)], w)) return;
        }
        chunk(s.f, [a[0] + ux * 18, 0, a[2] + uz * 18], 34, base, DREAM_CHUNK, s.seed(5)); chunk(s.f, [b[0] - ux * 18, 0, b[2] - uz * 18], 34, base, DREAM_CHUNK, s.seed(6));
        rainbow(s.f, [a[0], base, a[2]], [b[0], base, b[2]], H, w, s.seed(7));
      } else {
        // A bridge of cloud on two stands of ground, the course over it.
        const r = 11, hump = 14, L = 84;
        const y = s.lo - s.ringR - 22 - hump - r * 0.6;
        if (y < 26 || y > 90) return;
        const a = s.at(-L, fwd, 0), b = s.at(L, fwd, 0);
        if (!s.clearPlan(a, 24) || !s.clearPlan(b, 24)) return;
        for (let k = 0; k <= 10; k++) { const t = k / 10; if (!s.clear([a[0] + (b[0] - a[0]) * t, y + Math.sin(t * Math.PI) * hump, a[2] + (b[2] - a[2]) * t], r * 1.3)) return; }
        chunk(s.f, a, 24, y - 4, DREAM_CHUNK, s.seed(5)); chunk(s.f, b, 24, y - 4, DREAM_CHUNK, s.seed(6));
        cloudBridge(s.f, [a[0], y, a[2]], [b[0], y, b[2]], r, hump, s.seed(7));
      }
    },
    under: (s) => {
      const o = s.at((s.h(51) - 0.5) * 70, 20, 0);
      if (s.h(52) < 0.55) {
        const R = 17 + s.h(53) * 7, T = 6 + s.h(54) * 3, seed = s.seed(9);
        if (!s.clear([o[0], T + 16, o[2]], R + 20)) return;
        chunk(s.f, o, R, T, DREAM_CHUNK, seed);
        starPole(s.f, o[0], T, o[2], 16 + s.h(55) * 6, [rgb(0x9c8cff), rgb(0x5cc8ff)][seed % 2]);
        dress(s.f, o[0], o[2], R, T, seed, 7, s.yaw);
      } else if (s.clear([o[0], 12, o[2]], 30)) cloud(s.f, [o[0], 8, o[2]], 24 + s.h(53) * 8, WHITE, UNDER, s.seed(9));
    },
    sky: (s) => {
      // Stars and bubbles in the air near the course.
      for (let i = 0; i < 3; i++) {
        const p = s.at(18 + s.h(60 + i) * 140, (s.h(63 + i) - 0.5) * 150, 20 + s.h(66 + i) * Math.max(40, s.hi + 50));
        if (!s.clear(p, 13)) continue;
        if (i === 0 && s.h(69) < 0.45) star(s.f, p, 6, 2.6, STAR_GOLD);
        else bubble(s.f, p, 3 + s.h(70 + i) * 3, i % 2 ? rgb(0xbfeaff) : rgb(0xe0d0ff));
      }
      // Clouds: one near and low now and then, others far and high.
      const near = s.h(73) < 0.4;
      const size = near ? 30 + s.h(74) * 16 : 50 + s.h(74) * 30;
      const c = s.at(near ? 56 + s.h(75) * 110 : 220 + s.h(75) * 200, (s.h(76) - 0.5) * 60, near ? s.hi + 74 + s.h(77) * 50 : 230 + s.h(77) * 90);
      if (!s.clear(c, size * 1.3)) return;
      cloud(s.f, c, size, WHITE, UNDER, s.seed(10), near ? 1 : 0);
      if (near && s.h(78) < 0.5) star(s.f, [c[0], c[1] + size * 0.9, c[2]], 7, 3, STAR_GOLD);
    },
    support: (f, foot, R, H, seed) => {
      // A pad stands on a post in rings of two colours, with a patch of ground at its foot.
      const r = Math.min(R * 0.6, 13);
      chunk(f, foot, r * 2.3, 7, DREAM_CHUNK, seed);
      candyPost(f, [foot[0], foot[1] + 6, foot[2]], H - 6, r * 0.8, SWEETS[seed % 3], seed);
    },
  };
}
