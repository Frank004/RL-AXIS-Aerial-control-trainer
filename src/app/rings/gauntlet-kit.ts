import type * as THREE from 'three';
import { rgb, type V3 } from './rings-props.ts';
import type { Form } from './gauntlet-forms.ts';
import { MEADOW_CHUNK, meadowSet } from './gauntlet-meadow.ts';
import { GROVE_CHUNK, WOODS, groveSet, type WoodsLook } from './gauntlet-grove.ts';
import { JUNGLE_CHUNK, JUNGLE_WOODS, jungleSet } from './gauntlet-jungle.ts';
import { DREAM_CHUNK, DREAM_LILAC, DREAM_SKY, SWEET_LILAC, SWEET_MINT, SWEET_SKY, dreamSet, farSweet } from './gauntlet-dream.ts';
import { farPalm, farPine, farRound, type LandLook } from './gauntlet-land.ts';
import { MID_FAR, midRetroLand } from './mid-retro.ts';
import { sceneryDetail } from './scenery-detail.ts';
import type { GauntletWorldId } from './gauntlet-worlds.ts';

/**
 * What each Gauntlet world is dressed with, and how. A world does not scatter things: it builds
 * sets. Every set stands on the simulator's floor or on a chunk of ground that does, what crosses
 * the course stands on two of them, and the only things in the air are the ones that fly.
 *
 * The composer (gauntlet-scenery.ts) walks the course and hands each set a `Site`: a place beside,
 * over or under the line with the room it has. Beyond the sets lies the world's land, and beyond
 * that its far rows on the horizon (gauntlet-backdrop.ts).
 */

export interface Site {
  /** A steady 0..1 value for this site and `salt`. */
  h(salt: number): number;
  /** A whole number for seeding a model. */
  seed(salt: number): number;
  /** The course's height here, and its lowest and highest within a couple of rings. */
  y: number;
  lo: number;
  hi: number;
  /** Radius of the rings here. */
  ringR: number;
  /** The course's heading (yaw about the vertical). */
  yaw: number;
  /** A point `lat` to this site's side of the line and `fwd` along it, at height `y`. */
  at(lat: number, fwd: number, y: number): V3;
  /** True when a column `r` in radius standing at `p` is clear of the line and of every piece, seen from above. */
  clearPlan(p: V3, r: number): boolean;
  /** True when a ball `r` in radius at `p` is clear of the line and of every piece. */
  clear(p: V3, r: number): boolean;
  /** The nearest distance from the line at which a column `r` in radius, `fwd` along, has room; -1 when there is none. */
  room(r: number, from: number, fwd?: number): number;
  /** Geometry built to fit this place. */
  f: Form;
  /** A shared model, placed. `dressing` marks what a struggling machine may drop. */
  put(model: THREE.BufferGeometry, m: THREE.Matrix4, dressing?: boolean): void;
}

export interface WorldSet {
  /** A set close beside the line. */
  near(s: Site): void;
  /** A larger set farther out. */
  mid(s: Site): void;
  /** Shapes for the skyline. */
  far(s: Site): void;
  /** Something that crosses the line, over it or under it. */
  crossing(s: Site): void;
  /** Something low on the floor under the line. */
  under(s: Site): void;
  /** Clouds, and what keeps them company. */
  sky(s: Site): void;
  /** What a landing pad stands on: `o` is its foot on the floor, `R` the pad's radius and `H` the column's height. */
  support(f: Form, o: V3, R: number, H: number, seed: number): void;
}

const sets = new Map<string, WorldSet>();

/** The sets of a Gauntlet world, built on first use. */
export function gauntletSet(id: GauntletWorldId): WorldSet {
  const mid = sceneryDetail() === 'mid', key = `${id}:${mid}`;
  let set = sets.get(key);
  if (!set) {
    set = id === 'meadow' ? meadowSet() : id === 'grove' ? groveSet() : id === 'jungle' ? jungleSet() : dreamSet();
    const far = mid ? MID_FAR[id] : undefined;
    if (far) set = { ...set, far };
    sets.set(key, set);
  }
  return set;
}

const MEADOW_WOODS: WoodsLook = { ...WOODS, bark: rgb(0xb07a44), barkLo: rgb(0x7a4e26), barkHi: rgb(0xd09a5a), leaf: rgb(0x3cc24a), leafHi: rgb(0x9be35a), leafLo: rgb(0x1f8a3c) };

/** Where every world's land begins and how it lies: the same in all four, so one world's land runs into the next. */
const LIE = { near: 215, wander: 90, width: 420, rise: 140, bank: 14 };

const lands = new Map<string, LandLook>();

/** The land beside the course in a Gauntlet world, with what grows on it built on first use. */
export function gauntletLand(id: GauntletWorldId): LandLook {
  const mid = sceneryDetail() === 'mid', key = `${id}:${mid}`;
  let land = lands.get(key);
  if (!land) {
    land = id === 'meadow' ? { ...LIE, chunk: MEADOW_CHUNK, plants: [farRound(MEADOW_WOODS, 1), farRound(MEADOW_WOODS, 2), farPine(MEADOW_WOODS, 3)], density: 0.6, size: [48, 104] }
      : id === 'grove' ? { ...LIE, chunk: GROVE_CHUNK, plants: [farPine(WOODS, 1), farPine(WOODS, 2), farPine(WOODS, 3), farRound(WOODS, 4)], density: 0.72, size: [50, 124] }
      : id === 'jungle' ? { ...LIE, chunk: JUNGLE_CHUNK, plants: [farPalm(JUNGLE_WOODS, 1), farPalm(JUNGLE_WOODS, 2), farRound(JUNGLE_WOODS, 3)], density: 0.66, size: [54, 118] }
      : { ...LIE, chunk: DREAM_CHUNK, plants: [farSweet(SWEET_LILAC, 1), farSweet(SWEET_SKY, 2), farSweet(SWEET_MINT, 3), farRound(DREAM_LILAC, 4), farRound(DREAM_SKY, 5)], density: 0.6, size: [50, 114] };
    if (mid) land = midRetroLand(id, land);
    lands.set(key, land);
  }
  return land;
}
