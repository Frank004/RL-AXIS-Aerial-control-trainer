import * as THREE from 'three';
import { hazardPose, type Hazard } from '../../core/rings/hazards.ts';
import { SURFACE, type Surface } from '../../core/rings/surfaces.ts';
import type { RingsLevel } from '../../core/rings/index.ts';
import { sharePaintShader } from '../surface-maps.ts';

/**
 * The Gauntlet's course pieces as plain grey-box meshes: slabs to drive on, panels with an arrow,
 * and the hazards that end an attempt. There is no theme here on purpose: this is the level's
 * shape for playtesting, and its look is decided separately.
 *
 * What can be driven on is light with a bright rim; a panel is dark with a bright arrow; anything
 * that kills is red.
 */
const COLOR = {
  slab: 0x7d8794,
  slabBack: 0x3a4049,
  rim: 0xffb02e,
  panel: 0x2c313a,
  arrow: 0xffe066,
  hazard: 0xff3b30,
  hazardGlow: 0x5a0a06,
  arm: 0x8a2520,
} as const;

/** The moving hazards of a level in the scene, to place each frame. */
export interface PiecesHandle {
  /** Puts every moving hazard where it is at `sec` on the hazards' clock. */
  update(sec: number): void;
}

const basis = new THREE.Matrix4();
const vx = new THREE.Vector3();
const vy = new THREE.Vector3();
const vz = new THREE.Vector3();

/** Sets `obj`'s rotation from a frame of three unit vectors (its local X, Y, Z). */
function orient(obj: THREE.Object3D, x: readonly number[], y: readonly number[], z: readonly number[]): void {
  basis.makeBasis(vx.set(x[0], x[1], x[2]), vy.set(y[0], y[1], y[2]), vz.set(z[0], z[1], z[2]));
  obj.quaternion.setFromRotationMatrix(basis);
}

function edgesOf(geometry: THREE.BufferGeometry, color: number): THREE.LineSegments {
  return new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 30), new THREE.LineBasicMaterial({ color }));
}

/** A flat arrow in the X-Y plane pointing along +Y, one unit long. */
function arrowGeometry(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0.5);
  s.lineTo(0.42, 0.02);
  s.lineTo(0.16, 0.02);
  s.lineTo(0.16, -0.5);
  s.lineTo(-0.16, -0.5);
  s.lineTo(-0.16, 0.02);
  s.lineTo(-0.42, 0.02);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

function buildSurface(s: Surface, slabMat: THREE.Material, panelMat: THREE.Material): THREE.Object3D {
  const g = new THREE.Group();
  if (s.kind === 'quad') {
    // Local X along the length, Y along the width, Z out of the driven face; the slab lies behind it.
    const geo = new THREE.BoxGeometry(s.halfU * 2, s.halfV * 2, SURFACE.thickness);
    const mesh = new THREE.Mesh(geo, s.drivable ? slabMat : panelMat);
    mesh.position.z = -SURFACE.thickness / 2;
    const rim = edgesOf(geo, s.drivable ? COLOR.rim : COLOR.arrow);
    rim.position.z = -SURFACE.thickness / 2;
    g.add(mesh, rim);
    if (s.arrow) {
      const size = Math.min(s.halfU, s.halfV) * 1.5;
      const arrow = new THREE.Mesh(arrowGeometry(), new THREE.MeshBasicMaterial({ color: COLOR.arrow, side: THREE.DoubleSide }));
      arrow.scale.set(size, size, 1);
      // The arrow's direction in the panel's own frame.
      const ax = s.arrow[0] * s.u[0] + s.arrow[1] * s.u[1] + s.arrow[2] * s.u[2];
      const ay = s.arrow[0] * s.v[0] + s.arrow[1] * s.v[1] + s.arrow[2] * s.v[2];
      arrow.rotation.z = Math.atan2(-ax, ay);
      arrow.position.z = 0.06;
      g.add(arrow);
    }
    g.position.set(s.center[0], s.center[1], s.center[2]);
    orient(g, s.u, s.v, s.n);
    return g;
  }
  // An arc: a strip of a cylinder, its inside the driven face. Local Y is the axis, angle 0 on local Z turning toward local X.
  const whole = s.sweep >= Math.PI * 2 - 1e-6;
  const segs = Math.max(8, Math.ceil((s.sweep / (Math.PI * 2)) * 48));
  if (whole) {
    // A tube is seen through, so what is inside it can be read from outside: two thin shells and hoops along its length.
    const inner = new THREE.CylinderGeometry(s.radius, s.radius, s.halfLen * 2, segs, 1, true, 0, s.sweep);
    const outer = new THREE.CylinderGeometry(s.radius + SURFACE.thickness, s.radius + SURFACE.thickness, s.halfLen * 2, segs, 1, true, 0, s.sweep);
    g.add(
      new THREE.Mesh(inner, new THREE.MeshStandardMaterial({ color: COLOR.slab, roughness: 0.6, metalness: 0.15, side: THREE.BackSide, transparent: true, opacity: 0.35, depthWrite: false })),
      new THREE.Mesh(outer, new THREE.MeshStandardMaterial({ color: COLOR.slabBack, roughness: 0.8, side: THREE.FrontSide, transparent: true, opacity: 0.18, depthWrite: false })),
    );
    const hoops = 6;
    for (let k = 0; k <= hoops; k++) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(s.radius, 0.18, 6, 40), new THREE.MeshBasicMaterial({ color: COLOR.rim }));
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = -s.halfLen + (k / hoops) * s.halfLen * 2;
      g.add(hoop);
    }
  } else {
    // A curved slab, closed on every side like the flat ones: the ring sector between the driven
    // face and the back of the slab, drawn in the plane across the axis and pushed along it.
    const sector = new THREE.Shape();
    const rIn = s.radius, rOut = s.radius + SURFACE.thickness;
    for (let k = 0; k <= segs; k++) {
      const a = (s.sweep * k) / segs;
      if (k === 0) sector.moveTo(Math.sin(a) * rIn, Math.cos(a) * rIn);
      else sector.lineTo(Math.sin(a) * rIn, Math.cos(a) * rIn);
    }
    for (let k = segs; k >= 0; k--) {
      const a = (s.sweep * k) / segs;
      sector.lineTo(Math.sin(a) * rOut, Math.cos(a) * rOut);
    }
    sector.closePath();
    const solid = new THREE.ExtrudeGeometry(sector, { depth: s.halfLen * 2, bevelEnabled: false, curveSegments: 1 });
    // The shape's plane becomes local X-Z and its depth runs along local Y, centred on the origin.
    solid.rotateX(Math.PI / 2);
    solid.translate(0, s.halfLen, 0);
    g.add(new THREE.Mesh(solid, slabMat), edgesOf(solid, COLOR.rim));
  }
  g.position.set(s.origin[0], s.origin[1], s.origin[2]);
  // CylinderGeometry's angle 0 is local +Z and grows toward local +X: local Z = e0, local X = axis × e0, local Y = axis.
  const e1: [number, number, number] = [
    s.axis[1] * s.e0[2] - s.axis[2] * s.e0[1],
    s.axis[2] * s.e0[0] - s.axis[0] * s.e0[2],
    s.axis[0] * s.e0[1] - s.axis[1] * s.e0[0],
  ];
  orient(g, e1, s.axis, s.e0);
  return g;
}

function buildHazard(h: Hazard, hazardMat: THREE.Material, armMat: THREE.Material): THREE.Object3D {
  if (h.shape === 'disc') {
    // A saw: a disc with teeth, lying in its local X-Y plane.
    const g = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(h.half[0] * 0.86, h.half[0] * 0.86, h.half[2] * 2, 28), hazardMat);
    disc.rotation.x = Math.PI / 2;
    g.add(disc);
    const teeth = 14;
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(h.half[0] * 0.16, h.half[0] * 0.3, 4), hazardMat);
      tooth.position.set(Math.cos(a) * h.half[0] * 0.9, Math.sin(a) * h.half[0] * 0.9, 0);
      tooth.rotation.z = a - Math.PI / 2;
      g.add(tooth);
    }
    return g;
  }
  return new THREE.Mesh(new THREE.BoxGeometry(h.half[0] * 2, h.half[1] * 2, h.half[2] * 2), h.role === 'arm' ? armMat : hazardMat);
}

/**
 * Builds a level's surfaces and hazards into `target`. Returns the handle that moves its saws and
 * rotors, or null when the level has no pieces (every generated map).
 */
export function buildCoursePieces(level: RingsLevel, target: THREE.Group): PiecesHandle | null {
  if (!level.surfaces.length && !level.hazards.length) return null;
  const slabMat = new THREE.MeshStandardMaterial({ color: COLOR.slab, roughness: 0.6, metalness: 0.15 });
  const panelMat = new THREE.MeshStandardMaterial({ color: COLOR.panel, roughness: 0.85, metalness: 0.05 });
  const hazardMat = new THREE.MeshStandardMaterial({ color: COLOR.hazard, emissive: COLOR.hazardGlow, roughness: 0.4, metalness: 0.3 });
  const armMat = new THREE.MeshStandardMaterial({ color: COLOR.arm, roughness: 0.7 });

  for (const s of level.surfaces) target.add(buildSurface(s, slabMat, panelMat));

  const moving: { hazard: Hazard; obj: THREE.Object3D }[] = [];
  for (const h of level.hazards) {
    const obj = buildHazard(h, hazardMat, armMat);
    obj.position.set(h.center[0], h.center[1], h.center[2]);
    orient(obj, h.u, h.v, h.n);
    target.add(obj);
    if (h.motion) {
      // The level's other objects are frozen once built; a moving hazard keeps updating its matrix.
      obj.userData.moving = true;
      moving.push({ hazard: h, obj });
    }
  }
  target.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) sharePaintShader(o); });
  return {
    update(sec) {
      for (const m of moving) {
        const pose = hazardPose(m.hazard, sec);
        m.obj.position.set(pose.center[0], pose.center[1], pose.center[2]);
        orient(m.obj, pose.u, pose.v, pose.n);
        m.obj.updateMatrix();
        m.obj.matrixWorldNeedsUpdate = true;
      }
    },
  };
}
