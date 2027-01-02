import { describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import { RL_CAM_DEFAULT, RingsWorld } from '../src/app/rings/rings-scene.ts';
import { LANDSCAPE, LOW } from '../src/app/rings/rings-themes.ts';
import { FLOOR_SHADOW } from '../src/app/rings/gauntlet-forms.ts';
import { HORIZON } from '../src/app/rings/rings-backdrop.ts';
import { setSceneryDetail } from '../src/app/rings/scenery-detail.ts';
import { DT, TICK_RATE, stateQuat } from '../src/core/physics.ts';
import { DEG, angleBetweenDeg, qFromPYR, qRotate } from '../src/core/math.ts';
import {
  FLIGHT,
  LANDING,
  RING_GEOM,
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
/** The way it is going as it is carried: the camera looks along it. */
let carriedVel: readonly number[] = [0, 0, 30];

/** Carries the car to `target` in one tick (so the tick sees the move), and settles it on a deck under it. */
const carried: FlightModel = {
  id: 'test-carried',
  step(state, _input, platforms = []) {
    state.lastAction = null;
    if (target) { state.pos = [target[0], target[1], target[2]]; state.vel = [carriedVel[0], carriedVel[1], carriedVel[2]]; }
    const deck = platformUnder(state.pos[0], state.pos[2], platforms);
    // On it, not passing far below one that stands overhead.
    state.grounded = !!deck && Math.abs(state.pos[1] - deck.surfaceY - FLIGHT.carRestHeight) <= 1.5;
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

/** How far the car is carried in a frame (u): some 120 u/s, faster than it ever flies. */
let stride = 2;

/** Flies the car in a straight line to `to`: the picture of each frame follows from the last. */
function flyTo(world: RingsWorld, sim: RingsSim, to: readonly number[], each: () => void = () => {}) {
  const from = [...sim.state.pos], n = Math.max(1, Math.ceil(Math.hypot(...to.map((v, k) => v - from[k])) / stride));
  const way = Math.hypot(...to.map((v, k) => v - from[k])) || 1;
  carriedVel = to.map((v, k) => ((v - from[k]) / way) * 45);
  for (let i = 1; i <= n; i++) {
    frame(world, sim, from.map((v, k) => v + ((to[k] - v) * i) / n));
    each();
  }
  carriedVel = [0, 0, 30];
}

/** Flies through the rings `from` to before `to` of the current level. */
function flyRings(world: RingsWorld, sim: RingsSim, from: number, to: number, each?: () => void) {
  const rings = sim.currentLevel.rings;
  for (let i = from; i < to; i++) {
    flyTo(world, sim, rings[i].center, each);
    flyTo(world, sim, rings[i].center.map((v, k) => v + rings[i].normal[k]), each);
  }
}

/** From the last ring down onto the level's end pad, where the next level opens. */
function flyToPad(world: RingsWorld, sim: RingsSim, each?: () => void) {
  const pad = sim.currentLevel.endPlatform;
  flyTo(world, sim, [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]], each);
}

describe('RingsWorld on the Endless route', () => {
  it.each(['beach', 'caves', 'jungle', 'ice', 'fire', 'forest'] as const)('on %s nothing comes or goes in plain sight: what is in the picture is drawn', (mapId) => {
    const course = getEndlessCourse(mapId);
    const sim = new RingsSim({ mapId, mode: 'normal', route: 'endless', course, flightModel: carried });
    const { scene, world } = makeWorld();
    const th = RingsWorld.themeFor(course[0]);
    scene.fog = new THREE.Fog(th.bg, th.fogNear, th.fogFar);
    const levels = scene.getObjectByName('rings-levels')!;
    /** Everything in the scene that a level brought: its parts, and the pads. */
    const there = (): Set<THREE.Object3D> => {
      const out = new Set<THREE.Object3D>();
      for (const g of levels.children) {
        if (!g.visible) continue;
        if (g.name.startsWith('level-')) for (const o of g.children) out.add(o); else out.add(g);
      }
      return out;
    };
    const cam = new THREE.PerspectiveCamera(59, 16 / 9, 0.1, th.fogFar), view = new THREE.Frustum();
    const p = new THREE.Vector3(), m = new THREE.Matrix4();
    /** Whether a corner of `o` is in the picture, this side of the fog. */
    const inSight = (o: THREE.Object3D): boolean => {
      let seen = false;
      o.updateWorldMatrix(false, true);
      o.traverse((c) => {
        if (seen || !(c instanceof THREE.Mesh)) return;
        const pos = (c.geometry as THREE.BufferGeometry).getAttribute('position');
        for (let i = 0; i < (c instanceof THREE.InstancedMesh ? c.count : 1) && !seen; i++) {
          if (c instanceof THREE.InstancedMesh && c.instanceMatrix.array[i * 16 + 15] === 0) continue; // a copy not brought in yet
          for (let k = 0; k < pos.count && !seen; k += 3) {
            p.fromBufferAttribute(pos, k);
            if (c instanceof THREE.InstancedMesh) { c.getMatrixAt(i, m); p.applyMatrix4(m); }
            seen = view.containsPoint(p.applyMatrix4(c.matrixWorld));
          }
        }
      });
      return seen;
    };
    let before: Set<THREE.Object3D> | null = null, changes = 0;
    const popped: string[] = [];
    const look = () => {
      const f = world.sync(sim, 1, 'chase', 0, 1e-3);
      const now = there();
      if (before) {
        const moved = [...now].filter((o) => !before!.has(o)).concat([...before].filter((o) => !now.has(o)));
        if (moved.length) {
          changes += moved.length;
          cam.position.set(...f.camPos);
          cam.lookAt(...f.camLook);
          cam.updateMatrixWorld(true);
          cam.updateProjectionMatrix();
          view.setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
          for (const o of moved) if (inSight(o)) popped.push(`level ${sim.level}, ring ${sim.ringIndex + 1}: ${o.name || o.type} ${now.has(o) ? 'came' : 'went'}`);
        }
      }
      before = now;
    };
    frame(world, sim, course[0].spawnPos);
    look();
    for (let l = 0; l < 4; l++) {
      flyRings(world, sim, 0, sim.currentLevel.rings.length, look);
      flyToPad(world, sim, look);
      expect(sim.level, sim.phase + ' at ring ' + sim.ringIndex + ' ' + sim.awaitingPad).toBe(l + 2);
    }
    expect(changes).toBeGreaterThan(50);
    expect(popped.join('; ')).toBe('');
    world.dispose();
  });

  it('no land of a level that may be in the scene closes over the way of another, nor beside it', () => {
    // Beach turns back over itself: the land of level 4 stood over the last rings of level 7 and the first of level 8.
    const course = getEndlessCourse('beach');
    const { world } = makeWorld();
    const ray = new THREE.Raycaster(), from = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const buried: string[] = [];
    let looked = 0;
    for (let l = 0; l < 10; l++) {
      const group = world.wholeLevel(course, l);
      const land: THREE.Mesh[] = [];
      group.updateWorldMatrix(true, true);
      group.traverse((o) => { if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.userData[LANDSCAPE] === true) { (o.material as THREE.Material).side = THREE.DoubleSide; land.push(o); } });
      expect(land.length).toBeGreaterThan(0);
      for (let other = Math.max(0, l - 2); other <= l + 4; other++) {
        const way = [course[other].startPlatform.center, ...course[other].rings.map((r) => r.center), course[other].endPlatform.center];
        for (let i = 0; i + 1 < way.length; i++) for (let k = 0; k < 1; k += 0.2) for (const aside of [-30, 0, 30]) {
          const a = way[i], b = way[i + 1], dx = b[0] - a[0], dz = b[2] - a[2], d = Math.hypot(dx, dz) || 1;
          from.set(a[0] + dx * k - (dz / d) * aside, a[1] + (b[1] - a[1]) * k - 4, a[2] + dz * k + (dx / d) * aside);
          ray.set(from, up);
          looked++;
          if (ray.intersectObjects(land, false).length) buried.push(`land of ${l + 1} over level ${other + 1}, ring ${i + 1}`);
        }
      }
    }
    expect(looked).toBeGreaterThan(1000);
    expect([...new Set(buried)]).toEqual([]);
    world.dispose();
  });

  // In low poly, whose faces meet side to side; the finer land has a check of its own (mid-scenery.test.ts).
  it.each(['beach', 'ice', 'fire'] as const)('on %s the land is closed all round: the course comes back behind it and sees its far side', (mapId) => {
    setSceneryDetail('low');
    onTestFinished(() => setSceneryDetail('mid'));
    const course = getEndlessCourse(mapId);
    const { world } = makeWorld();
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let sides = 0, open = 0;
    for (let l = 0; l < 8; l++) {
      // Each level's by itself: the one that would go on from it may not be in the scene.
      const edges = new Map<string, number>();
      world.wholeLevel(course, l).traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o.userData[LANDSCAPE] !== true) return;
        const pos = (o.geometry as THREE.BufferGeometry).getAttribute('position');
        for (let t = 0; t < pos.count; t += 3) {
          v.forEach((p, k) => p.fromBufferAttribute(pos, t + k));
          for (let k = 0; k < 3; k++) {
            const a = v[k], b = v[(k + 1) % 3];
            // The sides of the land's own faces, up off the floor; what grows on it and its shade are smaller.
            if (a.distanceTo(b) < 38 || (a.y + b.y) / 2 < RING_GEOM.waterY + 6) continue;
            const ka = a.toArray().map(Math.round).join(), kb = b.toArray().map(Math.round).join();
            const key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
            edges.set(key, (edges.get(key) ?? 0) + 1);
          }
        }
      });
      for (const n of edges.values()) { sides++; if (n === 1) open++; }
    }
    expect(sides).toBeGreaterThan(500);
    expect(open / sides).toBeLessThan(0.005);
    world.dispose();
  });

  it('what the far rows hide is not drawn, and is drawn again as the car comes up to it', () => {
    const course = getEndlessCourse('beach');
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { scene, world } = makeWorld();
    const th = RingsWorld.themeFor(course[0]);
    scene.fog = new THREE.Fog(th.bg, th.fogNear, th.fogFar);
    const levels = scene.getObjectByName('rings-levels')!;
    const pieces = () => levels.children.filter((g) => g.name.startsWith('level-')).flatMap((g) => g.children).filter((o) => o instanceof THREE.Mesh && o.userData[LANDSCAPE] !== true);
    const ball = new THREE.Sphere(), ahead = new THREE.Vector3(), cam = new THREE.Vector3();
    const left = new Set<THREE.Object3D>(), back = new Set<THREE.Object3D>();
    const look = () => {
      const f = world.sync(sim, 1, 'chase', 0, 1e-3);
      cam.set(...f.camPos);
      ahead.set(...f.camLook).sub(cam).normalize();
      for (const o of pieces()) {
        if (o.visible) { if (left.has(o)) back.add(o); continue; }
        o.updateWorldMatrix(true, false);
        const geo = (o as THREE.Mesh).geometry;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        ball.copy(geo.boundingSphere!).applyMatrix4(o.matrixWorld);
        // Anything nearer is out for another reason: it stood between the camera and the car.
        if (ball.center.sub(cam).dot(ahead) > th.fogFar) left.add(o);
      }
    };
    frame(world, sim, course[0].spawnPos);
    for (let l = 0; l < 2; l++) { flyRings(world, sim, 0, sim.currentLevel.rings.length, look); flyToPad(world, sim, look); }
    expect(left.size).toBeGreaterThan(5);
    // All but those of levels the car has not come to yet.
    for (const g of levels.children) if (g.name === 'level-2') for (const o of g.children) if (left.has(o)) expect(back.has(o), o.name || o.type).toBe(true);
    world.dispose();
  });

  it('makes the next level ready from afar, keeps the one behind for the whole of the current one, and shares the pad', () => {
    const course = getEndlessCourse('jungle');
    const sim = new RingsSim({ mapId: 'jungle', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { scene, world } = makeWorld();
    const fog = RingsWorld.themeFor(course[0]);
    scene.fog = new THREE.Fog(fog.bg, fog.fogNear, fog.fogFar);
    frame(world, sim, course[0].spawnPos);
    // The next one is begun, but not made in the frame that starts the run.
    expect(world.loaded).toMatchObject({ levels: [1, 2], complete: 1 });

    // Made a step a frame, before the fog lets its first ring be seen; done by then too.
    const n = course[0].rings.length, first = course[1].rings[0].center;
    let done = Infinity;
    flyRings(world, sim, 0, n, () => {
      const off = Math.hypot(...first.map((v, k) => v - sim.state.pos[k]));
      if (world.loaded.complete > 1 && done === Infinity) done = off;
    });
    expect(done).toBeLessThan(Infinity);
    expect(done).toBeGreaterThan(fog.fogFar);
    // The pad between them is built once.
    expect(world.loaded).toEqual({ levels: [1, 2], complete: 2, pads: new Set([...course[0].platforms, ...course[1].platforms]).size });

    flyToPad(world, sim);
    expect(sim.level).toBe(2);
    // To the last ring of Level 2, Level 1 is still there: look back and it is where it was.
    flyRings(world, sim, 0, course[1].rings.length);
    expect(world.loaded.levels).toContain(1);
    // In Level 3 it goes, a part at a time, once it is behind the fog.
    flyToPad(world, sim);
    expect(sim.level).toBe(3);
    flyRings(world, sim, 0, Math.ceil(course[2].rings.length / 2));
    expect(world.loaded.levels).not.toContain(1);
    expect(world.loaded.levels).toContain(2);
  });

  it('makes the Gauntlet\'s next level ready a piece a frame, scenery and all, long before the car gets to it', () => {
    const course = getEndlessCourse('gauntlet');
    const sim = new RingsSim({ mapId: 'gauntlet', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { world } = makeWorld();
    frame(world, sim, course[0].spawnPos);
    const n = course[0].rings.length;
    // Only the level the car is in until the next is near enough to matter.
    flyRings(world, sim, 0, Math.floor(n / 3));
    expect(world.loaded.levels).toEqual([1]);
    let making = 0;
    flyRings(world, sim, Math.floor(n / 3), n - 10, () => { if (world.loaded.levels.length > world.loaded.complete) making++; });
    // Its scenery alone is some ten pieces of work: no one frame does it all.
    expect(making).toBeGreaterThan(12);
    expect(world.loaded).toMatchObject({ levels: [1, 2], complete: 2 });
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
      for (let i = 0; i < n && world.loaded.levels.length < 2; i++) flyRings(world, sim, i, i + 1);
      expect(world.loaded.levels).toEqual([1, 2]);
      let frames = 0, building = 0;
      for (; frames < 4000 && world.loaded.complete < 2; frames++) {
        sim.stepTick({ ...NEUTRAL, gas: 1 });
        if (world.sync(sim, 0, 'chase', 0, 1 / 60).building) building++;
      }
      const idle = world.sync(sim, 0, 'chase', 0, 1 / 60).building;
      // Into the level, where all of it is in the scene.
      for (let i = sim.ringIndex; i < n; i++) passRing(world, sim, i);
      const pad = course[0].endPlatform;
      const loaded = world.loaded;
      frame(world, sim, [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]]);
      expect(sim.level).toBe(2);
      let meshes = 0, corners = 0;
      scene.getObjectByName('level-2')!.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        meshes++;
        corners += (o.geometry as THREE.BufferGeometry).attributes.position.count * (o instanceof THREE.InstancedMesh ? o.count : 1);
      });
      return { frames, building, idle, made: { meshes, corners, loaded } };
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
  }, 30_000);

  it.each(['gauntlet', 'fire'] as const)('on %s finishes the work left part done when the car is suddenly where the level shows', (mapId) => {
    const course = getEndlessCourse(mapId);
    const sim = new RingsSim({ mapId, mode: 'normal', route: 'endless', course, flightModel: carried });
    const { world } = makeWorld();
    world.buildBudgetMs = 4;
    let now = 0;
    world.clock = () => (now += 4); // a slice or two a frame
    const lvl1 = course[0], n = lvl1.rings.length;
    frame(world, sim, lvl1.spawnPos);
    for (let i = 0; i < n && world.loaded.levels.length < 2; i++) flyRings(world, sim, i, i + 1);
    for (let f = 0; f < 3; f++) frame(world, sim);
    expect(world.loaded.levels).toEqual([1, 2]);
    expect(world.loaded.complete).toBe(1);
    for (let i = sim.ringIndex; i < n; i++) passRing(world, sim, i);
    const pad = lvl1.endPlatform;
    frame(world, sim, [pad.center[0], pad.surfaceY + FLIGHT.carRestHeight, pad.center[2]]);
    expect(sim.level).toBe(2);
    expect(world.loaded.levels.slice(0, 2)).toEqual([1, 2]);
    expect(world.loaded.complete).toBeGreaterThanOrEqual(2);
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

  it('has the world cast and take shadows only under the realistic picture, and gives the flags back after it', () => {
    const course = getEndlessCourse('forest');
    const sim = new RingsSim({ mapId: 'forest', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { scene, world } = makeWorld();
    frame(world, sim, course[0].spawnPos);
    const flags = (): string[] => {
      const out: string[] = [];
      scene.traverse((o) => { if (o instanceof THREE.Mesh) out.push(`${o.castShadow ? 'c' : '-'}${o.receiveShadow ? 'r' : '-'}`); });
      return out;
    };
    const plain = flags();
    // As it has always been: nothing of the world is drawn into the shadow map, and only the decks look it up.
    expect(plain.some((f) => f[0] === 'c')).toBe(false);
    expect(plain.filter((f) => f === '-r').length).toBeGreaterThan(0);

    world.setRealistic(true);
    const lit = (o: THREE.Mesh): boolean => {
      const m: THREE.Material = Array.isArray(o.material) ? o.material[0] : o.material;
      return (m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshStandardMaterial) && !m.transparent && m.depthWrite;
    };
    let solid = 0, casting = 0, low = 0;
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (!lit(o)) { expect(o.castShadow || o.receiveShadow).toBe(false); return; } // signals, glows and see-through things stay out
      solid++;
      expect(o.receiveShadow).toBe(true);
      if (o.castShadow) casting++;
      if (o.userData[LOW] === true) { low++; expect(o.castShadow).toBe(false); } // the clutter on the floor is too low to be worth the pass
    });
    expect(solid).toBeGreaterThan(10);
    expect(low).toBeGreaterThan(0);
    expect(casting).toBe(solid - 1 - low); // all but the clutter and the floor, which lies under everything

    world.setRealistic(false);
    expect(flags()).toEqual(plain);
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


  it('after a death, the respawn level and the level behind the pad are whole, as its gold ring is still solid', () => {
    const course = getEndlessCourse('ice');
    const sim = new RingsSim({ mapId: 'ice', mode: 'normal', route: 'endless', course, flightModel: carried });
    const { scene, world } = makeWorld();
    frame(world, sim, course[0].spawnPos);
    flyRings(world, sim, 0, course[0].rings.length);
    flyToPad(world, sim);
    expect(sim.level).toBe(2);
    flyRings(world, sim, 0, 2);
    const parts = (n: number) => scene.getObjectByName('level-' + n)?.children.length;
    const had = [parts(1), parts(2)];
    sim.triggerReset('manual');
    for (let f = 0; f < TICK_RATE; f++) frame(world, sim, undefined, NEUTRAL); // nothing pressed: the car waits on the pad
    expect(sim.phase).toBe('ready');
    expect(sim.level).toBe(2);
    expect(sim.previousLevel).toBe(course[0]);
    expect(world.loaded.levels).toEqual(expect.arrayContaining([1, 2]));
    expect([parts(1), parts(2)]).toEqual(had);
  });

  it('another map, or another way of flying the same one, starts with nothing of the run before it in the scene', () => {
    const { scene, world } = makeWorld();
    const levels = scene.getObjectByName('rings-levels')!;
    const run = (mapId: 'beach' | 'ice', route: 'endless' | 'course') => new RingsSim(
      route === 'endless' ? { mapId, mode: 'normal', route, course: getEndlessCourse(mapId), flightModel: carried } : { mapId, mode: 'normal', route, flightModel: carried },
    );
    /** What a run that begins in an empty scene has in it. */
    const fresh = (sim: RingsSim): number => {
      const w = makeWorld();
      frame(w.world, sim);
      const n = w.scene.getObjectByName('rings-levels')!.children.length;
      w.world.dispose();
      return n;
    };
    const first = run('beach', 'endless');
    frame(world, first, first.course[0].spawnPos);
    for (let l = 0; l < 2; l++) { flyRings(world, first, 0, first.currentLevel.rings.length); flyToPad(world, first); }
    expect(world.loaded.levels.length).toBeGreaterThan(2);
    for (const [mapId, route] of [['ice', 'endless'], ['beach', 'endless'], ['beach', 'course'], ['beach', 'endless'], ['ice', 'course']] as const) {
      const sim = run(mapId, route);
      frame(world, sim);
      expect(levels.children.length, `${mapId}, ${route}`).toBe(fresh(run(mapId, route)));
      expect(new Set(world.loaded.levels).size, `${mapId}, ${route}`).toBe(world.loaded.levels.length);
    }
    world.dispose();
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
