import { test as plain, expect as plainExpect, type Page } from '@playwright/test';
import { test, expect, CSP_CONSOLE } from './headers-fixtures.ts';
import { act, openApp, selectSettingsTab } from '../helpers/app.ts';
import { EMBED_ORIGIN } from './headers-env.ts';

/**
 * Controls. The flow tests pass when nothing is reported, so these prove the other half: the
 * policy is enforced by each browser, the detector sees a violation when there is one, and each
 * relaxation or permission in the header is the thing that makes the matching feature work.
 */

/** Serve the app document with one response header rewritten; everything else is untouched. */
async function rewriteHeader(page: Page, name: string, change: (value: string) => string): Promise<void> {
  await page.route((url) => url.pathname === '/', async (route) => {
    const response = await route.fetch();
    const headers = response.headers();
    plainExpect(headers[name], `${name} is sent by the header server`).toBeTruthy();
    await route.fulfill({ response, headers: { ...headers, [name]: change(headers[name]) } });
  });
}

test.describe('the policy is enforced and the detector sees it', () => {
  test.beforeEach(({ csp, guard }) => {
    csp.expected();
    guard.allow(CSP_CONSOLE);
  });

  test('an inline script and an inline <style> do not run or apply', async ({ page, csp }) => {
    await openApp(page);
    const result = await page.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.__axisInlineRan = true;';
      document.head.append(s);
      const st = document.createElement('style');
      st.textContent = '#menu { outline: 7px solid rgb(1, 2, 3) !important; }';
      document.head.append(st);
      return { ran: '__axisInlineRan' in window, outline: getComputedStyle(document.getElementById('menu')!).outlineWidth };
    });
    expect(result.ran).toBe(false);
    expect(result.outline).not.toBe('7px');
    await expect.poll(() => csp.events('script-src').length, 'the inline script is reported').toBeGreaterThan(0);
    await expect.poll(() => csp.events('style-src').length, 'the inline <style> is reported').toBeGreaterThan(0);
  });

  test('eval and new Function are refused', async ({ page, csp }) => {
    await openApp(page);
    // Called from a timer: code that Playwright evaluates directly runs with the debugger's rights, and Chromium lets it eval.
    const result = await page.evaluate(() => new Promise((done) => setTimeout(() => {
      const attempt = (run: () => unknown) => { try { run(); return 'ran'; } catch (e) { return (e as Error).name; } };
      // Looked up by name so that this file holds no literal eval call.
      const w = window as unknown as Record<string, (code: string) => unknown>;
      done({ viaEval: attempt(() => w['eval']('1 + 1')), viaFunction: attempt(() => (w['Function'] as unknown as (code: string) => () => unknown)('return 1')()) });
    }, 0)));
    expect(result).toEqual({ viaEval: 'EvalError', viaFunction: 'EvalError' });
    await expect.poll(() => csp.seen.filter((v) => v.startsWith('event: script-src') && v.includes('blocked=eval')).length, 'eval is reported').toBeGreaterThan(0);
  });

  test('an image and a script from another origin are blocked', async ({ page, csp }) => {
    await openApp(page);
    const result = await page.evaluate(async (other) => {
      const load = (el: HTMLImageElement | HTMLScriptElement, url: string) => new Promise<string>((done) => {
        el.addEventListener('load', () => done('loaded'));
        el.addEventListener('error', () => done('blocked'));
        el.src = url;
        if (el instanceof HTMLScriptElement) document.head.append(el);
      });
      return {
        image: await load(new Image(), `${other}/favicon.svg`),
        script: await load(document.createElement('script'), `${other}/embed/none.js`),
        sameOriginImage: await load(new Image(), '/favicon.svg'),
      };
    }, EMBED_ORIGIN);
    expect(result).toEqual({ image: 'blocked', script: 'blocked', sameOriginImage: 'loaded' });
    await expect.poll(() => csp.events('img-src').length, 'the image is reported').toBeGreaterThan(0);
    await expect.poll(() => csp.events('script-src').length, 'the script is reported').toBeGreaterThan(0);
  });

  test('a style attribute is refused and reported, while the same value set through the CSSOM applies', async ({ page, csp }) => {
    // The policy has no 'unsafe-inline' and no style-src-attr: a style attribute falls under style-src 'self'.
    // This is what a `style="…"` slipped back into a template would meet, and what the flow tests would then report.
    await openApp(page);
    await act(page, 'menu', 'settings').click();
    await selectSettingsTab(page, 'gameplay');
    const row = page.locator('#overlay .row', { has: page.locator('[data-act="reset-stats"]') });
    await expect(row).toHaveClass(/\bmt-8\b/);
    expect(await row.evaluate((el) => getComputedStyle(el).marginTop), 'the class of style.css gives the margin').toBe('8px');
    expect(csp.seen, 'nothing reported before the attribute is written').toEqual([]);

    const result = await row.evaluate((el) => {
      // As an attribute set by code: refused by every browser.
      el.setAttribute('style', 'margin-top: 31px');
      const asAttribute = getComputedStyle(el).marginTop;
      // As the app's own `html` does it: parsed inside a <template>, then cloned into the page.
      const tpl = document.createElement('template');
      tpl.innerHTML = '<p id="axis-style-probe" style="margin-top: 33px">x</p>';
      el.after(tpl.content.cloneNode(true));
      const parsed = document.getElementById('axis-style-probe')!;
      const asParsed = getComputedStyle(parsed).marginTop;
      parsed.remove();
      // Through the CSSOM, which the policy does not govern.
      el.style.marginTop = '37px';
      const asProperty = getComputedStyle(el).marginTop;
      el.style.marginTop = '';
      return { asAttribute, asParsed, asProperty, after: getComputedStyle(el).marginTop };
    });
    expect(result.asAttribute, 'setAttribute("style") does not apply').toBe('8px');
    expect(result.asProperty, 'el.style.marginTop applies').toBe('37px');
    expect(result.after).toBe('8px');
    await expect.poll(() => csp.events('style-src-attr').length, csp.seen.join('\n')).toBeGreaterThanOrEqual(2);
    // The parsed-then-cloned attribute is reported by every browser, but each engine decides differently whether
    // the style survives the clone (see docs/SECURITY_HEADERS.md): an engine quirk, recorded and not asserted.
    test.info().annotations.push({ type: 'style parsed in a <template> and cloned', description: result.asParsed === '33px' ? 'kept (reported)' : `dropped (${result.asParsed})` });
  });
});

// No fixtures on purpose: the shared ones replace navigator.getGamepads with a fake, and this is
// about the browser's own Gamepad API under the Permissions-Policy header. Nothing on screen is
// asserted, because a controller plugged into the machine would show up.
plain.describe('Permissions-Policy leaves the Gamepad API usable', () => {
  const readPads = (page: Page) => page.evaluate(() => {
    try { return { ok: true, slots: Array.from(navigator.getGamepads()).length >= 0 }; } catch (e) { return { ok: false, error: (e as Error).name }; }
  });

  plain('navigator.getGamepads() works under the production header', async ({ page, browserName }) => {
    const warnings: string[] = [];
    page.on('console', (m) => { if (/Permissions[- ]Policy|Feature[- ]Policy|Unrecognized feature/i.test(m.text())) warnings.push(m.text()); });
    const doc = await page.goto('/');
    plainExpect(doc!.headers()['permissions-policy']).toContain('gamepad=(self)');
    await plainExpect(page.locator('#menu')).toBeVisible();
    plainExpect(await readPads(page)).toEqual({ ok: true, slots: true });
    plainExpect(warnings, 'every Permissions-Policy token is one the browser knows').toEqual([]);
    if (browserName === 'chromium') {
      // Chromium exposes the parsed policy. First the names: every token of the header is a feature it
      // knows (an unknown one would be ignored, and would also read as "not allowed" below).
      const header = doc!.headers()['permissions-policy'];
      const tokens = header.split(',').map((t) => t.trim().split('=')[0]);
      const policy = await page.evaluate((names) => {
        const fp = (document as unknown as { featurePolicy: { features(): string[]; allowsFeature(name: string): boolean } }).featurePolicy;
        const known = fp.features();
        return { unknown: names.filter((n) => !known.includes(n)), allowed: [...names, 'fullscreen'].filter((n) => fp.allowsFeature(n)) };
      }, tokens);
      plainExpect(tokens.length).toBe(14);
      plainExpect(policy.unknown, 'tokens Chromium does not know').toEqual([]);
      // Then the values: of everything listed only gamepad is on; fullscreen, not listed, keeps its default.
      plainExpect(policy.allowed).toEqual(['gamepad', 'fullscreen']);
    }
  });

  plain('control: with gamepad=() Chromium refuses the API, so the header is what allows it', async ({ page, browserName }) => {
    plain.skip(browserName !== 'chromium', 'only Chromium enforces the Permissions-Policy header for gamepad');
    await rewriteHeader(page, 'permissions-policy', (v) => v.replace('gamepad=(self)', 'gamepad=()'));
    await page.goto('/');
    plainExpect(await readPads(page)).toEqual({ ok: false, error: 'SecurityError' });
  });
});
