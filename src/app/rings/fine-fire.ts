import type * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, lathe, tube } from './gauntlet-forms.ts';
import { chunkPlan, hash, vary } from './gauntlet-meadow.ts';
import { TAU, crystal, model, rock, spire, type KitSpec } from './fine-base.ts';

/**
 * The Fire made again: volcanoes with a crater and lava running down them, columns of basalt standing in a pool,
 * fields of black shards with burnt trees. Every shape is closed. Lava is told from rock by its colour alone, as
 * before; what lies in a hollow (a crater, a pool) is added after the shade is painted, so it is never dimmed.
 */

const F = {
  rock: rgb(0x4a2b2c), rockDark: rgb(0x1f1416), ash: rgb(0x6a4640), crust: rgb(0x7a2a1c),
  lava: rgb(0xff5a14), lavaHot: rgb(0xffb02e), lavaDeep: rgb(0xe8300c), char: rgb(0x1a1213),
};
const S = 50;

/** The outline of a volcano: where its flank turns, as shares of its foot's radius and of its height, up to the crater's rim. */
const FLANK: readonly [number, number][] = [[1, 0.06], [0.72, 0.3], [0.48, 0.56], [0.3, 0.8], [0.2, 1]];

/**
 * A volcano: a cone that steepens toward a crater, lava in the crater and in streams down some of its sides, and
 * two small cones against its foot.
 */
function volcano(seed: number, H: number): THREE.BufferGeometry {
  const R = 40, sides = 10, rim = FLANK.length;
  const flows = Array.from({ length: 3 + Math.floor(hash(seed) * 2) }, (_, i) => ({ side: Math.floor(hash(seed + i * 7) * sides), from: 1 + Math.floor(hash(seed + i * 3) * 3), bend: hash(seed + i * 5) > 0.5 ? 1 : sides - 1 }));
  const lavaAt = (side: number, row: number): boolean => row >= 1 && row <= rim && flows.some((fl) => row >= fl.from && (fl.side + (row < 3 ? fl.bend : 0)) % sides === side);
  return model(S, H, 2.5, (f) => {
    lathe(f, [
      { r: R * 1.05, y: -1.5, c: F.rockDark },
      ...FLANK.map(([k, y]) => ({ r: R * k, y: H * y, c: F.rock, hard: true })),
      { r: R * 0.15, y: H * 0.96, c: F.crust },
    ], sides, {
      turn: seed,
      shape: (a, _y, i) => (i === 0 || i >= rim ? 1 : 0.86 + 0.22 * hash(seed + i * 5.3 + Math.round((a / TAU) * sides) * 1.7)),
      face: (_c, side, row, half) => {
        const n = seed * 3 + side * 7 + row * 13 + half;
        if (lavaAt(side, row)) return mix(F.lavaHot, F.lavaDeep, Math.min(1, (rim - row) / 4 + (hash(n) - 0.5) * 0.3));
        if (row >= rim) return vary(F.crust, 0.1, n);
        return vary(mix(mix(F.rockDark, F.rock, 0.3 + 0.7 * hash(n + 1)), row >= 3 ? F.crust : F.ash, 0.15 + hash(n + 2) * 0.3 + (row >= 3 ? 0.2 : 0)), 0.06, n);
      },
    });
    for (let i = 0; i < 2; i++) {
      const a = hash(seed + 11 + i) * TAU + i * 2.6, d = 31, r = 15 - i * 3, h = H * (0.26 - i * 0.05);
      lathe(f, [
        { r: r * 1.08, y: -1.5, c: F.rockDark },
        { r: r * 0.7, y: h * 0.5, c: F.rock, hard: true },
        { r: r * 0.32, y: h, c: F.ash, hard: true },
        { r: 0, y: h * 0.94, c: F.crust },
      ], 6, { o: [Math.cos(a) * d, 0, Math.sin(a) * d], turn: seed + i, face: (c, side, row, half) => vary(mix(F.rockDark, c, 0.45 + ((side + row) % 3) * 0.25), 0.07, seed + side * 7 + row * 13 + half) });
    }
    for (let i = 0; i < 3; i++) {
      const a = hash(seed + 30 + i) * TAU;
      rock(f, Math.cos(a) * 43, -1, Math.sin(a) * 43, 5 - i, 4 - i * 0.6, 4.6 - i, seed + i, F.rockDark, F.ash);
    }
  }, {
    // The crater's lava: from inside the rim's rock down to the middle.
    glow: (f) => lathe(f, [
      { r: R * 0.175, y: H * 0.975, c: F.lava },
      { r: R * 0.09, y: H * 0.9, c: F.lavaHot },
      { r: 0, y: H * 0.89, c: F.lavaHot },
    ], sides, { turn: seed, faceted: true }),
  });
}

/** A six-sided column of basalt with a flat top of colour `cap`; left open above when there is none, for a molten top put on it after. */
function column(f: Form, x: number, z: number, r: number, h: number, seed: number, cap: RGB | null): void {
  lathe(f, [
    { r, y: -1, c: F.rockDark },
    { r: r * 0.95, y: h, c: F.rock, hard: true, c2: cap ?? F.rockDark },
    ...(cap ? [{ r: 0, y: h, c: cap }] : []),
  ], 6, { o: [x, 0, z], turn: seed, faceted: true, stripe: (c, side) => (c === cap ? c : mix(F.rockDark, seed % 2 ? F.rock : F.ash, 0.15 + (side % 3) * 0.3)) });
}

/**
 * Columns of cooled lava standing close together in a pool, like the pipes of an organ: tallest in the middle and
 * stepping down outward. A few low ones at the rim are still molten on top.
 */
function basalt(seed: number): THREE.BufferGeometry {
  const H = 50;
  const cols = Array.from({ length: 15 }, (_, i) => {
    const a = i * 2.4 + hash(seed + i) * 0.5, d = i === 0 ? 0 : (0.14 + Math.sqrt(i / 15) * 0.5) * S;
    const h = Math.max(0.12, 0.98 - (d / S) * 1.25 + (hash(seed + i * 3) - 0.5) * 0.16) * (H - 1);
    return { x: Math.cos(a) * d, z: Math.sin(a) * d, r: (0.105 + hash(seed + i * 5) * 0.035) * S, h, molten: h < 0.3 * H && hash(seed + i * 7) > 0.4, i };
  });
  const plan = chunkPlan(seed);
  return model(S, H, 2, (f) => {
    cols.forEach((c) => column(f, c.x, c.z, c.r, c.h, seed + c.i, c.molten ? null : mix(F.ash, F.crust, 0.3 + hash(seed + c.i * 9) * 0.4)));
  }, {
    glow: (f) => {
      lathe(f, [
        { r: 47, y: -1, c: F.lavaDeep },
        { r: 44, y: 1, c: F.lava, hard: true },
        { r: 0, y: 1.2, c: F.lava },
      ], 11, { shape: (a) => plan(a), turn: seed, face: (c, side, row, half) => vary(row ? mix(c, F.lavaHot, hash(seed + side * 3.7 + half) * 0.45) : c, 0.05, seed + side * 7 + half) });
      cols.filter((c) => c.molten).forEach((c) => lathe(f, [{ r: c.r * 0.95, y: c.h, c: F.lava }, { r: 0, y: c.h + 0.05, c: F.lavaHot }], 6, { o: [c.x, 0, c.z], turn: seed + c.i, faceted: true }));
    },
  });
}

/** A burnt tree: a black trunk that leans, with two or three bare limbs. */
function burnt(f: Form, x: number, y: number, z: number, h: number, seed: number): void {
  const a = hash(seed) * TAU, lean = h * 0.16, dx = Math.cos(a), dz = Math.sin(a);
  const at = (t: number): V3 => [x + dx * lean * t * t, y + h * t, z + dz * lean * t * t];
  tube(f, [[x, y - 1, z], at(0.5), at(1)], (t) => h * 0.055 * (1 - t) ** 0.8, 4, (t) => mix(F.char, F.rock, t * 0.5), { faceted: true });
  for (let i = 0; i < 2; i++) {
    const b = a + 1.7 + i * 2.6, l = h * (0.32 - 0.08 * i), p = at(0.45 + i * 0.2);
    tube(f, [p, [p[0] + Math.cos(b) * l * 0.7, p[1] + l * 0.5, p[2] + Math.sin(b) * l * 0.7], [p[0] + Math.cos(b + 0.4) * l, p[1] + l * 1.1, p[2] + Math.sin(b + 0.4) * l]], (t) => h * 0.026 * (1 - t) ** 0.8, 3, F.char, { faceted: true });
  }
}

/** A field of black shards on a shelf of rock, with burnt trees and stones among them; a few of the stones still glow. */
function shards(seed: number): THREE.BufferGeometry {
  const H = 70, T = 2.5;
  const embers: [number, number, number][] = [];
  return model(S, H, 2, (f) => {
    const plan = chunkPlan(seed);
    lathe(f, [
      { r: 47, y: -1.5, c: darken(F.rockDark, 0.2) },
      { r: 44, y: T * 0.7, c: F.rockDark, hard: true },
      { r: 26, y: T, c: F.rock },
      { r: 0, y: T + 0.8, c: F.rock },
    ], 9, { shape: (a) => plan(a), turn: seed, face: (c, side, row, half) => vary(c, 0.1, seed + side * 7 + row * 13 + half) });
    for (let i = 0; i < 5; i++) {
      const first = i === 0, a = (i / 4) * TAU + hash(seed + i) * 0.5, d = first ? 2 : 18 + hash(seed + i * 3) * 11;
      const h = first ? H - T - 1 : (0.34 + hash(seed + i * 5) * 0.36) * H, w = first ? 11 : 5.5 + hash(seed + i * 7) * 3.5, tilt = first ? 2.5 : 6 + hash(seed + i * 9) * 5;
      crystal(f, [Math.cos(a) * d, T - 1, Math.sin(a) * d], [Math.cos(a) * (d + tilt), T + h, Math.sin(a) * (d + tilt)], w, F.rockDark, mix(F.rock, F.crust, 0.35), 5, 0.42, F.crust);
    }
    for (let i = 0; i < 3; i++) {
      const a = hash(seed + 20 + i) * TAU, d = 28 + hash(seed + i * 11) * 12;
      burnt(f, Math.cos(a) * d, T, Math.sin(a) * d, (0.4 + hash(seed + i * 13) * 0.25) * H, seed + i);
    }
    for (let i = 0; i < 4; i++) {
      const a = hash(seed + 40 + i) * TAU, d = 15 + hash(seed + i * 17) * 27, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (hash(seed + i * 19) > 0.6) embers.push([x, z, 3 + hash(seed + i) * 2]);
      else rock(f, x, T - 0.8, z, 3 + hash(seed + i) * 2.5, 2.6, 3.4, seed + i, F.rockDark, F.ash);
    }
  }, { glow: (f) => embers.forEach(([x, z, s], i) => rock(f, x, T - 0.8, z, s, s * 0.7, s, seed + i, F.lavaDeep, F.lavaHot)) });
}

/** Where the slabs of the floor's clutter lie, and how big each is. */
const SLABS: readonly [number, number, number][] = [[0, 0, 3.7], [5.3, 2.2, 1.8], [-4, 4.5, 1.6], [-2.2, -5.3, 2]];

/** Slabs of cooled crust for the floor by the course, each on a molten seam that shows under its edge. As wide as they are told, and as tall as they are. */
function slabs(seed: number): THREE.BufferGeometry {
  const corner = (i: number) => (a: number): number => 0.8 + 0.3 * hash(seed + i * 9 + Math.round((a / TAU) * 6) * 1.9);
  return model(8, 1, 0.5, (f) => {
    SLABS.forEach(([x, z, r], i) => lathe(f, [
      { r: r * 0.6, y: 0.2, c: F.rockDark },
      { r, y: 0.22, c: F.rockDark, hard: true },
      { r: r * 0.9, y: 0.6, c: F.rock, hard: true },
      { r: 0, y: 0.62, c: mix(F.rock, F.ash, 0.5) },
    ], 6, { o: [x, 0, z], turn: seed + i, faceted: true, shape: corner(i) }));
  }, {
    glow: (f) => SLABS.forEach(([x, z, r], i) => lathe(f, [
      { r: r * 1.14, y: -0.3, c: F.lavaDeep },
      { r: r * 1.1, y: 0.21, c: F.lava, hard: true },
      { r: r * 0.55, y: 0.21, c: F.lava },
    ], 6, { o: [x, 0, z], turn: seed + i, faceted: true, shape: corner(i) })),
  });
}

/** The spike of lava rock a car is stopped by: on its cone, veins of lava in its lower part, and stubs of basalt round its foot, some molten on top. */
function lavaSpike(seed: number): THREE.BufferGeometry {
  const H = S * 14;
  const stubs = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * TAU + hash(seed + i) * 0.4, d = S * (0.8 + hash(seed + i * 3) * 0.12);
    return { x: Math.cos(a) * d, z: Math.sin(a) * d, r: S * (0.22 + hash(seed + i * 5) * 0.08), h: S * (0.4 + hash(seed + i * 7) * 0.7), molten: hash(seed + i * 9) > 0.6, i };
  });
  return model(S, H, 4, (f) => {
    spire(f, S, H, [0, 0.12, 0.3, 0.5, 0.72, 1], 5, seed,
      (a, _y, row) => 0.8 + 0.2 * hash(seed + row * 3.1 + Math.round((a / TAU) * 5) * 1.3),
      (side, row, y, half) => (half === 1 && y < 0.7 && hash(seed + side * 3.7 + row * 6.1) > 0.55 ? mix(F.lava, F.lavaDeep, y * 1.4) : mix(F.rockDark, F.rock, ((side + row) % 3) * 0.4 + y * 0.2)),
      F.crust);
    stubs.forEach((s) => column(f, s.x, s.z, s.r, s.h, seed + s.i, s.molten ? null : F.ash));
  }, { glow: (f) => stubs.filter((s) => s.molten).forEach((s) => lathe(f, [{ r: s.r * 0.95, y: s.h, c: F.lava }, { r: 0, y: s.h + 0.5, c: F.lavaHot }], 6, { o: [s.x, 0, s.z], turn: seed + s.i, faceted: true })) });
}

export const fireKit = (): KitSpec => ({
  props: [
    { make: () => volcano(9, 68), spread: 1, aspect: [1, 1.7], upTo: 0.3 },
    { make: () => volcano(41, 82), spread: 1, aspect: [1.2, 2.1], upTo: 0.52 },
    { make: () => basalt(15), spread: 0.85, aspect: [0.7, 1.3], upTo: 0.78 },
    { make: () => shards(22), spread: 0.9, aspect: [1, 1.8], upTo: 1.01 },
  ],
  scatter: () => slabs(10),
  obstacles: [() => lavaSpike(3), () => lavaSpike(37)],
});
