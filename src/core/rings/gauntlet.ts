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

  constructor(startY: number) {
    this.startY = startY;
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
  go(dist: number, dy = 0, turnDeg = 0): this {
    this.h += turnDeg;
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
    const c = this.at(len / 2);
    this.floors.push({ kind: 'break', center: [c[0], this.p[1] - REST, c[2]], surfaceY: this.p[1] - REST, halfWidth, halfLength: len / 2, yawDeg: this.h });
    return this.go(len);
  }

  /** A wall beside the line, to ride with the wheels on it. The cursor stays. */
  wall(side: Side, len: number, o: { start?: number; offset?: number; height?: number } = {}): this {
    const s = side === 'right' ? 1 : -1;
    const offset = o.offset ?? PIECE.wallOffset;
    const start = o.start ?? 0;
    const n: Vec3 = [-this.right[0] * s, 0, -this.right[2] * s];
    this.surfaces.push({
      kind: 'quad', role: 'wall', drivable: true,
      center: this.at(start + len / 2, s * offset),
      u: this.f, v: cross3(n, this.f), n,
      halfU: len / 2, halfV: (o.height ?? PIECE.wallHeight) / 2,
    });
    this.line.push(this.at(start + len * 0.45, s * (offset - REST)), this.at(start + len * 0.85, s * (offset - REST)));
    return this;
  }

  /** A slab over the line, to touch with the wheels up. The cursor stays. */
  ceiling(len: number, o: { start?: number; height?: number; halfWidth?: number } = {}): this {
    const start = o.start ?? 0;
    const height = o.height ?? 12;
    this.surfaces.push({
      kind: 'quad', role: 'ceiling', drivable: true,
      center: this.at(start + len / 2, 0, height),
      u: this.f, v: cross3(DOWN, this.f), n: DOWN,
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

/** Level 2: surfaces in a row. Wall to wall round two panels, a ceiling, a dive onto a ramp, a turn. */
function crossover() {
  const b = new LevelBuilder(46);
  b.go(40, 2).ring(0.54);
  b.go(24);
  b.panel('left', 14, 2).wall('left', 40, { start: 30 });
  b.panel('right', 100, 7).wall('right', 42, { start: 116 });
  b.go(170);
  b.go(92, -2).ring(0.54);
  b.go(46, 0, 14).ring(0.52);
  b.go(46, 2, 14).ring(0.52);
  b.go(50, -2).floor(40, 14);
  b.go(26, 4);
  b.ceiling(90, { start: 14 }).panel('down', 124, 3);
  b.go(124, -2);
  b.go(80, -8).ring(0.5, -0.2);
  b.go(50, -12).ring(0.5, -0.4);
  b.go(50, -10).ramp(34, { radius: 30 });
  // The ring stands at the top of the arc the ramp throws the car on, and the turning wall is tall
  // and wide enough to be there for it: its middle a little over the ring, where the car still is.
  b.go(60, 18).ring(0.52, 0.2);
  b.go(64, 2).curve(-80, { radius: 40, height: 40 });
  b.go(76).gate(0.6, 'v');
  b.go(64, -4).ring(0.5);
  return b.build(2, 'g02', 'Crossover', 'Cruce de Muros');
}

/** Level 3: what moves. A saw over a platform, then two, a tube with three rotors, ramps that climb through gates. */
function clockwork() {
  const b = new LevelBuilder(40);
  b.go(60, 2).ring(0.54);
  b.go(64, -6).saw(24).floor(48, 14);
  b.go(60, 6).ring(0.52);
  b.go(64, -6).saw(14).saw(38, { phase: Math.PI }).floor(52, 14);
  b.go(60, 8).ring(0.52);
  b.go(60);
  b.tube(96, 15).rotor(10, 14, 1.1, 0, 1).rotor(48, 14, -1.3, 1.0, 1).rotor(86, 14, 1.1, 2.1);
  b.go(96);
  b.go(64).gate(0.6, 'v');
  b.go(60, -6).ramp(36);
  b.go(64, 18).gate(0.6, 'h');
  b.go(60, -14).ramp(36);
  b.go(64, 18).gate(0.6, 'h');
  b.go(64, -6).ring(0.5);
  return b.build(3, 'g03', 'Clockwork', 'Relojería');
}

let built: { level: RingsLevel; line: readonly Vec3[] }[] | null = null;
function gauntlet() {
  built ??= [firstContact(), crossover(), clockwork()];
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
