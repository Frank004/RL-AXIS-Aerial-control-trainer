import { expect, test } from '../helpers/fixtures.ts';
import { act, closeOverlays, menuReady, openApp, openSettings, startRings } from '../helpers/app.ts';

test('the graphics effects switch is on by default, is kept after a reload, and Rings plays with it off', async ({ page }) => {
  await openApp(page);
  await openSettings(page, 'interface');
  const box = page.locator('#overlay [data-in="effects"]');
  await expect(box).toBeChecked();
  await box.uncheck();
  await closeOverlays(page);
  await page.reload();
  await menuReady(page);
  await openSettings(page, 'interface');
  await expect(box).not.toBeChecked();
  await closeOverlays(page);
  await startRings(page, 'beach');
  await act(page, 'hud', 'pause').click(); // from the pause it can be switched back in the middle of a run
  await openSettings(page, 'interface');
  await box.check();
  await expect(box).toBeChecked();
});
