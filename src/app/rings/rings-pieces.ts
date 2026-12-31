import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hazardPose, type Hazard } from '../../core/rings/hazards.ts';
import { SURFACE, type ArcSurface, type QuadSurface, type Surface } from '../../core/rings/surfaces.ts';
import type { RingsLevel } from '../../core/rings/index.ts';
import { worldAt, type GauntletWorld, type GauntletWorldId, type PiecePalette, type ShapedSkin, type StripedSkin } from './gauntlet-worlds.ts';

/**
 * The Gauntlet's course pieces, in the colours of the world they stand in: slabs to drive on, panels
 * with an arrow, and the hazards that knock the car about. A piece is built like a block from a toy
 * construction kit: a bright face to drive on, a plain body behind it and a pale line round its edge.
 *
 * A hazard is a thing of the world it stands in (`HazardSkin`): pipes in the meadow, stone columns in
 * the grove, logs in the jungle, and in the dream a rod painted in stripes, red wound with a second
 * colour. A hammer's head, its handle, a fan's bars and the bars across a ring are all made of it.
 */
const CANDY = {
  /** Share of a stripe's repeat that is red: the larger part, so a bar far off still reads red. */
  redShare: 0.6,
  /** How many texels of the paint's row the fine line takes at each place the two colours meet. */
  line: 2,
  /** How much of its own colour a hazard gives off, to stand out in a dim world. */
  glow: 0.22,
} as const;
/** Where the two colours are read on the paint (see `hazardMap`): the middle of each band. */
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
interface PieceMats { world: GauntletWorld; top: THREE.Material; side: THREE.Material; rim: THREE.Material; panel: THREE.Material; panelRim: THREE.Material; arrow: THREE.Material; glass: THREE.Material; shell: THREE.Material; shellBack: THREE.Material; hoop: THREE.Material; pal: PiecePalette }

/** The part of `geo` that is in the given groups, as a geometry of its own. `geo` has no index. */
function partOf(geo: THREE.BufferGeometry, groups: readonly number[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const from = geo.getAttribute(name), size = from.itemSize;
    const values: number[] = [];
    for (const k of groups) {
      const g = geo.groups[k];
      for (let i = g.start * size; i < (g.start + g.count) * size; i++) values.push(from.array[i]);
    }
    out.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  }
  return out;
}

/** How much of a see-through curve's colour is laid over what is behind it. */
const GLASS_OPACITY = 0.3;
/** How far apart the lines across a see-through curve are, along its length. */
const RIB_STEP = 12.5;

/**
 * The lines across the driven face of a see-through curve, in its own frame (see `slabParts`): an
 * arc from one edge to the other every `RIB_STEP` along it. With its rim they are all of it that is
 * not seen through, so they are what shows where its face is.
 */
function ribs(s: ArcSurface, segs: number): THREE.BufferGeometry {
  const at: number[] = [];
  const count = Math.max(1, Math.round((s.halfLen * 2) / RIB_STEP));
  for (let i = 1; i < count; i++) {
    const y = -s.halfLen + (s.halfLen * 2 * i) / count;
    for (let k = 0; k < segs; k++) {
      const a = (s.sweep * k) / segs, b = (s.sweep * (k + 1)) / segs;
      at.push(Math.sin(a) * s.radius, y, Math.cos(a) * s.radius, Math.sin(b) * s.radius, y, Math.cos(b) * s.radius);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
}

/** A slab where it stands in the level, in the three parts it is drawn in: the face that is driven on, the rest of it, and its rim. */
function slabParts(s: Surface): { top: THREE.BufferGeometry; side: THREE.BufferGeometry; rim: THREE.BufferGeometry } {
  const place = new THREE.Matrix4();
  let solid: THREE.BufferGeometry, top: number[], side: number[];
  let lines: THREE.BufferGeometry | null = null;
  if (s.kind === 'quad') {
    // Local X along the length, Y along the width, Z out of the driven face; the slab lies behind it.
    solid = new THREE.BoxGeometry(s.halfU * 2, s.halfV * 2, SURFACE.thickness).toNonIndexed();
    solid.translate(0, 0, -SURFACE.thickness / 2);
    // A box's faces come in the order +X, -X, +Y, -Y, +Z, -Z: the driven face is +Z.
    top = [4];
    side = [0, 1, 2, 3, 5];
    place.makeBasis(vx.set(s.u[0], s.u[1], s.u[2]), vy.set(s.v[0], s.v[1], s.v[2]), vz.set(s.n[0], s.n[1], s.n[2])).setPosition(s.center[0], s.center[1], s.center[2]);
  } else {
    // An arc: a strip of a cylinder, its inside the driven face. Local Y is the axis, angle 0 on local Z turning toward local X.
    // A curved slab, closed on every side like the flat ones: the ring sector between the driven
    // face and the back of the slab, drawn in the plane across the axis and pushed along it.
    const segs = Math.max(8, Math.ceil((s.sweep / (Math.PI * 2)) * 48));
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
    solid = new THREE.ExtrudeGeometry(sector, { depth: s.halfLen * 2, bevelEnabled: false, curveSegments: 1 });
    // The shape's plane becomes local X-Z and its depth runs along local Y, centred on the origin.
    solid.rotateX(Math.PI / 2);
    solid.translate(0, s.halfLen, 0);
    // An extruded shape has two groups: its two flat ends, then everything round them.
    top = [1];
    side = [0];
    if (s.glass) lines = ribs(s, segs);
    // Angle 0 is local +Z and grows toward local +X: local Z = e0, local X = axis x e0, local Y = axis.
    const e1 = e1Of(s);
    place.makeBasis(vx.set(e1[0], e1[1], e1[2]), vy.set(s.axis[0], s.axis[1], s.axis[2]), vz.set(s.e0[0], s.e0[1], s.e0[2])).setPosition(s.origin[0], s.origin[1], s.origin[2]);
  }
  const edges = new THREE.EdgesGeometry(solid, 30);
  return {
    rim: (lines ? mergeGeometries([edges, lines], false) : edges).applyMatrix4(place),
    top: partOf(solid, top).applyMatrix4(place),
    side: partOf(solid, side).applyMatrix4(place),
  };
}

/**
 * The slabs of a level that stand in one world (pads' ramps, slopes, walls, roofs, turning walls,
 * coves), drawn as three objects however many there are: the faces that are driven on, the rest of
 * each slab, and the rims. Each slab alone would be several: a mesh is drawn once for every
 * material it wears, and a flat slab wears one on each of its six faces.
 * The see-through curves among them (the coves) are a fourth object, all of them together and each
 * one whole, back and ends too: the car is looked for from outside the curve. Their rims are with
 * the others'. A level with none has no fourth object.
 * (A whole tube is not built here: a pipe's lengths are drawn together, see `buildPipe`. Nor is a
 * panel: see `buildPanels`.)
 */
function buildSlabs(slabs: readonly Surface[], m: PieceMats): THREE.Object3D {
  const parts = slabs.map((s) => ({ ...slabParts(s), clear: isGlass(s) }));
  const solid = parts.filter((q) => !q.clear), clear = parts.filter((q) => q.clear);
  const g = new THREE.Group();
  if (solid.length) {
    g.add(
      new THREE.Mesh(mergeGeometries(solid.map((q) => q.top), false), m.top),
      new THREE.Mesh(mergeGeometries(solid.map((q) => q.side), false), m.side),
    );
  }
  g.add(new THREE.LineSegments(mergeGeometries(parts.map((q) => q.rim), false), m.rim));
  if (clear.length) g.add(new THREE.Mesh(mergeGeometries(clear.flatMap((q) => [q.top, q.side]), false), m.glass));
  return g;
}

const isGlass = (s: Surface): boolean => s.kind === 'arc' && s.glass === true;

function e1Of(s: ArcSurface): [number, number, number] {
  return [
    s.axis[1] * s.e0[2] - s.axis[2] * s.e0[1],
    s.axis[2] * s.e0[0] - s.axis[0] * s.e0[2],
    s.axis[0] * s.e0[1] - s.axis[1] * s.e0[0],
  ];
}

const isPanel = (s: Surface): s is QuadSurface & { drivable: false } => s.kind === 'quad' && !s.drivable;

/**
 * The panels of a level that stand in one world, drawn as three objects however many there are:
 * their slabs, their rims and their arrows. A level has more of them the further on it is, and
 * each one alone would be three objects.
 */
function buildPanels(panels: readonly QuadSurface[], m: PieceMats): THREE.Object3D {
  const slabs: THREE.BufferGeometry[] = [], rims: THREE.BufferGeometry[] = [], arrows: THREE.BufferGeometry[] = [];
  const place = new THREE.Matrix4();
  for (const s of panels) {
    // Local X along the length, Y along the width, Z out of the face the car comes at; the slab lies behind it.
    place.makeBasis(vx.set(s.u[0], s.u[1], s.u[2]), vy.set(s.v[0], s.v[1], s.v[2]), vz.set(s.n[0], s.n[1], s.n[2])).setPosition(s.center[0], s.center[1], s.center[2]);
    const slab = new THREE.BoxGeometry(s.halfU * 2, s.halfV * 2, SURFACE.thickness);
    slab.translate(0, 0, -SURFACE.thickness / 2);
    rims.push(new THREE.EdgesGeometry(slab, 30).applyMatrix4(place));
    slabs.push(slab.applyMatrix4(place));
    if (s.arrow) {
      const size = Math.min(s.halfU, s.halfV) * 1.5;
      // The arrow's direction in the panel's own frame.
      const ax = s.arrow[0] * s.u[0] + s.arrow[1] * s.u[1] + s.arrow[2] * s.u[2];
      const ay = s.arrow[0] * s.v[0] + s.arrow[1] * s.v[1] + s.arrow[2] * s.v[2];
      const arrow = arrowGeometry();
      arrow.scale(size, size, 1);
      arrow.rotateZ(Math.atan2(-ax, ay));
      arrow.translate(0, 0, 0.06);
      arrows.push(arrow.applyMatrix4(place));
    }
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(mergeGeometries(slabs, false), m.panel), new THREE.LineSegments(mergeGeometries(rims, false), m.panelRim));
  if (arrows.length) g.add(new THREE.Mesh(mergeGeometries(arrows, false), m.arrow));
  return g;
}

const isTube = (s: Surface): s is ArcSurface => s.kind === 'arc' && s.sweep >= Math.PI * 2 - 1e-6;
/** Whether tube `b` begins where tube `a` ends: two lengths of one pipe, not two pipes. */
const meets = (a: ArcSurface, b: ArcSurface): boolean =>
  Math.hypot(
    a.origin[0] + a.axis[0] * a.halfLen - (b.origin[0] - b.axis[0] * b.halfLen),
    a.origin[1] + a.axis[1] * a.halfLen - (b.origin[1] - b.axis[1] * b.halfLen),
    a.origin[2] + a.axis[2] * a.halfLen - (b.origin[2] - b.axis[2] * b.halfLen),
  ) < 1 && Math.abs(a.radius - b.radius) < 1e-6;

/**
 * A pipe: one length of tube, or the many short ones a bent pipe is made of, drawn as three meshes
 * however many lengths there are (its inside, its outside and its hoops). A tube is seen through, so
 * what is inside it can be read from outside: two thin shells, and a hoop every so often and at every joint.
 */
function buildPipe(tubes: readonly ArcSurface[], m: PieceMats): THREE.Object3D {
  const inner: THREE.BufferGeometry[] = [], outer: THREE.BufferGeometry[] = [], hoops: THREE.BufferGeometry[] = [];
  const place = new THREE.Matrix4();
  const turnTo = (a: ArcSurface, b: ArcSurface | undefined): number =>
    b ? Math.acos(Math.min(1, a.axis[0] * b.axis[0] + a.axis[1] * b.axis[1] + a.axis[2] * b.axis[2])) : 0;
  tubes.forEach((s, i) => {
    const e1 = e1Of(s);
    place.makeBasis(vx.set(e1[0], e1[1], e1[2]), vy.set(s.axis[0], s.axis[1], s.axis[2]), vz.set(s.e0[0], s.e0[1], s.e0[2])).setPosition(s.origin[0], s.origin[1], s.origin[2]);
    // Where the pipe bends, each length is drawn on to meet the next on the outside of the bend, so no wedge is left open there.
    const before = s.radius * Math.tan(turnTo(s, tubes[i - 1]) / 2), after = s.radius * Math.tan(turnTo(s, tubes[i + 1]) / 2);
    const len = s.halfLen * 2 + before + after, mid = (after - before) / 2;
    for (const [list, r] of [[inner, s.radius], [outer, s.radius + SURFACE.thickness]] as const) {
      const shell = new THREE.CylinderGeometry(r, r, len, 48, 1, true);
      shell.translate(0, mid, 0);
      list.push(shell.applyMatrix4(place));
    }
    // A hoop every 25 or so along a long length, and one at each end of the pipe and at every joint.
    const n = Math.max(1, Math.round((s.halfLen * 2) / 25));
    for (let k = 0; k <= n; k++) {
      if (k === n && i < tubes.length - 1) continue;
      const hoop = new THREE.TorusGeometry(s.radius, 0.18, 4, 32);
      hoop.rotateX(Math.PI / 2);
      hoop.translate(0, -s.halfLen + (k / n) * s.halfLen * 2, 0);
      hoops.push(hoop.applyMatrix4(place));
    }
  });
  const g = new THREE.Group();
  g.add(new THREE.Mesh(mergeGeometries(inner, false), m.shell), new THREE.Mesh(mergeGeometries(outer, false), m.shellBack), new THREE.Mesh(mergeGeometries(hoops, false), m.hoop));
  return g;
}

const paints = new Map<GauntletWorldId, THREE.DataTexture>();

/**
 * A world's paint for its hazards: one row of texels, red then the world's second colour, with the
 * world's fine line at the end of each band. A bar winds it round itself as stripes (`stripedBar`);
 * a plain part reads one colour of it (`painted`), so every hazard of a world is drawn with the one
 * material, and the shapes need not know which world they are in. Built in code, so there is no
 * file to load, and kept for the page like the roughness map: it is 64 texels a world.
 */
function hazardMap(world: GauntletWorldId, skin: StripedSkin): THREE.DataTexture {
  const kept = paints.get(world);
  if (kept) return kept;
  const n = 64, data = new Uint8Array(n * 4);
  const split = Math.round(n * CANDY.redShare);
  for (let x = 0; x < n; x++) {
    const band = x < split ? skin.red : skin.second;
    const c = (x < split ? x >= split - CANDY.line : x >= n - CANDY.line) ? skin.line : band;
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
  paints.set(world, t);
  return t;
}

/** Gives every point of `g` the one colour found at `u` on the paint. */
function painted(g: THREE.BufferGeometry, u: number): THREE.BufferGeometry {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, 0.5);
  return g;
}

const BAR_SIDES = 10;
/** A shaped bar's body, as a share of the half width of the square bar the car hits: round, and through that square's corners or nearly. */
const BAR_GIRTH = 1.3;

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

const tint = new THREE.Color();

/** Gives every point of `g` the one colour, for a material that reads its colours from the shape. */
function tinted(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  tint.setHex(hex);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = tint.r; c[i * 3 + 1] = tint.g; c[i * 3 + 2] = tint.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** A length of round stock about local X: from `x0` to `x1` along it. */
function drum(x0: number, x1: number, radius: number, sides: number, hex: number, open = true): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, Math.abs(x1 - x0), sides, 1, open);
  g.rotateZ(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, 0);
  return tinted(g, hex);
}

/**
 * A bar in the shape its world gives it, along local X from `-half` to `half`, `radius` thick: the
 * car hits a square bar of that half width, and the body here is no thicker than a round one drawn
 * over it, so what is seen is what is hit. The collars, plinths and ropes stand a little proud of
 * it, as trim does.
 */
function shapedBar(half: number, radius: number, skin: ShapedSkin): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (skin.shape === 'pipe') {
    // A length of pipe with a collar at each end and a seam where each collar begins.
    const sides = 14, collar = Math.min(radius * 2.4, half * 0.3), seam = radius * 0.35;
    parts.push(drum(-half + collar, half - collar, radius, sides, skin.body));
    for (const end of [-1, 1]) {
      parts.push(drum(end * (half - collar), end * half, radius * 1.42, sides, skin.trim, false));
      parts.push(drum(end * (half - collar - seam), end * (half - collar), radius * 1.14, sides, skin.accent));
    }
  } else if (skin.shape === 'column') {
    // A column lying or standing between two square plinths: drums of stone with a joint between each, one in three mossy.
    const sides = 8, plinth = Math.min(radius * 1.5, half * 0.2), neck = plinth * 0.55;
    const shaft = half - plinth - neck, count = Math.max(2, Math.round((shaft * 2) / (radius * 3.4))), each = (shaft * 2) / count, joint = radius * 0.22;
    parts.push(drum(-shaft, shaft, radius * 0.86, sides, skin.trim));
    for (let k = 0; k < count; k++) {
      const x0 = -shaft + k * each;
      parts.push(drum(x0 + joint / 2, x0 + each - joint / 2, radius, sides, k % 3 === 1 ? skin.accent : skin.body, false));
    }
    for (const end of [-1, 1]) {
      parts.push(drum(end * shaft, end * (shaft + neck), radius * 1.28, sides, skin.body, false));
      const block = new THREE.BoxGeometry(plinth, radius * 3.1, radius * 3.1);
      block.translate(end * (half - plinth / 2), 0, 0);
      parts.push(tinted(block, skin.trim));
    }
  } else {
    // A log: bark in ridges, a cut end at each side, two lashings of rope and the stump of a branch.
    const sides = 10;
    const bark = drum(-half, half, radius, sides, skin.body);
    // Every other line along the bark is darker: ridges, without a texture.
    const c = bark.attributes.color;
    for (let i = 0; i < c.count; i++) if ((i % (sides + 1)) % 2 === 1) c.setXYZ(i, c.getX(i) * 0.62, c.getY(i) * 0.62, c.getZ(i) * 0.62);
    parts.push(bark);
    for (const end of [-1, 1]) {
      const cut = new THREE.CircleGeometry(radius, sides);
      cut.rotateY((end * Math.PI) / 2);
      cut.translate(end * half, 0, 0);
      parts.push(tinted(cut, skin.trim));
      const rope = Math.min(radius * 1.1, half * 0.16), at = half * 0.66;
      parts.push(drum(end * at - rope / 2, end * at + rope / 2, radius * 1.24, sides, skin.accent, false));
    }
    const stump = new THREE.CylinderGeometry(radius * 0.42, radius * 0.5, radius * 0.9, 6);
    stump.translate(half * 0.18, radius * 1.2, 0);
    parts.push(tinted(stump, skin.trim));
  }
  // Every part with the same make-up, so they join into one shape: no index, as a box and a tube differ in theirs.
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
}

/** A disc across local X at `x`, facing the way `end` points: a cut end, a mouth, the face of a drum. */
function disc(x: number, end: number, inner: number, outer: number, sides: number, hex: number): THREE.BufferGeometry {
  const g = inner > 0 ? new THREE.RingGeometry(inner, outer, sides, 1) : new THREE.CircleGeometry(outer, sides);
  g.rotateY((end * Math.PI) / 2);
  g.translate(x, 0, 0);
  return tinted(g, hex);
}

/** The boss a shaped bar turns on: a short drum about local Z at `x` along local X, in the world's trim. */
function shapedBoss(x: number, radius: number, halfDepth: number, skin: ShapedSkin): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, halfDepth * 2, 12);
  g.rotateX(Math.PI / 2);
  g.translate(x, 0, 0);
  return tinted(g, skin.trim).toNonIndexed();
}

/**
 * A hammer's head as a thing of its world: a fat length of pipe with a collar and a dark mouth at
 * each end, a drum of stone between two darker blocks with a band of moss, or a length of log
 * lashed with rope. About local Z like the striped one: `radius` is its widest part and `halfLen`
 * reaches its two striking faces, which is what the car hits.
 */
function shapedHead(radius: number, halfLen: number, skin: ShapedSkin): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const R = radius, L = halfLen;
  if (skin.shape === 'pipe') {
    const sides = 20, collar = L * 0.34, seam = L * 0.1;
    parts.push(drum(-(L - collar), L - collar, R * 0.84, sides, skin.body));
    for (const end of [-1, 1]) {
      parts.push(drum(end * (L - collar), end * L, R, sides, skin.trim));
      parts.push(disc(end * (L - collar), -end, R * 0.84, R, sides, skin.trim));
      parts.push(drum(end * (L - collar - seam), end * (L - collar), R * 0.9, sides, skin.accent));
      // The mouth: the collar's rim, and the dark of the pipe inside it.
      parts.push(disc(end * L, end, R * 0.74, R, sides, skin.trim), disc(end * L, end, 0, R * 0.74, sides, skin.accent));
    }
  } else if (skin.shape === 'column') {
    const sides = 8, block = L * 0.42;
    parts.push(drum(-(L - block), L - block, R * 0.86, sides, skin.body));
    parts.push(drum(-L * 0.16, L * 0.16, R * 0.92, sides, skin.accent, false));
    for (const end of [-1, 1]) parts.push(drum(end * (L - block), end * L, R, sides, skin.trim, false));
  } else {
    const sides = 14;
    const bark = drum(-L, L, R * 0.88, sides, skin.body);
    const c = bark.attributes.color;
    for (let i = 0; i < c.count; i++) if ((i % (sides + 1)) % 2 === 1) c.setXYZ(i, c.getX(i) * 0.62, c.getY(i) * 0.62, c.getZ(i) * 0.62);
    parts.push(bark);
    for (const end of [-1, 1]) {
      // The cut end: pale wood, and a darker heart.
      parts.push(disc(end * L, end, R * 0.3, R * 0.88, sides, skin.trim), disc(end * L, end, 0, R * 0.3, sides, skin.body));
      parts.push(drum(end * L * 0.46, end * L * 0.66, R, sides, skin.accent, false));
    }
  }
  const g = mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q)), false);
  // Built along local X like a bar: turned to lie along local Z.
  g.rotateY(-Math.PI / 2);
  return g;
}

/** A hazard's shape, in its own frame (local X, Y, Z are its `u`, `v`, `n`). `skin` is what its world makes its hazards of, where that is not the striped rod. */
function hazardGeometry(h: Hazard, skin?: ShapedSkin): THREE.BufferGeometry {
  // A bar is drawn round and a little wider than the square the car hits, so its corners do not stand outside it.
  const round = 1.12;
  // The handle's lower end runs on into the head by this much; its boss is at its upper end.
  const into = h.half[1] * 2;
  if (skin) {
    const girth = h.half[1] * BAR_GIRTH;
    switch (h.role) {
      case 'hammer': return shapedHead(h.half[0], h.half[2], skin);
      case 'arm': {
        const bar = shapedBar(h.half[0] + into / 2, girth, skin);
        bar.translate(-into / 2, 0, 0);
        return mergeGeometries([bar, shapedBoss(h.half[0], h.half[1] * 3.2, h.half[1] * 2.2, skin)], false);
      }
      case 'rotor': return mergeGeometries([shapedBar(h.half[0], girth, skin), shapedBoss(0, h.half[1] * 2.4, h.half[2] * 1.6, skin)], false);
      case 'beam': return shapedBar(h.half[0], girth, skin);
    }
  }
  switch (h.role) {
    case 'hammer': return hammerHead(h.half[0], h.half[2]);
    case 'arm': {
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
        world,
        pal,
        top: new THREE.MeshStandardMaterial({ color: pal.top, roughness: 0.35, metalness: 0.05 }),
        side: new THREE.MeshStandardMaterial({ color: pal.side, roughness: 0.75, metalness: 0.05 }),
        rim: new THREE.LineBasicMaterial({ color: pal.trim }),
        panel: new THREE.MeshStandardMaterial({ color: pal.panel, roughness: 0.85, metalness: 0.05 }),
        panelRim: new THREE.LineBasicMaterial({ color: pal.arrow }),
        // The arrow lies a hair off its panel's face: from far off the two would be at one depth and flicker, so it is drawn as the nearer.
        arrow: new THREE.MeshBasicMaterial({ color: pal.arrow, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
        // A see-through curve is a closed slab drawn by its near faces alone: one thin layer whichever side it is seen from.
        glass: new THREE.MeshStandardMaterial({ color: pal.top, roughness: 0.5, metalness: 0.05, transparent: true, opacity: GLASS_OPACITY, depthWrite: false }),
        shell: new THREE.MeshStandardMaterial({ color: pal.top, roughness: 0.5, metalness: 0.05, side: THREE.BackSide, transparent: true, opacity: 0.4, depthWrite: false }),
        shellBack: new THREE.MeshStandardMaterial({ color: pal.side, roughness: 0.8, side: THREE.FrontSide, transparent: true, opacity: 0.2, depthWrite: false }),
        hoop: new THREE.MeshBasicMaterial({ color: pal.trim }),
      };
      mats.set(world.id, m);
    }
    return m;
  };
  // One material for the hazards of each world in the level; a level with no hazard makes none. A striped world's
  // is its paint; a shaped world's colours are in the shapes themselves.
  const hazardMats = new Map<PieceMats, THREE.Material>();
  const hazardMatOf = (m: PieceMats): THREE.Material => {
    let mat = hazardMats.get(m);
    if (!mat) {
      const skin = m.world.hazard;
      if (skin.shape === 'rod') {
        const map = hazardMap(m.world.id, skin);
        mat = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: CANDY.glow, roughness: skin.roughness, metalness: 0.1 });
      } else {
        mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: skin.roughness, metalness: 0.05, flatShading: skin.shape === 'column', emissive: skin.body, emissiveIntensity: CANDY.glow * 0.6 });
      }
      hazardMats.set(m, mat);
    }
    return mat;
  };

  // A piece takes the colours of the world it stands in: how far along the level it is, by the ring nearest to it.
  const progressAt = (p: readonly number[]): number => {
    let best = 0, bestD = Infinity;
    level.rings.forEach((r, i) => {
      const d = (r.center[0] - p[0]) ** 2 + (r.center[1] - p[1]) ** 2 + (r.center[2] - p[2]) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    return best / Math.max(1, level.rings.length - 1);
  };
  const progressOf = (s: Surface): number => progressAt(s.kind === 'quad' ? s.center : s.origin);
  // The slabs and the panels, world by world (a level that crosses from one world to the next has some in each).
  const slabs = new Map<PieceMats, Surface[]>();
  const panels = new Map<PieceMats, QuadSurface[]>();
  for (let i = 0; i < level.surfaces.length; i++) {
    const s = level.surfaces[i];
    if (isPanel(s)) {
      const m = matsAt(progressOf(s));
      panels.set(m, [...(panels.get(m) ?? []), s]);
      continue;
    }
    if (!isTube(s)) {
      const m = matsAt(progressOf(s));
      slabs.set(m, [...(slabs.get(m) ?? []), s]);
      continue;
    }
    // The lengths of one pipe follow one another in the list, each beginning where the one before ends: they are drawn together.
    const tubes = [s];
    for (let next = level.surfaces[i + 1]; next && isTube(next) && meets(tubes[tubes.length - 1], next); next = level.surfaces[i + 1]) { tubes.push(next); i++; }
    target.add(buildPipe(tubes, matsAt(progressOf(tubes[tubes.length >> 1]))));
  }
  for (const [m, list] of slabs) target.add(buildSlabs(list, m));
  for (const [m, list] of panels) target.add(buildPanels(list, m));

  const moving: { hazard: Hazard; obj: THREE.Object3D }[] = [];
  for (const h of level.hazards) {
    // A hazard is made of what the world it stands in makes them of, as the pieces wear its colours. A moving one is
    // placed by its pivot, which a hammer's head and its handle share: one hammer is never of two worlds.
    const m = matsAt(progressAt(h.motion ? h.motion.pivot : h.center));
    const skin = m.world.hazard;
    const obj = new THREE.Mesh(hazardGeometry(h, skin.shape === 'rod' ? undefined : skin), hazardMatOf(m));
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
