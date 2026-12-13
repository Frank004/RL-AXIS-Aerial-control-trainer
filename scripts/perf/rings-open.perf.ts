// When the Rings chunk is fetched, and how long the first opening of Rings waits for it.
// Runs on the normal production build. Timings depend on how busy the machine is.
import { test, expect, type Browser } from '@playwright/test';
import { GAMEPAD_INIT_SCRIPT } from '../../tests/helpers/gamepad.ts';
import { LOAD_RUNS, hostInfo, stats, writeResult } from './lib.ts';

const THROTTLE = { offline: false, latency: 100, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 };
type Probe = Window & { __menuAt?: number; __long: { start: number; duration: number }[] };

function INIT_SCRIPT() {
  const w = window as unknown as Probe;
  w.__long = [];
  try {
    new PerformanceObserver((list) => { for (const e of list.getEntries()) w.__long.push({ start: e.startTime, duration: e.duration }); }).observe({ type: 'longtask', buffered: true });
  } catch { /* not supported */ }
  new MutationObserver(() => {
    const menu = document.getElementById('menu');
    if (menu && !menu.hidden && w.__menuAt === undefined) w.__menuAt = performance.now();
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
}

interface OpenTiming {
  /** Menu visible → the chunk is requested (the idle moment). */
  menuToRequestMs: number;
  /** Menu visible → the chunk has arrived. */
  menuToFetchedMs: number;
  /** Long tasks that began after the menu was up, until the chunk was in and the mode made. */
  longTasksAfterMenu: number;
  /** Rings clicked the moment the menu shows → its setup is on screen. The worst case for the first opening. */
  clickToSetupMs: number;
}

async function once(browser: Browser, throttled: boolean, clickAtOnce: boolean): Promise<OpenTiming> {
  const context = await browser.newContext(); // cold cache
  const page = await context.newPage();
  await page.addInitScript(GAMEPAD_INIT_SCRIPT);
  await page.addInitScript(INIT_SCRIPT);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  if (throttled) await cdp.send('Network.emulateNetworkConditions', THROTTLE);
  await page.goto('/');
  await expect(page.locator('#menu')).toBeVisible();
  let clickToSetupMs = 0;
  if (clickAtOnce) {
    // Timed inside the page, from the click to the frame in which the setup is in the document.
    clickToSetupMs = await page.evaluate(() => new Promise<number>((resolve) => {
      const t0 = performance.now();
      const done = () => !!document.querySelector('#overlay [data-act="rings-go"]');
      new MutationObserver((_, o) => { if (done()) { o.disconnect(); resolve(performance.now() - t0); } }).observe(document.getElementById('overlay')!, { childList: true, subtree: true });
      document.querySelector<HTMLElement>('#menu [data-act="rings"]')!.click();
      if (done()) resolve(0);
    }));
  } else {
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource').some((e) => /\/assets\/rings-[\w-]+\.js$/.test(e.name) && (e as PerformanceResourceTiming).responseEnd > 0))).toBe(true);
    await page.waitForTimeout(300); // the mode is made right after the chunk arrives
  }
  const out = await page.evaluate(() => {
    const w = window as unknown as Probe;
    const chunk = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).find((e) => /\/assets\/rings-[\w-]+\.js$/.test(e.name))!;
    const menuAt = w.__menuAt!;
    return { menuToRequestMs: chunk.startTime - menuAt, menuToFetchedMs: chunk.responseEnd - menuAt, longTasksAfterMenu: w.__long.filter((t) => t.start > menuAt).length };
  });
  await context.close();
  return { ...out, clickToSetupMs };
}

test('when Rings is fetched and how long its first opening waits', async ({ browser }) => {
  const run = async (throttled: boolean) => {
    const idle: OpenTiming[] = [], click: OpenTiming[] = [];
    for (let i = 0; i < LOAD_RUNS; i++) { idle.push(await once(browser, throttled, false)); click.push(await once(browser, throttled, true)); }
    return {
      runs: LOAD_RUNS,
      menuToRequestMs: stats(idle.map((s) => s.menuToRequestMs)),
      menuToFetchedMs: stats(idle.map((s) => s.menuToFetchedMs)),
      longTasksAfterMenu: idle.reduce((a, s) => a + s.longTasksAfterMenu, 0),
      clickAtOnceToSetupMs: stats(click.map((s) => s.clickToSetupMs)),
    };
  };
  writeResult('rings-open', {
    host: { ...hostInfo(), browser: `${browser.browserType().name()} ${browser.version()}` },
    localhost: await run(false),
    throttled: { conditions: { latencyMs: THROTTLE.latency, downloadMbit: 10, uploadMbit: 5 }, ...(await run(true)) },
  });
});
