import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures.ts';
import { act, menuReady, openApp, openSettings, padBindingLabel, startPractice, startRings } from '../helpers/app.ts';
import { BTN, frames } from '../helpers/gamepad.ts';
import { en, es } from '../helpers/i18n.ts';

/**
 * AXIS-06: the real app, with the real renderer, stopped and started again in the same page
 * through `window.__axis` (see src/main.ts). The counting half of this lives in
 * tests/dom/app-lifecycle.test.ts, where every listener and frame can be counted exactly.
 */
type Handle = { init(): void; dispose(): void; readonly running: boolean };

async function restart(page: Page, times = 1): Promise<void> {
  await page.evaluate((n) => {
    const axis = (window as unknown as { __axis: Handle }).__axis;
    for (let i = 0; i < n; i++) { axis.dispose(); axis.init(); }
  }, times);
  // Each start builds a renderer and loads the models again; with software WebGL that is slow.
  await expect(page.locator('#menu')).toBeVisible({ timeout: 45_000 });
  await menuReady(page); // the menu comes in again after a start, and the tests click it next
}

/**
 * How many times `requestAnimationFrame` is called while `n` frames go by, not counting the
 * calls this probe makes itself. A running app asks for one frame per frame.
 */
async function frameRequests(page: Page, n = 40): Promise<number> {
  return page.evaluate((count) => new Promise<number>((resolve) => {
    const real = window.requestAnimationFrame.bind(window);
    let calls = 0;
    window.requestAnimationFrame = (fn) => { calls++; return real(fn); };
    let i = 0;
    const step = () => {
      if (++i >= count) { window.requestAnimationFrame = real; resolve(calls); } else real(step);
    };
    real(step);
  }), n);
}

/**
 * Something other than the background colour is on the canvas: the scene is being drawn.
 * The canvas is read right after the app's own frame callback returns, in the same task: a WebGL
 * drawing buffer is cleared once the frame has been shown.
 */
async function sceneDraws(page: Page): Promise<boolean> {
  return page.evaluate(() => new Promise<boolean>((resolve) => {
    const real = window.requestAnimationFrame.bind(window);
    let left = 40;
    const finish = (ok: boolean) => { window.requestAnimationFrame = real; resolve(ok); };
    const colours = () => {
      const probe = document.createElement('canvas');
      probe.width = 64; probe.height = 64;
      const g = probe.getContext('2d')!;
      g.drawImage(document.getElementById('scene') as HTMLCanvasElement, 0, 0, 64, 64);
      const px = g.getImageData(0, 0, 64, 64).data;
      const seen = new Set<number>();
      for (let i = 0; i < px.length; i += 4) seen.add((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
      return seen.size;
    };
    window.requestAnimationFrame = (fn) => real((now) => {
      fn(now);
      if (left <= 0) return;
      if (colours() > 8) { left = 0; finish(true); } else if (--left <= 0) finish(false);
    });
    setTimeout(() => { if (left > 0) { left = 0; finish(false); } }, 8000);
  }));
}

test.describe('app lifecycle', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('a running app asks for one frame per frame; a stopped one asks for none and shows the loading card', async ({ page }) => {
    const running = await frameRequests(page, 40);
    expect(running).toBeGreaterThanOrEqual(38);
    expect(running).toBeLessThanOrEqual(42);

    await page.evaluate(() => (window as unknown as { __axis: Handle }).__axis.dispose());
    expect(await page.evaluate(() => (window as unknown as { __axis: Handle }).__axis.running)).toBe(false);
    await expect(page.locator('#loading')).toBeVisible();
    await expect(page.locator('#menu')).toBeHidden();
    await expect(page.locator('#menu')).toBeEmpty();
    await expect(page.locator('#ui')).not.toHaveAttribute('data-screen');
    expect(await frameRequests(page, 40)).toBe(0);
    // Nothing listens any more: keys, a lost focus and a click change nothing.
    await page.keyboard.press('KeyX');
    await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
    await frames(page, 5);
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#menu')).toBeEmpty();

    await page.evaluate(() => (window as unknown as { __axis: Handle }).__axis.dispose()); // twice: nothing more
    await page.evaluate(() => (window as unknown as { __axis: Handle }).__axis.init());
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#ui')).toHaveAttribute('data-screen', 'menu');
  });

  test('stopped and started five times: still one frame loop, the scene draws, and one press is one action', async ({ page, pad }) => {
    await restart(page, 5);
    await page.evaluate(() => { const axis = (window as unknown as { __axis: Handle }).__axis; axis.init(); axis.init(); }); // already running
    const requests = await frameRequests(page, 40);
    expect(requests).toBeGreaterThanOrEqual(38);
    expect(requests).toBeLessThanOrEqual(42);
    expect(await sceneDraws(page)).toBe(true);
    const gl = await page.evaluate(() => {
      const c = document.getElementById('scene') as HTMLCanvasElement;
      const ctx = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
      return ctx ? ctx.isContextLost() : null;
    });
    expect(gl).toBe(false);

    // A listener left over from an earlier start would toggle the language back.
    await openSettings(page, 'interface');
    await act(page, 'overlay', 'lang').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page).toHaveTitle(`AXIS — ${es('app.subtitle')}`);
    await act(page, 'overlay', 'lang').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await act(page, 'overlay', 'close').click();

    // Keyboard and controller both work, once each.
    await pad.connect();
    await expect(act(page, 'menu', 'start')).toBeFocused();
    await pad.tap(BTN.DOWN);
    await expect(act(page, 'menu', 'endless')).toBeFocused(); // one step, not five
    await startPractice(page);
    const chipsOn = page.locator('#g-chips .chip.on');
    await page.keyboard.down('KeyQ');
    await expect(chipsOn).toHaveCount(1);
    await page.keyboard.up('KeyQ');
    await expect(chipsOn).toHaveCount(0);
    await pad.hold(BTN.RB);
    await expect(page.locator('#p-boost')).toHaveClass(/\bon\b/);
    await pad.release(BTN.RB);
  });

  test('a restart in the middle of a Rings run: back to the menu, and Rings starts clean again', async ({ page }) => {
    await startRings(page, 'forest');
    await page.keyboard.down('KeyW');
    await expect(page.locator('#r-banner')).toBeHidden();
    await page.keyboard.up('KeyW');
    await restart(page);
    await expect(page.locator('#hud')).toBeHidden();
    await expect(page.locator('#hud')).toBeEmpty();
    expect(await sceneDraws(page)).toBe(true);

    await startRings(page, 'ice');
    await expect(page.locator('#r-level')).toHaveText('1/20');
    await expect(page.locator('#r-time')).toHaveText('00:00.0');
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready');
    expect(await sceneDraws(page)).toBe(true);
    const requests = await frameRequests(page, 40);
    expect(requests).toBeGreaterThanOrEqual(38);
    expect(requests).toBeLessThanOrEqual(42);
  });

  test('a restart during a binding capture cancels it; captures work normally afterwards', async ({ page, pad }) => {
    await pad.connect();
    await openSettings(page, 'controls');
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator('#cap-status')).toHaveText(en('set.capture.press'));
    await restart(page);
    await expect(page.locator('#overlay')).toBeHidden();
    // The cancelled capture's polling loop is gone too: one request per frame, the app's own.
    const requests = await frameRequests(page, 40);
    expect(requests).toBeGreaterThanOrEqual(38);
    expect(requests).toBeLessThanOrEqual(42);

    // Nothing is stuck in "capturing": clicks act, Escape is an ordinary key, and a new capture completes.
    await pad.connect(); // the restart forgot the controller; it is found again on connect
    await openSettings(page, 'controls');
    await expect(padBindingLabel(page, 'boost')).toHaveText('RB');
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator('#cap-status')).toHaveText(en('set.capture.press'));
    await pad.tap(BTN.LS);
    await expect(padBindingLabel(page, 'boost')).toHaveText('LS');
    await expect(page.locator('#cap-status')).toHaveText(en('set.keys'));
    await act(page, 'overlay', 'reset-profile').click();
    await expect(padBindingLabel(page, 'boost')).toHaveText('RB');
  });
});

test.describe('the handle on window', () => {
  test('offers start and stop and nothing else', async ({ page }) => {
    await openApp(page);
    const keys = await page.evaluate(() => Object.keys((window as unknown as { __axis: object }).__axis).sort());
    expect(keys).toEqual(['dispose', 'init', 'running']);
    expect(await page.evaluate(() => (window as unknown as { __axis: Handle }).__axis.running)).toBe(true);
  });
});
