import type * as THREE from 'three';
import { mix, rgb, type V3 } from './rings-props.ts';
import { Form, darken, lathe } from './gauntlet-forms.ts';
import { chunkPlan, hash, vary } from './gauntlet-meadow.ts';
import { TAU, crystal, model, spire, type KitSpec } from './fine-base.ts';

/**
 * The Ice made again: mountains under snow, bergs of stacked blocks, stands of ice crystals and floes, every shape
 * closed and the snow a layer with an edge of its own.
 */

const ICE = {
  deep: rgb(0x1f5fa8), mid: rgb(0x3d93dd), pale: rgb(0x8fd0f5), snow: rgb(0xf3f9ff), snowShade: rgb(0xc4def2),
  berg: rgb(0x38c4ee), bergDeep: rgb(0x1489c9), crystal: rgb(0x5fe0ff), crystalDeep: rgb(0x1e9fd8),
};
const S = 50;

/**
 * A peak: blue ice that steps in as it climbs, under snow from `line` rows up. The snow's edge runs in teeth: on
 * some sides it comes half a row lower.
 */
function peak(f: Form, o: V3, r: number, h: number, sides: number, seed: number, rows: readonly [number, number][], line: number): void {
  lathe(f, [
    { r: r * 1.06, y: -1.5, c: ICE.deep },
    ...rows.map(([k, y]) => ({ r: r * k, y: h * y, c: ICE.mid, hard: true })),
    { r: 0, y: h, c: ICE.snow },
  ], sides, {
    o, turn: seed,
    shape: (a, _y, i) => (i === 0 ? 1 : 0.8 + 0.28 * hash(seed + i * 5.3 + Math.round((a / TAU) * sides) * 1.7)),
    face: (_c, side, row, half) => {
      const n = seed * 3 + side * 7 + row * 13 + half, low = hash(seed + side * 3.3) > 0.45;
      if (row > line || (row === line && (half === 0 || low))) return vary(mix(ICE.snowShade, ICE.snow, 0.35 + 0.65 * hash(n)), 0.03, n);
      return vary(mix(ICE.deep, mix(ICE.mid, ICE.pale, hash(n + 1) * 0.5), 0.2 + (row / rows.length) * 0.8), 0.06, n);
    },
  });
}

/** A mountain of ice: a main peak and two or three lesser ones against it. */
function mountain(seed: number, H: number): THREE.BufferGeometry {
  return model(S, H, 2.5, (f) => {
    const a0 = hash(seed) * TAU;
    peak(f, [Math.cos(a0) * 5, 0, Math.sin(a0) * 5], 36, H, 8, seed, [[1, 0.1], [0.8, 0.32], [0.55, 0.56], [0.28, 0.8]], 2);
    const more = 2 + Math.floor(hash(seed + 9) * 2);
    for (let i = 0; i < more; i++) {
      const a = a0 + 1.4 + (i / more) * TAU + hash(seed + i) * 0.5, d = 22 + hash(seed + i * 3) * 6, r = 50 - d - 2;
      peak(f, [Math.cos(a) * d, 0, Math.sin(a) * d], r, H * (0.42 + hash(seed + i * 5) * 0.24), 6, seed + 2 + i, [[1, 0.14], [0.68, 0.5], [0.32, 0.82]], 2);
    }
  });
}

/** A block of ice with a slab of snow on it that overhangs its edge. Its plan is uneven. */
function block(f: Form, x: number, y: number, z: number, r: number, h: number, n: number, seed: number): void {
  const t = Math.max(0.5, Math.min(2.2, r * 0.12));
  const side = mix(ICE.bergDeep, ICE.berg, Math.min(1, (y + h) / 30));
  lathe(f, [
    { r: r * 1.03, y: -1, c: darken(side, 0.25) },
    { r: r * 0.9, y: h, c: side, hard: true, c2: ICE.snowShade },
    { r: r * 0.98, y: h + t * 0.25, c: ICE.snowShade, hard: true },
    { r: r * 0.9, y: h + t, c: ICE.snow, hard: true },
    { r: 0, y: h + t * 1.1, c: ICE.snow },
  ], n, {
    o: [x, y, z], turn: seed, faceted: true,
    shape: (a) => 0.8 + 0.3 * hash(seed + Math.round((a / TAU) * n) * 1.9),
    stripe: (c, k, at) => (at <= h && k % 2 ? mix(c, ICE.pale, 0.3) : c),
  });
}

/** A floe: a plate of ice lying on the water, snow on top. */
function floe(f: Form, x: number, z: number, r: number, thick: number, seed: number): void {
  lathe(f, [
    { r, y: -0.5, c: ICE.pale },
    { r: r * 0.94, y: thick, c: ICE.pale, hard: true, c2: ICE.snow },
    { r: 0, y: thick, c: ICE.snow },
  ], 6, { o: [x, 0, z], turn: seed, faceted: true, shape: (a) => 0.78 + 0.34 * hash(seed + Math.round((a / TAU) * 6) * 2.1) });
}

/** A berg: a broad shelf, lower shelves beside it, and broken blocks riding on it off its middle, with floes round about. */
function berg(seed: number): THREE.BufferGeometry {
  const H = 39;
  return model(S, H, 2, (f) => {
    const a0 = hash(seed) * TAU, at = (a: number, d: number): [number, number] => [Math.cos(a0 + a) * d, Math.sin(a0 + a) * d];
    const h0 = 15 + hash(seed + 1) * 3;
    const [x0, z0] = at(0, 5); block(f, x0, 0, z0, 30, h0, 7, seed);
    const [x1, z1] = at(2.6, 24); block(f, x1, 0, z1, 19, 7 + hash(seed + 2) * 3, 6, seed + 1);
    const [x2, z2] = at(4.4, 27); block(f, x2, 0, z2, 13, 4 + hash(seed + 3) * 2, 5, seed + 2);
    const [x3, z3] = at(0.5, 14); block(f, x3, h0 + 1, z3, 16, 11 + hash(seed + 4) * 4, 6, seed + 3);
    const [x4, z4] = at(3.4, 7); block(f, x4, h0 + 1, z4, 10, 5 + hash(seed + 5) * 2, 5, seed + 4);
    for (let i = 0; i < 4; i++) { const [x, z] = at((i / 4) * TAU + hash(seed + i), 40 + hash(seed + i * 3) * 3); floe(f, x, z, 5 + hash(seed + i * 5) * 3, 1, seed + i); }
  });
}

/** Ice crystals standing in a mound of snow: one tall, the rest leaning out from it. */
function crystals(seed: number): THREE.BufferGeometry {
  const H = 72, T = 4;
  return model(S, H, 2, (f) => {
    const plan = chunkPlan(seed);
    lathe(f, [
      { r: 40, y: -1.5, c: ICE.snowShade },
      { r: 36, y: T * 0.6, c: ICE.snowShade, hard: true },
      { r: 22, y: T, c: ICE.snow },
      { r: 0, y: T + 1, c: ICE.snow },
    ], 9, { shape: (a) => plan(a), turn: seed, face: (c, side, row, half) => vary(c, 0.03, seed + side * 7 + row * 13 + half) });
    const count = 6;
    for (let i = 0; i < count; i++) {
      const first = i === 0, a = (i / (count - 1)) * TAU + hash(seed + i) * 0.6, d = first ? 0 : 13 + hash(seed + i * 3) * 13;
      const h = first ? H - T : 22 + hash(seed + i * 7) * 24, w = first ? 10 : 4.5 + hash(seed + i * 11) * 3.5, lean = first ? 2 : 5 + hash(seed + i * 13) * 6;
      crystal(f, [Math.cos(a) * d, T - 1.5, Math.sin(a) * d], [Math.cos(a) * (d + lean), T + h, Math.sin(a) * (d + lean)], w, ICE.crystalDeep, ICE.crystal, 6, 0.16);
    }
    for (let i = 0; i < 3; i++) { const a = hash(seed + 40 + i) * TAU; floe(f, Math.cos(a) * 43, Math.sin(a) * 43, 5 + hash(seed + i) * 2.5, 0.8, seed + i); }
  });
}

/** Floes for the water by the course. As wide as they are told, and as tall as they are. */
function floes(seed: number): THREE.BufferGeometry {
  return model(8, 1, 0.5, (f) => {
    floe(f, 0, 0, 4, 0.5, seed);
    floe(f, 5.4, 2.4, 1.9, 0.36, seed + 1);
    floe(f, -4, 5, 1.6, 0.3, seed + 2);
    floe(f, -2.4, -5.6, 2.1, 0.4, seed + 3);
  });
}

/** The ice spire a car is stopped by: on its cone, cut in long facets, with shards of ice standing round its foot. */
function iceSpire(seed: number): THREE.BufferGeometry {
  const H = S * 14;
  return model(S, H, 4, (f) => {
    spire(f, S, H, [0, 0.12, 0.3, 0.52, 0.76, 1], 6, seed,
      (a, _y, row) => 0.82 + 0.18 * hash(seed + row * 3.1 + Math.round((a / TAU) * 6) * 1.3),
      (side, row, y, half) => (row >= 4 && half === 0 ? ICE.pale : mix(ICE.crystalDeep, mix(ICE.crystal, ICE.pale, y * 0.6), ((side * 2 + row + half) % 3) / 2)),
      ICE.snow);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + hash(seed + i) * 0.8, d = S * 0.8, l = S * (1.1 + hash(seed + i * 3) * 1.2);
      crystal(f, [Math.cos(a) * d, -2, Math.sin(a) * d], [Math.cos(a) * (d + S * 0.22), l, Math.sin(a) * (d + S * 0.22)], S * 0.2, ICE.crystalDeep, ICE.crystal, 5, 0.3);
    }
  });
}

export const iceKit = (): KitSpec => ({
  props: [
    { make: () => mountain(11, 92), spread: 1, aspect: [1.3, 2.4], upTo: 0.3 },
    { make: () => mountain(29, 78), spread: 1, aspect: [1.1, 2], upTo: 0.52 },
    { make: () => berg(5), spread: 0.9, aspect: [0.6, 0.95], upTo: 0.8 },
    { make: () => crystals(17), spread: 0.8, aspect: [1, 1.9], upTo: 1.01 },
  ],
  scatter: () => floes(3),
  obstacles: [() => iceSpire(7), () => iceSpire(23)],
});
