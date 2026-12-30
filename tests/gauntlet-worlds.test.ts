import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { distToSegment, getRingsCourse } from '../src/core/rings/index.ts';
import { GAUNTLET_WORLDS, atmosphereAt, worldAt, worldIndexOf, worldMixAt } from '../src/app/rings/gauntlet-worlds.ts';
import { buildGauntletScenery } from '../src/app/rings/gauntlet-scenery.ts';
import { themeOf, RINGS_THEMES } from '../src/app/rings/rings-themes.ts';

describe('Gauntlet worlds: four of them, five levels each, one turning into the next', () => {
  it('gives each level its world, in order', () => {
    expect([1, 5, 6, 10, 11, 15, 16, 20].map(worldIndexOf)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(themeOf({ mapId: 'gauntlet', number: 7 })).toBe(GAUNTLET_WORLDS[1].theme);
    expect(themeOf({ mapId: 'beach', number: 7 })).toBe(RINGS_THEMES.beach);
  });

  it('turns only across the end of a world\'s last level, and ends where the next level begins', () => {
    expect(worldMixAt(4, 0.9).k).toBe(0);
    expect(worldMixAt(5, 0.2).k).toBe(0);
    const mid = worldMixAt(5, 0.75);
    expect(mid.k).toBeGreaterThan(0.2);
    expect(mid.k).toBeLessThan(0.8);
    expect(mid.to).toBe(GAUNTLET_WORLDS[1]);
    expect(worldMixAt(5, 1).k).toBe(1);
    // The last world has nowhere to go.
    expect(worldMixAt(20, 1).k).toBe(0);
    expect(worldAt(5, 1).id).toBe(worldAt(6, 0).id);

    const end = { sky: new THREE.Color(), floor: new THREE.Color(), floorEmissive: new THREE.Color(), particle: new THREE.Color(), fogNear: 0, fogFar: 0 };
    const start = { ...end, sky: new THREE.Color(), floor: new THREE.Color(), floorEmissive: new THREE.Color(), particle: new THREE.Color() };
    atmosphereAt(10, 1, end);
    atmosphereAt(11, 0, start);
    expect(end.sky.getHex()).toBe(start.sky.getHex());
    expect(end.fogFar).toBe(start.fogFar);
  });

  it('keeps hazard red out of every world\'s pieces', () => {
    for (const w of GAUNTLET_WORLDS) {
      const c = new THREE.Color(w.pieces.top);
      expect(c.r > 0.8 && c.g < 0.4 && c.b < 0.4, w.id).toBe(false);
    }
  });
});

describe('Gauntlet scenery', () => {
  it('dresses every level, keeps clear of the line, and stays within a budget', () => {
    const at = new THREE.Vector3();
    const m = new THREE.Matrix4();
    for (const level of getRingsCourse('gauntlet')) {
      const group = new THREE.Group();
      buildGauntletScenery(level, group);
      let instances = 0, tris = 0;
      for (const o of group.children as THREE.InstancedMesh[]) {
        instances += o.count;
        tris += (o.geometry.getAttribute('position').count / 3) * o.count;
        // Everything that floats stays out of the way between one ring and the next.
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          at.setFromMatrixPosition(m);
          if (at.y < 5) continue;
          for (let j = 0; j + 1 < level.rings.length; j++) {
            const a = level.rings[j].center, b = level.rings[j + 1].center;
            const d = distToSegment([at.x, at.y, at.z], a, b);
            expect(d, `L${level.number}`).toBeGreaterThan(Math.max(level.rings[j].radius, level.rings[j + 1].radius) + 8);
          }
        }
      }
      expect(instances, `L${level.number} instances`).toBeGreaterThan(150);
      expect(group.children.length, `L${level.number} draws`).toBeLessThanOrEqual(72);
      expect(tris, `L${level.number} triangles`).toBeLessThan(220_000);
    }
  });

  it('builds the same scenery every time', () => {
    const level = getRingsCourse('gauntlet')[4];
    const a = new THREE.Group(), b = new THREE.Group();
    buildGauntletScenery(level, a);
    buildGauntletScenery(level, b);
    expect(a.children.length).toBe(b.children.length);
    expect((a.children[0] as THREE.InstancedMesh).instanceMatrix.array).toEqual((b.children[0] as THREE.InstancedMesh).instanceMatrix.array);
  });
});
