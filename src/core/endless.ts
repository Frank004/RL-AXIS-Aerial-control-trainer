import { LEVELS, type Level, type RoundResult } from './scoring.ts';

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

/**
 * A run with infinite tries never ends on its own, so anything that adds up (score, waves, level
 * reached) only measures how long the player kept going. It is judged on rates instead: accuracy
 * over the whole run and over the latest poses, split by the level each pose was played at.
 */
/** Poses the recent-accuracy window looks back over. */
export const RECENT_WINDOW = 10;
export interface LevelAccuracy { level: Level; poses: number; hits: number; accuracy: number }
export interface InfiniteRating {
  poses: number; hits: number;
  /** Hits over poses, percent. 0 for a run with no poses. */
  accuracy: number;
  /** Accuracy over the latest `RECENT_WINDOW` poses (or fewer, early in the run). */
  recent: number;
  avgPct: number; medianErrDeg: number; bestStreak: number;
  /** Levels the run went through, in play order; a level with no poses is left out. */
  byLevel: LevelAccuracy[];
}

const pct = (hits: number, n: number) => (n === 0 ? 0 : (100 * hits) / n);

/** Rates an infinite run from its results. `round` of each result is its wave index, which gives the level it was played at. */
export function rateInfinite(results: RoundResult[], start: Level = 'easy', window = RECENT_WINDOW): InfiniteRating {
  const n = results.length;
  const hits = results.filter((r) => r.hit).length;
  const tail = results.slice(-window);
  const errs = results.map((r) => r.errorDeg).sort((a, b) => a - b);
  const medianErrDeg = n === 0 ? 0 : n % 2 ? errs[(n - 1) / 2] : (errs[n / 2 - 1] + errs[n / 2]) / 2;
  const byLevel: LevelAccuracy[] = [];
  for (const r of results) {
    const level = endlessLevel(r.round, start);
    let e = byLevel.find((x) => x.level === level);
    if (!e) byLevel.push((e = { level, poses: 0, hits: 0, accuracy: 0 }));
    e.poses++;
    if (r.hit) e.hits++;
  }
  for (const e of byLevel) e.accuracy = pct(e.hits, e.poses);
  return {
    poses: n, hits, accuracy: pct(hits, n), recent: pct(tail.filter((r) => r.hit).length, tail.length),
    avgPct: n ? results.reduce((a, r) => a + r.pct, 0) / n : 0, medianErrDeg,
    bestStreak: results.reduce((m, r) => Math.max(m, r.streak), 0), byLevel,
  };
}
