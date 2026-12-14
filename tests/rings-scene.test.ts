import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RingsWorld } from '../src/app/rings/rings-scene.ts';
import { DT, TICK_RATE } from '../src/core/physics.ts';
import {
  FLIGHT,
  RingsSim,
  getEndlessCourse,
  platformUnder,
  type FlightInput,
  type FlightModel,
} from '../src/core/rings/index.ts';

// Three.js builds its objects without a renderer, so the world can be driven here as the frame
// loop drives it, and what it holds in the scene checked frame by frame. Nothing is drawn.

const NEUTRAL: FlightInput = { pitch: 0, yaw: 0, roll: 0, steer: 0, stickY: 0, gas: 0, brake: 0, jump: false, boost: 0 };

/** Where the test wants the car at the end of the next tick; null leaves it where it is. */
let target: readonly number[] | null = null;

/** Carries the car to `target` in one tick (so the tick sees the move), and settles it on a deck under it. */
const carried: FlightModel = {
  id: 'test-carried',
  step(state, _input, platforms = []) {
    state.lastAction = null;
    if (target) { state.pos = [target[0], target[1], target[2]]; state.vel = [0, 0, 30]; }
    const deck = platformUnder(state.pos[0], state.pos[2], platforms);
    state.grounded = !!deck && state.pos[1] <= deck.surfaceY + FLIGHT.carRestHeight + 1.5;
    if (state.grounded && deck) state.pos[1] = deck.surfaceY + FLIGHT.carRestHeight;
  },
};

function makeWorld() {
  const scene = new THREE.Scene();
  const world = new RingsWorld(scene);
  world.setActive(true);
  return { scene, world };
}

/** One frame: the simulation ticks once with the car placed at `pos`, then the world syncs. */
function frame(world: RingsWorld, sim: RingsSim, pos?: readonly number[], input: FlightInput = { ...NEUTRAL, gas: 1 }) {
  target = pos ?? null;
  sim.stepTick(input);
  target = null;
  world.sync(sim, 0, 'chase', 0, 1 / 60);
}

/** Flies the car through ring `i` of the current level: just before its plane, then just past it. */
function passRing(world: RingsWorld, sim: RingsSim, i: number) {
  const r = sim.currentLevel.rings[i];
  frame(world, sim, [r.center[0] - r.normal[0] * 3, r.center[1] - r.normal[1] * 3, r.center[2] - r.normal[2] * 3]);
  frame(world, sim, [r.center[0] + r.normal[0] * 3, r.center[1] + r.normal[1] * 3, r.center[2] + r.normal[2] * 3]);
}

describe('RingsWorld on the Endless route', () => {
  it('prepares the next level over several frames from the last rings, keeps the previous one while the car leaves the shared pad, and shares the pad', () => {
    const course = getEndlessCourse('beach');
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { world } = makeWorld();
    const lvl1 = course[0];

    frame(world, sim, lvl1.spawnPos);
    expect(sim.phase).toBe('flying');
    expect(world.loaded).toEqual({ levels: [1], complete: 1, pads: 2 });

    // Rings well before the gold one: only the current level is in the scene.
    const n = lvl1.rings.length;
    for (let i = 0; i < n - 4; i++) passRing(world, sim, i);
    expect(world.loaded).toEqual({ levels: [1], complete: 1, pads: 2 });

    // The third ring from the gold one: Level 2 starts building, a step per frame, not all at once.
    passRing(world, sim, n - 4);
    expect(sim.ringIndex).toBe(n - 3);
    expect(world.loaded.levels).toEqual([1, 2]);
    expect(world.loaded.complete).toBe(1);
    for (let f = 0; f < 60 && world.loaded.complete < 2; f++) frame(world, sim);
    expect(world.loaded).toEqual({ levels: [1, 2], complete: 2, pads: 3 }); // the shared pad is built once

    // Through the gold ring, and down onto the pad: Level 2 opens without a spawn.
    for (let i = n - 3; i < n; i++) passRing(world, sim, i);
    expect(sim.awaitingPad).toBe(true);
    const pad = lvl1.endPlatform;
    frame(world, sim, [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]]);
    expect(sim.level).toBe(2);
    expect(sim.phase).toBe('flying');
    // Still on the pad: Level 1 stays in the scene, and its pad with it.
    expect(world.loaded).toEqual({ levels: [1, 2], complete: 2, pads: 3 });

    // Off the pad but before Ring 0 of Level 2: Level 1 still stays.
    const lvl2 = course[1];
    const r0 = lvl2.rings[0];
    frame(world, sim, [r0.center[0] - r0.normal[0] * 20, r0.center[1], r0.center[2] - r0.normal[2] * 20]);
    expect(world.loaded.levels).toEqual([1, 2]);

    // Past Ring 0 and off the pad: Level 1 is retired; the shared pad stays for Level 2.
    passRing(world, sim, 0);
    expect(sim.ringIndex).toBe(1);
    expect(world.loaded).toEqual({ levels: [2], complete: 1, pads: 2 });
  });

  it('builds the next level whole if the car reaches the pad before the background build is done', () => {
    const course = getEndlessCourse('fire');
    const sim = new RingsSim({ mapId: 'fire', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { world } = makeWorld();
    const lvl1 = course[0];
    frame(world, sim, lvl1.spawnPos);
    const n = lvl1.rings.length;
    for (let i = 0; i < n; i++) passRing(world, sim, i);
    expect(world.loaded.levels).toEqual([1, 2]);
    expect(world.loaded.complete).toBeLessThan(2);
    const pad = lvl1.endPlatform;
    frame(world, sim, [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]]);
    expect(sim.level).toBe(2);
    expect(world.loaded).toEqual({ levels: [1, 2], complete: 2, pads: 3 });
  });

  it('after a death, the respawn level is shown whole and the level behind the pad is brought back, as its gold ring is still solid', () => {
    const course = getEndlessCourse('ice');
    const sim = new RingsSim({ mapId: 'ice', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { world } = makeWorld();
    const lvl1 = course[0];
    frame(world, sim, lvl1.spawnPos);
    for (let i = 0; i < lvl1.rings.length; i++) passRing(world, sim, i);
    for (let f = 0; f < 60 && world.loaded.complete < 2; f++) frame(world, sim);
    const pad = lvl1.endPlatform;
    frame(world, sim, [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]]);
    expect(sim.level).toBe(2);
    passRing(world, sim, 0);
    passRing(world, sim, 1);
    expect(world.loaded.levels).toEqual([2]);
    sim.triggerReset('manual');
    for (let f = 0; f < TICK_RATE; f++) frame(world, sim, undefined, NEUTRAL); // nothing pressed: the car waits on the pad
    expect(sim.phase).toBe('ready');
    expect(sim.level).toBe(2);
    expect(sim.previousLevel).toBe(course[0]);
    expect(world.loaded).toEqual({ levels: [1, 2], complete: 2, pads: 3 });
  });

  it('level by level, one level is in the scene at a time and is built whole', () => {
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal', flightModel: carried });
    const { world } = makeWorld();
    frame(world, sim, sim.currentLevel.spawnPos);
    expect(world.loaded).toEqual({ levels: [1], complete: 1, pads: 2 });
    sim.jumpToLevel(5);
    frame(world, sim);
    expect(world.loaded).toEqual({ levels: [5], complete: 1, pads: 2 });
  });

  it('dispose empties the scene', () => {
    const sim = new RingsSim({ mapId: 'forest', mode: 'normal', route: 'endless', flightModel: carried });
    const { scene, world } = makeWorld();
    frame(world, sim, sim.currentLevel.spawnPos);
    expect(scene.children).toContain(world.root);
    world.dispose();
    world.dispose();
    expect(scene.children).not.toContain(world.root);
    expect(world.loaded).toEqual({ levels: [], complete: 0, pads: 0 });
    expect(DT).toBeGreaterThan(0);
  });
});
