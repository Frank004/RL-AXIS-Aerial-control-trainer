import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures.ts';
import { act, menuReady, openApp, selectSettingsTab, startPractice } from '../helpers/app.ts';
import { frames } from '../helpers/gamepad.ts';
import { en } from '../helpers/i18n.ts';

test.describe('navigation between screens', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('settings opens, switches tabs and closes back to the menu', async ({ page }) => {
    await act(page, 'menu', 'settings').click();
    const overlay = page.locator('#overlay');
    await expect(overlay).toBeVisible();
    await expect(overlay.locator('h2')).toHaveText(en('set.title'));
    await expect(act(page, 'overlay', 'set-tab', 'gameplay')).toHaveAttribute('aria-selected', 'true');
    await expect(overlay.locator('[data-act="set-level"]')).toHaveCount(3);

    await selectSettingsTab(page, 'controls');
    await expect(page.locator('#cap-status')).toHaveText(en('set.keys'));
    await expect(overlay.locator('.bindrow [data-act="bind-pad"]')).toHaveCount(11);
    await expect(page.locator('#diag-stick')).toBeVisible();
    // The stick's diagnostics are part of the tab: they lie under the bindings and scroll with them.
    await expect(overlay.locator('.diag')).toHaveCSS('position', 'static');

    await selectSettingsTab(page, 'interface');
    await expect(act(page, 'overlay', 'lang')).toHaveText(en('set.langSwitch'));
    await expect(page.locator('#cap-status')).toHaveCount(0);

    await act(page, 'overlay', 'close').click();
    await expect(overlay).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(act(page, 'menu', 'start')).toBeFocused();
  });

  test('car picker changes the car shown on the menu', async ({ page }) => {
    await expect(act(page, 'menu', 'cars').locator('.val')).toHaveText(en('car.rally'));
    await act(page, 'menu', 'cars').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('menu.car'));
    await expect(page.locator('#overlay [data-car]')).toHaveCount(2);
    await act(page, 'overlay', 'set-car', 'box').click();
    await expect(act(page, 'overlay', 'set-car', 'box')).toHaveClass(/\bsel\b/);
    await expect(act(page, 'overlay', 'set-car', 'box').locator('.val')).toHaveText(en('car.selected'));
    await act(page, 'overlay', 'close').click();
    await expect(act(page, 'menu', 'cars').locator('.val')).toHaveText(en('car.box'));
  });

  test('credits, ball touches and rings setup open and go back', async ({ page }) => {
    await act(page, 'menu', 'credits').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('credits.title'));
    await expect(page.locator('#overlay a.link')).toHaveCount(4);
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();

    await act(page, 'menu', 'touch').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('menu.touch'));
    await expect(act(page, 'overlay', 'touch-ghost', 'on')).toHaveAttribute('aria-pressed', 'true');
    await act(page, 'overlay', 'touch-ghost', 'off').click();
    await expect(act(page, 'overlay', 'touch-ghost', 'off')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#overlay [data-act="set-skin"]')).toHaveCount(3);
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();

    await act(page, 'menu', 'rings').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('rings.title'));
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
  });

  test('keyboard: arrows and T move the focus, X confirms, Escape goes back', async ({ page }) => {
    await expect(act(page, 'menu', 'start')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(act(page, 'menu', 'endless')).toBeFocused();
    await page.keyboard.press('KeyT');
    await expect(act(page, 'menu', 'touch')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(act(page, 'menu', 'endless')).toBeFocused();
    for (const next of ['touch', 'rings', 'practice', 'cars', 'settings']) {
      await page.keyboard.press('ArrowDown');
      await expect(act(page, 'menu', next)).toBeFocused();
    }
    await page.keyboard.press('KeyX');
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
  });

  test('Escape on the main menu does not open the pause overlay', async ({ page }) => {
    await page.keyboard.press('Escape');
    await frames(page, 10);
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
  });

  test('a setting chosen in the menu survives a reload', async ({ page }) => {
    await expect(page.locator('#menu .meta')).toContainText(`${en('level.easy')} · ${en('mode.learn')}`);
    await act(page, 'menu', 'settings').click();
    await act(page, 'overlay', 'set-level', 'medium').click();
    await expect(act(page, 'overlay', 'set-level', 'medium')).toHaveClass(/\bsel\b/);
    await act(page, 'overlay', 'set-mode', 'eval').click();
    await expect(act(page, 'overlay', 'set-mode', 'eval')).toHaveClass(/\bsel\b/);
    await act(page, 'overlay', 'close').click();
    const summary = `${en('level.medium')} · ${en('mode.eval')}`;
    await expect(page.locator('#menu .meta')).toContainText(summary);
    await page.reload();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#menu .meta')).toContainText(summary);
  });

  test('settings stack on top of the pause overlay and unwind one level at a time', async ({ page }) => {
    await act(page, 'menu', 'practice').click();
    await expect(page.locator('#practice .panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await act(page, 'overlay', 'settings').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await expect(page.locator('#overlay header [data-act="close"]')).toHaveText(en('common.back'));
    await page.locator('#overlay header [data-act="close"]').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await act(page, 'overlay', 'menu').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#practice .panel')).toBeHidden();
  });
});

/**
 * The buttons of the menu come in from below, each after its own wait. A click aimed at one that has
 * not risen yet lands under it once it has, so `openApp` and `menuReady` must only return with the
 * menu at rest: nothing a test may click moves after them.
 */
for (const viewport of [{ width: 1280, height: 800 }, { width: 667, height: 375 }]) {
  test.describe(`the menu at rest, ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    const places = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#menu [data-act]')]
      .map((e) => { const r = e.getBoundingClientRect(); return `${e.dataset.act} ${r.left.toFixed(1)} ${r.top.toFixed(1)}`; }));

    test('once the app is open nothing in the menu moves again: after a load, a reload and a return from practice', async ({ page }) => {
      await openApp(page);
      const rest = await places(page);
      expect(rest.length).toBeGreaterThan(6);
      await page.waitForTimeout(2200); // longer than the whole entrance (1.8 s)
      expect(await places(page)).toEqual(rest);

      await page.reload();
      await menuReady(page);
      expect(await places(page)).toEqual(rest);

      await startPractice(page);
      await act(page, 'practice', 'menu').click();
      await menuReady(page);
      expect(await places(page)).toEqual(rest);
      await page.waitForTimeout(1200); // longer than the entrance on a return (0.9 s)
      expect(await places(page)).toEqual(rest);
    });
  });
}
