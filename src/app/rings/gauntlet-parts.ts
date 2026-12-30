import * as THREE from 'three';
import { mix, rgb, rng, type RGB, type V3 } from './rings-props.ts';
import { Form, ball, darken, frond, geo, lathe, lighten, place, puffs, slab, tube, type Turn } from './gauntlet-forms.ts';

/**
 * The things the Gauntlet's worlds are built from: landmasses that stand in the sea, pipes, giant
 * mushrooms, trees, clouds, bridges. Each takes its size where it is used, so a tall one is built
 * tall instead of being stretched.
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
// Sea foam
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
// Landmasses
// ---------------------------------------------------------------------------------------------

/** How a landmass looks: its turf, the hem of turf that hangs over its side, and the layers of its body. */
export interface MassLook {
  top: RGB;
  topHi: RGB;
  lip: RGB;
  lipLo: RGB;
  /** Body layers from the foot up, used in turn. */
  body: RGB[];
  /** A thin pale seam between layers. */
  seam: RGB;
  foam: RGB | null;
  /** Height of one body layer (u). */
  layer: number;
}

/**
 * A landmass standing in the sea: a layered body, a little wider at the foot, under a cap of turf
 * whose hem hangs over the side in scallops. `o` is the middle of its foot, `R` the radius of its
 * flat top and `H` the top's height.
 */
export function mass(f: Form, o: V3, R: number, H: number, look: MassLook, seed: number): void {
  const r = rng(seed * 977 + 13);
  const p1 = r() * 6.28, p2 = r() * 6.28;
  const points = Math.max(6, Math.round(R / 4.2));
  // Two sides to a point of the hem: it hangs in a zigzag.
  const sides = points * 2;
  const hem = Math.min(H * 0.35, 3.5 + R * 0.1);
  const plan = (a: number) => 1 + 0.05 * Math.sin(a * 3 + p1) + 0.03 * Math.sin(a * 5 + p2);
  // A steady nudge for a corner, so the faces round it are cut at different angles.
  const nudge = (a: number, i: number) => { const v = Math.sin(a * 91.7 + i * 47.3 + seed) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  const wall = H - hem;
  const out: Turn[] = [];
  const layers = Math.max(2, Math.round(wall / look.layer));
  const radiusAt = (t: number) => R * (0.8 + 0.16 * (1 - t) ** 2 + 0.1 * t ** 6);
  for (let i = 0; i <= layers; i++) {
    const t = i / layers;
    // Deeper toward the sea, and dark right under the hem where the turf shades it.
    const depth = (0.74 + 0.26 * t) * (t > 0.999 ? 0.6 : 1);
    const below = darken(look.body[(i + layers) % look.body.length], 1 - depth);
    const above = darken(look.body[(i + 1 + layers) % look.body.length], 1 - depth);
    out.push({ r: radiusAt(t), y: wall * t, c: i === 0 ? above : below, c2: above, hard: i > 0 && i < layers });
  }
  const body = out.length;
  out.push({ r: R * 0.9, y: wall, c: darken(look.lipLo, 0.4), hard: true });
  out.push({ r: R * 1.04, y: wall + hem * 0.1, c: look.lipLo, hard: true });
  out.push({ r: R * 1.07, y: H - hem * 0.3, c: look.lip });
  out.push({ r: R * 1.0, y: H, c: lighten(look.lip, 0.15), hard: true, c2: look.top });
  out.push({ r: R * 0.68, y: H, c: mix(look.top, look.topHi, 0.35) });
  out.push({ r: R * 0.36, y: H, c: mix(look.top, look.topHi, 0.7) });
  out.push({ r: 0, y: H, c: look.topHi });
  lathe(f, out, sides, {
    o,
    shape: (a, _y, i) => plan(a) * (i > 0 && i < body - 1 ? 1 + 0.045 * nudge(a, i) : i > body + 3 && i < body + 6 ? 1 + 0.09 * nudge(a, i) : 1),
    // The hem's lower edge hangs in points; the turf dips a little between its high places, never above them.
    rise: (a, i) => (i === body || i === body + 1 ? -hem * 0.6 * (0.5 + 0.5 * Math.cos(a * points)) : i === body + 4 || i === body + 5 ? -R * 0.012 * (1 + nudge(a, i + 9)) : 0),
  });
  // Stones set in the body, some pale and some dark.
  const stones = Math.round((R * wall) / 210);
  for (let k = 0; k < stones; k++) {
    const a = r() * 6.28, t = 0.12 + r() * 0.72;
    const rad = radiusAt(t) * plan(a) * 0.985;
    const size = 1.8 + r() * 2.6;
    const tone = look.body[Math.floor(r() * look.body.length)];
    const depth = 0.74 + 0.26 * t;
    const c = darken(r() < 0.5 ? lighten(tone, 0.28) : darken(tone, 0.22), 1 - depth);
    geo(f, [o[0] + Math.cos(a) * rad, o[1] + wall * t, o[2] + Math.sin(a) * rad], size, size * 0.74, size, 0, (h) => mix(darken(c, 0.14), lighten(c, 0.12), h * 0.5 + 0.5), { yaw: a * 7, rough: 0.16 });
  }
  if (look.foam && o[1] < 1) foam(f, o, R * 0.96, look.foam, seed);
}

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

/** A tuft of grass: three blades leaning apart. */
export function tuft(f: Form, x: number, y: number, z: number, size: number, color: RGB, seed: number): void {
  for (let i = 0; i < 3; i++) {
    const a = seed + (i / 3) * Math.PI * 2;
    const bx = x + Math.cos(a) * size * 0.2, bz = z + Math.sin(a) * size * 0.2;
    const tip: V3 = [x + Math.cos(a) * size * 0.55, y + size * (0.8 + (i % 2) * 0.3), z + Math.sin(a) * size * 0.55];
    const px = -Math.sin(a) * size * 0.2, pz = Math.cos(a) * size * 0.2;
    const l: V3 = [bx - px, y, bz - pz], rr: V3 = [bx + px, y, bz + pz];
    f.flat(l, rr, tip, darken(color, 0.25), darken(color, 0.25), lighten(color, 0.2));
    f.flat(rr, l, tip, darken(color, 0.3), darken(color, 0.3), lighten(color, 0.1));
  }
}

/** The shade under a thing standing on the turf: a dark patch a little larger than its foot. */
export function shade(f: Form, x: number, y: number, z: number, r: number, turf: RGB): void {
  const c = darken(turf, 0.3);
  lathe(f, [{ r: r, y: 0, c: darken(turf, 0.14) }, { r: r * 0.6, y: 0, c }, { r: 0, y: 0, c }], 10, { o: [x, y, z] });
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
// Giant mushrooms
// ---------------------------------------------------------------------------------------------

export interface MushroomLook { stem: RGB; gill: RGB; rim: RGB; spot: RGB }

/**
 * A giant mushroom: a stem from `o` up to the cap's hem at height `H`, and a cap `R` in radius. The
 * cap is one colour with a pale hem and a few big pale bosses. No face.
 */
export function mushroom(f: Form, o: V3, H: number, R: number, cap: RGB, look: MushroomLook, seed: number, foamColor: RGB | null = null): void {
  const rs = R * 0.24;
  const capH = R * 0.62;
  const sides = R > 14 ? 24 : R > 5 ? 16 : 12;
  const neck = H - capH * 0.12;
  lathe(f, [
    { r: rs * 1.55, y: 0, c: darken(look.stem, 0.3) },
    { r: rs * 1.2, y: Math.min(H * 0.12, rs * 1.2), c: darken(look.stem, 0.12) },
    { r: rs * 0.92, y: H * 0.45, c: look.stem },
    { r: rs * 0.95, y: neck - rs * 1.2, c: look.stem },
    { r: rs * 1.25, y: neck - rs * 0.3, c: darken(look.stem, 0.22) },
    { r: rs * 1.9, y: neck, c: darken(look.gill, 0.38), hard: true },
    // The underside of the cap, out to the hem.
    { r: R * 0.6, y: H - capH * 0.06, c: darken(look.gill, 0.2) },
    { r: R * 0.94, y: H - capH * 0.04, c: look.gill, hard: true, c2: look.rim },
    { r: R, y: H + capH * 0.07, c: look.rim },
    { r: R * 0.985, y: H + capH * 0.17, c: look.rim, hard: true, c2: darken(cap, 0.1) },
    { r: R * 0.93, y: H + capH * 0.38, c: cap },
    { r: R * 0.78, y: H + capH * 0.64, c: lighten(cap, 0.06) },
    { r: R * 0.54, y: H + capH * 0.85, c: lighten(cap, 0.14) },
    { r: R * 0.26, y: H + capH * 0.97, c: lighten(cap, 0.2) },
    { r: 0, y: H + capH, c: lighten(cap, 0.24) },
  ], sides, { o, tint: (c, a, y) => (y > H + capH * 0.2 ? gloss(c, [Math.cos(a) * 0.7, 0.5, Math.sin(a) * 0.7], 0.45) : c) });
  // Bosses: balls sunk in the cap so only a round swelling shows.
  const r = rng(seed * 131 + 7);
  const count = R > 14 ? 6 : 4;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + r() * 0.5;
    const up = i % 2 ? 0.74 : 0.42;
    const rad = R * (0.985 - 0.5 * up * up) * 0.93, y = H + capH * (0.2 + up * 0.72);
    const size = R * (i % 2 ? 0.17 : 0.24);
    geo(f, [o[0] + Math.cos(a) * rad * 0.9, o[1] + y - size * 0.55, o[2] + Math.sin(a) * rad * 0.9], size, size, size, 1, (h) => mix(darken(look.spot, 0.08), look.spot, h * 0.5 + 0.5), { from: -0.2, yaw: a });
  }
  geo(f, [o[0], o[1] + H + capH - R * 0.2, o[2]], R * 0.26, R * 0.26, R * 0.26, 1, () => look.spot, { from: 0.3 });
  if (foamColor) foam(f, o, rs * 1.5, foamColor, seed);
}

// ---------------------------------------------------------------------------------------------
// Plants
// ---------------------------------------------------------------------------------------------

export interface TreeLook { trunk: RGB; leaf: RGB; leafHi: RGB }

/** A round tree: a trunk that leans a little and a crown of three or four balls run together. */
export function roundTree(f: Form, x: number, y: number, z: number, h: number, look: TreeLook, seed: number, detail = 1): void {
  const r = rng(seed * 53 + 1);
  const lean = (r() - 0.5) * h * 0.12, leanZ = (r() - 0.5) * h * 0.12;
  const cr = h * 0.36;
  const top: V3 = [x + lean, y + h - cr * 0.9, z + leanZ];
  tube(f, [[x, y, z], [x + lean * 0.3, y + (h - cr) * 0.5, z + leanZ * 0.3], top], (t) => h * (0.075 - 0.03 * t), 8, (t) => mix(darken(look.trunk, 0.3), look.trunk, t));
  // Roots: the trunk spreads where it meets the ground.
  lathe(f, [{ r: h * 0.13, y: 0, c: darken(look.trunk, 0.4) }, { r: h * 0.074, y: h * 0.1, c: darken(look.trunk, 0.25) }], 8, { o: [x, y, z] });
  const a0 = r() * 6.28;
  const parts = [{ x: 0, y: cr * 0.25, z: 0, r: cr }];
  for (let i = 0; i < 3; i++) {
    const a = a0 + (i / 3) * Math.PI * 2;
    parts.push({ x: Math.cos(a) * cr * 0.62, y: -cr * 0.12 + (i % 2) * cr * 0.2, z: Math.sin(a) * cr * 0.62, r: cr * 0.66 });
  }
  puffs(f, top, parts, detail, (t) => mix(darken(look.leaf, 0.32), look.leafHi, t * t * (3 - 2 * t)));
}

/** A bush: two or three domes on the ground. */
export function bush(f: Form, x: number, y: number, z: number, size: number, leaf: RGB, leafHi: RGB, seed: number): void {
  const r = rng(seed * 71 + 5);
  const a0 = r() * 6.28;
  const parts = [{ x: 0, y: 0, z: 0, r: size * 0.62, ry: size * 0.5 }];
  for (let i = 0; i < 2; i++) {
    const a = a0 + i * 2.6;
    parts.push({ x: Math.cos(a) * size * 0.55, y: 0, z: Math.sin(a) * size * 0.55, r: size * 0.42, ry: size * 0.34 });
  }
  puffs(f, [x, y, z], parts, 1, (t) => mix(darken(leaf, 0.38), leafHi, t), -0.05);
}

/** A patch of flowers: small bright heads on the turf, in a loose ring. */
export function flowers(f: Form, x: number, y: number, z: number, spread: number, size: number, colors: readonly RGB[], count: number, seed: number): void {
  const r = rng(seed * 29 + 3);
  for (let i = 0; i < count; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * spread;
    const c = colors[i % colors.length];
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    geo(f, [px, y + size * 0.4, pz], size, size * 0.7, size, 0, (h) => mix(darken(c, 0.25), lighten(c, 0.2), h * 0.5 + 0.5), { yaw: a, from: -0.5 });
  }
}

/** A palm: a trunk in a long curve, ringed, and a head of hanging fronds. */
export function palmTree(f: Form, x: number, y: number, z: number, h: number, yaw: number, look: TreeLook, seed: number, fruit: RGB | null = null): void {
  const r = rng(seed * 97 + 11);
  const bow = h * (0.16 + r() * 0.12);
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const pts: V3[] = [];
  const steps = 7;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([x + dx * bow * t * t, y + h * t, z + dz * bow * t * t]);
  }
  tube(f, pts, (t) => h * (0.052 - 0.022 * t) * (1 + 0.1 * Math.cos(t * steps * Math.PI * 2)), 8, (t) => mix(darken(look.trunk, 0.32), lighten(look.trunk, 0.1), t));
  lathe(f, [{ r: h * 0.085, y: 0, c: darken(look.trunk, 0.4) }, { r: h * 0.05, y: h * 0.07, c: darken(look.trunk, 0.28) }], 8, { o: [x, y, z] });
  const head = pts[steps];
  const fronds = 8;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + r() * 0.3;
    const big = i % 2 === 0;
    frond(f, head, a, h * (big ? 0.5 : 0.4), h * 0.17, h * (big ? 0.1 : 0.16), h * (big ? 0.3 : 0.16), look.leafHi, look.leaf, 5);
  }
  ball(f, [head[0], head[1] - h * 0.01, head[2]], h * 0.05, h * 0.045, 8, 4, () => darken(look.trunk, 0.2));
  if (fruit) {
    // A bunch hanging under the head, where fruit grows on a palm.
    for (let i = 0; i < 3; i++) {
      const a = yaw + 2 + i * 2.1;
      ball(f, [head[0] + Math.cos(a) * h * 0.045, head[1] - h * 0.07, head[2] + Math.sin(a) * h * 0.045], h * 0.035, h * 0.04, 8, 5, (t) => mix(darken(fruit, 0.25), lighten(fruit, 0.15), t * 0.5 + 0.5));
    }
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

// ---------------------------------------------------------------------------------------------
// Built things
// ---------------------------------------------------------------------------------------------

export interface WoodLook { plank: RGB; post: RGB; rope: RGB }

/**
 * A rope bridge from `a` to `b`: planks that sag between two pairs of posts, and a rope rail on
 * either side tied down to the planks. Both ends must stand on something.
 */
export function bridge(f: Form, a: V3, b: V3, look: WoodLook, width = 5): void {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const flat = Math.hypot(dx, dz);
  if (flat < 1) return;
  const yaw = Math.atan2(dx, dz);
  const px = dz / flat, pz = -dx / flat;
  const sag = Math.min(flat * 0.1, 6);
  const count = Math.max(4, Math.round(flat / 2.3));
  const at = (t: number): V3 => [a[0] + dx * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + dz * t];
  for (let i = 0; i < count; i++) {
    const p = at((i + 0.5) / count);
    slab(f, [p[0], p[1] - 0.3, p[2]], width / 2, 0.36, (flat / count) * 0.4, i % 2 ? look.plank : lighten(look.plank, 0.1), darken(look.plank, 0.3), { yaw, bevel: 0.08, shade: 0 });
  }
  const railH = 2.6;
  for (const s of [-1, 1]) {
    const ox = px * s * (width / 2 - 0.2), oz = pz * s * (width / 2 - 0.2);
    for (const e of [a, b]) slab(f, [e[0] + ox, e[1] - 0.6, e[2] + oz], 0.34, railH + 1.1, 0.34, lighten(look.post, 0.2), look.post, { yaw, bevel: 0.1 });
    const rope: V3[] = [];
    const steps = Math.max(6, Math.round(count / 2));
    for (let i = 0; i <= steps; i++) {
      const p = at(i / steps);
      rope.push([p[0] + ox, p[1] + railH - sag * 0.25 * 4 * (i / steps) * (1 - i / steps), p[2] + oz]);
    }
    tube(f, rope, 0.13, 5, look.rope);
    for (let i = 1; i < steps; i++) {
      const p = at(i / steps);
      tube(f, [[p[0] + ox, p[1], p[2] + oz], rope[i]], 0.07, 4, darken(look.rope, 0.15));
    }
  }
}

/** A run of fence: posts with two rails, from `a` along `yaw`. */
export function fence(f: Form, a: V3, yaw: number, length: number, height: number, look: WoodLook): void {
  const posts = Math.max(2, Math.round(length / (height * 1.3)) + 1);
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    slab(f, [a[0] + dx * length * t, a[1], a[2] + dz * length * t], height * 0.09, height, height * 0.09, lighten(look.post, 0.25), look.post, { yaw });
  }
  for (const h of [0.42, 0.78]) {
    slab(f, [a[0] + dx * length * 0.5, a[1] + height * h, a[2] + dz * length * 0.5], height * 0.05, height * 0.13, length * 0.5, lighten(look.plank, 0.15), look.plank, { yaw, bevel: height * 0.02 });
  }
}

/** A barrel standing on its end: bulging staves and two dark hoops. */
export function barrel(f: Form, o: V3, r: number, h: number, wood: RGB, hoop: RGB): void {
  const y = (t: number) => h * t;
  lathe(f, [
    { r: 0, y: 0.001, c: darken(wood, 0.5) },
    { r: r * 0.8, y: 0, c: darken(wood, 0.4), hard: true },
    { r: r * 0.93, y: y(0.2), c: darken(wood, 0.12), hard: true, c2: hoop },
    { r: r * 0.97, y: y(0.28), c: hoop, hard: true, c2: wood },
    { r, y: y(0.5), c: lighten(wood, 0.06) },
    { r: r * 0.97, y: y(0.72), c: wood, hard: true, c2: hoop },
    { r: r * 0.93, y: y(0.8), c: hoop, hard: true, c2: wood },
    { r: r * 0.8, y: h, c: lighten(wood, 0.05), hard: true, c2: lighten(wood, 0.22) },
    { r: r * 0.72, y: h * 0.985, c: lighten(wood, 0.12) },
    { r: 0, y: h * 0.985, c: lighten(wood, 0.18) },
  ], 14, { o, tint: (c, a, yy) => (yy > h * 0.98 ? c : gloss(c, [Math.cos(a), 0, Math.sin(a)], 0.5)) });
}

/** A gem standing on its point: a cut crown over a long pavilion. */
export function gem(f: Form, c: V3, r: number, h: number, color: RGB): void {
  lathe(f, [
    { r: 0, y: -h * 0.6, c: darken(color, 0.35) },
    { r, y: h * 0.12, c: color, hard: true, c2: lighten(color, 0.25) },
    { r: r * 0.6, y: h * 0.4, c: lighten(color, 0.45), hard: true, c2: lighten(color, 0.6) },
    { r: 0, y: h * 0.4, c: lighten(color, 0.7) },
  ], 6, { o: c, faceted: true, tint: (col, a) => (Math.round((a / (Math.PI * 2)) * 6) % 2 ? col : darken(col, 0.14)) });
}

export { place };

// ---------------------------------------------------------------------------------------------
// The meadow's own shapes: bold, round and patterned
// ---------------------------------------------------------------------------------------------

/** A round patch painted on a ball-shaped surface: `c` and the radii are the ball's, `dir` where the patch sits on it. */
function dot(f: Form, c: V3, rx: number, ry: number, dir: V3, size: number, color: RGB, lift = 1.012): void {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const n: V3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  const ref: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u: V3 = [ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]];
  const ul = Math.hypot(u[0], u[1], u[2]) || 1;
  u = [u[0] / ul, u[1] / ul, u[2] / ul];
  const v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const on = (d: V3): V3 => { const k = Math.hypot(d[0], d[1], d[2]) || 1; return [c[0] + (d[0] / k) * rx * lift, c[1] + (d[1] / k) * ry * lift, c[2] + (d[2] / k) * rx * lift]; };
  const mid = on(n);
  const steps = 10;
  const rim: V3[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const cs = Math.cos(a) * size, sn = Math.sin(a) * size;
    rim.push(on([n[0] + u[0] * cs + v[0] * sn, n[1] + u[1] * cs + v[1] * sn, n[2] + u[2] * cs + v[2] * sn]));
  }
  for (let i = 0; i < steps; i++) f.flat(mid, rim[i], rim[(i + 1) % steps], lighten(color, 0.1), color, color);
}

/**
 * A giant mushroom of the puffy kind: a fat stem with a belly, and a round cap that swells out past
 * its own hem, painted with big round spots. `H` is the height of the cap's hem, `R` its radius.
 */
export function puffShroom(f: Form, o: V3, H: number, R: number, cap: RGB, look: MushroomLook, seed: number, foamColor: RGB | null = null): void {
  const rs = R * 0.36;
  const capH = R * 0.82;
  const sides = 16;
  // The stem: wide foot, a belly, and a neck under the cap.
  lathe(f, [
    { r: rs * 1.3, y: 0, c: darken(look.stem, 0.3) },
    { r: rs * 1.18, y: H * 0.14, c: darken(look.stem, 0.1) },
    { r: rs * 1.24, y: H * 0.42, c: look.stem },
    { r: rs * 0.96, y: H * 0.8, c: look.stem },
    { r: rs * 0.9, y: H, c: darken(look.stem, 0.2) },
  ], 12, { o, stripe: (c, side) => (side % 2 ? c : darken(c, 0.05)) });
  // The underside, striped like gills, and the cap: part of a ball that goes on a little below its widest.
  const cy = H + capH * 0.2;
  const out: Turn[] = [{ r: rs * 0.9, y: H - capH * 0.02, c: darken(look.gill, 0.3) }, { r: R * 0.86, y: H - capH * 0.05, c: look.gill, hard: true, c2: look.rim }];
  const from = -0.3, steps = 6;
  for (let i = 0; i <= steps; i++) {
    const a = Math.asin(from) + ((Math.PI / 2 - Math.asin(from)) * i) / steps;
    const band = i <= 1;
    out.push({ r: Math.cos(a) * R, y: cy - o[1] + Math.sin(a) * capH, c: band ? look.rim : mix(darken(cap, 0.12), lighten(cap, 0.16), i / steps), hard: i === 1, c2: i === 1 ? darken(cap, 0.12) : undefined });
  }
  lathe(f, out, sides, { o: [o[0], o[1], o[2]], stripe: (c, side, y) => (y < H - capH * 0.01 && side % 2 ? darken(c, 0.12) : c) });
  // Spots: one on the crown, a ring of large ones round the shoulder and small ones between them.
  const centre: V3 = [o[0], o[1] + cy, o[2]];
  const a0 = seed * 1.7;
  dot(f, centre, R, capH, [0, 1, 0], 0.4, look.spot);
  for (let i = 0; i < 5; i++) {
    const a = a0 + (i / 5) * Math.PI * 2;
    dot(f, centre, R, capH, [Math.cos(a), 0.52, Math.sin(a)], 0.3, look.spot);
    const b = a + Math.PI / 5;
    dot(f, centre, R, capH, [Math.cos(b), 0.12, Math.sin(b)], 0.15, look.spot);
  }
  if (foamColor) foam(f, o, rs * 1.3, foamColor, seed);
}

/**
 * A giant mushroom of the flat kind, the sort that is stood on: a tall banded stem and a thick disc
 * for a cap, ringed on top. `H` is the height of the cap's top, `R` its radius.
 */
export function flatShroom(f: Form, o: V3, H: number, R: number, cap: RGB, look: MushroomLook, seed: number, foamColor: RGB | null = null): void {
  const rs = R * 0.2;
  const thick = R * 0.3;
  const under = H - thick;
  const bands = Math.max(3, Math.round(under / (rs * 2.2)));
  const stem: Turn[] = [{ r: rs * 1.5, y: 0, c: darken(look.stem, 0.3) }, { r: rs, y: Math.min(under * 0.2, rs * 1.6), c: look.stem }];
  // Bands round the stem, a pale one and a tinted one turn about.
  for (let i = 1; i <= bands; i++) {
    const y = under * (0.2 + 0.8 * (i / bands));
    stem.push({ r: rs * (i === bands ? 1.25 : 1), y, c: i % 2 ? look.stem : mix(look.stem, cap, 0.35), hard: true, c2: i % 2 ? mix(look.stem, cap, 0.35) : look.stem });
  }
  lathe(f, stem, 12, { o });
  lathe(f, [
    { r: rs * 1.25, y: under, c: darken(look.gill, 0.35) },
    { r: R * 0.9, y: under + thick * 0.08, c: look.gill, hard: true, c2: look.rim },
    { r: R, y: under + thick * 0.4, c: look.rim, hard: true, c2: darken(cap, 0.14) },
    { r: R * 0.97, y: under + thick * 0.82, c: cap },
    { r: R * 0.84, y: H, c: lighten(cap, 0.12), hard: true, c2: lighten(cap, 0.12) },
    { r: R * 0.62, y: H + thick * 0.05, c: lighten(cap, 0.12), hard: true, c2: look.spot },
    { r: R * 0.42, y: H + thick * 0.08, c: look.spot, hard: true, c2: lighten(cap, 0.2) },
    { r: 0, y: H + thick * 0.1, c: lighten(cap, 0.28) },
  ], 20, { o, stripe: (c, side, y) => (y < under + thick * 0.1 && side % 2 ? darken(c, 0.14) : c) });
  // Spots round the rim of the top.
  for (let i = 0; i < 6; i++) {
    const a = seed + (i / 6) * Math.PI * 2;
    lathe(f, [{ r: R * 0.085, y: 0, c: look.spot }, { r: 0, y: 0, c: lighten(look.spot, 0.1) }], 8, { o: [o[0] + Math.cos(a) * R * 0.76, o[1] + H + thick * 0.03, o[2] + Math.sin(a) * R * 0.76] });
  }
  if (foamColor) foam(f, o, rs * 1.5, foamColor, seed);
}

export interface TerraceLook {
  top: RGB;
  topHi: RGB;
  lip: RGB;
  lipLo: RGB;
  /** The earth, and the paler earth its pattern is cut in. */
  body: RGB;
  bodyHi: RGB;
  /** The dark teeth of the band under the turf. */
  band: RGB;
  foam: RGB | null;
}

/**
 * A terrace of land with square shoulders: a flat top of turf whose hem hangs over the side in round
 * scallops, a band of teeth under it, and earth cut in a chequer of two tones. `o` is the middle of
 * its foot, `R` its half width and `H` its height. Stack a smaller one on top for a step.
 */
export function terrace(f: Form, o: V3, R: number, H: number, look: TerraceLook, seed: number, square = 5): void {
  const scallops = Math.max(8, Math.round((R * 4.4) / 9 / 4) * 4);
  const sides = scallops * 4;
  // A square with round corners.
  const plan = (a: number) => 1 / (Math.abs(Math.cos(a)) ** square + Math.abs(Math.sin(a)) ** square) ** (1 / square);
  const hem = Math.min(H * 0.3, 3 + R * 0.07);
  const wall = H - hem * 0.5;
  const rows = Math.max(2, Math.round(wall / Math.max(6, (R * 6.28) / sides * 2)));
  const out: Turn[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    out.push({ r: R * 0.94, y: wall * t, c: darken(look.body, 0.3 * (1 - t) ** 1.5) });
  }
  const body = out.length;
  out.push({ r: R * 0.9, y: wall, c: darken(look.lipLo, 0.45), hard: true });
  out.push({ r: R * 1.03, y: wall, c: look.lipLo, hard: true });
  out.push({ r: R * 1.08, y: H - hem * 0.45, c: look.lip });
  out.push({ r: R * 1.06, y: H - hem * 0.12, c: lighten(look.lip, 0.1) });
  out.push({ r: R * 1.0, y: H, c: lighten(look.lip, 0.22), hard: true, c2: look.top });
  out.push({ r: R * 0.8, y: H, c: look.top, hard: true, c2: look.topHi });
  out.push({ r: R * 0.52, y: H, c: look.topHi, hard: true, c2: look.top });
  out.push({ r: 0, y: H, c: mix(look.top, look.topHi, 0.5) });
  lathe(f, out, sides, {
    o, turn: Math.PI / 4,
    shape: (a) => plan(a - Math.PI / 4),
    // Round scallops: each hangs lowest at its middle and comes up to a point between neighbours.
    rise: (a, i) => {
      if (i !== body && i !== body + 1) return 0;
      const u = (((a - Math.PI / 4) / (Math.PI * 2)) * scallops) % 1;
      return -hem * 0.95 * Math.sqrt(Math.max(0, 1 - (2 * (u < 0 ? u + 1 : u) - 1) ** 2));
    },
    face: (c, side, row, half) => {
      if (row >= body - 1) return c;
      if (row === body - 2) return half ? darken(look.band, 0.0) : c;
      // Below it, a paler block of earth here and there.
      const v = Math.sin(Math.floor(side / 2) * 12.9898 + row * 78.233 + seed) * 43758.5453;
      return v - Math.floor(v) < 0.2 ? mix(c, look.bodyHi, 0.6) : c;
    },
  });
  if (look.foam && o[1] < 1) foam(f, o, R * 0.98, look.foam, seed);
}

/** Water falling down the side of a terrace from its lip at `top` to the sea, `width` wide, facing angle `a`. */
export function waterfall(f: Form, top: V3, a: number, width: number, water: RGB, foamColor: RGB): void {
  const cs = Math.cos(a), sn = Math.sin(a);
  const px = -sn, pz = cs;
  const strips = 4;
  for (let i = 0; i < strips; i++) {
    const u0 = (i / strips - 0.5) * width, u1 = ((i + 1) / strips - 0.5) * width;
    const c = i % 2 ? lighten(water, 0.45) : lighten(water, 0.2);
    const at = (u: number, y: number, out: number): V3 => [top[0] + px * u + cs * out, y, top[2] + pz * u + sn * out];
    f.quad(at(u0, top[1], 0.4), at(u0, top[1] * 0.5, 1.6), at(u1, top[1] * 0.5, 1.6), at(u1, top[1], 0.4), lighten(c, 0.2), c, c, lighten(c, 0.2));
    f.quad(at(u0, top[1] * 0.5, 1.6), at(u0, 0.5, 2.4), at(u1, 0.5, 2.4), at(u1, top[1] * 0.5, 1.6), c, lighten(c, 0.3), lighten(c, 0.3), c);
  }
  for (let i = 0; i < 5; i++) {
    const u = (i / 4 - 0.5) * width * 1.25;
    const s = width * (0.2 + (i % 2) * 0.08);
    geo(f, [top[0] + px * u + cs * (2.6 + (i % 2) * 1.5), 0.6, top[2] + pz * u + sn * (2.6 + (i % 2) * 1.5)], s, s * 0.7, s, 1, () => lighten(foamColor, 0.7), { from: -0.2, yaw: i });
  }
}

/** A tree like a lollipop: a banded trunk, one big round head with two smaller ones against it, and fruit. */
export function lollyTree(f: Form, x: number, y: number, z: number, h: number, look: TreeLook, seed: number, fruit: RGB | null = null): void {
  const r = rng(seed * 67 + 5);
  const cr = h * 0.34;
  const trunkH = h - cr * 1.5;
  const bands = 5;
  const out: Turn[] = [{ r: h * 0.1, y: 0, c: darken(look.trunk, 0.35) }, { r: h * 0.062, y: trunkH * 0.12, c: look.trunk }];
  for (let i = 1; i <= bands; i++) {
    const tone = i % 2 ? lighten(look.trunk, 0.22) : look.trunk;
    out.push({ r: h * (0.062 - 0.012 * (i / bands)), y: trunkH * (0.12 + 0.88 * (i / bands)) + cr * 0.4 * (i === bands ? 1 : 0), c: i % 2 ? look.trunk : lighten(look.trunk, 0.22), hard: true, c2: tone });
  }
  lathe(f, out, 8, { o: [x, y, z] });
  const head: V3 = [x, y + trunkH + cr * 0.8, z];
  const tone = (t: number) => mix(darken(look.leaf, 0.2), look.leafHi, t * t * (3 - 2 * t));
  geo(f, head, cr, cr * 0.94, cr, 2, (v) => tone(v * 0.5 + 0.5), { yaw: seed });
  const a0 = r() * 6.28;
  for (let i = 0; i < 2; i++) {
    const a = a0 + i * 2.4;
    geo(f, [head[0] + Math.cos(a) * cr * 0.74, head[1] - cr * 0.42, head[2] + Math.sin(a) * cr * 0.74], cr * 0.52, cr * 0.48, cr * 0.52, 1, (v) => tone(v * 0.3 + 0.3), { yaw: a });
  }
  if (!fruit) return;
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.28, up = -0.2 + r() * 0.9;
    const k = Math.sqrt(Math.max(0, 1 - up * up));
    geo(f, [head[0] + Math.cos(a) * k * cr * 0.98, head[1] + up * cr * 0.92, head[2] + Math.sin(a) * k * cr * 0.98], cr * 0.13, cr * 0.13, cr * 0.13, 1, (v) => mix(darken(fruit, 0.2), lighten(fruit, 0.25), v * 0.5 + 0.5));
  }
}

/** A bush in three bumps, the middle one tallest, with a few berries. */
export function bumpBush(f: Form, x: number, y: number, z: number, size: number, yaw: number, leaf: RGB, leafHi: RGB, berry: RGB | null = null): void {
  const dx = Math.cos(yaw), dz = Math.sin(yaw);
  const tone = (v: number) => mix(darken(leaf, 0.3), leafHi, Math.max(0, v));
  geo(f, [x, y, z], size * 0.56, size * 0.66, size * 0.5, 1, tone, { from: -0.05 });
  geo(f, [x - dx * size * 0.56, y, z - dz * size * 0.56], size * 0.4, size * 0.42, size * 0.38, 1, tone, { from: -0.05, yaw: 1 });
  geo(f, [x + dx * size * 0.56, y, z + dz * size * 0.56], size * 0.4, size * 0.46, size * 0.38, 1, tone, { from: -0.05, yaw: 2 });
  if (!berry) return;
  for (const [u, v, w] of [[0.1, 0.5, 0.42], [-0.5, 0.26, 0.3], [0.56, 0.3, 0.28], [-0.14, 0.34, 0.46]] as const) {
    geo(f, [x + dx * size * u - dz * size * w, y + size * v, z + dz * size * u + dx * size * w], size * 0.07, size * 0.07, size * 0.07, 0, () => berry);
  }
}

/** A big daisy on a stem with two leaves: round petals about a domed middle. */
export function daisy(f: Form, x: number, y: number, z: number, h: number, yaw: number, petal: RGB, middle: RGB, leaf: RGB): void {
  tube(f, [[x, y, z], [x, y + h * 0.5, z], [x + Math.sin(yaw) * h * 0.05, y + h * 0.82, z + Math.cos(yaw) * h * 0.05]], h * 0.035, 4, leaf);
  frond(f, [x, y + h * 0.2, z], yaw + 1.6, h * 0.42, h * 0.2, h * 0.1, h * 0.06, lighten(leaf, 0.25), leaf, 3);
  frond(f, [x, y + h * 0.3, z], yaw - 1.6, h * 0.36, h * 0.18, h * 0.1, h * 0.05, lighten(leaf, 0.25), leaf, 3);
  // The head leans back to face up and forward.
  const g = new Form();
  const pr = h * 0.2;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    geo(g, [Math.cos(a) * pr * 1.05, 0, Math.sin(a) * pr * 1.05], pr * 0.62, pr * 0.2, pr * 0.62, 1, (v) => mix(darken(petal, 0.12), petal, v * 0.5 + 0.5), { yaw: a });
  }
  geo(g, [0, pr * 0.14, 0], pr * 0.62, pr * 0.4, pr * 0.62, 1, (v) => mix(darken(middle, 0.15), lighten(middle, 0.2), v * 0.5 + 0.5));
  f.append(g, place(x + Math.sin(yaw) * h * 0.06, y + h * 0.88, z + Math.cos(yaw) * h * 0.06, yaw, 1, 1, 1, 0.9));
}

/** A round hill with spots: a striped dome, darker round patches on it and a tuft of flowers at its top. */
export function spotHill(f: Form, o: V3, r: number, h: number, lo: RGB, hi: RGB, seed: number, sides = 16): void {
  hill(f, o, r, h, lo, hi, sides);
  const drum = Math.max(0, h - r);
  const c: V3 = [o[0], o[1] + drum, o[2]];
  const dome = Math.min(r, h);
  const rr = rng(seed * 43 + 1);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rr() * 0.5;
    const up = 0.25 + rr() * 0.6;
    dot(f, c, r, dome, [Math.cos(a), up, Math.sin(a)], 0.14 + rr() * 0.1, darken(lo, 0.22), 1.015);
  }
}

/** A big toy block: round-shouldered, a paler panel let into each side and a bolt at every corner of its top. */
export function boltBlock(f: Form, c: V3, hx: number, h: number, hz: number, color: RGB, yaw = 0): void {
  const b = Math.min(hx, hz, h) * 0.16;
  slab(f, c, hx, h, hz, lighten(color, 0.18), color, { yaw, bevel: b, shade: 0.2, edge: lighten(color, 0.38) });
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (x: number, y: number, z: number): V3 => [c[0] + x * cs + z * sn, c[1] + y, c[2] - x * sn + z * cs];
  // Panels a little proud of the four sides.
  const inset = Math.min(hx, hz, h) * 0.2, proud = 0.03 * Math.min(hx, hz);
  const panel = lighten(color, 0.14);
  for (const [nx, nz, w] of [[0, 1, hx], [0, -1, hx], [1, 0, hz], [-1, 0, hz]] as const) {
    const tx = nz, tz = -nx;
    const d = (nx ? hx : hz) + proud;
    const q = (u: number, y: number): V3 => P(nx * d + tx * u, y, nz * d + tz * u);
    f.quad(q(-(w - inset), inset), q(-(w - inset), h - inset - b), q(w - inset, h - inset - b), q(w - inset, inset), darken(panel, 0.1), panel, panel, darken(panel, 0.1));
  }
  // Bolts.
  const br = Math.min(hx, hz) * 0.13;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const p = P(sx * (hx - b - br * 1.6), h, sz * (hz - b - br * 1.6));
    lathe(f, [{ r: br, y: 0, c: darken(color, 0.25) }, { r: br, y: br * 0.5, c: lighten(color, 0.45), hard: true }, { r: br * 0.5, y: br * 0.62, c: lighten(color, 0.55) }, { r: 0, y: br * 0.62, c: lighten(color, 0.6) }], 6, { o: p });
  }
}

/**
 * A giant beanstalk: a thick vine that winds up from `o` to height `H`, a broad leaf at every turn
 * and a curl at its tip. It ends in a cloud, which whoever plants it must put there.
 */
export function beanstalk(f: Form, o: V3, H: number, r: number, leaf: RGB, leafHi: RGB, seed: number): void {
  const turns = Math.max(2, H / (r * 9));
  const steps = Math.round(turns * 10);
  const sway = r * 2.2;
  const pts: V3[] = [];
  const a0 = seed * 1.1;
  const at = (t: number): V3 => { const a = a0 + t * turns * Math.PI * 2; const k = Math.min(1, t * 6); return [o[0] + Math.cos(a) * sway * k, o[1] + H * t, o[2] + Math.sin(a) * sway * k]; };
  for (let i = 0; i <= steps; i++) pts.push(at(i / steps));
  tube(f, pts, (t) => r * (1.15 - 0.55 * t), 8, (t, n) => mix(darken(leaf, 0.28), leafHi, Math.max(0, n[1] * 0.5 + 0.35 + t * 0.2)));
  // Leaves: a broad blade on a short stalk, each one a third of a turn on from the last.
  const leaves = Math.round(turns * 3);
  for (let i = 1; i <= leaves; i++) {
    const t = (i - 0.4) / (leaves + 0.6);
    const p = at(t);
    const a = a0 + t * turns * Math.PI * 2 + (i % 2 ? 1.4 : -1.4);
    const size = r * (7.5 - 2.4 * t);
    frond(f, p, a, size, size * 0.62, size * 0.12, size * 0.26, leafHi, leaf, 4);
  }
  // The curl at the top.
  const top = pts[steps];
  const curl: V3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, a = a0 + t * Math.PI * 3.2;
    const rad = r * 2.4 * (1 - t * 0.82);
    curl.push([top[0] + Math.cos(a) * rad - Math.cos(a0) * r * 2.4, top[1] + r * 1.5 * t + Math.sin(t * Math.PI) * r * 1.2, top[2] + Math.sin(a) * rad - Math.sin(a0) * r * 2.4]);
  }
  tube(f, curl, (t) => r * 0.55 * (1 - t * 0.7), 6, lighten(leaf, 0.15));
  foam(f, o, r * 1.2, [0.85, 0.95, 1], seed);
}

/** A wooden signpost whose board is an arrow, pointing along `yaw`. */
export function arrowSign(f: Form, x: number, y: number, z: number, h: number, yaw: number, wood: RGB, post: RGB): void {
  slab(f, [x, y, z], h * 0.06, h * 0.8, h * 0.06, lighten(post, 0.2), post, { yaw });
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const px = dz, pz = -dx;
  const y0 = y + h * 0.62, y1 = y + h;
  const P = (u: number, v: number, w: number): V3 => [x + dx * u + px * w, v, z + dz * u + pz * w];
  const t = h * 0.045;
  const outline: [number, number][] = [[-h * 0.36, y0 + (y1 - y0) * 0.2], [h * 0.12, y0 + (y1 - y0) * 0.2], [h * 0.12, y0], [h * 0.42, (y0 + y1) / 2], [h * 0.12, y1], [h * 0.12, y1 - (y1 - y0) * 0.2], [-h * 0.36, y1 - (y1 - y0) * 0.2]];
  const mid: [number, number] = [0, (y0 + y1) / 2];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    f.flat(P(mid[0], mid[1], t), P(a[0], a[1], t), P(b[0], b[1], t), lighten(wood, 0.2), wood, wood);
    f.flat(P(mid[0], mid[1], -t), P(b[0], b[1], -t), P(a[0], a[1], -t), wood, darken(wood, 0.1), darken(wood, 0.1));
    f.quad(P(a[0], a[1], t), P(a[0], a[1], -t), P(b[0], b[1], -t), P(b[0], b[1], t), darken(wood, 0.25));
  }
}

// ---------------------------------------------------------------------------------------------
// The grove: an old forest, its great tree and the village in it
// ---------------------------------------------------------------------------------------------

/** A pine: a thin trunk under tiers of cones, each smaller and paler than the one below. */
export function pineTree(f: Form, x: number, y: number, z: number, h: number, look: TreeLook, seed: number, tiers = 4): void {
  const r = rng(seed * 41 + 3);
  const base = h * 0.2;
  tube(f, [[x, y, z], [x, y + h * 0.5, z]], (t) => h * (0.05 - 0.02 * t), 6, (t) => mix(darken(look.trunk, 0.3), look.trunk, t));
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const y0 = y + base + (h - base) * t * 0.86;
    const rad = h * 0.3 * (1 - t * 0.72), th = ((h - base) / tiers) * 1.7;
    const leaf = mix(look.leaf, look.leafHi, t * 0.8);
    lathe(f, [
      { r: rad * 0.3, y: y0 + th * 0.12, c: darken(leaf, 0.45) },
      { r: rad, y: y0, c: darken(leaf, 0.2), hard: true },
      { r: rad * 0.5, y: y0 + th * 0.5, c: leaf },
      { r: 0, y: y0 + th, c: lighten(leaf, 0.15) },
    ], 8, { turn: r() * 6.28, rise: (a, k) => (k === 1 ? -th * 0.08 * Math.cos(a * 4) : 0) });
  }
}

export interface GroveLook { bark: RGB; barkDark: RGB; leaf: RGB; leafHi: RGB; moss: RGB; glow: RGB; door: RGB; roof: RGB; stone: RGB }

/** A dark doorway with a pale frame, set on a wall `rad` from the axis at angle `a`. */
function doorway(f: Form, o: V3, rad: number, a: number, w: number, h: number, dark: RGB, frame: RGB): void {
  const cs = Math.cos(a), sn = Math.sin(a);
  const P = (u: number, v: number, out: number): V3 => [o[0] + cs * (rad + out) - sn * u, o[1] + v, o[2] + sn * (rad + out) + cs * u];
  const arch: [number, number][] = [];
  for (let i = 0; i <= 6; i++) { const t = (i / 6) * Math.PI; arch.push([-Math.cos(t) * w, h - w + Math.sin(t) * w]); }
  const outline: [number, number][] = [[-w, 0], ...arch, [w, 0]];
  const mid = P(0, h * 0.45, 0.02);
  for (let i = 0; i + 1 < outline.length; i++) f.flat(mid, P(outline[i + 1][0], outline[i + 1][1], 0.02), P(outline[i][0], outline[i][1], 0.02), dark);
  const pts: V3[] = outline.map(([u, v]) => P(u * 1.12, v * 1.04, w * 0.1));
  tube(f, pts, w * 0.13, 5, frame);
}

/** A round window with a light behind it. */
function porthole(f: Form, o: V3, rad: number, a: number, size: number, glow: RGB, frame: RGB): void {
  const g = new Form();
  lathe(g, [{ r: size * 1.3, y: 0, c: frame }, { r: size * 1.3, y: size * 0.3, c: lighten(frame, 0.2), hard: true }, { r: size, y: size * 0.3, c: frame, hard: true, c2: glow }, { r: 0, y: size * 0.2, c: lighten(glow, 0.4) }], 8);
  const m = new THREE.Matrix4().makeRotationZ(-Math.PI / 2).premultiply(new THREE.Matrix4().makeRotationY(-a)).setPosition(o[0] + Math.cos(a) * rad, o[1], o[2] + Math.sin(a) * rad);
  f.append(g, m);
}

/** A lantern hanging on a cord from `p`: a dark cap and a warm light under it. */
export function lantern(f: Form, p: V3, drop: number, size: number, glow: RGB, frame: RGB): void {
  tube(f, [p, [p[0], p[1] - drop, p[2]]], size * 0.07, 4, frame);
  const y = p[1] - drop;
  lathe(f, [{ r: size * 0.7, y: y - size * 0.1, c: frame }, { r: 0, y: y + size * 0.35, c: lighten(frame, 0.2) }], 6, { o: [p[0], 0, p[2]] });
  geo(f, [p[0], y - size * 0.6, p[2]], size * 0.5, size * 0.6, size * 0.5, 0, (h) => mix(glow, lighten(glow, 0.5), h * 0.5 + 0.5));
}

/**
 * The great tree: a vast trunk on spreading roots, a doorway and lit windows in it, boughs that reach
 * out, and a crown of leaves `R` in radius whose foot is `H` above `o`. It has no face.
 */
export function greatTree(f: Form, o: V3, H: number, R: number, look: GroveLook, seed: number): void {
  const r = rng(seed * 59 + 21);
  const rt = R * 0.3;
  const roots = 6;
  const p0 = r() * 6.28;
  const bark = (t: number) => mix(look.barkDark, look.bark, t);
  lathe(f, [
    { r: rt * 1.9, y: 0, c: darken(look.barkDark, 0.3) },
    { r: rt * 1.35, y: H * 0.1, c: bark(0.2) },
    { r: rt * 1.05, y: H * 0.26, c: bark(0.5) },
    { r: rt * 0.92, y: H * 0.6, c: bark(0.8) },
    { r: rt * 1.0, y: H * 0.86, c: bark(1) },
    { r: rt * 1.4, y: H * 1.02, c: bark(0.7) },
    { r: 0, y: H * 1.02, c: bark(0.6) },
  ], 14, {
    o,
    // The foot stands on buttresses; they fade into the round trunk a third of the way up.
    shape: (a, y) => 1 + 0.32 * Math.max(0, 1 - y / (H * 0.36)) * Math.max(0, Math.cos(a * roots + p0)) ** 2,
    stripe: (c, side) => (side % 2 ? c : darken(c, 0.1)),
  });
  // Roots that leave the buttresses and go down into the ground.
  for (let i = 0; i < roots; i++) {
    const a = ((i + 0) / roots) * Math.PI * 2 - p0 / roots;
    const cs = Math.cos(a), sn = Math.sin(a);
    const reach = rt * (2.6 + r() * 0.9);
    tube(f, [[o[0] + cs * rt * 1.3, o[1] + H * 0.12, o[2] + sn * rt * 1.3], [o[0] + cs * rt * 2.0, o[1] + H * 0.045, o[2] + sn * rt * 2.0], [o[0] + cs * reach, o[1] - 1, o[2] + sn * reach]],
      (t) => rt * (0.36 - 0.24 * t), 7, (t) => mix(look.bark, darken(look.barkDark, 0.2), t));
  }
  // The doorway between two roots, and windows up the trunk.
  const door = Math.PI / roots - p0 / roots;
  doorway(f, o, rt * 1.36, door, rt * 0.3, rt * 0.95, look.door, lighten(look.bark, 0.35));
  porthole(f, [o[0], o[1] + H * 0.42, o[2]], rt * 0.98, door + 0.5, rt * 0.14, look.glow, look.barkDark);
  porthole(f, [o[0], o[1] + H * 0.58, o[2]], rt * 0.93, door - 0.8, rt * 0.12, look.glow, look.barkDark);
  porthole(f, [o[0], o[1] + H * 0.5, o[2]], rt * 0.95, door + 2.6, rt * 0.13, look.glow, look.barkDark);
  // Boughs, and the crown they carry.
  const crown: { x: number; y: number; z: number; r: number; ry?: number }[] = [{ x: 0, y: R * 0.42, z: 0, r: R * 0.74, ry: R * 0.6 }];
  const boughs = 6;
  for (let i = 0; i < boughs; i++) {
    const a = (i / boughs) * Math.PI * 2 + r() * 0.4;
    const cs = Math.cos(a), sn = Math.sin(a);
    const out = R * (0.62 + r() * 0.12), up = R * (0.1 + r() * 0.14);
    tube(f, [[o[0] + cs * rt * 0.5, o[1] + H * 0.9, o[2] + sn * rt * 0.5], [o[0] + cs * out * 0.6, o[1] + H + up * 0.5, o[2] + sn * out * 0.6], [o[0] + cs * out, o[1] + H + up, o[2] + sn * out]],
      (t) => rt * (0.4 - 0.26 * t), 6, (t) => mix(look.bark, look.barkDark, t));
    crown.push({ x: cs * out, y: up + R * 0.14, z: sn * out, r: R * (0.4 + r() * 0.08), ry: R * 0.32 });
    if (i % 2 === 0) lantern(f, [o[0] + cs * out * 0.72, o[1] + H + up * 0.5, o[2] + sn * out * 0.72], R * 0.16, R * 0.05, look.glow, look.barkDark);
  }
  puffs(f, [o[0], o[1] + H, o[2]], crown, 1, (t) => mix(darken(look.leaf, 0.3), look.leafHi, t * t * (3 - 2 * t)));
}

/** A house in a tree stump: a round door, a lit window, and a tall cap of leaves for a roof. */
export function stumpHouse(f: Form, x: number, y: number, z: number, s: number, yaw: number, look: GroveLook, seed: number): void {
  const o: V3 = [x, y, z];
  const p0 = seed * 1.3;
  lathe(f, [
    { r: s * 0.66, y: 0, c: darken(look.barkDark, 0.25) },
    { r: s * 0.5, y: s * 0.16, c: look.barkDark },
    { r: s * 0.46, y: s * 0.6, c: look.bark },
    { r: s * 0.5, y: s * 0.78, c: lighten(look.bark, 0.08) },
  ], 10, { o, shape: (a, yy) => 1 + 0.2 * Math.max(0, 1 - yy / (s * 0.3)) * Math.max(0, Math.cos(a * 4 + p0)) ** 2, stripe: (c, side) => (side % 2 ? c : darken(c, 0.1)) });
  // The roof: a wide brim and a tall point, set a little askew.
  lathe(f, [
    { r: s * 0.3, y: s * 0.74, c: darken(look.roof, 0.45) },
    { r: s * 0.78, y: s * 0.7, c: darken(look.roof, 0.15), hard: true },
    { r: s * 0.5, y: s * 1.0, c: look.roof },
    { r: s * 0.2, y: s * 1.38, c: lighten(look.roof, 0.12) },
    { r: 0, y: s * 1.62, c: lighten(look.roof, 0.25) },
  ], 10, { o, rise: (a, i) => (i === 1 ? -s * 0.06 * Math.cos(a * 5) : 0), stripe: (c, side) => (side % 2 ? c : lighten(c, 0.1)) });
  doorway(f, o, s * 0.5, yaw, s * 0.16, s * 0.48, look.door, lighten(look.bark, 0.4));
  porthole(f, [x, y + s * 0.46, z], s * 0.47, yaw + 1.1, s * 0.09, look.glow, look.barkDark);
  // A chimney through the roof.
  slab(f, [x + Math.cos(yaw + 2.4) * s * 0.3, y + s * 0.95, z + Math.sin(yaw + 2.4) * s * 0.3], s * 0.07, s * 0.4, s * 0.07, lighten(look.stone, 0.2), look.stone, { bevel: s * 0.015 });
}

/** A patch of bare ground with emeralds growing out of it: cut crystals, the tallest in the middle. */
export function gemPatch(f: Form, x: number, y: number, z: number, s: number, color: RGB, ground: RGB, seed: number): void {
  const r = rng(seed * 83 + 5);
  lathe(f, [{ r: s, y: 0.01 * s, c: darken(ground, 0.1) }, { r: s * 0.7, y: 0.05 * s, c: ground }, { r: 0, y: 0.06 * s, c: lighten(ground, 0.1) }], 9, { o: [x, y, z], shape: (a) => 1 + 0.12 * Math.sin(a * 3 + seed) });
  const count = 5;
  for (let i = 0; i < count; i++) {
    const a = (i / (count - 1)) * Math.PI * 2 + r();
    const d = i === 0 ? 0 : s * (0.34 + r() * 0.2);
    const h = s * (i === 0 ? 1.15 : 0.5 + r() * 0.35), w = h * 0.24;
    const g = new Form();
    lathe(g, [
      { r: w * 0.7, y: 0, c: darken(color, 0.3) },
      { r: w, y: h * 0.62, c: color, hard: true, c2: lighten(color, 0.3) },
      { r: 0, y: h, c: lighten(color, 0.65) },
    ], 6, { stripe: (c, side) => (side % 3 === 0 ? lighten(c, 0.3) : side % 3 === 1 ? c : darken(c, 0.16)) });
    f.append(g, place(x + Math.cos(a) * d, y, z + Math.sin(a) * d, r() * 6.28, 1, 1, 1, i === 0 ? 0 : 0.28 * Math.cos(a), i === 0 ? 0 : -0.28 * Math.sin(a)));
  }
}

/** A standing stone, moss on its head. */
export function standingStone(f: Form, x: number, y: number, z: number, h: number, yaw: number, stone: RGB, moss: RGB, seed: number): void {
  const w = h * 0.24;
  const nudge = (a: number, i: number) => { const v = Math.sin(a * 37.7 + i * 17.3 + seed) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  lathe(f, [
    { r: w * 1.1, y: 0, c: darken(stone, 0.3) },
    { r: w, y: h * 0.3, c: stone },
    { r: w * 0.9, y: h * 0.74, c: lighten(stone, 0.08), hard: true, c2: moss },
    { r: w * 0.7, y: h * 0.95, c: lighten(moss, 0.12) },
    { r: 0, y: h, c: lighten(moss, 0.2) },
  ], 6, { o: [x, y, z], sz: 0.55, turn: yaw, shape: (a, _y, i) => 1 + 0.08 * nudge(a, i) });
}

/** Two standing stones and a third laid across them. */
export function stoneArch(f: Form, x: number, y: number, z: number, h: number, yaw: number, stone: RGB, moss: RGB, seed: number): void {
  const dx = Math.cos(yaw) * h * 0.42, dz = -Math.sin(yaw) * h * 0.42;
  standingStone(f, x - dx, y, z - dz, h, yaw, stone, stone, seed);
  standingStone(f, x + dx, y, z + dz, h * 0.96, yaw, stone, stone, seed + 3);
  slab(f, [x, y + h * 0.93, z], h * 0.66, h * 0.2, h * 0.17, moss, lighten(stone, 0.05), { yaw, bevel: h * 0.03, edge: lighten(moss, 0.2) });
}

/** A lamp on a post: an arm, and a lantern hanging from it. */
export function lampPost(f: Form, x: number, y: number, z: number, h: number, yaw: number, glow: RGB, wood: RGB): void {
  slab(f, [x, y, z], h * 0.05, h, h * 0.05, lighten(wood, 0.2), wood, { yaw });
  const ax = Math.sin(yaw) * h * 0.26, az = Math.cos(yaw) * h * 0.26;
  slab(f, [x + ax * 0.5, y + h * 0.9, z + az * 0.5], h * 0.035, h * 0.06, h * 0.17, lighten(wood, 0.2), wood, { yaw });
  lantern(f, [x + ax, y + h * 0.9, z + az], h * 0.12, h * 0.12, glow, darken(wood, 0.3));
}

/** A fallen trunk lying from `a` to `b`, hollow at both ends, moss along its back. Both ends must rest on something. */
export function fallenLog(f: Form, a: V3, b: V3, r: number, look: GroveLook): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const u: V3 = [d[0] / len, d[1] / len, d[2] / len];
  const pts: V3[] = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push([a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]); }
  // Moss where the surface faces up, bark elsewhere.
  tube(f, pts, (t) => r * (1 + 0.06 * Math.sin(t * 9)), 10, (_t, n) => (n[1] > 0.55 ? look.moss : n[1] > 0.2 ? mix(look.bark, look.moss, 0.4) : n[1] < -0.4 ? look.barkDark : look.bark));
  // The cut ends: pale wood round a dark hollow.
  for (const [p, dir] of [[a, -1], [b, 1]] as const) {
    const g = new Form();
    lathe(g, [{ r: r * 1.02, y: 0, c: look.bark }, { r: r * 1.02, y: r * 0.06, c: lighten(look.bark, 0.45), hard: true }, { r: r * 0.6, y: r * 0.06, c: lighten(look.bark, 0.3), hard: true, c2: look.door }, { r: r * 0.6, y: -r * 1.2, c: darken(look.door, 0.5) }, { r: 0, y: -r * 1.2, c: darken(look.door, 0.6) }], 10);
    f.append(g, along(p, [u[0] * dir, u[1] * dir, u[2] * dir]));
  }
  // The stub of a branch.
  const m: V3 = [a[0] + d[0] * 0.36, a[1] + d[1] * 0.36 + r * 0.7, a[2] + d[2] * 0.36];
  tube(f, [m, [m[0] + u[2] * r * 0.9, m[1] + r * 1.1, m[2] - u[0] * r * 0.9]], (t) => r * (0.28 - 0.1 * t), 6, look.bark, { caps: lighten(look.bark, 0.4) });
}

/** A lily pad on the water with a flower on it. */
export function lilyPad(f: Form, x: number, z: number, r: number, leaf: RGB, flower: RGB, seed: number): void {
  const notch = seed * 2.1;
  lathe(f, [{ r, y: 0.8, c: darken(leaf, 0.15) }, { r: r * 0.5, y: 1.0, c: leaf }, { r: 0, y: 0.9, c: lighten(leaf, 0.2) }], 12, { o: [x, 0, z], turn: notch, shape: (a) => (Math.abs(((a - notch + Math.PI * 3) % (Math.PI * 2)) - Math.PI) > Math.PI * 0.9 ? 0.25 : 1) });
  if (seed % 2) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      geo(f, [x + r * 0.25 + Math.cos(a) * r * 0.16, 1.2 + r * 0.1, z + Math.sin(a) * r * 0.16], r * 0.13, r * 0.2, r * 0.13, 0, (h) => mix(flower, lighten(flower, 0.5), h * 0.5 + 0.5), { yaw: a });
    }
    geo(f, [x + r * 0.25, 1.2 + r * 0.16, z], r * 0.09, r * 0.12, r * 0.09, 0, () => [1, 0.85, 0.2]);
  }
}
