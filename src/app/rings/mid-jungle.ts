import type * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { frond, geo, lathe, tube, type Form } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { TAU, model, type KitSpec } from './fine-base.ts';
import { farModel, type LandLook } from './gauntlet-land.ts';
import { broadleaf, cliff, pebbles, roundNoise, smooth, tuft, type NeedleLook } from './mid-shapes.ts';
import { jungleKit, plain, tree } from './fine-jungle.ts';
import { highGround, lowGround, type GroundLook, type IsleSpec } from './rings-isles.ts';

/**
 * The Jungle in mid poly: towers of fluted limestone under moss, hills under ferns and broad leaves, and, lying on
 * the simulator's floor, mats of moss, pools of slime and what grows out of them. The floor itself stays as it is:
 * every patch is a thing that rests on it. Its vines, ropes and great trunks are the first ones (fine-jungle.ts).
 */

const J = {
  deep: rgb(0x1f4a20), mid: rgb(0x3f7c2a), sun: rgb(0x86b834), gold: rgb(0xb9c744), moss: rgb(0x557f2a), mossHi: rgb(0x8fae3c),
  slime: rgb(0xa6cf2e), slimeLo: rgb(0x4f7d1c), earth: rgb(0x40351f), litter: rgb(0x4c4a24), bark: rgb(0x5c3e26), barkDark: rgb(0x3a2516),
  rock: rgb(0x84806e), rockLo: rgb(0x474a3e), bloom: rgb(0xe8663a), pale: rgb(0xd9d3b4),
};
const CROWN: NeedleLook = { lo: J.deep, hi: J.mid, top: J.sun, bark: J.bark };
const S = 50;
const SHADE = { occlusion: 0.4 };

/** A tower of limestone: sheer walls split by clefts, moss lying on its ledges and hanging over its top. */
function tower(f: Form, o: V3, r: number, h: number, sides: number, beds: number, seed: number): void {
  cliff(f, {
    o, r, h, sides, beds, seed, top: 0.7, ledge: 0.14, cleft: 0.26, slim: (t) => 1.02 - 0.3 * t * t,
    wall: (b, i, deep) => mix(mix(J.rockLo, J.rock, deep ? 0.15 : 0.55 + 0.45 * hash(seed + i)), J.moss, b === beds - 1 ? 0.35 + 0.5 * hash(seed + i * 2) : hash(seed + b * 5 + i) > 0.72 ? 0.6 : 0.08),
    lie: (b, i) => mix(J.moss, b === beds - 1 ? J.mossHi : J.mid, hash(seed + i * 3)),
  });
}

/** Towers of limestone standing together, trees on the two tallest and ferns at their feet. */
function bluff(seed: number): THREE.BufferGeometry {
  const H = 60;
  return plain(model(S, H, 2.5, (f) => {
    tower(f, [-4, 0, 3], 20, 37, 11, 4, seed);
    tower(f, [20, 0, -10], 15, 27, 9, 3, seed + 3);
    tower(f, [-25, 0, -15], 13, 19, 8, 3, seed + 7);
    tower(f, [13, 0, 21], 10, 11, 7, 2, seed + 9);
    for (let i = 0; i < 3; i++) { const a = seed + i * 2; geo(f, [Math.cos(a) * 37, 1.5, Math.sin(a) * 35], 6, 4.5, 5.5, 0, (v) => (v > 0.4 ? J.moss : mix(J.rockLo, J.rock, v * 0.4 + 0.5)), { yaw: a, rough: 0.2 }); }
    tree(f, -4, 38, 3, 20, 16, seed + 5, false);
    tree(f, 20, 27, -10, 18, 13, seed + 17, false);
    for (let i = 0; i < 5; i++) frond(f, [-18, 1, 24], (i / 5) * TAU + seed, 15, 6, 8, 7, i % 2 ? J.sun : J.mid, J.deep, 2);
  }, SHADE));
}

/** An uneven mat lying on the floor: flat on top, its edge thin and ragged. */
function mat(f: Form, x: number, z: number, r: number, y: number, edge: RGB, top: RGB, seed: number, sides: number, long = 1): void {
  lathe(f, [{ r, y: 0.01, c: edge }, { r: r * 0.72, y, c: top }, { r: 0, y: y * 1.15, c: top }], sides, {
    o: [x, 0, z], turn: seed, faceted: true, sz: long, shape: (a, _y, j) => 0.5 + 0.35 * roundNoise(a / TAU, 4, seed) + (j ? 0.1 : 0.34 * hash(seed + Math.round((a / TAU) * sides) * 2.7)),
    face: (c, side, row, half) => vary(c, 0.14, seed + side * 7 + row * 13 + half),
  });
}

/**
 * A patch of the jungle's floor: ragged mats of moss running into one another, slime lying between them, and a
 * fern, broad leaves and shoots growing out of them. About as tall as a car.
 */
function patch(seed: number): THREE.BufferGeometry {
  const dark = mix(J.deep, J.litter, 0.4), moss = mix(J.deep, J.moss, 0.55);
  return plain(model(8, 1, 0.5, (f) => {
    mat(f, -2, 1, 11, 0.14, dark, moss, seed, 11, 0.62);
    mat(f, 5.5, -4, 6, 0.18, dark, mix(moss, J.moss, 0.5), seed + 6, 8, 0.8);
    mat(f, 2.6, 4, 4, 0.24, J.slimeLo, mix(J.slimeLo, J.slime, 0.45), seed + 3, 8, 0.5);
    geo(f, [-6, 0.1, 2.2], 2, 1.1, 1.7, 0, (v) => mix(moss, J.mossHi, v * 0.5 + 0.2), { yaw: 1, from: -0.3, rough: 0.12 });
    for (let i = 0; i < 4; i++) frond(f, [-2, 0.1, -0.6], (i / 4) * TAU + seed, 4.4 + hash(seed + i) * 1.6, 2, 6, 3.4, mix(J.mid, J.sun, i % 2 ? 0.55 : 0.1), J.deep, 2);
    for (let i = 0; i < 2; i++) frond(f, [5.4, 0.1, -4], i * 2.1 + 1, 2.6, 1.9, 3.6, 0.6, mix(J.mid, J.sun, 0.3), J.deep, 1);
    tuft(f, 1.4, 0.1, 1.8, 4, J.mid, seed, 4);
  }, { occlusion: 0.3 }));
}

/** The Jungle's models in mid poly: its bluff and what lies on its floor, in the places of the first ones. */
export function midJungleKit(): KitSpec {
  const kit = jungleKit(), [a, ...rest] = kit.props;
  return { ...kit, isles: ISLES, props: [{ ...a, make: () => bluff(16) }, ...rest], scatter: () => patch(9) };
}

// ───────────────────────── Its country ─────────────────────────

/** A palm 100 tall of few faces: a bent trunk and a full crown of arching leaves. */
const palm = (seed: number): THREE.BufferGeometry => farModel((f) => {
  const a = hash(seed) * TAU, at = (t: number): V3 => [Math.cos(a) * 20 * t * t, -2 + 90 * t, Math.sin(a) * 20 * t * t], top = at(1);
  tube(f, [at(0), at(0.35), at(0.7), at(1)], (t) => 4.2 - 1.9 * t, 4, (t) => mix(J.barkDark, J.bark, t), { faceted: true });
  for (let i = 0; i < 5; i++) frond(f, top, (i / 5) * TAU + hash(seed + i) * 0.5, 40, 13, 9, 22 + hash(seed + i * 3) * 12, i % 2 ? J.sun : mix(J.mid, J.sun, 0.4), J.deep, 2);
});
/** A great fern: long leaves that spring from one place. Low and wide. */
const fern = (seed: number): THREE.BufferGeometry => farModel((f) => {
  for (let i = 0; i < 6; i++) frond(f, [0, -2, 0], (i / 6) * TAU + hash(seed + i) * 0.3, 52 + hash(seed + i * 3) * 16, 17, 46 + hash(seed + i * 5) * 14, 26, i % 3 ? J.mid : J.sun, J.deep, 2);
});
/** A tower of limestone out of a hill. */
const crag = (seed: number): THREE.BufferGeometry => farModel((f) => { tower(f, [0, 0, 0], 25, 76, 8, 3, seed); tower(f, [22, 0, 12], 15, 36, 7, 2, seed + 3); });

/** Ground cover a unit across: a fern and grass, or mossed stones with a flower. */
function cover(seed: number, leafy: boolean): THREE.BufferGeometry {
  return model(10, 10, 2, (f) => {
    if (leafy) { for (let i = 0; i < 5; i++) frond(f, [0, 0, 0], (i / 5) * TAU + seed, 6 + hash(seed + i) * 2, 2.6, 4, 3, i % 2 ? J.sun : J.mid, J.deep, 1); tuft(f, 4, 0, 3, 4, J.gold, seed, 4); } else {
      pebbles(f, 3, 2.2, seed, J.rockLo, J.rock, J.moss);
      tuft(f, -2, 0, 2, 4.5, J.mid, seed, 5);
      geo(f, [-1.6, 4, 2.2], 1, 0.7, 1, 0, () => J.bloom, {});
    }
  }, { occlusion: 0.35 });
}

const crown = (): THREE.BufferGeometry => farModel((f) => broadleaf(f, CROWN, 3, { lumps: 4, flat: 0.55, wide: 1.25, few: true }));

/** The Jungle's country: leaf and moss over dark earth, slow green water, trees, palms and ferns. */
export function* midJungleLand(base: LandLook): Generator<void, LandLook> {
  const plants: THREE.BufferGeometry[] = [], models: THREE.BufferGeometry[] = [];
  for (const make of [crown, () => palm(1), () => palm(6), () => fern(4), () => crag(5)]) { plants.push(make()); yield; }
  for (const leafy of [true, false]) { models.push(cover(leafy ? 3 : 8, leafy)); yield; }
  const [round, p1, p2, leaves, stone] = plants;
  return {
    ...base, plants: [round, p1, p2, round, leaves, leaves, stone], density: 0.3,
    fine: {
      more: 0.5, young: 0.9,
      cut: [4, 2, 1],
      paint: (high, steep, a, b) => {
        const green = mix(mix(J.deep, J.mid, 0.35 + 0.65 * a), J.moss, smooth((b - 0.4) * 2.6) * 0.8);
        return mix(mix(J.deep, J.litter, 0.45), mix(green, mix(J.earth, J.rockLo, 0.35), smooth((steep - 0.17) * 6) * 0.75), smooth(high * 7));
      },
      swell: (x, z) => 4 * Math.sin(x / 29 + 1.3 * Math.sin(z / 43)) * Math.sin(z / 24 + 0.7),
      cover: { models, share: 0.08, size: [10, 22] },
      stream: { share: 0.022, width: [2.2, 5.4], middle: (k) => mix(J.slimeLo, J.slime, 0.25 + 0.45 * k), bank: mix(J.moss, J.earth, 0.4) },
    },
  };
}

// ───────────────────────── Its islets ─────────────────────────

const GROUND: GroundLook = { foot: J.earth, side: mix(J.earth, J.deep, 0.5), shore: J.deep, top: mix(J.deep, J.moss, 0.5), topHi: mix(J.deep, J.moss, 0.9) };
const CLIFF: GroundLook = { foot: J.rockLo, side: J.rock, shore: J.deep, top: mix(J.deep, J.moss, 0.7), topHi: J.moss };
/** Trees, palms, ferns and towers of limestone on mossy ground, low or high. */
const ISLES: IsleSpec = {
  pieces: [
    { make: () => plain(farModel((f) => lowGround(f, GROUND, 4.5, 3))), deck: 4.5, reach: 33 },
    { make: () => plain(farModel((f) => highGround(f, CLIFF, 25, 5))), deck: 25, reach: 25 },
    { make: () => plain(crown()) }, { make: () => plain(palm(1)) }, { make: () => plain(fern(4)) }, { make: () => plain(crag(5)) }, { make: () => plain(cover(3, true)) },
  ],
  scenes: [
    // A tree with a wide crown, palms by it and ferns at its foot.
    { ground: [0], parts: [{ of: [2], n: [1, 1], d: [3, 9], size: [44, 58] }, { of: [3], n: [1, 2], d: [14, 24], size: [28, 44] }, { of: [4], n: [1, 2], d: [19, 29], size: [10, 15] }] },
    // A stand of palms.
    { ground: [0], parts: [{ of: [3], n: [3, 5], d: [3, 23], size: [28, 58] }, { of: [4], n: [1, 2], d: [20, 29], size: [10, 16] }] },
    // A rock with trees on it.
    { ground: [1], parts: [{ of: [2, 3], n: [1, 3], d: [2, 15], size: [26, 46] }, { of: [4], n: [1, 2], d: [13, 21], size: [9, 14] }] },
    // A crag with ferns at its foot.
    { ground: [0], parts: [{ of: [5], n: [1, 2], d: [3, 18], size: [26, 56] }, { of: [3], n: [1, 1], d: [15, 23], size: [30, 42] }, { of: [4], n: [2, 3], d: [20, 30], size: [9, 16] }] },
    // Great: a rock with a wide crown on it over a stand of palms.
    { ground: [0], upper: { size: 54, d: 13, scene: { ground: [1], parts: [{ of: [2, 3], n: [2, 3], d: [2, 15], size: [44, 80] }] } }, parts: [{ of: [3], n: [4, 5], d: [9, 28], size: [22, 42] }, { of: [2], n: [1, 1], d: [19, 24], size: [26, 34] }, { of: [4], n: [2, 3], d: [24, 31], size: [8, 12] }] },
    // Great: wide crowns together, a crag under them.
    { ground: [0], parts: [{ of: [2], n: [3, 4], d: [4, 23], size: [28, 54] }, { of: [5], n: [1, 2], d: [17, 25], size: [18, 34] }, { of: [3], n: [1, 2], d: [20, 28], size: [24, 36] }, { of: [4], n: [2, 3], d: [25, 31], size: [8, 13] }] },
  ],
  places: [{ scenes: [3, 2], own: 0.35 }, { scenes: [0, 1, 2], own: 0.15 }, { scenes: [3, 1, 0], own: 0.2 }],
  grand: [4, 5], low: 'mats',
};
