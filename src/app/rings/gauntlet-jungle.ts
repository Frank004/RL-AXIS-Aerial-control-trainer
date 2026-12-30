import * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, frond, geo, lathe, lighten, place, slab, tube } from './gauntlet-forms.ts';
import { hash, vary, type ChunkLook } from './gauntlet-meadow.ts';
import type { WoodsLook } from './gauntlet-grove.ts';

/**
 * The jungle's own models: bent palms with fruit hanging under their crowns, huts on stilts with
 * thatched roofs, rope bridges, barrels and crates, painted poles, a cart on a trestle track, and
 * balloons tied to what stands on the ground.
 */

const TAU = Math.PI * 2;

export const JUNGLE_CHUNK: ChunkLook = {
  top: rgb(0x79d23a), topHi: rgb(0xb2ea52), topLo: rgb(0x4fb22e),
  side: rgb(0x3f9e2a), hem: rgb(0x2a7a24),
  earth: [rgb(0x5a2e16), rgb(0x8a4a1e), rgb(0xb5682a), rgb(0xd68a3a), rgb(0xa85a24)],
  stone: rgb(0xd6c29a), pebble: rgb(0xf2d08a),
};

/** The jungle's greens and woods, for the shared leaf, vine, fern and bush models. */
export const JUNGLE_WOODS: WoodsLook = {
  bark: rgb(0x9a6a3a), barkLo: rgb(0x5e3a1c), barkHi: rgb(0xc08a4a),
  leaf: rgb(0x3aaa2e), leafHi: rgb(0xb6e84a), leafLo: rgb(0x1a6e26),
  door: rgb(0xd0862e), frame: rgb(0xf2d59a), glow: rgb(0xffd23a),
  stone: rgb(0xcbb78e), moss: rgb(0x6fc23a),
};

const YELLOW = rgb(0xffd21f);
const THATCH = rgb(0xe0b04a);
const ROPE = rgb(0xe6cf9a);

/** A hand of bananas hanging from `p`: curved fruit fanned round a stalk. */
export function bananas(f: Form, p: V3, s: number, seed: number): void {
  tube(f, [p, [p[0], p[1] - s * 0.8, p[2]]], s * 0.12, 4, rgb(0x6a8a2a), { faceted: true });
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + seed, dx = Math.cos(a), dz = Math.sin(a);
    const y = p[1] - s * 0.8;
    tube(f, [[p[0] + dx * s * 0.15, y, p[2] + dz * s * 0.15], [p[0] + dx * s * 0.75, y - s * 0.7, p[2] + dz * s * 0.75], [p[0] + dx * s * 0.8, y - s * 1.6, p[2] + dz * s * 0.8], [p[0] + dx * s * 0.45, y - s * 2.2, p[2] + dz * s * 0.45]],
      (t) => s * (0.2 + 0.16 * Math.sin(t * Math.PI)), 5, (t) => (t > 0.92 ? rgb(0x6a4a1c) : mix(lighten(YELLOW, 0.2), darken(YELLOW, 0.12), t)), { faceted: true, caps: rgb(0x6a4a1c) });
  }
}

/** A palm: a trunk in rings that bends toward `yaw`, a crown of long leaves that arch and hang, nuts at their roots, and fruit under them when `fruit`. */
export function palm(f: Form, x: number, y: number, z: number, h: number, yaw: number, look: WoodsLook, seed: number, fruit = false): void {
  const dx = Math.cos(yaw), dz = Math.sin(yaw);
  const bend = h * (0.16 + hash(seed) * 0.14);
  const N = 10;
  const spine: V3[] = [];
  for (let i = 0; i <= N; i++) { const t = i / N; spine.push([x + dx * bend * t * t, y - 0.5 + (h + 0.5) * t, z + dz * bend * t * t]); }
  const r = h * 0.045;
  // Each ring of the trunk swells at its top.
  tube(f, spine, (t) => r * (1.5 - 0.6 * t) * (1 + 0.16 * ((t * N) % 1)), 8, (t) => vary(mix(look.barkLo, look.barkHi, ((t * N) % 1) * 0.8 + 0.1), 0.05, Math.floor(t * N)), { faceted: true });
  const top = spine[N];
  const leavesN = 9;
  for (let i = 0; i < leavesN; i++) {
    const a = (i / leavesN) * TAU + seed;
    const len = h * (0.42 + hash(seed + i) * 0.12);
    frond(f, [top[0], top[1] - r * 0.4, top[2]], a, len, len * 0.34, len * (0.2 + (i % 2) * 0.16), len * (0.5 + (i % 3) * 0.14), look.leafHi, look.leaf, 6);
  }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + seed; geo(f, [top[0] + Math.cos(a) * r * 1.5, top[1] - r * 1.4, top[2] + Math.sin(a) * r * 1.5], r * 1.1, r * 1.2, r * 1.1, 0, (v) => mix(look.barkLo, look.bark, v * 0.5 + 0.5), { yaw: a }); }
  if (fruit) bananas(f, [top[0] - dx * r * 2.4, top[1] - r * 2.2, top[2] - dz * r * 2.4], h * 0.05, seed);
}

/** A barrel: staves that bulge between two iron hoops, and a lid set in its top. */
export function barrel(f: Form, o: V3, r: number, wood: RGB, hoop: RGB, seed: number, m?: THREE.Matrix4): void {
  const h = r * 2.5;
  const b = new Form();
  lathe(b, [
    { r: r * 0.8, y: 0, c: darken(wood, 0.3) },
    { r: r * 0.92, y: h * 0.16, c: wood, c2: hoop },
    { r: r * 0.97, y: h * 0.26, c: hoop, c2: wood },
    { r: r * 1.04, y: h * 0.5, c: lighten(wood, 0.08) },
    { r: r * 0.97, y: h * 0.74, c: wood, c2: hoop },
    { r: r * 0.92, y: h * 0.84, c: hoop, c2: wood },
    { r: r * 0.8, y: h, c: lighten(wood, 0.12), hard: true },
    { r: r * 0.7, y: h, c: lighten(wood, 0.2), hard: true },
    { r: r * 0.68, y: h * 0.95, c: wood },
    { r: 0, y: h * 0.95, c: lighten(wood, 0.1) },
  ], 12, { turn: seed, face: (c, side, row) => (row === 1 || row === 4 ? c : vary(c, 0.09, side * 5 + seed)) });
  f.append(b, m ?? new THREE.Matrix4().setPosition(o[0], o[1], o[2]));
}

/** A crate of planks with a frame round each face. */
export function crate(f: Form, o: V3, s: number, wood: RGB, yaw: number): void {
  slab(f, o, s, s * 2, s, lighten(wood, 0.1), wood, { bevel: s * 0.06, yaw, shade: 0.2 });
  const dark = darken(wood, 0.28);
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  for (const [ex, ez] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    slab(f, [o[0] + (ex * cs + ez * sn) * s * 0.96, o[1], o[2] + (-ex * sn + ez * cs) * s * 0.96], s * 0.14, s * 2.02, s * 0.14, dark, dark, { bevel: 0, yaw });
  }
  slab(f, [o[0], o[1] + s * 1.86, o[2]], s * 1.06, s * 0.16, s * 1.06, lighten(dark, 0.1), dark, { bevel: s * 0.03, yaw });
  slab(f, [o[0], o[1], o[2]], s * 1.06, s * 0.16, s * 1.06, dark, dark, { bevel: 0, yaw });
}

/** A carved, painted pole: stacked drums, each with its own band, wings on one of them and horns on top. */
export function totem(f: Form, o: V3, h: number, r: number, paints: readonly RGB[], wood: RGB, seed: number): void {
  const n = Math.max(3, Math.round(h / (r * 1.7)));
  const dh = h / n;
  for (let i = 0; i < n; i++) {
    const p = paints[(i + seed) % paints.length];
    const y = o[1] + dh * i;
    const w = r * (i % 2 ? 0.9 : 1.05);
    lathe(f, [
      { r: w * 0.9, y: 0, c: darken(wood, 0.25) },
      { r: w, y: dh * 0.12, c: wood, c2: p },
      { r: w * 1.06, y: dh * 0.36, c: p, c2: wood },
      { r: w, y: dh * 0.62, c: wood, c2: lighten(p, 0.3) },
      { r: w * 1.04, y: dh * 0.8, c: lighten(p, 0.3), c2: wood },
      { r: w * 0.9, y: dh, c: lighten(wood, 0.1) },
      { r: 0, y: dh, c: lighten(wood, 0.1) },
    ], 8, { o: [o[0], y, o[2]], turn: seed + i * 0.39, face: (c, side, row) => (row === 1 ? (side % 2 ? c : darken(c, 0.25)) : row === 3 ? (side % 2 ? darken(c, 0.2) : c) : c) });
    if (i === n - 2) {
      for (const s of [-1, 1]) {
        f.sheet([o[0] + s * w, y + dh * 0.2, o[2]], [o[0] + s * w * 3, y + dh * 0.9, o[2]], [o[0] + s * w * 2.6, y + dh * 0.25, o[2]], [o[0] + s * w, y + dh * 0.7, o[2]], p, lighten(p, 0.3), p, darken(p, 0.2));
      }
    }
  }
  for (const s of [-1, 1]) tube(f, [[o[0] + s * r * 0.5, o[1] + h, o[2]], [o[0] + s * r * 1.3, o[1] + h + r * 0.7, o[2]], [o[0] + s * r * 1.5, o[1] + h + r * 1.9, o[2]]], (t) => r * (0.3 - 0.24 * t), 5, lighten(wood, 0.5), { faceted: true });
}

/** A torch on a stake. */
export function torch(f: Form, x: number, y: number, z: number, h: number, wood: RGB): void {
  tube(f, [[x, y - 0.5, z], [x, y + h, z]], h * 0.05, 5, wood, { faceted: true });
  lathe(f, [{ r: h * 0.06, y: 0, c: darken(wood, 0.3) }, { r: h * 0.14, y: h * 0.12, c: darken(wood, 0.5) }, { r: 0, y: h * 0.12, c: darken(wood, 0.6) }], 6, { o: [x, y + h, z], faceted: true });
  geo(f, [x, y + h * 1.26, z], h * 0.1, h * 0.2, h * 0.1, 0, (v) => mix(rgb(0xff9a1a), rgb(0xfff08a), v * 0.5 + 0.5), { yaw: x });
}

/**
 * A hut on stilts: a round floor of planks on bent legs, a wall of canes with a doorway, a thatched
 * roof that hangs low and ragged, a ladder down to the ground and a torch by the door. Its floor
 * is `H` above `o` and `R` in radius; the doorway looks toward `face`.
 */
export function stiltHut(f: Form, o: V3, H: number, R: number, look: WoodsLook, seed: number, face = -Math.PI / 2): void {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + seed, dx = Math.cos(a), dz = Math.sin(a);
    tube(f, [[o[0] + dx * R * 1.0, o[1] - 0.5, o[2] + dz * R * 1.0], [o[0] + dx * R * 0.7, o[1] + H * 0.55, o[2] + dz * R * 0.7], [o[0] + dx * R * 0.78, o[1] + H, o[2] + dz * R * 0.78]], R * 0.085, 6, (t) => vary(mix(look.barkLo, look.bark, t), 0.06, i), { faceted: true });
    const b = ((i + 1) / 5) * TAU + seed;
    tube(f, [[o[0] + dx * R * 0.86, o[1] + H * 0.25, o[2] + dz * R * 0.86], [o[0] + Math.cos(b) * R * 0.74, o[1] + H * 0.78, o[2] + Math.sin(b) * R * 0.74]], R * 0.045, 4, look.barkLo, { faceted: true });
  }
  const fy = o[1] + H;
  lathe(f, [
    { r: R * 0.9, y: -R * 0.12, c: darken(look.bark, 0.3) },
    { r: R * 1.08, y: -R * 0.1, c: look.bark, hard: true },
    { r: R * 1.08, y: 0, c: look.barkHi, hard: true },
    { r: 0, y: 0, c: lighten(look.barkHi, 0.15) },
  ], 14, { o: [o[0], fy, o[2]], turn: seed, face: (c, side) => vary(c, 0.1, side * 3 + seed) });
  // The wall: canes, light and dark turn about, with the doorway left dark.
  const wr = R * 0.72, wh = R * 0.85, sides = 14;
  const doorSide = Math.round((((face - seed) / TAU) % 1 + 1) % 1 * sides) % sides;
  lathe(f, [
    { r: wr, y: 0, c: darken(look.frame, 0.25) },
    { r: wr * 1.03, y: wh * 0.72, c: look.frame },
    { r: wr, y: wh, c: look.frame },
  ], sides, { o: [o[0], fy, o[2]], turn: seed, face: (c, side, row) => (side === doorSide && row === 0 ? darken(look.barkLo, 0.6) : side % 2 ? c : darken(c, 0.16)) });
  // The roof.
  lathe(f, [
    { r: wr * 0.9, y: wh * 0.9, c: darken(THATCH, 0.4) },
    { r: R * 1.3, y: wh * 0.66, c: darken(THATCH, 0.2), hard: true },
    { r: R * 1.0, y: wh * 1.2, c: THATCH },
    { r: R * 0.55, y: wh * 1.9, c: lighten(THATCH, 0.12) },
    { r: R * 0.16, y: wh * 2.5, c: lighten(THATCH, 0.22) },
    { r: 0, y: wh * 2.72, c: lighten(THATCH, 0.3) },
  ], 14, { o: [o[0], fy, o[2]], turn: seed + 0.2, rise: (a, i) => (i === 1 ? -Math.abs(Math.sin(a * 7 + seed)) * wh * 0.24 : 0), face: (c, side, row) => vary(c, 0.1, side * 7 + row * 3) });
  geo(f, [o[0], fy + wh * 2.75, o[2]], R * 0.13, R * 0.13, R * 0.13, 0, () => look.barkLo);
  // The ladder and the torch.
  const dx = Math.cos(face), dz = Math.sin(face), px = -dz, pz = dx;
  const foot: V3 = [o[0] + dx * R * 1.75, o[1], o[2] + dz * R * 1.75], head: V3 = [o[0] + dx * R * 1.05, fy, o[2] + dz * R * 1.05];
  for (const s of [-1, 1]) tube(f, [[foot[0] + px * R * 0.2 * s, foot[1] - 0.5, foot[2] + pz * R * 0.2 * s], [head[0] + px * R * 0.2 * s, head[1] + R * 0.15, head[2] + pz * R * 0.2 * s]], R * 0.035, 4, look.bark, { faceted: true });
  const rungs = Math.max(3, Math.round(H / (R * 0.28)));
  for (let i = 1; i < rungs; i++) { const t = i / rungs; const c: V3 = [foot[0] + (head[0] - foot[0]) * t, foot[1] + (head[1] - foot[1]) * t, foot[2] + (head[2] - foot[2]) * t]; tube(f, [[c[0] - px * R * 0.22, c[1], c[2] - pz * R * 0.22], [c[0] + px * R * 0.22, c[1], c[2] + pz * R * 0.22]], R * 0.03, 4, look.barkHi, { faceted: true }); }
  torch(f, head[0] + px * R * 0.5, fy, head[2] + pz * R * 0.5, R * 0.5, look.barkLo);
}

/** A bridge of planks hung on ropes from `a` to `b`, sagging by `sag` in its middle, with a post at each end. */
export function ropeBridge(f: Form, a: V3, b: V3, sag: number, look: WoodsLook, width = 7): void {
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const ux = (b[0] - a[0]) / len, uz = (b[2] - a[2]) / len, px = -uz, pz = ux;
  const n = Math.max(6, Math.round(len / 5.5));
  const at = (t: number, side: number, up: number): V3 => [a[0] + (b[0] - a[0]) * t + px * side, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * sag + up, a[2] + (b[2] - a[2]) * t + pz * side];
  const yaw = Math.atan2(-uz, ux);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const c = at(t, 0, 0);
    slab(f, [c[0], c[1] - 0.5, c[2]], (len / n) * 0.42, 1, width, vary(look.barkHi, 0.14, i), look.bark, { bevel: 0.25, yaw: yaw + (hash(i) - 0.5) * 0.1 });
  }
  for (const s of [-1, 1]) {
    const rail: V3[] = [], low: V3[] = [];
    for (let i = 0; i <= 12; i++) { rail.push(at(i / 12, s * width, 7)); low.push(at(i / 12, s * width, 0)); }
    tube(f, rail, 0.55, 4, ROPE, { faceted: true });
    tube(f, low, 0.45, 4, darken(ROPE, 0.15), { faceted: true });
    for (let i = 1; i < 12; i += 2) tube(f, [low[i], rail[i]], 0.3, 3, darken(ROPE, 0.1), { faceted: true });
    for (const e of [a, b]) tube(f, [[e[0] + px * s * width, e[1] - 4, e[2] + pz * s * width], [e[0] + px * s * width, e[1] + 10, e[2] + pz * s * width]], 1.3, 6, (t) => mix(look.barkLo, look.barkHi, t), { faceted: true, caps: look.barkHi });
  }
}

/** A cart track on a trestle from `a` to `b`: frames of timber, two rails on sleepers, and a cart with its load of fruit. */
export function trestle(f: Form, a: V3, b: V3, look: WoodsLook, seed: number): void {
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const ux = (b[0] - a[0]) / len, uz = (b[2] - a[2]) / len, px = -uz, pz = ux;
  const yaw = Math.atan2(-uz, ux);
  const at = (d: number, side: number, y: number): V3 => [a[0] + ux * d + px * side, y, a[2] + uz * d + pz * side];
  const frames = Math.max(2, Math.round(len / 46));
  for (let i = 0; i <= frames; i++) {
    const d = (len * i) / frames;
    for (const s of [-1, 1]) tube(f, [at(d, s * 12, -0.5), at(d, s * 6, a[1])], 1.5, 5, (t) => vary(mix(look.barkLo, look.bark, t), 0.06, i), { faceted: true });
    tube(f, [at(d, -11, a[1] * 0.3), at(d, 7, a[1] * 0.85)], 0.9, 4, look.barkLo, { faceted: true });
    tube(f, [at(d, -8, a[1]), at(d, 8, a[1])], 1.3, 5, look.bark, { faceted: true });
  }
  for (const s of [-1, 1]) {
    tube(f, [at(-6, s * 6, a[1] + 1), at(len + 6, s * 6, a[1] + 1)], 1.5, 5, look.barkHi, { faceted: true });
    tube(f, [at(-6, s * 4, a[1] + 3.2), at(len + 6, s * 4, a[1] + 3.2)], 0.6, 4, rgb(0x8a8f98), { faceted: true });
  }
  const sleepers = Math.round(len / 9);
  for (let i = 0; i <= sleepers; i++) { const c = at((len * i) / sleepers, 0, a[1] + 1.6); slab(f, c, 1.3, 1.1, 6.6, look.bark, look.barkLo, { bevel: 0.2, yaw }); }
  // The cart.
  const c = at(len * (0.3 + hash(seed) * 0.4), 0, a[1] + 5.4);
  slab(f, c, 7, 6.5, 5.4, rgb(0x6a7078), rgb(0x565c64), { bevel: 0.8, yaw });
  slab(f, [c[0], c[1] + 5.6, c[2]], 7.4, 1.2, 5.8, rgb(0x8a9098), rgb(0x767c84), { bevel: 0.3, yaw });
  for (const s of [-1, 1]) for (const e of [-1, 1]) geo(f, [c[0] + ux * e * 4.4 + px * s * 4.6, a[1] + 4.6, c[2] + uz * e * 4.4 + pz * s * 4.6], 1.9, 1.9, 1.9, 0, () => rgb(0x3a3e46), { yaw });
  for (let i = 0; i < 5; i++) geo(f, [c[0] + (hash(seed + i) - 0.5) * 8, c[1] + 7.6 + hash(seed + i * 3) * 1.6, c[2] + (hash(seed + i * 5) - 0.5) * 5], 2.4, 2, 2.4, 0, (v) => mix(darken(YELLOW, 0.15), lighten(YELLOW, 0.2), v * 0.5 + 0.5), { yaw: i, rough: 0.12 });
}

/** A balloon on a string tied down at `foot`. */
export function balloon(f: Form, foot: V3, h: number, s: number, color: RGB, seed: number): void {
  const lean = hash(seed) * TAU;
  const top: V3 = [foot[0] + Math.cos(lean) * h * 0.12, foot[1] + h, foot[2] + Math.sin(lean) * h * 0.12];
  tube(f, [foot, [foot[0] + Math.cos(lean) * h * 0.02, foot[1] + h * 0.5, foot[2] + Math.sin(lean) * h * 0.02], top], 0.22, 3, ROPE, { faceted: true });
  geo(f, [top[0], top[1] + s * 1.15, top[2]], s, s * 1.2, s, 1, (v) => mix(darken(color, 0.2), lighten(color, 0.3), v * 0.5 + 0.5), { yaw: seed });
  lathe(f, [{ r: s * 0.24, y: -s * 0.2, c: darken(color, 0.3) }, { r: 0, y: s * 0.12, c: color }], 5, { o: top, faceted: true });
}

/** A parrot on the wing: a body, a hooked beak, a tail and two wings held up. */
export function parrot(f: Form, c: V3, s: number, yaw: number, body: RGB, wing: RGB): void {
  const g = new Form();
  geo(g, [0, 0, 0], 0.5, 0.5, 1, 0, (v) => mix(darken(body, 0.15), lighten(body, 0.15), v * 0.5 + 0.5));
  geo(g, [0, 0.3, 0.9], 0.38, 0.38, 0.4, 0, () => lighten(body, 0.1));
  geo(g, [0, 0.22, 1.3], 0.14, 0.2, 0.26, 0, () => rgb(0xffc21a));
  g.sheet([0, 0, -0.8], [-0.25, 0.1, -2], [0, 0.1, -2.3], [0.25, 0.1, -2], wing);
  for (const k of [-1, 1]) g.sheet([k * 0.3, 0.1, 0.5], [k * 2.2, 1.3, 0.2], [k * 2.5, 1.1, -0.6], [k * 0.3, 0.1, -0.5], wing, lighten(wing, 0.3), darken(wing, 0.1), wing);
  f.append(g, place(c[0], c[1], c[2], yaw, s, s, s));
}

/** A table mountain for the skyline: sheer cut sides in bands, a green top and a white thread of falling water. */
export function mesa(f: Form, o: V3, r: number, h: number, look: ChunkLook, seed: number): void {
  lathe(f, [
    { r: r * 1.2, y: 0, c: look.earth[0] },
    { r: r * 0.98, y: h * 0.12, c: look.earth[1] },
    { r: r * 0.9, y: h * 0.5, c: look.earth[2] },
    { r: r * 0.94, y: h * 0.86, c: look.earth[3], hard: true, c2: look.side },
    { r: r * 1.0, y: h * 0.9, c: look.side },
    { r: r * 0.92, y: h, c: look.top, hard: true },
    { r: 0, y: h * 1.03, c: look.topHi },
  ], 11, { o, turn: seed, shape: (a) => 1 + 0.08 * Math.sin(3 * a + seed) + 0.05 * Math.sin(5 * a + seed * 2), face: (c, side, row) => vary(c, 0.08, side * 5 + row * 13) });
  const a = seed * 1.3 - 1.4;
  const x = o[0] + Math.cos(a) * r * 0.98, z = o[2] + Math.sin(a) * r * 0.98;
  f.sheet([x - r * 0.06, o[1] + h * 0.9, z], [x + r * 0.06, o[1] + h * 0.9, z], [x + r * 0.1, o[1], z], [x - r * 0.1, o[1], z], rgb(0xdff6ff), rgb(0xdff6ff), rgb(0x9fdcf5), rgb(0x9fdcf5));
}
