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
  { cruise: 50, lookSec: 0.45, lookMin: 14, lookMax: 30, spring: 4.5, damper: 3.2 }, // 1: 74.8 s, on floor > ramp > wall > floor > ramp > wall
  { cruise: 44.85, lookSec: 0.3, lookMin: 13.55, lookMax: 27.25, spring: 6.22, damper: 5.85 }, // 2: 90.1 s, on floor > wall > floor > ramp
  { cruise: 51.59, lookSec: 0.64, lookMin: 18.99, lookMax: 31.81, spring: 5.63, damper: 3.74 }, // 3: 90.7 s, on wall
  { cruise: 57.96, lookSec: 0.65, lookMin: 11.07, lookMax: 36.48, spring: 3.09, damper: 2.55 }, // 4: 65.9 s, on ramp
  { cruise: 39.99, lookSec: 0.73, lookMin: 12.14, lookMax: 27.48, spring: 5.11, damper: 4.11 }, // 5: 100.5 s, on curve > wall > curve > floor > ramp > curve > curve
  { cruise: 44.33, lookSec: 0.58, lookMin: 19.55, lookMax: 38.51, spring: 3.93, damper: 5.89 }, // 6: 84.1 s, on floor > ramp > floor > ramp
  { cruise: 42.63, lookSec: 0.54, lookMin: 15.86, lookMax: 27.44, spring: 3.95, damper: 2.92 }, // 7: 94.6 s, on wall > floor > ramp > wall > wall > floor > ramp
  { cruise: 41.02, lookSec: 0.71, lookMin: 19.68, lookMax: 26.53, spring: 3.12, damper: 2.83 }, // 8: 83.4 s, on wall > floor > ramp
  { cruise: 40.21, lookSec: 0.57, lookMin: 18.46, lookMax: 32.36, spring: 3.51, damper: 4.75 }, // 9: 89.7 s, on floor > floor > ramp > curve
  { cruise: 39.54, lookSec: 0.48, lookMin: 16.38, lookMax: 24.95, spring: 3.79, damper: 4.39 }, // 10: 92.7 s, on curve > ramp > wall
  { cruise: 42.02, lookSec: 0.71, lookMin: 18.57, lookMax: 23.24, spring: 8.82, damper: 5.94 }, // 11: 91.0 s, on wall
  { cruise: 40.56, lookSec: 0.34, lookMin: 13.15, lookMax: 26.36, spring: 3.62, damper: 2.93 }, // 12: 87.1 s, on curve > curve
  { cruise: 41.84, lookSec: 0.63, lookMin: 15.86, lookMax: 28.17, spring: 2.5, damper: 4.32 }, // 13: 89.1 s, on floor > ramp > floor > curve > floor > ramp > wall > curve
  { cruise: 45.67, lookSec: 0.49, lookMin: 18.34, lookMax: 27.54, spring: 3.06, damper: 4.49 }, // 14: 91.5 s, on curve > curve > wall
  { cruise: 43.98, lookSec: 0.67, lookMin: 19.37, lookMax: 24.56, spring: 2.71, damper: 4.49 }, // 15: 83.6 s, on floor > ramp
  { cruise: 43.73, lookSec: 0.78, lookMin: 11.72, lookMax: 28.89, spring: 3.04, damper: 2.41 }, // 16: 98.2 s, on curve > floor > ramp > floor
  { cruise: 55.25, lookSec: 0.59, lookMin: 10.37, lookMax: 33.29, spring: 4.99, damper: 4.35 }, // 17: 73.4 s, on floor > ramp
  { cruise: 39.51, lookSec: 0.44, lookMin: 19.04, lookMax: 27.21, spring: 5.73, damper: 5.23 }, // 18: 91.9 s, on wall > curve
  { cruise: 40.89, lookSec: 0.35, lookMin: 16.05, lookMax: 31.93, spring: 7.03, damper: 5.13 }, // 19: 109.7 s, on curve
  { cruise: 49.57, lookSec: 0.66, lookMin: 14.91, lookMax: 39.05, spring: 3.18, damper: 2.76 }, // 20: 87.8 s, on floor > ramp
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
