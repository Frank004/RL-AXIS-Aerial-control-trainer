// Pictures of Rings for a before-and-after gallery (docs/COMPARATIVAS.md): the same maps, the same camera and the same
// moments from two or more served builds, or from one build opened in two ways.
//
//   node scripts/compare/shoot.ts before=http://127.0.0.1:4331 after=http://127.0.0.1:4332 out=/tmp/shots
//   node scripts/compare/shoot.ts before=http://127.0.0.1:4331 after=http://127.0.0.1:4331 query=before:kit=old out=/tmp/shots
//
// Each `name=http…` is a side of the comparison: a served build (`vite preview`), never the dev server someone plays on.
// A picture is saved as `<map>-<moment>-<name>.jpg`, the moments being `rest` (the car on its pad) and, with `fly=1`,
// `fly` (gas and boost held for a while). The HUD and the overlays are hidden: the pictures are of the world.
//
//   out=<folder>               where the pictures go (made if missing); best outside the repository
//   maps=beach,forest@5        which Rings maps (default: the seven); `@5` starts a map at a level
//   fly=1                      also a picture in flight; t=1400 is how long gas and boost are held before it (ms)
//   query=name:key=value&k=v   more in the address of one side, as in scripts/perf/look.ts
//   prefs=name:{"realistic":true}   settings of one side, as JSON; «Graphics effects» is on unless told otherwise
//   size=1600x900              viewport; dpr=1 its pixel ratio
//   format=jpeg|png            jpeg (default, quality=85) is what a gallery page takes; png to look at details
//   gl=gpu|swiftshader         graphics card (default) or WebGL on the processor, which draws in low detail
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const MAPS = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'gauntlet'];
const args = process.argv.slice(2).map((a) => { const i = a.indexOf('='); return [a.slice(0, i), a.slice(i + 1)] as const; });
const opt = (k: string, d: string): string => args.find(([key, v]) => key === k && !/^https?:/.test(v))?.[1] ?? d;
const sides = args.filter(([, v]) => /^https?:/.test(v)).map(([name, url]) => ({ name, url: url.replace(/\/$/, '') }));
/** What every `key=name:rest` argument says of each side. */
const perSide = (k: string): Map<string, string> => new Map(args.filter(([key]) => key === k).map(([, v]) => { const i = v.indexOf(':'); return [v.slice(0, i), v.slice(i + 1)] as const; }));
const query = perSide('query'), prefs = perSide('prefs');
const out = opt('out', '');
if (!sides.length || !out || sides.some((s) => !s.name)) {
  console.error('usage: node scripts/compare/shoot.ts <name>=<url> [<name>=<url> ...] out=<folder> [maps=…] [fly=1] [query=<name>:k=v] [prefs=<name>:{json}]');
  process.exit(2);
}
const folder = path.resolve(out);
mkdirSync(folder, { recursive: true });
const maps = opt('maps', MAPS.join(',')).split(',').filter((m) => MAPS.includes(m.split('@')[0]));
const fly = opt('fly', '0') === '1', hold = Number(opt('t', '1400'));
const [width, height] = opt('size', '1600x900').split('x').map(Number);
const dpr = Number(opt('dpr', '1'));
const png = opt('format', 'jpeg') === 'png', quality = Number(opt('quality', '85'));
const gpu = opt('gl', 'gpu') !== 'swiftshader';
const GL_ARGS = gpu
  ? [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const browser = await chromium.launch({ args: GL_ARGS });
let errors = 0;
try {
  for (const scene of maps) for (const side of sides) {
    const [map, level] = scene.split('@');
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
    page.on('pageerror', (e) => { errors++; console.error(`[${side.name} ${scene}] ${e.message}`); });
    // A real controller on this machine must not press anything.
    await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, writable: true, value: () => [null, null, null, null] }); });
    const stored = { effects: true, ...(level ? { ringsStartLevel: Number(level) } : {}), ...(JSON.parse(prefs.get(side.name) ?? '{}') as Record<string, unknown>) };
    await page.addInitScript((p) => { localStorage.setItem('axis.prefs.v1', JSON.stringify(p)); }, stored);
    // The resolution is held, so one side is not drawn smaller than the other on a busy machine.
    const more = query.get(side.name);
    await page.goto(`${side.url}/?diag=fixres${more ? '&' + more : ''}`);
    await page.locator('#menu').waitFor({ state: 'visible' });
    await page.locator('#menu [data-act="rings"]').click();
    await page.locator(`#overlay [data-act="rings-map"][data-v="${map}"]`).click();
    await page.locator('#overlay [data-act="rings-go"]').click();
    await page.locator('#hud .rings-hud-top').waitFor({ state: 'visible' });
    await page.waitForTimeout(gpu ? 2500 : 6000); // the camera lands, the level is built, every shader is compiled
    await page.addStyleTag({ content: '#hud, .diag-readout, .rings-banner, #overlay { visibility: hidden !important; }' });
    const shot = async (moment: string): Promise<void> => {
      const file = `${scene.replace('@', '-')}-${moment}-${side.name}.${png ? 'png' : 'jpg'}`;
      await page.screenshot(png ? { path: path.join(folder, file) } : { path: path.join(folder, file), type: 'jpeg', quality });
      console.log(file);
    };
    await shot('rest');
    if (fly) {
      await page.keyboard.down('KeyW'); await page.keyboard.down('KeyF');
      await page.waitForTimeout(hold);
      await shot('fly');
      await page.keyboard.up('KeyW'); await page.keyboard.up('KeyF');
    }
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`${folder}: ${width}x${height} @${dpr}, ${gpu ? 'graphics card' : 'software WebGL'}${errors ? `, ${errors} page error(s): look at them before showing anything` : ', no page errors'}`);
