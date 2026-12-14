import { describe, expect, it } from 'vitest';
import { generateSession, nextWave, TIMER_SECONDS } from '../src/core/rounds.ts';
import { LEVEL_CONFIG, thresholdDeg, type RoundResult } from '../src/core/scoring.ts';
import { makeState, TICK_RATE } from '../src/core/physics.ts';
import { simulateGuided } from '../src/core/guide.ts';
import { DEFAULT_TUNING } from '../src/core/input.ts';
import { Rng } from '../src/core/rng.ts';
import { ENDLESS_LIVES, ENDLESS_STAGE_WAVES, RECENT_WINDOW, endlessLevel, insertScore, rateInfinite, runOver, type BoardEntry } from '../src/core/endless.ts';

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

describe('infinite tries are judged on rates, not totals', () => {
  const res = (round: number, hit: boolean, streak = 0): RoundResult => ({ round, errorDeg: hit ? 5 : 40, pct: hit ? 97.2 : 77.8, hit, points: 0, bonus: 0, streak });

  it('a run with no poses rates zero everywhere without dividing by zero', () => {
    const r = rateInfinite([]);
    expect(r).toEqual({ poses: 0, hits: 0, accuracy: 0, recent: 0, avgPct: 0, medianErrDeg: 0, bestStreak: 0, byLevel: [] });
  });

  it('splits accuracy by the level each wave was played at, in play order', () => {
    const n = ENDLESS_STAGE_WAVES;
    const results: RoundResult[] = [];
    for (let i = 0; i < n; i++) results.push(res(i, true)); // easy: all hit
    for (let i = n; i < 2 * n; i++) results.push(res(i, i % 2 === 0)); // medium: half
    for (let i = 2 * n; i < 2 * n + 4; i++) results.push(res(i, false)); // hard: none
    const r = rateInfinite(results, 'easy');
    expect(r.poses).toBe(2 * n + 4);
    expect(r.hits).toBe(n + n / 2);
    expect(r.accuracy).toBeCloseTo((100 * (n + n / 2)) / (2 * n + 4), 6);
    expect(r.byLevel.map((l) => [l.level, l.poses, l.accuracy])).toEqual([['easy', n, 100], ['medium', n, 50], ['hard', 4, 0]]);
    // the same waves played from medium are medium then hard
    expect(rateInfinite(results, 'medium').byLevel.map((l) => l.level)).toEqual(['medium', 'hard']);
  });

  it('recent accuracy looks at the last window only, and the whole run early on', () => {
    const results = [res(0, false), res(1, false), res(2, true)];
    expect(rateInfinite(results).recent).toBeCloseTo(100 / 3, 6);
    const long = [...Array.from({ length: 30 }, (_, i) => res(i, false)), ...Array.from({ length: RECENT_WINDOW }, (_, i) => res(30 + i, true))];
    const r = rateInfinite(long);
    expect(r.recent).toBe(100);
    expect(r.accuracy).toBe(25);
    expect(rateInfinite(long, 'easy', 20).recent).toBe(50);
  });

  it('carries the match average, median error and best streak', () => {
    const r = rateInfinite([res(0, true, 1), res(1, true, 2), res(2, false, 0), res(3, true, 1)]);
    expect(r.bestStreak).toBe(2);
    expect(r.medianErrDeg).toBe(5);
    expect(r.avgPct).toBeCloseTo((97.2 * 3 + 77.8) / 4, 6);
  });
});
