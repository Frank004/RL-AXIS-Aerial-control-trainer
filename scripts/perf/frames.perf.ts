// Frame cost per scenario and the map-cycling resource check. Runs on the VITE_PERF build, the
// only one that carries the read-only probe (src/app/perf-probe.ts).
//
// Frame times from a headless browser are comparable only between runs on the same machine, in
// the same conditions (GL backend, viewport, DPR, and nothing else competing for the CPU). The
// counters (draw calls, triangles, geometries, textures, programs) do not depend on load.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { act, openApp, openSettings, setShortTimer, startMatch, startPractice, startRings, waitForResult } from '../../tests/helpers/app.ts';
import { GAMEPAD_INIT_SCRIPT, frames } from '../../tests/helpers/gamepad.ts';
import type { PerfEnv, PerfMemory, PerfProbe } from '../../src/app/perf-probe.ts';
import { CYCLES, DIST, MEASURE_S, PROBE_DIST, RESTARTS, WARMUP_S, hostInfo, stats, writeResult, type Stats } from './lib.ts';

const MAPS = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle'] as const;
type PerfWindow = Window & { __axisPerf: PerfProbe; __longTasks: { start: number; duration: number }[] };

interface Sample { frameMs: number[]; calls: number[]; triangles: number[]; longTasks: number[]; from: number; to: number }
interface Scenario {
  name: string;
  description: string;
  frameMs: Stats;
  fps: number;
  /** Frames longer than 50 ms, counted from the rAF intervals (a long task blocks at least one). */
  framesOver50ms: number;
  longTasks: { count: number; totalMs: number; maxMs: number };
  /**
   * Main-thread time per frame from Chromium's own counters. Unlike the rAF interval it is not
   * pinned to the display's refresh rate, so it shows a cost change even while every frame still fits in 16.7 ms.
   */
  mainThread: { taskMsPerFrame: number; scriptMsPerFrame: number; layoutAndStyleMsPerFrame: number; busyPercent: number };
  drawCallsPerFrame: Stats;
  trianglesPerFrame: Stats;
  memory: PerfMemory;
  env: PerfEnv;
  page: PageInfo;
  observed: Record<string, string>;
}
interface PageInfo { userAgent: string; viewport: [number, number]; devicePixelRatio: number; hardwareConcurrency: number; language: string; prefs: string; reducedMotion: boolean }

const scenarios: Scenario[] = [];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(GAMEPAD_INIT_SCRIPT); // a real controller on this machine must not press anything
  await page.addInitScript(() => {
    const w = window as unknown as PerfWindow;
    w.__longTasks = [];
    try {
      new PerformanceObserver((list) => { for (const e of list.getEntries()) w.__longTasks.push({ start: e.startTime, duration: e.duration }); }).observe({ type: 'longtask', buffered: true });
    } catch { /* not supported: the count stays at zero and framesOver50ms still tells */ }
  });
});

/** rAF intervals and the renderer counters of every frame for `seconds`. */
function sample(page: Page, seconds: number, loopReplay: boolean): Promise<Sample> {
  return page.evaluate(([ms, replay]) => new Promise<Sample>((resolve) => {
    const w = window as unknown as PerfWindow;
    const probe = w.__axisPerf;
    // The review's replay stops at its end: press Play again whenever the slider has reached it.
    const tick = () => {
      const slider = document.querySelector<HTMLInputElement>('#rv-time');
      if (slider && +slider.value >= +slider.max) document.getElementById('rv-play')?.click();
    };
    const out: Sample = { frameMs: [], calls: [], triangles: [], longTasks: [], from: 0, to: 0 };
    let last = 0;
    const step = (t: number) => {
      // This callback and the app's run once per frame in a fixed order, so each read covers exactly one app frame.
      const f = probe.takeFrame();
      if (!last) { out.from = t; } else { out.frameMs.push(t - last); out.calls.push(f.calls); out.triangles.push(f.triangles); }
      last = t;
      if (replay && out.frameMs.length % 30 === 0) tick();
      if (t - out.from < ms) { requestAnimationFrame(step); return; }
      out.to = t;
      out.longTasks = w.__longTasks.filter((l) => l.start >= out.from && l.start < out.to).map((l) => l.duration);
      resolve(out);
    };
    requestAnimationFrame(step);
  }), [seconds * 1000, loopReplay] as const);
}

async function pageInfo(page: Page): Promise<PageInfo> {
  return page.evaluate(() => ({
    userAgent: navigator.userAgent,
    viewport: [innerWidth, innerHeight] as [number, number],
    devicePixelRatio,
    hardwareConcurrency: navigator.hardwareConcurrency,
    language: navigator.language,
    prefs: localStorage.getItem('axis.prefs.v1') ?? '(none saved: app defaults)',
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  }));
}

/** `observed` reads, after the measurement, what the scenario really did (deaths, guide cost...), so its description can be checked. */
async function measure(page: Page, name: string, description: string, o: { loopReplay?: boolean; observed?: () => Promise<Record<string, string>> } = {}): Promise<void> {
  const loopReplay = o.loopReplay ?? false;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const counters = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])) as Record<string, number>;
  await page.waitForTimeout(WARMUP_S * 1000);
  const before = await counters();
  const s = await sample(page, MEASURE_S, loopReplay);
  const after = await counters();
  const frameMs = stats(s.frameMs);
  const perFrame = (...names: string[]) => Math.round((names.reduce((a, n) => a + (after[n] - before[n]), 0) * 1000 / Math.max(1, s.frameMs.length)) * 1000) / 1000;
  const probe = await page.evaluate(() => { const p = (window as unknown as PerfWindow).__axisPerf; return { memory: p.memory(), env: p.env() }; });
  scenarios.push({
    name, description, frameMs,
    fps: frameMs.mean ? Math.round(10_000 / frameMs.mean) / 10 : 0,
    framesOver50ms: s.frameMs.filter((v) => v > 50).length,
    longTasks: { count: s.longTasks.length, totalMs: Math.round(s.longTasks.reduce((a, b) => a + b, 0)), maxMs: Math.round(Math.max(0, ...s.longTasks)) },
    mainThread: {
      taskMsPerFrame: perFrame('TaskDuration'), scriptMsPerFrame: perFrame('ScriptDuration'), layoutAndStyleMsPerFrame: perFrame('LayoutDuration', 'RecalcStyleDuration'),
      busyPercent: Math.round(((after.TaskDuration - before.TaskDuration) / Math.max(0.001, after.Timestamp - before.Timestamp)) * 1000) / 10,
    },
    drawCallsPerFrame: stats(s.calls),
    trianglesPerFrame: stats(s.triangles),
    ...probe,
    page: await pageInfo(page),
    observed: (await o.observed?.()) ?? {},
  });
}

test.describe('frame scenarios', () => {
  test('menu', async ({ page }) => {
    await openApp(page);
    await measure(page, 'menu', 'Main menu, untouched.');
  });

  test('practice with guide', async ({ page }) => {
    await openApp(page);
    await startPractice(page);
    // The guide recomputes its recommendation about ten times a second whether or not anything is pressed.
    await measure(page, 'practice', 'Free practice with the stick guide on (default guide mode), no input.', {
      observed: async () => {
        // The app times its own recommendation (a running average) and shows it in Settings › Controls.
        await act(page, 'practice', 'pause').click();
        await expect(act(page, 'overlay', 'settings')).toBeVisible(); // openSettings looks for this button without waiting
        await openSettings(page, 'controls');
        await expect(page.locator('#d-ms')).toHaveText(/ms$/); // filled on the next frame
        return { guideRecommendationCost: await page.locator('#d-ms').innerText(), error: await page.locator('#p-err').innerText() };
      },
    });
  });

  test('review', async ({ page }) => {
    await openApp(page);
    await setShortTimer(page);
    await startMatch(page);
    await waitForResult(page);
    await act(page, 'result', 'review').click();
    await expect(page.locator('#review h2')).toBeVisible();
    await act(page, 'review', 'rev-play').click();
    await measure(page, 'review', 'Review of a missed 2 s round: attempt and correction side by side, replay looping at 0.5×.', { loopReplay: true });
  });

  for (const map of MAPS) {
    test(`rings: ${map}`, async ({ page }) => {
      await openApp(page);
      await startRings(page, map);
      await page.keyboard.down('KeyW'); // drives off the platform, falls, respawns and goes again: sim, camera and banners all run
      await measure(page, `rings-${map}`, `Rings on ${map}, level 1, throttle held: the car leaves the platform, falls, respawns, repeatedly.`, {
        observed: async () => ({ deaths: await page.locator('#r-deaths').innerText(), level: await page.locator('#r-level').innerText(), clock: await page.locator('#r-time').innerText() }),
      });
      await page.keyboard.up('KeyW');
    });
  }

  test.afterAll(({ browser }) => {
    if (scenarios.length) writeResult('frames', { host: { ...hostInfo(), browser: `${browser.browserType().name()} ${browser.version()}` }, warmupSeconds: WARMUP_S, measureSeconds: MEASURE_S, scenarios });
  });
});

interface CycleSample extends PerfMemory { cycle: number; jsHeapMB: number }

test('map cycling does not grow GPU resources', async ({ page, browser }) => {
  const cdp = await page.context().newCDPSession(page);
  const read = async (cycle: number): Promise<CycleSample> => {
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const memory = await page.evaluate(() => (window as unknown as PerfWindow).__axisPerf.memory());
    return { cycle, ...memory, jsHeapMB: Math.round((heap.usedSize / 2 ** 20) * 100) / 100 };
  };
  /** Every map once, switching from the pause menu the way a player does. */
  const cycle = async () => {
    for (const map of MAPS) {
      await page.keyboard.press('Escape');
      await act(page, 'overlay', 'rings-setup').click();
      await act(page, 'overlay', 'rings-map', map).click();
      await act(page, 'overlay', 'rings-go').click();
      await expect(page.locator('#overlay')).toBeHidden();
      await expect(page.locator('#hud .rings-hud-top')).toBeVisible();
      await frames(page, 20); // the new world is built and drawn
    }
  };
  await openApp(page);
  await startRings(page, MAPS[0]);
  await cycle(); // warm-up: every world built once, every shader compiled
  const samples = [await read(0)];
  for (let i = 1; i <= CYCLES; i++) { await cycle(); samples.push(await read(i)); }

  const growth = (key: 'geometries' | 'textures' | 'programs' | 'jsHeapMB') => {
    const v = samples.map((s) => s[key]);
    const half = Math.floor(v.length / 2);
    const first = v.slice(0, half), second = v.slice(half);
    return {
      first: v[0], last: v[v.length - 1], min: Math.min(...v), max: Math.max(...v),
      /** Sustained growth: the value ends above where it started and the second half of the run sits wholly above the first. */
      sustained: v[v.length - 1] > v[0] && Math.min(...second) > Math.max(...first),
    };
  };
  writeResult('cycles', {
    host: { ...hostInfo(), browser: `${browser.browserType().name()} ${browser.version()}` },
    cycles: CYCLES, mapsPerCycle: MAPS.length,
    growth: { geometries: growth('geometries'), textures: growth('textures'), programs: growth('programs'), jsHeapMB: growth('jsHeapMB') },
    samples,
  });
});

const GL_KINDS = ['Buffer', 'Texture', 'Program', 'Shader', 'VertexArray', 'Framebuffer', 'Renderbuffer'] as const;
type GlLive = Record<(typeof GL_KINDS)[number], number>;
type GlWindow = Window & { __glLive?: () => GlLive };

/**
 * Counts the WebGL objects the page has created and not deleted, by wrapping `create*` and
 * `delete*` of the context. `renderer.info` cannot answer this across a restart: every start makes
 * a new renderer whose counters begin at zero, on the same GL context as the one before.
 * An object the page dropped without deleting it stays counted, which is the point.
 */
function GL_LIVE_INIT_SCRIPT(kinds: readonly string[]) {
  const live = new Map<string, Set<object>>(kinds.map((k) => [k, new Set<object>()]));
  for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype] as unknown as Record<string, (...a: unknown[]) => unknown>[]) {
    for (const kind of kinds) {
      const set = live.get(kind)!;
      const create = proto[`create${kind}`], del = proto[`delete${kind}`];
      if (!create || !del) continue;
      proto[`create${kind}`] = function (this: unknown, ...a: unknown[]) { const o = create.apply(this, a); if (o) set.add(o as object); return o; };
      proto[`delete${kind}`] = function (this: unknown, ...a: unknown[]) { if (a[0]) set.delete(a[0] as object); return del.apply(this, a); };
    }
  }
  (window as unknown as GlWindow).__glLive = () => Object.fromEntries([...live].map(([k, s]) => [k, s.size])) as GlLive;
}

interface RestartSample extends GlLive { cycle: number; jsHeapMB: number }

test('stopping and starting the app does not grow GPU objects', async ({ page, browser }) => {
  await page.addInitScript(GL_LIVE_INIT_SCRIPT, GL_KINDS);
  const cdp = await page.context().newCDPSession(page);
  const read = async (cycle: number): Promise<RestartSample> => {
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const gl = await page.evaluate(() => (window as unknown as GlWindow).__glLive!());
    return { cycle, ...gl, jsHeapMB: Math.round((heap.usedSize / 2 ** 20) * 100) / 100 };
  };
  /** Stop, start, and use the new app: a Rings run on the next map (its chunk and its world are made again), then back to the menu. */
  const cycle = async (i: number) => {
    await page.evaluate(() => { const axis = (window as unknown as { __axis: { init(): void; dispose(): void } }).__axis; axis.dispose(); axis.init(); });
    await expect(page.locator('#menu')).toBeVisible();
    await startRings(page, MAPS[i % MAPS.length]);
    await frames(page, 20);
    await page.keyboard.press('Escape');
    await act(page, 'overlay', 'menu').click();
    await expect(page.locator('#menu')).toBeVisible();
    await frames(page, 5);
  };
  await openApp(page);
  for (let i = 0; i < MAPS.length; i++) await cycle(i); // warm-up: every world and shader once
  const samples = [await read(0)];
  for (let i = 1; i <= RESTARTS; i++) { await cycle(i); samples.push(await read(i)); }
  // The same, with the app stopped: what one stop leaves behind.
  await page.evaluate(() => (window as unknown as { __axis: { dispose(): void } }).__axis.dispose());
  const stopped = await read(RESTARTS + 1);

  const growth = (key: keyof RestartSample) => {
    const v = samples.map((s) => s[key]);
    const half = Math.floor(v.length / 2);
    return { first: v[0], last: v[v.length - 1], min: Math.min(...v), max: Math.max(...v), sustained: v[v.length - 1] > v[0] && Math.min(...v.slice(half)) > Math.max(...v.slice(0, half)) };
  };
  writeResult('restarts', {
    host: { ...hostInfo(), browser: `${browser.browserType().name()} ${browser.version()}` },
    restarts: RESTARTS,
    growth: Object.fromEntries([...GL_KINDS, 'jsHeapMB' as const].map((k) => [k, growth(k)])),
    stopped,
    samples,
  });
});

test('the probe is absent from the production build', () => {
  const has = (dir: string) => readdirSync(path.join(dir, 'assets')).filter((f) => f.endsWith('.js')).some((f) => readFileSync(path.join(dir, 'assets', f), 'utf8').includes('__axisPerf'));
  expect(has(PROBE_DIST), 'the VITE_PERF build carries the probe').toBe(true);
  expect(has(DIST), 'the production build must not carry the probe').toBe(false);
});
