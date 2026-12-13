import { test, expect, CSP_CONSOLE } from './headers-fixtures.ts';
import { APP_ORIGIN, EMBED_ORIGIN } from './headers-env.ts';

/**
 * Clickjacking: a page on another origin puts AXIS in an iframe. scripts/serve-with-headers.ts
 * serves that page from a second port, in two versions that differ only in what they frame.
 */
test.describe('embedding from another origin', () => {
  test('control: the embedding page does show AXIS when it is served without the headers', async ({ page }) => {
    const assets: string[] = [];
    page.on('request', (r) => { if (r.url().startsWith(`${EMBED_ORIGIN}/assets/`)) assets.push(r.url()); });
    const framed = await Promise.all([page.waitForResponse(`${EMBED_ORIGIN}/`), page.goto(`${EMBED_ORIGIN}/embed/control`)]).then(([r]) => r);
    expect(framed.headers()['content-security-policy']).toBeUndefined();
    expect(framed.headers()['x-frame-options']).toBeUndefined();
    const frame = page.frameLocator('#axis');
    await expect(frame.locator('#menu')).toBeVisible();
    await expect(frame.locator('#scene')).toHaveCount(1);
    expect(assets.length, 'a document that is allowed in the frame fetches its script and stylesheet').toBeGreaterThanOrEqual(2);
  });

  test('AXIS served with the vercel.json headers is not shown in the frame', async ({ page, csp, guard }) => {
    csp.expected(); // the refusal is printed on the console
    guard.allow(CSP_CONSOLE, /X-Frame-Options/i, /Load denied|blocked|ERR_BLOCKED_BY_RESPONSE/i);
    const appRequests: string[] = [];
    page.on('request', (r) => { if (r.url().startsWith(`${APP_ORIGIN}/`)) appRequests.push(new URL(r.url()).pathname); });

    // `load` on the embedding page waits for its iframe to finish, blocked or not.
    await page.goto(`${EMBED_ORIGIN}/embed/protected`, { waitUntil: 'load' });
    await expect(page.locator('#axis')).toHaveAttribute('src', `${APP_ORIGIN}/`);
    expect(appRequests, 'the frame did ask for the app document').toContain('/');

    // The document was thrown away before anything in it ran: nothing else was fetched from the app.
    expect(appRequests.filter((p) => p !== '/')).toEqual([]);
    // Nothing of AXIS is in the frame. Chromium and WebKit answer the query (0 elements). Firefox puts
    // an error page there that never becomes scriptable, so the query has no answer: bounded, and "no answer" is accepted.
    const scene = page.frameLocator('#axis').locator('#scene, #menu').count();
    scene.catch(() => {}); // left pending on Firefox; it ends with the page
    const found = await Promise.race([scene, new Promise<'no answer'>((done) => setTimeout(() => done('no answer'), 5_000))]);
    expect([0, 'no answer']).toContain(found);
    expect(csp.seen.filter((v) => v.includes('frame-ancestors')).length, `every browser names the directive that refused it\n${csp.seen.join('\n')}`).toBeGreaterThan(0);
  });

  test('X-Frame-Options alone, the fallback for browsers without frame-ancestors, also keeps it out', async ({ page, csp, guard }) => {
    csp.expected();
    guard.allow(CSP_CONSOLE, /X-Frame-Options/i, /Load denied|blocked|ERR_BLOCKED_BY_RESPONSE/i);
    // The app document as the frame receives it, with some of its headers taken away.
    const without = (...names: string[]) => page.route(`${APP_ORIGIN}/`, async (route) => {
      const response = await route.fetch();
      const headers = response.headers();
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(headers['x-frame-options']).toBe('DENY');
      for (const n of names) delete headers[n];
      await route.fulfill({ response, headers });
    });
    const appRequests: string[] = [];
    page.on('request', (r) => { if (r.url().startsWith(`${APP_ORIGIN}/`)) appRequests.push(new URL(r.url()).pathname); });

    // No Content-Security-Policy: only `X-Frame-Options: DENY` is left to refuse the frame, and it does.
    await without('content-security-policy');
    await page.goto(`${EMBED_ORIGIN}/embed/protected`, { waitUntil: 'load' });
    expect(appRequests).toEqual(['/']);
    expect(csp.seen.filter((v) => v.includes('frame-ancestors'))).toEqual([]); // not the CSP this time

    // Control: with neither header the same frame loads the app, so the refusal above was X-Frame-Options.
    await page.unroute(`${APP_ORIGIN}/`);
    await without('content-security-policy', 'x-frame-options');
    await page.goto(`${EMBED_ORIGIN}/embed/protected`);
    await expect(page.frameLocator('#axis').locator('#menu')).toBeVisible();
  });
});
