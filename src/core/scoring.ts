import { angleBetweenDeg, type Quat } from './math.ts';

export type Level = 'easy' | 'medium' | 'hard';
export type GuideMode = 'learn' | 'brief' | 'eval';
export const LEVELS: Level[] = ['easy', 'medium', 'hard'];
export const GUIDE_MODES: GuideMode[] = ['learn', 'brief', 'eval'];
export const ROUNDS_PER_MATCH = 10;

/**
 * Guide limits for a pass threshold, shared by the live hints and round validation so a round
 * that validates is one the on-screen hints can finish: inside `holdDeg` the guide stops asking
 * for small corrections; above `planMinDeg` a car that cannot roll the needed way goes round
 * through intermediate poses.
 */
export const hintLimits = (thresholdPct: number) => {
  const thr = thresholdDeg(thresholdPct);
  return { holdDeg: Math.max(2.5, thr * 0.35), planMinDeg: Math.max(8, thr * 0.6) };
};

/** Match a pose needs to count, percent. */
export const PASS_PCT = 90;
export interface LevelConfig { arrivalSec: number; thresholdPct: number; multiplier: number }
export const LEVEL_CONFIG: Record<Level, LevelConfig> = {
  // Every difficulty passes from 90%: a safe zone of 18 degrees.
  easy: { arrivalSec: 4, thresholdPct: PASS_PCT, multiplier: 1.0 },
  medium: { arrivalSec: 3, thresholdPct: PASS_PCT, multiplier: 1.25 },
  hard: { arrivalSec: 2.5, thresholdPct: PASS_PCT, multiplier: 1.5 },
};

export const matchPercent = (errorDeg: number) => Math.min(100, Math.max(0, 100 * (1 - errorDeg / 180)));
export const thresholdDeg = (pct: number) => 180 * (1 - pct / 100);
export const orientationErrorDeg = (a: Quat, b: Quat) => angleBetweenDeg(a, b);

export interface RoundResult {
  round: number; errorDeg: number; pct: number; hit: boolean;
  points: number; bonus: number; streak: number;
}

export interface Summary {
  hits: number; rounds: number; avgPct: number; medianErrDeg: number;
  bestStreak: number; score: number;
}

/** Arcade scoring for one match. Each round's result can be applied exactly once. */
export class Scorer {
  score = 0; streak = 0; bestStreak = 0;
  results: RoundResult[] = [];
  constructor(public level: Level) {}

  apply(round: number, errorDeg: number): RoundResult {
    const existing = this.results.find((r) => r.round === round);
    if (existing) return existing; // processed once per round
    const cfg = LEVEL_CONFIG[this.level];
    const pct = matchPercent(errorDeg);
    const hit = pct >= cfg.thresholdPct; // unrounded comparison
    let points = 0, bonus = 0;
    if (hit) {
      points = Math.round(pct * cfg.multiplier);
      this.streak += 1;
      if (this.streak % 3 === 0) bonus = 50;
    } else this.streak = 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.score += points + bonus;
    const res: RoundResult = { round, errorDeg, pct, hit, points, bonus, streak: this.streak };
    this.results.push(res);
    return res;
  }

  /** Drop the latest result for this round so a retry can be scored again. */
  undo(round: number): boolean {
    const last = this.results.at(-1);
    if (!last || last.round !== round) return false;
    this.results.pop();
    this.score = Math.max(0, this.score - last.points - last.bonus);
    this.streak = this.results.at(-1)?.streak ?? 0;
    this.bestStreak = this.results.reduce((m, r) => Math.max(m, r.streak), 0);
    return true;
  }

  summary(): Summary {
    const n = this.results.length;
    const errs = this.results.map((r) => r.errorDeg).sort((a, b) => a - b);
    const med = n === 0 ? 0 : n % 2 ? errs[(n - 1) / 2] : (errs[n / 2 - 1] + errs[n / 2]) / 2;
    return {
      hits: this.results.filter((r) => r.hit).length, rounds: n,
      avgPct: n ? this.results.reduce((a, r) => a + r.pct, 0) / n : 0,
      medianErrDeg: med, bestStreak: this.bestStreak, score: this.score,
    };
  }
}
