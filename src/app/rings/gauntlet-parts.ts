import * as THREE from 'three';
import { mix, rgb, rng, type RGB, type V3 } from './rings-props.ts';
import { Form, ball, darken, lathe, lighten, puffs, tube, type Turn } from './gauntlet-forms.ts';

/**
 * Shapes more than one Gauntlet world uses: pipes, hills for the skyline, clouds, coins and stars.
 * Each takes its size where it is used, so a tall one is built tall instead of being stretched.
 *
 * All of it is drawn from scratch in the manner of the genre: nothing here has a face, a letter or
 * an emblem.
 */

// ---------------------------------------------------------------------------------------------
// Shine
// ---------------------------------------------------------------------------------------------

/** The side the painted shine sits on. It is baked into the colour, so it does not move with the light. */
const SHINE: V3 = (() => { const v: V3 = [-0.6, 0.32, -0.74]; const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();

/** A glossy enamel look: a bright band down one side and a deeper tone on the other. `n` is the surface's direction. */
export function gloss(c: RGB, n: V3, strength = 1): RGB {
  const d = n[0] * SHINE[0] + n[1] * SHINE[1] + n[2] * SHINE[2];
  const band = Math.exp(-(((d - 0.82) / 0.1) ** 2));
  const shade = Math.max(0, Math.min(1, (-d - 0.05) / 0.9));
  return darken(lighten(c, 0.26 * band * strength), 0.2 * shade * strength);
}
const glossAt = (strength = 1) => (c: RGB, a: number): RGB => gloss(c, [Math.cos(a), 0, Math.sin(a)], strength);

// ---------------------------------------------------------------------------------------------
// Foam round a foot
// ---------------------------------------------------------------------------------------------

/** A ring of foam on the water round a foot of radius `r`: what makes a thing stand in the sea. */
export function foam(f: Form, o: V3, r: number, color: RGB, seed: number, width = 0): void {
  const w = width || Math.max(2.5, r * 0.16);
  const p = seed * 1.7;
  lathe(f, [
    { r: r + w, y: 0.7, c: color },
    { r: r + w * 0.5, y: 0.85, c: lighten(color, 0.55) },
    { r: r * 0.9, y: 1, c: lighten(color, 0.8) },
  ], 32, {
    o, shape: (a, y) => (y < 0.75 ? 1 + 0.07 * Math.sin(a * 4 + p) + 0.04 * Math.sin(a * 7 + p * 2) : 1 + 0.03 * Math.sin(a * 4 + p)),
  });
}

// ---------------------------------------------------------------------------------------------
// Hills
// ---------------------------------------------------------------------------------------------

/** A tall round hill, striped down its sides: a dome on a short drum. */
export function hill(f: Form, o: V3, r: number, h: number, lo: RGB, hi: RGB, sides = 12): void {
  const drum = Math.max(0, h - r);
  const out: Turn[] = [{ r: r * 1.05, y: 0, c: darken(lo, 0.25) }, { r, y: Math.min(h * 0.15, r * 0.3), c: lo }, { r, y: drum, c: mix(lo, hi, 0.4) }];
  const dome = Math.min(r, h);
  for (let i = 1; i <= 4; i++) {
    const a = (i / 4) * Math.PI * 0.5;
    out.push({ r: Math.cos(a) * r, y: drum + Math.sin(a) * dome, c: mix(lo, hi, 0.4 + 0.6 * (i / 4)) });
  }
  lathe(f, out, sides, { o, stripe: (c, side) => (side % 2 ? c : lighten(c, 0.16)) });
}

// ---------------------------------------------------------------------------------------------
// Pipes
// ---------------------------------------------------------------------------------------------

export interface PipeLook { body: RGB; collar: RGB; inside: RGB }

export const GREEN_PIPE: PipeLook = { body: rgb(0x1fb53a), collar: rgb(0x2bcc48), inside: rgb(0x06200e) };

/** The wide collar at a pipe's open mouth, standing on y = 0 with the mouth up. `r` is the pipe's radius. */
function collarForm(r: number, look: PipeLook, sides: number): Form {
  const f = new Form();
  const R = r * 1.24, h = r * 0.78, b = r * 0.07;
  lathe(f, [
    { r: r * 0.98, y: 0, c: darken(look.collar, 0.3) },
    { r: R - b, y: 0, c: darken(look.collar, 0.18), hard: true },
    { r: R, y: b, c: look.collar, hard: true },
    { r: R, y: h - b, c: look.collar, hard: true },
    { r: R - b, y: h, c: lighten(look.collar, 0.3), hard: true },
    { r: r * 0.8, y: h, c: lighten(look.collar, 0.18), hard: true, c2: look.inside },
    { r: r * 0.8, y: h - r * 1.5, c: darken(look.inside, 0.7) },
    { r: 0, y: h - r * 1.5, c: darken(look.inside, 0.8) },
  ], sides, { tint: (c, a, y) => (y > h - 0.001 || y < 0.001 ? c : glossAt()(c, a)) });
  return f;
}

const UP = new THREE.Vector3(0, 1, 0);
/** The placement that stands a thing built along +Y at `p`, pointing along `d`. */
function along(p: V3, d: V3): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(d[0], d[1], d[2]).normalize());
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(1, 1, 1));
}

/** A pipe standing up from `o` to height `H` with its mouth open at the top. */
export function standPipe(f: Form, o: V3, r: number, H: number, look: PipeLook = GREEN_PIPE, foamColor: RGB | null = null): void {
  const sides = 20;
  const ch = r * 0.78;
  lathe(f, [
    { r, y: 0, c: darken(look.body, 0.22) },
    { r, y: Math.min(H * 0.5, r * 2), c: look.body },
    { r, y: H - ch, c: look.body },
  ], sides, { o, tint: glossAt() });
  f.append(collarForm(r, look, sides), along([o[0], o[1] + H - ch, o[2]], [0, 1, 0]));
  if (foamColor) foam(f, o, r, foamColor, o[0] + o[2]);
}

export interface PipeRunOpts {
  /** The pipe has its collar at the start. Without one it ends where it is, inside a landmass. */
  openStart?: boolean;
  openEnd?: boolean;
  /** Radius of the bends, as a multiple of the pipe's radius. */
  bend?: number;
  look?: PipeLook;
}

/**
 * A pipe through `pts`: straight lengths, each corner turned into a round elbow, and the wide collar
 * at its way in and its way out. Between the two it is plain pipe.
 */
export function pipeRun(f: Form, pts: readonly V3[], r: number, o: PipeRunOpts = {}): void {
  const look = o.look ?? GREEN_PIPE;
  const sides = 18;
  const bend = (o.bend ?? 2.2) * r;
  const path: V3[] = [pts[0]];
  const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
  const unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  for (let i = 1; i + 1 < pts.length; i++) {
    const din = unit(sub(pts[i], pts[i - 1])), dout = unit(sub(pts[i + 1], pts[i]));
    const cosA = Math.max(-1, Math.min(1, din[0] * dout[0] + din[1] * dout[1] + din[2] * dout[2]));
    const turn = Math.acos(cosA);
    if (turn < 0.05) { path.push(pts[i]); continue; }
    // How far back from the corner the elbow starts, kept inside both lengths.
    const cut = Math.min(bend * Math.tan(turn / 2), len(sub(pts[i], pts[i - 1])) * 0.45, len(sub(pts[i + 1], pts[i])) * 0.45);
    const a: V3 = [pts[i][0] - din[0] * cut, pts[i][1] - din[1] * cut, pts[i][2] - din[2] * cut];
    const b: V3 = [pts[i][0] + dout[0] * cut, pts[i][1] + dout[1] * cut, pts[i][2] + dout[2] * cut];
    const steps = Math.max(4, Math.round(turn / 0.2));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      // A curve from a to b that leans on the corner.
      path.push([u * u * a[0] + 2 * u * t * pts[i][0] + t * t * b[0], u * u * a[1] + 2 * u * t * pts[i][1] + t * t * b[1], u * u * a[2] + 2 * u * t * pts[i][2] + t * t * b[2]]);
    }
  }
  path.push(pts[pts.length - 1]);
  tube(f, path, r, sides, (_t, n) => gloss(look.body, n));
  const first = pts[0], last = pts[pts.length - 1];
  const ch = r * 0.78;
  if (o.openStart) {
    const d = unit(sub(first, pts[1]));
    f.append(collarForm(r, look, sides), along([first[0] - d[0] * ch, first[1] - d[1] * ch, first[2] - d[2] * ch], d));
  }
  if (o.openEnd) {
    const d = unit(sub(last, pts[pts.length - 2]));
    f.append(collarForm(r, look, sides), along([last[0] - d[0] * ch, last[1] - d[1] * ch, last[2] - d[2] * ch], d));
  }
}

// ---------------------------------------------------------------------------------------------
// Clouds, coins, stars
// ---------------------------------------------------------------------------------------------

/** A puffy cloud about one unit across: soft balls run together, white on top and tinted underneath. */
export function cloud(f: Form, c: V3, size: number, top: RGB, under: RGB, seed: number, detail = 1): void {
  const r = rng(seed * 311 + 17);
  const parts: { x: number; y: number; z: number; r: number; ry?: number }[] = [];
  const n = 6 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5;
    const pr = size * (0.3 + 0.16 * (1 - Math.abs(t) * 2) + r() * 0.07);
    parts.push({ x: t * size * 1.5, y: pr * 0.5 + r() * size * 0.1, z: (r() - 0.5) * size * 0.5, r: pr, ry: pr * 0.92 });
  }
  // A second row on top, off to one side, so the outline is not a sausage.
  for (let i = 0; i < 3; i++) {
    const pr = size * (0.24 + r() * 0.08);
    parts.push({ x: (i - 1) * size * 0.42 + (r() - 0.5) * size * 0.1, y: size * (0.42 + r() * 0.12), z: (r() - 0.5) * size * 0.3, r: pr });
  }
  puffs(f, c, parts, detail, (t) => mix(under, top, Math.min(1, t * 1.5)));
}

/** A gold coin standing on edge, facing along Z: a raised rim and a plain oval boss. No mark on it. */
export function coin(f: Form, c: V3, radius: number, gold: RGB): void {
  const g = new Form();
  const t = radius * 0.14;
  // Turned about +Y lying flat, then stood up.
  lathe(g, [
    { r: 0, y: -t, c: darken(gold, 0.25) },
    { r: radius * 0.8, y: -t, c: darken(gold, 0.2), hard: true },
    { r: radius * 0.86, y: -t * 1.5, c: gold, hard: true },
    { r: radius, y: -t * 1.5, c: gold, hard: true },
    { r: radius, y: t * 1.5, c: darken(gold, 0.1), hard: true },
    { r: radius * 0.86, y: t * 1.5, c: lighten(gold, 0.35), hard: true },
    { r: radius * 0.8, y: t, c: lighten(gold, 0.1), hard: true },
    { r: 0, y: t, c: lighten(gold, 0.2) },
  ], 16);
  ball(g, [0, t * 0.6, 0], radius * 0.2, t * 1.3, 8, 3, () => lighten(gold, 0.4), { from: 0, sz: 2.4 });
  ball(g, [0, -t * 0.6, 0], radius * 0.2, -t * 1.3, 8, 3, () => darken(gold, 0.05), { from: 0, sz: 2.4 });
  f.append(g, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(c[0], c[1], c[2]));
}

/** A fat five-pointed star with rounded faces, facing along Z. */
export function star(f: Form, c: V3, radius: number, depth: number, color: RGB): void {
  const rim: V3[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 2 ? radius * 0.56 : radius;
    rim.push([c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr, c[2]]);
  }
  for (const side of [1, -1]) {
    const mid: V3 = [c[0], c[1], c[2] + depth * side];
    const nm: V3 = [0, 0, side];
    for (let i = 0; i < 10; i++) {
      const a = rim[i], b = rim[(i + 1) % 10];
      const na: V3 = unit3([a[0] - c[0], a[1] - c[1], depth * 0.9 * side]);
      const nb: V3 = unit3([b[0] - c[0], b[1] - c[1], depth * 0.9 * side]);
      const ca = i % 2 ? darken(color, 0.12) : color, cb = i % 2 ? color : darken(color, 0.12);
      if (side > 0) f.tri(a, b, mid, na, nb, nm, ca, cb, lighten(color, 0.35));
      else f.tri(b, a, mid, nb, na, nm, cb, ca, lighten(color, 0.1));
    }
  }
}
function unit3(v: V3): V3 { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
