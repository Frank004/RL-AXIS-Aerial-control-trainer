import * as THREE from 'three';
import { gradedByMap } from '../grade.ts';
import { drain, type Slices } from './rings-steps.ts';
import { mix, type RGB, type V3 } from './rings-props.ts';

/**
 * Modelling tools for the Gauntlet's scenery: shapes with their own normals, so a round thing is
 * shaded round and an edge stays an edge where the model says so, and colour that runs smoothly from
 * vertex to vertex instead of changing face by face.
 *
 * Everything is original geometry written in code. One material draws all of it.
 */

const WHITE: RGB = [1, 1, 1];
const BLACK: RGB = [0, 0, 0];
export const lighten = (c: RGB, k: number): RGB => mix(c, WHITE, k);
export const darken = (c: RGB, k: number): RGB => mix(c, BLACK, k);

/** Toward the sun: the game's key light. */
export const SUN: V3 = [4, 9, -6];

export interface BakeOpts {
  /** Toward the sun. */
  sun?: V3;
  /** Size of the boxes the model is filled into. Smaller sees finer creases and costs more. */
  cell?: number;
  /** How far a corner looks for what closes it in, in boxes. */
  reach?: number;
  /** How far it looks for what stands between it and the sun, in boxes. */
  cast?: number;
  /** The share of light a fully closed-in corner loses. */
  occlusion?: number;
  /** The share of light a corner in another thing's shadow loses. */
  shadow?: number;
  /**
   * The shadow comes in with the angle to the sun, and is whole on a face that looks at it by this much
   * (a cosine). Left out, it is whole on every face the sun reaches at all: on a turned thing in the shade
   * of its own top, two faces side by side and nearly alike come out one bright and one grey.
   */
  fade?: number;
  /** Level ground under the model: it closes corners in too. */
  floor?: number;
}

/** A shadow on level ground: how dark each dot is, row by row from `z0`, each row from `x0`. */
export interface CastMap { data: Uint8Array; w: number; h: number; x0: number; z0: number; texel: number; y: number }

/** Name of a shadow painted on the floor. */
export const FLOOR_SHADOW = 'floor-shadow';

/** A cast shadow as something to draw: one flat sheet just above the ground. */
export function shadowMesh(map: CastMap, color: number, opacity: number): THREE.Mesh {
  const px = new Uint8Array(map.w * map.h * 4);
  for (let i = 0; i < map.data.length; i++) { px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 255; px[i * 4 + 3] = map.data[i]; }
  const tex = new THREE.DataTexture(px, map.w, map.h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const x1 = map.x0 + map.w * map.texel, z1 = map.z0 + map.h * map.texel, y = map.y + 0.14;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([map.x0, y, map.z0, map.x0, y, z1, x1, y, z1, map.x0, y, map.z0, x1, y, z1, x1, y, map.z0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0], 2));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, map: tex, transparent: true, opacity, depthWrite: false }));
  m.renderOrder = 1;
  m.name = FLOOR_SHADOW;
  return m;
}

/** Twelve directions spread over the half of the sky a face looks at. */
const AO_DIRS: V3[] = (() => {
  const d: V3[] = [];
  for (let i = 0; i < 12; i++) {
    const r = Math.sqrt((i + 0.5) / 12) * 0.94, a = i * 2.39996;
    d.push([Math.cos(a) * r, Math.sqrt(1 - r * r), Math.sin(a) * r]);
  }
  return d;
})();

/**
 * Which boxes of a grid a model passes through: one bit a box, kept in bricks of 16 x 16 x 16 that
 * exist only where the model is. A ray crosses an empty brick in one stride.
 */
class Boxes {
  private readonly inv: number;
  private readonly x0: number;
  private readonly y0: number;
  private readonly z0: number;
  /** Size of the grid, in bricks. */
  private readonly nx: number;
  private readonly ny: number;
  private readonly nz: number;
  /** For every brick of the grid, its place in `bits` plus one; 0 for an empty one. */
  private readonly table: Int32Array;
  private bits = new Uint32Array(128 * 256);
  private used = 0;
  /** The brick filled last: neighbouring points mostly share one. */
  private lastKey = -1;
  private lastBase = 0;

  constructor(pos: Float64Array, private readonly cell: number, private readonly floor: number) {
    const inv = 1 / cell;
    this.inv = inv;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i++) { const k = i % 3; if (pos[i] < lo[k]) lo[k] = pos[i]; if (pos[i] > hi[k]) hi[k] = pos[i]; }
    if (!pos.length) { lo.fill(0); hi.fill(0); }
    // One box to spare on every side, so rounding never falls outside.
    this.x0 = Math.floor(lo[0] * inv) - 1; this.y0 = Math.floor(lo[1] * inv) - 1; this.z0 = Math.floor(lo[2] * inv) - 1;
    this.nx = ((Math.floor(hi[0] * inv) + 1 - this.x0) >> 4) + 1;
    this.ny = ((Math.floor(hi[1] * inv) + 1 - this.y0) >> 4) + 1;
    this.nz = ((Math.floor(hi[2] * inv) + 1 - this.z0) >> 4) + 1;
    this.table = new Int32Array(this.nx * this.ny * this.nz);
  }

  /** Marks the boxes the triangle at `P[i]` passes through, from points spread over it closer than a box apart. */
  triangle(P: Float64Array, i: number): void {
    const ax = P[i], ay = P[i + 1], az = P[i + 2], bx = P[i + 3], by = P[i + 4], bz = P[i + 5], cx = P[i + 6], cy = P[i + 7], cz = P[i + 8];
    const inv = this.inv;
    // Three corners in one box: the whole triangle is in it.
    const vx = Math.floor(ax * inv), vy = Math.floor(ay * inv), vz = Math.floor(az * inv);
    if (Math.floor(bx * inv) === vx && Math.floor(by * inv) === vy && Math.floor(bz * inv) === vz && Math.floor(cx * inv) === vx && Math.floor(cy * inv) === vy && Math.floor(cz * inv) === vz) {
      this.fill(ax, ay, az);
      return;
    }
    const ab = (bx - ax) * (bx - ax) + (by - ay) * (by - ay) + (bz - az) * (bz - az);
    const bc = (cx - bx) * (cx - bx) + (cy - by) * (cy - by) + (cz - bz) * (cz - bz);
    const ca = (ax - cx) * (ax - cx) + (ay - cy) * (ay - cy) + (az - cz) * (az - cz);
    const n = Math.max(1, Math.ceil(Math.sqrt(Math.max(ab, bc, ca)) * inv * 1.6));
    for (let u = 0; u <= n; u++) {
      for (let v = 0; v <= n - u; v++) {
        const s = u / n, t = v / n, w = 1 - s - t;
        this.fill(ax * w + bx * s + cx * t, ay * w + by * s + cy * t, az * w + bz * s + cz * t);
      }
    }
  }

  /** Marks the box that holds a point of the model. */
  private fill(x: number, y: number, z: number): void {
    const vx = Math.floor(x * this.inv) - this.x0, vy = Math.floor(y * this.inv) - this.y0, vz = Math.floor(z * this.inv) - this.z0;
    const k = ((vx >> 4) * this.ny + (vy >> 4)) * this.nz + (vz >> 4);
    if (k !== this.lastKey) {
      let brick = this.table[k];
      if (!brick) {
        brick = this.table[k] = ++this.used;
        if (this.used * 128 > this.bits.length) { const more = new Uint32Array(this.bits.length * 2); more.set(this.bits); this.bits = more; }
      }
      this.lastKey = k;
      this.lastBase = (brick - 1) * 128;
    }
    const bit = ((vx & 15) << 8) | ((vy & 15) << 4) | (vz & 15);
    this.bits[this.lastBase + (bit >> 5)] |= 1 << (bit & 31);
  }

  /**
   * Walks a ray from `o` in steps of `d`: the number of the first step, up to `steps`, that lands in
   * the model or under the floor; 0 when none does.
   */
  march(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, steps: number): number {
    const sinks = dy < 0 && this.floor > -Infinity;
    for (let s = 1; s <= steps; s++) {
      const y = oy + dy * s;
      if (y < this.floor) return s;
      const vx = Math.floor((ox + dx * s) * this.inv) - this.x0, vy = Math.floor(y * this.inv) - this.y0, vz = Math.floor((oz + dz * s) * this.inv) - this.z0;
      const bx = vx >> 4, by = vy >> 4, bz = vz >> 4;
      if (bx < 0 || by < 0 || bz < 0 || bx >= this.nx || by >= this.ny || bz >= this.nz) {
        // Outside the model and heading further out: only the floor could still stop the ray.
        if (!sinks && ((bx < 0 && dx <= 0) || (bx >= this.nx && dx >= 0) || (by < 0 && dy <= 0) || (by >= this.ny && dy >= 0) || (bz < 0 && dz <= 0) || (bz >= this.nz && dz >= 0))) return 0;
        continue;
      }
      const brick = this.table[(bx * this.ny + by) * this.nz + bz];
      if (brick) {
        const bit = ((vx & 15) << 8) | ((vy & 15) << 4) | (vz & 15);
        if (this.bits[(brick - 1) * 128 + (bit >> 5)] & (1 << (bit & 31))) return s;
        continue;
      }
      // An empty brick: jump to one step short of where the ray leaves it (or reaches the floor).
      let t = Infinity;
      if (dx) t = Math.min(t, ((((bx + (dx > 0 ? 1 : 0)) << 4) + this.x0) * this.cell - ox) / dx);
      if (dy) t = Math.min(t, ((((by + (dy > 0 ? 1 : 0)) << 4) + this.y0) * this.cell - oy) / dy);
      if (dz) t = Math.min(t, ((((bz + (dz > 0 ? 1 : 0)) << 4) + this.z0) * this.cell - oz) / dz);
      if (sinks) t = Math.min(t, (this.floor - oy) / dy);
      const last = Math.floor(t) - 1;
      if (last > s) s = last;
    }
    return 0;
  }
}

/** A list of triangles with a normal and a colour at every corner. */
/** How much of a bake is done at a stretch before it can be left off: faces put in the grid, and corners whose light is worked out. */
const BAKE_SLICE = { faces: 500, corners: 160 };
/** The same for the shadow picture: dots of it looked at while faces are drawn into it, and rows of it blurred. */
const CAST_SLICE = 60000, CAST_ROWS = 96;

export class Form {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];

  get triangles(): number { return this.pos.length / 9; }

  private push(p: V3, n: V3, c: RGB): void {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(c[0], c[1], c[2]);
  }

  /** A triangle with its own normal and colour at each corner. Corners run anticlockwise seen from outside. */
  tri(a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3, ca: RGB, cb: RGB, cc: RGB): void {
    this.push(a, na, ca); this.push(b, nb, cb); this.push(c, nc, cc);
  }

  /** A flat triangle: one normal, worked out from the corners. */
  flat(a: V3, b: V3, c: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) return;
    nx /= l; ny /= l; nz /= l;
    const n: V3 = [nx, ny, nz];
    this.tri(a, b, c, n, n, n, ca, cb, cc);
  }

  /** A flat four-sided face, corners anticlockwise seen from outside. */
  quad(a: V3, b: V3, c: V3, d: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca, cd: RGB = ca): void {
    this.flat(a, b, c, ca, cb, cc);
    this.flat(a, c, d, ca, cc, cd);
  }

  /** A thin sheet seen from both sides. */
  sheet(a: V3, b: V3, c: V3, d: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca, cd: RGB = ca): void {
    this.quad(a, b, c, d, ca, cb, cc, cd);
    this.quad(a, d, c, b, ca, cd, cc, cb);
  }

  /** Adds another form, moved by `m` (turns, moves and even scales). */
  append(o: Form, m?: THREE.Matrix4, tint?: RGB): void {
    if (!m && !tint) {
      for (const v of o.pos) this.pos.push(v);
      for (const v of o.nor) this.nor.push(v);
      for (const v of o.col) this.col.push(v);
      return;
    }
    const e = (m ?? IDENTITY).elements;
    const nm = NORMAL.getNormalMatrix(m ?? IDENTITY).elements;
    for (let i = 0; i < o.pos.length; i += 3) {
      const x = o.pos[i], y = o.pos[i + 1], z = o.pos[i + 2];
      this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      const a = o.nor[i], b = o.nor[i + 1], c = o.nor[i + 2];
      const nx = nm[0] * a + nm[3] * b + nm[6] * c, ny = nm[1] * a + nm[4] * b + nm[7] * c, nz = nm[2] * a + nm[5] * b + nm[8] * c;
      const l = Math.hypot(nx, ny, nz) || 1;
      this.nor.push(nx / l, ny / l, nz / l);
      this.col.push(o.col[i] * (tint ? tint[0] : 1), o.col[i + 1] * (tint ? tint[1] : 1), o.col[i + 2] * (tint ? tint[2] : 1));
    }
  }

  /**
   * Darkens what stands close to the ground: from full colour at `y1` down to `k` of it at `y0`.
   * It is the shade a thing throws on its own foot, and what makes it sit instead of hover.
   */
  ground(y0: number, y1: number, k: number): this {
    for (let i = 0; i < this.pos.length; i += 3) {
      const t = Math.max(0, Math.min(1, (this.pos[i + 1] - y0) / (y1 - y0)));
      const s = k + (1 - k) * t * (2 - t);
      this.col[i] *= s; this.col[i + 1] *= s; this.col[i + 2] *= s;
    }
    return this;
  }

  /**
   * Paints light into the colours: every corner is darkened by how closed-in it is (a crease, the
   * foot of a thing, the underside of a cap) and by whether something stands between it and the
   * sun. It is worked out once, when the model is built, and costs nothing to draw.
   *
   * The model is first filled into a grid of `cell`-sized boxes; rays are then walked through it.
   */
  bake(o: BakeOpts = {}): this {
    drain(this.bakeSlices(o));
    return this;
  }

  /** `bake` as work that can be left off and taken up again: it is the longest single piece of making a level. */
  *bakeSlices(o: BakeOpts = {}): Slices {
    const cell = o.cell ?? 1.5;
    const reach = o.reach ?? 7, cast = o.cast ?? 48;
    const occlusion = o.occlusion ?? 0.62, shadow = o.shadow ?? 0.5;
    const sun = norm(o.sun ?? SUN);
    const floor = o.floor ?? -Infinity;
    const P = Float64Array.from(this.pos);
    const solid = new Boxes(P, cell, floor);
    for (let i = 0; i < P.length; i += 9) {
      solid.triangle(P, i);
      if (i % (9 * BAKE_SLICE.faces) === 0 && i) yield;
    }
    yield;

    // One answer per place, whatever number of faces meet there: the shade runs smoothly across them.
    // Places are found by their position to a sixteenth of a unit, in an open-addressed table.
    const corners = P.length / 3;
    let size = 16;
    while (size < corners * 2) size *= 2;
    const slots = new Int32Array(size), keys = new Int32Array(corners * 3);
    const id = new Int32Array(corners);
    const at = new Float64Array(corners * 3), nrm = new Float64Array(corners * 3);
    let count = 0;
    for (let i = 0; i < P.length; i += 9) {
      const ux = P[i + 3] - P[i], uy = P[i + 4] - P[i + 1], uz = P[i + 5] - P[i + 2];
      const vx = P[i + 6] - P[i], vy = P[i + 7] - P[i + 1], vz = P[i + 8] - P[i + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      for (let c = 0; c < 9; c += 3) {
        const kx = Math.round(P[i + c] * 16), ky = Math.round(P[i + c + 1] * 16), kz = Math.round(P[i + c + 2] * 16);
        let h = (Math.imul(kx, 73856093) ^ Math.imul(ky, 19349663) ^ Math.imul(kz, 83492791)) & (size - 1);
        let j = slots[h] - 1;
        while (j >= 0 && (keys[j * 3] !== kx || keys[j * 3 + 1] !== ky || keys[j * 3 + 2] !== kz)) { h = (h + 1) & (size - 1); j = slots[h] - 1; }
        if (j < 0) {
          j = count++;
          slots[h] = count;
          keys[j * 3] = kx; keys[j * 3 + 1] = ky; keys[j * 3 + 2] = kz;
          at[j * 3] = P[i + c]; at[j * 3 + 1] = P[i + c + 1]; at[j * 3 + 2] = P[i + c + 2];
        }
        nrm[j * 3] += nx; nrm[j * 3 + 1] += ny; nrm[j * 3 + 2] += nz;
        id[(i + c) / 3] = j;
      }
      if (i % (9 * BAKE_SLICE.faces * 4) === 0 && i) yield;
    }
    yield;
    const open = new Float32Array(count), lit = new Float32Array(count);
    const s1 = norm(cross(sun, [0, 0, 1])), s2 = cross(sun, s1);
    const rays: V3[] = [sun, norm([sun[0] + s1[0] * 0.09, sun[1] + s1[1] * 0.09, sun[2] + s1[2] * 0.09]), norm([sun[0] + s2[0] * 0.09, sun[1] + s2[1] * 0.09, sun[2] + s2[2] * 0.09])];
    for (let j = 0; j < count; j++) {
      let nx = nrm[j * 3], ny = nrm[j * 3 + 1], nz = nrm[j * 3 + 2];
      const l = Math.hypot(nx, ny, nz);
      if (l < 0.2) { nx = 0; ny = 1; nz = 0; } else { nx /= l; ny /= l; nz /= l; }
      const qx = at[j * 3] + nx * cell * 1.8, qy = at[j * 3 + 1] + ny * cell * 1.8, qz = at[j * 3 + 2] + nz * cell * 1.8;
      // Two directions square to the normal.
      const t = Math.abs(ny) < 0.9 ? norm(cross([0, 1, 0], [nx, ny, nz])) : norm(cross([1, 0, 0], [nx, ny, nz]));
      const b = cross([nx, ny, nz], t);
      let closed = 0;
      for (const d of AO_DIRS) {
        const dx = (t[0] * d[0] + nx * d[1] + b[0] * d[2]) * cell, dy = (t[1] * d[0] + ny * d[1] + b[1] * d[2]) * cell, dz = (t[2] * d[0] + nz * d[1] + b[2] * d[2]) * cell;
        const s = solid.march(qx, qy, qz, dx, dy, dz, reach);
        if (s) closed += 1 - (s - 1) / reach;
      }
      open[j] = 1 - closed / AO_DIRS.length;
      let blocked = 0;
      if (nx * sun[0] + ny * sun[1] + nz * sun[2] > -0.35) {
        for (const r of rays) if (solid.march(qx, qy, qz, r[0] * cell, r[1] * cell, r[2] * cell, cast)) blocked++;
      }
      lit[j] = 1 - blocked / rays.length;
      if (j % BAKE_SLICE.corners === BAKE_SLICE.corners - 1) yield;
    }
    yield;
    for (let i = 0; i < P.length; i += 9) {
      const ux = P[i + 3] - P[i], uy = P[i + 4] - P[i + 1], uz = P[i + 5] - P[i + 2];
      const vx = P[i + 6] - P[i], vy = P[i + 7] - P[i + 1], vz = P[i + 8] - P[i + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const facing = (nx * sun[0] + ny * sun[1] + nz * sun[2]) / (Math.hypot(nx, ny, nz) || 1);
      const g = o.fade ? Math.max(0, Math.min(1, facing / o.fade)) : facing > 0.05 ? 1 : 0, sunlit = g * g * (3 - 2 * g);
      for (let c = 0; c < 9; c += 3) {
        const j = id[(i + c) / 3];
        let light = 1 - occlusion * (1 - open[j]);
        light *= 1 - shadow * sunlit * (1 - lit[j]);
        const dark = 1 - light;
        // Shade leans blue: red goes first, blue last.
        this.col[i + c] *= 1 - dark; this.col[i + c + 1] *= 1 - dark * 0.9; this.col[i + c + 2] *= 1 - dark * 0.7;
      }
    }
  }

  /**
   * The shadow the model throws on the level ground at `y`: its outline seen from the sun, as a
   * soft-edged picture `texel` units to the dot.
   */
  castMap(o: { sun?: V3; y?: number; texel?: number; blur?: number } = {}): CastMap {
    const slices = this.castMapSlices(o);
    for (;;) {
      const step = slices.next();
      if (step.done) return step.value;
    }
  }

  /** `castMap` as work that can be left off and taken up again; the picture is what it returns at its end. */
  *castMapSlices(o: { sun?: V3; y?: number; texel?: number; blur?: number } = {}): Generator<void, CastMap, void> {
    const sun = norm(o.sun ?? SUN), y = o.y ?? 0, texel = o.texel ?? 1, blur = o.blur ?? 2;
    const P = this.pos;
    const n = P.length / 3;
    const q = new Float32Array(n * 2);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const h = Math.max(0, P[i * 3 + 1] - y) / sun[1];
      const x = P[i * 3] - sun[0] * h, z = P[i * 3 + 2] - sun[2] * h;
      q[i * 2] = x; q[i * 2 + 1] = z;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const pad = blur * 2 + 2;
    x0 -= pad * texel; z0 -= pad * texel;
    const w = Math.max(1, Math.min(2048, Math.ceil((x1 - x0) / texel) + pad)), h = Math.max(1, Math.min(2048, Math.ceil((z1 - z0) / texel) + pad));
    let a = new Float32Array(w * h);
    yield;
    // Dots looked at since the work was last left off: a face may cover a few of them or many thousands.
    let dots = 0;
    for (let i = 0; i < n; i += 3) {
      const ax = (q[i * 2] - x0) / texel, az = (q[i * 2 + 1] - z0) / texel;
      const bx = (q[i * 2 + 2] - x0) / texel, bz = (q[i * 2 + 3] - z0) / texel;
      const cx = (q[i * 2 + 4] - x0) / texel, cz = (q[i * 2 + 5] - z0) / texel;
      const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (Math.abs(area) < 1e-9) continue;
      const u0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), u1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
      const v0 = Math.max(0, Math.floor(Math.min(az, bz, cz))), v1 = Math.min(h - 1, Math.ceil(Math.max(az, bz, cz)));
      dots += (u1 - u0 + 1) * (v1 - v0 + 1) + 8;
      if (dots > CAST_SLICE) { dots = 0; yield; }
      for (let v = v0; v <= v1; v++) {
        for (let u = u0; u <= u1; u++) {
          const px = u + 0.5, pz = v + 0.5;
          const e0 = ((bx - ax) * (pz - az) - (bz - az) * (px - ax)) / area;
          const e1 = ((cx - bx) * (pz - bz) - (cz - bz) * (px - bx)) / area;
          const e2 = ((ax - cx) * (pz - cz) - (az - cz) * (px - cx)) / area;
          if (e0 >= 0 && e1 >= 0 && e2 >= 0) a[v * w + u] = 1;
        }
      }
    }
    // Two passes of a box blur each way: a soft edge.
    for (let pass = 0; pass < 2 && blur > 0; pass++) {
      yield;
      const t = new Float32Array(w * h);
      for (let v = 0; v < h; v++) {
        if (v % CAST_ROWS === CAST_ROWS - 1) yield;
        let sum = 0;
        for (let u = -blur; u <= blur; u++) sum += a[v * w + Math.max(0, Math.min(w - 1, u))];
        for (let u = 0; u < w; u++) {
          t[v * w + u] = sum / (blur * 2 + 1);
          sum += a[v * w + Math.min(w - 1, u + blur + 1)] - a[v * w + Math.max(0, u - blur)];
        }
      }
      const r = new Float32Array(w * h);
      for (let u = 0; u < w; u++) {
        if (u % CAST_ROWS === CAST_ROWS - 1) yield;
        let sum = 0;
        for (let v = -blur; v <= blur; v++) sum += t[Math.max(0, Math.min(h - 1, v)) * w + u];
        for (let v = 0; v < h; v++) {
          r[v * w + u] = sum / (blur * 2 + 1);
          sum += t[Math.min(h - 1, v + blur + 1) * w + u] - t[Math.max(0, v - blur) * w + u];
        }
      }
      a = r;
    }
    yield;
    const data = new Uint8Array(w * h);
    for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.max(0, Math.min(1, a[i])) * 255);
    return { data, w, h, x0, z0, texel, y };
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    // Every face is flat, so the renderer works the normals out itself: none are stored.
    const n = this.pos.length / 3;
    const col = new Uint16Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        col[i * 4 + k] = Math.round(Math.max(0, Math.min(1, this.col[i * 3 + k])) * 65535);
      }
      col[i * 4 + 3] = 65535;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    g.computeBoundingSphere();
    return g;
  }
}

const IDENTITY = new THREE.Matrix4();
const NORMAL = new THREE.Matrix3();
const scratch = new THREE.Object3D();

/** A placement: where, turned how far about the vertical, and how big. */
export function place(x: number, y: number, z: number, yaw = 0, sx = 1, sy = sx, sz = sx, tilt = 0, roll = 0): THREE.Matrix4 {
  scratch.position.set(x, y, z);
  scratch.rotation.set(tilt, yaw, roll, 'YXZ');
  scratch.scale.set(sx, sy, sz);
  scratch.updateMatrix();
  return scratch.matrix.clone();
}

/** A point of a lathe's outline: how far from the axis, how high, and its colour. */
export interface Turn {
  r: number;
  y: number;
  c: RGB;
  /** The outline has a corner here: the shading breaks instead of rounding it. */
  hard?: boolean;
  /** Colour of what comes after this point, when it differs from what came before. */
  c2?: RGB;
}

export interface LatheOpts {
  /** Where the axis stands. */
  o?: V3;
  /** Multiplies the radius at an angle and height (`i` is the point's place in the outline): an outline that is not a circle. */
  shape?: (a: number, y: number, i: number) => number;
  /** Recolours a whole side by its number, so a stripe keeps to its faces. */
  stripe?: (c: RGB, side: number, y: number) => RGB;
  /** Recolours one triangle: its side, its row up the outline, and which half of the four-sided face it is. Patterns cut along the faces. */
  face?: (c: RGB, side: number, row: number, half: number) => RGB;
  /** Recolours a point by its angle: a highlight down one side, a stripe, a patch. */
  tint?: (c: RGB, a: number, y: number) => RGB;
  /** Faces keep their own normal: cut stone instead of turned wood. */
  faceted?: boolean;
  /** Stretch along Z, for shapes that are not round in plan. */
  sz?: number;
  /** Angle the first side starts at. */
  turn?: number;
  /** Lifts a point of the outline by its angle: `i` is the point's place in the outline. A scalloped hem, a wavy rim. */
  rise?: (a: number, i: number) => number;
}

/**
 * A shape turned on a lathe: `outline` runs up the outside (and, for a hollow thing, back down the
 * inside), and is swept round the vertical axis in `sides` steps.
 */
export function lathe(f: Form, outline: readonly Turn[], sides: number, o: LatheOpts = {}): void {
  const org = o.o ?? [0, 0, 0];
  const sz = o.sz ?? 1;
  const m = outline.length;
  // The outward direction of each stretch of the outline, in the (r, y) plane.
  const seg: [number, number][] = [];
  for (let i = 0; i + 1 < m; i++) {
    const dr = outline[i + 1].r - outline[i].r, dy = outline[i + 1].y - outline[i].y;
    const l = Math.hypot(dr, dy) || 1;
    seg.push([dy / l, -dr / l]);
  }
  const normalAt = (i: number, above: boolean): [number, number] => {
    const lo = i > 0 ? seg[i - 1] : null, hi = i < m - 1 ? seg[i] : null;
    if (!lo) return hi!;
    if (!hi) return lo;
    if (outline[i].hard) return above ? hi : lo;
    const x = lo[0] + hi[0], y = lo[1] + hi[1];
    const l = Math.hypot(x, y);
    return l < 1e-6 ? hi : [x / l, y / l];
  };
  const point = (i: number, k: number, above: boolean, side: number): { p: V3; n: V3; c: RGB } => {
    const t = outline[i];
    const a = ((k % sides) / sides) * Math.PI * 2 + (o.turn ?? 0);
    const cs = Math.cos(a), sn = Math.sin(a);
    const r = t.r * (o.shape ? o.shape(a, t.y, i) : 1);
    const [nr, ny] = normalAt(i, above);
    let nx = nr * cs, nz = (nr * sn) / sz;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; nz /= l;
    const own = above ? t.c2 ?? t.c : t.c;
    const base = o.stripe ? o.stripe(own, side, t.y) : own;
    return { p: [org[0] + cs * r, org[1] + t.y + (o.rise ? o.rise(a, i) : 0), org[2] + sn * r * sz], n: [nx, ny / l, nz], c: o.tint ? o.tint(base, a, t.y) : base };
  };
  for (let i = 0; i + 1 < m; i++) {
    const r0 = outline[i].r, r1 = outline[i + 1].r;
    if (r0 < 1e-6 && r1 < 1e-6) continue;
    for (let k = 0; k < sides; k++) {
      const A = point(i, k, true, k), B = point(i, k + 1, true, k), C = point(i + 1, k + 1, false, k), D = point(i + 1, k, false, k);
      if (o.face) {
        const p = o.face;
        if (r1 > 1e-6) f.flat(A.p, D.p, C.p, p(A.c, k, i, 0), p(D.c, k, i, 0), p(C.c, k, i, 0));
        if (r0 > 1e-6) f.flat(A.p, C.p, B.p, p(A.c, k, i, 1), p(C.c, k, i, 1), p(B.c, k, i, 1));
        continue;
      }
      if (o.faceted) {
        if (r1 > 1e-6) f.flat(A.p, D.p, C.p, A.c, D.c, C.c);
        if (r0 > 1e-6) f.flat(A.p, C.p, B.p, A.c, C.c, B.c);
        continue;
      }
      if (r1 > 1e-6) f.tri(A.p, D.p, C.p, A.n, D.n, C.n, A.c, D.c, C.c);
      if (r0 > 1e-6) f.tri(A.p, C.p, B.p, A.n, C.n, B.n, A.c, C.c, B.c);
    }
  }
}

export interface BallOpts extends LatheOpts {
  /** Cut the ball off below this height, as a share of its radius (-1 whole, 0 a dome). */
  from?: number;
  /** And above this one. */
  to?: number;
}

/** A ball or a part of one, `rx` wide and `ry` high. `color` is given the height in the ball, -1 at its foot to 1 at its top. */
export function ball(f: Form, c: V3, rx: number, ry: number, sides: number, stacks: number, color: (h: number) => RGB, o: BallOpts = {}): void {
  const a0 = Math.asin(Math.max(-1, Math.min(1, o.from ?? -1))), a1 = Math.asin(Math.max(-1, Math.min(1, o.to ?? 1)));
  const outline: Turn[] = [];
  for (let j = 0; j <= stacks; j++) {
    const a = a0 + ((a1 - a0) * j) / stacks;
    outline.push({ r: Math.max(0, Math.cos(a)) * rx, y: Math.sin(a) * ry, c: color(Math.sin(a)) });
  }
  lathe(f, outline, sides, { ...o, o: c });
}

export interface TubeOpts {
  /** Close the two ends with a flat face of this colour. */
  caps?: RGB;
  /** Faces keep their own normal. */
  faceted?: boolean;
}

/** A round tube through `pts`. `radius` and `color` are given the way along it, 0 to 1; `color` also the side. */
export function tube(f: Form, pts: readonly V3[], radius: number | ((t: number) => number), sides: number, color: RGB | ((t: number, n: V3) => RGB), o: TubeOpts = {}): void {
  const n = pts.length;
  if (n < 2) return;
  const rAt = (t: number) => (typeof radius === 'number' ? radius : radius(t));
  const cAt = (t: number, n: V3) => (typeof color === 'function' ? color(t, n) : color);
  // A frame carried along the path without twisting.
  const tangent = (i: number): V3 => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  let t0 = tangent(0);
  const seed: V3 = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u = cross(seed, t0);
  u = norm(u);
  const rings: { p: V3[]; nrm: V3[] }[] = [];
  for (let i = 0; i < n; i++) {
    const t = tangent(i);
    // Keep `u` square to the new direction.
    const d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2];
    u = norm([u[0] - t[0] * d, u[1] - t[1] * d, u[2] - t[2] * d]);
    const v = cross(t, u);
    const r = rAt(i / (n - 1));
    const p: V3[] = [], nrm: V3[] = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      const d3: V3 = [u[0] * cs + v[0] * sn, u[1] * cs + v[1] * sn, u[2] * cs + v[2] * sn];
      nrm.push(d3);
      p.push([pts[i][0] + d3[0] * r, pts[i][1] + d3[1] * r, pts[i][2] + d3[2] * r]);
    }
    rings.push({ p, nrm });
    t0 = t;
  }
  for (let i = 0; i + 1 < n; i++) {
    const a = rings[i], b = rings[i + 1];
    const ta = i / (n - 1), tb = (i + 1) / (n - 1);
    for (let k = 0; k < sides; k++) {
      const ca = cAt(ta, a.nrm[k]), ca1 = cAt(ta, a.nrm[k + 1]), cb = cAt(tb, b.nrm[k]), cb1 = cAt(tb, b.nrm[k + 1]);
      if (o.faceted) {
        f.flat(a.p[k], a.p[k + 1], b.p[k + 1], ca, ca1, cb1);
        f.flat(a.p[k], b.p[k + 1], b.p[k], ca, cb1, cb);
      } else {
        f.tri(a.p[k], a.p[k + 1], b.p[k + 1], a.nrm[k], a.nrm[k + 1], b.nrm[k + 1], ca, ca1, cb1);
        f.tri(a.p[k], b.p[k + 1], b.p[k], a.nrm[k], b.nrm[k + 1], b.nrm[k], ca, cb1, cb);
      }
    }
  }
  if (o.caps) {
    for (const [ring, c, flip] of [[rings[0], pts[0], true], [rings[n - 1], pts[n - 1], false]] as const) {
      for (let k = 0; k < sides; k++) {
        if (flip) f.flat(c, ring.p[k], ring.p[k + 1], o.caps);
        else f.flat(c, ring.p[k + 1], ring.p[k], o.caps);
      }
    }
  }
}

function cross(a: V3, b: V3): V3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(a: V3): V3 { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

export interface SlabOpts {
  /** Width of the cut along the top edges. */
  bevel?: number;
  /** Turn about the vertical. */
  yaw?: number;
  /** How much darker the foot of the sides is than their top (0 none). */
  shade?: number;
  /** Colour of the cut edge; the top's colour, lightened, when left out. */
  edge?: RGB;
}

/** A block with its top edges cut: `c` is the middle of its foot, `h` its height. */
export function slab(f: Form, c: V3, hx: number, h: number, hz: number, top: RGB, side: RGB, o: SlabOpts = {}): void {
  const b = Math.min(o.bevel ?? Math.min(hx, hz, h) * 0.18, hx * 0.9, hz * 0.9, h * 0.9);
  const cs = Math.cos(o.yaw ?? 0), sn = Math.sin(o.yaw ?? 0);
  const P = (x: number, y: number, z: number): V3 => [c[0] + x * cs + z * sn, c[1] + y, c[2] - x * sn + z * cs];
  const foot = darken(side, o.shade ?? 0.22);
  const edge = o.edge ?? lighten(top, 0.25);
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = corners[i], [x1, z1] = corners[(i + 1) % 4];
    // Looking down, corners run clockwise in (x, z), which is anticlockwise seen from outside.
    const a = P(x0 * hx, 0, z0 * hz), d = P(x1 * hx, 0, z1 * hz);
    const a1 = P(x0 * hx, h - b, z0 * hz), d1 = P(x1 * hx, h - b, z1 * hz);
    const a2 = P(x0 * (hx - b), h, z0 * (hz - b)), d2 = P(x1 * (hx - b), h, z1 * (hz - b));
    f.quad(a, a1, d1, d, foot, side, side, foot);
    f.quad(a1, a2, d2, d1, edge);
  }
  f.quad(P(-(hx - b), h, -(hz - b)), P(-(hx - b), h, hz - b), P(hx - b, h, hz - b), P(hx - b, h, -(hz - b)), top);
  f.quad(P(-hx, 0, -hz), P(hx, 0, -hz), P(hx, 0, hz), P(-hx, 0, hz), darken(foot, 0.3));
}


// The twelve corners and twenty faces of an icosahedron, and finer balls cut from it.
const ICO: { v: V3[]; f: [number, number, number][] }[] = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const unit = (p: V3): V3 => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; };
  let v: V3[] = ([[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]] as V3[]).map(unit);
  let faces: [number, number, number][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const levels = [{ v, f: faces }];
  for (let level = 0; level < 2; level++) {
    const nv = v.slice();
    const mid = new Map<string, number>();
    const half = (a: number, b: number): number => {
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      let i = mid.get(key);
      if (i === undefined) { i = nv.length; nv.push(unit([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2])); mid.set(key, i); }
      return i;
    };
    const nf: [number, number, number][] = [];
    for (const [a, b, c] of faces) {
      const ab = half(a, b), bc = half(b, c), ca = half(c, a);
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    v = nv; faces = nf;
    levels.push({ v, f: faces });
  }
  return levels;
})();

export interface GeoOpts {
  /** Leave out the faces below this height in the ball, -1 at its foot to 1 at its top. */
  from?: number;
  /** Turn about the vertical, so two balls side by side are not cut alike. */
  yaw?: number;
  /** Pushes each corner in or out by up to this share of the radius: a stone instead of a ball. */
  rough?: number;
}

/**
 * A ball cut in triangles, all of a size: 20 faces at `detail` 0, 80 at 1, 320 at 2. `color` is
 * given the height in the ball, -1 at its foot to 1 at its top.
 */
export function geo(f: Form, c: V3, rx: number, ry: number, rz: number, detail: number, color: (h: number) => RGB, o: GeoOpts = {}): void {
  const { v, f: faces } = ICO[Math.max(0, Math.min(2, detail))];
  const cs = Math.cos(o.yaw ?? 0), sn = Math.sin(o.yaw ?? 0);
  const at = (i: number): V3 => {
    const p = v[i];
    let k = 1;
    if (o.rough) { const n = Math.sin(i * 12.9898 + (o.yaw ?? 0) * 78.233) * 43758.5453; k = 1 + o.rough * ((n - Math.floor(n)) * 2 - 1); }
    return [c[0] + (p[0] * cs + p[2] * sn) * rx * k, c[1] + p[1] * ry * k, c[2] + (-p[0] * sn + p[2] * cs) * rz * k];
  };
  for (const [a, b, d] of faces) {
    if (o.from !== undefined && (v[a][1] + v[b][1] + v[d][1]) / 3 < o.from) continue;
    f.flat(at(a), at(b), at(d), color(v[a][1]), color(v[b][1]), color(v[d][1]));
  }
}

/** A cluster of balls run together: a cloud, a treetop, a bush. `color` is given the height in the whole cluster, 0 to 1. */
export function puffs(f: Form, c: V3, parts: readonly { x: number; y: number; z: number; r: number; ry?: number }[], detail: number, color: (h: number) => RGB, from = -1): void {
  let lo = Infinity, hi = -Infinity;
  for (const p of parts) { lo = Math.min(lo, p.y - (p.ry ?? p.r) * Math.max(-1, -from) ); hi = Math.max(hi, p.y + (p.ry ?? p.r)); }
  for (const p of parts) {
    const ry = p.ry ?? p.r;
    geo(f, [c[0] + p.x, c[1] + p.y, c[2] + p.z], p.r, ry, p.r, detail, (h) => color((p.y + h * ry - lo) / (hi - lo || 1)), { from: from > -1 ? from : undefined, yaw: p.x * 3.1 + p.z * 1.7 });
  }
}

/**
 * A long leaf: a strip folded along its middle that leaves `base` along `dir`, rises `lift` and then
 * hangs `droop`, narrowing to a point. Seen from both sides.
 */
export function frond(f: Form, base: V3, yaw: number, len: number, width: number, lift: number, droop: number, hi: RGB, lo: RGB, steps = 5): void {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const px = dz, pz = -dx;
  const spine: V3[] = [], half: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    spine.push([base[0] + dx * len * t, base[1] + lift * Math.sin(t * Math.PI * 0.6) * 1.2 - droop * t * t, base[2] + dz * len * t]);
    half.push(width * Math.sin(Math.min(1, t * 1.15 + 0.12) * Math.PI) * 0.5 + (i === steps ? 0 : width * 0.04));
  }
  for (let i = 0; i < steps; i++) {
    const a = spine[i], b = spine[i + 1];
    const fold = width * 0.16;
    const al: V3 = [a[0] - px * half[i], a[1] - fold, a[2] - pz * half[i]], ar: V3 = [a[0] + px * half[i], a[1] - fold, a[2] + pz * half[i]];
    const bl: V3 = [b[0] - px * half[i + 1], b[1] - fold, b[2] - pz * half[i + 1]], br: V3 = [b[0] + px * half[i + 1], b[1] - fold, b[2] + pz * half[i + 1]];
    const ca = mix(lo, hi, 1 - i / steps), cb = mix(lo, hi, 1 - (i + 1) / steps);
    f.sheet(a, al, bl, b, ca, darken(ca, 0.12), darken(cb, 0.12), cb);
    f.sheet(a, b, br, ar, ca, cb, darken(cb, 0.22), darken(ca, 0.22));
  }
}

let shared: THREE.MeshLambertMaterial | null = null;
/** The one material every Gauntlet model is drawn with. */
export function formMaterial(): THREE.MeshLambertMaterial {
  if (shared) return shared;
  shared = gradedByMap(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  // A share of every colour shows whatever the light: the side in shade stays a colour instead of going grey.
  shared.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * 0.2;');
  };
  return shared;
}
