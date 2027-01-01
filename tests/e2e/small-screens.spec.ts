import { test, expect } from '../helpers/fixtures.ts';
import type { Page } from '@playwright/test';
import { act, openApp, openSettings, selectSettingsTab, setShortTimer, startMatch, startRings, waitForResult } from '../helpers/app.ts';
import { BTN, frames } from '../helpers/gamepad.ts';
import { en } from '../helpers/i18n.ts';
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
/** The HUD comes in piece by piece, each one dropping into place: wait until every piece has landed before measuring it. */
async function hudSettled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#hud *')]
    .every((e) => e.getAnimations().every((a) => a.effect?.getComputedTiming().iterations === Infinity || a.playState === 'finished')))).toBe(true);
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
      await hudSettled(page);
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
      await hudSettled(page);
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

/** Is the control that has the focus in sight: inside the window, and the thing a tap on it would hit? */
function focusInSight(page: Page): Promise<string> {
  return page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body) return 'nothing has the focus';
    const r = a.getBoundingClientRect();
    const name = a.dataset.act ? `${a.dataset.act}${a.dataset.v ? `=${a.dataset.v}` : ''}` : (a.dataset.in ?? a.tagName);
    if (r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) return `${name} is outside the window`;
    for (const [x, y] of [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 3, r.top + 3], [r.right - 3, r.bottom - 3]]) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === a || a.contains(hit) || (hit instanceof HTMLLabelElement && hit.htmlFor === a.id))) return `${name} is under ${hit ? hit.tagName.toLowerCase() : 'nothing'}`;
    }
    return '';
  });
}
const focusedAct = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a?.dataset.act ? `${a.dataset.act}${a.dataset.v ? `=${a.dataset.v}` : ''}` : (a?.dataset.in ?? a?.tagName ?? ''); });

test.describe('sizes between the usual ones', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  for (const viewport of [{ width: 600, height: 960 }, { width: 640, height: 960 }, { width: 700, height: 1000 }, { width: 744, height: 1133 }, { width: 320, height: 568 }]) {
    test.describe(`${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });
      test('the Rings setup: every map shows its whole name', async ({ page }) => {
        await act(page, 'menu', 'rings').click();
        await expect(page.locator('#overlay .rings-map-head')).toHaveCount(RINGS_MAPS.length);
        const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#overlay .rings-map-head')].filter((h) => {
          const r = h.getBoundingClientRect(), card = h.closest('button')!.getBoundingClientRect();
          return h.scrollWidth > h.clientWidth + 1 || r.left < card.left || r.right > card.right + 0.5;
        }).map((h) => h.textContent));
        expect(cut).toEqual([]);
        expect(await unreachable(page, 'overlay')).toEqual([]);
      });
    });
  }

  test.describe('320x568, the narrowest phone', () => {
    test.use({ viewport: { width: 320, height: 568 } });
    test('Settings does not scroll sideways, and no word of a binding is broken in two', async ({ page }) => {
      await openSettings(page, 'controls');
      for (const tab of ['gameplay', 'camera', 'controls', 'interface'] as const) {
        await act(page, 'overlay', 'set-tab', tab).click();
        expect(await page.evaluate(() => { const c = document.querySelector('#overlay .card')!; return c.scrollWidth - c.clientWidth; }), `Settings › ${tab}`).toBeLessThanOrEqual(1);
      }
      await act(page, 'overlay', 'set-tab', 'controls').click();
      const broken = await page.evaluate(() => {
        const out: string[] = [];
        for (const k of document.querySelectorAll('#overlay .bind-btn .kbd')) for (const n of k.childNodes) {
          if (n.nodeType !== 3) continue;
          for (const m of (n.textContent ?? '').matchAll(/[\p{L}\p{N}]{3,}/gu)) {
            const range = document.createRange(); range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
            if (new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size > 1) out.push(m[0]);
          }
        }
        return out;
      });
      expect(broken).toEqual([]);
    });
  });

  test.describe('a phone with no controller and no keyboard', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
    test('a tap on a binding starts the wait, and a tap anywhere ends it: the page is never stuck', async ({ page }) => {
      await openSettings(page, 'controls');
      const status = page.locator('#cap-status');
      for (const slot of ['bind-pad', 'bind-key'] as const) {
        await act(page, 'overlay', slot, 'boost').tap();
        await expect(status).toHaveClass(/\bwarn\b/);
        await expect(status).toContainText(en('set.capture.cancel'));
        await status.tap();
        await expect(status).not.toHaveClass(/\bwarn\b/);
        await expect(status).toHaveText(en('set.keys'));
      }
      // the tap that ends the wait does nothing else; the next one works
      await act(page, 'overlay', 'bind-pad', 'boost').tap();
      await page.locator('#overlay [data-act="close"]').tap();
      await expect(page.locator('#overlay')).toBeVisible();
      await page.locator('#overlay [data-act="close"]').tap();
      await expect(page.locator('#overlay')).toBeHidden();
    });
  });

  test.describe('in play', () => {
    for (const viewport of [{ width: 1101, height: 700 }, { width: 1112, height: 834 }, { width: 1116, height: 834 }, { width: 932, height: 430 }]) {
      test.describe(`${viewport.width}x${viewport.height}`, () => {
        test.use({ viewport });
        test('ball touches in Spanish, the longest counters: pause stays inside the window and nothing overlaps', async ({ page }) => {
          await openSettings(page, 'interface');
          await act(page, 'overlay', 'lang').click();
          await expect(page.locator('html')).toHaveAttribute('lang', 'es');
          await page.locator('#overlay [data-act="close"]').click();
          await act(page, 'menu', 'touch').click();
          await act(page, 'overlay', 'touch-go').click();
          await expect(page.locator('#hud .hud-top')).toBeVisible();
          await frames(page, 40);
          const hud = await boxes(page, '#hud .stat, #hud .clock > b, #hud .hud-btn, #padpanel .pad');
          expect(overlaps(hud)).toEqual([]);
          for (const b of hud) expect(inside(b, viewport.width, viewport.height), `${b.name} inside the window`).toBe(true);
        });
      });
    }

    for (const viewport of [{ width: 800, height: 600 }, { width: 720, height: 540 }, { width: 667, height: 375 }]) {
      test.describe(`${viewport.width}x${viewport.height}`, () => {
        test.use({ viewport });
        test('with the result card up, the pause button can still be pressed', async ({ page }) => {
          await setShortTimer(page);
          await startMatch(page);
          await waitForResult(page);
          const pause = act(page, 'hud', 'pause');
          expect(await pause.evaluate((el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && el.contains(hit); })).toBe(true);
          const card = (await boxes(page, '#result .card'))[0], btn = (await boxes(page, '#hud .hud-btn'))[0];
          expect(overlaps([card, btn])).toEqual([]);
          expect(inside(card, viewport.width, viewport.height)).toBe(true);
          await expect(act(page, 'result', 'next')).toBeVisible();
        });
      });
    }
  });
});

test.describe('windows that are wide and not tall', () => {
  test.beforeEach(async ({ page }) => { await openApp(page); });

  for (const viewport of [{ width: 1024, height: 600 }, { width: 960, height: 540 }, { width: 800, height: 600 }, { width: 1366, height: 650 }]) {
    test.describe(`${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });
      test('the main menu is whole: its title and its last line are in the window, or it scrolls to them', async ({ page }) => {
        const state = await page.evaluate(() => {
          const menu = document.getElementById('menu')!, col = menu.querySelector('.menu-col')!.getBoundingClientRect();
          const scrolls = /auto|scroll/.test(getComputedStyle(menu).overflowY);
          return { top: col.top + menu.scrollTop, fits: col.top >= -0.5 && col.bottom <= innerHeight + 0.5, scrolls };
        });
        expect(state.top).toBeGreaterThanOrEqual(-0.5); // nothing above the top, where no scrolling reaches
        expect(state.fits || state.scrolls).toBe(true);
      });
    });
  }

  for (const viewport of [{ width: 568, height: 320 }, { width: 667, height: 331 }, { width: 844, height: 340 }]) {
    test.describe(`${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });
      test('in a match the guide shows its three roll chips whole', async ({ page, pad }) => {
        await pad.connect();
        await startMatch(page);
        await expect(page.locator('#padpanel .chip')).toHaveCount(3);
        await frames(page, 30);
        await hudSettled(page);
        const cut = await page.evaluate(() => {
          const pad = document.querySelector('#padpanel .pad')!, box = pad.getBoundingClientRect();
          return [...pad.querySelectorAll('.chip, .text, .phase, canvas')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > Math.min(box.bottom, innerHeight) + 0.5 || r.top < box.top - 0.5; }).map((e) => e.className || e.tagName);
        });
        expect(cut).toEqual([]);
      });
    });
  }
});

test.describe('a controller in the menus', () => {
  test.beforeEach(async ({ page, pad }) => { await openApp(page); await pad.connect(); });

  test.describe('the stick calibrator', () => {
    test.use({ viewport: { width: 390, height: 844 } });
    test('while it is on screen the stick does not walk the menu, so it stays in sight to be watched', async ({ page, pad }) => {
      await openSettings(page, 'controls');
      for (let i = 0; i < 3 && (await focusedAct(page)) !== 'reset-profile'; i++) await pad.tap(BTN.UP);
      expect(await focusedAct(page)).toBe('reset-profile'); // the foot of the page: the calibrator is right over it
      const inSight = () => page.evaluate(() => { const r = document.querySelector('#overlay .stick-diag')!.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
      expect(await inSight()).toBe(true);
      for (const [axis, value] of [[1, -1], [1, 1], [0, -1], [0, 1]] as const) {
        await pad.setAxis(axis, value);
        await frames(page, 40); // well past the stick's repeat
        await pad.setAxis(axis, 0);
        await frames(page, 4);
      }
      expect(await focusedAct(page)).toBe('reset-profile');
      expect(await inSight()).toBe(true);
      await pad.tap(BTN.UP); // the D-pad still moves
      expect(await focusedAct(page)).not.toBe('reset-profile');
    });
  });

  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 768, height: 1024 }]) {
    test.describe(`${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });
      test('Settings › Controls, bottom to top: the control in focus is never left under the header', async ({ page, pad }) => {
        await openSettings(page, 'controls');
        const stops = await page.locator('#overlay .tabpage').evaluate((p) => p.querySelectorAll('.field, .bindrow:not(.bindhead), .row').length);
        // From the tabs, up is the close button and then round to the last row.
        for (let i = 0; i < 3 && (await focusedAct(page)) !== 'reset-profile'; i++) await pad.tap(BTN.UP);
        expect(await focusedAct(page)).toBe('reset-profile');
        const hidden: string[] = [];
        for (let i = 0; i < stops + 4; i++) {
          const at = await focusInSight(page);
          if (at) hidden.push(at);
          if ((await focusedAct(page)).startsWith('set-tab')) break;
          await pad.tap(BTN.UP);
        }
        expect(hidden).toEqual([]);
        expect(await focusedAct(page)).toMatch(/^set-tab/);
      });
    });
  }

  test.describe('the bindings', () => {
    test.use({ viewport: { width: 390, height: 844 } });
    test('are a table: down from a keyboard slot stays in the keyboard column', async ({ page, pad }) => {
      await openSettings(page, 'controls');
      await act(page, 'overlay', 'bind-key', 'boost').focus();
      await pad.tap(BTN.DOWN);
      expect(await focusedAct(page)).toMatch(/^bind-key=/);
      await pad.tap(BTN.RIGHT);
      expect(await focusedAct(page)).toMatch(/^clear-key=/);
      await pad.tap(BTN.UP);
      expect(await focusedAct(page)).toBe('clear-key=boost');
    });
  });

  test.describe('the Rings page in two columns', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test('up and down stay in their column; left and right cross to the other one', async ({ page, pad }) => {
      await act(page, 'menu', 'rings').click();
      await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
      const last = RINGS_MAPS[RINGS_MAPS.length - 1];
      await act(page, 'overlay', 'rings-map', last).focus();
      await pad.tap(BTN.DOWN); // under the last map is the launch bar, not the top of the other column
      await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
      await pad.tap(BTN.UP); // Play is on the right: over it are the options
      await expect(act(page, 'overlay', 'rings-boost')).toBeFocused();
      await pad.tap(BTN.DOWN);
      await pad.tap(BTN.LEFT); // the launch bar as it is seen: Controls on the left of Play
      await expect(act(page, 'overlay', 'rings-controls')).toBeFocused();
      await pad.tap(BTN.UP); // over it are the maps: the chosen one
      await expect(act(page, 'overlay', 'rings-map', RINGS_MAPS[0])).toBeFocused();
      await act(page, 'overlay', 'rings-map', RINGS_MAPS[2]).focus();
      await pad.tap(BTN.RIGHT); // the end of the line of maps: the option beside it
      await expect(act(page, 'overlay', 'rings-route', 'course')).toBeFocused();
      await pad.tap(BTN.LEFT);
      await expect(act(page, 'overlay', 'rings-map', RINGS_MAPS[2])).toBeFocused();
      await pad.tap(BTN.A); // and what is in focus is what A chooses
      await expect(act(page, 'overlay', 'rings-map', RINGS_MAPS[2])).toHaveAttribute('aria-pressed', 'true');
      await pad.tap(BTN.B);
      await expect(page.locator('#overlay')).toBeHidden();
    });
  });

  test.describe('Endless on an upright tablet', () => {
    test.use({ viewport: { width: 768, height: 1024 } });
    test('up from Play passes no line of the page: Boost, then the route', async ({ page, pad }) => {
      await act(page, 'menu', 'rings').click();
      await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
      await act(page, 'overlay', 'rings-route', 'endless').click();
      await act(page, 'overlay', 'rings-go').focus();
      await pad.tap(BTN.UP);
      await expect(act(page, 'overlay', 'rings-boost')).toBeFocused();
      await pad.tap(BTN.UP);
      expect(await focusedAct(page)).toBe('rings-route=endless');
    });
  });

  test.describe('Endless on a wide window', () => {
    test.use({ viewport: { width: 1280, height: 800 } });
    test('up from Play stays in the pane of the options, short as it is: Boost, then the route', async ({ page, pad }) => {
      await act(page, 'menu', 'rings').click();
      await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
      await act(page, 'overlay', 'rings-route', 'endless').click();
      await act(page, 'overlay', 'rings-go').focus();
      await pad.tap(BTN.UP);
      await expect(act(page, 'overlay', 'rings-boost')).toBeFocused();
      await pad.tap(BTN.UP);
      expect(await focusedAct(page)).toBe('rings-route=endless');
    });
  });

  test.describe('a phone on its side', () => {
    test.use({ viewport: { width: 568, height: 320 } });
    test('left of Back there is nothing: focus stays, it does not cross to Start', async ({ page, pad }) => {
      await act(page, 'menu', 'touch').click();
      await expect(act(page, 'overlay', 'touch-go')).toBeFocused();
      await act(page, 'overlay', 'close').focus();
      await pad.tap(BTN.LEFT);
      await expect(act(page, 'overlay', 'close')).toBeFocused();
      await act(page, 'overlay', 'touch-go').focus();
      await pad.tap(BTN.RIGHT);
      await expect(act(page, 'overlay', 'touch-go')).toBeFocused();
    });

    test('the bar that stays on top of Settings is one line: Back and the four tabs', async ({ page }) => {
      await openSettings(page, 'controls');
      const mids = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#overlay .card header button')].map((b) => { const r = b.getBoundingClientRect(); return (r.top + r.bottom) / 2; }));
      expect(mids).toHaveLength(5);
      expect(Math.max(...mids) - Math.min(...mids)).toBeLessThanOrEqual(2);
      expect(await page.evaluate(() => document.querySelector('#overlay .card header')!.getBoundingClientRect().height)).toBeLessThanOrEqual(72);
      const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#overlay .card header .tab')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
      expect(cut).toEqual([]);
    });

    test('the bar of Settings is one row for the controller: Back is beside the tabs, and down from Back goes to the page', async ({ page, pad }) => {
      await openSettings(page, 'gameplay');
      await act(page, 'overlay', 'close').focus();
      await pad.tap(BTN.RIGHT);
      expect(await focusedAct(page)).toBe('set-tab=gameplay');
      await pad.tap(BTN.LEFT);
      expect(await focusedAct(page)).toBe('close');
      await pad.tap(BTN.DOWN);
      const under = await focusedAct(page);
      expect(under).not.toMatch(/^(set-tab|close)/);
      expect(await page.evaluate(() => !!document.activeElement?.closest('.tabpage')), 'down from Back lands in the page').toBe(true);
      await pad.tap(BTN.UP);
      expect(await focusedAct(page)).toBe('set-tab=gameplay'); // up into the bar: the tab that is open
      await act(page, 'overlay', 'set-tab', 'camera').focus();
      await pad.tap(BTN.LEFT);
      expect(await focusedAct(page)).toBe('set-tab=gameplay'); // the tab beside it, not the far end
    });

    test('free practice: Capture keeps the focus when it is pressed, so the next press goes on from it', async ({ page, pad }) => {
      await act(page, 'menu', 'practice').click();
      await expect(page.locator('#practice .panel')).toBeVisible();
      await act(page, 'practice', 'p-capture').focus();
      await pad.tap(BTN.A);
      await expect(act(page, 'practice', 'p-capture')).toBeFocused();
      await pad.tap(BTN.DOWN);
      await expect(act(page, 'practice', 'p-reset')).toBeFocused();
    });

    test('the result card shows its three buttons at rest, and the review all of itself', async ({ page }) => {
      await setShortTimer(page);
      await startMatch(page);
      await waitForResult(page);
      await frames(page, 40);
      const seen = (sel: string) => page.evaluate((s) => [...document.querySelectorAll<HTMLElement>(s)].filter((e) => e.getClientRects().length).map((e) => {
        const r = e.getBoundingClientRect();
        return { name: e.dataset.act ?? e.dataset.in ?? e.tagName, whole: r.top >= -0.5 && r.left >= -0.5 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5 };
      }), sel);
      const card = await seen('#result .card button');
      expect(card.map((b) => b.name).sort()).toEqual(['next', 'retry', 'review']);
      expect(card.filter((b) => !b.whole)).toEqual([]);
      expect(await page.evaluate(() => { const v = document.querySelector('#result .verdict')!; return v.getClientRects().length; }), 'the verdict is one line').toBe(1);
      await act(page, 'result', 'review').click();
      await expect(page.locator('#review')).toBeVisible();
      await frames(page, 10);
      expect((await seen('#review button, #review input, #review select')).filter((b) => !b.whole)).toEqual([]);
      expect(await page.evaluate(() => { const r = document.getElementById('review')!; return r.scrollHeight - r.clientHeight; })).toBeLessThanOrEqual(1);
      const views = await page.evaluate(() => [...document.querySelectorAll('#review .rev-col .vp')].map((e) => e.getBoundingClientRect().height));
      for (const h of views) expect(h).toBeGreaterThanOrEqual(78);
    });
  });

  for (const viewport of [{ width: 320, height: 568 }, { width: 360, height: 640 }, { width: 412, height: 915 }]) {
    test.describe(`an Endless run on an upright phone, ${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });
      test('the longest level name (Intermedio) stays clear of the lives beside it', async ({ page }) => {
        await openSettings(page, 'gameplay');
        await act(page, 'overlay', 'set-level', 'medium').click();
        await selectSettingsTab(page, 'interface');
        await act(page, 'overlay', 'lang').click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'es');
        await page.locator('#overlay [data-act="close"]').click();
        await act(page, 'menu', 'endless').click();
        await expect(page.locator('#hud .hud-top')).toBeVisible();
        await hudSettled(page);
        await expect(page.locator('#h-level')).toHaveText('Intermedio');
        const words = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#hud .hud-top .stat b')].filter((e) => e.getClientRects().length && e.textContent).map((e) => {
          const r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect();
          return { name: e.id, left: q.left, top: q.top, right: q.right, bottom: q.bottom };
        }));
        expect(words.map((w) => w.name)).toContain('h-lives');
        expect(overlaps(words)).toEqual([]);
        const level = words.find((w) => w.name === 'h-level')!, lives = words.find((w) => w.name === 'h-lives')!;
        expect(lives.left - level.right, 'a gap between the level and the lives').toBeGreaterThanOrEqual(3);
      });
    });
  }

  for (const viewport of [{ width: 440, height: 956 }, { width: 468, height: 900 }, { width: 320, height: 568 }]) {
    test.describe(`the stick calibrator on an upright phone, ${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });
      test('every reading is on one line and inside its frame, with the stick pushed to the corner', async ({ page, pad }) => {
        await openSettings(page, 'controls');
        await pad.setAxis(0, -1); await pad.setAxis(1, -1);
        await frames(page, 6);
        const bad = await page.evaluate(() => {
          const frame = document.querySelector('#overlay .stick-diag')!.getBoundingClientRect();
          return [...document.querySelectorAll<HTMLElement>('#overlay .stick-diag dt, #overlay .stick-diag dd')].filter((e) => {
            const r = document.createRange(); r.selectNodeContents(e);
            const lines = new Set([...r.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top / 8))).size;
            const q = r.getBoundingClientRect();
            return lines > 1 || q.right > frame.right || q.left < frame.left;
          }).map((e) => e.textContent);
        });
        await pad.setAxis(0, 0); await pad.setAxis(1, 0);
        expect(bad).toEqual([]);
      });
    });
  }

  test.describe('the Rings page in the narrowest window that shows it in two columns', () => {
    test.use({ viewport: { width: 600, height: 521 } });
    test('no word of a map card runs past the card', async ({ page }) => {
      await act(page, 'menu', 'rings').click();
      await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
      const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#overlay .rings-map-btn')].flatMap((card) => {
        const c = card.getBoundingClientRect();
        return [...card.querySelectorAll<HTMLElement>('.rings-map-head, .rings-map-count')].filter((e) => e.getClientRects().length > 0).filter((e) => {
          const r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect();
          return q.right > c.right + 0.5 || q.left < c.left - 0.5;
        }).map((e) => e.textContent);
      }));
      expect(cut).toEqual([]);
      await expect(page.locator('#overlay .rings-map-detail-count')).toBeVisible(); // how many rings and levels: said once, under the maps
    });
  });

  test.describe('the Rings page in a window between a phone and a tablet', () => {
    test.use({ viewport: { width: 800, height: 600 } });
    test('the maps and the options sit side by side, so Play is not a screen away from the options', async ({ page }) => {
      await act(page, 'menu', 'rings').click();
      await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
      const [map, route] = await page.evaluate(() => ['[data-act="rings-map"]', '[data-act="rings-route"]'].map((s) => { const r = document.querySelector(`#overlay ${s}`)!.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }));
      expect(route.left).toBeGreaterThan(map.right);
      expect(route.top).toBeLessThan(600);
    });
  });

  test.describe('the Rings page on an upright tablet', () => {
    test.use({ viewport: { width: 800, height: 1280 } });
    test('the options sit two by two: down goes to the one under, not the one beside', async ({ page, pad }) => {
      await act(page, 'menu', 'rings').click();
      await expect(act(page, 'overlay', 'rings-go')).toBeFocused(); // the page has opened and given its first focus
      await act(page, 'overlay', 'rings-route', 'course').focus();
      await pad.tap(BTN.DOWN);
      await expect(page.locator('#rings-lvl-btn')).toBeFocused();
      await pad.tap(BTN.DOWN);
      await expect(act(page, 'overlay', 'rings-go')).toBeFocused();
      await act(page, 'overlay', 'rings-route', 'endless').focus();
      await pad.tap(BTN.RIGHT);
      expect(await focusedAct(page)).toMatch(/^rings-mode=/);
      await pad.tap(BTN.DOWN);
      await expect(act(page, 'overlay', 'rings-boost')).toBeFocused();
    });
  });
});
