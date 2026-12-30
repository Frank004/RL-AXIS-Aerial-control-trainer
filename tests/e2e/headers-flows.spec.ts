import { readFile } from 'node:fs/promises';
import { test, expect } from './headers-fixtures.ts';
import { act, openApp, selectSettingsTab, setShortTimer, startMatch, startPractice, startRings, waitForResult } from '../helpers/app.ts';
import { BTN, frames } from '../helpers/gamepad.ts';
import { en, es } from '../helpers/i18n.ts';
import type { Key } from '../helpers/i18n.ts';

/**
 * The legitimate flows, served with exactly the headers of vercel.json. The `csp` fixture fails any
 * test in which the browser reports a policy violation, as an event or on the console. Each test
 * also checks that the resource the flow needs really arrived: a blocked font, image or style
 * does not always raise an error the page can see.
 */
const MAPS = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'gauntlet'] as const;
/** The Gauntlet is hand-built and short; the other maps have 20 generated levels. */
const levelsOf = (map: string) => (map === 'gauntlet' ? 3 : 20);
const FAMILIES = ['Saira Condensed', 'IBM Plex Sans', 'IBM Plex Mono'];

test.describe('flows under the production headers', () => {
  test('boot: script, stylesheet, both models and the fonts load; the menu is usable', async ({ page }) => {
    const models: Record<string, number> = {};
    page.on('response', (r) => { const m = /\/models\/(\w+)\.glb$/.exec(new URL(r.url()).pathname); if (m) models[m[1]] = r.status(); });
    const doc = await page.goto('/');
    expect(doc!.headers()['content-security-policy'], 'this suite must run against the header server').toContain("frame-ancestors 'none'");
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#loading')).toBeHidden();
    await expect(page.locator('#menu h1.logo')).toHaveText(en('app.title'));
    await expect(act(page, 'menu', 'start')).toBeFocused();
    expect(models).toEqual({ rally: 200, box: 200 });

    // The stylesheet applied (the canvas fills the window only through it) and WebGL is alive.
    const scene = await page.evaluate(() => {
      const c = document.getElementById('scene') as HTMLCanvasElement;
      const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
      return { position: getComputedStyle(c).position, lost: gl ? gl.isContextLost() : true };
    });
    expect(scene).toEqual({ position: 'fixed', lost: false });

    // Fonts: every family the interface uses has a face that loaded, and none failed.
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return Array.from(document.fonts, (f) => ({ family: f.family.replace(/["']/g, ''), status: f.status }));
    });
    expect(fonts.filter((f) => f.status === 'error')).toEqual([]);
    for (const family of FAMILIES) expect(fonts.filter((f) => f.family === family && f.status === 'loaded').length, `${family} loaded`).toBeGreaterThan(0);
  });

  test('settings: the three tabs, the spacing classes apply, language switches both ways', async ({ page, pad }) => {
    await openApp(page);
    await pad.connect();
    await act(page, 'menu', 'settings').click();
    const marginTop = (name: string) => page.locator('#overlay .row', { has: page.locator(`[data-act="${name}"]`) }).evaluate((el) => getComputedStyle(el).marginTop);

    await selectSettingsTab(page, 'gameplay');
    // These were `style="…"` attributes in the templates and are classes of style.css now (.mt-8, .span-all):
    // the policy allows no style attribute, and Firefox would drop one. No element carries a style attribute it was parsed with.
    expect(await marginTop('reset-stats')).toBe('8px');
    await selectSettingsTab(page, 'controls');
    await expect(page.locator('#overlay .bindrow [data-act="bind-pad"]').first()).toBeVisible();
    expect(await marginTop('reset-profile')).toBe('8px');
    expect(await page.locator('#overlay .row.mt-8[style]').count()).toBe(0);

    // A duplicate binding shows its warning across the whole row of the bindings grid.
    await act(page, 'overlay', 'bind-pad', 'boost').click();
    await expect(page.locator('#cap-status')).toHaveText(en('set.capture.press'));
    await pad.tap(BTN.X); // already roll left
    const warnings = page.locator('#overlay .bindrow .msg.warn');
    await expect(warnings).toHaveCount(2);
    const span = await warnings.first().evaluate((el) => {
      const row = el.parentElement!, cs = getComputedStyle(el), rs = getComputedStyle(row);
      return {
        start: cs.gridColumnStart, end: cs.gridColumnEnd, inline: el.hasAttribute('style'),
        fillsRow: Math.abs(el.getBoundingClientRect().width - (row.clientWidth - parseFloat(rs.paddingLeft) - parseFloat(rs.paddingRight))) < 1,
        widerThanACell: el.getBoundingClientRect().width > row.querySelector('.slot')!.getBoundingClientRect().width + 1,
      };
    });
    expect(span).toEqual({ start: '1', end: '-1', inline: false, fillsRow: true, widerThanACell: true });
    await act(page, 'overlay', 'reset-profile').click();
    await expect(warnings).toHaveCount(0);
    await pad.disconnect();
    await selectSettingsTab(page, 'interface');

    await act(page, 'overlay', 'lang').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.locator('#overlay h2')).toHaveText(es('set.title'));
    await act(page, 'overlay', 'close').click();
    await expect(act(page, 'menu', 'practice')).toHaveText(es('menu.practice'));
    await page.reload(); // the saved language is read again under the policy
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await act(page, 'menu', 'settings').click();
    await selectSettingsTab(page, 'interface');
    await act(page, 'overlay', 'lang').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#overlay h2')).toHaveText(en('set.title'));
  });

  test('practice: flies, and the calibration recording downloads as JSON', async ({ page }) => {
    await openApp(page);
    await startPractice(page);
    await expect(page.locator('#p-err')).toHaveText(/^\d+\.\d°$/);
    // The pose list fills the panel through the class .w-full (it was `style="width:100%"`): a <select> is as
    // wide as its longest option otherwise, and `select { width: auto }` in style.css would leave it so.
    const lib = await page.locator('#p-lib').evaluate((el) => {
      const panel = el.parentElement!, ps = getComputedStyle(panel);
      const inner = panel.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight);
      const sheetWidth = Array.from(document.styleSheets).flatMap((s) => Array.from(s.cssRules)).find((r) => (r as CSSStyleRule).selectorText === '.w-full') as CSSStyleRule | undefined;
      return { fills: Math.abs((el as HTMLElement).offsetWidth - inner) <= 1, rule: sheetWidth?.style.width, inline: el.hasAttribute('style'), hasClass: el.classList.contains('w-full') };
    });
    expect(lib).toEqual({ fills: true, rule: '100%', inline: false, hasClass: true });
    await page.keyboard.down('KeyW');
    await frames(page, 10);
    await page.keyboard.up('KeyW');

    const rec = page.locator('#p-cal');
    await rec.click();
    await expect(rec).toHaveText(en('prac.recStop'));
    await frames(page, 10);
    // The export is a Blob behind an <a download>: a blob: URL the page makes, then a download.
    const [download] = await Promise.all([page.waitForEvent('download'), rec.click()]);
    expect(download.suggestedFilename()).toMatch(/^axis-calibration-.+\.json$/);
    const data = JSON.parse(await readFile(await download.path(), 'utf8')) as { kind?: unknown; samples?: unknown };
    expect(data.kind).toBe('axis-calibration');
    expect(Array.isArray(data.samples)).toBe(true);
    await expect(rec).toHaveText(en('prac.rec'));
  });

  test('match: a round runs to its result card', async ({ page }) => {
    await openApp(page);
    await setShortTimer(page);
    await startMatch(page);
    await expect(page.locator('#padpanel .pad')).toBeVisible();
    await waitForResult(page);
    await expect(page.locator('#result .card .verdict')).toHaveText(new RegExp(`^(${en('res.hit')}|${en('res.miss')})$`));
    await expect(page.locator('#h-round')).toHaveText('1/10');
  });

  test('endless starts; ball touches load both flag skins and start', async ({ page }) => {
    await openApp(page);
    await act(page, 'menu', 'endless').click();
    await expect(page.locator('#hud .hud-top')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
    await act(page, 'overlay', 'menu').click();
    await expect(page.locator('#menu')).toBeVisible();

    // The skin tiles draw every ball: the two flags are the only images the 3D scene fetches, and only here.
    const flags = Promise.all(['pr', 'us'].map((f) => page.waitForResponse((r) => new URL(r.url()).pathname === `/flags/${f}.svg`)));
    await act(page, 'menu', 'touch').click();
    expect((await flags).map((r) => r.status())).toEqual([200, 200]);
    for (const skin of ['pr', 'us']) {
      await act(page, 'overlay', 'set-skin', skin).click();
      await expect(act(page, 'overlay', 'set-skin', skin)).toHaveAttribute('aria-pressed', 'true');
    }
    await frames(page, 5);
    // The summary line keeps its gap above through the class .mt-14 (it was `style="margin-top:14px"`).
    const using = page.locator('#overlay .card p.msg.mt-14');
    await expect(using).toHaveCount(1);
    expect(await using.evaluate((el) => ({ marginTop: getComputedStyle(el).marginTop, inline: el.hasAttribute('style') }))).toEqual({ marginTop: '14px', inline: false });
    await act(page, 'overlay', 'touch-go').click();
    await expect(page.locator('#overlay')).toBeHidden();
    await expect(page.locator('#h-balltag')).toBeVisible();
  });

  test('rings: the seven map pictures load and a run starts on every map', async ({ page }) => {
    test.setTimeout(240_000); // seven worlds built one after another, in software WebGL
    await openApp(page);
    await act(page, 'menu', 'rings').click();
    const shots = page.locator('#overlay [data-act="rings-map"] img');
    await expect(shots).toHaveCount(7);
    await expect(async () => {
      expect(await shots.evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toEqual([true, true, true, true, true, true, true]);
    }).toPass();
    // The accent colour is set from code (style.setProperty), which no style directive restricts.
    expect(await act(page, 'overlay', 'rings-map', 'beach').evaluate((el) => el.style.getPropertyValue('--map-accent'))).not.toBe('');
    await act(page, 'overlay', 'close').click();
    await expect(page.locator('#overlay')).toBeHidden();

    for (const map of MAPS) {
      await startRings(page, map);
      await expect(page.locator('#hud .rings-clock label')).toHaveText(`${en(`rings.map.${map}` as Key)} · ${en('rings.mode.normal')}`);
      await expect(page.locator('#r-level')).toHaveText(`1/${levelsOf(map)}`);
      await expect(page.locator('#r-banner')).toHaveAttribute('data-kind', 'ready');
      await page.keyboard.press('Escape');
      await expect(page.locator('#overlay h2')).toHaveText(en('pause.title'));
      await act(page, 'overlay', 'menu').click();
      await expect(page.locator('#menu')).toBeVisible();
    }
  });

  test('car selection: both models can be chosen and flown', async ({ page }) => {
    await openApp(page);
    for (const car of ['box', 'rally'] as const) {
      await act(page, 'menu', 'cars').click();
      await expect(page.locator('#overlay [data-car]')).toHaveCount(2);
      await act(page, 'overlay', 'set-car', car).click();
      await expect(act(page, 'overlay', 'set-car', car)).toHaveClass(/\bsel\b/);
      await act(page, 'overlay', 'close').click();
      await expect(act(page, 'menu', 'cars').locator('.val')).toHaveText(en(`car.${car}` as Key));
      await startPractice(page);
      await expect(page.locator('#p-err')).toHaveText(/^\d+\.\d°$/);
      await act(page, 'practice', 'menu').click();
      await expect(page.locator('#menu')).toBeVisible();
    }
  });

  test('credits: outside links open in a new tab without an opener', async ({ page }) => {
    await openApp(page);
    await act(page, 'menu', 'credits').click();
    const links = page.locator('#overlay a.link');
    await expect(links).toHaveCount(4);
    expect(await links.evaluateAll((as) => as.map((a) => `${a.getAttribute('target')} ${a.getAttribute('rel')}`))).toEqual(Array.from({ length: 4 }, () => '_blank noopener'));
  });
});
