import type { Route } from '@playwright/test';
import { test, expect } from '../helpers/fixtures.ts';
import { act, openApp } from '../helpers/app.ts';
import { en } from '../helpers/i18n.ts';

const MODELS = '**/models/*.glb';

/**
 * What an aborted model request leaves in the console, and nothing else. The app logs the fetch
 * error it caught (worded differently by each engine); Chromium also reports the failed request itself.
 */
const APP_ERROR = /^console\.error: TypeError: (Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed)$/;
const PROVOKED = [APP_ERROR, /^console\.error: Failed to load resource: net::ERR_FAILED$/];
const appErrors = (seen: string[]) => seen.filter((e) => APP_ERROR.test(e)).length;

test.describe('failed model load and retry', () => {
  test('boots normally with the progress bar full', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('#loading [role="progressbar"]')).toHaveAttribute('aria-valuenow', '100');
    await expect(page.locator('#load-error')).toBeHidden();
  });

  test('every model fails: error and Retry are shown, and Retry loads the game', async ({ page, guard }) => {
    guard.allow(...PROVOKED);
    await page.route(MODELS, (route) => route.abort('failed'));
    await page.goto('/');
    const error = page.locator('#load-error');
    const retry = page.locator('#load-retry');
    await expect(error).toBeVisible();
    await expect(error).toHaveText(en('load.failed'));
    await expect(retry).toBeVisible();
    await expect(retry).toHaveText(en('load.retry'));
    await expect(retry).toBeFocused();
    await expect(page.locator('#menu')).toBeHidden();
    await guard.settled();
    expect(appErrors(guard.expected)).toBe(1); // the app reported its own failure, once

    // Still failing: the same state again, nothing worse.
    await retry.click();
    await expect.poll(async () => { await guard.settled(); return appErrors(guard.expected); }).toBe(2);
    await expect(error).toBeVisible();
    await expect(retry).toBeVisible();

    await page.unroute(MODELS);
    await retry.click();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#loading')).toBeHidden();
    await expect(act(page, 'menu', 'start')).toBeFocused();
    // The game is usable after a recovered load.
    await act(page, 'menu', 'cars').click();
    await expect(page.locator('#overlay [data-car]')).toHaveCount(2);
  });

  test('one model fails: Retry fetches only what is missing', async ({ page, guard }) => {
    guard.allow(...PROVOKED);
    const requested: string[] = [];
    page.on('request', (r) => { if (/\/models\/\w+\.glb/.test(r.url())) requested.push(new URL(r.url()).pathname.split('/').pop()!); });
    await page.route('**/models/box.glb', (route) => route.abort('failed'));
    await page.goto('/');
    await expect(page.locator('#load-error')).toBeVisible();
    await expect(page.locator('#load-label')).toContainText('1/3'); // the first car did load
    expect(requested).toEqual(['rally.glb', 'box.glb']);
    await guard.settled();
    expect(appErrors(guard.expected)).toBe(1);

    await page.unroute('**/models/box.glb');
    await page.locator('#load-retry').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect(requested).toEqual(['rally.glb', 'box.glb', 'box.glb']);
  });

  test('the first model fails: the second is kept and Retry fetches only the first', async ({ page, guard }) => {
    guard.allow(...PROVOKED);
    const requested: string[] = [];
    page.on('request', (r) => { if (/\/models\/\w+\.glb/.test(r.url())) requested.push(new URL(r.url()).pathname.split('/').pop()!); });
    await page.route('**/models/rally.glb', (route) => route.abort('failed'));
    await page.goto('/');
    await expect(page.locator('#load-error')).toBeVisible();
    await expect(page.locator('#load-label')).toContainText('1/3'); // the second car did load
    expect(requested).toEqual(['rally.glb', 'box.glb']);
    await guard.settled();
    expect(appErrors(guard.expected)).toBe(1);

    await page.unroute('**/models/rally.glb');
    await page.locator('#load-retry').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect(requested).toEqual(['rally.glb', 'box.glb', 'rally.glb']);
    await act(page, 'menu', 'cars').click();
    await expect(page.locator('#overlay [data-car]')).toHaveCount(2);
  });

  test('both models are requested at once, in order', async ({ page }) => {
    const held: Route[] = [];
    await page.route(MODELS, (route) => { held.push(route); }); // nothing is answered yet
    await page.goto('/');
    await expect.poll(() => held.length).toBe(2); // the second request did not wait for the first answer
    expect(held.map((r) => new URL(r.request().url()).pathname.split('/').pop())).toEqual(['rally.glb', 'box.glb']);
    await expect(page.locator('#menu')).toBeHidden();
    // Answered in reverse: the order models arrive in does not matter.
    await held[1].continue();
    await expect(page.locator('#load-label')).toContainText('1/3');
    await held[0].continue();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#loading [role="progressbar"]')).toHaveAttribute('aria-valuenow', '100');
  });
});
