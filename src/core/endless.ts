import { LEVELS, type Level } from './scoring.ts';

/** Misses that end an endless run, by default. */
export const ENDLESS_LIVES = 3;
/** Tries the player can pick for a run: a few misses end it, or 0 for a run that only ends when the player stops. */
export const ENDLESS_LIVES_OPTIONS = [ENDLESS_LIVES, 0] as const;
/** True once the misses have used up the lives. A run with 0 lives never ends on a miss. */
export function runOver(misses: number, lives: number): boolean { return lives > 0 && misses >= lives; }
/** Waves played on easy, then on medium, before the run settles on hard. */
export const ENDLESS_STAGE_WAVES = 12;
export const ENDLESS_BOARD_SIZE = 10;

/** Difficulty of a wave by its position in the run: it starts at `start` and steps up every stage until hard, for good. */
export function endlessLevel(waveIndex: number, start: Level = 'easy'): Level {
  return LEVELS[Math.min(LEVELS.length - 1, LEVELS.indexOf(start) + Math.floor(waveIndex / ENDLESS_STAGE_WAVES))];
}

export interface BoardEntry { score: number; waves: number; level: Level; bestStreak: number; date: string }

/**
 * Adds a run to a top-score board (highest score first; an earlier run keeps its place on a tie).
 * Returns the new board and the run's position in it, or -1 if it did not make the cut.
 */
export function insertScore(board: BoardEntry[], entry: BoardEntry, size = ENDLESS_BOARD_SIZE): { board: BoardEntry[]; rank: number } {
  let rank = board.findIndex((b) => entry.score > b.score);
  if (rank < 0) rank = board.length;
  const next = [...board.slice(0, rank), entry, ...board.slice(rank)].slice(0, size);
  return { board: next, rank: rank < size ? rank : -1 };
}
