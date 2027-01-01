import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures.ts';
import { act, blurWindow, closeOverlays, expectSettled, openApp, openSettings, sampleText, startPractice, startRings } from '../helpers/app.ts';
import { frames } from '../helpers/gamepad.ts';

/** The on-screen stick and buttons on an iPhone-sized touch screen. */
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const button = (page: Page, id: string) => page.locator(`#screen-controls [data-b="${id}"]`);

/** A finger of its own: a pointer event at the element's centre, moved by `dx`, `dy`. Several can be down at once. */
async function finger(page: Page, selector: string, type: string, pointerId: number, dx = 0, dy = 0) {
  await page.evaluate(({ selector: s, type: kind, pointerId: id, dx: x, dy: y }) => {
    const el = document.querySelector(s)!, r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent(kind, { pointerId: id, pointerType: 'touch', clientX: r.left + r.width / 2 + x, clientY: r.top + r.height / 2 + y, bubbles: true, cancelable: true }));
  }, { selector, type, pointerId, dx, dy });
}

async function turnOn(page: Page) {
  await openSettings(page, 'controls');
  await page.locator('#overlay [data-in="screen-controls"]').check();
  await closeOverlays(page);
}

test.describe('on-screen controls', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  test('absent until the setting is on, kept over a reload, and gone when it is off again', async ({ page }) => {
    await startRings(page);
    await expect(page.locator('#screen-controls')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#menu')).toBeVisible();
    await turnOn(page);
    await page.reload();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#screen-controls')).toBeHidden();
    await startRings(page);
    for (const id of ['gas', 'jump', 'handbrake', 'roll', 'boost']) await expect(button(page, id)).toBeVisible();
    await expect(page.locator('#screen-controls [data-b]')).toHaveCount(5);
    // Over the pause card there is nothing of them.
    await act(page, 'hud', 'pause').click();
    await expect(page.locator('#screen-controls')).toBeHidden();
    await openSettings(page, 'controls');
    await page.locator('#overlay [data-in="screen-controls"]').uncheck();
    await expect(page.locator('#screen-controls')).toHaveCount(0);
  });

  test('a press on gas moves the car in Rings, and the stick registers with it', async ({ page }) => {
    await turnOn(page);
    await startRings(page);
    await expect(page.locator('#r-time')).toHaveClass(/\bheld\b/);
    await finger(page, '.sc-zone', 'pointerdown', 11);
    await finger(page, '.sc-zone', 'pointermove', 11, 40, 0);
    await finger(page, '#screen-controls [data-b="gas"]', 'pointerdown', 12);
    await expect(page.locator('#r-time')).not.toHaveClass(/\bheld\b/, { timeout: 20_000 });
    await expect(page.locator('#r-time')).not.toHaveText('00:00.0');
    await expect(button(page, 'gas')).toHaveClass(/\bdown\b/);
    await expect(page.locator('.sc-base')).toHaveClass(/\bon\b/);
    await finger(page, '#screen-controls [data-b="gas"]', 'pointercancel', 12);
    await finger(page, '.sc-zone', 'pointercancel', 11);
    await expect(button(page, 'gas')).not.toHaveClass(/\bdown\b/);
    await expect(page.locator('.sc-base')).not.toHaveClass(/\bon\b/);
  });

  test('stick and Air Roll Left held together reach the car, and pointercancel lets both go', async ({ page }) => {
    await turnOn(page);
    await startPractice(page);
    await expect(button(page, 'roll')).toBeVisible();
    await expect(button(page, 'gas')).toBeHidden();
    await frames(page, 3);
    const chip = page.locator('#g-chips .chip.on');
    await finger(page, '.sc-zone', 'pointerdown', 21);
    await finger(page, '.sc-zone', 'pointermove', 21, 52, 0);
    await finger(page, '#screen-controls [data-b="roll"]', 'pointerdown', 22);
    await expect(chip).toHaveCount(1); // the guide's Air Roll Left chip: the game reads the button
    const [a, b] = await sampleText(page, '#practice .live b');
    expect(b, 'the car turns under the stick').not.toBe(a);
    await finger(page, '#screen-controls [data-b="roll"]', 'pointercancel', 22);
    await finger(page, '.sc-zone', 'pointercancel', 21);
    await expect(chip).toHaveCount(0);
    await expectSettled(page, '#practice .live b'); // the stick is back at the centre
  });

  test('the pill under the setting turns the button to Air Roll Right, kept over a reload', async ({ page }) => {
    await openSettings(page, 'controls');
    const pill = (v: string) => page.locator(`#overlay [data-act="screen-roll"][data-v="${v}"]`);
    await expect(pill('left')).toHaveCount(0);
    await page.locator('#overlay [data-in="screen-controls"]').check();
    await expect(pill('left')).toHaveAttribute('aria-pressed', 'true');
    await pill('right').click();
    await expect(pill('right')).toHaveAttribute('aria-pressed', 'true');
    await expect(pill('left')).toHaveAttribute('aria-pressed', 'false');
    await closeOverlays(page);
    await page.reload();
    await startPractice(page);
    await expect(button(page, 'roll')).toHaveText('Air Roll R');
    await frames(page, 3);
    await finger(page, '#screen-controls [data-b="roll"]', 'pointerdown', 41);
    await expect(page.locator('#g-chips .chip.on')).toHaveText(/Air Roll Right/);
  });

  test('losing focus lets everything go', async ({ page }) => {
    await turnOn(page);
    await startRings(page);
    await finger(page, '#screen-controls [data-b="gas"]', 'pointerdown', 31);
    await expect(button(page, 'gas')).toHaveClass(/\bdown\b/);
    await blurWindow(page);
    await expect(page.locator('#overlay')).toBeVisible();
    await expect(page.locator('#screen-controls [data-b].down')).toHaveCount(0);
  });

  test('two real touches at once: the stick and a button', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real multitouch is driven through the DevTools protocol');
    await turnOn(page);
    await startRings(page);
    const centre = async (s: string) => { const r = (await page.locator(s).boundingBox())!; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    const stick = await centre('.sc-zone'), gas = await centre('#screen-controls [data-b="gas"]');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [{ ...stick, id: 1 }]);
    await touch('touchStart', [{ ...stick, id: 1 }, { ...gas, id: 2 }]);
    await touch('touchMove', [{ x: stick.x + 40, y: stick.y, id: 1 }, { ...gas, id: 2 }]);
    await expect(button(page, 'gas')).toHaveClass(/\bdown\b/);
    await expect(page.locator('.sc-knob')).toHaveAttribute('style', /translate\(/);
    await expect(page.locator('#r-time')).not.toHaveClass(/\bheld\b/, { timeout: 20_000 });
    await touch('touchEnd', []);
    await expect(button(page, 'gas')).not.toHaveClass(/\bdown\b/);
    await expect(page.locator('.sc-base')).not.toHaveClass(/\bon\b/);
  });

  test('Edit layout: a control dragged, resized and mirrored is played that way, also after a reload', async ({ page }) => {
    await openSettings(page, 'controls');
    await page.locator('#overlay [data-in="screen-controls"]').check();
    await act(page, 'overlay', 'layout-edit').click();
    const gas = page.locator('.le-piece[data-piece="gas"]');
    await expect(gas).toBeVisible();
    await expect(page.locator('#menu')).toBeHidden();
    await expect.poll(() => page.locator('.le-shot').evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
    await finger(page, '.le-piece[data-piece="gas"]', 'pointerdown', 51);
    await finger(page, '.le-piece[data-piece="gas"]', 'pointermove', 51, -60, -200);
    await finger(page, '.le-piece[data-piece="gas"]', 'pointerup', 51);
    await expect(page.locator('[data-in="layout-pick"]')).toHaveValue('gas');
    await page.locator('[data-in="layout-size"]').fill('1.5');
    await act(page, 'overlay', 'layout-mirror').click();
    const centre = async (l: ReturnType<Page['locator']>) => { const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2, b.width].map(Math.round); };
    const arranged = await centre(gas), stick = await centre(page.locator('.le-piece[data-piece="stick"]')), gauge = await centre(page.locator('.le-piece[data-piece="meter"]'));
    expect(arranged[2]).toBe(114);
    expect(arranged[0]).toBeLessThan(195);
    expect(stick[0]).toBeGreaterThan(195);
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay [data-in="screen-mirror"]')).toBeChecked();
    await closeOverlays(page);
    await page.reload();
    await startRings(page);
    await expect(button(page, 'gas')).toBeVisible();
    expect(await centre(button(page, 'gas'))).toEqual(arranged);
    expect(await centre(page.locator('#screen-controls .sc-base'))).toEqual(stick);
    expect(await centre(page.locator('#r-meter'))).toEqual(gauge);
    await finger(page, '#screen-controls [data-b="gas"]', 'pointerdown', 52);
    await expect(page.locator('#r-time')).not.toHaveClass(/\bheld\b/, { timeout: 20_000 });
  });

  test('Reset puts the controls back', async ({ page }) => {
    await openSettings(page, 'controls');
    await page.locator('#overlay [data-in="screen-controls"]').check();
    await act(page, 'overlay', 'layout-edit').click();
    const box = () => page.locator('.le-piece[data-piece="jump"]').boundingBox();
    const factory = await box();
    await finger(page, '.le-piece[data-piece="jump"]', 'pointerdown', 61);
    await finger(page, '.le-piece[data-piece="jump"]', 'pointermove', 61, -90, -120);
    await finger(page, '.le-piece[data-piece="jump"]', 'pointerup', 61);
    expect(await box()).not.toEqual(factory);
    await act(page, 'overlay', 'layout-reset').click();
    expect(await box()).toEqual(factory);
  });
});
