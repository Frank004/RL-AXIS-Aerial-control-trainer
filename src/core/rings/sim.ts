import { RAD, qFromPYR, type Vec3 } from '../math.ts';
import { DT, TICK_RATE } from '../physics.ts';
import { evaluateStep, resolveRingImpacts, type ResetReason } from './collision.ts';
import {
  PLATFORM_GEOM,
  RESET_DELAY_SEC,
  type RingsMapId,
  type RingsMode,
} from './constants.ts';
import { getRingsCourse, type RingGate, type RingsLevel } from './course.ts';
import {
  RocketFlightModel,
  cloneFlightState,
  makeFlightState,
  platformUnder,
  speedOf,
  type FlightInput,
  type FlightModel,
  type FlightState,
  type JumpAction,
} from './flight.ts';

export type RingsPhase = 'ready' | 'flying' | 'resetting' | 'finished';

export type RingsEvent =
  | { type: 'launch'; level: number }
  | { type: 'jump_action'; action: Exclude<JumpAction, null> }
  | { type: 'ring_pass'; level: number; ringIndex: number; ringsInLevel: number; centerDist: number }
  | { type: 'ring_hit'; level: number; ringIndex: number; impactSpeed: number }
  | { type: 'level_clear'; completedLevel: number; nextLevel: number; title: { en: string; es: string } }
  | { type: 'reset'; reason: ResetReason; deaths: number; nextLevel: number }
  | { type: 'finish'; elapsedSec: number; deaths: number; mapId: RingsMapId; mode: RingsMode; ranked: boolean };

export interface RingsConfig {
  mapId?: RingsMapId;
  mode: RingsMode;
  startLevel?: number;
  course?: readonly RingsLevel[];
  flightModel?: FlightModel;
}

/**
 * Deterministic 120 Hz Rings game engine.
 *
 * Implements the Kismet state machine extracted from `LethIceRings.udk` plus Rocket League
 * platform driving, 1st jump, double jump, and directional flip/dodge:
 * - Normal mode: failing resets to the current level's launch platform.
 * - Hard mode: failing drops 1 level (`max(1, level - 1)`).
 * - Impossible mode: failing resets all the way back to Level 1.
 * - Debounced `ResetDelay` cooldown between crash and respawn.
 * - The run clock only counts flight: it starts when the car crosses the start line (or leaves the
 *   start platform any other way) and pauses on every death and every level clear, until the car
 *   crosses the start line again. It keeps running through the fall after the gold ring and stops
 *   for good when the car lands on the Level 20 pad.
 */
export class RingsSim {
  readonly mapId: RingsMapId;
  readonly mode: RingsMode;
  readonly course: readonly RingsLevel[];
  readonly flight: FlightModel;

  /** Ranked runs start at Level 1 with no mid-run level skips. */
  ranked: boolean;
  phase: RingsPhase = 'ready';
  level: number;
  ringIndex = 0;
  deaths = 0;
  ringsPassed = 0;
  elapsedTicks = 0;
  /** True once the run has begun (first launch) and until it is finished. */
  timing = false;
  /** True once the car has crossed the start line (or left the start platform) since its last spawn. */
  launched = false;
  lastResetReason: ResetReason | null = null;
  lastBoost = 0;

  state: FlightState;
  prev: FlightState;

  private acc = 0;
  private resetDelayTicks = 0;
  private pendingEvents: RingsEvent[] = [];
  /** Set once the gold checkpoint ring is passed, until the car lands on this level's pad. */
  private awaitingPad = false;

  constructor(cfg: RingsConfig) {
    this.mapId = cfg.mapId ?? cfg.course?.[0]?.mapId ?? 'ice';
    this.mode = cfg.mode;
    this.course = cfg.course ?? getRingsCourse(this.mapId);
    this.flight = cfg.flightModel ?? new RocketFlightModel();
    const start = Math.max(1, Math.min(this.course.length, cfg.startLevel ?? 1));
    this.level = start;
    this.ranked = start === 1;
    this.state = makeFlightState();
    this.prev = makeFlightState();
    this.spawnAtLevel(this.level);
  }

  get currentLevel(): RingsLevel {
    return this.course[this.level - 1];
  }

  get activeRing(): RingGate {
    const lvl = this.currentLevel;
    return lvl.rings[Math.min(this.ringIndex, lvl.rings.length - 1)];
  }

  get elapsedSec(): number {
    return this.elapsedTicks / TICK_RATE;
  }

  get speed(): number {
    return speedOf(this.state.vel);
  }

  /** Drain queued gameplay events (ring passes, level clears, jump/flip actions, deaths, victory). */
  drainEvents(): RingsEvent[] {
    if (!this.pendingEvents.length) return [];
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  /** Place the car grounded on `levelNum`'s start platform, facing Ring 0. */
  spawnAtLevel(levelNum: number): void {
    this.level = Math.max(1, Math.min(this.course.length, levelNum));
    this.ringIndex = 0;
    const lvl = this.currentLevel;
    const q = qFromPYR(0, lvl.spawnYawDeg, 0);
    this.state = makeFlightState(lvl.spawnPos, [0, 0, 0], q, true);
    this.prev = cloneFlightState(this.state);
    this.phase = 'ready';
    this.launched = false;
    this.awaitingPad = false;
    this.resetDelayTicks = 0;
  }

  /** True while the run clock is counting: in flight, past the start line, not dead. */
  get clockRunning(): boolean {
    return this.timing && this.launched && this.phase === 'flying';
  }

  /** Whether the car is past the start line of its start platform, or off the platform altogether. */
  private pastStartLine(): boolean {
    const p = this.currentLevel.startPlatform;
    const dx = this.state.pos[0] - p.center[0];
    const dz = this.state.pos[2] - p.center[2];
    const rad = -p.yawDeg * RAD;
    const c = Math.cos(rad), s = Math.sin(rad);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    return lz >= p.halfLength - PLATFORM_GEOM.startLineInset || lz < -p.halfLength || Math.abs(lx) > p.halfWidth;
  }

  /** Jump directly to any level (for practice); marks the run unranked. */
  jumpToLevel(levelNum: number): void {
    this.ranked = false;
    this.spawnAtLevel(levelNum);
  }

  /** Apply Lethamyr's `Resets` Kismet rule for the active difficulty mode. */
  triggerReset(reason: ResetReason): void {
    if (this.phase === 'resetting' || this.phase === 'finished') return;
    this.deaths++;
    this.lastResetReason = reason;
    if (this.mode === 'hard') {
      this.level = Math.max(1, this.level - 1);
    } else if (this.mode === 'impossible') {
      this.level = 1;
    }
    this.phase = 'resetting';
    this.resetDelayTicks = Math.max(1, Math.round(RESET_DELAY_SEC * TICK_RATE));
    this.pendingEvents.push({
      type: 'reset',
      reason,
      deaths: this.deaths,
      nextLevel: this.level,
    });
  }

  /** Advance one fixed 120 Hz tick. */
  stepTick(input: FlightInput): void {
    this.prev = cloneFlightState(this.state);
    this.lastBoost = input.boost;

    if (this.phase === 'finished') return;

    if (this.phase === 'resetting') {
      this.resetDelayTicks--;
      if (this.resetDelayTicks <= 0) {
        this.spawnAtLevel(this.level);
      }
      return;
    }

    if (this.phase === 'ready') {
      const engaged =
        input.gas > 0.05 ||
        input.brake > 0.05 ||
        input.jump ||
        input.boost > 0.05;
      if (engaged) {
        this.phase = 'flying';
        if (!this.timing) this.timing = true;
        this.pendingEvents.push({ type: 'launch', level: this.level });
      }
    }

    const prevPos: Vec3 = [this.state.pos[0], this.state.pos[1], this.state.pos[2]];
    const lvl = this.currentLevel;
    this.flight.step(this.state, input, lvl.platforms, DT);

    if (this.state.lastAction) {
      this.pendingEvents.push({ type: 'jump_action', action: this.state.lastAction });
    }

    if (this.phase !== 'flying') return;

    if (!this.launched && this.pastStartLine()) this.launched = true;
    if (this.clockRunning) this.elapsedTicks++;

    const rimImpact = resolveRingImpacts(this.state.pos, this.state.vel, lvl.rings);
    if (rimImpact && rimImpact.impactSpeed > 1) {
      this.state.flipActiveTime = 0;
      this.pendingEvents.push({
        type: 'ring_hit',
        level: this.level,
        ringIndex: rimImpact.ringIndex,
        impactSpeed: rimImpact.impactSpeed,
      });
    }

    if (this.awaitingPad) {
      this.stepPadApproach(prevPos, lvl, !!rimImpact);
      return;
    }

    const ring = this.activeRing;
    const anchor: Vec3 = this.ringIndex === 0 ? lvl.startPlatform.center : lvl.rings[this.ringIndex - 1].center;
    const hit = evaluateStep(prevPos, this.state.pos, ring, lvl.obstacles, anchor, !!rimImpact);

    if (hit.kind === 'pass') {
      this.ringsPassed++;
      this.pendingEvents.push({
        type: 'ring_pass',
        level: this.level,
        ringIndex: this.ringIndex,
        ringsInLevel: lvl.rings.length,
        centerDist: hit.centerDist,
      });

      if (this.ringIndex + 1 < lvl.rings.length) {
        this.ringIndex++;
      } else {
        // The gold ring is passed, but the level ends on the pad ahead of it.
        this.ringIndex = lvl.rings.length;
        this.awaitingPad = true;
        if (this.landedOnPad(lvl)) this.resolvePadLanding();
      }
    } else if (hit.kind === 'reset') {
      this.triggerReset(hit.reason);
    }
  }

  /**
   * After the gold ring the car is still in the air. Water, obstacles and the leash still apply.
   * Crossing that ring again does not count: only touching its pad clears the level.
   */
  private stepPadApproach(prevPos: Vec3, lvl: RingsLevel, hadRimImpact: boolean): void {
    const ring = lvl.rings[lvl.rings.length - 1];
    const hit = evaluateStep(prevPos, this.state.pos, ring, lvl.obstacles, lvl.endPlatform.center, hadRimImpact);
    if (hit.kind === 'reset') {
      this.triggerReset(hit.reason);
      return;
    }
    if (this.landedOnPad(lvl)) this.resolvePadLanding();
  }

  private landedOnPad(lvl: RingsLevel): boolean {
    return this.state.grounded && platformUnder(this.state.pos[0], this.state.pos[2], [lvl.endPlatform]) !== null;
  }

  /** Landing on the pad opens the next level, or ends the run on the last one. */
  private resolvePadLanding(): void {
    this.awaitingPad = false;
    if (this.level < this.course.length) {
      const completed = this.level;
      const nextLvl = this.course[completed];
      this.level = completed + 1;
      this.pendingEvents.push({
        type: 'level_clear',
        completedLevel: completed,
        nextLevel: this.level,
        title: nextLvl.title,
      });
      this.spawnAtLevel(this.level);
      return;
    }
    this.timing = false;
    this.phase = 'finished';
    this.pendingEvents.push({
      type: 'finish',
      elapsedSec: this.elapsedSec,
      deaths: this.deaths,
      mapId: this.mapId,
      mode: this.mode,
      ranked: this.ranked,
    });
  }

  /** Fixed-timestep accumulator advance for frame loops; returns interpolation alpha in [0, 1). */
  advance(dtSec: number, sample: () => FlightInput): number {
    this.acc += Math.min(0.1, Math.max(0, dtSec));
    while (this.acc >= DT) {
      this.stepTick(sample());
      this.acc -= DT;
    }
    return this.acc / DT;
  }
}

// The formatter lives in its own module so the main menu can show a best time without the simulation.
export { formatRingsTime } from './format.ts';
