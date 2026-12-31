import type { Vec3 } from '../math.ts';
import type { RingsLevel } from './course.ts';
import { LevelBuilder, SPACE, type LevelSpec, type Run } from './gauntlet-builder.ts';
import { LEVELS_1 } from './gauntlet-levels-1.ts';
import { LEVELS_2 } from './gauntlet-levels-2.ts';
import { LEVELS_3 } from './gauntlet-levels-3.ts';
import { LEVELS_4 } from './gauntlet-levels-4.ts';

/**
 * The Gauntlet: an obstacle course built by hand, not generated from a ring pattern.
 *
 * Its levels chain short contacts with surfaces (a launch ramp, a wall to ride, a wall that turns
 * the car, a ceiling to touch, a pipe to fly through) with flight between them, steered by rings,
 * gates with beams across them, blocking panels with an arrow, and moving hazards. The rings are the
 * level's order, as on every map: the surfaces and hazards stand between them.
 *
 * The pieces and the runs made of them are in gauntlet-builder.ts; each world's five levels are in
 * its own file. This file lays a level's runs out across the map and builds the course.
 */

/** The course, world by world. */
const LEVELS: readonly LevelSpec[] = [...LEVELS_1, ...LEVELS_2, ...LEVELS_3, ...LEVELS_4];

/**
 * Where a level goes: the net turn of each of its five runs (degrees, positive to the right) and the
 * height each adds beyond what its pieces do. No level stays on one line: it sweeps one way, comes
 * back and climbs or falls as it goes. The sum never passes a quarter turn, so a level cannot cross itself.
 */
const SWEEPS: readonly (readonly number[])[] = [
  [40, -70, -30, 60, 30],
  [-50, -20, 70, 30, -60],
  [60, 30, -60, -50, 40],
  [-30, 60, 50, -70, -20],
  [30, -60, 60, -40, 50],
];
const RISES: readonly (readonly number[])[] = [
  [25, -20, 35, -25, 0],
  [-25, 40, 0, 30, -30],
  [35, 25, -40, 0, 20],
];


/** Ring size by level: large at the start of the course, about two thirds of that at its end. */
const ringScale = (levelNumber: number): number => 0.58 - (levelNumber - 1) * 0.0115;

/** How far a run moves the cursor freely, and how much it turns on its own. */
function measure(run: Run, s: number): { free: number; turn: number } {
  const probe = new LevelBuilder(0);
  run(probe, s);
  return { free: probe.biased, turn: probe.h };
}

/** Builds level `number` from its runs, high enough that its lowest point clears the water. */
function composed(number: number) {
  const spec = LEVELS[number - 1];
  const s = ringScale(number);
  // Early levels sweep less than late ones.
  const amp = Math.min(1.1, 0.55 + 0.035 * number);
  // The plans are taken in a different order each time round and mirrored every other time, so no two levels share a shape.
  const mirror = Math.floor((number - 1) / SWEEPS.length) % 2 ? -1 : 1;
  const sweeps = SWEEPS[((number - 1) * 2 + Math.floor((number - 1) / SWEEPS.length)) % SWEEPS.length].map((t) => t * mirror);
  const rises = RISES[(number - 1 + Math.floor((number - 1) / RISES.length)) % RISES.length];
  const write = (startY: number, bias = 0) => {
    const b = new LevelBuilder(startY, bias);
    // A straight stretch off the start pad, to take off along before the first run begins to turn; or none,
    // when the first run is driven onto from the pad.
    if (spec.drivesOff) b.deck();
    else b.go(50, 4, 0, false);
    spec.runs.forEach((run, i) => {
      const m = measure(run, s);
      // A run's own circle or hairpin is kept: only the rest of its turning is made up to the level's sweep.
      b.steer = (sweeps[i % sweeps.length] * amp * (run.sweep ?? 1) - (m.turn - (run.loop ?? 0))) / m.free;
      b.climb = (rises[i % rises.length] * amp) / m.free;
      run(b, s);
      b.steer = 0;
      b.climb = 0;
      if (i < spec.runs.length - 1) b.go(SPACE.padIn, -SPACE.padDrop).floor(SPACE.padLen, 14);
    });
    if (b.rings.length !== 40) throw new Error(`Gauntlet level ${number} has ${b.rings.length} rings, not 40`);
    for (const [ring, beams] of spec.bars ?? []) b.bar(ring, beams);
    return b;
  };
  // The level ends as high as it starts, so a run of levels joined end to end (Endless) neither climbs nor sinks:
  // what the pieces gain or lose is spread thinly over every free stretch.
  const flat = write(60);
  const bias = (60 + 8 - flat.p[1]) / flat.biased;
  const draft = write(60, bias);
  const lowest = Math.min(...draft.line.map((q) => q[1]));
  return write(60 + Math.max(0, 40 - lowest), bias).build(number, `g${String(number).padStart(2, '0')}`, spec.en, spec.es);
}

let built: { level: RingsLevel; line: readonly Vec3[] }[] | null = null;
function gauntlet() {
  built ??= LEVELS.map((_, i) => composed(i + 1));
  return built;
}

/** The Gauntlet's levels, in order. */
export function buildGauntletCourse(): readonly RingsLevel[] {
  return gauntlet().map((g) => g.level);
}

/** The line a Gauntlet level was written along, from the spawn point to the end pad. */
export function gauntletLine(levelNumber: number): readonly Vec3[] {
  return gauntlet()[levelNumber - 1].line;
}
