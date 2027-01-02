import type * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { darken, geo, lathe, lighten, tube, type Form } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { TAU, crystal, model, rock, type KitSpec } from './fine-base.ts';
import { farModel, type LandLook } from './gauntlet-land.ts';
import { keep, peak, pebbles, roundNoise, roundRidge, Skin, smooth, wander } from './mid-shapes.ts';
import { cavesKit } from './fine-caves.ts';
import { highGround, lowGround, type GroundLook, type IsleSpec } from './rings-isles.ts';

/**
 * The Caves in mid poly: dripstone that looks poured, bed over bed, with flutes down its sides and the lesser ones
 * grown into its foot; crags with crystals in their clefts; and a floor of wet rock with glowing water running off it.
 * What glows is told from rock by its colour (fine-base.ts), so rock here stays near grey.
 */

const C = {
  dark: rgb(0x241e36), rock: rgb(0x4a4060), mid: rgb(0x655a7c), warm: rgb(0x8a7078), pale: rgb(0xb3a3ac),
  cyan: rgb(0x42e8ff), violet: rgb(0xbe72ff), gold: rgb(0xffd23f), pink: rgb(0xe83b6e), purple: rgb(0x8a5cff), stem: rgb(0xc4b8cf),
};
const GEMS: RGB[] = [C.violet, C.cyan, C.gold];
const S = 50;

interface Drip { o: V3; r: number; h: number; sides: number; beds: number; seed: number; down?: boolean; slim: (y: number) => number; top?: number }
/**
 * Dripstone: skirts of stone that ran down and set one over the other, no two as tall, each with a hem that hangs
 * uneven over the one below, and flutes that run from skirt to skirt. `slim` is how wide it is from its root (0) to
 * its tip (1). One that is `down` hangs; the hems hang all the same.
 */
function drip(f: Form, L: Drip): Skin {
  const { beds, sides, seed } = L, tip = L.top ?? 1, rows = beds * 2, marks = [0];
  for (let b = 0; b < beds; b++) marks.push(marks[b] + 0.35 + hash(seed + b * 4.3) ** 1.5);
  const all = marks[beds], col = (u: number): number => Math.round(u * sides) % sides;
  const flute = (i: number): number => (i % 2 ? 0.84 : 1) * (0.9 + 0.1 * hash(seed + i * 5.1));
  const skin = new Skin(rows, sides, (u, _t, row) => {
    // From the ground up: the hem of a skirt, then the line where it comes out from under the next.
    const i = col(u), a = ((i + (hash(seed + i * 2.9) - 0.5) * 0.3) / sides) * TAU, end = row === (L.down ? 0 : rows), hem = row % 2 === (L.down ? 1 : 0), b = row >> 1;
    const level = (n: number): number => (L.down ? 1 - marks[beds - n] / all : marks[n] / all);
    // Measured up the piece, whichever way it grows.
    const span = (level(Math.min(beds, b + 1)) - level(b)) || 0.1, y = row % 2 ? level(b + 1) - span * 0.07 : level(b), sag = end || row === 0 || row === rows ? 0 : (hash(seed + i * 1.9 + b * 3.3) - 0.5) * span * (hem ? 0.34 : 0.16);
    const up = Math.max(0, Math.min(1, y + sag)), g = L.down ? 1 - up : up;
    const r = end ? 0 : L.r * L.slim(g) * (hem ? 1 : 0.8) * flute(i), at = end ? tip : g;
    return [L.o[0] + Math.cos(a) * r, L.o[1] + (L.down ? -at * L.h : at * L.h - (row ? 0 : 1.5)), L.o[2] + Math.sin(a) * r];
  }, false);
  skin.draw(f, (u, t, n) => {
    const y = L.down ? 1 - t : t, i = col(u), row = Math.round(t * rows), hem = row % 2 === (L.down ? 1 : 0);
    const stone = mix(mix(C.rock, C.mid, hash(seed + i * 3.3)), i % 2 ? C.dark : C.warm, i % 2 ? 0.45 : 0.25 + 0.35 * y);
    return vary(mix(C.dark, hem ? mix(stone, C.pale, i % 2 ? 0.1 : 0.45) : mix(stone, C.dark, 0.5), smooth(y * 6 + 0.45)), 0.05, seed + n);
  });
  return skin;
}
/** The cone a car is stopped by. */
const cone = (y: number): number => 1 - 0.85 * y;
/** One that stands by itself: it draws in quickly from its foot, then climbs. */
const needle = (y: number): number => (1 - y) ** 0.85 * 0.72 + 0.28 * (1 - y) ** 5;

/** A crystal of `col` from `a` to `b`. */
const gem = (f: Form, a: V3, b: V3, r: number, col: RGB, sides = 5): void => crystal(f, a, b, r, darken(col, 0.35), col, sides);

/** A cluster of crystals growing out of the side of a spike at `y` of its height, along `a`. */
function cluster(f: Form, a: number, y: number, H: number, dir: 1 | -1, col: RGB, seed: number): void {
  const r = S * cone(y) * 0.72;
  for (let i = 0; i < 3; i++) {
    const b = a + (i - 1) * 0.34, l = S * (i === 1 ? 0.34 : 0.2 + 0.06 * hash(seed + i)), up = i === 1 ? 1.5 : 1;
    gem(f, [Math.cos(b) * r, dir * y * H, Math.sin(b) * r], [Math.cos(b) * (r + l), dir * (y * H + l * up), Math.sin(b) * (r + l)], S * (i === 1 ? 0.1 : 0.07), col);
  }
}

/** The spike a car is stopped by, on its cone: poured stone, a thin seam of crystal winding down a flute, lesser ones grown into its foot. */
function spike(seed: number, down: boolean): THREE.BufferGeometry {
  const H = S * 14, dir = down ? -1 : 1;
  let skin: Skin;
  return model(S, H, 4, (f) => {
    skin = drip(f, { o: [0, 0, 0], r: S * 0.99, h: H, sides: 12, beds: 8, seed, down, slim: cone, top: 1.035 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + hash(seed + i) * 0.9, r = S * (0.3 + hash(seed + i * 3) * 0.12), h = H * (0.07 + hash(seed + i * 5) * 0.14);
      drip(f, { o: [Math.cos(a) * S * 0.84, 0, Math.sin(a) * S * 0.84], r, h, sides: 6, beds: 3, seed: seed + 11 + i, down, slim: needle });
    }
  }, {
    hang: down,
    glow: (f) => {
      const main = GEMS[seed % 2], end = 0.5 + 0.2 * hash(seed + 3), way = wander(hash(seed + 2), down ? 0.97 : 0.03, down ? 1 - end : end, 9, 0.07, seed);
      skin.ribbon(f, way, (k) => 0.013 * (1 - k) + 0.003, () => main, 1.03);
      cluster(f, seed + 1, 0.11, H, dir, main, seed);
      cluster(f, seed + 3.4, 0.15, H, dir, GEMS[(seed + 1) % 2], seed + 5);
      for (let i = 0; i < 3; i++) {
        const a = seed + 0.6 + i * 2.2, h = S * (0.7 + hash(seed + i * 7) * 0.8);
        if (!down) gem(f, [Math.cos(a) * S * 1.02, -2, Math.sin(a) * S * 1.02], [Math.cos(a) * S * 1.16, h, Math.sin(a) * S * 1.16], S * 0.08, i % 2 ? C.cyan : C.violet);
      }
    },
  });
}

/** A low shelf of wet rock, its edge uneven. */
function shelf(f: Form, R: number, T: number, seed: number): void {
  lathe(f, [{ r: R * 1.03, y: -1.5, c: C.dark }, { r: R * 0.95, y: T * 0.7, c: C.dark, hard: true }, { r: R * 0.55, y: T, c: C.rock }, { r: 0, y: T * 1.15, c: C.rock }], 12, {
    turn: seed, shape: (a) => 0.84 + 0.18 * roundNoise(a / TAU, 6, seed), face: (c, side, row, half) => vary(c, 0.09, seed + side * 7 + row * 13 + half),
  });
}

/** Stalagmites standing together: a great one, lesser ones grown against it and round it. */
function stalagmites(seed: number): THREE.BufferGeometry {
  const H = 78;
  return model(S, H, 2, (f) => {
    shelf(f, 44, 3, seed);
    drip(f, { o: [0, 2, 0], r: 19, h: H - 3, sides: 10, beds: 6, seed, slim: needle });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + hash(seed + i) * 0.7, d = 16 + hash(seed + i * 3) * 14;
      drip(f, { o: [Math.cos(a) * d, 1.5, Math.sin(a) * d], r: 7 + hash(seed + i * 11) * 5, h: H * (0.22 + hash(seed + i * 7) * 0.4), sides: 6, beds: 4, seed: seed + 3 + i, slim: needle });
    }
  }, { glow: (f) => { for (let i = 0; i < 3; i++) { const a = seed + i * 2.3; gem(f, [Math.cos(a) * 31, 1.5, Math.sin(a) * 31], [Math.cos(a) * 35, 9 + i * 3, Math.sin(a) * 35], 2.2, GEMS[i]); } } });
}

/** A crag of the cavern: spurs of rock with crystals growing out of the clefts between them. */
function crag(seed: number): THREE.BufferGeometry {
  const H = 80, a0 = hash(seed) * TAU;
  const mass = (f: Form, o: V3, r: number, h: number, sides: number, rows: number, n: number): void => peak({ o, r, h, sides, rows, ridges: 5, seed: n, worn: 0.36, power: 0.95, lean: [(hash(n) - 0.5) * r * 0.5, (hash(n + 1) - 0.5) * r * 0.5] }).draw(f, (u, t, k) => {
    const ridge = roundRidge(u, 5, n);
    return vary(mix(mix(C.dark, C.mid, 0.15 + 0.75 * ridge), C.warm, smooth((t - 0.35) * 1.6) * (0.25 + 0.5 * ridge)), 0.07, n + k);
  }, true);
  return model(S, H, 2.5, (f) => {
    mass(f, [Math.cos(a0) * 5, 0, Math.sin(a0) * 5], 37, H, 13, 8, seed);
    mass(f, [Math.cos(a0 + 2.4) * 25, 0, Math.sin(a0 + 2.4) * 25], 21, H * 0.58, 9, 6, seed + 3);
    mass(f, [Math.cos(a0 + 4.5) * 26, 0, Math.sin(a0 + 4.5) * 26], 19, H * 0.42, 9, 5, seed + 5);
    for (let i = 0; i < 4; i++) { const a = a0 + 0.9 + i * 1.7; rock(f, Math.cos(a) * 41, -1, Math.sin(a) * 41, 6 - i, 5 - i * 0.7, 5.5 - i, seed + i, C.dark, C.mid); }
  }, {
    glow: (f) => {
      for (let i = 0; i < 4; i++) {
        const a = a0 + (i / 4) * TAU + 0.7, y = 9 + hash(seed + i * 7) * 24, d = 23 - y * 0.25, col = GEMS[i % 3];
        for (let k = 0; k < 2; k++) { const b = a + k * 0.3, l = 17 - k * 6; gem(f, [Math.cos(b) * (d - 6), y, Math.sin(b) * (d - 6)], [Math.cos(b) * (d + l * 0.55), y + l, Math.sin(b) * (d + l * 0.55)], 3.2 - k, col); }
      }
    },
  });
}

/** The Caves' models in mid poly, in the places of the first ones. */
export function midCavesKit(): KitSpec {
  const kit = cavesKit(), [a, b, c, d] = kit.props;
  return {
    ...kit, isles: ISLES, props: [{ ...a, make: () => crag(13) }, b, c, { ...d, make: () => stalagmites(47) }],
    obstacles: [() => spike(11, false), () => spike(30, false)], hangingObstacles: [() => spike(17, true), () => spike(44, true)],
  };
}

// ───────────────────────── Its country ─────────────────────────

/** Crystals of one colour standing out of the rock, 100 tall. */
const shards = (seed: number, col: RGB): THREE.BufferGeometry => farModel((f) => {
  for (let i = 0; i < 5; i++) {
    const a = i * 1.5 + seed, h = i ? 28 + hash(seed + i) * 42 : 98, d = i ? 11 + hash(seed + i * 3) * 8 : 0, lean = i ? h * 0.3 : 3;
    gem(f, [Math.cos(a) * d, -3, Math.sin(a) * d], [Math.cos(a) * (d + lean), h, Math.sin(a) * (d + lean)], i ? 4.5 + hash(seed + i * 5) * 3 : 10, mix(col, C.rock, 0.12), 5);
  }
  rock(f, 19, -5, 15, 14, 10, 13, seed, C.dark, C.mid);
});
/** Dripstone in a group. */
const drips = (seed: number): THREE.BufferGeometry => farModel((f) => {
  drip(f, { o: [0, 0, 0], r: 19, h: 98, sides: 7, beds: 3, seed, slim: needle });
  for (let i = 0; i < 2; i++) { const a = seed + i * 2.4; drip(f, { o: [Math.cos(a) * 21, 0, Math.sin(a) * 21], r: 10, h: 34 + i * 20, sides: 6, beds: 2, seed: seed + i + 2, slim: needle }); }
});
/** Great mushrooms, one over two lesser: a bowed stem, gills that close on it and a domed cap. */
const caps = (seed: number, col: RGB): THREE.BufferGeometry => farModel((f) => {
  for (let i = 0; i < 3; i++) {
    const a = seed + i * 2.5, d = i ? 20 : 0, h = i ? 34 + i * 12 : 92, r = i ? 15 + i * 2 : 31, x = Math.cos(a) * d, z = Math.sin(a) * d, bow = i ? 3 : 7;
    tube(f, [[x, -2, z], [x + bow, h * 0.45, z], [x, h * 0.84, z]], (t) => r * (0.2 - 0.07 * t), 5, (t) => mix(darken(C.stem, 0.45), C.stem, t), { faceted: true });
    lathe(f, [
      { r: r * 0.12, y: h * 0.84, c: darken(C.stem, 0.5) }, { r, y: h * 0.78, c: darken(C.stem, 0.3), hard: true, c2: darken(col, 0.25) },
      { r: r * 0.86, y: h * 0.9, c: col, hard: true }, { r: r * 0.46, y: h * 0.99, c: lighten(col, 0.15) }, { r: 0, y: h * 1.03, c: lighten(col, 0.25) },
    ], 7, { o: [x, 0, z], turn: seed + i, faceted: true });
  }
});

/** Ground cover a unit across: stones and small crystals, or stones and small mushrooms. */
function cover(seed: number, lit: boolean): THREE.BufferGeometry {
  return model(10, 10, 2, (f) => {
    pebbles(f, 2, 2.2, seed, C.dark, C.mid);
    drip(f, { o: [-3, -0.3, 3], r: 1.5, h: 5.5, sides: 6, beds: 2, seed, slim: needle });
  }, {
    occlusion: 0.35,
    glow: (f) => {
      if (lit) for (let i = 0; i < 2; i++) { const a = seed + i * 2.6, h = 3.2 + i * 1.6; gem(f, [Math.cos(a) * 2.4, -0.3, Math.sin(a) * 2.4], [Math.cos(a) * (2.4 + h * 0.3), h, Math.sin(a) * (2.4 + h * 0.3)], 0.7, GEMS[i], 4); }
      else for (let i = 0; i < 2; i++) { const x = 2.5 - i * 4, h = 2.2 + i; tube(f, [[x, -0.2, 1], [x, h, 1]], 0.26, 4, darken(C.stem, 0.2), { faceted: true }); geo(f, [x, h, 1], 1.3, 0.8, 1.3, 0, (v) => (v < -0.3 ? darken(C.stem, 0.4) : i ? C.purple : C.pink), { yaw: i, from: -0.6 }); }
    },
  });
}

const GEMSTONE = [keep('caves-violet', () => shards(1, C.violet)), keep('caves-cyan', () => shards(5, C.cyan))], CAPS = [keep('caves-pink', () => caps(3, C.pink)), keep('caves-purple', () => caps(7, C.purple))];
const DRIPS = keep('caves-drips', () => drips(5)), LIT = keep('caves-lit', () => cover(3, true)), STONES = keep('caves-stones', () => cover(8, false));

/** The Caves' country: wet rock in folds, paler where the stone has run over it, and water that glows. */
export function* midCavesLand(base: LandLook): Generator<void, LandLook> {
  const plants: THREE.BufferGeometry[] = [], models: THREE.BufferGeometry[] = [];
  for (const make of [GEMSTONE[0], GEMSTONE[1], CAPS[0], CAPS[1], DRIPS, () => drips(9)]) { plants.push(make()); yield; }
  for (const make of [LIT, STONES]) { models.push(make()); yield; }
  return {
    ...base, plants, density: 0.4,
    fine: {
      far: base.plants, more: 0.5, young: 1,
      cut: [4, 2, 1],
      paint: (high, steep, a, b) => {
        const rocky = mix(mix(C.dark, C.rock, 0.4 + 0.6 * a), C.mid, smooth((b - 0.4) * 2.4) * 0.7);
        return mix(mix(C.dark, C.rock, 0.25), mix(rocky, mix(C.warm, C.mid, 0.45), smooth((steep - 0.12) * 5) * 0.55), smooth(high * 6));
      },
      swell: (x, z) => 5 * Math.abs(Math.sin(x / 41 + 1.3 * Math.sin(z / 57))) * (0.4 + 0.6 * Math.abs(Math.sin(z / 33 + 0.5))) - 1.5,
      cover: { models, share: 0.16, size: [9, 20] },
      stream: { share: 0.03, width: [1.6, 4.6], middle: (k) => mix(C.cyan, rgb(0x1c8fe0), k * 0.8), bank: C.dark },
    },
  };
}

// ───────────────────────── Its islets ─────────────────────────

const GROUND: GroundLook = { foot: C.dark, side: mix(C.dark, C.rock, 0.5), shore: C.rock, top: mix(C.rock, C.mid, 0.3), topHi: mix(C.rock, C.mid, 0.6) };
const CLIFF: GroundLook = { foot: C.dark, side: mix(C.rock, C.warm, 0.25), shore: C.rock, top: mix(C.rock, C.mid, 0.5), topHi: C.mid };
/** Crystals, mushrooms and dripstone on a shelf of rock, low or high. */
const ISLES: IsleSpec = {
  pieces: [
    { make: () => farModel((f) => lowGround(f, GROUND, 4.5, 3)), deck: 4.5, reach: 33 },
    { make: () => farModel((f) => lowGround(f, GROUND, 6, 8)), deck: 6, reach: 33 },
    { make: () => farModel((f) => highGround(f, CLIFF, 23, 5)), deck: 23, reach: 25 },
    ...[GEMSTONE[0], GEMSTONE[1], CAPS[0], CAPS[1], DRIPS, LIT, STONES].map((make) => ({ make })),
    { prop: 0, tall: 80 / 50 },
  ],
  scenes: [
    { ground: [0, 1], parts: [{ of: [3, 4], n: [1, 1], d: [0, 8], size: [46, 68] }, { of: [3, 4], n: [1, 2], d: [16, 27], size: [18, 32] }, { of: [7], n: [0, 1], d: [18, 28], size: [22, 34] }, { of: [9], n: [1, 2], d: [12, 32], size: [5, 8] }] },
    { ground: [0, 1], parts: [{ of: [5, 6], n: [2, 3], d: [4, 25], size: [24, 50] }, { of: [3, 4], n: [0, 1], d: [18, 28], size: [16, 26] }, { of: [8, 9], n: [1, 3], d: [12, 32], size: [5, 8] }] },
    { ground: [0, 1], parts: [{ of: [7], n: [2, 4], d: [3, 27], size: [26, 62] }, { of: [3, 4, 8], n: [1, 2], d: [16, 30], size: [10, 20] }] },
    { ground: [2], parts: [{ of: [5, 6], n: [1, 2], d: [3, 18], size: [24, 42] }, { of: [7, 3], n: [1, 2], d: [10, 22], size: [18, 32] }] },
    { ground: [2], parts: [{ of: [3, 4], n: [1, 2], d: [2, 16], size: [28, 50] }, { of: [7], n: [1, 1], d: [12, 21], size: [22, 34] }] },
    { parts: [{ of: [10], n: [1, 2], d: [8, 20], size: [22, 32] }, { of: [7], n: [1, 2], d: [26, 38], size: [26, 46] }, { of: [3, 4], n: [1, 1], d: [26, 38], size: [22, 36] }] },
    { ground: [0, 1], parts: [{ of: [3, 4, 5, 6, 7], n: [1, 2], d: [3, 18], size: [38, 62] }, { of: [8, 9], n: [1, 1], d: [16, 30], size: [7, 10] }] },
    { ground: [2], parts: [{ of: [5, 3, 7, 4], n: [1, 2], d: [2, 15], size: [30, 50] }] },
  ],
  places: [{ scenes: [5, 2], own: 0.4 }, { scenes: [0, 4], own: 0.15 }, { scenes: [1, 3], own: 0.15 }, { scenes: [2, 4, 3], own: 0.25 }],
  small: [6, 6, 7, 2],
};
