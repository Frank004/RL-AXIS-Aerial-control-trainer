import * as THREE from 'three';
import { RING_GEOM, type RingsLevel, type RingsMapId, type WorldProp } from '../../core/rings/index.ts';
import { REDWOOD_TOP, ROPE_FRINGE, TRUNK_CROWN, TRUNK_HEAD, ropePoint, worldKit, type PropModel, type RopeSpan, type WorldKit } from './rings-props.ts';
import { GREAT_FIR } from './mid-forest.ts';
import { fineKit, fineKitSlices, makeKitAhead } from './fine-kit.ts';
import { GAUNTLET_WORLDS, worldIndexOf } from './gauntlet-worlds.ts';
import { gauntletScenerySteps, type Beside } from './gauntlet-scenery.ts';
import { countryLookSlices, countrySlices } from './rings-country.ts';
import { runWhole, type Slices, type Step } from './rings-steps.ts';
import { sceneryDetail } from './scenery-detail.ts';
import { CANOPY_MIST, addCanopyMist } from './canopy-mist.ts';
import { addIsles, type Low } from './rings-isles.ts';
import { CAVERN_DARK, CAVERN_HAZE, CAVERN_ROOF, cavernRoofSlices } from './rings-cavern.ts';
import { rangesSlices } from './rings-ranges.ts';
import { ROOM_LIGHT, type LightRig } from '../light-rig.ts';

export interface RingsWorldTheme {
  id: RingsMapId;
  sky: number;
  fogNear: number;
  fogFar: number;
  floorColor: number;
  floorEmissive: number;
  floorRoughness: number;
  gridMain: number;
  gridSub: number;
  padStart: number;
  padBreak: number;
  padEnd: number;
  padRimStart: number;
  padRimBreak: number;
  padRimEnd: number;
  padCol: number;
  ringNext: number;
  ringNextGlow: number;
  ringCheckpoint: number;
  ringUpcoming: number;
  ringUpcomingEmissive: number;
  ringPassed: number;
  ringPassedEmissive: number;
  pillar: number;
  beacon: number;
  guideLine: number;
  particleColor: number;
  particleRise: number;
  /** The map's light: see light-rig.ts. */
  light: LightRig;
}

export const RINGS_THEMES: Record<RingsMapId, RingsWorldTheme> = {
  beach: {
    id: 'beach',
    sky: 0x165578,
    fogNear: 115,
    fogFar: 600,
    floorColor: 0x0c667d,
    floorEmissive: 0x03222b,
    floorRoughness: 0.28,
    gridMain: 0x52e5d5,
    gridSub: 0x0d5066,
    padStart: 0x7d6042,
    padBreak: 0x4f6d6a,
    padEnd: 0x8f6b43,
    padRimStart: 0x2ee6c5,
    padRimBreak: 0x7ae8ff,
    padRimEnd: 0xffc857,
    padCol: 0x5c4835,
    ringNext: 0x2ee6c5,
    ringNextGlow: 0xa6fff0,
    ringCheckpoint: 0xffb74d,
    ringUpcoming: 0x3582a1,
    ringUpcomingEmissive: 0x0a2e3d,
    ringPassed: 0x4be39a,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x7c654b,
    beacon: 0xffd166,
    guideLine: 0x8cf7e6,
    particleColor: 0xd9fff8,
    particleRise: 2.2,
    // Late sun over a shallow sea: the water throws its teal back up.
    light: { key: 0xfff2dc, keyPower: 2.2, sky: 0xbfe4f2, ground: 0x0f3a48, fillPower: 1.5, rim: 0x52e5d5, rimPower: 1, exposure: 1.1, saturation: 0.12, contrast: 0.06, tintDark: 0xe2f0ff, tintBright: 0xfff6e4 },
  },
  ice: {
    id: 'ice',
    sky: 0x0b1a2e,
    fogNear: 95,
    fogFar: 520,
    floorColor: 0x0d2744,
    floorEmissive: 0x020c18,
    floorRoughness: 0.35,
    gridMain: 0x2e6f9e,
    gridSub: 0x133457,
    padStart: 0x162b48,
    padBreak: 0x1a3548,
    padEnd: 0x1e2b42,
    padRimStart: 0x4fe3ff,
    padRimBreak: 0x7cf5d4,
    padRimEnd: 0xffb238,
    padCol: 0x152c47,
    ringNext: 0x4fe3ff,
    ringNextGlow: 0x9ef4ff,
    ringCheckpoint: 0xffb238,
    ringUpcoming: 0x4b7ea8,
    ringUpcomingEmissive: 0x091d33,
    ringPassed: 0x3ddc97,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x2a577d,
    beacon: 0xffc857,
    guideLine: 0x6be8ff,
    particleColor: 0xcceeff,
    particleRise: -3.5,
    // A cold night: everything a shade bluer, ice light along the decks.
    light: { key: 0xe8f2ff, keyPower: 2.2, sky: 0xb6d2ff, ground: 0x12223c, fillPower: 1.5, rim: 0x8fd4ff, rimPower: 1, exposure: 1.04, saturation: -0.12, contrast: 0.1, tintDark: 0xd8e8ff, tintBright: 0xeef6ff },
  },
  forest: {
    id: 'forest',
    sky: 0x0d2219,
    fogNear: 85,
    fogFar: 480,
    floorColor: 0x112b1b,
    floorEmissive: 0x04120a,
    floorRoughness: 0.78,
    gridMain: 0x347849,
    gridSub: 0x163622,
    padStart: 0x3b2c1e,
    padBreak: 0x243b30,
    padEnd: 0x423322,
    padRimStart: 0x56e37a,
    padRimBreak: 0x6ce8e0,
    padRimEnd: 0xffcc4d,
    padCol: 0x2e2116,
    ringNext: 0x56e37a,
    ringNextGlow: 0xb8ffca,
    ringCheckpoint: 0xffc857,
    ringUpcoming: 0x3a6e52,
    ringUpcomingEmissive: 0x0a2417,
    ringPassed: 0x8ef5a8,
    ringPassedEmissive: 0x123d21,
    pillar: 0x523925,
    beacon: 0xffe066,
    guideLine: 0x88f7a6,
    particleColor: 0xc8ff70,
    particleRise: 1.8,
    // Sun through the trees, green thrown back from the floor.
    light: { key: 0xfff4d6, keyPower: 2.2, sky: 0xc6e3c8, ground: 0x14281a, fillPower: 1.5, rim: 0x88f7a6, rimPower: 0.9, exposure: 0.96, saturation: 0.1, contrast: 0.12, tintDark: 0xe0f6e6, tintBright: 0xfff4d8 },
  },
  fire: {
    id: 'fire',
    sky: 0x1c0a0a,
    fogNear: 85,
    fogFar: 480,
    floorColor: 0x3d0f06,
    floorEmissive: 0x4d1404,
    floorRoughness: 0.45,
    gridMain: 0xff6229,
    gridSub: 0x2b0a06,
    padStart: 0x21191d,
    padBreak: 0x2d1e29,
    padEnd: 0x2c1b1d,
    padRimStart: 0xff6b35,
    padRimBreak: 0x70d6ff,
    padRimEnd: 0xffd54f,
    padCol: 0x1c1215,
    ringNext: 0xff6b35,
    ringNextGlow: 0xffcc88,
    ringCheckpoint: 0xffd54f,
    ringUpcoming: 0x8a3b2c,
    ringUpcomingEmissive: 0x330d05,
    ringPassed: 0x3ddc97,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x3a2426,
    beacon: 0xffe082,
    guideLine: 0xff9a5c,
    particleColor: 0xff8a33,
    particleRise: 7.5,
    // The lava lights everything from below and from ahead.
    light: { key: 0xffe6cc, keyPower: 2.2, sky: 0xf2cdb8, ground: 0x5a1c0a, fillPower: 1.5, rim: 0xff7a3a, rimPower: 1, exposure: 0.96, saturation: 0.1, contrast: 0.14, tintDark: 0xffe4d8, tintBright: 0xffeccc },
  },
  caves: {
    id: 'caves',
    sky: CAVERN_DARK, // the roof is too high to be seen
    fogNear: 85,
    fogFar: 470,
    floorColor: 0x1b162b,
    floorEmissive: 0x080514,
    floorRoughness: 0.55,
    gridMain: 0x7c52cc,
    gridSub: 0x221a3b,
    padStart: 0x262038,
    padBreak: 0x1c2b3d,
    padEnd: 0x322645,
    padRimStart: 0xb37aff,
    padRimBreak: 0x4fe3ff,
    padRimEnd: 0xffd54f,
    padCol: 0x211a33,
    ringNext: 0xb37aff,
    ringNextGlow: 0xe4ccff,
    ringCheckpoint: 0xffd54f,
    ringUpcoming: 0x5c488f,
    ringUpcomingEmissive: 0x1e133b,
    ringPassed: 0x4de6b0,
    ringPassedEmissive: 0x0d3d2c,
    pillar: 0x3b3154,
    beacon: 0xffe066,
    guideLine: 0xc8a2ff,
    particleColor: 0xc49cff,
    particleRise: 1.2,
    // Crystal light: violet from below and along the decks.
    light: { key: 0xeee6ff, keyPower: 2.2, sky: 0xcbbfff, ground: 0x1d1538, fillPower: 1.5, rim: 0xb37aff, rimPower: 1, exposure: 0.92, saturation: 0.04, contrast: 0.14, tintDark: 0xe2d8ff, tintBright: 0xf4ecff },
  },
  jungle: {
    id: 'jungle',
    sky: 0x0b170f,
    fogNear: 90,
    fogFar: 480,
    floorColor: 0x1a3019,
    floorEmissive: 0x061206,
    floorRoughness: 0.82,
    gridMain: 0x78c439,
    gridSub: 0x1e381c,
    padStart: 0x3d2f1e,
    padBreak: 0x213b36,
    padEnd: 0x4a3820,
    padRimStart: 0xa8e838,
    padRimBreak: 0x4fe3ff,
    padRimEnd: 0xffd54f,
    padCol: 0x2e2214,
    ringNext: 0xa8e838,
    ringNextGlow: 0xe6ff9e,
    ringCheckpoint: 0xffd54f,
    ringUpcoming: 0x467836,
    ringUpcomingEmissive: 0x10290c,
    ringPassed: 0x4de6c4,
    ringPassedEmissive: 0x0c3b30,
    pillar: 0x4a341e,
    beacon: 0xffe066,
    guideLine: 0xc8f76e,
    particleColor: 0xe8ff80,
    particleRise: -0.9,
    // Warm light through the canopy, leaf green thrown back.
    light: { key: 0xfff2cf, keyPower: 2.2, sky: 0xd2e8bc, ground: 0x1c3016, fillPower: 1.5, rim: 0xc8f76e, rimPower: 0.9, exposure: 1.04, saturation: 0.14, contrast: 0.1, tintDark: 0xe4f8dc, tintBright: 0xfff6d4 },
  },
  // The Gauntlet: a neutral grey box, no theme yet. Only what the course needs to be read.
  gauntlet: {
    id: 'gauntlet',
    sky: 0x141a22,
    fogNear: 140,
    fogFar: 620,
    floorColor: 0x1c232d,
    floorEmissive: 0x05070a,
    floorRoughness: 0.7,
    gridMain: 0x5b6b7d,
    gridSub: 0x27303b,
    padStart: 0x4a525e,
    padBreak: 0x59626f,
    padEnd: 0x4a525e,
    padRimStart: 0xffb02e,
    padRimBreak: 0xffb02e,
    padRimEnd: 0xffd54f,
    padCol: 0x2c323b,
    ringNext: 0xffb02e,
    ringNextGlow: 0xffe3a3,
    ringCheckpoint: 0xffd54f,
    ringUpcoming: 0x5b6b7d,
    ringUpcomingEmissive: 0x12161b,
    ringPassed: 0x4be39a,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x3a414b,
    beacon: 0xffe066,
    guideLine: 0xffc766,
    particleColor: 0x9aa7b5,
    particleRise: 0.3,
    light: ROOM_LIGHT,
  },
};

/** The theme a level is drawn in: its map's, or for the Gauntlet the world its number falls in. */
export function themeOf(level: { mapId: RingsMapId; number: number }): RingsWorldTheme {
  return level.mapId === 'gauntlet' ? GAUNTLET_WORLDS[worldIndexOf(level.number)].theme : RINGS_THEMES[level.mapId];
}

/** Name of the ground-clutter mesh: the first thing dropped when a machine struggles. */
/** A map's models: the new ones where there are new ones and they are asked for (fine-kit.ts), else the first ones. */
const kitOf = (mapId: RingsMapId): WorldKit => fineKit(mapId) ?? worldKit(mapId);

/** The making of a map's models, for a level made ready over several frames: new models are made one a slice. */
export const worldKitStep = (mapId: RingsMapId): Step => () => fineKitSlices(mapId);
/** Makes a map's models in the browser's idle moments, before a run asks for them. Returns how to call it off. */
export const worldKitAhead = (mapId: RingsMapId): (() => void) => makeKitAhead(mapId, function* () { yield* countryLookSlices(mapId); yield* rangesSlices(mapId); });

export const GROUND_CLUTTER = 'ground-clutter';
/** Marks what lies too low on the floor to throw a shadow worth drawing (`RingsWorld.shade`). */
export const LOW = 'low';

/** Stable 0..1 value from two numbers: scenery variation never touches the course generator. */
function hash2(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Shared instancing helper for both ground and overhead hanging landmark props. */
function addInstancedProps(
  props: readonly WorldProp[],
  models: readonly PropModel[],
  material: THREE.Material,
  target: THREE.Group,
  dummy: THREE.Object3D,
  tint: THREE.Color,
  hanging: boolean,
): void {
  if (!props.length || !models.length) return;
  const groups: WorldProp[][] = models.map(() => []);
  for (const p of props) {
    const idx = models.findIndex((m) => p.variant < m.upTo);
    groups[idx < 0 ? models.length - 1 : idx].push(p);
  }
  models.forEach((model, m) => {
    const list = groups[m];
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(model.geometry, material, list.length);
    list.forEach((p, i) => {
      const r = p.radius * model.spread; // never wider than the prop's cleared footprint
      const h = Math.max(r * model.aspect[0], Math.min(r * model.aspect[1], p.height));
      dummy.position.set(p.pos[0], hanging ? p.pos[1] : RING_GEOM.waterY - 0.25, p.pos[2]);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(r, h, r);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      const light = 0.86 + hash2(p.pos[0], p.pos[2]) * 0.2;
      const warm = (hash2(p.pos[2], p.yaw) - 0.5) * 0.08;
      inst.setColorAt(i, tint.setRGB(light * (1 + warm), light, light * (1 - warm)));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    target.add(inst);
  });
}

/** How far up a hanging thing's hanger goes: out of the fog and out of the picture (u). */
const HANG = 560;

/** How wide a hanger gets, as a share of the radius it is given, and how far it keeps from a ring's rim (u). */
export const HANGER = { girth: 0.75, clear: 6 };

/**
 * One hanger for each hanging thing, from its top up out of sight, in one draw. A hanger is not
 * solid, so one that would come down through the way from ring to ring, this level's or a joined
 * level's, higher up, is left out.
 */
function addHangers(all: readonly { top: readonly number[]; radius: number; yaw: number }[], hanger: THREE.BufferGeometry, material: THREE.Material, target: THREE.Group, level: RingsLevel, beside: Beside | null, girth = HANGER.girth): void {
  const rings = [beside?.before, level, beside?.after].flatMap((l) => (l ? l.rings : []));
  const things = all.filter((t) => {
    for (let j = 0; j + 1 < rings.length; j++) {
      const a = rings[j], b = rings[j + 1], hole = Math.max(a.radius, b.radius);
      if (Math.max(a.center[1], b.center[1]) + hole < t.top[1]) continue;
      const ux = b.center[0] - a.center[0], uz = b.center[2] - a.center[2];
      const k = Math.max(0, Math.min(1, ((t.top[0] - a.center[0]) * ux + (t.top[2] - a.center[2]) * uz) / (ux * ux + uz * uz || 1)));
      if (Math.hypot(t.top[0] - a.center[0] - ux * k, t.top[2] - a.center[2] - uz * k) < t.radius * girth + hole + HANGER.clear) return false;
    }
    return true;
  });
  if (!things.length) return;
  const dummy = new THREE.Object3D();
  const inst = new THREE.InstancedMesh(hanger, material, things.length);
  things.forEach((t, i) => {
    dummy.position.set(t.top[0], t.top[1], t.top[2]);
    dummy.rotation.set(0, t.yaw, 0);
    dummy.scale.set(t.radius, HANG, t.radius);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  });
  inst.instanceMatrix.needsUpdate = true;
  target.add(inst);
}

/**
 * Ropes: how far apart two hanging things may be for one to be strung between them (u), how much higher one
 * may hang than the other, how many each may hold, the most in a level, how far a rope and its fringe keep
 * from the rim of the rings' way, how far off the floor, and how near the course in plan the middle of a rope
 * is for it to count as one that crosses over it: those are strung first, they are the ones a player flies under.
 */
export const ROPE = { near: 60, far: 240, step: 90, each: 3, most: 38, clear: 8, floor: 40, over: 70 };
export const ROPES = 'ropes';
/** Marks, in `userData`, what belongs to the far landscape of a generated map: its land and what grows on it. */
export const LANDSCAPE = 'landscape';
/** What is purely decorative and a struggling machine goes without (`RingsWorld.setLowDetail`). */
export const TRIM: ReadonlySet<string> = new Set([GROUND_CLUTTER, ROPES]);

export function dist3Segment(p: readonly number[], a: readonly number[], b: readonly number[]): number {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy + (p[2] - a[2]) * uz) / (ux * ux + uy * uy + uz * uz || 1)));
  return Math.hypot(p[0] - a[0] - ux * k, p[1] - a[1] - uy * k, p[2] - a[2] - uz * k);
}

/**
 * The ways a car takes through levels, each with how wide it is: from ring to ring, and between
 * every pad and the two rings nearest it, which is how a car comes down on a pad and leaves it.
 */
export function ropeWays(levels: readonly RingsLevel[]): { from: readonly number[]; to: readonly number[]; hole: number }[] {
  return levels.flatMap((l) => [
    ...l.rings.slice(0, -1).map((a, j) => ({ from: a.center, to: l.rings[j + 1].center, hole: Math.max(a.radius, l.rings[j + 1].radius) })),
    ...l.platforms.flatMap((pad) => {
      const on = [pad.center[0], pad.surfaceY + 3, pad.center[2]];
      const reach = Math.hypot(pad.halfWidth, pad.halfLength);
      return [...l.rings]
        .sort((a, b) => Math.hypot(a.center[0] - on[0], a.center[1] - on[1], a.center[2] - on[2]) - Math.hypot(b.center[0] - on[0], b.center[1] - on[1], b.center[2] - on[2]))
        .slice(0, 2)
        .map((ring) => ({ from: on, to: ring.center, hole: Math.max(ring.radius, reach) }));
    }),
  ]);
}

/**
 * Ropes strung from one hanging thing of the level to another near it, all in one draw. A rope is not
 * solid, so one that would hang in a car's way (`ropeWays`, this level's or a joined level's) is left out.
 */
function* ropeSlices(level: RingsLevel, make: (spans: readonly RopeSpan[]) => THREE.BufferGeometry, material: THREE.Material, target: THREE.Group, beside: Beside | null): Slices {
  const holds = [
    ...level.props.filter((p) => p.hanging).map((p) => p.pos),
    ...level.obstacles.filter((ob) => ob.hanging).map((ob) => ob.base),
  ];
  const ways = ropeWays([beside?.before, level, beside?.after].filter((l): l is RingsLevel => !!l));
  const clear = (pt: readonly number[]): boolean => ways.every((w) => dist3Segment(pt, w.from, w.to) > w.hole + ROPE.clear);
  const nearCourse = (x: number, z: number): boolean => level.rings.some((r) => Math.hypot(x - r.center[0], z - r.center[2]) < ROPE.over);
  const held = holds.map(() => 0);
  const spans: RopeSpan[] = [];
  for (let i = 0; i < holds.length && spans.length < ROPE.most; i++) {
    // Each hold's ropes are tried against every way through the level: a few holds a slice.
    if (i % 3 === 2) yield;
    const a = holds[i];
    const near = holds
      .map((b, j) => ({ j, d: Math.hypot(b[0] - a[0], b[2] - a[2]) }))
      .filter(({ j, d }) => j > i && d > ROPE.near && d < ROPE.far && Math.abs(holds[j][1] - a[1]) < ROPE.step)
      .map(({ j, d }) => ({ j, d, over: nearCourse((a[0] + holds[j][0]) / 2, (a[2] + holds[j][2]) / 2) ? 0 : 1 }))
      .sort((x, y) => x.over - y.over || x.d - y.d);
    for (const { j, d } of near) {
      if (held[i] >= ROPE.each || spans.length >= ROPE.most) break;
      if (held[j] >= ROPE.each) continue;
      const b = holds[j], pick = hash2(a[0] + b[0], a[2] + b[2]);
      const span: RopeSpan = { from: [a[0], a[1] - 1, a[2]], to: [b[0], b[1] - 1, b[2]], sag: d * (0.2 + pick * 0.2), girth: 0.9 + hash2(a[2], b[0]) * 0.5, seed: Math.floor(pick * 9973) + i };
      let free = true;
      for (let k = 0; k <= 16 && free; k++) {
        const pt = ropePoint(span, k / 16);
        free = pt[1] - ROPE_FRINGE > RING_GEOM.waterY + ROPE.floor && clear(pt) && clear([pt[0], pt[1] - ROPE_FRINGE, pt[2]]) && clear([pt[0], pt[1] - ROPE_FRINGE / 2, pt[2]]);
      }
      if (!free) continue;
      spans.push(span);
      held[i]++;
      held[j]++;
    }
  }
  if (!spans.length) return;
  yield;
  const mesh = new THREE.Mesh(make(spans), material);
  mesh.name = ROPES;
  target.add(mesh);
}

/**
 * Populates the instanced scenery of a level: detailed landmark models (plus overhead hanging
 * formations for the Jungle) and one layer of low ground clutter. Models are cached per
 * world, so a level load only writes instance matrices. `beside` names the levels joined to this
 * one on the Endless route (null on a course), for scenery that reaches as far as their rings.
 */
export function buildWorldScenery(level: RingsLevel, target: THREE.Group, beside: Beside | null = null): void {
  for (const step of worldScenerySteps(level, target, beside)) runWhole(step);
}

/** `buildWorldScenery` a piece at a time, for a level made ready over several frames: the Gauntlet's is too much work for one. */
export function worldScenerySteps(level: RingsLevel, target: THREE.Group, beside: Beside | null = null): Step[] {
  return level.mapId === 'gauntlet' ? gauntletScenerySteps(level, target, beside) : [
    () => {
      generatedScenery(level, target, beside);
      if (level.mapId !== 'jungle') return;
      addCanopyMist(level, target, beside);
      for (const o of target.children) if (o.name === CANOPY_MIST) o.userData[LOW] = true; // over everything, and no shadow comes of mist
    },
    function* (): Slices {
      // The country is landscape: the player may turn it off (`RingsWorld.setLandscape`).
      const from = target.children.length;
      yield* countrySlices(level, target, beside);
      if (level.mapId === 'caves') yield* cavernRoofSlices(level, target, beside);
      for (const o of target.children.slice(from)) {
        o.userData[LANDSCAPE] = true;
        if (o.name === CAVERN_ROOF || o.name === CAVERN_HAZE) o.userData[LOW] = true; // over everything: its shadow would put the whole level in the dark
      }
    },
    function* (): Slices {
      const kit = kitOf(level.mapId);
      if (kit.ropes) yield* ropeSlices(level, kit.ropes, kit.material, target, beside);
    },
  ];
}

function generatedScenery(level: RingsLevel, target: THREE.Group, beside: Beside | null): void {
  const kit = kitOf(level.mapId);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  // 1. Ground and overhead hanging landmarks
  const groundProps: WorldProp[] = [];
  const hangingProps: WorldProp[] = [];
  for (const p of level.props) {
    if (p.hanging) hangingProps.push(p);
    else groundProps.push(p);
  }
  const isles = kit.isles ? addIsles(level, groundProps, kit.props, kit.isles, kit.material, target, beside) : null;
  addInstancedProps(isles?.own ?? groundProps, kit.props, kit.material, target, dummy, tint, false);
  if (kit.ceilingProps?.length) {
    addInstancedProps(hangingProps, kit.ceilingProps, kit.material, target, dummy, tint, true);
    if (kit.hanger) addHangers(hangingProps.map((p) => ({ top: p.pos, radius: p.radius, yaw: p.yaw })), kit.hanger, kit.material, target, level, beside, kit.hangerGirth);
  }

  // 2. Ground clutter near the flight path (floes, mossy stones, lava slabs, sandbars, cave shards).
  //    It stays under a couple of units tall, below the camera floor, and clear of the platform columns.
  //    In mid poly the floor is clear: it lies off the shores of some islets, or in mats of its own (rings-isles.ts).
  const spots: Low[] = [], clear = (x: number, z: number, size: number): boolean => !level.platforms.some((pl) => Math.hypot(x - pl.center[0], z - pl.center[2]) < Math.hypot(pl.halfWidth, pl.halfLength) + size + 4)
    && !level.obstacles.some((ob) => !ob.hanging && Math.hypot(x - ob.base[0], z - ob.base[2]) < ob.baseRadius * 1.3 + size);
  if (isles) spots.push(...isles.low.filter(([x, z, size]) => clear(x, z, size)));
  else level.rings.forEach((ring, i) => {
    for (let k = 0; k < 4; k++) {
      const ang = hash2(i * 3.1 + k, level.number * 1.7) * Math.PI * 2;
      const dist = 16 + hash2(i + k * 5.3, level.number + 9) * 82;
      const x = ring.center[0] + Math.cos(ang) * dist;
      const z = ring.center[2] + Math.sin(ang) * dist;
      const size = 4.5 + hash2(x, z) * 7;
      if (clear(x, z, size)) spots.push([x, z, size, ang * 3]);
    }
  });
  if (spots.length) {
    const inst = new THREE.InstancedMesh(kit.scatter, kit.material, spots.length);
    spots.forEach(([x, z, size, yaw], i) => {
      // Where two meet, one lies on the other. A wide one in mid poly is a little taller too.
      dummy.position.set(x, RING_GEOM.waterY + (isles ? (i % 4) * 0.04 : 0), z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(size, isles ? Math.max(0.8, (size / 8) ** 0.6) : 1, size);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.name = GROUND_CLUTTER;
    inst.userData[LOW] = true;
    target.add(inst);
  }
}

/** A trunk's head: the sizes tried, biggest first, in trunk radii a unit, and how far it keeps from the rim of a car's way (u). */
export const HEAD = { sizes: [1.15, 0.95, 0.78, 0.62, 0.48], clear: 2 };
export const HEADS = 'heads';

export interface CameraOccluder {
  obj: THREE.Object3D;
  x: number;
  z: number;
  minY: number;
  maxY: number;
  radius: number;
}

/**
 * Builds the themed hazard spires (sea stacks, ice crystals, redwoods, lava spikes, stalactites,
 * hanging jungle vines). Each one is its own mesh, because the camera hides them one by one, but
 * they all share cached models and one material.
 */
export function buildWorldObstacles(level: RingsLevel, target: THREE.Group, occluders: CameraOccluder[], beside: Beside | null = null): void {
  if (!level.obstacles.length) return;
  const kit = kitOf(level.mapId);
  const forest = level.mapId === 'forest';
  if (kit.hanger) {
    addHangers(level.obstacles.filter((ob) => ob.hanging).map((ob) => ({ top: ob.base, radius: ob.baseRadius * (kit.hangerOver ?? 0.8), yaw: hash2(ob.base[0], ob.base[2]) * Math.PI * 2 })), kit.hanger, kit.material, target, level, beside, kit.hangerGirth);
  }
  const ways = kit.heads?.length ? ropeWays([beside?.before, level, beside?.after].filter((l): l is RingsLevel => !!l)) : [];
  level.obstacles.forEach((ob, i) => {
    if (kit.heads?.length && !ob.hanging) {
      // The head is not solid: the biggest that keeps out of every car's way, or none.
      const top = ob.base[1] + ob.height;
      const size = HEAD.sizes.map((k) => k * ob.baseRadius).find((u) => {
        const middle = [ob.base[0], top + TRUNK_HEAD.middle * u, ob.base[2]];
        return ways.every((w) => dist3Segment(middle, w.from, w.to) > w.hole + TRUNK_HEAD.reach * u + HEAD.clear);
      });
      if (size) {
        const head = new THREE.Mesh(kit.heads[i % kit.heads.length], kit.material);
        head.name = HEADS;
        head.position.set(ob.base[0], top, ob.base[2]);
        head.rotation.y = hash2(ob.base[2], ob.base[0]) * Math.PI * 2;
        head.scale.setScalar(size);
        target.add(head);
        occluders.push({ obj: head, x: ob.base[0], z: ob.base[2], minY: top + TRUNK_HEAD.foot * size, maxY: top + TRUNK_HEAD.top * size, radius: TRUNK_HEAD.reach * size });
      }
    }
    const pool = ob.hanging && kit.hangingObstacles?.length ? kit.hangingObstacles : kit.obstacles;
    const mesh = new THREE.Mesh(pool[i % pool.length], kit.material);
    mesh.position.set(ob.base[0], ob.base[1], ob.base[2]);
    mesh.rotation.y = hash2(ob.base[0], ob.base[2]) * Math.PI * 2;
    mesh.scale.set(ob.baseRadius, ob.height, ob.baseRadius);
    target.add(mesh);
    occluders.push({
      obj: mesh,
      x: ob.base[0],
      z: ob.base[2],
      minY: ob.hanging ? ob.base[1] - ob.height * 1.05 : ob.base[1],
      maxY: ob.hanging ? ob.base[1] + 2 : ob.base[1] + ob.height * (forest ? REDWOOD_TOP : 1.04),
      radius: ob.baseRadius * (forest && sceneryDetail() === 'mid' ? GREAT_FIR : forest || ob.hanging ? 1.45 : level.mapId === 'jungle' ? TRUNK_CROWN : 1.15),
    });
  });
}
