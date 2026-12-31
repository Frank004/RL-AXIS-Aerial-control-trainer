import { describe, expect, it } from 'vitest';
import { RingsSim, getRingsCourse } from '../src/core/rings/index.ts';
import { gauntletLine } from '../src/core/rings/gauntlet.ts';
import { runPilot, type PilotTuning } from './helpers/gauntlet-pilot.ts';

/**
 * Proof that each Gauntlet level can be finished: a scripted pilot flies it through the real sim,
 * with the same inputs a player has. The pilot is a test tool, not a measure of difficulty, and
 * its flying is sensitive to its settings, so each level keeps the settings found to clear it.
 *
 * After editing a level, look for new settings with
 *   node scripts/gauntlet-sweep.ts
 * and paste the line it prints for the level. A level that no settings clear is a finding about
 * the level, not something to hide by loosening this test.
 */
const CLEARS: readonly PilotTuning[] = [
  { cruise: 46.62, lookSec: 0.34, lookMin: 11.27, lookMax: 35.88, spring: 4.24, damper: 4.11 }, // 1: 85.1 s, on floor > ramp > wall > wall
  { cruise: 48.4, lookSec: 0.59, lookMin: 10.41, lookMax: 35.3, spring: 5.42, damper: 5.24 }, // 2: 81.2 s, on floor > floor > ramp
  { cruise: 50, lookSec: 0.45, lookMin: 14, lookMax: 30, spring: 4.5, damper: 3.2 }, // 3: 81.6 s, on wall > floor > ramp > wall
  { cruise: 52.04, lookSec: 0.53, lookMin: 18.32, lookMax: 25.18, spring: 3.73, damper: 4.57 }, // 4: 74.9 s, on floor > ramp > curve
  { cruise: 55.93, lookSec: 0.43, lookMin: 12.83, lookMax: 22.24, spring: 4.48, damper: 5.49 }, // 5: 81.6 s, on curve > wall > wall > floor > ramp
  { cruise: 43.71, lookSec: 0.55, lookMin: 17.35, lookMax: 25.95, spring: 4.72, damper: 5.35 }, // 6: 93.5 s, on floor > ramp > floor > ramp > floor
  { cruise: 41.9, lookSec: 0.78, lookMin: 18.25, lookMax: 29.8, spring: 4.25, damper: 5.53 }, // 7: 87.6 s, on wall > floor > ramp > wall > floor > ramp > wall > floor > ramp
  { cruise: 54.57, lookSec: 0.46, lookMin: 15.49, lookMax: 38.86, spring: 2.73, damper: 2.23 }, // 8: 84.9 s, on ramp > floor > wall > wall > floor > floor > floor > floor > ramp
  { cruise: 39.81, lookSec: 0.43, lookMin: 13.72, lookMax: 35.87, spring: 5.39, damper: 5.16 }, // 9: 104.7 s, on floor > floor > ramp > floor > floor > floor
  { cruise: 54.84, lookSec: 0.57, lookMin: 9.52, lookMax: 39.72, spring: 4.52, damper: 3.39 }, // 10: 83.9 s, on curve > floor > ramp > wall > wall > floor > floor > ramp > curve > floor
  { cruise: 44.25, lookSec: 0.78, lookMin: 16.51, lookMax: 29.78, spring: 3.28, damper: 4.69 }, // 11: 89.2 s, on floor > ramp > floor > ramp > floor
  { cruise: 46.27, lookSec: 0.77, lookMin: 12.44, lookMax: 33.64, spring: 2.82, damper: 5.01 }, // 12: 94.5 s, on curve > curve > floor > ramp > wall
  { cruise: 47.85, lookSec: 0.32, lookMin: 11.04, lookMax: 24.84, spring: 5.65, damper: 5.08 }, // 13: 102.3 s, on ramp > floor > curve > floor > floor > floor > floor > ramp > wall
  { cruise: 40.33, lookSec: 0.46, lookMin: 17.52, lookMax: 33.26, spring: 3.26, damper: 2.71 }, // 14: 108.4 s, on ramp > wall > curve > curve > floor > floor > floor > floor > ramp > curve > floor
  { cruise: 38.6, lookSec: 0.68, lookMin: 9.93, lookMax: 26.6, spring: 4.61, damper: 4.81 }, // 15: 101.0 s, on floor > ramp > floor > ramp
  { cruise: 43.67, lookSec: 0.76, lookMin: 8.08, lookMax: 26.97, spring: 3.46, damper: 2.19 }, // 16: 100.1 s, on wall > floor > floor > ramp > floor
  { cruise: 43.11, lookSec: 0.73, lookMin: 9.77, lookMax: 32.09, spring: 3.93, damper: 3.89 }, // 17: 93.1 s, on floor > ramp > floor > floor > ramp > curve > floor > floor > floor > floor
  { cruise: 42.45, lookSec: 0.56, lookMin: 13.97, lookMax: 29.61, spring: 5.13, damper: 4.95 }, // 18: 107.0 s, on floor > ramp > wall > wall > floor > ramp > curve
  { cruise: 53.6, lookSec: 0.66, lookMin: 17.14, lookMax: 32.56, spring: 4.27, damper: 2.8 }, // 19: 86.7 s, on floor > floor > floor > floor > ramp
  { cruise: 43.72, lookSec: 0.76, lookMin: 10.47, lookMax: 36.4, spring: 5.72, damper: 4.88 }, // 20: 99.3 s, on floor > ramp > floor > wall
];

const fly = (levelNumber: number, tuning: PilotTuning) => {
  const level = getRingsCourse('gauntlet')[levelNumber - 1];
  const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: levelNumber });
  return runPilot(sim, level, gauntletLine(levelNumber), 110, tuning);
};

describe('Gauntlet: every level can be finished', () => {
  const course = getRingsCourse('gauntlet');

  it.each(course.map((l) => [l.number, l.title.en] as const))('level %i (%s) is cleared by the pilot, every ring passed', (number) => {
    const level = course[number - 1];
    const run = fly(number, CLEARS[number - 1]);
    expect(run.failure, `stopped at ${Math.round(run.reached * 100)}% of the line`).toBeNull();
    expect(run.cleared).toBe(true);
    expect(run.ringsPassed).toBe(level.rings.length);
    // Forty rings a level: about a minute at the pilot's pace.
    expect(run.seconds).toBeLessThan(110);
    // It drove on something on the way: the levels are not flown end to end.
    expect(run.contacts.length).toBeGreaterThan(0);
  });

  it('flies the same run twice', () => {
    expect(fly(1, CLEARS[0])).toEqual(fly(1, CLEARS[0]));
  });
});
