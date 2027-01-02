import { describe, expect, it } from 'vitest';
import { BOOST_MIN_TIME } from '../src/core/boost.ts';
import { DT, MAX_ANG_SPEED, TICK_RATE, stateQuat } from '../src/core/physics.ts';
import { DEG, angleBetweenDeg, pyrFromQ, qFromPYR, qRotate } from '../src/core/math.ts';
import {
  BOOST_TANK,
  PLATFORM_GEOM,
  FLIGHT,
  RING_GEOM,
  GENERATED_RINGS_MAPS,
  RINGS_MAPS,
  RingsSim,
  RocketFlightModel,
  TOTAL_RINGS_LEVELS,
  evaluateStep,
  formatRingsTime,
  getRingsCourse,
  makeFlightState,
  RL_SCALE,
  type FlightState,
  platformUnder,
  resolveRingImpacts,
  sideSpeed,
  stepSupersonic,
  speedOf,
  type FlightInput,
  type FlightModel,
  type RingPlatform,
  type RingsLevel,
  type RingsPhase,
  stretches,
} from '../src/core/rings/index.ts';
import { SPACE } from '../src/core/rings/gauntlet-builder.ts';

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
  it('builds 6 original maps with exact ring counts (Beach 6-9, Ice 15, Forest 20, Fire 25, Caves 30, Jungle 35), zero duplicates, zero overlapping rings, break pads & no poles on Caves/Jungle', () => {
    const avgRadius: Record<string, number> = {};
    const totalObstacles: Record<string, number> = {};
    const seenIds = new Set<string>();
    const seenEn = new Set<string>();
    const seenEs = new Set<string>();
    const seenPaths = new Set<string>();
    let jungleHangingObs = 0, jungleFloorObs = 0;
    let jungleHangingProps = 0, jungleFloorProps = 0;

    for (const mapId of GENERATED_RINGS_MAPS) {
      const course = getRingsCourse(mapId);
      expect(course).toHaveLength(TOTAL_RINGS_LEVELS);
      let rSum = 0, rCnt = 0, obCnt = 0;
      for (let i = 0; i < course.length; i++) {
        const lvl = course[i];
        expect(lvl.mapId).toBe(mapId);
        expect(lvl.number).toBe(i + 1);
        expect(lvl.startPlatform.kind).toBe('start');
        expect(lvl.endPlatform.kind).toBe('checkpoint');

        const breakPads = lvl.platforms.filter((p) => p.kind === 'break');
        if (mapId === 'caves' || mapId === 'jungle') {
          expect(breakPads.length, `${mapId} L${lvl.number} break platforms`).toBeGreaterThanOrEqual(1);
          expect(lvl.platforms.length).toBe(2 + breakPads.length);
        } else {
          expect(lvl.platforms).toHaveLength(2);
        }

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
        } else if (mapId === 'caves') {
          expect(lvl.rings).toHaveLength(30);
        } else if (mapId === 'jungle') {
          expect(lvl.rings).toHaveLength(35);
        }

        // Strict uniqueness across all 120 levels (IDs, EN titles, ES titles, and 3D trajectories)
        expect(seenIds.has(lvl.id)).toBe(false); seenIds.add(lvl.id);
        expect(seenEn.has(lvl.title.en)).toBe(false); seenEn.add(lvl.title.en);
        expect(seenEs.has(lvl.title.es)).toBe(false); seenEs.add(lvl.title.es);
        const pathSig = lvl.rings.map((r) => `${Math.round(r.center[0])},${Math.round(r.center[1])},${Math.round(r.center[2])}`).join(';');
        expect(seenPaths.has(pathSig)).toBe(false); seenPaths.add(pathSig);

        // Caves & Jungle: roller-coaster ups and downs + zero poles on rings
        if (mapId === 'caves' || mapId === 'jungle') {
          const ys = lvl.rings.map((r) => r.center[1]);
          const minY = Math.min(...ys), maxY = Math.max(...ys);
          expect(maxY - minY, `${mapId} L${lvl.number} rollercoaster altitude range`).toBeGreaterThanOrEqual(35);
          let hasClimb = false, hasDrop = false;
          for (let k = 1; k < ys.length; k++) {
            if (ys[k] - ys[k - 1] > 4) hasClimb = true;
            if (ys[k] - ys[k - 1] < -4) hasDrop = true;
          }
          expect(hasClimb && hasDrop, `${mapId} L${lvl.number} must both climb and drop`).toBe(true);
          expect(lvl.rings.every((r) => !r.hasPillar), `${mapId} L${lvl.number} must have no poles`).toBe(true);
        }

        if (mapId === 'jungle') {
          for (const ob of lvl.obstacles) {
            if (ob.hanging) jungleHangingObs++;
            else jungleFloorObs++;
          }
          for (const pr of lvl.props) {
            if (pr.hanging) jungleHangingProps++;
            else jungleFloorProps++;
          }
        }

        expect(lvl.rings[lvl.rings.length - 1].isCheckpoint).toBe(true);
        obCnt += lvl.obstacles.length;
        // Verify ZERO obstacles intersect ANY platform (start, break, or end)
        for (const ob of lvl.obstacles) {
          for (const plat of lvl.platforms) {
            const padR = Math.hypot(plat.halfWidth, plat.halfLength);
            const dPlat = Math.hypot(ob.base[0] - plat.center[0], ob.base[2] - plat.center[2]);
            expect(dPlat, `${mapId} L${lvl.number} obstacle on ${plat.kind} platform`).toBeGreaterThan(padR + ob.baseRadius);
          }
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

    expect(seenIds.size).toBe(120);
    expect(seenEn.size).toBe(120);
    expect(seenEs.size).toBe(120);
    expect(seenPaths.size).toBe(120);

    // Jungle elements come predominantly from above (hanging vines & overhead canopy)
    expect(jungleHangingObs).toBeGreaterThan(jungleFloorObs * 2);
    expect(jungleHangingProps).toBeGreaterThan(jungleFloorProps * 1.5);

    // Difficulty ladder: rings get progressively smaller from Beach -> Ice -> Forest -> Fire -> Caves -> Jungle
    expect(avgRadius.beach).toBeGreaterThan(avgRadius.ice);
    expect(avgRadius.ice).toBeGreaterThan(avgRadius.forest);
    expect(avgRadius.forest).toBeGreaterThan(avgRadius.fire);
    expect(avgRadius.fire).toBeGreaterThan(avgRadius.caves);
    expect(avgRadius.caves).toBeGreaterThan(avgRadius.jungle);
    // Harder maps also introduce more environmental obstacles
    expect(totalObstacles.jungle).toBeGreaterThan(totalObstacles.caves);
    expect(totalObstacles.caves).toBeGreaterThan(totalObstacles.fire);
    expect(totalObstacles.fire).toBeGreaterThan(totalObstacles.forest);
    expect(totalObstacles.forest).toBeGreaterThan(totalObstacles.ice);
    expect(totalObstacles.ice).toBeGreaterThan(totalObstacles.beach);
  });

  it('stretches() gives a ring the factor of the last stretch at or before it, and 1 before the first', () => {
    const gap = stretches([3, 1.2], [6, 1.05]);
    expect([0, 1, 2, 3, 5, 6, 20].map((i) => gap(i))).toEqual([1, 1, 1, 1.2, 1.2, 1.05, 1.05]);
    expect(stretches()(4)).toBe(1);
  });

  it('opens the ring gaps by stretch: an easier map flies wider than a harder one, no gap is as long as the Retro map\'s, none is closer than before, and nearly every level has an open stretch and a tight one', () => {
    /** The closest spacing any level had when every gap of a level was the same; a stretch may be that tight, never tighter. */
    const CLOSEST_BEFORE = 48;
    const avgGap: Record<string, number> = {};
    let levels = 0, varied = 0;
    for (const mapId of GENERATED_RINGS_MAPS) {
      let sum = 0, count = 0;
      for (const lvl of getRingsCourse(mapId)) {
        const flying: number[] = [];
        let padSpans = 0;
        for (let i = 1; i < lvl.rings.length; i++) {
          const a = lvl.rings[i - 1].center, b = lvl.rings[i].center;
          const ground = Math.hypot(b[0] - a[0], b[2] - a[2]);
          // The ring that follows a break pad stands off the pad, a deck's length past the ring before: not a flying gap.
          if (ground > 100) { padSpans++; continue; }
          flying.push(ground);
          expect(Math.hypot(ground, b[1] - a[1]), `${mapId} L${lvl.number} gap to ring ${i}`).toBeLessThan(SPACE.ring);
          expect(ground, `${mapId} L${lvl.number} gap to ring ${i}`).toBeGreaterThanOrEqual(CLOSEST_BEFORE - 1e-6);
        }
        expect(padSpans, `${mapId} L${lvl.number} pad spans`).toBe(lvl.platforms.filter((p) => p.kind === 'break').length);
        levels++;
        if (Math.max(...flying) >= Math.min(...flying) * 1.1) varied++;
        for (const g of flying) { sum += g; count++; }
      }
      avgGap[mapId] = sum / count;
    }
    expect(levels).toBe(120);
    // A level whose spacing was already long has little room left under the cap and stays nearly even.
    expect(varied).toBeGreaterThanOrEqual(110);
    expect(avgGap.beach).toBeGreaterThan(avgGap.ice);
    expect(avgGap.ice).toBeGreaterThan(avgGap.forest);
    expect(avgGap.forest).toBeGreaterThan(avgGap.fire);
    expect(avgGap.fire).toBeGreaterThanOrEqual(avgGap.caves);
    expect(avgGap.caves).toBeGreaterThanOrEqual(avgGap.jungle);
    // "A little more distance": the tightest map flies wider than it did (its spacings were 48 to 51), without reaching the easiest map's old gaps.
    expect(avgGap.jungle).toBeGreaterThan(54);
    expect(avgGap.jungle).toBeLessThan(62);
  });

  it('from Forest to Jungle an open stretch flies curves: the turn never reverses twice running where the gaps are long, a zigzag is a zone and not the whole level, and the zigzag levels keep theirs', () => {
    /** Two corners reverse when they turn opposite ways and both are at least this sharp, degrees. */
    const SHARP = 10;
    const wrap = (d: number) => ((d % 360) + 540) % 360 - 180;
    /**
     * The longest chain of corners that each reverse the corner before: over the whole level, and
     * over its open stretches alone (corners whose gaps in and out are both a tenth longer than the
     * level's shortest). A break pad ends a chain.
     */
    const chains = (lvl: RingsLevel) => {
      const c = lvl.rings.map((r) => r.center);
      const ground = c.map((p, i) => (i === 0 ? 0 : Math.hypot(p[0] - c[i - 1][0], p[2] - c[i - 1][2])));
      const shortest = Math.min(...ground.filter((g) => g > 0 && g <= 100));
      const heading = c.map((p, i) => (i === 0 || ground[i] > 100 ? null : Math.atan2(-(p[0] - c[i - 1][0]), p[2] - c[i - 1][2]) * DEG));
      let before: { turn: number; open: boolean } | null = null;
      let chain = 0, chainOpen = 0, longest = 0, longestOpen = 0;
      for (let k = 1; k < c.length - 1; k++) {
        const into = heading[k], out = heading[k + 1];
        if (into === null || out === null) { before = null; chain = 0; chainOpen = 0; continue; }
        const here = { turn: wrap(out - into), open: ground[k] >= shortest * 1.1 && ground[k + 1] >= shortest * 1.1 };
        const reverses = before !== null && before.turn * here.turn < 0 && Math.abs(before.turn) >= SHARP && Math.abs(here.turn) >= SHARP;
        chain = reverses ? chain + 1 : 0;
        chainOpen = reverses && here.open && before!.open ? chainOpen + 1 : 0;
        longest = Math.max(longest, chain);
        longestOpen = Math.max(longestOpen, chainOpen);
        before = here;
      }
      return { longest, longestOpen };
    };

    for (const mapId of ['forest', 'fire', 'caves', 'jungle'] as const) {
      for (const lvl of getRingsCourse(mapId)) {
        const { longest, longestOpen } = chains(lvl);
        // One reversal is a curve that ends and the next that begins; two running is a zigzag.
        expect(longestOpen, `${mapId} L${lvl.number} reversals running on an open stretch`).toBeLessThanOrEqual(1);
        // Before the curves a zigzag level reversed at every ring: 17 running in Forest, 22 in Fire.
        expect(longest, `${mapId} L${lvl.number} reversals running`).toBeLessThanOrEqual(9);
        // A zone is five corners or more that each reverse the one before.
        if (lvl.patternKind === 'zigzag') expect(longest, `${mapId} L${lvl.number} keeps a zigzag zone`).toBeGreaterThanOrEqual(4);
      }
    }
    // Beach and Ice were not asked for and keep their zigzag levels whole.
    expect(chains(getRingsCourse('ice')[5]).longest).toBe(12);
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

  it('a jump held 0.2 s ends at the RLBot wiki speed: 291.667 + 292 - 8.125 (sticky) - 0.2 s of gravity', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, 0], [0, 0, 0, 1], true);
    for (let i = 0; i < TICK_RATE * 0.2; i++) model.step(s, { ...NEUTRAL, jump: true }, [TEST_PLAT], DT);
    expect(s.vel[1] / RL_SCALE).toBeCloseTo(875 / 3 + 1460 * 0.2 - 325 * 3 / 120 - 650 * 0.2, 6);
    // The push has ended: one more tick held only falls.
    const vy = s.vel[1];
    model.step(s, { ...NEUTRAL, jump: true }, [TEST_PLAT], DT);
    expect(s.vel[1]).toBeCloseTo(vy - FLIGHT.gravity * DT, 9);
  });

  it('a tapped jump still pushes for 3 ticks, at full strength, less the sticky force', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, 0], [0, 0, 0, 1], true);
    model.step(s, { ...NEUTRAL, jump: true }, [TEST_PLAT], DT);
    model.step(s, NEUTRAL, [TEST_PLAT], DT);
    model.step(s, NEUTRAL, [TEST_PLAT], DT);
    expect(s.vel[1] / RL_SCALE).toBeCloseTo(875 / 3 + (1460 - 325 - 650) * 3 / 120, 6);
    model.step(s, NEUTRAL, [TEST_PLAT], DT);
    expect(s.vel[1] / RL_SCALE).toBeCloseTo(875 / 3 + (1460 - 325 - 650) * 3 / 120 - 650 / 120, 6);
  });

  it('2nd jump with the controls beyond the dodge deadzone flips the car toward (-pitch, yaw + roll), with impulse and torque', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 30, 0], [0, -12, 10], [0, 0, 0, 1], false);
    s.jumped = true;
    s.hasFlip = true;
    s.flipTimer = 1.0;

    // Front flip: stick forward is pitch -1 (nose down), so the flip goes forward.
    model.step(s, { ...NEUTRAL, pitch: -1, jump: true, dodgeDeadzone: 0.5 }, [], DT);
    expect(s.lastAction).toBe('flip');
    expect(s.hasFlip).toBe(false);
    expect(s.flipDir).toEqual([1, 0]);
    expect(s.flipActiveTime).toBeGreaterThan(0.5);
    // The 500 UU/s forward impulse, unscaled at low speed; the fall is not touched on the first tick.
    expect(s.vel[2]).toBeCloseTo(10 + FLIGHT.dodgeImpulse - 0 + 0, 0);
    expect(s.vel[1]).toBeCloseTo(-12 - FLIGHT.gravity * DT, 5);

    // The torque takes the car to the 5.5 rad/s cap within a few ticks, nose going down.
    for (let i = 0; i < 6; i++) model.step(s, NEUTRAL, [], DT);
    expect(Math.hypot(s.rot[4], s.rot[5], s.rot[6])).toBeCloseTo(MAX_ANG_SPEED, 6);
    expect(qRotate(stateQuat(s.rot), [0, 0, 1])[1]).toBeLessThan(-0.05);

    // From 0.15 s into the flip the fall is damped 35 % a tick.
    while (FLIGHT.flipDurationSec - s.flipActiveTime < FLIGHT.flipZDampStartSec) model.step(s, NEUTRAL, [], DT);
    const vyBefore = s.vel[1];
    model.step(s, NEUTRAL, [], DT);
    expect(s.vel[1]).toBeCloseTo((vyBefore - FLIGHT.gravity * DT) * (1 - FLIGHT.flipZDamp), 6);
  });

  it('a held air roll alone gives a side flip, a directional roll adds to it, and a neutral stick with nothing held is a double jump', () => {
    const model = new RocketFlightModel();
    const flipFrom = (input: Partial<FlightInput>) => {
      const s = makeFlightState([0, 30, 0], [0, 0, 0], [0, 0, 0, 1], false);
      s.jumped = true; s.hasFlip = true; s.flipTimer = 1.0;
      model.step(s, { ...NEUTRAL, ...input, jump: true, dodgeDeadzone: 0.5 }, [], DT);
      return s;
    };
    // Air Roll held turns stick X into roll (processInput): that is still a right side flip.
    const rollOnly = flipFrom({ roll: 1 });
    expect(rollOnly.lastAction).toBe('flip');
    expect(rollOnly.flipDir).toEqual([0, 1]);
    expect(rollOnly.vel[0]).toBeLessThan(-FLIGHT.dodgeImpulse * 0.99); // car right = -X
    // Yaw and roll add up, pitch gives the forward part: a diagonal flip.
    const diag = flipFrom({ pitch: -0.7, yaw: 0.35, roll: 0.35 });
    expect(diag.flipDir[0]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(diag.flipDir[1]).toBeCloseTo(Math.SQRT1_2, 6);
    // Nothing on the controls: a double jump along the car's up.
    const dj = flipFrom({});
    expect(dj.lastAction).toBe('double_jump');
    expect(dj.vel[1]).toBeCloseTo(FLIGHT.jumpImmediateForce - FLIGHT.gravity * DT, 5);
    // A back flip at speed gets the 2.5x scaling and the 16/15 extra.
    const s = makeFlightState([0, 30, 0], [0, 0, FLIGHT.maxSpeed], [0, 0, 0, 1], false);
    s.jumped = true; s.hasFlip = true; s.flipTimer = 1.0;
    model.step(s, { ...NEUTRAL, pitch: 1, jump: true, dodgeDeadzone: 0.5 }, [], DT);
    expect(s.flipDir).toEqual([-1, 0]);
    expect(FLIGHT.maxSpeed - s.vel[2]).toBeCloseTo(FLIGHT.dodgeImpulse * FLIGHT.flipBackwardMaxSpeedScale * FLIGHT.flipBackwardScale, 4);
  });

  it('turns the car through a flip a tick of torque faster than its top spin, as RocketSim, which caps the spin after turning', () => {
    const model = new RocketFlightModel();
    const turn = (input: Partial<FlightInput>) => {
      const s = makeFlightState([0, 90, 0], [0, 0, 0], [0, 0, 0, 1], false);
      s.jumped = true; s.hasFlip = true; s.flipTimer = 1.0;
      model.step(s, { ...NEUTRAL, ...input, jump: true }, [], DT);
      let deg = 0;
      for (let i = 1; i < 0.65 * TICK_RATE; i++) {
        const before = stateQuat(s.rot);
        model.step(s, NEUTRAL, [], DT);
        deg += angleBetweenDeg(before, stateQuat(s.rot));
      }
      return deg;
    };
    // RocketSim turns 268° on a front flip and 277° on a side flip in the 0.65 s of torque; the
    // reference footage shows 7.36 rad/s mid flip, where 5.5 would give 203°.
    expect(Math.abs(turn({ pitch: -1 }) - 268)).toBeLessThan(6);
    expect(Math.abs(turn({ roll: 1 }) - 277)).toBeLessThan(6);
  });

  it('flip cancel takes the pitch out of a front flip, and pitch stays locked 0.3 s after the torque', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 60, 0], [0, 0, 0], [0, 0, 0, 1], false);
    s.jumped = true; s.hasFlip = true; s.flipTimer = 1.0;
    model.step(s, { ...NEUTRAL, pitch: -1, jump: true, dodgeDeadzone: 0.5 }, [], DT);
    // Pulling back fully cancels the flip's torque, and air control is back: the first tick's spin
    // damps away, and a held roll turns the car inside the flip's 0.65 s.
    // The torque starts the tick after the press, as `_UpdateAirTorque` runs before it is read.
    const pressed = Math.hypot(s.rot[4], s.rot[5], s.rot[6]);
    expect(pressed).toBeLessThan(0.15);
    model.step(s, NEUTRAL, [], DT);
    const oneTick = Math.hypot(s.rot[4], s.rot[5], s.rot[6]);
    expect(oneTick).toBeCloseTo(pressed + FLIGHT.flipTorquePitch * DT, 6);
    for (let i = 0; i < 10; i++) model.step(s, { ...NEUTRAL, pitch: 1 }, [], DT);
    const damped = Math.hypot(s.rot[4], s.rot[5], s.rot[6]);
    expect(damped).toBeLessThan(oneTick * 0.85); // RocketSim's gentle pitch damping, e^(-2.88 t)
    expect(damped).toBeGreaterThan(oneTick * 0.7);
    const upBefore = qRotate(stateQuat(s.rot), [0, 1, 0]);
    for (let i = 0; i < 24; i++) model.step(s, { ...NEUTRAL, pitch: 1, roll: 1 }, [], DT);
    expect(s.flipActiveTime).toBeGreaterThan(0.2);
    expect(angleBetweenDeg([0, 0, 0, 1], stateQuat(s.rot))).toBeGreaterThan(15);
    expect(qRotate(stateQuat(s.rot), [0, 1, 0])[0]).not.toBeCloseTo(upBefore[0], 1);
    // After the torque window pitch input does nothing for 0.3 s, then works again.
    while (s.flipActiveTime > 0) model.step(s, NEUTRAL, [], DT);
    expect(s.flipPitchLock).toBeCloseTo(FLIGHT.flipPitchLockExtraSec, 2);
    const locked = Math.hypot(s.rot[4], s.rot[5], s.rot[6]);
    model.step(s, { ...NEUTRAL, pitch: 1 }, [], DT);
    const lockedAfter = Math.hypot(s.rot[4], s.rot[5], s.rot[6]);
    expect(lockedAfter).toBeLessThanOrEqual(locked); // damping only
    while (s.flipPitchLock > 0) model.step(s, NEUTRAL, [], DT);
    const free = Math.hypot(s.rot[4], s.rot[5], s.rot[6]);
    model.step(s, { ...NEUTRAL, pitch: -1 }, [], DT); // with the flip: full torque, no pitch damping
    expect(Math.hypot(s.rot[4], s.rot[5], s.rot[6])).toBeGreaterThan(free + 0.05);
  });

  it('wavedash: landing on wheels during an early flip adds the wavedash speed burst and reaches supersonic from max throttle', () => {
    const model = new RocketFlightModel();
    const wide: RingPlatform = { ...TEST_PLAT, halfLength: 10000, halfWidth: 10000 };
    const restY = wide.surfaceY + FLIGHT.carRestHeight;

    // Max throttle speed (1410 UU/s) -> front wavedash surges past 2200 UU/s (supersonic).
    const s = makeFlightState([0, restY + 14 * RL_SCALE, 0], [0, -220 * RL_SCALE, FLIGHT.maxThrottleSpeed], qFromPYR(22, 0, 0), false);
    s.jumped = true; s.flipTimer = 1;
    model.step(s, { ...NEUTRAL, gas: 1, pitch: -1, jump: true }, [wide], DT);
    expect(s.lastAction).toBe('flip');
    for (let i = 0; i < 40 && !s.grounded; i++) model.step(s, { ...NEUTRAL, gas: 1 }, [wide], DT);
    expect(s.grounded).toBe(true);
    expect(s.vel[2] / RL_SCALE).toBeGreaterThan(2200);

    // Standstill wavedash gains both dodgeImpulse (500) + wavedashBonus (300) ≈ 800 UU/s.
    const fromRest = makeFlightState([0, restY + 14 * RL_SCALE, 0], [0, -220 * RL_SCALE, 0], qFromPYR(22, 0, 0), false);
    fromRest.jumped = true; fromRest.flipTimer = 1;
    model.step(fromRest, { ...NEUTRAL, gas: 1, pitch: -1, jump: true }, [wide], DT);
    for (let i = 0; i < 40 && !fromRest.grounded; i++) model.step(fromRest, { ...NEUTRAL, gas: 1 }, [wide], DT);
    expect(fromRest.grounded).toBe(true);
    expect(fromRest.vel[2] / RL_SCALE).toBeGreaterThan(780);
  });

  it('drives like RocketSim: throttle to 1410, solid brake 5% softer than 3500 UU/s², reverse on the same curve, coasting at 15 %', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 20 + FLIGHT.carRestHeight, -20], [0, 0, 0], [0, 0, 0, 1], true);
    const wide: RingPlatform = { ...TEST_PLAT, halfLength: 10000, halfWidth: 10000 };
    // Full throttle from rest: 1600 UU/s² at first, nothing left at 1410.
    model.step(s, { ...NEUTRAL, gas: 1 }, [wide], DT);
    expect(s.vel[2]).toBeCloseTo(FLIGHT.throttleAccel * DT, 6);
    for (let i = 0; i < TICK_RATE * 6; i++) model.step(s, { ...NEUTRAL, gas: 1 }, [wide], DT);
    expect(s.vel[2]).toBeGreaterThan(FLIGHT.maxThrottleSpeed * 0.985);
    expect(s.vel[2]).toBeLessThanOrEqual(FLIGHT.maxThrottleSpeed + 1e-6);
    // Brake against the motion: immediate full brake at 3325 UU/s² (5% softer than RocketSim's 3500).
    const v0 = s.vel[2];
    model.step(s, { ...NEUTRAL, brake: 1 }, [wide], DT);
    expect(v0 - s.vel[2]).toBeCloseTo(FLIGHT.brakeAccel * DT, 6);
    for (let i = 0; i < 60 && s.vel[2] > 0; i++) model.step(s, { ...NEUTRAL, brake: 1 }, [wide], DT);
    expect(s.vel[2]).toBeLessThanOrEqual(0);
    // Stopped, the brake drives in reverse on the same curve, to the same 1410.
    for (let i = 0; i < TICK_RATE * 6; i++) model.step(s, { ...NEUTRAL, brake: 1 }, [wide], DT);
    expect(-s.vel[2]).toBeGreaterThan(FLIGHT.maxThrottleSpeed * 0.985);
    // Coasting: 15 % of the brake, then a full stop under 25 UU/s.
    const vr = s.vel[2];
    model.step(s, NEUTRAL, [wide], DT);
    expect(s.vel[2] - vr).toBeCloseTo(FLIGHT.brakeAccel * FLIGHT.coastingBrake * DT, 6);
    for (let i = 0; i < TICK_RATE * 20; i++) model.step(s, NEUTRAL, [wide], DT);
    expect(s.vel[2]).toBe(0);
  });

  /** Degrees turned after each time in `secs`, driving on a wide pad from `speed` UU/s; `input` held for `heldSec`, then the throttle alone. */
  const turned = (speed: number, input: Partial<FlightInput>, secs: readonly number[], heldSec = Infinity) => {
    const model = new RocketFlightModel();
    const wide: RingPlatform = { ...TEST_PLAT, halfLength: 100000, halfWidth: 100000 };
    const s = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, speed * RL_SCALE], [0, 0, 0, 1], true);
    let yaw = 0;
    const at: number[] = [];
    for (let i = 1; i <= Math.round(Math.max(...secs) * TICK_RATE); i++) {
      const before = pyrFromQ(stateQuat(s.rot)).yaw;
      model.step(s, { ...NEUTRAL, ...(i <= heldSec * TICK_RATE ? input : { gas: input.gas ?? 0 }) }, [wide], DT);
      yaw += ((pyrFromQ(stateQuat(s.rot)).yaw - before + 540) % 360) - 180;
      if (secs.some((t) => Math.round(t * TICK_RATE) === i)) at.push(yaw);
    }
    return { at, s };
  };
  const expectTurn = (got: readonly number[], want: readonly number[], within: number) => {
    got.forEach((g, i) => expect(Math.abs(g - want[i]), `turned ${g}, RocketSim ${want[i]}`).toBeLessThan(within));
  };

  it('steers as RocketSim: a moment to start turning, then the curve; the other way in reverse', () => {
    // Degrees at full lock and full throttle (RocketSim c2baacb8, flat plane) after 0.1, 0.3, 0.6 and 1.2 s.
    const secs = [0.1, 0.3, 0.6, 1.2];
    expectTurn(turned(700, { gas: 1, steer: 1 }, secs).at, [7, 34, 77, 159], 3);
    expectTurn(turned(1400, { gas: 1, steer: 1 }, secs).at, [6, 30, 69, 147], 3);
    expectTurn(turned(2200, { gas: 1, steer: 1 }, secs).at, [6, 27, 61, 130], 3);
    expect(turned(-1000, { brake: 1, steer: 1 }, [0.3]).at[0]).toBeLessThan(-15);
    // Standing still the wheels turn nothing.
    expect(turned(0, { steer: 1 }, [0.3]).at[0]).toBeCloseTo(0, 9);
  });

  it('powerslides with low lateral grip: completes full 360° drifts, whips 180° backwards landings straight, and coasts smoothly on release', () => {
    const slide = { gas: 1, steer: 1, handbrake: 1 };
    // Full 360° powerslide with gas AND gliding without gas while preserving slide speed.
    const withGas = turned(1400, slide, [0.5, 1.0, 1.5]);
    expect(withGas.at[0]).toBeGreaterThan(75);
    expect(withGas.at[1]).toBeGreaterThan(210);
    expect(withGas.at[2]).toBeGreaterThan(360);
    expect(Math.hypot(withGas.s.vel[0], withGas.s.vel[2]) / RL_SCALE).toBeGreaterThan(950);

    const noGas = turned(1400, { steer: 1, handbrake: 1 }, [1.5]);
    expect(noGas.at[0]).toBeGreaterThan(360);
    expect(Math.hypot(noGas.s.vel[0], noGas.s.vel[2]) / RL_SCALE).toBeGreaterThan(950);

    // Letting go of handbrake at 0.6 s coasts further and then straightens cleanly.
    const coast = turned(1400, slide, [0.7, 1.0, 1.75], 0.6);
    expect(coast.at[1]).toBeGreaterThan(coast.at[0] + 20);
    expect(Math.abs(coast.at[2] - coast.at[1])).toBeLessThan(20);

    // Landing 180° backwards with powerslide + steer whips smoothly all the way through 180° while keeping momentum.
    const model = new RocketFlightModel();
    const wide: RingPlatform = { ...TEST_PLAT, halfLength: 100000, halfWidth: 100000 };
    const back = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, 1400 * RL_SCALE], qFromPYR(0, 180, 0), true);
    back.handbrakeVal = 1; // held through the landing
    let yawTurned = 0;
    for (let i = 0; i < Math.round(1.35 * TICK_RATE); i++) {
      const before = pyrFromQ(stateQuat(back.rot)).yaw;
      model.step(back, { ...NEUTRAL, steer: 1, handbrake: 1 }, [wide], DT);
      yawTurned += ((pyrFromQ(stateQuat(back.rot)).yaw - before + 540) % 360) - 180;
    }
    expect(yawTurned).toBeGreaterThan(175);
    expect(Math.hypot(back.vel[0], back.vel[2]) / RL_SCALE).toBeGreaterThan(1000);
  });

  it('goes on turning in the air when it jumps out of a turn', () => {
    const { s } = turned(1000, { gas: 1, steer: 1 }, [0.5]);
    new RocketFlightModel().step(s, { ...NEUTRAL, gas: 1, jump: true }, [{ ...TEST_PLAT, halfLength: 100000, halfWidth: 100000 }], DT);
    expect(s.grounded).toBe(false);
    expect(-s.rot[5]).toBeGreaterThan(1.5);
  });

  it('the handbrake comes on at 5/s and off at 2/s, widens the steering and lets the car slide sideways', () => {
    const model = new RocketFlightModel();
    const wide: RingPlatform = { ...TEST_PLAT, halfLength: 10000, halfWidth: 10000 };
    const v = 1000 * RL_SCALE;
    const grip = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, v], [0, 0, 0, 1], true);
    const slide = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, v], [0, 0, 0, 1], true);
    for (let i = 0; i < 30; i++) {
      model.step(grip, { ...NEUTRAL, gas: 1, steer: 1 }, [wide], DT);
      model.step(slide, { ...NEUTRAL, gas: 1, steer: 1, handbrake: 1 }, [wide], DT);
    }
    expect(slide.handbrakeVal).toBeCloseTo(1, 6); // 0.2 s to full
    const yawG = pyrFromQ(stateQuat(grip.rot)).yaw, yawS = pyrFromQ(stateQuat(slide.rot)).yaw;
    expect(yawS).toBeGreaterThan(yawG);
    // Gripping, the velocity follows the nose; sliding, it lags behind it.
    const angleOff = (st: FlightState) => {
      const nose = qRotate(stateQuat(st.rot), [0, 0, 1]);
      const sp = Math.hypot(st.vel[0], st.vel[2]);
      return Math.acos((st.vel[0] * nose[0] + st.vel[2] * nose[2]) / sp) * DEG;
    };
    expect(angleOff(grip)).toBeLessThan(4);
    expect(angleOff(slide)).toBeGreaterThan(8);
    for (let i = 0; i < 30; i++) model.step(slide, { ...NEUTRAL, gas: 1 }, [wide], DT);
    expect(slide.handbrakeVal).toBeCloseTo(0.5, 6); // 0.5 s to let go
    // The brake logic follows the button, not the fading handbrake value: braking starts engaging the tick it is let go.
    const vz = slide.vel[2];
    const nose = qRotate(stateQuat(slide.rot), [0, 0, 1]);
    const fwdBefore = slide.vel[0] * nose[0] + slide.vel[2] * nose[2];
    model.step(slide, { ...NEUTRAL, brake: 1 }, [wide], DT);
    const nose2 = qRotate(stateQuat(slide.rot), [0, 0, 1]);
    expect(slide.vel[0] * nose2[0] + slide.vel[2] * nose2[2]).toBeLessThan(fwdBefore - FLIGHT.brakeAccel * 0.5 * DT);
    expect(Number.isFinite(vz)).toBe(true);
  });

  it('sideSpeed reads the slide across the nose: a little while gripping, a powerslide\'s worth while drifting', () => {
    const model = new RocketFlightModel();
    const wide: RingPlatform = { ...TEST_PLAT, halfLength: 10000, halfWidth: 10000 };
    const v = 1000 * RL_SCALE;
    const grip = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, v], [0, 0, 0, 1], true);
    const slide = makeFlightState([0, 20 + FLIGHT.carRestHeight, 0], [0, 0, v], [0, 0, 0, 1], true);
    for (let i = 0; i < 60; i++) {
      model.step(grip, { ...NEUTRAL, gas: 1, steer: 1 }, [wide], DT);
      model.step(slide, { ...NEUTRAL, gas: 1, steer: 1, handbrake: 1 }, [wide], DT);
    }
    // Half a second in: minimal side slip while gripping, strong sideways slide while powersliding.
    expect(sideSpeed(grip) / RL_SCALE).toBeLessThan(80);
    expect(sideSpeed(slide) / RL_SCALE).toBeGreaterThan(700);
    // Pure sideways motion of a car facing +Z is all side speed, either way.
    const across = makeFlightState([0, 0, 0], [-3, 0, 0], [0, 0, 0, 1], true);
    expect(sideSpeed(across)).toBeCloseTo(3, 9);
    across.vel[0] = 3;
    expect(sideSpeed(across)).toBeCloseTo(3, 9);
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

    // Reverse throttle in the air pushes toward the tail at half strength (RLBot wiki).
    const reversing = makeFlightState([0, 40, 0], [0, 0, 0], [0, 0, 0, 1], false);
    model.step(reversing, { ...NEUTRAL, brake: 1 }, [], DT);
    expect(reversing.vel[2] / RL_SCALE).toBeCloseTo(-(100 / 3) * DT, 6);
    expect(FLIGHT.throttleAirReverseAccel).toBeCloseTo(FLIGHT.throttleAirAccel / 2, 12);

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

  it('with a tank, boost burns 100/3 a second, a dry tank puts the flame out at once (minimum burn or not), and the default tank is infinite', () => {
    const model = new RocketFlightModel();
    const s = makeFlightState([0, 40, 0], [0, 0, 0], [0, 0, 0, 1], false);
    s.boost = BOOST_TANK.max;
    for (let i = 0; i < TICK_RATE; i++) model.step(s, { ...NEUTRAL, boost: 1 }, [], DT);
    expect(s.boost).toBeCloseTo(BOOST_TANK.max - BOOST_TANK.usedPerSecond, 5);
    expect(s.boosting).toBe(true);
    let ticks = TICK_RATE;
    while (s.boosting && ticks < TICK_RATE * 5) { model.step(s, { ...NEUTRAL, boost: 1 }, [], DT); ticks++; }
    // A full tank is 3 s of flame; the push is still given on the tick that empties it, and the
    // next tick is out with the button still held.
    expect(s.boost).toBe(0);
    expect(Math.abs(ticks - 1 - TICK_RATE * 3)).toBeLessThanOrEqual(1);
    expect(s.boosting).toBe(false);
    const vz = s.vel[2];
    model.step(s, { ...NEUTRAL, boost: 1 }, [], DT);
    expect(s.boosting).toBe(false);
    expect(s.vel[2]).toBeLessThanOrEqual(vz + 1e-9); // no push: at the speed cap the fall only rescales the vector

    // Less than a tick's worth left: one tick of flame, then out, inside the 0.1 s minimum burn.
    s.boost = BOOST_TANK.usedPerSecond * DT * 0.5;
    model.step(s, { ...NEUTRAL, boost: 1 }, [], DT);
    expect(s.boosting).toBe(true);
    expect(s.boost).toBe(0);
    model.step(s, { ...NEUTRAL, boost: 1 }, [], DT);
    expect(s.boosting).toBe(false);
    expect(s.boostState.boostingTime).toBe(0);

    // The default state: the unlimited boost never drains.
    const inf = makeFlightState([0, 40, 0], [0, 0, 0], [0, 0, 0, 1], false);
    expect(inf.boost).toBe(Infinity);
    for (let i = 0; i < TICK_RATE * 4; i++) model.step(inf, { ...NEUTRAL, boost: 1 }, [], DT);
    expect(inf.boost).toBe(Infinity);
    expect(inf.boosting).toBe(true);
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

  it('triggers obstacle reset when hitting a downward-hanging stalactite or jungle vine, and clears below its tip', () => {
    const hanging = { base: [0, 80, 25] as [number, number, number], height: 50, baseRadius: 6, hanging: true };
    // Inside the hanging shaft (y = 55 is 25u below top anchor 80) -> collision
    const hit = evaluateStep([0, 55, 20], [0, 55, 25], ring, [hanging], [0, 30, 0]);
    expect(hit).toEqual({ kind: 'reset', reason: 'obstacle' });
    // Safely below the hanging tip (tip is at y = 30; y = 24 is well below) -> no collision
    const clear = evaluateStep([0, 24, 20], [0, 24, 25], ring, [hanging], [0, 30, 0]);
    expect(clear).toEqual({ kind: 'none' });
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
        icebergs: [], surfaces: [], hazards: [],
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

  it('with the boost tank on, the car spawns full, every ring refills it, and so does the next level; off, the boost is infinite', () => {
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse(), flightModel: straightFlight, boostTank: true });
    expect(sim.boostTank).toBe(true);
    expect(sim.state.boost).toBe(BOOST_TANK.max);
    expect(sim.boostFrac).toBe(1);
    sim.state.boost = 10;
    expect(sim.boostFrac).toBeCloseTo(0.1, 9);
    const passes = () => sim.drainEvents().filter((e) => e.type === 'ring_pass').length;
    while (sim.ringIndex === 0 && sim.phase !== 'finished') sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(passes()).toBe(1);
    expect(sim.state.boost).toBe(BOOST_TANK.max);
    sim.state.boost = 0;
    while (!sim.awaitingPad && sim.level === 1) sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(passes()).toBe(1);
    expect(sim.state.boost).toBe(BOOST_TANK.max);
    sim.state.boost = 0;
    while (sim.level === 1) sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.level).toBe(2);
    expect(sim.state.boost).toBe(BOOST_TANK.max);

    const plain = new RingsSim({ mode: 'normal', course: makeMiniCourse(), flightModel: straightFlight });
    expect(plain.boostTank).toBe(false);
    expect(plain.state.boost).toBe(Infinity);
    expect(plain.boostFrac).toBe(1);
  });

  it('with the boost tank on and the real flight model, a second of flame on the start pad burns a third of the tank', () => {
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal', boostTank: true });
    for (let i = 0; i < TICK_RATE; i++) sim.stepTick({ ...NEUTRAL, boost: 1 });
    expect(sim.deaths).toBe(0);
    expect(sim.state.boosting).toBe(true);
    expect(sim.state.boost).toBeCloseTo(BOOST_TANK.max - BOOST_TANK.usedPerSecond, 4);
    const inf = new RingsSim({ mapId: 'beach', mode: 'normal' });
    for (let i = 0; i < TICK_RATE; i++) inf.stepTick({ ...NEUTRAL, boost: 1 });
    expect(inf.state.boost).toBe(Infinity);
    expect(inf.state.boosting).toBe(true);
  });

  it('keeps flying after the gold ring until the car lands on the pad', () => {
    const sim = new RingsSim({ mode: 'normal', course: makeMiniCourse(), flightModel: airborneFlight });
    sim.state.pos[1] += 3; // over the pad, not along its deck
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
      icebergs: [], surfaces: [], hazards: [],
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
    for (let tick = 0; tick < TICK_RATE * 4 && (sim.phase as RingsPhase) !== 'finished'; tick++) {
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
        const endPhase = sim.phase as RingsPhase;
        if (sim.deaths !== 0 || (endPhase !== 'ready' && endPhase !== 'finished')) {
          misses.push(`${mapId} L${lvl.number} ${endPhase} ${sim.lastResetReason}`);
        }
      }
    }
    expect(misses).toEqual([]);
  });

  it('lets the car land and rest cleanly on every mid-course break platform in Caves and Jungle without ending the level', () => {
    const flight = new RocketFlightModel();
    const misses: string[] = [];
    for (const mapId of ['caves', 'jungle'] as const) {
      const course = getRingsCourse(mapId);
      for (const lvl of course) {
        const breaks = lvl.platforms.filter((p) => p.kind === 'break');
        for (const pad of breaks) {
          // Find the ring immediately preceding this break platform
          const prevRing = lvl.rings.reduce((best, r) => {
            const dBest = Math.hypot(best.center[0] - pad.center[0], best.center[2] - pad.center[2]);
            const dR = Math.hypot(r.center[0] - pad.center[0], r.center[2] - pad.center[2]);
            return dR < dBest ? r : best;
          }, lvl.rings[0]);
          const speed = 36;
          const sim = new RingsSim({ mapId, mode: 'normal', course, startLevel: lvl.number, flightModel: flight });
          sim.phase = 'flying';
          sim.timing = true;
          sim.launched = true;
          sim.ringIndex = prevRing.index;
          sim.state.grounded = false;
          sim.state.pos = [
            prevRing.center[0] - prevRing.normal[0] * 2,
            prevRing.center[1] - prevRing.normal[1] * 2,
            prevRing.center[2] - prevRing.normal[2] * 2,
          ];
          sim.state.vel = [prevRing.normal[0] * speed, prevRing.normal[1] * speed, prevRing.normal[2] * speed];
          let landedOnBreak = false;
          for (let tick = 0; tick < TICK_RATE * 3 && sim.phase === 'flying'; tick++) {
            sim.stepTick(NEUTRAL);
            if (sim.state.grounded && platformUnder(sim.state.pos[0], sim.state.pos[2], [pad]) !== null) {
              landedOnBreak = true;
              break;
            }
          }
          if (!landedOnBreak || sim.deaths !== 0 || sim.level !== lvl.number || sim.phase !== 'flying') {
            misses.push(`${mapId} L${lvl.number} break after R${prevRing.index}: landed=${landedOnBreak} phase=${sim.phase} reason=${sim.lastResetReason}`);
          }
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

describe('supersonic', () => {
  it('starts at 2200 uu/s, holds a second down to 2100, then needs 2200 again', () => {
    const s = { on: false, time: 0 };
    const uu = (v: number): number => v * RL_SCALE;
    stepSupersonic(s, uu(2190), 0.1);
    expect(s.on).toBe(false);
    stepSupersonic(s, uu(2200), 0.1);
    expect(s.on).toBe(true);
    for (let i = 0; i < 9; i++) stepSupersonic(s, uu(2150), 0.1);
    expect(s.on).toBe(true);
    stepSupersonic(s, uu(2090), 0.1);
    expect(s.on).toBe(false);
    stepSupersonic(s, uu(2200), 0.1);
    for (let i = 0; i < 12; i++) stepSupersonic(s, uu(2150), 0.1);
    expect(s.on).toBe(false);
  });
});
