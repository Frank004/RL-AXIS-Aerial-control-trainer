import { describe, expect, it } from 'vitest';
import { generateSession, nextWave, TIMER_SECONDS } from '../src/core/rounds.ts';
import { LEVEL_CONFIG, thresholdDeg } from '../src/core/scoring.ts';
import { makeState, TICK_RATE } from '../src/core/physics.ts';
import { simulateGuided } from '../src/core/guide.ts';
import { DEFAULT_TUNING } from '../src/core/input.ts';
import { Rng } from '../src/core/rng.ts';
import { ENDLESS_LIVES, ENDLESS_STAGE_WAVES, endlessLevel, insertScore, runOver, type BoardEntry } from '../src/core/endless.ts';

const run = (score: number): BoardEntry => ({ score, waves: 1, level: 'easy', bestStreak: 0, date: `d${score}` });

describe('endless run', () => {
  it('ends on the last life, and never on a miss with infinite tries', () => {
    expect(runOver(ENDLESS_LIVES - 1, ENDLESS_LIVES)).toBe(false);
    expect(runOver(ENDLESS_LIVES, ENDLESS_LIVES)).toBe(true);
    expect(runOver(ENDLESS_LIVES + 5, ENDLESS_LIVES)).toBe(true);
    for (const misses of [0, 1, 3, 1000]) expect(runOver(misses, 0)).toBe(false);
  });

  it('steps from easy to medium to hard and stays there', () => {
    const n = ENDLESS_STAGE_WAVES;
    expect(endlessLevel(0)).toBe('easy');
    expect(endlessLevel(n - 1)).toBe('easy');
    expect(endlessLevel(n)).toBe('medium');
    expect(endlessLevel(2 * n - 1)).toBe('medium');
    expect(endlessLevel(2 * n)).toBe('hard');
    expect(endlessLevel(500)).toBe('hard');
    // the chosen difficulty is where the run starts
    expect(endlessLevel(0, 'medium')).toBe('medium');
    expect(endlessLevel(n, 'medium')).toBe('hard');
    expect(endlessLevel(0, 'hard')).toBe('hard');
    expect(endlessLevel(5 * n, 'hard')).toBe('hard');
  });

  it('a chosen timer sets every pose and stays solvable, in a match and in a run', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) for (const seconds of TIMER_SECONDS) {
      const thr = thresholdDeg(LEVEL_CONFIG[level].thresholdPct);
      const sess = generateSession(77, level, 6, undefined, seconds);
      expect(sess.seconds).toBe(seconds);
      let fallbacks = 0;
      for (const rd of sess.rounds) {
        expect(rd.durationTicks).toBe(Math.round(seconds * TICK_RATE));
        if (rd.separationDeg === 50) fallbacks++;
        const run = simulateGuided(makeState(rd.start), rd.target, rd.durationTicks, { tuning: DEFAULT_TUNING, rolls: { left: true, right: true, mod: true }, clocked: true });
        expect(run.finalErrDeg, `${level} ${seconds} s round ${rd.index}`).toBeLessThan(thr);
      }
      expect(fallbacks, `${level} ${seconds} s fallbacks`).toBeLessThanOrEqual(1);
      const w = nextWave(new Rng(5), level, makeState(), 0, undefined, DEFAULT_TUNING, seconds);
      expect(w.durationTicks).toBe(Math.round(seconds * TICK_RATE));
    }
    // no timer picked: the difficulty's own time, and the same rounds as before
    expect(generateSession(77, 'hard', 3).rounds).toEqual(generateSession(77, 'hard', 3, undefined, 0).rounds);
    expect(generateSession(77, 'hard', 3).rounds[0].durationTicks).toBe(Math.round(LEVEL_CONFIG.hard.arrivalSec * TICK_RATE));
  }, 60000);

  it('keeps the board sorted, capped, and reports the rank', () => {
    let board: BoardEntry[] = [];
    for (const s of [300, 100, 200]) board = insertScore(board, run(s), 3).board;
    expect(board.map((b) => b.score)).toEqual([300, 200, 100]);
    const mid = insertScore(board, run(250), 3);
    expect(mid.rank).toBe(1);
    expect(mid.board.map((b) => b.score)).toEqual([300, 250, 200]);
    expect(insertScore(board, run(50), 3).rank).toBe(-1);
  });

  it('places a tie below the earlier run', () => {
    const board = insertScore([run(200)], { ...run(200), date: 'later' }).board;
    expect(board.map((b) => b.date)).toEqual(['d200', 'later']);
  });
});
