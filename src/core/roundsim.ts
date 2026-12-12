import { DT, SIM_VERSION, STATE_SIZE, makeState, stepRotation, stateQuat, type RotState } from './physics.ts';
import { processInput, type Effective, type InputTuning, type RawInput } from './input.ts';
import { angleBetweenDeg, type Quat, type Vec3 } from './math.ts';
import type { BallSetup } from './rounds.ts';
import { touchErrorDeg } from './touch.ts';
import { makeBoost, stepBoost, type BoostState } from './boost.ts';

/**
 * Per-tick record of one attempt (pattern adapted from NetickRocketCars' goal replay:
 * record state every tick, replay from stored states, interpolate presentation only).
 */
export class Recording {
  readonly states: Float64Array; // (ticks+1) * 7 : player q + w
  readonly raw: Float32Array;    // ticks * 5   : sx, sy, rollLeft, rollRight, airRoll
  readonly eff: Float32Array;    // ticks * 5   : pitch, yaw, roll, ex, ey
  readonly ghostPos: Float32Array; // (ticks+1) * 3
  readonly boost: Uint8Array;      // ticks       : 1 when the boost fired that tick
  length = 0; // ticks recorded
  constructor(
    public readonly capacity: number,
    public readonly meta: { seed: number; simVersion: string; tuning: InputTuning; target: Quat; roundIndex: number },
  ) {
    this.states = new Float64Array((capacity + 1) * STATE_SIZE);
    this.raw = new Float32Array(capacity * 5);
    this.eff = new Float32Array(capacity * 5);
    this.ghostPos = new Float32Array((capacity + 1) * 3);
    this.boost = new Uint8Array(capacity);
  }
  stateAt(tick: number): RotState {
    const t = Math.max(0, Math.min(this.length, tick));
    return this.states.slice(t * STATE_SIZE, (t + 1) * STATE_SIZE);
  }
  quatAt(tick: number): Quat { const s = this.stateAt(tick); return [s[0], s[1], s[2], s[3]]; }
  rawAt(tick: number): RawInput {
    const t = Math.max(0, Math.min(this.length - 1, tick)) * 5;
    if (this.length === 0) return { sx: 0, sy: 0, rollLeft: 0, rollRight: 0, airRoll: false, boost: false };
    return { sx: this.raw[t], sy: this.raw[t + 1], rollLeft: this.raw[t + 2], rollRight: this.raw[t + 3], airRoll: this.raw[t + 4] > 0.5, boost: this.boostAt(tick) };
  }
  /** True when the boost fired on that tick. */
  boostAt(tick: number): boolean {
    if (this.length === 0) return false;
    return this.boost[Math.max(0, Math.min(this.length - 1, tick))] === 1;
  }
  effAt(tick: number): Effective {
    if (this.length === 0) return { pitch: 0, yaw: 0, roll: 0, ex: 0, ey: 0 };
    const t = Math.max(0, Math.min(this.length - 1, tick)) * 5;
    return { pitch: this.eff[t], yaw: this.eff[t + 1], roll: this.eff[t + 2], ex: this.eff[t + 3], ey: this.eff[t + 4] };
  }
  errorAt(tick: number): number { return angleBetweenDeg(this.quatAt(tick), this.meta.target); }
}

export interface RoundSetup {
  start: Quat; target: Quat; durationTicks: number;
  ghostFrom: Vec3; seed: number; index: number;
  /** Angular velocity carried in from the previous wave (endless run). */
  startW?: Vec3;
  ball?: BallSetup;
}

/**
 * Error a pose is judged by. Normally the full orientation against the target; a ball
 * touch has its own rule, since most parts can meet the ball off-centre.
 */
export function poseErrorDeg(setup: Pick<RoundSetup, 'target' | 'ball'>, q: Quat): number {
  return setup.ball ? touchErrorDeg(setup.ball, setup.target, q) : angleBetweenDeg(q, setup.target);
}

/**
 * Deterministic clocked round. Contact is decided by the simulation tick count only,
 * never by wall-clock time, render rate or what the 3D models look like.
 */
export class RoundSim {
  state: RotState;
  prev: RotState;
  tick = 0;
  done = false;
  finalErrorDeg = NaN;
  readonly rec: Recording;
  lastEff: Effective = { pitch: 0, yaw: 0, roll: 0, ex: 0, ey: 0 };
  /** Boost timing (infinite boost, no meter). Only consulted when `boostOn`. */
  readonly boost: BoostState = makeBoost();
  /** Boost fired on the last tick. */
  boosting = false;
  private acc = 0;

  constructor(public readonly setup: RoundSetup, public tuning: InputTuning, public boostOn = false) {
    this.state = makeState(setup.start, setup.startW);
    this.prev = makeState(setup.start, setup.startW);
    this.rec = new Recording(setup.durationTicks, { seed: setup.seed, simVersion: SIM_VERSION, tuning: { ...tuning }, target: setup.target, roundIndex: setup.index });
    this.rec.states.set(this.state, 0);
    this.rec.ghostPos.set(setup.ghostFrom, 0);
  }

  /** One fixed tick. Pitch (and everything else) is live from the very first tick. */
  stepTick(raw: RawInput): void {
    if (this.done) return;
    const e = processInput(raw, this.tuning);
    this.lastEff = e;
    this.prev.set(this.state);
    this.boosting = this.boostOn && stepBoost(this.boost, raw.boost, DT); // recorded and shown; as in Rocket League it does not turn the car
    stepRotation(this.state, e.pitch, e.yaw, e.roll, DT);
    const t = this.tick;
    this.rec.boost[t] = this.boosting ? 1 : 0;
    this.rec.raw.set([raw.sx, raw.sy, raw.rollLeft, raw.rollRight, raw.airRoll ? 1 : 0], t * 5);
    this.rec.eff.set([e.pitch, e.yaw, e.roll, e.ex, e.ey], t * 5);
    this.tick++;
    this.rec.states.set(this.state, this.tick * STATE_SIZE);
    const k = 1 - this.tick / this.setup.durationTicks;
    this.rec.ghostPos.set([this.setup.ghostFrom[0] * k, this.setup.ghostFrom[1] * k, this.setup.ghostFrom[2] * k], this.tick * 3);
    this.rec.length = this.tick;
    if (this.tick >= this.setup.durationTicks) {
      this.done = true;
      this.finalErrorDeg = poseErrorDeg(this.setup, stateQuat(this.state));
    }
  }

  /** Feed real elapsed time; runs as many fixed ticks as fit. Returns the render interpolation alpha. */
  advance(dtSec: number, input: (tick: number) => RawInput): number {
    this.acc += Math.min(dtSec, 0.25);
    while (this.acc >= DT - 1e-12 && !this.done) {
      this.stepTick(input(this.tick));
      this.acc -= DT;
    }
    if (this.done) { this.acc = 0; return 1; }
    return this.acc / DT;
  }

  errorDeg(): number { return poseErrorDeg(this.setup, stateQuat(this.state)); }
  remainingTicks(): number { return this.setup.durationTicks - this.tick; }
}
