import * as THREE from 'three';
import type { RingsWorldTheme } from './rings-themes.ts';

/**
 * The Gauntlet's look: four platform-game worlds, five levels each, one turning into the next.
 *
 * The worlds are genre motifs, drawn from scratch: a meadow of giant mushrooms and coloured tubes, an
 * old grove round a great tree, a jungle of palms and earth towers, and a pastel dream of round
 * trees and stars. No character, logo or signature prop of any existing game is in them.
 */
export type GauntletWorldId = 'meadow' | 'grove' | 'jungle' | 'dream';

/** Colours of the pieces the car drives on, in the style of a toy construction kit: a bright top on a plain body. */
export interface PiecePalette {
  top: number;
  side: number;
  trim: number;
  panel: number;
  arrow: number;
}

/**
 * A world's paint for the hazards (the bars across a ring, the hammers, the fans). Their shapes are
 * the same in every world; their skin is the world's own. Every skin leads with red, the colour no
 * world's pieces or scenery wear, so a hazard reads as one wherever it stands: what changes is the
 * colour it is wound with, the fine line between the two, and how the paint shines.
 */
export interface HazardSkin {
  red: number;
  second: number;
  /** The fine line where the two colours meet; the second colour itself where there is none. */
  line: number;
  roughness: number;
  /** What the bars across a ring are in this world. None: the striped rod, as the hammers' handles are. */
  bar?: BarSkin;
}

/**
 * The bars that close part of a ring, as a thing of the world they stand in and not a rod in its
 * colours: a pipe with a collar at each end, a column of stone drums between two plinths, or a log
 * lashed with rope. `body` is most of it, `trim` its collars, joints or cut ends, `accent` the rest
 * (a pipe's seam, a column's moss, a log's rope).
 */
export interface BarSkin {
  shape: 'pipe' | 'column' | 'log';
  body: number;
  trim: number;
  accent: number;
  roughness: number;
}

export interface GauntletWorld {
  id: GauntletWorldId;
  theme: RingsWorldTheme;
  pieces: PiecePalette;
  hazard: HazardSkin;
}

export const LEVELS_PER_WORLD = 5;
/** The share of a world's last level over which it turns into the next one. */
const TRANSITION_FROM = 0.45;

const base = { id: 'gauntlet' as const, floorRoughness: 0.75, padRimEnd: 0xffd54f, ringCheckpoint: 0xffd54f, beacon: 0xffe066 };

export const GAUNTLET_WORLDS: readonly GauntletWorld[] = [
  {
    id: 'meadow',
    theme: {
      ...base,
      sky: 0x6fc3f7, fogNear: 220, fogFar: 900,
      floorColor: 0x4fae4a, floorEmissive: 0x0d2a0c, gridMain: 0x8fdc7a, gridSub: 0x3f9440,
      padStart: 0x3fa9f5, padBreak: 0x3fa9f5, padEnd: 0xf2c230, padRimStart: 0xffffff, padRimBreak: 0xffffff, padCol: 0x9aa3ad,
      ringNext: 0xffc61a, ringNextGlow: 0xfff0a8, ringUpcoming: 0xf4f8ff, ringUpcomingEmissive: 0x4a5560,
      ringPassed: 0x4fd36a, ringPassedEmissive: 0x0d3a18, pillar: 0x9aa3ad, guideLine: 0xffffff,
      particleColor: 0xffffff, particleRise: 0.25,
    },
    pieces: { top: 0x3fa9f5, side: 0xa3acb6, trim: 0xffffff, panel: 0x35506b, arrow: 0xffe066 },
    // A stick of rock: red wound with white, glossy.
    hazard: { red: 0xff3b30, second: 0xfff3e6, line: 0xfff3e6, roughness: 0.4, bar: { shape: 'pipe', body: 0x2bb24c, trim: 0x4fd66b, accent: 0x15702b, roughness: 0.28 } },
  },
  {
    id: 'grove',
    theme: {
      ...base,
      sky: 0x8fd4b4, fogNear: 180, fogFar: 760,
      floorColor: 0x2f7a3c, floorEmissive: 0x08200d, gridMain: 0x6cc47a, gridSub: 0x256a31,
      padStart: 0x2fb5a0, padBreak: 0x2fb5a0, padEnd: 0xf2c230, padRimStart: 0xeafff2, padRimBreak: 0xeafff2, padCol: 0x8f8676,
      ringNext: 0xb6ff4a, ringNextGlow: 0xeaffb0, ringUpcoming: 0xe8fff0, ringUpcomingEmissive: 0x3f5a48,
      ringPassed: 0x39c5a0, ringPassedEmissive: 0x0a3328, pillar: 0x8f8676, guideLine: 0xeaffd0,
      particleColor: 0xd8ffb0, particleRise: 0.5,
    },
    pieces: { top: 0x2fb5a0, side: 0x9a917f, trim: 0xeafff2, panel: 0x2e4a3c, arrow: 0xd6ff7a },
    // A painted post: red paint on pale oak, a dark groove between, matt like old wood.
    hazard: { red: 0xe5352b, second: 0xc08a48, line: 0x3a2414, roughness: 0.78, bar: { shape: 'column', body: 0xc4beae, trim: 0x8c8678, accent: 0x7c9a52, roughness: 0.92 } },
  },
  {
    id: 'jungle',
    theme: {
      ...base,
      sky: 0xf6c56f, fogNear: 180, fogFar: 760,
      floorColor: 0x2f6a2c, floorEmissive: 0x0c1f08, gridMain: 0x86b84a, gridSub: 0x2a5a24,
      padStart: 0x6fbf3b, padBreak: 0x6fbf3b, padEnd: 0xf2c230, padRimStart: 0xfff3c4, padRimBreak: 0xfff3c4, padCol: 0x8b5a2b,
      ringNext: 0xffe14a, ringNextGlow: 0xfff6b8, ringUpcoming: 0xfff3d6, ringUpcomingEmissive: 0x5a4a2c,
      ringPassed: 0x6fd06a, ringPassedEmissive: 0x12381a, pillar: 0x8b5a2b, guideLine: 0xfff3c4,
      particleColor: 0xfff0a0, particleRise: -0.4,
    },
    pieces: { top: 0x6fbf3b, side: 0x9a6532, trim: 0xfff3c4, panel: 0x4a3420, arrow: 0xffe14a },
    // A coral snake: red and black bands with a yellow ring between.
    hazard: { red: 0xff3b30, second: 0x1e1712, line: 0xffd23a, roughness: 0.55, bar: { shape: 'log', body: 0x8a5a2e, trim: 0xe0bd86, accent: 0xd9c693, roughness: 0.88 } },
  },
  {
    id: 'dream',
    theme: {
      ...base,
      sky: 0xf7a9d6, fogNear: 200, fogFar: 820,
      floorColor: 0xf4b6dc, floorEmissive: 0x3a1c30, gridMain: 0xfff0fa, gridSub: 0xe894c6,
      padStart: 0x9c8cff, padBreak: 0x9c8cff, padEnd: 0xf2c230, padRimStart: 0xffffff, padRimBreak: 0xffffff, padCol: 0xfff0d6,
      ringNext: 0xfff06a, ringNextGlow: 0xfffbd0, ringUpcoming: 0xffffff, ringUpcomingEmissive: 0x6a5a78,
      ringPassed: 0x7ad8ff, ringPassedEmissive: 0x143a4c, pillar: 0xfff0d6, guideLine: 0xffffff,
      particleColor: 0xfffbd0, particleRise: 0.6,
    },
    pieces: { top: 0x9c8cff, side: 0xfff0d6, trim: 0xffffff, panel: 0x5a4a8a, arrow: 0xfff06a },
    // A boiled sweet: red and mint with a white line between, the glossiest of the four.
    hazard: { red: 0xff3b4e, second: 0x9ff2dc, line: 0xffffff, roughness: 0.3 },
  },
];

/** Which world a Gauntlet level belongs to: 0..3. */
export function worldIndexOf(levelNumber: number): number {
  return Math.max(0, Math.min(GAUNTLET_WORLDS.length - 1, Math.floor((levelNumber - 1) / LEVELS_PER_WORLD)));
}

/**
 * The two worlds at `progress` (0 at a level's start, 1 at its end) and how far the first has turned
 * into the second. Only a world's last level turns; the last world has nowhere to go.
 */
export function worldMixAt(levelNumber: number, progress: number): { from: GauntletWorld; to: GauntletWorld; k: number } {
  const i = worldIndexOf(levelNumber);
  const from = GAUNTLET_WORLDS[i];
  const last = levelNumber % LEVELS_PER_WORLD === 0 && i < GAUNTLET_WORLDS.length - 1;
  if (!last || progress <= TRANSITION_FROM) return { from, to: from, k: 0 };
  const t = Math.min(1, (progress - TRANSITION_FROM) / (1 - TRANSITION_FROM));
  return { from, to: GAUNTLET_WORLDS[i + 1], k: t * t * (3 - 2 * t) };
}

/** The world a thing at `progress` through a level is built in: across a transition the choice leans with `roll` (0..1). */
export function worldAt(levelNumber: number, progress: number, roll = 0.5): GauntletWorld {
  const m = worldMixAt(levelNumber, progress);
  return roll < m.k ? m.to : m.from;
}

const a = new THREE.Color();
const b = new THREE.Color();

/** Sky, fog and ground at `progress` through a level, blended across a transition. Writes into `out`. */
export function atmosphereAt(
  levelNumber: number,
  progress: number,
  out: { sky: THREE.Color; floor: THREE.Color; floorEmissive: THREE.Color; particle: THREE.Color; fogNear: number; fogFar: number },
): void {
  const { from, to, k } = worldMixAt(levelNumber, progress);
  const f = from.theme, t = to.theme;
  out.sky.copy(a.setHex(f.sky)).lerp(b.setHex(t.sky), k);
  out.floor.copy(a.setHex(f.floorColor)).lerp(b.setHex(t.floorColor), k);
  out.floorEmissive.copy(a.setHex(f.floorEmissive)).lerp(b.setHex(t.floorEmissive), k);
  out.particle.copy(a.setHex(f.particleColor)).lerp(b.setHex(t.particleColor), k);
  out.fogNear = f.fogNear + (t.fogNear - f.fogNear) * k;
  out.fogFar = f.fogFar + (t.fogFar - f.fogFar) * k;
}
