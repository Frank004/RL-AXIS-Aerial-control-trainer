import { RAD, type Vec3 } from '../math.ts';
import { Rng } from '../rng.ts';
import { FLIGHT, PLATFORM_GEOM, RING_GEOM, RING_SCALES } from './constants.ts';

export type RingPatternKind =
  | 'straight'
  | 'climb'
  | 's_curve'
  | 'spiral'
  | 'wide_arc'
  | 'zigzag'
  | 'dive'
  | 'slalom'
  | 'shrinking';

export interface RingPlatform {
  kind: 'start' | 'checkpoint';
  /** Center of the platform deck in world space. */
  center: Vec3;
  /** Top drivable surface Y coordinate. */
  surfaceY: number;
  halfWidth: number;
  halfLength: number;
  /** Heading rotation in degrees (matches `qFromPYR` yaw convention). */
  yawDeg: number;
}

export interface RingGate {
  /** Index of this ring within its level (0..rings.length - 1). */
  index: number;
  /** 1-based level number (1..20). */
  level: number;
  /** World center of the ring opening. */
  center: Vec3;
  /** Unit forward normal pointing along the flight path through the ring. */
  normal: Vec3;
  /** Ring outer radius in AXIS units. */
  radius: number;
  /** True for the final checkpoint ring that advances the level. */
  isCheckpoint: boolean;
  /** Whether to draw a vertical support pillar to the ice ocean (`ringr` style). */
  hasPillar: boolean;
}

export interface IceObstacle {
  base: Vec3;
  height: number;
  baseRadius: number;
}

export interface IcebergProp {
  pos: Vec3;
  radius: number;
  height: number;
  yaw: number;
}

export interface RingsLevel {
  /** 1-based level number (1..20). */
  number: number;
  id: string;
  patternKind: RingPatternKind;
  /** English & Spanish display names inspired by Lethamyr's 20-stage arc. */
  title: { en: string; es: string };
  /** Car grounded spawn position on `startPlatform`. */
  spawnPos: Vec3;
  spawnYawDeg: number;
  startPlatform: RingPlatform;
  endPlatform: RingPlatform;
  platforms: readonly RingPlatform[];
  rings: RingGate[];
  /** Beacon / Ball-Cam goal position hovering above `endPlatform`. */
  beaconPos: Vec3;
  obstacles: IceObstacle[];
  icebergs: IcebergProp[];
}

interface LevelBlueprint {
  id: string;
  patternKind: RingPatternKind;
  en: string;
  es: string;
  count: number;
  spacing: number;
  startY: number;
  /** Scale multiplier applied to `RING_GEOM.baseRadius` (start -> end). */
  scaleStart: number;
  scaleEnd: number;
  /** Pattern shaping each ring's heading turn (deg) & altitude step per ring. */
  pattern: (i: number, n: number) => { turnDeg: number; dy: number };
  /** Number of ice-spire obstacles placed beside the flight line. */
  spires?: number;
}

const BLUEPRINTS: readonly LevelBlueprint[] = [
  {
    id: 'humble', patternKind: 'straight', en: 'Humble Beginnings', es: 'Comienzos Humildes',
    count: 6, spacing: 62, startY: 22, scaleStart: RING_SCALES.large, scaleEnd: RING_SCALES.large,
    pattern: (i) => ({ turnDeg: i < 2 ? 0 : 7, dy: 2.2 }),
  },
  {
    id: 'rising', patternKind: 'climb', en: 'Rising Up', es: 'Ascenso',
    count: 7, spacing: 60, startY: 20, scaleStart: RING_SCALES.large, scaleEnd: RING_SCALES.standard,
    pattern: (i) => ({ turnDeg: i % 2 === 0 ? -10 : -14, dy: 8.5 }),
  },
  {
    id: 'hoop', patternKind: 's_curve', en: 'Through the Hoop', es: 'Por el Aro',
    count: 7, spacing: 64, startY: 58, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard,
    pattern: (i, n) => ({ turnDeg: Math.sin((i / n) * Math.PI * 2) * 24, dy: -5.0 }),
  },
  {
    id: 'spiral', patternKind: 'spiral', en: 'Spiral', es: 'Espiral',
    count: 8, spacing: 56, startY: 36, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard,
    pattern: () => ({ turnDeg: 32, dy: 1.5 }),
  },
  {
    id: 'bigger', patternKind: 'wide_arc', en: 'Bigger Hoop', es: 'Gran Arco',
    count: 7, spacing: 78, startY: 42, scaleStart: RING_SCALES.large, scaleEnd: RING_SCALES.standard,
    pattern: (i) => ({ turnDeg: -18 - i * 1.5, dy: i < 3 ? 6 : -7 }),
  },
  {
    id: 'zigzag', patternKind: 'zigzag', en: 'Zig Zag', es: 'Zig Zag',
    count: 8, spacing: 60, startY: 28, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard,
    pattern: (i) => ({ turnDeg: i % 2 === 0 ? 34 : -34, dy: 5.2 }),
  },
  {
    id: 'kronovi', patternKind: 'climb', en: 'Glacier Ascent', es: 'Cumbre Glacial',
    count: 8, spacing: 58, startY: 24, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard,
    pattern: () => ({ turnDeg: -26, dy: 11.5 }),
  },
  {
    id: 'dive', patternKind: 'dive', en: 'Deep Dive', es: 'Caída Libre',
    count: 8, spacing: 64, startY: 122, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.standard,
    pattern: (i) => ({ turnDeg: i < 4 ? 18 : -18, dy: -12.5 }),
  },
  {
    id: 'rocky', patternKind: 'slalom', en: 'Rocky Road', es: 'Camino Rocoso',
    count: 8, spacing: 62, startY: 46, scaleStart: RING_SCALES.standard, scaleEnd: 0.48,
    pattern: (i) => ({ turnDeg: i % 3 === 0 ? 22 : -16, dy: Math.cos(i * 1.1) * 7 }),
    spires: 5,
  },
  {
    id: 'horns', patternKind: 'slalom', en: 'Ice Horns', es: 'Cuernos de Hielo',
    count: 8, spacing: 62, startY: 42, scaleStart: 0.5, scaleEnd: 0.46,
    pattern: (i) => ({ turnDeg: Math.sin(i * 0.9) * 30, dy: -2.2 }),
    spires: 7,
  },
  {
    id: 'steady', patternKind: 'climb', en: 'Slow and Steady', es: 'Lento y Seguro',
    count: 8, spacing: 52, startY: 26, scaleStart: 0.46, scaleEnd: 0.44,
    pattern: (i) => ({ turnDeg: i % 2 === 0 ? 24 : -18, dy: 7.5 }),
  },
  {
    id: 'peak', patternKind: 's_curve', en: 'Frost Peak', es: 'Pico Helado',
    count: 8, spacing: 64, startY: 54, scaleStart: 0.46, scaleEnd: 0.43,
    pattern: (i, n) => ({ turnDeg: 20, dy: i < n / 2 ? 9.5 : -9.0 }),
    spires: 4,
  },
  {
    id: 'risky', patternKind: 'dive', en: 'Risky Maneuvers', es: 'Maniobras Arriesgadas',
    count: 8, spacing: 58, startY: 76, scaleStart: 0.45, scaleEnd: RING_SCALES.tight,
    pattern: (i) => ({ turnDeg: i % 2 === 0 ? -36 : 28, dy: -6.5 }),
    spires: 5,
  },
  {
    id: 'squeeze', patternKind: 'slalom', en: 'Tight Squeeze', es: 'Paso Estrecho',
    count: 8, spacing: 56, startY: 38, scaleStart: RING_SCALES.tight, scaleEnd: RING_SCALES.tight,
    pattern: (i) => ({ turnDeg: Math.sin(i * 1.15) * 26, dy: Math.sin(i * 0.8) * 5 }),
    spires: 6,
  },
  {
    id: 'spike', patternKind: 'slalom', en: 'Spike Rush', es: 'Carrera de Púas',
    count: 9, spacing: 60, startY: 22, scaleStart: 0.42, scaleEnd: RING_SCALES.tight,
    pattern: (i) => ({ turnDeg: i % 2 === 0 ? 26 : -26, dy: i % 2 === 0 ? 3.5 : -2.5 }),
    spires: 9,
  },
  {
    id: 'smaller', patternKind: 'shrinking', en: 'Getting Smaller?', es: '¿Aros Más Pequeños?',
    count: 9, spacing: 58, startY: 36, scaleStart: RING_SCALES.standard, scaleEnd: RING_SCALES.tiny,
    pattern: (i) => ({ turnDeg: -22 + (i % 3) * 14, dy: 4.5 }),
  },
  {
    id: 'ledge', patternKind: 'dive', en: 'Glacier Ledge', es: 'Cornisa de Hielo',
    count: 8, spacing: 60, startY: 82, scaleStart: RING_SCALES.tight, scaleEnd: 0.36,
    pattern: (i) => ({ turnDeg: 28, dy: i < 3 ? -3 : -8 }),
    spires: 5,
  },
  {
    id: 'almost', patternKind: 'zigzag', en: "You're Almost There!", es: '¡Ya Casi Llegas!',
    count: 9, spacing: 58, startY: 64, scaleStart: RING_SCALES.tight, scaleEnd: 0.35,
    pattern: (i) => ({ turnDeg: Math.cos(i * 0.85) * 34, dy: -4.2 }),
    spires: 6,
  },
  {
    id: 'stretch', patternKind: 'shrinking', en: 'The Final Stretch', es: 'Recta Final',
    count: 9, spacing: 56, startY: 42, scaleStart: 0.36, scaleEnd: RING_SCALES.tiny,
    pattern: (i) => ({ turnDeg: i % 2 === 0 ? 35 : -30, dy: Math.sin(i * 1.2) * 6 }),
    spires: 6,
  },
  {
    id: 'climb', patternKind: 'climb', en: 'The Big Climb', es: 'La Gran Escalada',
    count: 10, spacing: 58, startY: 26, scaleStart: RING_SCALES.tight, scaleEnd: RING_SCALES.standard,
    pattern: (i) => ({ turnDeg: 28 + (i % 2) * 6, dy: 12.0 }),
    spires: 6,
  },
];

function normalize3(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function buildLevel(bp: LevelBlueprint, index: number): RingsLevel {
  const levelNum = index + 1;
  const rng = new Rng(0x1ce00000 + levelNum * 7919);

  // Drivable Start Platform (`BattleArena_Plane` homage) with takeoff runway before Ring 0
  const startSurfaceY = bp.startY;
  const startPlatform: RingPlatform = {
    kind: 'start',
    center: [0, startSurfaceY, 0],
    surfaceY: startSurfaceY,
    halfWidth: PLATFORM_GEOM.startHalfWidth,
    halfLength: PLATFORM_GEOM.startHalfLength,
    yawDeg: 0,
  };
  // Car spawns near the back half of the launch pad so you have runway to accelerate, jump, or flip!
  const spawnPos: Vec3 = [0, startSurfaceY + FLIGHT.carRestHeight, -10];

  let cx = 0;
  let cy = startSurfaceY + 8; // Ring 0 sits gently above deck level for a clean jump + boost takeoff
  let cz = PLATFORM_GEOM.startHalfLength; // start measuring Ring 0 past the platform's front lip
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

  // Checkpoint / Finish Platform right past the final ring (`BattleArena_Plane` homage)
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

  // Ice spire obstacles placed off the flight spline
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
    const offset = Math.max(a.radius * 1.18, 13.5);
    obstacles.push({
      base: [mid[0] + (px / pl) * side * offset, RING_GEOM.waterY, mid[2] + (pz / pl) * side * offset],
      height: mid[1] + 18 + rng.range(0, 14),
      baseRadius: 5.5 + rng.range(0, 3),
    });
  }

  // Scenic icebergs far clear of platforms and rings
  const icebergs: IcebergProp[] = [];
  for (let k = 0; k < 28; k++) {
    const anchor = rings[k % rings.length].center;
    const ang = rng.range(0, Math.PI * 2);
    const dist = rng.range(90, 320);
    const ix = anchor[0] + Math.cos(ang) * dist;
    const iz = anchor[2] + Math.sin(ang) * dist;
    let clear = Math.hypot(ix - startPlatform.center[0], iz - startPlatform.center[2]) > 65
      && Math.hypot(ix - endPlatform.center[0], iz - endPlatform.center[2]) > 65;
    if (clear) {
      for (const r of rings) {
        if (Math.hypot(ix - r.center[0], iz - r.center[2]) < r.radius + 42) { clear = false; break; }
      }
    }
    if (!clear) continue;
    icebergs.push({
      pos: [ix, RING_GEOM.waterY - 2, iz],
      radius: rng.range(18, 52),
      height: rng.range(22, 95),
      yaw: rng.range(0, Math.PI * 2),
    });
  }

  return {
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
    icebergs,
  };
}

let cachedCourse: readonly RingsLevel[] | null = null;

/** Returns the deterministic 20-level Rings course (built once and cached). */
export function getRingsCourse(): readonly RingsLevel[] {
  if (!cachedCourse) cachedCourse = BLUEPRINTS.map(buildLevel);
  return cachedCourse;
}

export function getRingsLevel(levelNumber: number): RingsLevel {
  const course = getRingsCourse();
  const idx = Math.max(0, Math.min(course.length - 1, Math.floor(levelNumber) - 1));
  return course[idx];
}
