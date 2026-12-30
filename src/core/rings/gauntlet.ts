import { RAD, type Vec3 } from '../math.ts';
import { FLIGHT, PLATFORM_GEOM, RING_GEOM } from './constants.ts';
import type { RingGate, RingPlatform, RingsLevel } from './course.ts';
import type { Hazard } from './hazards.ts';
import { addScaled3, cross3, norm3, type Surface } from './surfaces.ts';

/**
 * The Gauntlet: an obstacle course built by hand, not generated from a ring pattern.
 *
 * Its levels chain short contacts with surfaces (a launch ramp, a wall to ride, a wall that turns
 * the car, a ceiling to touch) with flight between them, steered by rings, gates with beams across
 * them, blocking panels with an arrow, and moving hazards. Each idea is shown once on its own and
 * then combined with the others. The rings are the level's order, as on every map: the surfaces
 * and hazards stand between them.
 *
 * A level is written as the line the car is meant to follow: a cursor that moves forward from the
 * start platform, with each piece placed relative to it.
 */

const UP: Vec3 = [0, 1, 0];
const DOWN: Vec3 = [0, -1, 0];
const REST = FLIGHT.carRestHeight;

/** Sizes shared by the pieces, in AXIS units (a car is 4.26 long). */
const PIECE = {
  /** Distance from the flight line to a wall ridden beside it. */
  wallOffset: 11,
  wallHeight: 24,
  slabHalfWidth: 13,
  /** How far inside a turning wall's start the flight line enters: the car meets the wall a little further on. */
  curveMargin: 8,
  curveRadius: 28,
  /** Degrees of wall before the point where the line comes alongside it. */
  curveLead: 20,
  rampRadius: 28,
  rampRunIn: 20,
  beamHalf: 0.6,
  /** Beams stand this share of the gate's radius either side of its centre. */
  beamOffset: 0.4,
} as const;

/**
 * Room between things, in one place for every level (the owner has asked for more of it more than
 * once). A piece stands close after what comes before it; the long gap is the one that follows it.
 */
const SPACE = {
  /** Ring to ring in a chain. */
  ring: 60,
  /** From the last ring, or a pad, to the piece that follows. */
  before: 26,
  /** From the end of a piece to the next ring. */
  after: 96,
  /** The run down to a pad, the height lost on it, the pad's length, and how far the pad reaches back under the approach. */
  padIn: 50,
  padDrop: 5,
  padLen: 60,
  padLead: 10,
  /** Speed the car is taken to have on a pad or a ramp's run-in (u/s): throttle alone, no boost. */
  driveSpeed: 48,
} as const;

type Side = 'left' | 'right';
type PanelWay = Side | 'down' | 'up';

class LevelBuilder {
  p: Vec3;
  /** Heading, degrees: 0 faces +Z, positive turns right (as a platform's `yawDeg`). */
  h = 0;
  readonly rings: { center: Vec3; normal: Vec3; radius: number }[] = [];
  readonly surfaces: Surface[] = [];
  readonly hazards: Hazard[] = [];
  readonly floors: RingPlatform[] = [];
  /** The line the car is meant to follow, for the tests that check the level can be flown. */
  readonly line: Vec3[] = [];
  readonly startY: number;
  /** After a ramp: the car's speed along the line and upward, as it flies with no input (u/s). */
  private air: { vx: number; vy: number } | null = null;
  /** Height added per unit of every free move of the cursor: tilts the whole level so it ends as high as it starts. */
  private readonly bias: number;
  /** How far the cursor has moved under `bias`. */
  biased = 0;

  constructor(startY: number, bias = 0) {
    this.startY = startY;
    this.bias = bias;
    this.p = [0, startY + 8, PLATFORM_GEOM.startHalfLength];
    this.line.push([0, startY + REST, -10], this.p);
  }

  get f(): Vec3 {
    return [-Math.sin(this.h * RAD), 0, Math.cos(this.h * RAD)];
  }

  get right(): Vec3 {
    return [-Math.cos(this.h * RAD), 0, -Math.sin(this.h * RAD)];
  }

  /** A point given from the cursor: forward, to the right, up. */
  at(fwd: number, right = 0, up = 0): Vec3 {
    return addScaled3(addScaled3(addScaled3(this.p, this.f, fwd), this.right, right), UP, up);
  }

  /** Moves the cursor: turn, then `dist` forward and `dy` up. */
  go(dist: number, dy = 0, turnDeg = 0, free = true): this {
    this.h += turnDeg;
    // A move along a flight arc, or along a piece, keeps its own height.
    if (free) { dy += this.bias * dist; this.biased += dist; }
    this.p = this.at(dist, 0, dy);
    this.line.push(this.p);
    return this;
  }

  /** Moves the cursor sideways (positive to the right) without turning: the lane steps over. */
  shift(right: number, dy = 0): this {
    this.p = this.at(0, right, dy);
    this.line.push(this.p);
    return this;
  }

  /** A ring at the cursor, facing along the line; `rise` tips it up (or down) to face a climb. */
  ring(scale: number, rise = 0): this {
    this.rings.push({ center: this.p, normal: norm3(addScaled3(this.f, UP, rise)), radius: RING_GEOM.baseRadius * scale });
    return this;
  }

  /** A ring lying flat, flown through straight up (`dir` 1) or straight down (-1). */
  ringFlat(scale: number, dir: 1 | -1 = 1): this {
    this.rings.push({ center: this.p, normal: dir > 0 ? UP : DOWN, radius: RING_GEOM.baseRadius * scale });
    return this;
  }

  /** Moves the cursor `dist` along the arc the car flies after the last ramp, with no input. */
  fly(dist: number): this {
    if (!this.air) throw new Error('fly() needs a ramp before it');
    const t = dist / this.air.vx;
    const dy = this.air.vy * t - 0.5 * FLIGHT.gravity * t * t;
    this.air.vy -= FLIGHT.gravity * t;
    return this.go(dist, dy, 0, false);
  }

  /** A ring at the cursor, square to the arc the car is flying after the last ramp. */
  ringArc(scale: number): this {
    if (!this.air) throw new Error('ringArc() needs a ramp before it');
    this.rings.push({ center: this.p, normal: norm3(addScaled3([this.f[0] * this.air.vx, 0, this.f[2] * this.air.vx], UP, this.air.vy)), radius: RING_GEOM.baseRadius * scale });
    return this;
  }

  /** Rings wound round the line like a corkscrew: `n` of them, `gap` apart, an eighth of a turn each. */
  corkscrew(n: number, scale: number, o: { gap?: number; radius?: number; hand?: 1 | -1 } = {}): this {
    const gap = o.gap ?? 42, radius = o.radius ?? 6, hand = o.hand ?? 1;
    const base = this.p, f = this.f, right = this.right;
    for (let i = 1; i <= n; i++) {
      const a = (i * Math.PI) / 4;
      this.p = addScaled3(addScaled3(addScaled3(base, f, gap * i), right, hand * radius * Math.sin(a)), UP, radius * (1 - Math.cos(a)));
      this.line.push(this.p);
      this.ring(scale);
    }
    return this;
  }

  /** A ring with two beams across it, upright (`v`) or level (`h`): the way through is between them. */
  gate(scale: number, beams: 'v' | 'h'): this {
    this.ring(scale);
    const radius = RING_GEOM.baseRadius * scale;
    const off = radius * PIECE.beamOffset;
    const long = beams === 'v' ? UP : this.right;
    const across = beams === 'v' ? this.right : UP;
    for (const side of [-1, 1]) {
      this.hazards.push({
        role: 'beam',
        shape: 'box',
        center: addScaled3(this.p, across, side * off),
        u: long,
        v: across,
        n: this.f,
        half: [Math.sqrt(radius * radius - off * off), PIECE.beamHalf, PIECE.beamHalf],
      });
    }
    return this;
  }

  /** A flat platform under the line, `len` long from the cursor; the cursor moves to its far end. */
  floor(len: number, halfWidth: number = PIECE.slabHalfWidth): this {
    // The pad starts before the point where the line comes down to it, so a car arriving a little low still lands on it.
    const c = this.at(len / 2 - SPACE.padLead / 2);
    this.floors.push({ kind: 'break', center: [c[0], this.p[1] - REST, c[2]], surfaceY: this.p[1] - REST, halfWidth, halfLength: len / 2 + SPACE.padLead / 2, yawDeg: this.h });
    return this.go(len, 0, 0, false);
  }

  /** A wall beside the line, to ride with the wheels on it. The cursor stays. */
  wall(side: Side, len: number, o: { start?: number; offset?: number; height?: number; lean?: number } = {}): this {
    const s = side === 'right' ? 1 : -1;
    const offset = o.offset ?? PIECE.wallOffset;
    const start = o.start ?? 0;
    // `lean` tips the face back, degrees: 0 stands upright, more lies toward a floor.
    const lean = (o.lean ?? 0) * RAD;
    const n: Vec3 = norm3([-this.right[0] * s * Math.cos(lean), Math.sin(lean), -this.right[2] * s * Math.cos(lean)]);
    this.surfaces.push({
      kind: 'quad', role: 'wall', drivable: true,
      center: this.at(start + len / 2, s * offset),
      u: this.f, v: cross3(n, this.f), n,
      halfU: len / 2, halfV: (o.height ?? PIECE.wallHeight) / 2,
    });
    this.line.push(this.at(start + len * 0.45, s * (offset - REST * Math.cos(lean)), REST * Math.sin(lean)), this.at(start + len * 0.85, s * (offset - REST * Math.cos(lean)), REST * Math.sin(lean)));
    return this;
  }

  /** A slab over the line, to touch with the wheels up. The cursor stays. */
  ceiling(len: number, o: { start?: number; height?: number; halfWidth?: number; roll?: number } = {}): this {
    const start = o.start ?? 0;
    const height = o.height ?? 12;
    // `roll` tips the slab about the line, degrees: its face turns toward the right for a positive roll.
    const roll = (o.roll ?? 0) * RAD;
    const n: Vec3 = norm3(addScaled3([0, -Math.cos(roll), 0], this.right, -Math.sin(roll)));
    this.surfaces.push({
      kind: 'quad', role: 'ceiling', drivable: true,
      center: this.at(start + len / 2, 0, height),
      u: this.f, v: cross3(n, this.f), n,
      halfU: len / 2, halfV: o.halfWidth ?? PIECE.slabHalfWidth,
    });
    this.line.push(this.at(start + len * 0.3, 0, height - REST), this.at(start + len * 0.7, 0, height - REST));
    return this;
  }

  /**
   * A panel across the line, `fwd` ahead of the cursor, that leaves one way round: past its left
   * or right edge, or under or over it. `edge` is where that edge stands from the line: positive
   * leaves the line itself clear by that much, negative blocks it and that much beyond.
   */
  panel(way: PanelWay, fwd: number, edge = -2): this {
    const n: Vec3 = [-this.f[0], 0, -this.f[2]];
    const u = this.right;
    const span = 9;
    const wide = 12;
    let right = 0, up = 0, halfU = wide, halfV = wide;
    let arrow: Vec3;
    if (way === 'left') { right = span + edge; halfU = span; arrow = [-u[0], 0, -u[2]]; }
    else if (way === 'right') { right = -span - edge; halfU = span; arrow = u; }
    else if (way === 'down') { up = span + edge; halfV = span; arrow = DOWN; }
    else { up = -span - edge; halfV = span; arrow = UP; }
    this.surfaces.push({
      kind: 'quad', role: 'panel', drivable: false,
      center: this.at(fwd, right, up),
      u, v: cross3(n, u), n, halfU, halfV, arrow,
    });
    return this;
  }

  /**
   * A wall that turns the car by `turnDeg` (positive to the right, so the wall stands on the left).
   * The line comes in a margin inside the wall's start, meets the wall as it curves in, follows it
   * and leaves the same margin inside its end. The cursor moves to the exit, turned.
   */
  curve(turnDeg: number, o: { radius?: number; height?: number } = {}): this {
    const radius = o.radius ?? PIECE.curveRadius;
    const toRight = turnDeg > 0;
    const f = this.f;
    const e0: Vec3 = toRight ? [-this.right[0], 0, -this.right[2]] : this.right;
    const inner = radius - PIECE.curveMargin;
    const c = addScaled3(this.p, e0, -inner);
    const sweep = Math.abs(turnDeg) * RAD;
    // The wall begins a little before the line reaches it, so its leading edge stands clear of the lane.
    const lead = PIECE.curveLead * RAD;
    this.surfaces.push({
      kind: 'arc', role: 'curve', drivable: true,
      origin: c, axis: toRight ? DOWN : UP,
      e0: addScaled3([e0[0] * Math.cos(lead), 0, e0[2] * Math.cos(lead)], f, -Math.sin(lead)),
      radius, sweep: sweep + lead,
      halfLen: (o.height ?? PIECE.wallHeight) / 2,
    });
    const onArc = (a: number, r: number): Vec3 => addScaled3(addScaled3(c, e0, Math.cos(a) * r), f, Math.sin(a) * r);
    this.line.push(onArc(sweep * 0.55, radius - REST), onArc(sweep * 0.85, radius - REST));
    this.p = onArc(sweep, inner);
    this.h += turnDeg;
    this.line.push(this.p);
    return this;
  }

  /**
   * A launch ramp: a flat run-in, then a curve up through `angleDeg`. The cursor is on the run-in's
   * near end (the car's pivot at its resting height) and moves to the lip.
   */
  ramp(angleDeg: number, o: { radius?: number; runIn?: number; halfWidth?: number } = {}): this {
    const radius = o.radius ?? PIECE.rampRadius;
    const runIn = o.runIn ?? PIECE.rampRunIn;
    const halfWidth = o.halfWidth ?? PIECE.slabHalfWidth;
    const f = this.f;
    this.surfaces.push({
      kind: 'quad', role: 'floor', drivable: true,
      center: this.at(runIn / 2, 0, -REST),
      u: f, v: cross3(UP, f), n: UP, halfU: runIn / 2, halfV: halfWidth,
    });
    const c = this.at(runIn, 0, radius - REST);
    const sweep = angleDeg * RAD;
    this.surfaces.push({ kind: 'arc', role: 'ramp', drivable: true, origin: c, axis: this.right, e0: DOWN, radius, sweep, halfLen: halfWidth });
    const onArc = (a: number): Vec3 => addScaled3(addScaled3(c, DOWN, Math.cos(a) * (radius - REST)), f, Math.sin(a) * (radius - REST));
    this.line.push(this.at(runIn), onArc(sweep / 2));
    this.p = onArc(sweep);
    this.line.push(this.p);
    // What the climb leaves of the driving speed, by the height gained.
    const lip = Math.sqrt(Math.max(144, SPACE.driveSpeed * SPACE.driveSpeed - 2 * FLIGHT.gravity * radius * (1 - Math.cos(sweep))));
    this.air = { vx: Math.max(4, lip * Math.cos(sweep)), vy: lip * Math.sin(sweep) };
    return this;
  }

  /**
   * A flat slab on a slope, `len` long over the ground and `rise` higher (or lower) at its far end:
   * a straight ramp to launch from, or one to land on and roll down. The cursor moves to its far end.
   */
  slope(len: number, rise: number, halfWidth: number = PIECE.slabHalfWidth): this {
    const run = Math.hypot(len, rise);
    const f = this.f;
    const u = norm3(addScaled3([f[0] * len, 0, f[2] * len], UP, rise));
    const n = norm3(addScaled3([-f[0] * rise, 0, -f[2] * rise], UP, len));
    const lead = 6;
    this.surfaces.push({
      kind: 'quad', role: 'floor', drivable: true,
      center: addScaled3(addScaled3(this.p, u, run / 2 - lead / 2), n, -REST),
      u, v: cross3(n, u), n, halfU: run / 2 + lead / 2, halfV: halfWidth,
    });
    this.p = addScaled3(this.p, u, run);
    this.line.push(this.p);
    this.air = rise > 0 ? { vx: (SPACE.driveSpeed * len) / run, vy: (SPACE.driveSpeed * rise) / run } : null;
    return this;
  }

  /**
   * An arched ceiling over the line, `len` long: a strip of a big cylinder, its inside facing down.
   * A car on it at speed is held there by the curve itself, as in a loop. The cursor stays.
   */
  arch(len: number, o: { start?: number; clear?: number; radius?: number; halfWidth?: number } = {}): this {
    const start = o.start ?? 0;
    const radius = o.radius ?? 120;
    const sweep = len / radius;
    // The ends hang lower than the middle: `clear` is how far over the line they stand.
    const top = (o.clear ?? 9) + radius * (1 - Math.cos(sweep / 2));
    const c = this.at(start + len / 2, 0, top - radius);
    const f = this.f;
    const axis: Vec3 = [-this.right[0], 0, -this.right[2]];
    const e0 = norm3(addScaled3([0, Math.cos(sweep / 2), 0], f, -Math.sin(sweep / 2)));
    this.surfaces.push({ kind: 'arc', role: 'curve', drivable: true, origin: c, axis, e0, radius, sweep, halfLen: o.halfWidth ?? PIECE.slabHalfWidth });
    // The written line runs straight on under the arch: riding it is the player's choice, and the
    // level can be finished without it.
    return this;
  }

  /**
   * A cove beside the line, `len` long: a quarter of a tube that starts as a wall on `side` and
   * curves over the line into a ceiling. The cursor stays.
   */
  cove(side: Side, len: number, o: { start?: number; radius?: number } = {}): this {
    const s = side === 'right' ? 1 : -1;
    const start = o.start ?? 0;
    const radius = o.radius ?? 15;
    const f = this.f;
    const axis: Vec3 = [-f[0] * s, 0, -f[2] * s];
    const e0: Vec3 = [this.right[0] * s, 0, this.right[2] * s];
    this.surfaces.push({ kind: 'arc', role: 'curve', drivable: true, origin: this.at(start + len / 2), axis, e0, radius, sweep: Math.PI / 2, halfLen: len / 2 });
    const on = (t: number, a: number): Vec3 => addScaled3(addScaled3(this.at(start + len * t), e0, Math.cos(a) * (radius - REST)), UP, Math.sin(a) * (radius - REST));
    // The line rides the wall part only. Higher up nothing holds the car (the curve runs across its
    // travel, not along it), so going over the top is a move for the player to time, not the way through.
    this.line.push(on(0.25, 0.15), on(0.75, 0.15));
    return this;
  }

  /** A tube round the line, `len` long from the cursor. The cursor stays. */
  tube(len: number, radius: number): this {
    this.surfaces.push({ kind: 'arc', role: 'tube', drivable: true, origin: this.at(len / 2), axis: this.f, e0: UP, radius, sweep: Math.PI * 2, halfLen: len / 2 });
    return this;
  }

  /** A saw on an arm, swinging across the line `fwd` ahead of the cursor from a pivot overhead. */
  saw(fwd: number, o: { phase?: number; periodSec?: number; radius?: number } = {}): this {
    const radius = o.radius ?? 5;
    const arm = 24;
    const pivot = this.at(fwd, 0, arm + radius - 0.5);
    const motion = { kind: 'swing' as const, pivot, axis: this.f, amount: 45 * RAD, periodSec: o.periodSec ?? 2.8, phase: o.phase ?? 0 };
    this.hazards.push(
      { role: 'saw', shape: 'disc', center: addScaled3(pivot, UP, -arm), u: this.right, v: UP, n: this.f, half: [radius, radius, 0.4], motion },
      { role: 'arm', shape: 'box', center: addScaled3(pivot, UP, -(arm - radius) / 2), u: UP, v: this.right, n: this.f, half: [(arm - radius) / 2, 0.35, 0.35], motion },
    );
    return this;
  }

  /** A rotor turning about the line, `fwd` ahead of the cursor: one bar across (`bars` 1) or a cross of two. */
  rotor(fwd: number, radius: number, rate: number, phase: number, bars: 1 | 2 = 2): this {
    const c = this.at(fwd);
    const motion = { kind: 'spin' as const, pivot: c, axis: this.f, amount: rate, phase };
    this.hazards.push({ role: 'rotor', shape: 'box', center: c, u: UP, v: this.right, n: this.f, half: [radius, 0.7, 0.6], motion });
    if (bars === 2) this.hazards.push({ role: 'rotor', shape: 'box', center: c, u: this.right, v: UP, n: this.f, half: [radius, 0.7, 0.6], motion });
    return this;
  }

  /** Closes the level: the pad that ends it, `gap` past the last ring and `drop` under the line. */
  build(number: number, id: string, en: string, es: string, gap = 18, drop = 8): { level: RingsLevel; line: readonly Vec3[] } {
    const startPlatform: RingPlatform = {
      kind: 'start',
      center: [0, this.startY, 0],
      surfaceY: this.startY,
      halfWidth: PLATFORM_GEOM.startHalfWidth,
      halfLength: PLATFORM_GEOM.startHalfLength,
      yawDeg: 0,
    };
    const halfLength = 40;
    const endCenter = this.at(gap + halfLength, 0, -drop);
    const endPlatform: RingPlatform = {
      kind: 'checkpoint',
      center: endCenter,
      surfaceY: endCenter[1],
      halfWidth: PLATFORM_GEOM.endHalfWidth,
      halfLength,
      yawDeg: this.h,
    };
    this.line.push([endCenter[0], endCenter[1] + REST, endCenter[2]]);
    const rings: RingGate[] = this.rings.map((r, i) => ({
      index: i,
      level: number,
      center: r.center,
      normal: r.normal,
      radius: r.radius,
      isCheckpoint: i === this.rings.length - 1,
      hasPillar: false,
    }));
    const level: RingsLevel = {
      mapId: 'gauntlet',
      number,
      id,
      patternKind: 'gauntlet',
      title: { en, es },
      spawnPos: [0, this.startY + REST, -10],
      spawnYawDeg: 0,
      startPlatform,
      endPlatform,
      platforms: [startPlatform, ...this.floors, endPlatform],
      rings,
      beaconPos: [endCenter[0], endCenter[1] + 11, endCenter[2]],
      obstacles: [],
      surfaces: this.surfaces,
      hazards: this.hazards,
      props: [],
      icebergs: [],
    };
    return { level, line: this.line };
  }
}

/**
 * Level 1: the first of the course, so only the plainest pieces. Forty rings in five runs, each run
 * ending on a pad that is a checkpoint: a chain to fly, a ramp to launch from, a wall to ride on
 * the right, a second ramp with a turn in the air, a wall on the left. No hazards, no ceiling.
 */
function firstContact() {
  const b = new LevelBuilder(50);
  // Run 1: a chain that weaves a little.
  b.go(64, 2).ring(0.58);
  b.go(54, 1).ring(0.58);
  b.go(54, 1, 6).ring(0.56);
  b.go(54, 0, -6).ring(0.56);
  b.go(54, 0, -6).ring(0.56);
  b.go(54, -1, 6).ring(0.56);
  b.go(54, -1).ring(0.56);
  b.go(54, -1).ring(0.56);
  b.go(50, -5).floor(60, 14);
  // Run 2: off a ramp and over an arc of rings.
  b.ramp(30);
  // The first ring stands where the ramp throws the car at driving speed, with no boost.
  b.go(40, 12).ring(0.56, 0.3);
  b.go(54, 3).ring(0.56, 0.1);
  b.go(54, 0).ring(0.56);
  b.go(54, -3).ring(0.56, -0.1);
  b.go(54, -5).ring(0.54, -0.15);
  b.go(54, -5, 8).ring(0.54, -0.1);
  b.go(54, -3, 8).ring(0.54);
  b.go(54, -1, -8).ring(0.54);
  b.go(50, -5, -8).floor(60, 14);
  // Run 3: a wall to ride on the right, then a chain.
  // The wall comes soon after the pad; the long gap is the one that follows it.
  b.go(44, 3).ring(0.54);
  b.go(26, 1);
  b.wall('right', 90).go(90);
  b.go(96).ring(0.54);
  b.go(54, 2, -6).ring(0.54);
  b.go(54, 2, -6).ring(0.54);
  b.go(54, 0, 6).ring(0.54);
  b.go(54, -1, 6).ring(0.54);
  b.go(54, -1).ring(0.52);
  b.go(54, -1).ring(0.52);
  b.go(50, -5).floor(60, 14);
  // Run 4: a bigger ramp and a turn in the air.
  b.ramp(34);
  b.go(40, 15).ring(0.54, 0.3);
  b.go(54, 4, -8).ring(0.54, 0.1);
  b.go(54, 0, -8).ring(0.54);
  b.go(54, -4, -8).ring(0.52, -0.1);
  b.go(54, -6, 8).ring(0.52, -0.15);
  b.go(54, -6, 8).ring(0.52, -0.1);
  b.go(54, -3, 8).ring(0.52);
  b.go(54, -1).ring(0.52);
  b.go(50, -5).floor(60, 14);
  // Run 5: a wall on the left, then the chain home.
  b.go(44, 3).ring(0.52);
  b.go(26, 1);
  b.wall('left', 90).go(90);
  b.go(96).ring(0.52);
  b.go(54, 2, 6).ring(0.52);
  b.go(54, 2, 6).ring(0.5);
  b.go(54, 0, -6).ring(0.5);
  b.go(54, -1, -6).ring(0.5);
  b.go(54, -2).ring(0.5);
  b.go(54, -2).ring(0.5);
  return b.build(1, 'g01', 'First Contact', 'Primer Contacto');
}

/**
 * Runs: the stretches a level is made of. Each has eight rings and is written once, so a piece
 * behaves the same wherever it is used; a level picks five of them. A run that begins with a ramp
 * starts from the pad the run before it ends on, so it is never a level's first.
 */
type Run = (b: LevelBuilder, s: number) => void;
const G = SPACE.ring;

/** `dy.length` rings in a chain, each `G` on from the last: the height steps and the turns given. */
function chainOf(b: LevelBuilder, s: number, dy: readonly number[], turns: readonly number[] = []): void {
  dy.forEach((d, i) => b.go(G, d, turns[i] ?? 0).ring(s));
}

const RUN = {
  /** A chain that weaves a little. */
  chain: (hand: 1 | -1 = 1): Run => (b, s) => chainOf(b, s, [2, 1, 1, 0, 0, -1, -1, -1], [0, 6, -6, -6, 6, 0, 6, -6].map((t) => t * hand)),

  /** Off a curved ramp and over an arc of rings: the first two stand where the car flies with no input. */
  ramp: (angle = 30, turn = 0): Run => (b, s) => {
    b.ramp(angle);
    b.fly(40).ringArc(s);
    b.fly(36).ringArc(s);
    chainOf(b, s, [-8, -6, -4, -2, -1, 0], [0, turn, turn, -turn, -turn, 0]);
  },

  /** The same launch, a ring over the lip, a long glide and a very large ring to catch the car. */
  catch: (angle = 32): Run => (b, s) => {
    b.ramp(angle);
    b.fly(26).ringArc(s);
    b.fly(70).ringArc(Math.min(0.86, s * 1.6));
    chainOf(b, s, [-8, -6, -4, -2, -1, 0]);
  },

  /** A wall to ride, upright or leaning back. */
  wall: (side: Side, lean = 0): Run => (b, s) => {
    const hand = side === 'right' ? -1 : 1;
    b.go(44, 3).ring(s);
    b.go(SPACE.before, 1);
    b.wall(side, 90, { lean }).go(90, 0, 0, false);
    // A larger ring to come back to the line through.
    b.go(SPACE.after).ring(Math.min(0.86, s * 1.3));
    chainOf(b, s, [2, 2, 0, -1, -1, -1], [6 * hand, 6 * hand, -6 * hand, -6 * hand, 0, 0]);
  },

  /** A straight ramp met in the air: land on it, drive up it and fly off its end. */
  slopeUp: (): Run => (b, s) => {
    chainOf(b, s, [1, -2]);
    b.go(SPACE.before + 10, -4);
    b.slope(44, 16);
    b.fly(40).ringArc(s);
    b.fly(36).ringArc(s);
    chainOf(b, s, [-6, -4, -2, -1]);
  },

  /** A climb, a dive, and a slope to land on and roll down. */
  landing: (): Run => (b, s) => {
    b.go(G, 3).ring(s);
    b.go(G, 3).ring(s);
    b.go(G, -4).ring(s, -0.1);
    b.go(G * 0.8, -10).ring(s, -0.25);
    b.go(SPACE.before + 8, -9);
    b.slope(56, -16);
    b.go(SPACE.before + 14, -6).ring(s, -0.15);
    chainOf(b, s, [0, 2, 1]);
  },

  /** A wall that turns the car, with a ring where it lets go. */
  curve: (turn: number): Run => (b, s) => {
    chainOf(b, s, [1, 1]);
    b.go(SPACE.before + 14).curve(turn, { radius: 44, height: 34 });
    b.go(54).ring(s);
    b.go(SPACE.after * 0.7).ring(s);
    chainOf(b, s, [1, 0, -1, -1], [0, -turn / 8, -turn / 8, 0]);
  },

  /** Two turning walls, one each way. */
  sChain: (first: 1 | -1 = 1): Run => (b, s) => {
    b.go(G).ring(s);
    b.go(SPACE.before + 14).curve(-50 * first, { radius: 44, height: 34 });
    b.go(54).ring(s);
    b.go(G).ring(s);
    b.go(SPACE.before + 14).curve(50 * first, { radius: 44, height: 34 });
    b.go(54).ring(s);
    b.go(G).ring(s);
    chainOf(b, s, [1, 0, -1]);
  },

  /** A quarter pipe: up a curve to nearly vertical, over the top and down the far side. */
  quarter: (long = false): Run => (b, s) => {
    b.ramp(76, { radius: long ? 30 : 24, runIn: 30 });
    b.fly(6).ringArc(s);
    b.fly(8).ringArc(s);
    b.go(G * 0.7, 6).ring(s);
    chainOf(b, s, [-4, -6, -6, -4, -2]);
  },

  /** An arched ceiling, long enough to ride. */
  ceiling: (): Run => (b, s) => {
    chainOf(b, s, [1, 2]);
    b.go(SPACE.before, 3);
    b.arch(110).go(110, 0, 0, false);
    b.go(SPACE.after, -4).ring(s);
    chainOf(b, s, [-2, -2, -1, 0, 0]);
  },

  /** A flat ceiling tipped to one side: a touch, not a ride. */
  angled: (roll: number): Run => (b, s) => {
    chainOf(b, s, [1, 2]);
    b.go(SPACE.before, 2);
    b.ceiling(50, { height: 11, roll }).go(50, 0, 0, false);
    b.go(SPACE.after, -3).ring(s);
    chainOf(b, s, [-2, -2, -1, 0, 0]);
  },

  /** A tube, with rings inside it or rotors turning in it. */
  tunnel: (rotors = false): Run => (b, s) => {
    chainOf(b, s, [1, 0]);
    b.go(SPACE.before + 10);
    b.tube(120, 15);
    if (rotors) {
      b.rotor(20, 14, 0.9, 0, 1).rotor(62, 14, -1.1, 1.0, 1).rotor(104, 14, 0.9, 2.1, 1);
      b.go(120, 0, 0, false);
      b.go(SPACE.after * 0.7).ring(s);
      chainOf(b, s, [1, 0, 0, -1, -1]);
    } else {
      const inside = Math.min(s, 0.42);
      b.go(40, 0, 0, false).ring(inside);
      b.go(40, 0, 0, false).ring(inside);
      b.go(40, 0, 0, false);
      b.go(SPACE.after * 0.7).ring(s);
      chainOf(b, s, [1, 0, -1]);
    }
  },

  /** A wall that curves over the line into a ceiling. */
  cove: (side: Side): Run => (b, s) => {
    chainOf(b, s, [1, 1]);
    b.go(SPACE.before + 4);
    b.cove(side, 100).go(100, 0, 0, false);
    b.go(SPACE.after).ring(s);
    chainOf(b, s, [1, 0, -1, -1, -1]);
  },

  /** Rings wound round the line, then a very large one to come out through. */
  corkscrew: (hand: 1 | -1 = 1): Run => (b, s) => {
    b.go(G, 2).ring(s);
    b.corkscrew(6, s, { hand });
    b.go(G).ring(Math.min(0.86, s * 1.5));
  },

  /** A curved ramp, and a straight one met in the air after it. */
  double: (): Run => (b, s) => {
    b.ramp(28);
    b.fly(40).ringArc(s);
    b.fly(40).ringArc(s);
    b.go(SPACE.before + 6, -8);
    b.slope(44, 16);
    b.fly(40).ringArc(s);
    b.fly(36).ringArc(s);
    chainOf(b, s, [-6, -4, -2, -1]);
  },

  /** A quarter pipe and a column of flat rings over it, flown straight up. */
  column: (): Run => (b, s) => {
    b.ramp(80, { radius: 28, runIn: 30 });
    for (let i = 0; i < 4; i++) b.go(3, i === 0 ? 12 : 16).ringFlat(s);
    b.go(60, 18).ring(0.86, 0.4);
    chainOf(b, s, [-6, -6, -3]);
  },

  /** A steep dive through three rings, onto a slope to land on. */
  drop: (): Run => (b, s) => {
    b.go(G, 6).ring(s);
    b.go(G, 6).ring(s);
    b.go(30, -6);
    // A steep dive, not a plumb one: each ring faces half down.
    for (let i = 0; i < 3; i++) b.go(16, -18).ring(Math.min(0.86, s * 1.2), -1.1);
    b.go(SPACE.before + 24, -14);
    b.slope(56, -16);
    b.go(SPACE.before + 14, -6).ring(s, -0.15);
    chainOf(b, s, [0, 2]);
  },

  /** Four small rings dead straight and far apart, then a very large one. */
  needle: (): Run => (b, s) => {
    for (let i = 0; i < 4; i++) b.go(84).ring(s * 0.85);
    b.go(84).ring(Math.min(0.86, s * 1.7));
    chainOf(b, s, [1, 0, -1]);
  },

  /** Panels that leave one way past, each between two rings. */
  blockers: (): Run => (b, s) => {
    for (const way of ['left', 'down', 'right', 'up'] as const) {
      b.go(G).ring(s);
      b.panel(way, G * 0.8, 6);
      b.go(G * 1.6).ring(s);
    }
  },

  /** Saws swinging over two pads. */
  saws: (periodSec = 3.4): Run => (b, s) => {
    b.go(G, 1).ring(s);
    b.go(G, -5).saw(24, { periodSec }).floor(52, 14);
    b.go(G, 6).ring(s);
    b.go(G).ring(s);
    b.go(G, -5).saw(14, { periodSec }).saw(40, { periodSec, phase: Math.PI }).floor(56, 14);
    b.go(G, 6).ring(s);
    chainOf(b, s, [1, 0, -1, -1]);
  },

  /** Rings with beams across them, upright then level. */
  gates: (): Run => (b, s) => {
    for (let i = 0; i < 8; i++) b.go(G + 8, i < 4 ? 1 : -1).gate(Math.max(s, 0.5), i % 2 ? 'h' : 'v');
  },
} as const;

/** The course after level 1: what each level is called and the five runs it is made of. */
const LEVELS: readonly { en: string; es: string; runs: readonly Run[] }[] = [
  // Learn: one piece at a time.
  { en: 'Rise and Fall', es: 'Sube y Baja', runs: [RUN.chain(), RUN.slopeUp(), RUN.wall('left'), RUN.landing(), RUN.ramp(32)] },
  { en: 'Launch and Catch', es: 'Salto y Atrapa', runs: [RUN.chain(-1), RUN.catch(30), RUN.wall('right'), RUN.catch(36), RUN.landing()] },
  { en: 'First Turn', es: 'Primer Giro', runs: [RUN.chain(), RUN.curve(-45), RUN.ramp(32, 8), RUN.curve(45), RUN.wall('left')] },
  // Surfaces: two pieces to a level.
  { en: 'Left and Right', es: 'Izquierda y Derecha', runs: [RUN.curve(-60), RUN.landing(), RUN.curve(60), RUN.catch(34), RUN.sChain()] },
  { en: 'Over the Top', es: 'Por Encima', runs: [RUN.chain(-1), RUN.quarter(), RUN.curve(50), RUN.quarter(), RUN.landing()] },
  { en: 'Leaning Walls', es: 'Muros Inclinados', runs: [RUN.wall('right', 30), RUN.ramp(34), RUN.wall('left', 30), RUN.sChain(), RUN.quarter()] },
  { en: 'Under the Arch', es: 'Bajo el Arco', runs: [RUN.chain(), RUN.ceiling(), RUN.wall('right', 25), RUN.ceiling(), RUN.catch(34)] },
  // Orientation.
  { en: 'Long Climb', es: 'Subida Larga', runs: [RUN.slopeUp(), RUN.quarter(true), RUN.curve(-60), RUN.quarter(true), RUN.landing()] },
  { en: 'Tunnel', es: 'Túnel', runs: [RUN.chain(-1), RUN.tunnel(), RUN.curve(60), RUN.tunnel(), RUN.ceiling()] },
  { en: 'Corkscrew', es: 'Sacacorchos', runs: [RUN.corkscrew(), RUN.angled(20), RUN.quarter(), RUN.corkscrew(-1), RUN.wall('left', 35)] },
  { en: 'Wall to Roof', es: 'Del Muro al Techo', runs: [RUN.cove('right'), RUN.sChain(), RUN.cove('left'), RUN.tunnel(), RUN.ceiling()] },
  // Chains.
  { en: 'Double Ramp', es: 'Doble Rampa', runs: [RUN.chain(), RUN.double(), RUN.curve(-60), RUN.double(), RUN.cove('left')] },
  { en: 'Chains', es: 'Cadenas', runs: [RUN.sChain(), RUN.cove('right'), RUN.angled(-20), RUN.sChain(-1), RUN.ceiling()] },
  { en: 'Column', es: 'Columna', runs: [RUN.corkscrew(), RUN.column(), RUN.tunnel(), RUN.cove('left'), RUN.needle()] },
  { en: 'Blockers', es: 'Bloqueos', runs: [RUN.blockers(), RUN.saws(4), RUN.gates(), RUN.curve(60), RUN.tunnel()] },
  // Mastery.
  { en: 'The Drop', es: 'La Caída', runs: [RUN.chain(-1), RUN.column(), RUN.drop(), RUN.cove('right'), RUN.corkscrew()] },
  { en: 'Needle', es: 'Aguja', runs: [RUN.wall('right', 30), RUN.needle(), RUN.ceiling(), RUN.needle(), RUN.sChain()] },
  { en: 'Clockwork', es: 'Relojería', runs: [RUN.tunnel(true), RUN.saws(3), RUN.gates(), RUN.blockers(), RUN.cove('left')] },
  { en: 'Gauntlet', es: 'El Desafío', runs: [RUN.corkscrew(), RUN.column(), RUN.tunnel(true), RUN.saws(2.8), RUN.needle()] },
];

/** Ring size by level: large at the start of the course, about two thirds of that at its end. */
const ringScale = (levelNumber: number): number => 0.56 - (levelNumber - 1) * 0.0105;

/** Builds level `number` (2 and up) from its runs, high enough that its lowest point clears the water. */
function composed(number: number) {
  const spec = LEVELS[number - 2];
  const s = ringScale(number);
  const write = (startY: number, bias = 0) => {
    const b = new LevelBuilder(startY, bias);
    spec.runs.forEach((run, i) => {
      run(b, s);
      if (i < spec.runs.length - 1) b.go(SPACE.padIn, -SPACE.padDrop).floor(SPACE.padLen, 14);
    });
    if (b.rings.length !== 40) throw new Error(`Gauntlet level ${number} has ${b.rings.length} rings, not 40`);
    return b;
  };
  // The level ends as high as it starts, so a run of levels joined end to end (Endless) neither climbs nor sinks:
  // what the pieces gain or lose is spread thinly over every free stretch.
  const flat = write(60);
  const bias = (60 + 8 - flat.p[1]) / flat.biased;
  const draft = write(60, bias);
  const lowest = Math.min(...draft.line.map((q) => q[1]));
  return write(60 + Math.max(0, 40 - lowest), bias).build(number, `g${String(number).padStart(2, '0')}`, spec.en, spec.es);
}

let built: { level: RingsLevel; line: readonly Vec3[] }[] | null = null;
function gauntlet() {
  built ??= [firstContact(), ...LEVELS.map((_, i) => composed(i + 2))];
  return built;
}

/** The Gauntlet's levels, in order. */
export function buildGauntletCourse(): readonly RingsLevel[] {
  return gauntlet().map((g) => g.level);
}

/** The line a Gauntlet level was written along, from the spawn point to the end pad. */
export function gauntletLine(levelNumber: number): readonly Vec3[] {
  return gauntlet()[levelNumber - 1].line;
}
