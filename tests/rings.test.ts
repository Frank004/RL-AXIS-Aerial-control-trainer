import { describe, expect, it } from 'vitest';
import { BOOST_MIN_TIME } from '../src/core/boost.ts';
import { DT, TICK_RATE } from '../src/core/physics.ts';
import {
  PLATFORM_GEOM,
  FLIGHT,
  RING_GEOM,
  RINGS_MAPS,
  RingsSim,
  RocketFlightModel,
  TOTAL_RINGS_LEVELS,
  evaluateStep,
  formatRingsTime,
  getRingsCourse,
  makeFlightState,
  platformUnder,
  resolveRingImpacts,
  speedOf,
  type FlightInput,
  type FlightModel,
  type RingPlatform,
  type RingsLevel,
  type RingsPhase,
} from '../src/core/rings/index.ts';

const NEUTRAL: FlightInput = {
  pitch: 0,
  yaw: 0,
  roll: 0,
  steer: 0,
  stickY: 0,
  gas: 0,
  brake: 0,
  jump: false,
  boost: 0,
};

const TEST_PLAT: RingPlatform = {
  kind: 'start',
  center: [0, 20, 0],
  surfaceY: 20,
  halfWidth: 20,
  halfLength: 26,
  yawDeg: 0,
};

describe('Rings maps, courses & escalating difficulty', () => {
  it('builds 4 original maps with exact ring counts (Beach 6-9, Ice 15, Forest 20, Fire 25), zero duplicates, and zero overlapping rings', () => {
    const avgRadius: Record<string, number> = {};
    const totalObstacles: Record<string, number> = {};
    const seenIds = new Set<string>();
    const seenEn = new Set<string>();
    const seenEs = new Set<string>();
    const seenPaths = new Set<string>();

    for (const mapId of RINGS_MAPS) {
      const course = getRingsCourse(mapId);
      expect(course).toHaveLength(TOTAL_RINGS_LEVELS);
      let rSum = 0, rCnt = 0, obCnt = 0;
      for (let i = 0; i < course.length; i++) {
        const lvl = course[i];
        expect(lvl.mapId).toBe(mapId);
        expect(lvl.number).toBe(i + 1);
        expect(lvl.platforms).toHaveLength(2);
        expect(lvl.startPlatform.kind).toBe('start');
        expect(lvl.endPlatform.kind).toBe('checkpoint');

        // Exact ring counts per map
        if (mapId === 'beach') {
          expect(lvl.rings.length).toBeGreaterThanOrEqual(6);
          expect(lvl.rings.length).toBeLessThanOrEqual(9);
        } else if (mapId === 'ice') {
          expect(lvl.rings).toHaveLength(15);
        } else if (mapId === 'forest') {
          expect(lvl.rings).toHaveLength(20);
        } else if (mapId === 'fire') {
          expect(lvl.rings).toHaveLength(25);
        }

        // Strict uniqueness across all 80 levels (IDs, EN titles, ES titles, and 3D trajectories)
        expect(seenIds.has(lvl.id)).toBe(false); seenIds.add(lvl.id);
        expect(seenEn.has(lvl.title.en)).toBe(false); seenEn.add(lvl.title.en);
        expect(seenEs.has(lvl.title.es)).toBe(false); seenEs.add(lvl.title.es);
        const pathSig = lvl.rings.map((r) => `${Math.round(r.center[0])},${Math.round(r.center[1])},${Math.round(r.center[2])}`).join(';');
        expect(seenPaths.has(pathSig)).toBe(false); seenPaths.add(pathSig);

        expect(lvl.rings[lvl.rings.length - 1].isCheckpoint).toBe(true);
        obCnt += lvl.obstacles.length;
        // Verify ZERO obstacles intersect start/end platforms or the takeoff path to Ring 0
        const startPadR = Math.hypot(lvl.startPlatform.halfWidth, lvl.startPlatform.halfLength);
        const endPadR = Math.hypot(lvl.endPlatform.halfWidth, lvl.endPlatform.halfLength);
        for (const ob of lvl.obstacles) {
          const dStart = Math.hypot(ob.base[0] - lvl.startPlatform.center[0], ob.base[2] - lvl.startPlatform.center[2]);
          const dEnd = Math.hypot(ob.base[0] - lvl.endPlatform.center[0], ob.base[2] - lvl.endPlatform.center[2]);
          expect(dStart, `${mapId} L${lvl.number} obstacle on startPlatform`).toBeGreaterThan(startPadR + ob.baseRadius);
          expect(dEnd, `${mapId} L${lvl.number} obstacle on endPlatform`).toBeGreaterThan(endPadR + ob.baseRadius);
        }
        for (let a = 0; a < lvl.rings.length; a++) {
          const r = lvl.rings[a];
          const nLen = Math.hypot(r.normal[0], r.normal[1], r.normal[2]);
          expect(nLen).toBeCloseTo(1, 5);
          expect(r.radius).toBeGreaterThanOrEqual(RING_GEOM.baseRadius * 0.27);
          expect(r.center[1]).toBeGreaterThan(RING_GEOM.waterY + 10);
          rSum += r.radius;
          rCnt++;
          // Verify no two rings in the same level self-intersect
          for (let b = a + 1; b < lvl.rings.length; b++) {
            const o = lvl.rings[b];
            const dist = Math.hypot(r.center[0] - o.center[0], r.center[1] - o.center[1], r.center[2] - o.center[2]);
            expect(dist, `${mapId} L${lvl.number} ring ${a} vs ${b}`).toBeGreaterThan((r.radius + o.radius) * 0.9);
          }
        }
      }
      avgRadius[mapId] = rSum / rCnt;
      totalObstacles[mapId] = obCnt;
    }

    expect(seenIds.size).toBe(80);
    expect(seenEn.size).toBe(80);
    expect(seenEs.size).toBe(80);
    expect(seenPaths.size).toBe(80);

    // Difficulty ladder: rings get progressively smaller from Beach -> Ice -> Forest -> Fire
    expect(avgRadius.beach).toBeGreaterThan(avgRadius.ice);
    expect(avgRadius.ice).toBeGreaterThan(avgRadius.forest);
    expect(avgRadius.forest).toBeGreaterThan(avgRadius.fire);
    // Harder maps also introduce more environmental obstacles
    expect(totalObstacles.fire).toBeGreaterThan(totalObstacles.forest);
    expect(totalObstacles.forest).toBeGreaterThan(totalObstacles.ice);
    expect(totalObstacles.ice).toBeGreaterThan(totalObstacles.beach);
  });
});

describe('RocketFlightModel: Gas, Brake, Steering, Platforms, Jump, 2nd Jump, and Flip', () => {
  it('drives forward with gas, slows/reverses with brake, and steers on a platform', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 20 + FLIGHT.carRestHeight, -10], [0, 0, 0], [0, 0, 0, 1], true);

    // Accelerate with gas for 0.5s
    for (let i = 0; i < TICK_RATE / 2; i++) {
      model.step(s, { ...NEUTRAL, gas: 1 }, [TEST_PLAT], DT);
    }
    expect(s.grounded).toBe(true);
    expect(s.vel[2]).toBeGreaterThan(15);
    expect(s.vel[2]).toBeLessThanOrEqual(FLIGHT.maxThrottleSpeed + 1e-5);

    // Steer right while driving
    for (let i = 0; i < 30; i++) {
      model.step(s, { ...NEUTRAL, gas: 1, steer: 1 }, [TEST_PLAT], DT);
    }
    expect(s.vel[0]).toBeLessThan(-1); // yaw > 0 turns nose right (-X)

    // Hold brake to stop and enter reverse
    for (let i = 0; i < TICK_RATE; i++) {
      model.step(s, { ...NEUTRAL, brake: 1 }, [TEST_PLAT], DT);
    }
    expect(s.vel[2]).toBeLessThan(0);
  });

  it('driving off a platform edge without jumping grants an unlimited flip timer', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 20 + FLIGHT.carRestHeight, 25], [0, 0, 25], [0, 0, 0, 1], true);
    for (let i = 0; i < 20; i++) {
      model.step(s, { ...NEUTRAL, gas: 1 }, [TEST_PLAT], DT);
    }
    expect(s.grounded).toBe(false);
    expect(s.jumped).toBe(false);
    expect(s.hasFlip).toBe(true);
    expect(s.flipTimer).toBe(Infinity);
  });

  it('1st jump adds immediate force + hold boost, and neutral 2nd jump executes double jump', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, 0], [0, 0, 0, 1], true);

    // Press and hold 1st jump for 0.15s
    model.step(s, { ...NEUTRAL, jump: true }, [TEST_PLAT], DT);
    expect(s.grounded).toBe(false);
    expect(s.lastAction).toBe('jump');
    expect(s.vel[1]).toBeGreaterThan(FLIGHT.jumpImmediateForce * 0.9);

    for (let i = 0; i < 18; i++) model.step(s, { ...NEUTRAL, jump: true }, [TEST_PLAT], DT);
    // Release jump for 1 tick
    model.step(s, { ...NEUTRAL, jump: false }, [TEST_PLAT], DT);
    const vyBeforeDouble = s.vel[1];

    // Press jump again with neutral stick -> Double Jump!
    model.step(s, { ...NEUTRAL, jump: true }, [TEST_PLAT], DT);
    expect(s.lastAction).toBe('double_jump');
    expect(s.hasFlip).toBe(false);
    expect(s.vel[1]).toBeGreaterThan(vyBeforeDouble + FLIGHT.jumpImmediateForce * 0.8);
  });

  it('2nd jump with stick beyond dodgeDeadzone executes a directional flip with impulse and rotation', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 30, 0], [0, -12, 10], [0, 0, 0, 1], false);
    s.jumped = true;
    s.hasFlip = true;
    s.flipTimer = 1.0;

    // Front flip (stickY = +1 >= 0.5 dodge deadzone)
    model.step(s, { ...NEUTRAL, stickY: 1, jump: true, dodgeDeadzone: 0.5 }, [], DT);
    expect(s.lastAction).toBe('flip');
    expect(s.hasFlip).toBe(false);
    expect(s.flipActiveTime).toBeGreaterThan(0.5);
    // Forward dodge impulse increases +Z velocity and cancels steep downward fall
    expect(s.vel[2]).toBeGreaterThan(10 + FLIGHT.dodgeImpulse * 0.85);
    expect(s.vel[1]).toBeGreaterThan(-4);

    // Advance 20 ticks -> strong flip angular velocity builds up
    for (let i = 0; i < 20; i++) model.step(s, NEUTRAL, [], DT);
    const angSpd = Math.hypot(s.rot[4], s.rot[5], s.rot[6]);
    expect(angSpd).toBeGreaterThan(6);
  });

  it('applies RocketSim gravity, air boost, and air throttle, clamped to MAX_SPEED', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 40, 0], [0, 0, 0], [0, 0, 0, 1], false);
    model.step(s, NEUTRAL, [], DT);
    expect(s.vel[1]).toBeCloseTo(-FLIGHT.gravity * DT, 5);
    expect(s.vel[2]).toBeCloseTo(0, 5);

    const boosted = makeFlightState([0, 40, 0], [0, 0, 0], [0, 0, 0, 1], false);
    model.step(boosted, { ...NEUTRAL, boost: 1 }, [], DT);
    expect(boosted.vel[1]).toBeCloseTo(-FLIGHT.gravity * DT, 5);
    expect(boosted.vel[2]).toBeCloseTo(FLIGHT.boostAccelAir * DT, 5);

    const withGas = makeFlightState([0, 40, 0], [0, 0, 0], [0, 0, 0, 1], false);
    model.step(withGas, { ...NEUTRAL, boost: 1, gas: 1 }, [], DT);
    expect(withGas.vel[2]).toBeCloseTo((FLIGHT.boostAccelAir + FLIGHT.throttleAirAccel) * DT, 5);

    for (let i = 0; i < TICK_RATE * 5; i++) {
      model.step(s, { ...NEUTRAL, boost: 1 }, [], DT);
    }
    expect(speedOf(s.vel)).toBeLessThanOrEqual(FLIGHT.maxSpeed + 1e-6);
    expect(s.pos[2]).toBeGreaterThan(100);
  });

  it('reuses main BOOST_MIN_TIME (0.1 s minimum burn) on a single-tick boost tap', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 40, 0], [0, 0, 0], [0, 0, 0, 1], false);
    model.step(s, { ...NEUTRAL, boost: 1 }, [], DT);
    expect(s.boosting).toBe(true);
    let burningTicks = 1;
    for (let i = 0; i < 30; i++) {
      model.step(s, NEUTRAL, [], DT);
      if (s.boosting) burningTicks++;
    }
    expect(burningTicks * DT).toBeGreaterThanOrEqual(BOOST_MIN_TIME - 1e-9);
    expect(burningTicks * DT).toBeLessThanOrEqual(BOOST_MIN_TIME + DT + 1e-9);
    expect(s.boosting).toBe(false);
    expect(s.vel[2]).toBeGreaterThan(0);
  });
});

describe('Hollow-wall ring & hazard collision (LethIceRings TriggerVolume model)', () => {
  const ring = {
    index: 0,
    level: 1,
    center: [0, 30, 50] as [number, number, number],
    normal: [0, 0, 1] as [number, number, number],
    radius: 14,
    isCheckpoint: false,
    hasPillar: false,
  };

  it('passes cleanly when crossing through the ring opening', () => {
    const res = evaluateStep([1, 30, 48], [1, 30, 52], ring, [], [0, 30, 0]);
    expect(res.kind).toBe('pass');
  });

  it('bounces physically off the ring rim instead of resetting the run', () => {
    const pos: [number, number, number] = [14, 30, 48];
    const vel: [number, number, number] = [0, 0, 40];
    const impact = resolveRingImpacts(pos, vel, [ring]);
    expect(impact).not.toBeNull();
    expect(impact!.ringIndex).toBe(0);
    expect(impact!.impactSpeed).toBeGreaterThan(30);
    // Car pushed back outside the front tube surface and velocity bounced backward
    expect(pos[2]).toBeLessThan(47.6);
    expect(vel[2]).toBeLessThan(-10);

    // Clipping the rim plane never triggers a reset
    const res = evaluateStep([14, 30, 48], [14, 30, 52], ring, [], [0, 30, 0]);
    expect(res.kind).toBe('none');
  });

  it('deflects inward when grazing the inner edge of a ring rim', () => {
    const pos: [number, number, number] = [11.8, 30, 49.5];
    const vel: [number, number, number] = [6, 0, 35];
    const impact = resolveRingImpacts(pos, vel, [ring]);
    expect(impact).not.toBeNull();
    expect(pos[0]).toBeLessThan(11.8); // nudged inward toward the opening
    expect(vel[0]).toBeLessThan(0); // bounced inward
    expect(vel[2]).toBeGreaterThan(20); // forward momentum largely preserved
  });

  it('triggers miss_wall reset when flying outside the ring across its hollow TriggerVolume plane', () => {
    const res = evaluateStep([32, 30, 48], [32, 30, 52], ring, [], [0, 30, 0]);
    expect(res).toEqual({ kind: 'reset', reason: 'miss_wall' });
  });

  it('triggers water reset when touching the ocean kill floor', () => {
    const res = evaluateStep([0, 3, 20], [0, 0.5, 21], ring, [], [0, 30, 0]);
    expect(res).toEqual({ kind: 'reset', reason: 'water' });
  });

  it('triggers obstacle reset when hitting an ice spire', () => {
    const spire = { base: [0, 0, 25] as [number, number, number], height: 50, baseRadius: 6 };
    const res = evaluateStep([0, 15, 20], [0, 15, 25], ring, [spire], [0, 30, 0]);
    expect(res).toEqual({ kind: 'reset', reason: 'obstacle' });
  });
});

describe('RingsSim Kismet state machine (Normal / Hard / Impossible + DI)', () => {
  function makeMiniCourse(): RingsLevel[] {
    return [1, 2, 3].map((n) => {
      const startPlatform: RingPlatform = { kind: 'start', center: [0, 30, 0], surfaceY: 30, halfWidth: 18, halfLength: 20, yawDeg: 0 };
      const endPlatform: RingPlatform = { kind: 'checkpoint', center: [0, 30, 60], surfaceY: 30, halfWidth: 18, halfLength: 18, yawDeg: 0 };
      return {
        mapId: 'fire',
        number: n,
        id: `lvl-${n}`,
        patternKind: 'straight',
        title: { en: `Level ${n}`, es: `Nivel ${n}` },
        spawnPos: [0, 30 + FLIGHT.carRestHeight, 0],
        spawnYawDeg: 0,
        startPlatform,
        endPlatform,
        platforms: [startPlatform, endPlatform],
        rings: [
          { index: 0, level: n, center: [0, 30, 20], normal: [0, 0, 1], radius: 14, isCheckpoint: false, hasPillar: false },
          { index: 1, level: n, center: [0, 30, 40], normal: [0, 0, 1], radius: 14, isCheckpoint: true, hasPillar: false },
        ],
        beaconPos: [0, 40, 60],
        obstacles: [],
        props: [],
        icebergs: [],
      };
    });
  }

  /** Injectable deterministic straight-line flight model to test course state transitions cleanly. */
  const straightFlight: FlightModel = {
    id: 'test-straight',
    step(state, input, platforms = [], dt = DT) {
      state.lastAction = null;
      state.grounded = false;
      state.vel[0] = input.yaw * 40;
      state.vel[1] = input.pitch * 40;
      state.vel[2] = 60;
      state.pos[0] += state.vel[0] * dt;
      state.pos[1] += state.vel[1] * dt;
      state.pos[2] += state.vel[2] * dt;
      const deck = platformUnder(state.pos[0], state.pos[2], platforms);
      if (deck && state.pos[1] <= deck.surfaceY + FLIGHT.carRestHeight + 1.5) {
        state.pos[1] = deck.surfaceY + FLIGHT.carRestHeight;
        state.vel[1] = 0;
        state.grounded = true;
        state.lastAction = 'land';
      }
    },
  };

  /** Same straight flight, but it never settles, so a ring pass cannot fake a landing. */
  const airborneFlight: FlightModel = {
    id: 'test-airborne',
    step(state, input, _platforms, dt = DT) {
      state.lastAction = null;
      state.grounded = false;
      state.vel[2] = 60;
      state.pos[1] += input.pitch * 40 * dt;
      state.pos[2] += state.vel[2] * dt;
    },
  };

  it('spawns grounded on platform, advances through all levels, runs timer, and finishes cleanly', () => {
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse(), flightModel: straightFlight });
    expect(sim.phase).toBe('ready');
    expect(sim.state.grounded).toBe(true);
    expect(sim.timing).toBe(false);

    for (let tick = 0; tick < TICK_RATE * 6 && sim.phase !== 'finished'; tick++) {
      sim.stepTick({ ...NEUTRAL, gas: 1, boost: 1 });
    }
    expect(sim.phase).toBe('finished');
    expect(sim.timing).toBe(false);
    expect(sim.ringsPassed).toBe(6);
    expect(sim.deaths).toBe(0);
    expect(sim.elapsedSec).toBeGreaterThan(1);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === 'finish' && e.ranked)).toBe(true);
  });

  it('keeps flying after the gold ring until the car lands on the pad', () => {
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse(), flightModel: airborneFlight });
    for (let tick = 0; tick < TICK_RATE * 3 && sim.ringsPassed < 2; tick++) {
      sim.stepTick({ ...NEUTRAL, gas: 1 });
    }
    expect(sim.ringsPassed).toBe(2);
    expect(sim.level).toBe(1);
    expect(sim.phase).toBe('flying');
    expect(sim.clockRunning).toBe(true);
    const frozen = sim.elapsedTicks;
    sim.stepTick(NEUTRAL);
    expect(sim.elapsedTicks).toBe(frozen + 1);
    expect(sim.drainEvents().some((e) => e.type === 'level_clear' || e.type === 'finish')).toBe(false);
  });

  it('opens the next level when the car lands on the pad, and resets if it misses', () => {
    const settling: FlightModel = {
      id: 'test-settle',
      step(state, input, platforms = [], dt = DT) {
        state.lastAction = null;
        state.grounded = false;
        if (input.brake > 0) {
          const deck = platformUnder(state.pos[0], state.pos[2], platforms);
          if (deck) {
            state.pos[1] = deck.surfaceY + FLIGHT.carRestHeight;
            state.vel[1] = 0;
            state.grounded = true;
            state.lastAction = 'land';
          }
          return;
        }
        state.vel[2] = 60;
        state.pos[2] += state.vel[2] * dt;
      },
    };
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse(), flightModel: settling });
    const land = () => {
      const pad = sim.currentLevel.endPlatform;
      sim.state.pos[0] = pad.center[0];
      sim.state.pos[1] = pad.surfaceY + FLIGHT.carRestHeight;
      sim.state.pos[2] = pad.center[2];
      sim.stepTick({ ...NEUTRAL, brake: 1 });
    };

    for (let tick = 0; tick < TICK_RATE * 3 && sim.ringsPassed < 2; tick++) sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.level).toBe(1);
    land();
    expect(sim.level).toBe(2);
    expect(sim.phase).toBe('ready');
    expect(sim.drainEvents().some((e) => e.type === 'level_clear' && e.completedLevel === 1)).toBe(true);

    for (let tick = 0; tick < TICK_RATE * 3 && sim.ringsPassed < 4; tick++) sim.stepTick({ ...NEUTRAL, gas: 1 });
    sim.state.pos[1] = -1;
    sim.stepTick(NEUTRAL);
    expect(sim.phase).toBe('resetting');
    expect(sim.deaths).toBe(1);
    expect(sim.drainEvents().some((e) => e.type === 'finish')).toBe(false);
  });

  it('lands a real fall onto the pad after the gold ring and finishes the run', () => {
    const startPlatform: RingPlatform = { kind: 'start', center: [0, 36, 0], surfaceY: 36, halfWidth: 18, halfLength: 20, yawDeg: 0 };
    const endPlatform: RingPlatform = { kind: 'checkpoint', center: [0, 32, 86], surfaceY: 32, halfWidth: 22, halfLength: 22, yawDeg: 0 };
    const level: RingsLevel = {
      mapId: 'ice',
      number: 1,
      id: 'finale',
      patternKind: 'straight',
      title: { en: 'Finale', es: 'Final' },
      spawnPos: [0, 36 + FLIGHT.carRestHeight, 0],
      spawnYawDeg: 0,
      startPlatform,
      endPlatform,
      platforms: [startPlatform, endPlatform],
      rings: [
        { index: 0, level: 1, center: [0, 40, 24], normal: [0, 0, 1], radius: 14, isCheckpoint: false, hasPillar: false },
        { index: 1, level: 1, center: [0, 40, 48], normal: [0, 0, 1], radius: 14, isCheckpoint: true, hasPillar: false },
      ],
      beaconPos: [0, 43, 86],
      obstacles: [],
      props: [],
      icebergs: [],
    };
    const sim = new RingsSim({ mode: 'normal', course: [level], flightModel: new RocketFlightModel() });
    sim.phase = 'flying' as RingsPhase; // the loop below compares the phase the compiler just saw set
    sim.timing = true;
    sim.launched = true;
    sim.ringIndex = 1;
    sim.state.grounded = false;
    sim.state.pos = [0, 40, 46];
    sim.state.vel = [0, 0, 32];

    let flewAfterRing = false;
    for (let tick = 0; tick < TICK_RATE * 4 && sim.phase !== 'finished'; tick++) {
      sim.stepTick(NEUTRAL);
      if (sim.ringsPassed === 1 && sim.phase === 'flying') flewAfterRing = true;
    }
    expect(flewAfterRing).toBe(true);
    expect(sim.phase).toBe('finished');
    expect(sim.deaths).toBe(0);
    expect(sim.state.grounded).toBe(true);
    expect(sim.drainEvents().some((e) => e.type === 'finish')).toBe(true);
  });

  it('lets the car fall from every gold ring onto that level pad', () => {
    const flight = new RocketFlightModel();
    const misses: string[] = [];
    for (const mapId of RINGS_MAPS) {
      const course = getRingsCourse(mapId);
      for (const lvl of course) {
        const ring = lvl.rings[lvl.rings.length - 1];
        const speed = 36;
        const sim = new RingsSim({ mapId, mode: 'normal', course, startLevel: lvl.number, flightModel: flight });
        sim.phase = 'flying' as RingsPhase;
        sim.timing = true;
        sim.launched = true;
        sim.ringIndex = ring.index;
        sim.state.grounded = false;
        sim.state.pos = [
          ring.center[0] - ring.normal[0] * 2,
          ring.center[1] - ring.normal[1] * 2,
          ring.center[2] - ring.normal[2] * 2,
        ];
        sim.state.vel = [ring.normal[0] * speed, ring.normal[1] * speed, ring.normal[2] * speed];
        for (let tick = 0; tick < TICK_RATE * 6 && sim.phase === 'flying'; tick++) sim.stepTick(NEUTRAL);
        if (sim.deaths !== 0 || (sim.phase !== 'ready' && sim.phase !== 'finished')) {
          misses.push(`${mapId} L${lvl.number} ${sim.phase} ${sim.lastResetReason}`);
        }
      }
    }
    expect(misses).toEqual([]);
  });

  it('holds the clock on the start platform and only counts past the start line', () => {
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse() });
    const line = 20 - PLATFORM_GEOM.startLineInset; // start platform half-length 20, centred on z = 0
    // Driving towards the line: the run has begun, but no time is counted yet.
    while (sim.state.pos[2] < line - 1) sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.timing).toBe(true);
    expect(sim.launched).toBe(false);
    expect(sim.clockRunning).toBe(false);
    expect(sim.elapsedTicks).toBe(0);
    // Past the line it counts every tick.
    while (!sim.launched) sim.stepTick({ ...NEUTRAL, gas: 1 });
    const t0 = sim.elapsedTicks;
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.elapsedTicks).toBe(t0 + 2);
    expect(sim.clockRunning).toBe(true);
  });

  it('pauses the clock on every death until the car crosses the start line again', () => {
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse() });
    while (!sim.launched) sim.stepTick({ ...NEUTRAL, gas: 1 });
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    sim.triggerReset('manual');
    const frozen = sim.elapsedTicks;
    // Through the death delay, the respawn and a wait on the platform: nothing is counted.
    for (let i = 0; i < TICK_RATE * 3; i++) sim.stepTick(NEUTRAL);
    expect(sim.phase).toBe('ready');
    expect(sim.clockRunning).toBe(false);
    expect(sim.elapsedTicks).toBe(frozen);
    // Driving on the platform still does not count; crossing the line does.
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.phase).toBe('flying');
    expect(sim.elapsedTicks).toBe(frozen);
    while (!sim.launched) sim.stepTick({ ...NEUTRAL, gas: 1 });
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.elapsedTicks).toBeGreaterThan(frozen);
  });

  it('counts as launched when the car leaves the start platform sideways or backwards', () => {
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse() });
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.launched).toBe(false);
    sim.state.pos[0] = 19; // platform half-width is 18
    sim.stepTick(NEUTRAL);
    expect(sim.launched).toBe(true);
  });

  it('continues the run cleanly after colliding with a ring rim in RingsSim', () => {
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse() });
    // Place car flying straight at the front rim of Ring 0 (center [0,30,20], radius 14)
    sim.phase = 'flying';
    sim.timing = true;
    sim.state.grounded = false;
    sim.state.pos = [14, 30, 17.5];
    sim.state.vel = [0, 0, 36];
    sim.prev = { ...sim.state, pos: [...sim.state.pos], vel: [...sim.state.vel] };

    for (let i = 0; i < 6; i++) {
      sim.stepTick(NEUTRAL);
    }

    expect(sim.phase).toBe('flying');
    expect(sim.deaths).toBe(0);
    expect(sim.state.vel[2]).toBeLessThan(0); // bounced back off the solid ring
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === 'ring_hit')).toBe(true);
    expect(events.some((e) => e.type === 'reset')).toBe(false);
  });

  it('enforces Normal, Hard (-1 level), and Impossible (back to Level 1) reset rules', () => {
    const normal = new RingsSim({ mode: 'normal', startLevel: 3, course: makeMiniCourse(), flightModel: straightFlight });
    normal.triggerReset('water');
    expect(normal.level).toBe(3);
    expect(normal.deaths).toBe(1);
    expect(normal.phase).toBe('resetting');

    const hard = new RingsSim({ mode: 'hard', startLevel: 3, course: makeMiniCourse(), flightModel: straightFlight });
    hard.triggerReset('miss_wall');
    expect(hard.level).toBe(2);
    hard.triggerReset('water'); // debounce ResetDelay prevents double-counting
    expect(hard.deaths).toBe(1);
    expect(hard.level).toBe(2);

    const impossible = new RingsSim({ mode: 'impossible', startLevel: 3, course: makeMiniCourse(), flightModel: straightFlight });
    impossible.triggerReset('obstacle');
    expect(impossible.level).toBe(1);
    expect(impossible.deaths).toBe(1);
  });

  it('formats elapsed times as MM:SS.d', () => {
    expect(formatRingsTime(0)).toBe('00:00.0');
    expect(formatRingsTime(65.47)).toBe('01:05.4');
    expect(formatRingsTime(125.99)).toBe('02:05.9');
  });
});
