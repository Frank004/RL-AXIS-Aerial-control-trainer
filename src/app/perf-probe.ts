/**
 * Read-only measurement probe for `npm run perf` (docs/PERFORMANCE.md). It exists only in a build
 * made with VITE_PERF=1: the one call site in scene.ts sits behind `import.meta.env.VITE_PERF`, so
 * a normal build drops this module entirely and the name `__axisPerf` never reaches production
 * (scripts/perf checks that on every run).
 */
import type { WebGLRenderer } from 'three';

export interface PerfFrame { calls: number; triangles: number; lines: number; points: number }
export interface PerfMemory { geometries: number; textures: number; programs: number }
export interface PerfEnv { glVendor: string; glRenderer: string; glVersion: string; pixelRatio: number; dynamicResolutionScale: number; drawingBuffer: [number, number] }
export interface PerfProbe {
  /** Draw work since the previous call, then zero the counters. Called once per animation frame it covers every view of that frame. */
  takeFrame(): PerfFrame;
  memory(): PerfMemory;
  env(): PerfEnv;
}

export function installPerfProbe(renderer: WebGLRenderer, dynamicResolutionScale: () => number): void {
  // A frame draws several views (thumbnails, then the full-screen one). By default three.js zeroes
  // its counters on every render() call, which would leave only the last view's numbers.
  renderer.info.autoReset = false;
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const probe: PerfProbe = {
    takeFrame() {
      const r = renderer.info.render;
      const out = { calls: r.calls, triangles: r.triangles, lines: r.lines, points: r.points };
      renderer.info.reset();
      return out;
    },
    memory: () => ({ geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0 }),
    env: () => ({
      glVendor: String(dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)),
      glRenderer: String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)),
      glVersion: String(gl.getParameter(gl.VERSION)),
      pixelRatio: renderer.getPixelRatio(),
      dynamicResolutionScale: dynamicResolutionScale(),
      drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    }),
  };
  (globalThis as unknown as { __axisPerf?: PerfProbe }).__axisPerf = probe;
}
