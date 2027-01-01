import { describe, expect, it } from 'vitest';
import { DT, TICK_RATE } from '../src/core/physics.ts';
import { qFromPYR, qRotate } from '../src/core/math.ts';
import {
  FLIGHT,
  RING_GEOM,
  GENERATED_RINGS_MAPS,
  RINGS_MAPS,
  RingsSim,
  RocketFlightModel,
  TOTAL_RINGS_LEVELS,
  connectCourse,
  getEndlessCourse,
  getRingsCourse,
  platformUnder,
  type FlightInput,
  type FlightModel,
  type RingPlatform,
  type RingsLevel,
  type RingsPhase,
} from '../src/core/rings/index.ts';

const NEUTRAL: FlightInput = { pitch: 0, yaw: 0, roll: 0, steer: 0, stickY: 0, gas: 0, brake: 0, jump: false, boost: 0 };

/** Point `p` in the frame of platform `plat`: x across the deck, z along its heading, from its centre. */
function onDeck(p: readonly number[], plat: RingPlatform): { x: number; z: number } {
  const dx = p[0] - plat.center[0];
  const dz = p[2] - plat.center[2];
  const rad = -plat.yawDeg * (Math.PI / 180);
  const c = Math.cos(rad), s = Math.sin(rad);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

const dist3 = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('Endless course: the 20 levels of a map joined into one run', () => {
  it('leaves the original courses untouched', () => {
    const before = RINGS_MAPS.map((m) => JSON.stringify(getRingsCourse(m)));
    for (const m of RINGS_MAPS) getEndlessCourse(m);
    expect(RINGS_MAPS.map((m) => JSON.stringify(getRingsCourse(m)))).toEqual(before);
    const course = getRingsCourse('ice');
    const joined = connectCourse(course);
    expect(joined[0]).toBe(course[0]);
    for (let i = 1; i < joined.length; i++) expect(joined[i]).not.toBe(course[i]);
    expect(getEndlessCourse('ice')).toBe(getEndlessCourse('ice'));
  });

  it('starts every level on the pad that ends the one before, front edge on front edge, in all 6 maps', () => {
    for (const mapId of GENERATED_RINGS_MAPS) {
      const course = getEndlessCourse(mapId);
      const original = getRingsCourse(mapId);
      expect(course).toHaveLength(TOTAL_RINGS_LEVELS);
      for (let i = 1; i < course.length; i++) {
        const lvl = course[i];
        const prev = course[i - 1];
        const tag = `${mapId} L${lvl.number}`;
        expect(lvl.startPlatform, tag).toBe(prev.endPlatform);
        expect(lvl.platforms[0], tag).toBe(prev.endPlatform);
        expect(lvl.platforms[lvl.platforms.length - 1], tag).toBe(lvl.endPlatform);
        expect(lvl.platforms, tag).toHaveLength(original[i].platforms.length);
        expect(lvl.endPlatform.kind).toBe('checkpoint');
        expect(lvl.number).toBe(i + 1);
        expect(lvl.title).toEqual(original[i].title);
        expect(lvl.rings).toHaveLength(original[i].rings.length);
        // The whole level is one rigid move: distances between its parts are those of the original.
        const o = original[i];
        expect(dist3(lvl.rings[0].center, lvl.spawnPos), tag).toBeCloseTo(dist3(o.rings[0].center, o.spawnPos), 6);
        expect(dist3(lvl.endPlatform.center, lvl.rings[0].center), tag).toBeCloseTo(dist3(o.endPlatform.center, o.rings[0].center), 6);
        for (let r = 0; r < lvl.rings.length; r++) {
          expect(lvl.rings[r].radius).toBe(o.rings[r].radius);
          expect(Math.hypot(...lvl.rings[r].normal), tag).toBeCloseTo(1, 6);
          expect(lvl.rings[r].normal[1]).toBeCloseTo(o.rings[r].normal[1], 6);
        }
        // Ring 0 sits ahead of the pad's front edge at the original takeoff distance, on the pad's heading.
        const pad = lvl.startPlatform;
        const r0 = onDeck(lvl.rings[0].center, pad);
        const r0orig = onDeck(o.rings[0].center, o.startPlatform);
        expect(r0.z - pad.halfLength, tag).toBeCloseTo(r0orig.z - o.startPlatform.halfLength, 6);
        expect(r0.x, tag).toBeCloseTo(r0orig.x, 6);
        // The spawn is on the deck, at the original distance behind the front edge.
        const sp = onDeck(lvl.spawnPos, pad);
        expect(Math.abs(sp.x), tag).toBeLessThan(pad.halfWidth);
        expect(Math.abs(sp.z), tag).toBeLessThan(pad.halfLength);
        expect(pad.halfLength - sp.z, tag).toBeCloseTo(o.startPlatform.halfLength - onDeck(o.spawnPos, o.startPlatform).z, 6);
        expect(lvl.spawnPos[1], tag).toBeCloseTo(pad.surfaceY + FLIGHT.carRestHeight, 6);
        expect(platformUnder(lvl.spawnPos[0], lvl.spawnPos[2], lvl.platforms), tag).toBe(pad);
        // The spawned car's nose points at Ring 0 as it does on the original start platform.
        const nose = qRotate(qFromPYR(0, lvl.spawnYawDeg, 0), [0, 0, 1]);
        const toRing = [lvl.rings[0].center[0] - lvl.spawnPos[0], lvl.rings[0].center[2] - lvl.spawnPos[2]];
        const len = Math.hypot(toRing[0], toRing[1]);
        const noseOrig = qRotate(qFromPYR(0, o.spawnYawDeg, 0), [0, 0, 1]);
        const toRingOrig = [o.rings[0].center[0] - o.spawnPos[0], o.rings[0].center[2] - o.spawnPos[2]];
        const lenOrig = Math.hypot(toRingOrig[0], toRingOrig[1]);
        const cosHere = (nose[0] * toRing[0] + nose[2] * toRing[1]) / len;
        const cosOrig = (noseOrig[0] * toRingOrig[0] + noseOrig[2] * toRingOrig[1]) / lenOrig;
        expect(cosHere, tag).toBeCloseTo(cosOrig, 6);
        expect(cosHere, tag).toBeGreaterThan(0.95);
        // The end pad keeps its place below the gold ring; the beacon rides on it.
        const gold = lvl.rings[lvl.rings.length - 1];
        expect(lvl.endPlatform.surfaceY, tag).toBeCloseTo(o.endPlatform.surfaceY + (pad.surfaceY - o.startPlatform.surfaceY), 6);
        expect(dist3(lvl.endPlatform.center, gold.center), tag).toBeCloseTo(dist3(o.endPlatform.center, o.rings[o.rings.length - 1].center), 6);
        expect(lvl.beaconPos[0]).toBeCloseTo(lvl.endPlatform.center[0], 6);
        expect(lvl.beaconPos[2]).toBeCloseTo(lvl.endPlatform.center[2], 6);
      }
    }
  });

  it('keeps every ring above the floor and obstacles and scenery standing on it', () => {
    for (const mapId of GENERATED_RINGS_MAPS) {
      const course = getEndlessCourse(mapId);
      const original = getRingsCourse(mapId);
      for (let i = 0; i < course.length; i++) {
        const lvl = course[i];
        const tag = `${mapId} L${lvl.number}`;
        for (const r of lvl.rings) expect(r.center[1] - r.radius, tag).toBeGreaterThan(RING_GEOM.waterY + 1);
        expect(lvl.endPlatform.surfaceY, tag).toBeGreaterThanOrEqual(RING_GEOM.waterY + 8);
        // An obstacle or landmark that would stand on the longer shared pad is left out, nothing else.
        expect(lvl.obstacles.length, tag).toBeGreaterThanOrEqual(original[i].obstacles.length - 1);
        const lift = lvl.startPlatform.surfaceY - original[i].startPlatform.surfaceY;
        for (const ob of lvl.obstacles) {
          if (ob.hanging) {
            const twin = original[i].obstacles.find((o) => o.hanging && o.baseRadius === ob.baseRadius && Math.abs(o.base[1] + lift - ob.base[1]) < 1e-6);
            expect(twin, tag).toBeDefined();
          } else {
            expect(ob.base[1], tag).toBe(RING_GEOM.waterY);
            // The tip reaches the same height above the (lifted) corridor as in the original.
            const twin = original[i].obstacles.find((o) => !o.hanging && o.baseRadius === ob.baseRadius && Math.abs(Math.max(10, o.height + lift) - ob.height) < 1e-6);
            expect(twin, tag).toBeDefined();
          }
        }
        for (const p of lvl.props) {
          if (!p.hanging) expect(p.pos[1], tag).toBe(RING_GEOM.waterY - 1.5);
        }
        expect(lvl.props.length, tag).toBeGreaterThanOrEqual(original[i].props.length - 5);
      }
    }
  });

  it('keeps the next level clear of the shared pad and of the rings before it', () => {
    const problems: string[] = [];
    for (const mapId of RINGS_MAPS) {
      const course = getEndlessCourse(mapId);
      for (let i = 1; i < course.length; i++) {
        const lvl = course[i];
        const prev = course[i - 1];
        const pad = lvl.startPlatform;
        // Nothing that stands on the floor reaches the deck: its footprint stays clear of the rectangle.
        const clearOfDeck = (p: readonly number[], radius: number) => {
          const d = onDeck(p, pad);
          return Math.hypot(Math.max(0, Math.abs(d.x) - pad.halfWidth), Math.max(0, Math.abs(d.z) - pad.halfLength)) > radius;
        };
        for (const ob of lvl.obstacles) {
          if (!clearOfDeck(ob.base, ob.baseRadius)) problems.push(`${mapId} L${lvl.number}: obstacle on the shared pad`);
        }
        for (const ob of prev.obstacles) {
          if (!clearOfDeck(ob.base, ob.baseRadius)) problems.push(`${mapId} L${prev.number}: obstacle on its own end pad`);
        }
        for (const p of lvl.props) {
          if (p.hanging && p.pos[1] - p.height > pad.surfaceY + 20) continue;
          if (!clearOfDeck(p.pos, p.radius)) problems.push(`${mapId} L${lvl.number}: landmark on the shared pad`);
        }
        // Ring openings of the two levels never overlap each other.
        for (const a of prev.rings) for (const b of lvl.rings) {
          if (dist3(a.center, b.center) <= (a.radius + b.radius) * 0.9) problems.push(`${mapId} L${prev.number} ring ${a.index} meets L${lvl.number} ring ${b.index}`);
        }
        // No ring of the next level hangs over the shared pad where the car drives.
        for (const b of lvl.rings) {
          const d = onDeck(b.center, pad);
          if (Math.abs(d.x) < pad.halfWidth + b.radius && Math.abs(d.z) < pad.halfLength + b.radius && b.center[1] - b.radius < pad.surfaceY + 6) {
            problems.push(`${mapId} L${lvl.number} ring ${b.index} over the shared pad`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('lets the car fall from every gold ring onto its pad along the whole Endless course', () => {
    const flight = new RocketFlightModel();
    const misses: string[] = [];
    for (const mapId of RINGS_MAPS) {
      const course = getEndlessCourse(mapId);
      for (const lvl of course) {
        const ring = lvl.rings[lvl.rings.length - 1];
        const sim = new RingsSim({ mapId, mode: 'normal', route: 'endless', course, startLevel: lvl.number, flightModel: flight });
        sim.phase = 'flying' as RingsPhase;
        sim.timing = true;
        sim.launched = true;
        sim.ringIndex = ring.index;
        sim.state.grounded = false;
        sim.state.pos = [ring.center[0] - ring.normal[0] * 2, ring.center[1] - ring.normal[1] * 2, ring.center[2] - ring.normal[2] * 2];
        sim.state.vel = [ring.normal[0] * 36, ring.normal[1] * 36, ring.normal[2] * 36];
        const before = sim.level;
        for (let tick = 0; tick < TICK_RATE * 6 && sim.phase === 'flying' && sim.level === before; tick++) sim.stepTick(NEUTRAL);
        // The first touch opens the next level; the wheels are all down a moment later.
        for (let tick = 0; tick < TICK_RATE / 2 && sim.phase === 'flying' && !sim.state.grounded; tick++) sim.stepTick(NEUTRAL);
        const landed = sim.phase === 'finished' || (sim.level === before + 1 && sim.phase === 'flying' && sim.state.grounded);
        if (sim.deaths !== 0 || !landed) misses.push(`${mapId} L${lvl.number} ${sim.phase} level=${sim.level} ${sim.lastResetReason}`);
      }
    }
    expect(misses).toEqual([]);
  });
});

describe('RingsSim on the Endless route', () => {
  /** Three straight levels joined on shared pads, as endless.ts would lay them out on one line. */
  function makeJoinedCourse(): RingsLevel[] {
    const pads: RingPlatform[] = [0, 1, 2, 3].map((k) => ({
      kind: k === 0 ? 'start' : 'checkpoint',
      center: [0, 30, k * 100],
      surfaceY: 30,
      halfWidth: 18,
      halfLength: 20,
      yawDeg: 0,
    }));
    return [1, 2, 3].map((n) => {
      const startPlatform = pads[n - 1];
      const endPlatform = pads[n];
      const z0 = startPlatform.center[2];
      return {
        mapId: 'fire' as const,
        number: n,
        id: `lvl-${n}`,
        patternKind: 'straight' as const,
        title: { en: `Level ${n}`, es: `Nivel ${n}` },
        spawnPos: [0, 30 + FLIGHT.carRestHeight, z0 - 10] as [number, number, number],
        spawnYawDeg: 0,
        startPlatform,
        endPlatform,
        platforms: [startPlatform, endPlatform],
        rings: [
          { index: 0, level: n, center: [0, 30, z0 + 40] as [number, number, number], normal: [0, 0, 1] as [number, number, number], radius: 14, isCheckpoint: false, hasPillar: false },
          { index: 1, level: n, center: [0, 30, z0 + 65] as [number, number, number], normal: [0, 0, 1] as [number, number, number], radius: 14, isCheckpoint: true, hasPillar: false },
        ],
        beaconPos: [0, 40, z0 + 100] as [number, number, number],
        obstacles: [],
        props: [],
        icebergs: [], surfaces: [], hazards: [],
      };
    });
  }

  /** Flies forward at a set speed and settles on a deck when one is under the car at deck height. */
  const straightFlight: FlightModel = {
    id: 'test-straight',
    step(state, input, platforms = [], dt = DT) {
      state.lastAction = null;
      state.grounded = false;
      state.vel[2] = 60;
      state.pos[1] += input.pitch * 40 * dt;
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

  const endless = () => new RingsSim({ mode: 'normal', route: 'endless', course: makeJoinedCourse(), flightModel: straightFlight });

  it('defaults to the level-by-level route and builds the joined course for Endless', () => {
    expect(new RingsSim({ mode: 'normal' }).route).toBe('course');
    expect(new RingsSim({ mode: 'normal' }).course).toBe(getRingsCourse('ice'));
    const sim = new RingsSim({ mapId: 'forest', mode: 'hard', route: 'endless' });
    expect(sim.route).toBe('endless');
    expect(sim.course).toBe(getEndlessCourse('forest'));
    expect(sim.ranked).toBe(true);
  });

  it('lands on the pad and goes on into the next level without moving the car, the clock still counting', () => {
    const sim = endless();
    expect(sim.previousLevel).toBeNull();
    for (let tick = 0; tick < TICK_RATE * 3 && sim.ringsPassed < 2; tick++) sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.awaitingPad).toBe(true);
    expect(sim.level).toBe(1);
    // Fly on and drop onto the pad.
    let t = 0;
    while (sim.level === 1 && t++ < TICK_RATE * 3) sim.stepTick({ ...NEUTRAL, pitch: -0.25 });
    expect(sim.level).toBe(2);
    // Its nose is over the pad first, and opens the level; its wheels settle with its middle over it.
    for (t = 0; !sim.state.grounded && t < 10; t++) sim.stepTick({ ...NEUTRAL, pitch: -0.25 });
    expect(sim.awaitingPad).toBe(false);
    expect(sim.ringIndex).toBe(0);
    expect(sim.phase).toBe('flying');
    expect(sim.launched).toBe(true);
    expect(sim.state.grounded).toBe(true);
    expect(platformUnder(sim.state.pos[0], sim.state.pos[2], [sim.currentLevel.startPlatform])).not.toBeNull();
    expect(sim.state.vel[2]).toBe(60);
    expect(sim.previousLevel).toBe(sim.course[0]);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === 'level_clear' && e.completedLevel === 1 && e.nextLevel === 2)).toBe(true);
    expect(events.some((e) => e.type === 'launch' && e.level === 2)).toBe(false);
    // The clock runs on the pad.
    expect(sim.clockRunning).toBe(true);
    const before = sim.elapsedTicks;
    sim.stepTick(NEUTRAL);
    expect(sim.elapsedTicks).toBe(before + 1);
  });

  it('finishes when the Level 20 pad is landed on and never opens a level past the course', () => {
    const sim = endless();
    for (let tick = 0; tick < TICK_RATE * 20 && sim.phase !== 'finished'; tick++) {
      sim.stepTick({ ...NEUTRAL, gas: 1, pitch: sim.awaitingPad ? -0.25 : 0 });
    }
    expect(sim.phase).toBe('finished');
    expect(sim.level).toBe(3);
    expect(sim.ringsPassed).toBe(6);
    expect(sim.deaths).toBe(0);
    expect(sim.timing).toBe(false);
    const finish = sim.drainEvents().find((e) => e.type === 'finish');
    expect(finish).toMatchObject({ type: 'finish', route: 'endless', ranked: true, deaths: 0 });
    const frozen = sim.elapsedTicks;
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.elapsedTicks).toBe(frozen);
    expect(sim.level).toBe(3);
  });

  it('a death goes back, stopped, to the last pad landed on, with that level’s rings pending and the clock paused', () => {
    for (const mode of ['normal', 'hard', 'impossible'] as const) {
      const sim = new RingsSim({ mode, route: 'endless', course: makeJoinedCourse(), flightModel: straightFlight });
      // Clear Level 1 and pass Ring 0 of Level 2.
      for (let tick = 0; tick < TICK_RATE * 6 && !(sim.level === 2 && sim.ringIndex === 1); tick++) {
        sim.stepTick({ ...NEUTRAL, gas: 1, pitch: sim.awaitingPad ? -0.25 : 0 });
      }
      expect(sim.level).toBe(2);
      expect(sim.ringIndex).toBe(1);
      const elapsed = sim.elapsedTicks;
      sim.triggerReset('manual');
      expect(sim.phase).toBe('resetting');
      expect(sim.level, mode).toBe(2); // no Hard or Impossible drop on Endless
      expect(sim.clockRunning).toBe(false);
      for (let tick = 0; tick < TICK_RATE && sim.phase === 'resetting'; tick++) sim.stepTick(NEUTRAL);
      expect(sim.phase).toBe('ready');
      expect(sim.level).toBe(2);
      expect(sim.ringIndex).toBe(0);
      expect(sim.deaths).toBe(1);
      expect(sim.elapsedTicks).toBe(elapsed);
      expect(sim.state.grounded).toBe(true);
      expect(sim.speed).toBe(0);
      expect(sim.state.pos).toEqual(sim.course[1].spawnPos);
      expect(platformUnder(sim.state.pos[0], sim.state.pos[2], [sim.course[0].endPlatform])).not.toBeNull();
      expect(sim.drainEvents().some((e) => e.type === 'reset' && e.nextLevel === 2)).toBe(true);
      // Stopped on a pad with no start line: the clock resumes as soon as the car moves again.
      expect(sim.launched).toBe(true);
      sim.stepTick({ ...NEUTRAL, gas: 1 });
      expect(sim.phase).toBe('flying');
      expect(sim.clockRunning).toBe(true);
      expect(sim.elapsedTicks).toBe(elapsed + 1);
    }
  });

  it('before the first pad, a death goes back to the start platform and its start line', () => {
    const sim = endless();
    for (let tick = 0; tick < TICK_RATE * 3 && sim.ringIndex < 1; tick++) sim.stepTick({ ...NEUTRAL, gas: 1 });
    expect(sim.level).toBe(1);
    sim.state.pos[1] = -1;
    sim.stepTick(NEUTRAL);
    expect(sim.phase).toBe('resetting');
    for (let tick = 0; tick < TICK_RATE && sim.phase === 'resetting'; tick++) sim.stepTick(NEUTRAL);
    expect(sim.level).toBe(1);
    expect(sim.state.pos).toEqual(sim.course[0].spawnPos);
    expect(sim.launched).toBe(false);
    expect(sim.deaths).toBe(1);
  });

  it('the gold ring just passed stays solid while the car leaves the shared pad', () => {
    const sim = endless();
    for (let tick = 0; tick < TICK_RATE * 6 && sim.level < 2; tick++) {
      sim.stepTick({ ...NEUTRAL, gas: 1, pitch: sim.awaitingPad ? -0.25 : 0 });
    }
    expect(sim.level).toBe(2);
    const gold = sim.course[0].rings[1];
    // Put the car on the rim of Level 1's gold ring, moving into it.
    sim.state.pos = [gold.center[0] + gold.radius, gold.center[1], gold.center[2] - 0.5];
    sim.state.vel = [0, 0, 60];
    sim.state.grounded = false;
    const flying: FlightModel = { id: 'hold', step(state, _input, _p, dt = DT) { state.lastAction = null; state.grounded = false; state.pos[2] += state.vel[2] * dt; } };
    const held = new RingsSim({ mode: 'normal', route: 'endless', course: sim.course, flightModel: flying, startLevel: 2 });
    held.phase = 'flying'; held.timing = true; held.launched = true;
    held.state.pos = [gold.center[0] + gold.radius, gold.center[1], gold.center[2] - 0.5];
    held.state.vel = [0, 0, 60];
    held.state.grounded = false;
    held.stepTick(NEUTRAL);
    expect(held.phase).toBe('flying');
    expect(held.drainEvents().some((e) => e.type === 'ring_hit' && e.ringIndex === -1)).toBe(true);
    expect(held.state.vel[2]).toBeLessThan(60); // bounced
  });
});
