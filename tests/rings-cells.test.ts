import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CELL, OFF, cellSteps, cullCells, type Cell } from '../src/app/rings/rings-cells.ts';
import { runWhole } from '../src/app/rings/rings-steps.ts';
import { buildWorldObstacles, buildWorldScenery } from '../src/app/rings/rings-themes.ts';
import { getRingsCourse, type RingsMapId } from '../src/core/rings/index.ts';

// The cells only change how a level's scenery is handed to the renderer: cut up, it must be the
// same scenery, to the triangle. Nothing is drawn here; the batches are counted.

interface Tally { draws: number; copies: number; triangles: number; where: number; tint: number }

const trisOf = (geo: THREE.BufferGeometry): number => (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;

/** What a group holds, by kind of thing (name, material and, for a model set down many times, the model). */
function tally(group: THREE.Object3D): Map<string, Tally> {
  const by = new Map<string, Tally>();
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), c = new THREE.Color();
  group.updateMatrixWorld(true);
  for (const o of group.children) {
    if (!(o instanceof THREE.Mesh)) continue;
    const geo = o.geometry as THREE.BufferGeometry, mat = (o.material as THREE.Material).uuid;
    const many = o instanceof THREE.InstancedMesh;
    const key = `${o.name}|${mat}|${many ? geo.uuid : 'own'}|${JSON.stringify(o.userData)}`;
    let t = by.get(key);
    if (!t) { t = { draws: 0, copies: 0, triangles: 0, where: 0, tint: 0 }; by.set(key, t); }
    t.draws++;
    if (many) {
      t.copies += o.count;
      t.triangles += o.count * trisOf(geo);
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        p.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld);
        t.where += p.x + 2 * p.y + 3 * p.z + m.elements[0] + m.elements[5];
        if (o.instanceColor) { o.getColorAt(i, c); t.tint += c.r + 2 * c.g + 3 * c.b; }
      }
    } else {
      t.copies++;
      t.triangles += trisOf(geo);
      const pos = geo.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        t.where += p.x + 2 * p.y + 3 * p.z;
      }
      const col = geo.getAttribute('color');
      if (col) for (let i = 0; i < col.count; i++) t.tint += col.getX(i) + 2 * col.getY(i) + 3 * col.getZ(i);
    }
  }
  return by;
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

function built(map: RingsMapId, n: number) {
  const level = getRingsCourse(map)[n - 1];
  const group = new THREE.Group();
  const occluders: Parameters<typeof buildWorldObstacles>[2] = [];
  buildWorldObstacles(level, group, occluders);
  buildWorldScenery(level, group);
  return { group, keep: new Set<THREE.Object3D>(occluders.map((o) => o.obj)) };
}

describe('scenery in cells', () => {
  for (const [map, n] of [['beach', 1], ['jungle', 12], ['caves', 20], ['gauntlet', 3]] as const) {
    it(`cuts ${map} L${n} into cells and loses nothing of it`, () => {
      const { group, keep } = built(map, n);
      const before = tally(group), draws = group.children.length;
      const whole = new Map<THREE.BufferGeometry, number>();
      for (const o of group.children) if (o instanceof THREE.InstancedMesh) whole.set(o.geometry, (whole.get(o.geometry) ?? 0) + 1);
      const cells: Cell[] = [];
      for (const step of cellSteps(group, 0, keep, cells)) runWhole(step);
      const after = tally(group);

      expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
      for (const [key, was] of before) {
        const is = after.get(key)!;
        expect(is.copies >= was.copies, key).toBe(true);
        expect(is.triangles, key).toBe(was.triangles);
        expect(near(is.where, was.where), `${key}: ${is.where} for ${was.where}`).toBe(true);
        expect(near(is.tint, was.tint), `${key}: tint ${is.tint} for ${was.tint}`).toBe(true);
      }
      // It did cut: there are many more batches than there were, and most of them are cells.
      expect(group.children.length).toBeGreaterThan(draws * 3);
      expect(cells.length).toBeGreaterThan(draws * 2);
      // What the world holds one by one is left as it was.
      for (const o of keep) expect(o.parent).toBe(group);
      for (const c of cells) {
        expect(c.obj.parent).toBe(group);
        expect(keep.has(c.obj)).toBe(false);
        expect(Number.isFinite(c.r) && c.r > 0).toBe(true);
      }

      // A model that was one batch and is now several: each batch stands in one square of the grid, and its ball holds it.
      const m = new THREE.Matrix4(), p = new THREE.Vector3();
      const parts = new Map<THREE.BufferGeometry, THREE.InstancedMesh[]>();
      for (const o of group.children) if (o instanceof THREE.InstancedMesh) parts.set(o.geometry, [...(parts.get(o.geometry) ?? []), o]);
      let cut = 0;
      for (const [geo, list] of parts) {
        if (whole.get(geo) !== 1 || list.length < 2) continue;
        cut++;
        for (const o of list) {
          const cell = cells.find((c) => c.obj === o)!;
          const squares = new Set<string>();
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, m);
            p.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld);
            squares.add(`${Math.floor(p.x / CELL)}:${Math.floor(p.z / CELL)}`);
            expect(Math.hypot(p.x - cell.x, p.y - cell.y, p.z - cell.z)).toBeLessThanOrEqual(cell.r + 1e-3);
          }
          expect(squares.size).toBe(1);
        }
      }
      // The Gauntlet's scenery is nearly all land and forms of its own, cut by the triangle, not by the copy.
      if (map !== 'gauntlet') expect(cut).toBeGreaterThan(3);
    });
  }

  it('leaves out what is wholly past the fog, and nothing else', () => {
    const cell = (z: number, r: number): Cell => ({ obj: new THREE.Object3D(), x: 0, y: 0, z, r });
    const close = cell(100, 40), across = cell(520, 40), past = cell(560, 40), behind = cell(-300, 40), off = cell(100, 40);
    off.obj.userData[OFF] = true;
    const cells = [close, across, past, behind, off];
    cullCells(cells, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1), 500);
    // Behind the camera is the renderer's to leave out: another view of the same frame may look that way.
    expect(cells.map((c) => c.obj.visible)).toEqual([true, true, false, true, false]);

    // The camera comes up to it: it is drawn again. What was switched off stays off.
    cullCells(cells, new THREE.Vector3(0, 0, 100), new THREE.Vector3(0, 0, 1), 500);
    expect(cells.map((c) => c.obj.visible)).toEqual([true, true, true, true, false]);

    // The fog is measured along the view, as the renderer measures it: far to the side is not far ahead.
    const side = cell(0, 40);
    side.x = 900;
    cullCells([side], new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1), 500);
    expect(side.obj.visible).toBe(true);
    cullCells([side], new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), 500);
    expect(side.obj.visible).toBe(false);
  });
});
