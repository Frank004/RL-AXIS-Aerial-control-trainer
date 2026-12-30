import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RingsSim, getRingsCourse } from '../src/core/rings/index.ts';
import { gauntletLine } from '../src/core/rings/gauntlet.ts';
import { PILOT_DEFAULT, runPilot, type PilotTuning } from './helpers/gauntlet-pilot.ts';

/**
 * Proof that each Gauntlet level can be finished: a scripted pilot flies it through the real sim,
 * with the same inputs a player has. The pilot is a test tool, not a measure of difficulty, and
 * its flying is sensitive to its settings, so each level keeps the settings found to clear it.
 *
 * After editing a level, look for new settings with
 *   GAUNTLET_SWEEP=400 npx vitest run tests/rings-gauntlet-pilot.test.ts -t sweep
 * and paste the settings it writes for the level to tests/.artifacts/gauntlet-sweep.txt.
 * A level that no settings clear is a finding about the level, not something to hide by
 * loosening this test.
 */
const CLEARS: readonly PilotTuning[] = [
  { cruise: 57.26, lookSec: 0.71, lookMin: 16.43, lookMax: 35.88, spring: 7.54, damper: 5.13 },
  { cruise: 54.35, lookSec: 0.49, lookMin: 19.59, lookMax: 36.13, spring: 4.96, damper: 5.54 },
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

  const sweep = Number(process.env.GAUNTLET_SWEEP) || 0;
  it.skipIf(!sweep)('sweep: looks for settings that clear each level', () => {
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const between = (a: number, b: number) => +(a + (b - a) * rnd()).toFixed(2);
    const found: string[] = [];
    for (const level of course) {
      let best: { tuning: PilotTuning; seconds: number } | null = null;
      let clears = 0;
      for (let i = 0; i < sweep; i++) {
        const tuning: PilotTuning = i === 0 ? PILOT_DEFAULT : {
          cruise: between(38, 60), lookSec: between(0.3, 0.8), lookMin: between(8, 20), lookMax: between(22, 40), spring: between(2.5, 9), damper: between(2, 6),
        };
        const run = fly(level.number, tuning);
        if (!run.cleared) continue;
        clears++;
        if (!best || run.seconds < best.seconds) best = { tuning, seconds: run.seconds };
      }
      found.push(`L${level.number}: ${clears}/${sweep} clear ${best ? `${JSON.stringify(best.tuning)} in ${best.seconds.toFixed(1)} s` : 'NONE'}`);
    }
    mkdirSync('tests/.artifacts', { recursive: true });
    writeFileSync('tests/.artifacts/gauntlet-sweep.txt', `${found.join('\n')}\n`);
  }, 600_000);
});
