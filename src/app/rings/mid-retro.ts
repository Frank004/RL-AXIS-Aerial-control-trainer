import * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, tube, type Turn } from './gauntlet-forms.ts';
import { HILL, MEADOW_CHUNK, hash, vary, type ChunkLook } from './gauntlet-meadow.ts';
import { GROVE_CHUNK, WOODS, type WoodsLook } from './gauntlet-grove.ts';
import { JUNGLE_CHUNK, JUNGLE_WOODS } from './gauntlet-jungle.ts';
import { CREAM, DREAM_CHUNK, DREAM_LILAC, DREAM_SKY, ROOFS, SWEET_LILAC, SWEET_MINT, SWEET_SKY, castle, woundBall, type SweetLook } from './gauntlet-dream.ts';
import { farModel, type LandLook } from './gauntlet-land.ts';
import type { FineLand } from './fine-land.ts';
import { TAU, model } from './fine-base.ts';
import { broadleaf, cliff, conifer, fullPalm, pebbles, smooth, tuft, wander, type NeedleLook } from './mid-shapes.ts';
import type { WorldSet } from './gauntlet-kit.ts';
import type { GauntletWorldId } from './gauntlet-worlds.ts';

/**
 * Retro's four worlds in mid poly: the hills beside the course in curves, in their world's own colours, with full
 * trees, flowers and stones on them, and the great shapes between them and the skyline made again. What stands by
 * the course itself, the skyline and everything a car can touch are the same in both.
 */

const needles = (w: WoodsLook): NeedleLook => ({ lo: w.leafLo, hi: w.leaf, top: w.leafHi, bark: w.bark });
const TURF: WoodsLook = { ...WOODS, bark: rgb(0xb07a44), barkLo: rgb(0x7a4e26), barkHi: rgb(0xd09a5a), leaf: rgb(0x3cc24a), leafHi: rgb(0x9be35a), leafLo: rgb(0x1f8a3c) };

/** A tree like a sweet: a stem in two colours and a wound head, with two lesser ones on twigs under it. */
function sweet(look: SweetLook, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    tube(f, [[0, -2, 0], [0, 30, 0], [0, 60, 0]], 4.6, 6, (t) => (Math.round(t * 6) % 2 ? look.stemA : look.stemB), { faceted: true });
    woundBall(f, [0, 72, 0], 27, 27, look.headA, look.headB, seed, 10, 7, 0);
    for (let i = 0; i < 2; i++) {
      const a = seed + i * 2.8, c: V3 = [Math.cos(a) * 24, 38 + i * 9, Math.sin(a) * 24];
      tube(f, [[0, 24 + i * 9, 0], [c[0] * 0.7, c[1] - 5, c[2] * 0.7], c], 1.7, 4, look.stemA, { faceted: true });
      woundBall(f, c, 11, 11, look.headB, look.headA, seed + i, 8, 5, 0);
    }
  });
}

/** What covers the ground, ten across: grass with flowers in it, or stones with a tuft. */
function cover(seed: number, C: ChunkLook, petals: readonly RGB[], stony: boolean): THREE.BufferGeometry {
  return model(10, 10, 2, (f) => {
    pebbles(f, stony ? 3 : 1, stony ? 1.9 : 1.1, seed, darken(C.stone, 0.35), C.stone);
    for (let i = 0; i < (stony ? 1 : 2); i++) { const a = hash(seed + 20 + i) * TAU, d = 1 + i * 2.4; tuft(f, Math.cos(a) * d, 0, Math.sin(a) * d, 3.2 + hash(seed + 30 + i) * 1.8, i % 2 ? C.side : C.hem, seed + i, 6); }
    petals.forEach((c, i) => {
      // A flower of eight faces: petals round a raised middle, on a tuft's height.
      const a = hash(seed + 40 + i) * TAU, x = Math.cos(a) * 3, z = Math.sin(a) * 3, y = 3.4 + i * 0.7, r = 1.9, p = (k: number): V3 => [x + Math.cos((k / 8) * TAU) * r * (k % 2 ? 0.55 : 1), y + (k % 2 ? 0 : 0.35), z + Math.sin((k / 8) * TAU) * r * (k % 2 ? 0.55 : 1)];
      f.sheet([x - 0.25, 0, z], [x - 0.25, y, z], [x + 0.25, y, z], [x + 0.25, 0, z], C.hem);
      for (let k = 0; k < 8; k++) f.flat([x, y + 0.7, z], p(k + 1), p(k), rgb(0xffe14a), c, c);
    });
  }, { occlusion: 0.3 });
}

/** Turf in its three tones, in soft patches: deeper in the hollows and on the banks, lighter on the heights. */
const turf = (C: ChunkLook, bare: RGB, other: RGB = C.topHi, deep = 0.06): FineLand['paint'] => (high, steep, a, b) => {
  const k = Math.max(0, Math.min(1, 0.5 + (a - 0.5) * 1.5 + (b - 0.5) * 0.5 + (high - 0.35) * 0.35));
  const grass = k < 0.5 ? mix(C.topLo, C.top, smooth(k * 2)) : mix(C.top, other, smooth(k * 2 - 1) * 0.85);
  return mix(darken(mix(C.side, grass, smooth(high * 11)), deep), bare, smooth((steep - 0.2) * 4) * 0.7);
};

interface Look { plants: (() => THREE.BufferGeometry)[]; covers: (() => THREE.BufferGeometry)[]; density: number; more: number; young: number; paint: FineLand['paint'] }
const LOOKS: Record<GauntletWorldId, Look> = {
  meadow: {
    plants: [() => farModel((f) => broadleaf(f, needles(TURF), 1, { lumps: 5 })), () => farModel((f) => broadleaf(f, needles(TURF), 2, { lumps: 4, wide: 1.25 })), () => farModel((f) => conifer(f, needles(TURF), 3, { tiers: 5, sides: 9, wide: 26 }))],
    covers: [() => cover(3, MEADOW_CHUNK, [rgb(0xff8fc0), rgb(0xffffff)], false), () => cover(8, MEADOW_CHUNK, [rgb(0xffd23a)], true)],
    density: 0.56, more: 0.8, young: 0.4, paint: turf(MEADOW_CHUNK, MEADOW_CHUNK.hem),
  },
  grove: {
    plants: [() => farModel((f) => conifer(f, needles(WOODS), 1, { tiers: 6, sides: 9, wide: 27 })), () => farModel((f) => conifer(f, needles(WOODS), 6, { tiers: 5, sides: 9, wide: 24 })), () => farModel((f) => broadleaf(f, needles(WOODS), 4, { lumps: 5 }))],
    covers: [() => cover(5, GROVE_CHUNK, [rgb(0xffffff)], false), () => cover(9, GROVE_CHUNK, [], true)],
    density: 0.68, more: 0.9, young: 0.5, paint: turf(GROVE_CHUNK, GROVE_CHUNK.earth[2]),
  },
  jungle: {
    plants: [1, 4].map((n) => () => farModel((f) => fullPalm(f, { lo: JUNGLE_WOODS.leafLo, hi: JUNGLE_WOODS.leafHi, old: mix(JUNGLE_WOODS.leaf, rgb(0xc8a03a), 0.35), bark: JUNGLE_WOODS.bark, barkLo: JUNGLE_WOODS.barkLo, nut: JUNGLE_WOODS.barkLo }, n, 6))).concat(() => farModel((f) => broadleaf(f, needles(JUNGLE_WOODS), 3, { lumps: 5, flat: 0.55, wide: 1.35 }))),
    covers: [() => cover(4, JUNGLE_CHUNK, [rgb(0xff9a3a)], false), () => cover(7, JUNGLE_CHUNK, [], true)],
    density: 0.6, more: 0.7, young: 0.4, paint: turf(JUNGLE_CHUNK, JUNGLE_CHUNK.earth[2], rgb(0x93da44), 0.14),
  },
  dream: {
    plants: [() => sweet(SWEET_LILAC, 1), () => sweet(SWEET_SKY, 2), () => sweet(SWEET_MINT, 3), () => farModel((f) => broadleaf(f, needles(DREAM_LILAC), 4, { lumps: 5 })), () => farModel((f) => broadleaf(f, needles(DREAM_SKY), 5, { lumps: 4, wide: 1.2 }))],
    covers: [() => cover(6, DREAM_CHUNK, [rgb(0xff9ad0), rgb(0xb09cff)], false), () => cover(2, DREAM_CHUNK, [rgb(0xffffff)], true)],
    density: 0.56, more: 0.7, young: 0.4, paint: turf(DREAM_CHUNK, rgb(0xb7a2f5), rgb(0xb4b8f6), 0.24),
  },
};

/** The land of one of Retro's worlds in mid poly. */
export function midRetroLand(id: GauntletWorldId, base: LandLook): LandLook {
  const L = LOOKS[id];
  return {
    ...base, density: L.density, plants: L.plants.map((make) => make()),
    fine: { cut: [4, 2, 1], far: base.plants, more: L.more, young: L.young, paint: L.paint, cover: { models: L.covers.map((make) => make()), share: 0.22, size: [10, 20] } },
  };
}

// ───────────────────────── The great shapes between the land and the skyline ─────────────────────────

/** Draws `make` about the origin and sets it down at `o`. */
function at(f: Form, o: V3, make: (g: Form) => void): void {
  const g = new Form();
  make(g);
  f.append(g, new THREE.Matrix4().makeTranslation(o[0], o[1], o[2]));
}
/** Bushes round a foot of radius `r`. */
function bushes(f: Form, r: number, n: number, size: number, w: WoodsLook, seed: number): void {
  for (let i = 0; i < n; i++) {
    const a = ((i + hash(seed + i) * 0.7) / n) * TAU, s = size * (0.55 + hash(seed + i * 3) * 0.45);
    geo(f, [Math.cos(a) * (r - s * 0.3), s * 0.35, Math.sin(a) * (r - s * 0.3)], s, s * 0.85, s, 1, (v) => mix(w.leafLo, v > 0.3 ? w.leafHi : w.leaf, v * 0.5 + 0.5), { yaw: seed + i, rough: 0.14 });
  }
}

/** A tall round hill striped from its foot to its top, with a shoulder, trees on its crown and bushes round it. */
function midHill(f: Form, o: V3, r: number, h: number, lo: RGB, hi: RGB, seed: number): void {
  const drum = Math.max(0, h - r), dome = Math.min(r, h), rows = 9, sides = 28;
  const out: Turn[] = [{ r: r * 1.05, y: 0, c: darken(lo, 0.3) }, { r: r * 1.01, y: Math.min(h * 0.12, r * 0.25), c: lo }, { r, y: drum * 0.6 + 1, c: mix(lo, hi, 0.25) }, { r, y: drum + 2, c: mix(lo, hi, 0.4) }];
  for (let i = 1; i <= rows; i++) { const a = (i / rows) * Math.PI * 0.5; out.push({ r: Math.cos(a) * r, y: drum + 2 + Math.sin(a) * dome, c: mix(lo, hi, 0.4 + 0.6 * (i / rows)) }); }
  at(f, o, (g) => {
    lathe(g, out, sides, { turn: seed, shape: (a) => 1 + 0.025 * Math.sin(a * 3 + seed), stripe: (c, side) => (side % 4 < 2 ? c : lighten(c, 0.2)) });
    bushes(g, r, 11, r * 0.16, TURF, seed);
    for (let i = 0; i < 3; i++) {
      const s = r * (0.2 - i * 0.035), a = seed + i * 2.2, d = i ? r * 0.26 : 0, y = drum + Math.sqrt(Math.max(0, 1 - (d / r) ** 2)) * dome;
      tube(g, [[Math.cos(a) * d, y - 4, Math.sin(a) * d], [Math.cos(a) * d, y + s * 1.3, Math.sin(a) * d]], s * 0.16, 6, TURF.bark, { faceted: true });
      geo(g, [Math.cos(a) * d, y + s * 2, Math.sin(a) * d], s, s * 0.9, s, 1, (v) => mix(TURF.leafLo, v > 0.25 ? TURF.leafHi : TURF.leaf, v * 0.5 + 0.5), { yaw: a, rough: 0.12 });
    }
  });
}

/** A table mountain: beds of coloured rock in ledges, turf on its top hanging over the rim, trees on it, and a fall that comes down its face to a pool. */
function midMesa(f: Form, o: V3, r: number, h: number, look: ChunkLook, seed: number): void {
  const E = look.earth, beds = 7;
  at(f, o, (g) => {
    const skin = cliff(g, {
      o: [0, 0, 0], r: r * 1.14, h: h * 0.94, sides: 17, beds, seed, top: 0.8, ledge: 0.07, cleft: 0.16,
      wall: (b, i, deep) => mix(E[(b + 1) % E.length], E[0], (deep ? 0.34 : 0.06) + 0.1 * hash(seed + i)),
      lie: (b, i) => (b === beds - 1 ? look.top : hash(seed + b * 3 + i) > 0.55 ? look.side : mix(E[3], E[2], 0.4)),
    });
    const rim = (k: number): number => 0.94 + 0.1 * hash(seed + k * 1.9), R = r * 0.97, T = h * 0.93;
    lathe(g, [{ r: R * 0.86, y: T - r * 0.16, c: look.hem }, { r: R * 1.0, y: T - r * 0.1, c: look.hem, hard: true }, { r: R * 1.02, y: T, c: look.side }, { r: R * 0.9, y: T + r * 0.07, c: look.top, hard: true }, { r: R * 0.45, y: T + r * 0.11, c: look.top }, { r: 0, y: T + r * 0.12, c: look.topHi }], 22, {
      turn: seed, shape: (a) => rim(Math.round((a / TAU) * 22) % 22), rise: (a, j) => (j < 2 ? -r * 0.16 * hash(seed + Math.round((a / TAU) * 22) * 3.3) : 0), face: (c, side, row, half) => vary(c, 0.05, seed + side * 7 + row * 13 + half),
    });
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39996 + seed, d = R * 0.72 * Math.sqrt((i + 0.5) / 9), s = r * (0.13 + hash(seed + i) * 0.08), x = Math.cos(a) * d, z = Math.sin(a) * d, y = T + r * 0.08;
      tube(g, [[x, y - 3, z], [x + s * 0.2, y + s * 1.2, z]], s * 0.14, 5, JUNGLE_WOODS.bark, { faceted: true });
      geo(g, [x + s * 0.2, y + s * 1.6, z], s, s * 0.62, s, 1, (v) => mix(JUNGLE_WOODS.leafLo, v > 0.25 ? JUNGLE_WOODS.leafHi : JUNGLE_WOODS.leaf, v * 0.5 + 0.5), { yaw: a, rough: 0.14 });
    }
    const turn = hash(seed + 5), water = rgb(0xdff6ff), deep = rgb(0x7fcdf0);
    skin.ribbon(g, wander(turn, 0.985, 0.0, 13, 0.008, seed), (k) => 0.011 + 0.008 * k, (k) => mix(water, deep, hash(Math.round(k * 13) + seed) * 0.5), 1.035);
    bushes(g, r * 1.14, 9, r * 0.13, JUNGLE_WOODS, seed);
  });
}

/** Round windows up a castle's towers, lit from inside: `R` the tower's radius, `T` its height. */
function towerWindows(f: Form, b: V3, R: number, T: number, seed: number): void {
  const glow = rgb(0xfff0a8), frame = rgb(0xd9b6e8);
  for (let i = 0; i < 6; i++) {
    const a = seed * 1.7 + i * 2.1, y = b[1] + T * (0.28 + 0.07 * i), w = R * 0.2, c = Math.cos(a), s = Math.sin(a), pane = (k: number, out: number, color: RGB): void => {
      const p = (u: number, v: number): V3 => [b[0] + c * R * out - s * u * w * k, y + v * w * k, b[2] + s * R * out + c * u * w * k];
      f.sheet(p(-1, -1.5), p(-1, 1.3), p(1, 1.3), p(1, -1.5), color);
      f.flat(p(-1, 1.3), p(0, 2.3), p(1, 1.3), color);
      f.flat(p(1, 1.3), p(0, 2.3), p(-1, 1.3), color);
    };
    pane(1.35, 1.0, frame); pane(1, 1.03, glow);
  }
}

/** The far sets made with them, each where its world puts its own: the grove keeps its watch-towers. */
export const MID_FAR: Partial<Record<GauntletWorldId, WorldSet['far']>> = {
  meadow: (s) => {
    const r = 80 + s.h(3) * 70, out = 340 + s.h(4) * 160, fwd = (s.h(5) - 0.5) * 120, o = s.at(out, fwd, 0);
    if (!s.clearPlan(o, r)) return;
    midHill(s.f, o, r, 150 + s.h(6) * 130, HILL[0], HILL[1], s.seed(9));
    const q = s.at(out - r * 0.9, fwd + r * 0.9, 0);
    if (s.h(7) < 0.5 && s.clearPlan(q, r * 0.6)) midHill(s.f, q, r * 0.6, 90 + s.h(8) * 60, HILL[0], HILL[1], s.seed(10));
  },
  jungle: (s) => {
    const r = 80 + s.h(3) * 60, o = s.at(360 + s.h(4) * 150, (s.h(5) - 0.5) * 120, 0);
    if (s.clearPlan(o, r * 1.25)) midMesa(s.f, o, r, 220 + s.h(6) * 120, JUNGLE_CHUNK, s.seed(4));
  },
  dream: (s) => {
    if (s.h(3) > 0.5) return;
    const size = 80 + s.h(4) * 20, o = s.at(350 + s.h(5) * 130, (s.h(6) - 0.5) * 120, 50);
    if (!s.clearPlan(o, size * 1.6)) return;
    castle(s.f, o, size, CREAM, ROOFS, s.seed(4), 16);
    for (const [x, z, r, h] of [[0, 0, 0.34, 2.6], [-0.62, 0.1, 0.24, 1.7], [0.62, -0.1, 0.24, 1.9]]) towerWindows(s.f, [o[0] + x * size, o[1] + size * 0.6, o[2] + z * size], r * size, h * size, s.seed(4) + x);
  },
};
