import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { distToSegment, getEndlessCourse, getRingsCourse } from '../src/core/rings/index.ts';
import { GAUNTLET_WORLDS, atmosphereAt, worldAt, worldIndexOf, worldMixAt } from '../src/app/rings/gauntlet-worlds.ts';
import { buildGauntletScenery } from '../src/app/rings/gauntlet-scenery.ts';
import { setSceneryDetail } from '../src/app/rings/scenery-detail.ts';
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

/** The scenery's own meshes: everything but the flat shadows on the floor. */
const solidMeshes = (g: THREE.Group): THREE.Mesh[] => (g.children as THREE.Mesh[]).filter((o) => !(o.material as THREE.Material).transparent);

/** What a level may cost in each, in triangles and in meshes. */
const BUDGET = { low: [220_000, 48], mid: [330_000, 64] } as const;

describe('Gauntlet scenery', () => {
  afterEach(() => setSceneryDetail('mid'));

  it.each(['low', 'mid'] as const)('dresses every level, keeps clear of the line, and stays within a budget (%s poly)', (detail) => {
    setSceneryDetail(detail);
    const p = new THREE.Vector3();
    const m = new THREE.Matrix4();
    for (const level of getRingsCourse('gauntlet')) {
      const group = new THREE.Group();
      buildGauntletScenery(level, group);
      let tris = 0;
      // A pad is solid and hides the column it stands on, so the column may come up to it through the way over the pad.
      const underPad = (x: number, y: number, z: number): boolean => level.platforms.some((q) =>
        y <= q.surfaceY && Math.hypot(x - q.center[0], z - q.center[2]) <= Math.min(q.halfWidth, q.halfLength));
      const check = (x: number, y: number, z: number): void => {
        if (underPad(x, y, z)) return;
        for (let j = 0; j + 1 < level.rings.length; j++) {
          const a = level.rings[j].center, b = level.rings[j + 1].center;
          if (Math.min(a[2], b[2]) - z > 60 || z - Math.max(a[2], b[2]) > 60) continue;
          const d = distToSegment([x, y, z], a, b);
          expect(d, `L${level.number}`).toBeGreaterThan(Math.max(level.rings[j].radius, level.rings[j + 1].radius) + 6);
        }
      };
      for (const o of solidMeshes(group)) {
        const pos = o.geometry.getAttribute('position');
        const count = o instanceof THREE.InstancedMesh ? o.count : 1;
        tris += (pos.count / 3) * count;
        // Nothing is solid, so no corner of anything may come near the way from one ring to the next.
        for (let k = 0; k < count; k++) {
          if (o instanceof THREE.InstancedMesh) o.getMatrixAt(k, m); else m.identity();
          for (let i = 0; i < pos.count; i += 11) {
            p.fromBufferAttribute(pos, i).applyMatrix4(m);
            check(p.x, p.y, p.z);
          }
        }
      }
      expect(tris, `L${level.number} triangles`).toBeGreaterThan(20_000);
      expect(tris, `L${level.number} triangles`).toBeLessThan(BUDGET[detail][0]);
      expect(group.children.length, `L${level.number} draws`).toBeLessThanOrEqual(BUDGET[detail][1]);
    }
  }, 60_000);

  it.each(['low', 'mid'] as const)('keeps clear of the levels a level is joined to on Endless, where they stand end to end (%s poly)', (detail) => {
    setSceneryDetail(detail);
    const course = getEndlessCourse('gauntlet');
    const p = new THREE.Vector3();
    const m = new THREE.Matrix4();
    for (const at of [0, 4, 9, 18]) {
      const level = course[at], joined = [course[at - 1], level, course[at + 1]].filter((l) => !!l);
      const group = new THREE.Group();
      buildGauntletScenery(level, group, { before: course[at - 1], after: course[at + 1] });
      const pads = joined.flatMap((l) => l.platforms);
      // The ways through the three levels, and the two from one level's last ring to the next one's first.
      const ways: { a: readonly number[]; b: readonly number[]; hole: number }[] = [];
      const rings = joined.flatMap((l) => l.rings);
      for (let j = 0; j + 1 < rings.length; j++) ways.push({ a: rings[j].center, b: rings[j + 1].center, hole: Math.max(rings[j].radius, rings[j + 1].radius) });
      let tris = 0;
      for (const o of solidMeshes(group)) {
        const pos = o.geometry.getAttribute('position');
        const count = o instanceof THREE.InstancedMesh ? o.count : 1;
        tris += (pos.count / 3) * count;
        for (let k = 0; k < count; k++) {
          if (o instanceof THREE.InstancedMesh) o.getMatrixAt(k, m); else m.identity();
          for (let i = 0; i < pos.count; i += 11) {
            p.fromBufferAttribute(pos, i).applyMatrix4(m);
            if (pads.some((q) => p.y <= q.surfaceY && Math.hypot(p.x - q.center[0], p.z - q.center[2]) <= Math.min(q.halfWidth, q.halfLength))) continue;
            for (const w of ways) {
              if (Math.min(w.a[0], w.b[0]) - p.x > 60 || p.x - Math.max(w.a[0], w.b[0]) > 60 || Math.min(w.a[2], w.b[2]) - p.z > 60 || p.z - Math.max(w.a[2], w.b[2]) > 60) continue;
              expect(distToSegment([p.x, p.y, p.z], w.a as [number, number, number], w.b as [number, number, number]), `L${level.number}`).toBeGreaterThan(w.hole + 6);
            }
          }
        }
      }
      expect(tris, `L${level.number} triangles`).toBeLessThan(BUDGET[detail][0]);
    }
  }, 60_000);

  it('builds the same scenery every time', () => {
    const level = getRingsCourse('gauntlet')[4];
    const a = new THREE.Group(), b = new THREE.Group();
    buildGauntletScenery(level, a);
    buildGauntletScenery(level, b);
    expect(a.children.length).toBe(b.children.length);
    const first = (g: THREE.Group) => solidMeshes(g)[0].geometry;
    expect(first(a).getAttribute('position').array).toEqual(first(b).getAttribute('position').array);
    expect(first(a).getAttribute('color').array).toEqual(first(b).getAttribute('color').array);
  });
});
