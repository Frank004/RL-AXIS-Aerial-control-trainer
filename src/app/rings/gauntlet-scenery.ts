import * as THREE from 'three';
import { PLATFORM_GEOM, RING_GEOM, distToSegment, type RingsLevel } from '../../core/rings/index.ts';
import { sampleSurface } from '../../core/rings/surfaces.ts';
import type { Vec3 } from '../../core/math.ts';
import { Form, formMaterial, shadowMesh } from './gauntlet-forms.ts';
import { gauntletLand, gauntletSet, type Site } from './gauntlet-kit.ts';
import { land, type Plan } from './gauntlet-land.ts';
import { worldAt, type GauntletWorldId } from './gauntlet-worlds.ts';

/** Name of the meshes that are dressing only (far clouds, islets): the first dropped when a machine struggles. */
export const GAUNTLET_DRESSING = 'ground-clutter';

/** The levels a level is joined to on the Endless route: the one that ends on its first pad and the one that starts on its last. */
export interface Beside { before?: RingsLevel; after?: RingsLevel }

/** How far from a level's rings its scenery can stand (u): what a joined level has nearer than this is kept clear of. */
const REACH = 900;
/** How far the land runs straight on past the last ring of a course that nothing is joined to, into the fog, and how far back behind its first (u). */
const ONWARD = { ahead: 500, behind: 200 };

/** How many of the next level's stretches of land a level on the Endless route builds with its own. */
const AHEAD = 5;

/** How far scenery keeps from the line and from every piece, on top of its own size (u). */
const CLEAR = { line: 14, piece: 12 };
/** How far the rim of a pad's column keeps from the ways through the rings, beyond their radius (u). */
const SUPPORT_CLEAR = 7;
/** A column cut shorter than this reads as a stump: the pad is left without one (u). */
const SUPPORT_MIN = 18;
/** Points round a column's rim that are tried at each height. */
const RIM = 16;

/** Rings between one site and the next. */
const STEP = 2;
/** Rings to a stretch of scenery: each stretch is its own set of meshes, so what is behind the car is not drawn. */
const CHUNK = 10;

/** Stable 0..1 value from a level, a place in it and a purpose. */
function hash(level: number, i: number, salt: number): number {
  const s = Math.sin(level * 127.1 + i * 311.7 + salt * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

type Placed = Map<string, { model: THREE.BufferGeometry; dressing: boolean; at: THREE.Matrix4[] }>;
interface Chunk { form: Form; placed: Placed }

/**
 * Dresses a Gauntlet level in its world. It walks the course and, every couple of rings, gives the
 * world a site beside the line for a set of its own (a landmass with a bridge to its neighbour,
 * a stand of pipes, giant mushrooms), a second one farther out, shapes for the skyline, something
 * low in the sea underneath, clouds overhead, and now and then something that crosses the line.
 * One side gets the near set and the other the far one, turn about, and some sites are left empty:
 * the level has open water in it.
 *
 * Nothing here is solid, so everything keeps clear of the rings, the line between them and every
 * piece. Across the end of a world's last level the next world's sets take over, a few at a time.
 */
export function buildGauntletScenery(level: RingsLevel, target: THREE.Group, beside: Beside | null = null): void {
  for (const step of gauntletScenerySteps(level, target, beside)) step();
}

/**
 * The same work as `buildGauntletScenery` in the order it has to be done, a piece at a time, for a
 * level that is made ready while the car is still flying the one before it: first the sets, then
 * each stretch's land, then each stretch's painted light and its meshes.
 */
export function gauntletScenerySteps(level: RingsLevel, target: THREE.Group, beside: Beside | null = null): (() => void)[] {
  const rings = level.rings;
  const n = rings.length;
  if (n < 2) return [];
  const steps: (() => void)[] = [];
  const joined = [beside?.before, beside?.after].filter((l): l is RingsLevel => !!l && l.rings.length > 1);

  // What scenery must stay away from: each piece and pad as a ball round its middle, and every way from ring to ring.
  // The levels joined to this one count as much as its own, as far out as its scenery reaches.
  let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
  for (const r of rings) { bx0 = Math.min(bx0, r.center[0]); bx1 = Math.max(bx1, r.center[0]); bz0 = Math.min(bz0, r.center[2]); bz1 = Math.max(bz1, r.center[2]); }
  const within = (c: Vec3): boolean => c[0] > bx0 - REACH && c[0] < bx1 + REACH && c[2] > bz0 - REACH && c[2] < bz1 + REACH;
  const solids: { c: Vec3; r: number }[] = [];
  const ways: { a: Vec3; b: Vec3; hole: number }[] = [];
  const way = (a: RingsLevel['rings'][number], b: RingsLevel['rings'][number]): void => {
    ways.push({ a: a.center, b: b.center, hole: Math.max(a.radius, b.radius) });
  };
  for (const l of [level, ...joined]) {
    const own = l === level;
    for (const s of l.surfaces) {
      const c = s.kind === 'quad' ? s.center : s.origin;
      if (own || within(c)) solids.push({ c, r: s.kind === 'quad' ? Math.hypot(s.halfU, s.halfV) : s.radius + s.halfLen });
    }
    for (const p of l.platforms) if (own || within(p.center)) solids.push({ c: [p.center[0], p.surfaceY, p.center[2]], r: Math.hypot(p.halfWidth, p.halfLength) });
    for (let j = 0; j + 1 < l.rings.length; j++) if (own || within(l.rings[j].center) || within(l.rings[j + 1].center)) way(l.rings[j], l.rings[j + 1]);
  }
  if (beside?.before && joined.includes(beside.before)) way(beside.before.rings[beside.before.rings.length - 1], rings[0]);
  if (beside?.after && joined.includes(beside.after)) way(rings[n - 1], beside.after.rings[0]);

  const clear = (p: Vec3, radius: number, flat: boolean): boolean => {
    const q: Vec3 = flat ? [p[0], 0, p[2]] : p;
    for (const { a, b, hole } of ways) {
      const d = flat ? distToSegment(q, [a[0], 0, a[2]], [b[0], 0, b[2]]) : distToSegment(q, a, b);
      if (d < radius + hole + CLEAR.line) return false;
    }
    for (const s of solids) {
      const d = flat ? Math.hypot(q[0] - s.c[0], q[2] - s.c[2]) : Math.hypot(q[0] - s.c[0], q[1] - s.c[1], q[2] - s.c[2]);
      if (d < radius + s.r + CLEAR.piece) return false;
    }
    return true;
  };

  const chunks: Chunk[] = [];
  // Dressing is pooled for the whole level: one draw a model instead of one a stretch.
  const dressed: Placed = new Map();
  const chunkOf = (i: number): Chunk => {
    const k = Math.floor(i / CHUNK);
    chunks[k] ??= { form: new Form(), placed: new Map() };
    return chunks[k];
  };

  /** A site at ring `i`, on `side` of the line (1 right, -1 left), with its own run of chance. */
  const site = (i: number, side: number, lane: number): Site => {
    const c = rings[i].center;
    const a = rings[Math.max(0, i - 1)].center, b = rings[Math.min(n - 1, i + 1)].center;
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const fx = (b[0] - a[0]) / len, fz = (b[2] - a[2]) / len;
    // To the right of travel, seen from above.
    const rx = -fz * side, rz = fx * side;
    let lo = Infinity, hi = -Infinity;
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { lo = Math.min(lo, rings[j].center[1]); hi = Math.max(hi, rings[j].center[1]); }
    const chunk = chunkOf(i);
    const at = (lat: number, fwd: number, y: number): Vec3 => [c[0] + rx * lat + fx * fwd, y, c[2] + rz * lat + fz * fwd];
    return {
      h: (salt) => hash(level.number, i * 7 + lane, salt),
      seed: (salt) => Math.floor(hash(level.number, i * 7 + lane, salt + 0.5) * 1e6),
      y: c[1], lo, hi,
      ringR: rings[i].radius,
      yaw: Math.atan2(fx, fz),
      at,
      clearPlan: (p, r) => clear(p, r, true),
      clear: (p, r) => clear(p, r, false),
      room: (r, from, fwd = 0) => {
        for (let k = 0; k < 4; k++) {
          const lat = from + k * (r * 0.6 + 14);
          if (clear(at(lat, fwd, 0), r, true)) return lat;
        }
        return -1;
      },
      f: chunk.form,
      put: (model, m, dressing = false) => {
        const placed = dressing ? dressed : chunk.placed;
        let list = placed.get(model.uuid);
        if (!list) { list = { model, dressing, at: [] }; placed.set(model.uuid, list); }
        list.at.push(m);
      },
    };
  };

  steps.push(() => {
    let station = 0;
    for (let i = 1; i < n - 1; i += STEP, station++) {
      const progress = i / (n - 1);
      const roll = hash(level.number, i, 1);
      const set = gauntletSet(worldAt(level.number, progress, roll).id);
      const nearSide = station % 2 ? 1 : -1;
      // Every fifth site is open water close by; the far side and the sky still have something.
      if (station % 5 !== 3) set.near(site(i, nearSide, 0));
      if (hash(level.number, i, 2) < 0.7) set.mid(site(i, -nearSide, 1));
      if (station % 4 === 1) { set.far(site(i, 1, 2)); set.far(site(i, -1, 3)); }
      if (station % 3 === 1) set.crossing(site(i, nearSide, 4));
      if (station % 2 === 0) set.under(site(i, nearSide, 5));
      set.sky(site(i, station % 3 ? nearSide : -nearSide, 6));
    }

    // What each pad stands on. The column is narrower than the pad, so a car that drives off the edge
    // falls past it, and it stands right up to its pad: nothing is left hanging in the air. The pad is
    // solid and covers it, so the way through the rings over the pad does not count against it; what
    // is spread on the floor round its foot is wider than the pad and does have to keep clear.
    const inTheWay = (p: Vec3, line: boolean): boolean => {
      for (let j = 0; line && j + 1 < n; j++) {
        const hole = Math.max(rings[j].radius, rings[j + 1].radius);
        if (distToSegment(p, rings[j].center, rings[j + 1].center) < hole + SUPPORT_CLEAR) return true;
      }
      for (const s of level.surfaces) {
        const q = sampleSurface(s, p);
        if (Math.hypot(q.d, q.edge) < 1) return true;
      }
      return false;
    };
    // How high a round column can stand, going by points all round its rim at every unit of height.
    const columnTop = (x: number, z: number, radius: number, H: number, line: boolean): number => {
      let top = -1;
      for (let y = 0; y <= H; y = y < H ? Math.min(H, y + 1) : H + 1) {
        for (let k = 0; k < RIM; k++) {
          const a = (k / RIM) * Math.PI * 2;
          if (inTheWay([x + Math.cos(a) * radius, y, z + Math.sin(a) * radius], line)) return top;
        }
        top = y;
      }
      return top;
    };
    level.platforms.forEach((p, k) => {
      const H = p.surfaceY - PLATFORM_GEOM.thickness;
      const R = Math.min(p.halfWidth, p.halfLength) * 0.78;
      if (H < 12) return;
      let nearest = 0, best = Infinity;
      rings.forEach((r, j) => { const d = Math.hypot(r.center[0] - p.center[0], r.center[2] - p.center[2]); if (d < best) { best = d; nearest = j; } });
      const id = worldAt(level.number, nearest / (n - 1), 0.5).id;
      // The widest the column gets, and the patch of ground spread on the floor round its foot.
      const [x, , z] = p.center;
      if (columnTop(x, z, Math.min(R * 0.6, 13) * 2.6, 9, true) < 9) return;
      const top = columnTop(x, z, R * 0.75, H, false);
      if (top < Math.min(H, SUPPORT_MIN)) return;
      gauntletSet(id).support(chunkOf(nearest).form, [x, RING_GEOM.waterY, z], R, top, level.number * 31 + k);
    });
  });

  // The land beside the course, a stretch of rings at a time, each stretch in the world it lies in. It is left out of
  // the painted light and throws no shadow on the floor: it grows out of the floor, and what grows on it is placed.
  //
  // The land follows the whole way: through the levels joined to this one, so that theirs and this one's meet as one
  // country and neither closes over the other's rings, and where no level is joined, straight on past the pad, so
  // that the land runs out of sight and does not close round the end of the course.
  const plan = (r: RingsLevel['rings'][number]): Plan => [r.center[0], r.center[2]];
  const onward = (from: Vec3, to: Vec3, far: number): Plan => {
    const dx = to[0] - from[0], dz = to[2] - from[2], d = Math.hypot(dx, dz);
    const ux = d > 1 ? dx / d : 0, uz = d > 1 ? dz / d : 1;
    return [from[0] + ux * far, from[2] + uz * far];
  };
  const before = beside?.before && joined.includes(beside.before) ? beside.before : null;
  const after = beside?.after && joined.includes(beside.after) ? beside.after : null;
  const lead: Plan[] = before ? before.rings.map(plan) : [onward(rings[0].center, level.startPlatform.center, ONWARD.behind)];
  const tail: Plan[] = after ? after.rings.map(plan) : [onward(rings[n - 1].center, level.endPlatform.center, ONWARD.ahead)];
  const line: Plan[] = [...lead, ...rings.map(plan), ...tail];
  // The stretch of this level a stretch of the line belongs to, or -1. A level builds the land on past its last ring
  // and beside the first few of the next level's, so that land is there ahead long before that level is made ready;
  // its own first few are left to the level before it in the same way.
  const lent = (l: RingsLevel): number => Math.min(AHEAD, Math.floor((l.rings.length - 1) / 2));
  const given = before ? lent(level) : 0, taken = after ? lent(after) : 0;
  const stretchOf = (j: number): number => {
    const k = j - lead.length;
    if (k < 0) return k === -1 && !before ? 0 : -1;
    if (k < n - 1) return k < given ? -1 : k;
    return (after ? k - n < taken : k === n - 1) ? n - 2 : -1;
  };
  const blocks: { x: number; z: number; r: number }[] = [];
  for (const l of [level, ...joined]) {
    for (const p of l.platforms) if (l === level || within(p.center)) blocks.push({ x: p.center[0], z: p.center[2], r: Math.hypot(p.halfWidth, p.halfLength) + 60 });
    for (const s of l.surfaces) {
      const c = s.kind === 'quad' ? s.center : s.origin;
      if (l === level || within(c)) blocks.push({ x: c[0], z: c[2], r: (s.kind === 'quad' ? Math.hypot(s.halfU, s.halfV) : s.radius + s.halfLen) + 60 });
    }
  }
  // Joined levels share one lie of the land, or theirs would not meet; a level on its own has its own.
  const lie = beside ? 0 : level.number;
  const worldOfStretch = (j: number): string => worldAt(level.number, (j + 0.5) / (n - 1), 0.5).id;
  const grounds: (Form | undefined)[] = [];
  for (let k = 0; k * CHUNK < n - 1; k++) steps.push(() => {
    const chunk = chunkOf(k * CHUNK);
    const mine = (j: number): boolean => j >= 0 && Math.floor(j / CHUNK) === k;
    const ids = new Set<string>();
    for (let j = k * CHUNK; j < Math.min(n - 1, (k + 1) * CHUNK); j++) ids.add(worldOfStretch(j));
    for (const id of ids) {
      grounds[k] ??= new Form();
      const put = (model: THREE.BufferGeometry, m: THREE.Matrix4): void => {
        let list = chunk.placed.get(model.uuid);
        if (!list) { list = { model, dressing: false, at: [] }; chunk.placed.set(model.uuid, list); }
        list.at.push(m);
      };
      land(grounds[k]!, line, gauntletLand(id as GauntletWorldId), lie, RING_GEOM.waterY, put, (j) => { const own = stretchOf(j); return mine(own) && worldOfStretch(own) === id; }, blocks);
    }
  });

  const material = formMaterial();
  const instance = (placed: Placed): void => {
    for (const { model, dressing, at } of placed.values()) {
      const inst = new THREE.InstancedMesh(model, material, at.length);
      at.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      if (dressing) inst.name = GAUNTLET_DRESSING;
      target.add(inst);
    }
  };
  for (let k = 0; k * CHUNK < n - 1; k++) steps.push(() => {
    const chunk = chunks[k];
    if (!chunk) return;
    const ground = grounds[k];
    if (ground?.triangles) target.add(new THREE.Mesh(ground.build(), material));
    if (chunk.form.triangles) {
      // Light is painted into the colours once, and the shadow on the floor is one flat picture.
      chunk.form.bake({ cell: 2, floor: RING_GEOM.waterY });
      target.add(shadowMesh(chunk.form.castMap({ y: RING_GEOM.waterY, texel: 2, blur: 1 }), 0x061208, 0.4));
      target.add(new THREE.Mesh(chunk.form.build(), material));
    }
    instance(chunk.placed);
  });
  steps.push(() => instance(dressed));
  return steps;
}
