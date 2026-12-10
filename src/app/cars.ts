/**
 * Original procedural car models. Both share pivot, scale and axes:
 * nose = +Z, roof = +Y, pivot at the visual centre. (In Three's right-handed
 * frame the car's own right-hand side is therefore -X.)
 * Run `npm run cars` to bake them to public/models/*.glb.
 */
import * as THREE from 'three';

export type CarKind = 'rally' | 'box';
export const CAR_KINDS: CarKind[] = ['rally', 'box'];

interface Palette { body: number; trim: number; accent: number }
const PALETTES: Record<CarKind, Palette> = {
  rally: { body: 0xe8622c, trim: 0x1b1f2e, accent: 0xf4f1e6 },
  box: { body: 0x3566e0, trim: 0x171b29, accent: 0xffd23f },
};

function mat(name: string, color: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...o });
  m.name = name;
  return m;
}

/** Extrude a side profile given in (z, y) across the car's width, centred on X. */
function profile(points: [number, number][], width: number, bevel = 0.06): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  points.forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)));
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.rotateY(-Math.PI / 2); // shape x -> +Z, extrusion -> -X
  g.translate(width / 2 - bevel, 0, 0);
  return g;
}

function add(parent: THREE.Object3D, name: string, geo: THREE.BufferGeometry, material: THREE.Material, pos?: [number, number, number]) {
  const m = new THREE.Mesh(geo, material);
  m.name = name;
  if (pos) m.position.set(...pos);
  parent.add(m);
  return m;
}

function wheels(g: THREE.Group, trim: THREE.Material, hub: THREE.Material, zFront: number, zRear: number, x: number, y: number, r: number, w: number) {
  const tyre = new THREE.CylinderGeometry(r, r, w, 20);
  tyre.rotateZ(Math.PI / 2);
  const cap = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.04, 6);
  cap.rotateZ(Math.PI / 2);
  for (const z of [zFront, zRear]) for (const sx of [-1, 1]) {
    add(g, 'wheel', tyre, trim, [sx * x, y, z]);
    add(g, 'wheel_hub', cap, hub, [sx * x, y, z]);
  }
}

function buildRally(): THREE.Group {
  const p = PALETTES.rally;
  const body = mat('body', p.body), trim = mat('trim', p.trim, { roughness: 0.8 }), accent = mat('accent', p.accent);
  const glass = mat('glass', 0x0d1626, { roughness: 0.15, metalness: 0.6 });
  const front = mat('light_front', 0xfff6d8, { emissive: 0xfff0c0, emissiveIntensity: 1.6 });
  const rear = mat('light_rear', 0xff2a3c, { emissive: 0xff1428, emissiveIntensity: 1.4 });
  const g = new THREE.Group();
  g.name = 'car_rally';
  // Low wedge: short sloped hood, cabin pushed forward, kicked-up tail.
  // Buggy layout: a narrow central tub, wheels standing clear of it, a fender over each wheel.
  const WZ = 1.3, WX = 0.98, WY = -0.36;
  add(g, 'body', profile([[-1.9, -0.3], [1.7, -0.34], [2.15, -0.22], [2.1, -0.08], [1.0, 0.16], [-1.2, 0.3], [-1.95, 0.22]], 1.2, 0.06), body);
  add(g, 'cabin', profile([[0.85, 0.14], [0.2, 0.62], [-0.7, 0.66], [-1.25, 0.3]], 1.0, 0.05), body);
  add(g, 'glass', profile([[0.78, 0.18], [0.22, 0.57], [-0.64, 0.61], [-1.1, 0.31]], 1.05, 0.02), glass);
  // Side pods with a dark intake at the front of each
  for (const sx of [-1, 1]) {
    add(g, 'pod', profile([[-1.0, -0.3], [0.7, -0.3], [0.5, 0.04], [-0.9, 0.1]], 0.3, 0.04), body, [sx * 0.72, 0, 0]);
    add(g, 'pod_intake', new THREE.BoxGeometry(0.22, 0.2, 0.06), trim, [sx * 0.72, -0.14, 0.64]).rotation.x = -0.5;
  }
  // Fenders: an arched band over each wheel, joined to the tub by a suspension arm
  const band = new THREE.Shape();
  const A0 = (20 * Math.PI) / 180, A1 = (165 * Math.PI) / 180;
  band.absarc(0, 0, 0.64, A0, A1, false);
  band.absarc(0, 0, 0.57, A1, A0, true);
  band.closePath();
  const fender = new THREE.ExtrudeGeometry(band, { depth: 0.46, bevelEnabled: false, curveSegments: 10 });
  fender.rotateY(-Math.PI / 2);
  fender.translate(0.23, 0, 0);
  for (const z of [WZ, -WZ]) for (const sx of [-1, 1]) {
    add(g, 'fender', fender, body, [sx * WX, WY, z]);
    add(g, 'arm', new THREE.BoxGeometry(0.5, 0.06, 0.1), trim, [sx * 0.7, -0.3, z]);
  }
  wheels(g, trim, accent, WZ, -WZ, WX, WY, 0.47, 0.4);
  // High wing on raked struts, with end plates and a spine fin running back from the cabin
  add(g, 'wing', new THREE.BoxGeometry(2.0, 0.06, 0.5), body, [0, 0.98, -1.78]);
  for (const sx of [-1, 1]) {
    add(g, 'wing_plate', new THREE.BoxGeometry(0.05, 0.26, 0.58), trim, [sx * 1.0, 0.94, -1.78]);
    add(g, 'wing_strut', new THREE.BoxGeometry(0.08, 0.7, 0.2), trim, [sx * 0.4, 0.62, -1.66]).rotation.x = -0.32;
  }
  add(g, 'fin', profile([[-0.55, 0.62], [-1.35, 0.9], [-1.6, 0.9], [-1.4, 0.26]], 0.07, 0), trim);
  add(g, 'splitter', new THREE.BoxGeometry(1.5, 0.05, 0.42), trim, [0, -0.36, 2.0]);
  add(g, 'diffuser', new THREE.BoxGeometry(1.0, 0.16, 0.1), trim, [0, -0.2, -1.97]);
  // Orientation markers: one light strip at the nose, red tail lights, twin stripes on hood and roof.
  add(g, 'marker_nose_light', new THREE.BoxGeometry(0.9, 0.07, 0.07), front, [0, -0.13, 2.19]);
  for (const sx of [-1, 1]) {
    add(g, 'marker_tail_light', new THREE.BoxGeometry(0.3, 0.09, 0.06), rear, [sx * 0.38, 0.12, -2.0]);
    add(g, 'marker_roof_stripe', new THREE.BoxGeometry(0.14, 0.02, 0.84), accent, [sx * 0.16, 0.7, -0.25]).rotation.x = 0.044;
    add(g, 'marker_hood_stripe', new THREE.BoxGeometry(0.14, 0.02, 1.0), accent, [sx * 0.16, 0.115, 1.55]).rotation.x = 0.215;
  }
  return g;
}

function buildBox(): THREE.Group {
  const p = PALETTES.box;
  const body = mat('body', p.body), trim = mat('trim', p.trim, { roughness: 0.8 }), accent = mat('accent', p.accent);
  const glass = mat('glass', 0x0b1422, { roughness: 0.15, metalness: 0.6 });
  const front = mat('light_front', 0xe9fbff, { emissive: 0xcdf6ff, emissiveIntensity: 1.6 });
  const rear = mat('light_rear', 0xff2a3c, { emissive: 0xff1428, emissiveIntensity: 1.4 });
  const g = new THREE.Group();
  g.name = 'car_box';
  // Square hatch: long flat hood, raked windshield, level roof, near-vertical tailgate.
  // The lower body is one side profile with both wheel wells cut out of it.
  const WZ = 1.3, WY = -0.4, ARCH = 0.53;
  const side = new THREE.Shape();
  side.moveTo(-2.0, -0.12);
  side.lineTo(-1.92, WY);
  side.lineTo(-WZ - ARCH, WY);
  side.absarc(-WZ, WY, ARCH, Math.PI, 0, true);
  side.lineTo(WZ - ARCH, WY);
  side.absarc(WZ, WY, ARCH, Math.PI, 0, true);
  side.lineTo(1.98, WY);
  side.lineTo(2.08, -0.14);
  side.lineTo(2.04, 0.2);
  side.lineTo(0.95, 0.32);
  side.lineTo(-1.98, 0.36);
  side.closePath();
  const W = 1.78, BEV = 0.05;
  const lower = new THREE.ExtrudeGeometry(side, { depth: W - BEV * 2, bevelEnabled: true, bevelSize: BEV, bevelThickness: BEV, bevelSegments: 2, curveSegments: 10 });
  lower.rotateY(-Math.PI / 2);
  lower.translate(W / 2 - BEV, 0, 0);
  add(g, 'body', lower, body);
  add(g, 'cabin', profile([[0.98, 0.3], [0.3, 0.86], [-1.5, 0.86], [-1.93, 0.34]], 1.56, 0.04), body);
  add(g, 'glass', profile([[0.9, 0.36], [0.33, 0.8], [-1.42, 0.8], [-1.78, 0.38]], 1.6, 0.015), glass);
  // Pillars break the side glass into three windows.
  for (const z of [-0.2, -1.05]) add(g, 'pillar', new THREE.BoxGeometry(1.62, 0.46, 0.1), body, [0, 0.58, z]);
  // Flared arch lips and wheels
  const lip = new THREE.TorusGeometry(ARCH, 0.07, 6, 14, Math.PI);
  lip.rotateY(Math.PI / 2);
  for (const z of [WZ, -WZ]) for (const sx of [-1, 1]) add(g, 'fender', lip, trim, [sx * 0.88, WY, z]);
  wheels(g, trim, accent, WZ, -WZ, 0.9, WY, 0.42, 0.34);
  // Skirts, bumpers, mirrors, roof spoiler
  for (const sx of [-1, 1]) {
    add(g, 'skirt', new THREE.BoxGeometry(0.08, 0.09, 1.5), trim, [sx * 0.9, -0.36, 0]);
    add(g, 'mirror', new THREE.BoxGeometry(0.2, 0.1, 0.14), trim, [sx * 0.94, 0.42, 0.72]);
  }
  add(g, 'bumper_front', new THREE.BoxGeometry(1.84, 0.14, 0.16), trim, [0, -0.36, 2.04]);
  add(g, 'bumper_rear', new THREE.BoxGeometry(1.84, 0.14, 0.14), trim, [0, -0.3, -2.0]);
  add(g, 'spoiler', new THREE.BoxGeometry(1.5, 0.05, 0.42), body, [0, 0.93, -1.72]);
  for (const sx of [-1, 1]) add(g, 'spoiler_end', new THREE.BoxGeometry(0.05, 0.12, 0.42), trim, [sx * 0.75, 0.9, -1.72]);
  // Own face: slatted intake under one full-width light bar.
  add(g, 'intake', new THREE.BoxGeometry(1.3, 0.2, 0.06), trim, [0, -0.14, 2.1]);
  for (const y of [-0.2, -0.14, -0.08]) add(g, 'intake_slat', new THREE.BoxGeometry(1.2, 0.02, 0.08), accent, [0, y, 2.1]);
  // Orientation markers: light bar at the nose, twin vertical tail lights, offset stripe over hood and roof.
  add(g, 'marker_nose_light', new THREE.BoxGeometry(1.6, 0.07, 0.07), front, [0, 0.08, 2.1]);
  for (const sx of [-1, 1]) add(g, 'marker_tail_light', new THREE.BoxGeometry(0.12, 0.34, 0.06), rear, [sx * 0.74, 0.12, -2.05]);
  add(g, 'marker_tail_light', new THREE.BoxGeometry(1.2, 0.04, 0.05), rear, [0, 0.27, -2.05]);
  add(g, 'marker_roof_band', new THREE.BoxGeometry(0.3, 0.02, 1.74), accent, [-0.36, 0.905, -0.6]);
  add(g, 'marker_roof_thin', new THREE.BoxGeometry(0.08, 0.02, 1.74), accent, [-0.1, 0.905, -0.6]);
  add(g, 'marker_hood_band', new THREE.BoxGeometry(0.3, 0.02, 1.02), accent, [-0.36, 0.315, 1.5]).rotation.x = 0.109;
  add(g, 'marker_hood_thin', new THREE.BoxGeometry(0.08, 0.02, 1.02), accent, [-0.1, 0.315, 1.5]).rotation.x = 0.109;
  return g;
}

export function buildCar(kind: CarKind): THREE.Group {
  const g = kind === 'rally' ? buildRally() : buildBox();
  // Common pivot near the visual centre.
  const offY = kind === 'rally' ? -0.1 : -0.18;
  for (const c of g.children) c.position.y += offY;
  return g;
}
