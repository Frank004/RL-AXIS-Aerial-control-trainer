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
  pattern: (i: number, n: number) => { turnDeg: number; dy: number };
  spires?: number;
}

// ---------- TIER 1: BEACH (Warmup / Wide Tropical Lagoon, 0.85x -> 0.50x) ----------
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

// ---------- TIER 2: ICE (Standard / Lethamyr-inspired Glacier, 0.70x -> 0.31x) ----------
const ICE_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'humble', patternKind: 'straight', en: 'Humble Beginnings', es: 'Comienzos Humildes', count: 6, spacing: 62, startY: 22, scaleStart: RING_SCALES.large, scaleEnd: RING_SCALES.large, pattern: (i) => ({ turnDeg: i < 2 ? 0 : 7, dy: 2.2 }) },
  { id: 'rising', patternKind: 'climb', en: 'Rising Up', es: 'Ascenso', count: 7, spacing: 60, startY: 20, scaleStart: RING_SCALES.large, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -10 : -14, dy: 8.5 }) },
  { id: 'hoop', patternKind: 's_curve', en: 'Through the Hoop', es: 'Por el Aro', count: 7, spacing: 64, startY: 58, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 2) * 24, dy: -5.0 }) },
  { id: 'spiral', patternKind: 'spiral', en: 'Spiral', es: 'Espiral', count: 8, spacing: 56, startY: 36, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard, pattern: () => ({ turnDeg: 32, dy: 1.5 }) },
  { id: 'bigger', patternKind: 'wide_arc', en: 'Bigger Hoop', es: 'Gran Arco', count: 7, spacing: 78, startY: 42, scaleStart: RING_SCALES.large, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: -18 - i * 1.5, dy: i < 3 ? 6 : -7 }) },
  { id: 'zigzag', patternKind: 'zigzag', en: 'Zig Zag', es: 'Zig Zag', count: 8, spacing: 60, startY: 28, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 34 : -34, dy: 5.2 }) },
  { id: 'kronovi', patternKind: 'climb', en: 'Glacier Ascent', es: 'Cumbre Glacial', count: 8, spacing: 58, startY: 24, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard, pattern: () => ({ turnDeg: -26, dy: 11.5 }) },
  { id: 'dive', patternKind: 'dive', en: 'Deep Dive', es: 'Caída Libre', count: 8, spacing: 64, startY: 122, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: i < 4 ? 18 : -18, dy: -12.5 }) },
  { id: 'rocky', patternKind: 'slalom', en: 'Rocky Road', es: 'Camino Rocoso', count: 8, spacing: 62, startY: 46, scaleStart: RING_SCALES.standard, scaleEnd: 0.48, pattern: (i) => ({ turnDeg: i % 3 === 0 ? 22 : -16, dy: Math.cos(i * 1.1) * 7 }), spires: 5 },
  { id: 'horns', patternKind: 'slalom', en: 'Ice Horns', es: 'Cuernos de Hielo', count: 8, spacing: 62, startY: 42, scaleStart: 0.5, scaleEnd: 0.46, pattern: (i) => ({ turnDeg: Math.sin(i * 0.9) * 30, dy: -2.2 }), spires: 7 },
  { id: 'steady', patternKind: 'climb', en: 'Slow and Steady', es: 'Lento y Seguro', count: 8, spacing: 52, startY: 26, scaleStart: 0.46, scaleEnd: 0.44, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 24 : -18, dy: 7.5 }) },
  { id: 'peak', patternKind: 's_curve', en: 'Frost Peak', es: 'Pico Helado', count: 8, spacing: 64, startY: 54, scaleStart: 0.46, scaleEnd: 0.43, pattern: (i, n) => ({ turnDeg: 20, dy: i < n / 2 ? 9.5 : -9.0 }), spires: 4 },
  { id: 'risky', patternKind: 'dive', en: 'Risky Maneuvers', es: 'Maniobras Arriesgadas', count: 8, spacing: 58, startY: 76, scaleStart: 0.45, scaleEnd: RING_SCALES.tight, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -36 : 28, dy: -6.5 }), spires: 5 },
  { id: 'squeeze', patternKind: 'slalom', en: 'Tight Squeeze', es: 'Paso Estrecho', count: 8, spacing: 56, startY: 38, scaleStart: RING_SCALES.tight, scaleEnd: RING_SCALES.tight, pattern: (i) => ({ turnDeg: Math.sin(i * 1.15) * 26, dy: Math.sin(i * 0.8) * 5 }), spires: 6 },
  { id: 'spike', patternKind: 'slalom', en: 'Spike Rush', es: 'Carrera de Púas', count: 9, spacing: 60, startY: 22, scaleStart: 0.42, scaleEnd: RING_SCALES.tight, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 26 : -26, dy: i % 2 === 0 ? 3.5 : -2.5 }), spires: 9 },
  { id: 'smaller', patternKind: 'shrinking', en: 'Getting Smaller?', es: '¿Aros Más Pequeños?', count: 9, spacing: 58, startY: 36, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.tiny, pattern: (i) => ({ turnDeg: -22 + (i % 3) * 14, dy: 4.5 }) },
  { id: 'ledge', patternKind: 'dive', en: 'Glacier Ledge', es: 'Cornisa de Hielo', count: 8, spacing: 60, startY: 82, scaleStart: RING_SCALES.tight, scaleEnd: 0.36, pattern: (i) => ({ turnDeg: 28, dy: i < 3 ? -3 : -8 }), spires: 5 },
  { id: 'almost', patternKind: 'zigzag', en: "You're Almost There!", es: '¡Ya Casi Llegas!', count: 9, spacing: 58, startY: 64, scaleStart: RING_SCALES.tight, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: Math.cos(i * 0.85) * 34, dy: -4.2 }), spires: 6 },
  { id: 'stretch', patternKind: 'shrinking', en: 'The Final Stretch', es: 'Recta Final', count: 9, spacing: 56, startY: 42, scaleStart: 0.36, scaleEnd: RING_SCALES.tiny, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 35 : -30, dy: Math.sin(i * 1.2) * 6 }), spires: 6 },
  { id: 'climb', patternKind: 'climb', en: 'The Big Climb', es: 'La Gran Escalada', count: 10, spacing: 58, startY: 26, scaleStart: RING_SCALES.tight, scaleEnd: RING_SCALES.standard, pattern: (i) => ({ turnDeg: 28 + (i % 2) * 6, dy: 12.0 }), spires: 6 },
];

// ---------- TIER 3: FOREST (Hard / Technical Canopy & Redwood Slaloms, 0.58x -> 0.32x) ----------
const FOREST_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'f01', patternKind: 's_curve', en: 'Pine Trail', es: 'Sendero de Pinos', count: 7, spacing: 58, startY: 26, scaleStart: 0.58, scaleEnd: 0.54, pattern: (i) => ({ turnDeg: Math.sin(i * 1.1) * 24, dy: 3.0 }), spires: 3 },
  { id: 'f02', patternKind: 'slalom', en: 'Redwood Corridor', es: 'Corredor de Secuoyas', count: 8, spacing: 56, startY: 30, scaleStart: 0.56, scaleEnd: 0.52, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 28 : -26, dy: 2.5 }), spires: 6 },
  { id: 'f03', patternKind: 'climb', en: 'Canopy Break', es: 'Sobre las Copas', count: 8, spacing: 56, startY: 22, scaleStart: 0.54, scaleEnd: 0.50, pattern: () => ({ turnDeg: 26, dy: 10.0 }), spires: 4 },
  { id: 'f04', patternKind: 'dive', en: 'Moss Ravine', es: 'Barranco de Musgo', count: 8, spacing: 60, startY: 112, scaleStart: 0.54, scaleEnd: 0.48, pattern: (i) => ({ turnDeg: i < 4 ? -28 : 26, dy: -11.5 }), spires: 5 },
  { id: 'f05', patternKind: 'zigzag', en: 'Timber Switchback', es: 'Zigzag de Madera', count: 8, spacing: 55, startY: 36, scaleStart: 0.52, scaleEnd: 0.48, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 38 : -38, dy: 4.0 }), spires: 6 },
  { id: 'f06', patternKind: 'spiral', en: 'Trunk Corkscrew', es: 'Espiral del Tronco', count: 9, spacing: 54, startY: 32, scaleStart: 0.50, scaleEnd: 0.46, pattern: () => ({ turnDeg: -36, dy: 6.5 }), spires: 5 },
  { id: 'f07', patternKind: 'slalom', en: 'Fern Tunnel', es: 'Túnel de Helechos', count: 8, spacing: 54, startY: 24, scaleStart: 0.48, scaleEnd: 0.45, pattern: (i) => ({ turnDeg: Math.cos(i * 1.2) * 32, dy: i % 2 === 0 ? 4.5 : -3.5 }), spires: 8 },
  { id: 'f08', patternKind: 's_curve', en: 'River Gorge', es: 'Cañón del Río', count: 9, spacing: 58, startY: 64, scaleStart: 0.48, scaleEnd: 0.44, pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 3) * 34, dy: -4.5 }), spires: 6 },
  { id: 'f09', patternKind: 'climb', en: 'Cedar Spire', es: 'Aguja de Cedro', count: 9, spacing: 54, startY: 24, scaleStart: 0.46, scaleEnd: 0.43, pattern: () => ({ turnDeg: 34, dy: 11.5 }), spires: 6 },
  { id: 'f10', patternKind: 'dive', en: 'Waterfall Plunge', es: 'Salto de Cascada', count: 9, spacing: 58, startY: 132, scaleStart: 0.46, scaleEnd: 0.42, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 30 : -24, dy: -13.0 }), spires: 7 },
  { id: 'f11', patternKind: 'zigzag', en: 'Briar Maze', es: 'Laberinto de Zarzas', count: 9, spacing: 52, startY: 34, scaleStart: 0.44, scaleEnd: 0.41, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -40 : 40, dy: Math.sin(i) * 5.0 }), spires: 8 },
  { id: 'f12', patternKind: 'slalom', en: 'Hollow Grove', es: 'Bosque Hueco', count: 9, spacing: 54, startY: 42, scaleStart: 0.43, scaleEnd: 0.40, pattern: (i) => ({ turnDeg: (i % 3 === 0 ? 36 : -26), dy: -2.0 }), spires: 9 },
  { id: 'f13', patternKind: 'spiral', en: 'Emerald Helix', es: 'Hélice Esmeralda', count: 9, spacing: 52, startY: 28, scaleStart: 0.42, scaleEnd: 0.39, pattern: () => ({ turnDeg: 38, dy: 8.5 }), spires: 7 },
  { id: 'f14', patternKind: 'shrinking', en: 'Branch Needle', es: 'Aguja entre Ramas', count: 9, spacing: 54, startY: 44, scaleStart: 0.46, scaleEnd: 0.34, pattern: (i) => ({ turnDeg: Math.sin(i * 1.1) * 34, dy: 3.0 }), spires: 7 },
  { id: 'f15', patternKind: 'dive', en: 'Twilight Drop', es: 'Caída del Ocaso', count: 9, spacing: 56, startY: 118, scaleStart: 0.40, scaleEnd: 0.37, pattern: (i) => ({ turnDeg: i < 5 ? 32 : -36, dy: -10.5 }), spires: 8 },
  { id: 'f16', patternKind: 'slalom', en: 'Ancient Giants', es: 'Gigantes Ancestrales', count: 9, spacing: 54, startY: 28, scaleStart: 0.39, scaleEnd: 0.36, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 38 : -34, dy: 4.0 }), spires: 10 },
  { id: 'f17', patternKind: 'zigzag', en: 'Canopy Snap', es: 'Quiebre del Dosel', count: 10, spacing: 52, startY: 54, scaleStart: 0.38, scaleEnd: 0.35, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -42 : 42, dy: i % 3 === 0 ? 7 : -6 }), spires: 8 },
  { id: 'f18', patternKind: 'spiral', en: 'Wildwood Vortex', es: 'Vórtice Silvestre', count: 10, spacing: 52, startY: 36, scaleStart: 0.37, scaleEnd: 0.34, pattern: () => ({ turnDeg: -39, dy: 7.5 }), spires: 8 },
  { id: 'f19', patternKind: 'shrinking', en: 'Deep Thicket', es: 'Espesura Profunda', count: 10, spacing: 52, startY: 48, scaleStart: 0.38, scaleEnd: 0.32, pattern: (i) => ({ turnDeg: Math.cos(i * 1.0) * 38, dy: Math.sin(i * 1.3) * 7 }), spires: 9 },
  { id: 'f20', patternKind: 'climb', en: 'World Tree Crown', es: 'Corona del Árbol', count: 10, spacing: 54, startY: 24, scaleStart: 0.37, scaleEnd: 0.34, pattern: (i) => ({ turnDeg: 34 + (i % 2) * 8, dy: 13.0 }), spires: 9 },
];

// ---------- TIER 4: FIRE (Expert / Volcanic Caldera & Obsidian Spires, 0.50x -> 0.28x) ----------
const FIRE_BLUEPRINTS: readonly LevelBlueprint[] = [
  { id: 'v01', patternKind: 'climb', en: 'Ember Ignition', es: 'Ignición de Brasas', count: 8, spacing: 56, startY: 24, scaleStart: 0.50, scaleEnd: 0.46, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 22 : -22, dy: 8.0 }), spires: 5 },
  { id: 'v02', patternKind: 'slalom', en: 'Basalt Teeth', es: 'Dientes de Basalto', count: 8, spacing: 54, startY: 28, scaleStart: 0.48, scaleEnd: 0.44, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 36 : -34, dy: 3.0 }), spires: 8 },
  { id: 'v03', patternKind: 'chimney', en: 'Magma Chimney', es: 'Chimenea de Magma', count: 9, spacing: 50, startY: 22, scaleStart: 0.46, scaleEnd: 0.43, pattern: () => ({ turnDeg: 38, dy: 14.0 }), spires: 6 },
  { id: 'v04', patternKind: 'dive', en: 'Caldera Plunge', es: 'Abismo de la Caldera', count: 9, spacing: 56, startY: 145, scaleStart: 0.46, scaleEnd: 0.42, pattern: (i) => ({ turnDeg: i < 4 ? 32 : -38, dy: -14.5 }), spires: 7 },
  { id: 'v05', patternKind: 'zigzag', en: 'Scorched Hairpins', es: 'Horquillas Ardientes', count: 9, spacing: 52, startY: 42, scaleStart: 0.44, scaleEnd: 0.40, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 44 : -44, dy: i % 2 === 0 ? 5.5 : -4.0 }), spires: 8 },
  { id: 'v06', patternKind: 'spiral', en: 'Flame Cyclone', es: 'Ciclón de Fuego', count: 9, spacing: 50, startY: 36, scaleStart: 0.43, scaleEnd: 0.39, pattern: () => ({ turnDeg: -42, dy: 7.5 }), spires: 8 },
  { id: 'v07', patternKind: 'slalom', en: 'Obsidian Gauntlet', es: 'Pasillo de Obsidiana', count: 9, spacing: 52, startY: 22, scaleStart: 0.42, scaleEnd: 0.38, pattern: (i) => ({ turnDeg: Math.sin(i * 1.25) * 40, dy: 2.5 }), spires: 10 },
  { id: 'v08', patternKind: 's_curve', en: 'Lava Cascades', es: 'Cascadas de Lava', count: 9, spacing: 54, startY: 88, scaleStart: 0.41, scaleEnd: 0.37, pattern: (i) => ({ turnDeg: Math.cos(i * 1.1) * 42, dy: i % 3 === 0 ? 9 : -11 }), spires: 8 },
  { id: 'v09', patternKind: 'chimney', en: 'Thermal Updraft', es: 'Corriente Térmica', count: 9, spacing: 48, startY: 24, scaleStart: 0.40, scaleEnd: 0.36, pattern: () => ({ turnDeg: 44, dy: 15.0 }), spires: 8 },
  { id: 'v10', patternKind: 'dive', en: 'Brimstone Drop', es: 'Caída de Azufre', count: 9, spacing: 54, startY: 152, scaleStart: 0.39, scaleEnd: 0.36, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -38 : 34, dy: -15.0 }), spires: 9 },
  { id: 'v11', patternKind: 'shrinking', en: 'Eye of the Furnace', es: 'Ojo del Horno', count: 10, spacing: 52, startY: 40, scaleStart: 0.42, scaleEnd: 0.31, pattern: (i) => ({ turnDeg: (i % 2 === 0 ? 36 : -32), dy: 4.5 }), spires: 8 },
  { id: 'v12', patternKind: 'zigzag', en: 'Cinder Snap', es: 'Chispazo Letal', count: 10, spacing: 50, startY: 54, scaleStart: 0.38, scaleEnd: 0.34, pattern: (i) => ({ turnDeg: i % 2 === 0 ? 46 : -46, dy: Math.sin(i * 1.3) * 8 }), spires: 9 },
  { id: 'v13', patternKind: 'spiral', en: 'Molten Corkscrew', es: 'Tirabuzón Fundido', count: 10, spacing: 48, startY: 30, scaleStart: 0.37, scaleEnd: 0.33, pattern: () => ({ turnDeg: 44, dy: 9.5 }), spires: 9 },
  { id: 'v14', patternKind: 'slalom', en: 'Pyroclast Field', es: 'Campo Piroclástico', count: 10, spacing: 52, startY: 26, scaleStart: 0.36, scaleEnd: 0.32, pattern: (i) => ({ turnDeg: Math.sin(i * 1.35) * 42, dy: i % 2 === 0 ? 6.5 : -5.5 }), spires: 11 },
  { id: 'v15', patternKind: 'dive', en: 'Crater Core', es: 'Núcleo del Cráter', count: 10, spacing: 54, startY: 156, scaleStart: 0.35, scaleEnd: 0.31, pattern: (i) => ({ turnDeg: i < 5 ? -40 : 44, dy: -14.0 }), spires: 10 },
  { id: 'v16', patternKind: 'shrinking', en: 'Razor Rings', es: 'Aros Cuchilla', count: 10, spacing: 50, startY: 46, scaleStart: 0.36, scaleEnd: 0.28, pattern: (i) => ({ turnDeg: -34 + (i % 3) * 26, dy: 5.0 }), spires: 9 },
  { id: 'v17', patternKind: 'zigzag', en: 'Inferno Switch', es: 'Infierno en Zigzag', count: 10, spacing: 50, startY: 62, scaleStart: 0.34, scaleEnd: 0.30, pattern: (i) => ({ turnDeg: i % 2 === 0 ? -48 : 48, dy: i % 2 === 0 ? -6 : 7 }), spires: 10 },
  { id: 'v18', patternKind: 'chimney', en: 'Volcano Throat', es: 'Garganta del Volcán', count: 10, spacing: 48, startY: 24, scaleStart: 0.33, scaleEnd: 0.29, pattern: () => ({ turnDeg: -45, dy: 15.5 }), spires: 10 },
  { id: 'v19', patternKind: 'shrinking', en: 'Hellfire Needle', es: 'Aguja Infernal', count: 11, spacing: 50, startY: 52, scaleStart: 0.33, scaleEnd: 0.28, pattern: (i) => ({ turnDeg: Math.cos(i * 1.15) * 44, dy: Math.sin(i * 1.4) * 9 }), spires: 11 },
  { id: 'v20', patternKind: 'chimney', en: 'Crown of Fire', es: 'Corona de Fuego', count: 11, spacing: 50, startY: 26, scaleStart: 0.32, scaleEnd: 0.29, pattern: (i) => ({ turnDeg: 40 + (i % 2) * 10, dy: 14.5 }), spires: 11 },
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
  const endYawDeg = Math.atan2(-last.normal[0], last.normal[2]) / RAD;
  const endSurfaceY = Math.max(RING_GEOM.waterY + 12, last.center[1] - 6);
  const endCenter: Vec3 = [
    last.center[0] + last.normal[0] * 38,
    endSurfaceY,
    last.center[2] + last.normal[2] * 38,
  ];
  const endPlatform: RingPlatform = {
    kind: 'checkpoint',
    center: endCenter,
    surfaceY: endSurfaceY,
    halfWidth: PLATFORM_GEOM.endHalfWidth,
    halfLength: PLATFORM_GEOM.endHalfLength,
    yawDeg: endYawDeg,
  };
  const beaconPos: Vec3 = [endCenter[0], endSurfaceY + 11, endCenter[2]];

  // Themed spire / trunk / sea-stack obstacles placed cleanly off the ring opening
  const obstacles: IceObstacle[] = [];
  const spireCount = bp.spires ?? 0;
  for (let s = 0; s < spireCount; s++) {
    const segIdx = Math.min(rings.length - 2, Math.max(1, Math.floor(((s + 0.5) / spireCount) * (rings.length - 1))));
    const a = rings[segIdx];
    const b = rings[segIdx + 1];
    const mid: Vec3 = [(a.center[0] + b.center[0]) * 0.5, (a.center[1] + b.center[1]) * 0.5, (a.center[2] + b.center[2]) * 0.5];
    const side = s % 2 === 0 ? 1 : -1;
    const px = -a.normal[2], pz = a.normal[0];
    const pl = Math.hypot(px, pz) || 1;
    const offset = Math.max(a.radius * 1.16, 12.5);
    obstacles.push({
      base: [mid[0] + (px / pl) * side * offset, RING_GEOM.waterY, mid[2] + (pz / pl) * side * offset],
      height: mid[1] + 18 + rng.range(0, 16),
      baseRadius: mapId === 'forest' ? 4.4 + rng.range(0, 2.2) : 5.2 + rng.range(0, 3.0),
    });
  }

  // Scenic instanced props (islands/palms, icebergs, pines/boulders, volcanic peaks) clear of the flight corridor
  const propTarget = mapId === 'forest' ? 56 : mapId === 'beach' ? 38 : mapId === 'fire' ? 40 : 30;
  const props: WorldProp[] = [];
  for (let k = 0; k < propTarget; k++) {
    const anchor = rings[k % rings.length].center;
    const ang = rng.range(0, Math.PI * 2);
    const dist = rng.range(78, 320);
    const ix = anchor[0] + Math.cos(ang) * dist;
    const iz = anchor[2] + Math.sin(ang) * dist;
    let clear = Math.hypot(ix - startPlatform.center[0], iz - startPlatform.center[2]) > 62
      && Math.hypot(ix - endPlatform.center[0], iz - endPlatform.center[2]) > 62;
    if (clear) {
      for (const r of rings) {
        if (Math.hypot(ix - r.center[0], iz - r.center[2]) < r.radius + 38) { clear = false; break; }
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
