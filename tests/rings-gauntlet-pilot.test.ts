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
  { cruise: 48.91, lookSec: 0.57, lookMin: 15.15, lookMax: 36.1, spring: 2.76, damper: 4.98 }, // 1: 58.8 s, on floor > ramp > wall > floor > ramp > wall
  { cruise: 55.89, lookSec: 0.49, lookMin: 17.99, lookMax: 34.46, spring: 5.93, damper: 5.58 }, // 2: 59.3 s, on floor > wall > floor > ramp
  { cruise: 54.15, lookSec: 0.73, lookMin: 11.75, lookMax: 29.55, spring: 5.06, damper: 5.87 }, // 3: 66.9 s, on floor > ramp > wall > floor > ramp
  { cruise: 42.06, lookSec: 0.4, lookMin: 19.37, lookMax: 27.15, spring: 4.27, damper: 5.57 }, // 4: 71.5 s, on curve > floor > ramp > curve > wall
  { cruise: 49.84, lookSec: 0.53, lookMin: 16.04, lookMax: 28.08, spring: 3.38, damper: 2.7 }, // 5: 65.6 s, on curve > curve > floor > ramp > curve
  { cruise: 40.82, lookSec: 0.6, lookMin: 8.14, lookMax: 33.94, spring: 2.5, damper: 4.03 }, // 6: 70.3 s, on floor > ramp > curve > floor > ramp
  { cruise: 46.02, lookSec: 0.79, lookMin: 12.41, lookMax: 31.29, spring: 6.25, damper: 4.5 }, // 7: 70.3 s, on wall > floor > ramp > wall > curve > floor > ramp
  { cruise: 50, lookSec: 0.45, lookMin: 14, lookMax: 30, spring: 4.5, damper: 3.2 }, // 8: 65.7 s, on floor > ramp
  { cruise: 45.96, lookSec: 0.8, lookMin: 19.82, lookMax: 39.77, spring: 4.28, damper: 5.23 }, // 9: 68.9 s, on floor > ramp > curve > ramp
  { cruise: 59.59, lookSec: 0.75, lookMin: 15.03, lookMax: 33.05, spring: 3.3, damper: 4.91 }, // 10: 54.2 s, on curve
  { cruise: 42.63, lookSec: 0.54, lookMin: 15.86, lookMax: 27.44, spring: 3.95, damper: 2.92 }, // 11: 85.8 s, on floor > ramp
  { cruise: 54.48, lookSec: 0.7, lookMin: 18.54, lookMax: 34.64, spring: 4.92, damper: 5.47 }, // 12: 64.0 s, on curve
  { cruise: 51.31, lookSec: 0.61, lookMin: 16.88, lookMax: 26.5, spring: 5.17, damper: 3.42 }, // 13: 56.9 s, on floor > ramp > floor > curve > floor > ramp > floor
  { cruise: 42.92, lookSec: 0.75, lookMin: 18.42, lookMax: 26.23, spring: 2.87, damper: 2.92 }, // 14: 69.5 s, on curve > curve > curve > curve > curve
  { cruise: 40.21, lookSec: 0.57, lookMin: 18.46, lookMax: 32.36, spring: 3.51, damper: 4.75 }, // 15: 73.3 s, on floor > ramp > curve
  { cruise: 55.71, lookSec: 0.45, lookMin: 11.75, lookMax: 37.79, spring: 4.11, damper: 5.71 }, // 16: 67.9 s, on curve
  { cruise: 45.82, lookSec: 0.64, lookMin: 11.97, lookMax: 28.86, spring: 3.18, damper: 3.17 }, // 17: 54.5 s, on floor > ramp
  { cruise: 59.94, lookSec: 0.34, lookMin: 13.39, lookMax: 27.01, spring: 7.24, damper: 4.98 }, // 18: 59.6 s, on wall > curve
  { cruise: 45.97, lookSec: 0.75, lookMin: 15.31, lookMax: 35.33, spring: 3.54, damper: 5.53 }, // 19: 79.3 s, on curve
  { cruise: 46.57, lookSec: 0.69, lookMin: 11.73, lookMax: 37.67, spring: 3.14, damper: 4.62 }, // 20: 68.8 s, on ramp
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
