import * as THREE from 'three';
import type { Slices } from './rings-steps.ts';

/**
 * How the levels of an Endless run come and go without being seen to. Whatever is in the picture is drawn: a
 * part of a level (a cell of its scenery, a ring, a slab) is put in the scene while it is out of the camera's
 * view or behind the closed fog, and taken out the same way, never in plain sight.
 *
 * A part is known here by the balls it lies in, several for a long one: one ball round a strip of land a
 * thousand units long would be in view all the time.
 */
export interface Part {
  obj: THREE.Object3D;
  /** Centre and radius of each ball, in the world, one after another. */
  balls: Float32Array;
  /** Numbers of the later levels whose way it stands in. */
  blocks: Set<number>;
  /** In the scene now. */
  on: boolean;
  /** A batch of copies spread over a level comes in a copy at a time: where each one stands, and which are in. */
  copies: { at: Float32Array; in: boolean[]; left: number } | null;
  /** The ball that gave the last answer: most of the time it gives the next one too. */
  last: number;
}

/** What the camera takes in. The tangents are of half the picture's width and height. */
export interface Sight {
  pos: THREE.Vector3;
  ahead: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  tanH: number;
  tanV: number;
  /** Where the fog has closed, along the view. */
  far: number;
}

/** Side of the boxes the faces of a long mesh are gathered in (u). */
const BOX = 48;
/** A mesh within this radius is one ball (u). */
const SMALL = 40;
/** Room left round every ball: a hammer swings, a rotor turns (u). */
const ROOM = 12;
/** Faces looked at, at a stretch. */
const FACES = 12000;

/** The balls `obj` lies in, worked out in slices, and the part they make. */
export function* partSlices(obj: THREE.Object3D, out: Part[]): Slices {
  const balls: number[] = [];
  const meshes: (THREE.Mesh | THREE.Line)[] = [];
  obj.updateWorldMatrix(true, true);
  obj.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Line) meshes.push(o); });
  const ball = new THREE.Sphere(), m = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const o of meshes) {
    const geo = o.geometry as THREE.BufferGeometry;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    if (o instanceof THREE.InstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        ball.copy(geo.boundingSphere!).applyMatrix4(m).applyMatrix4(o.matrixWorld);
        balls.push(ball.center.x, ball.center.y, ball.center.z, ball.radius + ROOM);
      }
      continue;
    }
    ball.copy(geo.boundingSphere!).applyMatrix4(o.matrixWorld);
    if (ball.radius <= SMALL || !(o instanceof THREE.Mesh)) {
      balls.push(ball.center.x, ball.center.y, ball.center.z, ball.radius + ROOM);
      continue;
    }
    const pos = geo.getAttribute('position'), index = geo.index, n = index ? index.count : pos.count;
    const boxes = new Map<string, number[]>();
    for (let i = 0; i + 2 < n; i += 3) {
      if (i && i % (3 * FACES) === 0) yield;
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
      b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(o.matrixWorld);
      c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(o.matrixWorld);
      const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
      const r = Math.sqrt(Math.max(
        (a.x - x) ** 2 + (a.y - y) ** 2 + (a.z - z) ** 2,
        (b.x - x) ** 2 + (b.y - y) ** 2 + (b.z - z) ** 2,
        (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2,
      ));
      const bx = Math.floor(x / BOX), by = Math.floor(y / BOX), bz = Math.floor(z / BOX), key = `${bx}:${by}:${bz}`;
      const box = boxes.get(key);
      if (box) { if (r > box[3]) box[3] = r; } else boxes.set(key, [bx, by, bz, r]);
    }
    const half = (BOX * Math.sqrt(3)) / 2;
    for (const [x, y, z, r] of boxes.values()) balls.push((x + 0.5) * BOX, (y + 0.5) * BOX, (z + 0.5) * BOX, half + r + ROOM);
  }
  const copies = obj instanceof THREE.InstancedMesh && obj.count > 1
    ? { at: new Float32Array(obj.instanceMatrix.array), in: Array.from({ length: obj.count }, () => true), left: 0 } : null;
  out.push({ obj, balls: new Float32Array(balls), blocks: new Set(), on: obj.parent !== null, copies, last: 0 });
}

/** Puts every copy of a batch in, or takes every one out: a copy that is out is drawn as nothing. */
export function setCopies(part: Part, on: boolean): void {
  const c = part.copies;
  if (!c || c.left === (on ? 0 : c.in.length)) return;
  const to = (part.obj as THREE.InstancedMesh).instanceMatrix;
  if (on) to.array.set(c.at); else to.array.fill(0);
  to.needsUpdate = true;
  c.in.fill(on);
  c.left = on ? 0 : c.in.length;
}

/** Puts in the copies of a batch that cannot be seen from here. */
export function bringCopies(part: Part, s: Sight): void {
  const c = part.copies!, to = (part.obj as THREE.InstancedMesh).instanceMatrix;
  for (let i = 0; i < c.in.length; i++) {
    if (c.in[i] || !ballUnseen(part.balls, i * 4, s)) continue;
    c.in[i] = true;
    c.left--;
    to.array.set(c.at.subarray(i * 16, i * 16 + 16), i * 16);
    to.needsUpdate = true;
  }
}

/** Whether the ball at `i` in `q` is outside the picture or wholly behind the closed fog. */
function ballUnseen(q: Float32Array, i: number, s: Sight): boolean {
  const x = q[i] - s.pos.x, y = q[i + 1] - s.pos.y, z = q[i + 2] - s.pos.z, r = q[i + 3];
  const deep = x * s.ahead.x + y * s.ahead.y + z * s.ahead.z;
  return deep < -r || deep - r > s.far
    || Math.abs(x * s.right.x + y * s.right.y + z * s.right.z) - deep * s.tanH > r * Math.sqrt(1 + s.tanH * s.tanH)
    || Math.abs(x * s.up.x + y * s.up.y + z * s.up.z) - deep * s.tanV > r * Math.sqrt(1 + s.tanV * s.tanV);
}

/** Whether nothing of `part` can be seen: every ball of it is out of the picture. */
export function unseen(part: Part, s: Sight): boolean {
  const n = part.balls.length;
  for (let k = 0, i = part.last; k < n; k += 4, i = i + 4 < n ? i + 4 : 0) {
    if (!ballUnseen(part.balls, i, s)) { part.last = i; return false; }
  }
  return true;
}

/** Whether all of `part` is deeper than `far` along the view. */
export function behind(part: Part, pos: THREE.Vector3, ahead: THREE.Vector3, far: number): boolean {
  const q = part.balls;
  for (let i = 0; i < q.length; i += 4) {
    if ((q[i] - pos.x) * ahead.x + (q[i + 1] - pos.y) * ahead.y + (q[i + 2] - pos.z) * ahead.z - q[i + 3] <= far) return false;
  }
  return true;
}

/** Room a car needs round its line (u). */
const CAR = 8;

/** Whether the line through `points` runs through `part`. */
export function meets(part: Part, points: readonly (readonly number[])[]): boolean {
  const q = part.balls;
  for (let j = 0; j + 1 < points.length; j++) {
    const a = points[j], b = points[j + 1], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], uu = ux * ux + uy * uy + uz * uz || 1;
    for (let i = 0; i < q.length; i += 4) {
      const x = q[i] - a[0], y = q[i + 1] - a[1], z = q[i + 2] - a[2], t = Math.max(0, Math.min(1, (x * ux + y * uy + z * uz) / uu));
      const reach = q[i + 3] - ROOM + CAR;
      if ((x - ux * t) ** 2 + (y - uy * t) ** 2 + (z - uz * t) ** 2 < reach * reach) return true;
    }
  }
  return false;
}

/** Whether all of `part` is farther than `far` from `pos`, whichever way the camera turns. */
export function beyond(part: Part, pos: THREE.Vector3, far: number): boolean {
  const q = part.balls, n = q.length;
  for (let k = 0, i = part.last; k < n; k += 4, i = i + 4 < n ? i + 4 : 0) {
    const x = q[i] - pos.x, y = q[i + 1] - pos.y, z = q[i + 2] - pos.z, reach = far + q[i + 3];
    if (x * x + y * y + z * z < reach * reach) { part.last = i; return false; }
  }
  return true;
}
