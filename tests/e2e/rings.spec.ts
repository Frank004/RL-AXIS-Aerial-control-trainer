import { test, expect } from '../helpers/fixtures.ts';
import { act, menuReady, openApp, sampleText, startRings } from '../helpers/app.ts';
import { frames } from '../helpers/gamepad.ts';
import { en } from '../helpers/i18n.ts';
import { RINGS_MAPS } from '../../src/core/rings/constants.ts';
import type { Key } from '../helpers/i18n.ts';

const MAPS = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'gauntlet'] as const;
/** The Gauntlet is hand-built and short; the other maps have 20 generated levels. */
const levelsOf = (_map: string) => 20;

test.describe('rings', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('setup: maps, checkpoint mode and start level', async ({ page }) => {
    await act(page, 'menu', 'rings').click();
    const overlay = page.locator('#overlay');
    await expect(overlay.locator('h2')).toHaveText(en('rings.title'));
    await expect(overlay.locator('[data-act="rings-map"]')).toHaveCount(RINGS_MAPS.length);
    await expect(act(page, 'overlay', 'rings-map', 'beach')).toHaveAttribute('aria-pressed', 'true');
    await expect(act(page, 'overlay', 'rings-go')).toBeFocused();

    await act(page, 'overlay', 'rings-map', 'forest').click();
    await expect(act(page, 'overlay', 'rings-map', 'forest')).toHaveAttribute('aria-pressed', 'true');
    await expect(act(page, 'overlay', 'rings-map', 'beach')).toHaveAttribute('aria-pressed', 'false');
    await expect(overlay.locator('.rings-map-blurb')).toHaveText(en('rings.map.forest.d'));

    await act(page, 'overlay', 'rings-mode', 'normal').click();
    await expect(act(page, 'overlay', 'rings-mode', 'normal')).toHaveAttribute('aria-pressed', 'true');
    await expect(overlay.locator('.rings-mode-desc')).toHaveText(en('rings.mode.normal.d'));

    const trigger = page.locator('#rings-lvl-btn');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(overlay.locator('.rings-lvl-note')).toContainText(en('rings.noBest'));
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(overlay.locator('[role="listbox"] [role="option"]')).toHaveCount(20);
    await act(page, 'overlay', 'rings-lvl-pick', '3').click();
    await expect(overlay.locator('[role="listbox"]')).toHaveCount(0);
    await expect(trigger.locator('.rings-lvl-num')).toHaveText('3');
    await expect(overlay.locator('.rings-lvl-note')).toHaveText(en('rings.practiceNote'));

    // The boost tank is a switch, off from the factory; flipping it tags the launch. (WebKit does not
    // focus a clicked button, so where the focus lands is the pad-navigation DOM test's business.)
    const tank = act(page, 'overlay', 'rings-boost');
    await expect(tank).toHaveAttribute('aria-checked', 'false');
    await expect(overlay.locator('.rings-boost-desc')).toHaveText(en('rings.boost.off.d'));
    await tank.click();
    await expect(act(page, 'overlay', 'rings-boost')).toHaveAttribute('aria-checked', 'true');
    await expect(overlay.locator('.rings-boost-desc')).toHaveText(en('rings.boost.on.d'));
    await act(page, 'overlay', 'rings-boost').click();
    await expect(act(page, 'overlay', 'rings-boost')).toHaveAttribute('aria-checked', 'false');

    await act(page, 'overlay', 'close').click();
    // Reopened, the setup keeps the map that was picked.
    await act(page, 'menu', 'rings').click();
    await expect(act(page, 'overlay', 'rings-map', 'forest')).toHaveAttribute('aria-pressed', 'true');
  });

  test('Endless route: the setup keeps the map and drops mode and start level; the run is named after it', async ({ page }) => {
    await act(page, 'menu', 'rings').click();
    const overlay = page.locator('#overlay');
    await expect(overlay.locator('[data-act="rings-route"]')).toHaveCount(2);
    await expect(act(page, 'overlay', 'rings-route', 'course')).toHaveAttribute('aria-pressed', 'true');
    await act(page, 'overlay', 'rings-route', 'endless').click();
    await expect(act(page, 'overlay', 'rings-route', 'endless')).toHaveAttribute('aria-pressed', 'true');
    await expect(overlay.locator('.rings-route-desc')).toHaveText(en('rings.route.endless.d'));
    await expect(overlay.locator('[data-act="rings-mode"]')).toHaveCount(0);
    await expect(page.locator('#rings-lvl-btn')).toHaveCount(0);
    await expect(overlay.locator('.rings-endless-rules')).toHaveText(en('rings.endless.rules'));
    await expect(overlay.locator('.rings-lvl-note')).toContainText(en('rings.noBest'));

    await act(page, 'overlay', 'rings-go').click();
    await expect(overlay).toBeHidden();
    await expect(page.locator('#hud .rings-clock label')).toHaveText(`${en('rings.map.beach')} · ${en('rings.route.endless')}`);
    await expect(page.locator('#r-level')).toHaveText('1/20');
    await expect(page.locator('#r-time')).toHaveClass(/\bheld\b/);
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready');

    // A death on Endless keeps the level: it goes back to the last pad, here the start platform.
    await frames(page, 3); // the run first waits for a frame with nothing held (see startRings)
    await page.keyboard.down('KeyW');
    await expect(page.locator('#r-banner')).toBeHidden();
    await expect(page.locator('#r-deaths')).toHaveText('1', { timeout: 30_000 });
    await page.keyboard.up('KeyW');
    await expect(page.locator('#r-banner')).toContainText(en('rings.resetSub.same', 1));
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready', { timeout: 15_000 });
    await expect(page.locator('#r-level')).toHaveText('1/20');

    await page.keyboard.press('Escape');
    await act(page, 'overlay', 'menu').click();
    await expect(page.locator('#menu')).toBeVisible();
    // The route is remembered.
    await page.reload();
    await menuReady(page);
    await act(page, 'menu', 'rings').click();
    await expect(act(page, 'overlay', 'rings-route', 'endless')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a run on every map starts on its platform with the clock held', async ({ page }) => {
    for (const map of MAPS) {
      await startRings(page, map);
      await expect(page.locator('#hud .rings-clock label')).toHaveText(`${en(`rings.map.${map}` as Key)} · ${en('rings.mode.normal')}`);
      await expect(page.locator('#r-level')).toHaveText(`1/${levelsOf(map)}`);
      await expect(page.locator('#r-ring')).toHaveText(/^1\/\d+$/);
      await expect(page.locator('#r-deaths')).toHaveText('0');
      await expect(page.locator('#r-time')).toHaveText('00:00.0');
      await expect(page.locator('#r-time')).toHaveClass(/\bheld\b/);
      await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready');
      await expect(page.locator('#r-banner small')).toHaveText(en('rings.readyPrompt'));
      await expect(page.locator('#r-flip')).toHaveAttribute('data-state', 'ground');
      await expect(page.locator('#padpanel .pad')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
      await act(page, 'overlay', 'menu').click();
      await menuReady(page);
      await expect(page.locator('#hud .rings-hud-top')).toBeHidden();
    }
  });

  test('driving off the platform starts the clock; falling costs a death and respawns', async ({ page }) => {
    await startRings(page, 'beach');
    await page.keyboard.down('KeyW');
    await expect(page.locator('#r-banner')).toBeHidden(); // launched: the ready prompt goes away
    await expect(page.locator('#r-time')).not.toHaveClass(/\bheld\b/, { timeout: 20_000 });
    await expect(page.locator('#r-time')).not.toHaveText('00:00.0');
    // Nothing steers or flies: the car runs off the edge and drops.
    await expect(page.locator('#r-deaths')).toHaveText('1', { timeout: 30_000 });
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'fail');
    await page.keyboard.up('KeyW');
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready', { timeout: 15_000 });
    await expect(page.locator('#r-level')).toHaveText('1/20');
    await expect(page.locator('#r-time')).toHaveClass(/\bheld\b/);
  });

  test('camera toggle, manual reset, pause and restart', async ({ page }) => {
    await startRings(page);
    const cam = page.locator('#r-cam');
    await expect(cam).toHaveAttribute('aria-label', en('rings.cam.chase'));
    await cam.click();
    await expect(cam).toHaveAttribute('aria-label', en('rings.cam.beacon'));
    await page.keyboard.press('KeyC');
    await expect(cam).toHaveAttribute('aria-label', en('rings.cam.chase'));

    // Reset asks first: one press shows the question, the second resets.
    await page.keyboard.press('KeyR');
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ask');
    await expect(page.locator('#r-banner')).toContainText(en('rings.resetAsk'));
    await expect(page.locator('#r-deaths')).toHaveText('0');
    await page.keyboard.press('KeyR');
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'fail');
    await expect(page.locator('#r-banner')).toContainText(en('rings.reason.manual'));
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready', { timeout: 15_000 });

    // Get the run clock counting, then pause: it must stop where it was.
    await page.keyboard.down('KeyW');
    await expect(page.locator('#r-time')).not.toHaveClass(/\bheld\b/, { timeout: 20_000 });
    await expect(page.locator('#r-time')).not.toHaveText('00:00.0');
    await act(page, 'hud', 'pause').click();
    await page.keyboard.up('KeyW');
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await expect(act(page, 'overlay', 'rings-setup')).toBeVisible();
    await expect(act(page, 'overlay', 'difficulty')).toHaveCount(0);
    const frozen = await sampleText(page, '#r-time');
    expect(frozen[0]).not.toBe('00:00.0');
    expect(frozen[1]).toBe(frozen[0]);
    await act(page, 'overlay', 'restart').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#r-deaths')).toHaveText('0');
    await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready');
    await expect(page.locator('#r-time')).toHaveText('00:00.0');

    // Mode & level select from pause sits on top of the pause overlay and launches a fresh run.
    await page.keyboard.press('Escape');
    await act(page, 'overlay', 'rings-setup').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('rings.title'));
    await act(page, 'overlay', 'rings-map', 'ice').click();
    await act(page, 'overlay', 'rings-go').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#hud .rings-clock label')).toContainText(en('rings.map.ice'));
  });

  // Stays a fixme in the browser: the summary only appears after all 20 levels are flown, which no
  // scripted input can do reliably, and the built app offers no way to skip ahead (that would be a
  // cheat shipped to players). The flow itself is covered in tests/dom/app-lifecycle.test.ts, where
  // createApp() takes a Rings simulation that reports the finish (an internal parameter, AXIS-06).
  test.fixme('finishing level 20 shows the Rings summary with time, deaths and best', async () => {});
});
