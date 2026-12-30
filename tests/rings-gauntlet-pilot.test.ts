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
  { cruise: 45.03, lookSec: 0.51, lookMin: 16.8, lookMax: 35.39, spring: 3.33, damper: 4.59 }, // 1: 81.9 s, on floor > ramp > wall > wall
  { cruise: 47.13, lookSec: 0.33, lookMin: 14.97, lookMax: 37.51, spring: 4.39, damper: 5.98 }, // 2: 104.3 s, on floor > ramp
  { cruise: 44.76, lookSec: 0.76, lookMin: 13.69, lookMax: 24.63, spring: 3.09, damper: 5 }, // 3: 99.7 s, on floor > ramp > wall > floor > ramp > wall
  { cruise: 50, lookSec: 0.45, lookMin: 14, lookMax: 30, spring: 4.5, damper: 3.2 }, // 4: 77.2 s, on curve > floor > ramp > curve
  { cruise: 50.02, lookSec: 0.4, lookMin: 18.93, lookMax: 32.59, spring: 2.57, damper: 3.26 }, // 5: 90.1 s, on curve > wall > wall > floor > ramp > curve > curve
  { cruise: 45.26, lookSec: 0.52, lookMin: 12.55, lookMax: 23.81, spring: 8.29, damper: 5.76 }, // 6: 91.4 s, on floor > ramp > floor > ramp
  { cruise: 45.38, lookSec: 0.49, lookMin: 11.64, lookMax: 36.29, spring: 5.38, damper: 4.77 }, // 7: 91.7 s, on wall > floor > ramp > wall > floor > ramp > wall > floor > ramp
  { cruise: 53.58, lookSec: 0.64, lookMin: 16.22, lookMax: 33.26, spring: 2.9, damper: 3.92 }, // 8: 87.5 s, on floor > ramp > floor > wall > wall > floor > floor > floor > ramp
  { cruise: 50.07, lookSec: 0.38, lookMin: 8.79, lookMax: 23.36, spring: 2.57, damper: 3.82 }, // 9: 87.7 s, on floor > floor > ramp > floor > floor > floor > floor
  { cruise: 46.33, lookSec: 0.33, lookMin: 18.67, lookMax: 31.92, spring: 4.08, damper: 5.03 }, // 10: 97.1 s, on curve > floor > ramp > wall > floor > ramp
  { cruise: 54.5, lookSec: 0.51, lookMin: 14.32, lookMax: 23.71, spring: 2.82, damper: 2.07 }, // 11: 72.1 s, on floor > ramp > floor > floor > floor
  { cruise: 39, lookSec: 0.71, lookMin: 14.43, lookMax: 37.07, spring: 2.92, damper: 4.91 }, // 12: 100.8 s, on curve > floor > ramp > wall > floor
  { cruise: 46.21, lookSec: 0.77, lookMin: 12.58, lookMax: 36.4, spring: 3.02, damper: 2.76 }, // 13: 86.7 s, on floor > curve > floor > floor > floor > ramp > curve
  { cruise: 51.25, lookSec: 0.42, lookMin: 11.47, lookMax: 30.54, spring: 6.56, damper: 5.62 }, // 14: 95.8 s, on floor > ramp > wall > wall > curve > floor > ramp > floor > ramp
  { cruise: 43.24, lookSec: 0.65, lookMin: 14.19, lookMax: 31.77, spring: 4.43, damper: 2.69 }, // 15: 89.6 s, on floor > ramp
  { cruise: 43.75, lookSec: 0.42, lookMin: 14.54, lookMax: 26.3, spring: 2.59, damper: 4.38 }, // 16: 96.0 s, on floor > ramp > wall > wall > floor > ramp > floor
  { cruise: 46.44, lookSec: 0.67, lookMin: 19.93, lookMax: 37.95, spring: 3.38, damper: 3.35 }, // 17: 82.8 s, on floor > ramp > curve > floor > floor > floor
  { cruise: 39.29, lookSec: 0.76, lookMin: 17.92, lookMax: 23.59, spring: 3.49, damper: 4.65 }, // 18: 109.1 s, on floor > ramp > wall > wall > floor > ramp > curve > curve
  { cruise: 41.43, lookSec: 0.5, lookMin: 8.7, lookMax: 34.26, spring: 2.61, damper: 3.22 }, // 19: 102.7 s, on floor > floor > floor > floor > ramp > curve > floor
  { cruise: 42.99, lookSec: 0.79, lookMin: 8.15, lookMax: 38.53, spring: 3.33, damper: 2.67 }, // 20: 97.6 s, on floor > ramp > floor > ramp > wall > wall > floor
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
