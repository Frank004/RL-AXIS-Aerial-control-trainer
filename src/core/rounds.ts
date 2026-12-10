import { Rng } from './rng.ts';
import { qFromPYR, qMul, qNormalize, angleBetweenDeg, type Quat, type Vec3, RAD } from './math.ts';
import { LEVEL_CONFIG, ROUNDS_PER_MATCH, thresholdDeg, hintLimits, type Level } from './scoring.ts';
import { makeState, TICK_RATE, type RotState } from './physics.ts';
import { simulateGuided, ALL_ROLLS, type RollSet } from './guide.ts';
import { DEFAULT_TUNING } from './input.ts';

/** Bump when anything that changes generated rounds changes. Stored with every result. */
export const GENERATOR_VERSION = 'gen-8';
export const GHOST_DISTANCE = 46;
/** Timer lengths the player can pick, seconds per pose. Without one, the difficulty's own time is used. */
export const TIMER_SECONDS = [2, 2.5, 3, 4, 5, 6];
/** Margin left for the human to read the pose before the validated manoeuvre must start. */
export const REACTION_SEC = 0.7;

/** `reset` is all four wheels on the ball (a flip reset); `front` and `rear` are that pair of tyres alone. */
export type TouchPart = 'nose' | 'roof' | 'reset' | 'back' | 'front' | 'rear';
/** `dir` is the world direction from the car's centre to the ball's centre at contact. */
export interface BallSetup {
  part: TouchPart; dir: Vec3;
  /** No ghost car: only the contact counts, so the car may be turned any way about the contact line. */
  free?: boolean;
}

export interface Round {
  index: number;
  seed: number;
  start: Quat;
  target: Quat;
  /** Ghost start position; it travels in a straight line to the origin. */
  ghostFrom: Vec3;
  durationTicks: number;
  thresholdPct: number;
  separationDeg: number;
  startW?: Vec3;
  /** Ball touches: the ball that comes in with the ghost. */
  ball?: BallSetup;
}

export interface SessionSpec {
  seed: number; level: Level; generator: string; rounds: Round[];
  /** Timer the player picked, seconds per pose; 0 or missing means the difficulty's own time. */
  seconds?: number;
}

function ghostStart(r: Rng): Vec3 {
  // Arc in front of the fixed camera so the incoming pose is always readable.
  const az = r.range(-34, 16) * RAD, el = r.range(2, 11) * RAD;
  return [Math.sin(az) * Math.cos(el) * GHOST_DISTANCE, Math.sin(el) * GHOST_DISTANCE, Math.cos(az) * Math.cos(el) * GHOST_DISTANCE];
}

function pickDelta(r: Rng, level: Level): Quat {
  const a = [0, 0, 0];
  if (level === 'easy') {
    // One axis. (Lower bound sits above the 27 deg safe zone so neutral input never passes.)
    a[r.int(3)] = r.sign() * r.range(40, 70);
  } else if (level === 'medium') {
    const skip = r.int(3);
    for (let i = 0; i < 3; i++) if (i !== skip) a[i] = r.sign() * r.range(18, 65);
  } else {
    for (let i = 0; i < 3; i++) a[i] = r.sign() * r.range(25, 110);
  }
  return qFromPYR(a[0], a[1], a[2]);
}

const SEP: Record<Level, [number, number]> = { easy: [40, 70.01], medium: [30, 90], hard: [60, 150] };

function pickStart(r: Rng, level: Level): Quat {
  if (level !== 'hard') return [0, 0, 0, 1];
  // Variable start, including inverted cars.
  return qFromPYR(r.range(-35, 35), r.range(-70, 70), r.next() < 0.35 ? 180 + r.range(-30, 30) : r.range(-60, 60));
}

/**
 * `rolls` is the set of roll inputs the player uses: every round is validated as reachable
 * with only those, so the hint never leads to a pose that cannot be made in time.
 */
export function generateSession(seed: number, level: Level, count = ROUNDS_PER_MATCH, rolls: RollSet = ALL_ROLLS, seconds = 0): SessionSpec {
  const master = new Rng(seed ^ (level === 'easy' ? 0x1111 : level === 'medium' ? 0x2222 : 0x3333));
  const cfg = LEVEL_CONFIG[level];
  const durationTicks = Math.round((seconds || cfg.arrivalSec) * TICK_RATE);
  const budget = durationTicks - Math.round(REACTION_SEC * TICK_RATE);
  const tol = thresholdDeg(cfg.thresholdPct) * 0.6;
  const rounds: Round[] = [];
  let prevTarget: Quat | null = null;
  for (let i = 0; i < count; i++) {
    const roundSeed = master.u32();
    const r = new Rng(roundSeed);
    let chosen: Round | null = null;
    for (let attempt = 0; attempt < 60 && !chosen; attempt++) {
      const start = pickStart(r, level);
      const target = qNormalize(qMul(start, pickDelta(r, level)));
      const ghostFrom = ghostStart(r);
      const sep = angleBetweenDeg(start, target);
      if (sep < SEP[level][0] || sep > SEP[level][1]) continue;
      if (prevTarget && angleBetweenDeg(prevTarget, target) < 20) continue; // no near-repeats
      // Reachable inside the time budget, checked with the simulator itself.
      const run = simulateGuided(makeState(start), target, budget, { tuning: DEFAULT_TUNING, rolls, fast: true, clocked: true, ...hintLimits(cfg.thresholdPct) });
      if (run.finalErrDeg > tol) continue;
      chosen = { index: i, seed: roundSeed, start, target, ghostFrom, durationTicks, thresholdPct: cfg.thresholdPct, separationDeg: sep };
    }
    if (!chosen) {
      // Deterministic fallback: a simple single-axis pose that always fits.
      const start: Quat = [0, 0, 0, 1];
      const target = qFromPYR(0, (i % 2 ? 1 : -1) * 50, 0);
      chosen = { index: i, seed: roundSeed, start, target, ghostFrom: ghostStart(r), durationTicks, thresholdPct: cfg.thresholdPct, separationDeg: 50 };
    }
    prevTarget = chosen.target;
    rounds.push(chosen);
  }
  return { seed, level, generator: GENERATOR_VERSION, rounds, seconds };
}

/**
 * Endless run: the next wave starts from wherever the car is right now, spin included.
 * The pose is checked as reachable from that exact state with the player's roll inputs.
 */
export function nextWave(r: Rng, level: Level, state: RotState, index: number, rolls: RollSet = ALL_ROLLS, tuning = DEFAULT_TUNING, seconds = 0): Round {
  const cfg = LEVEL_CONFIG[level];
  const durationTicks = Math.round((seconds || cfg.arrivalSec) * TICK_RATE);
  const budget = durationTicks - Math.round(REACTION_SEC * TICK_RATE);
  const tol = thresholdDeg(cfg.thresholdPct) * 0.6;
  const start = qNormalize([state[0], state[1], state[2], state[3]]);
  const startW: Vec3 = [state[4], state[5], state[6]];
  const seed = r.u32();
  const base = { index, seed, start, startW, durationTicks, thresholdPct: cfg.thresholdPct };
  for (let attempt = 0; attempt < 10; attempt++) {
    const target = qNormalize(qMul(start, pickDelta(r, level)));
    const ghostFrom = ghostStart(r);
    const sep = angleBetweenDeg(start, target);
    if (sep < SEP[level][0] || sep > SEP[level][1]) continue;
    const run = simulateGuided(makeState(start, startW), target, budget, { tuning, rolls, fast: true, clocked: true, ...hintLimits(cfg.thresholdPct) });
    if (run.finalErrDeg > tol) continue;
    return { ...base, target, ghostFrom, separationDeg: sep };
  }
  // Fallback: one stick-only turn that always fits.
  const target = qNormalize(qMul(start, qFromPYR(0, r.sign() * 50, 0)));
  return { ...base, target, ghostFrom: ghostStart(r), separationDeg: 50 };
}

/** Ghost position at a (possibly fractional) tick: straight line, arriving exactly at durationTicks. */
export function ghostPosition(round: Pick<Round, 'ghostFrom' | 'durationTicks'>, tick: number): Vec3 {
  const k = Math.max(0, 1 - tick / round.durationTicks);
  return [round.ghostFrom[0] * k, round.ghostFrom[1] * k, round.ghostFrom[2] * k];
}

/** Named practice poses (pitch, yaw, roll in degrees). */
export const POSE_LIBRARY: { id: string; pyr: [number, number, number] }[] = [
  { id: 'noseUp45', pyr: [45, 0, 0] },
  { id: 'noseDown45', pyr: [-45, 0, 0] },
  { id: 'yawRight60', pyr: [0, 60, 0] },
  { id: 'rollLeft90', pyr: [0, 0, -90] },
  { id: 'rollRight90', pyr: [0, 0, 90] },
  { id: 'inverted', pyr: [0, 0, 180] },
  { id: 'pitchRoll', pyr: [40, 0, 60] },
  { id: 'pitchRollMirror', pyr: [40, 0, -60] },
  { id: 'vertical', pyr: [90, 0, 0] },
  { id: 'corkscrew', pyr: [30, -50, 120] },
  { id: 'backward', pyr: [0, 180, 0] },
];
