import { describe, expect, it } from 'vitest';
import { ENDLESS_STAGE_WAVES, endlessLevel, insertScore, type BoardEntry } from '../src/core/endless.ts';

const run = (score: number): BoardEntry => ({ score, waves: 1, level: 'easy', bestStreak: 0, date: `d${score}` });

describe('endless run', () => {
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
