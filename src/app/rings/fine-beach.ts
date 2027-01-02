import type * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, frond, geo, lathe, lighten, tube } from './gauntlet-forms.ts';
import { blades, chunkPlan, hash, vary } from './gauntlet-meadow.ts';
import { TAU, model, rock, spire, timber, type KitSpec } from './fine-base.ts';

/**
 * The Beach made again: islets of sand with palms that bend, stacks of weathered rock, a shoal with driftwood.
 * Every shape is closed: a palm's trunk goes into its crown, a rock has an underside, the sand a rim.
 */

const B = {
  sand: rgb(0xf0d79a), sandWet: rgb(0xc9a56a), sandLight: rgb(0xfff0c4), grass: rgb(0x58b84a),
  trunk: rgb(0x9a6b42), trunkDark: rgb(0x6e4a2c), leafLo: rgb(0x1f8a4c), leafHi: rgb(0x5fd06a),
  rock: rgb(0xb9ae98), rockDark: rgb(0x6f6a60), moss: rgb(0x6aa84f), wood: rgb(0x8a6a48), nut: rgb(0x5a3a20),
};
const S = 50;

/** An islet of sand: a wet rim at the water, dry sand above it, paler on its crown, with a patch of grass when told. Its top is near `T`. */
function islet(f: Form, R: number, T: number, seed: number, grass: boolean): void {
  const plan = chunkPlan(seed);
  lathe(f, [
    { r: R * 1.03, y: -1.5, c: darken(B.sandWet, 0.25) },
    { r: R * 0.97, y: T * 0.25, c: B.sandWet, hard: true },
    { r: R * 0.8, y: T * 0.7, c: B.sand, hard: true },
    { r: R * 0.45, y: T, c: mix(B.sand, B.sandLight, 0.6) },
    { r: 0, y: T + R * 0.02, c: grass ? B.grass : B.sandLight },
  ], 12, {
    shape: (a, _y, i) => plan(a) * (i === 3 ? 0.85 + 0.3 * hash(seed + Math.round((a / TAU) * 12)) : 1), turn: seed,
    face: (c, side, row, half) => vary(row === 3 && grass ? mix(B.grass, B.leafHi, hash(seed + side * 3.1) * 0.35) : c, 0.05, seed * 3 + side * 7 + row * 13 + half),
  });
}

/** A palm: a ringed trunk that bends as it rises, a knot of coconuts, and a crown of fronds that droop. */
function palm(f: Form, x: number, y: number, z: number, h: number, seed: number, fronds = 7): void {
  const dir = hash(seed) * TAU, bend = h * (0.12 + hash(seed + 1) * 0.16);
  const at = (t: number): V3 => [x + Math.cos(dir) * bend * t * t, y - 1 + (h + 1) * t, z + Math.sin(dir) * bend * t * t];
  const segs = 6, w = h * 0.045;
  tube(f, Array.from({ length: segs + 1 }, (_, i) => at(i / segs)), (t) => w * (t < 0.01 ? 1.5 : 1.05 - 0.4 * t), 6, (t) => (Math.round(t * segs) % 2 ? B.trunk : B.trunkDark), { faceted: true });
  const top = at(1);
  geo(f, [top[0], top[1] - h * 0.01, top[2]], h * 0.045, h * 0.04, h * 0.045, 0, () => B.nut, { yaw: seed });
  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * TAU + hash(seed + i * 3) * 0.5;
    const tone = mix(B.leafLo, B.leafHi, 0.35 + hash(seed + i * 7) * 0.65);
    frond(f, top, yaw, h * (0.36 + hash(seed + i * 5) * 0.1), h * 0.13, h * (0.05 + hash(seed + i * 11) * 0.06), h * (0.2 + hash(seed + i * 13) * 0.12), tone, B.leafLo, 3);
  }
}

/** A few stones, tufts of grass and a shell-pale pebble on the sand, on a circle round the islet's middle. */
function dress(f: Form, R: number, T: number, seed: number, stones: number, tufts: number, tall = 3.5): void {
  const plan = chunkPlan(seed);
  for (let i = 0; i < stones; i++) {
    const a = i * 2.39996 + seed, d = (0.5 + 0.3 * hash(seed + i)) * R * plan(a);
    rock(f, Math.cos(a) * d, T * 0.55 - 0.5, Math.sin(a) * d, 2.4 + hash(seed + i * 3) * 2.4, 2 + hash(seed + i * 5) * 1.6, 2.4 + hash(seed + i * 7) * 2, seed + i, B.rockDark, B.rock);
  }
  for (let i = 0; i < tufts; i++) {
    const a = i * 2.39996 + seed * 1.7 + 1, d = (0.12 + 0.3 * hash(seed + i * 9)) * R;
    blades(f, Math.cos(a) * d, T * 0.9, Math.sin(a) * d, tall * (0.8 + hash(seed + i) * 0.5), mix(B.grass, B.leafHi, hash(seed + i * 2)), seed + i, 3);
  }
}

/** An islet with palms on it: the tallest near its middle, the others leaning away. */
function palmIsland(seed: number, palms: number, H: number): THREE.BufferGeometry {
  return model(S, H, 2, (f) => {
    const T = 6.5;
    islet(f, 46, T, seed, true);
    for (let i = 0; i < palms; i++) {
      const a = (i / palms) * TAU + hash(seed + i), d = i === 0 ? 3 : 15 + hash(seed + i * 3) * 8;
      palm(f, Math.cos(a) * d, T * (i ? 0.85 : 1), Math.sin(a) * d, (i === 0 ? 0.88 : 0.58 + hash(seed + i * 5) * 0.2) * (H - T), seed + i * 2, i === 0 ? 7 : 6);
    }
    dress(f, 46, T, seed, 4, 4);
  });
}

/** A stack of weathered rock: layers that step out a little over the one below, each narrower than the last, under a cap of moss. */
function stack(f: Form, x: number, z: number, r: number, h: number, layers: number, sides: number, seed: number): void {
  const pts: { r: number; y: number; c: RGB; hard: boolean; c2?: RGB }[] = [{ r: r * 1.1, y: -1.5, c: B.rockDark, hard: true }];
  let rad = r;
  for (let l = 0; l < layers; l++) {
    const band = l % 2 ? B.rock : mix(B.rock, B.rockDark, 0.55), next = rad * (0.82 + hash(seed + l) * 0.1), y1 = ((l + 1) / layers) * h;
    if (l) pts.push({ r: rad * 1.07, y: (l / layers) * h, c: darken(band, 0.25), hard: true });
    pts.push({ r: next, y: y1, c: band, hard: true, c2: l === layers - 1 ? B.moss : undefined });
    rad = next;
  }
  pts.push({ r: rad * 0.5, y: h + r * 0.06, c: lighten(B.moss, 0.1), hard: false }, { r: 0, y: h + r * 0.08, c: lighten(B.moss, 0.15), hard: false });
  lathe(f, pts, sides, { o: [x, 0, z], turn: seed, faceted: true, shape: (a) => 0.88 + 0.2 * hash(seed + Math.round((a / TAU) * sides) * 1.7), stripe: (c, k) => mix(c, B.rockDark, (k % 3) * 0.14) });
}

/** Sea stacks standing together: one tall, three lesser, with fallen stones in the water round them. */
function seaStacks(seed: number): THREE.BufferGeometry {
  const H = 72;
  return model(S, H, 2.5, (f) => {
    for (let i = 0; i < 4; i++) {
      const a = (i / 3) * TAU + hash(seed + i), d = i === 0 ? 0 : 23 + hash(seed + i * 3) * 8;
      stack(f, Math.cos(a) * d, Math.sin(a) * d, i === 0 ? 18 : 10 + hash(seed + i * 5) * 4, i === 0 ? H - 2 : H * (0.35 + hash(seed + i * 7) * 0.4), i === 0 ? 5 : 3, i === 0 ? 7 : 5, seed + i);
    }
    for (let i = 0; i < 5; i++) {
      const a = hash(seed + 20 + i) * TAU, d = 30 + hash(seed + i * 9) * 14;
      rock(f, Math.cos(a) * d, -1, Math.sin(a) * d, 4 + hash(seed + i) * 3.5, 3.5, 4 + hash(seed + i * 2) * 3, seed + i, B.rockDark, B.rock);
    }
  });
}

/** A shoal: a higher bank of sand with stones, tall grass and a length of driftwood on it. */
function shoal(seed: number): THREE.BufferGeometry {
  const H = 25;
  return model(S, H, 2, (f) => {
    const T = 7;
    islet(f, 46, T, seed, true);
    dress(f, 46, T, seed, 5, 6, 12);
    rock(f, 14, T * 0.5, -12, 8, 7, 7, seed + 40, B.rockDark, B.rock, { detail: 1 });
    timber(f, [-24, T * 0.72, 13], [2, T * 0.95, 25], 1.9, 1.5, 5, (n) => mix(darken(B.wood, 0.3), B.wood, 0.5 + n[1] * 0.5), B.sandLight, B.wood);
  });
}

/** A low bar of sand for the water by the course, with stones and grass on it. As wide as it is told, and as tall as it is. */
export function bar(seed: number, round?: (f: Form) => void): THREE.BufferGeometry {
  return model(8, 1, 0.5, (f) => {
    round?.(f);
    const plan = chunkPlan(seed);
    lathe(f, [
      { r: 6.3, y: -0.5, c: darken(B.sandWet, 0.2) },
      { r: 5.6, y: 0.3, c: B.sandWet, hard: true },
      { r: 3.4, y: 0.47, c: B.sand },
      { r: 0, y: 0.5, c: B.sandLight },
    ], 9, { shape: (a) => plan(a) * 1.1, turn: seed, face: (c, side, row, half) => vary(c, 0.05, seed + side * 7 + row * 13 + half) });
    rock(f, 2.4, 0.2, 0.8, 1.6, 0.7, 1.4, seed, B.rockDark, B.rock);
    rock(f, -2, 0.25, -1.6, 1.1, 0.5, 1, seed + 1, B.rockDark, B.rock);
    blades(f, -0.8, 0.4, 2.4, 1.1, B.grass, seed, 3);
  });
}

/** The sea stack a car is stopped by: strata on its cone, every other one standing a little proud, moss on its top and flat stones at its foot. */
function stackSpire(seed: number): THREE.BufferGeometry {
  const H = S * 14;
  return model(S, H, 4, (f) => {
    const rows = [0, 0.1, 0.22, 0.34, 0.48, 0.62, 0.76, 0.9, 1];
    spire(f, S, H, rows, 7, seed,
      (a, _y, row) => (row % 2 ? 0.9 : 1) * (0.93 + 0.07 * hash(seed + row * 3.1 + Math.round((a / TAU) * 7) * 1.3)),
      (side, row) => (row >= 7 ? B.moss : mix(row % 2 ? B.rock : mix(B.rock, B.rockDark, 0.6), B.rockDark, (side % 4) * 0.08)),
      B.moss, { top: 1.012 });
    for (let i = 0; i < 5; i++) {
      const a = hash(seed + i) * TAU, d = S * (0.8 + hash(seed + i * 3) * 0.15), r = S * (0.16 + hash(seed + i * 5) * 0.1);
      rock(f, Math.cos(a) * d, -3, Math.sin(a) * d, r, S * 0.3, r, seed + i, B.rockDark, B.rock);
    }
  });
}

export const beachKit = (): KitSpec => ({
  props: [
    { make: () => palmIsland(12, 3, 56), spread: 0.95, aspect: [0.95, 1.3], upTo: 0.36 },
    { make: () => palmIsland(27, 2, 60), spread: 0.85, aspect: [1, 1.4], upTo: 0.6 },
    { make: () => seaStacks(18), spread: 0.8, aspect: [1, 1.9], upTo: 0.8 },
    { make: () => shoal(33), spread: 0.9, aspect: [0.4, 0.6], upTo: 1.01 },
  ],
  scatter: () => bar(14),
  obstacles: [() => stackSpire(6), () => stackSpire(25)],
});
