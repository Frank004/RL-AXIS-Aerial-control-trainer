import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BOOST_TRAIL, Puffs, TYRE_SMOKE } from '../src/app/puffs.ts';

const alive = (p: Puffs): number[] => {
  const a = p.points.geometry.getAttribute('aAlpha'), out: number[] = [];
  for (let i = 0; i < a.count; i++) if (a.getX(i) > 0) out.push(i);
  return out;
};
const xOf = (p: Puffs, i: number) => p.points.geometry.getAttribute('position').getX(i);

describe('Puffs the car leaves behind', () => {
  it('keeps the tyre smoke as it was: grey, a veil over the picture, rising and growing', () => {
    expect(TYRE_SMOKE).toEqual({ max: 192, rate: 70, life: [0.9, 1.3], size: [0.5, 2.6], opacity: 0.5, color: 0xe4e8ee, glow: false, jitter: 0.2, scatter: 1.2, up: [0.6, 1.5], rise: 0.6, drag: 2.2, alongPath: false });
    const smoke = new Puffs();
    expect((smoke.points.material as THREE.ShaderMaterial).blending).toBe(THREE.NormalBlending);
    expect(smoke.points.geometry.getAttribute('position').count).toBe(192);
  });

  it('draws the boost trail as light, writes no depth, and is gone in under half a second', () => {
    const trail = new Puffs(BOOST_TRAIL), mat = trail.points.material as THREE.ShaderMaterial;
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    expect(mat.depthWrite).toBe(false);
    expect(BOOST_TRAIL.life[1]).toBeLessThan(0.5);
    // It thins out: smaller when it dies than when it is made.
    expect(BOOST_TRAIL.size[1]).toBeLessThan(BOOST_TRAIL.size[0]);
    const at = [new THREE.Vector3()];
    trail.step(1 / 60, 1, at, 1);
    trail.step(1 / 60, 1, at, 1);
    expect(trail.points.visible).toBe(true);
    for (let i = 0; i < 40; i++) trail.step(1 / 60, 0, at, 1); // the boost is let go: 0.67 s pass
    expect(alive(trail).length).toBe(0);
    expect(trail.points.visible).toBe(false);
  });

  it('lays the trail along the way the car came, so a fast car leaves a line and not beads', () => {
    const trail = new Puffs(BOOST_TRAIL), at = [new THREE.Vector3(0, 5, 0)];
    trail.step(1 / 30, 1, at, 1);
    at[0].x = 4;
    trail.step(1 / 30, 1, at, 1);
    trail.step(1 / 240, 0, at, 1); // a puff shows from the frame after it is made
    const xs = alive(trail).map((i) => xOf(trail, i));
    // Some of the second frame's puffs were made part of the way, not all at its end.
    expect(xs.filter((x) => x > 0.8 && x < 3.2).length).toBeGreaterThan(0);
  });

  it('does not lay a trail across the map when the car is put somewhere else', () => {
    const trail = new Puffs(BOOST_TRAIL), at = [new THREE.Vector3(0, 5, 0)];
    trail.step(1 / 30, 1, at, 1);
    at[0].x = 300;
    trail.step(1 / 30, 1, at, 1);
    trail.step(1 / 240, 0, at, 1);
    expect(alive(trail).some((i) => xOf(trail, i) > 290)).toBe(true);
    for (const i of alive(trail)) expect(Math.abs(xOf(trail, i)) < 3 || Math.abs(xOf(trail, i) - 300) < 3).toBe(true);
  });

  it('holds still while paused and is taken away at once on clear', () => {
    const trail = new Puffs(BOOST_TRAIL), at = [new THREE.Vector3()];
    trail.step(1 / 60, 1, at, 1);
    trail.step(1 / 60, 1, at, 1);
    const before = alive(trail).map((i) => xOf(trail, i));
    trail.step(0, 1, at, 1);
    expect(alive(trail).map((i) => xOf(trail, i))).toEqual(before);
    trail.clear();
    expect(alive(trail).length).toBe(0);
    expect(trail.points.visible).toBe(false);
  });
});
