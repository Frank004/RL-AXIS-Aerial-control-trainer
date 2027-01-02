import { describe, expect, it } from 'vitest';
import { DT, TICK_RATE, stateQuat } from '../src/core/physics.ts';
import {
  FLIGHT,
  GAUNTLET_LEVELS,
  RING_GEOM,
  RingsSim,
  RocketFlightModel,
  distToSegment,
  getEndlessCourse,
  getRingsCourse,
  lowestPoint,
  makeFlightState,
  reachToward,
  ringsLevelCount,
  sideSpeed,
  RL_SCALE,
  type FlightInput,
  type FlightState,
  type RingPlatform,
} from '../src/core/rings/index.ts';
import { qFromPYR, qRotate, type Vec3 } from '../src/core/math.ts';
import { gauntletLine } from '../src/core/rings/gauntlet.ts';
import { hazardHits, hazardPose, hazardReach, hazardTouch, type Hazard } from '../src/core/rings/hazards.ts';
import { cross3, dot3, qFromUpForward, sampleSurface, type QuadSurface, type Surface } from '../src/core/rings/surfaces.ts';

const NEUTRAL: FlightInput = { pitch: 0, yaw: 0, roll: 0, steer: 0, stickY: 0, gas: 0, brake: 0, jump: false, boost: 0 };
const GAS: FlightInput = { ...NEUTRAL, gas: 1 };
const DEG = 180 / Math.PI;

/** A slab big enough that the car never reaches its edge in a test. */
function slab(role: QuadSurface['role'], center: Vec3, u: Vec3, v: Vec3, n: Vec3): QuadSurface {
  return { kind: 'quad', role, center, u, v, n, halfU: 400, halfV: 400, drivable: true };
}

/** Steps the car alone against `surfaces`; returns the first tick `until` holds, or -1. */
function run(state: FlightState, input: FlightInput, surfaces: readonly Surface[], ticks: number, until?: (s: FlightState) => boolean): number {
  const model = new RocketFlightModel();
  for (let i = 0; i < ticks; i++) {
    model.step(state, input, [], DT, surfaces);
    if (until?.(state)) return i;
  }
  return -1;
}

describe('Surfaces: what the car does when it reaches a wall, a ceiling or a ramp', () => {
  it('reads a slide across the nose on a wall as it does on a pad', () => {
    // Wheels on a wall, nose up it, sliding along it: all of that speed is across the nose.
    const onWall = makeFlightState([0, 50, 0], [0, 0, 20], qFromUpForward([1, 0, 0], [0, 1, 0]), true);
    expect(sideSpeed(onWall)).toBeCloseTo(20, 6);
    const onCeiling = makeFlightState([0, 50, 0], [20, 0, 0], qFromUpForward([0, -1, 0], [0, 0, 1]), true);
    expect(sideSpeed(onCeiling)).toBeCloseTo(20, 6);
  });
  // The wall's driven face looks along +X; the car comes at it from that side.
  const wall = slab('wall', [0, 100, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]);

  it('takes a wall wheels first and keeps driving along it', () => {
    const car = makeFlightState([3, 100, 0], [-6, 0, 40], qFromUpForward([1, 0, 0], [0, 0, 1]));
    expect(run(car, GAS, [wall], 120, (s) => s.contact === wall)).toBeGreaterThan(0);
    expect(car.grounded).toBe(true);
    run(car, GAS, [wall], 240);
    // Two seconds later it is still on the wall, at wheel height from it, not sinking into it.
    expect(car.contact).toBe(wall);
    expect(car.pos[0]).toBeCloseTo(FLIGHT.carRestHeight, 2);
    expect(Math.abs(car.vel[0])).toBeLessThan(0.01);
    expect(car.vel[2]).toBeGreaterThan(40);
  });

  it('bounces off the same wall when it arrives roof first', () => {
    const car = makeFlightState([3, 100, 0], [-6, 0, 40], qFromUpForward([-1, 0, 0], [0, 0, 1]));
    expect(run(car, NEUTRAL, [wall], 120, (s) => s.lastAction === 'bounce')).toBeGreaterThan(0);
    expect(car.contact).toBeNull();
    expect(car.grounded).toBe(false);
    // Thrown back at 0.3 of the speed it came in with, and most of its speed along the wall kept.
    expect(car.vel[0]).toBeGreaterThan(0);
    expect(car.vel[0]).toBeLessThan(6 * 0.3 + 0.3);
    expect(car.vel[2]).toBeGreaterThan(35);
    // It never ends up behind the face.
    run(car, NEUTRAL, [wall], 60);
    expect(car.pos[0]).toBeGreaterThan(0);
  });

  it('never passes through a slab from behind', () => {
    const car = makeFlightState([-6, 100, 0], [20, 0, 0], qFromUpForward([0, 1, 0], [1, 0, 0]));
    run(car, NEUTRAL, [wall], 90);
    expect(car.contact).toBeNull();
    expect(car.pos[0]).toBeLessThan(0);
  });

  it('holds a ceiling for about a quarter of a second, then lets the car drop', () => {
    const ceiling = slab('ceiling', [0, 100, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0]);
    const car = makeFlightState([0, 97, 0], [0, 16, 40], qFromUpForward([0, -1, 0], [0, 0, 1]));
    const on = run(car, GAS, [ceiling], 120, (s) => s.contact === ceiling);
    expect(on).toBeGreaterThan(0);
    const off = run(car, GAS, [ceiling], 240, (s) => s.contact === null);
    // RocketSim: 0.5 g of sticky force against 1 g of weight over 12 UU of suspension travel, 0.27 s.
    expect((off + 1) * DT).toBeGreaterThan(0.2);
    expect((off + 1) * DT).toBeLessThan(0.35);
    run(car, GAS, [ceiling], 60);
    expect(car.grounded).toBe(false);
    expect(car.vel[1]).toBeLessThan(0);
  });

  it('carries the car from the run-in onto the ramp and launches it along the lip', () => {
    const lvl = getRingsCourse('gauntlet')[0];
    const ramp = lvl.surfaces.find((s) => s.role === 'ramp')!;
    const runIn = lvl.surfaces.find((s): s is QuadSurface => s.kind === 'quad' && s.role === 'floor')!;
    expect(ramp.kind).toBe('arc');
    const back = -(runIn.halfU - 2);
    const start: Vec3 = [0, 1, 2].map((i) => runIn.center[i] + runIn.u[i] * back + runIn.n[i] * FLIGHT.carRestHeight) as Vec3;
    const car = makeFlightState(start, [runIn.u[0] * 50, runIn.u[1] * 50, runIn.u[2] * 50], qFromUpForward(runIn.n, runIn.u), true);
    car.contact = runIn;
    const model = new RocketFlightModel();
    const seen: string[] = ['floor'];
    for (let i = 0; i < 360 && seen[seen.length - 1] !== 'air'; i++) {
      model.step(car, GAS, lvl.platforms, DT, lvl.surfaces);
      const on = car.contact ? car.contact.role : car.grounded ? 'pad' : 'air';
      if (seen[seen.length - 1] !== on) seen.push(on);
    }
    expect(seen).toEqual(['floor', 'ramp', 'air']);
    const speed = Math.hypot(car.vel[0], car.vel[1], car.vel[2]);
    const climb = Math.asin(car.vel[1] / speed) * DEG;
    const lip = (ramp.kind === 'arc' ? ramp.sweep : 0) * DEG;
    expect(Math.abs(climb - lip)).toBeLessThan(2);
    expect(speed).toBeGreaterThan(45);
    // Past the lip the car only flies: the ramp's end does not hit it and add a kick.
    for (let i = 0; i < 24; i++) {
      const upBefore = car.vel[1];
      car.lastAction = null;
      model.step(car, GAS, lvl.platforms, DT, lvl.surfaces);
      expect(car.lastAction).not.toBe('bounce');
      expect(car.vel[1]).toBeLessThan(upBefore);
    }
  });
});

describe('Hazards: where they are is a function of the clock alone', () => {
  const course = getRingsCourse('gauntlet');
  const moving = course.flatMap((l) => l.hazards).filter((h) => h.motion);
  const still = course.flatMap((l) => l.hazards).filter((h) => !h.motion);

  it('has both kinds in the course', () => {
    expect(moving.length).toBeGreaterThan(0);
    expect(still.length).toBeGreaterThan(0);
    expect(moving.some((h) => h.motion!.kind === 'spin')).toBe(true);
    expect(moving.some((h) => h.motion!.kind === 'swing')).toBe(true);
  });

  it('gives the same pose for the same time and stays inside its reach', () => {
    for (const h of moving) {
      const reach = hazardReach(h);
      for (let t = 0; t < 6; t += 0.37) {
        const a = hazardPose(h, t), b = hazardPose(h, t);
        expect(a).toEqual(b);
        expect(Math.hypot(a.center[0] - reach.center[0], a.center[1] - reach.center[1], a.center[2] - reach.center[2])).toBeLessThanOrEqual(reach.radius + 1e-6);
        expect(Math.hypot(a.u[0], a.u[1], a.u[2])).toBeCloseTo(1, 6);
        expect(hazardHits(h, t, a.center, RING_GEOM.carRadius)).toBe(true);
      }
    }
  });

  it('gives every hazard a frame that turns the usual way, so it is drawn where the car hits it', () => {
    // A hazard is drawn by turning its shape to its frame. A mirrored frame (u x v = -n) has no such turn:
    // the level beams of a gate were drawn swung round, away from where they stood, wherever a level was not heading straight.
    // Endless moves every level's hazards to where the level is joined on: their frames must come through that too.
    const joined = getEndlessCourse('gauntlet').flatMap((l) => l.hazards);
    expect(joined).toHaveLength(moving.length + still.length);
    for (const h of [...moving, ...still, ...joined]) {
      const n = cross3(h.u, h.v);
      for (let i = 0; i < 3; i++) expect(n[i]).toBeCloseTo(h.n[i], 9);
      expect(Math.abs(dot3(h.u, h.v))).toBeLessThan(1e-9);
    }
  });

  it('brings a swinging hammer back to where it was one period later', () => {
    const hammer = moving.find((h) => h.role === 'hammer')!;
    expect(hammer.motion!.kind).toBe('swing');
    const p = hammer.motion!.periodSec!;
    const a = hazardPose(hammer, 0.4), b = hazardPose(hammer, 0.4 + p);
    for (let i = 0; i < 3; i++) expect(b.center[i]).toBeCloseTo(a.center[i], 6);
    // and it does move in between
    const mid = hazardPose(hammer, 0.4 + p / 4);
    expect(Math.hypot(mid.center[0] - a.center[0], mid.center[1] - a.center[1], mid.center[2] - a.center[2])).toBeGreaterThan(1);
  });

  it('knocks the car back when it touches one, and the run goes on', () => {
    // The first world has no hazards: the first ring with beams across it is in the second.
    const gated = getRingsCourse('gauntlet').find((l) => l.hazards.some((h) => h.role === 'beam'))!;
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: gated.number });
    const beam: Hazard = sim.currentLevel.hazards.find((h) => h.role === 'beam')!;
    const n = beam.n;
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.phase).toBe('flying');
    // Flying at the beam from one car length in front of it.
    const from: Vec3 = [beam.center[0] - n[0] * 4, beam.center[1] - n[1] * 4, beam.center[2] - n[2] * 4];
    // The beam stands in a gate: the car is going for that gate's ring, so it is on course there.
    const rings = sim.currentLevel.rings;
    sim.ringIndex = rings.reduce((best, r, i) => (Math.hypot(r.center[0] - beam.center[0], r.center[2] - beam.center[2]) < Math.hypot(rings[best].center[0] - beam.center[0], rings[best].center[2] - beam.center[2]) ? i : best), 0);
    sim.state.pos = from;
    sim.state.vel = [n[0] * 30, n[1] * 30, n[2] * 30];
    sim.state.grounded = false;
    let bounced = false;
    for (let i = 0; i < 40; i++) {
      sim.stepTick(NEUTRAL);
      if (sim.drainEvents().some((e) => e.type === 'jump_action' && e.action === 'bounce')) bounced = true;
    }
    expect(bounced).toBe(true);
    expect(dot3(sim.state.vel, n)).toBeLessThan(0);
    expect(dot3([sim.state.pos[0] - beam.center[0], sim.state.pos[1] - beam.center[1], sim.state.pos[2] - beam.center[2]], n)).toBeLessThan(0);
    expect(sim.phase).toBe('flying');
    expect(sim.deaths).toBe(0);
    expect(sim.lastResetReason).toBeNull();
  });

  it('is hit harder by a hammer that swings at it than by a beam that stands still', () => {
    const hammer = moving.find((h) => h.role === 'hammer')!;
    // At the bottom of its swing the hammer moves fastest.
    const t = hammer.motion!.periodSec! / 2 - hammer.motion!.phase * hammer.motion!.periodSec! / (2 * Math.PI);
    const pose = hazardPose(hammer, t);
    const touch = hazardTouch(hammer, t, pose.center, RING_GEOM.carRadius, DT)!;
    expect(touch).not.toBeNull();
    expect(Math.hypot(...touch.vel)).toBeGreaterThan(5);
    expect(Math.hypot(...touch.n)).toBeCloseTo(1, 6);
    const beam = still[0];
    expect(hazardTouch(beam, 0, beam.center, RING_GEOM.carRadius, DT)!.vel).toEqual([0, 0, 0]);
    expect(hazardTouch(beam, 0, [beam.center[0] + 50, beam.center[1], beam.center[2]], RING_GEOM.carRadius, DT)).toBeNull();
  });

  it('strikes with the whole of a hammer head: a drum on its side, its flat faces along the swing', () => {
    const head = moving.find((h) => h.role === 'hammer')!;
    expect(head.shape).toBe('drum');
    const [radius, , halfLen] = head.half;
    // At rest the head hangs under its pivot, its axis level and across the line the car flies.
    expect(Math.abs(head.n[1])).toBeLessThan(1e-9);
    expect(Math.abs(dot3(head.n, head.motion!.axis))).toBeLessThan(1e-9);
    const t = -head.motion!.phase * head.motion!.periodSec! / (2 * Math.PI);
    const pose = hazardPose(head, t);
    const at = (along: number, up: number, fwd: number): Vec3 => [
      pose.center[0] + pose.n[0] * along + pose.v[0] * up + pose.u[0] * fwd,
      pose.center[1] + pose.n[1] * along + pose.v[1] * up + pose.u[1] * fwd,
      pose.center[2] + pose.n[2] * along + pose.v[2] * up + pose.u[2] * fwd,
    ];
    const car = RING_GEOM.carRadius;
    // It is as thick along the line as it is tall, and reaches further along its swing than either.
    expect(halfLen).toBeGreaterThan(radius);
    expect(hazardHits(head, t, at(0, 0, radius + car - 0.1), car)).toBe(true);
    expect(hazardHits(head, t, at(0, 0, radius + car + 0.1), car)).toBe(false);
    expect(hazardHits(head, t, at(0, -(radius + car - 0.1), 0), car)).toBe(true);
    expect(hazardHits(head, t, at(0, -(radius + car + 0.1), 0), car)).toBe(false);
    expect(hazardHits(head, t, at(halfLen + car - 0.1, 0, 0), car)).toBe(true);
    expect(hazardHits(head, t, at(halfLen + car + 0.1, 0, 0), car)).toBe(false);
  });
});

describe('Checkpoints: a pad inside a Gauntlet level is where a fall returns to', () => {
  const fall = (sim: RingsSim) => {
    sim.triggerReset('manual');
    for (let i = 0; i < 600 && sim.phase !== 'ready'; i++) sim.stepTick(NEUTRAL);
    expect(sim.phase).toBe('ready');
  };
  const breaks = (sim: RingsSim) => sim.currentLevel.platforms.filter((p) => p.kind === 'break');
  /** Puts the car down on a pad inside the level (its first, if none is given), going for ring `ringIndex` (the first after the pad, if none is given). */
  const land = (sim: RingsSim, ringIndex?: number, pad = breaks(sim)[0]) => {
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    sim.ringIndex = ringIndex ?? pad.ringsBefore ?? 5;
    sim.state.pos = [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]];
    sim.state.vel = [0, 0, 0];
    sim.state.grounded = true;
    sim.state.contact = null;
    sim.stepTick(NEUTRAL);
    return pad;
  };

  it('every level has at least one', () => {
    for (const lvl of getRingsCourse('gauntlet')) expect(lvl.platforms.some((p) => p.kind === 'break'), `L${lvl.number}`).toBe(true);
  });

  it('puts the car back on the pad, going for the same ring, with a death counted', () => {
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: 1 });
    const pad = land(sim);
    const next = pad.ringsBefore!;
    expect(sim.checkpoint?.pad).toBe(pad);
    fall(sim);
    expect(sim.deaths).toBe(1);
    expect(sim.level).toBe(1);
    expect(sim.ringIndex).toBe(next);
    expect(Math.abs(sim.state.pos[0] - pad.center[0])).toBeLessThan(pad.halfWidth);
    expect(Math.abs(sim.state.pos[2] - pad.center[2])).toBeLessThan(pad.halfLength);
    expect(sim.state.pos[1]).toBeCloseTo(pad.surfaceY + FLIGHT.carRestHeight, 6);
    expect(sim.state.grounded).toBe(true);
    // and again from the same pad
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    fall(sim);
    expect(sim.ringIndex).toBe(next);
  });

  it('knows, for every pad inside a level, how many rings come before it, alone and joined into Endless', () => {
    for (const levels of [getRingsCourse('gauntlet'), getEndlessCourse('gauntlet')]) {
      for (const lvl of levels) {
        let last = 0;
        for (const pad of lvl.platforms.filter((p) => p.kind === 'break')) {
          const n = pad.ringsBefore!;
          expect(n, `L${lvl.number}`).toBeGreaterThanOrEqual(last);
          expect(n, `L${lvl.number}`).toBeLessThan(lvl.rings.length);
          last = n;
          if (n === 0) continue;
          // The last of them stands before the pad's near edge: no ring over the pad or past it is asked for.
          const r = lvl.rings[n - 1];
          const yaw = (pad.yawDeg * Math.PI) / 180;
          const along = (r.center[0] - pad.center[0]) * -Math.sin(yaw) + (r.center[2] - pad.center[2]) * Math.cos(yaw);
          expect(along, `L${lvl.number} pad after ring ${n}`).toBeLessThanOrEqual(-pad.halfLength + 1e-6);
        }
      }
    }
  });

  /** Ways to come down on a pad: nose up, roll, and how far out from its middle as a share of its half width. */
  const WAYS: [string, number, number, number][] = [
    ['its wheels', 0, 0, 0], ['its roof', 0, 180, 0], ['its left side', 0, 90, 0], ['its right side', 0, -90, 0], ['its nose', -90, 0, 0], ['its tail', 90, 0, 0],
    ['its roof, its middle past the edge', 0, 180, 1.04], ['its wheels, its middle past the edge', 0, 0, 1.04],
  ];
  /** Drops the car on `pad` that way and returns whether `done` came true, and how high its lowest point was then. */
  const drop = (sim: RingsSim, pad: RingPlatform, [, nose, roll, out]: (typeof WAYS)[number], done: () => boolean) => {
    const q = qFromPYR(nose, pad.yawDeg, roll), yaw = (pad.yawDeg * Math.PI) / 180;
    sim.state = makeFlightState([pad.center[0] + Math.cos(yaw) * pad.halfWidth * out, pad.surfaceY - lowestPoint(q) + 1, pad.center[2] + Math.sin(yaw) * pad.halfWidth * out], [0, -10, 0], q, false);
    for (let t = 0; t < TICK_RATE / 2; t++) {
      sim.stepTick(NEUTRAL);
      if (done()) return true;
    }
    return false;
  };

  it.each(WAYS)('takes a pad touched with %s', (...way) => {
    const inner = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: 1 });
    inner.stepTick({ ...NEUTRAL, gas: 1 });
    const pad = breaks(inner)[0];
    inner.ringIndex = pad.ringsBefore!;
    expect(drop(inner, pad, way, () => inner.checkpoint?.pad === pad)).toBe(true);

    // The pad that ends a level, on every route and on an older map.
    for (const [mapId, route] of [['gauntlet', 'course'], ['gauntlet', 'endless'], ['beach', 'course'], ['beach', 'endless']] as const) {
      const sim = new RingsSim({ mapId, mode: 'normal', route, startLevel: 1 });
      sim.stepTick({ ...NEUTRAL, gas: 1 });
      sim.ringIndex = sim.currentLevel.rings.length;
      (sim as unknown as { padPending: boolean }).padPending = true;
      expect(drop(sim, sim.currentLevel.endPlatform, way, () => sim.level === 2), `${mapId} ${route}`).toBe(true);
      expect(sim.deaths).toBe(0);
    }
  });

  it('does not take a pad the car only passes over, or hits from underneath', () => {
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: 1 });
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    const pad = breaks(sim)[0];
    sim.ringIndex = pad.ringsBefore!;
    for (const [y, vy] of [[pad.surfaceY + 2, 5], [pad.surfaceY - 7, 30]]) {
      sim.state = makeFlightState([pad.center[0], y, pad.center[2]], [0, vy, 0], [0, 0, 0, 1], false);
      for (let t = 0; t < TICK_RATE / 4; t++) sim.stepTick(NEUTRAL);
      expect(sim.checkpoint).toBeNull();
    }
  });

  it('makes no checkpoint of a pad reached with a ring before it not passed, and makes it one once that ring is passed', () => {
    for (const route of ['course', 'endless'] as const) {
      const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', route, startLevel: 1 });
      const [first, second] = breaks(sim);
      // One ring short of the first pad: a fall goes back to the start of the level.
      land(sim, first.ringsBefore! - 1);
      expect(sim.checkpoint, route).toBeNull();
      // Still on the pad when that ring counts as passed: now it is the checkpoint.
      sim.ringIndex = first.ringsBefore!;
      sim.stepTick(NEUTRAL);
      expect(sim.checkpoint?.pad, route).toBe(first);
      // On to the second pad with a ring between the two skipped: the first stays the checkpoint, going for the skipped ring.
      const skipped = second.ringsBefore! - 2;
      expect(skipped).toBeGreaterThanOrEqual(first.ringsBefore!);
      land(sim, skipped, second);
      expect(sim.checkpoint?.pad, route).toBe(first);
      fall(sim);
      expect(Math.abs(sim.state.pos[0] - first.center[0]), route).toBeLessThan(first.halfWidth);
      expect(Math.abs(sim.state.pos[2] - first.center[2]), route).toBeLessThan(first.halfLength);
      expect(sim.ringIndex, route).toBe(first.ringsBefore!);
    }
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: 1 });
    land(sim, breaks(sim)[0].ringsBefore! - 1);
    fall(sim);
    expect(sim.ringIndex).toBe(0);
    expect(sim.state.pos[2]).toBeCloseTo(sim.currentLevel.spawnPos[2], 6);
  });

  it('keeps Hard and Impossible on their own rule, and the older maps without checkpoints', () => {
    const hard = new RingsSim({ mapId: 'gauntlet', mode: 'hard', startLevel: 2 });
    land(hard);
    fall(hard);
    expect(hard.level).toBe(1);
    expect(hard.ringIndex).toBe(0);

    const impossible = new RingsSim({ mapId: 'gauntlet', mode: 'impossible', startLevel: 1 });
    land(impossible);
    fall(impossible);
    expect(impossible.ringIndex).toBe(0);
    expect(impossible.state.pos[2]).toBeCloseTo(impossible.currentLevel.spawnPos[2], 6);

    const jungle = getRingsCourse('jungle').find((l) => l.platforms.some((p) => p.kind === 'break'))!;
    const old = new RingsSim({ mapId: 'jungle', mode: 'normal', startLevel: jungle.number });
    land(old, 5);
    expect(old.checkpoint).toBeNull();
    fall(old);
    expect(old.ringIndex).toBe(0);
  });
});

describe('Gauntlet: the twenty levels', () => {
  const course = getRingsCourse('gauntlet');

  /** A level's pipes: a bent pipe is many short lengths end to end, and counts as the one pipe it is. */
  const pipesOf = (lvl: { surfaces: readonly Surface[] }): Surface[][] => {
    const pipes: Surface[][] = [];
    lvl.surfaces.forEach((s, i) => {
      if (s.role !== 'tube') return;
      if (i > 0 && lvl.surfaces[i - 1].role === 'tube') pipes[pipes.length - 1].push(s);
      else pipes.push([s]);
    });
    return pipes;
  };
  /** Whether a level has a pipe with a fan turning in it. */
  const hasFanPipe = (lvl: { surfaces: readonly Surface[]; hazards: readonly Hazard[] }): boolean =>
    lvl.hazards.some((h) => h.role === 'rotor' && lvl.surfaces.some((s) => s.role === 'tube' && sampleSurface(s, h.center).edge === 0));
  const hammersOf = (lvl: { hazards: readonly Hazard[] }): number => lvl.hazards.filter((h) => h.role === 'hammer').length;

  /** What a level asks of the car besides flying: its barred rings, its hammers and the bars of its fans. */
  const loadOf = (lvl: { rings: readonly { center: Vec3; radius: number }[]; hazards: readonly Hazard[] }): number => {
    const beams = lvl.hazards.filter((h) => h.role === 'beam');
    const barred = lvl.rings.filter((r) => beams.some((h) => Math.hypot(h.center[0] - r.center[0], h.center[1] - r.center[1], h.center[2] - r.center[2]) < r.radius));
    return barred.length + hammersOf(lvl) + lvl.hazards.filter((h) => h.role === 'rotor').length;
  };

  it('has twenty levels of forty rings, each with faces to drive on and something to get past from the first level on', () => {
    expect(course).toHaveLength(GAUNTLET_LEVELS);
    expect(ringsLevelCount('gauntlet')).toBe(GAUNTLET_LEVELS);
    expect(ringsLevelCount('beach')).toBe(20);
    expect(course).toHaveLength(20);
    course.forEach((lvl, i) => {
      expect(lvl.number).toBe(i + 1);
      expect(lvl.mapId).toBe('gauntlet');
      expect(lvl.rings).toHaveLength(40);
      expect(lvl.surfaces.length).toBeGreaterThanOrEqual(3);
      // The map is rated six stars: every level has a hazard, the first one too.
      expect(lvl.hazards.length, `L${lvl.number} hazards`).toBeGreaterThan(0);
      // From level 16 on a hammer swings somewhere in every level.
      if (i >= 15) expect(hammersOf(lvl), `L${lvl.number} hammers`).toBeGreaterThanOrEqual(1);
      // A fan turns in a pipe and nowhere else.
      for (const h of lvl.hazards) if (h.role === 'rotor') expect(lvl.surfaces.some((s) => s.role === 'tube' && sampleSurface(s, h.center).edge === 0), `L${lvl.number} rotor in a pipe`).toBe(true);
    });
    expect(new Set(course.map((l) => l.id)).size).toBe(course.length);
  });

  it('shares every obstacle and every kind of platform among the four worlds, with more of them world by world', () => {
    const worlds = [0, 1, 2, 3].map((w) => course.slice(w * 5, w * 5 + 5));
    worlds.forEach((levels, w) => {
      const tag = `world ${w + 1}`;
      // Every obstacle: a barred ring in every level, a hammer, a pipe with fans.
      expect(levels.some(hasFanPipe), `${tag} fan pipe`).toBe(true);
      expect(levels.some((l) => hammersOf(l) > 0), `${tag} hammer`).toBe(true);
      expect(levels.every((l) => l.hazards.some((h) => h.role === 'beam')), `${tag} barred rings`).toBe(true);
      // Every kind of platform: pad, launch ramp, straight slope, wall to ride, wall that turns the car, cove or arch, panel, pipe.
      const surfaces = levels.flatMap((l) => l.surfaces);
      for (const role of ['floor', 'wall', 'panel', 'ramp', 'curve', 'tube'] as const) expect(surfaces.some((s) => s.role === role), `${tag} ${role}`).toBe(true);
      expect(surfaces.some((s) => s.kind === 'arc' && s.role === 'curve' && Math.abs(s.axis[1]) > 0.99), `${tag} turning wall`).toBe(true);
      // A cove or an arch: a strip of a cylinder that lies along the ground.
      expect(surfaces.some((s) => s.kind === 'arc' && s.role === 'curve' && Math.abs(s.axis[1]) < 0.01), `${tag} cove or arch`).toBe(true);
      expect(surfaces.some((s) => s.kind === 'quad' && s.role === 'floor' && s.n[1] < 0.995), `${tag} slope`).toBe(true);
    });
    // What changes from world to world is how many and how often.
    const load = worlds.map((levels) => levels.reduce((n, l) => n + loadOf(l), 0));
    for (let w = 1; w < 4; w++) expect(load[w], `world ${w + 1} against world ${w}: ${load.join(', ')}`).toBeGreaterThan(load[w - 1]);
    for (const lvl of course.slice(18)) {
      expect(hammersOf(lvl), `L${lvl.number} hammers`).toBeGreaterThanOrEqual(3);
      expect(pipesOf(lvl).length, `L${lvl.number} pipes`).toBeGreaterThanOrEqual(2);
    }
  });

  /**
   * A level's platforms, by kind: what the car drives on along the way. They are the path, not obstacles:
   * a panel is not one, nor is the flat run-in of a ramp, and a bent pipe is the one pipe it is.
   */
  const platformsOf = (lvl: { surfaces: readonly Surface[] }): Map<string, number> => {
    const kinds = new Map<string, number>();
    const add = (k: string, n = 1) => kinds.set(k, (kinds.get(k) ?? 0) + n);
    if (pipesOf(lvl).length) add('pipe', pipesOf(lvl).length);
    for (const s of lvl.surfaces) {
      if (s.role === 'ramp') add('launch ramp');
      else if (s.role === 'wall') add('wall');
      else if (s.role === 'ceiling') add('roof');
      else if (s.kind === 'quad' && s.role === 'floor' && s.n[1] < 0.995) add('slope');
      else if (s.kind === 'arc' && s.role === 'curve') add(Math.abs(s.axis[1]) > 0.99 ? 'turning wall' : 'cove or arch');
    }
    return kinds;
  };

  it('gives every level a fair number of platforms of several kinds: they are what this map adds, and they are the path', () => {
    course.forEach((lvl, i) => {
      const kinds = platformsOf(lvl);
      const total = [...kinds.values()].reduce((n, k) => n + k, 0);
      // Six and more in the first two worlds, eight and more after them, of four kinds and more in every level.
      expect(total, `L${lvl.number} platforms: ${[...kinds].map(([k, n]) => `${n} ${k}`).join(', ')}`).toBeGreaterThanOrEqual(i < 10 ? 6 : 8);
      expect(kinds.size, `L${lvl.number} kinds of platform: ${[...kinds.keys()].join(', ')}`).toBeGreaterThanOrEqual(4);
    });
  });

  it('drops the car from a cove into the bowl set the other way, by its fall alone', () => {
    // A bowl is a cove turned over: its middle faces up. The cove before it in the level is the one that feeds it.
    const isBowl = (s: Surface): boolean => s.kind === 'arc' && s.role === 'curve' && Math.abs(s.axis[1]) < 0.01 && s.e0[1] < -0.5;
    const model = new RocketFlightModel();
    let pairs = 0;
    const worlds = new Set<number>();
    for (const lvl of course) {
      lvl.surfaces.forEach((bowl, i) => {
        if (!isBowl(bowl) || bowl.kind !== 'arc') return;
        const cove = lvl.surfaces[i - 1];
        if (cove.kind !== 'arc') throw new Error(`level ${lvl.number}: no cove before the bowl`);
        pairs++;
        worlds.add(Math.floor((lvl.number - 1) / 5));
        const toward: Vec3 = [bowl.origin[0] - cove.origin[0], 0, bowl.origin[2] - cove.origin[2]];
        const f: Vec3 = dot3(cove.axis, toward) > 0 ? cove.axis : [-cove.axis[0], 0, -cove.axis[2]];
        // On the cove's wall, a quarter of the way along it, as the level's line rides it.
        const out: Vec3 = [cove.e0[0] * Math.cos(0.15), Math.sin(0.15), cove.e0[2] * Math.cos(0.15)];
        const r = cove.radius - FLIGHT.carRestHeight;
        for (const speed of [50, 60, 70]) {
          const start: Vec3 = [cove.origin[0] - f[0] * cove.halfLen * 0.5 + out[0] * r, cove.origin[1] + out[1] * r, cove.origin[2] - f[2] * cove.halfLen * 0.5 + out[2] * r];
          const st = makeFlightState(start, [f[0] * speed, 0, f[2] * speed], qFromUpForward([-out[0], -out[1], -out[2]], f), true);
          st.contact = cove;
          // The throttle on the cove, and then nothing: no stick, no boost, no jump.
          let rode = 0, landed = false;
          for (let t = 0; t < 120 * 6 && !landed; t++) {
            model.step(st, st.grounded ? GAS : NEUTRAL, lvl.platforms, DT, lvl.surfaces);
            if (st.grounded && st.contact === cove) rode++;
            landed = st.grounded && st.contact === bowl;
          }
          expect(rode, `level ${lvl.number} at ${speed}: rides the cove`).toBeGreaterThan(60);
          expect(landed, `level ${lvl.number} at ${speed}: comes down in the bowl`).toBe(true);
        }
      });
    }
    // In three of the four worlds, the last of them among these.
    expect(pairs).toBeGreaterThanOrEqual(3);
    expect(worlds.has(3)).toBe(true);
  });

  it('hangs a panel under every roof, so the roof is the way through and not a thing to pass under', () => {
    for (const lvl of course) {
      for (const s of lvl.surfaces) {
        // A roof: a ceiling slab, or an arched one (a strip of a cylinder whose middle faces straight down).
        let top: Vec3, down: Vec3;
        if (s.kind === 'quad') {
          if (s.role !== 'ceiling') continue;
          top = s.center; down = s.n;
        } else {
          if (s.role !== 'curve') continue;
          const e1 = cross3(s.axis, s.e0), a = s.sweep / 2;
          const out: Vec3 = [s.e0[0] * Math.cos(a) + e1[0] * Math.sin(a), s.e0[1] * Math.cos(a) + e1[1] * Math.sin(a), s.e0[2] * Math.cos(a) + e1[2] * Math.sin(a)];
          if (out[1] < 0.95) continue;
          top = [s.origin[0] + out[0] * s.radius, s.origin[1] + out[1] * s.radius, s.origin[2] + out[2] * s.radius];
          down = [-out[0], -out[1], -out[2]];
        }
        // The panel hangs straight out of the roof's face, under its middle (a tipped roof's panel is tipped with it).
        const under = (q: QuadSurface): boolean => {
          const rel: Vec3 = [q.center[0] - top[0], q.center[1] - top[1], q.center[2] - top[2]];
          const out = dot3(rel, down);
          return out > 0 && Math.hypot(rel[0] - down[0] * out, rel[1] - down[1] * out, rel[2] - down[2] * out) < 3;
        };
        const panel = lvl.surfaces.find((q): q is QuadSurface => q.kind === 'quad' && q.role === 'panel' && under(q));
        expect(panel, `L${lvl.number} ${s.role} without a panel`).toBeDefined();
        // The slot between the roof and the panel's top edge: room for a car on its wheels, and no more than a jump's reach.
        const gap = dot3([panel!.center[0] - top[0], panel!.center[1] - top[1], panel!.center[2] - top[2]], down) - panel!.halfV;
        expect(gap, `L${lvl.number} slot`).toBeGreaterThan(5);
        expect(gap, `L${lvl.number} slot`).toBeLessThan(12);
      }
    }
  });

  /** The panels that stand beside a wall or a turning wall: each with the piece its arrow points at and the slot between the two. */
  const wallPanels = (lvl: { surfaces: readonly Surface[] }): { panel: QuadSurface; host: Surface; slot: number }[] => lvl.surfaces.flatMap((q) => {
    if (q.kind !== 'quad' || q.role !== 'panel' || !q.arrow) return [];
    const edge: Vec3 = [q.center[0] + q.arrow[0] * q.halfV, q.center[1] + q.arrow[1] * q.halfV, q.center[2] + q.arrow[2] * q.halfV];
    for (const host of lvl.surfaces) {
      if (!(host.role === 'wall' || (host.kind === 'arc' && host.role === 'curve' && Math.abs(host.axis[1]) > 0.99))) continue;
      const at = sampleSurface(host, edge);
      if (at.edge < 1 && at.d > 0 && at.d < 14) return [{ panel: q, host, slot: at.d }];
    }
    return [];
  });

  it('stands a panel out from the face of every wall and turning wall, so the piece is the way on and not a thing to fly past', () => {
    let walls = 0;
    for (const lvl of course) {
      const line = gauntletLine(lvl.number);
      // Every one of them, in every level: a wall to ride with no panel beside it is a wall to fly past.
      const hosts = lvl.surfaces.filter((h) => h.role === 'wall' || (h.kind === 'arc' && h.role === 'curve' && Math.abs(h.axis[1]) > 0.99));
      const shut = new Set(wallPanels(lvl).map((w) => w.host));
      for (const h of hosts) expect(shut.has(h), `L${lvl.number} ${h.role} #${lvl.surfaces.indexOf(h)}`).toBe(true);
      walls += hosts.length;
      for (const { panel, host, slot } of wallPanels(lvl)) {
        const tag = `L${lvl.number} ${host.role}`;
        // The slot between the face and the panel's near edge: room for a car on its wheels, and no more.
        expect(slot, tag).toBeGreaterThan(5);
        expect(slot, tag).toBeLessThan(12);
        // Where a straight stretch crosses the panel's plane, in the panel's own frame: along its width, and out from its middle toward the piece.
        const crossing = (a: Vec3, b: Vec3): { p: Vec3; across: number; toward: number; off: number } | null => {
          const da = dot3([a[0] - panel.center[0], a[1] - panel.center[1], a[2] - panel.center[2]], panel.n);
          const db = dot3([b[0] - panel.center[0], b[1] - panel.center[1], b[2] - panel.center[2]], panel.n);
          if (da * db > 0 || da === db) return null;
          const t = da / (da - db);
          const at: Vec3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
          const rel: Vec3 = [at[0] - panel.center[0], at[1] - panel.center[1], at[2] - panel.center[2]];
          return { p: at, across: dot3(rel, panel.u), toward: dot3(rel, panel.arrow!), off: Math.hypot(rel[0], rel[1], rel[2]) };
        };
        const nearest = (pts: readonly Vec3[]) => {
          let best: ReturnType<typeof crossing> = null;
          for (let i = 1; i < pts.length; i++) {
            const c = crossing(pts[i - 1], pts[i]);
            if (c && (!best || c.off < best.off)) best = c;
          }
          return best;
        };
        // The written line passes the panel on the piece's side: on the face, in the slot.
        const on = nearest(line);
        expect(on, tag).not.toBeNull();
        expect(on!.toward, tag).toBeGreaterThan(panel.halfV);
        expect(sampleSurface(host, on!.p).d, tag).toBeLessThan(slot);
        // The straight way from the ring before the piece to the ring after it is shut: it runs into the panel,
        // or into the piece, or so close along the face that it is in the slot.
        const way = nearest(lvl.rings.map((r) => r.center));
        expect(way, tag).not.toBeNull();
        const intoPanel = Math.abs(way!.across) <= panel.halfU && Math.abs(way!.toward) <= panel.halfV;
        expect(intoPanel || sampleSurface(host, way!.p).d < slot + 0.5, tag).toBe(true);
      }
    }
    expect(walls).toBeGreaterThan(40);
  });

  it('bars more rings as the course goes on, in open air and no smaller than a gate', () => {
    const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    course.forEach((lvl, i) => {
      const beams = lvl.hazards.filter((h) => h.role === 'beam');
      const barred = lvl.rings.filter((r) => beams.some((h) => dist(h.center, r.center) < r.radius));
      // Two beams to a ring, and every beam belongs to one.
      expect(beams.length, `L${lvl.number}`).toBe(barred.length * 2);
      // One and more in every level of the first world, two and more in the second, three and more after it.
      expect(barred.length, `L${lvl.number}`).toBeGreaterThanOrEqual(i < 5 ? 1 : i < 10 ? 2 : 3);
      for (const r of barred) {
        expect(r.radius, `L${lvl.number}`).toBeGreaterThanOrEqual(RING_GEOM.baseRadius * 0.5 - 1e-9);
        expect(r.isCheckpoint).toBe(false);
        const mine = beams.filter((h) => dist(h.center, r.center) < r.radius);
        expect(mine).toHaveLength(2);
        for (const h of mine) {
          // A beam lies in its ring's plane, from rim to rim, and the two stand either side of the middle.
          expect(dot3(h.n, r.normal)).toBeCloseTo(1, 6);
          expect(Math.hypot(h.half[0], dist(h.center, r.center))).toBeCloseTo(r.radius, 6);
          expect(dist(h.center, r.center)).toBeGreaterThan(RING_GEOM.carRadius * 3);
        }
        expect(dist(mine[0].center, mine[1].center)).toBeCloseTo(dist(mine[0].center, r.center) * 2, 6);
        // Nothing to drive on within reach of it: the way through is flown.
        for (const s of lvl.surfaces) {
          const q = sampleSurface(s, r.center);
          expect(Math.hypot(q.d, q.edge), `L${lvl.number} ring ${r.index}`).toBeGreaterThan(60);
        }
      }
    });
  });

  it('keeps rings apart and spreads every level across the map instead of along one line', () => {
    const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    course.forEach((lvl) => {
      const c = lvl.rings.map((r) => r.center);
      const gaps = c.slice(1).map((q, i) => dist(q, c[i])).sort((x, y) => x - y);
      // No two rings in a row closer than a column's or a dive's step, and the usual step is a second and more of flight.
      expect(gaps[0], `L${lvl.number} closest rings`).toBeGreaterThanOrEqual(40);
      expect(gaps[gaps.length >> 1], `L${lvl.number} usual gap`).toBeGreaterThanOrEqual(80);
      // The level sweeps sideways and changes height.
      const span = (k: number) => Math.max(...c.map((q) => q[k])) - Math.min(...c.map((q) => q[k]));
      expect(span(0), `L${lvl.number} width`).toBeGreaterThan(300);
      expect(span(1), `L${lvl.number} height`).toBeGreaterThan(30);
      // And never comes back through itself: its pieces are solid. Where the line comes round over its own way in
      // (a circle, a winding pipe) the two passes are a storey and more apart.
      for (let i = 0; i < c.length; i++) for (let j = i + 4; j < c.length; j++) {
        if (Math.abs(c[i][1] - c[j][1]) >= 40) continue;
        expect(dist(c[i], c[j]), `L${lvl.number} rings ${i} and ${j}`).toBeGreaterThan(145);
      }
    });
  });

  it('puts more pieces in a level as the course goes on', () => {
    // A bent pipe is one piece, however many lengths it is made of.
    const count = (l: { surfaces: readonly Surface[] }) => l.surfaces.filter((s) => s.role !== 'tube').length + pipesOf(l).length;
    const pieces = (from: number, to: number) => course.slice(from, to).reduce((n, l) => n + count(l), 0);
    expect(pieces(5, 10)).toBeGreaterThan(pieces(0, 5));
    expect(pieces(10, 20) / 2).toBeGreaterThan(pieces(0, 5));
    // From level 13 on there is always a row of pieces to take one after another.
    course.slice(12).forEach((lvl) => expect(count(lvl), `L${lvl.number}`).toBeGreaterThanOrEqual(6));
  });

  it('uses every piece of the vocabulary somewhere in the course', () => {
    const roles = new Set(course.flatMap((l) => l.surfaces.map((s) => s.role)));
    for (const role of ['floor', 'wall', 'ceiling', 'panel', 'ramp', 'curve', 'tube']) expect(roles.has(role as Surface['role']), role).toBe(true);
    const hazards = new Set(course.flatMap((l) => l.hazards.map((h) => h.role)));
    for (const role of ['beam', 'hammer', 'rotor']) expect(hazards.has(role as Hazard['role']), role).toBe(true);
  });

  it('builds the same course every time', () => {
    expect(JSON.stringify(getRingsCourse('gauntlet'))).toBe(JSON.stringify(course));
  });

  it('keeps surfaces as unit, square frames', () => {
    for (const lvl of course) {
      for (const s of lvl.surfaces) {
        if (s.kind === 'quad') {
          expect(Math.hypot(...s.u)).toBeCloseTo(1, 6);
          expect(Math.hypot(...s.n)).toBeCloseTo(1, 6);
          expect(dot3(s.u, s.v)).toBeCloseTo(0, 6);
          expect(dot3(s.u, s.n)).toBeCloseTo(0, 6);
        } else {
          expect(Math.hypot(...s.axis)).toBeCloseTo(1, 6);
          expect(dot3(s.axis, s.e0)).toBeCloseTo(0, 6);
          expect(s.radius).toBeGreaterThan(10);
        }
      }
    }
  });

  it('keeps the written line inside the off-course leash and clear of every slab', () => {
    for (const lvl of course) {
      const line = gauntletLine(lvl.number);
      let ring = 0;
      let anchor: Vec3 = lvl.spawnPos;
      for (let i = 1; i < line.length; i++) {
        // Walk each stretch in steps of about a car length.
        const a = line[i - 1], b = line[i];
        const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 4));
        for (let k = 1; k <= steps; k++) {
          const p: Vec3 = [a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps, a[2] + (b[2] - a[2]) * k / steps];
          const tag = `L${lvl.number} at ${p.map((x) => x.toFixed(0)).join(',')}`;
          if (ring < lvl.rings.length) {
            const target = lvl.rings[ring].center;
            expect(distToSegment(p, anchor, target), tag).toBeLessThan(RING_GEOM.offCourseDist - 25);
            if (Math.hypot(p[0] - target[0], p[1] - target[1], p[2] - target[2]) < 1) { anchor = target; ring++; }
          }
          // The line never runs inside a slab's thickness, nor crosses one between two steps.
          const q: Vec3 = [a[0] + (b[0] - a[0]) * (k - 1) / steps, a[1] + (b[1] - a[1]) * (k - 1) / steps, a[2] + (b[2] - a[2]) * (k - 1) / steps];
          for (const s of lvl.surfaces) {
            const at = sampleSurface(s, p);
            if (at.edge !== 0) continue;
            expect(at.d > 0 || at.d < -1.2, `${tag} inside a ${s.role}`).toBe(true);
            const before = sampleSurface(s, q);
            if (before.edge === 0) expect(before.d > 0, `${tag} through a ${s.role}`).toBe(at.d > 0);
          }
        }
      }
      expect(ring, `L${lvl.number} rings on the line`).toBe(lvl.rings.length);
    }
  });

  it('leaves every ring that is not a gate clear of hazards and off the faces', () => {
    for (const lvl of course) {
      for (const r of lvl.rings) {
        const gate = lvl.hazards.some((h) => h.role === 'beam' && Math.hypot(h.center[0] - r.center[0], h.center[1] - r.center[1], h.center[2] - r.center[2]) < 12);
        for (const h of lvl.hazards) {
          if (gate && h.role === 'beam') continue;
          const reach = hazardReach(h);
          const gap = Math.hypot(r.center[0] - reach.center[0], r.center[1] - reach.center[1], r.center[2] - reach.center[2]) - reach.radius;
          expect(gap, `L${lvl.number} ring near a ${h.role}`).toBeGreaterThan(8);
        }
        for (const s of lvl.surfaces) {
          const at = sampleSurface(s, r.center);
          if (at.edge === 0 && s.role !== 'tube') expect(Math.abs(at.d), `L${lvl.number} ring near a ${s.role}`).toBeGreaterThan(8);
        }
      }
    }
  });

  it('moves surfaces and hazards with their level in Endless', () => {
    const endless = getEndlessCourse('gauntlet');
    expect(endless).toHaveLength(course.length);
    for (let i = 0; i < course.length; i++) {
      const from = course[i], to = endless[i];
      expect(to.surfaces).toHaveLength(from.surfaces.length);
      expect(to.hazards).toHaveLength(from.hazards.length);
      // A rigid move: every piece keeps its distance to the level's first ring.
      const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const anchor = (s: Surface) => (s.kind === 'quad' ? s.center : s.origin);
      from.surfaces.forEach((s, k) => expect(dist(anchor(to.surfaces[k]), to.rings[0].center)).toBeCloseTo(dist(anchor(s), from.rings[0].center), 6));
      from.hazards.forEach((h, k) => {
        expect(dist(to.hazards[k].center, to.rings[0].center)).toBeCloseTo(dist(h.center, from.rings[0].center), 6);
        expect(dist(hazardPose(to.hazards[k], 1.3).center, to.rings[0].center)).toBeCloseTo(dist(hazardPose(h, 1.3).center, from.rings[0].center), 6);
      });
    }
  });

  it('keeps every level clear of the floor in Endless, where each one starts at the height the last one ended', () => {
    // A level alone is lifted until its lowest point clears the floor; joined to the run it is not, so its own shape has to.
    const lowest = (s: Surface): number => {
      if (s.kind === 'quad') return s.center[1] - Math.abs(s.u[1]) * s.halfU - Math.abs(s.v[1]) * s.halfV;
      const e1 = cross3(s.axis, s.e0);
      let low = Infinity;
      for (let k = 0; k <= 24; k++) {
        const a = (s.sweep * k) / 24;
        for (const end of [-1, 1]) low = Math.min(low, s.origin[1] + s.axis[1] * s.halfLen * end + s.radius * (Math.cos(a) * s.e0[1] + Math.sin(a) * e1[1]));
      }
      return low;
    };
    for (const lvl of getEndlessCourse('gauntlet')) {
      for (const r of lvl.rings) expect(r.center[1] - r.radius, `L${lvl.number} ring ${r.index + 1}`).toBeGreaterThan(RING_GEOM.waterY + 10);
      for (const p of lvl.platforms) expect(p.surfaceY, `L${lvl.number} pad`).toBeGreaterThan(RING_GEOM.waterY + 20);
      for (const s of lvl.surfaces) expect(lowest(s), `L${lvl.number} ${s.role}`).toBeGreaterThan(RING_GEOM.waterY + 10);
    }
  });

  it('marks every cove see-through and no other piece, in a level alone and joined into Endless', () => {
    // A cove by its make: a quarter turn about a level axis that begins as a wall and curls up and over the line.
    const isCove = (s: Surface): boolean =>
      s.kind === 'arc' && s.role === 'curve' && Math.abs(s.axis[1]) < 1e-9 && Math.abs(s.e0[1]) < 1e-9 &&
      Math.abs(s.sweep - Math.PI / 2) < 1e-9 && cross3(s.axis, s.e0)[1] > 0.99;
    const counts = [course, getEndlessCourse('gauntlet')].map((levels) => {
      let coves = 0;
      for (const lvl of levels) {
        for (const s of lvl.surfaces) {
          expect(s.kind === 'arc' && s.glass === true, `L${lvl.number} ${s.role}`).toBe(isCove(s));
          if (isCove(s)) coves++;
        }
      }
      return coves;
    });
    expect(counts[0]).toBeGreaterThan(4);
    expect(counts[1]).toBe(counts[0]);
  });

  it('opens level 19 with a ramp straight off its pad and a column of rings over it, so its long way down starts from a pad no higher than any other', () => {
    const lvl = course[18];
    // The pad stands where Endless puts every level's: at the first level's height.
    expect(lvl.startPlatform.surfaceY).toBe(course[0].startPlatform.surfaceY);
    // The ramp's run-in is the pad's deck carried on: it begins at the pad's front edge, at its height.
    const runIn = lvl.surfaces[0];
    expect(runIn.kind === 'quad' && runIn.role === 'floor').toBe(true);
    if (runIn.kind !== 'quad') return;
    expect(runIn.center[1]).toBeCloseTo(lvl.startPlatform.surfaceY, 6);
    expect(runIn.center[2] - runIn.halfU).toBeCloseTo(lvl.startPlatform.center[2] + lvl.startPlatform.halfLength, 6);
    const ramp = lvl.surfaces[1];
    expect(ramp.kind === 'arc' && ramp.role === 'ramp' && ramp.sweep * DEG > 78).toBe(true);
    // The column over it climbs: its rings stand one over the other, well over the pad.
    expect(lvl.rings[0].center[1]).toBeGreaterThan(lvl.startPlatform.surfaceY + 30);
    expect(lvl.rings[1].center[1]).toBeGreaterThan(lvl.rings[0].center[1] + 30);
    // A car driven off the pad and up the ramp, the stick left alone, goes through both: boosting all the way, or only once it is in the air.
    for (const boostOnGround of [false, true]) {
      const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: 19 });
      const off: number[] = [];
      for (let tick = 0; tick < 120 * 8 && off.length < 2; tick++) {
        sim.stepTick({ ...GAS, boost: boostOnGround || (!sim.state.grounded && tick > 60) ? 1 : 0 });
        for (const ev of sim.drainEvents()) if (ev.type === 'ring_pass') off.push(ev.centerDist / lvl.rings[ev.ringIndex].radius);
      }
      expect(off.length, `boost on the ground ${boostOnGround}`).toBe(2);
      for (const k of off) expect(k, `boost on the ground ${boostOnGround}`).toBeLessThan(0.6);
    }
  });
});

describe('Jumps and landings on the new faces', () => {
  const wall = slab('wall', [0, 100, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]);
  const pad = { kind: 'start' as const, center: [0, 10, 0] as Vec3, surfaceY: 10, halfWidth: 500, halfLength: 5000, yawDeg: 0 };

  /** Speed away from the wall half a second after a jump held for `holdTicks`. */
  const wallJump = (holdTicks: number) => {
    const car = makeFlightState([FLIGHT.carRestHeight, 100, 0], [0, 0, 30], qFromUpForward([1, 0, 0], [0, 0, 1]), true);
    car.contact = wall;
    const model = new RocketFlightModel();
    for (let i = 0; i < 20; i++) model.step(car, GAS, [], DT, [wall]);
    for (let i = 0; i < 60; i++) model.step(car, { ...GAS, jump: i < holdTicks }, [], DT, [wall]);
    return car.vel[0];
  };

  it('jumps off a wall by the floor rule: a tap is a short jump, a hold a long one', () => {
    const tap = wallJump(2), hold = wallJump(30);
    expect(tap).toBeGreaterThan(8);
    expect(hold).toBeGreaterThan(tap * 1.6);
    // The same two pushes as off a pad: the first impulse, then the hold for up to 0.2 s. Off a wall
    // the sticky force is three times a floor's, 975 UU/s² (`_UpdateWheels`), for the 4 ticks the
    // wheels still reach it: RocketSim's wall jump loses 32.5 UU/s to it.
    const pushes = (ticks: number) => 875 / 3 + 1460 * ticks * DT - 975 * 4 * DT;
    expect(tap / RL_SCALE).toBeCloseTo(pushes(3), 0);
    expect(hold / RL_SCALE).toBeCloseTo(pushes(24), 0);
  });

  /** A car beside the wall, leaning `lean` degrees off square, its lowest point `gap` UU off it, moving in at `closing` UU/s. */
  const beside = (lean: number, gap: number, closing: number, input: FlightInput = NEUTRAL, ticks = 90) => {
    const q = qFromUpForward([Math.cos(lean / DEG), Math.sin(lean / DEG), 0], [0, 0, 1]);
    const car = makeFlightState([reachToward(q, [1, 0, 0]) + gap * RL_SCALE, 100, 0], [-closing * RL_SCALE, 0, 35], q);
    const at = run(car, input, [wall], ticks, (s) => s.contact === wall);
    return { car, sec: at < 0 ? Infinity : (at + 1) * DT };
  };

  it('catches the car within its wheels\' reach, 11 UU, without it moving in; past that it does not', () => {
    // RocketSim: gliding along a wall, wheels up to 11 UU off it, the car is on it at once.
    for (const gap of [0, 4, 8, 10]) expect(beside(0, gap, 0).sec).toBeLessThan(0.02);
    expect(beside(0, 14, 0).sec).toBe(Infinity);
    // Drawn in from there to its resting height, not moved to it.
    const { car } = beside(0, 10, 0);
    expect(car.contactDist).toBeGreaterThan(FLIGHT.carRestHeight + 8 * RL_SCALE);
    run(car, GAS, [wall], 30);
    expect(car.contactDist).toBe(FLIGHT.carRestHeight);
  });

  it('lets go of a car on its way off faster than the pull can stop', () => {
    // RocketSim, square to the wall at its resting height: caught at 100 UU/s, gone at 200.
    expect(beside(0, 0.5, -100).sec).toBeLessThan(0.05);
    expect(beside(0, 0.5, -200).sec).toBe(Infinity);
  });

  it('pulls a leaning car onto its wheels up to 75° off square, and the roof and sides past that still bounce', () => {
    // RocketSim without throttle: 30° 0.24 s and 55° 0.34 s gliding; 75° 0.34 s closing at 300 UU/s; 80° never.
    expect(Math.abs(beside(30, 3, 0).sec - 0.24)).toBeLessThan(0.05);
    expect(Math.abs(beside(55, 1, 0).sec - 0.34)).toBeLessThan(0.05);
    expect(Math.abs(beside(65, 3, 300).sec - 0.2)).toBeLessThan(0.05);
    expect(Math.abs(beside(74, 3, 300).sec - 0.34)).toBeLessThan(0.08);
    expect(beside(80, 3, 300).sec).toBe(Infinity);
    // Throttle adds the auto-roll (RocketSim: 45° in 0.23 s against 0.33 without).
    expect(beside(45, 3, 0, GAS).sec).toBeLessThan(beside(45, 3, 0).sec - 0.04);
  });

  it('stays on a wall without throttle and slides down it', () => {
    const car = makeFlightState([FLIGHT.carRestHeight, 100, 0], [0, 0, 0], qFromUpForward([1, 0, 0], [0, 0, 1]), true);
    car.contact = wall;
    run(car, NEUTRAL, [wall], 60);
    expect(car.contact).toBe(wall);
    // RocketSim: 294 UU/s down after half a second.
    expect(Math.abs(-car.vel[1] / RL_SCALE - 294)).toBeLessThan(25);
  });

  it('does not take the car back on the ticks after a jump off it', () => {
    const car = makeFlightState([FLIGHT.carRestHeight, 100, 0], [0, 0, 30], qFromUpForward([1, 0, 0], [0, 0, 1]), true);
    car.contact = wall;
    run(car, { ...GAS, jump: true }, [wall], 1);
    expect(run(car, GAS, [wall], 60, (s) => s.grounded)).toBe(-1);
  });

  it('wavedash: a flip just before the wheels touch keeps its push on the ground', () => {
    const model = new RocketFlightModel();
    const car = makeFlightState([0, 10 + FLIGHT.carRestHeight, -4000], [0, 0, 30], [0, 0, 0, 1], true);
    let dodged = -1, speedBefore = 0;
    for (let i = 0; i < 300 && !(dodged >= 0 && car.grounded); i++) {
      const inp: FlightInput = { ...GAS };
      const height = car.pos[1] - (10 + FLIGHT.carRestHeight);
      if (i === 10 || i === 11) inp.jump = true;
      else if (!car.grounded && dodged < 0) {
        // Nose up a little on the way, then the flip forward just above the pad.
        inp.pitch = i < 30 ? 1 : 0;
        if (car.vel[1] < 0 && height < 0.5) { speedBefore = car.vel[2]; inp.pitch = -1; inp.jump = true; dodged = i; }
      }
      model.step(car, inp, [pad], DT, []);
    }
    expect(dodged).toBeGreaterThan(0);
    expect(car.grounded).toBe(true);
    // The flip's 500 uu/s is in the speed and the landing leaves it there.
    expect(car.vel[2] - speedBefore).toBeGreaterThan(FLIGHT.dodgeImpulse * 0.9);
    for (let i = 0; i < 30; i++) model.step(car, GAS, [pad], DT, []);
    expect(car.vel[2] - speedBefore).toBeGreaterThan(FLIGHT.dodgeImpulse * 0.9);
  });
});

describe('Powerslide: the same tyres on a pad, a wall and a ceiling', () => {
  const faces: Record<string, { surface: Surface; up: Vec3 }> = {
    floor: { surface: slab('floor', [0, 100, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]), up: [0, 1, 0] },
    wall: { surface: slab('wall', [0, 100, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]), up: [1, 0, 0] },
    ceiling: { surface: slab('ceiling', [0, 100, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0]), up: [0, -1, 0] },
  };
  const V = 1414 * RL_SCALE;
  /** Degrees between where the car points and where it goes, and its speed in UU/s. */
  const slide = (face: string, held: number, sec: number) => {
    const { surface, up } = faces[face];
    const at: Vec3 = [up[0] * FLIGHT.carRestHeight, 100 + up[1] * FLIGHT.carRestHeight, 0];
    const car = makeFlightState(at, [0, 0, V], qFromUpForward(up, [0, 0, 1]), true);
    car.contact = surface;
    const model = new RocketFlightModel();
    for (let i = 0; i < Math.round(sec / DT); i++) model.step(car, { ...GAS, steer: 1, handbrake: i * DT < held - 1e-6 ? 1 : 0 }, [], DT, [surface]);
    const speed = Math.hypot(...car.vel);
    return { car, surface, slip: Math.acos(Math.min(1, dot3(car.vel, qRotate(stateQuat(car.rot), [0, 0, 1])) / speed)) * DEG, speed: speed / RL_SCALE };
  };

  it.each([
    // face, after (s), RocketSim: slip (degrees), speed (UU/s) with no handbrake
    ['floor', 0.5, 3.9, 1361],
    ['wall', 0.5, 5.1, 1215],
    ['ceiling', 0.2, 5.7, 1401],
  ])('%s, without handbrake: grips as in RocketSim', (face, sec, slip, speed) => {
    const got = slide(face, 0, sec);
    expect(got.car.contact).toBe(got.surface);
    expect(Math.abs(got.slip - slip)).toBeLessThan(3);
    expect(Math.abs(got.speed - speed)).toBeLessThan(25);
  });

  it.each([
    // face, after (s), min full-powerslide slip (deg), min full-powerslide speed (UU/s)
    ['floor', 0.5, 65, 1250],
    ['wall', 0.5, 75, 1180],
    ['ceiling', 0.2, 10, 1370],
  ])('%s, holding handbrake: breaks loose wider while keeping momentum', (face, sec, minSlip, minSpeed) => {
    const tap = slide(face, 0.15, sec);
    const held = slide(face, 1, sec);
    expect(tap.car.contact).toBe(tap.surface);
    expect(held.car.contact).toBe(held.surface);
    // Releasing after a short tap lets lateral grip catch back up cleanly.
    expect(tap.slip).toBeLessThan(15);
    expect(held.slip).toBeGreaterThan(minSlip);
    expect(held.speed).toBeGreaterThan(minSpeed);
  });

  it.each([
    // face, handbrake, expected speed left along travel 0.25 s after touching
    ['floor', 1, 1150, null], ['floor', 0, null, 192], ['wall', 1, 1150, null], ['wall', 0, null, 344],
  ])('%s, coming down square across its travel with the handbrake at %i: keeps momentum when sliding and grips without it', (face, handbrake, minSlide, exactGrip) => {
    const { surface, up } = faces[face];
    const right: Vec3 = face === 'floor' ? [1, 0, 0] : [0, 1, 0];
    const gap = FLIGHT.carRestHeight + 43 * RL_SCALE;
    const car = makeFlightState([up[0] * gap, 100 + up[1] * gap, 0], [up[0] * -300 * RL_SCALE, up[1] * -300 * RL_SCALE, 1400 * RL_SCALE], qFromUpForward(up, right));
    const held: FlightInput = { ...GAS, handbrake };
    expect(run(car, held, [surface], 60, (s) => s.contact === surface)).toBeGreaterThan(0);
    // No tick takes the sideways speed at once.
    const model = new RocketFlightModel();
    for (let i = 0; i < 30; i++) {
      const before = car.vel[2];
      model.step(car, held, [], DT, [surface]);
      expect((before - car.vel[2]) / RL_SCALE).toBeLessThan(65);
    }
    const left = car.vel[2] / RL_SCALE;
    if (minSlide !== null) expect(left).toBeGreaterThan(minSlide);
    if (exactGrip !== null) expect(Math.abs(left - exactGrip)).toBeLessThan(70);
  });
});

describe('Ramp lips', () => {
  it('no ramp of the course adds a kick, whatever the speed and wherever the car goes off it', () => {
    const model = new RocketFlightModel();
    let left = 0;
    for (const level of getRingsCourse('gauntlet')) for (const ramp of level.surfaces) {
      if (ramp.kind !== 'arc' || ramp.role !== 'ramp') continue;
      for (const speed of [30, 50, 81]) for (const steer of [-0.3, 0, 0.3]) for (const side of [-0.6, 0, 0.6]) {
        const n = ramp.e0.map((k) => -k) as Vec3;
        const ahead = cross3(ramp.axis, ramp.e0);
        const pos = ramp.origin.map((k, i) => k + ramp.e0[i] * (ramp.radius - FLIGHT.carRestHeight) + ahead[i] * 0.5 + ramp.axis[i] * side * ramp.halfLen) as Vec3;
        const car = makeFlightState(pos, ahead.map((k) => k * speed) as Vec3, qFromUpForward(n, ahead), true);
        car.contact = ramp;
        if (run(car, { ...GAS, steer }, [ramp], 240, (s) => s.contact === null) < 0) continue;
        left++;
        for (let i = 0; i < 30; i++) {
          const up = car.vel[1];
          model.step(car, NEUTRAL, [], DT, [ramp]);
          expect(car.lastAction).not.toBe('bounce');
          expect(car.vel[1]).toBeLessThan(up);
        }
      }
    }
    expect(left).toBeGreaterThan(50);
  });
});

describe('The column: a row of rings over a ramp that climbs to nearly upright', () => {
  /** Drives off the pad before the ramp with the stick left alone, and gives how far off centre each ring was passed. */
  const climb = (number: number, boostOnGround: boolean): number[] => {
    const level = getRingsCourse('gauntlet')[number - 1];
    const pad = level.platforms.find((p) => p.kind === 'break')!;
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', startLevel: number });
    sim.stepTick(GAS);
    sim.checkpoint = { level: number, pad, ringIndex: 8 };
    sim.triggerReset('manual');
    for (let i = 0; i < 900 && sim.phase !== 'ready'; i++) sim.stepTick(NEUTRAL);
    sim.drainEvents();
    const off: number[] = [];
    for (let tick = 0; tick < 120 * 12 && off.length < 3; tick++) {
      sim.stepTick({ ...GAS, boost: boostOnGround || !sim.state.grounded ? 1 : 0 });
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'ring_pass') off.push(ev.centerDist / level.rings[ev.ringIndex].radius);
        if (ev.type === 'reset') return off;
      }
    }
    return off;
  };
  // A column stands in the middle of a level, after a pad (level 19's opening ramp is as steep, off the start pad: it has its own test).
  const steep = (l: { surfaces: readonly Surface[] }) => l.surfaces.some((s, i) => i > 1 && s.kind === 'arc' && s.role === 'ramp' && s.sweep * DEG > 78);

  it('is in three levels, and a car driven straight up the ramp under boost goes through the whole row near the middle', () => {
    const levels = getRingsCourse('gauntlet').filter(steep).map((l) => l.number);
    expect(levels).toEqual([15, 17, 20]);
    for (const number of levels) for (const boostOnGround of [false, true]) {
      const off = climb(number, boostOnGround);
      expect(off.length, `L${number} boost on the ground ${boostOnGround}`).toBe(3);
      for (const k of off) expect(k, `L${number} boost on the ground ${boostOnGround}`).toBeLessThan(0.5);
    }
  });

  it('stands the row on one line that leans the way the ramp lets go, each ring square to it', () => {
    for (const level of getRingsCourse('gauntlet').filter(steep)) {
      const [a, b, c] = level.rings.slice(8, 11);
      const step1 = [0, 1, 2].map((i) => b.center[i] - a.center[i]) as Vec3;
      const step2 = [0, 1, 2].map((i) => c.center[i] - b.center[i]) as Vec3;
      const len1 = Math.hypot(...step1), len2 = Math.hypot(...step2);
      // one line: the second step turns less than 3° from the first
      expect(Math.acos(dot3(step1, step2) / (len1 * len2)) * DEG).toBeLessThan(3);
      // it climbs, and leans forward 10° to 20°
      const lean = Math.acos(step1[1] / len1) * DEG;
      expect(lean).toBeGreaterThan(10);
      expect(lean).toBeLessThan(20);
      // each ring faces along the row
      for (const ring of [a, b, c]) expect(Math.acos(dot3(ring.normal, step1) / len1) * DEG).toBeLessThan(6);
    }
  });
});

describe('Wavedash: one rule for a pad, a wall and a curve', () => {
  const pad = { kind: 'start' as const, center: [0, 0, 0] as Vec3, surfaceY: 0, halfWidth: 500, halfLength: 5000, yawDeg: 0 };
  const wall = slab('wall', [0, 0, 0], [0, 0, 1], [0, 1, 0], [1, 0, 0]);
  const curve: Surface = { kind: 'arc', role: 'curve', drivable: true, origin: [0, 40, 0], axis: [-1, 0, 0], e0: [0, -1, 0], radius: 40, sweep: Math.PI / 2, halfLen: 100 };
  const at = 30 / DEG; // where on the curve
  const faces: Record<string, { foot: Vec3; n: Vec3; ahead: Vec3; gap: number; closing: number; speed: number }> = {
    pad: { foot: [0, 0, 0], n: [0, 1, 0], ahead: [0, 0, 1], gap: 95.92, closing: 254.6, speed: 1000 },
    wall: { foot: [0, 0, 0], n: [1, 0, 0], ahead: [0, 0, 1], gap: 95.92, closing: 254.6, speed: 1000 },
    curve: { foot: [0, 40 - 40 * Math.cos(at), 40 * Math.sin(at)], n: [0, Math.cos(at), -Math.sin(at)], ahead: [0, Math.sin(at), Math.cos(at)], gap: 60, closing: 150, speed: 900 },
  };

  /** Nose `tilt` degrees up off the face, a dodge on tick `dodge`: ticks from it to the ground (Infinity when thrown off) and the speed half a second on. */
  const dash = (face: string, tilt: number, dodge: number, way: 'front' | 'side') => {
    const f = faces[face];
    const c = Math.cos(tilt / DEG), s = Math.sin(tilt / DEG);
    const mix = (a: Vec3, x: number, b: Vec3, y: number) => a.map((v, i) => v * x + b[i] * y) as Vec3;
    const up = mix(f.n, c, f.ahead, -s);
    // RocketSim's pivot is `gap` out; this game's car rides lower on its wheels, along its own up.
    const pos = mix(mix(f.foot, 1, f.n, f.gap * RL_SCALE), 1, up, FLIGHT.carRestHeight - 17 * RL_SCALE);
    const car = makeFlightState(pos, mix(f.ahead, f.speed * RL_SCALE, f.n, -f.closing * RL_SCALE), qFromUpForward(up, mix(f.ahead, c, f.n, s)));
    const model = new RocketFlightModel();
    let down = Infinity;
    for (let i = 0; i < dodge + 41 || i < dodge + down + 60; i++) {
      const press = i === dodge;
      model.step(car, press ? { ...NEUTRAL, jump: true, ...(way === 'front' ? { pitch: -1 } : { roll: 1 }) } : NEUTRAL, face === 'pad' ? [pad] : [], DT, face === 'pad' ? [] : [face === 'wall' ? wall : curve]);
      if (down === Infinity && i >= dodge && car.grounded) down = i - dodge;
      if (down === Infinity && i >= dodge + 40) break;
    }
    return { down, speed: dot3(car.vel, f.ahead) / RL_SCALE };
  };

  // Ticks from the dodge to three wheels down (Infinity: thrown off), and the speed along the face
  // half a second later (RocketSim's dodge impulse plus the wavedash surface burst `FLIGHT.wavedashBonus`).
  const dashBonusUU = FLIGHT.wavedashBonus / RL_SCALE;
  it.each<[string, number, number, 'front' | 'side', number, number]>([
    ['pad', 15, 16, 'front', Infinity, 0], ['pad', 15, 20, 'front', 6, 1231 + dashBonusUU], ['pad', 15, 23, 'front', 5, 1227 + dashBonusUU], ['pad', 15, 26, 'front', 3, 1224 + dashBonusUU], ['pad', 15, 28, 'front', 1, 1224 + dashBonusUU],
    ['pad', 30, 21, 'front', 9, 1218 + dashBonusUU], ['pad', 30, 25, 'front', 7, 1213 + dashBonusUU], ['pad', 30, 28, 'front', 5, 1211 + dashBonusUU], ['pad', 30, 31, 'front', 3, 1209 + dashBonusUU],
    ['wall', 15, 24, 'front', Infinity, 0], ['wall', 15, 28, 'front', 7, 1453 + dashBonusUU], ['wall', 15, 31, 'front', 6, 1457 + dashBonusUU], ['wall', 15, 34, 'front', 3, 1467 + dashBonusUU], ['wall', 15, 36, 'front', 2, 1472 + dashBonusUU],
    ['wall', 30, 30, 'front', Infinity, 0], ['wall', 30, 34, 'front', Infinity, 0], ['wall', 30, 37, 'front', Infinity, 0], ['wall', 30, 40, 'front', 3, 1458 + dashBonusUU], ['wall', 30, 42, 'front', 1, 1480 + dashBonusUU],
  ])('%s, nose %i° up, dodge on tick %i (%s): %f ticks to the ground', (face, tilt, tick, way, down, speed) => {
    const got = dash(face, tilt, tick, way);
    if (down === Infinity) { expect(got.down).toBe(Infinity); return; }
    expect(Math.abs(got.down - down)).toBeLessThanOrEqual(2);
    expect(Math.abs(got.speed - speed)).toBeLessThan(35);
  });

  it.each<[string, number, number[], 'front' | 'side', number[]]>([
    // face, tilt, ticks of the dodge, way, RocketSim's ticks to the ground
    ['curve', 15, [6, 10, 13, 16, 18], 'front', [7, 5, 4, 2, 1]],
    ['curve', 30, [10, 14, 17, 20, 22], 'front', [6, 5, 4, 2, 1]],
    ['curve', 15, [6, 13, 16, 18], 'side', [Infinity, 5, 3, 1]],
    ['curve', 30, [10, 17, 20, 22], 'side', [Infinity, 6, 3, 1]],
    // Toward the wall a side dodge is caught at any moment.
    ['wall', 30, [24, 30, 34, 37, 40, 42], 'side', [8, 7, 5, 4, 2, 1]],
  ])('%s, nose %i° up, dodges on ticks %j (%s): on the ground in RocketSim\'s ticks', (face, tilt, ticks, way, downs) => {
    ticks.forEach((tick, i) => {
      const { down } = dash(face, tilt, tick, way);
      if (downs[i] === Infinity) expect(down).toBe(Infinity);
      else expect(Math.abs(down - downs[i])).toBeLessThanOrEqual(3);
    });
  });
});
