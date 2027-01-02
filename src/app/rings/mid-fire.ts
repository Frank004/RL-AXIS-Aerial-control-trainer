import type * as THREE from 'three';
import { mix, rgb, type RGB, type V3 } from './rings-props.ts';
import { Form, darken, geo, lathe, lighten, place, tube } from './gauntlet-forms.ts';
import { hash, vary } from './gauntlet-meadow.ts';
import { TAU, model, rock, type KitSpec } from './fine-base.ts';
import { farModel, type LandLook } from './gauntlet-land.ts';
import { Skin, keep, prism, roundNoise, roundRidge, smooth, tuft, wander } from './mid-shapes.ts';
import { fireKit } from './fine-fire.ts';
import { highGround, lowGround, type GroundLook, type IsleSpec } from './rings-isles.ts';

/**
 * The Fire in mid poly: volcanoes with gullies worn into their sides and lava that runs down them in one
 * piece, spikes that are bundles of basalt columns breaking off in steps, and the country round the level.
 * Lava is told from rock by how red it is (fine-base.ts), so rock here keeps its red under 0.5.
 */

const F = {
  rock: rgb(0x46302f), dark: rgb(0x1d1517), ash: rgb(0x6b5a57), pale: rgb(0x857672), crust: rgb(0x5a2620),
  lava: rgb(0xff5a14), hot: rgb(0xffb02e), deep: rgb(0xe8300c), char: rgb(0x161011), straw: rgb(0x7d6a48),
};
const S = 50;

/** Lava along its way: brightest where it comes out. */
const lavaAt = (k: number): RGB => (k < 0.35 ? mix(F.hot, F.lava, k / 0.35) : mix(F.lava, F.deep, (k - 0.35) / 0.65));

/** A puddle of lava on the ground, its edge uneven. */
function puddle(f: Form, x: number, z: number, r: number, y: number, seed: number): void {
  lathe(f, [{ r, y: y - 0.8, c: F.deep }, { r: r * 0.9, y, c: F.lava, hard: true }, { r: 0, y: y + 0.1, c: F.hot }], 9, {
    o: [x, 0, z], turn: seed, faceted: true, shape: (a) => 0.72 + 0.36 * roundNoise(a / TAU, 5, seed),
  });
}

/** A volcano: a cone worn into ridges that steepens to a broken rim, a lake of lava in it, and streams that find their way down the gullies. */
function volcano(seed: number, H: number): THREE.BufferGeometry {
  const R = 44, sides = 18, rows = 8;
  const rimAt = (u: number): number => 1 - 0.11 * roundNoise(u, 5, seed + 2);
  const skin = new Skin(rows, sides, (u, t) => {
    const a = u * TAU, worn = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 0.3 + 0.05;
    const r = R * (0.2 + 0.8 * (1 - t) ** 1.75) * (1 - worn * (1 - roundRidge(u, 7, seed))) * (0.96 + 0.08 * hash(seed + Math.round(u * 44) * 1.9 + t * 31));
    return [Math.cos(a) * r, t === 0 ? -1.5 : H * t * (1 - (1 - rimAt(u)) * t ** 4), Math.sin(a) * r];
  });
  const rim = skin.rings[rows];
  // The gullies deep enough to lead a stream, the deepest first.
  const gullies = Array.from({ length: 44 }, (_, i) => i / 44).filter((u) => { const d = (v: number): number => roundRidge(v, 7, seed); return d(u) <= d(u - 1 / 44) && d(u) < d(u + 1 / 44); }).slice(0, 3);
  return model(S, H, 2.5, (f) => {
    skin.draw(f, (u, t, n) => {
      const worn = 1 - roundRidge(u, 7, seed), c = mix(mix(F.rock, F.pale, 0.15 + 0.6 * (1 - worn)), F.dark, worn * 0.85);
      return vary(mix(mix(F.dark, c, smooth(t * 5 + 0.25)), F.crust, smooth((t - 0.72) * 4) * 0.7), 0.07, seed + n);
    });
    // Inside the rim, down to the lake.
    for (let i = 0; i < sides; i++) {
      const a = rim[i], b = rim[(i + 1) % sides], low = (p: V3): V3 => [p[0] * 0.62, H * 0.8, p[2] * 0.62];
      f.quad(a, low(a), low(b), b, F.crust, F.dark, F.dark, F.crust);
    }
    for (let i = 0; i < 2; i++) {
      const a = (gullies[0] ?? 0) * TAU + 1.3 + i * 2.4, d = 33, r = 14 - i * 3, h = H * (0.25 - i * 0.05);
      lathe(f, [{ r: r * 1.1, y: -1.5, c: F.dark }, { r: r * 0.66, y: h * 0.45, c: F.rock, hard: true }, { r: r * 0.34, y: h * 0.85, c: F.ash, hard: true }, { r: r * 0.24, y: h, c: F.ash, hard: true }, { r: 0, y: h * 0.86, c: F.crust }], 9, {
        o: [Math.cos(a) * d, 0, Math.sin(a) * d], turn: seed + i, shape: (v, _y, k) => 0.84 + 0.2 * hash(seed + i * 9 + k * 3.1 + Math.round((v / TAU) * 9)),
        face: (c, side, row, half) => vary(c, 0.1, seed + side * 7 + row * 13 + half),
      });
    }
    for (let i = 0; i < 4; i++) {
      const a = hash(seed + 30 + i) * TAU, r = 2.4 + hash(seed + 40 + i) * 2.6;
      rock(f, Math.cos(a) * 44, -1, Math.sin(a) * 44, r, r * 0.8, r * 0.9, seed + i, F.dark, F.ash);
    }
  }, {
    glow: (f) => {
      const lake: V3[] = rim.map((p) => [p[0] * 0.7, H * 0.84, p[2] * 0.7]);
      lake.forEach((p, i) => f.flat([0, H * 0.84, 0], lake[(i + 1) % sides], p, F.hot, F.lava, F.lava));
      gullies.forEach((u, i) => {
        const end = i < 2 ? 0.03 : 0.3 + hash(seed + i) * 0.25, way = wander(u, 0.985, end, 9, 0.05, seed + i * 5), w = 0.009 + 0.005 * hash(seed + i * 3);
        const wide = (k: number, n: number): number => w * (1.5 - 0.7 * k) * (0.75 + 0.5 * hash(seed + i * 7 + Math.round(k * 9) * 1.3)) * n * (i < 2 || k < 0.7 ? 1 : (1 - k) * 3.3);
        skin.ribbon(f, way, (k) => wide(k, 1.55), () => F.char, 1.008);
        skin.ribbon(f, way, (k) => wide(k, 1), lavaAt, 1.03);
        if (i < 2) { const p = skin.at(way[way.length - 1][0], 0.03); puddle(f, p[0] * 0.98, p[2] * 0.98, 5.5, 0.9, seed + i); }
      });
    },
  });
}

/**
 * The spike a car is stopped by: a bundle of basalt columns that break off one after another as it rises, so it
 * climbs in steps along its cone, with lava showing in some of the joints between them and low columns round its foot.
 */
function lavaSpike(seed: number): THREE.BufferGeometry {
  const H = S * 14, columns = 6, steps = 5, per = 3, rows = steps * 2 + 1;
  const phase = (c: number): number => 0.15 + 0.7 * hash(seed + c * 5.7);
  /** Where a column breaks off for the `m`th time. */
  const brk = (c: number, m: number): number => (m <= 0 ? 0 : m > steps ? 1 : Math.min(0.97, (m - 1 + phase(c)) / steps + (hash(seed + c * 3 + m) - 0.5) * 0.05));
  const skin = new Skin(rows, columns * per, (u, _t, row) => {
    const i = Math.round(u * columns * per), c = Math.floor(i / per) % columns, part = i % per, m = Math.floor((row + 1) / 2);
    // Rows go in pairs: the top of a length of column, and the foot of the next one, drawn in to the cone there.
    const y = row === 0 ? 0 : row === rows ? 0.96 + 0.075 * hash(seed + c * 9.1) : brk(c, m), next = row % 2 === 0 ? m + 1 : m;
    const r = (1 - 0.85 * (row === rows ? 1 : brk(c, next))) * (part === 0 ? 0.84 : 1), a = ((c + [0, 0.24, 0.76][part]) / columns) * TAU;
    return [Math.cos(a) * r * S, y * H - (row === 0 ? 2 : 0), Math.sin(a) * r * S];
  }, false);
  const stubs = Array.from({ length: 6 }, (_, i) => {
    const a = ((i + 0.5 * hash(seed + i)) / 6) * TAU, d = S * (0.93 + hash(seed + i * 3) * 0.14);
    return { x: Math.cos(a) * d, z: Math.sin(a) * d, r: S * (0.15 + hash(seed + i * 5) * 0.07), h: S * (0.3 + hash(seed + i * 7) * 1.3), i };
  });
  // Broken off at the top too, every column at a height of its own.
  const tip: V3 = [0, H * 0.985, 0], top = skin.rings[rows];
  return model(S, H, 5, (f) => {
    skin.draw(f, (u, t, n) => {
      const x = u * columns, c = Math.floor(x + 1e-4) % columns, joint = Math.abs(x - Math.round(x)) < 0.05, row = Math.round(t * rows);
      const face = mix(F.rock, F.ash, 0.15 + 0.55 * hash(seed + c * 7.7 + Math.floor(row / 2) * 1.3));
      return vary(joint ? mix(F.dark, face, 0.25) : mix(F.dark, row % 2 ? lighten(face, 0.06) : face, 0.35 + 0.65 * smooth(t * 4)), 0.05, seed + n);
    });
    top.forEach((p, i) => f.flat(tip, top[(i + 1) % top.length], p, F.ash, F.rock, F.rock));
    stubs.forEach((s) => prism(f, s.x, s.z, s.r, -2, s.h, seed + s.i, (k, up) => mix(F.dark, F.rock, (up ? 0.55 : 0.1) + (k % 3) * 0.2), F.ash));
  }, {
    glow: (f) => {
      for (let c = 0; c < columns; c++) {
        if (hash(seed + 60 + c * 1.7) > 0.5) continue;
        const to = 0.3 + 0.5 * hash(seed + 70 + c);
        skin.ribbon(f, Array.from({ length: 9 }, (_, i) => [c / columns, 0.01 + (to * i) / 8] as [number, number]), (k) => 0.019 * (1 - k) + 0.002, (k) => lavaAt(k * 0.9), 1.02);
      }
      for (let i = 0; i < 3; i++) { const a = hash(seed + 80 + i) * TAU; puddle(f, Math.cos(a) * S * 0.95, Math.sin(a) * S * 0.95, S * 0.28, 2.5, seed + i); }
    },
  });
}

/** A tooth of rock `h` tall that leans `over` toward `a`, worn into ridges. */
function tooth(f: Form, x: number, z: number, r: number, h: number, a: number, over: number, seed: number): void {
  const skin = new Skin(6, 9, (u, t, row) => {
    const b = u * TAU, k = r * (1 - t) ** 0.85 * (0.72 + 0.4 * roundRidge(u, 4, seed)) * (0.85 + 0.3 * hash(seed + row * 3.1 + Math.round(u * 18))) + (row === 6 ? 0 : r * 0.05);
    return [x + Math.cos(b) * k + Math.cos(a) * t * t * over, row ? h * t : -3, z + Math.sin(b) * k * 0.85 + Math.sin(a) * t * t * over];
  });
  skin.draw(f, (u, t, n) => vary(mix(mix(F.dark, F.rock, 0.3 + 0.7 * roundRidge(u, 4, seed)), F.ash, t * 0.6), 0.09, seed + n));
}

/** Crags standing together on broken ground, with burnt trees, and pools between them that still glow. */
function crags(seed: number): THREE.BufferGeometry {
  const H = 70;
  return model(S, H, 2.5, (f) => {
    lathe(f, [{ r: 47, y: -1.5, c: F.dark }, { r: 40, y: 1.6, c: F.dark, hard: true }, { r: 20, y: 3.4, c: F.rock }, { r: 0, y: 4, c: F.rock }], 12, {
      turn: seed, shape: (a) => 0.8 + 0.22 * roundNoise(a / TAU, 6, seed), face: (c, side, row, half) => vary(c, 0.12, seed + side * 7 + row * 13 + half),
    });
    tooth(f, -3, 2, 15, H - 1, seed, 6, seed);
    for (let i = 0; i < 4; i++) {
      const a = seed + 0.9 + i * 1.5, d = 19 + hash(seed + i) * 6;
      tooth(f, Math.cos(a) * d, Math.sin(a) * d, 8 + hash(seed + i * 3) * 3, H * (0.32 + 0.3 * hash(seed + i * 5)), a, 7, seed + i * 3);
    }
    for (let i = 0; i < 2; i++) {
      const tree = new Form(), a = seed + 2.2 + i * 2.7;
      charred(tree, seed + i * 5);
      f.append(tree, place(Math.cos(a) * 31, 1.5, Math.sin(a) * 31, a, 0.36 - i * 0.07));
    }
  }, { glow: (f) => { for (let i = 0; i < 2; i++) { const a = seed + 1.6 + i * 1.5; puddle(f, Math.cos(a) * 24, Math.sin(a) * 24, 6 - i * 1.5, 4, seed + i); } } });
}

/** The Fire's models in mid poly, in the places of the first ones. */
export function midFireKit(): KitSpec {
  const kit = fireKit(), [a, b, c, d] = kit.props;
  return { ...kit, isles: ISLES, props: [{ ...a, make: () => volcano(9, 68) }, { ...b, make: () => volcano(41, 82) }, c, { ...d, make: () => crags(22) }], obstacles: [() => lavaSpike(3), () => lavaSpike(37)] };
}

// ───────────────────────── Its country ─────────────────────────

/** A burnt tree 100 tall: a trunk that leans and forks, its limbs broken off short. */
function charred(f: Form, seed: number): void {
    const a = hash(seed) * TAU, lean = 11, at = (t: number): V3 => [Math.cos(a) * lean * t * t, 100 * t, Math.sin(a) * lean * t * t];
    const bark = (t: number, n: V3): RGB => mix(F.char, n[0] > 0.2 ? F.ash : F.rock, 0.25 + t * 0.4);
    for (let i = 0; i < 4; i++) { const b = a + 0.5 + (i / 4) * TAU; tube(f, [[Math.cos(b) * 13, -3, Math.sin(b) * 13], [Math.cos(b) * 4, 4, Math.sin(b) * 4], [0, 15, 0]], (t) => 3.2 * (0.35 + t * 0.65), 3, F.char, { faceted: true }); }
    tube(f, [[0, -2, 0], at(0.35), at(0.7), at(1)], (t) => 6.2 * (1 - t) ** 0.7 + 0.5, 5, bark, { faceted: true });
    for (let i = 0; i < 5; i++) {
      const b = a + 1 + i * 2.4, l = 34 - i * 3.6 + hash(seed + i) * 8, p = at(0.34 + i * 0.1);
      const elbow: V3 = [p[0] + Math.cos(b) * l * 0.6, p[1] + l * 0.3, p[2] + Math.sin(b) * l * 0.6], tip: V3 = [p[0] + Math.cos(b + 0.3) * l * 0.85, p[1] + l * 0.85, p[2] + Math.sin(b + 0.3) * l * 0.85];
      tube(f, [p, elbow, tip], (t) => 2.6 * (1 - t) ** 0.8 + 0.3, 4, bark, { faceted: true });
      tube(f, [elbow, [elbow[0] + Math.cos(b - 0.9) * l * 0.35, elbow[1] + l * 0.22, elbow[2] + Math.sin(b - 0.9) * l * 0.35]], (t) => 1.3 * (1 - t) + 0.2, 3, F.char, { faceted: true });
    }
}
const burntTree = (seed: number): THREE.BufferGeometry => farModel((f) => charred(f, seed));

/** Columns of basalt standing together, the tallest to one side. */
function basaltStand(seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4 + hash(seed + i) * 0.4, d = i ? 7.5 * Math.sqrt(i) : 0, x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = Math.max(9, (i ? 66 - d * 2.1 + Math.cos(a - seed) * 22 : 88) * (0.85 + 0.3 * hash(seed + i * 3)));
      prism(f, x, z, 6.4 + hash(seed + i * 5) * 1.8, -3, h, seed + i, (k, up) => mix(F.dark, F.rock, (up ? 0.6 : 0.15) + (k % 3) * 0.2), i % 3 ? F.ash : F.pale);
    }
  });
}

/** A crag with broken stone at its foot. */
function crag(seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    tooth(f, 0, 0, 25, 78, hash(seed) * TAU, 12, seed);
    for (let i = 0; i < 4; i++) { const a = hash(seed + i) * TAU, r = 5 + hash(seed + i * 3) * 6; geo(f, [Math.cos(a) * 26, r * 0.4, Math.sin(a) * 24], r, r * 0.75, r * 0.9, 0, (h) => mix(F.dark, F.ash, 0.4 + h * 0.3), { yaw: a }); }
  });
}

/** Boulders with ash lying on them. */
function boulders(seed: number): THREE.BufferGeometry {
  return farModel((f) => {
    [[0, 0, 19], [22, 8, 11], [-14, 18, 8], [9, -20, 6]].forEach(([x, z, r], i) => geo(f, [x, r * 0.45, z], r, r * 0.8, r * 0.92, i < 1 ? 1 : 0, (h) => (h > 0.5 ? F.pale : mix(F.dark, F.ash, 0.45 + h * 0.4)), { yaw: seed + i, rough: 0.22 }));
  });
}

/** Ground cover a unit across: stones and dry tufts, or cinders with a burnt twig. */
function cover(seed: number, dry: boolean): THREE.BufferGeometry {
  return model(10, 10, 2, (f) => {
    for (let i = 0; i < (dry ? 3 : 5); i++) {
      const a = hash(seed + i) * TAU, d = 2 + hash(seed + i * 3) * 6, r = 0.7 + hash(seed + i * 5) * (dry ? 1 : 1.7);
      geo(f, [Math.cos(a) * d, r * 0.3, Math.sin(a) * d], r, r * 0.7, r * 0.9, 0, (h) => mix(F.dark, i % 2 ? F.ash : F.pale, 0.5 + h * 0.4), { yaw: a, from: -0.5 });
    }
    if (dry) for (let i = 0; i < 3; i++) { const a = hash(seed + 20 + i) * TAU, d = i * 3.1; tuft(f, Math.cos(a) * d, 0, Math.sin(a) * d, 3.6 + hash(seed + 30 + i) * 2, i ? F.straw : darken(F.straw, 0.25), seed + i, 6 - i); }
    else tube(f, [[-4, 0.2, 2], [0, 1.4, 0.6], [4.5, 3.4, -1]], (t) => 0.42 * (1 - t) + 0.1, 3, F.char, { faceted: true });
  }, { occlusion: 0.35 });
}

const BURNT = [keep('fire-burnt-1', () => burntTree(1)), keep('fire-burnt-2', () => burntTree(7))], BASALT = keep('fire-basalt', () => basaltStand(3)), CRAG = keep('fire-crag', () => crag(5)), BOULDERS = keep('fire-boulders', () => boulders(4));
const DRY = keep('fire-dry', () => cover(3, true)), CINDERS = keep('fire-cinders', () => cover(8, false));

/** The Fire's country: black rock under ash, redder low down where it is still warm, lava running off it, burnt trees and basalt. */
export function* midFireLand(base: LandLook): Generator<void, LandLook> {
  const plants: THREE.BufferGeometry[] = [], models: THREE.BufferGeometry[] = [];
  for (const make of [...BURNT, BASALT, CRAG, BOULDERS]) { plants.push(make()); yield; }
  for (const make of [DRY, CINDERS]) { models.push(make()); yield; }
  return {
    ...base,
    plants,
    density: 0.5,
    fine: {
      more: 0.3, young: 0.7,
      cut: [4, 2, 1],
      paint: (high, steep, a, b) => {
        const bare = mix(F.dark, F.rock, 0.35 + 0.5 * a), ash = mix(F.ash, F.rock, 0.35 - 0.3 * b);
        const c = mix(bare, ash, smooth((b - 0.35) * 2.4) * (1 - smooth(steep * 3.2)) * smooth(high * 5));
        return mix(mix(F.crust, F.dark, 0.35), c, smooth(high * 6));
      },
      swell: (x, z) => 3 * Math.sin(x / 23 + 1.3 * Math.sin(z / 41)) * Math.sin(z / 19 + 0.8),
      cover: { models, share: 0.25, size: [10, 22] },
      stream: { share: 0.045, width: [1.8, 5], middle: lavaAt, bank: F.char },
    },
  };
}

// ───────────────────────── Its islets ─────────────────────────

const GROUND: GroundLook = { foot: F.dark, side: mix(F.dark, F.crust, 0.5), shore: F.rock, top: mix(F.rock, F.dark, 0.35), topHi: mix(F.rock, F.ash, 0.4) };
const CLIFF: GroundLook = { foot: F.dark, side: F.rock, shore: F.rock, top: mix(F.rock, F.ash, 0.5), topHi: F.ash };
/** Burnt trees, basalt, crags and pools of lava on broken ground, low or high, and lesser volcanoes that stand together. */
const ISLES: IsleSpec = {
  pieces: [
    { make: () => farModel((f) => lowGround(f, GROUND, 4.5, 3)), deck: 4.5, reach: 33 },
    { make: () => farModel((f) => lowGround(f, GROUND, 6, 8)), deck: 6, reach: 33 },
    { make: () => farModel((f) => highGround(f, CLIFF, 23, 5)), deck: 23, reach: 25 },
    ...[BURNT[0], BURNT[1], BASALT, CRAG, BOULDERS, DRY, CINDERS].map((make) => ({ make })),
    { make: () => model(100, 100, 5, () => { /* all of it glows */ }, { glow: (f) => puddle(f, 0, 0, 50, 5, 4) }) },
    { prop: 0, tall: 68 / 50 },
  ],
  scenes: [
    // Burnt trees round a pool of lava.
    { ground: [0, 1], parts: [{ of: [10], n: [1, 1], d: [4, 10], size: [22, 32] }, { of: [3, 4], n: [2, 4], d: [17, 28], size: [24, 48] }, { of: [7], n: [1, 1], d: [19, 26], size: [14, 20] }] },
    // Columns of basalt and a burnt tree.
    { ground: [0, 1], parts: [{ of: [5], n: [2, 3], d: [3, 18], size: [24, 58] }, { of: [3, 4], n: [1, 1], d: [17, 24], size: [28, 38] }, { of: [7], n: [1, 1], d: [21, 27], size: [12, 18] }] },
    // A crag with lava at its foot.
    { ground: [0, 1], parts: [{ of: [6], n: [1, 3], d: [3, 20], size: [22, 62] }, { of: [10], n: [1, 1], d: [21, 26], size: [15, 24] }] },
    // A rock with columns on it.
    { ground: [2], parts: [{ of: [5, 6], n: [1, 3], d: [2, 16], size: [20, 46] }, { of: [3, 4], n: [0, 1], d: [14, 20], size: [22, 32] }] },
    // A volcano with its lesser ones.
    { parts: [{ of: [11], n: [2, 3], d: [8, 26], size: [15, 30] }, { of: [5, 6], n: [1, 1], d: [28, 34], size: [24, 36] }] },
    // Great: a rock with columns on it, and a lake of lava under burnt trees.
    { ground: [0, 1], upper: { size: 52, d: 15, scene: { ground: [2], parts: [{ of: [5], n: [2, 4], d: [2, 18], size: [36, 90] }] } }, parts: [{ of: [10], n: [1, 1], d: [15, 19], size: [26, 34] }, { of: [3, 4], n: [3, 4], d: [23, 30], size: [20, 36] }, { of: [7], n: [1, 2], d: [25, 30], size: [10, 15] }] },
    // Great: crags in a row, lava between them and a burnt wood.
    { ground: [0, 1], parts: [{ of: [6], n: [3, 4], d: [4, 25], size: [24, 60] }, { of: [3, 4], n: [3, 4], d: [16, 29], size: [20, 38] }, { of: [10], n: [1, 1], d: [20, 25], size: [18, 26] }] },
  ],
  places: [{ scenes: [4, 2], own: 0.6 }, { scenes: [4, 1, 3], own: 0.55 }, { scenes: [0, 1, 3], own: 0.25 }, { scenes: [2, 0, 1], own: 0.25 }],
  grand: [5, 6],
};
