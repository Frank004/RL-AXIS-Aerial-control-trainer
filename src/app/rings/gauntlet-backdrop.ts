import * as THREE from 'three';
import { mix, rgb } from './rings-props.ts';
import type { GauntletWorldId } from './gauntlet-worlds.ts';

/**
 * The far scenery of a Gauntlet world: rows of flat shapes right round the horizon, the nearest
 * the darkest, each fading into the sky at its foot. It is not touched by light or fog and it
 * travels with the car, so however far the car flies there is still a forest, a range of hills or
 * a line of palms in the distance.
 */

type Shape = 'peak' | 'pine' | 'round' | 'palm' | 'mesa';
interface Row { r: number; dark: number; count: number; shapes: Shape[]; w: [number, number]; h: [number, number]; ridge: number }

const ROWS: Record<GauntletWorldId, { shade: number; rows: Row[] }> = {
  meadow: { shade: 0x2f8a4a, rows: [
    { r: 1560, dark: 0.3, count: 26, shapes: ['peak', 'round'], w: [150, 260], h: [200, 420], ridge: 40 },
    { r: 1330, dark: 0.5, count: 44, shapes: ['round'], w: [80, 150], h: [90, 200], ridge: 46 },
    { r: 1120, dark: 0.72, count: 70, shapes: ['round', 'round', 'pine'], w: [34, 70], h: [60, 130], ridge: 36 },
  ] },
  grove: { shade: 0x0c3a2c, rows: [
    { r: 1560, dark: 0.34, count: 22, shapes: ['peak'], w: [170, 300], h: [280, 560], ridge: 50 },
    { r: 1330, dark: 0.6, count: 90, shapes: ['pine', 'pine', 'round'], w: [40, 70], h: [150, 300], ridge: 70 },
    { r: 1120, dark: 0.86, count: 120, shapes: ['pine', 'pine', 'pine', 'round'], w: [30, 56], h: [110, 250], ridge: 56 },
  ] },
  jungle: { shade: 0x5a2a14, rows: [
    { r: 1560, dark: 0.3, count: 16, shapes: ['mesa', 'peak'], w: [170, 300], h: [240, 460], ridge: 50 },
    { r: 1330, dark: 0.55, count: 60, shapes: ['round', 'palm'], w: [60, 110], h: [120, 240], ridge: 64 },
    { r: 1120, dark: 0.8, count: 90, shapes: ['palm', 'palm', 'round'], w: [40, 70], h: [110, 230], ridge: 50 },
  ] },
  dream: { shade: 0x8a4aa8, rows: [
    { r: 1560, dark: 0.24, count: 20, shapes: ['round', 'peak'], w: [170, 300], h: [220, 440], ridge: 50 },
    { r: 1330, dark: 0.42, count: 44, shapes: ['round'], w: [90, 160], h: [100, 220], ridge: 50 },
    { r: 1120, dark: 0.6, count: 64, shapes: ['round'], w: [40, 80], h: [60, 150], ridge: 40 },
  ] },
};

const hash = (n: number): number => { const v = Math.sin(n * 91.7 + 13.3) * 43758.5453; return v - Math.floor(v); };

/** The far scenery of `world` against a sky of colour `sky`. Its middle belongs where the car is. */
export function buildBackdrop(world: GauntletWorldId, sky: number): THREE.Mesh {
  const def = ROWS[world];
  const air = rgb(sky), shade = rgb(def.shade);
  const pos: number[] = [], col: number[] = [];
  def.rows.forEach((row, ri) => {
    const body = mix(air, shade, row.dark);
    // A flat triangle on the row's circle: `u` is along the horizon, `v` is height; the colour fades to the sky low down.
    const tri = (u0: number, v0: number, u1: number, v1: number, u2: number, v2: number, k: number): void => {
      for (const [u, v] of [[u0, v0], [u1, v1], [u2, v2]]) {
        const a = u / row.r;
        pos.push(Math.cos(a) * row.r, v, Math.sin(a) * row.r);
        const c = mix(air, [body[0] * k, body[1] * k, body[2] * k], Math.min(1, 0.5 + v / 70));
        col.push(c[0], c[1], c[2]);
      }
    };
    const around = Math.PI * 2 * row.r;
    // An unbroken line of growth along the foot of the row.
    const steps = Math.round(around / 40);
    for (let i = 0; i < steps; i++) {
      const u0 = (i / steps) * around, u1 = ((i + 1) / steps) * around;
      const h0 = row.ridge * (0.6 + hash(ri * 100 + i) * 0.6), h1 = row.ridge * (0.6 + hash(ri * 100 + ((i + 1) % steps)) * 0.6);
      tri(u0, -4, u1, -4, u1, h1, 1); tri(u0, -4, u1, h1, u0, h0, 1);
    }
    for (let i = 0; i < row.count; i++) {
      const n = ri * 1000 + i;
      const u = ((i + hash(n) * 0.8) / row.count) * around;
      const w = row.w[0] + hash(n + 1) * (row.w[1] - row.w[0]), h = row.h[0] + hash(n + 2) * (row.h[1] - row.h[0]);
      const shape = row.shapes[Math.floor(hash(n + 3) * row.shapes.length)];
      if (shape === 'peak') {
        const top = u + (hash(n + 4) - 0.5) * w * 0.5;
        // A lit side and a side in shade.
        tri(u - w, 0, top + w * 0.12, 0, top, h, 1.12); tri(top + w * 0.12, 0, u + w, 0, top, h, 0.9);
        tri(top - w * 0.1, h * 0.8, top + w * 0.1, h * 0.8, top, h, 1.5);
      } else if (shape === 'pine') {
        for (let t = 0; t < 4; t++) { const y0 = h * (0.12 + t * 0.2), ww = w * (1 - t * 0.2); tri(u - ww, y0, u + ww, y0, u, Math.min(h, y0 + h * 0.42), t % 2 ? 1 : 0.92); }
        tri(u - w * 0.14, 0, u + w * 0.14, 0, u, h * 0.3, 0.8);
      } else if (shape === 'round') {
        for (let s = 0; s < 6; s++) { const a0 = (s / 6) * Math.PI, a1 = ((s + 1) / 6) * Math.PI; tri(u, 0, u + Math.cos(a0) * w, Math.sin(a0) * h, u + Math.cos(a1) * w, Math.sin(a1) * h, s < 3 ? 0.92 : 1.06); }
      } else if (shape === 'mesa') {
        tri(u - w, 0, u + w, 0, u + w * 0.8, h, 0.95); tri(u - w, 0, u + w * 0.8, h, u - w * 0.78, h, 1.08);
      } else {
        const lean = (hash(n + 5) - 0.5) * w * 0.9, top = u + lean;
        tri(u - w * 0.07, 0, u + w * 0.07, 0, top, h, 0.85);
        for (let s = 0; s < 6; s++) { const a = (s / 5) * Math.PI * 1.3 - 0.47; const l = w * (0.8 + hash(n + 6 + s) * 0.4); tri(top, h - 2, top + Math.cos(a) * l, h + Math.sin(a) * l * 0.5 - l * 0.28, top + Math.cos(a) * l * 0.5, h + Math.sin(a) * l * 0.5 + l * 0.12, 1); }
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, toneMapped: false }));
  m.frustumCulled = false;
  m.renderOrder = -1;
  return m;
}
