import * as THREE from 'three';
import type { RingsMapId } from '../../core/rings/index.ts';
import { mix, rgb, type RGB, type V3, type WorldKit } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, tube } from './gauntlet-forms.ts';
import { blades, chunkPlan, hash, vary } from './gauntlet-meadow.ts';
import type { Slices } from './rings-steps.ts';
import { TAU, fineMaterial, model, timber as roundTimber, type KitSpec } from './fine-base.ts';
import { cavesKit } from './fine-caves.ts';
import { iceKit } from './fine-ice.ts';
import { beachKit } from './fine-beach.ts';
import { fireKit } from './fine-fire.ts';
import { jungleKit } from './fine-jungle.ts';
import { midBeachKit } from './mid-beach.ts';
import { midCavesKit } from './mid-caves.ts';
import { midFireKit } from './mid-fire.ts';
import { midForestKit } from './mid-forest.ts';
import { midIceKit } from './mid-ice.ts';
import { midJungleKit } from './mid-jungle.ts';
import { sceneryDetail } from './scenery-detail.ts';
import type { Isles } from './rings-isles.ts';

/**
 * The generated maps' models made again with the Gauntlet's tools (gauntlet-forms.ts): still few
 * faces and flat ones, but every shape closed (a tree seen from under it has an underside, a rock
 * has no open back), each thing in the proportions of what it is, and the shade of its own hollows
 * painted into its colours once, when it is made.
 *
 * They are drawn the way the old ones were: one model a draw, every model of a map with one
 * material. So a map costs the same draws as before, and a phone is asked for no new kind of work.
 *
 * They are what the game draws. The first models stay in rings-props.ts: the Jungle still takes pieces from them, and
 * `?kit=old` in the address draws them again, to set the two side by side or to measure one against the other.
 */

let on = typeof location === 'undefined' || new URLSearchParams(location.search).get('kit') !== 'old';
/** Turns the new models on or off (tests; the address does it for a person). Maps built before keep what they had. */
export function setFineKit(v: boolean): void { on = v; }

// ───────────────────────── Forest ─────────────────────────

const WOOD = { bark: rgb(0x7a5030), barkLo: rgb(0x4a2f1c), dead: rgb(0x7d6350), cut: rgb(0xd9b98a), heart: rgb(0xb98a56) };
const NEEDLE = { lo: rgb(0x14562d), mid: rgb(0x2a8a44), hi: rgb(0x58c066) };
const LEAF = { lo: rgb(0x2d7a3a), mid: rgb(0x58ac42), hi: rgb(0xa4dc50) };
const STONE = { hi: rgb(0x828a84), lo: rgb(0x454d48), moss: rgb(0x4f9a48) };
const TURF = { top: rgb(0x3f9a44), topHi: rgb(0x66bc50), side: rgb(0x27803a), earth: rgb(0x6a5138), earthLo: rgb(0x3c2c20) };
const CAPS: RGB[] = [rgb(0xe8503a), rgb(0xf2c04a)];

/** A low island of earth under turf, its outline uneven: what a stand of trees grows on. Its top is near `H`. */
function mound(f: Form, R: number, H: number, seed: number): void {
  const plan = chunkPlan(seed);
  lathe(f, [
    { r: R * 1.02, y: -1.5, c: TURF.earthLo },
    { r: R * 0.985, y: H * 0.5, c: TURF.earth, hard: true, c2: TURF.side },
    { r: R * 0.95, y: H, c: mix(TURF.side, TURF.top, 0.6), hard: true },
    { r: R * 0.55, y: H + R * 0.03, c: TURF.top },
    { r: 0, y: H + R * 0.045, c: TURF.topHi },
  ], 12, { shape: (a) => plan(a), turn: seed, face: (c, side, row, half) => vary(c, 0.07, seed * 3 + side * 7 + row * 13 + half) });
}

/**
 * One tier of a conifer: a cone with a jagged hem, closed underneath. Round a thick trunk it is a skirt instead: `r0` and
 * `r1` are how wide it is where its underside and its top meet the trunk, both a little inside the bark.
 */
function tier(f: Form, o: V3, rb: number, th: number, sides: number, turn: number, tone: number, r0 = 0, r1 = 0): void {
  const lo = mix(NEEDLE.lo, NEEDLE.mid, tone * 0.5), mid = mix(NEEDLE.mid, NEEDLE.hi, tone * 0.5), hi = mix(NEEDLE.hi, LEAF.hi, tone * 0.35);
  const short = (a: number): boolean => Math.round(((a - turn) / TAU) * sides) % 2 === 1;
  lathe(f, [
    { r: r0, y: th * 0.22, c: darken(lo, 0.45) },
    { r: rb, y: 0, c: lo, hard: true },
    { r: r1 + (rb - r1) * 0.52, y: th * 0.5, c: mid },
    { r: r1, y: th, c: hi },
  ], sides, { o, turn, faceted: true, shape: (a, _y, i) => (i === 1 && short(a) ? 0.64 : 1), rise: (a, i) => (i === 1 && short(a) ? th * 0.15 : 0) });
}

/** A fir: a short trunk under tiers that narrow as they climb, each turned from the one below. */
function fir(f: Form, x: number, y: number, z: number, h: number, seed: number, tiers = 4, sides = 8): void {
  tube(f, [[x, y - 1, z], [x, y + h * 0.3, z]], (t) => h * (0.045 - 0.015 * t), 5, (t) => mix(WOOD.barkLo, WOOD.bark, t), { faceted: true });
  const tone = hash(seed * 3.1);
  const step = 0.62 / (tiers - 1);
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1);
    tier(f, [x, y + h * (0.13 + i * step), z], h * 0.28 * (1 - 0.6 * k), h * (0.3 - 0.05 * k), sides, seed + i * 0.45, tone + k * 0.5);
  }
}

/**
 * A tall pine: a slim trunk under tiers of needles from the ground to its tip, narrower than a fir of its height.
 * No bare trunk shows (owner, 2027-01-01): each tier reaches down over the one below.
 */
function tallPine(f: Form, x: number, y: number, z: number, h: number, seed: number): void {
  tube(f, [[x, y - 1, z], [x, y + h * 0.5, z], [x, y + h * 0.9, z]], (t) => h * (0.03 - 0.02 * t), 5, (t) => mix(WOOD.barkLo, WOOD.bark, 0.3 + t * 0.7), { faceted: true });
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1);
    tier(f, [x, y + h * (0.03 + k * 0.72), z], h * 0.19 * (1 - 0.62 * k), h * (0.3 - 0.05 * k), 6, seed + i * 0.5, 0.15 + k * 0.6);
  }
}

/** A tree with a round head: a trunk that leans and forks, and a crown of a few lumps of leaves. */
function roundTree(f: Form, x: number, y: number, z: number, h: number, seed: number, big = false): void {
  const a = hash(seed) * TAU, lean = h * 0.1;
  const fork: V3 = [x + Math.cos(a) * lean, y + h * 0.46, z + Math.sin(a) * lean];
  tube(f, [[x, y - 1, z], [x + Math.cos(a) * lean * 0.3, y + h * 0.25, z + Math.sin(a) * lean * 0.3], fork], (t) => h * (0.065 - 0.025 * t), 6, (t) => mix(WOOD.barkLo, WOOD.bark, t), { faceted: true });
  const r = h * 0.36;
  const lumps: [number, number, number, number, number][] = [[0, 0.32, 0, 1, 1], [0.8, 0.02, 0.25, 0.66, 1], [-0.72, 0.1, 0.42, 0.62, 0], [-0.15, -0.02, -0.82, 0.64, 0], [0.35, 0.5, -0.45, 0.5, 0]];
  lumps.forEach(([lx, ly, lz, s, detail], i) => {
    const c: V3 = [fork[0] + lx * r, fork[1] + r * (0.5 + ly), fork[2] + lz * r];
    if (i && i < 4) tube(f, [fork, [c[0], c[1] - s * r * 0.3, c[2]]], (t) => h * (0.03 - 0.012 * t), 4, WOOD.bark, { faceted: true });
    const tone = 0.3 + hash(seed + i * 5) * 0.7;
    geo(f, c, s * r, s * r * 0.8, s * r, i === 1 && !big ? 0 : detail, (v) => (v > 0.1 ? mix(LEAF.mid, LEAF.hi, Math.min(1, (v - 0.1) * 1.3) * tone) : mix(LEAF.lo, LEAF.mid, Math.max(0, v + 0.9))), { yaw: seed + i * 1.37, rough: 0.14 });
  });
}

/** A dead tree: a bare trunk that forks into a few crooked limbs. */
function deadTree(f: Form, x: number, y: number, z: number, h: number, seed: number): void {
  const a = hash(seed) * TAU, lean = h * 0.14, dx = Math.cos(a), dz = Math.sin(a);
  const at = (t: number): V3 => [x + dx * lean * t * t, y + h * 0.82 * t, z + dz * lean * t * t];
  tube(f, [[x, y - 1, z], at(0.45), at(0.8), [at(1)[0] + dx * h * 0.05, y + h, at(1)[2] + dz * h * 0.05]], (t) => h * 0.05 * (1 - t) ** 0.8, 5, (t) => mix(darken(WOOD.dead, 0.3), WOOD.dead, t), { faceted: true });
  for (let i = 0; i < 3; i++) {
    const b = a + 1.6 + i * 2.1, l = h * (0.3 - 0.05 * i), p = at(0.42 + i * 0.16);
    const elbow: V3 = [p[0] + Math.cos(b) * l * 0.6, p[1] + l * 0.3, p[2] + Math.sin(b) * l * 0.6];
    tube(f, [p, elbow, [elbow[0] + Math.cos(b + 0.5) * l * 0.3, elbow[1] + l * 0.55, elbow[2] + Math.sin(b + 0.5) * l * 0.3]], (t) => h * 0.024 * (1 - t) ** 0.8, 4, WOOD.dead, { faceted: true });
  }
}

/** A stone: few faces and big ones. `moss` greens its top. */
function stone(f: Form, x: number, y: number, z: number, rx: number, ry: number, rz: number, seed: number, detail = 0, moss = false): void {
  const tone = 0.75 + hash(seed) * 0.25;
  geo(f, [x, y + ry * 0.55, z], rx, ry, rz, detail, (v) => (moss && v > 0.55 ? mix(STONE.moss, LEAF.mid, hash(seed + 2) * 0.4) : mix(STONE.lo, STONE.hi, (0.4 + 0.6 * (v * 0.5 + 0.5)) * tone)), { yaw: seed * 1.7, rough: detail ? 0.24 : 0.3, from: -0.62 });
}

/** The stump of a felled tree: bark, and the pale wood of the cut. */
function stump(f: Form, x: number, y: number, z: number, r: number, h: number, seed: number): void {
  lathe(f, [
    { r: r * 1.35, y: -1, c: WOOD.barkLo },
    { r: r * 1.02, y: h * 0.35, c: WOOD.bark, hard: true },
    { r: r * 0.92, y: h, c: WOOD.bark, hard: true, c2: WOOD.cut },
    { r: r * 0.45, y: h * 1.02, c: WOOD.cut },
    { r: 0, y: h * 1.02, c: WOOD.heart },
  ], 7, { o: [x, y, z], turn: seed, faceted: true, shape: (a, _y, i) => (i === 0 ? 1 + 0.25 * Math.max(0, Math.sin(a * 3 + seed)) : 1) });
}

/** A round timber with both cut ends closed, in the Forest's wood. */
const timber = (f: Form, a: V3, b: V3, r0: number, r1: number, sides: number, bark: (n: V3, t: number) => RGB): void => roundTimber(f, a, b, r0, r1, sides, bark, WOOD.cut, WOOD.heart);

/** A felled trunk lying from `a` to `b`, cut at both ends, with the stub of a branch. */
function log(f: Form, a: V3, b: V3, r: number, seed: number): void {
  timber(f, a, b, r, r * 0.86, 7, (n, t) => vary(n[1] > 0.6 ? mix(WOOD.bark, STONE.moss, 0.45) : mix(WOOD.barkLo, WOOD.bark, 0.5 + n[1] * 0.4), 0.06, Math.round(t * 3) + Math.round(n[0] * 3) * 5 + seed));
  const m: V3 = [a[0] + (b[0] - a[0]) * 0.4, a[1] + (b[1] - a[1]) * 0.4 + r * 0.6, a[2] + (b[2] - a[2]) * 0.4];
  timber(f, m, [m[0] + (hash(seed) - 0.5) * r * 2, m[1] + r * 1.5, m[2] + (hash(seed + 1) - 0.5) * r * 2], r * 0.32, r * 0.22, 4, () => WOOD.bark);
}

/** A mushroom: a pale stem under a cap. */
function shroom(f: Form, x: number, y: number, z: number, h: number, cap: RGB): void {
  const pale = rgb(0xeee4d0);
  lathe(f, [
    { r: h * 0.16, y: -0.2, c: darken(pale, 0.2) },
    { r: h * 0.12, y: h * 0.6, c: pale, hard: true, c2: darken(cap, 0.45) },
    { r: h * 0.48, y: h * 0.52, c: darken(cap, 0.15), hard: true },
    { r: h * 0.3, y: h * 0.86, c: cap },
    { r: 0, y: h, c: lighten(cap, 0.2) },
  ], 5, { o: [x, y, z], faceted: true });
}

/** A fern: a few long leaves that spring from one place and bend over. */
function fern(f: Form, x: number, y: number, z: number, s: number, seed: number): void {
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + seed, dx = Math.cos(a), dz = Math.sin(a), l = s * (0.8 + hash(seed + i) * 0.5), w = l * 0.17;
    const px = -dz, pz = dx;
    const p1: V3 = [x + dx * l * 0.5, y + l * 0.6, z + dz * l * 0.5], p2: V3 = [x + dx * l, y + l * 0.32, z + dz * l];
    f.sheet([x - px * w * 0.4, y, z - pz * w * 0.4], [x + px * w * 0.4, y, z + pz * w * 0.4], [p1[0] + px * w, p1[1], p1[2] + pz * w], [p1[0] - px * w, p1[1], p1[2] - pz * w], LEAF.lo, LEAF.lo, LEAF.mid, LEAF.mid);
    f.sheet([p1[0] - px * w, p1[1], p1[2] - pz * w], [p1[0] + px * w, p1[1], p1[2] + pz * w], p2, p2, LEAF.mid, LEAF.mid, LEAF.hi, LEAF.hi);
  }
}

/** A low bush: a few small lumps of leaves. */
function bush(f: Form, x: number, y: number, z: number, s: number, seed: number): void {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + seed, d = i ? s * 0.7 : 0, r = s * (i ? 0.62 : 1);
    geo(f, [x + Math.cos(a) * d, y + r * 0.45, z + Math.sin(a) * d], r, r * 0.72, r, 0, (v) => mix(LEAF.lo, mix(LEAF.mid, LEAF.hi, hash(seed + i) * 0.5), v * 0.5 + 0.5), { yaw: seed + i, rough: 0.16, from: -0.7 });
  }
}

/** What grows low on a mound: grass, a fern, mushrooms and small stones, on a circle round its middle. */
function dress(f: Form, R: number, T: number, seed: number, n: number): void {
  const plan = chunkPlan(seed);
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + seed * 1.3, d = (0.5 + 0.38 * ((i * 0.618) % 1)) * R * plan(a);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (i % 5 === 1) stone(f, x, T - 0.5, z, 2.2 + (i % 3), 1.8, 2.4, seed + i);
    else if (i % 5 === 3) shroom(f, x, T, z, 3 + (i % 2), CAPS[i % 2]);
    else if (i % 7 === 2) fern(f, x, T, z, 7, seed + i);
    else blades(f, x, T, z, 4 + (i % 3), mix(TURF.side, LEAF.hi, 0.25 + 0.15 * (i % 3)), seed + i, 3);
  }
}

const S = 50;

/** Firs of three heights on a mound, with a boulder and a stump among them. */
function firStand(seed: number): THREE.BufferGeometry {
  return model(S, 70, 2, (f) => {
    const T = 5;
    mound(f, 46, T, seed);
    const a0 = hash(seed) * TAU;
    fir(f, Math.cos(a0) * 5, T, Math.sin(a0) * 5, 64, seed, 4, 10);
    fir(f, Math.cos(a0 + 5.5) * 31, T, Math.sin(a0 + 5.5) * 31, 22, seed + 5, 3);
    fir(f, Math.cos(a0 + 2.2) * 25, T, Math.sin(a0 + 2.2) * 25, 43, seed + 1);
    fir(f, Math.cos(a0 + 4.3) * 28, T, Math.sin(a0 + 4.3) * 28, 31, seed + 2, 3);
    stone(f, Math.cos(a0 + 0.9) * 30, T - 1, Math.sin(a0 + 0.9) * 30, 8, 6.5, 7, seed + 3, 1, true);
    stump(f, Math.cos(a0 + 3.3) * 33, T, Math.sin(a0 + 3.3) * 33, 3.2, 3.6, seed);
    dress(f, 46, T + 0.6, seed, 6);
  });
}

/** A tall slim pine over two firs and a dead tree, with a felled trunk beside them. */
function pineStand(seed: number): THREE.BufferGeometry {
  return model(S, 77, 2, (f) => {
    const T = 5;
    mound(f, 46, T, seed);
    const a0 = hash(seed) * TAU;
    tallPine(f, Math.cos(a0) * 8, T, Math.sin(a0) * 8, 70, seed);
    fir(f, Math.cos(a0 + 2.4) * 24, T, Math.sin(a0 + 2.4) * 24, 40, seed + 1);
    fir(f, Math.cos(a0 + 3.6) * 31, T, Math.sin(a0 + 3.6) * 31, 26, seed + 2, 3);
    deadTree(f, Math.cos(a0 + 5.1) * 27, T, Math.sin(a0 + 5.1) * 27, 38, seed + 3);
    bush(f, Math.cos(a0 + 4.3) * 14, T, Math.sin(a0 + 4.3) * 14, 5, seed + 4);
    stone(f, Math.cos(a0 + 0.2) * 32, T - 1, Math.sin(a0 + 0.2) * 32, 6.5, 5.5, 6, seed + 6, 0, true);
    const b = a0 + 1.1;
    log(f, [Math.cos(b) * 20, T + 2.2, Math.sin(b) * 20], [Math.cos(b + 0.55) * 37, T + 2, Math.sin(b + 0.55) * 37], 2.5, seed);
    dress(f, 46, T + 0.6, seed, 6);
  });
}

/** Round-headed trees on a mound, with bushes under them. */
function leafStand(seed: number): THREE.BufferGeometry {
  return model(S, 50, 2, (f) => {
    const T = 4.5;
    mound(f, 46, T, seed);
    const a0 = hash(seed) * TAU;
    roundTree(f, Math.cos(a0) * 8, T, Math.sin(a0) * 8, 44, seed, true);
    roundTree(f, Math.cos(a0 + 2.6) * 27, T, Math.sin(a0 + 2.6) * 27, 31, seed + 1);
    roundTree(f, Math.cos(a0 + 4.4) * 29, T, Math.sin(a0 + 4.4) * 29, 24, seed + 5);
    bush(f, Math.cos(a0 + 3.5) * 14, T, Math.sin(a0 + 3.5) * 14, 5, seed + 2);
    stone(f, Math.cos(a0 + 5.3) * 31, T - 1, Math.sin(a0 + 5.3) * 31, 6, 4.5, 5, seed + 4, 0, true);
    dress(f, 46, T + 0.6, seed, 6);
  });
}

/** Great stones standing together under moss, with a young fir and a dead tree at their side. */
function outcrop(seed: number): THREE.BufferGeometry {
  return model(S, 57, 2, (f) => {
    const T = 3.5;
    mound(f, 46, T, seed);
    const a0 = hash(seed) * TAU;
    stone(f, -4, T - 3, 2, 19, 30, 15, seed, 1, true);
    stone(f, 15, T - 2, -9, 13, 20, 12, seed + 1, 0, true);
    stone(f, -19, T - 2, -11, 11, 14, 12, seed + 2, 0);
    stone(f, 6, T - 1, 19, 8, 9, 9, seed + 3, 0, true);
    fir(f, Math.cos(a0) * 33, T, Math.sin(a0) * 33, 27, seed + 4, 3);
    deadTree(f, Math.cos(a0 + 2.6) * 32, T, Math.sin(a0 + 2.6) * 32, 32, seed + 5);
    dress(f, 46, T + 0.6, seed, 5);
  });
}

/** Low clutter for the floor by the course: stones, grass, a mushroom and a short felled trunk. As wide as it is told, and as tall as it is. */
function clutter(seed: number): THREE.BufferGeometry {
  const W = 8;
  const g = model(W, 1, 0.5, (f) => {
    stone(f, -3, -0.4, 1, 2.3, 1.5, 1.9, seed);
    stone(f, 2.6, -0.3, -3.2, 1.3, 0.9, 1.5, seed + 1);
    blades(f, 4.5, 0, 3, 1.9, mix(TURF.side, LEAF.hi, 0.3), seed + 2, 3);
    blades(f, -5, 0, -4, 1.6, TURF.side, seed + 3, 3);
    shroom(f, 0.8, 0, 4.8, 1.3, CAPS[0]);
    log(f, [-1.5, 0.45, -6], [3.6, 0.42, -5.2], 0.55, seed);
  });
  return g;
}

/** How many tiers of needles a great fir carries, and where the lowest begins, as a share of its height: at the ground, so that no bare trunk shows (owner, 2027-01-01). */
const GREAT = { tiers: 7, foot: 0.02, wide: 1.45 };

/**
 * The great fir by the course: the trunk on the cone a car is stopped by (one across at its foot, 0.15 at its top),
 * with needles from the ground to its tip. Only the trunk is solid: the needles stand out from it by less than
 * half its width, inside what the camera is already told of (1.45 across, REDWOOD_TOP tall).
 */
function redwood(seed: number): THREE.BufferGeometry {
  const H = S * 14;
  return model(S, H, 4, (f) => {
    // Bark in ribs that run up the trunk, each a little proud of the groove beside it and none outside the cone;
    // roots that spread at the foot, and moss on them. Above the first tier the needles hide it: few faces there.
    const bark = rgb(0x7a4526), moss = mix(STONE.moss, bark, 0.45);
    // It runs on up inside the head, where no car meets it, so that the skirts up there still end in wood.
    const rows = [0, 0.012, 0.06, 1.08];
    const sides = 10;
    const rib = (a: number): boolean => Math.round(((a - seed) / TAU) * sides) % 2 === 0;
    lathe(f, [
      ...rows.map((y, i) => ({ r: S * (1 - 0.85 * y), y: y * H, c: i < 2 ? mix(moss, bark, i * 0.5) : mix(darken(bark, 0.25), bark, Math.min(1, y * 3 + 0.25)) })),
      { r: 0, y: 1.1 * H, c: bark },
    ], sides, {
      turn: seed,
      shape: (a, _y, i) => (i === 0 ? (rib(a) ? 1.16 : 0.98) : i === 1 ? (rib(a) ? 1.04 : 0.95) : rib(a) ? 1 : 0.9),
      face: (c, side, row, half) => vary(side % 2 ? darken(c, 0.22) : lighten(c, 0.04), 0.06, seed + side * 5 + row * 11 + half),
    });
    for (let t = 0; t < GREAT.tiers; t++) {
      const k = t / (GREAT.tiers - 1), th = 0.3 - 0.14 * k;
      const y = GREAT.foot + k * (1.17 - 0.16 - GREAT.foot);
      // Each skirt goes up into the one above it and ends inside the trunk there: no bark shows between them.
      const core = (at: number): number => S * Math.max(0, 1 - 0.85 * at) * 0.88;
      tier(f, [0, y * H, 0], S * GREAT.wide * (1 - 0.78 * k), th * H, 8, seed + t * 0.45, k * 0.9, core(y + th * 0.22), t === GREAT.tiers - 1 ? 0 : core(y + th));
    }
  });
}

const BUILDERS: Partial<Record<RingsMapId, () => KitSpec>> = {
  forest: () => ({
    props: [
      { make: () => firStand(4), spread: 1, aspect: [1.1, 1.7], upTo: 0.32 },
      { make: () => pineStand(19), spread: 0.9, aspect: [1.2, 1.9], upTo: 0.56 },
      { make: () => leafStand(8), spread: 1, aspect: [0.8, 1.15], upTo: 0.8 },
      { make: () => outcrop(13), spread: 1, aspect: [0.9, 1.4], upTo: 1.01 },
    ],
    scatter: () => clutter(6),
    obstacles: [() => redwood(2), () => redwood(31)],
  }),
  caves: cavesKit,
  ice: iceKit,
  beach: beachKit,
  fire: fireKit,
  jungle: jungleKit,
};

/** The maps whose models are made again. */
export const FINE_MAPS = Object.keys(BUILDERS) as RingsMapId[];

/** The maps some of whose models are made in mid poly too, in the places of the ones above. */
const MID: Partial<Record<RingsMapId, () => KitSpec>> = {
  beach: midBeachKit, ice: midIceKit, fire: midFireKit, caves: midCavesKit, jungle: midJungleKit,
  forest: () => midForestKit(BUILDERS.forest!()),
};

/** Kept by map and by how finely the scenery is made: a person may change it between two runs. */
const kits = new Map<string, WorldKit>();
const making = new Map<string, Slices>();
const midOf = (mapId: RingsMapId): (() => KitSpec) | undefined => (sceneryDetail() === 'mid' ? MID[mapId] : undefined);
const keyOf = (mapId: RingsMapId): string => `${mapId}:${midOf(mapId) ? 'mid' : 'low'}`;

/** Makes a map's kit a model at a time: each is a few milliseconds of work, and a level is made while the game runs. */
function* make(mapId: RingsMapId, key: string, spec: KitSpec): Slices {
  const kit: WorldKit = { props: [], scatter: spec.scatter(), obstacles: [], hangerOver: spec.hangerOver, hangerGirth: spec.hangerGirth, ropes: spec.ropes, material: spec.material?.() ?? fineMaterial(mapId) };
  yield;
  for (const p of spec.props) { kit.props.push({ geometry: p.make(), spread: p.spread, aspect: p.aspect, upTo: p.upTo }); yield; }
  if (spec.ceilingProps) {
    kit.ceilingProps = [];
    for (const p of spec.ceilingProps) { kit.ceilingProps.push({ geometry: p.make(), spread: p.spread, aspect: p.aspect, upTo: p.upTo }); yield; }
  }
  for (const m of spec.obstacles) { kit.obstacles.push(m()); yield; }
  if (spec.hangingObstacles) {
    kit.hangingObstacles = [];
    for (const m of spec.hangingObstacles) { kit.hangingObstacles.push(m()); yield; }
  }
  if (spec.heads) {
    kit.heads = [];
    for (const m of spec.heads) { kit.heads.push(m()); yield; }
  }
  if (spec.hanger) kit.hanger = spec.hanger();
  if (spec.isles) {
    const pieces: Isles['pieces'] = [];
    for (const p of spec.isles.pieces) { pieces.push({ ...p, geometry: p.make ? p.make() : kit.props[p.prop ?? 0].geometry }); yield; }
    kit.isles = { ...spec.isles, pieces };
  }
  kits.set(key, kit);
}

/**
 * The making of a map's new models, as work that can be left off and taken up again; nothing where the old ones
 * are to be drawn or the new are already made. `fineKit` finishes whatever of it is left.
 */
export function* fineKitSlices(mapId: RingsMapId): Slices {
  const spec = on ? midOf(mapId) ?? BUILDERS[mapId] : undefined, key = keyOf(mapId);
  if (!spec || kits.has(key)) return;
  let work = making.get(key);
  if (!work) making.set(key, work = make(mapId, key, spec()));
  while (!work.next().done) yield;
}

/**
 * Makes a map's new models ahead of the level that needs them, one in each idle moment of the browser (a short timer
 * where it has none to give). For the screen where a map is chosen: a run's first level is built whole, and the models
 * made by then are not part of that wait. `then` is more of the same kind to go on with. Returns how to call it off; what is made so far is kept.
 */
export function makeKitAhead(mapId: RingsMapId, then?: () => Slices): () => void {
  const work = (function* (): Slices { yield* fineKitSlices(mapId); if (then) yield* then(); })();
  const idle = typeof requestIdleCallback === 'function' && typeof cancelIdleCallback === 'function';
  let id: number | ReturnType<typeof setTimeout> | undefined, off = false;
  const plan = (): void => { id = idle ? requestIdleCallback(step, { timeout: 500 }) : setTimeout(step, 30); };
  const step = (): void => {
    id = undefined;
    if (!off && !work.next().done) plan();
  };
  plan();
  return () => {
    off = true;
    if (id === undefined) return;
    if (idle) cancelIdleCallback(id as number); else clearTimeout(id);
    id = undefined;
  };
}

/** The new models of a map, or null where the old ones are to be drawn. */
export function fineKit(mapId: RingsMapId): WorldKit | null {
  if (!on || !BUILDERS[mapId]) return null;
  for (const _ of fineKitSlices(mapId)) { /* to its end */ }
  return kits.get(keyOf(mapId)) ?? null;
}
