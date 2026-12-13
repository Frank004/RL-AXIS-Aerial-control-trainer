import { defineConfig } from '@playwright/test';
import base from './playwright.config.ts';
import { APP_ORIGIN, APP_PORT, EMBED_PORT, HOST } from './tests/e2e/headers-env.ts';

/**
 * The header suite (AXIS-03): the same production build and the same three browsers as
 * playwright.config.ts, but served by scripts/serve-with-headers.ts, which puts on every response
 * the headers declared in vercel.json. `vite preview` sends none of them, and the Vite dev server
 * is deliberately left without a CSP.
 *
 * Run with `npm run test:e2e:headers`. Not at the same time as `npm run test:e2e` in the same
 * checkout: both rebuild `dist/`.
 *
 * `AXIS_HEADERS_ALL=1 npm run test:e2e:headers` runs every spec of tests/e2e against this server,
 * not only the header ones: the whole general suite under the production headers. Those specs
 * have no violation listener, but their console guard fails on the error each browser prints
 * when the policy blocks something.
 */
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: process.env.AXIS_HEADERS_ALL ? '**/*.spec.ts' : '**/headers*.spec.ts',
  outputDir: 'tests/.artifacts/headers-results',
  reporter: [['list'], ['html', { outputFolder: 'tests/.artifacts/headers-report', open: 'never' }]],
  use: { ...base.use, baseURL: APP_ORIGIN },
  webServer: {
    command: 'npm run build && node scripts/serve-with-headers.ts',
    env: { AXIS_HEADERS_HOST: HOST, AXIS_HEADERS_PORT: String(APP_PORT), AXIS_EMBED_PORT: String(EMBED_PORT) },
    url: APP_ORIGIN,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
