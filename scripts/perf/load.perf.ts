// Load cost: what the browser has to fetch to show the menu, and how long the car models take.
// Runs on the normal production build. Bytes and counts do not depend on how busy the machine is;
// the timings do.
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { test, expect, type Browser, type CDPSession, type Page } from '@playwright/test';
import { GAMEPAD_INIT_SCRIPT } from '../../tests/helpers/gamepad.ts';
import { DIST, LOAD_RUNS, hostInfo, stats, writeResult } from './lib.ts';

type Kind = 'document' | 'script' | 'stylesheet' | 'font' | 'model' | 'image' | 'other';
const KIND_BY_EXT: Record<string, Kind> = { '.html': 'document', '.js': 'script', '.css': 'stylesheet', '.woff2': 'font', '.woff': 'font', '.glb': 'model', '.svg': 'image', '.jpg': 'image', '.png': 'image' };
const kindOf = (pathname: string): Kind => (pathname.endsWith('/') ? 'document' : KIND_BY_EXT[path.extname(pathname)] ?? 'other');

interface Resource {
  path: string; kind: Kind; wireBytes: number; contentEncoding: string; rawBytes: number; gzipBytes: number; brotliBytes: number;
  /** The request left before the menu was visible. False for what the page fetches afterwards (late fonts, anything preloaded at idle). */
  beforeMenu: boolean;
}
interface Totals { requests: number; wireBytes: number; rawBytes: number; gzipBytes: number; brotliBytes: number }
type MenuWindow = Window & { __menuAt?: number };

/** Stamps the moment the menu becomes visible, on the page's own clock. */
function MENU_CLOCK_INIT_SCRIPT() {
  const w = window as unknown as MenuWindow;
  new MutationObserver(() => {
    const menu = document.getElementById('menu');
    if (menu && !menu.hidden && w.__menuAt === undefined) w.__menuAt = performance.now();
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
}

/** Everything the page requests until the menu is up and the network has gone quiet. */
async function resourcesToMenu(browser: Browser, lang: 'en' | 'es'): Promise<Resource[]> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript(GAMEPAD_INIT_SCRIPT); // a real controller on this machine must not press anything
  await page.addInitScript(MENU_CLOCK_INIT_SCRIPT);
  await page.addInitScript((l) => { if (l !== 'en') localStorage.setItem('axis.prefs.v1', JSON.stringify({ lang: l })); }, lang);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  const seen = new Map<string, { url: string; encoding: string; wire: number }>();
  cdp.on('Network.responseReceived', (e) => {
    const enc = Object.entries(e.response.headers).find(([k]) => k.toLowerCase() === 'content-encoding')?.[1] ?? 'identity';
    seen.set(e.requestId, { url: e.response.url, encoding: enc, wire: 0 });
  });
  cdp.on('Network.loadingFinished', (e) => { const r = seen.get(e.requestId); if (r) r.wire = e.encodedDataLength; });
  await page.goto('/');
  await expect(page.locator('#menu')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000); // fonts requested by late text
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  // When each request started, against the moment the menu showed. The document itself is the navigation, at 0.
  const clock = await page.evaluate(() => ({
    menuAt: (window as unknown as MenuWindow).__menuAt ?? Infinity,
    started: Object.fromEntries(performance.getEntriesByType('resource').map((e) => [e.name, e.startTime])),
  }));

  const out: Resource[] = [];
  for (const r of seen.values()) {
    if (!r.url.startsWith('http')) continue;
    // Compressed sizes are computed here from the body, so they do not depend on what the preview server chooses to send.
    const body = Buffer.from(await (await fetch(r.url)).arrayBuffer());
    const pathname = new URL(r.url).pathname;
    out.push({ path: pathname, kind: kindOf(pathname), wireBytes: r.wire, contentEncoding: r.encoding, rawBytes: body.length, gzipBytes: gzipSync(body).length, brotliBytes: brotliCompressSync(body).length, beforeMenu: (clock.started[r.url] ?? 0) <= clock.menuAt });
  }
  await context.close();
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.path.localeCompare(b.path));
}

function totals(list: Resource[]): Totals {
  const sum = (f: (r: Resource) => number) => list.reduce((a, r) => a + f(r), 0);
  return { requests: list.length, wireBytes: sum((r) => r.wireBytes), rawBytes: sum((r) => r.rawBytes), gzipBytes: sum((r) => r.gzipBytes), brotliBytes: sum((r) => r.brotliBytes) };
}
function byKind(list: Resource[]): Record<string, Totals> {
  const kinds = [...new Set(list.map((r) => r.kind))];
  return Object.fromEntries(kinds.map((k) => [k, totals(list.filter((r) => r.kind === k))]));
}

/** What the build ships, requested or not. */
function distInventory(dir: string): Record<string, { files: number; bytes: number }> {
  const out: Record<string, { files: number; bytes: number }> = {};
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = path.join(d, name), st = statSync(p);
      if (st.isDirectory()) { walk(p); continue; }
      const ext = path.extname(name) || name;
      (out[ext] ??= { files: 0, bytes: 0 }).files++;
      out[ext].bytes += st.size;
    }
  };
  walk(dir);
  return out;
}

test('bytes and requests to reach the menu', async ({ browser }) => {
  const en = await resourcesToMenu(browser, 'en');
  const es = await resourcesToMenu(browser, 'es');
  // A script fetched after the menu is up (a chunk preloaded at idle, say) is not needed to reach the menu.
  // Fonts are: the menu's own text asks for them, a moment after it shows.
  const late = (r: Resource) => r.kind === 'script' && !r.beforeMenu;
  const scripts = en.filter((r) => r.kind === 'script' && r.beforeMenu);
  const needed = en.filter((r) => !late(r)), neededEs = es.filter((r) => !late(r));
  writeResult('load', {
    host: { ...hostInfo(), browser: `${browser.browserType().name()} ${browser.version()}` },
    /** The acceptance metric of AXIS-07: gzip size of every script requested before the menu shows. */
    jsToMenu: { ...totals(scripts), files: scripts.map((r) => r.path) },
    jsAfterMenu: { ...totals(en.filter(late)), files: en.filter(late).map((r) => r.path) },
    toMenu: { total: totals(needed), byKind: byKind(needed), resources: en },
    toMenuSpanish: { total: totals(neededEs), byKind: byKind(neededEs), fonts: es.filter((r) => r.kind === 'font').map((r) => r.path) },
    dist: distInventory(DIST),
  });
});

interface LoadTiming { navToMenuMs: number; modelsStartMs: number; modelsFetchedMs: number; modelsToMenuMs: number; fetchSpanMs: number; overlapMs: number }

/** One cold load. Times are `performance.now()` of the page, so they start at navigation. */
async function timeLoad(page: Page): Promise<LoadTiming> {
  await page.addInitScript(GAMEPAD_INIT_SCRIPT);
  await page.addInitScript(MENU_CLOCK_INIT_SCRIPT);
  await page.goto('/');
  await expect(page.locator('#menu')).toBeVisible();
  return page.evaluate(() => {
    const glb = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((e) => e.name.endsWith('.glb')).sort((a, b) => a.startTime - b.startTime);
    const menuAt = (window as unknown as { __menuAt: number }).__menuAt;
    const start = Math.min(...glb.map((e) => e.startTime)), end = Math.max(...glb.map((e) => e.responseEnd));
    // Time during which two model requests were in flight at once: zero when they load one after the other.
    const overlap = glb.length > 1 ? Math.max(0, Math.min(glb[0].responseEnd, glb[1].responseEnd) - glb[1].startTime) : 0;
    return { navToMenuMs: menuAt, modelsStartMs: start, modelsFetchedMs: end, modelsToMenuMs: menuAt - start, fetchSpanMs: end - start, overlapMs: overlap };
  });
}

/** A fixed, synthetic link so the network part of the model load is visible at all: localhost has none. */
const THROTTLE = { offline: false, latency: 100, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 };

test('model load time', async ({ browser }) => {
  const run = async (throttled: boolean): Promise<LoadTiming[]> => {
    const samples: LoadTiming[] = [];
    for (let i = 0; i < LOAD_RUNS; i++) {
      const context = await browser.newContext(); // cold cache every time
      const page = await context.newPage();
      const cdp: CDPSession = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      if (throttled) await cdp.send('Network.emulateNetworkConditions', THROTTLE);
      samples.push(await timeLoad(page));
      await context.close();
    }
    return samples;
  };
  const summarize = (samples: LoadTiming[]) => ({
    runs: samples.length,
    /** First model request sent → menu visible: fetch, parse, scene set-up of every model and the arena. */
    modelsToMenuMs: stats(samples.map((s) => s.modelsToMenuMs)),
    /** First model request sent → last model response complete. */
    fetchSpanMs: stats(samples.map((s) => s.fetchSpanMs)),
    overlapMs: stats(samples.map((s) => s.overlapMs)),
    navToMenuMs: stats(samples.map((s) => s.navToMenuMs)),
    samples,
  });
  writeResult('model-load', {
    host: { ...hostInfo(), browser: `${browser.browserType().name()} ${browser.version()}` },
    localhost: summarize(await run(false)),
    throttled: { conditions: { latencyMs: THROTTLE.latency, downloadMbit: 10, uploadMbit: 5 }, ...summarize(await run(true)) },
  });
});
