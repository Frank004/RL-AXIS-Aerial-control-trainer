import { expect, type Locator, type Page } from '@playwright/test';
import { frames } from './gamepad.ts';

/** Load the app and wait for the main menu, come to rest. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await menuReady(page);
}

/**
 * The main menu is up and its entrance is over. The buttons come in one by one: each waits unseen
 * and below its place (Settings 28 px, Credits 14 px), for up to a second, and then rises. Playwright
 * finds a waiting button still and takes its centre; on a slow runner the press goes out after the
 * button has risen and lands under it, so nothing opens and nothing fails until the next check
 * (docs/CI.md, known failures). Wait here before the first pointer click on the menu, after a load,
 * a reload, a restart or a return from another screen; the helpers below that begin with a click on
 * the menu do it themselves. The blinking NEW badge never ends and is left out.
 *
 * Two things must hold: no entrance animation is left, and the buttons are in the same place on two
 * frames running. The second is not a luxury: WebKit on CI's Linux calls an animation finished up to
 * a frame before the button is drawn in its place, and a frame there can be long (seen 1 to 14 px short).
 */
export async function menuReady(page: Page): Promise<void> {
  await expect(page.locator('#menu')).toBeVisible();
  await expect.poll(() => page.evaluate(() => new Promise<boolean>((resolve) => {
    const over = () => [...document.querySelectorAll('#menu, #menu *')]
      .every((e) => e.getAnimations().every((a) => a.effect?.getComputedTiming().iterations === Infinity || a.playState === 'finished'));
    const places = () => [...document.querySelectorAll('#menu [data-act]')].map((e) => { const r = e.getBoundingClientRect(); return `${r.left},${r.top}`; }).join(' ');
    if (!over()) { resolve(false); return; }
    requestAnimationFrame(() => { const then = places(); requestAnimationFrame(() => { resolve(over() && places() === then); }); });
  })), { intervals: [100] }).toBe(true);
}

/** A `data-act` control inside one section. Hidden sections keep their old markup, so always scope. */
export function act(page: Page, section: string, name: string, value?: string): Locator {
  return page.locator(`#${section} [data-act="${name}"]${value === undefined ? '' : `[data-v="${value}"]`}`);
}

export const SETTINGS_TABS = ['gameplay', 'camera', 'controls', 'interface'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** Open Settings from the main menu or from the pause overlay, on the given tab. */
export async function openSettings(page: Page, tab: SettingsTab = 'gameplay'): Promise<void> {
  const fromPause = await act(page, 'overlay', 'settings').count();
  if (!fromPause) await menuReady(page);
  await act(page, fromPause ? 'overlay' : 'menu', 'settings').click();
  await selectSettingsTab(page, tab);
}
export async function selectSettingsTab(page: Page, tab: SettingsTab): Promise<void> {
  const btn = act(page, 'overlay', 'set-tab', tab);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-selected', 'true');
}
/** Close every open overlay with its own back button. */
export async function closeOverlays(page: Page): Promise<void> {
  const overlay = page.locator('#overlay');
  while (await overlay.isVisible()) {
    await page.locator('#overlay [data-act="close"]').first().click();
    await frames(page);
  }
}

/** The label shown for an action's controller binding in Settings › Controls. */
export function padBindingLabel(page: Page, action: string): Locator {
  return page.locator('#overlay .slot', { has: page.locator(`[data-act="bind-pad"][data-v="${action}"]`) }).locator('.kbd');
}
export function keyBindingLabel(page: Page, action: string): Locator {
  return page.locator('#overlay .slot', { has: page.locator(`[data-act="bind-key"][data-v="${action}"]`) }).locator('.kbd');
}

/**
 * The window loses focus. Synthetic: a headless page cannot be defocused by the OS, so the
 * event the app listens for is dispatched directly.
 */
export async function blurWindow(page: Page): Promise<void> {
  await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
  await frames(page);
}
/** The tab is hidden or shown again. Synthetic, for the same reason as `blurWindow`. */
export async function setTabHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await frames(page);
}

/** Wait until an element's text stops changing (two samples `n` frames apart are equal). */
export async function expectSettled(page: Page, selector: string, n = 10): Promise<void> {
  await expect(async () => {
    const [a, b] = await sampleText(page, selector, n);
    expect(b).toBe(a);
  }).toPass({ timeout: 15_000 });
}

/** Text of an element now and after `n` more frames, to prove a value is frozen or moving. */
export async function sampleText(page: Page, selector: string, n = 20): Promise<[string, string]> {
  const read = () => page.locator(selector).innerText();
  const a = await read();
  await frames(page, n);
  return [a, await read()];
}

/** Free practice from the main menu. */
export async function startPractice(page: Page): Promise<void> {
  await menuReady(page);
  await act(page, 'menu', 'practice').click();
  await expect(page.locator('#practice .panel')).toBeVisible();
  await expect(page.locator('#padpanel .pad')).toBeVisible();
}

/** Pick a fixed timer in Settings › Gameplay (2 s is the shortest), from the main menu. */
export async function setTimer(page: Page, seconds: 2 | 2.5 | 3 | 4 | 5 | 6): Promise<void> {
  await menuReady(page);
  await act(page, 'menu', 'settings').click();
  await act(page, 'overlay', 'set-timer', String(seconds)).click();
  await expect(act(page, 'overlay', 'set-timer', String(seconds))).toHaveAttribute('aria-pressed', 'true');
  await act(page, 'overlay', 'close').click();
  await expect(page.locator('#overlay')).toBeHidden();
}
export const setShortTimer = (page: Page) => setTimer(page, 2);

/** Start a ten-round match from the main menu. */
export async function startMatch(page: Page): Promise<void> {
  await menuReady(page);
  await act(page, 'menu', 'start').click();
  await expect(page.locator('#hud .hud-top')).toBeVisible();
  await expect(page.locator('#h-round')).toHaveText('1/10');
}

/** Open Rings setup, optionally pick a map, and launch. */
export async function startRings(page: Page, map?: string): Promise<void> {
  await menuReady(page);
  await act(page, 'menu', 'rings').click();
  if (map) {
    await act(page, 'overlay', 'rings-map', map).click();
    await expect(act(page, 'overlay', 'rings-map', map)).toHaveAttribute('aria-pressed', 'true');
  }
  await act(page, 'overlay', 'rings-go').click();
  await expect(page.locator('#overlay')).toBeHidden();
  await expect(page.locator('#hud .rings-hud-top')).toBeVisible();
  // A run starts by waiting until nothing is held, and that is checked once per frame: a control
  // pressed before the first frame would count as "still held from the menu" and be ignored.
  await frames(page, 3);
}

/**
 * The round's result card. A round lasts its timer plus 1.1 s of countdown in game time. The game
 * never advances more than 0.1 s per frame, so on a starved machine (software WebGL, several
 * browsers at once) game time runs slower than the wall clock: the wait is generous on purpose.
 */
export async function waitForResult(page: Page): Promise<void> {
  await expect(page.locator('#result .card')).toBeVisible({ timeout: 60_000 });
}

/**
 * Click a result-card button until it takes. "Next" and "Retry" are ignored during the first
 * 0.8 s the card is up, so one click is not enough. The waits are long
 * because that is game time: with software WebGL on a CI runner it runs well behind the clock.
 */
export async function clickUntilResultCloses(page: Page, name: 'next' | 'retry'): Promise<void> {
  await expect(async () => {
    await page.locator(`#result [data-act="${name}"]`).first().click({ timeout: 3000 });
    await expect(page.locator('#result .card')).toBeHidden({ timeout: 1000 });
  }).toPass({ timeout: 60_000 });
}
