import * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, place, slab, tube } from './gauntlet-forms.ts';
import { hash, vary, type ChunkLook } from './gauntlet-meadow.ts';

/**
 * The grove's own models: an old forest inside the simulator. A great tree with a door in its
 * foot, boughs and vines that come down from overhead, pines, ruins of cut stone under moss, clay
 * pots, crystals and lanterns.
 */

const TAU = Math.PI * 2;

export const GROVE_CHUNK: ChunkLook = {
  top: rgb(0x3fb04a), topHi: rgb(0x74d456), topLo: rgb(0x278a40),
  side: rgb(0x23883a), hem: rgb(0x166a32),
  earth: [rgb(0x3e4048), rgb(0x5c5e66), rgb(0x7c7e80), rgb(0x94907f), rgb(0x66704e)],
  stone: rgb(0xaeb0a8), pebble: rgb(0xc9d3a8),
};

export interface WoodsLook {
  bark: RGB; barkLo: RGB; barkHi: RGB;
  leaf: RGB; leafHi: RGB; leafLo: RGB;
  door: RGB; frame: RGB; glow: RGB;
  stone: RGB; moss: RGB;
}

export const WOODS: WoodsLook = {
  bark: rgb(0x8f5c2e), barkLo: rgb(0x55321a), barkHi: rgb(0xb98242),
  leaf: rgb(0x2aa446), leafHi: rgb(0x9be35a), leafLo: rgb(0x0f6a3a),
  door: rgb(0xc8502c), frame: rgb(0xf0cf8e), glow: rgb(0xffe47a),
  stone: rgb(0xa9aaa2), moss: rgb(0x5fc048),
};

/** A mass of leaves: a rough ball, dark underneath and bright on top. */
export function leaves(f: Form, c: V3, r: number, look: WoodsLook, seed: number, detail = 1, squash = 0.8): void {
  geo(f, c, r, r * squash, r, detail, (h) => (h > 0.25 ? mix(look.leaf, look.leafHi, Math.min(1, (h - 0.25) / 0.6)) : mix(look.leafLo, look.leaf, Math.max(0, (h + 0.9) / 1.15))), { yaw: seed * 1.37, rough: 0.11 });
}

/** A lantern hanging on a cord from `p`. */
export function lantern(f: Form, p: V3, drop: number, s: number, look: WoodsLook): void {
  tube(f, [p, [p[0], p[1] - drop, p[2]]], s * 0.07, 3, look.barkLo, { faceted: true });
  const y = p[1] - drop;
  lathe(f, [
    { r: 0, y: -s * 1.5, c: darken(look.glow, 0.1) },
    { r: s * 0.6, y: -s * 1.2, c: look.glow },
    { r: s * 0.72, y: -s * 0.4, c: lighten(look.glow, 0.35), hard: true, c2: look.barkLo },
    { r: s * 0.9, y: -s * 0.36, c: look.barkLo, hard: true },
    { r: s * 0.3, y: 0, c: look.bark },
    { r: 0, y: s * 0.12, c: look.bark },
  ], 6, { o: [p[0], y, p[2]], faceted: true });
}

/** A vine hanging from `top`: a cord that sways a little, with pairs of leaves down it and a bud of light at its end. */
export function vine(f: Form, top: V3, len: number, look: WoodsLook, seed: number, bud = true): void {
  const a = hash(seed) * TAU, sway = len * 0.06;
  const pts: V3[] = [];
  const n = Math.max(3, Math.round(len / 14));
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([top[0] + Math.cos(a) * Math.sin(t * 3.4) * sway, top[1] - len * t, top[2] + Math.sin(a) * Math.sin(t * 3.4) * sway]); }
  tube(f, pts, (t) => 0.9 - 0.4 * t, 4, (t) => mix(look.leafLo, look.leaf, t), { faceted: true });
  for (let i = 1; i <= n; i++) {
    const p = pts[i];
    for (const s of [-1, 1]) {
      const l = new Form();
      geo(l, [0, 0, 1], 0.5, 0.16, 1, 0, (h) => mix(look.leaf, look.leafHi, h * 0.5 + 0.5));
      f.append(l, place(p[0], p[1], p[2], a + i * 1.9 + (s > 0 ? Math.PI : 0), 4.2, 4.2, 4.2, 0.7));
    }
  }
  if (bud) geo(f, [pts[n][0], pts[n][1] - 2.2, pts[n][2]], 2.2, 2.8, 2.2, 0, (h) => mix(look.glow, lighten(look.glow, 0.5), h * 0.5 + 0.5));
}

/**
 * A bough that comes down out of the forest overhead: from `from`, high up, it bends toward `to`,
 * forks, and carries masses of leaves and a few vines. Nothing holds it up from below.
 */
export function bough(f: Form, from: V3, to: V3, r: number, look: WoodsLook, seed: number, vines = 2): void {
  const mid: V3 = [from[0] + (to[0] - from[0]) * 0.35, from[1] + (to[1] - from[1]) * 0.75, from[2] + (to[2] - from[2]) * 0.35];
  const pts: V3[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8, u = 1 - t;
    pts.push([u * u * from[0] + 2 * u * t * mid[0] + t * t * to[0], u * u * from[1] + 2 * u * t * mid[1] + t * t * to[1], u * u * from[2] + 2 * u * t * mid[2] + t * t * to[2]]);
  }
  tube(f, pts, (t) => r * (1.25 - 0.85 * t), 8, (t, n) => vary(mix(look.barkLo, n[1] > 0.2 ? look.barkHi : look.bark, 0.35 + t * 0.5), 0.05, Math.round(t * 8) * 3 + Math.round(n[0] * 3)), { faceted: true });
  // Leaves where it comes in, along it, and a big mass at its end.
  leaves(f, [from[0], from[1] + r * 2, from[2]], r * 7, look, seed, 1, 0.6);
  const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const clumps = Math.max(2, Math.round(len / 55));
  for (let i = 1; i <= clumps; i++) {
    const p = pts[Math.min(8, Math.round((i / clumps) * 8))];
    const side = hash(seed + i) * TAU, off = r * (i === clumps ? 0 : 2.4);
    const size = r * (i === clumps ? 5.2 : 3.2 + hash(seed + i * 3) * 1.4);
    const c: V3 = [p[0] + Math.cos(side) * off, p[1] + size * 0.25, p[2] + Math.sin(side) * off];
    leaves(f, c, size, look, seed + i, 1);
    if (i <= vines) vine(f, [c[0] + Math.cos(side) * size * 0.3, c[1] - size * 0.55, c[2] + Math.sin(side) * size * 0.3], size * (1.6 + hash(seed + i * 7) * 1.8), look, seed + i * 11);
  }
}

/**
 * The great tree: a trunk that spreads into roots at its foot and bends as it climbs, with a round-
 * topped door and a lit window in it, boughs, a crown of leaf masses and lanterns hanging under
 * them. `H` is its whole height and `R` the crown's radius; the door looks toward `face`.
 */
export function greatOak(f: Form, o: V3, H: number, R: number, look: WoodsLook, seed: number, face = -Math.PI / 2, door = true): void {
  const r0 = R * 0.27, ht = H * 0.6;
  const bend = hash(seed) * TAU, bx = Math.cos(bend), bz = Math.sin(bend);
  const N = 9;
  const spine: V3[] = [];
  for (let i = 0; i <= N; i++) { const t = i / N; const s = Math.sin(t * Math.PI) * R * 0.12 - t * R * 0.06; spine.push([o[0] + bx * s, o[1] - 0.6 + (ht + 0.6) * t, o[2] + bz * s]); }
  const girth = (t: number) => r0 * (1 + 0.95 * Math.pow(1 - t, 3) + 0.4 * Math.pow(t, 4));
  tube(f, spine, girth, 12, (t, n) => {
    const k = Math.round((Math.atan2(n[2], n[0]) / TAU) * 12);
    return vary(mix(look.barkLo, k % 2 ? look.bark : look.barkHi, Math.min(1, 0.3 + t * 1.1)), 0.05, k + Math.round(t * N) * 7);
  }, { faceted: true });

  // Roots that leave the foot, arch, and go into the ground.
  for (let i = 0; i < 6; i++) {
    const a = ((i + hash(seed + i) * 0.6) / 6) * TAU, dx = Math.cos(a), dz = Math.sin(a);
    const reach = r0 * (3 + hash(seed + i + 9) * 1.3);
    // No root grows across the doorway.
    if (door && Math.abs(Math.atan2(Math.sin(a - face), Math.cos(a - face))) < 0.62) continue;
    tube(f, [
      [o[0] + dx * r0 * 1.0, o[1] + ht * 0.2, o[2] + dz * r0 * 1.0],
      [o[0] + dx * r0 * 2.0, o[1] + ht * 0.1, o[2] + dz * r0 * 2.0],
      [o[0] + dx * reach * 0.86, o[1] + ht * 0.035, o[2] + dz * reach * 0.86],
      [o[0] + dx * reach, o[1] - 2, o[2] + dz * reach],
    ], (t) => r0 * (0.52 - 0.32 * t), 6, (t) => mix(look.bark, look.barkLo, t * 0.6), { faceted: true });
  }

  if (door) {
    // The door: an arch of pale wood round planks, a knob, a step, and a round window above with a light in it.
    const d = new Form();
    const W = r0 * 1.1, Hd = r0 * 2.0, half = W / 2;
    const arch: [number, number][] = [[-half, 0], [-half, Hd - half]];
    for (let k = 1; k < 8; k++) { const a = Math.PI - (k / 8) * Math.PI; arch.push([Math.cos(a) * half, Hd - half + Math.sin(a) * half]); }
    arch.push([half, Hd - half], [half, 0]);
    tube(d, arch.map(([x, y]): V3 => [x, y, 0.5]), W * 0.1, 6, look.frame, { faceted: true });
    for (let k = 0; k + 1 < arch.length; k++) {
      const c = vary(look.door, 0.1, Math.round((arch[k][0] + arch[k + 1][0]) * 2 / W + 4));
      d.flat([0, Hd * 0.4, 0.3], [arch[k + 1][0], arch[k + 1][1], 0.3], [arch[k][0], arch[k][1], 0.3], lighten(c, 0.1), c, c);
      // The doorway's own depth, back into the trunk.
      const deep = darken(look.barkLo, 0.3);
      d.sheet([arch[k][0] * 1.12, arch[k][1] * 1.06, 0.5], [arch[k + 1][0] * 1.12, arch[k + 1][1] * 1.06, 0.5], [arch[k + 1][0] * 1.12, arch[k + 1][1] * 1.06, -r0], [arch[k][0] * 1.12, arch[k][1] * 1.06, -r0], look.bark, look.bark, deep, deep);
    }
    d.flat([0, Hd * 0.4, 0.3], [-half, 0, 0.3], [half, 0, 0.3], lighten(look.door, 0.1), look.door, look.door);
    geo(d, [half * 0.5, Hd * 0.42, 0.7], W * 0.07, W * 0.07, W * 0.07, 0, () => look.glow);
    slab(d, [0, -0.6, W * 0.45], W * 0.8, 1.4, W * 0.45, lighten(look.stone, 0.1), look.stone, { bevel: 0.4 });
    const wy = Hd + r0 * 0.85, wr = r0 * 0.36;
    const ringPts: V3[] = [];
    for (let k = 0; k <= 12; k++) { const a = (k / 12) * TAU; ringPts.push([Math.cos(a) * wr, wy + Math.sin(a) * wr, -r0 * 0.3]); }
    tube(d, ringPts, wr * 0.2, 5, look.frame, { faceted: true });
    for (let k = 0; k < 12; k++) d.flat([0, wy, -r0 * 0.28], [ringPts[k][0], ringPts[k][1], -r0 * 0.3], [ringPts[k + 1][0], ringPts[k + 1][1], -r0 * 0.3], lighten(look.glow, 0.4), look.glow, look.glow);
    // A short sleeve behind the window, so it sits in the bark.
    for (let k = 0; k < 12; k++) d.sheet(ringPts[k], ringPts[k + 1], [ringPts[k + 1][0], ringPts[k + 1][1], -r0 * 1.2], [ringPts[k][0], ringPts[k][1], -r0 * 1.2], look.bark);
    const dist = girth(0.03) * 1.0;
    f.append(d, new THREE.Matrix4().makeRotationY(Math.PI / 2 - face).setPosition(o[0] + Math.cos(face) * dist, o[1], o[2] + Math.sin(face) * dist));
  }

  // The crown, the boughs that reach its outer masses, and lanterns under them.
  const top = spine[N];
  const parts: [number, number, number, number][] = [[0, 0.55, 0, 1], [0.78, 0.12, 0.1, 0.68], [-0.72, 0.2, 0.25, 0.7], [0.15, 0.1, 0.8, 0.66], [-0.2, 0.14, -0.8, 0.7], [0.5, 0.78, -0.3, 0.56], [-0.45, 0.82, 0.3, 0.5]];
  parts.forEach(([x, y, z, s], i) => {
    const c: V3 = [top[0] + x * R * 0.8, top[1] + y * R * 0.75 + R * 0.12, top[2] + z * R * 0.8];
    leaves(f, c, s * R * 0.74, look, seed + i);
    if (i >= 1 && i <= 4) {
      const from = spine[N - 2];
      tube(f, [from, [(from[0] + c[0]) / 2, from[1] + (c[1] - from[1]) * 0.3, (from[2] + c[2]) / 2], c], (t) => r0 * (0.42 - 0.2 * t), 6, look.bark, { faceted: true });
      if (i % 2) lantern(f, [c[0] + x * R * 0.1, c[1] - s * R * 0.62, c[2] + z * R * 0.1], R * 0.16, R * 0.055, look);
    }
  });
}

/** A pine: tiers of drooping needles with ragged hems, each turned from the one under it, and a bent top. */
export function pine(f: Form, x: number, y: number, z: number, h: number, look: WoodsLook, seed: number, tiers = 4): void {
  tube(f, [[x, y - 0.5, z], [x, y + h * 0.34, z]], (t) => h * (0.06 - 0.02 * t), 6, (t) => mix(look.barkLo, look.bark, t), { faceted: true });
  const lean = hash(seed) * TAU;
  for (let i = 0; i < tiers; i++) {
    const rb = h * 0.27 * (1 - 0.2 * i), th = h * 0.38 * (1 - 0.08 * i);
    const yb = y + h * 0.16 + i * h * (0.74 / tiers) * 0.82;
    const off = (i / tiers) * h * 0.04;
    lathe(f, [
      { r: rb * 0.3, y: th * 0.16, c: look.leafLo },
      { r: rb, y: 0, c: mix(look.leafLo, look.leaf, 0.5), hard: true },
      { r: rb * 0.52, y: th * 0.5, c: look.leaf },
      { r: 0, y: th, c: look.leafHi },
    ], 9, { o: [x + Math.cos(lean) * off, yb, z + Math.sin(lean) * off], turn: seed + i * 0.6, faceted: true, rise: (a, k) => (k === 1 ? -Math.abs(Math.sin(a * 4.5 + seed + i)) * th * 0.2 : 0) });
  }
}

/** A column of an old ruin: drums of cut stone, none quite over the one below, under a cap of moss. `broken` ends it early and ragged. */
export function ruinPillar(f: Form, o: V3, h: number, r: number, look: WoodsLook, seed: number, broken = false): void {
  slab(f, o, r * 1.35, r * 0.5, r * 1.35, lighten(look.stone, 0.08), look.stone, { bevel: r * 0.12, yaw: seed });
  const dh = r * 1.05;
  const n = Math.max(2, Math.round((h - r * 0.9) / dh));
  let y = o[1] + r * 0.5, cx = o[0], cz = o[2];
  for (let i = 0; i < n; i++) {
    cx += (hash(seed + i * 3) - 0.5) * r * 0.14; cz += (hash(seed + i * 5) - 0.5) * r * 0.14;
    const c = vary(look.stone, 0.1, seed + i);
    lathe(f, [
      { r: r * 0.93, y: 0, c: darken(c, 0.2) },
      { r, y: dh * 0.1, c },
      { r, y: dh * 0.9, c },
      { r: r * 0.93, y: dh, c: lighten(c, 0.12) },
      { r: 0, y: dh, c: lighten(c, 0.12) },
    ], 8, { o: [cx, y, cz], turn: seed + i * 0.5, face: (col, side) => (side % 2 ? col : darken(col, 0.1)) });
    y += dh;
  }
  if (!broken) slab(f, [cx, y, cz], r * 1.3, r * 0.45, r * 1.3, lighten(look.stone, 0.1), look.stone, { bevel: r * 0.1, yaw: seed + 0.4 });
  const ty = y + (broken ? 0 : r * 0.45);
  geo(f, [cx + r * 0.2, ty, cz], r * 1.05, r * 0.36, r * 1.0, 1, (v) => mix(darken(look.moss, 0.25), lighten(look.moss, 0.15), v * 0.5 + 0.5), { from: -0.3, yaw: seed, rough: 0.16 });
  // Moss runs down one side.
  geo(f, [cx + r * 0.75, ty - r * 0.7, cz + r * 0.3], r * 0.5, r * 0.9, r * 0.5, 0, (v) => mix(darken(look.moss, 0.3), look.moss, v * 0.5 + 0.5), { yaw: seed * 2 });
}

/** A gate of an old ruin across the course: two piers of blocks and a lintel on them, moss on top and a crystal set in the middle. `a` and `b` are the piers' feet; the lintel's underside is at `under`. */
export function stoneGate(f: Form, a: V3, b: V3, under: number, look: WoodsLook, seed: number, gemColor: RGB): void {
  const w = 15, bh = 16;
  const yaw = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
  for (const [p, s] of [[a, 0], [b, 50]] as const) {
    const n = Math.max(1, Math.round((under - p[1]) / bh));
    const each = (under - p[1]) / n;
    for (let i = 0; i < n; i++) {
      const k = seed + s + i;
      const c = vary(look.stone, 0.12, k);
      slab(f, [p[0] + (hash(k) - 0.5) * 2.4, p[1] + each * i, p[2] + (hash(k + 1) - 0.5) * 2.4], w * (1 - 0.06 * hash(k + 2)) + (i === 0 ? 2.5 : 0), each, w * (1 - 0.06 * hash(k + 3)) + (i === 0 ? 2.5 : 0), lighten(c, 0.1), c, { bevel: 1.3, yaw: yaw + (hash(k + 4) - 0.5) * 0.16, shade: 0.16 });
    }
  }
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const blocks = Math.max(3, Math.round((len + w * 2.6) / 46) | 1);
  const each = (len + w * 2.6) / blocks;
  const ux = (b[0] - a[0]) / len, uz = (b[2] - a[2]) / len;
  for (let i = 0; i < blocks; i++) {
    const t = (i + 0.5) / blocks, d = -w * 1.3 + (len + w * 2.6) * t;
    const key = i === (blocks - 1) / 2;
    const c = vary(look.stone, 0.12, seed + 100 + i);
    const hh = key ? 27 : 21;
    const p: V3 = [a[0] + ux * d, under - (key ? 2.5 : 0), a[2] + uz * d];
    slab(f, p, each * 0.49, hh, w * (key ? 1.12 : 1), lighten(c, 0.1), c, { bevel: 1.5, yaw, shade: 0.14 });
    if (key) {
      // The crystal looks out of both faces of the keystone.
      for (const s of [-1, 1]) crystal(f, [p[0] - uz * w * 1.12 * s, p[1] + hh * 0.5, p[2] + ux * w * 1.12 * s], 4.2, 6.5, gemColor);
    } else if (hash(seed + i * 9) < 0.7) {
      geo(f, [p[0], p[1] + hh, p[2]], each * 0.4, 3.4, w * 0.9, 1, (v) => mix(darken(look.moss, 0.25), lighten(look.moss, 0.15), v * 0.5 + 0.5), { from: -0.2, yaw: seed + i, rough: 0.16 });
    }
  }
}

/** A cut crystal: two points and a waist, its faces light and dark turn about. */
export function crystal(f: Form, c: V3, r: number, h: number, color: RGB, m?: THREE.Matrix4): void {
  const g = new Form();
  lathe(g, [
    { r: 0, y: -h, c: darken(color, 0.3) },
    { r, y: -h * 0.15, c: color },
    { r, y: h * 0.25, c: lighten(color, 0.2) },
    { r: 0, y: h, c: lighten(color, 0.35) },
  ], 6, { face: (col, side, row) => ((side + row) % 2 ? lighten(col, 0.16) : darken(col, 0.22)) });
  f.append(g, m ?? new THREE.Matrix4().setPosition(c[0], c[1], c[2]));
}

/** Crystals growing out of a dark stone: a tall one and shorter ones leaning away from it. */
export function crystalCluster(f: Form, x: number, y: number, z: number, s: number, color: RGB, look: WoodsLook, seed: number): void {
  geo(f, [x, y + s * 0.1, z], s * 1.5, s * 0.5, s * 1.3, 0, (h) => mix(darken(look.stone, 0.55), darken(look.stone, 0.25), h * 0.5 + 0.5), { yaw: seed, rough: 0.2 });
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1)) * TAU + seed, d = i === 0 ? 0 : s * (0.55 + hash(seed + i) * 0.35);
    const hh = s * (i === 0 ? 2.3 : 0.9 + hash(seed + i * 3) * 0.9);
    crystal(f, [0, 0, 0], s * (i === 0 ? 0.52 : 0.34), hh, i % 3 === 2 ? lighten(color, 0.25) : color, place(x + Math.cos(a) * d, y + hh * 0.5, z + Math.sin(a) * d, -a, 1, 1, 1, i === 0 ? 0.05 : 0.42));
  }
}

/** A clay pot with a painted band. */
export function pot(f: Form, x: number, y: number, z: number, s: number, clay: RGB, band: RGB, seed: number): void {
  lathe(f, [
    { r: s * 0.5, y: 0, c: darken(clay, 0.25) },
    { r: s * 0.96, y: s * 0.5, c: clay },
    { r: s * 1.02, y: s * 0.9, c: clay, c2: band },
    { r: s * 0.84, y: s * 1.35, c: band, c2: clay },
    { r: s * 0.52, y: s * 1.65, c: lighten(clay, 0.1) },
    { r: s * 0.66, y: s * 1.88, c: lighten(clay, 0.2), hard: true },
    { r: s * 0.46, y: s * 1.88, c: darken(clay, 0.5), hard: true },
    { r: s * 0.4, y: s * 1.3, c: darken(clay, 0.75) },
  ], 10, { o: [x, y, z], turn: seed, face: (c, side, row) => (row === 2 ? (side % 2 ? c : lighten(c, 0.45)) : vary(c, 0.04, side + row * 5)) });
}

/** A post with an arm and a lantern hanging from it. */
export function lanternPost(f: Form, x: number, y: number, z: number, h: number, yaw: number, look: WoodsLook): void {
  const dx = Math.cos(yaw), dz = Math.sin(yaw);
  tube(f, [[x, y - 0.5, z], [x + dx * h * 0.03, y + h * 0.6, z + dz * h * 0.03], [x, y + h, z], [x + dx * h * 0.32, y + h * 1.06, z + dz * h * 0.32]], (t) => h * (0.06 - 0.025 * t), 6, (t) => mix(look.barkLo, look.bark, t), { faceted: true });
  lantern(f, [x + dx * h * 0.3, y + h * 1.04, z + dz * h * 0.3], h * 0.12, h * 0.1, look);
}

/** A hollow log lying from `a` to `b`: bark outside, pale rings at its open ends, moss and a few leaves on top. */
export function hollowLog(f: Form, a: V3, b: V3, r: number, look: WoodsLook, seed: number): void {
  const pts: V3[] = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + Math.sin(t * Math.PI) * r * 0.12, a[2] + (b[2] - a[2]) * t]); }
  tube(f, pts, (t) => r * (1 + 0.08 * Math.sin(t * 9 + seed)), 10, (t, n) => vary(n[1] > 0.55 ? mix(look.bark, look.moss, 0.75) : mix(look.barkLo, look.bark, 0.5 + n[1] * 0.4), 0.06, Math.round(t * 6) * 5 + Math.round(n[0] * 4)), { faceted: true });
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const l = Math.hypot(ux, uy, uz);
  for (const [p, s] of [[a, -1], [b, 1]] as const) {
    const d: V3 = [(ux / l) * s, (uy / l) * s, (uz / l) * s];
    const e = new Form();
    lathe(e, [
      { r: r * 1.03, y: 0, c: look.bark },
      { r: r * 1.03, y: r * 0.12, c: look.frame, hard: true },
      { r: r * 0.72, y: r * 0.12, c: darken(look.frame, 0.12), hard: true, c2: darken(look.barkLo, 0.5) },
      { r: r * 0.66, y: -r * 1.4, c: darken(look.barkLo, 0.8) },
      { r: 0, y: -r * 1.4, c: darken(look.barkLo, 0.85) },
    ], 10, { faceted: true });
    // Built along +Y, then turned to look out of the log's end.
    f.append(e, new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(d[0], d[1], d[2])), new THREE.Vector3(1, 1, 1)));
  }
  for (let i = 1; i < 4; i++) { const p = pts[i * 2 - 1]; leaves(f, [p[0], p[1] + r * 0.95, p[2]], r * 0.34, look, seed + i, 0, 0.6); }
}

/** A round watch-tower for the skyline: cut stone, a walk round its top, and a pointed roof with a pennant. */
export function tower(f: Form, o: V3, r: number, h: number, look: WoodsLook, roof: RGB, seed: number): void {
  const c = look.stone;
  lathe(f, [
    { r: r * 1.16, y: 0, c: darken(c, 0.3) },
    { r: r * 1.0, y: h * 0.1, c: darken(c, 0.1) },
    { r: r * 0.9, y: h * 0.66, c },
    { r: r * 1.14, y: h * 0.7, c: lighten(c, 0.1), hard: true },
    { r: r * 1.14, y: h * 0.76, c: lighten(c, 0.15), hard: true },
    { r: r * 0.86, y: h * 0.76, c: darken(c, 0.2), hard: true, c2: roof },
    { r: r * 1.24, y: h * 0.775, c: darken(roof, 0.15), hard: true },
    { r: r * 0.5, y: h * 0.9, c: roof },
    { r: 0, y: h, c: lighten(roof, 0.3) },
  ], 10, { o, turn: seed, face: (col, side, row) => (row === 3 ? (side % 2 ? col : darken(col, 0.5)) : vary(col, 0.06, side * 3 + row * 11)) });
  tube(f, [[o[0], o[1] + h, o[2]], [o[0], o[1] + h * 1.1, o[2]]], r * 0.04, 4, look.barkLo, { faceted: true });
  f.sheet([o[0], o[1] + h * 1.1, o[2]], [o[0], o[1] + h * 1.05, o[2]], [o[0] + r * 0.7, o[1] + h * 1.075, o[2] + r * 0.2], [o[0] + r * 0.7, o[1] + h * 1.076, o[2] + r * 0.2], look.glow);
}

/** A small light adrift in the air: the woods' fireflies. */
export function wisp(f: Form, c: V3, s: number, color: RGB): void {
  geo(f, c, s, s, s, 1, (h) => mix(color, lighten(color, 0.7), h * 0.5 + 0.5));
  geo(f, [c[0] - s * 1.1, c[1] + s * 0.5, c[2]], s * 0.8, s * 0.18, s * 0.5, 0, () => lighten(color, 0.8));
  geo(f, [c[0] + s * 1.1, c[1] + s * 0.5, c[2]], s * 0.8, s * 0.18, s * 0.5, 0, () => lighten(color, 0.8));
}

/** A bush: a few low masses of leaves, sometimes with berries. */
export function bushes(f: Form, x: number, y: number, z: number, s: number, look: WoodsLook, seed: number, berry: RGB | null = null): void {
  const n = 3 + Math.floor(hash(seed) * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + seed, d = i === 0 ? 0 : s * 0.75;
    const r = s * (i === 0 ? 1 : 0.6 + hash(seed + i) * 0.25);
    leaves(f, [x + Math.cos(a) * d, y + r * 0.5, z + Math.sin(a) * d], r, look, seed + i, 0, 0.75);
    if (berry && i) geo(f, [x + Math.cos(a) * (d + r * 0.5), y + r * 0.9, z + Math.sin(a) * (d + r * 0.5)], s * 0.16, s * 0.16, s * 0.16, 0, () => berry);
  }
}

/** A fern: long leaves that spring from one place and bend over. */
export function fern(f: Form, x: number, y: number, z: number, s: number, look: WoodsLook, seed: number): void {
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + seed, dx = Math.cos(a), dz = Math.sin(a);
    const l = s * (0.8 + hash(seed + i) * 0.5);
    const px = -dz, pz = dx;
    const p0: V3 = [x, y, z], p1: V3 = [x + dx * l * 0.5, y + l * 0.6, z + dz * l * 0.5], p2: V3 = [x + dx * l, y + l * 0.35, z + dz * l];
    const w = l * 0.16;
    f.sheet([p0[0] - px * w * 0.4, p0[1], p0[2] - pz * w * 0.4], [p0[0] + px * w * 0.4, p0[1], p0[2] + pz * w * 0.4], [p1[0] + px * w, p1[1], p1[2] + pz * w], [p1[0] - px * w, p1[1], p1[2] - pz * w], look.leafLo, look.leafLo, look.leaf, look.leaf);
    f.sheet([p1[0] - px * w, p1[1], p1[2] - pz * w], [p1[0] + px * w, p1[1], p1[2] + pz * w], p2, p2, look.leaf, look.leaf, look.leafHi, look.leafHi);
  }
}

/** A pond on the floor: a mossy bank, water lighter at its edge, lily pads with flowers, and bulrushes at the side. */
export function pond(f: Form, x: number, y: number, z: number, r: number, look: WoodsLook, seed: number): void {
  const water = rgb(0x3fb4e6), deep = rgb(0x2a86c8);
  const wob = (a: number) => 1 + 0.1 * Math.sin(2 * a + seed) + 0.07 * Math.sin(3 * a + seed * 2);
  lathe(f, [
    { r: r * 1.14, y: 0.15, c: darken(look.moss, 0.35) },
    { r: r * 1.08, y: 1.1, c: look.moss, hard: true },
    { r: r, y: 0.7, c: lighten(water, 0.35), hard: true },
    { r: r * 0.7, y: 0.7, c: water },
    { r: 0, y: 0.7, c: deep },
  ], 16, { o: [x, y, z], shape: wob, faceted: true });
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + seed, d = r * (0.25 + hash(seed + i) * 0.5);
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, s = r * (0.12 + hash(seed + i * 3) * 0.06);
    geo(f, [px, y + 0.9, pz], s, s * 0.08, s, 0, (h) => mix(look.leafLo, look.leaf, h * 0.5 + 0.5), { yaw: a });
    if (i % 2 === 0) geo(f, [px, y + 1.2 + s * 0.2, pz], s * 0.42, s * 0.36, s * 0.42, 0, (h) => mix(rgb(0xff8ac0), rgb(0xffffff), h * 0.5 + 0.5), { yaw: a * 2 });
  }
  for (let i = 0; i < 9; i++) {
    const a = seed + 2 + i * 0.16, d = r * wob(a) * 1.06;
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, h = r * (0.5 + hash(seed + i * 7) * 0.5);
    tube(f, [[px, y, pz], [px + (hash(i) - 0.5) * 2, y + h, pz]], 0.35, 3, look.leaf, { faceted: true });
    geo(f, [px + (hash(i) - 0.5) * 1.7, y + h * 0.86, pz], 0.9, h * 0.14, 0.9, 0, () => rgb(0x6a3a22));
  }
}
