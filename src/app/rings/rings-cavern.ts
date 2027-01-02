import * as THREE from 'three';
import type { RingsLevel } from '../../core/rings/index.ts';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { hash } from './gauntlet-meadow.ts';
import { smooth } from './mid-shapes.ts';
import type { Beside } from './gauntlet-scenery.ts';
import type { Slices } from './rings-steps.ts';
import { sceneryDetail } from './scenery-detail.ts';

/**
 * The roof over the Caves: too high to be seen. Over the course there is the black of the sky and nothing else;
 * out of it, here and there, come spikes in patches, black at the root and lighter down to the tip, with haze
 * about their roots. Between one patch and the next there is only the dark. Nothing lights it: it is all painted in, in two draws a cell.
 */

const CELL = 62;
/** How far over the rings' tops the spikes' roots are, how much higher some are, how far from the way they reach, and how near one may come to a ring's top (u). */
export const ROOF = { over: 150, rise: 90, out: 430, teeth: 52 };
export const CAVERN_ROOF = 'cavern-roof';
export const CAVERN_HAZE = 'cavern-haze';
/** The dark overhead, the same as the sky's: a root is lost in it. */
export const CAVERN_DARK = 0x030207;

const C = { dark: rgb(CAVERN_DARK), rock: rgb(0x4a3d6c), lit: rgb(0x8d7bb8), haze: [rgb(0x5d4d92), rgb(0x3f4c8c), rgb(0x74499a)] };

/** Where the patches are: 0 between them, 1 in the middle of one. It goes by the world, so the levels of Endless agree. */
const PATCH = 250;
function patch(x: number, z: number): number {
  const a = Math.floor(x / PATCH), b = Math.floor(z / PATCH);
  let k = 0;
  for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) {
    const n = i * 17.9 + j * 43.3;
    if (hash(n) < 0.3) continue;
    const r = 70 + hash(n + 3) * 70, d = Math.hypot(x - (i + 0.2 + hash(n + 1) * 0.6) * PATCH, z - (j + 0.2 + hash(n + 2) * 0.6) * PATCH);
    k = Math.max(k, 1 - d / r);
  }
  return k;
}

/** How high the way is round (`x`, `z`): mostly that of the highest rings near it. And how far off the nearest ring is, and whose. */
export function way(levels: readonly RingsLevel[], x: number, z: number): { top: number; d: number; of: RingsLevel } {
  let d = Infinity, of = levels[0], best = -Infinity;
  const all: [number, number][] = [];
  for (const l of levels) for (const r of l.rings) {
    const e = Math.hypot(x - r.center[0], z - r.center[2]), top = r.center[1] + r.radius, w = -((e / 170) ** 2) + top / 34;
    if (e < d) { d = e; of = l; }
    all.push([w, top]);
    best = Math.max(best, w);
  }
  let sum = 0, at = 0;
  for (const [w, top] of all) { const k = Math.exp(w - best); sum += k; at += k * top; }
  return { top: at / sum, d, of };
}

/** The roof over `level`, where no joined level's rings are nearer. */
export function* cavernRoofSlices(level: RingsLevel, target: THREE.Group, beside: Beside | null): Slices {
  const levels = [beside?.before, level, beside?.after].filter((l): l is RingsLevel => !!l), mid = sceneryDetail() === 'mid';
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of level.rings) { x0 = Math.min(x0, r.center[0]); x1 = Math.max(x1, r.center[0]); z0 = Math.min(z0, r.center[2]); z1 = Math.max(z1, r.center[2]); }
  const i0 = Math.floor((x0 - ROOF.out) / CELL), i1 = Math.ceil((x1 + ROOF.out) / CELL), j0 = Math.floor((z0 - ROOF.out) / CELL), j1 = Math.ceil((z1 + ROOF.out) / CELL);
  const pos: number[] = [], col: number[] = [], banks: number[] = [], thick: number[] = [];

  /** A spike hanging from (`x`, `y`, `z`): its sides in light and in shade, a swelling or two on the way down. */
  const spike = (x: number, y: number, z: number, r: number, h: number, seed: number, great: boolean): void => {
    const sides = great && mid ? 6 : 5, steps = great && mid ? [[0, 1], [0.3, 0.6], [0.37, 0.66], [0.68, 0.28], [0.74, 0.32], [1, 0]] : great ? [[0, 1], [0.35, 0.6], [0.7, 0.28], [1, 0]] : [[0, 1], [0.5, 0.42], [1, 0]];
    const lx = (hash(seed) - 0.5) * r * 1.2, lz = (hash(seed + 1) - 0.5) * r * 1.2;
    const at = (k: number, [t, w]: number[]): V3 => { const a = ((k % sides) / sides) * Math.PI * 2 + seed, e = r * w * (0.78 + 0.44 * hash(seed + (k % sides) * 3)); return [x + Math.cos(a) * e + lx * t, y - h * t, z + Math.sin(a) * e + lz * t]; };
    const tone = (t: number, light: number): RGB => { const k = smooth((t - 0.06) * 1.25); return mix(C.dark, mix(C.rock, C.lit, light * (0.35 + 0.65 * t)), k * (0.3 + 0.7 * light)); };
    const put = (p: V3, c: RGB): void => { pos.push(...p); col.push(...c); };
    for (let i = 0; i < sides; i++) {
      const m = ((i + 0.5) / sides) * Math.PI * 2 + seed, light = Math.max(0, Math.min(1, 0.5 + 0.42 * Math.cos(m - 0.5) + 0.16 * (hash(seed + i * 7) - 0.5)));
      for (let j = 0; j + 1 < steps.length; j++) {
        const a = at(i, steps[j]), b = at(i + 1, steps[j]), c = at(i, steps[j + 1]), d = at(i + 1, steps[j + 1]), p = tone(steps[j][0], light), q = tone(steps[j + 1][0], light);
        // Wound to be seen from outside.
        put(a, p); put(b, p); put(c, q);
        if (steps[j + 1][1]) { put(b, p); put(d, q); put(c, q); }
      }
    }
  };
  /** A patch of haze, thickest in the middle and nothing at its rim. Flat: a bulge in it would show its outline. */
  const bank = (x: number, y: number, z: number, r: number, seed: number): void => {
    const sides = 11, long = 0.5 + 0.35 * hash(seed + 1), turn = hash(seed + 2) * Math.PI, cs = Math.cos(turn), sn = Math.sin(turn), c = C.haze[Math.floor(hash(seed + 3) * 3)], rings = [[0, 0.62], [0.3, 0.44], [0.58, 0.17], [0.82, 0.035], [1, 0]];
    const put = (i: number, j: number): void => {
      const a = ((i % sides) / sides) * Math.PI * 2, e = r * rings[j][0] * (0.75 + 0.5 * hash(seed + (i % sides) * 1.9)), u = Math.cos(a) * e, v = Math.sin(a) * e * long;
      banks.push(x + u * cs - v * sn, y, z + u * sn + v * cs); thick.push(...c, rings[j][1]);
    };
    for (let i = 0; i < sides; i++) for (let j = 0; j + 1 < rings.length; j++) { put(i, j); put(i, j + 1); put(i + 1, j + 1); if (j) { put(i, j); put(i + 1, j + 1); put(i + 1, j); } }
  };

  let rows = 0;
  // By the grid of the world: each place belongs to the level whose ring is nearest it.
  for (let i = i0; i < i1; i++) {
    if (++rows % 4 === 0) yield;
    for (let j = j0; j < j1; j++) {
      const n = i * 31.7 + j * 11.1, x = (i + hash(n + 1)) * CELL, z = (j + hash(n + 2)) * CELL, w = way(levels, x, z);
      if (w.of !== level || w.d > ROOF.out) continue;
      const near = w.d < 250, k = patch(x, z);
      if (k > 0 && hash(n + 3) < (mid ? 0.85 : 0.65)) {
        const root = w.top + ROOF.over + hash(n + 4) * ROOF.rise, many = 2 + Math.floor(hash(n + 5) * (mid && near ? 3.4 : 2.4));
        for (let t = 0; t < many; t++) {
          const m = n + t * 7.7, a = hash(m + 6) * Math.PI * 2, e = t ? 9 + hash(m + 7) * 26 : 0, sx = x + Math.cos(a) * e, sz = z + Math.sin(a) * e, y = root + (t ? hash(m + 8) * 14 : 0);
          // The longest of a cluster in the middle of it, the longest clusters in the middle of a patch, and none nearer the rings than it may.
          const h = Math.min(y - way(levels, sx, sz).top - ROOF.teeth, (t ? 34 + hash(m + 9) * 62 : 80 + hash(m + 9) ** 1.5 * 110) * (0.65 + 0.5 * k));
          if (h > 14) spike(sx, y, sz, h * (t ? 0.1 + hash(m + 10) * 0.07 : 0.1 + hash(m + 10) * 0.08), h, m, !t && w.d < 170);
        }
      }
      if (hash(n + 40) < (k > 0 ? (mid ? 0.5 : 0.25) : mid ? 0.07 : 0.03)) bank(x, w.top + 92 + hash(n + 41) * 95, z, 62 + hash(n + 42) * 78, n);
    }
  }
  const add = (name: string, p: number[], c: number[], size: number, material: THREE.Material): void => {
    if (!p.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, size));
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    target.add(mesh);
  };
  yield;
  add(CAVERN_ROOF, pos, col, 3, roofMaterial());
  add(CAVERN_HAZE, banks, thick, 4, hazeMaterial());
}

/** Shows or hides the haze under the roof, with the mist of the other maps (the player's setting). */
export function showCavernHaze(on: boolean): void { hazeMaterial().visible = on; }

let shared: THREE.MeshBasicMaterial | null = null;
function roofMaterial(): THREE.MeshBasicMaterial {
  if (shared) return shared;
  shared = new THREE.MeshBasicMaterial({ vertexColors: true });
  shared.userData.shared = true;
  return shared;
}

/** It adds its light to what is behind it, so far off, where the fog takes it to the dark, it is gone. */
let sharedHaze: THREE.MeshBasicMaterial | null = null;
function hazeMaterial(): THREE.MeshBasicMaterial {
  if (sharedHaze) return sharedHaze;
  sharedHaze = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  sharedHaze.userData.shared = true;
  return sharedHaze;
}
