import { test, expect } from '../helpers/fixtures.ts';
import { act, clickUntilResultCloses, openApp, sampleText, startPractice, waitForResult } from '../helpers/app.ts';
import { frames } from '../helpers/gamepad.ts';
import { en } from '../helpers/i18n.ts';
import { POSE_LIBRARY } from '../../src/core/rounds.ts';

test.describe('free practice', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await startPractice(page);
  });

  test('shows the panel, the live error and the stick guide', async ({ page }) => {
    await expect(page.locator('#practice h2')).toHaveText(en('prac.title'));
    await expect(page.locator('#p-err')).toHaveText(/^\d+\.\d°$/);
    await expect(page.locator('#p-pct')).toHaveText(/^\d+\.\d\d%$/);
    await expect(page.locator('#p-est')).not.toBeEmpty();
    await expect(page.locator('#stick')).toBeVisible();
    await expect(page.locator('#p-lib option')).toHaveCount(POSE_LIBRARY.length);
    await expect(page.locator('#hud .hud-top')).toBeHidden();
  });

  test('the keyboard flies the car: roll keys light their chip, the stick changes the error', async ({ page }) => {
    const chipsOn = page.locator('#g-chips .chip.on');
    await expect(chipsOn).toHaveCount(0);
    await expect(page.locator('#p-err')).toHaveText(/°$/); // filled by the first frame after the panel appears
    const start = await page.locator('#p-err').innerText();
    await page.keyboard.down('KeyQ');
    await expect(chipsOn).toHaveCount(1);
    await expect(chipsOn).toContainText(en('act.rollLeft'));
    await page.keyboard.up('KeyQ');
    await expect(chipsOn).toHaveCount(0);

    // Rolling moved the car; Reset puts it back in its starting pose.
    await expect(page.locator('#p-err')).not.toHaveText(start);
    await act(page, 'practice', 'p-reset').click();
    await expect(page.locator('#p-err')).toHaveText(start);
    await page.keyboard.down('KeyD');
    await expect(page.locator('#p-err')).not.toHaveText(start);
    await page.keyboard.up('KeyD');
  });

  test('boost shows while its key is held', async ({ page }) => {
    const boost = page.locator('#p-boost');
    await expect(boost).not.toHaveClass(/\bon\b/);
    await page.keyboard.down('KeyF');
    await expect(boost).toHaveClass(/\bon\b/);
    await page.keyboard.up('KeyF');
    await expect(boost).not.toHaveClass(/\bon\b/);
  });

  test('the pose library and the sliders set the target', async ({ page }) => {
    const pose = POSE_LIBRARY[3];
    await page.locator('#p-lib').selectOption('3');
    for (const i of [0, 1, 2]) {
      await expect(page.locator(`#p-s${i}`)).toHaveValue(String(Math.round(pose.pyr[i])));
      await expect(page.locator(`#p-v${i}`)).toHaveText(`${Math.round(pose.pyr[i])}°`);
    }
    await expect(page.locator('#p-lib')).toHaveValue('3');
    const before = await page.locator('#p-err').innerText();
    await page.locator('#p-s2').fill('135');
    await expect(page.locator('#p-v2')).toHaveText('135°');
    await expect(page.locator('#p-err')).not.toHaveText(before);
  });

  test('the demo opens its own view and stops on request', async ({ page }) => {
    await page.locator('#p-lib').selectOption('3');
    const demo = page.locator('#p-demo');
    await expect(page.locator('#p-demobox')).toBeHidden();
    await demo.click();
    await expect(page.locator('#p-demobox')).toBeVisible();
    await expect(demo).toHaveText(en('prac.demoStop'));
    await demo.click();
    await expect(page.locator('#p-demobox')).toBeHidden();
    await expect(demo).toHaveText(en('prac.demo'));
  });

  test('a timed practice round: countdown, result, retry and back to free practice', async ({ page }) => {
    await page.locator('#practice [data-in="p-arrival"]').fill('1');
    await act(page, 'practice', 'p-timed').click();
    await expect(page.locator('#hud .hud-top')).toBeVisible();
    await expect(page.locator('#practice .panel')).toBeHidden();
    await expect(page.locator('#h-banner')).toContainText(en('hud.ready'));
    await expect(page.locator('#h-round')).toHaveCount(0); // no score in practice

    await waitForResult(page);
    const card = page.locator('#result .card');
    await expect(card.locator('.verdict')).toHaveText(new RegExp(`^(${en('res.hit')}|${en('res.miss')})$`));
    await expect(card.locator('.bigpct')).toHaveText(/^\d+\.\d\d%$/);
    await expect(act(page, 'result', 'retry')).toBeFocused();
    await expect(act(page, 'result', 'next')).toHaveCount(0);

    await clickUntilResultCloses(page, 'retry');
    await expect(page.locator('#h-banner')).toContainText(en('hud.ready'));
    await waitForResult(page);

    await act(page, 'result', 'timed-exit').click();
    await expect(page.locator('#practice .panel')).toBeVisible();
    await expect(page.locator('#result .card')).toBeHidden();
    await expect(page.locator('#hud .hud-top')).toBeHidden();
  });

  test('pause freezes the car, Continue resumes, Exit returns to the menu', async ({ page }) => {
    await page.keyboard.down('KeyD');
    await expect(page.locator('#p-err')).not.toHaveText(await page.locator('#p-err').innerText());
    await act(page, 'practice', 'pause').click();
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await expect(page.locator('#overlay .msg.warn')).toHaveCount(0); // a pause the player asked for has no reason line
    const [a, b] = await sampleText(page, '#p-err');
    expect(b).toBe(a);
    await page.keyboard.up('KeyD');
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#practice .panel')).toBeVisible();
    await frames(page);
    await act(page, 'practice', 'menu').click();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#practice .panel')).toBeHidden();
  });
});
