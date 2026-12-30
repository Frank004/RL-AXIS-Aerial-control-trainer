// Bakes the procedural cars to public/models/<kind>.glb.  Usage: npm run cars
import { writeFileSync, mkdirSync } from 'node:fs';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildCar, CAR_KINDS } from '../src/app/cars.ts';
import { bakeOcclusion, dropBuried, packGeometry } from './bake-ao.ts';

// GLTFExporter's binary path uses the browser FileReader; give Node a minimal one.
(globalThis as any).FileReader = class {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(b: Blob) { b.arrayBuffer().then((buf) => { this.result = buf; this.onloadend?.(); }); }
  readAsDataURL(b: Blob) { b.arrayBuffer().then((buf) => { this.result = `data:${b.type};base64,${Buffer.from(buf).toString('base64')}`; this.onloadend?.(); }); }
};

// 8-bit normals are never exactly one unit long; the exporter says so once per mesh.
const warn = console.warn;
console.warn = (...a: unknown[]) => { if (!String(a[0]).includes('normalized normal attribute')) warn(...a); };

mkdirSync(new URL('../public/models/', import.meta.url), { recursive: true });
for (const kind of CAR_KINDS) {
  const car = buildCar(kind);
  dropBuried(car);
  bakeOcclusion(car);
  packGeometry(car);
  const glb = (await new GLTFExporter().parseAsync(car, { binary: true })) as ArrayBuffer;
  const out = new URL(`../public/models/${kind}.glb`, import.meta.url);
  writeFileSync(out, Buffer.from(glb));
  console.log(`${kind}.glb  ${(glb.byteLength / 1024).toFixed(1)} kB`);
}
