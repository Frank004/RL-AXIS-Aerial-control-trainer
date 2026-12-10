/**
 * Shared procedural geometry primitives and reusable automotive components
 * for the procedural car models.
 *
 * Coordinate convention: nose = +Z, roof = +Y, car's left = +X, right = -X.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export type ProfilePoint = [z: number, y: number, radius?: number];
export type DeformFn = (x: number, y: number, z: number) => [number, number, number];
export type WheelStyle = 'twin5' | 'rally6';

export interface CarPalette {
  body: number;
  bodyDark: number;
  trim: number;
  accent: number;
  lightFront: number;
  lightFrontEmissive: number;
  boost: number;
}

export interface CarMaterials {
  body: THREE.MeshStandardMaterial;
  bodyDark: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  chassis: THREE.MeshStandardMaterial;
  alloy: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  tyre: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  lightFront: THREE.MeshStandardMaterial;
  lightRear: THREE.MeshStandardMaterial;
  boost: THREE.MeshStandardMaterial;
}

const DEFAULT_CREASE_DEG = 34;

export function makeMaterial(
  name: string,
  color: number,
  params: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2, ...params });
  m.name = name;
  return m;
}

export function createCarMaterials(p: CarPalette): CarMaterials {
  return {
    body: makeMaterial('body', p.body, { roughness: 0.34, metalness: 0.26 }),
    bodyDark: makeMaterial('body_dark', p.bodyDark, { roughness: 0.46, metalness: 0.22 }),
    trim: makeMaterial('trim', p.trim, { roughness: 0.72, metalness: 0.16 }),
    chassis: makeMaterial('chassis', 0x0f131f, { roughness: 0.88, metalness: 0.18 }),
    alloy: makeMaterial('alloy', 0xcbd5e4, { roughness: 0.24, metalness: 0.82 }),
    steel: makeMaterial('steel', 0x556078, { roughness: 0.36, metalness: 0.72 }),
    tyre: makeMaterial('tyre', 0x161922, { roughness: 0.92, metalness: 0.04 }),
    accent: makeMaterial('accent', p.accent, { roughness: 0.36, metalness: 0.22 }),
    glass: makeMaterial('glass', 0x0b1628, { roughness: 0.1, metalness: 0.74 }),
    lightFront: makeMaterial('light_front', p.lightFront, {
      emissive: p.lightFrontEmissive,
      emissiveIntensity: 1.7,
      roughness: 0.2,
    }),
    lightRear: makeMaterial('light_rear', 0xff2a3c, {
      emissive: 0xff1428,
      emissiveIntensity: 1.55,
      roughness: 0.2,
    }),
    boost: makeMaterial('boost_core', p.boost, {
      emissive: p.boost,
      emissiveIntensity: 1.45,
      roughness: 0.25,
    }),
  };
}

/** Build a closed 2D THREE.Shape in (z, y) with optional per-vertex corner fillets. */
export function roundedShape(points: ProfilePoint[]): THREE.Shape {
  const n = points.length;
  const sh = new THREE.Shape();
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const r = curr[2] ?? 0;

    if (r <= 0) {
      if (i === 0) sh.moveTo(curr[0], curr[1]);
      else sh.lineTo(curr[0], curr[1]);
      continue;
    }

    const v1x = prev[0] - curr[0], v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0], v2y = next[1] - curr[1];
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    const rad = Math.min(r, l1 * 0.45, l2 * 0.45);
    const p1x = curr[0] + (v1x / l1) * rad;
    const p1y = curr[1] + (v1y / l1) * rad;
    const p2x = curr[0] + (v2x / l2) * rad;
    const p2y = curr[1] + (v2y / l2) * rad;

    if (i === 0) sh.moveTo(p1x, p1y);
    else sh.lineTo(p1x, p1y);
    sh.quadraticCurveTo(curr[0], curr[1], p2x, p2y);
  }
  sh.closePath();
  return sh;
}

/** Strip UVs, compute creased smooth normals, and re-index shared (position+normal) vertices. */
export function finalizeGeometry(geo: THREE.BufferGeometry, creaseDeg = DEFAULT_CREASE_DEG): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.normal) g.deleteAttribute('normal');
  g = toCreasedNormals(g, (creaseDeg * Math.PI) / 180);
  // mergeVertices hashes all remaining attributes (position + normal), welding smooth surfaces while keeping sharp creases split.
  return mergeVertices(g, 1e-4);
}

/** Merge several BufferGeometries safely into one indexed draw call. */
export function mergeParts(geometries: THREE.BufferGeometry[], creaseDeg?: number): THREE.BufferGeometry {
  const prepared = geometries.map((geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (g.attributes.uv) g.deleteAttribute('uv');
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  });
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (!merged) throw new Error('Failed to merge car geometry parts');
  return creaseDeg !== undefined ? finalizeGeometry(merged, creaseDeg) : mergeVertices(merged, 1e-4);
}

export interface SculptOptions {
  bevel?: number;
  bevelThickness?: number;
  bevelSegments?: number;
  curveSegments?: number;
  steps?: number;
  deform?: DeformFn;
  creaseDeg?: number;
}

/**
 * Extrude a side profile (in Z, Y) across the car's width centred on X,
 * optionally applying a 3D sculpting deformation (tumblehome, plan taper, roof crown)
 * and smooth creased normals.
 */
export function sculptedProfile(
  input: THREE.Shape | ProfilePoint[],
  width: number,
  opts: SculptOptions = {},
): THREE.BufferGeometry {
  const {
    bevel = 0.055,
    bevelThickness = bevel,
    bevelSegments = 2,
    curveSegments = 8,
    steps = 1,
    deform,
    creaseDeg = DEFAULT_CREASE_DEG,
  } = opts;

  const shape = input instanceof THREE.Shape ? input : roundedShape(input);
  const depth = Math.max(0.01, width - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps,
    bevelEnabled: bevel > 0 && bevelThickness > 0,
    bevelSize: bevel,
    bevelThickness,
    bevelSegments,
    curveSegments,
  });

  // Shape X -> +Z, extrusion Z -> -X, centred on X.
  geo.rotateY(-Math.PI / 2);
  geo.translate(width / 2 - bevelThickness, 0, 0);

  if (deform) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const [nx, ny, nz] = deform(pos.getX(i), pos.getY(i), pos.getZ(i));
      pos.setXYZ(i, nx, ny, nz);
    }
    pos.needsUpdate = true;
  }

  return finalizeGeometry(geo, creaseDeg);
}

/** Create a beveled box/bar with clean chamfered edges for spoilers, diffusers, trim and struts. */
export function beveledBox(
  w: number,
  h: number,
  d: number,
  bevel = 0.015,
  bevelSegments = 1,
): THREE.BufferGeometry {
  const b = Math.min(bevel, w * 0.35, h * 0.35, d * 0.35);
  const sh = roundedShape([
    [-d / 2, -h / 2, 0],
    [d / 2, -h / 2, 0],
    [d / 2, h / 2, 0],
    [-d / 2, h / 2, 0],
  ]);
  return sculptedProfile(sh, w, { bevel: b, bevelThickness: b, bevelSegments, steps: 1, curveSegments: 1 });
}

/**
 * Create a cambered airfoil wing extending along X, centred at origin.
 * Leading edge at +Z, trailing edge at -Z.
 */
export function airfoilWing(
  span: number,
  chord: number,
  thickness: number,
  camber = 0.035,
  tipLift = 0.025,
): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  const halfC = chord / 2;
  sh.moveTo(halfC, -thickness * 0.15);
  sh.bezierCurveTo(halfC * 0.65, thickness * 0.72 + camber, -halfC * 0.25, thickness * 0.58 + camber, -halfC, 0.008);
  sh.lineTo(-halfC, -0.014);
  sh.bezierCurveTo(-halfC * 0.2, -thickness * 0.25 + camber * 0.4, halfC * 0.6, -thickness * 0.45, halfC, -thickness * 0.15);
  sh.closePath();

  const halfSpan = span / 2;
  return sculptedProfile(sh, span, {
    bevel: 0.012,
    bevelThickness: 0.015,
    bevelSegments: 2,
    curveSegments: 8,
    steps: 4,
    creaseDeg: 40,
    deform: (x, y, z) => {
      const t = Math.abs(x) / halfSpan;
      const lift = tipLift * t * t;
      const sweep = -0.05 * t * t;
      return [x, y + lift, z + sweep];
    },
  });
}

/** Add a mesh to a parent object with optional position and Euler rotation. */
export function addMesh(
  parent: THREE.Object3D,
  name: string,
  geo: THREE.BufferGeometry,
  material: THREE.Material,
  pos?: [number, number, number],
  rot?: [number, number, number],
): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.name = name;
  if (pos) m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  parent.add(m);
  return m;
}

/** Build a sculpted lathe tyre with rounded sidewalls, shoulder bevels and circumferential rain grooves. */
function buildTyreGeometry(radius: number, width: number): THREE.BufferGeometry {
  const hw = width / 2;
  const rimR = radius * 0.62;
  const bulgeX = hw * 1.045;
  const shoulderX = hw * 0.84;
  const grooveR = radius * 0.976;
  const crownR = radius * 1.008;

  // Profile in (r, x_along_axle), revolved around Y then rotated so axle = X.
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rimR, -hw * 0.92),
    new THREE.Vector2(radius * 0.84, -bulgeX),
    new THREE.Vector2(radius * 0.985, -shoulderX),
    // Outer tread band + groove 1
    new THREE.Vector2(radius, -hw * 0.42),
    new THREE.Vector2(grooveR, -hw * 0.36),
    new THREE.Vector2(crownR, -hw * 0.28),
    // Center rib
    new THREE.Vector2(crownR, hw * 0.28),
    // Groove 2 + outer tread band
    new THREE.Vector2(grooveR, hw * 0.36),
    new THREE.Vector2(radius, hw * 0.42),
    new THREE.Vector2(radius * 0.985, shoulderX),
    new THREE.Vector2(radius * 0.84, bulgeX),
    new THREE.Vector2(rimR, hw * 0.92),
    new THREE.Vector2(rimR * 0.95, hw * 0.82),
    new THREE.Vector2(rimR * 0.95, -hw * 0.82),
    new THREE.Vector2(rimR, -hw * 0.92),
  ];

  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateZ(-Math.PI / 2); // Y -> +X
  return finalizeGeometry(geo, 42);
}

/** Build a deep-dish metallic alloy rim barrel (outer lip faces +X). */
function buildRimBarrelGeometry(radius: number, width: number): THREE.BufferGeometry {
  const hw = width / 2;
  const rimR = radius * 0.635;
  const lipR = rimR * 0.91;
  const barrelR = rimR * 0.84;

  const pts: THREE.Vector2[] = [
    new THREE.Vector2(barrelR * 0.35, -hw * 0.72),
    new THREE.Vector2(rimR, -hw * 0.86),
    new THREE.Vector2(rimR * 1.015, hw * 0.95),
    new THREE.Vector2(lipR, hw * 0.98),
    new THREE.Vector2(barrelR, hw * 0.56),
    new THREE.Vector2(barrelR, -hw * 0.52),
    new THREE.Vector2(barrelR * 0.35, -hw * 0.52),
  ];

  const geo = new THREE.LatheGeometry(pts, 20);
  geo.rotateZ(-Math.PI / 2); // Y -> +X (outer dish faces +X)
  return finalizeGeometry(geo, 36);
}

/** Build spokes + lug ring facing +X, merged into a single geometry. */
function buildSpokesGeometry(radius: number, width: number, style: WheelStyle): THREE.BufferGeometry {
  const hw = width / 2;
  const rimR = radius * 0.57;
  const faceX = hw * 0.62;
  const parts: THREE.BufferGeometry[] = [];

  if (style === 'twin5') {
    const count = 5;
    for (let i = 0; i < count; i++) {
      const baseAngle = (i / count) * Math.PI * 2;
      for (const side of [-1, 1]) {
        const spoke = new THREE.BoxGeometry(width * 0.14, rimR * 0.88, radius * 0.068);
        // Dish spokes slightly inward toward the hub
        spoke.rotateZ(0.14);
        spoke.translate(faceX, rimR * 0.49, side * radius * 0.062);
        spoke.rotateX(baseAngle + side * 0.09);
        parts.push(spoke);
      }
    }
    const center = new THREE.CylinderGeometry(radius * 0.21, radius * 0.23, width * 0.22, 16);
    center.rotateZ(-Math.PI / 2);
    center.translate(faceX - width * 0.03, 0, 0);
    parts.push(center);
  } else {
    // Chunky 6-spoke rally-turbo wheel with recessed inner aero ring
    const count = 6;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const spoke = new THREE.BoxGeometry(width * 0.17, rimR * 0.86, radius * 0.125);
      spoke.rotateZ(0.08);
      spoke.translate(faceX, rimR * 0.48, 0);
      spoke.rotateX(a);
      parts.push(spoke);
    }
    const ring = new THREE.TorusGeometry(rimR * 0.84, radius * 0.035, 6, 18);
    ring.rotateY(Math.PI / 2);
    ring.translate(faceX + width * 0.05, 0, 0);
    parts.push(ring);

    const center = new THREE.CylinderGeometry(radius * 0.24, radius * 0.26, width * 0.24, 12);
    center.rotateZ(-Math.PI / 2);
    center.translate(faceX - width * 0.02, 0, 0);
    parts.push(center);
  }

  return mergeParts(parts);
}

/** Build recessed brake disc (rotor) facing +X. */
function buildBrakeDiscGeometry(radius: number, width: number): THREE.BufferGeometry {
  const rotor = new THREE.CylinderGeometry(radius * 0.44, radius * 0.44, width * 0.08, 16);
  rotor.rotateZ(-Math.PI / 2);
  rotor.translate(width * 0.06, 0, 0);
  return finalizeGeometry(rotor, 40);
}

/** Build brake caliper sitting on the forward-top quadrant of the rotor. */
function buildBrakeCaliperGeometry(radius: number, width: number): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  const rOut = radius * 0.475;
  const rIn = radius * 0.31;
  const a0 = -0.35;
  const a1 = 0.55;
  sh.absarc(0, 0, rOut, a0, a1, false);
  sh.absarc(0, 0, rIn, a1, a0, true);
  sh.closePath();

  const geo = new THREE.ExtrudeGeometry(sh, {
    depth: width * 0.22,
    bevelEnabled: false,
    curveSegments: 5,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate(width * 0.17, 0, 0);
  return finalizeGeometry(geo, 38);
}

export interface AxleSpec {
  z: number;
  x: number;
  y: number;
  radius: number;
  width: number;
}

/**
 * Add four detailed wheels to the car root.
 *
 * CRITICAL SCENE CONTRACT:
 * - Tyre meshes MUST be named 'wheel' and sit directly on the car group with `position.z = ±z`
 *   so `Scene3D.addTyres` matches `/^wheel(_\d+)?$/` and reads `o.position.z > 0` for front/rear lighting.
 * - All non-tyre wheel details MUST be prefixed with `wheel_` (non-numeric) so they skip both tyre
 *   highlighting and noisy player wireframe edge overlays.
 */
export function addWheelSet(
  parent: THREE.Group,
  mats: CarMaterials,
  front: AxleSpec,
  rear: AxleSpec,
  style: WheelStyle,
) {
  const axles: [AxleSpec, boolean][] = [[front, true], [rear, false]];
  for (const [axle] of axles) {
    const tyreGeo = buildTyreGeometry(axle.radius, axle.width);
    const rimGeo = buildRimBarrelGeometry(axle.radius, axle.width);
    const spokesGeo = buildSpokesGeometry(axle.radius, axle.width, style);
    const hubGeo = new THREE.CylinderGeometry(axle.radius * 0.115, axle.radius * 0.135, axle.width * 0.12, 12);
    hubGeo.rotateZ(-Math.PI / 2);
    hubGeo.translate(axle.width * 0.35, 0, 0);
    const discGeo = buildBrakeDiscGeometry(axle.radius, axle.width);
    const caliperGeo = buildBrakeCaliperGeometry(axle.radius, axle.width);

    for (const sx of [-1, 1] as const) {
      const pos: [number, number, number] = [sx * axle.x, axle.y, axle.z];
      // Rotate right-side (-X) wheels by PI around Y so outward face points -X without negative scaling.
      const rot: [number, number, number] = sx > 0 ? [0, 0, 0] : [0, Math.PI, 0];

      addMesh(parent, 'wheel', tyreGeo, mats.tyre, pos, rot);
      addMesh(parent, 'wheel_rim', rimGeo, mats.alloy, pos, rot);
      addMesh(parent, 'wheel_spokes', spokesGeo, mats.alloy, pos, rot);
      addMesh(parent, 'wheel_hub', hubGeo, mats.accent, pos, rot);
      addMesh(parent, 'wheel_brake', discGeo, mats.steel, pos, rot);
      addMesh(parent, 'wheel_caliper', caliperGeo, mats.accent, pos, rot);
    }
  }
}

/**
 * Add a sculpted rear rocket-boost / exhaust thruster nozzle pointing along -Z.
 */
export function addBoostThruster(
  parent: THREE.Group,
  mats: CarMaterials,
  pos: [number, number, number],
  radius = 0.115,
  length = 0.26,
) {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(radius * 0.72, 0),
    new THREE.Vector2(radius * 1.06, length * 0.18),
    new THREE.Vector2(radius * 1.0, length * 0.85),
    new THREE.Vector2(radius * 0.96, length),
    new THREE.Vector2(radius * 0.82, length),
    new THREE.Vector2(radius * 0.74, length * 0.28),
    new THREE.Vector2(0.002, length * 0.25),
  ];
  const shellGeo = new THREE.LatheGeometry(pts, 16);
  shellGeo.rotateX(-Math.PI / 2); // Y -> -Z
  addMesh(parent, 'detail_exhaust', finalizeGeometry(shellGeo, 38), mats.alloy, pos);

  const throatGeo = new THREE.CylinderGeometry(radius * 0.76, radius * 0.62, length * 0.48, 12, 1, true);
  throatGeo.rotateX(Math.PI / 2);
  addMesh(parent, 'detail_exhaust_inner', finalizeGeometry(throatGeo, 40), mats.chassis, [pos[0], pos[1], pos[2] - length * 0.56]);

  const glowGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.025, 12);
  glowGeo.rotateX(Math.PI / 2);
  addMesh(parent, 'detail_boost_core', finalizeGeometry(glowGeo, 40), mats.boost, [pos[0], pos[1], pos[2] - length * 0.68]);
}

/** Build a slim cylinder strut between two 3D points (for wishbones, coilovers, splitter rods). */
export function strutBetween(a: [number, number, number], b: [number, number, number], radius: number, segments = 8): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, segments);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  geo.applyQuaternion(quat);
  const mid = va.add(vb).multiplyScalar(0.5);
  geo.translate(mid.x, mid.y, mid.z);
  return geo;
}
