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
  { cruise: 59.44, lookSec: 0.43, lookMin: 15.9, lookMax: 30.19, spring: 6.32, damper: 4.82 },
  { cruise: 43.69, lookSec: 0.7, lookMin: 13.19, lookMax: 37.03, spring: 8.21, damper: 2.01 },
  { cruise: 49.65, lookSec: 0.3, lookMin: 12.67, lookMax: 37.86, spring: 6.68, damper: 2.3 },
];

const fly = (levelNumber: number, tuning: PilotTuning) => {
  const level = getRingsCourse('gauntlet')[levelNumber - 1];
  const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: levelNumber });
  return runPilot(sim, level, gauntletLine(levelNumber), 60, tuning);
};

describe('Gauntlet: every level can be finished', () => {
  const course = getRingsCourse('gauntlet');

  it.each(course.map((l) => [l.number, l.title.en] as const))('level %i (%s) is cleared by the pilot, every ring passed', (number) => {
    const level = course[number - 1];
    const run = fly(number, CLEARS[number - 1]);
    expect(run.failure, `stopped at ${Math.round(run.reached * 100)}% of the line`).toBeNull();
    expect(run.cleared).toBe(true);
    expect(run.ringsPassed).toBe(level.rings.length);
    expect(run.seconds).toBeLessThan(40);
    // It drove on something on the way: the levels are not flown end to end.
    expect(run.contacts.length).toBeGreaterThan(0);
  });

  it('flies the same run twice', () => {
    expect(fly(1, CLEARS[0])).toEqual(fly(1, CLEARS[0]));
  });
});
