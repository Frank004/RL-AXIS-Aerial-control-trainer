import * as THREE from 'three';
import { RING_GEOM, type RingsLevel, type RingsMapId } from '../../core/rings/index.ts';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, formMaterial, geo, lathe, lighten, tube } from './gauntlet-forms.ts';
import { hash, type ChunkLook } from './gauntlet-meadow.ts';
import type { WoodsLook } from './gauntlet-grove.ts';
import { farModel, farPalm, farPine, farRound, landSlices, wayOf, type Beside, type LandLook, type Block } from './gauntlet-land.ts';
import { drain, type Slices } from './rings-steps.ts';
import { fineMaterial } from './fine-base.ts';
import { midBeachLand } from './mid-beach.ts';
import { midCavesLand } from './mid-caves.ts';
import { midFireLand } from './mid-fire.ts';
import { midForestLand } from './mid-forest.ts';
import { midIceLand } from './mid-ice.ts';
import { midJungleLand } from './mid-jungle.ts';
import { sceneryDetail } from './scenery-detail.ts';

/**
 * The country round a generated level: some way out from its rings the ground rises out of the
 * simulator's floor and rolls away into the fog, in the map's own stuff (sand, snow, forest floor,
 * basalt, cavern rock, jungle) with the map's own things growing on it. The level's landmarks keep
 * their places on the floor, each in a hollow of its own, so the level reads as a clearing in a
 * country and not as models set out on a table.
 */

type GeneratedMap = Exclude<RingsMapId, 'gauntlet'>;

/** Name of the meshes of what grows on the land: dropped with the ground clutter when a machine struggles. */
export const COUNTRY_GROWTH = 'ground-clutter';

/** Name of the mesh of the land itself. */
export const COUNTRY_LAND = 'country-land';

/** How far scenery's own footprint is kept free of land, on top of its size (u). */
const HOLLOW = { prop: 22, pad: 46, spire: 26 };
/** The way kept open for a level that passes: its half width, how often along it, and how far over the land it has to be to need none, for what grows there (u). */
const PASS = { r: 70, step: 40, over: 40 };

const ground = (top: number, hi: number, lo: number, side: number, hem: number): ChunkLook => ({
  top: rgb(top), topHi: rgb(hi), topLo: rgb(lo), side: rgb(side), hem: rgb(hem),
  earth: [rgb(hem)], stone: rgb(lo), pebble: rgb(hi),
});
const woods = (bark: number, barkLo: number, leaf: number, leafHi: number, leafLo: number): WoodsLook => ({
  bark: rgb(bark), barkLo: rgb(barkLo), barkHi: rgb(bark), leaf: rgb(leaf), leafHi: rgb(leafHi), leafLo: rgb(leafLo),
  door: rgb(bark), frame: rgb(bark), glow: rgb(leafHi), stone: rgb(barkLo), moss: rgb(leaf),
});

/** A stand of crystals: a tall one and smaller ones leaning away from it. */
function farShards(lo: RGB, hi: RGB, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    const s = 100;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + seed, h = i ? s * (0.4 + hash(seed + i) * 0.3) : s, r = h * 0.11;
      const lean = i ? 0.34 : 0.04, d = i ? s * 0.12 : 0;
      const foot: V3 = [Math.cos(a) * d, -2, Math.sin(a) * d], tip: V3 = [foot[0] + Math.cos(a) * h * lean, h, foot[2] + Math.sin(a) * h * lean];
      const mid: V3 = [foot[0] + (tip[0] - foot[0]) * 0.78, h * 0.78, foot[2] + (tip[2] - foot[2]) * 0.78];
      tube(f, [foot, mid, tip], (t) => (t < 0.7 ? r : r * 0.04), 5, (t) => mix(lo, hi, t), { faceted: true });
    }
  });
}

/** A tree with nothing on it: a trunk that forks twice. */
function farBare(bark: RGB, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    const s = 100, a = hash(seed) * Math.PI * 2;
    const fork: V3 = [Math.cos(a) * s * 0.06, s * 0.52, Math.sin(a) * s * 0.06];
    tube(f, [[0, -2, 0], fork], (t) => s * (0.06 - 0.02 * t), 4, (t) => mix(darken(bark, 0.25), bark, t), { faceted: true });
    for (let i = 0; i < 3; i++) {
      const b = a + (i / 3) * Math.PI * 2 + 0.6, l = s * (0.34 + hash(seed + i) * 0.14);
      const elbow: V3 = [fork[0] + Math.cos(b) * l * 0.5, fork[1] + l * 0.5, fork[2] + Math.sin(b) * l * 0.5];
      const tip: V3 = [fork[0] + Math.cos(b) * l * 0.7, i ? fork[1] + l * 1.1 : s, fork[2] + Math.sin(b) * l * 0.7];
      tube(f, [fork, elbow, tip], (t) => s * (0.036 - 0.03 * t), 3, lighten(bark, 0.06), { faceted: true });
    }
  });
}

/** A rock that stands up out of the ground, its top in another colour: snow, moss or a glow. */
function farRock(lo: RGB, hi: RGB, cap: RGB, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    // Low beside what grows: a boulder, not a landmark.
    const s = 34, r = s * (0.62 + hash(seed) * 0.2);
    geo(f, [0, s * 0.36, 0], r, s * 0.6, r * 0.8, 0, (h) => (h > 0.5 ? cap : mix(lo, hi, h * 0.5 + 0.5)), { yaw: seed });
  });
}

/** A cone of rock: a stalagmite, or a spike of cooled lava, darker at the foot. */
function farSpike(lo: RGB, hi: RGB, tip: RGB, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    const s = 100, r = s * (0.13 + hash(seed) * 0.05);
    lathe(f, [
      { r: r * 1.25, y: -2, c: lo },
      { r, y: s * 0.12, c: lo, hard: true },
      { r: r * 0.5, y: s * 0.6, c: hi, hard: true },
      { r: r * 0.2, y: s * 0.86, c: tip, hard: true },
      { r: 0, y: s, c: tip },
    ], 5, { turn: seed });
  });
}

/** A great mushroom: a pale stem and a cap with a dark underside. */
function farCap(stem: RGB, cap: RGB, seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    const s = 100, r = s * (0.3 + hash(seed) * 0.08), a = hash(seed + 1) * Math.PI * 2, bow = s * 0.07;
    const belly: V3 = [Math.cos(a) * bow, s * 0.36, Math.sin(a) * bow];
    tube(f, [[0, -2, 0], belly, [0, s * 0.74, 0]], (t) => s * (0.075 - 0.03 * t), 4, (t) => mix(darken(stem, 0.2), stem, t), { faceted: true });
    lathe(f, [
      { r: r * 0.3, y: s * 0.7, c: darken(cap, 0.5) },
      { r, y: s * 0.7, c: darken(cap, 0.4), hard: true },
      { r: r * 0.94, y: s * 0.8, c: cap, hard: true },
      { r: r * 0.5, y: s * 0.95, c: lighten(cap, 0.12), hard: true },
      { r: 0, y: s, c: lighten(cap, 0.2) },
    ], 7, { turn: seed });
  });
}

/** What grows, with one thing in it that is seldom met: a boulder among the trees. */
const few = (often: THREE.BufferGeometry[], seldom: THREE.BufferGeometry): THREE.BufferGeometry[] => [...often, ...often, seldom];

/** A map's land: what it is made of, how it lies, and what grows on it. Its lie is sized to the map's fog. */
function countryOf(map: GeneratedMap): LandLook {
  const lie = { near: 165, wander: 70, width: 300, rise: 100, bank: 10, closed: true };
  switch (map) {
    case 'beach': {
      const w = woods(0x9a6b42, 0x6e4a2c, 0x35a85a, 0x6fdc78, 0x1f8a4c);
      return {
        ...lie, near: 180, width: 340, rise: 70, chunk: ground(0xf0d79a, 0xfff0c4, 0xdcc084, 0xc9a56a, 0xa8854f),
        plants: few([farPalm(w, 1), farPalm(w, 2), farPalm(w, 3)], farRock(rgb(0x6f6a60), rgb(0xb9ae98), rgb(0x6aa84f), 4)), density: 0.5, size: [44, 96],
      };
    }
    case 'ice': {
      const w = woods(0x5a4a40, 0x3a302c, 0x2f6f78, 0xf3f9ff, 0x1c4a5c);
      return {
        ...lie, rise: 120, chunk: ground(0xe4f1fc, 0xffffff, 0xc4def2, 0x8fd0f5, 0x3d93dd),
        plants: few([farPine(w, 1), farPine(w, 2), farPine(w, 5), farShards(rgb(0x1489c9), rgb(0x8fe6ff), 3)], farRock(rgb(0x1f5fa8), rgb(0x3d93dd), rgb(0xf3f9ff), 4)), density: 0.5, size: [40, 100],
      };
    }
    case 'forest': {
      const w = woods(0x6b452a, 0x3e2816, 0x2a7e44, 0x58c066, 0x14562d);
      const b = woods(0x6b452a, 0x3e2816, 0x4aa040, 0x8fd44a, 0x2d8a3a);
      return {
        ...lie, rise: 120, chunk: ground(0x2f7a3a, 0x4f9e48, 0x1f5a30, 0x1a4a2a, 0x143520),
        plants: few([farPine(w, 1), farPine(w, 2), farPine(w, 3), farPine(w, 6), farRound(b, 4)], farRock(rgb(0x3a4540), rgb(0x6d766f), rgb(0x3d8a44), 5)), density: 0.8, size: [46, 118],
      };
    }
    case 'fire':
      return {
        ...lie, rise: 130, chunk: ground(0x4a2b2c, 0x6a4640, 0x2e1c1e, 0x5e2218, 0x7a2a1c),
        plants: few([farBare(rgb(0x2a1c1c), 1), farBare(rgb(0x3a2422), 2), farSpike(rgb(0x1f1416), rgb(0x4a2b2c), rgb(0xff5a14), 3), farSpike(rgb(0x1f1416), rgb(0x5a3432), rgb(0x6a4640), 5)], farRock(rgb(0x1f1416), rgb(0x4a2b2c), rgb(0xffb02e), 4)),
        density: 0.48, size: [36, 104],
      };
    case 'caves':
      return {
        ...lie, rise: 130, chunk: ground(0x3a3050, 0x55486c, 0x28213c, 0x4f4361, 0x221b33),
        plants: [
          farShards(rgb(0x6a3fd0), rgb(0xd09aff), 1), farShards(rgb(0x1a9fc0), rgb(0x8af4ff), 2), farCap(rgb(0xc4b8cf), rgb(0xe83b6e), 3), farCap(rgb(0xc4b8cf), rgb(0x8a5cff), 4),
          farSpike(rgb(0x28213c), rgb(0x4f4361), rgb(0x8e6f5c), 5), farSpike(rgb(0x28213c), rgb(0x5a4d70), rgb(0x4f4361), 6),
        ],
        density: 0.55, size: [34, 96],
      };
    case 'jungle': {
      const w = woods(0x5c3e26, 0x3a2516, 0x4e8c2c, 0x98cc38, 0x285c24);
      return {
        ...lie, rise: 110, chunk: ground(0x3f8a2c, 0x6fb234, 0x2a6424, 0x23471a, 0x1c3a16),
        plants: [farPalm(w, 1), farPalm(w, 2), farPalm(w, 6), farRound(w, 3), farRound(woods(0x5c3e26, 0x3a2516, 0x3b7a2a, 0xc4d448, 0x23471a), 4)], density: 0.82, size: [52, 124],
      };
    }
  }
}

/** The maps whose land is made in mid poly too, each from its first look. */
const MID: Partial<Record<GeneratedMap, (base: LandLook) => Generator<void, LandLook>>> = {
  beach: midBeachLand, ice: midIceLand, forest: midForestLand, fire: midFireLand, caves: midCavesLand, jungle: midJungleLand,
};

/** Whether a map's land is made in mid poly too. */
export const hasMidLand = (map: GeneratedMap): boolean => !!MID[map];

const looks = new Map<string, LandLook>();
const making = new Map<string, Slices>();
const lookKey = (map: GeneratedMap): string => `${map}:${sceneryDetail() === 'mid' && MID[map] ? 'mid' : 'low'}`;
function* makeLook(map: GeneratedMap, key: string, mid: typeof MID[GeneratedMap]): Slices {
  const base = countryOf(map);
  yield;
  looks.set(key, mid ? yield* mid(base) : base);
}
/** The making of what a map's land is made of and grows, a model at a time; `countrySlices` finishes whatever of it is left. */
export function* countryLookSlices(map: RingsMapId): Slices {
  if (map === 'gauntlet') return;
  const key = lookKey(map);
  if (looks.has(key)) return;
  let work = making.get(key);
  if (!work) making.set(key, work = makeLook(map, key, sceneryDetail() === 'mid' ? MID[map] : undefined));
  while (!work.next().done) yield;
}
/** The land's material in mid poly is the map's own, so what glows in it does; one for a map. */
const materials = new Map<GeneratedMap, THREE.Material>();

let bare = false;
/** Tests: the land by itself, with nothing on it and nothing running down it. */
export function landOnly(v: boolean): void { bare = v; }

/** Adds the country round `level` to `target`: one mesh of ground and one draw for each kind of thing that grows on it. */
export function buildCountry(level: RingsLevel, target: THREE.Group, beside: Beside | null): void {
  drain(countrySlices(level, target, beside));
}

/** `buildCountry` as work that can be left off and taken up again. */
export function* countrySlices(level: RingsLevel, target: THREE.Group, beside: Beside | null): Slices {
  if (level.mapId === 'gauntlet' || level.rings.length < 2) return;
  yield* countryLookSlices(level.mapId);
  let look = looks.get(lookKey(level.mapId))!;
  if (bare) look = { ...look, plants: [], ...(look.fine ? { fine: { ...look.fine, far: undefined, young: undefined, cover: undefined, stream: undefined } } : {}) };
  const way = wayOf(level, beside);

  // Everything that stands on the floor keeps a hollow in the land: this level's, and what the joined levels have near it.
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of level.rings) { x0 = Math.min(x0, r.center[0]); x1 = Math.max(x1, r.center[0]); z0 = Math.min(z0, r.center[2]); z1 = Math.max(z1, r.center[2]); }
  const reach = look.near + look.wander + look.width + 200;
  const within = (x: number, z: number): boolean => x > x0 - reach && x < x1 + reach && z > z0 - reach && z < z1 + reach;
  const blocks: Block[] = [];
  for (const l of [level, way.before, way.after]) {
    if (!l) continue;
    for (const p of l.platforms) if (within(p.center[0], p.center[2])) blocks.push({ x: p.center[0], z: p.center[2], r: Math.hypot(p.halfWidth, p.halfLength) + HOLLOW.pad });
    for (const p of l.props) if (!p.hanging && within(p.pos[0], p.pos[2])) blocks.push({ x: p.pos[0], z: p.pos[2], r: p.radius + HOLLOW.prop });
    for (const o of l.obstacles) if (!o.hanging && within(o.base[0], o.base[2])) blocks.push({ x: o.base[0], z: o.base[2], r: o.baseRadius + HOLLOW.spire });
  }

  // A map's levels pass over and beside one another. Where one that may be flown with this land in the scene comes
  // low enough to meet it, the land opens for it.
  const top = RING_GEOM.waterY + look.bank + look.rise * 1.7 + PASS.over;
  for (const l of beside?.others ?? []) {
    let from: readonly number[] = l.startPlatform.center;
    for (const to of [...l.rings.map((r) => r.center), l.endPlatform.center]) {
      const n = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / PASS.step));
      for (let i = 0; i <= n; i++) {
        const k = i / n, x = from[0] + (to[0] - from[0]) * k, z = from[2] + (to[2] - from[2]) * k;
        if (from[1] + (to[1] - from[1]) * k < top && within(x, z)) blocks.push({ x, z, r: PASS.r, pass: true });
      }
      from = to;
    }
  }

  const form = new Form();
  const placed = new Map<THREE.BufferGeometry, THREE.Matrix4[]>();
  const put = (model: THREE.BufferGeometry, m: THREE.Matrix4): void => {
    let list = placed.get(model);
    if (!list) { list = []; placed.set(model, list); }
    list.push(m);
  };
  // Joined levels share one lie of the land, or theirs would not meet; a level on its own has its own.
  yield;
  yield* landSlices(form, way.line, look, beside ? 0 : level.number, RING_GEOM.waterY, put, (j) => way.stretchOf(j) >= 0, blocks);
  if (!form.triangles) return;
  yield;
  let material: THREE.Material = formMaterial();
  if (look.fine) {
    material = materials.get(level.mapId) ?? fineMaterial(level.mapId);
    materials.set(level.mapId, material);
  }
  const land = new THREE.Mesh(form.build(), material);
  land.name = COUNTRY_LAND;
  target.add(land);
  yield;
  for (const [model, at] of placed) {
    const inst = new THREE.InstancedMesh(model, material, at.length);
    at.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.name = COUNTRY_GROWTH;
    target.add(inst);
  }
}
