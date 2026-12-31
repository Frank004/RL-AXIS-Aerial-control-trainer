import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hazardPose, type Hazard } from '../../core/rings/hazards.ts';
import { SURFACE, type Surface } from '../../core/rings/surfaces.ts';
import type { RingsLevel } from '../../core/rings/index.ts';
import { worldAt, type PiecePalette } from './gauntlet-worlds.ts';

/**
 * The Gauntlet's course pieces, in the colours of the world they stand in: slabs to drive on, panels
 * with an arrow, and the hazards that knock the car about. A piece is built like a block from a toy
 * construction kit: a bright face to drive on, a plain body behind it and a pale line round its edge.
 *
 * Whatever the world, a hazard is red: no world's pieces or scenery are. It is painted like a stick
 * of rock, red wound with white, so a bar reads as a thing to keep off and not as part of the course.
 */
const CANDY = {
  red: 0xff3b30,
  white: 0xfff3e6,
  /** Share of a stripe's repeat that is red: the larger part, so a bar far off still reads red. */
  redShare: 0.6,
  /** How much of its own colour a hazard gives off, to stand out in a dim world. */
  glow: 0.22,
} as const;
/** Where the two colours are read on the paint (see `candyMap`): the middle of each band. */
const PAINT = { red: CANDY.redShare / 2, white: (1 + CANDY.redShare) / 2 } as const;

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

/** The materials of one world's pieces. */
interface PieceMats { top: THREE.Material; side: THREE.Material; panel: THREE.Material; shell: THREE.Material; shellBack: THREE.Material; pal: PiecePalette }

function buildSurface(s: Surface, m: PieceMats): THREE.Object3D {
  const g = new THREE.Group();
  if (s.kind === 'quad') {
    // Local X along the length, Y along the width, Z out of the driven face; the slab lies behind it.
    const geo = new THREE.BoxGeometry(s.halfU * 2, s.halfV * 2, SURFACE.thickness);
    // A box's faces come in the order +X, -X, +Y, -Y, +Z, -Z: the driven face is +Z.
    const mesh = new THREE.Mesh(geo, s.drivable ? [m.side, m.side, m.side, m.side, m.top, m.side] : m.panel);
    mesh.position.z = -SURFACE.thickness / 2;
    const rim = edgesOf(geo, s.drivable ? m.pal.trim : m.pal.arrow);
    rim.position.z = -SURFACE.thickness / 2;
    g.add(mesh, rim);
    if (s.arrow) {
      const size = Math.min(s.halfU, s.halfV) * 1.5;
      const arrow = new THREE.Mesh(arrowGeometry(), new THREE.MeshBasicMaterial({ color: m.pal.arrow, side: THREE.DoubleSide }));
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
      new THREE.Mesh(inner, m.shell),
      new THREE.Mesh(outer, m.shellBack),
    );
    // A hoop every 25 or so; a short length (one of a bent pipe's) has the one at its near end, which is the joint.
    const hoops = Math.max(1, Math.round((s.halfLen * 2) / 25));
    for (let k = 0; k <= (s.halfLen * 2 < 40 ? 0 : hoops); k++) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(s.radius, 0.18, 6, 40), new THREE.MeshBasicMaterial({ color: m.pal.trim }));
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
    // An extruded shape has two groups: its two flat ends, then everything round them.
    g.add(new THREE.Mesh(solid, [m.side, m.top]), edgesOf(solid, m.pal.trim));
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

let paint: THREE.DataTexture | null = null;

/**
 * The hazards' paint: one row of texels, red then white. A bar winds it round itself as stripes
 * (`stripedBar`); a plain part reads one colour of it (`painted`), so every hazard is drawn with the
 * one material. Built in code, so there is no file to load, and kept for the page like the
 * roughness map: it is 64 texels.
 */
function candyMap(): THREE.DataTexture {
  if (paint) return paint;
  const n = 64, data = new Uint8Array(n * 4);
  for (let x = 0; x < n; x++) {
    const c = (x + 0.5) / n < CANDY.redShare ? CANDY.red : CANDY.white;
    data[x * 4] = c >> 16;
    data[x * 4 + 1] = (c >> 8) & 255;
    data[x * 4 + 2] = c & 255;
    data[x * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  // Far off, a bar's stripes are finer than a pixel: the smaller levels blend them to one steady colour.
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  paint = t;
  return t;
}

/** Gives every point of `g` the one colour found at `u` on the paint. */
function painted(g: THREE.BufferGeometry, u: number): THREE.BufferGeometry {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, 0.5);
  return g;
}

const BAR_SIDES = 10;

/**
 * A round bar along local X with the stripes wound round it at 45 degrees. The winding is worked
 * out from the bar's length, so the stripes are as wide on a long bar as on a short one.
 */
function stripedBar(len: number, radius: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, len, BAR_SIDES, 1, false);
  const uv = g.attributes.uv;
  // A cylinder lists its side first, two rows of points round it, then its two ends.
  const side = (BAR_SIDES + 1) * 2;
  // One turn of the stripes for each length equal to the way round the bar.
  const turns = len / (Math.PI * 2 * radius);
  for (let i = 0; i < uv.count; i++) {
    if (i < side) uv.setXY(i, uv.getX(i) + uv.getY(i) * turns, 0.5);
    else uv.setXY(i, PAINT.red, 0.5);
  }
  g.rotateZ(-Math.PI / 2);
  return g;
}

/** A short drum about local Z at `x` along local X: the boss a bar turns on. */
function boss(x: number, radius: number, halfDepth: number): THREE.BufferGeometry {
  // Twelve sides: two bosses a quarter turn apart (a rotor's cross) are then the same shape, face for face.
  const g = painted(new THREE.CylinderGeometry(radius, radius, halfDepth * 2, 12), PAINT.white);
  g.rotateX(Math.PI / 2);
  g.translate(x, 0, 0);
  return g;
}

/**
 * A hammer's head: a drum about local Z, red, with a pale hoop near each end and a pale striking
 * face. `radius` is the hoops', the widest part, and `halfLen` reaches the faces: what the car hits.
 */
function hammerHead(radius: number, halfLen: number): THREE.BufferGeometry {
  const sides = 20;
  const body = radius * 0.9, face = radius * 0.7, bevel = radius * 0.2, hoop = radius * 0.34;
  const parts = [painted(new THREE.CylinderGeometry(body, body, (halfLen - bevel) * 2, sides, 1, true), PAINT.red)];
  for (const end of [-1, 1]) {
    const rim = new THREE.CylinderGeometry(end > 0 ? face : body, end > 0 ? body : face, bevel, sides, 1, true);
    rim.translate(0, end * (halfLen - bevel / 2), 0);
    const cap = new THREE.CircleGeometry(face, sides);
    cap.rotateX((-end * Math.PI) / 2);
    cap.translate(0, end * halfLen, 0);
    const band = new THREE.CylinderGeometry(radius, radius, hoop, sides);
    band.translate(0, end * (halfLen - bevel - hoop * 0.9), 0);
    parts.push(painted(rim, PAINT.red), painted(cap, PAINT.white), painted(band, PAINT.white));
  }
  const g = mergeGeometries(parts, false);
  g.rotateX(Math.PI / 2);
  return g;
}

/** A hazard's shape, in its own frame (local X, Y, Z are its `u`, `v`, `n`). */
function hazardGeometry(h: Hazard): THREE.BufferGeometry {
  // A bar is drawn round and a little wider than the square the car hits, so its corners do not stand outside it.
  const round = 1.12;
  switch (h.role) {
    case 'hammer': return hammerHead(h.half[0], h.half[2]);
    // The handle, with the boss it hangs from at its upper end; its lower end runs on into the head.
    case 'arm': {
      const into = h.half[1] * 2;
      const bar = stripedBar(h.half[0] * 2 + into, h.half[1] * round);
      bar.translate(-into / 2, 0, 0);
      return mergeGeometries([bar, boss(h.half[0], h.half[1] * 3.2, h.half[1] * 2.2)], false);
    }
    case 'rotor': return mergeGeometries([stripedBar(h.half[0] * 2, h.half[1] * round), boss(0, h.half[1] * 2.4, h.half[2] * 1.6)], false);
    case 'beam': return stripedBar(h.half[0] * 2, h.half[1] * round);
  }
}

/**
 * Builds a level's surfaces and hazards into `target`. Returns the handle that moves its hammers and
 * rotors, or null when the level has no pieces (every generated map).
 */
export function buildCoursePieces(level: RingsLevel, target: THREE.Group): PiecesHandle | null {
  if (!level.surfaces.length && !level.hazards.length) return null;
  // One set of materials per world in the level: two across a transition, one otherwise.
  const mats = new Map<string, PieceMats>();
  const matsAt = (progress: number): PieceMats => {
    const world = worldAt(level.number, progress);
    let m = mats.get(world.id);
    if (!m) {
      const pal = world.pieces;
      m = {
        pal,
        top: new THREE.MeshStandardMaterial({ color: pal.top, roughness: 0.35, metalness: 0.05 }),
        side: new THREE.MeshStandardMaterial({ color: pal.side, roughness: 0.75, metalness: 0.05 }),
        panel: new THREE.MeshStandardMaterial({ color: pal.panel, roughness: 0.85, metalness: 0.05 }),
        shell: new THREE.MeshStandardMaterial({ color: pal.top, roughness: 0.5, metalness: 0.05, side: THREE.BackSide, transparent: true, opacity: 0.4, depthWrite: false }),
        shellBack: new THREE.MeshStandardMaterial({ color: pal.side, roughness: 0.8, side: THREE.FrontSide, transparent: true, opacity: 0.2, depthWrite: false }),
      };
      mats.set(world.id, m);
    }
    return m;
  };
  // One material for every hazard of the level; a level with none makes none.
  const hazardMat = level.hazards.length
    ? new THREE.MeshStandardMaterial({ map: candyMap(), emissive: 0xffffff, emissiveMap: candyMap(), emissiveIntensity: CANDY.glow, roughness: 0.4, metalness: 0.1 })
    : null;

  // Pieces are listed in the order the level is flown, so their place in the list is their place in the level.
  level.surfaces.forEach((s, i) => target.add(buildSurface(s, matsAt(i / Math.max(1, level.surfaces.length - 1)))));

  const moving: { hazard: Hazard; obj: THREE.Object3D }[] = [];
  for (const h of level.hazards) {
    const obj = new THREE.Mesh(hazardGeometry(h), hazardMat!);
    obj.position.set(h.center[0], h.center[1], h.center[2]);
    orient(obj, h.u, h.v, h.n);
    target.add(obj);
    if (h.motion) {
      // The level's other objects are frozen once built; a moving hazard keeps updating its matrix.
      obj.userData.moving = true;
      moving.push({ hazard: h, obj });
    }
  }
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
