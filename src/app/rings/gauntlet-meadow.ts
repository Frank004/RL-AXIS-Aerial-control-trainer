import * as THREE from 'three';
import { mix, rgb, rng, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, tube, type Turn } from './gauntlet-forms.ts';
import { GREEN_PIPE, cloud, coin, hill, pipeRun, standPipe, star } from './gauntlet-parts.ts';
import type { Site, WorldSet } from './gauntlet-kit.ts';

/**
 * The meadow's own models: chunks of turf-topped earth that stand on the simulator's floor, giant
 * mushrooms, and the grass, flowers and stones that dress them.
 *
 * Each is built from several forms with something of its own in every one of them (a lean, a lip, a
 * frill, a drip of turf), because a single turned shape reads as a placeholder.
 */

const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
export const hash = (n: number): number => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
/** `c` a little lighter or darker, by `n`: no two faces quite alike. */
export const vary = (c: RGB, k: number, n: number): RGB => { const s = 1 + (hash(n) * 2 - 1) * k; return [c[0] * s, c[1] * s, c[2] * s]; };

/** Stands a model's vertical on `n` at `p`. */
export function onSurface(p: V3, n: V3, sx: number, sy = sx, sz = sx, spin = 0): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(n[0], n[1], n[2]).normalize());
  q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin));
  return new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(sx, sy, sz));
}

/** A triangle turned to face away from `inside`. */
function outward(f: Form, a: V3, b: V3, c: V3, inside: V3, ca: RGB, cb: RGB = ca, cc: RGB = ca): void {
  const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
  const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d = nx * (a[0] - inside[0]) + ny * (a[1] - inside[1]) + nz * (a[2] - inside[2]);
  if (d >= 0) f.flat(a, b, c, ca, cb, cc);
  else f.flat(a, c, b, ca, cc, cb);
}

/** Joins two closed rings of points, each running the same way round, with a band of triangles. */
function stitch(f: Form, lo: readonly V3[], hi: readonly V3[], inside: V3, color: (n: number) => RGB): void {
  const n = lo.length, m = hi.length;
  let i = 0, j = 0, k = 0;
  while (i < n || j < m) {
    // Advance whichever ring is behind.
    if (j >= m || (i < n && (i + 1) / n <= (j + 1) / m)) {
      outward(f, lo[i % n], lo[(i + 1) % n], hi[j % m], inside, color(k++));
      i++;
    } else {
      outward(f, lo[i % n], hi[(j + 1) % m], hi[j % m], inside, color(k++));
      j++;
    }
  }
}

export interface ChunkLook {
  top: RGB; topHi: RGB; topLo: RGB;
  /** The turf's edge, and the hem that hangs from it. */
  side: RGB; hem: RGB;
  /** The earth's layers, lowest first. */
  earth: readonly RGB[];
  stone: RGB; pebble: RGB;
}

export const MEADOW_CHUNK: ChunkLook = {
  top: rgb(0x7ddc3c), topHi: rgb(0xa6ee54), topLo: rgb(0x58c236),
  side: rgb(0x4cb834), hem: rgb(0x2f9a30),
  earth: [rgb(0x7a3d1c), rgb(0xa8551f), rgb(0xd07a2e), rgb(0xe9a04a), rgb(0xc86a2a)],
  stone: rgb(0xc9bfae), pebble: rgb(0xf6cf8a),
};

/** The outline of a chunk seen from above, as a share of its radius at each angle: a rounded, uneven blob. */
export function chunkPlan(seed: number): (a: number) => number {
  const p1 = hash(seed) * TAU, p2 = hash(seed + 1) * TAU, p3 = hash(seed + 2) * TAU;
  return (a) => 0.9 + 0.07 * Math.sin(2 * a + p1) + 0.045 * Math.sin(3 * a + p2) + 0.03 * Math.sin(5 * a + p3);
}

/**
 * A chunk of ground standing on the floor at `o`: cut earth in layers with stones in it, under a
 * thick slab of turf that overhangs it and hangs down in tongues. Its top is at `o.y + H`.
 */
export function chunk(f: Form, o: V3, R: number, H: number, look: ChunkLook, seed: number): void {
  const plan = chunkPlan(seed);
  const g = Math.max(2.2, Math.min(H * 0.24, R * 0.085));
  const sides = Math.max(12, Math.round((R * 0.42) / 2) * 2);
  const he = H - g * 0.6;
  const rows = Math.max(3, Math.round(he / 4.5));
  const mid: V3 = [o[0], o[1] + he * 0.5, o[2]];
  // A foot that spreads a little, a waist, and a shoulder under the turf.
  const taper = (t: number) => 0.9 + 0.09 * Math.pow(t, 0.8) + 0.05 * Math.pow(1 - t, 3);
  const earthAt = (t: number): RGB => {
    const x = Math.max(0, Math.min(0.9999, t)) * (look.earth.length - 1);
    const i = Math.floor(x);
    // Layers with a short blend between them: bands, not a gradient.
    return mix(look.earth[i], look.earth[i + 1], Math.max(0, Math.min(1, (x - i - 0.35) / 0.3)));
  };
  const ring = (j: number): V3[] => {
    const out: V3[] = [];
    const t = j / rows, edge = j === 0 || j === rows;
    for (let k = 0; k < sides; k++) {
      const a = ((k + (j % 2) * 0.5) / sides) * TAU;
      const n = seed * 7 + j * 31 + k * 13;
      const r = R * plan(a) * taper(t) * (1 + (hash(n) - 0.5) * (edge ? 0.03 : 0.12));
      out.push([o[0] + Math.cos(a) * r, o[1] + he * t + (edge ? 0 : (hash(n + 5) - 0.5) * (he / rows) * 0.4), o[2] + Math.sin(a) * r]);
    }
    return out;
  };
  let lo = ring(0);
  for (let j = 0; j < rows; j++) {
    const hi = ring(j + 1);
    const t = (j + 0.5) / rows;
    for (let k = 0; k < sides; k++) {
      const n = seed * 3 + j * 17 + k * 29;
      // Now and then a paler block of earth.
      const pale = hash(n + 9) < 0.14 ? 0.45 : 0;
      const c0 = vary(mix(earthAt(t - 0.12 + hash(n) * 0.1), look.pebble, pale), 0.07, n), c1 = vary(mix(earthAt(t + 0.12 - hash(n + 1) * 0.1), look.pebble, pale), 0.07, n + 2);
      if (j % 2 === 0) {
        outward(f, lo[k], hi[k], lo[(k + 1) % sides], mid, c0);
        outward(f, lo[(k + 1) % sides], hi[k], hi[(k + 1) % sides], mid, c1);
      } else {
        outward(f, lo[k], hi[k], hi[(k + 1) % sides], mid, c1);
        outward(f, lo[k], hi[(k + 1) % sides], lo[(k + 1) % sides], mid, c0);
      }
    }
    lo = hi;
  }

  // Stones and pebbles half sunk in the earth.
  const r = rng(seed * 977 + 3);
  const stones = Math.round(R * 0.2);
  for (let i = 0; i < stones; i++) {
    const a = r() * TAU, t = 0.12 + r() * 0.62;
    const big = i % 3 === 0;
    const s = R * (big ? 0.08 + r() * 0.06 : 0.03 + r() * 0.02);
    const d = R * plan(a) * taper(t) * 0.99;
    const c = big ? look.stone : look.pebble;
    geo(f, [o[0] + Math.cos(a) * d, o[1] + he * t, o[2] + Math.sin(a) * d], s, s * (0.7 + r() * 0.25), s, 0, (h) => mix(darken(c, 0.3), lighten(c, 0.1), h * 0.5 + 0.5), { yaw: a + r(), rough: big ? 0.2 : 0.1 });
  }

  // The turf: a slab with a rounded shoulder, whose hem hangs lower in tongues of different lengths.
  const lobes = Math.max(8, Math.round(R * 0.34));
  const drip = (a: number): number => {
    const x = ((a / TAU) % 1 + 1) % 1 * lobes;
    const m = Math.floor(x), u = x - m;
    const amp = 0.2 + 1.9 * Math.pow(hash(seed * 11 + m), 2.2);
    return g * amp * Math.pow(Math.sin(Math.PI * u), 0.7);
  };
  const turf: Turn[] = [
    { r: R * 0.9, y: -g, c: darken(look.hem, 0.35) },
    { r: R * 1.06, y: -g, c: look.hem, hard: true },
    { r: R * 1.085, y: -g * 0.5, c: look.side },
    { r: R * 1.075, y: -g * 0.14, c: mix(look.side, look.top, 0.5), hard: true },
    { r: R * 1.02, y: 0, c: look.topHi },
  ];
  const gs = lobes * 4;
  lathe(f, turf, gs, {
    o: [o[0], o[1] + H, o[2]],
    shape: (a) => plan(a),
    rise: (a, i) => (i <= 1 ? -drip(a) : i === 2 ? -drip(a) * 0.3 : 0),
    faceted: true,
  });

  // The top: rings of uneven triangles, each its own green, a touch higher in the middle.
  const rim: V3[] = [];
  for (let k = 0; k < gs; k++) { const a = (k / gs) * TAU; rim.push([o[0] + Math.cos(a) * R * 1.02 * plan(a), o[1] + H, o[2] + Math.sin(a) * R * 1.02 * plan(a)]); }
  const bands = Math.max(2, Math.round(R / 8));
  const below: V3 = [o[0], o[1] + H - R, o[2]];
  let outer = rim;
  for (let j = bands - 1; j >= 0; j--) {
    const t = j / bands;
    const count = j === 0 ? 1 : Math.max(5, Math.round((TAU * R * t) / 8));
    const inner: V3[] = [];
    for (let k = 0; k < count; k++) {
      const n = seed * 5 + j * 41 + k * 7;
      const a = ((k + (j % 2) * 0.5 + (hash(n) - 0.5) * 0.5) / count) * TAU;
      const d = j === 0 ? 0 : R * plan(a) * (t + (hash(n + 1) - 0.5) * 0.4 / bands);
      inner.push([o[0] + Math.cos(a) * d, o[1] + H + R * 0.025 * (1 - t * t) + (hash(n + 2) - 0.5) * 0.5, o[2] + Math.sin(a) * d]);
    }
    const tone = (n: number): RGB => {
      const v = hash(seed * 13 + j * 53 + n * 3);
      return vary(v < 0.16 ? look.topLo : v > 0.72 ? look.topHi : look.top, 0.05, n + j);
    };
    if (count === 1) for (let k = 0; k < outer.length; k++) outward(f, outer[k], outer[(k + 1) % outer.length], inner[0], below, tone(k));
    else stitch(f, outer, inner, below, tone);
    outer = inner;
  }
}

/** A clump of grass: fat blades with three sides, bending outward. */
export function blades(f: Form, x: number, y: number, z: number, h: number, color: RGB, seed: number, n = 5): void {
  const tip = lighten(color, 0.3), foot = darken(color, 0.28);
  for (let i = 0; i < n; i++) {
    const a = ((i + hash(seed * 3 + i) * 0.7) / n) * TAU;
    const hh = h * (0.6 + hash(seed * 5 + i) * 0.55) * (i === 0 ? 1.15 : 1);
    const w = h * 0.15, dx = Math.cos(a), dz = Math.sin(a);
    const at = (out: number, up: number, s: number, k: number): V3 => {
      const b = a + (k / 3) * TAU;
      return [x + dx * out + Math.cos(b) * w * s, y + up, z + dz * out + Math.sin(b) * w * s];
    };
    const inside: V3 = [x + dx * hh * 0.2, y + hh * 0.3, z + dz * hh * 0.2];
    const top: V3 = [x + dx * hh * 0.62, y + hh, z + dz * hh * 0.62];
    for (let k = 0; k < 3; k++) {
      const a0 = at(hh * 0.1, -0.3, 1, k), a1 = at(hh * 0.1, -0.3, 1, k + 1), b0 = at(hh * 0.3, hh * 0.55, 0.62, k), b1 = at(hh * 0.3, hh * 0.55, 0.62, k + 1);
      const mid = mix(foot, tip, 0.55);
      outward(f, a0, a1, b1, inside, foot, foot, mid);
      outward(f, a0, b1, b0, inside, foot, mid, mid);
      outward(f, b0, b1, top, [x + dx * hh * 0.4, y + hh * 0.7, z + dz * hh * 0.4], mid, mid, tip);
    }
  }
}

/** A flower as tall as a car: a bent stalk, two leaves, and a ring of fat petals round a button, turned toward `face`. */
export function bloom(f: Form, x: number, y: number, z: number, h: number, face: V3, petal: RGB, button: RGB, leaf: RGB, seed: number): void {
  const n = new THREE.Vector3(face[0], face[1], face[2]).normalize();
  const head: V3 = [x + n.x * h * 0.22, y + h, z + n.z * h * 0.22];
  tube(f, [[x, y - 0.3, z], [x + n.x * h * 0.02, y + h * 0.5, z + n.z * h * 0.02], [head[0] - n.x * h * 0.06, head[1] - h * 0.06, head[2] - n.z * h * 0.06]], h * 0.035, 5, (t) => mix(darken(leaf, 0.2), leaf, t), { faceted: true });
  for (const s of [-1, 1]) {
    const a = hash(seed + s) * TAU;
    const l = new Form();
    geo(l, [0, 0, 0.9], 0.42, 0.14, 1, 0, (v) => mix(darken(leaf, 0.15), lighten(leaf, 0.15), v * 0.5 + 0.5));
    f.append(l, new THREE.Matrix4().compose(new THREE.Vector3(x, y + h * (0.22 + 0.1 * s), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.55, a, 0, 'YXZ')), new THREE.Vector3(h * 0.2, h * 0.2, h * 0.2)));
  }
  const p = new Form();
  const count = 6;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    geo(p, [Math.cos(a) * 0.72, 0.02, Math.sin(a) * 0.72], 0.46, 0.2, 0.46, 0, (v) => mix(darken(petal, 0.12), petal, v * 0.5 + 0.5), { yaw: a });
  }
  geo(p, [0, 0.14, 0], 0.44, 0.3, 0.44, 1, (v) => mix(darken(button, 0.2), lighten(button, 0.15), v * 0.5 + 0.5));
  f.append(p, onSurface(head, [n.x, n.y, n.z], h * 0.3, h * 0.3, h * 0.3, hash(seed) * TAU));
}

export interface ShroomLook {
  cap: RGB; capHi: RGB; capLo: RGB;
  spot: RGB;
  stem: RGB; stemLo: RGB;
  gill: RGB; gillLo: RGB;
}

export const RED_SHROOM: ShroomLook = {
  cap: rgb(0xf0351f), capHi: rgb(0xff6a2a), capLo: rgb(0xb81a22),
  spot: rgb(0xfff8e6),
  stem: rgb(0xffe8b8), stemLo: rgb(0xe0a460),
  gill: rgb(0xffdf9e), gillLo: rgb(0xd9954e),
};

export const TEAL_SHROOM: ShroomLook = {
  cap: rgb(0x16b6c8), capHi: rgb(0x4fe0d8), capLo: rgb(0x0f7fa6),
  spot: rgb(0xfffbe8),
  stem: rgb(0xffe8b8), stemLo: rgb(0xe0a460),
  gill: rgb(0xffdf9e), gillLo: rgb(0xd9954e),
};

export const GOLD_SHROOM: ShroomLook = {
  cap: rgb(0xffb21a), capHi: rgb(0xffd84a), capLo: rgb(0xe07a10),
  spot: rgb(0xfffbe8),
  stem: rgb(0xffe8b8), stemLo: rgb(0xe0a460),
  gill: rgb(0xffdf9e), gillLo: rgb(0xd9954e),
};

/**
 * A fat mushroom `H` high with a cap `R` wide, standing at `o` and leaning toward `yaw`: a stem
 * that swells at the foot, a frill round its neck, gills under a cap whose lip curls under, and
 * raised spots of several sizes. `detail` 0 is for small ones seen from far.
 */
export function fatShroom(f: Form, o: V3, H: number, R: number, look: ShroomLook, seed: number, lean = 0.1, yaw = 0, detail = 1): void {
  const Hc = R * 0.84;
  const hs = H - Hc * 0.8;
  const rs = R * 0.36;
  const dx = Math.cos(yaw), dz = Math.sin(yaw);
  const steps = detail ? 8 : 4;
  const spine: V3[] = [];
  for (let i = 0; i <= steps; i++) { const t = i / steps; const off = lean * H * t * t; spine.push([o[0] + dx * off, o[1] - 0.4 + (hs + 0.4) * t, o[2] + dz * off]); }
  const girth = (t: number) => rs * (0.84 + 0.7 * Math.pow(1 - t, 2.4) - 0.1 * Math.sin(t * Math.PI) + 0.2 * Math.pow(t, 5));
  tube(f, spine, girth, detail ? 10 : 7, (t, n) => vary(mix(look.stemLo, look.stem, Math.min(1, t * 2.2 + 0.15)), 0.03, Math.round(n[0] * 40) + Math.round(n[2] * 17)), { faceted: true });

  // The frill round the neck, square to the stem where it sits. Its outline runs up the outside, from
  // under the hem to the top: the other way round its faces look inward and the near side is not drawn.
  const ni = Math.round(0.7 * steps), np = spine[ni];
  const nr = girth(ni / steps);
  const frill = new Form();
  lathe(frill, [
    { r: nr * 0.88, y: -R * 0.05, c: look.stemLo },
    { r: nr * 1.46, y: -R * 0.1, c: mix(look.stem, look.stemLo, 0.6) },
    { r: nr * 1.5, y: -R * 0.03, c: mix(look.stem, look.stemLo, 0.3) },
    { r: nr * 1.3, y: R * 0.05, c: look.stem },
    { r: nr * 0.88, y: R * 0.1, c: look.stem },
  ], detail ? 18 : 8, { rise: (a, i) => (i === 1 || i === 2 ? Math.sin(a * 6 + seed) * R * 0.02 : 0), faceted: true });
  f.append(frill, onSurface(np, [spine[ni + 1][0] - spine[ni - 1][0], spine[ni + 1][1] - spine[ni - 1][1], spine[ni + 1][2] - spine[ni - 1][2]], 1));

  // The cap, built upright and then stood on the stem's end.
  const tip = spine[steps], prev = spine[steps - 1];
  const axis: V3 = [tip[0] - prev[0], (tip[1] - prev[1]) * 1.6, tip[2] - prev[2]];
  const al = Math.hypot(axis[0], axis[1], axis[2]);
  axis[0] /= al; axis[1] /= al; axis[2] /= al;
  const phase = hash(seed) * TAU;
  const lump = (a: number) => 1 + 0.04 * Math.sin(3 * a + phase) + 0.022 * Math.sin(5 * a + phase * 2);
  const dome: Turn[] = [
    { r: R * 1.05, y: Hc * 0.03, c: look.capLo },
    { r: R * 1.035, y: Hc * 0.17, c: mix(look.capLo, look.cap, 0.6) },
    { r: R * 0.93, y: Hc * 0.42, c: look.cap },
    { r: R * 0.76, y: Hc * 0.65, c: mix(look.cap, look.capHi, 0.35) },
    { r: R * 0.52, y: Hc * 0.84, c: mix(look.cap, look.capHi, 0.7) },
    { r: R * 0.26, y: Hc * 0.96, c: look.capHi },
    { r: 0, y: Hc, c: look.capHi },
  ];
  const outline: Turn[] = [
    { r: R * 0.22, y: Hc * 0.2, c: look.gillLo },
    { r: R * 0.9, y: -Hc * 0.01, c: look.gill, hard: true, c2: look.capLo },
    { r: R * 0.99, y: -Hc * 0.07, c: darken(look.capLo, 0.1) },
    ...dome,
  ];
  const cs = detail ? 16 : 9;
  const c = new Form();
  lathe(c, outline, cs, {
    shape: (a, _y, i) => (i >= 1 ? lump(a) : 1),
    face: (col, side, row) => (row === 0 ? (side % 2 ? look.gill : look.gillLo) : vary(col, 0.045, side * 7 + row * 13 + seed)),
  });
  // A point of the dome, and the way it faces, `u` of the way from the lip to the crown.
  const domeAt = (a: number, u: number): { p: V3; n: V3 } => {
    const x = Math.max(0, Math.min(0.999, u)) * (dome.length - 1);
    const i = Math.floor(x), k = x - i;
    const r = (dome[i].r + (dome[i + 1].r - dome[i].r) * k) * lump(a), y = dome[i].y + (dome[i + 1].y - dome[i].y) * k;
    const j0 = Math.max(0, i - (k < 0.5 ? 1 : 0)), j1 = Math.min(dome.length - 1, j0 + 2);
    const dr = dome[j1].r - dome[j0].r, dy = dome[j1].y - dome[j0].y;
    const l = Math.hypot(dr, dy) || 1;
    return { p: [Math.cos(a) * r, y, Math.sin(a) * r], n: [(dy / l) * Math.cos(a), -dr / l, (dy / l) * Math.sin(a)] };
  };
  const spot = (a: number, u: number, s: number): void => {
    const { p, n } = domeAt(a, u);
    const sag = (s * s) / (2 * R);
    const d = new Form();
    geo(d, [0, 0, 0], 1, 1, 1, detail ? 1 : 0, (h) => mix(darken(look.spot, 0.16), look.spot, Math.pow(Math.max(0, h), 0.5)), { from: detail ? -0.05 : -0.4, yaw: a * 3 });
    const sink = sag + s * 0.1;
    c.append(d, onSurface([p[0] - n[0] * sink, p[1] - n[1] * sink, p[2] - n[2] * sink], n, s, s * 0.34 + sink, s, a));
  };
  const r = rng(seed * 131 + 7);
  const a0 = r() * TAU;
  spot(a0, 0.9, R * 0.25);
  const ringed = detail ? 5 : 4;
  for (let i = 0; i < ringed; i++) spot(a0 + ((i + 0.5) / ringed) * TAU + (r() - 0.5) * 0.35, 0.5 + (r() - 0.5) * 0.14, R * (0.15 + r() * 0.08));
  if (detail) for (let i = 0; i < ringed; i++) spot(a0 + (i / ringed) * TAU + (r() - 0.5) * 0.3, 0.2 + r() * 0.08, R * (0.07 + r() * 0.045));
  f.append(c, onSurface([tip[0] - axis[0] * Hc * 0.2, tip[1] - axis[1] * Hc * 0.2, tip[2] - axis[2] * Hc * 0.2], axis, 1, 1, 1, yaw));
}

/** A stone lying on the ground. */
export function rock(f: Form, x: number, y: number, z: number, s: number, color: RGB, seed: number): void {
  geo(f, [x, y + s * 0.25, z], s, s * 0.7, s * 0.85, 0, (h) => mix(darken(color, 0.3), lighten(color, 0.12), h * 0.5 + 0.5), { yaw: seed * 1.7, rough: 0.22 });
}

// ---------------------------------------------------------------------------------------------
// The meadow's sets: what is put beside, over and under the course
// ---------------------------------------------------------------------------------------------

const SHROOMS = [RED_SHROOM, GOLD_SHROOM, TEAL_SHROOM];
const PETALS: RGB[] = [rgb(0xffffff), rgb(0xff8ac0), rgb(0xffd23a)];
const BUTTON = rgb(0xffc21a);
export const HILL: [RGB, RGB] = [rgb(0x3fae3c), rgb(0x8ee05a)];
const CLOUD: [RGB, RGB] = [rgb(0xf6f8ff), rgb(0xc9c6fa)];
const GOLD = rgb(0xffc41a);
const STAR = rgb(0xffdc2e);

/** Grass, flowers and stones scattered on a chunk's top. Flowers look back along the course, at the car. */
function dress(f: Form, cx: number, cz: number, R: number, T: number, seed: number, n: number, yaw: number): void {
  const plan = chunkPlan(seed);
  const face: V3 = [-Math.sin(yaw) * 0.6, 0.75, -Math.cos(yaw) * 0.6];
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + seed, d = (0.52 + 0.42 * ((i * 0.618) % 1)) * R * plan(a);
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (i % 6 === 3) bloom(f, x, T, z, 11, face, PETALS[i % 2], BUTTON, MEADOW_CHUNK.side, seed + i);
    else if (i % 5 === 1) rock(f, x, T, z, 2.6 + (i % 3), MEADOW_CHUNK.stone, seed + i);
    else blades(f, x, T, z, 4 + (i % 4), MEADOW_CHUNK.side, seed + i, 4);
  }
}

/** A chunk with a giant mushroom that rises to about where the car flies, and smaller ones round it. */
function shroomChunk(s: Site, from: number, tall: boolean): void {
  const R = (tall ? 46 : 38) + s.h(11) * 12;
  const fwd = (s.h(12) - 0.5) * 30;
  const lat = s.room(R * 1.1, from, fwd);
  if (lat < 0) return;
  const o = s.at(lat, fwd, 0);
  const T = 12 + s.h(13) * 12;
  const seed = s.seed(1);
  chunk(s.f, o, R, T, MEADOW_CHUNK, seed);
  const H = Math.max(46, Math.min(tall ? 180 : 125, s.y - T + (s.h(14) - 0.3) * 50));
  const lean = 0.06 + s.h(16) * 0.06, yaw = s.h(15) * TAU;
  const capR = Math.min(R * 0.84 - lean * H * 0.5, H * 0.5);
  const k = Math.floor(s.h(17) * 3);
  fatShroom(s.f, [o[0] - Math.cos(yaw) * lean * H * 0.5, o[1] + T, o[2] - Math.sin(yaw) * lean * H * 0.5], H, capR, SHROOMS[k], seed, lean, yaw);
  const small = 1 + Math.floor(s.h(18) * 2);
  for (let i = 0; i < small; i++) {
    const a = yaw + 2 + i * 2.1, d = R * 0.62;
    const h = 16 + s.h(19 + i) * 16;
    fatShroom(s.f, [o[0] + Math.cos(a) * d, o[1] + T, o[2] + Math.sin(a) * d], h, h * 0.5, SHROOMS[(k + 1 + i) % 3], seed + 1 + i, 0.16, a, 0);
  }
  dress(s.f, o[0], o[2], R, o[1] + T, seed, tall ? 12 : 14, s.yaw);
}

/** A chunk with three green pipes of different heights standing in it. */
function pipeChunk(s: Site, from: number): void {
  const R = 36 + s.h(21) * 10;
  const fwd = (s.h(22) - 0.5) * 30;
  const lat = s.room(R * 1.1, from, fwd);
  if (lat < 0) return;
  const o = s.at(lat, fwd, 0);
  const T = 10 + s.h(23) * 6;
  const seed = s.seed(2);
  chunk(s.f, o, R, T, MEADOW_CHUNK, seed);
  const base = Math.max(54, Math.min(170, s.y + 6));
  const a0 = s.h(24) * TAU;
  [0.95, 0.58, 0.32].forEach((share, i) => {
    const a = a0 + i * 2.1, d = R * 0.42;
    standPipe(s.f, [o[0] + Math.cos(a) * d, o[1] + T - 1, o[2] + Math.sin(a) * d], 9 + (i === 0 ? 2.5 : 0) + s.h(25 + i) * 1.5, base * share * (0.9 + s.h(28 + i) * 0.2), GREEN_PIPE, null);
  });
  dress(s.f, o[0], o[2], R, o[1] + T, seed, 12, s.yaw);
}

/** Ground in two steps, with a mushroom on the upper one and a short pipe on the lower. */
function steps(s: Site, from: number): void {
  const R = 50 + s.h(31) * 14;
  const fwd = (s.h(32) - 0.5) * 30;
  const lat = s.room(R * 1.1, from, fwd);
  if (lat < 0) return;
  const o = s.at(lat, fwd, 0);
  const T = 24 + s.h(33) * 10, T2 = 18 + s.h(34) * 10;
  const seed = s.seed(3);
  chunk(s.f, o, R, T, MEADOW_CHUNK, seed);
  const R2 = R * 0.55;
  const u = s.at(lat + R * 0.28, fwd + R * 0.1, T);
  chunk(s.f, u, R2, T2, MEADOW_CHUNK, seed + 1);
  const H = Math.max(38, Math.min(110, s.y - T - T2 + 14));
  fatShroom(s.f, [u[0], T + T2, u[2]], H, Math.min(R2 * 0.8, H * 0.5), SHROOMS[Math.floor(s.h(35) * 3)], seed, 0.08, s.h(36) * TAU);
  const p = s.at(lat - R * 0.5, fwd - R * 0.2, T - 1);
  standPipe(s.f, p, 8, 22 + s.h(37) * 12, GREEN_PIPE, null);
  dress(s.f, o[0], o[2], R, T, seed, 14, s.yaw);
  dress(s.f, u[0], u[2], R2, T + T2, seed + 1, 6, s.yaw);
}

/** The meadow's sets. */
export function meadowSet(): WorldSet {
  return {
    near: (s) => { const h = s.h(1); if (h < 0.42) shroomChunk(s, 44, false); else if (h < 0.76) pipeChunk(s, 44); else steps(s, 48); },
    mid: (s) => { const h = s.h(2); if (h < 0.5) shroomChunk(s, 130, true); else if (h < 0.75) steps(s, 130); else pipeChunk(s, 124); },
    far: (s) => {
      const r = 80 + s.h(3) * 70;
      const o = s.at(340 + s.h(4) * 160, (s.h(5) - 0.5) * 120, 0);
      if (!s.clearPlan(o, r)) return;
      hill(s.f, o, r, 150 + s.h(6) * 130, HILL[0], HILL[1], 14);
      if (s.h(7) < 0.5) {
        const q = s.at(340 + s.h(4) * 160 - r * 0.9, (s.h(5) - 0.5) * 120 + r * 0.9, 0);
        if (s.clearPlan(q, r * 0.6)) hill(s.f, q, r * 0.6, 90 + s.h(8) * 60, HILL[0], HILL[1], 12);
      }
    },
    crossing: (s) => {
      // A pipe from one side of the course to the other: over the line, or ducking under it.
      const over = s.h(41) < 0.55;
      const r = 11 + s.h(42) * 3;
      const top = over ? s.hi + s.ringR + 30 + r : s.lo - s.ringR - 24 - r;
      if (top < 36 || top > 330) return;
      const L = 72 + s.h(43) * 30, fwd = 42;
      const a = s.at(-L, fwd, 0), b = s.at(L, fwd, 0);
      if (!s.clearPlan(a, 26) || !s.clearPlan(b, 26)) return;
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        if (!s.clear([a[0] + (b[0] - a[0]) * t, top, a[2] + (b[2] - a[2]) * t], r)) return;
      }
      chunk(s.f, a, 26, 9, MEADOW_CHUNK, s.seed(4));
      chunk(s.f, b, 26, 9, MEADOW_CHUNK, s.seed(5));
      pipeRun(s.f, [[a[0], 7, a[2]], [a[0], top, a[2]], [b[0], top, b[2]], [b[0], 7, b[2]]], r, { bend: 3, openStart: true, openEnd: true });
      dress(s.f, a[0], a[2], 26, 9, s.seed(4), 6, s.yaw);
      dress(s.f, b[0], b[2], 26, 9, s.seed(5), 6, s.yaw);
    },
    under: (s) => {
      // A small patch on the floor under the course.
      const R = 16 + s.h(51) * 8, T = 6 + s.h(52) * 3;
      const o = s.at((s.h(53) - 0.5) * 70, 20, 0);
      if (!s.clear([o[0], T + 14, o[2]], R + 18)) return;
      const seed = s.seed(6);
      chunk(s.f, o, R, T, MEADOW_CHUNK, seed);
      if (s.h(54) < 0.6) { const h = 16 + s.h(55) * 8; fatShroom(s.f, [o[0], T, o[2]], h, h * 0.5, SHROOMS[Math.floor(s.h(56) * 3)], seed, 0.15, s.h(57) * TAU, 0); }
      dress(s.f, o[0], o[2], R, T, seed, 6, s.yaw);
    },
    sky: (s) => {
      // Loose coins hang in the air all over the map, alone or a few in a row, and now and then a yellow star.
      for (let i = 0; i < 3; i++) {
        const p = s.at(18 + s.h(70 + i) * 150, (s.h(73 + i) - 0.5) * 150, 16 + s.h(76 + i) * Math.max(40, s.hi + 50));
        if (!s.clear(p, 14)) continue;
        if (i === 0 && s.h(80) < 0.3) { star(s.f, p, 8, 3, STAR); continue; }
        const row = i === 1 && s.h(79) < 0.5 ? 3 : 1;
        for (let k = 0; k < row; k++) coin(s.f, [p[0] + Math.sin(s.yaw) * k * 13, p[1], p[2] + Math.cos(s.yaw) * k * 13], 4.6, GOLD);
      }
      const near = s.h(61) < 0.4;
      const size = near ? 30 + s.h(62) * 16 : 50 + s.h(62) * 30;
      const c = s.at(near ? 56 + s.h(63) * 110 : 220 + s.h(63) * 200, (s.h(64) - 0.5) * 60, near ? s.hi + 74 + s.h(65) * 50 : 230 + s.h(65) * 90);
      if (!s.clear(c, size * 1.3)) return;
      cloud(s.f, c, size, CLOUD[0], CLOUD[1], s.seed(7), near ? 1 : 0);
      if (near && s.h(66) < 0.6) for (let i = 0; i < 5; i++) { const t = i / 4 - 0.5; coin(s.f, [c[0] + Math.cos(s.yaw) * t * size * 1.4, c[1] + size * 1.15 - t * t * size, c[2] - Math.sin(s.yaw) * t * size * 1.4], 5, GOLD); }
    },
    support: (f, foot, R, H, seed) => {
      // A pad stands on a fat pipe, with a patch of turf at its foot.
      const r = Math.min(R * 0.6, 13);
      chunk(f, foot, r * 2.3, 7, MEADOW_CHUNK, seed);
      standPipe(f, [foot[0], foot[1] + 6, foot[2]], r, H - 6, GREEN_PIPE, null);
    },
  };
}
