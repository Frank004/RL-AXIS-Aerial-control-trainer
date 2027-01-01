import { describe, expect, it } from 'vitest';
import { RingsSim, getRingsCourse } from '../src/core/rings/index.ts';
import { gauntletLine } from '../src/core/rings/gauntlet.ts';
import { CLEARS_1 } from './helpers/gauntlet-clears-1.ts';
import { CLEARS_2 } from './helpers/gauntlet-clears-2.ts';
import { CLEARS_3 } from './helpers/gauntlet-clears-3.ts';
import { CLEARS_4 } from './helpers/gauntlet-clears-4.ts';
import { PILOT_MAX_SEC, runPilot, type PilotTuning } from './helpers/gauntlet-pilot.ts';

/**
 * Proof that each Gauntlet level can be finished: a scripted pilot flies it through the real sim,
 * with the same inputs a player has. The pilot is a test tool, not a measure of difficulty, and
 * its flying is sensitive to its settings, so each level keeps the settings found to clear it.
 *
 * After editing a level, look for new settings with
 *   node scripts/gauntlet-sweep.ts
 * and paste the line it prints for the level into its world's file (tests/helpers/gauntlet-clears-N.ts).
 * A level that no settings clear is a finding about
 * the level, not something to hide by loosening this test.
 *
 * The settings kept must clear the level on every platform the tests run on: a Mac (arm64) and CI
 * (Linux x64). `Math.sin` and its like differ in the last bit between Node's builds for the two,
 * and the pilot's flying turns that into another run, so settings found on one do not, as a rule,
 * clear on the other: replay them there with scripts/gauntlet-platforms.ts before pasting them
 * (docs/CI.md, «El piloto de Retro y la plataforma»).
 */
const CLEARS: readonly PilotTuning[] = [...CLEARS_1, ...CLEARS_2, ...CLEARS_3, ...CLEARS_4];

const fly = (levelNumber: number, tuning: PilotTuning) => {
  const level = getRingsCourse('gauntlet')[levelNumber - 1];
  const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: levelNumber });
  return runPilot(sim, level, gauntletLine(levelNumber), PILOT_MAX_SEC, tuning);
};

describe('Gauntlet: every level can be finished', () => {
  const course = getRingsCourse('gauntlet');

  it.each(course.map((l) => [l.number, l.title.en] as const))('level %i (%s) is cleared by the pilot, every ring passed', (number) => {
    const level = course[number - 1];
    const run = fly(number, CLEARS[number - 1]);
    expect(run.failure, `stopped at ${Math.round(run.reached * 100)}% of the line`).toBeNull();
    expect(run.cleared).toBe(true);
    expect(run.ringsPassed).toBe(level.rings.length);
    // Forty rings a level, and room for the long way round its pieces: two minutes and a half at the pilot's pace at most.
    expect(run.seconds).toBeLessThan(PILOT_MAX_SEC);
    // It drove on something on the way: the levels are not flown end to end.
    expect(run.contacts.length).toBeGreaterThan(0);
  });

  it('flies the same run twice', () => {
    expect(fly(1, CLEARS[0])).toEqual(fly(1, CLEARS[0]));
  });
});
