import * as THREE from 'three';

/** Side of the roughness texture, in pixels. Small on purpose: it tiles and is read with mipmaps. */
const SIZE = 128;

/** Value noise that repeats every `cells` cells, so the texture tiles without a seam. */
function tileNoise(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells, y = v * cells;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const at = (i: number, j: number) => {
    const s = Math.sin(((i % cells) + seed) * 127.1 + ((j % cells) + seed) * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
  const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}

let roughness: THREE.DataTexture | null = null;

/**
 * The roughness map shared by paint, pads and floor: soft wear patches with fine grain. It scales a
 * material's own roughness by 0.78 to 1. Built in code, so there is no file to load. The scene that
 * draws it frees its GPU copy on dispose; the next scene uploads it again.
 */
export function roughnessMap(): THREE.DataTexture {
  if (roughness) return roughness;
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const u = x / SIZE, v = y / SIZE;
    const n = tileNoise(u, v, 5, 3) * 0.35 + tileNoise(u, v, 16, 17) * 0.3 + tileNoise(u, v, 48, 29) * 0.35;
    const k = Math.min(1, Math.max(0, (n - 0.25) / 0.5));
    const i = (y * SIZE + x) * 4;
    data[i] = 255;
    data[i + 1] = Math.round(255 * (0.78 + 0.22 * k)); // three.js reads roughness from green
    data[i + 2] = 255;
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapNearestFilter; // the noise is too faint to show the steps between levels
  t.generateMipmaps = true;
  t.needsUpdate = true;
  roughness = t;
  return t;
}

let flat: THREE.DataTexture | null = null;

/** A single white texel: it leaves a material's roughness as it is. Swapped in for `roughnessMap()`, it needs no other shader. */
export function flatMap(): THREE.DataTexture {
  if (flat) return flat;
  flat = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  flat.needsUpdate = true;
  return flat;
}

/**
 * Give a mesh's lit materials the same shader as the cars' paint: a roughness map, flat unless it has one, and
 * vertex colours, white unless it has some. Each different set of features is one more shader to
 * compile, and without a graphics card each of those holds the picture for a quarter of a second.
 */
export function sharePaintShader(mesh: THREE.Mesh): void {
  const g = mesh.geometry;
  const lit = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter((m) => m instanceof THREE.MeshStandardMaterial);
  if (!lit.length) return;
  if (!g.hasAttribute('color')) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(g.getAttribute('position').count * 3).fill(255), 3, true));
  for (const m of lit) {
    m.vertexColors = true;
    m.roughnessMap ??= flatMap();
  }
}

/** A soft dark patch, opaque in the middle and clear at the rim, for the occlusion under the car. */
export function contactMap(): THREE.DataTexture {
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    // Distance to a rounded box, so the patch follows the car's outline and not an ellipse.
    const dx = Math.max(0, Math.abs((x + 0.5) / n - 0.5) * 2 - 0.35), dy = Math.max(0, Math.abs((y + 0.5) / n - 0.5) * 2 - 0.5);
    const k = Math.max(0, 1 - Math.hypot(dx / 0.65, dy / 0.5));
    data[(y * n + x) * 4 + 3] = Math.round(255 * k * k * (3 - 2 * k));
  }
  const t = new THREE.DataTexture(data, n, n);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Repeat a geometry's texture coordinates `ru` by `rv` times, so one texture serves every size. */
export function repeatUv(geo: THREE.BufferGeometry, ru: number, rv: number): THREE.BufferGeometry {
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
  return geo;
}
