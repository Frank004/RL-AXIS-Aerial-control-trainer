import type * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, tube } from './gauntlet-forms.ts';
import { chunkPlan, hash, vary } from './gauntlet-meadow.ts';
import { TAU, crystal, model, rock, spire, type KitSpec } from './fine-base.ts';

/**
 * The Caves made again: crags, crystals, great mushrooms and dripstone, every shape closed. What glows (crystals,
 * mushroom caps) is told from rock by its colour alone, as before, and is added after the shade is painted so that
 * no hollow dims it.
 */

const C = {
  rockDark: rgb(0x28213c), rockMid: rgb(0x4f4361), rockWarm: rgb(0x8e6f5c), rockFloor: rgb(0x322944),
  cyan: rgb(0x42e8ff), gold: rgb(0xffd23f), violet: rgb(0xbe72ff),
  pink: rgb(0xe83b6e), purple: rgb(0x8a5cff), stem: rgb(0xc4b8cf),
  vine: rgb(0x3a4d3f),
};
const GEMS: RGB[] = [C.violet, C.cyan, C.gold];
const S = 50;

const stoneFace = (seed: number) => (c: RGB, side: number, row: number, half: number): RGB => vary(mix(C.rockDark, c, 0.5 + 0.5 * ((side * 2 + row) % 3) / 2), 0.07, seed * 3 + side * 7 + row * 13 + half);

/** A low shelf of the cavern's floor, its outline uneven: what a cluster stands on. Its top is near `T`. */
function shelf(f: Form, R: number, T: number, seed: number): void {
  const plan = chunkPlan(seed);
  lathe(f, [
    { r: R * 1.03, y: -1.5, c: darken(C.rockDark, 0.3) },
    { r: R * 0.98, y: T * 0.6, c: C.rockDark, hard: true },
    { r: R * 0.88, y: T, c: C.rockFloor, hard: true },
    { r: R * 0.5, y: T + R * 0.02, c: C.rockMid },
    { r: 0, y: T + R * 0.03, c: C.rockMid },
  ], 10, { shape: (a) => plan(a), turn: seed, face: (c, side, row, half) => vary(c, 0.08, seed * 3 + side * 7 + row * 13 + half) });
}

/** A mass of rock that narrows to a broken top: the sides step in at each row, each by its own amount. */
function mass(f: Form, o: V3, r: number, h: number, sides: number, seed: number, rows: readonly [number, number][]): void {
  lathe(f, [
    { r: r * 1.06, y: -1.5, c: C.rockDark },
    ...rows.map(([k, y], i) => ({ r: r * k, y: h * y, c: i < rows.length - 1 ? mix(C.rockDark, C.rockMid, 0.3 + y) : C.rockWarm, hard: true })),
    { r: 0, y: h, c: C.rockWarm },
  ], sides, { o, turn: seed, shape: (a, _y, i) => (i === 0 ? 1 : 0.8 + 0.28 * hash(seed + i * 5.3 + Math.round((a / TAU) * sides) * 1.7)), face: stoneFace(seed) });
}

/** A stalagmite: dripstone in bands that narrow to a point. `down` hangs it from `y` instead: a stalactite. */
function dripstone(f: Form, x: number, y: number, z: number, h: number, r: number, seed: number, sides = 6, down = false): void {
  const band = (i: number): RGB => (i % 2 ? C.rockMid : C.rockWarm);
  const rows: [number, number][] = h > r * 4 ? [[1, 0.1], [0.7, 0.38], [0.46, 0.64], [0.2, 0.86]] : [[1, 0.12], [0.62, 0.5], [0.24, 0.82]];
  const wide = (a: number, i: number): number => 0.86 + 0.28 * hash(seed + i * 3.7 + Math.round((a / TAU) * sides) * 2.3);
  if (down) {
    // From the point up to the roof, where it goes on into the rock it hangs from.
    lathe(f, [
      { r: 0, y: -h, c: C.rockWarm },
      ...[...rows].reverse().map(([k, t], i) => ({ r: r * k, y: -h * t, c: band(i), hard: true })),
      { r: r * 1.15, y: 0, c: C.rockDark, hard: true },
      { r: 0, y: 0, c: C.rockDark },
    ], sides, { o: [x, y, z], turn: seed, shape: (a, _y, i) => wide(a, i), face: stoneFace(seed) });
    return;
  }
  lathe(f, [
    { r: r * 1.25, y: -1, c: C.rockDark },
    ...rows.map(([k, t], i) => ({ r: r * k, y: h * t, c: band(i), hard: true })),
    { r: 0, y: h, c: C.rockWarm },
  ], sides, { o: [x, y, z], turn: seed, shape: (a, _y, i) => wide(a, i), face: stoneFace(seed) });
}

/** Where a great mushroom's stem bends and where it meets its cap. */
function shroomAt(x: number, y: number, z: number, h: number, capR: number, seed: number): { mid: V3; top: V3 } {
  const lx = (hash(seed) - 0.5) * capR * 0.5, lz = (hash(seed + 1) - 0.5) * capR * 0.5;
  return { mid: [x + lx * 0.55, y + h * 0.45, z + lz * 0.55], top: [x + lx, y + h * 0.8, z + lz] };
}

/** The stem of a great mushroom: pale, leaning, wider at its foot. It ends inside the cap. */
function stem(f: Form, x: number, y: number, z: number, h: number, capR: number, seed: number): void {
  const { mid, top } = shroomAt(x, y, z, h, capR, seed);
  tube(f, [[x, y - 1, z], mid, [top[0], top[1] + h * 0.08, top[2]]], (t) => capR * (0.25 - 0.1 * t), 5, (t) => mix(darken(C.stem, 0.45), C.stem, t), { faceted: true });
}

/** Its cap: gills underneath that close on the stem, a flared rim and a low dome. It lights itself. */
function cap(f: Form, x: number, y: number, z: number, h: number, capR: number, col: RGB, seed: number): void {
  const { top } = shroomAt(x, y, z, h, capR, seed);
  const gill = darken(C.stem, 0.3);
  lathe(f, [
    { r: capR * 0.12, y: h * 0.03, c: darken(gill, 0.35) },
    { r: capR, y: -h * 0.05, c: gill, hard: true, c2: darken(col, 0.3) },
    { r: capR * 0.74, y: h * 0.1, c: col, hard: true },
    { r: capR * 0.34, y: h * 0.18, c: lighten(col, 0.18) },
    { r: 0, y: h * 0.2, c: lighten(col, 0.3) },
  ], 7, { o: top, turn: seed, faceted: true, shape: (a, _y, i) => (i === 1 ? 0.9 + 0.2 * hash(seed + Math.round((a / TAU) * 7)) : 1) });
}

/** A crag of the cavern: a broken mass of rock with two shoulders, boulders at its foot, and crystals growing out of its flanks. */
function crag(seed: number): THREE.BufferGeometry {
  const H = 80, a0 = hash(seed) * TAU;
  const gems: { a: V3; b: V3; r: number; col: RGB }[] = [];
  for (let i = 0; i < 4; i++) {
    const a = a0 + (i / 4) * TAU + hash(seed + i) * 0.8, d = 24 + hash(seed + i * 3) * 10, y = 14 + hash(seed + i * 7) * 22, l = 15 + hash(seed + i * 11) * 9;
    const from: V3 = [Math.cos(a) * (d - 8), y, Math.sin(a) * (d - 8)];
    gems.push({ a: from, b: [Math.cos(a) * (d + l * 0.45), y + l, Math.sin(a) * (d + l * 0.45)], r: 3.6, col: GEMS[i % 3] });
  }
  return model(S, H, 2.5, (f) => {
    mass(f, [Math.cos(a0) * 5, 0, Math.sin(a0) * 5], 33, H, 8, seed, [[1, 0.12], [0.8, 0.36], [0.55, 0.6], [0.3, 0.84]]);
    mass(f, [Math.cos(a0 + 2.4) * 24, 0, Math.sin(a0 + 2.4) * 24], 21, H * 0.62, 6, seed + 3, [[1, 0.15], [0.68, 0.5], [0.34, 0.82]]);
    mass(f, [Math.cos(a0 + 4.6) * 25, 0, Math.sin(a0 + 4.6) * 25], 19, H * 0.46, 6, seed + 5, [[1, 0.16], [0.66, 0.52], [0.3, 0.84]]);
    for (let i = 0; i < 3; i++) {
      const a = a0 + 0.9 + i * 2.2;
      rock(f, Math.cos(a) * 40, -1, Math.sin(a) * 40, 7 - i, 6 - i, 6.5 - i, seed + i, C.rockDark, C.rockMid);
    }
  }, { glow: (f) => gems.forEach((g) => crystal(f, g.a, g.b, g.r, darken(g.col, 0.35), g.col, 5)) });
}

/** Crystals standing together on a shelf of rock: one tall, the rest leaning out from it. */
function crystals(seed: number): THREE.BufferGeometry {
  const H = 72, T = 3.5, main = GEMS[seed % 3], other = GEMS[(seed + 1) % 3];
  return model(S, H, 2, (f) => {
    shelf(f, 44, T, seed);
    for (let i = 0; i < 4; i++) {
      const a = hash(seed + i * 9) * TAU, d = 30 + hash(seed + i * 5) * 9;
      rock(f, Math.cos(a) * d, T - 1, Math.sin(a) * d, 5 + (i % 2) * 2, 4, 5, seed + i, C.rockDark, C.rockMid);
    }
  }, {
    glow: (f) => {
      const count = 7;
      for (let i = 0; i < count; i++) {
        const first = i === 0, a = (i / (count - 1)) * TAU + hash(seed + i) * 0.5;
        const d = first ? 0 : 11 + hash(seed + i * 3) * 15, h = first ? H - T - 1 : 20 + hash(seed + i * 7) * 30, w = first ? 9 : 4 + hash(seed + i * 11) * 3.5;
        const lean = first ? 2 : 6 + hash(seed + i * 13) * 7, col = i % 3 === 2 ? other : main;
        crystal(f, [Math.cos(a) * d, T - 1, Math.sin(a) * d], [Math.cos(a) * (d + lean), T + h, Math.sin(a) * (d + lean)], w, mix(col, C.rockDark, 0.35), col);
      }
    },
  });
}

/** Great mushrooms of four heights on a shelf, with small crystals and stones under them. */
function mushrooms(seed: number): THREE.BufferGeometry {
  const H = 56, T = 3;
  const all: [number, number, number, number, RGB][] = [[-7, 3, 51, 19, C.pink], [19, -11, 37, 14, C.purple], [9, 21, 27, 11, C.pink], [-23, -14, 20, 8.5, C.purple]];
  return model(S, H, 2, (f) => {
    shelf(f, 45, T, seed);
    all.forEach(([x, z, h, r], i) => stem(f, x, T, z, h, r, seed + i * 4));
    for (let i = 0; i < 3; i++) {
      const a = hash(seed + i * 9) * TAU, d = 20 + hash(seed + i * 5) * 19;
      rock(f, Math.cos(a) * d, T - 1, Math.sin(a) * d, 5, 3.6, 4.5, seed + i, C.rockDark, C.rockWarm);
    }
  }, {
    glow: (f) => {
      all.forEach(([x, z, h, r, col], i) => cap(f, x, T, z, h, r, col, seed + i * 4));
      for (let i = 0; i < 3; i++) {
        const a = hash(seed + 20 + i * 9) * TAU, d = 30 + hash(seed + i * 5) * 9;
        crystal(f, [Math.cos(a) * d, T - 0.5, Math.sin(a) * d], [Math.cos(a) * (d + 3), T + 9 + i * 3, Math.sin(a) * (d + 3)], 2.3, darken(C.gold, 0.3), C.gold, 4);
      }
    },
  });
}

/** Stalagmites standing together: a tall one and four lesser, on a low mound of flowstone. */
function stalagmites(seed: number): THREE.BufferGeometry {
  const H = 78, T = 2.5;
  return model(S, H, 2, (f) => {
    shelf(f, 42, T, seed);
    const count = 5;
    for (let i = 0; i < count; i++) {
      const first = i === 0, a = (i / (count - 1)) * TAU + hash(seed + i) * 0.6, d = first ? 0 : 19 + hash(seed + i * 3) * 11;
      dripstone(f, Math.cos(a) * d, T - 0.5, Math.sin(a) * d, first ? H - T : 30 + hash(seed + i * 7) * 30, first ? 14 : 7 + hash(seed + i * 11) * 4.5, seed + i, first ? 6 : 5);
    }
  });
}

/** A piece of the cavern's roof with stalactites hanging from it, two of them tipped with crystal, and thin roots between. */
function stalactites(seed: number): THREE.BufferGeometry {
  const H = 80;
  const fangs: { x: number; z: number; len: number; w: number; gem: boolean }[] = [];
  for (let i = 0; i < 7; i++) {
    const first = i === 0, a = (i / 6) * TAU + hash(seed + i) * 0.6, d = first ? 2 : 13 + hash(seed + i * 3) * 14;
    fangs.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, len: first ? H * 0.88 : H * (0.32 + hash(seed + i * 7) * 0.42), w: first ? 11 : 5 + hash(seed + i * 11) * 4, gem: i === 2 || i === 5 });
  }
  return model(S, H, 2.5, (f) => {
    const plan = chunkPlan(seed);
    // The roof's own rock: closed above as well, for a car that flies over it.
    lathe(f, [
      { r: 0, y: -H * 0.13, c: C.rockMid },
      { r: 38, y: -H * 0.14, c: C.rockMid, hard: true },
      { r: 47, y: -H * 0.03, c: C.rockDark, hard: true },
      { r: 44, y: H * 0.05, c: C.rockDark, hard: true },
      { r: 0, y: H * 0.06, c: C.rockDark },
    ], 9, { shape: (a) => plan(a) * 0.96, turn: seed, face: (c, side, row, half) => vary(c, 0.08, seed + side * 7 + row * 13 + half) });
    fangs.forEach((g, i) => dripstone(f, g.x, -H * 0.1, g.z, g.len - H * 0.1 - (g.gem ? 4 : 0), g.w, seed + i, i ? 5 : 6, true));
    for (let i = 0; i < 4; i++) {
      const a = hash(seed + 30 + i) * TAU, d = 20 + hash(seed + i * 4) * 20, x = Math.cos(a) * d, z = Math.sin(a) * d;
      tube(f, [[x, -H * 0.1, z], [x + 1.5, -H * 0.35, z - 1], [x - 1, -H * (0.5 + hash(seed + i) * 0.35), z + 1]], (t) => 1.1 * (1 - t * 0.9), 3, C.vine, { faceted: true });
    }
  }, {
    hang: true,
    glow: (f) => fangs.filter((g) => g.gem).forEach((g) => crystal(f, [g.x, -g.len + 7, g.z], [g.x, -g.len - 5, g.z], g.w * 0.3, darken(C.cyan, 0.3), C.cyan, 5)),
  });
}

/** A long rib of the roof with a row of stalactites under it, the middle one tipped with crystal. */
function roofRib(seed: number): THREE.BufferGeometry {
  const H = 58;
  const fangs = [0, 1, 2, 3, 4].map((i) => {
    const t = (i / 4) * 2 - 1;
    return { x: t * 32, z: (hash(seed + i) - 0.5) * 17, len: H * (0.42 + (1 - Math.abs(t) * 0.5) * (0.3 + hash(seed + i * 3) * 0.25)), w: 8 - Math.abs(t) * 2 };
  });
  return model(S, H, 2.5, (f) => {
    geo(f, [0, -H * 0.1, 0], 46, H * 0.25, 33, 1, (v) => mix(C.rockMid, C.rockDark, v * 0.5 + 0.5), { yaw: seed, rough: 0.16 });
    fangs.forEach((g, i) => dripstone(f, g.x, -H * 0.2, g.z, g.len - H * 0.2 - (i === 2 ? 4 : 0), g.w, seed + i, 5, true));
  }, { hang: true, glow: (f) => { const g = fangs[2]; crystal(f, [g.x, -g.len + 6, g.z], [g.x, -g.len - 4, g.z], g.w * 0.3, darken(C.violet, 0.3), C.violet, 5); } });
}

/** Low clutter for the cavern's floor: stones, a crystal and a small mushroom. As wide as it is told, and as tall as it is. */
function clutter(seed: number): THREE.BufferGeometry {
  return model(8, 1, 0.5, (f) => {
    rock(f, 0, -0.3, 0, 3, 1.1, 2.6, seed, C.rockDark, C.rockMid);
    rock(f, 4.4, -0.2, 2.1, 1.9, 0.8, 1.7, seed + 1, C.rockDark, C.rockWarm);
    stem(f, -2, 0, -3.6, 0.85, 1.9, seed);
  }, {
    glow: (f) => {
      crystal(f, [-2.9, -0.1, 2.7], [-3.4, 0.9, 3], 0.9, darken(C.violet, 0.3), C.violet, 4);
      cap(f, -2, 0, -3.6, 0.85, 1.9, C.pink, seed);
    },
  });
}

/** Rows of a hazard's outline, and how its faces are coloured: rock in bands, with a seam of crystal here and there above its foot. */
const ROWS = [0, 0.15, 0.34, 0.55, 0.78, 1];
const veined = (seed: number) => (side: number, row: number, y: number, half: number): RGB =>
  (half === 1 && y > 0.1 && hash(seed + side * 4.3 + row * 5.7) > 0.6
    ? (side % 2 ? C.violet : C.cyan)
    : mix(C.rockDark, y > 0.5 ? C.rockWarm : C.rockMid, ((side + row) % 3) * 0.3 + y * 0.25));
const SPIRE = { S, H: S * 14 };
const jag = (seed: number) => (a: number, _y: number, row: number): number => 0.8 + 0.2 * hash(seed + row * 3.1 + Math.round((a / TAU) * 6) * 1.3);

/** Crystals that grow out of a hazard's side, three of them at different heights: they stand out of the cone a car is stopped by no further than a car's own width. */
function outgrowth(f: Form, seed: number, dir: 1 | -1): void {
  const { H } = SPIRE;
  for (let i = 0; i < 3; i++) {
    const a = seed + i * 2.3, y = 0.2 + i * 0.17 + hash(seed + i) * 0.06, r = S * (1 - 0.85 * y) * 0.6, l = S * 0.28, col = GEMS[(seed + i) % 3];
    crystal(f, [Math.cos(a) * r, dir * y * H, Math.sin(a) * r], [Math.cos(a) * (r + l), dir * (y * H + l * 1.6), Math.sin(a) * (r + l)], S * 0.12, darken(col, 0.35), col, 5);
  }
}

/** The stalagmite a car is stopped by: on its cone, with broken rock round its foot. */
function stalagmiteSpire(seed: number): THREE.BufferGeometry {
  const { H } = SPIRE;
  return model(S, H, 4, (f) => {
    spire(f, S, H, ROWS, 6, seed, jag(seed), veined(seed), C.violet);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + hash(seed + i) * 0.4;
      rock(f, Math.cos(a) * S * 0.84, -4, Math.sin(a) * S * 0.84, S * 0.24, S * (0.5 + hash(seed + i * 3) * 0.5), S * 0.22, seed + i, C.rockDark, i % 2 ? C.rockMid : C.rockWarm);
    }
  }, { glow: (f) => outgrowth(f, seed, 1) });
}

/** The stalactite a car is stopped by: the same cone turned over, closed where it meets the roof, with a collar of rock there. */
function stalactiteSpire(seed: number): THREE.BufferGeometry {
  const { H } = SPIRE;
  return model(S, H, 4, (f) => {
    spire(f, S, H, ROWS, 6, seed, jag(seed), veined(seed), C.cyan, { hang: true });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + hash(seed + i) * 0.4, ry = S * (0.5 + hash(seed + i * 3) * 0.5);
      geo(f, [Math.cos(a) * S * 0.82, -ry * 0.35, Math.sin(a) * S * 0.82], S * 0.26, ry, S * 0.24, 0, (v) => mix(C.rockMid, C.rockDark, v * 0.5 + 0.5), { yaw: seed + i, rough: 0.25 });
    }
  }, { hang: true, glow: (f) => outgrowth(f, seed, -1) });
}

/** The root of a stalactite: a rib of the cavern's roof coming down to it, wider the higher it goes. One across is the thing it holds. */
function hanger(): THREE.BufferGeometry {
  const f = new Form();
  lathe(f, [{ r: 0.34, y: -0.01, c: C.rockMid }, { r: 0.66, y: 1, c: C.rockDark }], 6, { faceted: true, shape: (a) => [1, 0.8, 1.1, 0.9, 1.05, 0.85][Math.round((a / TAU) * 6) % 6], stripe: (c, side) => mix(C.rockDark, c, 0.4 + (side % 3) * 0.3) });
  const g = f.build();
  g.userData.shared = true;
  return g;
}

export const cavesKit = (): KitSpec => ({
  props: [
    { make: () => crag(13), spread: 1, aspect: [1.1, 2.1], upTo: 0.32 },
    { make: () => crystals(21), spread: 0.85, aspect: [1.0, 1.9], upTo: 0.58 },
    { make: () => mushrooms(35), spread: 0.9, aspect: [0.85, 1.4], upTo: 0.82 },
    { make: () => stalagmites(47), spread: 0.85, aspect: [1.1, 2.0], upTo: 1.01 },
  ],
  ceilingProps: [
    { make: () => stalactites(53), spread: 0.95, aspect: [1.1, 2.1], upTo: 0.55 },
    { make: () => roofRib(61), spread: 1.0, aspect: [0.8, 1.5], upTo: 1.01 },
  ],
  scatter: () => clutter(7),
  obstacles: [() => stalagmiteSpire(11), () => stalagmiteSpire(29)],
  hangingObstacles: [() => stalactiteSpire(17), () => stalactiteSpire(43)],
  hanger,
});
