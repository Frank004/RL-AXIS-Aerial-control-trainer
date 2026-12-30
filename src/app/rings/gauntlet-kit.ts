import type * as THREE from 'three';
import { Soup, blob, broadleaf, frustum, grassTuft, mix, outline, palm, pine, rgb, rng, type RGB, type V3 } from './rings-props.ts';
import type { GauntletWorldId } from './gauntlet-worlds.ts';

/**
 * Scenery models for the Gauntlet's four worlds, built in code like the other Rings worlds: flat-shaded
 * triangle soups with their colour in the vertices, one shared material, cached for the session.
 *
 * Three kinds of model:
 *  - a column, one unit tall and one unit in radius, stretched to carry a crown up to the course;
 *  - a crown, one unit in radius with its foot at y = 0, scaled evenly so it keeps its shape;
 *  - a floater, one unit in radius with its deck at y = 0 and its body hanging below.
 *
 * Every shape is a genre motif drawn from scratch. Nothing here has a face, a letter or a logo.
 */
export interface GauntletKit {
  /** A landmark that stands on the ground: the column and what it carries. `stem` is the column's radius as a share of the crown's. */
  landmarks: { column: THREE.BufferGeometry; crown: THREE.BufferGeometry; stem: number }[];
  /** Low shapes on the ground, seen from above. */
  ground: THREE.BufferGeometry[];
  /** Islands that float beside the course. */
  floaters: THREE.BufferGeometry[];
  /** Small things that float close to the line. */
  items: THREE.BufferGeometry[];
}

const WHITE: RGB = [1, 1, 1];
const BLACK: RGB = [0, 0, 0];
const lighten = (c: RGB, k: number): RGB => mix(c, WHITE, k);
const darken = (c: RGB, k: number): RGB => mix(c, BLACK, k);

/** A box with its own colour on top: the kit block every platform game is built from. */
function box(s: Soup, c: V3, hx: number, hy: number, hz: number, top: RGB, side: RGB): void {
  const p = (sx: number, sy: number, sz: number): V3 => [c[0] + sx * hx, c[1] + sy * hy, c[2] + sz * hz];
  const quad = (a: V3, b: V3, d: V3, e: V3, col: RGB) => { s.tri(a, b, d, col, c); s.tri(a, d, e, col, c); };
  quad(p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), top);
  quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), darken(side, 0.3));
  quad(p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), side);
  quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), side);
  quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), darken(side, 0.12));
  quad(p(1, -1, -1), p(1, -1, 1), p(1, 1, 1), p(1, 1, -1), darken(side, 0.12));
}

/** A kit block: a thin bright cap on a plain body. */
function block(s: Soup, c: V3, half: number, top: RGB, side: RGB): void {
  box(s, [c[0], c[1] - half * 0.22, c[2]], half, half * 0.78, half, side, side);
  box(s, [c[0], c[1] + half * 0.78, c[2]], half * 1.04, half * 0.22, half * 1.04, lighten(top, 0.12), top);
}

/** A round tube through `pts`. */
function tube(s: Soup, pts: readonly V3[], r: number, n: number, color: (i: number) => RGB): void {
  for (let i = 0; i + 1 < pts.length; i++) frustum(s, pts[i], pts[i + 1], r, r, n, color(i));
}

/** Points of an arch standing in the plane through `c` along the unit direction (`dx`, `dz`). */
function archPoints(c: V3, radius: number, dx: number, dz: number, steps: number, from = 0, to = Math.PI): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    out.push([c[0] + Math.cos(a) * radius * dx, c[1] + Math.sin(a) * radius, c[2] + Math.cos(a) * radius * dz]);
  }
  return out;
}

/** A gem: two pyramids foot to foot. */
function gem(s: Soup, c: V3, r: number, h: number, col: RGB): void {
  frustum(s, c, [c[0], c[1] + h, c[2]], r, 0, 6, (k) => (k % 2 ? lighten(col, 0.35) : col));
  frustum(s, c, [c[0], c[1] - h * 0.7, c[2]], r, 0, 6, (k) => (k % 2 ? col : darken(col, 0.25)));
}

/** A five-pointed star standing upright, facing along Z. */
function star(s: Soup, c: V3, radius: number, depth: number, col: RGB): void {
  const rim: V3[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 2 ? radius * 0.48 : radius;
    rim.push([c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr, c[2]]);
  }
  const front: V3 = [c[0], c[1], c[2] + depth], back: V3 = [c[0], c[1], c[2] - depth];
  for (let i = 0; i < 10; i++) {
    const a = rim[i], b = rim[(i + 1) % 10];
    s.tri(a, b, front, i % 2 ? col : lighten(col, 0.3), c);
    s.tri(a, b, back, i % 2 ? darken(col, 0.15) : col, c);
  }
}

/** A wooden barrel standing on its end, with two hoops. */
function barrel(s: Soup, c: V3, r: number, h: number, wood: RGB, hoop: RGB): void {
  const y = (t: number): V3 => [c[0], c[1] + h * t, c[2]];
  const staves = (k: number) => (k % 2 ? wood : darken(wood, 0.14));
  frustum(s, y(0), y(0.2), r * 0.82, r * 0.96, 8, staves);
  frustum(s, y(0.2), y(0.3), r * 0.98, r, 8, hoop);
  frustum(s, y(0.3), y(0.7), r, r, 8, staves);
  frustum(s, y(0.7), y(0.8), r, r * 0.98, 8, hoop);
  frustum(s, y(0.8), y(1), r * 0.96, r * 0.82, 8, staves, { capTop: darken(wood, 0.25) });
}

/** A bunch of bananas: curved fingers fanned out from one stalk. */
function bananas(s: Soup, c: V3, size: number, fingers: number): void {
  const yellow = rgb(0xffd92e), tip = rgb(0x6b4a1c);
  frustum(s, [c[0], c[1] + size * 0.95, c[2]], [c[0], c[1] + size * 1.2, c[2]], size * 0.09, size * 0.06, 5, tip);
  for (let i = 0; i < fingers; i++) {
    const a = (i / fingers) * Math.PI * 1.5 - Math.PI * 0.75;
    const dx = Math.sin(a), dz = Math.cos(a) * 0.45;
    const pts: V3[] = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      // Each finger hangs down and curls back up at its end.
      pts.push([c[0] + dx * size * (0.12 + 0.55 * Math.sin(t * 2.2)), c[1] + size * (0.95 - 1.0 * t + 0.28 * t * t), c[2] + dz * size * (0.2 + 0.6 * t)]);
    }
    for (let k = 0; k < 4; k++) {
      const r0 = size * (k === 0 ? 0.08 : 0.15), r1 = size * (k === 3 ? 0.05 : 0.15);
      frustum(s, pts[k], pts[k + 1], r0, r1, 5, k === 3 ? mix(yellow, tip, 0.35) : (kk) => (kk % 2 ? yellow : lighten(yellow, 0.25)));
    }
  }
}

/** A puffy cloud: a few flattened balls run together. */
function cloud(s: Soup, c: V3, size: number, col: RGB, seed: number): void {
  const r = rng(seed);
  const puffs = 4 + Math.floor(r() * 2);
  for (let i = 0; i < puffs; i++) {
    const t = i / (puffs - 1) - 0.5;
    const pr = size * (0.36 + 0.22 * (1 - Math.abs(t) * 1.6) + r() * 0.08);
    blob(s, [c[0] + t * size * 1.5, c[1] + pr * 0.55 + r() * size * 0.08, c[2] + (r() - 0.5) * size * 0.4], [pr, pr * 0.8, pr], 1, seed + i * 3.7, 0.05,
      (ny) => mix(darken(col, 0.14), col, ny * 0.5 + 0.5), c[1]);
  }
}

/** A round tree: a thin trunk and one ball of leaves, banded lighter round the middle. */
function roundTree(s: Soup, x: number, y: number, z: number, h: number, rad: number, trunk: RGB, leaf: RGB, seed: number, fruit: RGB | null = null): void {
  frustum(s, [x, y, z], [x, y + h - rad * 0.9, z], rad * 0.16, rad * 0.11, 6, trunk);
  const c: V3 = [x, y + h - rad * 0.55, z];
  blob(s, c, [rad, rad * 0.9, rad], 1, seed, 0.04, (ny) => (Math.abs(ny - 0.15) < 0.16 ? lighten(leaf, 0.28) : mix(darken(leaf, 0.22), leaf, ny * 0.5 + 0.5)));
  if (!fruit) return;
  const r = rng(seed * 7 + 3);
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2, up = (r() - 0.35) * 0.9;
    const k = Math.sqrt(Math.max(0, 1 - up * up));
    const p: V3 = [c[0] + Math.cos(a) * k * rad * 0.98, c[1] + up * rad * 0.88, c[2] + Math.sin(a) * k * rad * 0.98];
    blob(s, p, [rad * 0.13, rad * 0.13, rad * 0.13], 0, seed + i, 0.02, (ny) => mix(darken(fruit, 0.2), lighten(fruit, 0.2), ny * 0.5 + 0.5));
  }
}

/** A giant mushroom's cap: a dome with a pale rim and a pale underside. No spots, no face. */
function mushroomCap(s: Soup, c: V3, rad: number, h: number, cap: RGB, pale: RGB): void {
  const y = (t: number): V3 => [c[0], c[1] + h * t, c[2]];
  frustum(s, y(0.0), y(0.12), rad * 0.3, rad * 0.96, 12, pale);
  frustum(s, y(0.12), y(0.24), rad * 0.96, rad, 12, pale);
  frustum(s, y(0.24), y(0.52), rad, rad * 0.86, 12, (k) => (k % 3 === 0 ? lighten(cap, 0.18) : cap));
  frustum(s, y(0.52), y(0.8), rad * 0.86, rad * 0.56, 12, (k) => (k % 3 === 0 ? lighten(cap, 0.24) : lighten(cap, 0.06)));
  frustum(s, y(0.8), y(1), rad * 0.56, rad * 0.12, 12, lighten(cap, 0.16), { capTop: lighten(cap, 0.3) });
}

/** A small whole mushroom, for the tops of islands. */
function mushroom(s: Soup, x: number, y: number, z: number, h: number, capR: number, cap: RGB, pale: RGB): void {
  frustum(s, [x, y, z], [x, y + h * 0.6, z], capR * 0.3, capR * 0.22, 7, pale);
  mushroomCap(s, [x, y + h * 0.5, z], capR, h * 0.5, cap, pale);
}

/** A bush: three balls. */
function bush(s: Soup, x: number, y: number, z: number, size: number, leaf: RGB, seed: number): void {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + seed;
    const pr = size * (i === 0 ? 0.6 : 0.45);
    blob(s, [x + Math.cos(a) * size * 0.35, y + pr * 0.6, z + Math.sin(a) * size * 0.35], [pr, pr * 0.85, pr], 0, seed + i * 5.1, 0.1,
      (ny) => mix(darken(leaf, 0.28), lighten(leaf, 0.12), ny * 0.5 + 0.5), y);
  }
}

/** The body of a floating island under its deck at y = 0: stepped kit blocks or a ragged rock, as `kit` says. */
function islandBody(s: Soup, r: () => number, top: RGB, side: RGB, kit: boolean): void {
  if (kit) {
    box(s, [0, -0.07, 0], 0.92, 0.07, 0.92, lighten(top, 0.1), top);
    box(s, [0, -0.3, 0], 0.86, 0.16, 0.86, side, side);
    box(s, [0.06, -0.58, -0.04], 0.6, 0.14, 0.6, darken(side, 0.08), darken(side, 0.08));
    box(s, [-0.04, -0.82, 0.05], 0.34, 0.12, 0.34, darken(side, 0.16), darken(side, 0.16));
    return;
  }
  const edge = outline(r, 9, 0.12);
  frustum(s, [0, -0.1, 0], [0, 0, 0], 0.98, 0.94, 9, top, { capTop: lighten(top, 0.1), radii: edge });
  frustum(s, [0, -0.42, 0], [0, -0.1, 0], 0.7, 0.9, 9, (k) => (k % 2 ? side : lighten(side, 0.1)), { radii: edge });
  frustum(s, [0, -0.78, 0], [0, -0.42, 0], 0.36, 0.7, 9, (k) => (k % 2 ? darken(side, 0.1) : side), { radii: edge });
  frustum(s, [0, -0.78, 0], [0.05, -1.05, -0.04], 0.36, 0, 9, darken(side, 0.2), { radii: edge });
}

// ---------------------------------------------------------------------------------------------
// Meadow: giant mushrooms, round hills, coloured tubes and blocks.
// ---------------------------------------------------------------------------------------------
const MEADOW = {
  grass: rgb(0x5ec04a), grassDark: rgb(0x3f9a3c), stem: rgb(0xfff1d0),
  caps: [rgb(0xff8a2a), rgb(0x2bb8c8), rgb(0xe0509a)],
  // Red is kept for hazards: nothing in the scenery uses it.
  blue: rgb(0x3fa9f5), yellow: rgb(0xf7c62f), green: rgb(0x3fbf5a), purple: rgb(0x8a6ae0), grey: rgb(0xa3acb6),
};

function meadowKit(): GauntletKit {
  const stemColumn = (() => {
    const s = new Soup();
    frustum(s, [0, 0, 0], [0, 0.12, 0], 1.25, 1, 10, MEADOW.stem);
    frustum(s, [0, 0.12, 0], [0, 1, 0], 1, 0.78, 10, (k) => (k % 2 ? MEADOW.stem : darken(MEADOW.stem, 0.08)));
    return s.build();
  })();
  const capCrown = (cap: RGB, seed: number) => {
    const s = new Soup(), r = rng(seed);
    mushroomCap(s, [0, -0.08, 0], 1, 0.62, cap, MEADOW.stem);
    // Smaller mushrooms and a tube standing on the big cap.
    mushroom(s, 0.34, 0.4, 0.1, 0.42, 0.2, MEADOW.caps[(seed + 1) % 3], MEADOW.stem);
    mushroom(s, -0.3, 0.36, -0.24, 0.3, 0.15, MEADOW.caps[(seed + 2) % 3], MEADOW.stem);
    tube(s, archPoints([-0.1, 0.42, 0.34], 0.2, 1, 0.2, 7), 0.05, 6, (i) => (i % 2 ? MEADOW.yellow : lighten(MEADOW.yellow, 0.25)));
    for (let i = 0; i < 3; i++) grassTuft(s, r, (r() - 0.5) * 0.6, 0.44, (r() - 0.5) * 0.6, 0.08, 0.05, MEADOW.grass);
    return s.build();
  };
  const hills = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + r(), d = i === 0 ? 0 : 0.45;
      const hr = i === 0 ? 0.62 : 0.4;
      blob(s, [Math.cos(a) * d, 0, Math.sin(a) * d], [hr, hr * 0.62, hr], 1, seed + i * 9, 0.03,
        (ny) => (Math.floor(ny * 4 + 4) % 2 ? MEADOW.grass : MEADOW.grassDark), 0);
    }
    for (let i = 0; i < 4; i++) bush(s, (r() - 0.5) * 1.5, 0, (r() - 0.5) * 1.5, 0.16, MEADOW.grassDark, seed + i);
    tube(s, archPoints([0.55, 0, -0.45], 0.26, 0.7, 0.7, 8), 0.07, 7, (i) => (i % 2 ? MEADOW.blue : lighten(MEADOW.blue, 0.25)));
    return s.build();
  };
  const island = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    islandBody(s, r, MEADOW.blue, MEADOW.grey, true);
    mushroom(s, -0.4, 0, -0.3, 0.9, 0.42, MEADOW.caps[seed % 3], MEADOW.stem);
    mushroom(s, 0.5, 0, -0.5, 0.5, 0.24, MEADOW.caps[(seed + 1) % 3], MEADOW.stem);
    bush(s, 0.45, 0, 0.5, 0.3, MEADOW.grass, seed);
    // A fat tube bent over like a gate.
    tube(s, archPoints([-0.2, 0, 0.5], 0.32, 1, 0, 8), 0.1, 8, (i) => (i % 2 ? MEADOW.green : lighten(MEADOW.green, 0.2)));
    block(s, [0.55, 0.14, 0.05], 0.14, MEADOW.yellow, MEADOW.grey);
    return s.build();
  };
  const blocks = () => {
    const s = new Soup();
    // A stair of kit blocks in the air, each with its own colour on top.
    [MEADOW.blue, MEADOW.green, MEADOW.purple, MEADOW.blue].forEach((c, i) => block(s, [-0.66 + i * 0.44, -0.5 + i * 0.24, (i % 2) * 0.2], 0.2, c, MEADOW.grey));
    block(s, [0.66, 0.5, -0.3], 0.2, MEADOW.yellow, MEADOW.grey);
    return s.build();
  };
  const flower = (petal: RGB) => {
    const s = new Soup();
    // A daisy face on to the line: a round middle and six petals.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      blob(s, [Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0], [0.36, 0.36, 0.14], 0, i * 3.1, 0.03, (ny) => mix(darken(petal, 0.1), petal, ny * 0.5 + 0.5));
    }
    blob(s, [0, 0, 0.06], [0.34, 0.34, 0.2], 0, 9, 0.03, () => MEADOW.yellow);
    return s.build();
  };
  const pipes = (seed: number) => {
    const s = new Soup();
    // Fat tubes in kit colours: two bent over like gates, one snaking up, and open stubs standing beside them.
    const tones = [MEADOW.blue, MEADOW.yellow, MEADOW.green, MEADOW.purple];
    const ringed = (c: RGB) => (i: number) => (i % 2 ? c : lighten(c, 0.22));
    tube(s, archPoints([0, -0.7, 0], 0.72, 1, 0, 12), 0.2, 10, ringed(tones[seed % 4]));
    tube(s, archPoints([0.1, -0.7, 0.1], 0.42, 0.3, 0.95, 10), 0.15, 10, ringed(tones[(seed + 1) % 4]));
    const snake: V3[] = [];
    for (let i = 0; i <= 10; i++) snake.push([-0.75 + Math.sin(i * 0.9) * 0.16, -0.7 + i * 0.16, -0.5 + Math.cos(i * 0.9) * 0.16]);
    tube(s, snake, 0.13, 8, ringed(tones[(seed + 2) % 4]));
    for (const [x, z, h, k] of [[0.8, -0.55, 0.9, 3], [0.55, 0.7, 0.6, 0]] as const) {
      frustum(s, [x, -0.7, z], [x, -0.7 + h, z], 0.2, 0.2, 10, ringed(tones[(seed + k) % 4]), { capTop: darken(tones[(seed + k) % 4], 0.6) });
    }
    return s.build();
  };
  return {
    landmarks: MEADOW.caps.map((cap, i) => ({ column: stemColumn, crown: capCrown(cap, i + 3), stem: 0.24 })),
    ground: [hills(11), hills(29)],
    floaters: [island(1), island(2), blocks(), pipes(0), pipes(2)],
    items: [flower(rgb(0xffffff)), flower(rgb(0xffd0ea))],
  };
}

// ---------------------------------------------------------------------------------------------
// Grove: a great old tree, stump huts, standing stones and gems.
// ---------------------------------------------------------------------------------------------
const GROVE = {
  bark: rgb(0x7a5a3a), barkDark: rgb(0x5a4028), leafLo: rgb(0x2f8a3e), leafHi: rgb(0x7fd45a), moss: rgb(0x58b04a),
  stone: rgb(0x9a917f), thatch: rgb(0xc9a85a), teal: rgb(0x2fb5a0), gems: [rgb(0x3fe07a), rgb(0x48c8ff), rgb(0xfff06a)], lamp: rgb(0xffe9a0),
};

function groveKit(): GauntletKit {
  const trunkColumn = (() => {
    const s = new Soup(), r = rng(5);
    const bark = (k: number) => (k % 2 ? GROVE.bark : GROVE.barkDark);
    frustum(s, [0, 0, 0], [0, 0.1, 0], 1.7, 1.05, 10, bark, { radii: outline(r, 10, 0.18) });
    frustum(s, [0, 0.1, 0], [0, 1, 0], 1.05, 0.8, 10, bark);
    // A dark doorway between two roots, and roots that reach out from the foot.
    box(s, [0, 0.03, 1.02], 0.3, 0.035, 0.12, darken(GROVE.barkDark, 0.6), darken(GROVE.barkDark, 0.6));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + r();
      frustum(s, [Math.cos(a) * 0.7, 0.07, Math.sin(a) * 0.7], [Math.cos(a) * 2.2, 0, Math.sin(a) * 2.2], 0.3, 0.08, 5, GROVE.barkDark);
    }
    return s.build();
  })();
  const canopyCrown = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    frustum(s, [0, -0.05, 0], [0, 0.3, 0], 0.26, 0.2, 8, GROVE.bark);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + r() * 0.6;
      const d = i === 0 ? 0 : 0.52 + r() * 0.12;
      const c: V3 = [Math.cos(a) * d, i === 0 ? 0.62 : 0.34 + r() * 0.16, Math.sin(a) * d];
      const cr = i === 0 ? 0.56 : 0.4 + r() * 0.08;
      if (i > 0) frustum(s, [0, 0.16, 0], [c[0] * 0.8, c[1] - 0.08, c[2] * 0.8], 0.11, 0.06, 5, GROVE.barkDark);
      const tone = mix(GROVE.leafLo, GROVE.leafHi, r());
      blob(s, c, [cr, cr * 0.74, cr], 1, seed + i * 7.3, 0.12, (ny) => mix(darken(tone, 0.34), mix(tone, GROVE.leafHi, 0.5), ny * 0.5 + 0.5));
    }
    // Lanterns hanging under the leaves.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      const p: V3 = [Math.cos(a) * 0.5, 0.12, Math.sin(a) * 0.5];
      frustum(s, [p[0], p[1] + 0.16, p[2]], p, 0.008, 0.008, 3, GROVE.barkDark);
      gem(s, p, 0.045, 0.06, GROVE.lamp);
    }
    return s.build();
  };
  const hutClearing = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    blob(s, [0, 0, 0], [0.95, 0.16, 0.95], 1, seed, 0.06, (ny) => mix(GROVE.leafLo, GROVE.moss, ny * 0.5 + 0.5), 0);
    // A hut cut from a stump, with a thatched cone for a roof.
    frustum(s, [0.1, 0.1, 0.05], [0.1, 0.36, 0.05], 0.3, 0.26, 9, (k) => (k % 2 ? GROVE.bark : GROVE.barkDark));
    frustum(s, [0.1, 0.36, 0.05], [0.1, 0.42, 0.05], 0.36, 0.33, 9, GROVE.thatch);
    frustum(s, [0.1, 0.42, 0.05], [0.1, 0.62, 0.05], 0.33, 0, 9, (k) => (k % 2 ? GROVE.thatch : darken(GROVE.thatch, 0.15)));
    box(s, [0.1, 0.19, 0.33], 0.07, 0.1, 0.03, darken(GROVE.barkDark, 0.5), darken(GROVE.barkDark, 0.5));
    broadleaf(s, r, -0.5, 0.1, -0.35, 0.7, 0.36, { trunk: GROVE.bark, lo: GROVE.leafLo, hi: GROVE.leafHi }, seed);
    pine(s, r, 0.55, 0.08, -0.5, 0.6, 0.2, { trunk: GROVE.barkDark, lo: GROVE.leafLo, hi: GROVE.moss });
    // A fence of posts, and patches of gems in the grass.
    for (let i = 0; i < 6; i++) {
      const a = 2.2 + i * 0.28;
      box(s, [Math.cos(a) * 0.72, 0.16, Math.sin(a) * 0.72], 0.018, 0.07, 0.018, GROVE.thatch, GROVE.bark);
    }
    for (let i = 0; i < 6; i++) gem(s, [(r() - 0.5) * 1.3, 0.2, (r() - 0.5) * 1.3], 0.04, 0.07, GROVE.gems[i % 3]);
    return s.build();
  };
  const island = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    islandBody(s, r, GROVE.moss, GROVE.stone, false);
    broadleaf(s, r, -0.25, 0, -0.15, 1.3, 0.62, { trunk: GROVE.bark, lo: GROVE.leafLo, hi: GROVE.leafHi }, seed);
    // Standing stones in a half ring, each with a gem over it.
    for (let i = 0; i < 4; i++) {
      const a = 0.2 + i * 0.6;
      const x = Math.cos(a) * 0.62, z = Math.sin(a) * 0.62;
      box(s, [x, 0.17, z], 0.07, 0.17, 0.05, lighten(GROVE.stone, 0.12), GROVE.stone);
      gem(s, [x, 0.5, z], 0.06, 0.1, GROVE.gems[i % 3]);
    }
    for (let i = 0; i < 4; i++) grassTuft(s, r, (r() - 0.5) * 1.2, 0, (r() - 0.5) * 1.2, 0.14, 0.07, GROVE.leafHi);
    return s.build();
  };
  const bridge = () => {
    const s = new Soup();
    // A length of rope bridge: planks that sag between two pairs of posts.
    for (let i = 0; i < 9; i++) {
      const t = i / 8 - 0.5;
      box(s, [t * 1.7, -0.5 * (0.25 - t * t), 0], 0.085, 0.02, 0.2, GROVE.thatch, GROVE.bark);
    }
    for (const x of [-0.92, 0.92]) for (const z of [-0.22, 0.22]) box(s, [x, 0.06, z], 0.03, 0.2, 0.03, GROVE.thatch, GROVE.barkDark);
    for (const z of [-0.22, 0.22]) {
      const rope: V3[] = [];
      for (let i = 0; i <= 8; i++) { const t = i / 8 - 0.5; rope.push([t * 1.84, 0.24 - 0.6 * (0.25 - t * t), z]); }
      tube(s, rope, 0.012, 3, () => GROVE.barkDark);
    }
    return s.build();
  };
  const gemItem = (col: RGB) => { const s = new Soup(); gem(s, [0, 0, 0], 0.62, 1, col); return s.build(); };
  return {
    landmarks: [{ column: trunkColumn, crown: canopyCrown(7), stem: 0.2 }, { column: trunkColumn, crown: canopyCrown(19), stem: 0.17 }],
    ground: [hutClearing(13), hutClearing(31)],
    floaters: [island(4), island(8), bridge()],
    items: GROVE.gems.slice(0, 2).map(gemItem),
  };
}

// ---------------------------------------------------------------------------------------------
// Jungle: earth towers in bands, palms, barrels and bananas.
// ---------------------------------------------------------------------------------------------
const JUNGLE = {
  earth: [rgb(0x8b5a2b), rgb(0xc98a3c), rgb(0xa86a30), rgb(0xe0a85a)], grass: rgb(0x6fbf3b), grassDark: rgb(0x3f8a2a),
  trunk: rgb(0x9a6a3a), trunkDark: rgb(0x6b4a26), leafLo: rgb(0x2f8a2a), leafHi: rgb(0x8fdc4a), wood: rgb(0xb5722f), hoop: rgb(0x4a3a2a), rope: rgb(0xcaa46a),
};
const JUNGLE_PALM = { trunk: JUNGLE.trunk, trunkDark: JUNGLE.trunkDark, lo: JUNGLE.leafLo, hi: JUNGLE.leafHi };

function jungleKit(): GauntletKit {
  const earthColumn = (() => {
    const s = new Soup(), r = rng(9);
    // Bands of earth, each a little narrower than the one under it and stepped at the joint.
    const bands = 10;
    for (let i = 0; i < bands; i++) {
      const y0 = i / bands, y1 = (i + 1) / bands;
      const r0 = 1.35 - 0.5 * y0 + (i % 2 ? 0.07 : 0), r1 = 1.35 - 0.5 * y1 + (i % 2 ? 0.07 : 0);
      frustum(s, [0, y0, 0], [0, y1, 0], r0, r1, 10, JUNGLE.earth[i % 4], { radii: outline(r, 10, 0.07) });
    }
    return s.build();
  })();
  const topCrown = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    frustum(s, [0, -0.12, 0], [0, 0, 0], 0.8, 1, 10, JUNGLE.grassDark, { capTop: JUNGLE.grass, radii: outline(r, 10, 0.08) });
    // Grass hanging over the rim.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      frustum(s, [Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95], [Math.cos(a) * 1.0, -0.22 - r() * 0.2, Math.sin(a) * 1.0], 0.13, 0, 4, JUNGLE.grassDark);
    }
    palm(s, r, -0.15, 0, 0.1, 1.5, JUNGLE_PALM);
    palm(s, r, 0.45, 0, -0.3, 1.05, JUNGLE_PALM);
    barrel(s, [0.4, 0, 0.45], 0.16, 0.3, JUNGLE.wood, JUNGLE.hoop);
    barrel(s, [0.1, 0, 0.6], 0.14, 0.26, JUNGLE.wood, JUNGLE.hoop);
    bananas(s, [-0.5, 0.02, 0.45], 0.22, 5);
    return s.build();
  };
  const umbrella = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    // Flat-topped trees and broad leaves, seen from above.
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + r(), d = i === 0 ? 0 : 0.5;
      const x = Math.cos(a) * d, z = Math.sin(a) * d, h = i === 0 ? 0.9 : 0.55, cr = i === 0 ? 0.5 : 0.34;
      frustum(s, [x, 0, z], [x, h, z], 0.06, 0.04, 6, JUNGLE.trunkDark);
      frustum(s, [x, h - 0.04, z], [x, h + 0.06, z], cr, cr * 0.8, 9, JUNGLE.leafLo, { capTop: JUNGLE.leafHi, radii: outline(r, 9, 0.12) });
      frustum(s, [x, h - 0.04, z], [x, h - 0.12, z], cr, 0.05, 9, darken(JUNGLE.leafLo, 0.3));
    }
    for (let i = 0; i < 5; i++) bush(s, (r() - 0.5) * 1.6, 0, (r() - 0.5) * 1.6, 0.18, JUNGLE.leafLo, seed + i);
    return s.build();
  };
  const island = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    islandBody(s, r, JUNGLE.grass, JUNGLE.earth[0], false);
    palm(s, r, -0.3, 0, -0.2, 1.7, JUNGLE_PALM);
    palm(s, r, 0.35, 0, -0.5, 1.1, JUNGLE_PALM);
    barrel(s, [0.45, 0, 0.3], 0.2, 0.36, JUNGLE.wood, JUNGLE.hoop);
    barrel(s, [0.15, 0, 0.55], 0.18, 0.32, JUNGLE.wood, JUNGLE.hoop);
    barrel(s, [0.32, 0.34, 0.42], 0.17, 0.3, JUNGLE.wood, JUNGLE.hoop);
    bananas(s, [-0.45, 0.02, 0.5], 0.3, 5);
    return s.build();
  };
  const net = () => {
    const s = new Soup();
    // A plank deck hung on ropes, with a net full of bananas under it.
    for (let i = 0; i < 7; i++) box(s, [(i - 3) * 0.27, -0.03, 0], 0.12, 0.03, 0.42, lighten(JUNGLE.wood, 0.15), JUNGLE.wood);
    for (const x of [-0.85, 0.85]) for (const z of [-0.36, 0.36]) frustum(s, [x, 0, z], [x * 0.2, 1.1, z * 0.2], 0.018, 0.018, 3, JUNGLE.rope);
    frustum(s, [0, -0.06, 0], [0, -0.7, 0], 0.5, 0.06, 8, (k) => (k % 2 ? JUNGLE.rope : darken(JUNGLE.rope, 0.3)));
    bananas(s, [0, -0.5, 0], 0.36, 6);
    barrel(s, [0.55, 0, 0], 0.18, 0.32, JUNGLE.wood, JUNGLE.hoop);
    return s.build();
  };
  const bunch = (() => { const s = new Soup(); bananas(s, [0, -0.5, 0], 0.85, 5); return s.build(); })();
  const barrelItem = (() => { const s = new Soup(); barrel(s, [0, -0.6, 0], 0.55, 1.2, JUNGLE.wood, JUNGLE.hoop); return s.build(); })();
  return {
    landmarks: [{ column: earthColumn, crown: topCrown(3), stem: 0.62 }, { column: earthColumn, crown: topCrown(17), stem: 0.55 }],
    ground: [umbrella(21), umbrella(43)],
    floaters: [island(6), island(12), net()],
    items: [bunch, barrelItem],
  };
}

// ---------------------------------------------------------------------------------------------
// Dream: round trees, puffy clouds, rainbows and stars, all in pastel.
// ---------------------------------------------------------------------------------------------
const DREAM = {
  cream: rgb(0xfff0d6), pole: [rgb(0xffb3d9), rgb(0xfff7fb)], lilac: rgb(0x9c8cff), mint: rgb(0x8fe8c4), pink: rgb(0xff8ec7), leaf: rgb(0x7fd98a),
  trunk: rgb(0xc9925a), cloud: rgb(0xffffff), star: rgb(0xffe14a), fruit: rgb(0xffa23a),
  rainbow: [rgb(0xff8ab0), rgb(0xffb84a), rgb(0xfff06a), rgb(0x7fe08a), rgb(0x6ab8ff), rgb(0xb08aff)],
};

function dreamKit(): GauntletKit {
  const poleColumn = (() => {
    const s = new Soup();
    // A candy pole in bands of two colours.
    const bands = 12;
    for (let i = 0; i < bands; i++) frustum(s, [0, i / bands, 0], [0, (i + 1) / bands, 0], 1, 1, 10, DREAM.pole[i % 2]);
    frustum(s, [0, 0, 0], [0, 0.03, 0], 1.6, 1, 10, DREAM.pole[1]);
    return s.build();
  })();
  const treeCrown = (seed: number, leaf: RGB, fruit: RGB | null) => {
    const s = new Soup();
    // One big round tree on a cushion of cloud, with a star standing on it.
    cloud(s, [0, -0.12, 0], 0.9, DREAM.cloud, seed);
    roundTree(s, 0, 0.1, 0, 1.5, 0.72, DREAM.trunk, leaf, seed, fruit);
    roundTree(s, 0.62, 0.1, 0.3, 0.6, 0.26, DREAM.trunk, DREAM.pink, seed + 5);
    roundTree(s, -0.6, 0.1, -0.35, 0.5, 0.22, DREAM.trunk, DREAM.mint, seed + 9);
    star(s, [0, 1.72, 0], 0.2, 0.06, DREAM.star);
    return s.build();
  };
  const domes = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    const tones = [DREAM.mint, DREAM.pink, DREAM.lilac];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + r(), d = i === 0 ? 0 : 0.5;
      const hr = i === 0 ? 0.58 : 0.36, tone = tones[(i + seed) % 3];
      blob(s, [Math.cos(a) * d, 0, Math.sin(a) * d], [hr, hr * 0.7, hr], 1, seed + i * 9, 0.02,
        (ny) => (Math.floor(ny * 5 + 5) % 2 ? tone : lighten(tone, 0.35)), 0);
    }
    cloud(s, [0.5, 0.05, -0.55], 0.4, DREAM.cloud, seed + 2);
    roundTree(s, -0.6, 0, 0.5, 0.5, 0.2, DREAM.trunk, DREAM.leaf, seed + 4);
    return s.build();
  };
  const island = (seed: number) => {
    const s = new Soup(), r = rng(seed);
    islandBody(s, r, DREAM.lilac, DREAM.cream, true);
    roundTree(s, -0.3, 0, -0.25, 1.3, 0.5, DREAM.trunk, seed % 2 ? DREAM.pink : DREAM.leaf, seed, seed % 2 ? null : DREAM.fruit);
    roundTree(s, 0.5, 0, -0.5, 0.7, 0.26, DREAM.trunk, DREAM.mint, seed + 3);
    star(s, [0.45, 0.3, 0.4], 0.24, 0.07, DREAM.star);
    cloud(s, [-0.4, 0, 0.55], 0.36, DREAM.cloud, seed + 7);
    return s.build();
  };
  const rainbow = () => {
    const s = new Soup();
    // A rainbow from one cloud to another.
    DREAM.rainbow.forEach((c, i) => tube(s, archPoints([0, -0.2, 0], 0.92 - i * 0.07, 1, 0, 12), 0.04, 4, () => c));
    cloud(s, [-0.82, -0.35, 0], 0.42, DREAM.cloud, 3);
    cloud(s, [0.82, -0.35, 0], 0.42, DREAM.cloud, 8);
    return s.build();
  };
  const puff = (() => { const s = new Soup(); cloud(s, [0, -0.3, 0], 0.7, DREAM.cloud, 14); return s.build(); })();
  const starItem = (() => { const s = new Soup(); star(s, [0, 0, 0], 1, 0.3, DREAM.star); return s.build(); })();
  return {
    landmarks: [
      { column: poleColumn, crown: treeCrown(5, DREAM.leaf, DREAM.fruit), stem: 0.2 },
      { column: poleColumn, crown: treeCrown(11, DREAM.pink, null), stem: 0.18 },
      { column: poleColumn, crown: treeCrown(23, DREAM.mint, null), stem: 0.18 },
    ],
    ground: [domes(2), domes(7)],
    floaters: [island(2), island(5), rainbow(), puff],
    items: [starItem],
  };
}

const BUILDERS: Record<GauntletWorldId, () => GauntletKit> = { meadow: meadowKit, grove: groveKit, jungle: jungleKit, dream: dreamKit };
const kits = new Map<GauntletWorldId, GauntletKit>();

/** The cached model set of a Gauntlet world, built on first use. */
export function gauntletKit(id: GauntletWorldId): GauntletKit {
  let kit = kits.get(id);
  if (!kit) {
    kit = BUILDERS[id]();
    kits.set(id, kit);
  }
  return kit;
}
