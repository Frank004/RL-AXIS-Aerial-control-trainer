import * as THREE from 'three';
import { mix, rgb, worldKit, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, frond, geo, lathe, tube } from './gauntlet-forms.ts';
import { chunkPlan, hash, vary } from './gauntlet-meadow.ts';
import { TAU, model, rock, type KitSpec } from './fine-base.ts';

/**
 * The Jungle, a lighter hand: its hanging vines, its ropes, its great trunks and their crowns were made to the
 * owner's word two days before this (structure first, leaves second) and are kept as they are. What is made again
 * is what stood on the ground with open undersides: the bluff, the great tree's foot and the fern mound, and the
 * lianas things hang by, which were open at their ends. The trees on them keep the same build: a leaning trunk,
 * a fork, limbs, and a clump of leaves on the end of each.
 */

const J = {
  bark: rgb(0x5c3e26), barkDark: rgb(0x3a2516), vine: rgb(0x3b6e29), vineDark: rgb(0x23471a),
  leafDeep: rgb(0x285c24), leafMid: rgb(0x4e8c2c), leafSun: rgb(0x98cc38), leafGold: rgb(0xc4d448),
  rock: rgb(0x7c7a6c), rockDark: rgb(0x484b41),
};
const S = 50;
/** The Jungle's models are drawn with the material they always had, so the old and the new take the light alike. */
const SHADE = { occlusion: 0.4 };

/**
 * A new model kept the way the first models are: colours of three numbers a corner, not four, and normals stored.
 * A kit that mixed the two ways would have its material compiled for each, two more programs for the map.
 */
export function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.getAttribute('color'), out = new Float32Array(c.count * 3);
  for (let i = 0; i < c.count; i++) { out[i * 3] = c.getX(i); out[i * 3 + 1] = c.getY(i); out[i * 3 + 2] = c.getZ(i); }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  g.computeVertexNormals(); // the first models carry normals: pieces put in one cell must carry the same things
  return g;
}

/** A clump of leaves: a low faceted lump, dark underneath. */
function clump(f: Form, c: V3, r: number, detail: number, seed: number): void {
  const tone = mix(mix(J.leafMid, J.leafSun, hash(seed) * 0.9), J.leafGold, 0.22);
  geo(f, c, r, r * 0.52, r, detail, (v) => (v < -0.25 ? J.leafDeep : mix(J.leafDeep, tone, v * 0.5 + 0.5)), { yaw: seed * 1.3, rough: 0.18 });
}

/** A flat triangle that faces away from `inside`, whichever way round its corners are given. */
function outward(f: Form, inside: V3, a: V3, b: V3, c: V3, col: RGB): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * (a[0] - inside[0]) + ny * (a[1] - inside[1]) + nz * (a[2] - inside[2]) >= 0) f.flat(a, b, c, col);
  else f.flat(a, c, b, col);
}

/** A broad leaf on a liana: a small sheet seen from both sides. */
function leaf(f: Form, at: V3, a: number, l: number, col: RGB): void {
  const dx = Math.cos(a), dz = Math.sin(a), w = l * 0.32;
  f.sheet(at, [at[0] + dx * l * 0.5 - dz * w, at[1] - l * 0.12, at[2] + dz * l * 0.5 + dx * w], [at[0] + dx * l, at[1] - l * 0.38, at[2] + dz * l], [at[0] + dx * l * 0.5 + dz * w, at[1] - l * 0.12, at[2] + dz * l * 0.5 - dx * w], darken(col, 0.2), col, col, col);
}

/**
 * A broad jungle tree: a leaning trunk that forks into limbs, a clump of leaves on the end of each and one over the
 * middle, so the crown is a heap of foliage with its branches showing under it. `rich` is the tree seen alone: more
 * limbs, a finer top, and lianas let down from the crown.
 */
export function tree(f: Form, x: number, y: number, z: number, h: number, rad: number, seed: number, rich: boolean): void {
  const lx = (hash(seed) - 0.5) * rad * 0.35, lz = (hash(seed + 1) - 0.5) * rad * 0.35;
  const fork: V3 = [x + lx, y + h * 0.5, z + lz];
  tube(f, [[x, y - 1, z], [x + lx * 0.7, y + h * 0.26, z + lz * 0.7], [fork[0], fork[1] + h * 0.04, fork[2]]], (t) => rad * (0.2 - 0.09 * t), 6, (t, n) => mix(J.barkDark, J.bark, 0.25 + t * 0.4 + (n[0] + n[2] > 0 ? 0.25 : 0)), { faceted: true });
  const limbs = rich ? 5 : 3;
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * TAU + hash(seed + i * 3) * 0.7, out = rad * (0.5 + hash(seed + i * 5) * 0.16), up = h * (0.16 + hash(seed + i * 7) * 0.08);
    const tip: V3 = [fork[0] + Math.cos(a) * out, fork[1] + up, fork[2] + Math.sin(a) * out], cr = rad * (0.36 + hash(seed + i * 9) * 0.1);
    tube(f, [fork, [tip[0], tip[1] + cr * 0.2, tip[2]]], (t) => rad * (0.075 - 0.035 * t), 4, i % 2 ? J.bark : J.barkDark, { faceted: true });
    clump(f, [tip[0], tip[1] + cr * 0.3, tip[2]], cr, 0, seed + i + 1);
    if (rich && i % 2 === 0) {
      // A liana let down from under the clump, with a leaf where it ends and one where it bends.
      const vx = tip[0] + Math.cos(a + 1.2) * cr * 0.4, vz = tip[2] + Math.sin(a + 1.2) * cr * 0.4;
      const midY = tip[1] - h * (0.16 + hash(seed + i * 11) * 0.06), endY = midY - h * (0.12 + hash(seed + i * 13) * 0.1);
      const bend: V3 = [vx + (hash(seed + i * 15) - 0.5) * rad * 0.08, midY, vz + (hash(seed + i * 17) - 0.5) * rad * 0.08];
      tube(f, [[vx, tip[1] + cr * 0.1, vz], bend, [vx, endY, vz]], (t) => rad * 0.02 * (1 - t * 0.9), 3, (t) => mix(J.vineDark, J.vine, t), { faceted: true });
      leaf(f, [vx, endY + rad * 0.02, vz], a, rad * 0.17, J.leafSun);
      leaf(f, bend, a + 2.4, rad * 0.15, J.leafMid);
    }
  }
  clump(f, [fork[0], fork[1] + h * 0.3, fork[2]], rad * (rich ? 0.56 : 0.5), rich ? 1 : 0, seed);
}

/** A bluff of mossed rock: two great stones and a lesser, with a tree on each of the two. */
function bluff(seed: number): THREE.BufferGeometry {
  const H = 60;
  return plain(model(S, H, 2.5, (f) => {
    const moss = mix(J.leafDeep, J.leafMid, 0.5);
    rock(f, -5, -6, 2, 37, 27, 33, seed, J.rockDark, J.rock, { detail: 1, cap: moss, capFrom: 0.5, rough: 0.2 });
    rock(f, 20, -5, -12, 25, 20, 23, seed + 1, J.rockDark, J.rock, { detail: 1, cap: moss, capFrom: 0.55, rough: 0.22 });
    rock(f, -27, -3, -17, 14, 12, 13, seed + 2, J.rockDark, J.rock, { cap: moss, capFrom: 0.6 });
    rock(f, 14, -2, 30, 9, 7, 9, seed + 3, J.rockDark, J.rock);
    tree(f, -5, 31, 2, 24, 18, seed + 5, false);
    tree(f, 20, 22, -12, 20, 14, seed + 17, false);
  }, SHADE));
}

/**
 * The jungle's big tree, standing on its own: a low mound of moss, the thin tall fins of root a rainforest tree
 * stands on, the broad crown with its lianas, and ferns at its foot.
 */
function greatTree(seed: number): THREE.BufferGeometry {
  const H = 56;
  return plain(model(S, H, 2, (f) => {
    const moss = mix(J.leafDeep, J.barkDark, 0.35), plan = chunkPlan(seed);
    lathe(f, [
      { r: 44, y: -1.5, c: darken(moss, 0.3) },
      { r: 42, y: 1.6, c: moss, hard: true },
      { r: 22, y: 3.8, c: mix(J.leafDeep, J.leafMid, 0.3) },
      { r: 0, y: 4.4, c: mix(J.leafDeep, J.leafMid, 0.3) },
    ], 9, { shape: (a) => plan(a), turn: seed, face: (c, side, row, half) => vary(c, 0.1, seed + side * 7 + row * 13 + half) });
    for (let i = 0; i < 5; i++) {
      // A fin of root: a thin wedge from the trunk down to the ground, closed on both its sides and along its back.
      const a = (i / 5) * TAU + hash(seed + i) * 0.5, c = Math.cos(a), n = Math.sin(a), reach = 22 + hash(seed + i * 3) * 6;
      const top: V3 = [c * 4.5, 17 + hash(seed + i * 5) * 4.5, n * 4.5], foot: V3 = [c * reach, 1.5, n * reach];
      const left: V3 = [c * 5 - n * 4.2, 1.5, n * 5 + c * 4.2], right: V3 = [c * 5 + n * 4.2, 1.5, n * 5 - c * 4.2];
      const mid: V3 = [(top[0] + left[0] + right[0] + foot[0]) / 4, (top[1] + left[1] + right[1] + foot[1]) / 4, (top[2] + left[2] + right[2] + foot[2]) / 4];
      outward(f, mid, top, left, foot, J.bark);
      outward(f, mid, top, foot, right, J.barkDark);
      outward(f, mid, top, right, left, J.barkDark);
      outward(f, mid, left, right, foot, J.barkDark);
    }
    tree(f, 0, 2.5, 0, H * 0.94, 33, seed, true);
    for (let k = 0; k < 2; k++) {
      const at = 1.3 + k * 2.7 + hash(seed + k), fx = Math.cos(at) * 29, fz = Math.sin(at) * 29;
      for (let i = 0; i < 5; i++) frond(f, [fx, 3, fz], (i / 5) * TAU + hash(seed + k * 9 + i) * 0.5, 10 + hash(seed + i) * 4, 3.4, 3.5, 3, i % 2 ? J.leafSun : J.leafMid, J.leafDeep, 3);
    }
  }, SHADE));
}

/** Two stones under a spray of long fern leaves. */
function fernMound(seed: number): THREE.BufferGeometry {
  const H = 29;
  return plain(model(S, H, 2, (f) => {
    rock(f, 0, -3, 0, 26, 17, 24, seed, J.rockDark, J.rock, { detail: 1, rough: 0.2 });
    rock(f, 23, -2, -13, 16, 10, 15, seed + 1, J.rockDark, J.rock);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + hash(seed + i) * 0.4;
      frond(f, [Math.sin(a) * 12, 15, Math.cos(a) * 12], a, 27 + hash(seed + i * 3) * 11, 15, 9, 17, mix(J.leafMid, J.leafSun, hash(seed + i * 5)), J.leafMid, 4);
    }
  }, SHADE));
}

/** The lianas a clump of the canopy hangs by, going up into the trees. Each ends in a point where it meets the clump. */
function hanger(): THREE.BufferGeometry {
  const f = new Form();
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + 0.4, d = 0.3, c = i % 2 ? J.vine : J.vineDark;
    tube(f, [[Math.cos(a) * d, -0.012, Math.sin(a) * d], [Math.cos(a) * d, -0.01, Math.sin(a) * d], [Math.cos(a + 0.6) * d * 0.5, 1, Math.sin(a + 0.6) * d * 0.5]], (t) => (t < 0.25 ? 0 : 0.07 - 0.02 * (t - 0.5) * 2), 4, c, { faceted: true });
  }
  const g = plain(f.build());
  g.userData.shared = true;
  return g;
}

/** The Jungle's kit: three pieces and the hanger made again, everything else as it stood. */
export const jungleKit = (): KitSpec => {
  const old = worldKit('jungle');
  return {
    props: [
      { make: () => bluff(16), spread: 1, aspect: [0.9, 1.5], upTo: 0.38 },
      { make: () => greatTree(28), spread: 0.95, aspect: [0.9, 1.35], upTo: 0.72 },
      { make: () => fernMound(44), spread: 0.85, aspect: [0.55, 0.9], upTo: 1.01 },
    ],
    ceilingProps: old.ceilingProps!.map((p) => ({ make: () => p.geometry, spread: p.spread, aspect: p.aspect, upTo: p.upTo })),
    scatter: () => old.scatter,
    obstacles: old.obstacles.map((g) => () => g),
    heads: old.heads!.map((g) => () => g),
    hangingObstacles: old.hangingObstacles!.map((g) => () => g),
    hanger,
    hangerOver: old.hangerOver,
    ropes: old.ropes,
    material: () => old.material,
  };
};
