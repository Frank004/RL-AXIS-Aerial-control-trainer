import * as THREE from 'three';
import { RING_GEOM, type RingsLevel, type RingsMapId } from '../../core/rings/index.ts';
import { REDWOOD_TOP, worldKit } from './rings-props.ts';

export interface RingsWorldTheme {
  id: RingsMapId;
  sky: number;
  fogNear: number;
  fogFar: number;
  floorColor: number;
  floorEmissive: number;
  floorRoughness: number;
  gridMain: number;
  gridSub: number;
  padStart: number;
  padEnd: number;
  padRimStart: number;
  padRimEnd: number;
  padCol: number;
  ringNext: number;
  ringNextGlow: number;
  ringCheckpoint: number;
  ringUpcoming: number;
  ringUpcomingEmissive: number;
  ringPassed: number;
  ringPassedEmissive: number;
  pillar: number;
  beacon: number;
  guideLine: number;
  particleColor: number;
  particleRise: number;
}

export const RINGS_THEMES: Record<RingsMapId, RingsWorldTheme> = {
  beach: {
    id: 'beach',
    sky: 0x165578,
    fogNear: 115,
    fogFar: 600,
    floorColor: 0x0c667d,
    floorEmissive: 0x03222b,
    floorRoughness: 0.28,
    gridMain: 0x52e5d5,
    gridSub: 0x0d5066,
    padStart: 0x7d6042,
    padEnd: 0x8f6b43,
    padRimStart: 0x2ee6c5,
    padRimEnd: 0xffc857,
    padCol: 0x5c4835,
    ringNext: 0x2ee6c5,
    ringNextGlow: 0xa6fff0,
    ringCheckpoint: 0xffb74d,
    ringUpcoming: 0x3582a1,
    ringUpcomingEmissive: 0x0a2e3d,
    ringPassed: 0x4be39a,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x7c654b,
    beacon: 0xffd166,
    guideLine: 0x8cf7e6,
    particleColor: 0xd9fff8,
    particleRise: 2.2,
  },
  ice: {
    id: 'ice',
    sky: 0x0b1a2e,
    fogNear: 95,
    fogFar: 520,
    floorColor: 0x0d2744,
    floorEmissive: 0x020c18,
    floorRoughness: 0.35,
    gridMain: 0x2e6f9e,
    gridSub: 0x133457,
    padStart: 0x162b48,
    padEnd: 0x1e2b42,
    padRimStart: 0x4fe3ff,
    padRimEnd: 0xffb238,
    padCol: 0x152c47,
    ringNext: 0x4fe3ff,
    ringNextGlow: 0x9ef4ff,
    ringCheckpoint: 0xffb238,
    ringUpcoming: 0x4b7ea8,
    ringUpcomingEmissive: 0x091d33,
    ringPassed: 0x3ddc97,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x2a577d,
    beacon: 0xffc857,
    guideLine: 0x6be8ff,
    particleColor: 0xcceeff,
    particleRise: -3.5,
  },
  forest: {
    id: 'forest',
    sky: 0x0d2219,
    fogNear: 85,
    fogFar: 480,
    floorColor: 0x112b1b,
    floorEmissive: 0x04120a,
    floorRoughness: 0.78,
    gridMain: 0x347849,
    gridSub: 0x163622,
    padStart: 0x3b2c1e,
    padEnd: 0x423322,
    padRimStart: 0x56e37a,
    padRimEnd: 0xffcc4d,
    padCol: 0x2e2116,
    ringNext: 0x56e37a,
    ringNextGlow: 0xb8ffca,
    ringCheckpoint: 0xffc857,
    ringUpcoming: 0x3a6e52,
    ringUpcomingEmissive: 0x0a2417,
    ringPassed: 0x8ef5a8,
    ringPassedEmissive: 0x123d21,
    pillar: 0x523925,
    beacon: 0xffe066,
    guideLine: 0x88f7a6,
    particleColor: 0xc8ff70,
    particleRise: 1.8,
  },
  fire: {
    id: 'fire',
    sky: 0x1c0a0a,
    fogNear: 85,
    fogFar: 480,
    floorColor: 0x3d0f06,
    floorEmissive: 0x4d1404,
    floorRoughness: 0.45,
    gridMain: 0xff6229,
    gridSub: 0x2b0a06,
    padStart: 0x21191d,
    padEnd: 0x2c1b1d,
    padRimStart: 0xff6b35,
    padRimEnd: 0xffd54f,
    padCol: 0x1c1215,
    ringNext: 0xff6b35,
    ringNextGlow: 0xffcc88,
    ringCheckpoint: 0xffd54f,
    ringUpcoming: 0x8a3b2c,
    ringUpcomingEmissive: 0x330d05,
    ringPassed: 0x3ddc97,
    ringPassedEmissive: 0x0b3b24,
    pillar: 0x3a2426,
    beacon: 0xffe082,
    guideLine: 0xff9a5c,
    particleColor: 0xff8a33,
    particleRise: 7.5,
  },
};

/** Name of the ground-clutter mesh: the first thing dropped when a machine struggles. */
export const GROUND_CLUTTER = 'ground-clutter';

/** Stable 0..1 value from two numbers: scenery variation never touches the course generator. */
function hash2(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Populates the instanced scenery of a level: four detailed landmark models per world plus one
 * layer of low ground clutter (5 draw calls in all, whatever the number of props). The models
 * are cached per world, so a level load only writes instance matrices.
 */
export function buildWorldScenery(level: RingsLevel, target: THREE.Group): void {
  const kit = worldKit(level.mapId);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  // 1. Landmarks: each prop picks a model by its variant and is clamped to a natural proportion.
  const groups: (typeof level.props)[] = kit.props.map(() => []);
  for (const p of level.props) {
    const idx = kit.props.findIndex((m) => p.variant < m.upTo);
    groups[idx < 0 ? kit.props.length - 1 : idx].push(p);
  }
  kit.props.forEach((model, m) => {
    const list = groups[m];
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(model.geometry, kit.material, list.length);
    list.forEach((p, i) => {
      const r = p.radius * model.spread; // never wider than the prop's cleared footprint
      const h = Math.max(r * model.aspect[0], Math.min(r * model.aspect[1], p.height));
      dummy.position.set(p.pos[0], RING_GEOM.waterY - 0.25, p.pos[2]);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(r, h, r);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      const light = 0.86 + hash2(p.pos[0], p.pos[2]) * 0.2;
      const warm = (hash2(p.pos[2], p.yaw) - 0.5) * 0.08;
      inst.setColorAt(i, tint.setRGB(light * (1 + warm), light, light * (1 - warm)));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    target.add(inst);
  });

  // 2. Ground clutter near the flight path (floes, mossy stones, lava slabs, sandbars). It stays
  //    under a couple of units tall, below the camera floor, and clear of the platform columns.
  const spots: [number, number, number, number][] = [];
  level.rings.forEach((ring, i) => {
    for (let k = 0; k < 4; k++) {
      const ang = hash2(i * 3.1 + k, level.number * 1.7) * Math.PI * 2;
      const dist = 16 + hash2(i + k * 5.3, level.number + 9) * 82;
      const x = ring.center[0] + Math.cos(ang) * dist;
      const z = ring.center[2] + Math.sin(ang) * dist;
      const size = 4.5 + hash2(x, z) * 7;
      const blocked = level.platforms.some((pl) => Math.hypot(x - pl.center[0], z - pl.center[2]) < Math.hypot(pl.halfWidth, pl.halfLength) + size + 4)
        || level.obstacles.some((ob) => Math.hypot(x - ob.base[0], z - ob.base[2]) < ob.baseRadius * 1.3 + size);
      if (!blocked) spots.push([x, z, size, ang * 3]);
    }
  });
  if (spots.length) {
    const inst = new THREE.InstancedMesh(kit.scatter, kit.material, spots.length);
    spots.forEach(([x, z, size, yaw], i) => {
      dummy.position.set(x, RING_GEOM.waterY, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(size, 1, size);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.name = GROUND_CLUTTER;
    target.add(inst);
  }
}

export interface CameraOccluder {
  obj: THREE.Object3D;
  x: number;
  z: number;
  minY: number;
  maxY: number;
  radius: number;
}

/**
 * Builds the themed hazard spires (sea stacks, ice crystals, redwoods, lava spikes). Each one is
 * its own mesh, because the camera hides them one by one, but they all share two cached
 * models and one material. The models follow the collision cone (see `lathe`).
 */
export function buildWorldObstacles(level: RingsLevel, target: THREE.Group, occluders: CameraOccluder[]): void {
  if (!level.obstacles.length) return;
  const kit = worldKit(level.mapId);
  const forest = level.mapId === 'forest';
  level.obstacles.forEach((ob, i) => {
    const mesh = new THREE.Mesh(kit.obstacles[i % kit.obstacles.length], kit.material);
    mesh.position.set(ob.base[0], ob.base[1], ob.base[2]);
    mesh.rotation.y = hash2(ob.base[0], ob.base[2]) * Math.PI * 2;
    mesh.scale.set(ob.baseRadius, ob.height, ob.baseRadius);
    target.add(mesh);
    occluders.push({
      obj: mesh,
      x: ob.base[0],
      z: ob.base[2],
      minY: ob.base[1],
      maxY: ob.base[1] + ob.height * (forest ? REDWOOD_TOP : 1.04),
      radius: ob.baseRadius * (forest ? 1.5 : 1.15),
    });
  });
}
