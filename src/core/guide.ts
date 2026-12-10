/**
 * Stick guidance: beam search over physical controller actions, evaluated with the
 * same stepRotation() that drives the player's car.
 */
import { DT, TICK_RATE, STATE_SIZE, stepRotation, errRad, type RotState } from './physics.ts';
import { processInput, type InputTuning, type RawInput } from './input.ts';
import type { Quat } from './math.ts';

export type RollAction = 'none' | 'left' | 'right' | 'mod';
export interface GuideAction { sx: number; sy: number; roll: RollAction }
export type GuidePhase = 'rotate' | 'brake' | 'hold';

export interface GuideResult {
  action: GuideAction;
  phase: GuidePhase;
  /** Predicted error (deg) at the end of the searched horizon (at contact when the clock is inside it). */
  predictedErrDeg: number;
  errDeg: number;
  sequence: GuideAction[];
  /** Ticks the first action was planned for; re-plan at least this often. */
  segTicks: number;
}

export interface GuideOptions {
  tuning: InputTuning;
  /** Which roll actions the player has bound. */
  rolls: { left: boolean; right: boolean; mod: boolean };
  /** Ticks until contact, or null when there is no clock. */
  remainingTicks: number | null;
  prev?: GuideAction | null;
  /** Cheaper search for offline validation and long demos. */
  fast?: boolean;
  /** Error (deg) under which a slow car is told to hold. Defaults to a tight 2.5. */
  holdDeg?: number;
}
export type RollSet = GuideOptions['rolls'];
export const ALL_ROLLS: RollSet = { left: true, right: true, mod: true };

export const NEUTRAL_ACTION: GuideAction = { sx: 0, sy: 0, roll: 'none' };
export const SEG_TICKS = 15; // 125 ms
const HOLD_ERR_DEG = 2.5, HOLD_SPEED = 0.25;

export function actionToRaw(a: GuideAction): RawInput {
  return { sx: a.sx, sy: a.sy, rollLeft: a.roll === 'left' ? 1 : 0, rollRight: a.roll === 'right' ? 1 : 0, airRoll: a.roll === 'mod' };
}
export const sameAction = (a: GuideAction, b: GuideAction) => a.sx === b.sx && a.sy === b.sy && a.roll === b.roll;

const S = Math.SQRT1_2;
const DIRS: [number, number][] = [[1, 0], [S, S], [0, 1], [-S, S], [-1, 0], [-S, -S], [0, -1], [S, -S]];

interface Cand { a: GuideAction; p: number; y: number; r: number }

function buildActions(o: GuideOptions, full: boolean): Cand[] {
  const rolls: RollAction[] = ['none'];
  if (o.rolls.left) rolls.push('left');
  if (o.rolls.right) rolls.push('right');
  if (o.rolls.mod) rolls.push('mod');
  const sticks: [number, number][] = [[0, 0]];
  for (const m of full ? [1, 0.5] : [1]) for (const d of DIRS) sticks.push([d[0] * m, d[1] * m]);
  const out: Cand[] = [];
  const seen = new Set<string>();
  for (const roll of rolls) for (const [sx, sy] of sticks) {
    const a: GuideAction = { sx, sy, roll };
    const e = processInput(actionToRaw(a), o.tuning);
    const key = `${e.pitch.toFixed(3)},${e.yaw.toFixed(3)},${e.roll.toFixed(3)}`;
    if (seen.has(key)) continue; // e.g. modifier with a centred stick equals neutral
    seen.add(key);
    out.push({ a, p: e.pitch, y: e.yaw, r: e.roll });
  }
  return out;
}

/** Leaf cost: error after an idealised constant-deceleration stop, plus a little residual-speed pressure. */
const BRAKE_ACCEL = 10; // rad/s^2, conservative across axes
function leafCost(s: RotState, t: Quat, atContact: boolean): number {
  const wx = s[4], wy = s[5], wz = s[6];
  const sp = Math.sqrt(wx * wx + wy * wy + wz * wz);
  if (atContact || sp < 1e-6) return errRad(s, t[0], t[1], t[2], t[3]) + (atContact ? 0.002 : 0.03) * sp;
  const ang = (sp * sp) / (2 * BRAKE_ACCEL);
  const k = Math.sin(ang / 2) / sp, dw = Math.cos(ang / 2);
  const dx = wx * k, dy = wy * k, dz = wz * k;
  const x = s[0], y = s[1], z = s[2], w = s[3];
  const nx = dw * x + dx * w + dy * z - dz * y;
  const ny = dw * y - dx * z + dy * w + dz * x;
  const nz = dw * z + dx * y - dy * x + dz * w;
  const nw = dw * w - dx * x - dy * y - dz * z;
  let d = Math.abs(nx * t[0] + ny * t[1] + nz * t[2] + nw * t[3]);
  if (d > 1) d = 1;
  return 2 * Math.acos(d) + 0.03 * sp;
}

interface Node { s: RotState; first: number; seq: number[]; cost: number; changes: number }

export function recommend(state: RotState, target: Quat, o: GuideOptions): GuideResult {
  const errNow = errRad(state, target[0], target[1], target[2], target[3]) * (180 / Math.PI);
  const speed = Math.hypot(state[4], state[5], state[6]);
  const urgent = o.remainingTicks !== null && o.remainingTicks <= SEG_TICKS * 2;
  if (errNow < (o.holdDeg ?? HOLD_ERR_DEG) && speed < HOLD_SPEED && !urgent) {
    return { action: NEUTRAL_ACTION, phase: 'hold', predictedErrDeg: errNow, errDeg: errNow, sequence: [NEUTRAL_ACTION], segTicks: 6 };
  }

  const first = buildActions(o, !o.fast);
  const rest = buildActions(o, false);
  const beamW = o.fast ? 4 : 8;
  let depth = o.fast ? 3 : 4;
  // Roll torque is strong (about 38 rad/s^2): close to the target, plan in short taps.
  const SEG = errNow < 10 && speed < 2 ? 4 : errNow < 30 && speed < 3.5 ? 8 : SEG_TICKS;
  let horizon = depth * SEG;
  let atContact = false;
  if (o.remainingTicks !== null && o.remainingTicks <= horizon) {
    horizon = Math.max(1, o.remainingTicks);
    depth = Math.max(1, Math.ceil(horizon / SEG));
    atContact = true;
  }

  const prevIdx = o.prev ? first.findIndex((c) => sameAction(c.a, o.prev!)) : -1;
  let beam: Node[] = [{ s: state, first: -1, seq: [], cost: 0, changes: 0 }];
  let ticksDone = 0;
  for (let d = 0; d < depth; d++) {
    const acts = d === 0 ? first : rest;
    const seg = Math.min(SEG, horizon - ticksDone);
    const last = d === depth - 1;
    const next: Node[] = [];
    for (const n of beam) {
      const prevA = d === 0 ? null : (d === 1 ? first : rest)[n.seq[n.seq.length - 1]].a;
      for (let i = 0; i < acts.length; i++) {
        const c = acts[i];
        const s = new Float64Array(STATE_SIZE);
        s.set(n.s);
        for (let k = 0; k < seg; k++) stepRotation(s, c.p, c.y, c.r, DT);
        let changes = n.changes;
        if (prevA && !sameAction(prevA, c.a)) changes += prevA.roll !== c.a.roll ? 2 : 1;
        let cost = leafCost(s, target, atContact && last);
        // tie-breakers: fewer changes, continuity with the instruction already on screen
        cost += changes * 0.004;
        const f = d === 0 ? i : n.first;
        if (prevIdx >= 0 && f !== prevIdx) cost += 0.012;
        next.push({ s, first: f, seq: [...n.seq, i], cost, changes });
      }
    }
    next.sort((a, b) => a.cost - b.cost);
    beam = next.slice(0, beamW);
    ticksDone += seg;
  }

  const best = beam[0];
  const action = first[best.first].a;
  const sequence = best.seq.map((i, d) => (d === 0 ? first : rest)[i].a);

  // Braking = the chosen action's torque opposes the current spin.
  let phase: GuidePhase = 'rotate';
  if (speed > 0.8) {
    const probe = new Float64Array(STATE_SIZE);
    probe.set(state);
    const c = first[best.first];
    for (let k = 0; k < 6; k++) stepRotation(probe, c.p, c.y, c.r, DT);
    if (Math.hypot(probe[4], probe[5], probe[6]) < speed - 0.05) phase = 'brake';
  }
  const predictedErrDeg = errRad(best.s, target[0], target[1], target[2], target[3]) * (180 / Math.PI);
  return { action, phase, predictedErrDeg, errDeg: errNow, sequence, segTicks: SEG };
}

export interface GuidedRun {
  /** One action per tick. */
  actions: GuideAction[];
  /** State after each tick; states[0] is the initial state. */
  states: Float64Array; // (ticks+1) * STATE_SIZE
  finalErrDeg: number;
  ticks: number;
}

/**
 * Closed-loop run: follow the guide, re-planning every `replanTicks`.
 * Used by the demo, the review correction branch, round validation and the tests.
 */
export function simulateGuided(
  initial: RotState, target: Quat, ticks: number,
  o: Omit<GuideOptions, 'remainingTicks' | 'prev'> & { clocked: boolean; replanTicks?: number },
): GuidedRun {
  const s = new Float64Array(STATE_SIZE);
  s.set(initial);
  const states = new Float64Array((ticks + 1) * STATE_SIZE);
  states.set(s, 0);
  const actions: GuideAction[] = [];
  const maxReplan = o.replanTicks ?? 12;
  let nextPlan = 0;
  let cur: GuideAction = NEUTRAL_ACTION;
  let prev: GuideAction | null = null;
  let eff = processInput(actionToRaw(cur), o.tuning);
  for (let t = 0; t < ticks; t++) {
    if (t >= nextPlan) {
      const r = recommend(s, target, { tuning: o.tuning, rolls: o.rolls, fast: o.fast, holdDeg: o.holdDeg, prev, remainingTicks: o.clocked ? ticks - t : null });
      cur = r.action; prev = cur; nextPlan = t + Math.min(maxReplan, r.segTicks);
      eff = processInput(actionToRaw(cur), o.tuning);
    }
    stepRotation(s, eff.pitch, eff.yaw, eff.roll, DT);
    actions.push(cur);
    states.set(s, (t + 1) * STATE_SIZE);
  }
  return { actions, states, finalErrDeg: errRad(s, target[0], target[1], target[2], target[3]) * (180 / Math.PI), ticks };
}

/** Rough "how long does this pose need" estimate: ticks until the guided run settles under tolDeg. */
export function estimateTicksToReach(initial: RotState, target: Quat, tolDeg: number, o: Omit<GuideOptions, 'remainingTicks' | 'prev'>, maxSec = 6): number {
  const ticks = Math.round(maxSec * TICK_RATE);
  const run = simulateGuided(initial, target, ticks, { ...o, fast: true, clocked: false });
  for (let t = 0; t <= ticks; t++) {
    const b = t * STATE_SIZE;
    let d = Math.abs(run.states[b] * target[0] + run.states[b + 1] * target[1] + run.states[b + 2] * target[2] + run.states[b + 3] * target[3]);
    if (d > 1) d = 1;
    const sp = Math.hypot(run.states[b + 4], run.states[b + 5], run.states[b + 6]);
    if (2 * Math.acos(d) * (180 / Math.PI) <= tolDeg && sp < 1.5) return t;
  }
  return ticks;
}
