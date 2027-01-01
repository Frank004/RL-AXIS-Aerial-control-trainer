import { stepSupersonic, type SupersonicState } from './supersonic.ts';
import { RAD, qFromPYR, type Vec3 } from '../math.ts';
import { DT, TICK_RATE } from '../physics.ts';
import { evaluateStep, resolveRingImpacts, type ResetReason } from './collision.ts';
import {
  BOOST_TANK,
  FLIGHT,
  PLATFORM_GEOM,
  RESET_DELAY_SEC,
  RING_GEOM,
  type RingsMapId,
  type RingsMode,
  type RingsRoute,
} from './constants.ts';
import { getRingsCourse, type RingGate, type RingPlatform, type RingsLevel } from './course.ts';
import { getEndlessCourse } from './endless.ts';
import { HAZARD_RESTITUTION, hazardTouch, type HazardTouch } from './hazards.ts';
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
  | { type: 'finish'; elapsedSec: number; deaths: number; mapId: RingsMapId; mode: RingsMode; route: RingsRoute; ranked: boolean };

export interface RingsConfig {
  mapId?: RingsMapId;
  mode: RingsMode;
  /** `course` (the default) plays level by level; `endless` joins the 20 levels into one run. */
  route?: RingsRoute;
  startLevel?: number;
  course?: readonly RingsLevel[];
  flightModel?: FlightModel;
  /**
   * Boost tank on: the boost is spent (a tank lasts 3 s) and every ring passed refills it. Off (the
   * default) the boost is infinite, as in the Rings maps' unlimited-boost mutator.
   */
  boostTank?: boolean;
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
 *
 * On the Endless route the levels are joined (see endless.ts) and the rules above change in three
 * places: landing on a pad opens the next level without moving the car, so the run goes on from
 * the deck it landed on; the clock keeps counting on the pads and between levels, pausing only
 * through a death and its respawn; and a death puts the car back, stopped, on the last pad it
 * landed on, with that level's rings pending again. Hard and Impossible drop no levels on Endless.
 * Before the first pad is reached, a death goes back to the start platform as in any route.
 */
export class RingsSim {
  readonly mapId: RingsMapId;
  readonly mode: RingsMode;
  readonly route: RingsRoute;
  readonly course: readonly RingsLevel[];
  readonly flight: FlightModel;
  /** The boost is spent and refilled at every ring (see `RingsConfig.boostTank`). */
  readonly boostTank: boolean;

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
  /** Ticks in play since the car was last placed on a level: the clock the moving hazards run on. */
  hazardTicks = 0;
  /** Whether the car is supersonic (see supersonic.ts). */
  readonly supersonic: SupersonicState = { on: false, time: 0 };

  state: FlightState;
  prev: FlightState;

  private acc = 0;
  private resetDelayTicks = 0;
  private pendingEvents: RingsEvent[] = [];
  /** Set once the gold checkpoint ring is passed, until the car lands on this level's pad. */
  private padPending = false;
  /**
   * The last pad inside the level the car landed on, and the ring it was going for: a death puts
   * the car back there instead of on the level's start. Normal mode and Endless only; Hard and
   * Impossible keep their own rule.
   */
  checkpoint: { level: number; pad: RingPlatform; ringIndex: number } | null = null;

  constructor(cfg: RingsConfig) {
    this.mapId = cfg.mapId ?? cfg.course?.[0]?.mapId ?? 'ice';
    this.mode = cfg.mode;
    this.route = cfg.route ?? 'course';
    this.course = cfg.course ?? (this.route === 'endless' ? getEndlessCourse(this.mapId) : getRingsCourse(this.mapId));
    this.flight = cfg.flightModel ?? new RocketFlightModel();
    this.boostTank = !!cfg.boostTank;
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

  /** The gold ring is passed and the level waits for the car to land on its pad. */
  get awaitingPad(): boolean {
    return this.padPending;
  }

  /** On Endless, the level before the current one: its rings are still solid while the car leaves the shared pad. */
  get previousLevel(): RingsLevel | null {
    return this.route === 'endless' && this.level > 1 ? this.course[this.level - 2] : null;
  }

  get speed(): number {
    return speedOf(this.state.vel);
  }

  /** Boost left in the tank as a share of a full one, in [0, 1]; always 1 with the infinite boost. */
  get boostFrac(): number {
    return this.boostTank ? Math.max(0, Math.min(1, this.state.boost / BOOST_TANK.max)) : 1;
  }

  /** A full tank on spawn, and what a ring gives back (a big pad's worth). */
  private refillBoost(): void {
    this.state.boost = this.boostTank ? BOOST_TANK.max : Infinity;
  }

  /** Drain queued gameplay events (ring passes, level clears, jump/flip actions, deaths, victory). */
  drainEvents(): RingsEvent[] {
    if (!this.pendingEvents.length) return [];
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  /** Back on a pad inside the level, stopped, going for the ring it was going for when it landed there. */
  private spawnAtCheckpoint(cp: { level: number; pad: RingPlatform; ringIndex: number }): void {
    this.spawnAtLevel(cp.level);
    const pad = cp.pad;
    const yaw = pad.yawDeg * (Math.PI / 180);
    // A third of the way in from the pad's near edge: room to roll before the far edge.
    const back = pad.halfLength * 0.35;
    const pos: Vec3 = [pad.center[0] + Math.sin(yaw) * back, pad.surfaceY + FLIGHT.carRestHeight, pad.center[2] - Math.cos(yaw) * back];
    this.state = makeFlightState(pos, [0, 0, 0], qFromPYR(0, pad.yawDeg, 0), true);
    this.refillBoost();
    this.prev = cloneFlightState(this.state);
    this.ringIndex = cp.ringIndex;
    this.launched = true;
    this.checkpoint = cp;
  }

  /** A hazard knocks the car away: its speed into the hazard is thrown back, with the hazard's own motion behind it. */
  private bumpOff(touch: HazardTouch): void {
    const s = this.state;
    const n = touch.n;
    const vn = (s.vel[0] - touch.vel[0]) * n[0] + (s.vel[1] - touch.vel[1]) * n[1] + (s.vel[2] - touch.vel[2]) * n[2];
    s.pos = [s.pos[0] + n[0] * touch.depth, s.pos[1] + n[1] * touch.depth, s.pos[2] + n[2] * touch.depth];
    if (vn >= 0) return;
    const k = -(1 + HAZARD_RESTITUTION) * vn;
    s.vel = [s.vel[0] + n[0] * k, s.vel[1] + n[1] * k, s.vel[2] + n[2] * k];
    // Knocked off whatever it was driving on.
    if (s.grounded) { s.grounded = false; s.contact = null; s.jumped = false; s.hasFlip = true; s.flipTimer = Infinity; }
    this.pendingEvents.push({ type: 'jump_action', action: 'bounce' });
  }

  /** Landing on a pad inside the level, with every ring before it passed, makes it the place a death returns to. */
  private noteCheckpoint(lvl: RingsLevel): void {
    const s = this.state;
    // The Gauntlet's rule: the older maps keep their pads as places to rest, and their records.
    if (this.mapId !== 'gauntlet' || !s.grounded || s.contact) return;
    const pad = platformUnder(s.pos[0], s.pos[2], lvl.platforms);
    if (!pad || pad.kind !== 'break' || this.checkpoint?.pad === pad) return;
    if (Math.abs(s.pos[1] - (pad.surfaceY + FLIGHT.carRestHeight)) > 1) return;
    // A pad reached with a ring before it not passed is no checkpoint: the car would come back on it
    // with that ring behind it. It becomes one when the car is on it with those rings passed.
    if (this.ringIndex < (pad.ringsBefore ?? 0)) return;
    this.checkpoint = { level: this.level, pad, ringIndex: Math.min(this.ringIndex, lvl.rings.length - 1) };
  }

  /** Place the car grounded on `levelNum`'s start platform, facing Ring 0. */
  spawnAtLevel(levelNum: number): void {
    this.level = Math.max(1, Math.min(this.course.length, levelNum));
    this.checkpoint = null;
    this.ringIndex = 0;
    const lvl = this.currentLevel;
    const q = qFromPYR(0, lvl.spawnYawDeg, 0);
    this.state = makeFlightState(lvl.spawnPos, [0, 0, 0], q, true);
    this.refillBoost();
    this.prev = cloneFlightState(this.state);
    this.phase = 'ready';
    // A shared pad has no start line: a run resumed from one is already past it.
    this.launched = lvl.startPlatform.kind !== 'start';
    this.padPending = false;
    this.resetDelayTicks = 0;
    this.hazardTicks = 0;
    this.supersonic.on = false;
    this.supersonic.time = 0;
  }

  /** Seconds on the moving hazards' clock (see `hazardTicks`). */
  get hazardSec(): number {
    return this.hazardTicks / TICK_RATE;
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
    if (this.route === 'endless') {
      // The current level's start pad is the last checkpoint landed on (or the start platform).
    } else if (this.mode === 'hard') {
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
        const cp = this.checkpoint;
        if (cp && cp.level === this.level && (this.mode === 'normal' || this.route === 'endless')) this.spawnAtCheckpoint(cp);
        else this.spawnAtLevel(this.level);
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
    this.flight.step(this.state, input, lvl.platforms, DT, lvl.surfaces);
    stepSupersonic(this.supersonic, Math.hypot(this.state.vel[0], this.state.vel[1], this.state.vel[2]), DT);

    if (this.state.lastAction) {
      this.pendingEvents.push({ type: 'jump_action', action: this.state.lastAction });
    }

    if (this.phase !== 'flying') return;

    if (!this.launched && this.pastStartLine()) this.launched = true;
    if (this.clockRunning) this.elapsedTicks++;

    this.noteCheckpoint(lvl);

    if (lvl.hazards.length) {
      this.hazardTicks++;
      const t = this.hazardSec;
      for (const h of lvl.hazards) {
        const touch = hazardTouch(h, t, this.state.pos, RING_GEOM.carRadius, DT);
        if (touch) this.bumpOff(touch);
      }
    }

    let rimImpact = resolveRingImpacts(this.state.pos, this.state.vel, lvl.rings);
    // Leaving a shared pad, the gold ring just passed is still right behind the car: keep it solid.
    const prevLvl = this.ringIndex === 0 && !this.padPending ? this.previousLevel : null;
    if (prevLvl) {
      const behind = resolveRingImpacts(this.state.pos, this.state.vel, prevLvl.rings);
      if (behind && (!rimImpact || behind.impactSpeed > rimImpact.impactSpeed)) rimImpact = { ...behind, ringIndex: -1 };
    }
    if (rimImpact && rimImpact.impactSpeed > 1) {
      this.state.flipActiveTime = 0;
      this.pendingEvents.push({
        type: 'ring_hit',
        level: this.level,
        ringIndex: rimImpact.ringIndex,
        impactSpeed: rimImpact.impactSpeed,
      });
    }

    if (this.padPending) {
      this.stepPadApproach(prevPos, lvl, !!rimImpact);
      return;
    }

    const ring = this.activeRing;
    const anchor: Vec3 = this.ringIndex === 0 ? lvl.startPlatform.center : lvl.rings[this.ringIndex - 1].center;
    const hit = evaluateStep(prevPos, this.state.pos, ring, lvl.obstacles, anchor, !!rimImpact);

    if (hit.kind === 'pass') {
      this.ringsPassed++;
      this.refillBoost();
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
        this.padPending = true;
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
    return this.state.grounded && !this.state.contact && platformUnder(this.state.pos[0], this.state.pos[2], [lvl.endPlatform]) !== null;
  }

  /**
   * Landing on the pad opens the next level, or ends the run on the last one. On Endless the car
   * stays where it landed: the pad is the next level's start, and the clock keeps counting.
   */
  private resolvePadLanding(): void {
    this.padPending = false;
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
      // On Endless the car goes on from the pad: a full tank there, as on any start.
      if (this.route === 'endless') { this.ringIndex = 0; this.refillBoost(); }
      else this.spawnAtLevel(this.level);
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
      route: this.route,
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
