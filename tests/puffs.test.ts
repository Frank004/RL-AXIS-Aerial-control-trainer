import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOST_TRAIL, JUMP_FIRE, JUMP_SMOKE, LAND_DUST, Puffs, TYRE_SMOKE } from '../src/app/puffs.ts';

const alive = (p: Puffs): number[] => {
  const a = p.points.geometry.getAttribute('aAlpha'), out: number[] = [];
  for (let i = 0; i < a.count; i++) if (a.getX(i) > 0) out.push(i);
  return out;
};
const xOf = (p: Puffs, i: number) => p.points.geometry.getAttribute('position').getX(i);

// A puff is put down, thrown and timed with Math.random. Every test here is given the same run of
// numbers, so that what it looks for is there or not by the code and never by the draw: with three
// puffs in a frame, about one run in sixteen had none part of the way along the trail.
beforeEach(() => {
  let seed = 0x9e3779b9;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
});
afterEach(() => { vi.restoreAllMocks(); });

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

  it('raises the dust of a landing in one burst, with no rate, gone in under a second', () => {
    const dust = new Puffs(LAND_DUST), at = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(1, 0, 0)];
    expect(LAND_DUST.rate).toBe(0);
    expect((dust.points.material as THREE.ShaderMaterial).blending).toBe(THREE.NormalBlending);
    // The rate makes none, whatever the strength asked of it.
    dust.step(1 / 60, 1, at, 2);
    dust.step(1 / 60, 1, at, 2);
    expect(alive(dust).length).toBe(0);
    dust.burst(20, 1, at, 2);
    dust.step(1 / 60, 0, at, 0);
    expect(alive(dust).length).toBe(20);
    expect(dust.points.visible).toBe(true);
    // Shared among the points, and thrown out from them.
    const xs = alive(dust).map((i) => xOf(dust, i));
    expect(xs.filter((x) => x < 0).length).toBeGreaterThan(0);
    expect(xs.filter((x) => x > 0).length).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) dust.step(1 / 60, 0, at, 0);
    expect(alive(dust).length).toBe(0);
    expect(dust.points.visible).toBe(false);
  });

  it('draws a harder landing thicker, and stops its dust within about a car length', () => {
    const faint = new Puffs(LAND_DUST), full = new Puffs(LAND_DUST), at = [new THREE.Vector3()];
    faint.burst(1, 0.1, at, 1);
    full.burst(1, 1, at, 1);
    for (const p of [faint, full]) p.step(0.1, 0, at, 0);
    const alpha = (p: Puffs) => p.points.geometry.getAttribute('aAlpha').getX(0);
    // The two live for different times: compare them while both are still near their full alpha.
    expect(alpha(faint)).toBeLessThan(alpha(full));
    const far = new Puffs(LAND_DUST);
    far.burst(64, 1, at, 1);
    for (let i = 0; i < 22; i++) far.step(1 / 60, 0, at, 0);
    for (const i of alive(far)) expect(Math.abs(xOf(far, i))).toBeLessThan(2);
  });

  it('takes a burst away at once on clear, and makes none with nowhere to make it', () => {
    const dust = new Puffs(LAND_DUST), at = [new THREE.Vector3()];
    dust.burst(10, 1, at, 0);
    dust.step(1 / 60, 0, at, 0);
    expect(alive(dust).length).toBe(0);
    dust.burst(10, 1, at, 1);
    dust.step(1 / 60, 0, at, 0);
    dust.clear();
    expect(alive(dust).length).toBe(0);
    expect(dust.points.visible).toBe(false);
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

  it('disperses jump thruster fire and smoke radially across any surface plane (flat pad or vertical wall)', () => {
    const fire = new Puffs(JUMP_FIRE);
    const smoke = new Puffs(JUMP_SMOKE);
    expect((fire.points.material as THREE.ShaderMaterial).blending).toBe(THREE.AdditiveBlending);
    expect((smoke.points.material as THREE.ShaderMaterial).blending).toBe(THREE.NormalBlending);
    expect(JUMP_FIRE.rate).toBe(0);
    expect(JUMP_SMOKE.rate).toBe(0);

    // Flat horizontal pad (normal = +Y): puffs disperse radially in X and Z, staying low over Y = 0.
    fire.burstRing(14, 1, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
    fire.step(0.05, 0, [], 0);
    const fireAlive = alive(fire);
    expect(fireAlive).toHaveLength(14);
    const posF = fire.points.geometry.getAttribute('position');
    const xs = fireAlive.map((i) => posF.getX(i));
    const zs = fireAlive.map((i) => posF.getZ(i));
    expect(xs.some((x) => x > 0.3)).toBe(true);
    expect(xs.some((x) => x < -0.3)).toBe(true);
    expect(zs.some((z) => z > 0.3)).toBe(true);
    expect(zs.some((z) => z < -0.3)).toBe(true);
    for (const i of fireAlive) expect(posF.getY(i)).toBeLessThan(0.5);

    // Vertical wall (normal = +X): smoke disperses radially in Y and Z along the wall plane.
    smoke.burstRing(12, 1, new THREE.Vector3(10, 5, 0), new THREE.Vector3(1, 0, 0));
    smoke.step(0.06, 0, [], 0);
    const smokeAlive = alive(smoke);
    expect(smokeAlive).toHaveLength(12);
    const posS = smoke.points.geometry.getAttribute('position');
    const wy = smokeAlive.map((i) => posS.getY(i) - 5);
    const wz = smokeAlive.map((i) => posS.getZ(i));
    expect(wy.some((y) => y > 0.25)).toBe(true);
    expect(wy.some((y) => y < -0.25)).toBe(true);
    expect(wz.some((z) => z > 0.25)).toBe(true);
    expect(wz.some((z) => z < -0.25)).toBe(true);
    for (const i of smokeAlive) expect(posS.getX(i)).toBeGreaterThan(10);

    // Both vanish cleanly within ~0.65 s.
    for (let i = 0; i < 40; i++) {
      fire.step(1 / 60, 0, [], 0);
      smoke.step(1 / 60, 0, [], 0);
    }
    expect(alive(fire)).toHaveLength(0);
    expect(alive(smoke)).toHaveLength(0);
  });
});
