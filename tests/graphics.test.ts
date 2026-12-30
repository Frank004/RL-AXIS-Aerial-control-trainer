/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TYRE, WHEEL_PART, assembleCar, coarseShape, joinShape } from '../src/app/car-assembly.ts';
import { buildCar, CAR_KINDS } from '../src/app/cars.ts';
import { RingsWorld } from '../src/app/rings/rings-scene.ts';
import { RINGS_MAPS } from '../src/core/rings/constants.ts';
import { getRingsLevel } from '../src/core/rings/course.ts';
import { flatMap, roughnessMap } from '../src/app/surface-maps.ts';

const triangles = (root: THREE.Object3D) => {
  let n = 0;
  root.traverse((o) => { if (o instanceof THREE.Mesh) n += (o.geometry.index ?? o.geometry.getAttribute('position')).count / 3; });
  return n;
};
const meshes = (root: THREE.Object3D) => { const out: THREE.Mesh[] = []; root.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); }); return out; };

describe.each(CAR_KINDS)('assembled %s car', (kind) => {
  const src = buildCar(kind);
  const car = assembleCar(src, true);

  it('keeps every triangle and the size of the model in far fewer meshes', () => {
    expect(triangles(car)).toBe(triangles(src));
    expect(meshes(car).length).toBeLessThan(meshes(src).length / 2);
    const a = new THREE.Box3().setFromObject(src), b = new THREE.Box3().setFromObject(car);
    expect(a.min.distanceTo(b.min)).toBeLessThan(1e-3);
    expect(a.max.distanceTo(b.max)).toBeLessThan(1e-3);
  });

  it('keeps four tyres, two in front, each on its own wheel centre with its details', () => {
    const tyres = meshes(car).filter((m) => TYRE.test(m.name));
    expect(tyres).toHaveLength(4);
    expect(tyres.filter((t) => t.position.z > 0)).toHaveLength(2);
    for (const part of meshes(car).filter((m) => WHEEL_PART.test(m.name))) {
      expect(tyres.some((t) => t.position.distanceTo(part.position) < 1e-3)).toBe(true);
    }
  });

  it('gives every part vertex colours, so the whole car shares one shader', () => {
    for (const m of meshes(car)) expect(m.geometry.hasAttribute('color')).toBe(true);
  });

  it('casts its shadow with a much lighter shape of the same size', () => {
    const shape = joinShape(src, () => true), coarse = coarseShape(shape, 0.09);
    expect(coarse.index!.count).toBeLessThan(shape.index!.count / 2);
    shape.computeBoundingBox(); coarse.computeBoundingBox();
    expect(shape.boundingBox!.max.distanceTo(coarse.boundingBox!.max)).toBeLessThan(0.09);
  });

  it('ships occlusion baked into the model, with no images inside', () => {
    const b = readFileSync(new URL(`../public/models/${kind}.glb`, import.meta.url));
    const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { images?: unknown; meshes: { primitives: { attributes: Record<string, number> }[] }[] };
    expect(json.images).toBeUndefined();
    const lit = json.meshes.filter((m) => 'COLOR_0' in m.primitives[0].attributes);
    expect(lit.length).toBeGreaterThan(json.meshes.length * 0.8);
  });
});

it('the roughness map tiles: its opposite edges differ no more than neighbouring texels', () => {
  const { data, width: n } = roughnessMap().image as { data: Uint8Array; width: number };
  const g = (x: number, y: number) => data[(y * n + x) * 4 + 1];
  let seam = 0, inside = 0;
  for (let y = 0; y < n; y++) { seam = Math.max(seam, Math.abs(g(0, y) - g(n - 1, y))); for (let x = 1; x < n; x++) inside = Math.max(inside, Math.abs(g(x, y) - g(x - 1, y))); }
  expect(seam).toBeLessThanOrEqual(inside);
});

// A material feature one mesh has and another lacks is one more shader to compile while the player
// waits; without a graphics card each costs a quarter of a second. See docs/PERFORMANCE.md.
it.each(RINGS_MAPS)('every lit surface of Rings %s has the car paint\'s shader, and dropping the detail recompiles none', (map) => {
  const scene = new THREE.Scene();
  const world = new RingsWorld(scene);
  (world as unknown as { ensureSegment(route: string, level: unknown, immediate: boolean): unknown }).ensureSegment('levels', getRingsLevel(1, map), true);
  const lit = () => meshes(scene).flatMap((mesh) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
    .filter((m) => m instanceof THREE.MeshStandardMaterial).map((material) => ({ mesh, material })));
  const check = () => {
    for (const { mesh, material } of lit()) {
      expect(material.vertexColors).toBe(true);
      expect(mesh.geometry.hasAttribute('color')).toBe(true);
      expect(material.roughnessMap).not.toBeNull();
    }
  };
  expect(lit().length).toBeGreaterThan(5);
  check();
  const versions = lit().map((x) => x.material.version);
  expect(lit().some((x) => x.material.roughnessMap === roughnessMap())).toBe(true);
  world.setLowDetail(true);
  check();
  expect(lit().every((x) => x.material.roughnessMap === flatMap())).toBe(true);
  expect(lit().map((x) => x.material.version)).toEqual(versions);
  world.dispose();
});
