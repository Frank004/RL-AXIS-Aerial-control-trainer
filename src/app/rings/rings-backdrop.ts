import * as THREE from 'three';
import { rgb } from './rings-props.ts';
import type { GauntletWorldId } from './gauntlet-worlds.ts';

/**
 * The far scenery of a Gauntlet world: rows of flat shapes right round the horizon, the nearest
 * the darkest, each fading into the sky at its foot. It is not touched by light or fog and it
 * travels with the camera, so however far the car flies there is still a forest, a range of hills or
 * a line of palms in the distance.
 */

type Shape = 'peak' | 'pine' | 'round' | 'palm' | 'mesa';
interface Row { r: number; dark: number; count: number; shapes: Shape[]; w: [number, number]; h: [number, number]; ridge: number }

// The rows stand taller than the land beside the course and are clear at their foot, so they rise out of the haze
// over it: ranges and great trees. What the land hides was never drawn dark, so nothing is left cut in pieces.
const ROWS: Record<GauntletWorldId, { shade: number; rows: Row[] }> = {
  meadow: { shade: 0x2f8a4a, rows: [
    { r: 1560, dark: 0.3, count: 22, shapes: ['peak', 'round'], w: [190, 340], h: [450, 850], ridge: 330 },
    { r: 1330, dark: 0.5, count: 40, shapes: ['round'], w: [110, 200], h: [380, 620], ridge: 300 },
    { r: 1120, dark: 0.72, count: 64, shapes: ['round', 'round', 'pine'], w: [44, 90], h: [300, 480], ridge: 250 },
  ] },
  grove: { shade: 0x0c3a2c, rows: [
    { r: 1560, dark: 0.34, count: 20, shapes: ['peak'], w: [210, 380], h: [450, 850], ridge: 330 },
    { r: 1330, dark: 0.6, count: 80, shapes: ['pine', 'pine', 'round'], w: [52, 92], h: [380, 620], ridge: 300 },
    { r: 1120, dark: 0.86, count: 110, shapes: ['pine', 'pine', 'pine', 'round'], w: [36, 66], h: [300, 480], ridge: 250 },
  ] },
  jungle: { shade: 0x5a2a14, rows: [
    { r: 1560, dark: 0.3, count: 15, shapes: ['mesa', 'peak'], w: [210, 380], h: [450, 850], ridge: 330 },
    { r: 1330, dark: 0.55, count: 54, shapes: ['round', 'palm'], w: [80, 140], h: [380, 620], ridge: 300 },
    { r: 1120, dark: 0.8, count: 84, shapes: ['palm', 'palm', 'round'], w: [48, 84], h: [300, 480], ridge: 250 },
  ] },
  dream: { shade: 0x8a4aa8, rows: [
    { r: 1560, dark: 0.24, count: 18, shapes: ['round', 'peak'], w: [210, 380], h: [450, 850], ridge: 330 },
    { r: 1330, dark: 0.42, count: 40, shapes: ['round'], w: [120, 210], h: [380, 620], ridge: 300 },
    { r: 1120, dark: 0.6, count: 60, shapes: ['round'], w: [50, 100], h: [300, 480], ridge: 250 },
  ] },
};

const hash = (n: number): number => { const v = Math.sin(n * 91.7 + 13.3) * 43758.5453; return v - Math.floor(v); };

/** The radius of the nearest row, before `placeBackdrop` sizes it. */
const NEAREST = 1120;

/**
 * Stands `backdrop` round the camera at the distance where the fog has all but closed. What is
 * nearer shows in front of it, mist and all; what is farther is lost in the fog anyway and is
 * hidden behind it, so no pale shape of a far thing is cut out of the dark rows.
 */
export function placeBackdrop(backdrop: THREE.Object3D, x: number, z: number, fogNear: number, fogFar: number): void {
  const k = (fogNear + (fogFar - fogNear) * 0.86) / NEAREST;
  backdrop.position.set(x, 0, z);
  backdrop.scale.setScalar(k);
}

/** The far scenery of `world`, see-through at its foot and in its farther rows, so it sits on whatever sky is behind it. Its middle belongs where the camera is. */
export function buildBackdrop(world: GauntletWorldId): THREE.Mesh {
  const def = ROWS[world];
  const shade = rgb(def.shade);
  const pos: number[] = [], col: number[] = [];
  def.rows.forEach((row, ri) => {
    // A flat triangle on the row's circle: `u` is along the horizon, `v` is height; it thins out low down, where the floor's haze is.
    const tri = (u0: number, v0: number, u1: number, v1: number, u2: number, v2: number, k: number): void => {
      for (const [u, v] of [[u0, v0], [u1, v1], [u2, v2]]) {
        const a = u / row.r;
        pos.push(Math.cos(a) * row.r, v, Math.sin(a) * row.r);
        col.push(shade[0] * k, shade[1] * k, shade[2] * k, row.dark * Math.max(0, Math.min(1, (v - 110) / 240)));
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
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}
