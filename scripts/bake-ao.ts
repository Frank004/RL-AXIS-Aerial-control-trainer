// Ambient occlusion for the car models, computed once when they are exported (`npm run cars`) and
// stored as vertex colours. The game only multiplies a colour it already reads.
import * as THREE from 'three';

const RAYS = 96;
/** Geometry further than this does not darken a point (car units; a car is about 4.4 long). */
const REACH = 0.55;
/** What a fully closed corner keeps of its colour. */
const DARKEST = 0.3;
const WHEEL = /^wheel/;
const ROLLS = /^wheel(?!_caliper)/;
/** Lamps and the boost core light themselves. */
const GLOWS = /^(light_|boost)/;

interface Node { min: number[]; max: number[]; left?: Node; right?: Node; tris?: number[] }

/** Triangles of a set of meshes in a bounding-volume tree. */
class Occluders {
  private t: number[] = [];
  private root: Node;
  private reach: number;
  constructor(meshes: THREE.Mesh[], reach = REACH) {
    this.reach = reach;
    const v = new THREE.Vector3();
    for (const m of meshes) {
      const p = m.geometry.getAttribute('position'), ix = m.geometry.index;
      for (let i = 0; i < (ix ? ix.count : p.count); i++) {
        v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld);
        this.t.push(v.x, v.y, v.z);
      }
    }
    this.root = this.split(Array.from({ length: this.t.length / 9 }, (_, i) => i));
  }
  private split(tris: number[]): Node {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const i of tris) for (let k = 0; k < 9; k++) { const x = this.t[i * 9 + k], a = k % 3; if (x < min[a]) min[a] = x; if (x > max[a]) max[a] = x; }
    if (tris.length <= 6) return { min, max, tris };
    const size = max.map((x, a) => x - min[a]), axis = size.indexOf(Math.max(...size));
    const mid = (i: number) => this.t[i * 9 + axis] + this.t[i * 9 + 3 + axis] + this.t[i * 9 + 6 + axis];
    const s = tris.slice().sort((a, b) => mid(a) - mid(b)), h = s.length >> 1;
    return { min, max, left: this.split(s.slice(0, h)), right: this.split(s.slice(h)) };
  }
  /** Distance to the nearest triangle within reach (Infinity: none) and whether it was seen from behind. */
  cast(o: THREE.Vector3, d: THREE.Vector3): { dist: number; behind: boolean } {
    const O = [o.x, o.y, o.z], D = [d.x, d.y, d.z], t = this.t;
    let best = this.reach, hit = false, behind = false;
    const stack: Node[] = [this.root];
    while (stack.length) {
      const n = stack.pop()!;
      let t0 = 0, t1 = best;
      for (let a = 0; a < 3 && t0 <= t1; a++) {
        const inv = 1 / (D[a] || 1e-12), x = (n.min[a] - O[a]) * inv, y = (n.max[a] - O[a]) * inv;
        t0 = Math.max(t0, Math.min(x, y)); t1 = Math.min(t1, Math.max(x, y));
      }
      if (t0 > t1) continue;
      if (!n.tris) { stack.push(n.left!, n.right!); continue; }
      for (const i of n.tris) {
        const q = i * 9;
        const e1x = t[q + 3] - t[q], e1y = t[q + 4] - t[q + 1], e1z = t[q + 5] - t[q + 2];
        const e2x = t[q + 6] - t[q], e2y = t[q + 7] - t[q + 1], e2z = t[q + 8] - t[q + 2];
        const px = D[1] * e2z - D[2] * e2y, py = D[2] * e2x - D[0] * e2z, pz = D[0] * e2y - D[1] * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-12) continue;
        const sx = O[0] - t[q], sy = O[1] - t[q + 1], sz = O[2] - t[q + 2];
        const u = (sx * px + sy * py + sz * pz) / det;
        if (u < 0 || u > 1) continue;
        const rx = sy * e1z - sz * e1y, ry = sz * e1x - sx * e1z, rz = sx * e1y - sy * e1x;
        const w = (D[0] * rx + D[1] * ry + D[2] * rz) / det;
        if (w < 0 || u + w > 1) continue;
        const dist = (e2x * rx + e2y * ry + e2z * rz) / det;
        if (dist > 1e-5 && dist < best) { best = dist; hit = true; behind = det < 0; }
      }
    }
    return { dist: hit ? best : Infinity, behind };
  }
}

/** Cosine-weighted directions around +Z. */
const DIRS = Array.from({ length: RAYS }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / RAYS), a = i * 2.399963229728653;
  return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r));
});

/**
 * Drop the triangles of small mechanical parts that sit wholly inside another part and can never be
 * seen. Panels keep theirs: the ghost car draws them see-through and with their edges.
 */
export function dropBuried(car: THREE.Object3D): void {
  car.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  car.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  const place = (m: THREE.Mesh) => m.position.toArray().map((x) => x.toFixed(3)).join();
  const all = new Occluders(meshes, Infinity);
  const wheels = new Map<string, Occluders>();
  const keep = new Map<THREE.BufferGeometry, boolean[]>();
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], o = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
  for (const m of meshes) {
    if (!/^(detail_|wheel_)/.test(m.name)) continue;
    let occ = all;
    if (WHEEL.test(m.name)) { // a wheel moves: only its own pieces can hide it for good
      const k = place(m);
      if (!wheels.has(k)) wheels.set(k, new Occluders(meshes.filter((x) => ROLLS.test(x.name) && place(x) === k), Infinity));
      occ = wheels.get(k)!;
    }
    const ix = m.geometry.index!, pos = m.geometry.getAttribute('position');
    const k = keep.get(m.geometry) ?? Array.from({ length: ix.count / 3 }, () => false);
    for (let i = 0; i < k.length; i++) {
      if (k[i]) continue;
      p.forEach((v, a) => v.fromBufferAttribute(pos, ix.getX(i * 3 + a)).applyMatrix4(m.matrixWorld));
      n.subVectors(p[1], p[0]).cross(e.subVectors(p[2], p[0])).normalize();
      q.setFromUnitVectors(Z, n);
      // Seen if any ray from its middle or near a corner leaves the car, or meets a face from the front.
      k[i] = [[1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8]].some((w) => {
        o.set(0, 0, 0);
        w.forEach((x, a) => o.addScaledVector(p[a], x / (w[0] + w[1] + w[2])));
        o.addScaledVector(n, 0.002);
        return DIRS.some((dir) => !occ.cast(o, d.copy(dir).applyQuaternion(q)).behind);
      });
    }
    keep.set(m.geometry, k);
  }
  for (const [geo, k] of keep) {
    const ix = geo.index!, index: number[] = [], used = new Map<number, number>();
    k.forEach((on, i) => { if (on) for (let a = 0; a < 3; a++) { const v = ix.getX(i * 3 + a); if (!used.has(v)) used.set(v, used.size); index.push(used.get(v)!); } });
    if (!index.length) continue;
    for (const name of ['position', 'normal']) {
      const from = geo.getAttribute(name), to = new Float32Array(used.size * 3);
      for (const [v, at] of used) for (let a = 0; a < 3; a++) to[at * 3 + a] = from.getComponent(v, a);
      geo.setAttribute(name, new THREE.BufferAttribute(to, 3));
    }
    for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    geo.setIndex(index);
  }
}

/** Openness per vertex in [0, 1]; NaN where the vertex is buried inside another part. */
function openness(m: THREE.Mesh, occ: Occluders): number[] {
  const p = m.geometry.getAttribute('position'), n = m.geometry.getAttribute('normal');
  const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
  const o = new THREE.Vector3(), nn = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
  const out: number[] = [];
  for (let i = 0; i < p.count; i++) {
    nn.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
    o.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).addScaledVector(nn, 0.004);
    q.setFromUnitVectors(Z, nn);
    let open = 0, back = 0;
    for (const dir of DIRS) {
      const h = occ.cast(o, d.copy(dir).applyQuaternion(q));
      if (h.behind) back++;
      open += h.dist === Infinity ? 1 : h.dist / REACH;
    }
    out.push(back > RAYS * 0.4 ? NaN : open / RAYS);
  }
  return out;
}

/** Give buried vertices the value of their nearest visible neighbours, so no dark smear runs across a panel. */
function fillBuried(geo: THREE.BufferGeometry, ao: number[]): void {
  const p = geo.getAttribute('position'), ix = geo.index!;
  const key = (i: number) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  const id = new Map<string, number>(), at: number[] = [];
  for (let i = 0; i < p.count; i++) { const k = key(i); if (!id.has(k)) id.set(k, id.size); at.push(id.get(k)!); }
  for (let pass = 0; pass < 12 && ao.some(Number.isNaN); pass++) {
    const sum = Array.from({ length: id.size }, () => 0), num = Array.from({ length: id.size }, () => 0);
    for (let i = 0; i < ix.count; i += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const v = ao[ix.getX(i + b)];
      if (!Number.isNaN(v)) { sum[at[ix.getX(i + a)]] += v; num[at[ix.getX(i + a)]]++; }
    }
    ao.forEach((v, i) => { if (Number.isNaN(v) && num[at[i]]) ao[i] = sum[at[i]] / num[at[i]]; });
  }
  ao.forEach((v, i) => { if (Number.isNaN(v)) ao[i] = 1; });
}

/**
 * Bake occlusion into every lit mesh of a car. A wheel turns, so it is only darkened by its own
 * pieces. A geometry used by several meshes gets the average of the places it is used in.
 */
export function bakeOcclusion(car: THREE.Object3D): void {
  car.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  car.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  const place = (m: THREE.Mesh) => m.position.toArray().map((x) => x.toFixed(3)).join();
  const all = new Occluders(meshes);
  const wheels = new Map<string, Occluders>();
  const uses = new Map<THREE.BufferGeometry, number[][]>();
  for (const m of meshes) {
    if (GLOWS.test((m.material as THREE.Material).name)) continue;
    let occ = all;
    if (WHEEL.test(m.name)) {
      const k = place(m);
      if (!wheels.has(k)) wheels.set(k, new Occluders(meshes.filter((x) => ROLLS.test(x.name) && place(x) === k)));
      occ = wheels.get(k)!;
    }
    uses.set(m.geometry, [...(uses.get(m.geometry) ?? []), openness(m, occ)]);
  }
  for (const [geo, runs] of uses) {
    const ao = runs[0].map((_, i) => {
      const seen = runs.map((r) => r[i]).filter((v) => !Number.isNaN(v));
      return seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : NaN;
    });
    fillBuried(geo, ao);
    const c = new Uint8Array(ao.length * 4);
    ao.forEach((v, i) => { const k = Math.round(255 * (DARKEST + (1 - DARKEST) * Math.min(1, v * 1.08))); c.set([k, k, k, 255], i * 4); });
    geo.setAttribute('color', new THREE.BufferAttribute(c, 4, true));
  }
}

/**
 * Store positions in 16 bits and normals in 8 per axis (KHR_mesh_quantization): pays for the added
 * vertices and colours. A position is kept as a share of the mesh's size, which moves to its scale.
 */
export function packGeometry(car: THREE.Object3D): void {
  const sizes = new Map<THREE.BufferGeometry, number>();
  car.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo = o.geometry as THREE.BufferGeometry;
    let size = sizes.get(geo);
    if (size === undefined) {
      const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
      size = 0;
      for (let i = 0; i < p.count * 3; i++) size = Math.max(size, Math.abs(p.array[i]));
      const pos = new Int16Array(p.count * 3), nor = new Int8Array(p.count * 3);
      for (let i = 0; i < p.count * 3; i++) { pos[i] = Math.round((p.array[i] / size) * 32767); nor[i] = Math.round(n.array[i] * 127); }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3, true));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3, true));
      sizes.set(geo, size);
    }
    o.scale.multiplyScalar(size);
  });
}
