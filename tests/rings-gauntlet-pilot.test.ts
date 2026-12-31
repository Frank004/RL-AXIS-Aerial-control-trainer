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
  { cruise: 52.63, lookSec: 0.78, lookMin: 13.57, lookMax: 37.72, spring: 6.51, damper: 4.64 }, // 5: 89.3 s, on wall
  { cruise: 48.97, lookSec: 0.53, lookMin: 12.57, lookMax: 34.45, spring: 4.79, damper: 4.69 }, // 6: 83.4 s, on floor > ramp > floor > ramp
  { cruise: 46.02, lookSec: 0.79, lookMin: 12.41, lookMax: 31.29, spring: 6.25, damper: 4.5 }, // 7: 96.8 s, on wall > floor > ramp > wall > floor > ramp > wall > floor > floor > ramp
  { cruise: 54.57, lookSec: 0.46, lookMin: 15.49, lookMax: 38.86, spring: 2.73, damper: 2.23 }, // 8: 84.9 s, on ramp > floor > wall > wall > floor > floor > floor > floor > ramp
  { cruise: 38.56, lookSec: 0.58, lookMin: 10.93, lookMax: 27.98, spring: 5.25, damper: 5.68 }, // 9: 101.4 s, on floor > floor > ramp > floor > floor > floor
  { cruise: 41.49, lookSec: 0.7, lookMin: 13.63, lookMax: 35.07, spring: 4.54, damper: 5.16 }, // 10: 100.6 s, on ramp > wall > wall > floor > floor > ramp
  { cruise: 45.03, lookSec: 0.51, lookMin: 16.8, lookMax: 35.39, spring: 3.33, damper: 4.59 }, // 11: 83.4 s, on floor > ramp > floor > ramp > floor > floor > ramp
  { cruise: 57.96, lookSec: 0.65, lookMin: 11.07, lookMax: 36.48, spring: 3.09, damper: 2.55 }, // 12: 77.5 s, on ramp > curve > floor > curve > floor > ramp > floor > ramp > wall
  { cruise: 43.37, lookSec: 0.5, lookMin: 17.07, lookMax: 32.07, spring: 5.14, damper: 4.94 }, // 13: 103.7 s, on floor > ramp > floor > curve > floor > floor > floor > floor > ramp > wall > floor
  { cruise: 44.24, lookSec: 0.51, lookMin: 9.3, lookMax: 31.27, spring: 4.15, damper: 2.02 }, // 14: 97.1 s, on floor > ramp > wall > floor > floor > floor > floor > floor > ramp > curve > floor
  { cruise: 40.73, lookSec: 0.7, lookMin: 9.81, lookMax: 32.68, spring: 7.24, damper: 5.77 }, // 15: 101.0 s, on floor > ramp > floor > ramp
  { cruise: 43.67, lookSec: 0.76, lookMin: 8.08, lookMax: 26.97, spring: 3.46, damper: 2.19 }, // 16: 100.1 s, on wall > floor > floor > ramp > floor
  { cruise: 47.68, lookSec: 0.69, lookMin: 12.68, lookMax: 37.04, spring: 3.47, damper: 2.62 }, // 17: 80.0 s, on floor > ramp > floor > floor > ramp > curve > floor > floor > floor > floor
  { cruise: 39.96, lookSec: 0.66, lookMin: 13.86, lookMax: 39.03, spring: 3.38, damper: 5.07 }, // 18: 105.0 s, on wall > wall > floor > ramp > curve
  { cruise: 44.47, lookSec: 0.73, lookMin: 9.89, lookMax: 24.59, spring: 4.35, damper: 3.65 }, // 19: 103.5 s, on floor > floor > floor > floor > ramp > curve
  { cruise: 41.19, lookSec: 0.48, lookMin: 10.8, lookMax: 30.19, spring: 2.86, damper: 3.19 }, // 20: 83.8 s, on floor > ramp > floor > floor > ramp > wall > floor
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
