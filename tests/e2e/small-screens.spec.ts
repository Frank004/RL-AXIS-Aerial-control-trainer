import { test, expect } from '../helpers/fixtures.ts';
import type { Page } from '@playwright/test';
import { act, openApp, openSettings, startRings } from '../helpers/app.ts';
import { frames } from '../helpers/gamepad.ts';
import { RINGS_MAPS } from '../../src/core/rings/constants.ts';

/**
 * The rest of the suite runs in a 1280x800 window. These are the windows of a phone and a tablet,
 * upright and sideways, where the layout has the least room: what must hold there is measured,
 * not looked at.
 */
const SIZES = {
  'phone upright': { width: 360, height: 640 },
  'phone sideways': { width: 640, height: 360 },
  'tablet upright': { width: 768, height: 1024 },
  'tablet sideways': { width: 1024, height: 768 },
} as const;

interface Box { name: string; left: number; top: number; right: number; bottom: number }

/** The boxes of the elements a selector finds, shown ones only. */
function boxes(page: Page, selector: string): Promise<Box[]> {
  return page.evaluate((sel) => [...document.querySelectorAll<HTMLElement>(sel)]
    .filter((e) => e.getClientRects().length > 0 && !e.hidden)
    .map((e) => { const r = e.getBoundingClientRect(); return { name: e.dataset.act ?? e.id ?? e.className, left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }), selector);
}
const inside = (b: Box, w: number, h: number) => b.left >= -0.5 && b.top >= -0.5 && b.right <= w + 0.5 && b.bottom <= h + 0.5;
/** Pairs of boxes that share more than a hairline. */
function overlaps(list: Box[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 2 && h > 2) found.push(`${a.name} x ${b.name}`);
  }
  return found;
}
/** Each control of a section, brought into view: is it whole inside the window, and is it the thing a tap there would hit? */
function unreachable(page: Page, section: string): Promise<string[]> {
  return page.evaluate((id) => {
    const bad: string[] = [];
    const root = document.getElementById(id)!;
    for (const e of root.querySelectorAll<HTMLElement>('button, input, select, a')) {
      if (!e.getClientRects().length) continue;
      e.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = e.getBoundingClientRect();
      const name = e.dataset.act ? `${e.dataset.act}${e.dataset.v ? `=${e.dataset.v}` : ''}` : (e.dataset.in ?? e.tagName);
      if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) { bad.push(`${name} is outside the window`); continue; }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !(hit === e || e.contains(hit))) bad.push(`${name} is covered`);
      if (e instanceof HTMLButtonElement && e.scrollWidth > e.clientWidth + 1) bad.push(`${name} cuts its text`);
    }
    return bad;
  }, section);
}

for (const [name, viewport] of Object.entries(SIZES)) {
  test.describe(`small screens: ${name}`, () => {
    test.use({ viewport });
    test.beforeEach(async ({ page }) => { await openApp(page); });

    test('the Rings setup is a page of its own: it fills the window and every control in it can be reached', async ({ page }) => {
      await act(page, 'menu', 'rings').click();
      const setup = page.locator('#overlay .rings-screen');
      await expect(setup).toBeVisible();
      // The whole window, edge to edge: no card, no backdrop around it.
      const box = (await setup.boundingBox())!;
      expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, viewport.width, viewport.height]);
      await expect(page.locator('#overlay')).toHaveClass(/\bfull\b/);
      // Back and Play never scroll away.
      await expect(page.locator('#overlay .rings-top [data-act="close"]')).toBeInViewport({ ratio: 1 });
      await expect(act(page, 'overlay', 'rings-go')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#overlay [data-act="rings-map"]')).toHaveCount(RINGS_MAPS.length);
      expect(await unreachable(page, 'overlay')).toEqual([]);
      // Nothing scrolls sideways, and only the middle part scrolls at all.
      expect(await page.evaluate(() => { const s = document.querySelector('#overlay .rings-scroll')!; return s.scrollWidth <= s.clientWidth + 1; })).toBe(true);

      // With the level list open there is more than fits: the page scrolls, the list does not, and every level can be reached.
      await page.locator('#rings-lvl-btn').click();
      await expect(page.locator('#overlay [role="listbox"] [role="option"]')).toHaveCount(20);
      expect(await page.evaluate(() => { const l = document.querySelector('#overlay .rings-lvl-list')!; return l.scrollHeight <= l.clientHeight + 1; })).toBe(true);
      expect(await unreachable(page, 'overlay')).toEqual([]);
      await expect(page.locator('#overlay .rings-top [data-act="close"]')).toBeInViewport({ ratio: 1 });
      await expect(act(page, 'overlay', 'rings-go')).toBeInViewport({ ratio: 1 });

      // Choosing something redraws the page: it must stay where it was scrolled to.
      await act(page, 'overlay', 'rings-boost').scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => document.querySelector('#overlay .rings-scroll')!.scrollTop);
      await act(page, 'overlay', 'rings-boost').click();
      await expect(act(page, 'overlay', 'rings-boost')).toHaveAttribute('aria-checked', 'true');
      expect(await page.evaluate(() => document.querySelector('#overlay .rings-scroll')!.scrollTop)).toBe(before);

      // Back leaves the page and gives the menu back.
      await page.locator('#overlay .rings-top [data-act="close"]').click();
      await expect(page.locator('#overlay')).toBeHidden();
      await expect(page.locator('#overlay')).not.toHaveClass(/\bfull\b/);
      await expect(page.locator('#menu')).toBeVisible();
    });

    test('in play, the buttons of the HUD are whole, apart from one another and from the counters', async ({ page }) => {
      const HUD = '#hud .stat, #hud .clock > b, #hud .hud-btn, #hud .rings-boost-meter, #hud .banner, #hud .rings-title-pill, #hud .rings-flip-pill';
      // Rings: camera, reset, pause.
      await startRings(page);
      await frames(page, 30);
      const ringsButtons = await boxes(page, '#hud .hud-btn');
      expect(ringsButtons.map((b) => b.name)).toEqual(['rings-cam', 'rings-reset', 'pause']);
      // Where the buttons lose their word (a narrow or a short window) they are squares a finger finds: 44px a side.
      const compact = viewport.width <= 860 || viewport.height <= 520;
      for (const b of ringsButtons) {
        expect(inside(b, viewport.width, viewport.height), `${b.name} inside the window`).toBe(true);
        expect(b.right - b.left, `${b.name} wide enough`).toBeGreaterThanOrEqual(44);
        expect(b.bottom - b.top, `${b.name} tall enough`).toBeGreaterThanOrEqual(compact ? 44 : 28);
      }
      await expect(page.locator('#hud .hud-btn .hud-btn-text:visible')).toHaveCount(compact ? 0 : 3);
      const ringsHud = await boxes(page, HUD);
      expect(overlaps(ringsHud)).toEqual([]);
      for (const b of ringsHud) expect(inside(b, viewport.width, viewport.height), `${b.name} inside the window`).toBe(true);
      // Each button says what it is without its word: a drawing, and a name for a screen reader.
      for (const actName of ['rings-cam', 'rings-reset', 'pause']) {
        const btn = act(page, 'hud', actName);
        await expect(btn).toHaveAttribute('aria-label', /\S/);
        await expect(btn.locator('svg.ico:visible')).toHaveCount(1);
      }
      // The camera button changes its drawing with the camera.
      const cam = act(page, 'hud', 'rings-cam');
      await expect(cam).toHaveAttribute('data-cam', 'chase');
      await cam.click();
      await expect(cam).toHaveAttribute('data-cam', 'beacon');
      await expect(cam.locator('svg.ico:visible')).toHaveCount(1);
      await expect(cam.locator('svg.ico-cam-ring')).toBeVisible();

      await act(page, 'hud', 'pause').click();
      await act(page, 'overlay', 'menu').click();
      await expect(page.locator('#menu')).toBeVisible();

      // Ball touches: the run with the most counters on screen.
      await act(page, 'menu', 'touch').click();
      await act(page, 'overlay', 'touch-go').click();
      await expect(page.locator('#hud .hud-top')).toBeVisible();
      await frames(page, 30);
      const pauseBtn = (await boxes(page, '#hud .hud-btn'))[0];
      expect(pauseBtn.name).toBe('pause');
      expect(inside(pauseBtn, viewport.width, viewport.height)).toBe(true);
      const touchHud = await boxes(page, '#hud .stat, #hud .clock > b, #hud .hud-btn');
      expect(overlaps(touchHud)).toEqual([]);
      for (const b of touchHud) expect(inside(b, viewport.width, viewport.height), `${b.name} inside the window`).toBe(true);
      await act(page, 'hud', 'pause').click();
      await expect(page.locator('#overlay')).toBeVisible();
      expect(await unreachable(page, 'overlay')).toEqual([]);
    });

    test('Settings: every control can be reached, and the stick calibrator sits in the page under its heading', async ({ page }) => {
      await openSettings(page, 'controls');
      const cal = page.locator('#overlay .stick-diag');
      await cal.scrollIntoViewIfNeeded();
      const place = await cal.evaluate((el) => {
        const r = el.getBoundingClientRect(), card = el.closest('.card')!.getBoundingClientRect(), head = el.previousElementSibling!.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          position: getComputedStyle(el).position,
          insideCard: r.left >= card.left && r.right <= card.right,
          underHeading: head.bottom <= r.top + 1,
          onTop: !!hit && el.contains(hit),
        };
      });
      expect(place).toEqual({ position: 'static', insideCard: true, underHeading: true, onTop: true });
      // It scrolls with the page: at the top of the tab it is out of the way, not over the first rows.
      await page.locator('#overlay .card').evaluate((c) => { c.scrollTop = 0; });
      const first = page.locator('#overlay [data-in="prof"]').first();
      expect(await first.evaluate((el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return hit === el; })).toBe(true);

      for (const tab of ['gameplay', 'camera', 'controls', 'interface'] as const) {
        await act(page, 'overlay', 'set-tab', tab).click();
        await expect(act(page, 'overlay', 'set-tab', tab)).toHaveAttribute('aria-selected', 'true');
        expect(await unreachable(page, 'overlay'), `Settings › ${tab}`).toEqual([]);
        expect(await page.evaluate(() => { const c = document.querySelector('#overlay .card')!; return c.scrollWidth <= c.clientWidth + 1; }), `Settings › ${tab} does not scroll sideways`).toBe(true);
      }
      // A switch turns from its label as well as from its box.
      await act(page, 'overlay', 'set-tab', 'interface').click();
      const sound = page.locator('#overlay #set-sound');
      const was = await sound.isChecked();
      await page.locator('#overlay label[for="set-sound"]').click();
      expect(await sound.isChecked()).toBe(!was);
    });

    test('the main menu: every entry can be reached and none is cut', async ({ page }) => {
      expect(await unreachable(page, 'menu')).toEqual([]);
      const entries = await boxes(page, '#menu nav .btn');
      expect(entries).toHaveLength(7);
      expect(overlaps(entries)).toEqual([]);
      for (const b of entries) expect(b.bottom - b.top).toBeGreaterThanOrEqual(34);
    });
  });
}
