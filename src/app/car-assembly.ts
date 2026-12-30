import * as THREE from 'three';

/**
 * Turns a car model (about eighty meshes) into a few: everything that shares a material and moves
 * together becomes one mesh, so a car costs a couple of dozen draw calls and not eighty.
 */

/** The tyres alone, without their hubs; the loader numbers repeated names. */
export const TYRE = /^wheel(_\d+)?$/;
/** Every piece of a wheel: the tyre and its `wheel_` details, which all turn about the wheel's centre. */
export const WHEEL_PART = /^wheel/;
/** The calipers steer with the wheel but do not roll with it. */
export const NO_ROLL = /^wheel_caliper/;

/** Repeats of the roughness map per unit of length on the car. */
const UV_SCALE = 0.45;

/** Every mesh under `model`, with its transform relative to `model`. */
function meshesOf(model: THREE.Object3D): { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] {
  model.updateWorldMatrix(true, true);
  const inv = model.matrixWorld.clone().invert();
  const out: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] = [];
  model.traverse((o) => { if (o instanceof THREE.Mesh) out.push({ mesh: o, matrix: inv.clone().multiply(o.matrixWorld) }); });
  return out;
}

/**
 * Join geometries, each through its matrix. With `surface` the result
 * also carries normals, the baked occlusion (vertex colours) and texture coordinates. The cars have
 * no coordinates of their own: they are projected along a slanted direction few panels face, which
 * is seamless and enough for a noise texture.
 */
function join(parts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[], surface: boolean): THREE.BufferGeometry {
  let verts = 0, count = 0;
  for (const { geo } of parts) {
    verts += geo.getAttribute('position').count;
    count += geo.index ? geo.index.count : geo.getAttribute('position').count;
  }
  const pos = new Float32Array(verts * 3);
  const nor = surface ? new Float32Array(verts * 3) : null;
  const uv = surface ? new Float32Array(verts * 2) : null;
  const col = surface && parts.every((p) => p.geo.hasAttribute('color')) ? new Float32Array(verts * 3) : null;
  const index = verts > 65535 ? new Uint32Array(count) : new Uint16Array(count);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let at = 0, ix = 0;
  for (const { geo, matrix } of parts) {
    const p = geo.getAttribute('position'), n = geo.getAttribute('normal'), c = geo.getAttribute('color');
    nm.getNormalMatrix(matrix);
    for (let i = 0; i < p.count; i++) {
      const k = at + i;
      v.fromBufferAttribute(p, i);
      v.applyMatrix4(matrix);
      v.toArray(pos, k * 3);
      if (uv) { uv[k * 2] = (v.z + v.x * 0.7) * UV_SCALE; uv[k * 2 + 1] = (v.y + v.x * 0.7) * UV_SCALE; }
      if (nor) {
        v.fromBufferAttribute(n, i);
        v.applyMatrix3(nm);
        v.normalize().toArray(nor, k * 3);
      }
      if (col) { col[k * 3] = c.getX(i); col[k * 3 + 1] = c.getY(i); col[k * 3 + 2] = c.getZ(i); }
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) index[ix++] = geo.index.getX(i) + at;
    else for (let i = 0; i < p.count; i++) index[ix++] = i + at;
    at += p.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (nor) g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/**
 * The car in full colour. Each tyre stays a mesh of its own, since single tyres are lit. With
 * `wheels` the other wheel pieces stay apart from the body too, one mesh per wheel and material,
 * so the wheels can steer and roll; without it they are joined to the body.
 */
export function assembleCar(model: THREE.Object3D, wheels: boolean): THREE.Group {
  const out = new THREE.Group();
  out.position.copy(model.position);
  const groups = new Map<string, { name: string; material: THREE.Material; wheel: { pos: THREE.Vector3; turn: THREE.Quaternion } | null; parts: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[] }>();
  let tyres = 0;
  for (const { mesh, matrix } of meshesOf(model)) {
    const material = mesh.material as THREE.Material;
    const wheel = TYRE.test(mesh.name) || (wheels && WHEEL_PART.test(mesh.name));
    let key = material.uuid, name = `body_${material.name}`;
    if (TYRE.test(mesh.name)) { key = `tyre${tyres}`; name = tyres ? `wheel_${tyres}` : 'wheel'; tyres++; }
    else if (wheel) {
      const still = NO_ROLL.test(mesh.name);
      const p = new THREE.Vector3().setFromMatrixPosition(matrix);
      key += `:${still}:${p.toArray().map((x) => x.toFixed(3)).join()}`;
      name = still ? 'wheel_caliper' : `wheel_${material.name}`;
    }
    // A wheel's pieces share its centre and turn, which stay on the mesh; the file's scale goes into the geometry.
    const pos = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3();
    matrix.decompose(pos, turn, scale);
    let g = groups.get(key);
    if (!g) groups.set(key, g = { name, material, wheel: wheel ? { pos, turn } : null, parts: [] });
    g.parts.push({ geo: mesh.geometry, matrix: wheel ? new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z) : matrix });
  }
  for (const g of groups.values()) {
    const m = new THREE.Mesh(join(g.parts, true), g.material);
    m.name = g.name;
    if (g.wheel) { m.position.copy(g.wheel.pos); m.quaternion.copy(g.wheel.turn); }
    out.add(m);
  }
  return out;
}

/** One shape out of the meshes whose name passes `pick`: positions only, for flat fills, shells and shadows. */
export function joinShape(model: THREE.Object3D, pick: (name: string) => boolean): THREE.BufferGeometry {
  return join(meshesOf(model).filter((m) => pick(m.mesh.name)).map((m) => ({ geo: m.mesh.geometry, matrix: m.matrix })), false);
}

/**
 * A coarse stand-in for a shape: its vertices snapped to a grid of `cell` and the triangles that
 * collapse dropped. Meant for the blurred shadow map, where the difference does not show.
 */
export function coarseShape(shape: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const p = shape.getAttribute('position'), ix = shape.index!;
  const pos: number[] = [], index: number[] = [], cells = new Map<string, number>(), seen = new Set<string>();
  const at = (i: number) => {
    const q = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v / cell)), key = q.join();
    let k = cells.get(key);
    if (k === undefined) { cells.set(key, k = pos.length / 3); pos.push(q[0] * cell, q[1] * cell, q[2] * cell); }
    return k;
  };
  for (let i = 0; i < ix.count; i += 3) {
    const t = [at(ix.getX(i)), at(ix.getX(i + 1)), at(ix.getX(i + 2))];
    if (t[0] === t[1] || t[1] === t[2] || t[2] === t[0]) continue;
    const key = [...t].sort((a, b) => a - b).join();
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(...t);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

/** The hard edges of the meshes whose name passes `pick`, as one set of lines. */
export function joinEdges(model: THREE.Object3D, pick: (name: string) => boolean, angleDeg: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const v = new THREE.Vector3();
  for (const { mesh, matrix } of meshesOf(model)) {
    if (!pick(mesh.name)) continue;
    const e = new THREE.EdgesGeometry(mesh.geometry, angleDeg), p = e.getAttribute('position');
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(matrix); pos.push(v.x, v.y, v.z); }
    e.dispose();
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
}
