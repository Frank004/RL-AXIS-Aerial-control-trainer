import * as THREE from 'three';
import type { Slices, Step } from './rings-steps.ts';

/**
 * Scenery in cells. A level's scenery is built as a few big batches: one instanced mesh for every
 * copy of a model in the level, one mesh for all its land. That is few draws, but a batch is drawn
 * whole or not at all, and one that spans a level is always in view somewhere, so every triangle
 * of the level was drawn every frame, behind the camera and past the fog too.
 *
 * Here a batch is cut by where its parts stand, on a grid of CELL units, into smaller batches of
 * the same model and material. The renderer then leaves out the cells outside the view by itself,
 * and `cullCells` leaves out those wholly past the fog, where nothing of them would show.
 */

/** Side of a cell (u): near the reach of the fog over two, so a view takes in a handful of cells. */
export const CELL = 320;
/** A batch is cut up only from this many triangles: under it one draw is cheaper than several. */
const WORTH = 600;

/** Parts of a big mesh made at a stretch before the cutting can be left off. */
const PARTS = 4;
/** Faces of a big mesh sorted into cells at a stretch. */
const FACES = 12000;

/** A batch that can be left out as one: the ball it lies in, in the world. */
export interface Cell { obj: THREE.Object3D; x: number; y: number; z: number; r: number }

/** Marks, in `userData`, a batch that something else has switched off (low detail, the player's settings). */
export const OFF = 'off';

const keyOf = (x: number, z: number): string => `${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`;

function register(obj: THREE.Mesh, out: Cell[]): void {
  obj.updateWorldMatrix(true, false);
  const ball = new THREE.Sphere();
  if (obj instanceof THREE.InstancedMesh) {
    obj.computeBoundingSphere();
    ball.copy(obj.boundingSphere!);
  } else {
    if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
    ball.copy(obj.geometry.boundingSphere!);
  }
  ball.applyMatrix4(obj.matrixWorld);
  out.push({ obj, x: ball.center.x, y: ball.center.y, z: ball.center.z, r: ball.radius });
}

function likeness(to: THREE.Mesh, of: THREE.Mesh): void {
  to.name = of.name;
  Object.assign(to.userData, of.userData);
  to.position.copy(of.position);
  to.quaternion.copy(of.quaternion);
  to.scale.copy(of.scale);
  to.visible = of.visible;
  to.renderOrder = of.renderOrder;
  to.castShadow = of.castShadow;
  to.receiveShadow = of.receiveShadow;
  to.frustumCulled = of.frustumCulled;
  to.layers.mask = of.layers.mask;
  // Scenery stands still: its place is worked out once, not every frame for every cell.
  to.updateMatrix();
  to.matrixAutoUpdate = false;
}

/** An instanced batch, cut by where each copy stands. */
function cutInstanced(o: THREE.InstancedMesh, group: THREE.Object3D, out: Cell[]): void {
  // A few small things all over a level are cheaper drawn at once than found and left out.
  const geo = o.geometry, each = (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
  if (o.count * each < WORTH) { register(o, out); return; }
  o.updateWorldMatrix(true, false);
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), c = new THREE.Color();
  const cells = new Map<string, number[]>();
  for (let i = 0; i < o.count; i++) {
    o.getMatrixAt(i, m);
    p.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld);
    const k = keyOf(p.x, p.z);
    const list = cells.get(k);
    if (list) list.push(i); else cells.set(k, [i]);
  }
  if (cells.size <= 1) { register(o, out); return; }
  for (const list of cells.values()) {
    const part = new THREE.InstancedMesh(o.geometry, o.material, list.length);
    likeness(part, o);
    list.forEach((i, at) => {
      o.getMatrixAt(i, m);
      part.setMatrixAt(at, m);
      if (o.instanceColor) { o.getColorAt(i, c); part.setColorAt(at, c); }
    });
    part.instanceMatrix.needsUpdate = true;
    if (part.instanceColor) part.instanceColor.needsUpdate = true;
    group.add(part);
    register(part, out);
  }
  group.remove(o);
  o.dispose(); // its per-copy buffers; the model itself is shared and stays
}

/** A big mesh of a level's own (its land, its ropes), cut by where each triangle lies. */
function* cutMesh(o: THREE.Mesh, group: THREE.Object3D, out: Cell[]): Slices {
  const geo = o.geometry, pos = geo.getAttribute('position');
  o.updateWorldMatrix(true, false);
  const p = new THREE.Vector3();
  const cells = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i += 3) {
    if (i % (3 * FACES) === 0 && i) yield;
    p.set(
      (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3,
      (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3,
      (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3,
    ).applyMatrix4(o.matrixWorld);
    const k = keyOf(p.x, p.z);
    const list = cells.get(k);
    if (list) list.push(i); else cells.set(k, [i]);
  }
  if (cells.size <= 1) { register(o, out); return; }
  yield;
  const names = Object.keys(geo.attributes);
  const parts: THREE.Mesh[] = [];
  let made = 0;
  for (const list of cells.values()) {
    // The whole mesh stays in the scene until every part of it is made: a few parts a slice.
    if (made++ % PARTS === PARTS - 1) yield;
    const g = new THREE.BufferGeometry();
    for (const name of names) {
      const src = geo.getAttribute(name) as THREE.BufferAttribute, size = src.itemSize, from = src.array;
      const to = new (from.constructor as new (n: number) => THREE.TypedArray)(list.length * 3 * size);
      list.forEach((i, at) => {
        for (let k = 0; k < 3 * size; k++) to[at * 3 * size + k] = from[i * size + k];
      });
      g.setAttribute(name, new THREE.BufferAttribute(to, size, src.normalized));
    }
    g.computeBoundingSphere();
    const part = new THREE.Mesh(g, o.material);
    likeness(part, o);
    parts.push(part);
  }
  for (const part of parts) { group.add(part); register(part, out); }
  group.remove(o);
  geo.dispose();
}

/** Whether a mesh is one of a level's own big ones, plain enough to cut by triangle. */
function cuttable(o: THREE.Mesh): boolean {
  const geo = o.geometry;
  if (geo.userData.shared || geo.index || geo.groups.length || Array.isArray(o.material)) return false;
  if (Object.keys(geo.morphAttributes).length) return false;
  for (const a of Object.values(geo.attributes)) if (!(a instanceof THREE.BufferAttribute)) return false;
  return geo.getAttribute('position').count / 3 >= WORTH;
}

/**
 * The work of putting a group's scenery in cells, a batch a step: of `group`'s children from
 * `from` on, every instanced batch and every big mesh of the level's own that is not in `keep`
 * (things the world holds on to one by one, such as the obstacles its camera hides). The cells
 * are added to `out`.
 */
export function cellSteps(group: THREE.Object3D, from: number, keep: ReadonlySet<THREE.Object3D>, out: Cell[]): Step[] {
  const steps: Step[] = [];
  for (const o of group.children.slice(from)) {
    if (keep.has(o) || !(o instanceof THREE.Mesh)) continue;
    if (o instanceof THREE.InstancedMesh) steps.push(() => cutInstanced(o, group, out));
    else if (cuttable(o)) steps.push(() => cutMesh(o, group, out));
  }
  return steps;
}

/**
 * Shows the cells that can be seen from a camera at `cam` looking along `ahead` (a unit vector)
 * and hides those that cannot: the ones wholly past `far`, where the fog has closed, measured
 * as the fog is, along the view. A cell switched off by something else (OFF) stays hidden.
 * What is merely to the side of the view the renderer leaves out by itself.
 */
export function cullCells(cells: readonly Cell[], cam: THREE.Vector3, ahead: THREE.Vector3, far: number): void {
  for (const c of cells) {
    const depth = (c.x - cam.x) * ahead.x + (c.y - cam.y) * ahead.y + (c.z - cam.z) * ahead.z;
    c.obj.visible = c.obj.userData[OFF] !== true && depth - c.r < far;
  }
}
