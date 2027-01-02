import * as THREE from 'three';
import { RING_GEOM, type RingsLevel, type WorldProp } from '../../core/rings/index.ts';
import { mix, type PropModel, type RGB } from './rings-props.ts';
import { lathe, type Form } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { TAU } from './fine-base.ts';
import { roundNoise } from './mid-shapes.ts';
import type { Beside } from './gauntlet-scenery.ts';

/**
 * The islets beside a course in mid poly, put together where they stand: a map has a handful of pieces
 * (grounds, trees, stones, crystals), each kept once and drawn in one go, and every islet takes a few of
 * them, sets them out in its own way and turns them as it likes. So no two are the same, and none of them
 * costs a model of its own. Round the great ones stand lesser ones, and some stand alone.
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
export interface IsleScene { ground?: readonly number[]; parts: readonly IslePart[] }
export interface IsleSpec {
  pieces: readonly IslePiece[];
  scenes: readonly IsleScene[];
  /** For each of the kit's places: the scenes that may stand there, and how often the kit's own model does instead. */
  places: readonly { scenes: readonly number[]; own: number }[];
  /** The scenes of the lesser islets. */
  small: readonly number[];
}
export interface Isles extends Omit<IsleSpec, 'pieces'> { pieces: (IslePiece & { geometry: THREE.BufferGeometry })[] }

export const ISLES = 'isles';
/** How far the edge of a lesser islet keeps from a ring's rim and the way between rings, from a pad, and how far out it may stand (u). */
export const ISLE_ROOM = { ring: 14, pad: 10, out: 185 };

const between = (r: readonly [number, number], k: number): number => r[0] + (r[1] - r[0]) * k;

interface Lot { piece: number; m: THREE.Matrix4; tint: number }

/** Puts one islet together: `r` across its half, its foot at `y`. */
function compose(isles: Isles, scene: IsleScene, seed: number, x: number, y: number, z: number, r: number, yaw: number, tall: number, out: Lot[]): void {
  const k = r / 50, place = new THREE.Matrix4(), part = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  // A little longer one way than the other, and turned: the same ground is another outline.
  const sx = 0.84 + hash(seed + 1) * 0.16, sz = 0.84 + hash(seed + 2) * 0.16;
  place.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), new THREE.Vector3(k * sx, k * tall, k * sz));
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
  let n = seed + 10, turn = hash(seed + 4) * TAU;
  for (const part of scene.parts) {
    const count = Math.round(between(part.n, hash(n += 1.7)));
    for (let i = 0; i < count; i++) {
      n += 3.1;
      turn += 2.39996 + (hash(n) - 0.5) * 0.9;
      const d = Math.min(reach, between(part.d, hash(n + 1))), size = between(part.size, hash(n + 2)), piece = part.of[Math.floor(hash(n + 3) * part.of.length)];
      // Further out the ground is a little lower.
      put(piece, Math.cos(turn) * d, deck * (1 - 0.14 * (d / reach) ** 2) - 0.5, Math.sin(turn) * d, size, hash(n + 4) * TAU);
    }
  }
}

/** Where a lesser islet may stand: off the rings' way, the pads and the hazards of every level given. */
function clearOf(levels: readonly RingsLevel[], x: number, z: number, r: number): boolean {
  let near = Infinity;
  for (const level of levels) {
    for (let i = 0; i < level.rings.length; i++) {
      const a = level.rings[i], b = level.rings[Math.min(i + 1, level.rings.length - 1)];
      const ux = b.center[0] - a.center[0], uz = b.center[2] - a.center[2], t = Math.max(0, Math.min(1, ((x - a.center[0]) * ux + (z - a.center[2]) * uz) / (ux * ux + uz * uz || 1)));
      const d = Math.hypot(x - a.center[0] - ux * t, z - a.center[2] - uz * t);
      if (d < Math.max(a.radius, b.radius) + r + ISLE_ROOM.ring) return false;
      near = Math.min(near, d);
    }
    for (const p of level.platforms) if (Math.hypot(x - p.center[0], z - p.center[2]) < Math.hypot(p.halfWidth, p.halfLength) + r + ISLE_ROOM.pad + (p.kind === 'start' ? 14 : 0)) return false;
    for (const o of level.obstacles) if (!o.hanging && Math.hypot(x - o.base[0], z - o.base[2]) < o.baseRadius * 2.4 + r) return false;
  }
  return near < ISLE_ROOM.out;
}

/**
 * The islets of a level. `props` are its great ones with the kit's model each would have; what is left to the
 * kit's own models is given back.
 */
export function addIsles(level: RingsLevel, props: readonly WorldProp[], models: readonly PropModel[], isles: Isles, material: THREE.Material, target: THREE.Group, beside: Beside | null): WorldProp[] {
  const levels = [beside?.before, level, beside?.after].filter((l): l is RingsLevel => !!l), lots: Lot[] = [], own: WorldProp[] = [], floor = RING_GEOM.waterY - 0.25;
  const taken: [number, number, number][] = props.map((p) => [p.pos[0], p.pos[2], p.radius]);
  const lesser = (x: number, z: number, r: number, seed: number): void => {
    if (!clearOf(levels, x, z, r) || taken.some(([a, b, c]) => Math.hypot(x - a, z - b) < (c + r) * 0.92)) return;
    taken.push([x, z, r]);
    compose(isles, isles.scenes[isles.small[Math.floor(hash(seed) * isles.small.length)]], seed * 1.3 + 7, x, floor, z, r, hash(seed + 5) * TAU, 0.9 + hash(seed + 6) * 0.35, lots);
  };
  props.forEach((p) => {
    const at = models.findIndex((m) => p.variant < m.upTo), slot = at < 0 ? models.length - 1 : at, place = isles.places[slot], seed = (Math.abs(p.pos[0] * 3.17 + p.pos[2] * 1.31) % 977) + slot;
    if (!place.scenes.length || hash(seed + 21) < place.own) own.push(p);
    else {
      const r = p.radius * models[slot].spread;
      compose(isles, isles.scenes[place.scenes[Math.floor(hash(seed + 22) * place.scenes.length)]], seed, p.pos[0], floor, p.pos[2], r, p.yaw, Math.max(0.85, Math.min(1.2, p.height / r)), lots);
    }
    // Lesser ones in its lee: none, one, two or three of them.
    const count = Math.floor(hash(seed + 23) * 3.6), from = hash(seed + 24) * TAU;
    for (let i = 0; i < count; i++) {
      const r = Math.max(7, Math.min(22, p.radius * (0.26 + hash(seed + i * 3 + 25) * 0.34))), a = from + i * (0.8 + hash(seed + i + 26) * 0.8), d = p.radius + r * (1.1 + hash(seed + i * 5 + 27) * 1.3);
      lesser(p.pos[0] + Math.cos(a) * d, p.pos[2] + Math.sin(a) * d, r, seed + 31 + i * 7.7);
    }
  });
  // And some by themselves, along the whole way.
  level.rings.forEach((ring, i) => {
    const seed = i * 9.7 + level.number * 3.3, a = hash(seed) * TAU, d = 58 + hash(seed + 1) * 115;
    if (hash(seed + 2) < 0.75) lesser(ring.center[0] + Math.cos(a) * d, ring.center[2] + Math.sin(a) * d, 8 + hash(seed + 3) * 15, seed + 40);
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
  return own;
}

// ───────────────────────── Their grounds ─────────────────────────

export interface GroundLook {
  foot: RGB; side: RGB; shore: RGB; top: RGB; topHi: RGB;
  /** The water round it: the foam at its edge, and how the shallows look over sand. */
  water?: readonly [RGB, RGB];
}

/** Foam and shallow water round an islet `r` across its half: two thin sheets that lie on the floor and run down into it at their rim. */
export function shallows(f: Form, [foam, pale]: readonly [RGB, RGB], r: number, seed: number): void {
  const sides = 18, edge = (a: number, i: number): number => (0.76 + 0.26 * roundNoise(a / TAU, 5, seed)) * (i < 2 ? 1 : 1 + 0.1 * (roundNoise(a / TAU, 9, seed + 4) - 0.5));
  lathe(f, [{ r: r * 1.29, y: -2, c: pale }, { r: r * 1.26, y: 1.7, c: pale, hard: true }, { r: r * 0.8, y: 1.8, c: mix(pale, foam, 0.25) }], sides, { turn: seed, shape: (a) => edge(a, 2) });
  lathe(f, [{ r: r * 1.11, y: 1.7, c: foam }, { r: r * 1.09, y: 2.5, c: foam, hard: true }, { r: r * 0.8, y: 2.6, c: foam }], sides, { turn: seed, shape: (a) => edge(a, 2) * (0.97 + 0.08 * roundNoise(a / TAU, 9, seed + 11)) });
}

/** The ground of an islet, drawn at the size it has: low, its shore going gently into the floor. What stands on it stands `T` up. */
export function lowGround(f: Form, L: GroundLook, T: number, seed: number): void {
  if (L.water) shallows(f, L.water, 48, seed);
  lathe(f, [
    { r: 49, y: -1.5, c: L.foot }, { r: 46, y: T * 0.3, c: L.side, hard: true }, { r: 40, y: T * 0.74, c: L.shore, hard: true },
    { r: 28, y: T, c: L.top, hard: true }, { r: 21, y: T * 1.05, c: L.topHi }, { r: 0, y: T * 1.12, c: L.topHi },
  ], 14, {
    turn: seed, shape: (a, _y, i) => (0.74 + 0.27 * roundNoise(a / TAU, 5, seed)) * (i === 3 || i === 4 ? 0.84 + 0.32 * roundNoise(a / TAU, 6, seed + 3) : 1),
    face: (c, side, row, half) => vary(row > 2 ? mix(L.top, L.topHi, (row > 3 ? 0.8 : 0.5) + 0.2 * hash(seed + side * 3.1)) : c, 0.05, seed * 3 + side * 7 + row * 13 + half),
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
