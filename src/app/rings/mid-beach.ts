import type * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { darken, geo, type Form } from './gauntlet-forms.ts';
import { hash } from './gauntlet-meadow.ts';
import { TAU, model, rock, timber, type KitSpec } from './fine-base.ts';
import { farModel, type LandLook } from './gauntlet-land.ts';
import { cliff, fullPalm, keep, pebbles, smooth, tuft } from './mid-shapes.ts';
import { beachKit } from './fine-beach.ts';
import { lowGround, type GroundLook, type IsleSpec } from './rings-isles.ts';

/**
 * The Beach in mid poly: dunes with a long side to the wind and a steep one behind the crest, grass that holds
 * them, palms with whole crowns, and stacks of rock the sea has cut in ledges.
 */

const B = {
  sand: rgb(0xe8cd90), wet: rgb(0xb8935a), light: rgb(0xfbe9bd), shade: rgb(0xc9a76c),
  grass: rgb(0x6fae4a), grassDry: rgb(0xb4b45c), leafLo: rgb(0x1f7a46), leafHi: rgb(0x5cc566),
  trunk: rgb(0x9a6b42), trunkDark: rgb(0x6e4a2c), nut: rgb(0x5a3a20), wood: rgb(0x9a8264),
  rock: rgb(0xb5a890), dark: rgb(0x6f685c), pale: rgb(0xd2c6ac), moss: rgb(0x6aa04c),
};
const S = 50;

/** A stack of rock cut by the sea: sheer beds with ledges between them, dark and wet at its foot, green on the upper ones. */
function cut(f: Form, o: V3, r: number, h: number, sides: number, beds: number, seed: number, top = 0.62, slim?: (t: number) => number): void {
  const a = hash(seed + 4) * TAU, lean = slim ? 0 : r * 0.2;
  cliff(f, {
    o, r, h, sides, beds, seed, top, slim, ledge: 0.16, cleft: 0.2, lean: [Math.cos(a) * lean, Math.sin(a) * lean],
    wall: (b, i, deep) => mix(b === 0 ? mix(B.dark, B.rock, 0.3) : mix(B.rock, b % 2 ? B.pale : B.dark, 0.25 + 0.3 * hash(seed + b)), B.dark, deep ? 0.5 : 0.12 * hash(seed + i)),
    lie: (b, i) => (b > beds * 0.45 || hash(seed + b + i * 3) > 0.7 ? mix(B.moss, B.grass, hash(seed + i)) : B.pale),
  });
}

/** Stacks standing together in the shallows, the tallest in the middle, with what has fallen from them round their feet. */
function seaStacks(seed: number): THREE.BufferGeometry {
  const H = 72;
  return model(S, H, 2.5, (f) => {
    cut(f, [0, 0, 0], 20, H - 3.5, 11, 6, seed);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + hash(seed + i), d = 24 + hash(seed + i * 3) * 6;
      cut(f, [Math.cos(a) * d, 0, Math.sin(a) * d], 10 + hash(seed + i * 5) * 3.5, H * (0.3 + hash(seed + i * 7) * 0.4), 8, 4, seed + 5 + i * 3);
    }
    for (let i = 0; i < 7; i++) {
      const a = hash(seed + 20 + i) * TAU, d = 30 + hash(seed + i * 9) * 14;
      rock(f, Math.cos(a) * d, -1, Math.sin(a) * d, 2.5 + hash(seed + i) * 4, 3.2, 3 + hash(seed + i * 2) * 3, seed + i, B.dark, B.rock);
    }
  });
}

/** The stack a car is stopped by, on its cone: beds of rock in ledges, moss on the upper ones, broken stone at its foot. */
function stackSpire(seed: number): THREE.BufferGeometry {
  const H = S * 14;
  return model(S, H, 4, (f) => {
    cut(f, [0, 0, 0], S * 1.03, H * 1.012, 11, 11, seed, 0.15, (t) => 1 - 0.85 * t);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + hash(seed + i) * 0.6, d = S * (0.84 + hash(seed + i * 3) * 0.16), r = S * (0.12 + hash(seed + i * 5) * 0.12);
      rock(f, Math.cos(a) * d, -3, Math.sin(a) * d, r, S * (0.2 + hash(seed + i * 7) * 0.25), r, seed + i, B.dark, B.rock);
    }
  });
}

/** The Beach's models in mid poly, in the places of the first ones. */
export function midBeachKit(): KitSpec {
  const kit = beachKit(), [a, b, c, d] = kit.props;
  return { ...kit, isles: ISLES, props: [a, b, { ...c, make: () => seaStacks(18) }, d], obstacles: [() => stackSpire(6), () => stackSpire(25)] };
}

// ───────────────────────── Its country ─────────────────────────

/** A palm 100 tall, in the Beach's greens. */
const palm = (seed: number, leaves: number): THREE.BufferGeometry => farModel((f) => fullPalm(f, { lo: B.leafLo, hi: B.leafHi, old: mix(B.leafLo, B.grassDry, 0.35), bark: B.trunk, barkLo: B.trunkDark, nut: B.nut }, seed, leaves));

/** A bush of long leaves with dry stalks over it, 100 tall and wider than that: what holds the top of a dune. */
function duneBush(seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    for (let i = 0; i < 3; i++) { const a = i * 2.2 + seed, d = i ? 22 : 0; tuft(f, Math.cos(a) * d, 0, Math.sin(a) * d, (i ? 52 : 76), i ? mix(B.grass, B.grassDry, 0.4) : B.grass, seed + i, 9 - i); }
    rock(f, 20, -4, -24, 15, 11, 13, seed, B.dark, B.rock);
  });
}

/** Rocks that come out of the sand. */
function outcrop(seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    cut(f, [0, 0, 0], 28, 50, 9, 3, seed, 0.66);
    cut(f, [25, 0, 13], 16, 26, 7, 2, seed + 3, 0.7);
    for (let i = 0; i < 3; i++) { const a = seed + i * 1.9; rock(f, Math.cos(a) * 34, -2, Math.sin(a) * 32, 7 + i, 6, 7, seed + i, B.dark, B.rock); }
  });
}

/** Ground cover a unit across: beach grass and stones, or stones and a length of driftwood. */
function cover(seed: number, grassy: boolean): THREE.BufferGeometry {
  return model(10, 10, 2, (f) => {
    pebbles(f, grassy ? 2 : 4, 1.5, seed, B.dark, B.pale);
    if (grassy) for (let i = 0; i < 3; i++) { const a = hash(seed + 20 + i) * TAU, d = i * 3; tuft(f, Math.cos(a) * d, 0, Math.sin(a) * d, 4.2 + hash(seed + 30 + i) * 2.4, i % 2 ? B.grassDry : B.grass, seed + i, 7 - i); }
    else timber(f, [-5, 0.5, -2], [4.5, 1, 2.5], 0.6, 0.35, 5, (n) => mix(darken(B.wood, 0.35), B.wood, 0.5 + n[1] * 0.5), B.light, B.wood);
  }, { occlusion: 0.35 });
}

/** A line of dunes: the ground climbs slowly with the wind, and falls away behind the crest. 0 to 1. */
function dune(x: number, z: number): number {
  const along = x * 0.58 - z * 0.81, u = (x * 0.81 + z * 0.58 + 26 * Math.sin(along / 88) + 9 * Math.sin(along / 31 + 1)) / 104, k = u - Math.floor(u);
  return k < 0.72 ? smooth(k / 0.72) : smooth((1 - k) / 0.28);
}

const PALMS = [keep('beach-palm-1', () => palm(1, 9)), keep('beach-palm-2', () => palm(5, 10))], BUSH = keep('beach-bush', () => duneBush(3)), OUTCROP = keep('beach-rock', () => outcrop(4));
const GRASSY = keep('beach-grass', () => cover(3, true)), WOODY = keep('beach-wood', () => cover(8, false));

/** The Beach's country: dunes of dry sand over a wet shore, grass on their heights. */
export function* midBeachLand(base: LandLook): Generator<void, LandLook> {
  const plants: THREE.BufferGeometry[] = [], models: THREE.BufferGeometry[] = [];
  for (const make of [PALMS[0], PALMS[1], () => palm(8, 8), BUSH, OUTCROP]) { plants.push(make()); yield; }
  for (const make of [GRASSY, WOODY]) { models.push(make()); yield; }
  const green: RGB = mix(B.grass, B.grassDry, 0.35);
  return {
    ...base, plants, density: 0.6,
    fine: {
      far: base.plants, more: 0.9, young: 1.3,
      cut: [4, 2, 1],
      paint: (high, steep, a, b) => {
        const dry = mix(mix(B.sand, B.light, 0.25 + 0.75 * a), B.shade, smooth(steep * 3.4) * 0.75);
        const held = mix(dry, green, smooth((b - 0.5) * 3.2) * smooth((high - 0.18) * 3.5) * 0.62);
        // The last of a wave lies along its foot.
        return mix(mix(WATER[0], B.wet, smooth(high * 42)), held, smooth(high * 9));
      },
      swell: (x, z) => 11 * dune(x, z) - 3,
      cover: { models, share: 0.3, size: [9, 20] },
    },
  };
}

// ───────────────────────── Its islets ─────────────────────────

/** A rock that stands out of the water, 25 high: beds the sea has cut, grass on its top, its foot in the sea. */
function crag(f: Form, seed: number): void {
  cliff(f, {
    o: [0, 0, 0], r: 46, h: 21, sides: 15, beds: 3, seed, top: 0.74, ledge: 0.14, cleft: 0.24,
    wall: (b, i, deep) => mix(b === 0 ? mix(B.dark, B.rock, 0.35) : mix(B.rock, b % 2 ? B.pale : B.dark, 0.2 + 0.3 * hash(seed + b)), B.dark, deep ? 0.45 : 0.14 * hash(seed + i)),
    lie: (b, i) => (b === 2 ? mix(B.grass, B.grassDry, 0.15 + 0.2 * hash(seed + i)) : hash(seed + b + i * 3) > 0.72 ? B.moss : mix(B.pale, B.rock, hash(seed + i * 2))),
  });
  for (let i = 0; i < 5; i++) { const a = hash(seed + i) * TAU, d = 43 + hash(seed + i * 3) * 8; rock(f, Math.cos(a) * d, 0, Math.sin(a) * d, 4 + hash(seed + i * 5) * 4, 5, 4 + hash(seed + i * 7) * 3, seed + i, B.dark, B.rock); }
}

/** A rowing boat drawn up on the sand, a hundred long: a hull of planks, a pale gunwale, two thwarts and an oar. */
function boat(): THREE.BufferGeometry {
  const hull = rgb(0xc9553d), inside = rgb(0xb98a58), rim = rgb(0xf2e6cc), n = 8;
  return farModel((f) => {
    const at = (i: number, s: number, t: number): V3 => { const u = i / n, k = Math.sin(Math.PI * (0.08 + 0.92 * u) ** 0.85) ** 0.62; return [(u - 0.5) * 100, 3 + t * (19 + 9 * (2 * u - 1) ** 2), s * (t < 0.5 ? 0.45 : 1) * 19 * Math.max(0.03, k)]; };
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) for (const [lo, hi, c] of [[0, 0.5, darken(hull, 0.25)], [0.5, 1, hull]] as const) {
      const a = at(i, s, lo), b = at(i + 1, s, lo), d = at(i, s, hi), e = at(i + 1, s, hi), ins = (p: V3): V3 => [p[0] * 0.95, p[1] + 1.5, p[2] * 0.84];
      const out = (p: V3, q: V3, r: V3, w: RGB): void => { if (s > 0) f.flat(p, q, r, w, w, w); else f.flat(p, r, q, w, w, w); };
      out(a, b, e, c); out(a, e, d, c);
      out(ins(a), ins(e), ins(b), inside); out(ins(a), ins(d), ins(e), inside);
      if (hi === 1) { out(d, e, ins(e), rim); out(d, ins(e), ins(d), rim); }
    }
    for (let i = 0; i < n; i++) { const a = at(i, 1, 0), b = at(i + 1, 1, 0), c = at(i, -1, 0), d = at(i + 1, -1, 0), c0 = darken(hull, 0.4), up = (p: V3): V3 => [p[0], p[1] + 1.6, p[2]]; f.flat(a, d, b, c0, c0, c0); f.flat(a, c, d, c0, c0, c0); f.flat(up(a), up(b), up(d), inside, inside, inside); f.flat(up(a), up(d), up(c), inside, inside, inside); }
    for (const x of [-18, 14]) timber(f, [x, 16, -17], [x, 16, 17], 2.6, 2.6, 4, () => rim, B.light, B.wood);
    timber(f, [-34, 21, 10], [44, 30, -24], 1.4, 1.4, 5, () => B.wood, B.light, B.wood);
  });
}

/** What the sea leaves on the sand, ten across: a starfish, two shells and a stone. */
function shells(seed: number): THREE.BufferGeometry {
  const star = rgb(0xef7d4f), pink = rgb(0xf6c9bb);
  return model(10, 10, 2, (f) => {
    const top: V3 = [-3, 1.3, 1];
    for (let i = 0; i < 10; i++) { const p = (k: number): V3 => { const a = (k / 10) * TAU + seed, r = k % 2 ? 1.5 : 4.2; return [top[0] + Math.cos(a) * r, k % 2 ? 0.5 : 0.2, top[2] + Math.sin(a) * r]; }; f.flat(top, p(i + 1), p(i), mix(star, B.light, 0.3), star, star); }
    for (let i = 0; i < 2; i++) geo(f, [4, 0.7, i * 5 - 3], 1.9, 1.2, 1.5, 0, (h) => mix(pink, B.light, 0.5 + h * 0.5), { yaw: i * 2 + seed, from: -0.5 });
    pebbles(f, 2, 1.3, seed, B.dark, B.pale);
  }, { occlusion: 0.3 });
}
const WATER = [rgb(0xe9fbf6), rgb(0x35a9b6)] as const;
const BOAT = keep('beach-boat', boat), SHELLS = keep('beach-shells', () => shells(4));

const GROUND: GroundLook = { foot: mix(B.wet, rgb(0x1f7f8c), 0.55), side: B.wet, shore: B.sand, top: mix(B.sand, B.light, 0.5), topHi: mix(B.grass, B.grassDry, 0.25), wet: B.wet };
/** The same with no grass on it. */
const BAR: GroundLook = { ...GROUND, top: mix(B.sand, B.light, 0.3), topHi: mix(B.sand, B.light, 0.6) };
/** Palms, bushes, stones and driftwood on sand or on a rock, and stacks in the water. */
const ISLES: IsleSpec = {
  pieces: [
    { make: () => farModel((f) => lowGround(f, GROUND, 6, 3)), deck: 6, reach: 32 },
    { make: () => farModel((f) => lowGround(f, GROUND, 7, 8)), deck: 7, reach: 32 },
    { make: () => farModel((f) => crag(f, 5)), deck: 23.5, reach: 26 },
    ...[PALMS[0], PALMS[1], BUSH, OUTCROP, GRASSY, WOODY].map((make) => ({ make })),
    { prop: 2, tall: 72 / 50 }, { make: BOAT }, { make: SHELLS },
    { make: () => farModel((f) => lowGround(f, BAR, 4.5, 6)), deck: 4.5, reach: 32 },
  ],
  scenes: [
    // A few palms, the tallest in the middle.
    { ground: [0, 1], parts: [{ of: [3, 4], n: [2, 3], d: [3, 18], size: [34, 62] }, { of: [5], n: [1, 2], d: [20, 27], size: [12, 17] }, { of: [7, 11], n: [1, 1], d: [27, 31], size: [6, 8] }] },
    // Rocks with a palm or two behind them, and now and then a boat drawn up.
    { ground: [0, 1], parts: [{ of: [6], n: [1, 2], d: [5, 20], size: [24, 46] }, { of: [3, 4], n: [1, 1], d: [12, 20], size: [42, 56] }, { of: [10], n: [0, 1], d: [28, 33], size: [22, 26] }] },
    // A crag with palms on it.
    { ground: [2], parts: [{ of: [3, 4], n: [1, 2], d: [2, 13], size: [34, 52] }, { of: [5], n: [1, 2], d: [14, 21], size: [11, 16] }] },
    // A crag with a stack on it and bushes at its foot.
    { ground: [2], parts: [{ of: [6], n: [1, 1], d: [2, 7], size: [36, 50] }, { of: [5], n: [2, 3], d: [12, 21], size: [10, 16] }] },
    // Stacks of rock in the water.
    { parts: [{ of: [9], n: [2, 3], d: [6, 24], size: [14, 30] }, { of: [6], n: [1, 1], d: [26, 32], size: [24, 36] }] },
    // A dune under bushes.
    { ground: [0, 1], parts: [{ of: [5], n: [2, 4], d: [5, 24], size: [12, 24] }, { of: [6], n: [1, 1], d: [15, 20], size: [18, 26] }] },
    // Great: a wood of palms, rocks across from it, and a boat.
    { ground: [0, 1], parts: [{ of: [3, 4], n: [4, 5], d: [5, 26], size: [24, 52] }, { of: [6], n: [2, 3], d: [15, 27], size: [16, 38] }, { of: [10], n: [1, 1], d: [29, 32], size: [15, 17] }, { of: [5], n: [2, 3], d: [21, 30], size: [8, 13] }] },
    // Great: a crag with a wood on it.
    { ground: [2], parts: [{ of: [3, 4], n: [3, 3], d: [3, 18], size: [26, 48] }, { of: [6], n: [1, 2], d: [13, 20], size: [15, 27] }, { of: [5], n: [2, 3], d: [14, 22], size: [8, 12] }] },
    // Sand, and nothing on it.
    { ground: [12], parts: [] },
  ],
  places: [{ scenes: [0, 1, 2], own: 0 }, { scenes: [1, 0, 3, 2], own: 0 }, { scenes: [4, 3], own: 0.4 }, { scenes: [5, 1, 3], own: 0 }],
  grand: [6, 7, 6],
  sea: true,
  groups: { most: 3, near: 60, apart: 190, great: 1, bare: 8 },
};
