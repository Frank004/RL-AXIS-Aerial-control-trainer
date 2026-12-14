import { RAD, type Vec3 } from '../math.ts';
import { Rng } from '../rng.ts';
import { FLIGHT, PLATFORM_GEOM, RING_GEOM, RING_SCALES, type RingsMapId } from './constants.ts';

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
  | 'chimney';

export interface RingPlatform {
  kind: 'start' | 'checkpoint';
  center: Vec3;
  surfaceY: number;
  halfWidth: number;
  halfLength: number;
  yawDeg: number;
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
}

export interface WorldProp {
  pos: Vec3;
  radius: number;
  height: number;
  yaw: number;
  /** Deterministic variant selector (0..1) for themed world props (palms, pines, boulders, peaks). */
  variant: number;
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
  spacing: number;
  startY: number;
  scaleStart: number;
  scaleEnd: number;
  /**
   * Generates each ring's heading delta (`turnDeg`) and vertical step (`dy`),
   * optionally using `n` (ring count) for multi-phase trajectories.
   */
  pattern: (i: number, n: number) => { turnDeg: number; dy: number };
  spires?: number;
}

// ---------- TIER 1: BEACH (Warmup / Wide Tropical Lagoon, kept 6-9 rings/level, 0.85x -> 0.50x) ----------
const BEACH_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'b01', patternKind: 'straight', en: 'Sunny Shore', es: 'Costa Soleada', count: 6, spacing: 62, startY: 20, scaleStart: 0.85, scaleEnd: 0.82, pattern: (i) => ({ turnDeg: i < 2 ? 0 : 6, dy: 1.5 }) },
  { id: 'b02', patternKind: 'wide_arc', en: 'Lagoon Curve', es: 'Curva de la Laguna', count: 6, spacing: 64, startY: 22, scaleStart: 0.82, scaleEnd: 0.78, pattern: () => ({ turnDeg: 14, dy: 2.0 }) },
  { id: 'b03', patternKind: 'climb', en: 'Palm Breeze', es: 'Brisa de Palmeras', count: 7, spacing: 62, startY: 20, scaleStart: 0.80, scaleEnd: 0.74, pattern: () => ({ turnDeg: -10, dy: 5.5 }) },
  { id: 'b04', patternKind: 's_curve', en: 'Coral S-Bend', es: 'Curva de Coral', count: 7, spacing: 64, startY: 42, scaleStart: 0.78, scaleEnd: 0.72, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 2) * 18, dy: -2.0 }) },
  { id: 'b05', patternKind: 'wide_arc', en: 'Tide Swell', es: 'Oleaje Suave', count: 7, spacing: 66, startY: 32, scaleStart: 0.76, scaleEnd: 0.72, pattern: (i) => ({ turnDeg: 12, dy: Math.sin(i * 1.1) * 5.5 }) },
  { id: 'b06', patternKind: 'spiral', en: 'Lighthouse Loop', es: 'Vuelta del Faro', count: 7, spacing: 60, startY: 30, scaleStart: 0.74, scaleEnd: 0.70, pattern: () => ({ turnDeg: 22, dy: 2.5 }) },
  { id: 'b07', patternKind: 'dive', en: 'Pelican Glide', es: 'Planeo Pelícano', count: 7, spacing: 66, startY: 74, scaleStart: 0.74, scaleEnd: 0.68, pattern: (i) => ({ turnDeg: i < 3 ? -12 : 12, dy: -7.0 }) },
  { id: 'b08', patternKind: 'zigzag', en: 'Sandbar Switch', es: 'Banco de Arena', count: 7, spacing: 64, startY: 28, scaleStart: 0.72, scaleEnd: 0.66, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 22 : -22, dy: 3.0 }) },
  { id: 'b09', patternKind: 'slalom', en: 'Sea Stacks', es: 'Rocas del Mar', count: 7, spacing: 64, startY: 32, scaleStart: 0.70, scaleEnd: 0.65, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 16 : -14, dy: 1.5 }), spires: 2 },
  { id: 'b10', patternKind: 'climb', en: 'Trade Winds', es: 'Vientos Alisios', count: 8, spacing: 62, startY: 22, scaleStart: 0.68, scaleEnd: 0.64, pattern: () => ({ turnDeg: 16, dy: 7.0 }) },
  { id: 'b11', patternKind: 's_curve', en: 'Atoll Drift', es: 'Deriva del Atolón', count: 8, spacing: 64, startY: 46, scaleStart: 0.66, scaleEnd: 0.62, pattern: (i) => ({ turnDeg: Math.cos(i * 0.9) * 20, dy: -2.5 }) },
  { id: 'b12', patternKind: 'wide_arc', en: 'Horizon Sweep', es: 'Barrido al Horizonte', count: 8, spacing: 72, startY: 40, scaleStart: 0.66, scaleEnd: 0.60, pattern: () => ({ turnDeg: -19, dy: 2.0 }) },
  { id: 'b13', patternKind: 'dive', en: 'Surf Drop', es: 'Bajada de Ola', count: 8, spacing: 66, startY: 84, scaleStart: 0.64, scaleEnd: 0.60, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 15 : -12, dy: -8.0 }), spires: 2 },
  { id: 'b14', patternKind: 'spiral', en: 'Shell Helix', es: 'Caracol Marino', count: 8, spacing: 58, startY: 32, scaleStart: 0.62, scaleEnd: 0.58, pattern: () => ({ turnDeg: -25, dy: 4.0 }) },
  { id: 'b15', patternKind: 'zigzag', en: 'Reef Slalom', es: 'Slalom del Arrecife', count: 8, spacing: 62, startY: 30, scaleStart: 0.60, scaleEnd: 0.56, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 25 : -25, dy: 2.0 }), spires: 3 },
  { id: 'b16', patternKind: 'shrinking', en: 'Narrow Cove', es: 'Cala Estrecha', count: 8, spacing: 62, startY: 34, scaleStart: 0.64, scaleEnd: 0.52, pattern: (i) => ({ turnDeg: -14 + (i % 3) * 10, dy: 3.0 }) },
  { id: 'b17', patternKind: 'climb', en: 'Cliffside Rise', es: 'Subida del Acantilado', count: 8, spacing: 60, startY: 24, scaleStart: 0.58, scaleEnd: 0.54, pattern: () => ({ turnDeg: 20, dy: 8.0 }), spires: 2 },
  { id: 'b18', patternKind: 's_curve', en: 'Sunset Run', es: 'Ruta del Atardecer', count: 8, spacing: 64, startY: 56, scaleStart: 0.56, scaleEnd: 0.52, pattern: (i) => ({ turnDeg: Math.sin(i * 1.0) * 24, dy: -3.5 }), spires: 3 },
  { id: 'b19', patternKind: 'spiral', en: 'Tropical Vortex', es: 'Vórtice Tropical', count: 9, spacing: 58, startY: 34, scaleStart: 0.55, scaleEnd: 0.50, pattern: () => ({ turnDeg: 27, dy: 3.5 }), spires: 3 },
  { id: 'b20', patternKind: 'climb', en: 'Paradise Summit', es: 'Cumbre Paraíso', count: 9, spacing: 60, startY: 24, scaleStart: 0.56, scaleEnd: 0.52, pattern: () => ({ turnDeg: -22, dy: 9.0 }), spires: 3 },
];

// ---------- TIER 2: ICE (Standard / Glacier Expedition, 15 rings/level, 0.70x -> 0.31x, 20 original patterns) ----------
const ICE_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'i01', patternKind: 'straight', en: 'Glacier Runway', es: 'Pista Glacial', count: 15, spacing: 60, startY: 22, scaleStart: RING_SCALES.large, scaleEnd: 0.64, pattern: (i) => ({ turnDeg: i < 3 ? 0 : i < 9 ? 5 : -4, dy: i < 8 ? 2.5 : 1.0 }) },
  { id: 'i02', patternKind: 'climb', en: 'Snowdrift Stairway', es: 'Escalera de Nieve', count: 15, spacing: 58, startY: 20, scaleStart: 0.68, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: i % 3 === 0 ? -12 : -5, dy: i % 2 === 0 ? 7.5 : 2.0 }) },
  { id: 'i03', patternKind: 's_curve', en: 'Frozen Fjord', es: 'Fiordo Helado', count: 15, spacing: 60, startY: 56, scaleStart: RING_SCALES.standard, scaleEnd: 0.50, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 2.5) * 22, dy: i < 7 ? -3.0 : 2.5 }) },
  { id: 'i04', patternKind: 'spiral', en: 'Arctic Carousel', es: 'Carrusel Ártico', count: 15, spacing: 56, startY: 24, scaleStart: RING_SCALES.standard, scaleEnd: 0.49, pattern: () => ({ turnDeg: 26, dy: 7.0 }) },
  { id: 'i05', patternKind: 'wide_arc', en: 'Iceberg Horizon', es: 'Horizonte de Icebergs', count: 15, spacing: 70, startY: 38, scaleStart: 0.66, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: i < 7 ? -14 : 11, dy: Math.sin(i * 0.6) * 5.0 }) },
  { id: 'i06', patternKind: 'zigzag', en: 'Frostbite Switch', es: 'Quiebre Escarcha', count: 15, spacing: 58, startY: 30, scaleStart: RING_SCALES.standard, scaleEnd: 0.48, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 30 : -28, dy: i < 10 ? 3.5 : -2.0 }) },
  { id: 'i07', patternKind: 'climb', en: 'Mount Kronovi Ridge', es: 'Cresta Kronovi', count: 15, spacing: 56, startY: 22, scaleStart: 0.51, scaleEnd: 0.47, pattern: (i) => ({ turnDeg: -22 - (i % 3) * 3, dy: 8.5 }) },
  { id: 'i08', patternKind: 'dive', en: 'Crevasse Plunge', es: 'Caída a la Grieta', count: 15, spacing: 60, startY: 168, scaleStart: 0.52, scaleEnd: 0.47, pattern: (i) => ({ turnDeg: i < 7 ? 16 : -17, dy: -9.5 }) },
  { id: 'i09', patternKind: 'slalom', en: 'Tundra Boulders', es: 'Bloques de Tundra', count: 15, spacing: 60, startY: 44, scaleStart: 0.50, scaleEnd: 0.46, pattern: (i) => ({ turnDeg: i % 3 === 0 ? 24 : -13, dy: Math.cos(i * 0.75) * 5.5 }), spires: 6 },
  { id: 'i10', patternKind: 'slalom', en: 'Icicle Horns', es: 'Cuernos de Carámbano', count: 15, spacing: 58, startY: 42, scaleStart: 0.49, scaleEnd: 0.45, pattern: (i) => ({ turnDeg: Math.sin(i * 0.85) * 28, dy: i < 8 ? -2.0 : 3.5 }), spires: 8 },
  { id: 'i11', patternKind: 'climb', en: 'Blizzard Ascent', es: 'Ascenso Ventisca', count: 15, spacing: 54, startY: 24, scaleStart: 0.47, scaleEnd: 0.43, pattern: (i) => ({ turnDeg: i % 4 < 2 ? 18 : -14, dy: 6.0 }) },
  { id: 'i12', patternKind: 's_curve', en: 'Aurora Crest', es: 'Cumbre Aurora', count: 15, spacing: 60, startY: 46, scaleStart: 0.46, scaleEnd: 0.42, pattern: (i, n) => ({ turnDeg: Math.cos((i / n) * Math.PI * 3) * 22, dy: i < 7 ? 7.5 : -6.5 }), spires: 5 },
  { id: 'i13', patternKind: 'dive', en: 'Permafrost Slide', es: 'Tobogán Permafrost', count: 15, spacing: 58, startY: 138, scaleStart: 0.45, scaleEnd: RING_SCALES.tight, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -29 : 23, dy: -7.5 }), spires: 6 },
  { id: 'i14', patternKind: 'slalom', en: 'Glacial Needle', es: 'Aguja Glacial', count: 15, spacing: 56, startY: 38, scaleStart: 0.42, scaleEnd: RING_SCALES.tight, pattern: (i) => ({ turnDeg: Math.sin(i * 1.05) * 25, dy: Math.sin(i * 0.7) * 4.5 }), spires: 7 },
  { id: 'i15', patternKind: 'slalom', en: 'Crystal Spike Run', es: 'Carrera de Cristales', count: 15, spacing: 58, startY: 26, scaleStart: 0.42, scaleEnd: 0.38, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 25 : -25, dy: i % 3 === 0 ? 4.5 : -1.5 }), spires: 9 },
  { id: 'i16', patternKind: 'shrinking', en: 'Shrinking Frost', es: 'Escarcha Menguante', count: 15, spacing: 56, startY: 36, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.tiny, pattern: (i) => ({ turnDeg: i < 5 ? -16 : i < 10 ? 18 : -14, dy: 3.5 }) },
  { id: 'i17', patternKind: 'dive', en: 'Ice Shelf Ledge', es: 'Cornisa Polar', count: 15, spacing: 58, startY: 132, scaleStart: RING_SCALES.tight, scaleEnd: 0.36, pattern: (i) => ({ turnDeg: i < 6 ? 24 : i < 11 ? -20 : 18, dy: -6.5 }), spires: 6 },
  { id: 'i18', patternKind: 'zigzag', en: 'Subzero Slalom', es: 'Slalom Bajo Cero', count: 15, spacing: 56, startY: 64, scaleStart: 0.38, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: Math.cos(i * 0.9) * 32, dy: i % 2 === 0 ? -3.5 : 2.0 }), spires: 7 },
  { id: 'i19', patternKind: 'shrinking', en: 'Polar Gauntlet', es: 'Pasillo Polar', count: 15, spacing: 55, startY: 42, scaleStart: 0.37, scaleEnd: RING_SCALES.tiny, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 31 : -27, dy: Math.sin(i * 0.9) * 5.0 }), spires: 8 },
  { id: 'i20', patternKind: 'climb', en: 'Summit of Ice', es: 'Cima del Hielo', count: 15, spacing: 56, startY: 26, scaleStart: RING_SCALES.tight, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: 25 + (i % 2) * 5, dy: 9.0 }), spires: 7 },
];

// ---------- TIER 3: FOREST (Hard / Technical Canopy & Redwoods, 20 rings/level, 0.58x -> 0.32x, 20 original patterns) ----------
const FOREST_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'f01', patternKind: 's_curve', en: 'Pine Trail', es: 'Sendero de Pinos', count: 20, spacing: 56, startY: 28, scaleStart: 0.58, scaleEnd: 0.52, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 4) * 24, dy: 2.0 }), spires: 5 },
  { id: 'f02', patternKind: 'slalom', en: 'Redwood Corridor', es: 'Corredor de Secuoyas', count: 20, spacing: 55, startY: 32, scaleStart: 0.56, scaleEnd: 0.50, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 27 : -25, dy: Math.sin(i * 0.5) * 3.5 }), spires: 9 },
  { id: 'f03', patternKind: 'climb', en: 'Canopy Break', es: 'Sobre las Copas', count: 20, spacing: 54, startY: 22, scaleStart: 0.54, scaleEnd: 0.48, pattern: (i) => ({ turnDeg: i < 10 ? 22 : -18, dy: 7.5 }), spires: 6 },
  { id: 'f04', patternKind: 'dive', en: 'Moss Ravine', es: 'Barranco de Musgo', count: 20, spacing: 58, startY: 185, scaleStart: 0.54, scaleEnd: 0.47, pattern: (i) => ({ turnDeg: i < 6 ? -24 : i < 14 ? 22 : -18, dy: -8.0 }), spires: 7 },
  { id: 'f05', patternKind: 'zigzag', en: 'Timber Switchback', es: 'Zigzag de Madera', count: 20, spacing: 54, startY: 36, scaleStart: 0.52, scaleEnd: 0.46, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 36 : -35, dy: i < 10 ? 4.0 : -1.5 }), spires: 8 },
  { id: 'f06', patternKind: 'spiral', en: 'Trunk Corkscrew', es: 'Espiral del Tronco', count: 20, spacing: 54, startY: 24, scaleStart: 0.50, scaleEnd: 0.45, pattern: () => ({ turnDeg: -28, dy: 8.5 }), spires: 7 },
  { id: 'f07', patternKind: 'slalom', en: 'Fern Tunnel', es: 'Túnel de Helechos', count: 20, spacing: 53, startY: 26, scaleStart: 0.49, scaleEnd: 0.44, pattern: (i) => ({ turnDeg: Math.cos(i * 0.95) * 30, dy: i % 4 < 2 ? 3.5 : -2.5 }), spires: 11 },
  { id: 'f08', patternKind: 's_curve', en: 'River Gorge', es: 'Cañón del Río', count: 20, spacing: 56, startY: 88, scaleStart: 0.48, scaleEnd: 0.43, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 5) * 32, dy: i < 12 ? -4.5 : 3.0 }), spires: 8 },
  { id: 'f09', patternKind: 'climb', en: 'Cedar Spire', es: 'Aguja de Cedro', count: 20, spacing: 52, startY: 22, scaleStart: 0.46, scaleEnd: 0.42, pattern: (i) => ({ turnDeg: 29 + (i % 3) * 3, dy: 8.5 }), spires: 8 },
  { id: 'f10', patternKind: 'dive', en: 'Waterfall Plunge', es: 'Salto de Cascada', count: 20, spacing: 56, startY: 215, scaleStart: 0.46, scaleEnd: 0.41, pattern: (i) => ({ turnDeg: i % 3 === 0 ? 28 : -16, dy: -9.5 }), spires: 9 },
  { id: 'f11', patternKind: 'zigzag', en: 'Briar Maze', es: 'Laberinto de Zarzas', count: 20, spacing: 52, startY: 42, scaleStart: 0.44, scaleEnd: 0.40, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -38 : 37, dy: Math.sin(i * 0.7) * 5.0 }), spires: 10 },
  { id: 'f12', patternKind: 'slalom', en: 'Hollow Grove', es: 'Bosque Hueco', count: 20, spacing: 53, startY: 48, scaleStart: 0.43, scaleEnd: 0.39, pattern: (i) => ({ turnDeg: i % 4 === 0 ? 34 : i % 2 === 0 ? -24 : 14, dy: Math.cos(i * 0.65) * 4.5 }), spires: 12 },
  { id: 'f13', patternKind: 'spiral', en: 'Emerald Helix', es: 'Hélice Esmeralda', count: 20, spacing: 52, startY: 24, scaleStart: 0.42, scaleEnd: 0.38, pattern: () => ({ turnDeg: 31, dy: 9.0 }), spires: 9 },
  { id: 'f14', patternKind: 'shrinking', en: 'Branch Needle', es: 'Aguja entre Ramas', count: 20, spacing: 53, startY: 44, scaleStart: 0.46, scaleEnd: 0.33, pattern: (i) => ({ turnDeg: Math.sin(i * 0.85) * 33, dy: i < 10 ? 4.0 : -2.0 }), spires: 9 },
  { id: 'f15', patternKind: 'dive', en: 'Twilight Drop', es: 'Caída del Ocaso', count: 20, spacing: 55, startY: 192, scaleStart: 0.40, scaleEnd: 0.36, pattern: (i) => ({ turnDeg: i < 10 ? 24 : -26, dy: -8.0 }), spires: 10 },
  { id: 'f16', patternKind: 'slalom', en: 'Ancient Giants', es: 'Gigantes Ancestrales', count: 20, spacing: 53, startY: 32, scaleStart: 0.39, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 36 : -32, dy: i % 3 === 0 ? 5.5 : -2.0 }), spires: 13 },
  { id: 'f17', patternKind: 'zigzag', en: 'Canopy Snap', es: 'Quiebre del Dosel', count: 20, spacing: 52, startY: 56, scaleStart: 0.38, scaleEnd: 0.34, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -40 : 39, dy: i % 3 === 0 ? 6.5 : -4.0 }), spires: 10 },
  { id: 'f18', patternKind: 'spiral', en: 'Wildwood Vortex', es: 'Vórtice Silvestre', count: 20, spacing: 51, startY: 26, scaleStart: 0.37, scaleEnd: 0.33, pattern: () => ({ turnDeg: -33, dy: 9.2 }), spires: 10 },
  { id: 'f19', patternKind: 'shrinking', en: 'Deep Thicket', es: 'Espesura Profunda', count: 20, spacing: 51, startY: 54, scaleStart: 0.38, scaleEnd: 0.32, pattern: (i) => ({ turnDeg: Math.cos(i * 0.9) * 37, dy: Math.sin(i * 1.1) * 6.0 }), spires: 11 },
  { id: 'f20', patternKind: 'climb', en: 'World Tree Crown', es: 'Corona del Árbol', count: 20, spacing: 52, startY: 22, scaleStart: 0.37, scaleEnd: 0.33, pattern: (i) => ({ turnDeg: 27 + (i % 3) * 4, dy: 9.5 }), spires: 12 },
];

// ---------- TIER 4: FIRE (Expert / Volcanic Caldera & Obsidian, 25 rings/level, 0.50x -> 0.28x, 20 original patterns) ----------
const FIRE_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'v01', patternKind: 'climb', en: 'Ember Ignition', es: 'Ignición de Brasas', count: 25, spacing: 54, startY: 24, scaleStart: 0.50, scaleEnd: 0.44, pattern: (i) => ({ turnDeg: i % 4 < 2 ? 18 : -16, dy: 5.5 }), spires: 8 },
  { id: 'v02', patternKind: 'slalom', en: 'Basalt Teeth', es: 'Dientes de Basalto', count: 25, spacing: 52, startY: 30, scaleStart: 0.48, scaleEnd: 0.42, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 35 : -33, dy: Math.sin(i * 0.55) * 4.5 }), spires: 12 },
  { id: 'v03', patternKind: 'chimney', en: 'Magma Chimney', es: 'Chimenea de Magma', count: 25, spacing: 50, startY: 22, scaleStart: 0.46, scaleEnd: 0.41, pattern: () => ({ turnDeg: 32, dy: 10.0 }), spires: 10 },
  { id: 'v04', patternKind: 'dive', en: 'Caldera Plunge', es: 'Abismo de la Caldera', count: 25, spacing: 54, startY: 255, scaleStart: 0.46, scaleEnd: 0.40, pattern: (i) => ({ turnDeg: i < 12 ? 25 : -27, dy: -9.2 }), spires: 11 },
  { id: 'v05', patternKind: 'zigzag', en: 'Scorched Hairpins', es: 'Horquillas Ardientes', count: 25, spacing: 51, startY: 46, scaleStart: 0.44, scaleEnd: 0.39, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 43 : -42, dy: i % 3 === 0 ? 6.0 : -2.5 }), spires: 12 },
  { id: 'v06', patternKind: 'spiral', en: 'Flame Cyclone', es: 'Ciclón de Fuego', count: 25, spacing: 50, startY: 24, scaleStart: 0.43, scaleEnd: 0.38, pattern: () => ({ turnDeg: -34, dy: 9.8 }), spires: 11 },
  { id: 'v07', patternKind: 'slalom', en: 'Obsidian Gauntlet', es: 'Pasillo de Obsidiana', count: 25, spacing: 51, startY: 28, scaleStart: 0.42, scaleEnd: 0.37, pattern: (i) => ({ turnDeg: Math.sin(i * 0.95) * 38, dy: i % 2 === 0 ? 4.0 : -2.5 }), spires: 14 },
  { id: 'v08', patternKind: 's_curve', en: 'Lava Cascades', es: 'Cascadas de Lava', count: 25, spacing: 53, startY: 130, scaleStart: 0.41, scaleEnd: 0.36, pattern: (i, n) => ({ turnDeg: Math.cos((i / n) * Math.PI * 6) * 36, dy: i < 14 ? -6.5 : 5.0 }), spires: 12 },
  { id: 'v09', patternKind: 'chimney', en: 'Thermal Updraft', es: 'Corriente Térmica', count: 25, spacing: 49, startY: 22, scaleStart: 0.40, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: 35 + (i % 2) * 4, dy: 10.5 }), spires: 12 },
  { id: 'v10', patternKind: 'dive', en: 'Brimstone Drop', es: 'Caída de Azufre', count: 25, spacing: 53, startY: 265, scaleStart: 0.39, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: i % 3 === 0 ? -34 : 19, dy: -9.6 }), spires: 13 },
  { id: 'v11', patternKind: 'shrinking', en: 'Eye of the Furnace', es: 'Ojo del Horno', count: 25, spacing: 51, startY: 42, scaleStart: 0.43, scaleEnd: 0.30, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 35 : -31, dy: i < 15 ? 4.5 : -3.0 }), spires: 12 },
  { id: 'v12', patternKind: 'zigzag', en: 'Cinder Snap', es: 'Chispazo Letal', count: 25, spacing: 50, startY: 58, scaleStart: 0.38, scaleEnd: 0.33, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 45 : -44, dy: Math.sin(i * 1.1) * 7.0 }), spires: 13 },
  { id: 'v13', patternKind: 'spiral', en: 'Molten Corkscrew', es: 'Tirabuzón Fundido', count: 25, spacing: 49, startY: 24, scaleStart: 0.37, scaleEnd: 0.32, pattern: () => ({ turnDeg: 36, dy: 10.2 }), spires: 13 },
  { id: 'v14', patternKind: 'slalom', en: 'Pyroclast Field', es: 'Campo Piroclástico', count: 25, spacing: 51, startY: 32, scaleStart: 0.36, scaleEnd: 0.31, pattern: (i) => ({ turnDeg: Math.sin(i * 1.15) * 40, dy: i % 4 < 2 ? 5.5 : -4.0 }), spires: 15 },
  { id: 'v15', patternKind: 'dive', en: 'Crater Core', es: 'Núcleo del Cráter', count: 25, spacing: 53, startY: 260, scaleStart: 0.35, scaleEnd: 0.30, pattern: (i) => ({ turnDeg: i < 8 ? -28 : i < 17 ? 30 : -26, dy: -9.4 }), spires: 14 },
  { id: 'v16', patternKind: 'shrinking', en: 'Razor Rings', es: 'Aros Cuchilla', count: 25, spacing: 50, startY: 48, scaleStart: 0.37, scaleEnd: 0.28, pattern: (i) => ({ turnDeg: i % 3 === 0 ? -32 : i % 3 === 1 ? 26 : 14, dy: Math.cos(i * 0.7) * 5.5 }), spires: 13 },
  { id: 'v17', patternKind: 'zigzag', en: 'Inferno Switch', es: 'Infierno en Zigzag', count: 25, spacing: 49, startY: 66, scaleStart: 0.34, scaleEnd: 0.29, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -46 : 45, dy: i % 2 === 0 ? -5.0 : 6.0 }), spires: 14 },
  { id: 'v18', patternKind: 'chimney', en: 'Volcano Throat', es: 'Garganta del Volcán', count: 25, spacing: 48, startY: 22, scaleStart: 0.33, scaleEnd: 0.29, pattern: () => ({ turnDeg: -37, dy: 10.8 }), spires: 14 },
  { id: 'v19', patternKind: 'shrinking', en: 'Hellfire Needle', es: 'Aguja Infernal', count: 25, spacing: 49, startY: 56, scaleStart: 0.33, scaleEnd: 0.28, pattern: (i) => ({ turnDeg: Math.cos(i * 1.05) * 42, dy: Math.sin(i * 1.2) * 7.5 }), spires: 15 },
  { id: 'v20', patternKind: 'chimney', en: 'Crown of Fire', es: 'Corona de Fuego', count: 25, spacing: 49, startY: 24, scaleStart: 0.32, scaleEnd: 0.28, pattern: (i) => ({ turnDeg: 33 + (i % 3) * 4, dy: 10.6 }), spires: 15 },
];

const MAP_BLUEPRINTS: Record<RingsMapId, readonly LevelBlueprint[]> = {
  beach: BEACH_BLUEPRINTS,
  ice: ICE_BLUEPRINTS,
  forest: FOREST_BLUEPRINTS,
  fire: FIRE_BLUEPRINTS,
};

const MAP_SEED_BASE: Record<RingsMapId, number> = {
  beach: 0xbeac0000,
  ice: 0x1ce00000,
  forest: 0xf02e0000,
  fire: 0xf12e0000,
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

function buildLevel(mapId: RingsMapId, bp: LevelBlueprint, index: number): RingsLevel {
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

  for (let i = 0; i < bp.count; i++) {
    const step = bp.pattern(i, bp.count);
    if (i > 0) headingDeg += step.turnDeg;
    const hr = headingDeg * RAD;
    const dist = i === 0 ? 44 : bp.spacing;
    const dx = -Math.sin(hr) * dist;
    const dz = Math.cos(hr) * dist;
    const dy = i === 0 ? Math.max(-2, Math.min(6, step.dy * 0.5)) : step.dy;

    cx += dx;
    cy = Math.max(RING_GEOM.waterY + 14, cy + dy);
    cz += dz;

    const t = bp.count > 1 ? i / (bp.count - 1) : 0;
    const scale = bp.scaleStart + (bp.scaleEnd - bp.scaleStart) * t;
    centers.push([cx, cy, cz]);
    radii.push(RING_GEOM.baseRadius * scale);
  }

  const rings: RingGate[] = centers.map((center, i) => {
    const prev = i === 0 ? ([0, startSurfaceY + 4, PLATFORM_GEOM.startHalfLength] as Vec3) : centers[i - 1];
    const next = i + 1 < centers.length ? centers[i + 1] : null;
    const inVec = normalize3([center[0] - prev[0], center[1] - prev[1], center[2] - prev[2]]);
    const normal = next
      ? normalize3([
          inVec[0] + normalize3([next[0] - center[0], next[1] - center[1], next[2] - center[2]])[0],
          inVec[1] + normalize3([next[0] - center[0], next[1] - center[1], next[2] - center[2]])[1],
          inVec[2] + normalize3([next[0] - center[0], next[1] - center[1], next[2] - center[2]])[2],
        ])
      : inVec;
    return {
      index: i,
      level: levelNum,
      center,
      normal,
      radius: radii[i],
      isCheckpoint: i === centers.length - 1,
      hasPillar: center[1] < 65,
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
    const cx = last.center[0] + ux * dist;
    const cz = last.center[2] + uz * dist;
    const px = -uz;
    const pz = ux;
    for (let i = 0; i < rings.length - 1; i++) {
      const r = rings[i];
      if (r.center[1] - r.radius > endSurfaceY + 12) continue;
      const dx = r.center[0] - cx;
      const dz = r.center[2] - cz;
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
  const beaconPos: Vec3 = [endCenter[0], endSurfaceY + 11, endCenter[2]];

  // Themed spire / trunk / sea-stack obstacles placed cleanly off platforms, takeoff, rings, and flight corridors
  const obstacles: IceObstacle[] = [];
  const spireCount = bp.spires ?? 0;
  const startClearR = Math.hypot(startPlatform.halfWidth, startPlatform.halfLength) + 12;
  const endClearR = Math.hypot(endPlatform.halfWidth, endPlatform.halfLength) + 12;
  for (let s = 0; s < spireCount; s++) {
    const segIdx = Math.min(rings.length - 2, Math.max(1, Math.floor(((s + 0.5) / spireCount) * (rings.length - 1))));
    const a = rings[segIdx];
    const b = rings[segIdx + 1];
    const mid: Vec3 = [(a.center[0] + b.center[0]) * 0.5, (a.center[1] + b.center[1]) * 0.5, (a.center[2] + b.center[2]) * 0.5];
    const px = -a.normal[2], pz = a.normal[0];
    const pl = Math.hypot(px, pz) || 1;
    const baseRadius = mapId === 'forest' ? 4.4 + rng.range(0, 2.2) : 5.2 + rng.range(0, 3.0);
    const height = mid[1] + 18 + rng.range(0, 16);
    const offset = Math.max(a.radius * 1.25, baseRadius + 11.5);
    const preferred = s % 2 === 0 ? 1 : -1;

    // Try preferred side first, then opposite side (keeps obstacles outside tight spirals/platforms)
    for (const side of [preferred, -preferred] as const) {
      const ox = mid[0] + (px / pl) * side * offset;
      const oz = mid[2] + (pz / pl) * side * offset;

      // 1. Never intersect start/end platforms or the launch runway to Ring 0
      let clear =
        Math.hypot(ox - startPlatform.center[0], oz - startPlatform.center[2]) >= startClearR + baseRadius &&
        Math.hypot(ox - endPlatform.center[0], oz - endPlatform.center[2]) >= endClearR + baseRadius &&
        dist2DSegment(ox, oz, spawnPos[0], spawnPos[2], rings[0].center[0], rings[0].center[2]) >= baseRadius + 14;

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
          const minSegY = Math.min(r0.center[1], r1.center[1]) - Math.max(r0.radius, r1.radius) * 0.5;
          if (minSegY > height + 8) continue;
          if (dist2DSegment(ox, oz, r0.center[0], r0.center[2], r1.center[0], r1.center[2]) < baseRadius + 9.0) {
            clear = false;
            break;
          }
        }
      }

      if (clear) {
        obstacles.push({
          base: [ox, RING_GEOM.waterY, oz],
          height,
          baseRadius,
        });
        break;
      }
    }
  }

  // Distribute instanced scenic landmarks evenly along the full span, well clear of camera follow radius
  const propTarget = mapId === 'forest' ? 64 : mapId === 'fire' ? 54 : mapId === 'ice' ? 44 : 38;
  const props: WorldProp[] = [];
  const endClear = Math.hypot(endPlatform.halfWidth, endPlatform.halfLength) + 16;
  for (let k = 0; k < propTarget; k++) {
    const anchor = rings[Math.floor((k / propTarget) * rings.length)].center;
    const ang = rng.range(0, Math.PI * 2);
    const dist = rng.range(92, 320);
    const ix = anchor[0] + Math.cos(ang) * dist;
    const iz = anchor[2] + Math.sin(ang) * dist;
    let clear = Math.hypot(ix - startPlatform.center[0], iz - startPlatform.center[2]) > 78
      && Math.hypot(ix - endPlatform.center[0], iz - endPlatform.center[2]) > endClear;
    if (clear) {
      for (const r of rings) {
        if (Math.hypot(ix - r.center[0], iz - r.center[2]) < r.radius + 56) { clear = false; break; }
      }
    }
    if (!clear) continue;
    props.push({
      pos: [ix, RING_GEOM.waterY - 1.5, iz],
      radius: rng.range(14, 48),
      height: rng.range(20, 92),
      yaw: rng.range(0, Math.PI * 2),
      variant: rng.next(),
    });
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
    platforms: [startPlatform, endPlatform],
    rings,
    beaconPos,
    obstacles,
    props,
    icebergs: props,
  };
}

const courseCache: Partial<Record<RingsMapId, readonly RingsLevel[]>> = {};

/** Returns the deterministic 20-level Rings course for `mapId` (built once per map and cached). */
export function getRingsCourse(mapId: RingsMapId = 'ice'): readonly RingsLevel[] {
  let cached = courseCache[mapId];
  if (!cached) {
    cached = MAP_BLUEPRINTS[mapId].map((bp, i) => buildLevel(mapId, bp, i));
    courseCache[mapId] = cached;
  }
  return cached;
}

export function getRingsLevel(levelNumber: number, mapId: RingsMapId = 'ice'): RingsLevel {
  const course = getRingsCourse(mapId);
  const idx = Math.max(0, Math.min(course.length - 1, Math.floor(levelNumber) - 1));
  return course[idx];
}
