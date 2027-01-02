import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { distToSegment, getEndlessCourse, getRingsCourse } from '../src/core/rings/index.ts';
import { GAUNTLET_WORLDS, atmosphereAt, worldAt, worldIndexOf, worldMixAt } from '../src/app/rings/gauntlet-worlds.ts';
import { Form, lathe, tube } from '../src/app/rings/gauntlet-forms.ts';
import { RED_SHROOM, fatShroom } from '../src/app/rings/gauntlet-meadow.ts';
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

describe('the giant mushrooms of the meadow', () => {
  it.each([[84, 42, 0.1, 1], [30, 15, 0.16, 1], [16, 8, 0.16, 0]])('show the outside of every face, from all round and from above and below (%d high, %d wide, lean %d, detail %d)', (H, R, lean, detail) => {
    const f = new Form();
    fatShroom(f, [0, 0, 0], H, R, RED_SHROOM, 3, lean, 0.5, detail);
    const mesh = new THREE.Mesh(f.build(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const ray = new THREE.Raycaster();
    let hits = 0, inside = 0;
    for (let a = 0; a < 24; a++) for (const tilt of [-0.5, -0.2, 0, 0.3, 0.7]) for (let k = 1; k < 24; k++) {
      const yaw = (a / 24) * Math.PI * 2 + 0.03;
      const dir = new THREE.Vector3(-Math.cos(yaw) * Math.cos(tilt), -Math.sin(tilt), -Math.sin(yaw) * Math.cos(tilt));
      // Aimed at the stem's own line, a little to one side of it.
      const t = k / 24, at = new THREE.Vector3(Math.cos(0.5) * lean * H * t * t, H * t, Math.sin(0.5) * lean * H * t * t);
      // From far off, or from the ground when the ray comes up from below: the stem's foot is open where it stands in it.
      const far = dir.y > 0 ? Math.min(H * 4, at.y / dir.y) : H * 4;
      ray.set(at.addScaledVector(dir, -far), dir);
      if (far < H * 4 && Math.hypot(at.x, at.z) < R * 0.6) continue;
      const hit = ray.intersectObject(mesh)[0];
      if (!hit || hit.point.y < 0) continue;
      hits++;
      if (hit.face!.normal.dot(dir) > 0) inside++;
    }
    expect(hits).toBeGreaterThan(1500);
    expect(inside).toBe(0);
  });

  it('have no grey face beside a bright one on the stem: the cap\'s shadow comes in with the angle to the sun', () => {
    // A turned post under a wide lid, all of one colour: its faces go round from the sun to the shade.
    const f = new Form(), sides = 40, white: [number, number, number] = [1, 1, 1];
    tube(f, [[0, 0, 0], [0, 10, 0], [0, 20, 0], [0, 30, 0]], 6, sides, white, { faceted: true });
    const stem = f.triangles;
    lathe(f, [{ r: 0, y: 30, c: white }, { r: 30, y: 30, c: white }, { r: 30, y: 33, c: white }, { r: 0, y: 33, c: white }], 24);
    f.bake({ cell: 1.25, occlusion: 0, fade: 0.45 });
    const row: number[] = [];
    for (let k = 0; k < sides; k++) { let sum = 0; for (let c = 0; c < 6; c++) sum += f.col[((sides + k) * 6 + c) * 3]; row.push(sum / 6); }
    expect((sides + sides) * 2).toBeLessThan(stem);
    expect(Math.min(...row)).toBeLessThan(0.65); // the lid does shade it
    for (let k = 0; k < sides; k++) expect(Math.abs(row[k] - row[(k + 1) % sides]), `face ${k}`).toBeLessThan(0.2);
  });
});
