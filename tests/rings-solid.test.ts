import { describe, expect, it } from 'vitest';
import { DT, stateQuat } from '../src/core/physics.ts';
import { qRotate, type Vec3 } from '../src/core/math.ts';
import { HITBOX } from '../src/core/touch.ts';
import { FLIGHT, PLATFORM_GEOM, RL_SCALE, RocketFlightModel, makeFlightState, type FlightInput, type FlightState } from '../src/core/rings/index.ts';
import type { RingPlatform } from '../src/core/rings/course.ts';
import { SURFACE, cross3, norm3, qFromUpForward, sampleSurface, type ArcSurface, type QuadSurface, type Surface } from '../src/core/rings/surfaces.ts';

/** The body of the car against every side of every kind of piece: it goes through none of them. */
const NEUTRAL: FlightInput = { pitch: 0, yaw: 0, roll: 0, steer: 0, stickY: 0, gas: 0, brake: 0, jump: false, boost: 0 };
const GAS: FlightInput = { ...NEUTRAL, gas: 1 };
const REST = FLIGHT.carRestHeight;
const DEG = 180 / Math.PI;
/** What the body may be in a piece at the end of a tick, u: a face it meets stops it whole. */
const SKIN = 0.02;
/** A rim or a corner can sink in between two of the points the hitbox is tested at. */
const RIM_SKIN = 0.1;

const quad = (center: Vec3, u: Vec3, v: Vec3, half: number, drivable = true): QuadSurface => ({ kind: 'quad', role: drivable ? 'wall' : 'panel', center, u, v, n: cross3(u, v), halfU: half, halfV: half, drivable });
const pad = (half: number, surfaceY = 0): RingPlatform => ({ kind: 'break', center: [0, surfaceY, 0], surfaceY, halfWidth: half, halfLength: half, yawDeg: 0 });
const car = (pos: Vec3, vel: Vec3, up: Vec3, nose: Vec3, on: Surface | null | false = false): FlightState => {
  const s = makeFlightState(pos, vel, qFromUpForward(norm3(up), norm3(nose)), on !== false);
  if (on) s.contact = on;
  return s;
};

/** How deep a point is in a piece, by its nearest side; 0 outside. */
function depthIn(piece: Surface | RingPlatform, p: Vec3): number {
  if ('surfaceY' in piece) {
    const down = piece.surfaceY - p[1];
    return Math.max(0, Math.min(down, PLATFORM_GEOM.thickness - down, piece.halfWidth - Math.abs(p[0] - piece.center[0]), piece.halfLength - Math.abs(p[2] - piece.center[2])));
  }
  const { d, edge } = sampleSurface(piece, p);
  if (edge > 0) return 0;
  return Math.max(0, Math.min(-d, SURFACE.thickness + d));
}

/** Points over the whole hitbox, inside and out. */
const BODY: Vec3[] = [];
for (let i = 0; i <= 6; i++) for (let j = 0; j <= 3; j++) for (let k = 0; k <= 8; k++) {
  BODY.push([i / 6, j / 3, k / 8].map((t, a) => HITBOX.min[a] + (HITBOX.max[a] - HITBOX.min[a]) * t) as Vec3);
}

/** Steps the car and returns the deepest its body was in `piece`, and whether it heard a bounce. */
function fly(s: FlightState, input: FlightInput, platforms: RingPlatform[], surfaces: Surface[], piece: Surface | RingPlatform, ticks = 120) {
  const model = new RocketFlightModel();
  let deep = 0, bounces = 0;
  for (let i = 0; i < ticks; i++) {
    model.step(s, input, platforms, DT, surfaces);
    if (s.lastAction === 'bounce') bounces++;
    const q = stateQuat(s.rot);
    for (const b of BODY) {
      const r = qRotate(q, b);
      deep = Math.max(deep, depthIn(piece, [s.pos[0] + r[0], s.pos[1] + r[1], s.pos[2] + r[2]]));
    }
  }
  return { deep, bounces };
}

const UP: Vec3 = [0, 1, 0];
/** Faces the car coming along +Z; and the same slab turned round. */
const wall = quad([0, 6, 20], [-1, 0, 0], UP, 20);
const wallBack = quad([0, 6, 20], [1, 0, 0], UP, 20);
/** A turning wall across the way, its driven side toward the car coming along +X. */
const curve: ArcSurface = { kind: 'arc', role: 'curve', drivable: true, origin: [-20, 5, 0], axis: UP, e0: norm3([1, 0, 1]), radius: 30, sweep: 90 / DEG, halfLen: 10 };
/** A launch ramp of 38 degrees up +Z from z = 10 at height `y`. */
const ramp = (y: number): ArcSurface => ({ kind: 'arc', role: 'ramp', drivable: true, origin: [0, y + 28, 10], axis: [-1, 0, 0], e0: [0, -1, 0], radius: 28, sweep: 38 / DEG, halfLen: 14 });

describe('Driving into something that stands in the way', () => {
  it.each<[string, Surface]>([['a wall', wall], ['the back of a wall', wallBack], ['a panel', { ...wall, role: 'panel', drivable: false }]])('on a pad, %s stops the car', (_, piece) => {
    const s = car([0, REST, 0], [0, 0, 40], UP, [0, 0, 1], null);
    const { deep, bounces } = fly(s, GAS, [pad(50)], [piece], piece);
    expect(deep).toBeLessThan(SKIN);
    // Stopped, still on its wheels, and heard once, not on every tick it pushes.
    expect(s.grounded).toBe(true);
    expect(Math.hypot(...s.vel)).toBeLessThan(1);
    expect(bounces).toBe(1);
  });

  it('on a pad, a curve stops it; a scrape turns it along and keeps the speed', () => {
    expect(fly(car([0, REST, 0], [40, 0, 0], UP, [1, 0, 0], null), GAS, [pad(50)], [curve], curve).deep).toBeLessThan(SKIN);
    // At 18 degrees, 1414 UU/s: RocketSim has 1274 along the wall and 10 off it 20 ticks after the hit.
    const s = car([0, REST, 15], [1341 * RL_SCALE, 0, 447 * RL_SCALE], UP, [3, 0, 1], null);
    expect(fly(s, GAS, [pad(400)], [{ ...wall, halfU: 400 }], wall, 60).deep).toBeLessThan(SKIN);
    expect(s.vel[0] / RL_SCALE).toBeGreaterThan(1200);
    expect(Math.abs(s.vel[2] / RL_SCALE)).toBeLessThan(40);
  });

  it('on a wall, a panel across it, the end of a curve and a pad beside it all stop the car', () => {
    // Its face looks along -X.
    const side = quad([0, 50, 0], [0, 0, 1], UP, 60);
    const across = quad([-3, 50, 30], [-1, 0, 0], UP, 8, false);
    const bend: ArcSurface = { ...curve, origin: [-20, 50, 30], radius: 22 };
    const deck: RingPlatform = { ...pad(20, 52), center: [-21, 52, 50] };
    for (const piece of [across, bend, deck]) {
      const s = car([-REST, 50, 0], [0, 0, 40], [-1, 0, 0], [0, 0, 1], side);
      const { deep } = fly(s, GAS, 'surfaceY' in piece ? [piece] : [], 'surfaceY' in piece ? [side] : [side, piece], piece);
      expect(deep).toBeLessThan(SKIN);
      expect(s.pos[2]).toBeLessThan(30);
    }
  });

  it.each([15, 45, 81])('a ramp standing on the pad takes the wheels at %i u/s, without a kick', (speed) => {
    const s = car([0, REST, 0], [0, 0, speed], UP, [0, 0, 1], null);
    const r = ramp(0);
    const model = new RocketFlightModel();
    let on = false;
    for (let i = 0; i < 120 && !(on && !s.grounded); i++) {
      const before = Math.hypot(...s.vel);
      model.step(s, GAS, [pad(80)], DT, [r]);
      expect(Math.hypot(...s.vel) - before).toBeLessThan(0.4);
      on ||= s.contact === r;
    }
    expect(on).toBe(true);
    // Off the lip along it.
    expect(Math.atan2(s.vel[1], s.vel[2]) * DEG).toBeGreaterThan(34);
  });
});

describe('Pads are solid from below and from the sides', () => {
  it.each<[string, Vec3, Vec3, Vec3, Vec3]>([
    ['roof up into the underside', [0, -12, 0], [0, 40, 0], UP, [0, 0, 1]],
    ['nose up into the underside', [0, -12, 0], [0, 40, 0], [0, 0, -1], UP],
    ['nose into an end', [0, -1.5, -35], [0, 5, 50], UP, [0, 0, 1]],
    ['sideways into a side', [-35, -1.5, 0], [50, 5, 0], UP, [0, 0, 1]],
  ])('%s', (_, pos, vel, up, nose) => {
    const deck = pad(20);
    const s = car(pos, vel, up, nose);
    const { deep, bounces } = fly(s, NEUTRAL, [deck], [], deck, 180);
    expect(deep).toBeLessThan(SKIN);
    expect(bounces).toBeGreaterThan(0);
    expect(s.pos[1]).toBeLessThan(0);
  });

  it('rolling slowly off the edge the tail stays out of the pad and the car is not thrown up', () => {
    const deck = pad(20);
    const s = car([0, REST, 18], [0, 0, 3], UP, [0, 0, 1], null);
    const model = new RocketFlightModel();
    let top = 0;
    for (let i = 0; i < 180; i++) { model.step(s, NEUTRAL, [deck], DT); top = Math.max(top, s.pos[1]); }
    expect(top).toBeCloseTo(REST, 6);
    expect(fly(car([0, REST, 18], [0, 0, 3], UP, [0, 0, 1], null), NEUTRAL, [deck], [], deck, 180).deep).toBeLessThan(SKIN);
  });
});

describe('The body stops at a face, whichever part of it comes first', () => {
  const high = { ...wall, center: [0, 100, 20] as Vec3, halfU: 60, halfV: 60 };
  const inside: ArcSurface = { ...curve, origin: [-20, 100, 0], halfLen: 40 };
  it.each<[string, Vec3, Vec3]>([
    ['nose', UP, [0, 0, 1]], ['tail', UP, [0, 0, -1]], ['roof', [0, 0, 1], [1, 0, 0]], ['side', UP, [1, 0, 0]],
  ])('%s first into a wall and into a curve', (_, up, nose) => {
    for (const speed of [15, 50, 81]) {
      expect(fly(car([0, 100, 5], [0, 0, speed], up, nose), NEUTRAL, [], [high], high).deep).toBeLessThan(SKIN);
      const turned = (v: Vec3): Vec3 => [v[2], v[1], -v[0]];
      expect(fly(car([-5, 100, -0.5], [speed, 0, 0.3], turned(up), turned(nose)), NEUTRAL, [], [inside], inside).deep).toBeLessThan(SKIN);
    }
  });

  it('a hit on the nose turns the car more than it throws it back, as in RocketSim', () => {
    // RocketSim comes off a wall it met nose first at 1414 UU/s with 95 UU/s, spinning.
    const s = car([0, 100, 10], [0, 0, 1414 * RL_SCALE], UP, [0, 0, 1]);
    fly(s, NEUTRAL, [], [high], high, 30);
    expect(Math.abs(s.vel[2] / RL_SCALE)).toBeLessThan(200);
    expect(Math.hypot(s.rot[4], s.rot[5], s.rot[6])).toBeGreaterThan(1);
  });
});

describe('Rims, backs and ends', () => {
  const ceiling = quad([0, 100, 30], [0, 0, 1], [-1, 0, 0], 20);
  const side = quad([0, 100, 30], [0, 0, 1], UP, 20);
  const high = ramp(100);
  const lip: Vec3 = [0, 128 - 28 * Math.cos(38 / DEG), 10 + 28 * Math.sin(38 / DEG)];
  const tube: ArcSurface = { kind: 'arc', role: 'tube', drivable: true, origin: [0, 100, 30], axis: [0, 0, 1], e0: UP, radius: 10, sweep: Math.PI * 2, halfLen: 20 };
  it.each<[string, Surface, Vec3, Vec3, Vec3]>([
    ['the rim of a ceiling', ceiling, [0, 100.5, 0], [0, 0, 50], [0, 0, 1]],
    ['the rim of a wall', side, [-0.6, 100, 0], [0, 0, 50], [0, 0, 1]],
    ['the rim of a wall, off to one side', side, [0.8, 100, 0], [0, 0, 50], [0, 0, 1]],
    ['the lip of a ramp', high, [0, lip[1] - 1.2, lip[2] + 15], [0, 3, -45], [0, 0, -1]],
    ['the side of a ramp', high, [-30, 101, 18], [45, 3, 0], [1, 0, 0]],
    ['the underside of a ramp', high, [0, 85, 16], [0, 45, 0], [0, 0, 1]],
    ['the outside of a curve', { ...curve, origin: [-20, 100, 0] }, [30, 100, -15], [-45, 3, 0], [-1, 0, 0]],
    ['the end of a tube', tube, [0, 89, -5], [0, 3, 50], [0, 0, 1]],
    ['the outside of a tube', tube, [0, 75, 30], [0, 45, 0], [0, 0, 1]],
  ])('%s', (_, piece, pos, vel, nose) => {
    const s = car(pos, vel, UP, nose);
    const { deep, bounces } = fly(s, NEUTRAL, [], [piece], piece);
    expect(bounces).toBeGreaterThan(0);
    expect(deep).toBeLessThan(RIM_SKIN);
  });
});
