import type * as THREE from 'three';
import { mix, rgb, type V3 } from './rings-props.ts';
import { darken, geo, lathe, lighten, tube, type Form } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { TAU, model, timber, type KitSpec } from './fine-base.ts';
import { farModel, type LandLook } from './gauntlet-land.ts';
import { broadleaf, conifer, keep, peak, pebbles, roundNoise, roundRidge, smooth, tuft, type NeedleLook } from './mid-shapes.ts';
import { highGround, lowGround, type GroundLook, type IsleSpec } from './rings-isles.ts';

/**
 * The Forest in mid poly: hills under grass and moss with bare earth where they are steep, firs with whole skirts,
 * round trees, crags of grey stone with moss on their ledges. It stays a little dark, as the owner likes it.
 */

const G = {
  turf: rgb(0x2f7438), turfHi: rgb(0x4f9442), moss: rgb(0x5f8f3a), litter: rgb(0x3c4a28), earth: rgb(0x4a3826), deep: rgb(0x17402a),
  stone: rgb(0x7c847e), stoneLo: rgb(0x414a45), bark: rgb(0x5d3d25), wood: rgb(0x8a6844), cut: rgb(0xcfb084),
  cap: rgb(0xd8503c), pale: rgb(0xe6dcc6), bloom: rgb(0xe9d36a),
};
const FIR: NeedleLook = { lo: rgb(0x0f4426), hi: rgb(0x2a7a40), top: rgb(0x5cae58), bark: rgb(0x4a2f1c) };
const DARK: NeedleLook = { lo: rgb(0x0c3a2a), hi: rgb(0x1f6644), top: rgb(0x458f5c), bark: rgb(0x3e2816) };
const ROUND: NeedleLook = { lo: rgb(0x246a32), hi: rgb(0x4f9a3c), top: rgb(0x9ccf50), bark: rgb(0x5d3d25) };
const S = 50;

/** A crag: grey stone in spurs, darker in its clefts, moss lying where a face looks up and toward its top. */
function crag(f: Form, o: V3, r: number, h: number, sides: number, rows: number, seed: number): void {
  const lean: [number, number] = [(hash(seed) - 0.5) * r * 0.5, (hash(seed + 1) - 0.5) * r * 0.5];
  peak({ o, r, h, sides, rows, ridges: 4, seed, worn: 0.3, power: 0.72, lean }).draw(f, (u, t, n) => {
    const ridge = roundRidge(u, 4, seed), moss = smooth((t - 0.5 + 0.45 * roundNoise(u, 5, seed + 4)) * 2.6) * (n % 2 ? 0.85 : 0.35);
    return vary(mix(mix(G.stoneLo, G.stone, 0.25 + 0.7 * ridge), mix(G.moss, G.turf, 0.4), moss), 0.07, seed + n);
  }, true);
}

/** Great stones standing together under moss, with a young fir, a fallen trunk and grass among them. */
function outcrop(seed: number): THREE.BufferGeometry {
  const H = 57;
  return model(S, H, 2, (f) => {
    lathe(f, [{ r: 46, y: -1.5, c: darken(G.earth, 0.3) }, { r: 44, y: 1.8, c: G.earth, hard: true, c2: G.turf }, { r: 24, y: 4, c: G.turf }, { r: 0, y: 4.6, c: G.turfHi }], 12, {
      turn: seed, shape: (a) => 0.82 + 0.2 * roundNoise(a / TAU, 6, seed), face: (c, side, row, half) => vary(c, 0.07, seed + side * 7 + row * 13 + half),
    });
    crag(f, [-3, 2, 2], 21, H - 2.5, 11, 7, seed);
    crag(f, [17, 2, -10], 14, 31, 8, 5, seed + 3);
    crag(f, [-20, 2, -13], 11, 20, 7, 4, seed + 7);
    const a = hash(seed) * TAU;
    timber(f, [Math.cos(a) * 18, 5.5, Math.sin(a) * 30], [Math.cos(a) * 18 + 17, 5, Math.sin(a) * 30 + 6], 2.3, 1.8, 6, (n) => (n[1] > 0.5 ? mix(G.bark, G.moss, 0.6) : G.bark), G.cut, G.wood);
    for (let i = 0; i < 7; i++) { const b = i * 2.4 + seed, d = 27 + 9 * hash(seed + i); if (i % 3) tuft(f, Math.cos(b) * d, 3, Math.sin(b) * d, 5 + hash(seed + i) * 2, mix(G.turfHi, G.moss, hash(seed + i * 3)), seed + i, 5); else geo(f, [Math.cos(b) * d, 3.5, Math.sin(b) * d], 3.4, 2.8, 3, 0, (h) => mix(G.stoneLo, G.stone, h * 0.4 + 0.5), { yaw: b, rough: 0.2 }); }
  });
}

/** How far the boughs of a great fir stand out at its foot, in the trunk's own radii. They are not solid: a car is stopped by the trunk. */
export const GREAT_FIR = 2.35;
/**
 * The great fir by the course, full: boughs from the ground to its tip, each tier a rounded heap of needles whose
 * tips hang, over the trunk a car is stopped by. Wide low down, where no car flies, and drawn in by the height of the rings.
 */
function greatFir(seed: number): THREE.BufferGeometry {
  const H = S * 14, tiers = 13, sides = 8, end = H * 1.17;
  return model(S, H, 4, (f) => {
    tube(f, [[0, -3, 0], [0, H * 0.5, 0], [0, H * 1.08, 0]], (t) => S * (0.96 - 0.84 * t), 6, (t) => mix(darken(G.bark, 0.25), G.bark, t), { faceted: true });
    for (let t = 0; t < tiers; t++) {
      const k = t / (tiers - 1), y = H * (0.03 + 0.99 * k ** 0.96), r = S * GREAT_FIR * (1 - 0.74 * k ** 1.15) * (0.9 + 0.1 * hash(seed + t)), th = t === tiers - 1 ? end - y : H * (0.19 - 0.05 * k), turn = seed + t * 0.5;
      const long = (a: number): boolean => Math.round(((a - turn) / TAU) * sides) % 2 === 0, lo = vary(mix(FIR.lo, DARK.hi, 0.3), 0.1, seed + t), hi = vary(mix(FIR.hi, FIR.top, k * 0.35), 0.08, seed + t * 3);
      lathe(f, [
        { r: r * 0.3, y: th * 0.2, c: darken(FIR.lo, 0.5) },
        { r, y: 0, c: lo, hard: true },
        { r: r * 0.7, y: th * 0.3, c: hi, hard: true },
        { r: 0, y: th, c: FIR.top },
      ], sides, { o: [0, y, 0], turn, faceted: true, shape: (a, _y, j) => (j === 1 ? (long(a) ? 0.9 + 0.1 * hash(seed + t * 7 + Math.round(a * 9)) : 0.7) : j === 2 ? (long(a) ? 1 : 0.84) : 1), rise: (a, j) => (j === 1 ? (long(a) ? -th * 0.12 : th * 0.08) : 0) });
    }
  });
}

/** The Forest in mid poly: its crags and its great firs, in the places of the first ones. */
export function midForestKit(kit: KitSpec): KitSpec {
  const [a, b, c, d] = kit.props;
  return { ...kit, isles: ISLES, props: [a, b, c, { ...d, make: () => outcrop(13) }], obstacles: [() => greatFir(2), () => greatFir(31)] };
}

// ───────────────────────── Its country ─────────────────────────

/** A crag with a boulder at its side, standing out of a hill. */
const hillCrag = (seed: number): THREE.BufferGeometry => farModel((f) => {
  crag(f, [0, 0, 0], 27, 62, 9, 5, seed);
  crag(f, [22, 0, 12], 15, 27, 7, 3, seed + 3);
});

/** A dead trunk, broken off, its limbs bare. */
const snag = (seed: number): THREE.BufferGeometry => farModel((f) => {
  const a = hash(seed) * TAU, at = (t: number): V3 => [Math.cos(a) * 10 * t * t, 100 * t - 3, Math.sin(a) * 10 * t * t];
  tube(f, [at(0), at(0.35), at(0.7), at(1)], (t) => 5.4 * (1 - t) ** 0.7 + 0.7, 5, (t) => mix(G.bark, G.stone, 0.2 + t * 0.35), { faceted: true });
  for (let i = 0; i < 4; i++) {
    const b = a + 1 + i * 2.2, l = 28 - i * 4, p = at(0.42 + i * 0.13);
    tube(f, [p, [p[0] + Math.cos(b) * l * 0.6, p[1] + l * 0.25, p[2] + Math.sin(b) * l * 0.6], [p[0] + Math.cos(b + 0.3) * l, p[1] + l * 0.75, p[2] + Math.sin(b + 0.3) * l]], (t) => 2.1 * (1 - t) + 0.3, 3, mix(G.bark, G.stone, 0.4), { faceted: true });
  }
});

/** Ground cover a unit across: grass with flowers or a mushroom, or stones and a fallen branch. */
function cover(seed: number, grassy: boolean): THREE.BufferGeometry {
  return model(10, 10, 2, (f) => {
    pebbles(f, grassy ? 1 : 4, 1.8, seed, G.stoneLo, G.stone, G.moss);
    if (!grassy) { timber(f, [-5, 0.6, 2], [4, 0.9, -2.5], 0.65, 0.4, 4, (n) => (n[1] > 0.5 ? G.moss : G.bark), G.cut, G.wood); return; }
    for (let i = 0; i < 2; i++) tuft(f, i * 3.6 - 1.5, 0, 1.5 - i * 3, 4.2 + hash(seed + i) * 2, i ? G.moss : G.turfHi, seed + i, 6);
    lathe(f, [{ r: 0.4, y: -0.2, c: G.pale }, { r: 0.3, y: 1.5, c: G.pale, hard: true, c2: darken(G.cap, 0.4) }, { r: 1.25, y: 1.3, c: G.cap, hard: true }, { r: 0, y: 2.4, c: lighten(G.cap, 0.2) }], 6, { o: [3.6, 0, 3.4], faceted: true });
    for (let i = 0; i < 2; i++) { const x = -3.5 - i * 1.6, z = -2 + i * 2.5; tube(f, [[x, 0, z], [x + 0.3, 2.8, z]], 0.13, 3, G.turfHi, { faceted: true }); geo(f, [x + 0.3, 3, z], 0.7, 0.45, 0.7, 0, () => G.bloom, { yaw: i }); }
  }, { occlusion: 0.35 });
}

const FIRS = [keep('forest-fir-1', () => farModel((f) => conifer(f, FIR, 1, { tiers: 4, wide: 26 }))), keep('forest-fir-2', () => farModel((f) => conifer(f, DARK, 4, { tiers: 5, wide: 26 })))];
const ROUNDS = keep('forest-round', () => farModel((f) => broadleaf(f, ROUND, 4))), SNAG = keep('forest-snag', () => snag(6)), CRAG = keep('forest-crag', () => hillCrag(5));
const GRASSY = keep('forest-grass', () => cover(3, true)), LOGS = keep('forest-logs', () => cover(8, false));

/** The Forest's country: grass and moss over the hills, leaf litter in the hollows and earth showing where they are steep. */
export function* midForestLand(base: LandLook): Generator<void, LandLook> {
  const plants: THREE.BufferGeometry[] = [], models: THREE.BufferGeometry[] = [];
  for (const make of [FIRS[0], FIRS[1], () => farModel((f) => conifer(f, FIR, 9, { tiers: 3, wide: 26 })), ROUNDS, SNAG, CRAG]) { plants.push(make()); yield; }
  for (const make of [GRASSY, LOGS]) { models.push(make()); yield; }
  // The firs are met more often than the rest.
  const [a, b, c, round, dead, stone] = plants;
  return {
    ...base, plants: [a, b, c, a, b, round, round, dead, stone], density: 0.6,
    fine: {
      more: 0.7, young: 1.5,
      cut: [4, 2, 1],
      paint: (high, steep, m, n) => {
        const grass = mix(mix(G.turf, G.turfHi, m), mix(G.moss, G.litter, 0.35), smooth((n - 0.42) * 3));
        return mix(mix(G.deep, G.litter, 0.4), mix(grass, mix(G.earth, G.stoneLo, 0.25), smooth((steep - 0.16) * 6) * 0.8), smooth(high * 7));
      },
      swell: (x, z) => 4 * Math.sin(x / 31 + 1.2 * Math.sin(z / 47)) * Math.sin(z / 26 + 0.4),
      cover: { models, share: 0.2, size: [9, 19] },
    },
  };
}

// ───────────────────────── Its islets ─────────────────────────

const GROUND: GroundLook = { foot: darken(G.earth, 0.3), side: G.earth, shore: mix(G.turf, G.earth, 0.35), top: G.turf, topHi: mix(G.turf, G.turfHi, 0.7) };
const CLIFF: GroundLook = { foot: G.stoneLo, side: mix(G.stone, G.earth, 0.3), shore: G.turf, top: mix(G.turf, G.moss, 0.4), topHi: mix(G.turf, G.turfHi, 0.7) };
/** Firs, round trees, dead ones, crags and what lies under them, on a low ground or on a rock. */
const ISLES: IsleSpec = {
  pieces: [
    { make: () => farModel((f) => lowGround(f, GROUND, 4.5, 3)), deck: 4.5, reach: 33 },
    { make: () => farModel((f) => lowGround(f, GROUND, 6, 8)), deck: 6, reach: 33 },
    { make: () => farModel((f) => highGround(f, CLIFF, 24, 5)), deck: 24, reach: 25 },
    ...[FIRS[0], FIRS[1], ROUNDS, SNAG, CRAG, GRASSY, LOGS].map((make) => ({ make })),
  ],
  scenes: [
    // A stand of firs, the tallest in the middle.
    { ground: [0, 1], parts: [{ of: [3, 4], n: [3, 6], d: [3, 24], size: [28, 64] }, { of: [8], n: [1, 1], d: [25, 31], size: [6, 9] }] },
    // Round trees over a mossy stone.
    { ground: [0, 1], parts: [{ of: [5], n: [2, 3], d: [4, 18], size: [30, 52] }, { of: [7], n: [1, 1], d: [16, 22], size: [16, 26] }, { of: [9], n: [1, 1], d: [24, 30], size: [7, 9] }] },
    // One great fir, a round tree and a fallen trunk.
    { ground: [0, 1], parts: [{ of: [3, 4], n: [1, 2], d: [3, 15], size: [36, 66] }, { of: [5], n: [1, 1], d: [16, 22], size: [28, 38] }, { of: [9], n: [1, 1], d: [23, 29], size: [8, 11] }] },
    // A rock with firs on it.
    { ground: [2], parts: [{ of: [3, 4], n: [2, 4], d: [2, 18], size: [24, 48] }] },
    // A rock with a round tree on it.
    { ground: [2], parts: [{ of: [5], n: [1, 2], d: [2, 13], size: [30, 44] }, { of: [7], n: [0, 1], d: [14, 20], size: [15, 22] }] },
    // A crag with a dead tree and a young fir by it.
    { ground: [0, 1], parts: [{ of: [7], n: [1, 3], d: [2, 19], size: [20, 56] }, { of: [6], n: [0, 1], d: [18, 24], size: [28, 38] }, { of: [3], n: [1, 2], d: [18, 28], size: [20, 32] }] },
    // Great: a rock with firs on it over a wood of round trees.
    { ground: [0, 1], upper: { size: 56, d: 13, scene: { ground: [2], parts: [{ of: [3, 4], n: [3, 5], d: [2, 20], size: [40, 86] }] } }, parts: [{ of: [5], n: [3, 4], d: [10, 27], size: [20, 36] }, { of: [3, 4], n: [2, 3], d: [18, 29], size: [20, 34] }, { of: [9], n: [1, 1], d: [28, 31], size: [7, 9] }] },
    // Great: a wood of firs with a crag in it.
    { ground: [0, 1], parts: [{ of: [3, 4], n: [6, 9], d: [4, 30], size: [22, 56] }, { of: [7], n: [1, 2], d: [15, 25], size: [18, 36] }, { of: [9, 8], n: [1, 2], d: [26, 31], size: [6, 8] }] },
  ],
  places: [{ scenes: [0, 2, 3], own: 0.1 }, { scenes: [0, 3, 2, 5], own: 0.1 }, { scenes: [1, 4, 2], own: 0.1 }, { scenes: [5, 4], own: 0.35 }],
  grand: [6, 7],
};
