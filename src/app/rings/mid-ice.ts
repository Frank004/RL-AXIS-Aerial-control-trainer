import type * as THREE from 'three';
import { mix, rgb, type V3 } from './rings-props.ts';
import type { Form } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { TAU, crystal, model, rock, type KitSpec } from './fine-base.ts';
import { farModel, type LandLook } from './gauntlet-land.ts';
import { conifer, keep, peak, pebbles, roundNoise, roundRidge, Skin, smooth, tuft, type NeedleLook } from './mid-shapes.ts';
import { iceKit } from './fine-ice.ts';
import { highGround, lowGround, type GroundLook, type IsleSpec } from './rings-isles.ts';

/**
 * The Ice in mid poly: mountains with spurs and gullies, the snow lying on the spurs and the blue ice bare between
 * them, drifts of snow beside the course, firs carrying it, and streams that have frozen as they ran.
 */

const I = {
  deep: rgb(0x1f4f8c), mid: rgb(0x3d86c8), pale: rgb(0x8fc8ee), snow: rgb(0xf1f7ff), shade: rgb(0xb9d3ec),
  stone: rgb(0x41566f), stoneHi: rgb(0x7f97b0), crystal: rgb(0x5fe0ff), crystalDeep: rgb(0x1e9fd8), frost: rgb(0xa9c6cf),
};
const FIR: NeedleLook = { lo: rgb(0x123a46), hi: rgb(0x2c6a72), top: rgb(0xeaf3fc), bark: rgb(0x3a302c) };
const S = 50;

/** One mountain: rock and blue ice in its gullies, snow on its spurs, lower on some than on others. */
function summit(f: Form, o: V3, r: number, h: number, sides: number, rows: number, seed: number, line: number): void {
  const ridges = sides > 11 ? 6 : 4;
  peak({ o, r, h, sides, rows, ridges, seed, worn: 0.4, power: 1.15, lean: [(hash(seed) - 0.5) * r * 0.25, (hash(seed + 1) - 0.5) * r * 0.25] }).draw(f, (u, t, n) => {
    const ridge = roundRidge(u, ridges, seed), from = line - 0.26 * (ridge - 0.4) + 0.14 * (roundNoise(u, 9, seed + 5) - 0.5);
    const ice = mix(mix(I.deep, I.stone, 0.35 * hash(seed + n)), mix(I.mid, I.pale, ridge * 0.6), 0.25 + 0.6 * ridge);
    return t > from ? vary(mix(I.shade, I.snow, 0.3 + 0.7 * ridge), 0.03, seed + n) : vary(mix(I.deep, ice, smooth(t * 5 + 0.35)), 0.06, seed + n);
  }, true);
}

/** A mountain of ice with lesser ones against it. */
function mountain(seed: number, H: number): THREE.BufferGeometry {
  return model(S, H, 2.5, (f) => {
    const a0 = hash(seed) * TAU;
    summit(f, [Math.cos(a0) * 4, 0, Math.sin(a0) * 4], 41, H, 14, 9, seed, 0.44);
    for (let i = 0; i < 3; i++) {
      const a = a0 + 1.2 + (i / 3) * TAU + hash(seed + i) * 0.5, d = 24 + hash(seed + i * 3) * 4;
      summit(f, [Math.cos(a) * d, 0, Math.sin(a) * d], 47 - d, H * (0.36 + hash(seed + i * 5) * 0.26), 9, 6, seed + 2 + i, 0.48);
    }
    for (let i = 0; i < 4; i++) { const a = hash(seed + 30 + i) * TAU, r = 2.5 + hash(seed + i * 7) * 3; rock(f, Math.cos(a) * 43, -1, Math.sin(a) * 43, r, r * 0.8, r, seed + i, I.stone, I.stoneHi, { cap: I.snow }); }
  });
}

/** The spire a car is stopped by, on its cone: a shaft of ice cut in long facets that break off in steps, snow on every ledge, shards round its foot. */
function iceSpire(seed: number): THREE.BufferGeometry {
  const H = S * 14, rows = 9, sides = 9;
  return model(S, H, 4, (f) => {
    const step = (u: number, row: number): number => (hash(seed + Math.round(u * sides) * 5.1 + Math.floor(row / 2) * 2.7) > 0.5 ? 1 : 0.84);
    const skin = new Skin(rows, sides, (u, t, row) => {
      const a = u * TAU, r = S * (1 - 0.85 * t) * step(u, row) * (0.94 + 0.06 * hash(seed + row * 3 + Math.round(u * sides)));
      return [Math.cos(a) * r, row ? H * Math.min(1, t + (row < rows ? (hash(seed + row * 7 + Math.round(u * sides) * 1.3) - 0.5) * 0.05 : 0)) : -2, Math.sin(a) * r];
    }, false);
    skin.draw(f, (u, t, n) => {
      const side = Math.floor(u * sides + 1e-4) % sides, row = Math.round(t * rows);
      return vary(mix(I.crystalDeep, mix(I.crystal, I.pale, 0.35 + t * 0.5), 0.15 + ((side * 2 + row) % 4) * 0.25), 0.05, seed + n);
    });
    const ring = skin.rings[rows], tip: V3 = [0, H * 1.035, 0];
    ring.forEach((p, i) => f.flat(tip, ring[(i + 1) % sides], p, I.snow, I.pale, I.pale));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + hash(seed + i) * 0.7, d = S * (0.78 + 0.1 * hash(seed + i * 5)), l = S * (0.6 + hash(seed + i * 3) * 1.6);
      crystal(f, [Math.cos(a) * d, -2, Math.sin(a) * d], [Math.cos(a) * (d + S * 0.24), l, Math.sin(a) * (d + S * 0.24)], S * (0.11 + 0.08 * hash(seed + i * 9)), I.crystalDeep, I.crystal, 5, 0.3, I.snow);
    }
  });
}

/** The Ice's models in mid poly, in the places of the first ones. */
export function midIceKit(): KitSpec {
  const kit = iceKit(), [a, b, c, d] = kit.props;
  return { ...kit, isles: ISLES, props: [{ ...a, make: () => mountain(11, 92) }, { ...b, make: () => mountain(29, 78) }, c, d], obstacles: [() => iceSpire(7), () => iceSpire(23)] };
}

// ───────────────────────── Its country ─────────────────────────

const fir = (seed: number, tiers: number): THREE.BufferGeometry => farModel((f) => conifer(f, FIR, seed, { tiers, wide: 24 }));

/** Crystals standing out of a drift: one tall, the others leaning from it. */
function shards(seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    for (let i = 0; i < 6; i++) {
      const a = i * 1.25 + seed, h = i ? 30 + hash(seed + i) * 38 : 98, d = i ? 12 + hash(seed + i * 3) * 9 : 0, lean = i ? h * 0.3 : 3;
      crystal(f, [Math.cos(a) * d, -3, Math.sin(a) * d], [Math.cos(a) * (d + lean), h, Math.sin(a) * (d + lean)], i ? 5 + hash(seed + i * 5) * 3 : 10.5, I.crystalDeep, I.crystal, 6, 0.2, I.snow);
    }
    rock(f, 20, -5, 16, 15, 9, 13, seed, I.stone, I.stoneHi, { cap: I.snow, capFrom: 0.3 });
  });
}

/** A crag with snow on its shoulders. */
function crag(seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    summit(f, [0, 0, 0], 31, 74, 10, 6, seed, 0.5);
    summit(f, [23, 0, 10], 17, 36, 7, 4, seed + 3, 0.55);
    for (let i = 0; i < 3; i++) { const a = seed + i * 1.7; rock(f, Math.cos(a) * 33, -2, Math.sin(a) * 31, 6 + i * 2, 6, 7, seed + i, I.stone, I.stoneHi, { cap: I.snow, capFrom: 0.4 }); }
  });
}

/** Ground cover a unit across: frosted grass and stones under snow, or broken ice. */
function cover(seed: number, grassy: boolean): THREE.BufferGeometry {
  return model(10, 10, 2, (f) => {
    pebbles(f, 3, 1.9, seed, I.stone, I.stoneHi, I.snow);
    if (grassy) for (let i = 0; i < 2; i++) tuft(f, i * 3.4 - 1, 0, i * -2.6 + 1, 4 + hash(seed + i) * 1.6, I.frost, seed + i, 6);
    else for (let i = 0; i < 3; i++) { const a = seed + i * 2.1, h = 3 + hash(seed + i) * 3.5; crystal(f, [Math.cos(a) * 2, -0.3, Math.sin(a) * 2], [Math.cos(a) * (2 + h * 0.35), h, Math.sin(a) * (2 + h * 0.35)], 0.8, I.crystalDeep, I.crystal, 5, 0.3); }
  }, { occlusion: 0.3 });
}

const FIRS = [keep('ice-fir-1', () => fir(1, 4)), keep('ice-fir-2', () => fir(4, 5))], SHARDS = keep('ice-shards', () => shards(3)), CRAG = keep('ice-crag', () => crag(6));
const GRASSY = keep('ice-grass', () => cover(3, true)), BROKEN = keep('ice-broken', () => cover(8, false));

/** The Ice's country: snow in drifts, blue ice where it is steep and along its foot, frozen streams, firs and crags. */
export function* midIceLand(base: LandLook): Generator<void, LandLook> {
  const plants: THREE.BufferGeometry[] = [], models: THREE.BufferGeometry[] = [];
  for (const make of [FIRS[0], FIRS[1], () => fir(9, 4), SHARDS, CRAG]) { plants.push(make()); yield; }
  for (const make of [GRASSY, BROKEN]) { models.push(make()); yield; }
  return {
    ...base, plants, density: 0.66,
    fine: {
      more: 1, young: 1.5,
      cut: [4, 2, 1],
      paint: (high, steep, a, b) => {
        const snow = mix(mix(I.shade, I.snow, 0.35 + 0.65 * a), I.pale, smooth((b - 0.6) * 3) * 0.3);
        const bare = mix(I.mid, I.pale, 0.25 + 0.5 * b);
        return mix(mix(I.mid, I.pale, 0.4), mix(snow, bare, smooth((steep - 0.13) * 6) * 0.8), smooth(high * 7));
      },
      swell: (x, z) => 4.5 * Math.sin(x / 34 + 1.4 * Math.sin(z / 52)) * Math.sin(z / 29 + 0.6) + 2 * roundRidge((x * 0.7 + z * 0.4) / 420, 7, 3),
      cover: { models, share: 0.3, size: [9, 20] },
      stream: { share: 0.035, width: [2.4, 6.5], middle: (k) => mix(I.pale, I.crystal, 0.25 + 0.5 * k), bank: I.snow },
    },
  };
}

// ───────────────────────── Its islets ─────────────────────────

const GROUND: GroundLook = { foot: I.mid, side: mix(I.mid, I.pale, 0.6), shore: I.shade, top: mix(I.shade, I.snow, 0.7), topHi: I.snow };
const SHELF: GroundLook = { foot: I.deep, side: mix(I.mid, I.crystal, 0.35), shore: I.shade, top: I.snow, topHi: I.snow };
/** Firs, crystals and crags on snow or on a shelf of ice, and mountains that stand together. */
const ISLES: IsleSpec = {
  pieces: [
    { make: () => farModel((f) => lowGround(f, GROUND, 5, 3)), deck: 5, reach: 32 },
    { make: () => farModel((f) => lowGround(f, GROUND, 6, 8)), deck: 6, reach: 32 },
    { make: () => farModel((f) => highGround(f, SHELF, 27, 5)), deck: 27, reach: 25 },
    ...[FIRS[0], FIRS[1], SHARDS, CRAG, GRASSY, BROKEN].map((make) => ({ make })),
    { prop: 0, tall: 92 / 50 }, { prop: 2, tall: 39 / 50 },
  ],
  scenes: [
    // Firs in the snow, the tallest in the middle.
    { ground: [0, 1], parts: [{ of: [3, 4], n: [3, 5], d: [3, 22], size: [28, 58] }, { of: [8], n: [1, 1], d: [24, 30], size: [6, 9] }] },
    // A great crystal and its lesser ones.
    { ground: [0, 1], parts: [{ of: [5], n: [2, 3], d: [2, 20], size: [20, 66] }, { of: [6], n: [1, 1], d: [18, 24], size: [18, 28] }] },
    // A shelf of ice with firs on it.
    { ground: [2], parts: [{ of: [3, 4], n: [2, 4], d: [3, 19], size: [24, 44] }, { of: [5], n: [0, 1], d: [14, 20], size: [18, 26] }] },
    // A shelf of ice with crystals on it.
    { ground: [2], parts: [{ of: [5], n: [1, 3], d: [2, 17], size: [20, 54] }] },
    // A mountain with its shoulder.
    { parts: [{ of: [9], n: [2, 3], d: [8, 26], size: [17, 32] }, { of: [6], n: [1, 1], d: [28, 34], size: [24, 34] }] },
    // A berg with a crag by it.
    { parts: [{ of: [10], n: [1, 2], d: [4, 22], size: [20, 34] }, { of: [6], n: [1, 1], d: [26, 33], size: [22, 32] }] },
    // A crag with firs at its side.
    { ground: [0, 1], parts: [{ of: [6], n: [1, 2], d: [3, 18], size: [28, 58] }, { of: [3, 4], n: [2, 3], d: [15, 26], size: [26, 42] }] },
    // Great: a shelf with crystals on a snowfield, firs across from it.
    { ground: [0, 1], upper: { size: 54, d: 13, scene: { ground: [2], parts: [{ of: [5], n: [2, 4], d: [2, 18], size: [30, 86] }] } }, parts: [{ of: [3, 4], n: [4, 6], d: [8, 28], size: [20, 42] }, { of: [6], n: [1, 2], d: [20, 27], size: [16, 26] }] },
    // Great: a wood of firs round a crag.
    { ground: [0, 1], parts: [{ of: [6], n: [1, 2], d: [4, 17], size: [30, 58] }, { of: [3, 4], n: [5, 7], d: [11, 30], size: [22, 44] }, { of: [8], n: [1, 2], d: [24, 31], size: [6, 9] }] },
  ],
  places: [{ scenes: [4, 6], own: 0.55 }, { scenes: [4, 0, 6], own: 0.5 }, { scenes: [5, 2, 3], own: 0.3 }, { scenes: [1, 0, 3, 2], own: 0.15 }],
  grand: [7, 8], low: 'shore',
};
