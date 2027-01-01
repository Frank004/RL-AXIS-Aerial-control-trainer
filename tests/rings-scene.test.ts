import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RL_CAM_DEFAULT, RingsWorld } from '../src/app/rings/rings-scene.ts';
import { LANDSCAPE } from '../src/app/rings/rings-themes.ts';
import { FLOOR_SHADOW } from '../src/app/rings/gauntlet-forms.ts';
import { HORIZON } from '../src/app/rings/rings-backdrop.ts';
import { DT, TICK_RATE, stateQuat } from '../src/core/physics.ts';
import { DEG, angleBetweenDeg, qFromPYR, qRotate } from '../src/core/math.ts';
import {
  FLIGHT,
  LANDING,
  RingsSim,
  cloneFlightState,
  getEndlessCourse,
  lowestPoint,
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
  // A whole step a frame, whatever the clock says: how many frames a level takes must not hang on how fast this machine is.
  world.buildBudgetMs = 0;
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

  it('makes the Gauntlet\'s next level ready a piece a frame, scenery and all, before the car gets to it', () => {
    const course = getEndlessCourse('gauntlet');
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { scene, world } = makeWorld();
    const lvl1 = course[0];
    frame(world, sim, lvl1.spawnPos);
    const n = lvl1.rings.length;
    // Its scenery is far more work than a generated map's: it is started a dozen rings from the gold one, not three.
    for (let i = 0; i < n - 13; i++) passRing(world, sim, i);
    expect(world.loaded.levels).toEqual([1]);
    passRing(world, sim, n - 13);
    expect(world.loaded.levels).toEqual([1, 2]);
    // Its scenery alone is some ten pieces of work: no one frame does it all.
    let frames = 0;
    for (; frames < 90 && world.loaded.complete < 2; frames++) frame(world, sim);
    expect(world.loaded.complete).toBe(2);
    expect(frames).toBeGreaterThan(12);
    // Made early, shown where a next level always was, three rings from the gold one: until then nothing of it is drawn.
    const shown = () => scene.getObjectByName('rings-levels')?.children.filter((g) => g.name.startsWith('level-') && g.visible).length;
    expect(shown()).toBe(1);
    for (let i = n - 12; i < n - 4; i++) passRing(world, sim, i);
    expect(shown()).toBe(1);
    passRing(world, sim, n - 4);
    expect(sim.ringIndex).toBe(n - 3);
    expect(shown()).toBe(2);
    // And the level the car is in is always shown, the moment it becomes that.
    for (let i = n - 3; i < n; i++) passRing(world, sim, i);
    const pad = lvl1.endPlatform;
    frame(world, sim, [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]]);
    expect(sim.level).toBe(2);
    expect(shown()).toBe(2);
  });

  it('gives the making of the next level a few milliseconds of each frame, leaving long pieces of work part done, and ends with the same level', () => {
    const course = getEndlessCourse('gauntlet');
    const run = (budget: number, tick: number) => {
      const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', route: 'endless', course, flightModel: carried });
      const { scene, world } = makeWorld();
      world.buildBudgetMs = budget;
      // A clock that moves on by `tick` ms each time it is read: every slice of work "takes" that long.
      let now = 0;
      world.clock = () => (now += tick);
      frame(world, sim, course[0].spawnPos);
      const n = course[0].rings.length;
      for (let i = 0; i <= n - 13; i++) passRing(world, sim, i);
      expect(world.loaded.levels).toEqual([1, 2]);
      let frames = 0, building = 0;
      for (; frames < 4000 && world.loaded.complete < 2; frames++) {
        sim.stepTick({ ...NEUTRAL, gas: 1 });
        if (world.sync(sim, 0, 'chase', 0, 1 / 60).building) building++;
      }
      const idle = world.sync(sim, 0, 'chase', 0, 1 / 60).building;
      let meshes = 0, corners = 0;
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        meshes++;
        corners += (o.geometry as THREE.BufferGeometry).attributes.position.count * (o instanceof THREE.InstancedMesh ? o.count : 1);
      });
      return { frames, building, idle, made: { meshes, corners, loaded: world.loaded } };
    };
    const whole = run(0, 1); // a whole piece of work a frame
    const sliced = run(4, 1); // some four slices a frame
    const quick = run(4, 0); // work that takes no time at all: nothing to wait for
    expect(whole.made.loaded.complete).toBe(2);
    // Far more frames than pieces of work: the long ones were left part done and taken up again.
    expect(sliced.frames).toBeGreaterThan(whole.frames * 4);
    expect(quick.frames).toBe(0);
    // A frame that did some of the work says so (it is left out of the count that sets the resolution); one that did none does not.
    expect(sliced.building).toBe(sliced.frames);
    expect(sliced.idle).toBe(false);
    // However it was cut up, the same level came of it.
    expect(sliced.made).toEqual(whole.made);
    expect(quick.made).toEqual(whole.made);
  });

  it('finishes a piece of work left part done when the car gets to the level first', () => {
    const course = getEndlessCourse('gauntlet');
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { world } = makeWorld();
    world.buildBudgetMs = 4;
    let now = 0;
    world.clock = () => (now += 4); // a slice or two a frame: the level is nowhere near made when the car arrives
    const lvl1 = course[0];
    frame(world, sim, lvl1.spawnPos);
    const n = lvl1.rings.length;
    for (let i = 0; i < n; i++) passRing(world, sim, i);
    expect(world.loaded.levels).toEqual([1, 2]);
    expect(world.loaded.complete).toBe(1);
    const pad = lvl1.endPlatform;
    frame(world, sim, [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]]);
    expect(sim.level).toBe(2);
    expect(world.loaded.complete).toBe(2);
  });

  it('the floor is one colour under its grid, in full detail and in low, and what lies on it does not hang on a hair of depth', () => {
    const { scene, world } = makeWorld();
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', route: 'endless' });
    world.sync(sim, 0, 'chase', 0, 1 / 60);
    const floors: THREE.Mesh[] = [];
    scene.traverse((o) => { if (o instanceof THREE.Mesh && o.geometry instanceof THREE.PlaneGeometry && o.geometry.parameters.width === 3600) floors.push(o); });
    expect(floors.length).toBe(1);
    const mat = floors[0].material as THREE.MeshStandardMaterial;
    const plain = () => [mat.map, mat.roughnessMap, mat.metalnessMap, mat.normalMap, mat.bumpMap, mat.emissiveMap, mat.alphaMap].every((m) => m === null);
    expect(plain()).toBe(true);
    for (const low of [true, false]) {
      world.setLowDetail(low);
      world.sync(sim, 0, 'chase', 0, 1 / 60);
      expect(plain()).toBe(true);
    }
    // Drawn behind where it lies, so its grid and the painted shadows always win over it.
    expect(mat.polygonOffset).toBe(true);
    expect(mat.polygonOffsetFactor).toBeGreaterThan(0);
    expect(mat.polygonOffsetUnits).toBeGreaterThan(0);

    // The grid is still there, and its lines leave nothing in the depth buffer for a shadow to be cut by.
    const grids: THREE.GridHelper[] = [];
    scene.traverse((o) => { if (o instanceof THREE.GridHelper && o.parent === floors[0].parent) grids.push(o); });
    expect(grids.length).toBe(1);
    expect((grids[0].material as THREE.Material).depthWrite).toBe(false);

    // The Gauntlet's shadows on the floor: above the grid, see-through, and writing no depth themselves.
    const shadows: THREE.Mesh[] = [];
    scene.traverse((o) => { if (o instanceof THREE.Mesh && o.name === FLOOR_SHADOW) shadows.push(o); });
    expect(shadows.length).toBeGreaterThan(0);
    for (const s of shadows) {
      const m = s.material as THREE.MeshBasicMaterial;
      expect(m.transparent && !m.depthWrite && m.depthTest).toBe(true);
      expect(s.geometry.getAttribute('position').getY(0)).toBeGreaterThan(grids[0].position.y);
    }
    world.dispose();
  });

  it('hides the far landscape when the player turns it off, and brings it back', () => {
    const course = getEndlessCourse('forest');
    const sim = new RingsSim({ mapId: 'forest', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { scene, world } = makeWorld();
    frame(world, sim, course[0].spawnPos);
    // Of the landscape's batches, those drawn: some of them are past the fog at any time, and left out for that.
    const seen = (): { land: number; drawn: number; rows: number } => {
      let land = 0, drawn = 0, rows = 0;
      scene.traverse((o) => {
        if (o.userData[LANDSCAPE] === true) { land++; if (o.visible) drawn++; }
        if (o.name === HORIZON && o.visible) rows++;
      });
      return { land, drawn, rows };
    };
    const on = seen();
    expect(on.land).toBeGreaterThan(1);
    expect(on.drawn).toBeGreaterThan(0);
    expect(on.rows).toBe(1);
    world.setLandscape(false);
    frame(world, sim);
    expect(seen()).toEqual({ land: on.land, drawn: 0, rows: 0 });
    world.setLandscape(true);
    frame(world, sim);
    expect(seen()).toEqual(on);
  });

  it('leaves the scenery past the fog out of the picture, and brings it in as the car comes up to it', () => {
    const course = getEndlessCourse('forest');
    const sim = new RingsSim({ mapId: 'forest', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { scene, world } = makeWorld();
    const far = 520;
    scene.fog = new THREE.Fog(0x000000, 190, far);
    const ball = new THREE.Sphere(), cam = new THREE.Vector3(), ahead = new THREE.Vector3();
    /** The batches of scenery, each with how far past the fog its nearest point is along the view (under zero: this side of it). */
    const look = (pos: readonly number[]): Map<THREE.InstancedMesh, number> => {
      frame(world, sim, pos);
      for (let i = 0; i < 400 && world.loaded.complete < world.loaded.levels.length; i++) frame(world, sim, pos);
      expect(world.loaded.complete).toBe(world.loaded.levels.length);
      const f = world.sync(sim, 0, 'chase', 0, 1 / 60);
      cam.set(...f.camPos);
      ahead.set(...f.camLook).sub(cam).normalize();
      const out = new Map<THREE.InstancedMesh, number>();
      scene.traverse((o) => {
        if (!(o instanceof THREE.InstancedMesh) || o.userData.off === true) return;
        o.updateWorldMatrix(true, false);
        ball.copy(o.boundingSphere!).applyMatrix4(o.matrixWorld);
        out.set(o, ball.center.clone().sub(cam).dot(ahead) - ball.radius - far);
      });
      return out;
    };
    const tris = (o: THREE.InstancedMesh): number => (o.count * o.geometry.getAttribute('position').count) / 3;

    const start = look(course[0].spawnPos);
    let all = 0, drawn = 0, hidden = 0;
    for (const [o, past] of start) {
      all += tris(o);
      if (o.visible) drawn += tris(o); else { hidden++; expect(past).toBeGreaterThanOrEqual(0); }
      // Nothing this side of the fog is ever left out.
      if (past < 0) expect(o.visible, o.name).toBe(true);
    }
    expect(hidden).toBeGreaterThan(10);
    expect(drawn).toBeLessThan(all * 0.9);

    // Further along the course, what was in the fog ahead is now in the picture.
    const r = course[0].rings[Math.floor(course[0].rings.length * 0.6)];
    const later = look([r.center[0], r.center[1], r.center[2]]);
    let came = 0;
    for (const [o, past] of later) {
      if (past < 0) expect(o.visible, o.name).toBe(true);
      if (o.visible && (start.get(o) ?? -1) >= 0) came++;
    }
    expect(came).toBeGreaterThan(0);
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

  it('with the boost tank on, every ring of the level shows its boost wall until it is passed; off, none does', () => {
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal', flightModel: carried, boostTank: true });
    const { world } = makeWorld();
    frame(world, sim, sim.currentLevel.spawnPos);
    const n = sim.currentLevel.rings.length;
    expect(world.wallsShown(1)).toBe(n);
    passRing(world, sim, 0);
    expect(sim.ringIndex).toBe(1);
    expect(world.wallsShown(1)).toBe(n - 1);
    // A death brings the level's rings back, walls and all.
    sim.triggerReset('manual');
    for (let i = 0; i < TICK_RATE; i++) frame(world, sim, undefined, NEUTRAL);
    expect(sim.phase).toBe('ready');
    expect(world.wallsShown(1)).toBe(n);

    const plain = new RingsSim({ mapId: 'beach', mode: 'normal', flightModel: carried });
    const other = makeWorld().world;
    frame(other, plain, plain.currentLevel.spawnPos);
    expect(other.wallsShown(1)).toBe(0);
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

describe('RingsWorld free look', () => {
  it('looking all the way up from a pad keeps the camera above the deck, at the longest distance too', () => {
    for (const distance of [270, 400]) {
      const { world } = makeWorld();
      const sim = new RingsSim({ mapId: 'beach', mode: 'normal' });
      const deck = sim.currentLevel.startPlatform.surfaceY;
      const cam = { ...RL_CAM_DEFAULT, distance };
      let shot = world.sync(sim, 1, 'chase', 0, 1 / 60, cam);
      for (let f = 0; f < 60; f++) shot = world.sync(sim, 1, 'chase', f / 60, 1 / 60, cam, { x: 0, y: 1 });
      expect(shot.camPos[1]).toBeGreaterThan(deck);
      expect(shot.camLook[1]).toBeGreaterThan(shot.camPos[1]); // still looking up
    }
  });
});

describe('RingsWorld landing', () => {
  it('a jump right after a tilted landing shows the car as the sim has it, not the landing playing on in the air', () => {
    const { world } = makeWorld();
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal' });
    world.sync(sim, 1, 'chase', 0, 1 / 60);
    // Seven degrees nose up: the springs take the whole lean, so the landing plays from there.
    const q = qFromPYR(7, sim.currentLevel.spawnYawDeg, 0);
    sim.stepTick({ ...NEUTRAL, gas: 1 });
    sim.state.grounded = false;
    sim.state.pos[1] = sim.currentLevel.startPlatform.surfaceY + FLIGHT.carRestHeight + 1.2;
    sim.state.vel = [0, -12, 4];
    sim.state.rot[0] = q[0]; sim.state.rot[1] = q[1]; sim.state.rot[2] = q[2]; sim.state.rot[3] = q[3];
    sim.prev = cloneFlightState(sim.state);
    const show = (input: FlightInput) => {
      for (let k = 0; k < 2; k++) sim.stepTick(input);
      const shown = world.sync(sim, 1, 'chase', 0, 1 / 60);
      return angleBetweenDeg(shown.playerQuat, stateQuat(sim.state.rot));
    };
    let f = 0;
    while (!sim.state.grounded && f++ < 60) show(NEUTRAL);
    expect(sim.state.landSeq).toBe(1);
    expect(show({ ...NEUTRAL, jump: true })).toBeGreaterThan(2);
    expect(sim.state.grounded).toBe(false);
    show(NEUTRAL);
    expect(show(NEUTRAL)).toBeLessThan(1);
  });

  it('tips the car onto its wheels over several frames after a tilted landing, keeping it on the deck, and spawns it placed', () => {
    const { world } = makeWorld();
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal' });
    const pad = sim.currentLevel.startPlatform;
    const restY = pad.surfaceY + FLIGHT.carRestHeight;
    // Spawned: placed flat, no settle.
    world.sync(sim, 1, 'chase', 0, 1 / 60);
    // In the air over the start pad, nose up and rolled, coming down.
    const q = qFromPYR(24, sim.currentLevel.spawnYawDeg, -10);
    sim.state.grounded = false;
    sim.state.pos[1] = restY + 1.2;
    sim.state.vel = [0, -8, 4];
    sim.state.rot[0] = q[0]; sim.state.rot[1] = q[1]; sim.state.rot[2] = q[2]; sim.state.rot[3] = q[3];
    sim.prev = cloneFlightState(sim.state);

    const steps: number[] = [];
    let lowest = Infinity;
    let landedAt = -1;
    let tiltOnDeck = 0;
    let prevQ = world.sync(sim, 1, 'chase', 0, 1 / 60).playerQuat;
    for (let f = 1; f < 90; f++) {
      // Gas on the first tick starts the run; from there the car falls and sits on the pad.
      for (let k = 0; k < 2; k++) sim.stepTick(f === 1 && k === 0 ? { ...NEUTRAL, gas: 1 } : NEUTRAL);
      const shown = world.sync(sim, 1, 'chase', f / 60, 1 / 60);
      steps.push(angleBetweenDeg(prevQ, shown.playerQuat));
      prevQ = shown.playerQuat;
      lowest = Math.min(lowest, shown.playerPos[1] + lowestPoint(shown.playerQuat) - pad.surfaceY);
      if (landedAt < 0 && sim.state.grounded) landedAt = f;
      // On its tail wheels, not yet on the ground: the sim itself tips it over.
      if (!sim.state.grounded && sim.state.wheels > 0) tiltOnDeck = Math.max(tiltOnDeck, Math.acos(qRotate(shown.playerQuat, [0, 1, 0])[1]) * DEG);
    }
    expect(landedAt).toBeGreaterThan(0);
    expect(sim.state.landSeq).toBe(1);
    // Seen leaning with its first wheels on the deck, and flat by the end.
    expect(tiltOnDeck).toBeGreaterThan(10);
    expect(angleBetweenDeg(prevQ, stateQuat(sim.state.rot))).toBeLessThan(0.5);
    // No frame turns the car more than a few degrees, and the tyres never go under the deck past the springs' travel.
    expect(Math.max(...steps)).toBeLessThan(8);
    expect(lowest).toBeGreaterThanOrEqual(-LANDING.maxTravel - 1e-6);

    // A respawn places the car: no settle plays from the landing record.
    sim.triggerReset('manual');
    for (let i = 0; i < 2 * TICK_RATE; i++) sim.stepTick(NEUTRAL);
    expect(sim.phase).toBe('ready');
    const placed = world.sync(sim, 1, 'chase', 2, 1 / 60);
    expect(angleBetweenDeg(placed.playerQuat, stateQuat(sim.state.rot))).toBeLessThan(1e-6);
    expect(placed.playerPos[1]).toBeCloseTo(restY, 9);
  });
});

describe('The flash on the next ring when one is passed', () => {
  const flashOf = (scene: THREE.Scene): THREE.Mesh => {
    const found: THREE.Mesh[] = [];
    scene.traverse((o) => { if (o instanceof THREE.Mesh && o.geometry instanceof THREE.TorusGeometry && o.geometry.parameters.radius === 1) found.push(o); });
    expect(found.length).toBe(1); // one mesh for every ring
    return found[0];
  };

  it('opens out from the ring after the one the car flew through and is gone a third of a second later', () => {
    const { scene, world } = makeWorld();
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal', route: 'endless', flightModel: carried });
    world.sync(sim, 0, 'chase', 0, 1 / 60);
    const flash = flashOf(scene), mat = flash.material as THREE.MeshBasicMaterial;
    expect(flash.visible).toBe(false);

    // The ring flown through is behind the camera by then; the next one is what the player looks at.
    const ring = sim.currentLevel.rings[1];
    passRing(world, sim, 0);
    expect(sim.ringIndex).toBe(1);
    expect(flash.visible).toBe(true);
    expect(flash.position.toArray()).toEqual([...ring.center]);
    expect(flash.scale.x).toBeCloseTo(ring.radius, 6);
    const bright = mat.opacity;
    expect(bright).toBeGreaterThan(0.5);
    // It writes no depth: it is light, not a thing in the world. Its shader is asked for before it first shows.
    expect(flash.userData.warm).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.blending).toBe(THREE.AdditiveBlending);

    world.sync(sim, 0, 'chase', 0.2, 1 / 60);
    expect(flash.visible).toBe(true);
    expect(flash.scale.x).toBeGreaterThan(ring.radius * 1.2);
    expect(mat.opacity).toBeLessThan(bright * 0.5);

    world.sync(sim, 0, 'chase', 0.4, 1 / 60);
    expect(flash.visible).toBe(false);
  });

  it('is left out of the lighter drawing, and a level shown already cleared does not flash', () => {
    const { scene, world } = makeWorld();
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal', route: 'endless', flightModel: carried });
    world.sync(sim, 0, 'chase', 0, 1 / 60);
    const flash = flashOf(scene);
    world.setLowDetail(true);
    passRing(world, sim, 0);
    expect(sim.ringIndex).toBe(1);
    expect(flash.visible).toBe(false);
    // Back in full detail nothing plays late: the pass was not kept.
    world.setLowDetail(false);
    world.sync(sim, 0, 'chase', 0.05, 1 / 60);
    expect(flash.visible).toBe(false);
  });
});
