import * as THREE from 'three';
import type { RingsMapId } from '../../core/rings/index.ts';
import { gradedByMap } from '../grade.ts';
import type { Isles } from './rings-isles.ts';

/**
 * Procedural low-poly scenery for the Rings worlds.
 *
 * Every model is original and built in code as a flat-shaded triangle soup whose detail
 * (snow caps, lava veins, strata, foliage tones) lives in vertex colours. That keeps each
 * model on a single shared material, so a whole world still renders in a handful of
 * instanced draw calls. Models are built once per session and cached: level loads only
 * write instance matrices.
 *
 * Unit space: X/Z inside radius 1, Y from 0 up (about 1). Instances scale X/Z by the prop's
 * radius and Y by its height, so nothing may reach past radius 1.
 */

export type V3 = [number, number, number];
export type RGB = [number, number, number];

const scratchColor = new THREE.Color();
/** Hex colour to linear RGB (vertex colours are read as linear). */
export function rgb(hex: number): RGB {
  scratchColor.setHex(hex);
  return [scratchColor.r, scratchColor.g, scratchColor.b];
}
export function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Deterministic generator (mulberry32): the same seed always builds the same model. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash of a position, so vertices shared by several faces always move together (no cracks). */
function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(Math.round(x * 997) * 12.9898 + Math.round(y * 997) * 78.233 + Math.round(z * 997) * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

/** Flat-shaded triangle list with one colour per face. */
export class Soup {
  private pos: number[] = [];
  private col: number[] = [];
  /** Brightness spread between neighbouring faces: gives the hand-cut facet look. */
  vary = 0.07;

  /** Adds a face. With `ref` (a point inside the shape) the face is wound to look away from it. */
  tri(a: V3, b: V3, c: V3, color: RGB, ref: V3 | null): void {
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
    let p1 = b, p2 = c;
    if (ref) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * (cx - ref[0]) + ny * (cy - ref[1]) + nz * (cz - ref[2]) < 0) { p1 = c; p2 = b; }
    }
    const k = 1 + (hash3(cx, cy, cz) - 0.5) * 2 * this.vary;
    this.pos.push(a[0], a[1], a[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    for (let i = 0; i < 3; i++) this.col.push(color[0] * k, color[1] * k, color[2] * k);
  }

  /** A thin sheet seen from both sides (leaves). */
  sheet(a: V3, b: V3, c: V3, color: RGB): void {
    this.tri(a, b, c, color, null);
    this.tri(a, c, b, color, null);
  }

  /**
   * Ambient occlusion, worked out once per model: faces darken toward the ground (or the ceiling, for
   * hanging models) they stand on, and on their undersides. Saturated colours are left alone: lava
   * and crystals glow by their colour (see sceneryMaterial).
   */
  private occlude(normal: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): void {
    const { pos, col } = this;
    for (let i = 0; i < pos.length; i += 3) {
      if (Math.max(col[i], col[i + 1], col[i + 2]) - Math.min(col[i], col[i + 1], col[i + 2]) > 0.28) continue;
      const t = Math.min(1, Math.abs(pos[i + 1]) / 0.28);
      const k = (0.58 + 0.42 * t * (2 - t)) * (0.88 + 0.12 * Math.min(1, normal.getY(i / 3) + 1));
      col[i] *= k; col[i + 1] *= k; col[i + 2] *= k;
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.computeVertexNormals();
    this.occlude(g.getAttribute('normal'));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.computeBoundingSphere();
    g.userData.shared = true; // cached for the session: RingsWorld.clearLevel must not dispose it
    return g;
  }
}

export interface FrustumOpts {
  /** Colour of the flat end at p1, or omit to leave it open. */
  capTop?: RGB;
  /** A pointed end past p1: how far it reaches and its colour. */
  tip?: { h: number; color: RGB };
  /** Per-corner radius multipliers, for irregular outlines. */
  radii?: number[];
  /** Turn of the far end against the near end, in radians. */
  twist?: number;
}

/** A tapered n-sided prism from p0 to p1: trunks, branches, crystals, basalt columns, slabs. */
export function frustum(s: Soup, p0: V3, p1: V3, r0: number, r1: number, n: number, color: RGB | ((k: number) => RGB), o: FrustumOpts = {}): void {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const len = Math.hypot(ax, ay, az) || 1;
  const a: V3 = [ax / len, ay / len, az / len];
  const up: V3 = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u: V3 = [a[1] * up[2] - a[2] * up[1], a[2] * up[0] - a[0] * up[2], a[0] * up[1] - a[1] * up[0]];
  const ul = Math.hypot(u[0], u[1], u[2]) || 1;
  u = [u[0] / ul, u[1] / ul, u[2] / ul];
  const v: V3 = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]];
  const mid: V3 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
  const ring = (c: V3, r: number, turn: number): V3[] => {
    const out: V3[] = [];
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * Math.PI * 2 + turn;
      const rr = r * (o.radii ? o.radii[k % o.radii.length] : 1);
      const cs = Math.cos(ang) * rr, sn = Math.sin(ang) * rr;
      out.push([c[0] + u[0] * cs + v[0] * sn, c[1] + u[1] * cs + v[1] * sn, c[2] + u[2] * cs + v[2] * sn]);
    }
    return out;
  };
  const lo = ring(p0, r0, 0);
  const colorAt = (k: number): RGB => (typeof color === 'function' ? color(k) : color);
  if (r1 < 1e-5) {
    for (let k = 0; k < n; k++) s.tri(lo[k], lo[(k + 1) % n], p1, colorAt(k), mid);
    return;
  }
  const hi = ring(p1, r1, o.twist ?? 0);
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    s.tri(lo[k], lo[k1], hi[k1], colorAt(k), mid);
    s.tri(lo[k], hi[k1], hi[k], colorAt(k), mid);
  }
  if (o.tip) {
    const apex: V3 = [p1[0] + a[0] * o.tip.h, p1[1] + a[1] * o.tip.h, p1[2] + a[2] * o.tip.h];
    for (let k = 0; k < n; k++) s.tri(hi[k], hi[(k + 1) % n], apex, o.tip.color, mid);
  } else if (o.capTop) {
    for (let k = 0; k < n; k++) s.tri(hi[k], hi[(k + 1) % n], p1, o.capTop, mid);
  }
}

/** Corner multipliers for an irregular outline. */
export function outline(r: () => number, n: number, amount: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < n; k++) out.push(1 - amount + r() * amount * 2);
  return out;
}

const ICO = [0, 1].map((d) => Array.from(new THREE.IcosahedronGeometry(1, d).getAttribute('position').array as Float32Array));

/** A faceted lump: boulders, bushes, tree crowns, snow mounds. `floor` clips its underside flat. */
export function blob(s: Soup, c: V3, rad: V3, detail: 0 | 1, seed: number, jitter: number, color: (ny: number) => RGB, floor = -Infinity): void {
  const src = ICO[detail];
  const pt = (i: number): V3 => {
    const x = src[i], y = src[i + 1], z = src[i + 2];
    const d = 1 + (hash3(x + seed * 0.37, y - seed * 0.11, z + seed * 0.53) - 0.5) * 2 * jitter;
    return [c[0] + x * d * rad[0], Math.max(floor, c[1] + y * d * rad[1]), c[2] + z * d * rad[2]];
  };
  for (let i = 0; i < src.length; i += 9) {
    const ny = (src[i + 1] + src[i + 4] + src[i + 7]) / 3;
    s.tri(pt(i), pt(i + 3), pt(i + 6), color(ny), c);
  }
}

interface Peak { x: number; z: number; h: number; w: number; p: number }
interface MassifSpec {
  seed: number;
  /** Ring radii from the centre outwards, each in (0, 1]; the last one is the shoreline. */
  radii: number[];
  segs: number;
  peaks: Peak[];
  /** How far the shoreline is pulled in between lobes (0 = round). */
  lobe?: number;
  /** Height noise, as a share of the local height. */
  rough?: number;
  crater?: { r: number; depth: number };
  ox?: number; oz?: number; scale?: number; yScale?: number; y0?: number;
  color: (y: number, ny: number, r: number, ang: number, rnd: number) => RGB;
}

/**
 * A faceted landform (mountain, volcano, islet, outcrop) as a radial height field.
 * Returns a sampler for its surface height, used to stand trees and rocks on it.
 */
function massif(s: Soup, m: MassifSpec): (x: number, z: number) => number {
  const r = rng(m.seed);
  const ox = m.ox ?? 0, oz = m.oz ?? 0, sc = m.scale ?? 1, ys = m.yScale ?? 1, y0 = m.y0 ?? 0;
  const lobe = m.lobe ?? 0, rough = m.rough ?? 0;
  const k1 = 2 + Math.floor(r() * 2), k2 = 4 + Math.floor(r() * 3), f1 = r() * 6.28, f2 = r() * 6.28;
  const shore = (ang: number) => 1 - lobe * (0.5 + 0.3 * Math.sin(ang * k1 + f1) + 0.2 * Math.sin(ang * k2 + f2));
  const main = m.peaks[0];
  const rimH = m.crater ? main.h * Math.pow(Math.max(0, 1 - m.crater.r / main.w), main.p) : 0;
  const height = (x: number, z: number): number => {
    let h = 0;
    for (const pk of m.peaks) {
      const d = Math.hypot(x - pk.x, z - pk.z);
      h = Math.max(h, pk.h * Math.pow(Math.max(0, 1 - d / pk.w), pk.p));
    }
    if (m.crater) {
      const d = Math.hypot(x - main.x, z - main.z) / m.crater.r;
      if (d < 1) h = Math.min(h, rimH - m.crater.depth * (1 - d * d));
    }
    return h;
  };
  const R = m.radii.length, S = m.segs;
  const top: V3 = [ox + main.x * sc * (m.crater ? 1 : 0), y0 + height(m.crater ? main.x : 0, m.crater ? main.z : 0) * ys, oz + main.z * sc * (m.crater ? 1 : 0)];
  const rows: V3[][] = [];
  for (let i = 0; i < R; i++) {
    const row: V3[] = [];
    const last = i === R - 1;
    const fade = Math.min(1, (1 - m.radii[i]) * 5);
    for (let j = 0; j < S; j++) {
      const ang = ((j + (i % 2 ? 0.5 : 0) + (r() - 0.5) * 0.3) / S) * Math.PI * 2;
      const rad = m.radii[i] * shore(ang) * (last ? 1 : 1 + (r() - 0.5) * 0.08);
      const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
      const h = last ? 0 : height(x, z) * fade * (1 + (r() - 0.5) * 2 * rough);
      row.push([ox + x * sc, y0 + h * ys, oz + z * sc]);
    }
    rows.push(row);
  }
  const ref: V3 = [ox, y0 - 4 * ys, oz];
  const face = (a: V3, b: V3, c: V3) => {
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
    const ux = (b[0] - a[0]) / sc, uy = (b[1] - a[1]) / ys, uz = (b[2] - a[2]) / sc;
    const vx = (c[0] - a[0]) / sc, vy = (c[1] - a[1]) / ys, vz = (c[2] - a[2]) / sc;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const lx = (cx - ox) / sc, lz = (cz - oz) / sc;
    s.tri(a, b, c, m.color((cy - y0) / ys, Math.abs(ny) / nl, Math.hypot(lx, lz), Math.atan2(lz, lx), hash3(cx, cy, cz)), ref);
  };
  for (let j = 0; j < S; j++) face(top, rows[0][j], rows[0][(j + 1) % S]);
  for (let i = 0; i < R - 1; i++) {
    const a = rows[i], b = rows[i + 1];
    for (let j = 0; j < S; j++) {
      const j1 = (j + 1) % S;
      if (i % 2 === 0) { face(a[j], a[j1], b[j]); face(a[j1], b[j1], b[j]); }
      else { face(b[j], b[j1], a[j]); face(a[j], b[j1], a[j1]); }
    }
  }
  return (x: number, z: number) => y0 + height((x - ox) / sc, (z - oz) / sc) * ys;
}

/** Evenly spread ring radii with a bias: pow < 1 packs detail near the shoreline. */
function ringRadii(count: number, pow = 1): number[] {
  const out: number[] = [];
  for (let i = 1; i <= count; i++) out.push(Math.pow(i / count, pow));
  return out;
}

/** One jagged tier of a conifer: a cone whose hem dips in and out. */
function skirt(s: Soup, c: V3, r: number, h: number, n: number, top: RGB, hem: RGB, under: RGB | null, turn: number): void {
  const apex: V3 = [c[0], c[1] + h, c[2]];
  const pts: V3[] = [];
  for (let k = 0; k < n * 2; k++) {
    const ang = (k / (n * 2)) * Math.PI * 2 + turn;
    const rr = k % 2 ? r * 0.7 : r;
    pts.push([c[0] + Math.cos(ang) * rr, c[1] + (k % 2 ? h * 0.13 : 0), c[2] + Math.sin(ang) * rr]);
  }
  const inner: V3 = [c[0], c[1] + h * 0.35, c[2]];
  const under0: V3 = [c[0], c[1] + h * 0.16, c[2]];
  for (let k = 0; k < n * 2; k++) {
    const k1 = (k + 1) % (n * 2);
    s.tri(pts[k], pts[k1], apex, k % 2 ? hem : top, inner);
    if (under) s.tri(pts[k], pts[k1], under0, under, apex);
  }
}

export function pine(s: Soup, r: () => number, x: number, y: number, z: number, h: number, rad: number, pal: { trunk: RGB; lo: RGB; hi: RGB }): void {
  frustum(s, [x, y - 0.02, z], [x, y + h * 0.32, z], rad * 0.2, rad * 0.11, 5, pal.trunk);
  const tiers = h > 0.62 ? 4 : 3;
  const turn = r() * 6.28;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const base = y + h * (0.16 + 0.6 * f);
    const tierH = h * (0.34 - 0.1 * f);
    const col = mix(pal.lo, pal.hi, f);
    // Only the lowest tier shows its underside; the ones above are hidden by the tier below.
    skirt(s, [x, base, z], rad * (1 - 0.68 * f), tierH, 6, col, mix(col, pal.lo, 0.55), t === 0 ? mix(pal.lo, [0, 0, 0], 0.45) : null, turn + t * 0.5);
  }
}

/** A round-crowned tree: forked trunk carrying a few faceted crowns. */
export function broadleaf(s: Soup, r: () => number, x: number, y: number, z: number, h: number, rad: number, pal: { trunk: RGB; lo: RGB; hi: RGB }, seed: number): void {
  const lean = (r() - 0.5) * rad * 0.5;
  const fork: V3 = [x + lean, y + h * 0.42, z + (r() - 0.5) * rad * 0.3];
  frustum(s, [x, y - 0.02, z], fork, rad * 0.17, rad * 0.11, 6, pal.trunk);
  const crowns = 3 + Math.floor(r() * 2);
  for (let i = 0; i < crowns; i++) {
    const ang = (i / crowns) * Math.PI * 2 + r() * 1.2;
    const out = i === 0 ? 0 : rad * (0.42 + r() * 0.2);
    const c: V3 = [fork[0] + Math.cos(ang) * out, y + h * (i === 0 ? 0.8 : 0.6 + r() * 0.16), fork[2] + Math.sin(ang) * out];
    const cr = rad * (i === 0 ? 0.62 : 0.4 + r() * 0.14);
    if (i > 0) frustum(s, fork, [c[0], c[1] - cr * 0.2, c[2]], rad * 0.08, rad * 0.045, 4, pal.trunk);
    const tone = mix(pal.lo, pal.hi, r());
    blob(s, c, [cr, cr * 0.72, cr], i === 0 ? 1 : 0, seed + i * 7.3, i === 0 ? 0.14 : 0.2, (ny) => mix(mix(tone, [0, 0, 0], 0.38), mix(tone, pal.hi, 0.5), ny * 0.5 + 0.5));
  }
}

/** A palm: ringed trunk that bends as it rises, and a crown of creased, drooping fronds. */
export function palm(s: Soup, r: () => number, x: number, y: number, z: number, h: number, pal: { trunk: RGB; trunkDark: RGB; lo: RGB; hi: RGB }): void {
  const dir = r() * 6.28, bend = 0.1 + r() * 0.14;
  const segs = 6;
  const at = (t: number): V3 => [x + Math.cos(dir) * bend * t * t, y + h * t, z + Math.sin(dir) * bend * t * t];
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs;
    const w = 0.04 - 0.014 * t0;
    // Each segment flares at its top, so the trunk reads as stacked rings.
    frustum(s, at(t0), at(t1), w * 0.86, w * 1.08, 6, i % 2 ? pal.trunk : pal.trunkDark, { capTop: pal.trunkDark });
  }
  const crown = at(1);
  blob(s, [crown[0], crown[1] - 0.012, crown[2]], [0.035, 0.03, 0.035], 0, dir, 0.1, () => pal.trunkDark);
  const fronds = 6 + Math.floor(r() * 2);
  for (let i = 0; i < fronds; i++) {
    const ang = (i / fronds) * Math.PI * 2 + r() * 0.5;
    const len = 0.3 + r() * 0.09, rise = 0.05 + r() * 0.06, droop = 0.2 + r() * 0.12;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const tone = mix(pal.lo, pal.hi, r());
    const steps = 3;
    let prev: [V3, V3, V3] | null = null;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const out = len * t;
      const yy = crown[1] + rise * Math.sin(t * Math.PI * 0.7) * 1.6 - droop * t * t;
      const w = 0.085 * Math.sin(Math.PI * (0.12 + 0.88 * t)) * (1 - t * 0.35);
      const spine: V3 = [crown[0] + dx * out, yy, crown[2] + dz * out];
      const left: V3 = [spine[0] - dz * w, yy - w * 0.45, spine[2] + dx * w];
      const right: V3 = [spine[0] + dz * w, yy - w * 0.45, spine[2] - dx * w];
      if (prev) {
        const shade = mix(tone, pal.lo, t * 0.5);
        const dark = mix(shade, [0, 0, 0], 0.22);
        s.sheet(prev[1], prev[0], left, shade); s.sheet(prev[0], spine, left, shade);
        s.sheet(prev[0], prev[2], right, dark); s.sheet(prev[0], right, spine, dark);
      }
      prev = [spine, left, right];
    }
  }
}

/** A bare, forked tree (charred in the fire world). */
function deadTree(s: Soup, r: () => number, x: number, y: number, z: number, h: number, col: RGB): void {
  const top: V3 = [x + (r() - 0.5) * 0.08, y + h * 0.55, z + (r() - 0.5) * 0.08];
  frustum(s, [x, y - 0.02, z], top, 0.035, 0.02, 5, col);
  const limbs = 3 + Math.floor(r() * 2);
  for (let i = 0; i < limbs; i++) {
    const ang = (i / limbs) * Math.PI * 2 + r();
    const from: V3 = [x + (top[0] - x) * (0.55 + 0.45 * (i / limbs)), y + h * (0.3 + 0.25 * (i / limbs)), z + (top[2] - z) * (0.55 + 0.45 * (i / limbs))];
    const reach = 0.1 + r() * 0.08;
    const elbow: V3 = [from[0] + Math.cos(ang) * reach, from[1] + h * 0.22, from[2] + Math.sin(ang) * reach];
    frustum(s, from, elbow, 0.018, 0.011, 4, col);
    frustum(s, elbow, [elbow[0] + Math.cos(ang + 0.6) * reach * 0.5, elbow[1] + h * 0.24, elbow[2] + Math.sin(ang + 0.6) * reach * 0.5], 0.011, 0, 4, col);
  }
}

export function grassTuft(s: Soup, r: () => number, x: number, y: number, z: number, h: number, w: number, col: RGB): void {
  for (let i = 0; i < 4; i++) {
    const ang = r() * 6.28, lean = w * (0.6 + r());
    const tipP: V3 = [x + Math.cos(ang) * lean, y + h * (0.6 + r() * 0.4), z + Math.sin(ang) * lean];
    const px = -Math.sin(ang) * w * 0.35, pz = Math.cos(ang) * w * 0.35;
    s.sheet([x - px, y, z - pz], [x + px, y, z + pz], tipP, col);
  }
}

const boulder = (s: Soup, r: () => number, x: number, y: number, z: number, size: number, hi: RGB, lo: RGB, ySquash = 0.7): void =>
  blob(s, [x, y + size * ySquash * 0.35, z], [size, size * ySquash, size * (0.8 + r() * 0.4)], 0, r() * 99, 0.22, (ny) => mix(lo, hi, ny * 0.5 + 0.5), y - 0.01);

// ───────────────────────── Ice ─────────────────────────

const ICE = {
  deep: rgb(0x1f5fa8), mid: rgb(0x3d93dd), pale: rgb(0x8fd0f5), snow: rgb(0xf3f9ff), snowShade: rgb(0xc4def2),
  berg: rgb(0x38c4ee), bergDeep: rgb(0x1489c9), crystal: rgb(0x5fe0ff), crystalDeep: rgb(0x1e9fd8),
};

function iceMountain(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const peaks: Peak[] = [{ x: (r() - 0.5) * 0.2, z: (r() - 0.5) * 0.2, h: 1, w: 0.95, p: 1.55 }];
  const extra = 2 + Math.floor(r() * 2);
  for (let i = 0; i < extra; i++) {
    const ang = r() * 6.28, d = 0.32 + r() * 0.22;
    peaks.push({ x: Math.cos(ang) * d, z: Math.sin(ang) * d, h: 0.5 + r() * 0.3, w: 0.5 + r() * 0.14, p: 1.4 });
  }
  const line = 0.36 + r() * 0.08, k = 2 + Math.floor(r() * 3), ph = r() * 6.28;
  massif(s, {
    seed, radii: ringRadii(6, 0.85), segs: 11, peaks, lobe: 0.22, rough: 0.13,
    color: (y, ny, _r, ang, rnd) => {
      const snowLine = line + 0.1 * Math.sin(ang * k + ph) + (rnd - 0.5) * 0.16;
      if (y > snowLine) return mix(ICE.snowShade, ICE.snow, ny * 1.3);
      return mix(ICE.deep, mix(ICE.mid, ICE.pale, rnd * 0.5), y / Math.max(0.2, snowLine) * 0.9 + ny * 0.25);
    },
  });
  return s.build();
}

function floe(s: Soup, r: () => number, x: number, z: number, size: number, thick: number): void {
  const n = 5 + Math.floor(r() * 3);
  frustum(s, [x, 0, z], [x, thick, z], size, size * 0.94, n, ICE.pale, { capTop: ICE.snow, radii: outline(r, n, 0.24), twist: 0.05 });
}

function iceBerg(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const turn = r() * 6.28;
  const at = (ang: number, d: number): [number, number] => [Math.cos(turn + ang) * d, Math.sin(turn + ang) * d];
  // A broad shelf, a lower shelf beside it, and two broken blocks riding on top, off-centre.
  const blocks: { c: [number, number]; y: number; rad: number; h: number; n: number }[] = [
    { c: at(0, 0.12), y: 0, rad: 0.6, h: 0.4 + r() * 0.08, n: 7 },
    { c: at(2.6, 0.5), y: 0, rad: 0.36, h: 0.18 + r() * 0.08, n: 6 },
    { c: at(4.4, 0.52), y: 0, rad: 0.24, h: 0.1 + r() * 0.05, n: 5 },
  ];
  blocks.push({ c: at(0.5, 0.3), y: blocks[0].h + 0.045, rad: 0.34, h: 0.3 + r() * 0.1, n: 6 });
  blocks.push({ c: at(3.4, 0.12), y: blocks[0].h + 0.045, rad: 0.2, h: 0.12 + r() * 0.06, n: 5 });
  for (const bl of blocks) {
    const corners = outline(r, bl.n, 0.22);
    const side = mix(ICE.bergDeep, ICE.berg, Math.min(1, bl.y + bl.h));
    const [x, z] = bl.c;
    frustum(s, [x, bl.y, z], [x + (r() - 0.5) * 0.06, bl.y + bl.h, z + (r() - 0.5) * 0.06], bl.rad, bl.rad * 0.88, bl.n, (kk) => mix(side, ICE.pale, kk % 2 ? 0.3 : 0), { radii: corners, twist: 0.12 });
    // Snow slab overhanging the block.
    frustum(s, [x, bl.y + bl.h, z], [x, bl.y + bl.h + 0.045, z], bl.rad * 0.95, bl.rad * 0.88, bl.n, ICE.snowShade, { capTop: ICE.snow, radii: corners, twist: 0.12 });
  }
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * 6.28 + r(), d = 0.74 + r() * 0.08;
    floe(s, r, Math.cos(ang) * d, Math.sin(ang) * d, 0.1 + r() * 0.08, 0.02);
  }
  return s.build();
}

function iceCrystals(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  blob(s, [0, 0, 0], [0.78, 0.07, 0.72], 1, seed, 0.16, (ny) => mix(ICE.snowShade, ICE.snow, ny), 0);
  const count = 6;
  for (let i = 0; i < count; i++) {
    const main = i === 0;
    const ang = (i / (count - 1)) * 6.28 + r() * 0.6;
    const d = main ? 0 : 0.26 + r() * 0.26;
    const h = main ? 0.86 : 0.3 + r() * 0.34;
    const w = main ? 0.2 : 0.09 + r() * 0.07;
    const tilt = main ? 0.04 : 0.1 + r() * 0.12;
    const base: V3 = [Math.cos(ang) * d, 0.01, Math.sin(ang) * d];
    const topP: V3 = [base[0] + Math.cos(ang) * tilt, h, base[2] + Math.sin(ang) * tilt];
    frustum(s, base, topP, w, w * 0.78, 6, (kk) => mix(ICE.crystalDeep, ICE.crystal, (kk % 3) / 2), { tip: { h: h * 0.16, color: ICE.pale }, radii: outline(r, 6, 0.12) });
  }
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28;
    floe(s, r, Math.cos(ang) * 0.84, Math.sin(ang) * 0.84, 0.1 + r() * 0.05, 0.012);
  }
  return s.build();
}

function iceScatter(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  floe(s, r, 0, 0, 0.5, 0.5);
  floe(s, r, 0.68, 0.3, 0.24, 0.36);
  floe(s, r, -0.5, 0.62, 0.2, 0.3);
  floe(s, r, -0.3, -0.7, 0.26, 0.4);
  return s.build();
}

// ───────────────────────── Forest ─────────────────────────

const FOREST = {
  trunk: rgb(0x6b452a), pineLo: rgb(0x14562d), pineHi: rgb(0x3fae5c), leafLo: rgb(0x2d8a3a), leafHi: rgb(0x8fd44a),
  rock: rgb(0x8d968f), rockDark: rgb(0x4e5a55), moss: rgb(0x3d8a44), ground: rgb(0x143520), bush: rgb(0x2f9a48),
};

function forestFloor(s: Soup, r: () => number): void {
  frustum(s, [0, 0, 0], [0, 0.012, 0], 0.97, 0.93, 10, FOREST.ground, { capTop: mix(FOREST.ground, FOREST.moss, 0.22), radii: outline(r, 10, 0.1) });
}

function forestDressing(s: Soup, r: () => number, bushes: number, rocks: number): void {
  for (let i = 0; i < bushes; i++) {
    const ang = r() * 6.28, d = 0.3 + r() * 0.55, size = 0.07 + r() * 0.05;
    const tone = mix(FOREST.bush, FOREST.leafHi, r() * 0.5);
    blob(s, [Math.cos(ang) * d, 0.012 + size * 0.3, Math.sin(ang) * d], [size, size * 0.55, size], 0, i + ang, 0.2, (ny) => mix(mix(tone, [0, 0, 0], 0.4), tone, ny * 0.5 + 0.5), 0.012);
  }
  for (let i = 0; i < rocks; i++) {
    const ang = r() * 6.28, d = 0.25 + r() * 0.6;
    boulder(s, r, Math.cos(ang) * d, 0.012, Math.sin(ang) * d, 0.06 + r() * 0.06, FOREST.rock, FOREST.rockDark, 0.4);
  }
}

function pineGrove(seed: number, count: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  forestFloor(s, r);
  const pal = { trunk: FOREST.trunk, lo: FOREST.pineLo, hi: FOREST.pineHi };
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * 6.28 + r() * 0.9;
    const d = i === 0 ? r() * 0.12 : 0.34 + r() * 0.34;
    const h = i === 0 ? 1 : 0.5 + r() * 0.4;
    pine(s, r, Math.cos(ang) * d, 0.012, Math.sin(ang) * d, h, 0.15 + h * 0.1, pal);
  }
  forestDressing(s, r, 3, 2);
  return s.build();
}

function broadleafGrove(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  forestFloor(s, r);
  const pal = { trunk: FOREST.trunk, lo: FOREST.leafLo, hi: FOREST.leafHi };
  broadleaf(s, r, -0.12, 0.012, 0.05, 0.95, 0.52, pal, seed);
  broadleaf(s, r, 0.5, 0.012, -0.32, 0.6, 0.34, pal, seed + 31);
  broadleaf(s, r, 0.2, 0.012, 0.6, 0.5, 0.28, pal, seed + 67);
  forestDressing(s, r, 3, 2);
  return s.build();
}

function forestOutcrop(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const peaks: Peak[] = [
    { x: -0.15, z: 0.05, h: 0.5, w: 0.85, p: 0.7 },
    { x: 0.35, z: -0.2, h: 0.36, w: 0.55, p: 0.75 },
    { x: 0.1, z: 0.45, h: 0.24, w: 0.45, p: 0.8 },
  ];
  const surface = massif(s, {
    seed, radii: ringRadii(5, 0.7), segs: 10, peaks, lobe: 0.24, rough: 0.2,
    color: (y, ny, _r, _a, rnd) => (ny > 0.8 && y > 0.1 && rnd > 0.3 ? mix(FOREST.moss, FOREST.leafHi, rnd * 0.4) : mix(FOREST.rockDark, FOREST.rock, ny * 0.7 + rnd * 0.35)),
  });
  const pal = { trunk: FOREST.trunk, lo: FOREST.pineLo, hi: FOREST.pineHi };
  const spots: [number, number, number][] = [[-0.15, 0.05, 0.5], [0.35, -0.2, 0.36], [-0.55, -0.35, 0.3], [0.1, 0.5, 0.3], [0.62, 0.3, 0.26]];
  for (const [x, z, h] of spots) pine(s, r, x, surface(x, z) * 0.8, z, h, 0.09 + h * 0.1, pal);
  for (let i = 0; i < 5; i++) {
    const ang = r() * 6.28, d = 0.2 + r() * 0.5, x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    grassTuft(s, r, x, surface(x, z) * 0.85, z, 0.09, 0.05, FOREST.leafHi);
  }
  return s.build();
}

function forestScatter(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  boulder(s, r, 0, 0, 0, 0.34, FOREST.rock, FOREST.rockDark, 1.6);
  boulder(s, r, 0.55, 0, 0.3, 0.2, FOREST.rock, FOREST.rockDark, 1.6);
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28, d = 0.35 + r() * 0.5;
    grassTuft(s, r, Math.cos(ang) * d, 0, Math.sin(ang) * d, 1.1, 0.18, mix(FOREST.ground, FOREST.moss, 0.4 + r() * 0.6));
  }
  blob(s, [-0.5, 0.4, -0.4], [0.3, 0.75, 0.3], 0, seed, 0.2, (ny) => mix(mix(FOREST.bush, [0, 0, 0], 0.4), FOREST.bush, ny * 0.5 + 0.5), 0);
  return s.build();
}

// ───────────────────────── Fire ─────────────────────────

const FIRE = {
  rock: rgb(0x4a2b2c), rockDark: rgb(0x1f1416), ash: rgb(0x6a4640), crust: rgb(0x7a2a1c),
  lava: rgb(0xff5a14), lavaHot: rgb(0xffb02e), lavaDeep: rgb(0xe8300c), char: rgb(0x1a1213),
};

function volcano(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const flows = Array.from({ length: 3 + Math.floor(r() * 2) }, () => ({ ang: r() * 6.28, reach: 0.5 + r() * 0.45, width: 0.2 + r() * 0.12, wob: r() * 6.28 }));
  const craterR = 0.2;
  massif(s, {
    seed, radii: [craterR * 0.55, craterR, 0.3, 0.44, 0.6, 0.78, 1], segs: 14,
    peaks: [{ x: 0, z: 0, h: 1.22, w: 1, p: 1.35 }, { x: 0.5, z: 0.3, h: 0.3, w: 0.4, p: 1 }, { x: -0.45, z: -0.42, h: 0.24, w: 0.4, p: 1 }],
    lobe: 0.14, rough: 0.04, crater: { r: craterR, depth: 0.1 },
    color: (y, ny, rad, ang, rnd) => {
      if (rad < craterR * 0.9) return mix(FIRE.lavaHot, FIRE.lava, rad / craterR);
      for (const f of flows) {
        let d = ang - (f.ang + 0.3 * Math.sin(rad * 7 + f.wob));
        d = Math.atan2(Math.sin(d), Math.cos(d));
        if (Math.abs(d) < f.width * (0.55 + rad) && rad < f.reach) return mix(FIRE.lavaHot, FIRE.lavaDeep, rad / f.reach + (rnd - 0.5) * 0.3);
      }
      return mix(mix(FIRE.rockDark, FIRE.rock, ny), y > 0.55 ? FIRE.crust : FIRE.ash, rnd * 0.5 + (y > 0.55 ? 0.25 : 0));
    },
  });
  return s.build();
}

function basaltMesa(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  // Lava pool the columns stand in.
  frustum(s, [0, 0, 0], [0, 0.02, 0], 0.96, 0.9, 11, FIRE.lavaDeep, { capTop: FIRE.lava, radii: outline(r, 11, 0.14) });
  // Columns of cooled lava standing close together like the pipes of an organ: six-sided, slender, tallest in the
  // middle and stepping down outwards, each with a paler flat top. A few low ones at the rim still glow.
  const count = 15;
  for (let i = 0; i < count; i++) {
    const ang = i * 2.4 + r() * 0.5;
    const d = i === 0 ? 0 : 0.14 + Math.sqrt(i / count) * 0.5;
    const rad = 0.105 + r() * 0.035;
    const h = Math.max(0.12, 0.98 - d * 1.25 + (r() - 0.5) * 0.16);
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const molten = h < 0.3 && r() > 0.4;
    const face = (kk: number): RGB => mix(FIRE.rockDark, i % 2 ? FIRE.rock : FIRE.ash, 0.15 + (kk % 3) * 0.3);
    frustum(s, [x, 0, z], [x + 0.03, h, z + 0.02], rad, rad * 0.96, 6, face, { capTop: molten ? FIRE.lavaHot : mix(FIRE.ash, FIRE.crust, 0.3 + r() * 0.4), twist: 0.2 });
    // A glowing seam up the foot of a column, where the pool lights it.
    if (!molten && r() > 0.55) {
      const ca = r() * 6.28;
      frustum(s, [x + Math.cos(ca) * rad * 0.94, 0.02, z + Math.sin(ca) * rad * 0.94], [x + Math.cos(ca) * rad * 0.9, h * (0.3 + r() * 0.25), z + Math.sin(ca) * rad * 0.9], rad * 0.14, rad * 0.03, 3, FIRE.lava);
    }
  }
  return s.build();
}

function shardField(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  frustum(s, [0, 0, 0], [0, 0.03, 0], 0.95, 0.86, 9, FIRE.rockDark, { capTop: FIRE.rock, radii: outline(r, 9, 0.16) });
  for (let i = 0; i < 5; i++) {
    const main = i === 0;
    const ang = (i / 4) * 6.28 + r() * 0.5, d = main ? 0.05 : 0.36 + r() * 0.22;
    const h = main ? 0.9 : 0.34 + r() * 0.36, w = main ? 0.22 : 0.11 + r() * 0.07;
    const base: V3 = [Math.cos(ang) * d, 0.02, Math.sin(ang) * d];
    const tilt = main ? 0.05 : 0.12 + r() * 0.1;
    frustum(s, base, [base[0] + Math.cos(ang) * tilt, h, base[2] + Math.sin(ang) * tilt], w, w * 0.4, 5,
      (kk) => (kk === 1 && r() > 0.4 ? FIRE.lavaDeep : mix(FIRE.rockDark, FIRE.rock, (kk % 2) * 0.8)), { tip: { h: h * 0.3, color: FIRE.crust }, radii: outline(r, 5, 0.18) });
  }
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28, d = 0.55 + r() * 0.25;
    deadTree(s, r, Math.cos(ang) * d, 0.03, Math.sin(ang) * d, 0.4 + r() * 0.25, FIRE.char);
  }
  for (let i = 0; i < 4; i++) {
    const ang = r() * 6.28, d = 0.3 + r() * 0.55;
    boulder(s, r, Math.cos(ang) * d, 0.03, Math.sin(ang) * d, 0.06 + r() * 0.05, r() > 0.7 ? FIRE.lava : FIRE.ash, FIRE.rockDark, 0.45);
  }
  return s.build();
}

function fireScatter(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const slab = (x: number, z: number, size: number) => {
    const n = 5 + Math.floor(r() * 2), corners = outline(r, n, 0.2);
    // Molten seam showing under a cooled crust.
    frustum(s, [x, 0, z], [x, 0.22, z], size * 1.12, size * 1.08, n, FIRE.lava, { capTop: FIRE.lava, radii: corners });
    frustum(s, [x, 0.22, z], [x, 0.6, z], size, size * 0.9, n, FIRE.rockDark, { capTop: FIRE.rock, radii: corners });
  };
  slab(0, 0, 0.46); slab(0.66, 0.28, 0.22); slab(-0.5, 0.56, 0.2); slab(-0.28, -0.66, 0.25);
  return s.build();
}

// ───────────────────────── Beach ─────────────────────────

const BEACH = {
  sand: rgb(0xf0d79a), sandWet: rgb(0xc9a56a), sandLight: rgb(0xfff0c4), grass: rgb(0x58b84a),
  trunk: rgb(0x9a6b42), trunkDark: rgb(0x6e4a2c), leafLo: rgb(0x1f8a4c), leafHi: rgb(0x5fd06a),
  rock: rgb(0xb9ae98), rockDark: rgb(0x6f6a60), moss: rgb(0x6aa84f), wood: rgb(0x8a6a48),
};
const PALM = { trunk: BEACH.trunk, trunkDark: BEACH.trunkDark, lo: BEACH.leafLo, hi: BEACH.leafHi };

function sandIslet(s: Soup, seed: number, h: number): (x: number, z: number) => number {
  return massif(s, {
    seed, radii: ringRadii(5, 0.75), segs: 12,
    peaks: [{ x: 0, z: 0, h, w: 1, p: 0.6 }, { x: 0.4, z: 0.3, h: h * 0.8, w: 0.6, p: 0.6 }],
    lobe: 0.26, rough: 0.12,
    color: (y, _ny, rad, _a, rnd) => (y < h * 0.22 ? mix(BEACH.sandWet, BEACH.sand, y / (h * 0.22)) : rad < 0.38 && rnd > 0.45 ? mix(BEACH.grass, BEACH.sand, rnd * 0.3) : mix(BEACH.sand, BEACH.sandLight, rnd)),
  });
}

function palmIsland(seed: number, palms: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const surface = sandIslet(s, seed, 0.13);
  for (let i = 0; i < palms; i++) {
    const ang = (i / palms) * 6.28 + r(), d = i === 0 ? 0.06 : 0.3 + r() * 0.16;
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    palm(s, r, x, surface(x, z) * 0.75, z, i === 0 ? 0.92 : 0.6 + r() * 0.22, PALM);
  }
  for (let i = 0; i < 4; i++) {
    const ang = r() * 6.28, d = 0.45 + r() * 0.3, x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    boulder(s, r, x, surface(x, z) * 0.6, z, 0.05 + r() * 0.05, BEACH.rock, BEACH.rockDark, 0.3);
  }
  for (let i = 0; i < 5; i++) {
    const ang = r() * 6.28, d = 0.1 + r() * 0.35, x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    grassTuft(s, r, x, surface(x, z) * 0.8, z, 0.07, 0.05, mix(BEACH.grass, BEACH.leafHi, r()));
  }
  return s.build();
}

function seaStacks(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const count = 4;
  for (let i = 0; i < count; i++) {
    const ang = (i / (count - 1)) * 6.28 + r(), d = i === 0 ? 0 : 0.42 + r() * 0.18;
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const h = i === 0 ? 0.95 : 0.35 + r() * 0.4;
    let rad = i === 0 ? 0.34 : 0.18 + r() * 0.08;
    const layers = i === 0 ? 5 : 3;
    let cx = x, cz = z;
    for (let l = 0; l < layers; l++) {
      const y0 = (l / layers) * h, y1 = ((l + 1) / layers) * h;
      const band = l % 2 ? BEACH.rock : mix(BEACH.rock, BEACH.rockDark, 0.55);
      const next = rad * (0.82 + r() * 0.1);
      const nx = cx + (r() - 0.5) * rad * 0.2, nz = cz + (r() - 0.5) * rad * 0.2;
      const top = l === layers - 1;
      // Each layer starts a little wider than the one below ended: weathered ledges.
      frustum(s, [cx, y0, cz], [nx, y1, nz], rad * 1.06, next, 7, (kk) => mix(band, BEACH.rockDark, (kk % 3) * 0.16), { capTop: top ? BEACH.moss : BEACH.rockDark, radii: outline(r, 7, 0.1), twist: 0.2 });
      rad = next; cx = nx; cz = nz;
    }
  }
  for (let i = 0; i < 5; i++) {
    const ang = r() * 6.28, d = 0.5 + r() * 0.4;
    boulder(s, r, Math.cos(ang) * d, 0, Math.sin(ang) * d, 0.07 + r() * 0.07, BEACH.rock, BEACH.rockDark, 0.5);
  }
  return s.build();
}

function shoal(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const surface = sandIslet(s, seed, 0.2);
  for (let i = 0; i < 6; i++) {
    const ang = r() * 6.28, d = 0.15 + r() * 0.6, x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    boulder(s, r, x, surface(x, z) * 0.6, z, 0.08 + r() * 0.1, BEACH.rock, BEACH.rockDark, 1.1);
  }
  for (let i = 0; i < 6; i++) {
    const ang = r() * 6.28, d = r() * 0.4, x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    grassTuft(s, r, x, surface(x, z) * 0.8, z, 0.32, 0.06, mix(BEACH.grass, BEACH.leafHi, r()));
  }
  // Driftwood log.
  frustum(s, [-0.45, surface(-0.45, 0.3) * 0.7 + 0.03, 0.3], [0.05, surface(0.05, 0.5) * 0.7 + 0.05, 0.5], 0.035, 0.028, 5, BEACH.wood, { capTop: BEACH.sandLight });
  return s.build();
}

function beachScatter(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  frustum(s, [0, 0, 0], [0, 0.45, 0], 0.78, 0.62, 9, BEACH.sandWet, { capTop: BEACH.sand, radii: outline(r, 9, 0.2) });
  boulder(s, r, 0.3, 0.4, 0.1, 0.2, BEACH.rock, BEACH.rockDark, 2);
  boulder(s, r, -0.25, 0.4, -0.2, 0.13, BEACH.rock, BEACH.rockDark, 2);
  grassTuft(s, r, -0.1, 0.45, 0.3, 1.1, 0.16, BEACH.grass);
  return s.build();
}

// ───────────────────────── Obstacles ─────────────────────────

/**
 * Hazard spires. Collision treats each as a cone of radius `1 - 0.85·y` (unit space), so the
 * main body is lathed on exactly that profile; only trim at the foot and above y = 1 strays from it.
 */
function lathe(s: Soup, r: () => number, levels: number[], n: number, wobble: number, color: (y: number, k: number, lvl: number) => RGB, profile = (y: number) => 1 - 0.85 * y): V3[] {
  const rows: V3[][] = levels.map((y, i) => {
    const row: V3[] = [];
    for (let k = 0; k < n; k++) {
      const ang = ((k + (i % 2 ? 0.5 : 0)) / n) * Math.PI * 2;
      const rad = profile(y) * (1 - wobble + r() * wobble * 2);
      row.push([Math.cos(ang) * rad, y, Math.sin(ang) * rad]);
    }
    return row;
  });
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i], b = rows[i + 1];
    const ref: V3 = [0, (levels[i] + levels[i + 1]) / 2, 0];
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n, yMid = ref[1];
      if (i % 2 === 0) { s.tri(a[k], a[k1], b[k], color(yMid, k * 2, i), ref); s.tri(a[k1], b[k1], b[k], color(yMid, k * 2 + 1, i), ref); }
      else { s.tri(b[k], b[k1], a[k], color(yMid, k * 2, i), ref); s.tri(a[k], b[k1], a[k1], color(yMid, k * 2 + 1, i), ref); }
    }
  }
  return rows[rows.length - 1];
}

function closeTop(s: Soup, ring: V3[], apex: V3, color: RGB): void {
  for (let k = 0; k < ring.length; k++) s.tri(ring[k], ring[(k + 1) % ring.length], apex, color, [0, apex[1] - 0.2, 0]);
}

function iceSpire(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const top = lathe(s, r, [0, 0.16, 0.36, 0.58, 0.8, 1], 6, 0.07, (y, k) => mix(mix(ICE.crystalDeep, ICE.crystal, y * 1.3), ICE.snow, Math.max(0, y - 0.62) * 2.2 + (k % 3 === 0 ? 0.16 : 0)));
  closeTop(s, top, [0, 1.035, 0], ICE.snow);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * 6.28 + r() * 0.5, d = 0.72 + r() * 0.2, h = 0.07 + r() * 0.1, w = 0.2 + r() * 0.12;
    frustum(s, [Math.cos(ang) * d, 0, Math.sin(ang) * d], [Math.cos(ang) * (d + 0.14), h, Math.sin(ang) * (d + 0.14)], w, w * 0.7, 5,
      (kk) => mix(ICE.crystalDeep, ICE.crystal, (kk % 2) * 0.8), { tip: { h: h * 0.35, color: ICE.pale } });
  }
  return s.build();
}

function lavaSpike(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const top = lathe(s, r, [0, 0.12, 0.3, 0.5, 0.72, 1], 5, 0.1, (y, k, lvl) =>
    (hash3(k * 0.37 + seed, lvl * 0.61, y) > 0.86 && y < 0.7 ? mix(FIRE.lava, FIRE.lavaDeep, y * 1.4) : mix(FIRE.rockDark, FIRE.rock, (k % 3) * 0.4 + y * 0.2)));
  closeTop(s, top, [0, 1.04, 0], FIRE.crust);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * 6.28 + r() * 0.4, d = 0.78 + r() * 0.14, h = 0.03 + r() * 0.05, w = 0.24 + r() * 0.1;
    frustum(s, [Math.cos(ang) * d, 0, Math.sin(ang) * d], [Math.cos(ang) * d, h, Math.sin(ang) * d], w, w * 0.82, 5, FIRE.rockDark, { capTop: r() > 0.6 ? FIRE.lava : FIRE.ash, radii: outline(r, 5, 0.14) });
  }
  return s.build();
}

function seaStackSpire(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const levels = [0, 0.1, 0.22, 0.34, 0.48, 0.62, 0.76, 0.9, 1];
  // Alternate layers step out slightly: stacked, weathered strata.
  const top = lathe(s, r, levels, 7, 0.06, (_y, k, lvl) => mix(lvl % 2 ? BEACH.rock : mix(BEACH.rock, BEACH.rockDark, 0.6), BEACH.rockDark, (k % 4) * 0.08),
    (y) => (1 - 0.85 * y) * (Math.round(y * 100) % 3 === 0 ? 1 : 0.92));
  closeTop(s, top, [0, 1.012, 0], BEACH.moss);
  for (let i = 0; i < 5; i++) {
    const ang = r() * 6.28, d = 0.85 + r() * 0.2, size = 0.2 + r() * 0.14;
    blob(s, [Math.cos(ang) * d, 0, Math.sin(ang) * d], [size, 0.02 + r() * 0.015, size], 0, i + seed, 0.2, (ny) => mix(BEACH.rockDark, BEACH.rock, ny * 0.5 + 0.5), 0);
  }
  return s.build();
}

/** Canopy starts here (unit height) and ends at REDWOOD_TOP; the trunk below follows the collision cone. */
export const REDWOOD_TOP = 1.17;
function redwood(_seed: number): THREE.BufferGeometry {
  const s = new Soup();
  // A plain brown trunk on the collision cone: no bark pattern, no facet-to-facet colour change.
  const bark = rgb(0x7a4526);
  s.vary = 0;
  frustum(s, [0, 0, 0], [0, 1, 0], 1, 0.15, 8, bark, { capTop: bark });
  s.vary = 0.07;
  const tiers = 4;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const col = mix(FOREST.pineLo, FOREST.pineHi, f * 0.9);
    skirt(s, [0, 0.93 + f * 0.13, 0], 1.45 - f * 0.85, (REDWOOD_TOP - 0.93 - f * 0.13) * (t === tiers - 1 ? 1 : 0.62), 7, col, mix(col, FOREST.pineLo, 0.6), t === 0 ? mix(FOREST.pineLo, [0, 0, 0], 0.5) : null, t * 0.45);
  }
  return s.build();
}

// ───────────────────────── Caves ─────────────────────────

const CAVES = {
  rockDark: rgb(0x28213c), rockMid: rgb(0x4f4361), rockWarm: rgb(0x8e6f5c), rockFloor: rgb(0x322944),
  crystalCyan: rgb(0x42e8ff), crystalGold: rgb(0xffd23f), crystalViolet: rgb(0xbe72ff),
  shroomPink: rgb(0xe83b6e), shroomPurple: rgb(0x8a5cff), shroomStem: rgb(0xc4b8cf),
  moss: rgb(0x4b7d5e), vine: rgb(0x3a4d3f),
};

function caveMushroom(s: Soup, r: () => number, x: number, y: number, z: number, h: number, capR: number, capCol: RGB): void {
  const leanX = (r() - 0.5) * capR * 0.45;
  const leanZ = (r() - 0.5) * capR * 0.45;
  const mid: V3 = [x + leanX * 0.55, y + h * 0.5, z + leanZ * 0.55];
  const top: V3 = [x + leanX, y + h * 0.84, z + leanZ];
  frustum(s, [x, y - 0.02, z], mid, capR * 0.24, capR * 0.18, 6, CAVES.shroomStem);
  frustum(s, mid, top, capR * 0.18, capR * 0.15, 6, CAVES.shroomStem);
  // Faceted low-poly mushroom cap (flared bell + rounded top dome, inspired by glowing cavern fungi)
  const capDark = mix(capCol, [0, 0, 0], 0.35);
  const capHi = mix(capCol, [1, 1, 1], 0.2);
  frustum(s, [top[0], top[1] - h * 0.06, top[2]], [top[0], top[1] + h * 0.2, top[2]], capR, capR * 0.62, 7,
    (kk) => mix(capCol, kk % 2 ? capHi : capDark, 0.28), { capTop: capHi, radii: outline(r, 7, 0.1) });
  // Gill underside
  frustum(s, [top[0], top[1] - h * 0.06, top[2]], [top[0], top[1] - h * 0.09, top[2]], capR * 0.94, capR * 0.2, 7, CAVES.shroomStem);
}

function cavernCrag(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const peaks: Peak[] = [
    { x: (r() - 0.5) * 0.16, z: (r() - 0.5) * 0.16, h: 1.0, w: 0.96, p: 1.3 },
    { x: 0.38, z: -0.25, h: 0.62, w: 0.58, p: 1.2 },
    { x: -0.36, z: 0.32, h: 0.52, w: 0.52, p: 1.35 },
  ];
  const surface = massif(s, {
    seed, radii: ringRadii(6, 0.82), segs: 11, peaks, lobe: 0.24, rough: 0.18,
    color: (y, ny, _rad, _ang, rnd) => {
      if (y > 0.52 && ny > 0.45 && rnd > 0.45) return mix(CAVES.rockMid, CAVES.rockWarm, 0.5 + rnd * 0.45);
      return mix(CAVES.rockDark, CAVES.rockMid, y * 0.65 + ny * 0.35);
    },
  });
  // Embedded bioluminescent crystal shards jutting out of the rock flank
  const cols = [CAVES.crystalViolet, CAVES.crystalCyan, CAVES.crystalGold];
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * 6.28 + r() * 0.8, d = 0.25 + r() * 0.38;
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const y0 = Math.max(0.05, surface(x, z) * 0.82);
    const col = cols[i % cols.length];
    const h = 0.18 + r() * 0.16;
    frustum(s, [x, y0, z], [x + Math.cos(ang) * 0.1, y0 + h, z + Math.sin(ang) * 0.1], 0.075, 0.055, 5, col, { tip: { h: h * 0.35, color: mix(col, [1, 1, 1], 0.35) } });
  }
  return s.build();
}

function caveCrystalCluster(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  frustum(s, [0, 0, 0], [0, 0.08, 0], 0.88, 0.72, 9, CAVES.rockDark, { capTop: CAVES.rockMid, radii: outline(r, 9, 0.18) });
  const palette = [CAVES.crystalViolet, CAVES.crystalCyan, CAVES.crystalGold];
  const mainCol = palette[seed % palette.length];
  const accentCol = palette[(seed + 1) % palette.length];
  const count = 7;
  for (let i = 0; i < count; i++) {
    const main = i === 0;
    const ang = (i / (count - 1)) * 6.28 + r() * 0.5;
    const d = main ? 0 : 0.22 + r() * 0.3;
    const h = main ? 0.86 : 0.28 + r() * 0.42;
    const w = main ? 0.19 : 0.08 + r() * 0.07;
    const tilt = main ? 0.05 : 0.12 + r() * 0.14;
    const col = i % 3 === 2 ? accentCol : mainCol;
    const colDeep = mix(col, CAVES.rockDark, 0.35);
    const base: V3 = [Math.cos(ang) * d, 0.04, Math.sin(ang) * d];
    const topP: V3 = [base[0] + Math.cos(ang) * tilt, h, base[2] + Math.sin(ang) * tilt];
    frustum(s, base, topP, w, w * 0.72, 6, (kk) => mix(colDeep, col, (kk % 3) / 2), { tip: { h: h * 0.2, color: mix(col, [1, 1, 1], 0.35) }, radii: outline(r, 6, 0.14) });
  }
  for (let i = 0; i < 4; i++) {
    const ang = r() * 6.28, d = 0.55 + r() * 0.28;
    boulder(s, r, Math.cos(ang) * d, 0.02, Math.sin(ang) * d, 0.08 + r() * 0.06, CAVES.rockMid, CAVES.rockDark, 0.5);
  }
  return s.build();
}

function caveMushroomGrove(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  frustum(s, [0, 0, 0], [0, 0.05, 0], 0.92, 0.8, 9, CAVES.rockFloor, { capTop: CAVES.rockMid, radii: outline(r, 9, 0.16) });
  caveMushroom(s, r, -0.14, 0.04, 0.06, 0.92, 0.38, CAVES.shroomPink);
  caveMushroom(s, r, 0.38, 0.04, -0.22, 0.66, 0.28, CAVES.shroomPurple);
  caveMushroom(s, r, 0.18, 0.04, 0.42, 0.48, 0.22, CAVES.shroomPink);
  caveMushroom(s, r, -0.46, 0.04, -0.28, 0.36, 0.17, CAVES.shroomPurple);
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28, d = 0.56 + r() * 0.24;
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    frustum(s, [x, 0.03, z], [x + Math.cos(ang) * 0.06, 0.22 + r() * 0.14, z + Math.sin(ang) * 0.06], 0.05, 0.035, 5, CAVES.crystalGold, { tip: { h: 0.06, color: mix(CAVES.crystalGold, [1, 1, 1], 0.3) } });
  }
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28, d = 0.35 + r() * 0.45;
    boulder(s, r, Math.cos(ang) * d, 0.03, Math.sin(ang) * d, 0.08 + r() * 0.06, CAVES.rockWarm, CAVES.rockDark, 0.45);
  }
  return s.build();
}

function stalagmiteFormation(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const count = 5;
  for (let i = 0; i < count; i++) {
    const main = i === 0;
    const ang = (i / (count - 1)) * 6.28 + r() * 0.6;
    const d = main ? 0 : 0.36 + r() * 0.24;
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const h = main ? 0.96 : 0.38 + r() * 0.4;
    const w = main ? 0.28 : 0.14 + r() * 0.09;
    const layers = main ? 4 : 3;
    let rad = w, cx = x, cz = z;
    for (let l = 0; l < layers; l++) {
      const y0 = (l / layers) * h, y1 = ((l + 1) / layers) * h;
      const next = rad * 0.72;
      const nx = cx + (r() - 0.5) * 0.04, nz = cz + (r() - 0.5) * 0.04;
      const band = l % 2 ? CAVES.rockMid : CAVES.rockWarm;
      const top = l === layers - 1;
      frustum(s, [cx, y0, cz], [nx, y1, nz], rad, top ? next * 0.5 : next, 6,
        (kk) => mix(CAVES.rockDark, band, (kk % 3) * 0.4 + 0.2), { tip: top ? { h: h * 0.14, color: CAVES.rockWarm } : undefined, radii: outline(r, 6, 0.16), twist: 0.18 });
      rad = next; cx = nx; cz = nz;
    }
  }
  return s.build();
}

/** Overhead cavern stalactites hanging downward from y = 0 to y = -1. */
function stalactiteCluster(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  // Wide rocky ceiling base plate
  frustum(s, [0, 0.06, 0], [0, -0.14, 0], 0.96, 0.78, 9, CAVES.rockDark, { capTop: CAVES.rockMid, radii: outline(r, 9, 0.2) });
  const fangs = 7;
  for (let i = 0; i < fangs; i++) {
    const main = i === 0;
    const ang = (i / (fangs - 1)) * 6.28 + r() * 0.6;
    const d = main ? 0.05 : 0.28 + r() * 0.42;
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const len = main ? 0.88 : 0.34 + r() * 0.46;
    const w = main ? 0.22 : 0.1 + r() * 0.08;
    const crystalTip = i === 2 || i === 5;
    frustum(s, [x, -0.04, z], [x + (r() - 0.5) * 0.06, -len, z + (r() - 0.5) * 0.06], w, w * 0.22, 6,
      (kk) => mix(CAVES.rockDark, kk % 2 ? CAVES.rockMid : CAVES.rockWarm, 0.55),
      { tip: { h: len * 0.16, color: crystalTip ? CAVES.crystalCyan : CAVES.rockWarm }, radii: outline(r, 6, 0.16), twist: 0.15 });
  }
  // Thin hanging cave root tendrils
  for (let i = 0; i < 4; i++) {
    const ang = r() * 6.28, d = 0.4 + r() * 0.42;
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    frustum(s, [x, -0.06, z], [x + (r() - 0.5) * 0.08, -(0.45 + r() * 0.42), z + (r() - 0.5) * 0.08], 0.025, 0.008, 4, CAVES.vine);
  }
  return s.build();
}

/** Broad overhanging cavern roof rib hanging from y = 0 to y = -1. */
function cavernRoofRib(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  blob(s, [0, -0.1, 0], [0.95, 0.26, 0.68], 1, seed, 0.22, (ny) => mix(CAVES.rockMid, CAVES.rockDark, ny * 0.5 + 0.5));
  for (let i = 0; i < 5; i++) {
    const t = (i / 4) * 2 - 1;
    const x = t * 0.65, z = (r() - 0.5) * 0.34;
    const len = 0.42 + (1 - Math.abs(t) * 0.5) * (0.3 + r() * 0.25);
    const w = 0.16 - Math.abs(t) * 0.04;
    frustum(s, [x, -0.16, z], [x + (r() - 0.5) * 0.08, -len, z + (r() - 0.5) * 0.08], w, w * 0.18, 5,
      (kk) => mix(CAVES.rockDark, kk % 2 ? CAVES.rockWarm : CAVES.rockMid, 0.5),
      { tip: { h: 0.12, color: i === 2 ? CAVES.crystalViolet : CAVES.rockMid }, radii: outline(r, 5, 0.16) });
  }
  return s.build();
}

function caveScatter(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  boulder(s, r, 0, 0, 0, 0.38, CAVES.rockMid, CAVES.rockDark, 1.4);
  boulder(s, r, 0.54, 0, 0.26, 0.24, CAVES.rockWarm, CAVES.rockDark, 1.3);
  frustum(s, [-0.36, 0, 0.34], [-0.42, 0.9, 0.38], 0.11, 0.06, 5, CAVES.crystalViolet, { tip: { h: 0.25, color: CAVES.crystalCyan } });
  caveMushroom(s, r, -0.25, 0, -0.45, 0.85, 0.24, CAVES.shroomPink);
  return s.build();
}

function stalagmiteSpire(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const top = lathe(s, r, [0, 0.15, 0.34, 0.55, 0.78, 1], 6, 0.09, (y, k, lvl) =>
    hash3(k * 0.43 + seed, lvl * 0.57, y) > 0.82 && y > 0.2
      ? (k % 2 ? CAVES.crystalViolet : CAVES.crystalCyan)
      : mix(CAVES.rockDark, y > 0.55 ? CAVES.rockWarm : CAVES.rockMid, (k % 3) * 0.35 + y * 0.25));
  closeTop(s, top, [0, 1.04, 0], CAVES.crystalViolet);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * 6.28 + r() * 0.4, d = 0.76 + r() * 0.16, h = 0.05 + r() * 0.07;
    frustum(s, [Math.cos(ang) * d, 0, Math.sin(ang) * d], [Math.cos(ang) * (d + 0.08), h, Math.sin(ang) * (d + 0.08)], 0.22, 0.14, 5,
      i % 2 ? CAVES.rockMid : CAVES.crystalGold, { tip: { h: h * 0.4, color: CAVES.rockWarm } });
  }
  return s.build();
}

/** Downward-pointing stalactite hazard (y from 0 down to -1) matching the inverted collision cone. */
function stalactiteSpire(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const levels = [0, -0.15, -0.34, -0.56, -0.78, -1];
  const tipRing = lathe(s, r, levels, 6, 0.09, (y, k, lvl) => {
    const f = Math.abs(y);
    return hash3(k * 0.51 + seed, lvl * 0.41, f) > 0.8 && f > 0.25
      ? (k % 2 ? CAVES.crystalCyan : CAVES.crystalViolet)
      : mix(CAVES.rockDark, f > 0.55 ? CAVES.rockWarm : CAVES.rockMid, (k % 3) * 0.35 + f * 0.25);
  }, (y) => 1 - 0.85 * Math.abs(y));
  for (let k = 0; k < tipRing.length; k++) {
    s.tri(tipRing[k], tipRing[(k + 1) % tipRing.length], [0, -1.04, 0], CAVES.crystalCyan, [0, -0.82, 0]);
  }
  // Flared rocky ceiling anchor collar at y = 0
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * 6.28 + r() * 0.4, d = 0.78 + r() * 0.15, h = 0.06 + r() * 0.08;
    frustum(s, [Math.cos(ang) * d, 0.02, Math.sin(ang) * d], [Math.cos(ang) * (d + 0.06), -h, Math.sin(ang) * (d + 0.06)], 0.24, 0.12, 5,
      CAVES.rockMid, { tip: { h: h * 0.35, color: CAVES.rockWarm } });
  }
  return s.build();
}

/** The root of a stalactite: a rib of the cavern's roof coming down to it, wider the higher it goes. */
function caveHanger(): THREE.BufferGeometry {
  const s = new Soup();
  frustum(s, [0, -0.01, 0], [0, 1, 0], 0.34, 0.66, 6, (k) => mix(CAVES.rockDark, CAVES.rockMid, (k % 3) * 0.3), { radii: [1, 0.8, 1.1, 0.9, 1.05, 0.85] });
  return s.build();
}

// ───────────────────────── Jungle ─────────────────────────

/** The lianas a clump of the canopy hangs by, going up into the trees. */
function jungleHanger(): THREE.BufferGeometry {
  const s = new Soup();
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.4, d = 0.3;
    frustum(s, [Math.cos(a) * d, -0.01, Math.sin(a) * d], [Math.cos(a + 0.6) * d * 0.5, 1, Math.sin(a + 0.6) * d * 0.5], 0.07, 0.05, 4, i % 2 ? JUNGLE.vine : JUNGLE.vineDark);
  }
  return s.build();
}

const JUNGLE = {
  bark: rgb(0x5c3e26), barkDark: rgb(0x3a2516), vine: rgb(0x3b6e29), vineDark: rgb(0x23471a),
  leafDeep: rgb(0x285c24), leafMid: rgb(0x4e8c2c), leafSun: rgb(0x98cc38), leafGold: rgb(0xc4d448),
  flower: rgb(0xff7838), rock: rgb(0x7c7a6c), rockDark: rgb(0x484b41), liana: rgb(0x9a7a46),
};

/** Broad tropical drooping leaf blade radiating outward & downward from `(x, y, z)`. */
function tropicalLeaf(s: Soup, x: number, y: number, z: number, ang: number, len: number, w: number, droop: number, col: RGB): void {
  const dx = Math.cos(ang), dz = Math.sin(ang);
  const px = -dz, pz = dx;
  const base: V3 = [x, y, z];
  const midL: V3 = [x + dx * len * 0.48 + px * w, y - droop * 0.28, z + dz * len * 0.48 + pz * w];
  const midR: V3 = [x + dx * len * 0.48 - px * w, y - droop * 0.28, z + dz * len * 0.48 - pz * w];
  const midC: V3 = [x + dx * len * 0.5, y - droop * 0.15, z + dz * len * 0.5];
  const tip: V3 = [x + dx * len, y - droop, z + dz * len];
  const dark = mix(col, [0, 0, 0], 0.24);
  s.sheet(base, midL, midC, col);
  s.sheet(midC, midL, tip, col);
  s.sheet(base, midC, midR, dark);
  s.sheet(midC, tip, midR, dark);
}

/**
 * A broad jungle tree: a leaning trunk that forks into limbs, a clump of leaves on the end of each
 * and one over the middle, so the crown is a heap of foliage with its branches showing under it.
 * `rich` is the tree seen alone: more limbs, a finer top, and lianas let down from the crown.
 */
function canopyTree(s: Soup, r: () => number, x: number, y: number, z: number, h: number, rad: number, seed: number, rich: boolean): void {
  const leanX = (r() - 0.5) * rad * 0.35, leanZ = (r() - 0.5) * rad * 0.35;
  const knee: V3 = [x + leanX * 0.7, y + h * 0.26, z + leanZ * 0.7];
  const fork: V3 = [x + leanX, y + h * 0.5, z + leanZ];
  const half = mix(JUNGLE.barkDark, JUNGLE.bark, 0.5);
  frustum(s, [x, y - 0.02, z], knee, rad * 0.2, rad * 0.14, 6, (k) => (k % 2 ? JUNGLE.barkDark : half));
  frustum(s, knee, fork, rad * 0.14, rad * 0.11, 6, (k) => (k % 2 ? JUNGLE.bark : half));
  const clump = (c: V3, cr: number, detail: 0 | 1, n: number): void => {
    const tone = mix(mix(JUNGLE.leafMid, JUNGLE.leafSun, r() * 0.9), JUNGLE.leafGold, 0.22);
    blob(s, c, [cr, cr * 0.52, cr], detail, seed + n * 11, 0.2, (ny) => (ny < -0.25 ? JUNGLE.leafDeep : mix(JUNGLE.leafDeep, tone, ny * 0.5 + 0.5)));
  };
  const limbs = rich ? 5 : 3;
  for (let i = 0; i < limbs; i++) {
    const ang = (i / limbs) * 6.28 + r() * 0.7;
    const out = rad * (0.5 + r() * 0.16), up = h * (0.16 + r() * 0.08);
    const tip: V3 = [fork[0] + Math.cos(ang) * out, fork[1] + up, fork[2] + Math.sin(ang) * out];
    frustum(s, fork, tip, rad * 0.075, rad * 0.04, 4, i % 2 ? JUNGLE.bark : JUNGLE.barkDark);
    const cr = rad * (0.36 + r() * 0.1);
    clump([tip[0], tip[1] + cr * 0.3, tip[2]], cr, 0, i + 1);
    if (rich && i % 2 === 0) {
      // A liana let down from under the clump, with a leaf where it ends.
      const lx = tip[0] + Math.cos(ang + 1.2) * cr * 0.4, lz = tip[2] + Math.sin(ang + 1.2) * cr * 0.4;
      const midY = tip[1] - h * (0.16 + r() * 0.06), endY = midY - h * (0.12 + r() * 0.1);
      const bend: V3 = [lx + (r() - 0.5) * rad * 0.08, midY, lz + (r() - 0.5) * rad * 0.08];
      frustum(s, [lx, tip[1], lz], bend, rad * 0.02, rad * 0.016, 3, JUNGLE.vineDark);
      frustum(s, bend, [lx, endY, lz], rad * 0.016, rad * 0.01, 3, JUNGLE.vine);
      tropicalLeaf(s, lx, endY + 0.01, lz, ang, rad * 0.17, rad * 0.06, 0.06, JUNGLE.leafSun);
      tropicalLeaf(s, bend[0], bend[1], bend[2], ang + 2.4, rad * 0.15, rad * 0.055, 0.05, JUNGLE.leafMid);
    }
  }
  clump([fork[0], fork[1] + h * 0.3, fork[2]], rad * (rich ? 0.56 : 0.5), rich ? 1 : 0, 0);
}

/** Hanging vine curtain descending from y = 0 down to y = -1 (overhead jungle canopy + leafy creepers). */
function hangingVineCurtain(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  // Overarching mossy vine bough & layered foliage crown at y = 0
  frustum(s, [-0.72, -0.04, -0.15], [0.72, -0.08, 0.18], 0.1, 0.075, 5, JUNGLE.vineDark);
  for (let i = 0; i < 3; i++) {
    const bx = (i - 1) * 0.42, bz = (r() - 0.5) * 0.3;
    const tone = mix(JUNGLE.leafMid, JUNGLE.leafSun, r());
    blob(s, [bx, -0.08, bz], [0.44 + r() * 0.14, 0.14 + r() * 0.05, 0.42 + r() * 0.12], 0, seed + i * 13, 0.18,
      (ny) => mix(JUNGLE.leafDeep, tone, ny * 0.5 + 0.5));
  }
  // 7 cascading leafy hanging vines dropping downward
  const vines = 7;
  for (let i = 0; i < vines; i++) {
    const ang = (i / vines) * 6.28 + r() * 0.5;
    const d = i === 0 ? 0.08 : 0.24 + r() * 0.56;
    const sx = Math.cos(ang) * d, sz = Math.sin(ang) * d;
    const totalLen = i === 0 ? 0.96 : 0.5 + r() * 0.48;
    const segs = 4;
    let px = sx, py = -0.06, pz = sz;
    for (let k = 0; k < segs; k++) {
      const t1 = (k + 1) / segs;
      const nx = sx + Math.sin(t1 * 4.5 + i) * 0.09;
      const ny = -0.06 - totalLen * t1;
      const nz = sz + Math.cos(t1 * 4.0 + i) * 0.09;
      const rad = 0.036 * (1 - t1 * 0.65);
      frustum(s, [px, py, pz], [nx, ny, nz], rad, rad * 0.72, 4, k % 2 ? JUNGLE.vine : JUNGLE.vineDark);
      // Paired hanging tropical leaves sprouting along each vine segment
      const leafCol = mix(JUNGLE.leafMid, JUNGLE.leafSun, t1 * 0.75 + r() * 0.25);
      tropicalLeaf(s, nx, ny + 0.02, nz, ang + k * 1.6, 0.16 + (1 - t1) * 0.08, 0.065, 0.11, leafCol);
      if (k < segs - 1) {
        tropicalLeaf(s, nx, ny + 0.02, nz, ang + k * 1.6 + Math.PI, 0.14, 0.055, 0.1, JUNGLE.leafDeep);
      }
      px = nx; py = ny; pz = nz;
    }
  }
  return s.build();
}

/** Lush hanging canopy chandelier (flat umbrella foliage crown + hanging ferns, aerial roots & tropical blooms). */
function canopyChandelier(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  // Broad multi-lobed flat canopy dome at y = 0..-0.22
  blob(s, [0, -0.08, 0], [0.88, 0.18, 0.84], 1, seed, 0.18, (ny) => mix(JUNGLE.leafDeep, JUNGLE.leafSun, ny * 0.5 + 0.5));
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * 6.28 + r() * 0.7;
    const cx = Math.cos(ang) * 0.5, cz = Math.sin(ang) * 0.5;
    blob(s, [cx, -0.14, cz], [0.4, 0.13, 0.38], 0, seed + i * 19, 0.2, (ny) => mix(JUNGLE.leafMid, JUNGLE.leafGold, ny * 0.5 + 0.5));
  }
  // Radiating hanging fern fronds around the underside rim
  const fronds = 10;
  for (let i = 0; i < fronds; i++) {
    const ang = (i / fronds) * 6.28 + r() * 0.3;
    const d = 0.25 + r() * 0.32;
    const col = i % 3 === 0 ? JUNGLE.leafSun : JUNGLE.leafMid;
    tropicalLeaf(s, Math.cos(ang) * d, -0.18, Math.sin(ang) * d, ang, 0.42 + r() * 0.16, 0.11, 0.34 + r() * 0.14, col);
  }
  // Central drooping hanging vine & exotic blossom tendrils reaching y = -0.96
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * 6.28 + r() * 0.6;
    const d = i === 0 ? 0 : 0.2 + r() * 0.28;
    const len = i === 0 ? 0.94 : 0.54 + r() * 0.36;
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    frustum(s, [x, -0.14, z], [x * 0.8, -len, z * 0.8], 0.042, 0.012, 5, i % 2 === 0 ? JUNGLE.vine : JUNGLE.vineDark);
    if (i % 2 === 0) {
      blob(s, [x * 0.8, -len, z * 0.8], [0.065, 0.09, 0.065], 0, seed + i * 7, 0.18, () => JUNGLE.flower);
    }
  }
  return s.build();
}

/** Swooping draped liana arches hanging between upper jungle branches (y = 0..-1). */
function drapingLianaArch(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  // Two opposing upper canopy clumps
  for (const side of [-1, 1] as const) {
    blob(s, [side * 0.62, -0.08, 0], [0.36, 0.15, 0.36], 0, seed + side * 17, 0.2,
      (ny) => mix(JUNGLE.leafDeep, JUNGLE.leafSun, ny * 0.5 + 0.5));
  }
  // 3 catenary liana ropes swooping low between the two canopy clumps
  for (let v = 0; v < 3; v++) {
    const sag = 0.48 + v * 0.2;
    const zOff = (v - 1) * 0.26;
    const segs = 6;
    let prev: V3 | null = null;
    for (let k = 0; k <= segs; k++) {
      const u = k / segs;
      const x = -0.66 + u * 1.32;
      const y = -0.08 - Math.sin(u * Math.PI) * sag;
      const z = zOff + Math.sin(u * Math.PI * 2 + v) * 0.08;
      const cur: V3 = [x, y, z];
      if (prev) {
        frustum(s, prev, cur, 0.028, 0.024, 4, v === 1 ? JUNGLE.vine : JUNGLE.vineDark);
        if (k > 1 && k < segs) {
          // Small hanging moss/leaf streamers dropping off the swooping liana
          const drop = 0.18 + r() * 0.22;
          frustum(s, cur, [x, y - drop, z], 0.016, 0.005, 3, JUNGLE.vine);
          tropicalLeaf(s, x, y - drop * 0.5, z, r() * 6.28, 0.15, 0.055, 0.11, mix(JUNGLE.leafMid, JUNGLE.leafSun, r()));
        }
      }
      prev = cur;
    }
  }
  return s.build();
}

function jungleCliffBluff(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const peaks: Peak[] = [
    { x: -0.1, z: 0.04, h: 0.62, w: 0.88, p: 0.65 },
    { x: 0.38, z: -0.22, h: 0.44, w: 0.55, p: 0.7 },
  ];
  const surface = massif(s, {
    seed, radii: ringRadii(5, 0.72), segs: 10, peaks, lobe: 0.25, rough: 0.18,
    color: (y, ny, _rad, _ang, rnd) => (ny > 0.72 && y > 0.14 ? mix(JUNGLE.leafDeep, JUNGLE.leafMid, rnd) : mix(JUNGLE.rockDark, JUNGLE.rock, ny * 0.7 + rnd * 0.3)),
  });
  canopyTree(s, r, -0.1, surface(-0.1, 0.04) * 0.86, 0.04, 0.44, 0.36, seed + 5, false);
  canopyTree(s, r, 0.38, surface(0.38, -0.22) * 0.86, -0.22, 0.36, 0.28, seed + 17, false);
  return s.build();
}

/**
 * The jungle's big tree, standing on its own: a low mound of moss, the thin tall fins of root a
 * rainforest tree stands on, the broad crown with its lianas, and ferns at its foot.
 */
function buttressTree(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const moss = mix(JUNGLE.leafDeep, JUNGLE.barkDark, 0.35);
  frustum(s, [0, 0, 0], [0, 0.07, 0], 0.86, 0.42, 9, (k) => mix(moss, JUNGLE.leafDeep, (k % 3) * 0.4), { capTop: mix(JUNGLE.leafDeep, JUNGLE.leafMid, 0.3), radii: outline(r, 9, 0.16) });
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * 6.28 + r() * 0.5, c = Math.cos(ang), n = Math.sin(ang), reach = 0.44 + r() * 0.12;
    const top: V3 = [c * 0.09, 0.3 + r() * 0.08, n * 0.09], foot: V3 = [c * reach, 0.04, n * reach];
    const left: V3 = [c * 0.1 - n * 0.1, 0.05, n * 0.1 + c * 0.1], right: V3 = [c * 0.1 + n * 0.1, 0.05, n * 0.1 - c * 0.1];
    const under: V3 = [c * 0.2, -0.1, n * 0.2];
    s.tri(top, left, foot, JUNGLE.bark, under);
    s.tri(top, foot, right, JUNGLE.barkDark, under);
  }
  canopyTree(s, r, 0, 0.04, 0, 0.94, 0.66, seed, true);
  for (let f = 0; f < 2; f++) {
    const at = 1.3 + f * 2.7 + r(), fx = Math.cos(at) * 0.58, fz = Math.sin(at) * 0.58;
    for (let i = 0; i < 5; i++) {
      tropicalLeaf(s, fx, 0.05, fz, (i / 5) * 6.28 + r() * 0.5, 0.2 + r() * 0.08, 0.06, -(0.07 + r() * 0.06), i % 2 ? JUNGLE.leafSun : JUNGLE.leafMid);
    }
  }
  return s.build();
}

function jungleFernMound(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  boulder(s, r, 0, 0, 0, 0.52, JUNGLE.rock, JUNGLE.rockDark, 0.55);
  boulder(s, r, 0.45, 0, -0.25, 0.32, JUNGLE.rock, JUNGLE.rockDark, 0.5);
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * 6.28 + r() * 0.4;
    const col = mix(JUNGLE.leafMid, JUNGLE.leafSun, r());
    tropicalLeaf(s, Math.cos(ang) * 0.18, 0.22, Math.sin(ang) * 0.18, ang, 0.55 + r() * 0.25, 0.16, -0.18, col);
  }
  return s.build();
}

function jungleScatter(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  boulder(s, r, 0, 0, 0, 0.32, JUNGLE.rock, JUNGLE.rockDark, 1.3);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * 6.28 + r() * 0.5;
    tropicalLeaf(s, 0.1, 0.25, 0.1, ang, 0.62, 0.2, -0.45, i % 2 ? JUNGLE.leafSun : JUNGLE.leafMid);
  }
  frustum(s, [-0.6, 0.14, 0.25], [0.2, 0.16, 0.58], 0.12, 0.1, 5, JUNGLE.barkDark, { capTop: JUNGLE.bark });
  return s.build();
}

/**
 * A stem that hangs or climbs: a tube whose rings lie flat at each height. These models are stretched
 * many times taller than wide, so a ring set square to the stem's own run would come out sheared.
 */
function hangingStem(s: Soup, at: (y: number) => [number, number], girth: (y: number) => number, levels: readonly number[], n: number, color: (k: number, lvl: number) => RGB): void {
  const rows: V3[][] = levels.map((y, i) => {
    const [cx, cz] = at(y), g = girth(y);
    const row: V3[] = [];
    for (let k = 0; k < n; k++) {
      const ang = ((k + (i % 2 ? 0.5 : 0)) / n) * Math.PI * 2;
      row.push([cx + Math.cos(ang) * g, y, cz + Math.sin(ang) * g]);
    }
    return row;
  });
  const mid = (i: number): V3 => {
    const [ax, az] = at(levels[i]), [bx, bz] = at(levels[i + 1]);
    return [(ax + bx) / 2, (levels[i] + levels[i + 1]) / 2, (az + bz) / 2];
  };
  for (let i = 0; i < rows.length - 1; i++) {
    const up = rows[i], down = rows[i + 1], ref = mid(i);
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      if (i % 2 === 0) { s.tri(up[k], up[k1], down[k], color(k * 2, i), ref); s.tri(up[k1], down[k1], down[k], color(k * 2 + 1, i), ref); }
      else { s.tri(down[k], down[k1], up[k], color(k * 2, i), ref); s.tri(up[k], down[k1], up[k1], color(k * 2 + 1, i), ref); }
    }
  }
  const end = levels[levels.length - 1], last = rows[rows.length - 1], [ex, ez] = at(end), on = end > levels[0] ? 1 : -1;
  for (let k = 0; k < n; k++) s.tri(last[k], last[(k + 1) % n], [ex, end + on * 0.012, ez], color(k, levels.length), [ex, end - on * 0.05, ez]);
}

/**
 * Lianas hanging in a braid (y = 0..-1), within the inverted collision cone: three woody stems that
 * wind round one another and thin towards the tip, with gaps between them, single leaves at their
 * joints and a tendril or two hanging free. Stems first, leaves second: it must read as rope, not as a bush.
 */
function hangingJungleVine(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const cone = (y: number): number => 1 - 0.85 * Math.abs(y);
  const N = 14, turns = 1.7 + r() * 0.6;
  const leafTone = [JUNGLE.leafMid, JUNGLE.leafSun, JUNGLE.leafDeep];
  for (let i = 0; i < 3; i++) {
    const levels = Array.from({ length: N + 1 }, (_, j) => -(j / N) * (i === 2 ? 0.86 : 1));
    const thick = [1, 0.84, 0.66][i], phase = 0.4 + i * 2.094, sway = r() * 6.28;
    const at = (y: number): [number, number] => {
      const f = Math.abs(y), ang = phase + f * turns * 6.28, d = cone(y) * 0.52 * (1 + Math.sin(f * 9 + sway) * 0.14);
      return [Math.cos(ang) * d, Math.sin(ang) * d];
    };
    // Thin where it comes down from what it hangs by, full a little lower.
    const girth = (y: number): number => cone(y) * 0.29 * thick * Math.min(1, 0.42 + Math.abs(y) * 10);
    const wood = i === 1 ? mix(JUNGLE.vine, JUNGLE.bark, 0.35) : mix(JUNGLE.bark, JUNGLE.vineDark, 0.3);
    hangingStem(s, at, girth, levels, i ? 4 : 5, (k, lvl) => mix(wood, JUNGLE.barkDark, ((k + lvl) % 3) * 0.24));
    // A leaf at a joint, turned out from the braid and hanging.
    for (let j = 2 + i; j < N - 1; j += 3) {
      const y = levels[j], [cx, cz] = at(y), g = girth(y);
      const out = Math.atan2(cz, cx) + (r() - 0.5) * 0.9;
      const x = cx + Math.cos(out) * g * 0.8, z = cz + Math.sin(out) * g * 0.8;
      tropicalLeaf(s, x, y, z, out, 0.34 + r() * 0.2, 0.15 + r() * 0.05, 0.02 + r() * 0.014, leafTone[(i + j) % 3]);
      if (r() > 0.55) tropicalLeaf(s, x, y - 0.004, z, out + 1.9 + r(), 0.26, 0.12, 0.024, JUNGLE.leafDeep);
    }
    // A tendril let go of the braid, ending in a leaf.
    if (i < 2) {
      const y0 = -(0.22 + i * 0.26 + r() * 0.08), [cx, cz] = at(y0), out = Math.atan2(cz, cx), d0 = Math.hypot(cx, cz) + girth(y0);
      const len = 0.13 + r() * 0.07;
      const hang = (y: number): [number, number] => {
        const f = (y0 - y) / len, d = d0 + Math.sin(f * 2.2) * 0.12;
        return [Math.cos(out + f * 0.5) * d, Math.sin(out + f * 0.5) * d];
      };
      hangingStem(s, hang, () => 0.035, [0, 0.33, 0.66, 1].map((f) => y0 - f * len), 3, (k) => (k % 2 ? JUNGLE.vine : JUNGLE.vineDark));
      const [tx, tz] = hang(y0 - len);
      tropicalLeaf(s, tx, y0 - len, tz, out, 0.24, 0.11, 0.022, JUNGLE.leafSun);
      tropicalLeaf(s, tx, y0 - len, tz, out + 2.6, 0.2, 0.1, 0.02, JUNGLE.leafMid);
    }
  }
  // Leaves where the braid comes out of the canopy, and a last few at its tip.
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * 6.28 + r() * 0.5;
    tropicalLeaf(s, Math.cos(ang) * 0.3, -0.008, Math.sin(ang) * 0.3, ang, 0.7 + r() * 0.25, 0.24, 0.022 + r() * 0.012, leafTone[i % 3]);
  }
  for (let i = 0; i < 3; i++) tropicalLeaf(s, 0, -0.985, 0, i * 2.1 + r(), 0.26, 0.1, 0.04, i ? JUNGLE.leafSun : JUNGLE.leafMid);
  return s.build();
}

/** A rope of liana from one hold to another, in the world's own units. */
export interface RopeSpan { from: V3; to: V3; sag: number; girth: number; seed: number }
/** Where a rope hangs at `t` along it: a line from hold to hold, let down by `sag` in the middle. */
export function ropePoint(span: RopeSpan, t: number): V3 {
  const { from: a, to: b } = span;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - span.sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
}
/** How far below a rope its leaves and loose ends hang (u). */
export const ROPE_FRINGE = 16;

/**
 * Lianas strung across the canopy like slack ropes, all of a level's in one mesh: a woody line that
 * sags from hold to hold, a leaf here and there along it, and a loose end or two hanging down.
 */
function jungleRopes(spans: readonly RopeSpan[]): THREE.BufferGeometry {
  const s = new Soup();
  const N = 10, SIDES = 4;
  for (const span of spans) {
    const r = rng(span.seed);
    const hx = span.to[0] - span.from[0], hz = span.to[2] - span.from[2], hl = Math.hypot(hx, hz) || 1;
    const side: V3 = [hz / hl, 0, -hx / hl], heading = Math.atan2(hz, hx);
    const pts = Array.from({ length: N + 1 }, (_, k) => ropePoint(span, k / N));
    const rows: V3[][] = pts.map((pt, k) => {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(N, k + 1)];
      const tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2], tl = Math.hypot(tx, ty, tz) || 1;
      // Square to the rope's run: `side` lies level, `up` is what is left.
      const up: V3 = [(side[1] * tz - side[2] * ty) / tl, (side[2] * tx - side[0] * tz) / tl, (side[0] * ty - side[1] * tx) / tl];
      const g = span.girth * (0.9 + 0.2 * Math.sin(k * 1.7 + span.seed));
      return Array.from({ length: SIDES }, (_, q): V3 => {
        const ang = ((q + (k % 2 ? 0.5 : 0)) / SIDES) * Math.PI * 2, c = Math.cos(ang) * g, v = Math.sin(ang) * g;
        return [pt[0] + side[0] * c + up[0] * v, pt[1] + up[1] * v, pt[2] + side[2] * c + up[2] * v];
      });
    });
    // Paler than the trunks: a rope is a thin line against dark leaves, and has to be seen from afar.
    const wood = mix(JUNGLE.liana, JUNGLE.vine, r() * 0.3);
    for (let k = 0; k < N; k++) {
      const a = rows[k], b = rows[k + 1];
      const ref: V3 = [(pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2, (pts[k][2] + pts[k + 1][2]) / 2];
      for (let q = 0; q < SIDES; q++) {
        const q1 = (q + 1) % SIDES, tone = mix(wood, JUNGLE.bark, ((q + k) % 3) * 0.22);
        if (k % 2 === 0) { s.tri(a[q], a[q1], b[q], tone, ref); s.tri(a[q1], b[q1], b[q], tone, ref); }
        else { s.tri(b[q], b[q1], a[q], tone, ref); s.tri(a[q], b[q1], a[q1], tone, ref); }
      }
    }
    for (let k = 1; k < N; k++) {
      const [x, y, z] = pts[k], pick = r();
      if (pick < 0.42) {
        // A pair of leaves hanging off the rope, one to each side.
        const tone = pick < 0.2 ? JUNGLE.leafSun : JUNGLE.leafMid;
        tropicalLeaf(s, x, y - span.girth * 0.6, z, heading + 1.57 + (r() - 0.5), 3 + r() * 1.6, 1.1, 2.6 + r() * 1.6, tone);
        tropicalLeaf(s, x, y - span.girth * 0.6, z, heading - 1.57 + (r() - 0.5), 2.6 + r() * 1.4, 1, 2.8 + r() * 1.4, JUNGLE.leafDeep);
      } else if (pick > 0.8) {
        // A loose end hanging straight down, with a leaf at its tip.
        const len = 5 + r() * (ROPE_FRINGE - 9), g = span.girth * 0.42;
        const from: V3 = [x, y, z], to: V3 = [x + (r() - 0.5) * 1.6, y - len, z + (r() - 0.5) * 1.6];
        for (let q = 0; q < 3; q++) {
          const a0 = (q / 3) * 6.28, a1 = ((q + 1) / 3) * 6.28;
          const p0: V3 = [from[0] + Math.cos(a0) * g, from[1], from[2] + Math.sin(a0) * g], p1: V3 = [from[0] + Math.cos(a1) * g, from[1], from[2] + Math.sin(a1) * g];
          s.tri(p0, p1, to, q % 2 ? JUNGLE.vine : JUNGLE.vineDark, [from[0], from[1] - len / 2, from[2]]);
        }
        tropicalLeaf(s, to[0], to[1] + 0.6, to[2], r() * 6.28, 2.6, 1, 2.6, JUNGLE.leafSun);
      }
    }
  }
  const g = s.build();
  g.userData.shared = false; // a level's own: it goes when the level does
  return g;
}

/** Floor-anchored jungle trunk hazard (y = 0..1) matching the collision cone. */
/** How far from the axis what grows on the jungle trunk may reach, in trunk radii: the redwood's reach. */
export const TRUNK_CROWN = 1.45;
/**
 * The head of a trunk, a model of its own measured in one unit every way (a trunk is stretched many
 * times taller than wide, and a crown must not be): the ball it lies in, by its middle's height over
 * the trunk's top and its radius, how far below the top its limbs start, and how high it goes.
 */
export const TRUNK_HEAD = { middle: 2.3, reach: 3, foot: -1.2, top: 4.2 };

/**
 * Floor-anchored jungle trunk hazard (y = 0..1) matching the collision cone: one of the tall trees
 * of a rainforest, without its head (`jungleTrunkHead`). A straight trunk on root fins and a short
 * branch or two on the way up. Only the trunk is solid, so the rest keeps within TRUNK_CROWN.
 */
function jungleTrunkSpire(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  const top = lathe(s, r, [0, 0.18, 0.38, 0.6, 0.82, 1], 7, 0.08, (y, k) =>
    mix(JUNGLE.barkDark, JUNGLE.bark, y * 0.45 + (k % 2) * 0.25));
  closeTop(s, top, [0, 1.02, 0], JUNGLE.bark);
  const bark = (k: number, lvl: number): RGB => mix(JUNGLE.barkDark, JUNGLE.bark, ((k + lvl) % 3) * 0.3);
  // Root fins the trunk stands on.
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * 6.28 + r() * 0.5, c = Math.cos(ang), n = Math.sin(ang), reach = TRUNK_CROWN - 0.05 - r() * 0.2;
    const up: V3 = [c * 0.8, 0.07 + r() * 0.04, n * 0.8], foot: V3 = [c * reach, 0.002, n * reach];
    const left: V3 = [c * 0.92 - n * 0.24, 0.002, n * 0.92 + c * 0.24], right: V3 = [c * 0.92 + n * 0.24, 0.002, n * 0.92 - c * 0.24];
    s.tri(up, left, foot, JUNGLE.bark, [c * 0.9, -0.05, n * 0.9]);
    s.tri(up, foot, right, JUNGLE.barkDark, [c * 0.9, -0.05, n * 0.9]);
  }
  // A short branch or two off the side of the trunk, a few leaves on each.
  for (let i = 0; i < 2; i++) {
    const y0 = 0.52 + i * 0.2 + r() * 0.05, ang = seed + i * 2.6 + r() * 0.6, rise = 0.04;
    const from = (1 - 0.85 * y0) * 0.8, to = 0.98;
    const at = (y: number): [number, number] => {
      const d = from + (to - from) * ((y - y0) / rise) ** 0.8;
      return [Math.cos(ang) * d, Math.sin(ang) * d];
    };
    hangingStem(s, at, (y) => 0.13 - 0.07 * ((y - y0) / rise), [0, 0.35, 0.7, 1].map((f) => y0 + f * rise), 4, bark);
    for (let k = 0; k < 4; k++) {
      tropicalLeaf(s, Math.cos(ang) * to, y0 + rise, Math.sin(ang) * to, ang + (k - 1.5) * 1.1, 0.4, 0.16, 0.006 * (k % 2 ? 1 : -1), k % 2 ? JUNGLE.leafSun : JUNGLE.leafMid);
    }
  }
  return s.build();
}

/**
 * The head of a jungle trunk, from the trunk's top (y = 0) up, one unit being the trunk's radius:
 * limbs that fan up and out of the trunk, a round clump of leaves on the end of each, smaller ones
 * between them and one over the middle, heaped into one crown. Not solid.
 */
function jungleTrunkHead(seed: number): THREE.BufferGeometry {
  const s = new Soup(), r = rng(seed);
  let clumps = 0;
  /** A round clump of leaves: sunlit and yellowing on top, deep green underneath. */
  const clump = (x: number, y: number, z: number, wide: number, tall: number, detail: 0 | 1): void => {
    const tone = mix(mix(JUNGLE.leafMid, JUNGLE.leafSun, 0.4 + r() * 0.6), JUNGLE.leafGold, 0.15 + r() * 0.3);
    blob(s, [x, y, z], [wide, tall, wide], detail, seed + ++clumps * 7, 0.16, (ny) => (ny < -0.2 ? JUNGLE.leafDeep : mix(JUNGLE.leafDeep, tone, ny * 0.5 + 0.5)));
  };
  const bark = (k: number): RGB => mix(JUNGLE.barkDark, JUNGLE.bark, (k % 3) * 0.3);
  const LIMBS = 6, foot: V3 = [0, TRUNK_HEAD.foot, 0];
  for (let i = 0; i < LIMBS; i++) {
    const ang = 0.4 + (i / LIMBS) * 6.28 + r() * 0.4, out = 1.25 + r() * 0.4, y1 = 1.5 + r() * 0.5;
    const c = Math.cos(ang), n = Math.sin(ang);
    const bend: V3 = [c * out * 0.42, (TRUNK_HEAD.foot + y1) * 0.5 - 0.1, n * out * 0.42], tip: V3 = [c * out, y1, n * out];
    frustum(s, foot, bend, 0.17, 0.12, 4, bark);
    frustum(s, bend, tip, 0.12, 0.06, 4, bark);
    clump(tip[0], y1 + 0.3, tip[2], 0.92, 0.6, 0);
    if (i % 2 === 0) clump(Math.cos(ang + 0.52) * out * 0.5, y1 + 0.75, Math.sin(ang + 0.52) * out * 0.5, 0.82, 0.55, 0);
  }
  frustum(s, foot, [0.1, 2.5, 0], 0.18, 0.07, 4, bark);
  clump(0.1, 3.05, 0, 1.3, 0.85, 1);
  return s.build();
}

// ───────────────────────── Catalogue ─────────────────────────

export interface PropModel {
  geometry: THREE.BufferGeometry;
  /** Share of the prop's radius the model uses. */
  spread: number;
  /** Allowed height as a multiple of the scaled radius; the prop's own height is clamped into it. */
  aspect: readonly [number, number];
  /** Props whose `variant` is below this pick the model (models are listed in rising order). */
  upTo: number;
}

export interface WorldKit {
  props: PropModel[];
  /** Optional overhead hanging models (y in [0, -1]) for worlds with ceilings or hanging canopies. */
  ceilingProps?: PropModel[];
  /** Low clutter spread on the ground near the course; real units tall, scaled in X/Z only. */
  scatter: THREE.BufferGeometry;
  obstacles: THREE.BufferGeometry[];
  /** Optional hanging obstacle models (y in [0, -1]) for stalactites / hanging jungle vines. */
  hangingObstacles?: THREE.BufferGeometry[];
  /**
   * What a hanging thing hangs by, from its top (y = 0) up out of sight (y = 1), as wide as the thing
   * is across (radius 1): nothing in a world hangs in the air from nothing.
   */
  hanger?: THREE.BufferGeometry;
  /** How wide the hanger over a hanging obstacle is, in the obstacle's radii (0.8 when not given). */
  hangerOver?: number;
  /** How wide the hanger gets on its way up, in the radius it is given (`HANGER.girth` when not given). */
  hangerGirth?: number;
  /** Heads for the obstacles that stand, set on their tops where no car's way passes (see TRUNK_HEAD). */
  heads?: THREE.BufferGeometry[];
  /** Ropes strung from one hanging thing to another, a level's in one mesh. */
  ropes?: (spans: readonly RopeSpan[]) => THREE.BufferGeometry;
  /** The pieces the islets beside the course are put together from, where each is made in its place (rings-isles.ts). */
  isles?: Isles;
  material: THREE.Material;
}

function sceneryMaterial(mapId: RingsMapId): THREE.Material {
  const mat = gradedByMap(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  if (mapId === 'ice') { mat.emissive.setHex(0x0a2a40); mat.emissiveIntensity = 0.5; }
  if (mapId === 'fire') {
    // Lava-coloured faces glow on their own, so rock and lava share one material and one draw call.
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += vColor.rgb * smoothstep( 0.55, 0.85, vColor.r ) * 1.5;',
      );
    };
    mat.customProgramCacheKey = () => 'rings-lava-glow';
  }
  if (mapId === 'caves') {
    // Saturated bioluminescent crystals and glowing mushroom caps self-illuminate while cavern stone stays matte.
    mat.emissive.setHex(0x110c21);
    mat.emissiveIntensity = 0.45;
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\tfloat _cMax = max( vColor.r, max( vColor.g, vColor.b ) );\n\tfloat _cMin = min( vColor.r, min( vColor.g, vColor.b ) );\n\ttotalEmissiveRadiance += vColor.rgb * smoothstep( 0.30, 0.62, _cMax - _cMin ) * 1.05;',
      );
    };
    mat.customProgramCacheKey = () => 'rings-cave-glow';
  }
  if (mapId === 'jungle') {
    mat.emissive.setHex(0x0c1a0a);
    mat.emissiveIntensity = 0.35;
  }
  mat.userData.shared = true;
  return mat;
}

const BUILDERS: Record<RingsMapId, () => Omit<WorldKit, 'material'>> = {
  ice: () => ({
    props: [
      { geometry: iceMountain(11), spread: 1, aspect: [1.3, 2.4], upTo: 0.3 },
      { geometry: iceMountain(29), spread: 1, aspect: [1.1, 2], upTo: 0.52 },
      { geometry: iceBerg(5), spread: 0.9, aspect: [0.6, 0.95], upTo: 0.8 },
      { geometry: iceCrystals(17), spread: 0.8, aspect: [1, 1.9], upTo: 1.01 },
    ],
    scatter: iceScatter(3),
    obstacles: [iceSpire(7), iceSpire(23)],
  }),
  forest: () => ({
    props: [
      { geometry: pineGrove(4, 4), spread: 1, aspect: [1.1, 1.7], upTo: 0.32 },
      { geometry: pineGrove(19, 4), spread: 0.9, aspect: [1.2, 1.9], upTo: 0.56 },
      { geometry: broadleafGrove(8), spread: 1, aspect: [0.8, 1.15], upTo: 0.8 },
      { geometry: forestOutcrop(13), spread: 1, aspect: [0.9, 1.4], upTo: 1.01 },
    ],
    scatter: forestScatter(6),
    obstacles: [redwood(2), redwood(31)],
  }),
  fire: () => ({
    props: [
      { geometry: volcano(9), spread: 1, aspect: [1, 1.7], upTo: 0.3 },
      { geometry: volcano(41), spread: 1, aspect: [1.2, 2.1], upTo: 0.52 },
      { geometry: basaltMesa(15), spread: 0.85, aspect: [0.7, 1.3], upTo: 0.78 },
      { geometry: shardField(22), spread: 0.9, aspect: [1, 1.8], upTo: 1.01 },
    ],
    scatter: fireScatter(10),
    obstacles: [lavaSpike(3), lavaSpike(37)],
  }),
  beach: () => ({
    props: [
      { geometry: palmIsland(12, 3), spread: 0.95, aspect: [0.95, 1.3], upTo: 0.36 },
      { geometry: palmIsland(27, 2), spread: 0.85, aspect: [1, 1.4], upTo: 0.6 },
      { geometry: seaStacks(18), spread: 0.8, aspect: [1, 1.9], upTo: 0.8 },
      { geometry: shoal(33), spread: 0.9, aspect: [0.4, 0.6], upTo: 1.01 },
    ],
    scatter: beachScatter(14),
    obstacles: [seaStackSpire(6), seaStackSpire(25)],
  }),
  caves: () => ({
    props: [
      { geometry: cavernCrag(13), spread: 1, aspect: [1.1, 2.1], upTo: 0.32 },
      { geometry: caveCrystalCluster(21), spread: 0.85, aspect: [1.0, 1.9], upTo: 0.58 },
      { geometry: caveMushroomGrove(35), spread: 0.9, aspect: [0.85, 1.4], upTo: 0.82 },
      { geometry: stalagmiteFormation(47), spread: 0.85, aspect: [1.1, 2.0], upTo: 1.01 },
    ],
    ceilingProps: [
      { geometry: stalactiteCluster(53), spread: 0.95, aspect: [1.1, 2.1], upTo: 0.55 },
      { geometry: cavernRoofRib(61), spread: 1.0, aspect: [0.8, 1.5], upTo: 1.01 },
    ],
    scatter: caveScatter(7),
    obstacles: [stalagmiteSpire(11), stalagmiteSpire(29)],
    hangingObstacles: [stalactiteSpire(17), stalactiteSpire(43)],
    hanger: caveHanger(),
  }),
  jungle: () => ({
    props: [
      { geometry: jungleCliffBluff(16), spread: 1, aspect: [0.9, 1.5], upTo: 0.38 },
      { geometry: buttressTree(28), spread: 0.95, aspect: [0.9, 1.35], upTo: 0.72 },
      { geometry: jungleFernMound(44), spread: 0.85, aspect: [0.55, 0.9], upTo: 1.01 },
    ],
    ceilingProps: [
      { geometry: hangingVineCurtain(19), spread: 0.95, aspect: [1.2, 2.3], upTo: 0.42 },
      { geometry: canopyChandelier(37), spread: 1.0, aspect: [1.0, 1.85], upTo: 0.74 },
      { geometry: drapingLianaArch(59), spread: 1.0, aspect: [0.95, 1.75], upTo: 1.01 },
    ],
    scatter: jungleScatter(9),
    obstacles: [jungleTrunkSpire(14), jungleTrunkSpire(39)],
    heads: [jungleTrunkHead(14), jungleTrunkHead(39)],
    hangingObstacles: [hangingJungleVine(23), hangingJungleVine(51)],
    hanger: jungleHanger(),
    hangerOver: 1.7,
    ropes: jungleRopes,
  }),
  // The Gauntlet is a grey box: no scenery of its own. Its pieces are drawn by rings-pieces.ts.
  gauntlet: () => ({ props: [], scatter: new THREE.BufferGeometry(), obstacles: [] }),
};

const kits = new Map<RingsMapId, WorldKit>();

/** The cached model set for a world, built on first use. */
export function worldKit(mapId: RingsMapId): WorldKit {
  let kit = kits.get(mapId);
  if (!kit) {
    kit = { ...BUILDERS[mapId](), material: sceneryMaterial(mapId) };
    kits.set(mapId, kit);
  }
  return kit;
}
