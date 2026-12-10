import { Rng } from './rng.ts';
import { qAxisAngle, qBetween, qFromPYR, qMul, qNormalize, qRotate, angleBetweenDeg, RAD, type Quat, type Vec3 } from './math.ts';
import { LEVEL_CONFIG, thresholdDeg, hintLimits, type Level } from './scoring.ts';
import { makeState, TICK_RATE, type RotState } from './physics.ts';
import { simulateGuided, ALL_ROLLS, type RollSet } from './guide.ts';
import { DEFAULT_TUNING } from './input.ts';
import { GHOST_DISTANCE, REACTION_SEC, TIMER_SECONDS, type Round, type TouchPart } from './rounds.ts';

/** Body axis that meets the ball for each kind of touch (nose = +Z, roof = +Y). */
export const PART_AXIS: Record<TouchPart, Vec3> = { nose: [0, 0, 1], roof: [0, 1, 0], wheels: [0, -1, 0] };
/** Touches a level can ask for. */
export const TOUCH_PARTS: Record<Level, TouchPart[]> = { easy: ['nose'], medium: ['nose', 'roof'], hard: ['nose', 'roof', 'wheels'] };
/** Timer lengths the player can pick, seconds per touch. Without one, the difficulty's own time is used. */
export const TOUCH_SECONDS = TIMER_SECONDS;
/** Largest extra turn about the contact line, degrees: 0 keeps the shortest way to the touch. */
const TWIST: Record<Level, number> = { easy: 0, medium: 40, hard: 90 };
/** Turn needed per wave. The lower bound stays above the safe zone so holding still never scores. */
const SEP: Record<Level, [number, number]> = { easy: [32, 80], medium: [30, 100], hard: [45, 150] };

/** Where the ball sits at contact: above and beyond the car as the fixed camera sees it, so it never hides the ghost. */
function ballDir(r: Rng): Vec3 {
  const az = r.range(-60, 60) * RAD, el = r.range(6, 40) * RAD;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}
/** Where the pair starts: kept low enough that the ball clears the HUD while it is far away. */
function pairStart(r: Rng): Vec3 {
  const az = r.range(-30, 14) * RAD, el = r.range(3, 10) * RAD;
  return [Math.sin(az) * Math.cos(el) * GHOST_DISTANCE, Math.sin(el) * GHOST_DISTANCE, Math.cos(az) * Math.cos(el) * GHOST_DISTANCE];
}

/** Pose that puts `part` on a ball lying along `dir`, reached from `start` by the shortest turn plus `twistDeg` about the contact line. */
export function touchPose(start: Quat, part: TouchPart, dir: Vec3, twistDeg = 0): Quat {
  const aim = qMul(qBetween(qRotate(start, PART_AXIS[part]), dir), start); // world-frame turn, so it goes on the left
  return qNormalize(qMul(qAxisAngle(dir, twistDeg * RAD), aim));
}

/**
 * Ball touches: the next wave starts from wherever the car is right now, spin included.
 * A ball comes in with the ghost and the ghost's pose is the one that meets it with the nose,
 * the roof or the wheels. Checked as reachable from that exact state with the player's roll inputs.
 * `free` is the run without a ghost car: only the contact counts, so no twist is asked for.
 * `seconds` sets the timer for every touch; left out (or 0), each difficulty keeps its own time.
 */
export function nextTouch(r: Rng, level: Level, state: RotState, index: number, rolls: RollSet = ALL_ROLLS, tuning = DEFAULT_TUNING, o: { free?: boolean; seconds?: number } = {}): Round {
  const cfg = LEVEL_CONFIG[level];
  const durationTicks = Math.round((o.seconds || cfg.arrivalSec) * TICK_RATE);
  const budget = durationTicks - Math.round(REACTION_SEC * TICK_RATE);
  const tol = thresholdDeg(cfg.thresholdPct) * 0.6;
  const start = qNormalize([state[0], state[1], state[2], state[3]]);
  const startW: Vec3 = [state[4], state[5], state[6]];
  const seed = r.u32();
  const base = { index, seed, start, startW, durationTicks, thresholdPct: cfg.thresholdPct };
  const parts = TOUCH_PARTS[level];
  for (let attempt = 0; attempt < 14; attempt++) {
    const part = parts[r.int(parts.length)];
    const dir = ballDir(r);
    const twist = TWIST[level] && !o.free ? r.range(-TWIST[level], TWIST[level]) : 0;
    const ghostFrom = pairStart(r);
    const target = touchPose(start, part, dir, twist);
    const sep = angleBetweenDeg(start, target);
    if (sep < SEP[level][0] || sep > SEP[level][1]) continue;
    const run = simulateGuided(makeState(start, startW), target, budget, { tuning, rolls, fast: true, clocked: true, ...hintLimits(cfg.thresholdPct) });
    if (run.finalErrDeg > tol) continue;
    return { ...base, target, ghostFrom, separationDeg: sep, ball: { part, dir, free: !!o.free } };
  }
  // Fallback: one stick-only turn that always fits, with the ball placed where the nose ends up.
  const side = (s: number) => { const q = qNormalize(qMul(start, qFromPYR(0, s * 50, 0))); return { q, dir: qRotate(q, PART_AXIS.nose) }; };
  const a = side(1), b = side(-1);
  const f = a.dir[2] >= b.dir[2] ? a : b; // the side that keeps the ball beyond the car
  return { ...base, target: f.q, ghostFrom: pairStart(r), separationDeg: 50, ball: { part: 'nose', dir: f.dir, free: !!o.free } };
}
