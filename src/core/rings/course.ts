import { RAD, type Vec3 } from '../math.ts';
import { Rng } from '../rng.ts';
import { FLIGHT, PLATFORM_GEOM, RING_GEOM, RING_SCALES, type GeneratedRingsMapId, type RingsMapId } from './constants.ts';
import { buildGauntletCourse } from './gauntlet.ts';
import type { Hazard } from './hazards.ts';
import type { Surface } from './surfaces.ts';

export type RingPatternKind =
  | 'straight'
  | 'climb'
  | 's_curve'
  | 'spiral'
  | 'wide_arc'
  | 'zigzag'
  | 'dive'
  | 'slalom'
  | 'shrinking'
  | 'chimney'
  | 'rollercoaster'
  | 'gauntlet';

export interface RingPlatform {
  kind: 'start' | 'break' | 'checkpoint';
  center: Vec3;
  surfaceY: number;
  halfWidth: number;
  halfLength: number;
  yawDeg: number;
  /**
   * For a pad inside a Gauntlet level: how many of the level's rings come before it. Landing on it
   * with one of them not passed makes no checkpoint (see `RingsSim.noteCheckpoint`).
   */
  ringsBefore?: number;
}

export interface RingGate {
  index: number;
  level: number;
  center: Vec3;
  normal: Vec3;
  radius: number;
  isCheckpoint: boolean;
  hasPillar: boolean;
}

export interface IceObstacle {
  base: Vec3;
  height: number;
  baseRadius: number;
  /** When true, descends downward from `base` (ceiling/canopy) instead of rising from the floor. */
  hanging?: boolean;
}

export interface WorldProp {
  pos: Vec3;
  radius: number;
  height: number;
  yaw: number;
  /** Deterministic variant selector (0..1) for themed world props (palms, pines, boulders, peaks). */
  variant: number;
  /** When true, anchors at `pos[1]` overhead and hangs downward (stalactites, jungle canopy vines). */
  hanging?: boolean;
}

export interface RingsLevel {
  mapId: RingsMapId;
  number: number;
  id: string;
  patternKind: RingPatternKind;
  title: { en: string; es: string };
  spawnPos: Vec3;
  spawnYawDeg: number;
  startPlatform: RingPlatform;
  endPlatform: RingPlatform;
  platforms: readonly RingPlatform[];
  rings: RingGate[];
  beaconPos: Vec3;
  obstacles: IceObstacle[];
  /** Slabs to drive on or bounce off: walls, ceilings, ramps, tubes, panels (see surfaces.ts). Empty on the generated maps. */
  surfaces: readonly Surface[];
  /** Beams, hammers and rotors that end the attempt on contact (see hazards.ts). Empty on the generated maps. */
  hazards: readonly Hazard[];
  /** Environmental landmarks placed safely clear of platforms & rings (rendered via InstancedMesh). */
  props: WorldProp[];
  /** Alias preserved for backwards compatibility. */
  icebergs: WorldProp[];
}

interface LevelBlueprint {
  id: string;
  patternKind: RingPatternKind;
  en: string;
  es: string;
  count: number;
  /** The level's base distance from one ring to the next, along the ground. */
  spacing: number;
  /**
   * Opens or closes the path by stretch: the factor on `spacing` for the gap that leads to ring `i`
   * (1 when absent). A level flows when its open stretches are longer than its technical ones.
   * The take-off to ring 0 and the ring that follows a break pad keep their own fixed distances.
   */
  gap?: (i: number, n: number) => number;
  startY: number;
  scaleStart: number;
  scaleEnd: number;
  /**
   * Generates each ring's heading delta (`turnDeg`) and vertical step (`dy`),
   * optionally using `n` (ring count) for multi-phase trajectories.
   */
  pattern: (i: number, n: number) => { turnDeg: number; dy: number };
  /**
   * For a level whose pattern reverses its turn from ring to ring. The level's open stretches
   * (a `gap` of `OPEN_STRETCH` or more) then fly curves instead: arcs of three to five rings that
   * ease in and out, the one against the other, with this many degrees at the sharpest ring of
   * an arc. The sign is the side of the first arc. The pattern is kept on the
   * tight stretches, where the rings stand as close as they always did, so the level has zones of
   * zigzag and zones that flow. See `sweepSteps`.
   */
  sweep?: number;
  spires?: number;
  /** Ring indices after which a floating mid-course break/rest platform is placed. */
  breakAfter?: readonly number[];
}

/**
 * A `gap` written as stretches: `[fromRing, factor]` pairs in ring order. The gap that leads to a
 * ring takes the factor of the last pair at or before it, and 1 before the first pair.
 * `stretches([1, 1.25], [6, 1], [11, 1.2])` flies open to ring 5, tight from 6 to 10, open again from 11.
 */
export function stretches(...parts: readonly (readonly [fromRing: number, factor: number])[]): (i: number) => number {
  return (i) => {
    let factor = 1;
    for (const [from, f] of parts) {
      if (i < from) break;
      factor = f;
    }
    return factor;
  };
}

/** A gap this much longer than the level's `spacing` is an open stretch: the car arrives fast, so the line must not reverse there. */
export const OPEN_STRETCH = 1.12;

/**
 * The steps a level with a `sweep` flies on its open stretches, by ring; a ring on a tight stretch,
 * or of a level with no `sweep`, has none and takes its pattern's step.
 *
 * Every unbroken run of open gaps is cut into arcs of about four rings. An arc turns one way, by a
 * half sine that peaks at `sweep` degrees in its middle. Each arc turns back toward the heading the
 * pattern would have had there, so the arcs come the one against the other and the level ends
 * heading about where its zigzag did.
 *
 * The climb is the pattern's. Where it changes sign against the ring before or the ring after, it
 * is eased over the three (1-2-1): a climb that alternates from ring to ring levels out, and a hill
 * keeps its shape.
 */
function sweepSteps(bp: LevelBlueprint): readonly ({ turnDeg: number; dy: number } | null)[] {
  const n = bp.count;
  const steps: ({ turnDeg: number; dy: number } | null)[] = Array.from({ length: n }, () => null);
  if (bp.sweep === undefined) return steps;
  const peak = Math.abs(bp.sweep);
  const afterPad = new Set((bp.breakAfter ?? []).map((ring) => ring + 1));
  const open = (i: number) => i > 0 && i < n && !afterPad.has(i) && (bp.gap?.(i, n) ?? 1) >= OPEN_STRETCH;
  const dyAt = (i: number) => bp.pattern(Math.max(1, Math.min(n - 1, i)), n).dy;
  /** Degrees the level has turned more than its pattern would have, so far. */
  let drift = 0;
  for (let from = 1; from < n; from++) {
    if (!open(from)) continue;
    let to = from;
    while (open(to + 1)) to++;
    const length = to - from + 1;
    const arcs = Math.max(1, Math.round(length / 4));
    let ring = from;
    for (let a = 0; a < arcs; a++) {
      // The run's rings are shared out evenly, the longer arcs first.
      const arcLength = Math.floor(length / arcs) + (a < length % arcs ? 1 : 0);
      const side = Math.abs(drift) < 1e-9 ? Math.sign(bp.sweep) || 1 : -Math.sign(drift);
      for (let j = 0; j < arcLength; j++, ring++) {
        const before = dyAt(ring - 1), here = dyAt(ring), after = dyAt(ring + 1);
        const turnDeg = side * peak * Math.sin((Math.PI * (j + 0.5)) / arcLength);
        steps[ring] = { turnDeg, dy: here * before < 0 || here * after < 0 ? (before + 2 * here + after) / 4 : here };
        drift += turnDeg - bp.pattern(ring, n).turnDeg;
      }
    }
    from = to;
  }
  return steps;
}

// ---------- TIER 1: BEACH (Warmup / Wide Tropical Lagoon, kept 6-9 rings/level, 0.85x -> 0.50x) ----------
const BEACH_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'b01', patternKind: 'straight', en: 'Sunny Shore', es: 'Costa Soleada', count: 6, spacing: 62, startY: 20, scaleStart: 0.85, scaleEnd: 0.82, gap: stretches([1, 1.2], [4, 1.08]), pattern: (i) => ({ turnDeg: i < 2 ? 0 : 6, dy: 1.5 }) },
  { id: 'b02', patternKind: 'wide_arc', en: 'Lagoon Curve', es: 'Curva de la Laguna', count: 6, spacing: 64, startY: 22, scaleStart: 0.82, scaleEnd: 0.78, gap: stretches([1, 1.06], [3, 1.23]), pattern: () => ({ turnDeg: 14, dy: 2.0 }) },
  { id: 'b03', patternKind: 'climb', en: 'Palm Breeze', es: 'Brisa de Palmeras', count: 7, spacing: 62, startY: 20, scaleStart: 0.80, scaleEnd: 0.74, gap: stretches([1, 1.24], [4, 1.06]), pattern: () => ({ turnDeg: -10, dy: 5.5 }) },
  { id: 'b04', patternKind: 's_curve', en: 'Coral S-Bend', es: 'Curva de Coral', count: 7, spacing: 64, startY: 42, scaleStart: 0.78, scaleEnd: 0.72, gap: stretches([1, 1.08], [3, 1.24], [5, 1.08]), pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 2) * 18, dy: -2.0 }) },
  { id: 'b05', patternKind: 'wide_arc', en: 'Tide Swell', es: 'Oleaje Suave', count: 7, spacing: 66, startY: 32, scaleStart: 0.76, scaleEnd: 0.72, gap: stretches([1, 1.05], [3, 1.2]), pattern: (i) => ({ turnDeg: 12, dy: Math.sin(i * 1.1) * 5.5 }) },
  { id: 'b06', patternKind: 'spiral', en: 'Lighthouse Loop', es: 'Vuelta del Faro', count: 7, spacing: 60, startY: 30, scaleStart: 0.74, scaleEnd: 0.70, gap: stretches([1, 1.08], [3, 1.26], [5, 1.08]), pattern: () => ({ turnDeg: 22, dy: 2.5 }) },
  { id: 'b07', patternKind: 'dive', en: 'Pelican Glide', es: 'Planeo Pelícano', count: 7, spacing: 66, startY: 74, scaleStart: 0.74, scaleEnd: 0.68, gap: stretches([1, 1.19], [3, 1.08], [5, 1.19]), pattern: (i) => ({ turnDeg: i < 3 ? -12 : 12, dy: -7.0 }) },
  { id: 'b08', patternKind: 'zigzag', en: 'Sandbar Switch', es: 'Banco de Arena', count: 7, spacing: 64, startY: 28, scaleStart: 0.72, scaleEnd: 0.66, gap: stretches([1, 1.24], [3, 1.08]), pattern: (i) => ({ turnDeg: i % 2 === 0 ? 22 : -22, dy: 3.0 }) },
  { id: 'b09', patternKind: 'slalom', en: 'Sea Stacks', es: 'Rocas del Mar', count: 7, spacing: 64, startY: 32, scaleStart: 0.70, scaleEnd: 0.65, gap: stretches([1, 1.06], [3, 1.24], [5, 1.06]), pattern: (i) => ({ turnDeg: i % 2 === 0 ? 16 : -14, dy: 1.5 }), spires: 2 },
  { id: 'b10', patternKind: 'climb', en: 'Trade Winds', es: 'Vientos Alisios', count: 8, spacing: 62, startY: 22, scaleStart: 0.68, scaleEnd: 0.64, gap: stretches([1, 1.06], [3, 1.22]), pattern: () => ({ turnDeg: 16, dy: 7.0 }) },
  { id: 'b11', patternKind: 's_curve', en: 'Atoll Drift', es: 'Deriva del Atolón', count: 8, spacing: 64, startY: 46, scaleStart: 0.66, scaleEnd: 0.62, gap: stretches([1, 1.22], [3, 1.04], [5, 1.2]), pattern: (i) => ({ turnDeg: Math.cos(i * 0.9) * 20, dy: -2.5 }) },
  { id: 'b12', patternKind: 'wide_arc', en: 'Horizon Sweep', es: 'Barrido al Horizonte', count: 8, spacing: 72, startY: 40, scaleStart: 0.66, scaleEnd: 0.60, gap: stretches([1, 1.11], [6, 1.08]), pattern: () => ({ turnDeg: -19, dy: 2.0 }) },
  { id: 'b13', patternKind: 'dive', en: 'Surf Drop', es: 'Bajada de Ola', count: 8, spacing: 66, startY: 84, scaleStart: 0.64, scaleEnd: 0.60, gap: stretches([1, 1.06], [3, 1.2], [6, 1.06]), pattern: (i) => ({ turnDeg: i % 2 === 0 ? 15 : -12, dy: -8.0 }), spires: 2 },
  { id: 'b14', patternKind: 'spiral', en: 'Shell Helix', es: 'Caracol Marino', count: 8, spacing: 58, startY: 32, scaleStart: 0.62, scaleEnd: 0.58, gap: stretches([1, 1.08], [5, 1.28]), pattern: () => ({ turnDeg: -25, dy: 4.0 }) },
  { id: 'b15', patternKind: 'zigzag', en: 'Reef Slalom', es: 'Slalom del Arrecife', count: 8, spacing: 62, startY: 30, scaleStart: 0.60, scaleEnd: 0.56, gap: stretches([1, 1.28], [3, 1.08]), pattern: (i) => ({ turnDeg: i % 2 === 0 ? 25 : -25, dy: 2.0 }), spires: 3 },
  { id: 'b16', patternKind: 'shrinking', en: 'Narrow Cove', es: 'Cala Estrecha', count: 8, spacing: 62, startY: 34, scaleStart: 0.64, scaleEnd: 0.52, gap: stretches([1, 1.26], [4, 1.06]), pattern: (i) => ({ turnDeg: -14 + (i % 3) * 10, dy: 3.0 }) },
  { id: 'b17', patternKind: 'climb', en: 'Cliffside Rise', es: 'Subida del Acantilado', count: 8, spacing: 60, startY: 24, scaleStart: 0.58, scaleEnd: 0.54, gap: stretches([1, 1.07], [3, 1.25], [6, 1.07]), pattern: () => ({ turnDeg: 20, dy: 8.0 }), spires: 2 },
  { id: 'b18', patternKind: 's_curve', en: 'Sunset Run', es: 'Ruta del Atardecer', count: 8, spacing: 64, startY: 56, scaleStart: 0.56, scaleEnd: 0.52, gap: stretches([1, 1.2], [4, 1.05], [6, 1.22]), pattern: (i) => ({ turnDeg: Math.sin(i * 1.0) * 24, dy: -3.5 }), spires: 3 },
  { id: 'b19', patternKind: 'spiral', en: 'Tropical Vortex', es: 'Vórtice Tropical', count: 9, spacing: 58, startY: 34, scaleStart: 0.55, scaleEnd: 0.50, gap: stretches([1, 1.07], [3, 1.28], [5, 1.07]), pattern: () => ({ turnDeg: 27, dy: 3.5 }), spires: 3 },
  { id: 'b20', patternKind: 'climb', en: 'Paradise Summit', es: 'Cumbre Paraíso', count: 9, spacing: 60, startY: 24, scaleStart: 0.56, scaleEnd: 0.52, gap: stretches([1, 1.08], [3, 1.3], [5, 1.08]), pattern: () => ({ turnDeg: -22, dy: 9.0 }), spires: 3 },
];

// ---------- TIER 2: ICE (Standard / Glacier Expedition, 15 rings/level, 0.70x -> 0.31x, 20 original patterns) ----------
const ICE_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'i01', patternKind: 'straight', en: 'Glacier Runway', es: 'Pista Glacial', count: 15, spacing: 60, gap: stretches([1, 1.25], [9, 1.15], [12, 1.08]), startY: 22, scaleStart: RING_SCALES.large, scaleEnd: 0.64, pattern: (i) => ({ turnDeg: i < 3 ? 0 : i < 9 ? 5 : -4, dy: i < 8 ? 2.5 : 1.0 }) },
  { id: 'i02', patternKind: 'climb', en: 'Snowdrift Stairway', es: 'Escalera de Nieve', count: 15, spacing: 58, gap: stretches([1, 1.05], [5, 1.22], [11, 1.08]), startY: 20, scaleStart: 0.68, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: i % 3 === 0 ? -12 : -5, dy: i % 2 === 0 ? 7.5 : 2.0 }) },
  { id: 'i03', patternKind: 's_curve', en: 'Frozen Fjord', es: 'Fiordo Helado', count: 15, spacing: 60, gap: stretches([1, 1.25], [7, 1.04], [11, 1.18]), startY: 56, scaleStart: RING_SCALES.standard, scaleEnd: 0.50, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 2.5) * 22, dy: i < 7 ? -3.0 : 2.5 }) },
  { id: 'i04', patternKind: 'spiral', en: 'Arctic Carousel', es: 'Carrusel Ártico', count: 15, spacing: 56, gap: stretches([1, 1.2], [6, 1.08], [10, 1.21]), startY: 24, scaleStart: RING_SCALES.standard, scaleEnd: 0.49, pattern: () => ({ turnDeg: 26, dy: 7.0 }) },
  { id: 'i05', patternKind: 'wide_arc', en: 'Iceberg Horizon', es: 'Horizonte de Icebergs', count: 15, spacing: 70, gap: stretches([1, 1.13], [6, 1.05], [9, 1.135]), startY: 38, scaleStart: 0.66, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: i < 7 ? -14 : 11, dy: Math.sin(i * 0.6) * 5.0 }) },
  { id: 'i06', patternKind: 'zigzag', en: 'Frostbite Switch', es: 'Quiebre Escarcha', count: 15, spacing: 58, gap: stretches([1, 1.06], [10, 1.24]), startY: 30, scaleStart: RING_SCALES.standard, scaleEnd: 0.48, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 30 : -28, dy: i < 10 ? 3.5 : -2.0 }) },
  { id: 'i07', patternKind: 'climb', en: 'Mount Kronovi Ridge', es: 'Cresta Kronovi', count: 15, spacing: 56, gap: stretches([1, 1.06], [6, 1.2]), startY: 22, scaleStart: 0.51, scaleEnd: 0.47, pattern: (i) => ({ turnDeg: -22 - (i % 3) * 3, dy: 8.5 }) },
  { id: 'i08', patternKind: 'dive', en: 'Crevasse Plunge', es: 'Caída a la Grieta', count: 15, spacing: 60, gap: stretches([1, 1.22], [6, 1.06], [9, 1.22]), startY: 168, scaleStart: 0.52, scaleEnd: 0.47, pattern: (i) => ({ turnDeg: i < 7 ? 16 : -17, dy: -9.5 }) },
  { id: 'i09', patternKind: 'slalom', en: 'Tundra Boulders', es: 'Bloques de Tundra', count: 15, spacing: 60, gap: stretches([1, 1.06], [6, 1.23], [11, 1.06]), startY: 44, scaleStart: 0.50, scaleEnd: 0.46, pattern: (i) => ({ turnDeg: i % 3 === 0 ? 24 : -13, dy: Math.cos(i * 0.75) * 5.5 }), spires: 6 },
  { id: 'i10', patternKind: 'slalom', en: 'Icicle Horns', es: 'Cuernos de Carámbano', count: 15, spacing: 58, gap: stretches([1, 1.05], [6, 1.23], [11, 1.07]), startY: 42, scaleStart: 0.49, scaleEnd: 0.45, pattern: (i) => ({ turnDeg: Math.sin(i * 0.85) * 28, dy: i < 8 ? -2.0 : 3.5 }), spires: 8 },
  { id: 'i11', patternKind: 'climb', en: 'Blizzard Ascent', es: 'Ascenso Ventisca', count: 15, spacing: 54, gap: stretches([1, 1.23], [8, 1.08]), startY: 24, scaleStart: 0.47, scaleEnd: 0.43, pattern: (i) => ({ turnDeg: i % 4 < 2 ? 18 : -14, dy: 6.0 }) },
  { id: 'i12', patternKind: 's_curve', en: 'Aurora Crest', es: 'Cumbre Aurora', count: 15, spacing: 60, gap: stretches([1, 1.07], [7, 1.23]), startY: 46, scaleStart: 0.46, scaleEnd: 0.42, pattern: (i, n) => ({ turnDeg: Math.cos((i / n) * Math.PI * 3) * 22, dy: i < 7 ? 7.5 : -6.5 }), spires: 5 },
  { id: 'i13', patternKind: 'dive', en: 'Permafrost Slide', es: 'Tobogán Permafrost', count: 15, spacing: 58, gap: stretches([1, 1.24], [6, 1.07]), startY: 138, scaleStart: 0.45, scaleEnd: RING_SCALES.tight, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -29 : 23, dy: -7.5 }), spires: 6 },
  { id: 'i14', patternKind: 'slalom', en: 'Glacial Needle', es: 'Aguja Glacial', count: 15, spacing: 56, gap: stretches([1, 1.06], [8, 1.25], [12, 1.06]), startY: 38, scaleStart: 0.42, scaleEnd: RING_SCALES.tight, pattern: (i) => ({ turnDeg: Math.sin(i * 1.05) * 25, dy: Math.sin(i * 0.7) * 4.5 }), spires: 7 },
  { id: 'i15', patternKind: 'slalom', en: 'Crystal Spike Run', es: 'Carrera de Cristales', count: 15, spacing: 58, gap: stretches([1, 1.22], [6, 1.06]), startY: 26, scaleStart: 0.42, scaleEnd: 0.38, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 25 : -25, dy: i % 3 === 0 ? 4.5 : -1.5 }), spires: 9 },
  { id: 'i16', patternKind: 'shrinking', en: 'Shrinking Frost', es: 'Escarcha Menguante', count: 15, spacing: 56, gap: stretches([1, 1.25], [5, 1.18], [10, 1.04]), startY: 36, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.tiny, pattern: (i) => ({ turnDeg: i < 5 ? -16 : i < 10 ? 18 : -14, dy: 3.5 }) },
  { id: 'i17', patternKind: 'dive', en: 'Ice Shelf Ledge', es: 'Cornisa Polar', count: 15, spacing: 58, gap: stretches([1, 1.25], [6, 1.2], [11, 1.06]), startY: 132, scaleStart: RING_SCALES.tight, scaleEnd: 0.36, pattern: (i) => ({ turnDeg: i < 6 ? 24 : i < 11 ? -20 : 18, dy: -6.5 }), spires: 6 },
  { id: 'i18', patternKind: 'zigzag', en: 'Subzero Slalom', es: 'Slalom Bajo Cero', count: 15, spacing: 56, gap: stretches([1, 1.06], [5, 1.23], [10, 1.08]), startY: 64, scaleStart: 0.38, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: Math.cos(i * 0.9) * 32, dy: i % 2 === 0 ? -3.5 : 2.0 }), spires: 7 },
  { id: 'i19', patternKind: 'shrinking', en: 'Polar Gauntlet', es: 'Pasillo Polar', count: 15, spacing: 55, gap: stretches([1, 1.24], [7, 1.06]), startY: 42, scaleStart: 0.37, scaleEnd: RING_SCALES.tiny, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 31 : -27, dy: Math.sin(i * 0.9) * 5.0 }), spires: 8 },
  { id: 'i20', patternKind: 'climb', en: 'Summit of Ice', es: 'Cima del Hielo', count: 15, spacing: 56, gap: stretches([1, 1.21], [9, 1.07]), startY: 26, scaleStart: RING_SCALES.tight, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: 25 + (i % 2) * 5, dy: 9.0 }), spires: 7 },
];

// ---------- TIER 3: FOREST (Hard / Technical Canopy & Redwoods, 20 rings/level, 0.58x -> 0.32x, 20 original patterns) ----------
const FOREST_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'f01', patternKind: 's_curve', en: 'Pine Trail', es: 'Sendero de Pinos', count: 20, spacing: 56, startY: 28, scaleStart: 0.58, scaleEnd: 0.52, gap: stretches([1, 1.05], [4, 1.26], [11, 1.05], [14, 1.25], [17, 1.07]), pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 4) * 24, dy: 2.0 }), spires: 5 },
  { id: 'f02', patternKind: 'slalom', en: 'Redwood Corridor', es: 'Corredor de Secuoyas', count: 20, spacing: 55, startY: 32, scaleStart: 0.56, scaleEnd: 0.50, gap: stretches([1, 1.25], [5, 1.04], [9, 1.24], [13, 1.04], [17, 1.25]), sweep: -18, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 27 : -25, dy: Math.sin(i * 0.5) * 3.5 }), spires: 9 },
  { id: 'f03', patternKind: 'climb', en: 'Canopy Break', es: 'Sobre las Copas', count: 20, spacing: 54, startY: 22, scaleStart: 0.54, scaleEnd: 0.48, gap: stretches([1, 1.22], [4, 1.05], [10, 1.24]), pattern: (i) => ({ turnDeg: i < 10 ? 22 : -18, dy: 7.5 }), spires: 6 },
  { id: 'f04', patternKind: 'dive', en: 'Moss Ravine', es: 'Barranco de Musgo', count: 20, spacing: 58, startY: 185, scaleStart: 0.54, scaleEnd: 0.47, gap: stretches([1, 1.22], [6, 1.06], [14, 1.24]), pattern: (i) => ({ turnDeg: i < 6 ? -24 : i < 14 ? 22 : -18, dy: -8.0 }), spires: 7 },
  { id: 'f05', patternKind: 'zigzag', en: 'Timber Switchback', es: 'Zigzag de Madera', count: 20, spacing: 54, startY: 36, scaleStart: 0.52, scaleEnd: 0.46, gap: stretches([1, 1.04], [10, 1.27], [16, 1.05]), sweep: -18, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 36 : -35, dy: i < 10 ? 4.0 : -1.5 }), spires: 8 },
  { id: 'f06', patternKind: 'spiral', en: 'Trunk Corkscrew', es: 'Espiral del Tronco', count: 20, spacing: 54, startY: 24, scaleStart: 0.50, scaleEnd: 0.45, gap: stretches([1, 1.26], [8, 1.05], [15, 1.2]), pattern: () => ({ turnDeg: -28, dy: 8.5 }), spires: 7 },
  { id: 'f07', patternKind: 'slalom', en: 'Fern Tunnel', es: 'Túnel de Helechos', count: 20, spacing: 53, startY: 26, scaleStart: 0.49, scaleEnd: 0.44, gap: stretches([1, 1.05], [5, 1.22], [10, 1.04], [14, 1.25]), pattern: (i) => ({ turnDeg: Math.cos(i * 0.95) * 30, dy: i % 4 < 2 ? 3.5 : -2.5 }), spires: 11 },
  { id: 'f08', patternKind: 's_curve', en: 'River Gorge', es: 'Cañón del Río', count: 20, spacing: 56, startY: 88, scaleStart: 0.48, scaleEnd: 0.43, gap: stretches([1, 1.25], [12, 1.05], [17, 1.2]), pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 5) * 32, dy: i < 12 ? -4.5 : 3.0 }), spires: 8 },
  { id: 'f09', patternKind: 'climb', en: 'Cedar Spire', es: 'Aguja de Cedro', count: 20, spacing: 52, startY: 22, scaleStart: 0.46, scaleEnd: 0.42, gap: stretches([1, 1.05], [6, 1.24], [10, 1.05], [14, 1.24], [17, 1.06]), pattern: (i) => ({ turnDeg: 29 + (i % 3) * 3, dy: 8.5 }), spires: 8 },
  { id: 'f10', patternKind: 'dive', en: 'Waterfall Plunge', es: 'Salto de Cascada', count: 20, spacing: 56, startY: 215, scaleStart: 0.46, scaleEnd: 0.41, gap: stretches([1, 1.21], [9, 1.06], [12, 1.22]), sweep: -18, pattern: (i) => ({ turnDeg: i % 3 === 0 ? 28 : -16, dy: -9.5 }), spires: 9 },
  { id: 'f11', patternKind: 'zigzag', en: 'Briar Maze', es: 'Laberinto de Zarzas', count: 20, spacing: 52, startY: 42, scaleStart: 0.44, scaleEnd: 0.40, gap: stretches([1, 1.24], [5, 1.04], [12, 1.26], [15, 1.04]), sweep: -18, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -38 : 37, dy: Math.sin(i * 0.7) * 5.0 }), spires: 10 },
  { id: 'f12', patternKind: 'slalom', en: 'Hollow Grove', es: 'Bosque Hueco', count: 20, spacing: 53, startY: 48, scaleStart: 0.43, scaleEnd: 0.39, gap: stretches([1, 1.22], [7, 1.05], [11, 1.24], [16, 1.06]), sweep: 18, pattern: (i) => ({ turnDeg: i % 4 === 0 ? 34 : i % 2 === 0 ? -24 : 14, dy: Math.cos(i * 0.65) * 4.5 }), spires: 12 },
  { id: 'f13', patternKind: 'spiral', en: 'Emerald Helix', es: 'Hélice Esmeralda', count: 20, spacing: 52, startY: 24, scaleStart: 0.42, scaleEnd: 0.38, gap: stretches([1, 1.07], [7, 1.17], [13, 1.26]), pattern: () => ({ turnDeg: 31, dy: 9.0 }), spires: 9 },
  { id: 'f14', patternKind: 'shrinking', en: 'Branch Needle', es: 'Aguja entre Ramas', count: 20, spacing: 53, startY: 44, scaleStart: 0.46, scaleEnd: 0.33, gap: stretches([1, 1.24], [5, 1.05], [10, 1.25], [16, 1.02]), sweep: 18, pattern: (i) => ({ turnDeg: Math.sin(i * 0.85) * 33, dy: i < 10 ? 4.0 : -2.0 }), spires: 9 },
  { id: 'f15', patternKind: 'dive', en: 'Twilight Drop', es: 'Caída del Ocaso', count: 20, spacing: 55, startY: 192, scaleStart: 0.40, scaleEnd: 0.36, gap: stretches([1, 1.07], [4, 1.25], [10, 1.07], [13, 1.25]), pattern: (i) => ({ turnDeg: i < 10 ? 24 : -26, dy: -8.0 }), spires: 10 },
  { id: 'f16', patternKind: 'slalom', en: 'Ancient Giants', es: 'Gigantes Ancestrales', count: 20, spacing: 53, startY: 32, scaleStart: 0.39, scaleEnd: 0.35, gap: stretches([1, 1.05], [7, 1.25], [10, 1.04], [15, 1.25]), sweep: 17, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 36 : -32, dy: i % 3 === 0 ? 5.5 : -2.0 }), spires: 13 },
  { id: 'f17', patternKind: 'zigzag', en: 'Canopy Snap', es: 'Quiebre del Dosel', count: 20, spacing: 52, startY: 56, scaleStart: 0.38, scaleEnd: 0.34, gap: stretches([1, 1.25], [6, 1.04], [15, 1.24]), sweep: 17, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -40 : 39, dy: i % 3 === 0 ? 6.5 : -4.0 }), spires: 10 },
  { id: 'f18', patternKind: 'spiral', en: 'Wildwood Vortex', es: 'Vórtice Silvestre', count: 20, spacing: 51, startY: 26, scaleStart: 0.37, scaleEnd: 0.33, gap: stretches([1, 1.26], [6, 1.16], [11, 1.04]), pattern: () => ({ turnDeg: -33, dy: 9.2 }), spires: 10 },
  { id: 'f19', patternKind: 'shrinking', en: 'Deep Thicket', es: 'Espesura Profunda', count: 20, spacing: 51, startY: 54, scaleStart: 0.38, scaleEnd: 0.32, gap: stretches([1, 1.06], [5, 1.24], [10, 1.04], [13, 1.2], [17, 1.02]), sweep: 17, pattern: (i) => ({ turnDeg: Math.cos(i * 0.9) * 37, dy: Math.sin(i * 1.1) * 6.0 }), spires: 11 },
  { id: 'f20', patternKind: 'climb', en: 'World Tree Crown', es: 'Corona del Árbol', count: 20, spacing: 52, startY: 22, scaleStart: 0.37, scaleEnd: 0.33, gap: stretches([1, 1.25], [4, 1.06], [8, 1.25], [12, 1.05], [16, 1.22]), pattern: (i) => ({ turnDeg: 27 + (i % 3) * 4, dy: 9.5 }), spires: 12 },
];

// ---------- TIER 4: FIRE (Expert / Volcanic Caldera & Obsidian, 25 rings/level, 0.50x -> 0.28x, 20 original patterns) ----------
const FIRE_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'v01', patternKind: 'climb', en: 'Ember Ignition', es: 'Ignición de Brasas', count: 25, spacing: 54, gap: stretches([1, 1.22], [9, 1.06], [13, 1.2]), startY: 24, scaleStart: 0.50, scaleEnd: 0.44, pattern: (i) => ({ turnDeg: i % 4 < 2 ? 18 : -16, dy: 5.5 }), spires: 8 },
  { id: 'v02', patternKind: 'slalom', en: 'Basalt Teeth', es: 'Dientes de Basalto', count: 25, spacing: 52, gap: stretches([1, 1.25], [6, 1.04], [12, 1.24], [17, 1.05]), startY: 30, scaleStart: 0.48, scaleEnd: 0.42, sweep: -18, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 35 : -33, dy: Math.sin(i * 0.55) * 4.5 }), spires: 12 },
  { id: 'v03', patternKind: 'chimney', en: 'Magma Chimney', es: 'Chimenea de Magma', count: 25, spacing: 50, gap: stretches([1, 1.27], [7, 1.07], [16, 1.25]), startY: 22, scaleStart: 0.46, scaleEnd: 0.41, pattern: () => ({ turnDeg: 32, dy: 10.0 }), spires: 10 },
  { id: 'v04', patternKind: 'dive', en: 'Caldera Plunge', es: 'Abismo de la Caldera', count: 25, spacing: 54, gap: stretches([1, 1.18], [8, 1.08], [12, 1.23]), startY: 255, scaleStart: 0.46, scaleEnd: 0.40, pattern: (i) => ({ turnDeg: i < 12 ? 25 : -27, dy: -9.2 }), spires: 11 },
  { id: 'v05', patternKind: 'zigzag', en: 'Scorched Hairpins', es: 'Horquillas Ardientes', count: 25, spacing: 51, gap: stretches([1, 1.05], [9, 1.28], [14, 1.05], [21, 1.24]), startY: 46, scaleStart: 0.44, scaleEnd: 0.39, sweep: -18, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 43 : -42, dy: i % 3 === 0 ? 6.0 : -2.5 }), spires: 12 },
  { id: 'v06', patternKind: 'spiral', en: 'Flame Cyclone', es: 'Ciclón de Fuego', count: 25, spacing: 50, gap: stretches([1, 1.06], [6, 1.24], [19, 1.06]), startY: 24, scaleStart: 0.43, scaleEnd: 0.38, pattern: () => ({ turnDeg: -34, dy: 9.8 }), spires: 11 },
  { id: 'v07', patternKind: 'slalom', en: 'Obsidian Gauntlet', es: 'Pasillo de Obsidiana', count: 25, spacing: 51, gap: stretches([1, 1.2], [5, 1.05], [9, 1.24], [15, 1.06], [20, 1.25]), startY: 28, scaleStart: 0.42, scaleEnd: 0.37, sweep: -18, pattern: (i) => ({ turnDeg: Math.sin(i * 0.95) * 38, dy: i % 2 === 0 ? 4.0 : -2.5 }), spires: 14 },
  { id: 'v08', patternKind: 's_curve', en: 'Lava Cascades', es: 'Cascadas de Lava', count: 25, spacing: 53, gap: stretches([1, 1.05], [5, 1.22], [8, 1.06], [14, 1.25], [21, 1.08]), startY: 130, scaleStart: 0.41, scaleEnd: 0.36, pattern: (i, n) => ({ turnDeg: Math.cos((i / n) * Math.PI * 6) * 36, dy: i < 14 ? -6.5 : 5.0 }), spires: 12 },
  { id: 'v09', patternKind: 'chimney', en: 'Thermal Updraft', es: 'Corriente Térmica', count: 25, spacing: 49, gap: stretches([1, 1.07], [9, 1.2], [17, 1.29]), startY: 22, scaleStart: 0.40, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: 35 + (i % 2) * 4, dy: 10.5 }), spires: 12 },
  { id: 'v10', patternKind: 'dive', en: 'Brimstone Drop', es: 'Caída de Azufre', count: 25, spacing: 53, gap: stretches([1, 1.18], [7, 1.24], [18, 1.06]), startY: 265, scaleStart: 0.39, scaleEnd: 0.35, sweep: 18, pattern: (i) => ({ turnDeg: i % 3 === 0 ? -34 : 19, dy: -9.6 }), spires: 13 },
  { id: 'v11', patternKind: 'shrinking', en: 'Eye of the Furnace', es: 'Ojo del Horno', count: 25, spacing: 51, gap: stretches([1, 1.25], [8, 1.08], [15, 1.24], [19, 1.03]), startY: 42, scaleStart: 0.43, scaleEnd: 0.30, sweep: 18, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 35 : -31, dy: i < 15 ? 4.5 : -3.0 }), spires: 12 },
  { id: 'v12', patternKind: 'zigzag', en: 'Cinder Snap', es: 'Chispazo Letal', count: 25, spacing: 50, gap: stretches([1, 1.24], [5, 1.04], [11, 1.22], [15, 1.04], [20, 1.22]), startY: 58, scaleStart: 0.38, scaleEnd: 0.33, sweep: -18, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 45 : -44, dy: Math.sin(i * 1.1) * 7.0 }), spires: 13 },
  { id: 'v13', patternKind: 'spiral', en: 'Molten Corkscrew', es: 'Tirabuzón Fundido', count: 25, spacing: 49, gap: stretches([1, 1.24], [11, 1.07], [18, 1.22]), startY: 24, scaleStart: 0.37, scaleEnd: 0.32, pattern: () => ({ turnDeg: 36, dy: 10.2 }), spires: 13 },
  { id: 'v14', patternKind: 'slalom', en: 'Pyroclast Field', es: 'Campo Piroclástico', count: 25, spacing: 51, gap: stretches([1, 1.05], [10, 1.22], [13, 1.06], [18, 1.24]), startY: 32, scaleStart: 0.36, scaleEnd: 0.31, sweep: 17, pattern: (i) => ({ turnDeg: Math.sin(i * 1.15) * 40, dy: i % 4 < 2 ? 5.5 : -4.0 }), spires: 15 },
  { id: 'v15', patternKind: 'dive', en: 'Crater Core', es: 'Núcleo del Cráter', count: 25, spacing: 53, gap: stretches([1, 1.23], [8, 1.06], [11, 1.26], [17, 1.08], [20, 1.22]), startY: 260, scaleStart: 0.35, scaleEnd: 0.30, pattern: (i) => ({ turnDeg: i < 8 ? -28 : i < 17 ? 30 : -26, dy: -9.4 }), spires: 14 },
  { id: 'v16', patternKind: 'shrinking', en: 'Razor Rings', es: 'Aros Cuchilla', count: 25, spacing: 50, gap: stretches([1, 1.06], [4, 1.24], [15, 1.05]), startY: 48, scaleStart: 0.37, scaleEnd: 0.28, sweep: 17, pattern: (i) => ({ turnDeg: i % 3 === 0 ? -32 : i % 3 === 1 ? 26 : 14, dy: Math.cos(i * 0.7) * 5.5 }), spires: 13 },
  { id: 'v17', patternKind: 'zigzag', en: 'Inferno Switch', es: 'Infierno en Zigzag', count: 25, spacing: 49, gap: stretches([1, 1.27], [7, 1.05], [13, 1.2], [17, 1.05]), startY: 66, scaleStart: 0.34, scaleEnd: 0.29, sweep: 17, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -46 : 45, dy: i % 2 === 0 ? -5.0 : 6.0 }), spires: 14 },
  { id: 'v18', patternKind: 'chimney', en: 'Volcano Throat', es: 'Garganta del Volcán', count: 25, spacing: 48, gap: stretches([1, 1.06], [5, 1.24], [12, 1.06], [16, 1.26]), startY: 22, scaleStart: 0.33, scaleEnd: 0.29, pattern: () => ({ turnDeg: -37, dy: 10.8 }), spires: 14 },
  { id: 'v19', patternKind: 'shrinking', en: 'Hellfire Needle', es: 'Aguja Infernal', count: 25, spacing: 49, gap: stretches([1, 1.07], [7, 1.27], [14, 1.05]), startY: 56, scaleStart: 0.33, scaleEnd: 0.28, sweep: 16, pattern: (i) => ({ turnDeg: Math.cos(i * 1.05) * 42, dy: Math.sin(i * 1.2) * 7.5 }), spires: 15 },
  { id: 'v20', patternKind: 'chimney', en: 'Crown of Fire', es: 'Corona de Fuego', count: 25, spacing: 49, gap: stretches([1, 1.24], [6, 1.06], [10, 1.22], [18, 1.07], [21, 1.27]), startY: 24, scaleStart: 0.32, scaleEnd: 0.28, pattern: (i) => ({ turnDeg: 33 + (i % 3) * 4, dy: 10.6 }), spires: 15 },
];

/** Reusable roller-coaster wave helper: dramatic sustained climbs and plunges paired with curved heading shifts. */
function coasterStep(
  i: number,
  n: number,
  waves: number,
  ampY: number,
  turnAmp: number,
  turnWaves: number,
  phaseY = 0,
  phaseT = 0,
  turnBias = 0,
): { turnDeg: number; dy: number } {
  const u = i / Math.max(1, n);
  return {
    turnDeg: turnBias + Math.sin(u * Math.PI * 2 * turnWaves + phaseT) * turnAmp,
    dy: Math.sin(u * Math.PI * 2 * waves + phaseY) * ampY,
  };
}

// ---------- TIER 5: CAVES (Master / Bioluminescent Caverns, 30 rings/level, roller-coaster hills, mid-level break pads, no poles) ----------
const CAVES_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'c01', patternKind: 'rollercoaster', en: 'Echo Mouth', es: 'Boca del Eco', count: 30, spacing: 52, gap: stretches([1, 1.19], [5, 1.05], [9, 1.19], [23, 1.05], [27, 1.19]), startY: 46, scaleStart: 0.45, scaleEnd: 0.39, pattern: (i, n) => coasterStep(i, n, 2.5, 13.5, 14, 1.5), spires: 14, breakAfter: [14] },
  { id: 'c02', patternKind: 'rollercoaster', en: 'Crystal Coaster', es: 'Montaña de Cristal', count: 30, spacing: 51, gap: stretches([1, 1.05], [6, 1.25], [9, 1.05], [12, 1.25], [19, 1.05], [26, 1.25]), startY: 54, scaleStart: 0.44, scaleEnd: 0.38, pattern: (i, n) => coasterStep(i, n, 3.0, 15.0, 18, 2.0, 0.4), spires: 15, breakAfter: [14] },
  { id: 'c03', patternKind: 's_curve', en: 'Stalactite Vault', es: 'Bóveda de Estalactitas', count: 30, spacing: 51, gap: stretches([1, 1.22], [15, 1.05], [23, 1.22], [27, 1.05]), startY: 62, scaleStart: 0.43, scaleEnd: 0.37, pattern: (i, n) => coasterStep(i, n, 2.5, 14.5, 24, 3.0, Math.PI * 0.4, 0.5), spires: 15, breakAfter: [14] },
  { id: 'c04', patternKind: 'dive', en: 'Subterranean Plunge', es: 'Abismo Subterráneo', count: 30, spacing: 52, gap: stretches([1, 1.19], [11, 1.05], [15, 1.19], [26, 1.05]), startY: 138, scaleStart: 0.42, scaleEnd: 0.37, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 4) * 20, dy: i < 8 ? -13.5 : i < 16 ? 12.5 : i < 23 ? -12.0 : 11.5 }), spires: 15, breakAfter: [14] },
  { id: 'c05', patternKind: 'rollercoaster', en: 'Amethyst Ridges', es: 'Crestas Amatista', count: 30, spacing: 50, gap: stretches([1, 1.06], [5, 1.24], [12, 1.05], [15, 1.04], [19, 1.24], [26, 1.05]), startY: 48, scaleStart: 0.41, scaleEnd: 0.36, pattern: (i, n) => coasterStep(i, n, 3.5, 16.0, 20, 2.5, 0, 1.1), spires: 16, breakAfter: [14] },
  { id: 'c06', patternKind: 'slalom', en: 'Glowcap Corridor', es: 'Pasillo de Hongos', count: 30, spacing: 50, gap: stretches([1, 1.26], [4, 1.05], [12, 1.26], [19, 1.05], [22, 1.26], [25, 1.05]), startY: 52, scaleStart: 0.40, scaleEnd: 0.35, sweep: -18, pattern: (i, n) => ({ turnDeg: (i % 2 === 0 ? 28 : -26) + Math.sin((i / n) * Math.PI * 2) * 8, dy: Math.sin((i / n) * Math.PI * 6) * 13.5 }), spires: 17, breakAfter: [14] },
  { id: 'c07', patternKind: 'rollercoaster', en: 'Grotto Camelback', es: 'Lomas de la Gruta', count: 30, spacing: 50, gap: stretches([1, 1.21], [7, 1.05], [14, 1.21], [20, 1.05], [27, 1.21]), startY: 44, scaleStart: 0.40, scaleEnd: 0.34, pattern: (i, n) => coasterStep(i, n, 4.0, 16.5, 16, 2.0, 0.2, 0.8), spires: 16, breakAfter: [9, 19] },
  { id: 'c08', patternKind: 'wide_arc', en: 'Echoing Chasm', es: 'Sima Resonante', count: 30, spacing: 52, gap: stretches([1, 1.19], [5, 1.06], [8, 1.19], [15, 1.05], [19, 1.19]), startY: 70, scaleStart: 0.39, scaleEnd: 0.34, pattern: (i, n) => coasterStep(i, n, 2.5, 15.5, 15, 1.5, Math.PI, 0, i < 15 ? 9 : -9), spires: 16, breakAfter: [14] },
  { id: 'c09', patternKind: 'zigzag', en: 'Quartz Switchback', es: 'Zigzag de Cuarzo', count: 30, spacing: 49, gap: stretches([1, 1.27], [4, 1.05], [7, 1.27], [10, 1.05], [19, 1.27], [23, 1.05]), startY: 58, scaleStart: 0.38, scaleEnd: 0.33, sweep: -18, pattern: (i, n) => ({ turnDeg: i % 2 === 0 ? 34 : -33, dy: Math.sin((i / n) * Math.PI * 5 + 0.6) * 14.5 }), spires: 17, breakAfter: [14] },
  { id: 'c10', patternKind: 'rollercoaster', en: 'Deep Mine Track', es: 'Vía de la Mina', count: 30, spacing: 50, gap: stretches([1, 1.23], [6, 1.05], [14, 1.24], [20, 1.06], [24, 1.23]), startY: 46, scaleStart: 0.38, scaleEnd: 0.33, pattern: (i, n) => coasterStep(i, n, 3.0, 17.5, 22, 3.0, 0.3, 0.2), spires: 17, breakAfter: [9, 19] },
  { id: 'c11', patternKind: 'climb', en: 'Spire Escalator', es: 'Ascenso de Agujas', count: 30, spacing: 49, gap: stretches([1, 1.22], [6, 1.05], [10, 1.23], [15, 1.22], [21, 1.05], [26, 1.22]), startY: 36, scaleStart: 0.37, scaleEnd: 0.32, pattern: (i, n) => ({ turnDeg: Math.cos((i / n) * Math.PI * 4) * 24, dy: i % 6 < 4 ? 13.0 : -14.5 }), spires: 17, breakAfter: [14] },
  { id: 'c12', patternKind: 'dive', en: 'Abyssal Roller', es: 'Caída Abisal', count: 30, spacing: 51, gap: stretches([1, 1.2], [7, 1.05], [15, 1.2], [20, 1.05], [23, 1.2]), startY: 144, scaleStart: 0.36, scaleEnd: 0.32, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 5) * 25, dy: i < 7 ? -15.0 : i < 14 ? 13.5 : i < 21 ? -14.0 : 12.5 }), spires: 18, breakAfter: [14] },
  { id: 'c13', patternKind: 's_curve', en: 'Cavern Serpent', es: 'Serpiente de Cueva', count: 30, spacing: 49, gap: stretches([1, 1.05], [5, 1.25], [12, 1.05], [22, 1.25]), startY: 56, scaleStart: 0.36, scaleEnd: 0.31, pattern: (i, n) => coasterStep(i, n, 3.5, 15.5, 29, 3.5, 0.8, 0.4), spires: 18, breakAfter: [14] },
  { id: 'c14', patternKind: 'shrinking', en: 'Geode Tunnel', es: 'Túnel de Geoda', count: 30, spacing: 49, gap: stretches([1, 1.22], [12, 1.05], [15, 1.22], [19, 1.05]), startY: 52, scaleStart: 0.39, scaleEnd: 0.285, pattern: (i, n) => coasterStep(i, n, 3.0, 15.0, 24, 2.5, 0.5, 1.0), spires: 18, breakAfter: [14] },
  { id: 'c15', patternKind: 'slalom', en: 'Fossil Slalom', es: 'Slalom Fósil', count: 30, spacing: 49, gap: stretches([1, 1.05], [4, 1.27], [7, 1.05], [14, 1.27], [17, 1.05], [24, 1.26]), startY: 60, scaleStart: 0.35, scaleEnd: 0.30, sweep: -17, pattern: (i, n) => ({ turnDeg: Math.sin(i * 1.05) * 32, dy: Math.cos((i / n) * Math.PI * 6) * 14.5 }), spires: 19, breakAfter: [9, 19] },
  { id: 'c16', patternKind: 'rollercoaster', en: 'Phantom Rails', es: 'Rieles Fantasma', count: 30, spacing: 49, gap: stretches([1, 1.21], [10, 1.05], [15, 1.21], [27, 1.05]), startY: 48, scaleStart: 0.34, scaleEnd: 0.295, pattern: (i, n) => coasterStep(i, n, 4.0, 17.5, 25, 3.0, 0.1, 0.7), spires: 18, breakAfter: [14] },
  { id: 'c17', patternKind: 'zigzag', en: 'Obsidian Rift', es: 'Grieta de Obsidiana', count: 30, spacing: 48, gap: stretches([1, 1.23], [4, 1.04], [10, 1.24], [15, 1.04], [19, 1.24], [26, 1.04]), startY: 64, scaleStart: 0.33, scaleEnd: 0.29, sweep: -17, pattern: (i, n) => ({ turnDeg: i % 2 === 0 ? -38 : 37, dy: Math.sin((i / n) * Math.PI * 7) * 15.5 }), spires: 19, breakAfter: [14] },
  { id: 'c18', patternKind: 'rollercoaster', en: 'Luminous Chute', es: 'Tobogán Luminoso', count: 30, spacing: 49, gap: stretches([1, 1.05], [7, 1.23], [14, 1.05], [17, 1.23], [27, 1.05]), startY: 96, scaleStart: 0.33, scaleEnd: 0.285, pattern: (i, n) => coasterStep(i, n, 3.5, 18.0, 27, 4.0, Math.PI * 0.65, 0.3), spires: 19, breakAfter: [9, 19] },
  { id: 'c19', patternKind: 'shrinking', en: 'Prism Gauntlet', es: 'Pasillo del Prisma', count: 30, spacing: 48, gap: stretches([1, 1.25], [4, 1.05], [9, 1.25], [15, 1.05], [19, 1.25], [22, 1.04]), startY: 54, scaleStart: 0.33, scaleEnd: 0.278, pattern: (i, n) => coasterStep(i, n, 4.0, 16.5, 30, 3.5, 0.4, 1.3), spires: 20, breakAfter: [14] },
  { id: 'c20', patternKind: 'rollercoaster', en: 'Heart of the Cavern', es: 'Corazón de la Caverna', count: 30, spacing: 49, gap: stretches([1, 1.22], [14, 1.05], [17, 1.22], [27, 1.05]), startY: 52, scaleStart: 0.31, scaleEnd: 0.275, pattern: (i, n) => coasterStep(i, n, 4.5, 18.5, 28, 3.5, 0, 0.6), spires: 20, breakAfter: [9, 19] },
];

// ---------- TIER 6: JUNGLE (Legend / Hanging Canopy Gauntlet, 35 rings/level, roller-coaster waves, break pads, hanging foliage, no poles) ----------
const JUNGLE_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'j01', patternKind: 'rollercoaster', en: 'Canopy Entrance', es: 'Entrada del Dosel', count: 35, spacing: 51, gap: stretches([1, 1.21], [5, 1.04], [8, 1.25], [13, 1.05], [16, 1.24], [21, 1.05], [25, 1.22]), startY: 50, scaleStart: 0.41, scaleEnd: 0.35, pattern: (i, n) => coasterStep(i, n, 3.0, 14.5, 16, 2.0, 0.2), spires: 18, breakAfter: [11, 22] },
  { id: 'j02', patternKind: 'rollercoaster', en: 'Vine Coaster', es: 'Montaña de Lianas', count: 35, spacing: 50, gap: stretches([1, 1.06], [6, 1.25], [10, 1.04], [16, 1.22], [19, 1.05], [24, 1.24], [31, 1.06]), startY: 56, scaleStart: 0.40, scaleEnd: 0.34, pattern: (i, n) => coasterStep(i, n, 3.5, 16.0, 20, 2.5, 0.5, 0.4), spires: 19, breakAfter: [11, 22] },
  { id: 'j03', patternKind: 's_curve', en: 'Hanging Gardens', es: 'Jardines Colgantes', count: 35, spacing: 50, gap: stretches([1, 1.22], [4, 1.05], [12, 1.25], [16, 1.06], [22, 1.23], [28, 1.05], [31, 1.22]), startY: 62, scaleStart: 0.39, scaleEnd: 0.335, pattern: (i, n) => coasterStep(i, n, 3.0, 15.5, 25, 3.5, 0.9, 0.2), spires: 19, breakAfter: [17] },
  { id: 'j04', patternKind: 'dive', en: 'Emerald Plunge', es: 'Caída Esmeralda', count: 35, spacing: 51, gap: stretches([1, 1.2], [5, 1.05], [8, 1.24], [14, 1.06], [17, 1.25], [23, 1.04], [27, 1.22]), startY: 96, scaleStart: 0.385, scaleEnd: 0.33, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 5) * 22, dy: i < 6 ? -10.5 : i < 15 ? 14.5 : i < 25 ? -13.5 : 13.0 }), spires: 19, breakAfter: [11, 22] },
  { id: 'j05', patternKind: 'slalom', en: 'Liana Slalom', es: 'Slalom de Lianas', count: 35, spacing: 49, gap: stretches([1, 1.05], [6, 1.22], [10, 1.04], [16, 1.2], [20, 1.05], [26, 1.23]), startY: 52, scaleStart: 0.38, scaleEnd: 0.325, sweep: 18, pattern: (i, n) => ({ turnDeg: (i % 2 === 0 ? 30 : -28) + Math.cos((i / n) * Math.PI * 3) * 8, dy: Math.sin((i / n) * Math.PI * 7) * 14.5 }), spires: 20, breakAfter: [11, 22] },
  { id: 'j06', patternKind: 'rollercoaster', en: 'Orchid Swell', es: 'Oleaje de Orquídeas', count: 35, spacing: 50, gap: stretches([1, 1.06], [4, 1.24], [7, 1.04], [13, 1.23], [19, 1.05], [22, 1.21], [31, 1.07]), startY: 48, scaleStart: 0.37, scaleEnd: 0.32, pattern: (i, n) => coasterStep(i, n, 4.0, 17.0, 21, 3.0, 0.1, 1.0), spires: 20, breakAfter: [11, 22] },
  { id: 'j07', patternKind: 'wide_arc', en: 'Monsoon Canopy', es: 'Dosel del Monzón', count: 35, spacing: 51, gap: stretches([1, 1.19], [6, 1.05], [9, 1.22], [13, 1.06], [16, 1.21], [30, 1.05]), startY: 74, scaleStart: 0.365, scaleEnd: 0.315, pattern: (i, n) => coasterStep(i, n, 3.5, 16.0, 18, 2.0, Math.PI * 0.8, 0, i < 17 ? -8 : 8), spires: 20, breakAfter: [17] },
  { id: 'j08', patternKind: 'zigzag', en: 'Fern Switchback', es: 'Zigzag de Helechos', count: 35, spacing: 49, gap: stretches([1, 1.19], [5, 1.04], [8, 1.21], [11, 1.05], [15, 1.2], [24, 1.04], [28, 1.19]), startY: 58, scaleStart: 0.36, scaleEnd: 0.31, sweep: -18, pattern: (i, n) => ({ turnDeg: i % 2 === 0 ? 35 : -34, dy: Math.sin((i / n) * Math.PI * 6 + 0.4) * 15.5 }), spires: 21, breakAfter: [11, 22] },
  { id: 'j09', patternKind: 'rollercoaster', en: 'Treetop Whip', es: 'Látigo de Copas', count: 35, spacing: 49, gap: stretches([1, 1.22], [6, 1.05], [9, 1.24], [14, 1.04], [18, 1.25], [24, 1.06], [29, 1.21]), startY: 50, scaleStart: 0.355, scaleEnd: 0.305, pattern: (i, n) => coasterStep(i, n, 4.5, 17.5, 24, 3.5, 0.3, 0.7), spires: 21, breakAfter: [11, 22] },
  { id: 'j10', patternKind: 'climb', en: 'Banyan Ascent', es: 'Ascenso del Baniano', count: 35, spacing: 49, gap: stretches([1, 1.05], [5, 1.2], [9, 1.06], [13, 1.19], [22, 1.04], [27, 1.22]), startY: 38, scaleStart: 0.35, scaleEnd: 0.30, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 5) * 26, dy: i % 7 < 4 ? 14.0 : -14.5 }), spires: 21, breakAfter: [11, 22] },
  { id: 'j11', patternKind: 'dive', en: 'Waterfall Cascade', es: 'Cascada Selvática', count: 35, spacing: 50, gap: stretches([1, 1.24], [7, 1.05], [10, 1.21], [15, 1.04], [18, 1.23], [25, 1.06], [28, 1.22]), startY: 152, scaleStart: 0.345, scaleEnd: 0.298, pattern: (i, n) => ({ turnDeg: Math.cos((i / n) * Math.PI * 6) * 26, dy: i < 8 ? -16.0 : i < 16 ? 14.0 : i < 25 ? -14.5 : 13.5 }), spires: 22, breakAfter: [11, 22] },
  { id: 'j12', patternKind: 's_curve', en: 'Serpent Vines', es: 'Bejucos Serpiente', count: 35, spacing: 49, gap: stretches([1, 1.18], [5, 1.05], [8, 1.22], [14, 1.04], [19, 1.2], [24, 1.05], [28, 1.21]), startY: 56, scaleStart: 0.34, scaleEnd: 0.295, pattern: (i, n) => coasterStep(i, n, 4.0, 16.5, 31, 4.0, 0.7, 0.5), spires: 22, breakAfter: [17] },
  { id: 'j13', patternKind: 'slalom', en: 'Root Curtain', es: 'Cortina de Raíces', count: 35, spacing: 49, gap: stretches([1, 1.04], [4, 1.21], [9, 1.05], [13, 1.22], [19, 1.06], [25, 1.2], [31, 1.04]), startY: 60, scaleStart: 0.335, scaleEnd: 0.292, sweep: -17, pattern: (i, n) => ({ turnDeg: Math.sin(i * 1.1) * 33, dy: Math.cos((i / n) * Math.PI * 8) * 15.5 }), spires: 23, breakAfter: [11, 22] },
  { id: 'j14', patternKind: 'shrinking', en: 'Strangler Thread', es: 'Hilo Estrangulador', count: 35, spacing: 48, gap: stretches([1, 1.23], [5, 1.06], [8, 1.24], [15, 1.04], [18, 1.22], [27, 1.03]), startY: 54, scaleStart: 0.365, scaleEnd: 0.28, pattern: (i, n) => coasterStep(i, n, 3.5, 16.0, 27, 3.5, 0.4, 1.1), spires: 22, breakAfter: [11, 22] },
  { id: 'j15', patternKind: 'rollercoaster', en: 'Jaguar Ridge', es: 'Cresta del Jaguar', count: 35, spacing: 49, gap: stretches([1, 1.05], [4, 1.21], [9, 1.04], [15, 1.22], [21, 1.06], [26, 1.23], [32, 1.04]), startY: 48, scaleStart: 0.325, scaleEnd: 0.285, pattern: (i, n) => coasterStep(i, n, 5.0, 18.0, 26, 4.0, 0.2, 0.3), spires: 23, breakAfter: [11, 22] },
  { id: 'j16', patternKind: 'zigzag', en: 'Thorn Snaps', es: 'Quiebres de Espina', count: 35, spacing: 48, gap: stretches([1, 1.05], [5, 1.2], [9, 1.04], [14, 1.21], [21, 1.06], [27, 1.18]), startY: 66, scaleStart: 0.32, scaleEnd: 0.282, sweep: 17, pattern: (i, n) => ({ turnDeg: i % 2 === 0 ? -39 : 38, dy: Math.sin((i / n) * Math.PI * 8 + 0.5) * 16.0 }), spires: 23, breakAfter: [11, 22] },
  { id: 'j17', patternKind: 'rollercoaster', en: 'Sky Canopy Drop', es: 'Descenso del Dosel', count: 35, spacing: 49, gap: stretches([1, 1.2], [5, 1.05], [9, 1.23], [14, 1.04], [17, 1.21], [26, 1.06], [29, 1.22]), startY: 112, scaleStart: 0.315, scaleEnd: 0.278, pattern: (i, n) => coasterStep(i, n, 4.5, 18.5, 29, 4.5, Math.PI * 0.7, 0.8), spires: 23, breakAfter: [11, 22] },
  { id: 'j18', patternKind: 'slalom', en: 'Epiphyte Maze', es: 'Laberinto Aéreo', count: 35, spacing: 48, gap: stretches([1, 1.19], [6, 1.04], [13, 1.2], [19, 1.05], [25, 1.21], [31, 1.03]), startY: 58, scaleStart: 0.31, scaleEnd: 0.276, sweep: -16, pattern: (i, n) => ({ turnDeg: Math.cos(i * 1.15) * 35, dy: Math.sin((i / n) * Math.PI * 9) * 16.5 }), spires: 24, breakAfter: [11, 22] },
  { id: 'j19', patternKind: 'shrinking', en: 'Golden Canopy', es: 'Dosel Dorado', count: 35, spacing: 48, gap: stretches([1, 1.05], [4, 1.24], [10, 1.04], [15, 1.22], [21, 1.06], [26, 1.2], [31, 1.02]), startY: 54, scaleStart: 0.31, scaleEnd: 0.273, pattern: (i, n) => coasterStep(i, n, 4.5, 17.5, 32, 4.0, 0.6, 1.4), spires: 24, breakAfter: [11, 22] },
  { id: 'j20', patternKind: 'rollercoaster', en: 'Crown of the Jungle', es: 'Corona de la Jungla', count: 35, spacing: 49, gap: stretches([1, 1.18], [5, 1.04], [9, 1.2], [15, 1.05], [21, 1.19], [30, 1.03]), startY: 56, scaleStart: 0.295, scaleEnd: 0.272, pattern: (i, n) => coasterStep(i, n, 5.0, 19.0, 30, 4.5, 0.1, 0.9), spires: 24, breakAfter: [11, 22] },
];

const MAP_BLUEPRINTS: Record<GeneratedRingsMapId, readonly LevelBlueprint[]> = {
  beach: BEACH_BLUEPRINTS,
  ice: ICE_BLUEPRINTS,
  forest: FOREST_BLUEPRINTS,
  fire: FIRE_BLUEPRINTS,
  caves: CAVES_BLUEPRINTS,
  jungle: JUNGLE_BLUEPRINTS,
};

const MAP_SEED_BASE: Record<GeneratedRingsMapId, number> = {
  beach: 0xbeac0000,
  ice: 0x1ce00000,
  forest: 0xf02e0000,
  fire: 0xf12e0000,
  caves: 0xca7e0000,
  jungle: 0x10610000,
};

function normalize3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function dist2DSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax, abz = bz - az;
  const ab2 = abx * abx + abz * abz;
  if (ab2 < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / ab2));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function buildLevel(mapId: GeneratedRingsMapId, bp: LevelBlueprint, index: number): RingsLevel {
  const levelNum = index + 1;
  const rng = new Rng(MAP_SEED_BASE[mapId] + levelNum * 7919);

  const startSurfaceY = bp.startY;
  const startPlatform: RingPlatform = {
    kind: 'start',
    center: [0, startSurfaceY, 0],
    surfaceY: startSurfaceY,
    halfWidth: PLATFORM_GEOM.startHalfWidth,
    halfLength: PLATFORM_GEOM.startHalfLength,
    yawDeg: 0,
  };
  const spawnPos: Vec3 = [0, startSurfaceY + FLIGHT.carRestHeight, -10];

  let cx = 0;
  let cy = startSurfaceY + 8;
  let cz = PLATFORM_GEOM.startHalfLength;
  let headingDeg = 0;

  const centers: Vec3[] = [];
  const radii: number[] = [];
  const breakPlatforms: RingPlatform[] = [];
  const breakAfterSet = new Set<number>(bp.breakAfter ?? []);
  const breakByRing = new Map<number, RingPlatform>();
  const isCoasterWorld = mapId === 'caves' || mapId === 'jungle';
  const sweeps = sweepSteps(bp);

  for (let i = 0; i < bp.count; i++) {
    const t = bp.count > 1 ? i / (bp.count - 1) : 0;
    const scale = bp.scaleStart + (bp.scaleEnd - bp.scaleStart) * t;
    const radius = RING_GEOM.baseRadius * scale;

    if (i > 0 && breakAfterSet.has(i - 1)) {
      const hr = headingDeg * RAD;
      const ux = -Math.sin(hr);
      const uz = Math.cos(hr);
      const prevR = radii[i - 1];
      const nearGap = Math.max(12, prevR + 2);
      const halfWidth = PLATFORM_GEOM.breakHalfWidth;
      const halfLength = PLATFORM_GEOM.breakHalfLength;
      const centerDist = nearGap + halfLength;
      const surfaceY = Math.max(RING_GEOM.waterY + 10, cy - 8);
      const platCenter: Vec3 = [cx + ux * centerDist, surfaceY, cz + uz * centerDist];
      const plat: RingPlatform = {
        kind: 'break',
        center: platCenter,
        surfaceY,
        halfWidth,
        halfLength,
        yawDeg: Math.atan2(-ux, uz) / RAD,
      };
      breakPlatforms.push(plat);
      breakByRing.set(i - 1, plat);

      // Launch ring cleanly ahead of the break platform's front edge
      cx = platCenter[0] + ux * (halfLength + 46);
      cy = surfaceY + 10;
      cz = platCenter[2] + uz * (halfLength + 46);
      centers.push([cx, cy, cz]);
      radii.push(radius);
      continue;
    }

    const step = sweeps[i] ?? bp.pattern(i, bp.count);
    if (i > 0) headingDeg += step.turnDeg;
    const hr = headingDeg * RAD;
    const dist = i === 0 ? 44 : bp.spacing * (bp.gap?.(i, bp.count) ?? 1);
    const dx = -Math.sin(hr) * dist;
    const dz = Math.cos(hr) * dist;
    const dy = i === 0 ? Math.max(-2, Math.min(6, step.dy * 0.5)) : step.dy;
    const floorClear = isCoasterWorld ? 20 : 14;

    cx += dx;
    cy = Math.max(RING_GEOM.waterY + floorClear, cy + dy);
    cz += dz;

    centers.push([cx, cy, cz]);
    radii.push(radius);
  }

  const rings: RingGate[] = centers.map((center, i) => {
    const breakBefore = i > 0 ? breakByRing.get(i - 1) : undefined;
    const breakHere = breakByRing.get(i);
    let prev: Vec3;
    if (i === 0) {
      prev = [0, startSurfaceY + 4, PLATFORM_GEOM.startHalfLength];
    } else if (breakBefore) {
      const br = breakBefore.yawDeg * RAD;
      prev = [
        breakBefore.center[0] - Math.sin(br) * breakBefore.halfLength,
        breakBefore.surfaceY + 4,
        breakBefore.center[2] + Math.cos(br) * breakBefore.halfLength,
      ];
    } else {
      prev = centers[i - 1];
    }
    const next = i + 1 < centers.length ? centers[i + 1] : null;
    const inVec = normalize3([center[0] - prev[0], center[1] - prev[1], center[2] - prev[2]]);
    let normal: Vec3;
    if (breakHere) {
      // Align exit ring before a break pad straight along the pad centerline for smooth landing or flyover
      const br = breakHere.yawDeg * RAD;
      normal = normalize3([-Math.sin(br), 0, Math.cos(br)]);
    } else if (next) {
      const outVec = normalize3([next[0] - center[0], next[1] - center[1], next[2] - center[2]]);
      normal = normalize3([inVec[0] + outVec[0], inVec[1] + outVec[1], inVec[2] + outVec[2]]);
    } else {
      normal = inVec;
    }
    return {
      index: i,
      level: levelNum,
      center,
      normal,
      radius: radii[i],
      isCheckpoint: i === centers.length - 1,
      hasPillar: !isCoasterWorld && center[1] < 65,
    };
  });

  const last = rings[rings.length - 1];
  const hx = last.normal[0];
  const hz = last.normal[2];
  const hlen = Math.hypot(hx, hz) || 1;
  const ux = hx / hlen;
  const uz = hz / hlen;
  const endYawDeg = Math.atan2(-ux, uz) / RAD;
  const endSurfaceY = Math.max(RING_GEOM.waterY + 8, last.center[1] - 8);
  const halfWidth = PLATFORM_GEOM.endHalfWidth;
  let halfLength = PLATFORM_GEOM.endHalfLength;
  const nearGap = Math.max(12, last.radius + 2);
  let centerDist = nearGap + halfLength;
  // A tight spiral can curl back into a long deck. Shorten it until the deck is clear of earlier rings.
  const padHitsRing = (dist: number, len: number) => {
    const pcx = last.center[0] + ux * dist;
    const pcz = last.center[2] + uz * dist;
    const px = -uz;
    const pz = ux;
    for (let i = 0; i < rings.length - 1; i++) {
      const r = rings[i];
      if (r.center[1] - r.radius > endSurfaceY + 12) continue;
      const dx = r.center[0] - pcx;
      const dz = r.center[2] - pcz;
      const lx = dx * px + dz * pz;
      const lz = dx * ux + dz * uz;
      const qx = Math.max(-halfWidth, Math.min(halfWidth, lx));
      const qz = Math.max(-len, Math.min(len, lz));
      const ex = lx - qx;
      const ez = lz - qz;
      if (ex * ex + ez * ez < (r.radius + 3) * (r.radius + 3)) return true;
    }
    return false;
  };
  while (halfLength > 24 && padHitsRing(centerDist, halfLength)) {
    halfLength -= 2;
    centerDist = nearGap + halfLength;
  }
  const endCenter: Vec3 = [
    last.center[0] + ux * centerDist,
    endSurfaceY,
    last.center[2] + uz * centerDist,
  ];
  const endPlatform: RingPlatform = {
    kind: 'checkpoint',
    center: endCenter,
    surfaceY: endSurfaceY,
    halfWidth,
    halfLength,
    yawDeg: endYawDeg,
  };
  const platforms: readonly RingPlatform[] = [startPlatform, ...breakPlatforms, endPlatform];
  const beaconPos: Vec3 = [endCenter[0], endSurfaceY + 11, endCenter[2]];

  // Themed spire / trunk / stalactite / hanging-vine obstacles placed cleanly off platforms, takeoff, rings, and flight corridors
  const obstacles: IceObstacle[] = [];
  const spireCount = bp.spires ?? 0;
  const platClearances = platforms.map((pl) => ({
    x: pl.center[0],
    z: pl.center[2],
    clearR: Math.hypot(pl.halfWidth, pl.halfLength) + 12,
  }));
  const takeoffSegments: readonly [Vec3, Vec3][] = [
    [spawnPos, rings[0].center],
    ...Array.from(breakByRing.entries())
      .filter(([idx]) => idx + 1 < rings.length)
      .map(([idx, pl]): [Vec3, Vec3] => [pl.center, rings[idx + 1].center]),
  ];

  for (let s = 0; s < spireCount; s++) {
    const segIdx = Math.min(rings.length - 2, Math.max(1, Math.floor(((s + 0.5) / spireCount) * (rings.length - 1))));
    const a = rings[segIdx];
    const b = rings[segIdx + 1];
    const mid: Vec3 = [(a.center[0] + b.center[0]) * 0.5, (a.center[1] + b.center[1]) * 0.5, (a.center[2] + b.center[2]) * 0.5];
    const px = -a.normal[2], pz = a.normal[0];
    const pl = Math.hypot(px, pz) || 1;
    // Caves mixes stalactites & stalagmites (~50/50); Jungle is predominantly hanging plants from above (~80%)
    const hanging = mapId === 'jungle' ? s % 5 !== 0 : mapId === 'caves' ? s % 2 === 1 : false;
    const baseRadius = hanging
      ? (mapId === 'jungle' ? 5.0 + rng.range(0, 2.6) : 5.2 + rng.range(0, 2.8))
      : (mapId === 'forest' || mapId === 'jungle' ? 4.4 + rng.range(0, 2.2) : 5.2 + rng.range(0, 3.0));
    const segTopY = Math.max(a.center[1], b.center[1]);
    const segLowY = Math.min(a.center[1], b.center[1]);
    const topY = hanging ? segTopY + 52 + rng.range(10, 26) : 0;
    const height = hanging
      ? Math.max(40, topY - Math.max(RING_GEOM.waterY + 12, segLowY - 12 - rng.range(0, 8)))
      : mid[1] + 18 + rng.range(0, 16);
    const offset = Math.max(a.radius * 1.25, baseRadius + 11.5);
    const preferred = s % 2 === 0 ? 1 : -1;

    // Try preferred side first, then opposite side (keeps obstacles outside tight spirals/platforms)
    for (const side of [preferred, -preferred] as const) {
      const ox = mid[0] + (px / pl) * side * offset;
      const oz = mid[2] + (pz / pl) * side * offset;

      // 1. Never intersect any platform (start, break, or finish) or any takeoff runway
      let clear = platClearances.every((pc) => Math.hypot(ox - pc.x, oz - pc.z) >= pc.clearR + baseRadius);
      if (clear) {
        for (const [sa, sb] of takeoffSegments) {
          if (dist2DSegment(ox, oz, sa[0], sa[2], sb[0], sb[2]) < baseRadius + 14) { clear = false; break; }
        }
      }

      // 2. Never intrude into any ring opening
      if (clear) {
        for (const r of rings) {
          if (Math.hypot(ox - r.center[0], oz - r.center[2]) < r.radius + baseRadius + 4) { clear = false; break; }
        }
      }

      // 3. Never pierce through any flight corridor segment (crucial for multi-loop chimneys & spirals!)
      if (clear) {
        for (let k = 0; k < rings.length - 1; k++) {
          const r0 = rings[k], r1 = rings[k + 1];
          if (hanging) {
            const maxSegY = Math.max(r0.center[1], r1.center[1]) + Math.max(r0.radius, r1.radius) * 0.5;
            if (maxSegY < topY - height - 8) continue;
          } else {
            const minSegY = Math.min(r0.center[1], r1.center[1]) - Math.max(r0.radius, r1.radius) * 0.5;
            if (minSegY > height + 8) continue;
          }
          if (dist2DSegment(ox, oz, r0.center[0], r0.center[2], r1.center[0], r1.center[2]) < baseRadius + 9.0) {
            clear = false;
            break;
          }
        }
      }

      if (clear) {
        obstacles.push(
          hanging
            ? { base: [ox, topY, oz], height, baseRadius, hanging: true }
            : { base: [ox, RING_GEOM.waterY, oz], height, baseRadius },
        );
        break;
      }
    }
  }

  // Distribute instanced scenic landmarks evenly along the full span, well clear of camera follow radius
  const propTarget =
    mapId === 'jungle' ? 28
      : mapId === 'caves' ? 44
        : mapId === 'forest' ? 64
          : mapId === 'fire' ? 54
            : mapId === 'ice' ? 44
              : 38;
  const props: WorldProp[] = [];
  const propPlatClear = platforms.map((pl) => ({
    x: pl.center[0],
    z: pl.center[2],
    clearR: pl.kind === 'start' ? 78 : Math.hypot(pl.halfWidth, pl.halfLength) + 16,
  }));
  for (let k = 0; k < propTarget; k++) {
    const anchor = rings[Math.floor((k / propTarget) * rings.length)].center;
    const ang = rng.range(0, Math.PI * 2);
    const dist = mapId === 'jungle' ? rng.range(108, 320) : rng.range(92, 320);
    const ix = anchor[0] + Math.cos(ang) * dist;
    const iz = anchor[2] + Math.sin(ang) * dist;
    let clear = propPlatClear.every((pc) => Math.hypot(ix - pc.x, iz - pc.z) > pc.clearR);
    if (clear) {
      for (const r of rings) {
        if (Math.hypot(ix - r.center[0], iz - r.center[2]) < r.radius + 56) { clear = false; break; }
      }
    }
    if (!clear) continue;
    props.push({
      pos: [ix, RING_GEOM.waterY - 1.5, iz],
      radius: rng.range(14, 48),
      height: mapId === 'jungle' ? rng.range(18, 66) : rng.range(20, 92),
      yaw: rng.range(0, Math.PI * 2),
      variant: rng.next(),
    });
  }

  // Overhead hanging scenery for Caves (stalactite ceiling ribs) and Jungle (dense hanging vines & canopy chandeliers)
  const ceilingTarget = mapId === 'jungle' ? 72 : mapId === 'caves' ? 44 : 0;
  for (let k = 0; k < ceilingTarget; k++) {
    const anchor = rings[Math.floor((k / ceilingTarget) * rings.length)].center;
    const overheadArch = k % 3 === 0;
    const ang = rng.range(0, Math.PI * 2);
    const dist = overheadArch ? rng.range(8, 125) : rng.range(72, 260);
    const ix = anchor[0] + Math.cos(ang) * dist;
    const iz = anchor[2] + Math.sin(ang) * dist;
    const radius = overheadArch ? rng.range(24, 52) : rng.range(16, 44);
    const height = overheadArch ? rng.range(36, 68) : rng.range(42, 96);

    if (overheadArch) {
      // Positioned high above the local flight corridor so players soar beneath overhanging cavern ceilings / jungle canopy
      let maxNearY = anchor[1];
      for (const r of rings) {
        if (Math.hypot(ix - r.center[0], iz - r.center[2]) < radius + r.radius + 26) {
          maxNearY = Math.max(maxNearY, r.center[1] + r.radius);
        }
      }
      for (const pl of platforms) {
        if (Math.hypot(ix - pl.center[0], iz - pl.center[2]) < radius + Math.hypot(pl.halfWidth, pl.halfLength) + 20) {
          maxNearY = Math.max(maxNearY, pl.surfaceY + 24);
        }
      }
      const topY = maxNearY + height + rng.range(36, 62);
      props.push({
        pos: [ix, topY, iz],
        radius,
        height,
        yaw: rng.range(0, Math.PI * 2),
        variant: rng.next(),
        hanging: true,
      });
    } else {
      // Flanking hanging curtains / stalactites clear of rings and platforms horizontally
      let clear = propPlatClear.every((pc) => Math.hypot(ix - pc.x, iz - pc.z) > pc.clearR);
      if (clear) {
        for (const r of rings) {
          if (Math.hypot(ix - r.center[0], iz - r.center[2]) < r.radius + 46) { clear = false; break; }
        }
      }
      if (!clear) continue;
      const topY = anchor[1] + rng.range(64, 128);
      props.push({
        pos: [ix, topY, iz],
        radius,
        height,
        yaw: rng.range(0, Math.PI * 2),
        variant: rng.next(),
        hanging: true,
      });
    }
  }

  return {
    mapId,
    number: levelNum,
    id: bp.id,
    patternKind: bp.patternKind,
    title: { en: bp.en, es: bp.es },
    spawnPos,
    spawnYawDeg: 0,
    startPlatform,
    endPlatform,
    platforms,
    rings,
    beaconPos,
    obstacles,
    surfaces: [],
    hazards: [],
    props,
    icebergs: props,
  };
}

const courseCache: Partial<Record<RingsMapId, readonly RingsLevel[]>> = {};

/** Returns the deterministic Rings course for `mapId` (built once per map and cached): 20 generated levels, or the Gauntlet's hand-built ones. */
export function getRingsCourse(mapId: RingsMapId = 'ice'): readonly RingsLevel[] {
  let cached = courseCache[mapId];
  if (!cached) {
    cached = mapId === 'gauntlet' ? buildGauntletCourse() : MAP_BLUEPRINTS[mapId].map((bp, i) => buildLevel(mapId, bp, i));
    courseCache[mapId] = cached;
  }
  return cached;
}

export function getRingsLevel(levelNumber: number, mapId: RingsMapId = 'ice'): RingsLevel {
  const course = getRingsCourse(mapId);
  const idx = Math.max(0, Math.min(course.length - 1, Math.floor(levelNumber) - 1));
  return course[idx];
}
