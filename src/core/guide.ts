/**
 * Stick guidance: beam search over physical controller actions, evaluated with the
 * same stepRotation() that drives the player's car.
 */
import { DT, TICK_RATE, STATE_SIZE, MAX_ANG_SPEED, AIR_ACCEL, AIR_DAMP, stepRotation, errRad, type RotState } from './physics.ts';
import { processInput, type InputTuning, type RawInput } from './input.ts';
import { qMul, qConj, qAxisAngle, qNormalize, DEG, type Quat, type Vec3 } from './math.ts';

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
  /** Multi-leg manoeuvre in progress (limited roll inputs only). Pass it back on the next call. */
  plan: GuidePlan | null;
}

/**
 * A manoeuvre through intermediate poses. With no roll input (or roll in one direction only)
 * the straight path to the target can be impossible: the error cannot go down until the car
 * has first turned away. The legs are single-axis turns the search can always follow.
 */
export interface GuidePlan {
  target: Quat;
  /** Absolute poses to reach in order; the last one is the target. */
  legs: Quat[];
  /** false = fly through without stopping. */
  stop: boolean[];
  /** How close (deg) counts as having reached each leg. */
  tol: number[];
  /** Turn of each leg (rad) and the angular acceleration available for it (rad/s^2). */
  ang: number[]; acc: number[];
  i: number;
  /** Error (deg) to legs[i] when that leg began, the best seen since, and calls without getting closer. */
  from: number; best: number; stale: number;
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
  /** Manoeuvre returned by the previous call, if any. */
  plan?: GuidePlan | null;
  /** A stuck car only starts a multi-leg manoeuvre when its error (deg) is above this. Defaults to 8. */
  planMinDeg?: number;
  /** Boost applied in the rollouts, 0..1: the guide plans for the boost the player is holding right now. */
  boost?: number;
}
export type RollSet = GuideOptions['rolls'];
export const ALL_ROLLS: RollSet = { left: true, right: true, mod: true };

export const NEUTRAL_ACTION: GuideAction = { sx: 0, sy: 0, roll: 'none' };
export const SEG_TICKS = 15; // 125 ms
const HOLD_ERR_DEG = 2.5, HOLD_SPEED = 0.4;
/** Below this error (deg) and spin (rad/s) the search plans in 2-tick taps: one 4-tick roll tap flips a small spin instead of killing it. */
const FINE_ERR_DEG = 4, FINE_SPEED = 1.2;
const PLAN_MIN_DEG = 8;

export function actionToRaw(a: GuideAction): RawInput {
  return { sx: a.sx, sy: a.sy, rollLeft: a.roll === 'left' ? 1 : 0, rollRight: a.roll === 'right' ? 1 : 0, airRoll: a.roll === 'mod', boost: false };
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
  const sp = Math.sqrt(s[4] * s[4] + s[5] * s[5] + s[6] * s[6]);
  if (atContact || sp < 1e-6) return errRad(s, t[0], t[1], t[2], t[3]) + (atContact ? 0.002 : 0.03) * sp;
  return brakedErr(s, t) + 0.03 * sp;
}
/** Error (rad) to `t` once the current spin has been braked away. */
function brakedErr(s: RotState, t: Quat): number {
  const wx = s[4], wy = s[5], wz = s[6];
  const sp = Math.sqrt(wx * wx + wy * wy + wz * wz);
  if (sp < 1e-6) return errRad(s, t[0], t[1], t[2], t[3]);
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
  return 2 * Math.acos(d);
}

/** Error (rad) to `t` once the current spin has died out on its own, with no input: each body axis coasts about w/damping. */
function coastErr(s: RotState, t: Quat): number {
  const x = s[0], y = s[1], z = s[2], w = s[3];
  const ax = s[4], ay = s[5], az = s[6];
  if (ax * ax + ay * ay + az * az < 1e-12) return errRad(s, t[0], t[1], t[2], t[3]);
  // body axes in world, as in stepRotation
  const m00 = 1 - 2 * (y * y + z * z), m10 = 2 * (x * y + w * z), m20 = 2 * (x * z - w * y);
  const m01 = 2 * (x * y - w * z), m11 = 1 - 2 * (x * x + z * z), m21 = 2 * (y * z + w * x);
  const m02 = 2 * (x * z + w * y), m12 = 2 * (y * z - w * x), m22 = 1 - 2 * (x * x + y * y);
  const lx = (m00 * ax + m10 * ay + m20 * az) / AIR_DAMP.pitch;
  const ly = (m01 * ax + m11 * ay + m21 * az) / AIR_DAMP.yaw;
  const lz = (m02 * ax + m12 * ay + m22 * az) / AIR_DAMP.roll;
  // coasted turn (body frame) back to world, then applied to the pose
  const rx = m00 * lx + m01 * ly + m02 * lz, ry = m10 * lx + m11 * ly + m12 * lz, rz = m20 * lx + m21 * ly + m22 * lz;
  const ang = Math.sqrt(rx * rx + ry * ry + rz * rz);
  const k = Math.sin(ang / 2) / ang, dw = Math.cos(ang / 2);
  const dx = rx * k, dy = ry * k, dz = rz * k;
  const nx = dw * x + dx * w + dy * z - dz * y;
  const ny = dw * y - dx * z + dy * w + dz * x;
  const nz = dw * z + dx * y - dy * x + dz * w;
  const nw = dw * w - dx * x - dy * y - dz * z;
  let d = Math.abs(nx * t[0] + ny * t[1] + nz * t[2] + nw * t[3]);
  if (d > 1) d = 1;
  return 2 * Math.acos(d);
}

// ---------- multi-leg manoeuvres for limited roll inputs ----------
const ROLL_ACC = AIR_ACCEL.roll;
const errDegTo = (s: RotState, t: Quat) => errRad(s, t[0], t[1], t[2], t[3]) * DEG;
const wrapPi = (a: number) => { let v = a % (2 * Math.PI); if (v > Math.PI) v -= 2 * Math.PI; else if (v <= -Math.PI) v += 2 * Math.PI; return v; };
const AXES: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const LEG_SETTLE_SEC = 0.12, PLAN_TIME_MARGIN = 1.0, VIA_DEG = 25, ARRIVE_DEG = 2.5, ROLL_ARRIVE_DEG = 8, ARRIVE_SPEED = 0.6, STALE_CALLS = 30;
// One-way roll cannot be braked, only damped, so it stops coarsely: turns under this are not worth a roll leg.
const MIN_ROLL_LEG = 20 / DEG;

/** Accelerate-then-brake time (s) for a turn of `ang` rad. */
function legSec(ang: number, acc: number): number {
  const a = Math.abs(ang), v = MAX_ANG_SPEED;
  return (a <= (v * v) / acc ? 2 * Math.sqrt(a / acc) : a / v + v / acc) + LEG_SETTLE_SEC;
}
function planSec(state: RotState, p: GuidePlan): number {
  let t = legSec(errRad(state, p.legs[p.i][0], p.legs[p.i][1], p.legs[p.i][2], p.legs[p.i][3]), p.acc[p.i]);
  for (let k = p.i + 1; k < p.legs.length; k++) t += legSec(p.ang[k], p.acc[k]);
  return t;
}

interface Caps { accX: number; accY: number; rollPos: boolean; rollNeg: boolean }

/**
 * Fastest manoeuvre from the current pose to the target made of single-axis turns:
 * pitch-yaw-pitch or yaw-pitch-yaw (stick only), or one roll the allowed way round followed by a stick turn.
 */
function buildPlan(state: RotState, target: Quat, caps: Caps, remainingSec: number | null): GuidePlan | null {
  const q: Quat = [state[0], state[1], state[2], state[3]];
  const r = qNormalize(qMul(qConj(q), target)); // target seen from the car
  const [x, y, z, w] = r;
  const M = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
  const accOf = [caps.accX, caps.accY, ROLL_ACC];
  type Leg = { axis: number; ang: number; stop: boolean; tol: number };
  const cands: { legs: Leg[]; free: boolean }[] = [];
  // Proper Euler i-j-i with the two stick axes.
  for (const [i, j] of [[0, 1], [1, 0]]) {
    const k = 2, sgn = i === 0 ? 1 : -1; // (i, j, k) cyclic or not
    const b = Math.acos(Math.max(-1, Math.min(1, M[i][i])));
    let a = Math.atan2(M[j][i], -sgn * M[k][i]), c = Math.atan2(M[i][j], sgn * M[i][k]);
    const flat = Math.sin(b) < 1e-4; // middle turn of 0 or 180: the outer two merge into one
    if (flat) { const o = qMul(r, qConj(qAxisAngle(AXES[j], b))); a = 2 * Math.atan2(o[i], o[3]); c = 0; }
    for (const [aa, bb, cc] of flat ? [[a, b, c]] : [[a, b, c], [a + Math.PI, -b, c + Math.PI]]) {
      const legs = [{ axis: i, ang: wrapPi(aa) }, { axis: j, ang: wrapPi(bb) }, { axis: i, ang: wrapPi(cc) }].map((l) => ({ ...l, stop: true, tol: ARRIVE_DEG })).filter((l) => Math.abs(l.ang) > 0.02);
      if (legs.length) cands.push({ legs, free: false });
    }
  }
  // Roll first, the way round that the player can roll, then a plain stick turn to the target.
  if (caps.rollPos || caps.rollNeg) {
    let g = wrapPi(2 * Math.atan2(z, w));
    if (g > 0 && !caps.rollPos) g -= 2 * Math.PI;
    if (g < 0 && !caps.rollNeg) g += 2 * Math.PI;
    if (Math.abs(g) > MIN_ROLL_LEG) {
      const n = Math.ceil(Math.abs(g) / (Math.PI * 2 / 3));
      const legs: Leg[] = [];
      for (let k = 0; k < n; k++) legs.push({ axis: 2, ang: g / n, stop: k === n - 1, tol: k === n - 1 ? ROLL_ARRIVE_DEG : VIA_DEG });
      cands.push({ legs, free: true });
    }
  }
  let best: GuidePlan | null = null, bestSec = Infinity;
  for (const c of cands) {
    let cur = q;
    const p: GuidePlan = { target, legs: [], stop: [], tol: [], ang: [], acc: [], i: 0, from: 0, best: 0, stale: 0 };
    for (const l of c.legs) {
      cur = qNormalize(qMul(cur, qAxisAngle(AXES[l.axis], l.ang)));
      p.legs.push(cur); p.stop.push(l.stop); p.tol.push(l.tol); p.ang.push(Math.abs(l.ang)); p.acc.push(accOf[l.axis]);
    }
    const left = 2 * Math.acos(Math.min(1, Math.abs(cur[0] * target[0] + cur[1] * target[1] + cur[2] * target[2] + cur[3] * target[3])));
    if (c.free) { p.legs.push(target); p.stop.push(true); p.tol.push(ARRIVE_DEG); p.ang.push(left); p.acc.push(Math.min(caps.accX, caps.accY)); }
    else if (left > 0.01) continue; // decomposition did not land on the target
    else p.legs[p.legs.length - 1] = target;
    if (p.legs.length < 2) continue; // a single leg is just the direct path
    p.from = p.best = errDegTo(state, p.legs[0]);
    const sec = planSec(state, p);
    if (sec < bestSec) { best = p; bestSec = sec; }
  }
  if (best && remainingSec !== null && bestSec * PLAN_TIME_MARGIN > remainingSec) return null;
  return best;
}

interface Node { s: RotState; first: number; seq: number[]; cost: number; changes: number }

export function recommend(state: RotState, target: Quat, o: GuideOptions): GuideResult {
  const errNow = errDegTo(state, target);
  const speed = Math.hypot(state[4], state[5], state[6]);
  const urgent = o.remainingTicks !== null && o.remainingTicks <= SEG_TICKS * 2;
  const holdDeg = o.holdDeg ?? HOLD_ERR_DEG;
  // Hold only when the car also stays inside once the spin has died out: a slow drift would otherwise wake the guide for a tap, again and again.
  if (errNow < holdDeg && speed < HOLD_SPEED && !urgent && coastErr(state, target) * DEG < holdDeg) {
    return { action: NEUTRAL_ACTION, phase: 'hold', predictedErrDeg: errNow, errDeg: errNow, sequence: [NEUTRAL_ACTION], segTicks: 6, plan: null };
  }

  const first = buildActions(o, !o.fast);
  const rest = buildActions(o, false);
  const boost = o.boost ?? 0;
  const beamW = o.fast ? 4 : 8;
  const maxDepth = o.fast ? 3 : 4;
  const prevIdx = o.prev ? first.findIndex((c) => sameAction(c.a, o.prev!)) : -1;

  const search = (goal: Quat) => {
    const errGoal = goal === target ? errNow : errDegTo(state, goal);
    let depth = maxDepth;
    // Roll torque is strong (about 38 rad/s^2): close to the goal, plan in short taps.
    const SEG = errGoal < FINE_ERR_DEG && speed < FINE_SPEED ? 2 : errGoal < 10 && speed < 2 ? 4 : errGoal < 30 && speed < 3.5 ? 8 : SEG_TICKS;
    let horizon = depth * SEG;
    let atContact = false;
    if (o.remainingTicks !== null && o.remainingTicks <= horizon) {
      horizon = Math.max(1, o.remainingTicks);
      depth = Math.max(1, Math.ceil(horizon / SEG));
      atContact = true;
    }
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
          for (let k = 0; k < seg; k++) stepRotation(s, c.p, c.y, c.r, DT, boost);
          let changes = n.changes;
          if (prevA && !sameAction(prevA, c.a)) changes += prevA.roll !== c.a.roll ? 2 : 1;
          let cost = leafCost(s, goal, atContact && last);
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
    return { best: beam[0], SEG, atContact };
  };

  // What the bound inputs can do. With roll both ways the direct search always converges.
  const caps: Caps = { accX: 0, accY: 0, rollPos: false, rollNeg: false };
  for (const c of first) {
    caps.accX = Math.max(caps.accX, Math.abs(c.p) * AIR_ACCEL.pitch); caps.accY = Math.max(caps.accY, Math.abs(c.y) * AIR_ACCEL.yaw);
    if (c.r > 0.5) caps.rollPos = true; else if (c.r < -0.5) caps.rollNeg = true;
  }
  const limited = !(caps.rollPos && caps.rollNeg) && caps.accX > 0.5 && caps.accY > 0.5;
  const fullHorizon = maxDepth * SEG_TICKS;

  let plan: GuidePlan | null = null;
  if (limited && o.plan && o.plan.target === target && (o.remainingTicks === null || o.remainingTicks > fullHorizon)) {
    plan = { ...o.plan };
    const lastLeg = plan.legs.length - 1;
    while (plan.i < lastLeg) {
      const e = errDegTo(state, plan.legs[plan.i]);
      if (!(e < plan.tol[plan.i] && (!plan.stop[plan.i] || speed < ARRIVE_SPEED))) break;
      plan.i++; plan.from = plan.best = errDegTo(state, plan.legs[plan.i]); plan.stale = 0;
    }
    const e = plan.i < lastLeg ? errDegTo(state, plan.legs[plan.i]) : 0;
    if (e < plan.best - 0.5) { plan.best = e; plan.stale = 0; } else plan.stale++;
    if (plan.i >= lastLeg) plan = null; // the last leg is the target itself: plain search
    else if (e > plan.from + 30 || plan.stale > STALE_CALLS) plan = null; // the car went somewhere else, or cannot get there
    else if (o.remainingTicks !== null && planSec(state, plan) * 0.8 > o.remainingTicks / TICK_RATE) plan = null; // clearly no longer fits
  }

  let res = search(plan ? plan.legs[plan.i] : target);
  const planMin = o.planMinDeg ?? PLAN_MIN_DEG;
  if (!plan && limited && !res.atContact && speed < 1.2 && errNow > planMin) {
    // Roll the target needs in a direction the player cannot roll: the direct path will stall on it.
    const cq = qMul(qConj([state[0], state[1], state[2], state[3]]), target);
    const twist = wrapPi(2 * Math.atan2(cq[2], cq[3]));
    const blocked = (twist > 0 ? !caps.rollPos : !caps.rollNeg) && Math.abs(twist) * DEG > 2 * planMin;
    // Or already stuck: even the best plan barely lowers the error. Go round through intermediate poses instead.
    if (blocked || brakedErr(res.best.s, target) * DEG > errNow * 0.85) {
      plan = buildPlan(state, target, caps, o.remainingTicks === null ? null : o.remainingTicks / TICK_RATE);
      if (plan) res = search(plan.legs[0]);
    }
  }

  const best = res.best;
  const action = first[best.first].a;
  const sequence = best.seq.map((i, d) => (d === 0 ? first : rest)[i].a);

  // Braking = the chosen action's torque opposes the current spin.
  let phase: GuidePhase = 'rotate';
  if (speed > 0.8) {
    const probe = new Float64Array(STATE_SIZE);
    probe.set(state);
    const c = first[best.first];
    for (let k = 0; k < 6; k++) stepRotation(probe, c.p, c.y, c.r, DT, boost);
    if (Math.hypot(probe[4], probe[5], probe[6]) < speed - 0.05) phase = 'brake';
  }
  return { action, phase, predictedErrDeg: errDegTo(best.s, target), errDeg: errNow, sequence, segTicks: res.SEG, plan };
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
  o: Omit<GuideOptions, 'remainingTicks' | 'prev' | 'plan'> & { clocked: boolean; replanTicks?: number },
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
  let plan: GuidePlan | null = null;
  let eff = processInput(actionToRaw(cur), o.tuning);
  for (let t = 0; t < ticks; t++) {
    if (t >= nextPlan) {
      const r = recommend(s, target, { tuning: o.tuning, rolls: o.rolls, fast: o.fast, holdDeg: o.holdDeg, planMinDeg: o.planMinDeg, boost: o.boost, prev, plan, remainingTicks: o.clocked ? ticks - t : null });
      cur = r.action; prev = cur; plan = r.plan; nextPlan = t + Math.min(maxReplan, r.segTicks);
      eff = processInput(actionToRaw(cur), o.tuning);
    }
    stepRotation(s, eff.pitch, eff.yaw, eff.roll, DT, o.boost ?? 0);
    actions.push(cur);
    states.set(s, (t + 1) * STATE_SIZE);
  }
  return { actions, states, finalErrDeg: errRad(s, target[0], target[1], target[2], target[3]) * (180 / Math.PI), ticks };
}

/** Rough "how long does this pose need" estimate: ticks until the guided run settles under tolDeg. */
export function estimateTicksToReach(initial: RotState, target: Quat, tolDeg: number, o: Omit<GuideOptions, 'remainingTicks' | 'prev' | 'plan'>, maxSec = 6): number {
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
