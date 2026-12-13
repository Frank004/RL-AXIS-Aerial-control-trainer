import { test, expect } from '../helpers/fixtures.ts';
import { act, openApp, selectSettingsTab } from '../helpers/app.ts';
import { en, es } from '../helpers/i18n.ts';

test.describe('language', () => {
  test('switches to Spanish and back, re-rendering what is on screen', async ({ page }) => {
    await openApp(page);
    await act(page, 'menu', 'settings').click();
    await selectSettingsTab(page, 'interface');
    await act(page, 'overlay', 'lang').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.locator('#overlay h2')).toHaveText(es('set.title'));
    await expect(act(page, 'overlay', 'lang')).toHaveText(es('set.langSwitch'));
    await expect(act(page, 'overlay', 'set-tab', 'controls')).toHaveText(es('set.tab.controls'));

    await act(page, 'overlay', 'close').click();
    await expect(act(page, 'menu', 'start')).toContainText(es('menu.start'));
    await expect(act(page, 'menu', 'practice')).toHaveText(es('menu.practice'));
    await expect(page.locator('#menu .sub')).toHaveText(es('app.subtitle'));

    await act(page, 'menu', 'settings').click();
    await selectSettingsTab(page, 'interface');
    await act(page, 'overlay', 'lang').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
    await act(page, 'overlay', 'close').click();
    await expect(act(page, 'menu', 'practice')).toHaveText(en('menu.practice'));
  });

  test('the chosen language is kept after a reload, including the loading screen and the title', async ({ page }) => {
    await openApp(page);
    await act(page, 'menu', 'settings').click();
    await selectSettingsTab(page, 'interface');
    await act(page, 'overlay', 'lang').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await page.reload();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(act(page, 'menu', 'settings')).toHaveText(es('menu.settings'));
    await expect(page).toHaveTitle(`AXIS — ${es('app.subtitle')}`);
  });

  test('numbers follow the language: decimal comma in Spanish', async ({ page }) => {
    await openApp(page);
    await act(page, 'menu', 'practice').click();
    await expect(page.locator('#p-pct')).toHaveText(/^\d+\.\d\d%$/);
    await page.keyboard.press('Escape');
    await act(page, 'overlay', 'settings').click();
    await selectSettingsTab(page, 'interface');
    await act(page, 'overlay', 'lang').click();
    await page.locator('#overlay header [data-act="close"]').click();
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#practice h2')).toHaveText(es('prac.title'));
    await expect(page.locator('#p-pct')).toHaveText(/^\d+,\d\d%$/);
  });

  // Known gap in current behaviour: the tab title is written once at boot and is not updated by the switch.
  test('the document title follows a language switch without a reload', async ({ page }) => {
    await openApp(page);
    await act(page, 'menu', 'settings').click();
    await selectSettingsTab(page, 'interface');
    await act(page, 'overlay', 'lang').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    // Everything above must pass. Only this last expectation is the known gap.
    test.fail(true, 'document.title is only set in boot(); the language action does not update it');
    await expect(page).toHaveTitle(`AXIS — ${es('app.subtitle')}`, { timeout: 2000 });
  });
});
