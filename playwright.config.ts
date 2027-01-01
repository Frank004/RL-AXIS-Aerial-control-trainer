import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end flows run against the production build (`vite build` + `vite preview`), never the dev server.
 * The port is fixed and not the Vite default, and an already running server is never reused:
 * another checkout previewing on the same machine must not be tested by accident.
 */
const PORT = Number(process.env.AXIS_E2E_PORT) || 4317; // override when several checkouts run the suite at once
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CI = !!process.env.CI;

export default defineConfig({
  testDir: 'tests/e2e',
  // The header suite needs the server that applies vercel.json: it has its own config, playwright.headers.config.ts.
  testIgnore: '**/headers*.spec.ts',
  outputDir: 'tests/.artifacts/results',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  // Every page renders WebGL, mostly in software. Too many at once starve the frame loop and the
  // game (which caps a frame at 0.1 s) falls behind the wall clock.
  workers: CI ? 2 : 3,
  // The longest take 45 to 60 s on a CI runner when all is well, and some runners are a third slower.
  timeout: CI ? 120_000 : 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'tests/.artifacts/report', open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        // Software WebGL (ANGLE on SwiftShader). On this macOS machine headless Chromium creates a
        // context without these flags too; they are kept for GPU-less Linux runners, where recent
        // Chromium refuses the SwiftShader fallback unless it is asked for. WebKit needs nothing.
        launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
      },
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        viewport: { width: 1280, height: 800 },
        // On a GPU-less Linux runner Firefox's blocklist refuses WebGL ("AllowWebgl2:false restricts
        // context creation on this system"), so the app cannot boot. The pref bypasses the blocklist.
        launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true } },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
