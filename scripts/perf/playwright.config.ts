import { defineConfig, devices } from '@playwright/test';
import { BROWSER_ARGS, EXTERNAL_DIST, LOAD_URL, PORT, PROBE_DIST, PROBE_PORT, PROBE_URL, ROOT, VIEWPORT } from './lib.ts';

/**
 * Performance harness, run with `npm run perf` (see docs/PERFORMANCE.md). Separate from the e2e
 * suite on purpose: one worker, no retries, and nothing here asserts on speed.
 *
 *  - load.perf.ts   bytes and requests needed to reach the menu, and the model load time, on the
 *                   normal production build (or on the build named by AXIS_PERF_DIST).
 *  - rings-open.perf.ts  when the Rings chunk is fetched after the menu, and how long the first
 *                   opening of Rings waits for it. Same build.
 *  - frames.perf.ts frame times, long tasks and renderer counters per scenario, plus the map
 *                   cycling check, on a second build made with VITE_PERF=1 (it carries the probe).
 */
// Vite allows one preview per project unless told otherwise; the harness serves two builds of it on purpose.
const preview = (dir: string, port: number) => `npx vite preview --outDir ${JSON.stringify(dir)} --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`;
const server = (command: string, url: string, env: Record<string, string> = {}) => ({ command, url, env, cwd: ROOT, reuseExistingServer: false, timeout: 180_000, stdout: 'ignore' as const, stderr: 'pipe' as const });

export default defineConfig({
  testDir: '.',
  testMatch: EXTERNAL_DIST ? 'load.perf.ts' : '*.perf.ts',
  outputDir: '../../tests/.artifacts/perf/.playwright',
  fullyParallel: false,
  workers: 1, // measurements must not compete with each other
  retries: 0,
  timeout: 900_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  globalTeardown: './report.ts',
  use: {
    ...devices['Desktop Chrome'],
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    actionTimeout: 30_000, // a click that cannot land fails here, not at the 15 minute test timeout
    launchOptions: { args: BROWSER_ARGS },
  },
  projects: [
    // rings-open needs the Rings chunk, which a build named by AXIS_PERF_DIST may not have.
    { name: 'load', testMatch: EXTERNAL_DIST ? 'load.perf.ts' : ['load.perf.ts', 'rings-open.perf.ts'], use: { baseURL: LOAD_URL } },
    ...(EXTERNAL_DIST ? [] : [{ name: 'frames', testMatch: 'frames.perf.ts', use: { baseURL: PROBE_URL } }]),
  ],
  webServer: EXTERNAL_DIST
    ? [server(preview(EXTERNAL_DIST, PORT), LOAD_URL)]
    : [
        server(`npm run build && ${preview('dist', PORT)}`, LOAD_URL),
        server(`npx vite build --mode production --outDir ${JSON.stringify(PROBE_DIST)} && ${preview(PROBE_DIST, PROBE_PORT)}`, PROBE_URL, { VITE_PERF: '1' }),
      ],
});
