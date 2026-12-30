import type * as THREE from 'three';
import { rgb, rng, type RGB, type V3 } from './rings-props.ts';
import { Form, lighten, place, slab } from './gauntlet-forms.ts';
import {
  GREEN_PIPE, bridge, bush, cloud, coin, fence, flowers, foam, hill, mass, mushroom, pipeRun, roundTree, shade, standPipe, tuft,
  type GroveLook, type MassLook, type MushroomLook, type TerraceLook, type TreeLook, type WoodLook,
} from './gauntlet-parts.ts';
import { meadowSet } from './gauntlet-meadow.ts';
import type { GauntletWorldId } from './gauntlet-worlds.ts';

/**
 * What each Gauntlet world is dressed with, and how. A world does not scatter things: it builds
 * sets. Every set stands in the sea or on a landmass that does, a bridge joins two landmasses, and
 * the only things in the air are clouds and the coins beside them.
 *
 * The composer (gauntlet-scenery.ts) walks the course and hands each set a `Site`: a place beside,
 * over or under the line with the room it has.
 */
export interface Site {
  /** A steady 0..1 value for this site and `salt`. */
  h(salt: number): number;
  /** A whole number for seeding a model. */
  seed(salt: number): number;
  /** The course's height here, and its lowest and highest within a couple of rings. */
  y: number;
  lo: number;
  hi: number;
  /** Radius of the rings here. */
  ringR: number;
  /** The course's heading (yaw about the vertical). */
  yaw: number;
  /** A point `lat` to this site's side of the line and `fwd` along it, at height `y`. */
  at(lat: number, fwd: number, y: number): V3;
  /** True when a column `r` in radius standing at `p` is clear of the line and of every piece, seen from above. */
  clearPlan(p: V3, r: number): boolean;
  /** True when a ball `r` in radius at `p` is clear of the line and of every piece. */
  clear(p: V3, r: number): boolean;
  /** The nearest distance from the line at which a column `r` in radius, `fwd` along, has room; -1 when there is none. */
  room(r: number, from: number, fwd?: number): number;
  /** Geometry built to fit this place. */
  f: Form;
  /** A shared model, placed. `dressing` marks what a struggling machine may drop. */
  put(model: THREE.BufferGeometry, m: THREE.Matrix4, dressing?: boolean): void;
}

export interface WorldSet {
  /** A set close beside the line. */
  near(s: Site): void;
  /** A larger set farther out. */
  mid(s: Site): void;
  /** Shapes for the skyline. */
  far(s: Site): void;
  /** Something that crosses the line, over it or under it. */
  crossing(s: Site): void;
  /** Something low in the sea under the line. */
  under(s: Site): void;
  /** Clouds, and what keeps them company. */
  sky(s: Site): void;
  /** What a landing pad stands on: `o` is its foot in the sea, `R` its radius and `H` its height. */
  support(f: Form, o: V3, R: number, H: number, seed: number): void;
}

export interface Look {
  mass: MassLook;
  tree: TreeLook;
  wood: WoodLook;
  shroom: MushroomLook;
  caps: RGB[];
  flowers: RGB[];
  hill: [RGB, RGB];
  foam: RGB;
  cloud: [RGB, RGB];
  gold: RGB;
  blocks: RGB[];
  blockBody: RGB;
}

const LOOKS: Record<GauntletWorldId, Look> = {
  meadow: {
    mass: { top: rgb(0x6fd13f), topHi: rgb(0x9fe65c), lip: rgb(0x55c53c), lipLo: rgb(0x2f9a34), body: [rgb(0xa8551f), rgb(0xe08a3a)], seam: rgb(0xf7bd6a), foam: rgb(0xbfe9ff), layer: 13 },
    tree: { trunk: rgb(0x8a5a34), leaf: rgb(0x2f9e3c), leafHi: rgb(0x9be85a) },
    wood: { plank: rgb(0xd9a45c), post: rgb(0x8a5a34), rope: rgb(0xe8d2a0) },
    shroom: { stem: rgb(0xfff1d8), gill: rgb(0xf3d9b4), rim: rgb(0xfff7e8), spot: rgb(0xfff4dc) },
    caps: [rgb(0xff7a1a), rgb(0xf2408c), rgb(0x18b4d8), rgb(0xffc21a)],
    flowers: [rgb(0xffffff), rgb(0xffd23a), rgb(0xff8ac0)],
    hill: [rgb(0x3fae3c), rgb(0x8ee05a)],
    foam: rgb(0xbfe9ff),
    cloud: [rgb(0xf6f8ff), rgb(0xc9c6fa)],
    gold: rgb(0xffc41a),
    blocks: [rgb(0x3fa9f5), rgb(0xf7c62f), rgb(0xf2619a), rgb(0x4fc85a), rgb(0x8a6ae0)],
    blockBody: rgb(0xb4bcc6),
  },
  grove: {
    mass: { top: rgb(0x4fbf5a), topHi: rgb(0x8fe07a), lip: rgb(0x3aa850), lipLo: rgb(0x1f7a3c), body: [rgb(0x7a6a58), rgb(0x94826c)], seam: rgb(0xb8a688), foam: rgb(0xd6f5e6), layer: 12 },
    tree: { trunk: rgb(0x6b4a2c), leaf: rgb(0x1f8a3e), leafHi: rgb(0x7fd45a) },
    wood: { plank: rgb(0xc9a85a), post: rgb(0x6b4a2c), rope: rgb(0xe0cc98) },
    shroom: { stem: rgb(0xf2ead2), gill: rgb(0xe0d2ac), rim: rgb(0xfaf4e0), spot: rgb(0xf4eed8) },
    caps: [rgb(0x2fb5a0), rgb(0xb6d84a), rgb(0x48a8e8)],
    flowers: [rgb(0xfff06a), rgb(0xffffff), rgb(0x7ae0ff)],
    hill: [rgb(0x1f8a44), rgb(0x6fd06a)],
    foam: rgb(0xd6f5e6),
    cloud: [rgb(0xf4fff8), rgb(0xa8d8c8)],
    gold: rgb(0xffc41a),
    blocks: [rgb(0x2fb5a0), rgb(0xb6d84a), rgb(0x48a8e8)],
    blockBody: rgb(0x9a917f),
  },
  jungle: {
    mass: { top: rgb(0x7fcf3b), topHi: rgb(0xb4ea5a), lip: rgb(0x5fb832), lipLo: rgb(0x2f8a2a), body: [rgb(0x8b5a2b), rgb(0xb5782f), rgb(0xa0662c)], seam: rgb(0xe0a85a), foam: rgb(0xfff3c4), layer: 10 },
    tree: { trunk: rgb(0x9a6a3a), leaf: rgb(0x2f8a2a), leafHi: rgb(0x9fe04a) },
    wood: { plank: rgb(0xc98a3c), post: rgb(0x6b4a26), rope: rgb(0xcaa46a) },
    shroom: { stem: rgb(0xf6e6c2), gill: rgb(0xe6cc98), rim: rgb(0xfff3d6), spot: rgb(0xfff0cc) },
    caps: [rgb(0xf2a81a), rgb(0x6fbf3b), rgb(0xe0703a)],
    flowers: [rgb(0xffe14a), rgb(0xff9a3a), rgb(0xffffff)],
    hill: [rgb(0x2f7a2a), rgb(0x8ad04a)],
    foam: rgb(0xfff3c4),
    cloud: [rgb(0xfffaf0), rgb(0xf0c890)],
    gold: rgb(0xffc41a),
    blocks: [rgb(0x6fbf3b), rgb(0xf2a81a), rgb(0xe0703a)],
    blockBody: rgb(0x9a6532),
  },
  dream: {
    mass: { top: rgb(0xb4a6ff), topHi: rgb(0xdcd4ff), lip: rgb(0x9c8cff), lipLo: rgb(0x7a68e0), body: [rgb(0xffe6c4), rgb(0xfff4e0)], seam: rgb(0xffffff), foam: rgb(0xffffff), layer: 14 },
    tree: { trunk: rgb(0xc9925a), leaf: rgb(0x5fc88a), leafHi: rgb(0xb4f2c4) },
    wood: { plank: rgb(0xfff0d6), post: rgb(0xffb3d9), rope: rgb(0xffffff) },
    shroom: { stem: rgb(0xfff7ee), gill: rgb(0xffe0ee), rim: rgb(0xffffff), spot: rgb(0xfffbe8) },
    caps: [rgb(0xff8ec7), rgb(0x8fe8c4), rgb(0xffd86a)],
    flowers: [rgb(0xffffff), rgb(0xfff06a), rgb(0x8fe8c4)],
    hill: [rgb(0xe08ac8), rgb(0xffc8e8)],
    foam: rgb(0xffffff),
    cloud: [rgb(0xffffff), rgb(0xe8c8f4)],
    gold: rgb(0xffd23a),
    blocks: [rgb(0x9c8cff), rgb(0xff8ec7), rgb(0x8fe8c4)],
    blockBody: rgb(0xfff0d6),
  },
};

// ---------------------------------------------------------------------------------------------
// Shared models: what stands on top of a landmass, built once at radius 1 with the turf at y = 0.
// ---------------------------------------------------------------------------------------------

export interface Models { toppers: THREE.BufferGeometry[]; small: THREE.BufferGeometry[]; clouds: THREE.BufferGeometry[]; coin: THREE.BufferGeometry }

function buildModels(look: Look): Models {
  const turf = look.mass.top;
  const lift = 0.012;
  const tree = (f: Form, x: number, z: number, h: number, seed: number, detail = 1) => { shade(f, x, lift, z, h * 0.3, turf); roundTree(f, x, 0, z, h, look.tree, seed, detail); };
  const shrub = (f: Form, x: number, z: number, size: number, seed: number) => { shade(f, x, lift, z, size * 0.9, turf); bush(f, x, 0, z, size, look.tree.leaf, look.tree.leafHi, seed); };
  const tufts = (f: Form, count: number, seed: number) => {
    const r = rng(seed * 61 + 9);
    for (let i = 0; i < count; i++) { const a = r() * 6.28, d = 0.25 + r() * 0.6; tuft(f, Math.cos(a) * d, 0, Math.sin(a) * d, 0.06 + r() * 0.03, look.tree.leaf, a); }
  };
  const orchard = (seed: number) => {
    const f = new Form();
    tree(f, -0.34, -0.2, 0.74, seed);
    tree(f, 0.3, -0.38, 0.52, seed + 3);
    tree(f, 0.12, 0.42, 0.4, seed + 5);
    shrub(f, -0.5, 0.36, 0.2, seed + 1);
    shrub(f, 0.58, 0.12, 0.16, seed + 2);
    flowers(f, -0.1, 0, 0.08, 0.2, 0.034, look.flowers, 10, seed);
    tufts(f, 7, seed);
    return f.build();
  };
  const hills = (seed: number) => {
    const f = new Form();
    // Tall round hills, striped, with a tree beside them and a fence round the front.
    shade(f, -0.14, lift, -0.1, 0.48, turf);
    hill(f, [-0.14, 0, -0.1], 0.36, 0.95, look.hill[0], look.hill[1]);
    shade(f, 0.34, lift, -0.3, 0.3, turf);
    hill(f, [0.34, 0, -0.3], 0.23, 0.5, look.hill[0], look.hill[1], 10);
    tree(f, 0.42, 0.34, 0.46, seed);
    fence(f, [-0.74, 0, 0.36], 1.3, 0.58, 0.1, look.wood);
    flowers(f, -0.02, 0, 0.5, 0.2, 0.034, look.flowers, 9, seed + 4);
    shrub(f, 0.7, 0, 0.14, seed + 2);
    tufts(f, 6, seed);
    return f.build();
  };
  const pipeYard = (seed: number) => {
    const f = new Form();
    // Three pipes of different heights, as they stand in the genre, with bushes at their feet.
    for (const [x, z, h] of [[-0.36, 0.06, 0.5], [0.06, -0.22, 0.82], [0.46, 0.1, 0.34]] as const) {
      shade(f, x, lift, z, 0.27, turf);
      standPipe(f, [x, 0, z], 0.17, h);
    }
    shrub(f, -0.02, 0.44, 0.2, seed);
    shrub(f, -0.66, -0.26, 0.15, seed + 1);
    flowers(f, 0.5, 0, 0.52, 0.18, 0.034, look.flowers, 8, seed + 2);
    tufts(f, 6, seed);
    return f.build();
  };
  const shroomRing = (seed: number) => {
    const f = new Form();
    for (const [x, z, h, cr, k] of [[-0.1, -0.1, 0.5, 0.36, 0], [0.5, 0.2, 0.24, 0.2, 1], [-0.5, 0.42, 0.16, 0.14, 2]] as const) {
      shade(f, x, lift, z, cr * 0.75, turf);
      mushroom(f, [x, 0, z], h, cr, look.caps[(seed + k) % 3], look.shroom, seed + k);
    }
    shrub(f, 0.2, 0.58, 0.17, seed);
    flowers(f, 0.1, 0, -0.62, 0.16, 0.034, look.flowers, 7, seed + 3);
    tufts(f, 7, seed);
    return f.build();
  };
  const steps = (seed: number) => {
    const f = new Form();
    // A stair of kit blocks standing on the turf, and a tree behind it.
    const b = 0.14;
    shade(f, -0.2, lift, -0.12, 0.62, turf);
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k <= i; k++) {
        const top = look.blocks[(i + seed) % look.blocks.length];
        const x = -0.5 + i * b * 2.04, y = k * b * 2;
        if (k < i) { slab(f, [x, y, -0.12], b, b * 2, b, look.blockBody, look.blockBody, { bevel: b * 0.12, shade: 0.12 }); continue; }
        slab(f, [x, y, -0.12], b, b * 1.5, b, look.blockBody, look.blockBody, { bevel: 0, shade: 0.12 });
        slab(f, [x, y + b * 1.5, -0.12], b * 1.06, b * 0.5, b * 1.06, lighten(top, 0.12), top, { bevel: b * 0.14, shade: 0.1 });
      }
    }
    tree(f, 0.5, 0.36, 0.5, seed);
    shrub(f, -0.4, 0.5, 0.18, seed);
    flowers(f, 0.02, 0, 0.5, 0.2, 0.034, look.flowers, 8, seed + 1);
    tufts(f, 6, seed);
    return f.build();
  };
  const small = (seed: number) => {
    const f = new Form();
    tree(f, -0.12, -0.1, 0.72, seed);
    shrub(f, 0.44, 0.3, 0.24, seed);
    flowers(f, -0.3, 0, 0.46, 0.22, 0.05, look.flowers, 6, seed);
    tufts(f, 4, seed);
    return f.build();
  };
  const cloudModel = (seed: number) => { const f = new Form(); cloud(f, [0, -0.3, 0], 1, look.cloud[0], look.cloud[1], seed); return f.build(); };
  const coinModel = (() => { const f = new Form(); coin(f, [0, 0, 0], 1, look.gold); return f.build(); })();
  return {
    toppers: [orchard(3), hills(7), pipeYard(11), shroomRing(4), steps(2), orchard(21)],
    small: [small(5), small(9)],
    clouds: [cloudModel(3), cloudModel(8), cloudModel(14)],
    coin: coinModel,
  };
}

// ---------------------------------------------------------------------------------------------
// The sets
// ---------------------------------------------------------------------------------------------

const TAU = Math.PI * 2;

function buildSet(id: GauntletWorldId): WorldSet {
  const look = LOOKS[id];
  const models = gauntletModels(id);
  const pick = <T>(list: readonly T[], k: number): T => list[Math.min(list.length - 1, Math.floor(k * list.length))];

  /** A landmass with something growing on it, and sometimes a smaller one joined to it by a bridge. */
  const plateau = (s: Site): void => {
    const R = 26 + s.h(1) * 16;
    const fwd = (s.h(4) - 0.5) * 36;
    const lat = s.room(R * 1.08, s.ringR + R + 18 + s.h(2) * 24, fwd);
    if (lat < 0) return;
    const H = Math.max(18, s.y - 12 - s.h(3) * 26);
    const o = s.at(lat, fwd, 0);
    mass(s.f, o, R, H, look.mass, s.seed(5));
    s.put(pick(models.toppers, s.h(6)), place(o[0], H, o[2], s.h(7) * TAU, R * 0.94));
    if (s.h(8) > 0.6) return;
    // The neighbour stands farther out, never between this one and the line.
    const R2 = R * (0.5 + s.h(9) * 0.18), gap = 18 + s.h(10) * 14;
    const ang = (s.h(11) - 0.5) * 1.5;
    const reach = R + gap + R2;
    const o2 = s.at(lat + Math.cos(ang) * reach, fwd + Math.sin(ang) * reach, 0);
    if (!s.clearPlan(o2, R2 * 1.08)) return;
    const H2 = Math.max(14, H + (s.h(12) - 0.6) * 12);
    mass(s.f, o2, R2, H2, look.mass, s.seed(13));
    if (s.h(14) < 0.5) mushroom(s.f, [o2[0], H2, o2[2]], R2 * 0.8, R2 * 0.55, pick(look.caps, s.h(15)), look.shroom, s.seed(16));
    else s.put(pick(models.small, s.h(15)), place(o2[0], H2, o2[2], s.h(16) * TAU, R2 * 0.94));
    const dx = o2[0] - o[0], dz = o2[2] - o[2], d = Math.hypot(dx, dz);
    bridge(s.f, [o[0] + (dx / d) * R * 0.86, H, o[2] + (dz / d) * R * 0.86], [o2[0] - (dx / d) * R2 * 0.86, H2, o2[2] - (dz / d) * R2 * 0.86], look.wood);
  };

  /** Giant mushrooms standing in the sea, the tallest with its cap over the height of the line. */
  const shroomStand = (s: Site): void => {
    const sizes = [1, 0.66, 0.46];
    const tall = s.y + 4 + s.h(1) * 18;
    for (let i = 0; i < 3; i++) {
      const R = (24 + s.h(2) * 8) * sizes[i];
      const fwd = [-6, 46, -52][i] + (s.h(3 + i) - 0.5) * 14;
      const lat = s.room(R * 1.04, s.ringR + R + 14 + (i ? 10 + s.h(6 + i) * 34 : s.h(6) * 12), fwd);
      if (lat < 0) continue;
      const H = Math.max(16, tall * [1, 0.62, 0.4][i]);
      mushroom(s.f, s.at(lat, fwd, 0), H, R, look.caps[(i + s.seed(9)) % look.caps.length], look.shroom, s.seed(10 + i), look.foam);
    }
  };

  /** Pipes standing in the sea in a row, each a different height; one of them may turn its mouth aside. */
  const pipeStand = (s: Site): void => {
    const r = 8 + s.h(1) * 2.5;
    const count = 3 + Math.floor(s.h(2) * 2);
    const heights = [0.55, 1, 0.74, 0.4];
    const tall = Math.max(40, s.y - 4 + s.h(3) * 22);
    const turn = s.h(4) < 0.4 ? Math.floor(s.h(5) * count) : -1;
    for (let i = 0; i < count; i++) {
      const fwd = (i - (count - 1) / 2) * r * 3.1;
      const lat = s.room(r * 1.3, s.ringR + r * 1.3 + 14 + s.h(6) * 16 + (i % 2) * r * 1.2, fwd);
      if (lat < 0) continue;
      const H = Math.max(14, tall * heights[(i + s.seed(7)) % 4]);
      const o = s.at(lat, fwd, 0);
      if (i === turn && H > r * 6) {
        // Up, out away from the line, and up again to an open mouth.
        const out = s.at(lat + r * 4.2, fwd, 0);
        pipeRun(s.f, [o, [o[0], H * 0.55, o[2]], [out[0], H * 0.55, out[2]], [out[0], H, out[2]]], r, { openStart: true, openEnd: true, bend: 1.9 });
        foam(s.f, o, r, look.foam, s.seed(8 + i));
      } else {
        standPipe(s.f, o, r, H, GREEN_PIPE, look.foam);
      }
    }
  };

  /** A big landmass with two things growing on it and a giant mushroom or a pipe standing among them. */
  const bigPlateau = (s: Site): void => {
    const R = 52 + s.h(1) * 26;
    const fwd = (s.h(2) - 0.5) * 60;
    const lat = s.room(R * 1.08, s.ringR + R + 80 + s.h(3) * 110, fwd);
    if (lat < 0) return;
    const H = Math.max(26, s.y - 34 + s.h(4) * 50);
    const o = s.at(lat, fwd, 0);
    mass(s.f, o, R, H, look.mass, s.seed(5));
    const a0 = s.h(6) * TAU;
    for (let i = 0; i < 2; i++) {
      const a = a0 + i * 2.5;
      s.put(pick(models.toppers, s.h(7 + i)), place(o[0] + Math.cos(a) * R * 0.44, H, o[2] + Math.sin(a) * R * 0.44, s.h(9 + i) * TAU, R * 0.46));
    }
    const a = a0 + 4.4;
    const p: V3 = [o[0] + Math.cos(a) * R * 0.4, H, o[2] + Math.sin(a) * R * 0.4];
    if (s.h(11) < 0.5) mushroom(s.f, p, 26 + s.h(12) * 20, 17 + s.h(13) * 8, pick(look.caps, s.h(14)), look.shroom, s.seed(15));
    else standPipe(s.f, p, 8, 18 + s.h(12) * 18);
    // A pipe out of its side that bends down into the sea.
    if (s.h(16) < 0.45 && H > 44) {
      const b = a0 + 1.2 + s.h(17);
      const dx = Math.cos(b), dz = Math.sin(b), r = 7, y = H * 0.5;
      const end: V3 = [o[0] + dx * (R + 26), 0, o[2] + dz * (R + 26)];
      if (s.clearPlan(end, r * 1.5)) {
        pipeRun(s.f, [[o[0] + dx * R * 0.6, y, o[2] + dz * R * 0.6], [end[0], y, end[2]], end], r, { openEnd: true, bend: 2.4 });
        foam(s.f, end, r, look.foam, s.seed(18));
      }
    }
  };

  /** Round hills far off, for the skyline. */
  const hills = (s: Site): void => {
    const lat = 520 + s.h(1) * 380;
    const fwd = (s.h(2) - 0.5) * 200;
    for (let i = 0; i < 2; i++) {
      const R = (90 + s.h(3 + i) * 60) * (i ? 0.62 : 1);
      const o = s.at(lat + i * R * 0.9, fwd + (i ? R * 1.1 : 0), 0);
      hill(s.f, o, R, R * (1.1 + s.h(5 + i) * 0.7), look.hill[0], look.hill[1], 14);
      foam(s.f, o, R, look.foam, s.seed(7 + i), 9);
    }
  };

  /** A pipe that rises from the sea on one side of the line, crosses over it or under it, and goes down on the other. */
  const pipeCrossing = (s: Site): void => {
    const r = 9 + s.h(1) * 3;
    const over = s.h(2) < 0.6 || s.lo < 70;
    const y = over ? s.hi + s.ringR + r + 22 + s.h(3) * 14 : s.lo - s.ringR - r - 20 - s.h(3) * 10;
    if (!over && y < r * 3) return;
    const reach = s.ringR + r + 46 + s.h(4) * 34;
    const fwd = (s.h(5) - 0.5) * 10;
    // Square across the line: the two feet are the same distance out, one on either side.
    const a = s.at(reach, fwd, 0), b = s.at(-reach, fwd, 0);
    if (!s.clearPlan(a, r * 1.4) || !s.clearPlan(b, r * 1.4)) return;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      if (!s.clear([a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t], r + 6)) return;
    }
    pipeRun(s.f, [a, [a[0], y, a[2]], [b[0], y, b[2]], b], r, { openStart: true, openEnd: true, bend: 2.6 });
    foam(s.f, a, r, look.foam, s.seed(6));
    foam(s.f, b, r, look.foam, s.seed(7));
  };

  /** A low islet in the sea under the line, seen from above. */
  const islet = (s: Site): void => {
    const R = 16 + s.h(1) * 12, H = 6 + s.h(2) * 4;
    if (s.lo - H < 52) return;
    const o = s.at((s.h(3) - 0.5) * 60, (s.h(4) - 0.5) * 60, 0);
    if (!s.clear([o[0], H + R * 0.9, o[2]], R + 4)) return;
    mass(s.f, o, R, H, look.mass, s.seed(5));
    s.put(pick(models.small, s.h(6)), place(o[0], H, o[2], s.h(7) * TAU, R * 0.9), true);
  };

  /** A cloud high over the level; and now and then one beside the line with a row of coins over it. */
  const clouds = (s: Site): void => {
    // The second of the pair is there less than half the time, which keeps a level within its triangles.
    for (let i = 0; i < (s.h(16) < 0.4 ? 2 : 1); i++) {
      const size = 46 + s.h(1 + i) * 60;
      const p = s.at(120 + s.h(3 + i) * 520, (s.h(5 + i) - 0.5) * 160, s.hi + 90 + s.h(7 + i) * 150);
      s.put(models.clouds[1 + (i % 2)], place(p[0], p[1], p[2], s.yaw + (s.h(9 + i) - 0.5) * 0.8, size), true);
    }
    if (s.h(11) > 0.5) return;
    const size = 20 + s.h(12) * 10;
    const lat = s.ringR + size * 1.1 + 20 + s.h(13) * 16;
    const p = s.at(lat, (s.h(14) - 0.5) * 30, s.y - 6 + s.h(15) * 26);
    if (!s.clear(p, size * 1.2 + 6)) return;
    s.put(models.clouds[0], place(p[0], p[1], p[2], s.yaw + Math.PI / 2, size));
    // The coins stand in an arc over the cloud, face on to the car as it comes.
    const n = 5;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1) - 0.5;
      const q = s.at(lat, (s.h(14) - 0.5) * 30 + t * size * 1.6, p[1] + size * (0.92 - t * t * 0.9));
      if (s.clear(q, 6)) s.put(models.coin, place(q[0], q[1], q[2], s.yaw, 2.6));
    }
  };

  return {
    near: (s) => {
      const k = s.h(0);
      if (k < 0.42) plateau(s);
      else if (k < 0.7) shroomStand(s);
      else pipeStand(s);
    },
    mid: bigPlateau,
    far: hills,
    crossing: pipeCrossing,
    under: islet,
    sky: clouds,
    support: (f, o, R, H, seed) => mass(f, o, R, H, look.mass, seed),
  };
}

/** The grove's own colours: bark, leaf, moss, lamplight, doors, roofs and stone. */
export const GROVE_LOOK: GroveLook = {
  bark: rgb(0x8a5c34), barkDark: rgb(0x5c3a20), leaf: rgb(0x1f8f3e), leafHi: rgb(0x8fe05a), moss: rgb(0x5fc048),
  glow: rgb(0xffd45a), door: rgb(0x2a1808), roof: rgb(0x2fa35a), stone: rgb(0x9a968a),
};

/** The colours of a world's square-shouldered terraces, taken from its landmasses. */
export function terraceOf(look: Look): TerraceLook {
  const m = look.mass;
  return { top: m.top, topHi: m.topHi, lip: m.lip, lipLo: m.lipLo, body: m.body[1] ?? m.body[0], bodyHi: m.seam, band: m.body[0], foam: m.foam };
}

/** The colours a world is painted in. */
export function gauntletLook(id: GauntletWorldId): Look { return LOOKS[id]; }

const modelCache = new Map<GauntletWorldId, Models>();
/** The shared models of a world, built on first use. */
export function gauntletModels(id: GauntletWorldId): Models {
  let m = modelCache.get(id);
  if (!m) { m = buildModels(LOOKS[id]); modelCache.set(id, m); }
  return m;
}

const sets = new Map<GauntletWorldId, WorldSet>();

/** The sets of a Gauntlet world, with their shared models built on first use. */
export function gauntletSet(id: GauntletWorldId): WorldSet {
  let set = sets.get(id);
  if (!set) {
    set = id === 'meadow' ? meadowSet() : buildSet(id);
    sets.set(id, set);
  }
  return set;
}

