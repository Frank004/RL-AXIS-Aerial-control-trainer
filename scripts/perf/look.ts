// Pictures and whole-frame cost of one or more builds, side by side (docs/PERFORMANCE.md, «Comparar dos versiones»).
//
//   node scripts/perf/look.ts before=http://127.0.0.1:4331 after=http://127.0.0.1:4332
//
// Each address is a served build (`vite preview`), best one made with VITE_PERF=1 so the draw counters
// are there. For every scene it opens each build in turn, several rounds over, so that whatever else the
// machine is doing falls on all of them alike. A frame is timed from one animation frame to the next with
// the browser's frame limit off and one pixel read back in each, which makes the graphics card finish
// the frame before the clock is read. The resolution is held (`?diag=fixres`).
//
//   LOOK_GL=gpu|swiftshader   graphics card (default) or WebGL on the processor
//   LOOK_EFFECTS=off          the «Graphics effects» setting off (the lighter drawing)
//   LOOK_REALISTIC=after      builds (by name, comma-separated) opened with the «Realistic picture» setting on
//   LOOK_QUERY=before:kit=old builds (by name) opened with more in the address, as `name:key=value&key=value`
//   LOOK_PREFS={"after":{"mist":false}}   settings of a build (by name), as JSON, over the ones it is opened with
//   LOOK_SCENES=menu,beach    which scenes (default: menu and every Rings map); `gauntlet@6` starts a map at a level
//   LOOK_ROUNDS=3             rounds per scene and build
//   LOOK_DRIVE=1              hold gas and boost while timing: the car leaves the pad, flies, falls and respawns, with its flame, trail and ring flashes
//   LOOK_SIZE=1280x800        viewport; LOOK_DPR=1 its pixel ratio
//   LOOK_SHOTS=<folder>       also save a picture of every scene and build there (no timing overlay)
//   LOOK_OUT=<file.json>      write the numbers there
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';

const SCENES = ['menu', 'beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'gauntlet'];
const builds = process.argv.slice(2).map((a) => { const i = a.indexOf('='); return { name: a.slice(0, i), url: a.slice(i + 1).replace(/\/$/, '') }; });
if (!builds.length || builds.some((b) => !b.name || !/^https?:/.test(b.url))) {
  console.error('usage: node scripts/perf/look.ts <name>=<url> [<name>=<url> ...]');
  process.exit(2);
}
const gl = process.env.LOOK_GL === 'swiftshader' ? 'swiftshader' : 'gpu';
const effects = process.env.LOOK_EFFECTS !== 'off';
/** Builds named here (comma-separated) are opened with the «Realistic picture» setting on. */
const realistic = new Set((process.env.LOOK_REALISTIC ?? '').split(',').filter(Boolean));
const scenes = (process.env.LOOK_SCENES ?? SCENES.join(',')).split(',').filter((s) => SCENES.includes(s.split('@')[0]));
const rounds = Number(process.env.LOOK_ROUNDS) || 3;
const [width, height] = (process.env.LOOK_SIZE ?? '1280x800').split('x').map(Number);
const dpr = Number(process.env.LOOK_DPR) || 1;
const shots = process.env.LOOK_SHOTS ? path.resolve(process.env.LOOK_SHOTS) : null;
const drive = !!process.env.LOOK_DRIVE;
const prefsOf = JSON.parse(process.env.LOOK_PREFS ?? '{}') as Record<string, Record<string, unknown>>;
const query = new Map((process.env.LOOK_QUERY ?? '').split(',').filter(Boolean).map((q) => { const i = q.indexOf(':'); return [q.slice(0, i), q.slice(i + 1)] as const; }));
const WARM = 40, FRAMES = 120;

const GL_ARGS = gl === 'gpu'
  ? [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

interface Cost { ms: number; calls: number; triangles: number; renderer: string; programs: number }

async function open(browser: Browser, build: { name: string; url: string }, scene: string, diag: boolean): Promise<Page> {
  const url = build.url;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
  // A real controller on this machine must not press anything.
  await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, writable: true, value: () => [null, null, null, null] }); });
  const [map, level] = scene.split('@');
  await page.addInitScript((prefs) => { localStorage.setItem('axis.prefs.v1', JSON.stringify(prefs)); }, { effects, realistic: realistic.has(build.name), ...(level ? { ringsStartLevel: Number(level) } : {}), ...prefsOf[build.name] });
  const extra = query.get(build.name);
  await page.goto(url + (diag ? '/?diag=fixres' : '/') + (extra ? (diag ? '&' : '?') + extra : ''));
  await page.locator('#menu').waitFor({ state: 'visible' });
  if (scene !== 'menu') {
    await page.locator('#menu [data-act="rings"]').click();
    await page.locator(`#overlay [data-act="rings-map"][data-v="${map}"]`).click();
    await page.locator('#overlay [data-act="rings-go"]').click();
    await page.locator('#hud .rings-hud-top').waitFor({ state: 'visible' });
  }
  await page.waitForTimeout(gl === 'gpu' ? 2500 : 6000); // the camera lands, the level is built, every shader is compiled
  return page;
}

function cost(page: Page): Promise<Cost> {
  return page.evaluate(([warm, frames]) => new Promise<Cost>((resolve) => {
    const canvas = document.querySelector('canvas')!;
    const g = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGL2RenderingContext;
    const probe = (window as unknown as { __axisPerf?: { takeFrame(): { calls: number; triangles: number }; memory(): { programs: number }; env(): { glRenderer: string } } }).__axisPerf;
    const px = new Uint8Array(4), ms: number[] = [], calls: number[] = [], triangles: number[] = [];
    let last = 0, n = 0;
    const step = (t: number) => {
      g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); // waits for the graphics card
      const f = probe?.takeFrame();
      if (n++ >= warm) { ms.push(t - last); if (f) { calls.push(f.calls); triangles.push(f.triangles); } }
      last = t;
      if (ms.length < frames) { requestAnimationFrame(step); return; }
      // The middle frame of each count: a scene that moves (the menu's ghost car) draws a little more on some frames than on others.
      const mid = (v: number[]) => (v.length ? v.sort((a, b) => a - b)[v.length >> 1] : 0);
      resolve({ ms: mid(ms), calls: mid(calls), triangles: mid(triangles), renderer: probe?.env().glRenderer ?? '', programs: probe?.memory().programs ?? 0 });
    };
    requestAnimationFrame(step);
  }), [WARM, FRAMES] as const);
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
const browser = await chromium.launch({ args: [...GL_ARGS, '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const rows: Record<string, Record<string, Cost & { runs: number[] }>> = {};
let renderer = '';
try {
  for (const scene of scenes) {
    rows[scene] = {};
    for (let r = 0; r < rounds; r++) for (const b of builds) {
      const page = await open(browser, b, scene, true);
      if (drive && scene !== 'menu') { await page.keyboard.down('KeyW'); await page.keyboard.down('KeyF'); }
      const c = await cost(page);
      await page.close();
      renderer ||= c.renderer;
      const row = (rows[scene][b.name] ??= { ...c, runs: [] });
      row.runs.push(Math.round(c.ms * 100) / 100);
      row.ms = median(row.runs);
    }
    if (shots) for (const b of builds) {
      mkdirSync(shots, { recursive: true });
      const page = await open(browser, b, scene, false);
      await page.screenshot({ path: path.join(shots, `${scene.replace('@', '-')}-${b.name}.png`) });
      await page.close();
    }
    console.log(scene.padEnd(9) + builds.map((b) => { const c = rows[scene][b.name]; return `${b.name} ${c.ms.toFixed(2)} ms (${c.runs.join(' ')}), ${c.calls} calls, ${c.triangles} tris, ${c.programs} programs`; }).join('  |  '));
  }
} finally {
  await browser.close();
}
const result = { date: new Date().toISOString(), gl, renderer, effects, viewport: [width, height], dpr, rounds, framesPerRun: FRAMES, builds, rows };
if (process.env.LOOK_OUT) { mkdirSync(path.dirname(path.resolve(process.env.LOOK_OUT)), { recursive: true }); writeFileSync(path.resolve(process.env.LOOK_OUT), JSON.stringify(result, null, 2) + '\n'); }
console.log(`${gl}${renderer ? ` (${renderer})` : ''}, effects ${effects ? 'on' : 'off'}${drive ? ', gas and boost held' : ''}, ${width}x${height} @${dpr}, median of ${FRAMES} frames, ${rounds} rounds`);
