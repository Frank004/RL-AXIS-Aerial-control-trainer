import * as THREE from 'three';
import { RING_GEOM, type RingsLevel, type WorldProp } from '../../core/rings/index.ts';
import { mix, type PropModel, type RGB } from './rings-props.ts';
import { lathe, type Form } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { TAU } from './fine-base.ts';
import { roundNoise } from './mid-shapes.ts';
import type { Beside } from './gauntlet-scenery.ts';
import { addSurf } from './shore-surf.ts';

/**
 * The islets beside a course in mid poly, put together where they stand: a map has a handful of pieces
 * (grounds, trees, stones, crystals), each kept once and drawn in one go, and every islet takes a few of
 * them, sets them out in its own way and turns them as it likes. So no two are the same, and none of them
 * costs a model of its own. An islet is a scene, as in Retro: one thing leads it, its companions stand
 * together and get less the further they are from it, and what is low lies at their feet. They stand where
 * the course has its landmarks, with a few great ones by the way; the floor between them is left clear.
 *
 * Everything is measured in an islet's own units: 50 from its middle to its edge.
 */

/** What an islet is put together from. A piece drawn with `farModel` measures 1 for every 100 units. */
export interface IslePiece {
  make?: () => THREE.BufferGeometry;
  /** One of the kit's own models instead, by its place, and how tall it is for how far across its half is. */
  prop?: number; tall?: number;
  /** For a ground: how high what stands on it stands, and how far from its middle it may. */
  deck?: number; reach?: number;
}
/** So many of some pieces, so far from the middle and so big: a tall thing's height, a low one's width, a kit model's radius. */
export interface IslePart { of: readonly number[]; n: readonly [number, number]; d: readonly [number, number]; size: readonly [number, number] }
export interface IsleScene {
  ground?: readonly number[]; parts: readonly IslePart[];
  /** A second ground standing on the first, off its middle, with a scene of its own on top: for the great ones. */
  upper?: { scene: IsleScene; size: number; d: number };
}
export interface IsleSpec {
  pieces: readonly IslePiece[];
  scenes: readonly IsleScene[];
  /** For each of the kit's places: the scenes that may stand there, and how often the kit's own model does instead. */
  places: readonly { scenes: readonly number[]; own: number }[];
  /** The scenes of the great islets, a few to a level. */
  grand: readonly number[];
  /** What the map has lying on its floor: a few together off the shore of some of them, or in mats of their own by the way, a wide one with lesser ones grown against it. */
  low?: 'shore' | 'mats';
  /**
   * Keeps its islets in small groups with open floor between them: at most `most` in a group, each less than `near`
   * from another of it, and every other group of the level at least `apart` away, edge to edge (u). `great` of them
   * are great ones. `bare` is the scene of one with nothing on it: most of those that keep another company are that,
   * and some that stand alone.
   */
  groups?: { most: number; near: number; apart: number; great: number; bare: number };
  /** Whether its islets stand in the sea, which breaks on their shores. */
  sea?: boolean;
}
export interface Isles extends Omit<IsleSpec, 'pieces'> { pieces: (IslePiece & { geometry: THREE.BufferGeometry })[] }

export const ISLES = 'isles';
/**
 * The great islets: how many a level has, how far across their half is, how far their edge keeps from a ring's
 * rim and the way between rings and from a pad, and how far from a ring their middle may be (u).
 */
export const GRAND = { n: 3, r: [48, 60], ring: 26, pad: 24, out: [95, 165] } as const;

const between = (r: readonly [number, number], k: number): number => r[0] + (r[1] - r[0]) * k;

interface Lot { piece: number; m: THREE.Matrix4; tint: number }

/** Where each part of a scene stands round its middle, from the way the islet faces: the companions across from what leads, the rest at their sides. */
const SIDES = [0, 2.5, -1.7, 1.1];

/** Puts one islet together: `r` across its half, its foot at `y`. */
function compose(isles: Isles, scene: IsleScene, seed: number, x: number, y: number, z: number, r: number, yaw: number, tall: number, out: Lot[]): void {
  const up = new THREE.Vector3(0, 1, 0), place = new THREE.Matrix4();
  // A little longer one way than the other, and turned: the same ground is another outline.
  place.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(up, yaw), new THREE.Vector3((r / 50) * (0.84 + hash(seed + 1) * 0.16), (r / 50) * tall, (r / 50) * (0.84 + hash(seed + 2) * 0.16)));
  setOut(isles, scene, seed, place, out);
}

function setOut(isles: Isles, scene: IsleScene, seed: number, place: THREE.Matrix4, out: Lot[]): void {
  const part = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const put = (piece: number, px: number, py: number, pz: number, size: number, turn: number): void => {
    const P = isles.pieces[piece];
    part.compose(new THREE.Vector3(px, py, pz), q.setFromAxisAngle(up, turn), P.prop === undefined ? new THREE.Vector3(size, size, size) : new THREE.Vector3(size, size * (P.tall ?? 1), size));
    out.push({ piece, m: place.clone().multiply(part), tint: seed + piece });
  };
  let deck = 0, reach = 44;
  if (scene.ground?.length) {
    const g = scene.ground[Math.floor(hash(seed + 3) * scene.ground.length)], P = isles.pieces[g];
    deck = P.deck ?? 0;
    reach = P.reach ?? 40;
    put(g, 0, 0, 0, 100, 0);
  }
  const facing = hash(seed + 4) * TAU;
  /** Further out the ground is a little lower. */
  const ground = (d: number): number => deck * (1 - 0.14 * (d / reach) ** 2) - 0.5;
  if (scene.upper) {
    const U = scene.upper, k = U.size / 100;
    part.compose(new THREE.Vector3(Math.cos(facing) * U.d, ground(U.d), Math.sin(facing) * U.d), q.setFromAxisAngle(up, hash(seed + 5) * TAU), new THREE.Vector3(k, k, k));
    setOut(isles, U.scene, seed + 173, place.clone().multiply(part), out);
  }
  let n = seed + 10;
  scene.parts.forEach((P, which) => {
    const count = Math.round(between(P.n, hash(n += 1.7))), side = facing + (scene.upper ? Math.PI : 0) + SIDES[which % SIDES.length] + (hash(n + 0.6) - 0.5) * 0.7;
    for (let i = 0; i < count; i++) {
      n += 3.1;
      // The first of them leads: the biggest, and the nearest to the middle. The others stand by it, to one hand and the other.
      const t = count > 1 ? i / (count - 1) : 0, hand = i % 2 ? 1 : -1;
      const d = Math.min(reach, between(P.d, count > 1 ? t * 0.85 + hash(n + 1) * 0.15 : hash(n + 1))), turn = side + hand * Math.ceil(i / 2) * (0.62 + hash(n + 5) * 0.3);
      const size = between(P.size, Math.max(0, 1 - t * 0.8 - hash(n + 2) * 0.2));
      put(P.of[Math.floor(hash(n + 3) * P.of.length)], Math.cos(turn) * d, ground(d), Math.sin(turn) * d, size, hash(n + 4) * TAU);
    }
  });
}

/** Whether a great islet may stand here: off the rings' way, the pads and the hazards of every level given. */
function clearOf(levels: readonly RingsLevel[], x: number, z: number, r: number): boolean {
  for (const level of levels) {
    for (let i = 0; i < level.rings.length; i++) {
      const a = level.rings[i], b = level.rings[Math.min(i + 1, level.rings.length - 1)];
      const ux = b.center[0] - a.center[0], uz = b.center[2] - a.center[2], t = Math.max(0, Math.min(1, ((x - a.center[0]) * ux + (z - a.center[2]) * uz) / (ux * ux + uz * uz || 1)));
      if (Math.hypot(x - a.center[0] - ux * t, z - a.center[2] - uz * t) < Math.max(a.radius, b.radius) + r + GRAND.ring) return false;
    }
    for (const p of level.platforms) if (Math.hypot(x - p.center[0], z - p.center[2]) < Math.hypot(p.halfWidth, p.halfLength) + r + GRAND.pad) return false;
    for (const o of level.obstacles) if (!o.hanging && Math.hypot(x - o.base[0], z - o.base[2]) < o.baseRadius * 2.4 + r) return false;
  }
  return true;
}

/** Something low on the floor: where, how big across its half, and its turn. */
export type Low = [x: number, z: number, size: number, yaw: number];

/**
 * The islets of a level. `props` are its landmarks with the kit's model each would have; what is left to the
 * kit's own models is given back, and where the map's low pieces lie, off the shores.
 */
export function addIsles(level: RingsLevel, props: readonly WorldProp[], models: readonly PropModel[], isles: Isles, material: THREE.Material, target: THREE.Group, beside: Beside | null): { own: WorldProp[]; low: Low[] } {
  const levels = [beside?.before, level, beside?.after].filter((l): l is RingsLevel => !!l), lots: Lot[] = [], own: WorldProp[] = [], low: Low[] = [], floor = RING_GEOM.waterY - 0.25;
  const taken: { x: number; z: number; r: number; group: number }[] = [], G = isles.groups;
  const free = (x: number, z: number, r: number): boolean => taken.every((t) => Math.hypot(x - t.x, z - t.z) > (t.r + r) * 0.95);
  /** How near a place is to the rings of a level. */
  const off = (l: RingsLevel, x: number, z: number): number => Math.min(...l.rings.map((q) => Math.hypot(x - q.center[0], z - q.center[2])));
  /** Takes the place, and says how many stood in its group before it; or -1 where it may not stand. */
  const take = (x: number, z: number, r: number): number => {
    if (!free(x, z, r)) return -1;
    const group = taken.length;
    let company = 0;
    if (G) {
      // What lies between two levels of Endless is left open, as neither knows what the other has there: wide enough
      // that an islet of one is never in the group of an islet of the other.
      const mine = off(level, x, z);
      if ([...levels, ...(beside?.others ?? [])].some((l) => l !== level && off(l, x, z) < mine + G.near + 20 + r * 2)) return -1;
      const gap = (t: { x: number; z: number; r: number }): number => Math.hypot(x - t.x, z - t.z) - t.r - r, met = new Set(taken.filter((t) => gap(t) < G.near).map((t) => t.group)), all = taken.filter((t) => met.has(t.group));
      company = all.length;
      if (company >= G.most || taken.some((t) => !met.has(t.group) && gap(t) < G.apart)) return -1;
      for (const t of all) t.group = group;
    }
    taken.push({ x, z, r, group });
    return company;
  };
  // The great ones first, each in its own stretch of the way.
  const great = G?.great ?? GRAND.n;
  for (let i = 0; i < great; i++) for (let k = 0; k < 24; k++) {
    const seed = level.number * 17.3 + i * 41.9 + k * 5.7, at = level.rings[Math.min(level.rings.length - 1, Math.floor(((i + 0.2 + hash(seed) * 0.6) / great) * level.rings.length))].center;
    const r = between(GRAND.r, hash(seed + 1)), a = hash(seed + 2) * TAU, d = between(GRAND.out, hash(seed + 3)), x = at[0] + Math.cos(a) * d, z = at[2] + Math.sin(a) * d;
    if (!clearOf(levels, x, z, r) || take(x, z, r) < 0) continue;
    compose(isles, isles.scenes[isles.grand[Math.floor(hash(seed + 4) * isles.grand.length)]], seed * 1.3 + 7, x, floor, z, r, hash(seed + 5) * TAU, 0.9 + hash(seed + 6) * 0.15, lots);
    break;
  }
  // Then the landmarks, the widest first: one that would stand in another, or make a group too big, is left out.
  for (const p of [...props].sort((a, b) => b.radius - a.radius)) {
    const at = models.findIndex((m) => p.variant < m.upTo), slot = at < 0 ? models.length - 1 : at, place = isles.places[slot], seed = (Math.abs(p.pos[0] * 3.17 + p.pos[2] * 1.31) % 977) + slot;
    const r = p.radius * models[slot].spread, company = take(p.pos[0], p.pos[2], r);
    if (company < 0) continue;
    const bare = !!G && hash(seed + 33) < (company ? 0.6 : 0.2);
    if (!bare && (!place.scenes.length || hash(seed + 21) < place.own)) { own.push(p); continue; }
    compose(isles, isles.scenes[bare ? G.bare : place.scenes[Math.floor(hash(seed + 22) * place.scenes.length)]], seed, p.pos[0], floor, p.pos[2], r, p.yaw, Math.max(0.85, Math.min(1.2, p.height / r)), lots);
    if (isles.low !== 'shore' || hash(seed + 23) > 0.6) continue;
    // Off one shore: a few together, less and less.
    const turn = hash(seed + 24) * TAU, count = 2 + Math.floor(hash(seed + 25) * 2);
    let d = r;
    for (let i = 0; i < count; i++) {
      const size = Math.max(3.5, r * (0.3 - i * 0.07)), a = turn + (hash(seed + 26 + i) - 0.5) * 0.5;
      low.push([p.pos[0] + Math.cos(a) * (d + size * 0.9), p.pos[2] + Math.sin(a) * (d + size * 0.9), size, a * 3]);
      d += size * 1.5;
    }
  }
  if (isles.low === 'mats') level.rings.forEach((ring, i) => {
    const seed = i * 7.3 + level.number * 3.9;
    if (hash(seed) > 0.62) return;
    const a = hash(seed + 1) * TAU, d = 26 + hash(seed + 2) * 78, x = ring.center[0] + Math.cos(a) * d, z = ring.center[2] + Math.sin(a) * d, r = hash(seed + 3) < 0.45 ? 15 + hash(seed + 4) * 7 : 9 + hash(seed + 4) * 4;
    low.push([x, z, r, a * 3]);
    // Those against it stand to one side, so each group has a shape of its own.
    const side = hash(seed + 5) * TAU, count = 1 + Math.floor(hash(seed + 6) * 3);
    for (let k = 0; k < count; k++) {
      const size = Math.max(4.5, r * (0.66 - k * 0.14)), b = side + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.95, e = (r + size) * 0.98;
      low.push([x + Math.cos(b) * e, z + Math.sin(b) * e, size, b * 5 + k]);
    }
  });
  const tint = new THREE.Color();
  isles.pieces.forEach((P, piece) => {
    const list = lots.filter((l) => l.piece === piece);
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(P.geometry, material, list.length);
    list.forEach((l, i) => {
      inst.setMatrixAt(i, l.m);
      const light = 0.86 + hash(l.tint) * 0.2, warm = (hash(l.tint + 9) - 0.5) * 0.08;
      inst.setColorAt(i, tint.setRGB(light * (1 + warm), light, light * (1 - warm)));
    });
    inst.name = ISLES;
    target.add(inst);
  });
  if (isles.sea) isles.pieces.forEach((P, piece) => { if (P.deck) addSurf(P.geometry, lots.filter((l) => l.piece === piece).map((l) => l.m), target); });
  return { own, low };
}

// ───────────────────────── Their grounds ─────────────────────────

export interface GroundLook {
  foot: RGB; side: RGB; shore: RGB; top: RGB; topHi: RGB;
  /** Sand the sea has wetted, where its shore goes down into water. */
  wet?: RGB;
}

/** The ground of an islet, drawn at the size it has: low, its shore going gently into the floor. What stands on it stands `T` up. */
export function lowGround(f: Form, L: GroundLook, T: number, seed: number): void {
  // A sea shore is a long slope of sand, darker the wetter it is, that goes on under the water.
  const shore = L.wet
    ? [{ r: 58, y: -1.8, c: L.foot }, { r: 50, y: T * 0.1, c: L.wet }, { r: 44, y: T * 0.36, c: mix(L.wet, L.shore, 0.5) }, { r: 38, y: T * 0.74, c: L.shore, hard: true }]
    : [{ r: 49, y: -1.5, c: L.foot }, { r: 46, y: T * 0.3, c: L.side, hard: true }, { r: 40, y: T * 0.74, c: L.shore, hard: true }];
  const n = shore.length;
  lathe(f, [...shore, { r: 28, y: T, c: L.top, hard: true }, { r: 21, y: T * 1.05, c: L.topHi }, { r: 0, y: T * 1.12, c: L.topHi }], L.wet ? 18 : 14, {
    turn: seed, shape: (a, _y, i) => (0.74 + 0.27 * roundNoise(a / TAU, 5, seed)) * (i === n || i === n + 1 ? 0.84 + 0.32 * roundNoise(a / TAU, 6, seed + 3) : 1),
    face: (c, side, row, half) => vary(row >= n ? mix(L.top, L.topHi, (row > n ? 0.8 : 0.5) + 0.2 * hash(seed + side * 3.1)) : c, L.wet && row < n - 1 ? 0.015 : 0.05, seed * 3 + side * 7 + row * 13 + half),
  });
}

/** One that stands high: sheer sides of rock in two steps, and the same ground on its top. */
export function highGround(f: Form, L: GroundLook, T: number, seed: number): void {
  const sides = 12;
  lathe(f, [
    { r: 50, y: -1.5, c: L.foot }, { r: 45, y: T * 0.42, c: L.side, hard: true }, { r: 41, y: T * 0.47, c: L.top, hard: true },
    { r: 37, y: T * 0.94, c: L.side, hard: true }, { r: 30, y: T, c: L.top, hard: true }, { r: 0, y: T * 1.05, c: L.topHi },
  ], sides, {
    turn: seed, faceted: true,
    shape: (a, _y, i) => { const n = Math.round((a / TAU) * sides); return (0.76 + 0.26 * roundNoise(a / TAU, 5, seed)) * (i < 5 ? 0.9 + 0.12 * hash(seed + n * 1.7 + (i >> 1) * 5) : 1); },
    face: (c, side, row, half) => vary(row === 0 || row === 2 ? mix(L.foot, L.side, 0.35 + 0.65 * hash(seed + side * 2.3 + row)) : row === 1 ? mix(L.side, hash(seed + side * 3.1) > 0.6 ? L.top : L.shore, 0.5) : row > 2 ? mix(L.top, L.topHi, 0.4 + hash(seed + side * 3.1 + row) * 0.3) : c, 0.07, seed * 3 + side * 7 + row * 13 + half),
  });
}
