// Shared settings and helpers of the performance harness (`npm run perf`, docs/PERFORMANCE.md).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const num = (name: string, fallback: number): number => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

export const ROOT = path.resolve(import.meta.dirname, '../..');
/** The normal production build is served on PORT, the VITE_PERF build (with the read-only probe) on PORT + 1. */
export const PORT = num('AXIS_PERF_PORT', 4320);
export const PROBE_PORT = PORT + 1;
export const LOAD_URL = `http://127.0.0.1:${PORT}`;
export const PROBE_URL = `http://127.0.0.1:${PROBE_PORT}`;
/** A build made elsewhere (for example an older release) to run the load measurements on. Nothing is built and no frame scenario runs. */
export const EXTERNAL_DIST = process.env.AXIS_PERF_DIST ? path.resolve(process.env.AXIS_PERF_DIST) : null;
export const DIST = EXTERNAL_DIST ?? path.join(ROOT, 'dist');
export const PROBE_DIST = path.join(ROOT, 'dist-perf');
export const LABEL = (process.env.AXIS_PERF_LABEL ?? (EXTERNAL_DIST ? path.basename(EXTERNAL_DIST) : 'current')).replace(/[^\w.-]+/g, '_');
export const OUT_DIR = path.join(ROOT, 'tests/.artifacts/perf', LABEL);
export const WARMUP_S = num('AXIS_PERF_WARMUP_S', 10);
export const MEASURE_S = num('AXIS_PERF_MEASURE_S', 30);
export const CYCLES = num('AXIS_PERF_CYCLES', 20);
export const RESTARTS = num('AXIS_PERF_RESTARTS', 10);
export const LOAD_RUNS = num('AXIS_PERF_LOAD_RUNS', 10);
/**
 * WebGL backend. `gpu` (default) asks headless Chromium for the machine's graphics hardware, `swiftshader`
 * forces software rendering (what the e2e suite uses), `auto` passes no flag: headless Chromium then
 * falls back to software too. The renderer that was really used is stored with every scenario.
 */
export type GlMode = 'gpu' | 'swiftshader' | 'auto';
export const GL: GlMode = process.env.AXIS_PERF_GL === 'swiftshader' || process.env.AXIS_PERF_GL === 'auto' ? process.env.AXIS_PERF_GL : 'gpu';
export const GL_ARGS: Record<GlMode, string[]> = {
  gpu: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist'],
  swiftshader: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  auto: [],
};
/**
 * `AXIS_PERF_VSYNC=off` lets Chromium draw as fast as it can instead of at the display's refresh
 * rate. With vsync on, a machine that keeps up reports 16.7 ms whatever the frame costs.
 */
export const VSYNC = process.env.AXIS_PERF_VSYNC !== 'off';
export const BROWSER_ARGS = [...GL_ARGS[GL], ...(VSYNC ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])];
/** Free text stored with the results, e.g. "machine loaded by other jobs". */
export const NOTE = process.env.AXIS_PERF_NOTE ?? '';
export const VIEWPORT = { width: 1280, height: 800 };

export function writeResult(name: string, data: unknown): void {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`);
}

export interface Stats { n: number; min: number; p50: number; p95: number; p99: number; max: number; mean: number }
export function stats(values: number[]): Stats {
  if (!values.length) return { n: 0, min: 0, p50: 0, p95: 0, p99: 0, max: 0, mean: 0 };
  const s = [...values].sort((a, b) => a - b);
  // Nearest-rank percentile.
  const q = (p: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  const r = (v: number) => Math.round(v * 100) / 100;
  return { n: s.length, min: r(s[0]), p50: r(q(0.5)), p95: r(q(0.95)), p99: r(q(0.99)), max: r(s[s.length - 1]), mean: r(s.reduce((a, b) => a + b, 0) / s.length) };
}

function git(...args: string[]): string {
  try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
}

/** The machine and the run conditions. Frame times are only comparable between runs that share all of this. */
export function hostInfo() {
  const cpus = os.cpus();
  return {
    date: new Date().toISOString(),
    label: LABEL,
    note: NOTE,
    measuredBuild: EXTERNAL_DIST ?? `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain', '--untracked-files=no') ? ' + uncommitted changes' : ''}`,
    os: `${os.type()} ${os.release()} ${os.arch()}`,
    cpu: `${cpus[0]?.model ?? 'unknown'} × ${cpus.length}`,
    memoryGB: Math.round(os.totalmem() / 2 ** 30),
    /** 1, 5 and 15 minute load averages when the results were written: well above the core count means the frame numbers are inflated. */
    loadAverage: os.loadavg().map((v) => Math.round(v * 100) / 100),
    node: process.version,
    gl: GL,
    vsync: VSYNC,
  };
}
