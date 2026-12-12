import { test, expect } from '../helpers/fixtures.ts';
import { en } from '../helpers/i18n.ts';

test.describe('boot', () => {
  test('loads the models and lands on the main menu', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#loading')).toBeHidden();
    await expect(page.locator('#menu h1.logo')).toHaveText(en('app.title'));
    await expect(page).toHaveTitle(`AXIS — ${en('app.subtitle')}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    // Every way into the game is on the menu, and the default one has the focus.
    for (const act of ['start', 'endless', 'touch', 'rings', 'practice', 'cars', 'settings']) {
      await expect(page.locator(`#menu nav [data-act="${act}"]`)).toBeVisible();
    }
    await expect(page.locator('#menu [data-act="start"]')).toBeFocused();
    await expect(page.locator('#menu-device')).toHaveText(en('dev.none'));
  });

  test('the scene canvas has a live WebGL context', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#menu')).toBeVisible();
    const gl = await page.evaluate(() => {
      const c = document.getElementById('scene') as HTMLCanvasElement;
      const ctx = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
      return ctx ? { lost: ctx.isContextLost(), w: c.width, h: c.height } : null;
    });
    expect(gl).not.toBeNull();
    expect(gl!.lost).toBe(false);
    expect(gl!.w).toBeGreaterThan(0);
    expect(gl!.h).toBeGreaterThan(0);
  });
});
