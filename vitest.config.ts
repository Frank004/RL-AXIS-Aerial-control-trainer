import { defineConfig } from 'vitest/config';

/**
 * Two projects:
 *  - `unit`: the simulation and logic tests directly under tests/, in plain Node.
 *  - `dom`:  tests/dom/**, with happy-dom providing window, document and events.
 * tests/e2e belongs to Playwright (`*.spec.ts`, see playwright.config.ts) and is never collected here.
 */
export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'unit', environment: 'node', include: ['tests/*.test.ts'] },
      },
      {
        extends: true,
        test: { name: 'dom', environment: 'happy-dom', include: ['tests/dom/**/*.test.ts'] },
      },
    ],
  },
});
