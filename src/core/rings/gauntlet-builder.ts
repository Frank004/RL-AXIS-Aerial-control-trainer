import { RAD, type Vec3 } from '../math.ts';
import { FLIGHT, PLATFORM_GEOM, RING_GEOM } from './constants.ts';
import type { RingGate, RingPlatform, RingsLevel } from './course.ts';
import type { Hazard } from './hazards.ts';
import { addScaled3, cross3, dot3, norm3, type Surface } from './surfaces.ts';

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
export const PIECE = {
  /** Distance from the flight line to a wall ridden beside it. */
  wallOffset: 11,
  wallHeight: 24,
  slabHalfWidth: 13,
  /** How far inside a turning wall's start the flight line enters: the car meets the wall a little further on. */
  curveMargin: 8,
  curveRadius: 28,
  /** The angle at which the line meets a turning wall, degrees. */
  curveAttack: 16,
  /** Degrees of wall before the point where the line comes alongside it. */
  curveLead: 20,
  rampRadius: 28,
  rampRunIn: 20,
  beamHalf: 0.6,
  /** Beams stand this share of the gate's radius either side of its centre. */
  beamOffset: 0.4,
  /** The smallest a ring with beams across it gets, as a share of the base ring. */
  gateScale: 0.5,
  /** A hammer's head: a drum this thick, reaching `hammerHalfLen` either way along its swing. */
  hammerRadius: 3.4,
  hammerHalfLen: 5,
  /** A hammer's pivot stands this far over the line, and the head's underside dips this far under it. */
  hammerPivot: 28.5,
  hammerDip: 0.5,
  handleHalf: 0.45,
  /** A pipe's radius, and the most a bent pipe turns from one of its lengths to the next, degrees. */
  pipeRadius: 15,
  pipeStep: 10,
  /**
   * Under a roof with a panel: the height of the slot left between the two, and of the panel under it.
   * The panel reaches well under the straight way from the ring before the roof to the one after it,
   * which sinks as it goes: a shorter one is flown under.
   */
  roofSlot: 8,
  roofPanel: 44,
  /** Beside a wall or a turning wall with a panel: how far along the piece the panel stands, as a share of its length. The car is on the wall before it. */
  wallBlockAt: 0.62,
  /**
   * A turning wall's panel closes the straight way from this far before the wall to this far after it
   * (a ring stands about there on either side), and reaches this much past that way.
   */
  blockLead: 70,
  blockPast: 14,
} as const;

/**
 * Room between things, in one place for every level (the owner has asked for more of it more than
 * once). A piece stands close after what comes before it; the long gap is the one that follows it.
 */
export const SPACE = {
  /** Ring to ring in a chain. */
  ring: 84,
  /** From the last ring, or a pad, to the piece that follows. */
  before: 26,
  /** From the end of a piece to the next ring. */
  after: 110,
  /** The run down to a pad, the height lost on it, the pad's length, and how far the pad reaches back under the approach. */
  padIn: 60,
  padDrop: 5,
  padLen: 84,
  padLead: 10,
  /** Speed the car is taken to have on a pad or a ramp's run-in (u/s): throttle alone, no boost. */
  driveSpeed: 56,
} as const;

export type Side = 'left' | 'right';
export type PanelWay = Side | 'down' | 'up';

export class LevelBuilder {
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
  /** After a ramp: the car's speed along the line and upward, as it flies with no input (u/s), and the slope it left the ramp at (rad). */
  private air: { vx: number; vy: number; slope: number } | null = null;
  /** Height added per unit of every free move of the cursor: tilts the whole level so it ends as high as it starts. */
  private readonly bias: number;
  /** How far the cursor has moved under `bias`. */
  biased = 0;
  /** While set, every free move turns this many degrees and climbs this much per unit: a run's sweep across the map. */
  steer = 0;
  climb = 0;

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
    // A move along a flight arc, or along a piece, keeps its own height and heading.
    if (free) { turnDeg += this.steer * dist; dy += (this.bias + this.climb) * dist; this.biased += dist; }
    this.h += turnDeg;
    this.p = this.at(dist, 0, dy);
    this.line.push(this.p);
    return this;
  }

  /**
   * Brings the cursor down onto the start pad's deck, at its front edge: for a level whose first
   * piece is driven onto straight off the pad, not flown to.
   */
  deck(): this {
    this.p = [this.p[0], this.startY + REST, this.p[2]];
    this.line[this.line.length - 1] = this.p;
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

  /** Moves the cursor `dist` along the arc the car flies after the last ramp, with no input. */
  fly(dist: number): this {
    if (!this.air) throw new Error('fly() needs a ramp before it');
    const t = dist / this.air.vx;
    const dy = this.air.vy * t - 0.5 * FLIGHT.gravity * t * t;
    this.air.vy -= FLIGHT.gravity * t;
    return this.go(dist, dy, 0, false);
  }

  /**
   * Moves the cursor `rise` higher along the line the car takes after the last ramp when it is driven
   * straight up it and keeps boosting, the stick left alone: its nose stays as the ramp left it, so
   * the push is along the ramp's last slope and gravity leans the line forward as it climbs.
   */
  boostUp(rise: number): this {
    if (!this.air) throw new Error('boostUp() needs a ramp before it');
    const air = this.air, push = FLIGHT.boostAccelAir + FLIGHT.throttleAirAccel, dt = 1 / 120;
    let fwd = 0, up = 0;
    while (up < rise) {
      air.vx += push * Math.cos(air.slope) * dt;
      air.vy += (push * Math.sin(air.slope) - FLIGHT.gravity) * dt;
      const over = Math.hypot(air.vx, air.vy) / FLIGHT.maxSpeed;
      if (over > 1) { air.vx /= over; air.vy /= over; }
      if (air.vy <= 0) throw new Error('boostUp() cannot climb from a ramp this shallow');
      fwd += air.vx * dt;
      up += air.vy * dt;
    }
    return this.go(fwd, up, 0, false);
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
    return this.bar(this.rings.length - 1, beams);
  }

  /**
   * Puts two beams across a ring already placed, upright (`v`) or level (`h`), in the ring's own
   * plane. A barred ring is never smaller than a gate, so the way between its beams stays as wide.
   */
  bar(index: number, beams: 'v' | 'h'): this {
    const ring = this.rings[index];
    ring.radius = Math.max(ring.radius, RING_GEOM.baseRadius * PIECE.gateScale);
    // The ring's own frame: level across it, and up along it (a ring tipped to face a climb leans its beams with it).
    const level = cross3(ring.normal, UP);
    if (Math.hypot(level[0], level[1], level[2]) < 0.2) throw new Error('a ring lying flat has no upright to bar it with');
    const side = norm3(level);
    const up = cross3(side, ring.normal);
    const off = ring.radius * PIECE.beamOffset;
    const long = beams === 'v' ? up : side;
    const across = beams === 'v' ? side : up;
    for (const k of [-1, 1]) {
      this.hazards.push({
        role: 'beam',
        shape: 'box',
        center: addScaled3(ring.center, across, k * off),
        // A frame that turns the usual way (u x v = n): a mirrored one cannot be drawn as a turn of the bar.
        u: long,
        v: cross3(ring.normal, long),
        n: ring.normal,
        half: [Math.sqrt(ring.radius * ring.radius - off * off), PIECE.beamHalf, PIECE.beamHalf],
      });
    }
    return this;
  }

  /** A flat platform under the line, `len` long from the cursor; the cursor moves to its far end. */
  floor(len: number, halfWidth: number = PIECE.slabHalfWidth): this {
    // The pad starts before the point where the line comes down to it, so a car arriving a little low still lands on it.
    const c = this.at(len / 2 - SPACE.padLead / 2);
    this.floors.push({ kind: 'break', center: [c[0], this.p[1] - REST, c[2]], surfaceY: this.p[1] - REST, halfWidth, halfLength: len / 2 + SPACE.padLead / 2, yawDeg: this.h, ringsBefore: this.rings.length });
    return this.go(len, 0, 0, false);
  }

  /** A wall beside the line, to ride with the wheels on it. The cursor stays. */
  wall(side: Side, len: number, o: { start?: number; offset?: number; height?: number; lean?: number; block?: boolean } = {}): this {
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
    // A panel stands out from the wall's face, across the air beside it: the way on is the slot between
    // the two, wheels on the wall, and not the flight past it. Every wall has one; `block: false` leaves it off.
    if (o.block !== false) this.hang(this.at(start + len * PIECE.wallBlockAt, s * offset), cross3(n, this.f), n, (o.height ?? PIECE.wallHeight) / 2);
    this.line.push(this.at(start + len * 0.45, s * (offset - REST * Math.cos(lean)), REST * Math.sin(lean)), this.at(start + len * 0.85, s * (offset - REST * Math.cos(lean)), REST * Math.sin(lean)));
    return this;
  }

  /** A slab over the line, to touch with the wheels up. The cursor stays. */
  ceiling(len: number, o: { start?: number; height?: number; halfWidth?: number; roll?: number; block?: boolean } = {}): this {
    const start = o.start ?? 0;
    const height = o.height ?? 12;
    const halfWidth = o.halfWidth ?? PIECE.slabHalfWidth;
    // `roll` tips the slab about the line, degrees: its face turns toward the right for a positive roll.
    const roll = (o.roll ?? 0) * RAD;
    const n: Vec3 = norm3(addScaled3([0, -Math.cos(roll), 0], this.right, -Math.sin(roll)));
    const across = cross3(n, this.f);
    this.surfaces.push({
      kind: 'quad', role: 'ceiling', drivable: true,
      center: this.at(start + len / 2, 0, height),
      u: this.f, v: across, n,
      halfU: len / 2, halfV: halfWidth,
    });
    // `block` hangs a panel under the middle of the slab: the way on is the slot between the two, wheels on the slab.
    if (o.block) this.hang(this.at(start + len / 2, 0, height), across, n, halfWidth);
    this.line.push(this.at(start + len * 0.3, 0, height - REST), this.at(start + len * 0.7, 0, height - REST));
    return this;
  }

  /**
   * A panel hung under a roof, square across the line: it shuts the way under the roof and leaves a
   * slot between its top edge and the roof, so the roof is the way through and not a thing to pass
   * under. `roof` is a point of the roof's face, `across` the level direction in that face and
   * `down` the way out of it (its normal). A wall's panel is the same thing turned on its side: it
   * stands out from the wall's face. `along` is the way the car travels there, where that is not the
   * cursor's heading. The cursor stays; the line is the caller's to write.
   */
  private hang(roof: Vec3, across: Vec3, down: Vec3, halfWidth: number, along: Vec3 = this.f, reach: number = PIECE.roofPanel): void {
    const back: Vec3 = [-along[0], 0, -along[2]];
    // Square to the line whatever the roof's tilt: the panel's own up, in its plane and across `across`.
    const v = cross3(back, across);
    const drop = PIECE.roofSlot + reach / 2;
    // `v` points up or down with the hand of `across`: take the panel down from the roof either way.
    const sign = dot3(v, down) > 0 ? 1 : -1;
    this.surfaces.push({
      kind: 'quad', role: 'panel', drivable: false,
      center: addScaled3(roof, v, sign * drop),
      u: across, v, n: back, halfU: halfWidth, halfV: reach / 2,
      arrow: [-sign * v[0], -sign * v[1], -sign * v[2]],
    });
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
  curve(turnDeg: number, o: { radius?: number; height?: number; block?: boolean } = {}): this {
    const radius = o.radius ?? PIECE.curveRadius;
    const toRight = turnDeg > 0;
    const f = this.f;
    const e0: Vec3 = toRight ? [-this.right[0], 0, -this.right[2]] : this.right;
    const inner = radius - PIECE.curveMargin;
    const sweep = Math.abs(turnDeg) * RAD;
    // The line meets the wall at an angle, not alongside it: the wall's first stretch stands open to
    // the side and closes in on the line, so the car runs onto it instead of flying past parallel.
    const attack = Math.min(PIECE.curveAttack * RAD, sweep / 2);
    const c = addScaled3(addScaled3(this.p, e0, -Math.cos(attack) * inner), f, -Math.sin(attack) * inner);
    const lead = PIECE.curveLead * RAD;
    this.surfaces.push({
      kind: 'arc', role: 'curve', drivable: true,
      origin: c, axis: toRight ? DOWN : UP,
      e0: addScaled3([e0[0] * Math.cos(lead), 0, e0[2] * Math.cos(lead)], f, -Math.sin(lead)),
      radius, sweep: sweep + lead,
      halfLen: (o.height ?? PIECE.wallHeight) / 2,
    });
    const onArc = (a: number, r: number): Vec3 => addScaled3(addScaled3(c, e0, Math.cos(a) * r), f, Math.sin(a) * r);
    this.line.push(onArc(attack + (sweep - attack) * 0.3, radius - REST));
    if (o.block !== false) {
      // A panel standing in from the wall's face, across the inside of the turn: the way round is the slot
      // between the two, wheels on the wall, and not the cut across the corner. The line is pinned to the wall there.
      // Every turning wall has one; `block: false` leaves it off.
      const a = attack + (sweep - attack) * PIECE.wallBlockAt;
      const out: Vec3 = addScaled3([e0[0] * Math.cos(a), 0, e0[2] * Math.cos(a)], f, Math.sin(a));
      const along: Vec3 = addScaled3([-e0[0] * Math.sin(a), 0, -e0[2] * Math.sin(a)], f, Math.cos(a));
      // The cut it has to close runs straight from a ring before the wall to one after it, and the tighter
      // and longer the turn the further in from the wall that is (across a half turn it passes the far side
      // of the wall's centre): the panel reaches in past it.
      const exit = onArc(sweep, inner);
      const from = addScaled3(this.p, f, -PIECE.blockLead);
      const to = addScaled3(exit, addScaled3([-e0[0] * Math.sin(sweep), 0, -e0[2] * Math.sin(sweep)], f, Math.cos(sweep)), PIECE.blockLead);
      const side = (q: Vec3): number => (q[0] - c[0]) * along[0] + (q[2] - c[2]) * along[2];
      const t = side(from) / (side(from) - side(to) || 1);
      const cut = (from[0] + (to[0] - from[0]) * t - c[0]) * out[0] + (from[2] + (to[2] - from[2]) * t - c[2]) * out[2];
      const reach = Math.max(PIECE.roofPanel, radius - PIECE.roofSlot - cut + PIECE.blockPast);
      this.hang(onArc(a, radius), UP, [-out[0], 0, -out[2]], (o.height ?? PIECE.wallHeight) / 2, along, reach);
      this.line.push(onArc(a, radius - REST));
    }
    this.line.push(onArc(attack + (sweep - attack) * 0.8, radius - REST));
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
    this.air = { vx: Math.max(4, lip * Math.cos(sweep)), vy: lip * Math.sin(sweep), slope: sweep };
    return this;
  }

  /**
   * A flat slab on a slope, `len` long over the ground and `rise` higher (or lower) at its far end:
   * a straight ramp to launch from, or one to land on and roll down. The cursor moves to its far end.
   */
  slope(len: number, rise: number, halfWidth = 14): this {
    const run = Math.hypot(len, rise);
    const f = this.f;
    const u = norm3(addScaled3([f[0] * len, 0, f[2] * len], UP, rise));
    const n = norm3(addScaled3([-f[0] * rise, 0, -f[2] * rise], UP, len));
    const lead = 10;
    this.surfaces.push({
      kind: 'quad', role: 'floor', drivable: true,
      center: addScaled3(addScaled3(this.p, u, run / 2 - lead / 2), n, -REST),
      u, v: cross3(n, u), n, halfU: run / 2 + lead / 2, halfV: halfWidth,
    });
    this.p = addScaled3(this.p, u, run);
    this.line.push(this.p);
    this.air = rise > 0 ? { vx: (SPACE.driveSpeed * len) / run, vy: (SPACE.driveSpeed * rise) / run, slope: Math.atan2(rise, len) } : null;
    return this;
  }

  /**
   * An arched ceiling over the line, `len` long: a strip of a big cylinder, its inside facing down.
   * A car on it at speed is held there by the curve itself, as in a loop. The cursor stays.
   */
  arch(len: number, o: { start?: number; clear?: number; radius?: number; halfWidth?: number; block?: boolean } = {}): this {
    const start = o.start ?? 0;
    const radius = o.radius ?? 120;
    const halfWidth = o.halfWidth ?? PIECE.slabHalfWidth;
    const sweep = len / radius;
    // The ends hang lower than the middle: `clear` is how far over the line they stand.
    const top = (o.clear ?? 9) + radius * (1 - Math.cos(sweep / 2));
    const c = this.at(start + len / 2, 0, top - radius);
    const f = this.f;
    const axis: Vec3 = [-this.right[0], 0, -this.right[2]];
    const e0 = norm3(addScaled3([0, Math.cos(sweep / 2), 0], f, -Math.sin(sweep / 2)));
    this.surfaces.push({ kind: 'arc', role: 'curve', drivable: true, origin: c, axis, e0, radius, sweep, halfLen: halfWidth });
    if (o.block) {
      // A panel under the top of the arch shuts the way beneath it: the line goes up to the arch and
      // through the slot under it, where a car is within a jump's reach of the roof all the way.
      this.hang(this.at(start + len / 2, 0, top), this.right, DOWN, halfWidth);
      const through = top - PIECE.roofSlot / 2;
      this.line.push(this.at(start + len / 2 - 14, 0, through), this.at(start + len / 2 + 14, 0, through));
    }
    // Without a panel the written line runs straight on under the arch: riding it is the player's choice.
    return this;
  }

  /**
   * A cove beside the line, `len` long: a quarter of a tube that starts as a wall on `side` and
   * curves over the line into a ceiling. It is drawn see-through, the one slab that is: the car
   * under it would be out of sight otherwise. The cursor stays.
   */
  cove(side: Side, len: number, o: { start?: number; radius?: number } = {}): this {
    const s = side === 'right' ? 1 : -1;
    const start = o.start ?? 0;
    const radius = o.radius ?? 15;
    const f = this.f;
    const axis: Vec3 = [-f[0] * s, 0, -f[2] * s];
    const e0: Vec3 = [this.right[0] * s, 0, this.right[2] * s];
    this.surfaces.push({ kind: 'arc', role: 'curve', drivable: true, origin: this.at(start + len / 2), axis, e0, radius, sweep: Math.PI / 2, halfLen: len / 2, glass: true });
    const on = (t: number, a: number): Vec3 => addScaled3(addScaled3(this.at(start + len * t), e0, Math.cos(a) * (radius - REST)), UP, Math.sin(a) * (radius - REST));
    // The line rides the wall part only. Higher up nothing holds the car (the curve runs across its
    // travel, not along it), so going over the top is a move for the player to time, not the way through.
    this.line.push(on(0.25, 0.15), on(0.75, 0.15));
    return this;
  }

  /**
   * A cove turned over: a floor that curls up into a wall on `side`, the lower part of a pipe lying
   * along the line. A car that lets go of a cove falls into one set on the other side, lands on its
   * floor and is carried up its wall. The cursor is where the car rides it, `seat` radians up from
   * its lowest line toward the wall; the piece begins `back` before the cursor and is `len` long.
   * Its floor runs `lip` radians past its lowest line on the open side, so a car that comes back
   * down the wall does not roll off it. The cursor stays.
   */
  bowl(side: Side, len: number, o: { back?: number; radius?: number; seat?: number; lip?: number } = {}): this {
    const s = side === 'right' ? 1 : -1;
    const back = o.back ?? 0;
    const radius = o.radius ?? 20;
    const seat = o.seat ?? 0.4;
    const lip = o.lip ?? 0.5;
    const f = this.f;
    const out: Vec3 = [this.right[0] * s, 0, this.right[2] * s];
    const axis: Vec3 = [-f[0] * s, 0, -f[2] * s];
    // The pipe's centre line stands over the car, back from the wall.
    const origin = addScaled3(addScaled3(this.at(len / 2 - back), out, -Math.sin(seat) * (radius - REST)), UP, Math.cos(seat) * (radius - REST));
    const e0: Vec3 = [-out[0] * Math.sin(lip), -Math.cos(lip), -out[2] * Math.sin(lip)];
    this.surfaces.push({ kind: 'arc', role: 'curve', drivable: true, origin, axis, e0, radius, sweep: Math.PI / 2 + lip, halfLen: len / 2 });
    return this;
  }

  /** A tube round the line, `len` long from the cursor. The cursor stays. */
  tube(len: number, radius: number): this {
    this.surfaces.push({ kind: 'arc', role: 'tube', drivable: true, origin: this.at(len / 2), axis: this.f, e0: UP, radius, sweep: Math.PI * 2, halfLen: len / 2 });
    return this;
  }

  /**
   * A pipe the line runs through: `len` long from the cursor, which moves to its far end. `pitch`
   * tips it up (or, negative, down), degrees: the car comes into it along that slope. `fans` are
   * rotors turning in it and `rings` rings standing in it, each given as a distance along the pipe;
   * a ring stands at least 24 from a fan.
   */
  pipe(len: number, o: { radius?: number; pitch?: number; fans?: readonly number[]; rings?: readonly number[]; cross?: boolean; rate?: number } = {}): this {
    const radius = o.radius ?? PIECE.pipeRadius;
    const pitch = (o.pitch ?? 0) * RAD;
    const cos = Math.cos(pitch), sin = Math.sin(pitch);
    const dir: Vec3 = norm3(addScaled3([this.f[0] * cos, 0, this.f[2] * cos], UP, sin));
    // Across the pipe, upward: square to its axis whatever the pitch.
    const up = cross3(this.right, dir);
    const from = this.p;
    this.surfaces.push({ kind: 'arc', role: 'tube', drivable: true, origin: addScaled3(from, dir, len / 2), axis: dir, e0: up, radius, sweep: Math.PI * 2, halfLen: len / 2 });
    (o.fans ?? []).forEach((d, i) => this.fan(addScaled3(from, dir, d), dir, up, radius - 1, (o.rate ?? 0.9) * (i % 2 ? -1.2 : 1), i * 1.05, o.cross ? 2 : 1));
    const inside = (radius - 4) / RING_GEOM.baseRadius;
    let done = 0;
    for (const d of [...(o.rings ?? [])].sort((a, b) => a - b)) {
      this.go((d - done) * cos, (d - done) * sin, 0, false).ring(inside, sin / Math.max(0.05, cos));
      done = d;
    }
    return this.go((len - done) * cos, (len - done) * sin, 0, false);
  }

  /**
   * A pipe that bends through `turnDeg` (positive to the right) on a circle of `bend` radius, made
   * of short straight lengths each turned a little from the last, so its wall has no step a car
   * could catch on. `rise` is how much higher (or lower) its far end is: a pipe that winds up or
   * down. `fans` are rotors, each given as a share of the way round (0 to 1). The cursor moves to
   * the far end, turned.
   */
  bend(turnDeg: number, o: { radius?: number; bend?: number; rise?: number; fans?: readonly number[]; cross?: boolean; rate?: number } = {}): this {
    const radius = o.radius ?? PIECE.pipeRadius + 1;
    const bend = o.bend ?? 90;
    const n = Math.max(1, Math.ceil(Math.abs(turnDeg) / PIECE.pipeStep));
    const step = turnDeg / n;
    const chord = 2 * bend * Math.sin((Math.abs(step) * RAD) / 2);
    const pitch = Math.atan2((o.rise ?? 0) / n, chord) / RAD;
    const fans = (o.fans ?? []).map((t) => Math.min(n - 1, Math.max(0, Math.round(t * (n - 1)))));
    for (let i = 0; i < n; i++) {
      this.h += step / 2;
      const at = fans.indexOf(i);
      this.pipe(chord / Math.cos(pitch * RAD), { radius, pitch, cross: o.cross, rate: (o.rate ?? 0.9) * (at % 2 ? -1.2 : 1), fans: at >= 0 ? [chord / 2] : [] });
      this.h += step / 2;
    }
    return this;
  }

  /** A rotor at `c` turning about `axis`: one bar across (`bars` 1) or a cross of two. `up` is square to the axis. */
  private fan(c: Vec3, axis: Vec3, up: Vec3, radius: number, rate: number, phase: number, bars: 1 | 2): void {
    const motion = { kind: 'spin' as const, pivot: c, axis, amount: rate, phase };
    // `up` x `side` = `axis`.
    const side = cross3(axis, up);
    // Frames that turn the usual way (u x v = n), so each bar is drawn where the car hits it.
    this.hazards.push({ role: 'rotor', shape: 'box', center: c, u: up, v: side, n: axis, half: [radius, 0.7, 0.6], motion });
    if (bars === 2) this.hazards.push({ role: 'rotor', shape: 'box', center: c, u: side, v: [-up[0], -up[1], -up[2]], n: axis, half: [radius, 0.7, 0.6], motion });
  }

  /** A hammer on its handle, swinging across the line `fwd` ahead of the cursor from a pivot overhead. */
  hammer(fwd: number, o: { phase?: number; periodSec?: number } = {}): this {
    const r = PIECE.hammerRadius;
    const pivot = this.at(fwd, 0, PIECE.hammerPivot);
    // From the pivot to the middle of the head, whose underside crosses the line at the bottom of the swing.
    const arm = PIECE.hammerPivot + PIECE.hammerDip - r;
    const motion = { kind: 'swing' as const, pivot, axis: this.f, amount: 45 * RAD, periodSec: o.periodSec ?? 2.8, phase: o.phase ?? 0 };
    this.hazards.push(
      // The head is a drum on its side: its axis (`n`) lies along the swing, so it strikes with a flat face.
      { role: 'hammer', shape: 'drum', center: addScaled3(pivot, UP, -arm), u: this.f, v: UP, n: this.right, half: [r, r, PIECE.hammerHalfLen], motion },
      { role: 'arm', shape: 'box', center: addScaled3(pivot, UP, -(arm - r) / 2), u: UP, v: this.right, n: this.f, half: [(arm - r) / 2, PIECE.handleHalf, PIECE.handleHalf], motion },
    );
    return this;
  }

  /** A rotor turning about the line, `fwd` ahead of the cursor: one bar across (`bars` 1) or a cross of two. */
  rotor(fwd: number, radius: number, rate: number, phase: number, bars: 1 | 2 = 2): this {
    const c = this.at(fwd);
    const motion = { kind: 'spin' as const, pivot: c, axis: this.f, amount: rate, phase };
    this.hazards.push({ role: 'rotor', shape: 'box', center: c, u: UP, v: this.right, n: this.f, half: [radius, 0.7, 0.6], motion });
    if (bars === 2) this.hazards.push({ role: 'rotor', shape: 'box', center: c, u: this.right, v: DOWN, n: this.f, half: [radius, 0.7, 0.6], motion });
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
 * Runs: the stretches a level is made of. Each has eight rings and is written once, so a piece
 * behaves the same wherever it is used; a level picks five of them. A run that begins with a ramp
 * starts from the pad the run before it ends on, so it is never a level's first.
 */
export type Run = ((b: LevelBuilder, s: number) => void) & {
  /** Share of the level's sweep this run takes: less where there is something to thread. */
  sweep?: number;
  /** Degrees this run turns on its own that the level leaves alone: a circle, a hairpin. The level's sweep is laid over the rest. */
  loop?: number;
};
export const gentle = (run: Run, sweep: number): Run => Object.assign(run, { sweep });
/** Marks a run that turns `loop` degrees of its own (positive to the right), kept as written wherever it is used. */
export const looping = (run: Run, loop: number, sweep = 0.3): Run => Object.assign(run, { loop, sweep });
export const G = SPACE.ring;
/** A ring larger than the level's, to catch the car after a piece or a launch. */
export const big = (s: number, k = 1.5): number => Math.min(0.86, s * k);

/** `dy.length` rings in a chain, each `G` on from the last: the height steps and the turns given. */
export function chainOf(b: LevelBuilder, s: number, dy: readonly number[], turns: readonly number[] = []): void {
  // A ring on a climb or a dive tips to face it.
  dy.forEach((d, i) => b.go(G, d, turns[i] ?? 0).ring(s, (d / G) * 0.7));
}

/** How much higher and deeper a chain goes as the course goes on: 1 on level 1, 1.6 on level 20. */
export const lift = (s: number): number => 1 + ((0.58 - s) / 0.22) * 0.6;
export const times = (v: readonly number[], k: number): number[] => v.map((x) => x * k);

/**
 * Turns the line a little away from `side`, so a car that flies straight on runs onto the wall
 * standing there at an angle instead of passing alongside it.
 */
export function meet(b: LevelBuilder, side: Side, deg = 12): void {
  b.h += side === 'right' ? -deg : deg;
}

/** The slope under a steep dive: how far along and how far down from the dive's last ring it begins, its length over the ground, how much lower its far end is, its half width, and how far under its end the ring after it lies. */
export const DROP = { along: 30, down: 46, len: 70, fall: 20, halfWidth: 18, off: 12 } as const;

/**
 * The fall from a cove into the bowl across the line: the cove's length, the speed the fall is drawn
 * for (u/s), how far the car flies before it lands at that speed, the angle the bowl's line makes with
 * the cove's (the car crosses it and runs onto the bowl's wall), and the bowl: its length, how much of
 * it lies before the landing (a slower car lands sooner), its radius and where across it the car lands.
 */
export const COVE_DROP = { cove: 130, speed: 60, flight: 75, turn: 12, bowl: 150, back: 45, radius: 24, seat: 0.45 } as const;

export const RUN = {
  /** A chain that weaves a little. */
  weave: (hand: 1 | -1 = 1): Run => (b, s) => chainOf(b, s, [2, 1, 1, 0, 0, -1, -1, -1], [0, 10, -10, -10, 10, 0, 10, -10].map((t) => t * hand)),

  /**
   * A chain that turns one way and then the other. Each reversal has to fit the boost's sideways push at
   * flying speed (about 35 u/s²): 15° a ring at this spacing asks for about 25 at 70 u/s.
   */
  zigzag: (hand: 1 | -1 = 1): Run => (b, s) => chainOf(b, s, [2, 2, 1, 1, 0, 0, -1, -1], [8, -15, 15, -15, 15, -15, 15, -8].map((t) => t * hand)),

  /** A chain that climbs all the way. */
  climb: (): Run => (b, s) => chainOf(b, s, times([6, 9, 11, 11, 9, 6, 2, 0], lift(s))),

  /** Up high turning one way, over the top and down in a dive turning the other. */
  peak: (hand: 1 | -1 = 1): Run => (b, s) => chainOf(b, s, times([12, 16, 14, 6, -8, -16, -16, -8], lift(s)), times([14, 14, 14, 0, -14, -14, -14, 0], hand)),

  /** An S that climbs through its first bend and dives through its second. */
  bank: (hand: 1 | -1 = 1): Run => (b, s) => chainOf(b, s, times([8, 11, 11, 5, -5, -11, -11, -8], lift(s)), times([16, 16, 16, 16, -16, -16, -16, -16], hand)),

  /** A short climb and then a long steep dive that pulls out at the end. */
  plunge: (): Run => (b, s) => chainOf(b, s, times([10, 12, 8, -16, -22, -22, -8, 6], lift(s)), [0, -12, 12, 0, 12, -12, 0, 0]),

  /** A chain that dives all the way. */
  dive: (): Run => (b, s) => chainOf(b, s, times([-2, -8, -11, -11, -9, -6, -2, 0], lift(s))),

  /** A chain that rises and falls twice. */
  wave: (): Run => (b, s) => chainOf(b, s, times([10, 10, -10, -10, 10, 10, -10, -10], lift(s)), [12, 0, -12, 0, -12, 0, 12, 0]),

  /** A chain whose rings start large and get smaller one by one. */
  shrink: (): Run => (b, s) => {
    for (let i = 0; i < 8; i++) b.go(G, i < 4 ? 2 : -2, i % 2 ? 8 : -8).ring(Math.min(0.86, s * (1.4 - i * 0.07)));
  },

  /** Off a curved ramp: a large ring far out where the car flies with no input, then a chain. */
  ramp: (angle = 30, turn = 0): Run => (b, s) => {
    b.ramp(angle);
    b.fly(56).ringArc(big(s));
    chainOf(b, s, [-6, -6, -4, -2, -1, 0, 0], [0, turn, turn, -turn, -turn, 0, 0]);
  },

  /** The same launch with a long glide to a very large ring. */
  catch: (angle = 32): Run => (b, s) => {
    b.ramp(angle);
    b.fly(84).ringArc(big(s, 1.7));
    chainOf(b, s, [-8, -6, -4, -2, -1, 0, 0]);
  },

  /** A wall to ride, upright or leaning back. */
  wall: (side: Side, lean = 0): Run => (b, s) => {
    const hand = side === 'right' ? -1 : 1;
    b.go(G * 0.6, 3).ring(s);
    b.go(SPACE.before, 1);
    b.wall(side, 90, { lean }).go(90, 0, 0, false);
    // A larger ring to come back to the line through.
    b.go(SPACE.after).ring(big(s, 1.3));
    chainOf(b, s, [2, 2, 0, -1, -1, -1], [8 * hand, 8 * hand, -8 * hand, -8 * hand, 0, 0]);
  },

  /** A wall on one side and then one on the other. */
  wallPair: (first: Side, lean = 0): Run => (b, s) => {
    const other: Side = first === 'right' ? 'left' : 'right';
    b.go(G * 0.6, 3).ring(s);
    b.go(SPACE.before, 1);
    b.wall(first, 80, { lean }).go(80, 0, 0, false);
    b.go(SPACE.after).ring(big(s, 1.3));
    b.go(SPACE.before, 1);
    b.wall(other, 80, { lean }).go(80, 0, 0, false);
    b.go(SPACE.after).ring(big(s, 1.3));
    chainOf(b, s, [1, 0, 0, -1, -1]);
  },

  /** Off a ramp and onto a leaning wall that stands across the flight. */
  rampWall: (side: Side, lean = 20): Run => (b, s) => {
    b.ramp(30);
    b.fly(56).ringArc(big(s));
    b.fly(20);
    meet(b, side);
    b.wall(side, 120, { lean, height: 40 }).go(120, 0, 0, false);
    b.go(SPACE.after).ring(big(s, 1.3));
    chainOf(b, s, [1, 1, 0, 0, -1, -1]);
  },

  /** A straight ramp met in the air: land on it, drive up it and fly off its end. */
  slopeUp: (): Run => (b, s) => {
    chainOf(b, s, [1, -2]);
    b.go(SPACE.before + 10, -4);
    b.slope(44, 16);
    b.fly(56).ringArc(big(s));
    chainOf(b, s, [-6, -4, -2, -1, 0]);
  },

  /** A climb, a dive, and a slope to land on and roll down. */
  landing: (): Run => (b, s) => {
    b.go(G, 4).ring(s);
    b.go(G, 4).ring(s);
    b.go(G, -5).ring(s, -0.1);
    b.go(G * 0.8, -11).ring(s, -0.25);
    b.go(SPACE.before + 8, -9);
    b.slope(56, -16);
    b.go(SPACE.before + 20, -6).ring(s, -0.15);
    chainOf(b, s, [0, 2, 1]);
  },

  /** A wall that turns the car, with a ring where it lets go. */
  curve: (turn: number): Run => (b, s) => {
    chainOf(b, s, [1, 1]);
    b.go(SPACE.before + 14).curve(turn, { radius: 44, height: 34 });
    b.go(64).ring(big(s, 1.2));
    b.go(G).ring(s);
    chainOf(b, s, [1, 0, -1, -1]);
  },

  /** Two turning walls, one each way. */
  sChain: (first: 1 | -1 = 1): Run => (b, s) => {
    b.go(G).ring(s);
    b.go(SPACE.before + 14).curve(-50 * first, { radius: 44, height: 34 });
    b.go(64).ring(big(s, 1.2));
    b.go(G).ring(s);
    b.go(SPACE.before + 14).curve(50 * first, { radius: 44, height: 34 });
    b.go(64).ring(big(s, 1.2));
    b.go(G).ring(s);
    chainOf(b, s, [1, 0, -1]);
  },

  /** A quarter pipe: up a curve to nearly vertical, over the top and down the far side. */
  quarter: (long = false): Run => (b, s) => {
    b.ramp(76, { radius: long ? 30 : 24, runIn: 40 });
    b.fly(10).ringArc(big(s, 1.4));
    b.go(G * 0.8, 12).ring(big(s, 1.4), 0.2);
    chainOf(b, s, [-2, -6, -6, -4, -2, 0]);
  },

  /** A ramp that throws the car up to an arched ceiling with a panel under it, so the way on is along the arch, and a slope to come down onto after it. */
  archRide: (angle = 40, len = 120): Run => (b, s) => {
    b.ramp(angle, { runIn: 30 });
    b.fly(44).ringArc(big(s));
    // High enough over the launch that a car coming off the ramp flies up to it instead of into its edge.
    b.arch(len, { clear: 16, radius: 150, block: true }).go(len, 0, 0, false);
    b.go(SPACE.before + 24, -17);
    b.slope(56, -16);
    b.go(SPACE.before + 20, -6).ring(s, -0.15);
    chainOf(b, s, [0, 2, 2, 0, -1, -1]);
  },

  /** A ramp, a wall that curves over into a ceiling and stands across the flight, and a slope to land on. */
  rampCove: (side: Side, len = 100): Run => (b, s) => {
    b.ramp(30);
    b.fly(56).ringArc(big(s));
    // The cove stands a little under the top of the flight and well across it, so the car comes down onto its wall.
    meet(b, side, 20);
    b.shift(0, -6);
    b.cove(side, len).go(len, 0, 0, false);
    b.go(SPACE.before + 24, -17);
    b.slope(56, -16);
    b.go(SPACE.before + 20, -6).ring(s, -0.15);
    chainOf(b, s, [0, 2, 1, 0, -1, -1]);
  },

  /** Four pieces in a row: a ramp, a leaning wall on each side that the flight runs onto, and a slope to land on. */
  wallRun: (first: Side, lean = 20, len = 110): Run => (b, s) => {
    const other: Side = first === 'right' ? 'left' : 'right';
    b.ramp(30);
    b.fly(56).ringArc(big(s));
    b.fly(20);
    meet(b, first);
    b.wall(first, len, { lean, height: 40 }).go(len, 0, 0, false);
    b.go(60).ring(big(s, 1.3));
    meet(b, other);
    b.go(SPACE.before);
    b.wall(other, len, { lean, height: 40 }).go(len, 0, 0, false);
    b.go(SPACE.before + 30, -19);
    b.slope(56, -16);
    b.go(SPACE.before + 20, -6).ring(s, -0.15);
    chainOf(b, s, [0, 2, 1, 0, -1]);
  },

  /** Straight ramps one after another, each landed on from the one before: a staircase. */
  steps: (rises: readonly [number, number, number] = [10, 10, 14]): Run => (b, s) => {
    b.go(G, 1).ring(s);
    b.go(SPACE.before + 10, -4);
    b.slope(40, rises[0]);
    for (let i = 1; i < 3; i++) {
      b.fly(50).ringArc(big(s, 1.3));
      b.fly(26);
      b.go(SPACE.before, -3);
      b.slope(40, rises[i]);
    }
    b.fly(56).ringArc(big(s));
    chainOf(b, s, [-6, -4, -2, 0]);
  },

  /** A flat ceiling tipped to one side, with a panel under it: the way on is a touch of the ceiling over the panel. */
  angled: (roll: number): Run => (b, s) => {
    chainOf(b, s, [1, 2]);
    b.go(SPACE.before, 2);
    b.ceiling(50, { height: 11, roll, block: true }).go(50, 0, 0, false);
    b.go(SPACE.after, -3).ring(big(s, 1.2));
    chainOf(b, s, [-2, -2, -1, 0, 0]);
  },

  /** A tube, with rings inside it or rotors turning in it. */
  tunnel: (rotors = false): Run => (b, s) => {
    chainOf(b, s, [1, 0]);
    // Straight into the mouth of the tube.
    b.go(SPACE.before + 10, 0, 0, false);
    b.tube(150, 15);
    if (rotors) {
      b.rotor(25, 14, 0.9, 0, 1).rotor(75, 14, -1.1, 1.0, 1).rotor(125, 14, 0.9, 2.1, 1);
      b.go(150, 0, 0, false);
      b.go(SPACE.after * 0.7).ring(s);
      chainOf(b, s, [1, 0, 0, -1, -1]);
    } else {
      const inside = Math.min(s, 0.42);
      b.go(50, 0, 0, false).ring(inside);
      b.go(50, 0, 0, false).ring(inside);
      b.go(50, 0, 0, false);
      b.go(SPACE.after * 0.7).ring(s);
      chainOf(b, s, [1, 0, -1]);
    }
  },

  /**
   * A pipe to fly through, level or (`pitch`, degrees) climbing or diving, with up to three fans
   * turning in it; the fewer the fans, the more rings stand in it instead.
   */
  pipe: (o: { pitch?: number; fans?: 0 | 1 | 2 | 3; cross?: boolean; rate?: number } = {}): Run => (b, s) => {
    const fans = o.fans ?? 0;
    const slope = Math.tan((o.pitch ?? 0) * RAD);
    // The two rings before the mouth already lean into the pipe's slope, and the stretch into it is on it.
    chainOf(b, s, [1 + slope * G * 0.3, slope * G * 0.7]);
    b.go(SPACE.before + 10, slope * (SPACE.before + 10), 0, false);
    const inside = ([[[], [50, 100]], [[75], [30, 120]], [[50, 100], [75]], [[25, 75, 125], []]] as const)[fans];
    b.pipe(150, { pitch: o.pitch, fans: inside[0], rings: inside[1], cross: o.cross, rate: o.rate });
    b.go(SPACE.after * 0.7, slope * SPACE.after * 0.35).ring(big(s, 1.2), slope * 0.35);
    chainOf(b, s, ([[1, 0, -1], [1, 0, -1], [1, 0, 0, -1], [1, 0, 0, -1, -1]] as const)[fans]);
  },

  /**
   * A pipe that bends through `turn` degrees (positive to the right), climbing or sinking `rise` on
   * the way round, with `fans` turning in it.
   */
  pipeBend: (turn: number, o: { rise?: number; fans?: 0 | 1 | 2; bend?: number; cross?: boolean; rate?: number } = {}): Run => (b, s) => {
    chainOf(b, s, [1, 0]);
    b.go(SPACE.before + 10, 0, 0, false);
    b.bend(turn, { rise: o.rise, bend: o.bend, cross: o.cross, rate: o.rate, fans: ([[], [0.5], [0.25, 0.75]] as const)[o.fans ?? 0] });
    b.go(SPACE.after * 0.7, (o.rise ?? 0) * 0.2).ring(big(s, 1.2));
    chainOf(b, s, [1, 1, 0, -1, -1]);
  },

  /**
   * A circle in the path: two turning walls, each a half turn, with a climb between them, so the
   * line comes round over its own way in. `hand` 1 turns to the right.
   */
  circle: (hand: 1 | -1 = 1): Run => looping((b, s) => {
    b.go(G).ring(s);
    b.go(SPACE.before + 14, 0, 0, false).curve(180 * hand, { radius: 56, height: 34 });
    b.go(70, 18, 0, false).ring(big(s, 1.2), 0.15);
    b.go(G, 18, 0, false).ring(s, 0.15);
    b.go(SPACE.before + 14, 0, 0, false).curve(180 * hand, { radius: 56, height: 34 });
    b.go(70, 12, 0, false).ring(big(s, 1.2), 0.1);
    // Out over the first wall, well above it, before the level's own sweep takes the line again.
    b.go(G, 4, 0, false).ring(s);
    chainOf(b, s, [0, -1, -1]);
  }, 360 * hand),

  /**
   * Off a ramp onto a cove (a wall that curls over into a roof), and from its end a fall across the
   * line into a bowl, the cove turned over, on the other side: one curve drops the car into the
   * other, set the opposite way. The fall alone takes the car there at any driving speed; the wheels
   * have to be turned to the bowl on the way down, or the car comes down on its side and rolls out.
   * The ring between the two stands on that fall. `rises` and `turns` shape the chain off the bowl.
   */
  coveDrop: (first: Side, rises: readonly number[] = [1, 1, 0, -1, -1], turns?: readonly number[]): Run => (b, s) => {
    const other: Side = first === 'right' ? 'left' : 'right';
    const hand = first === 'right' ? 1 : -1;
    b.ramp(30);
    b.fly(56).ringArc(big(s));
    meet(b, first, 20);
    b.shift(0, -6);
    b.cove(first, COVE_DROP.cove).go(COVE_DROP.cove, 0, 0, false);
    // Onto the line the car is on as it leaves the cove (it rides the wall, not the middle), then along its fall.
    b.shift(hand * (15 - REST) * Math.cos(0.15), (15 - REST) * Math.sin(0.15));
    const fall = (d: number): number => 0.5 * FLIGHT.gravity * (d / COVE_DROP.speed) ** 2;
    const half = COVE_DROP.flight / 2;
    b.go(half, -fall(half), 0, false).ring(big(s, 1.4), -0.2);
    b.go(half, fall(half) - fall(COVE_DROP.flight), 0, false);
    meet(b, other, COVE_DROP.turn);
    b.bowl(other, COVE_DROP.bowl, { back: COVE_DROP.back, radius: COVE_DROP.radius, seat: COVE_DROP.seat }).go(COVE_DROP.bowl - COVE_DROP.back, 0, 0, false);
    meet(b, first, COVE_DROP.turn);
    b.go(SPACE.after, 4).ring(big(s, 1.3));
    chainOf(b, s, rises, turns);
  },

  /** Rings wound round the line, then a very large one to come out through. */
  corkscrew: (hand: 1 | -1 = 1): Run => (b, s) => {
    b.go(G, 2).ring(s);
    b.corkscrew(6, s, { hand, gap: 64, radius: 9 });
    b.go(G).ring(big(s));
  },

  /** A curved ramp, and a straight one met in the air after it. */
  double: (): Run => (b, s) => {
    b.ramp(28);
    b.fly(56).ringArc(big(s));
    b.fly(30);
    b.go(SPACE.before, -6);
    b.slope(44, 16);
    b.fly(56).ringArc(big(s));
    chainOf(b, s, [-6, -4, -2, -1, 0, 0]);
  },

  /**
   * A quarter pipe and a column of rings over it. The rings stand in a row on the line the car takes
   * when it is driven straight up the ramp and keeps boosting, each square to that line: the ramp
   * lets go ten degrees short of upright, so the row leans forward with it.
   */
  column: (): Run => (b, s) => {
    b.ramp(80, { radius: 28, runIn: 40 });
    for (const rise of [14, 40, 40]) b.boostUp(rise).ringArc(s);
    b.go(70, 20).ring(0.86, 0.4);
    chainOf(b, s, [-6, -6, -4, -2]);
  },

  /** A steep dive through three rings, onto a slope to land on. */
  drop: (): Run => (b, s) => {
    b.go(G, 6).ring(s);
    b.go(G, 6).ring(s);
    b.go(36, -6);
    // A steep dive, not a plumb one: each ring faces half down.
    for (let i = 0; i < 3; i++) b.go(30, -30).ring(big(s, 1.2), -1.0);
    // The slope stands where a car that falls out of the last ring comes down: under the dive's own line and close
    // after it, not out ahead. A slow dive (40 u/s) is 43 down after 30 along and lands on its near end; a fast one
    // (80 u/s) is 33 down there and meets the slope some 15 further on.
    b.go(DROP.along, -DROP.down);
    b.slope(DROP.len, -DROP.fall, DROP.halfWidth);
    // The next ring is larger and lies where the car goes as it runs off the slope's low end, still sinking.
    b.go(SPACE.before + 20, -DROP.off).ring(big(s, 1.3), -0.25);
    // Boost held straight up gains about 12 u/s² on gravity: the chain goes on down while the car stops sinking.
    chainOf(b, s, [-22, -2]);
  },

  /** Four small rings dead straight and far apart, then a very large one. */
  needle: (): Run => (b, s) => {
    for (let i = 0; i < 4; i++) b.go(110).ring(s * 0.9);
    b.go(110).ring(big(s, 1.7));
    chainOf(b, s, [1, 0, -1]);
  },

  /** Panels that leave one way past, each between two rings. */
  blockers: (): Run => gentle((b, s) => {
    for (const way of ['left', 'down', 'right', 'up'] as const) {
      b.go(G).ring(s);
      // Straight to the panel, so the way past it is where its arrow says.
      b.go(60, 0, 0, false).panel(way, 0, 6);
      b.go(60).ring(s);
    }
  }, 0.3),

  /** Hammers swinging over two pads. */
  hammers: (periodSec = 3.4): Run => (b, s) => {
    b.go(G, 1).ring(s);
    b.go(G, -5).hammer(24, { periodSec }).floor(52, 14);
    b.go(G, 6).ring(s);
    b.go(G).ring(s);
    b.go(G, -5).hammer(14, { periodSec }).hammer(40, { periodSec, phase: Math.PI }).floor(56, 14);
    b.go(G, 6).ring(s);
    chainOf(b, s, [1, 0, -1, -1]);
  },

  /** Rings with beams across them, upright then level. */
  gates: (): Run => gentle((b, s) => {
    for (let i = 0; i < 8; i++) b.go(G + 8, i < 4 ? 1 : -1).gate(s, i % 2 ? 'h' : 'v');
  }, 0.4),
} as const;

/**
 * A level: what it is called and the runs it is made of. `bars` lists the rings that have beams
 * across them (ring number from 0, then upright `v` or level `h`): always a ring in open air, well
 * clear of the pieces.
 */
export interface LevelSpec {
  en: string;
  es: string;
  runs: readonly Run[];
  /** The first run begins on the start pad's deck, with a piece to drive onto, and not in the air off the pad. */
  drivesOff?: boolean;
  bars?: readonly (readonly [ring: number, beams: 'v' | 'h'])[];
}
