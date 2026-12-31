import type { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures.ts';
import { act, openApp } from '../helpers/app.ts';
import { en } from '../helpers/i18n.ts';
import { RINGS_MAPS } from '../../src/core/rings/constants.ts';

/**
 * AXIS-07: the Rings mode is a chunk of its own, fetched with `import()` after the menu is up.
 * The counting half (one fetch, one runtime, nothing made after a stop) is in
 * tests/dom/app-lifecycle.test.ts; here the real chunk is held back or refused on its way.
 */
const CHUNK = '**/assets/rings-*.js';
const isChunk = (url: string) => /\/assets\/rings-[\w-]+\.js$/.test(new URL(url).pathname);

/**
 * What a refused chunk leaves in the console, and nothing else. The app logs the error `import()`
 * gave it, worded differently by each engine; Chromium also reports the failed request itself.
 */
const APP_ERROR = /^console\.error: TypeError: (Failed to fetch dynamically imported module: \S+|error loading dynamically imported module: \S+|Importing a module script failed\.)$/;
const PROVOKED = [APP_ERROR, /^console\.error: Failed to load resource: net::ERR_FAILED$/];
const appErrors = (seen: string[]) => seen.filter((e) => APP_ERROR.test(e)).length;

/** Requests for the chunk, as they leave the page. */
function chunkRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => { if (isChunk(r.url())) seen.push(r.url()); });
  return seen;
}

test.describe('Rings is fetched after the menu', () => {
  test('the menu does not wait for it; opening Rings early shows a loading card, then the setup', async ({ page }) => {
    const requests = chunkRequests(page);
    const held: Route[] = [];
    await page.route(CHUNK, (route) => { held.push(route); });
    await openApp(page); // the menu is up and usable while the chunk has not arrived
    await expect(act(page, 'menu', 'start')).toBeFocused();
    await expect.poll(() => requests.length).toBe(1); // asked for by itself, once the menu was shown

    await act(page, 'menu', 'rings').click();
    const card = page.locator('#overlay .rings-load');
    await expect(card).toHaveAttribute('data-state', 'loading');
    await expect(card.locator('h2')).toHaveText(en('rings.title'));
    await expect(card.locator('[role="status"]')).toContainText(en('load.title'));
    await expect(act(page, 'overlay', 'close')).toBeFocused();
    await expect(act(page, 'overlay', 'rings-go')).toHaveCount(0);
    expect(requests.length).toBe(1); // opening joined the fetch in flight

    for (const route of held) await route.continue();
    await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
    await expect(card).toHaveCount(0);
    await expect(page.locator('#overlay [data-act="rings-map"]')).toHaveCount(RINGS_MAPS.length);
    await act(page, 'overlay', 'rings-go').click();
    await expect(page.locator('#hud .rings-hud-top')).toBeVisible();
    await expect(page.locator('#r-level')).toHaveText('1/20');
    expect(requests.length).toBe(1);
  });

  test('the chunk fails: the menu still works, Rings offers Retry, and Retry loads it', async ({ page, guard }) => {
    guard.allow(...PROVOKED);
    const requests = chunkRequests(page);
    await page.route(CHUNK, (route) => route.abort('failed'));
    await openApp(page);
    await expect.poll(() => requests.length).toBe(1);
    await guard.settled();
    expect(appErrors(guard.expected)).toBe(0); // the background fetch failed quietly
    await expect(page.locator('#overlay')).toBeHidden();

    await act(page, 'menu', 'rings').click();
    const card = page.locator('#overlay .rings-load');
    await expect(card).toHaveAttribute('data-state', 'failed');
    await expect(card.locator('[role="alert"]')).toHaveText(en('load.failed'));
    const retry = act(page, 'overlay', 'rings-retry');
    await expect(retry).toHaveText(en('load.retry'));
    await expect(retry).toBeFocused();
    await expect.poll(async () => { await guard.settled(); return appErrors(guard.expected); }).toBe(1); // reported once, when the player asked

    // Still failing: the same card again, nothing worse.
    await retry.click();
    await expect.poll(async () => { await guard.settled(); return appErrors(guard.expected); }).toBe(2);
    await expect(card).toHaveAttribute('data-state', 'failed');
    await expect(retry).toBeFocused();

    // The rest of the app is untouched by a Rings that will not load.
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await act(page, 'menu', 'cars').click();
    await expect(page.locator('#overlay [data-car]')).toHaveCount(2);
    await act(page, 'overlay', 'close').click();

    await page.unroute(CHUNK);
    await act(page, 'menu', 'rings').click(); // opening again tries again by itself
    await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
    await act(page, 'overlay', 'rings-go').click();
    await expect(page.locator('#hud .rings-hud-top')).toBeVisible();
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready');
    expect(appErrors(guard.expected)).toBe(2);
  });

  test('Retry itself loads the chunk once the network is back', async ({ page, guard }) => {
    guard.allow(...PROVOKED);
    const requests = chunkRequests(page);
    await page.route(CHUNK, (route) => route.abort('failed'));
    await openApp(page);
    // The background fetch first (a 200 ms timer where there is no requestIdleCallback): if it were still to come
    // when the network is back, it would load Rings by itself and take the Retry button away before it is pressed.
    await expect.poll(() => requests.length).toBe(1);
    await act(page, 'menu', 'rings').click();
    const retry = act(page, 'overlay', 'rings-retry');
    await expect(retry).toBeFocused();
    await page.unroute(CHUNK);
    await retry.click();
    await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
    await expect(page.locator('#overlay [data-act="rings-map"]')).toHaveCount(RINGS_MAPS.length);
  });

  test('a stop while the chunk is on its way: the next start has its own Rings', async ({ page }) => {
    const held: Route[] = [];
    let release = false;
    await page.route(CHUNK, (route) => (release ? route.continue() : void held.push(route)));
    await openApp(page);
    await act(page, 'menu', 'rings').click();
    await expect(page.locator('#overlay .rings-load')).toHaveAttribute('data-state', 'loading');
    await page.evaluate(() => { const axis = (window as unknown as { __axis: { init(): void; dispose(): void } }).__axis; axis.dispose(); axis.init(); });
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#overlay')).toBeHidden();
    release = true;
    for (const route of held) await route.continue();
    await expect(page.locator('#overlay')).toBeHidden(); // the old fetch arriving opens nothing
    await act(page, 'menu', 'rings').click();
    await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
    await act(page, 'overlay', 'rings-go').click();
    await expect(page.locator('#hud .rings-hud-top')).toBeVisible();
  });
});
