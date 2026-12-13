// Turns the JSON written by the perf specs into tests/.artifacts/perf/<label>/summary.md, and
// lists every label measured so far side by side in tests/.artifacts/perf/comparison.md.
// Runs as the harness's global teardown.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { LABEL, OUT_DIR } from './lib.ts';

/* The specs own the shape of these files; the report only reads the fields it prints. */
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const read = (dir: string, name: string): Json | null => {
  const p = path.join(dir, `${name}.json`);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
};
const kB = (bytes: number) => (bytes / 1000).toFixed(2);
const table = (head: string[], rows: (string | number)[][]) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');

function hostLines(h: Json): string[] {
  return [
    `- Build: \`${h.measuredBuild}\` (label \`${h.label}\`), measured ${h.date}`,
    `- Machine: ${h.cpu}, ${h.memoryGB} GB, ${h.os}; load average at the end ${h.loadAverage.join(' / ')}`,
    `- Browser: ${h.browser} (Playwright, headless), WebGL mode \`${h.gl}\`, vsync ${h.vsync === false ? 'off' : 'on'}; Node ${h.node}`,
    ...(h.note ? [`- Note: ${h.note}`] : []),
  ];
}

function summary(dir: string): string {
  const load = read(dir, 'load'), models = read(dir, 'model-load'), frames = read(dir, 'frames'), cycles = read(dir, 'cycles'), restarts = read(dir, 'restarts'), open = read(dir, 'rings-open');
  const out: string[] = [`# AXIS performance run: ${LABEL}`, ''];
  const host = (load ?? frames ?? cycles ?? restarts ?? models)?.host;
  if (host) out.push(...hostLines(host), '');

  if (load) {
    const kinds = Object.entries(load.toMenu.byKind as Record<string, Json>);
    out.push('## Load: what the menu needs', '',
      `JavaScript to reach the menu: **${kB(load.jsToMenu.gzipBytes)} kB gzip** (${kB(load.jsToMenu.rawBytes)} kB minified, ${kB(load.jsToMenu.brotliBytes)} kB brotli) in ${load.jsToMenu.requests} file(s).${load.jsAfterMenu?.requests ? ` Fetched after the menu was up, not counted: ${load.jsAfterMenu.requests} script(s), ${kB(load.jsAfterMenu.gzipBytes)} kB gzip.` : ''}`, '',
      table(['Type', 'Requests', 'On the wire kB', 'Raw kB', 'gzip kB', 'brotli kB'], [
        ...kinds.map(([k, t]) => [k, t.requests, kB(t.wireBytes), kB(t.rawBytes), kB(t.gzipBytes), kB(t.brotliBytes)]),
        ['**total**', load.toMenu.total.requests, kB(load.toMenu.total.wireBytes), kB(load.toMenu.total.rawBytes), kB(load.toMenu.total.gzipBytes), kB(load.toMenu.total.brotliBytes)],
      ]), '',
      '"On the wire" is what `vite preview` sent (it gzips text, not models or fonts). gzip and brotli are computed from each body with Node zlib defaults.', '',
      `Fonts requested in Spanish: ${load.toMenuSpanish.byKind.font?.requests ?? 0} (${kB(load.toMenuSpanish.byKind.font?.wireBytes ?? 0)} kB).`, '',
      '### Shipped in the build', '',
      table(['Extension', 'Files', 'kB'], Object.entries(load.dist as Record<string, Json>).map(([ext, v]) => [ext, v.files, kB(v.bytes)])), '');
  }
  if (models) {
    const row = (name: string, m: Json) => [name, m.runs, m.modelsToMenuMs.p50, `${m.modelsToMenuMs.min}–${m.modelsToMenuMs.max}`, m.fetchSpanMs.p50, m.overlapMs.p50, m.navToMenuMs.p50];
    out.push('## Model load time', '',
      table(['Network', 'Runs', 'First model request → menu, median ms', 'min–max', 'Fetch span median ms', 'Overlap median ms', 'Navigation → menu median ms'], [
        row('localhost', models.localhost),
        row(`throttled (${models.throttled.conditions.latencyMs} ms latency, ${models.throttled.conditions.downloadMbit} Mbit/s)`, models.throttled),
      ]), '', 'Timings depend on how busy the machine is. Cold cache on every run.', '');
  }
  if (open) {
    const row = (name: string, m: Json) => [name, m.runs, m.menuToRequestMs.p50, m.menuToFetchedMs.p50, `${m.menuToFetchedMs.min}–${m.menuToFetchedMs.max}`, m.longTasksAfterMenu, m.clickAtOnceToSetupMs.p50, `${m.clickAtOnceToSetupMs.min}–${m.clickAtOnceToSetupMs.max}`];
    out.push('## Rings chunk: when it is fetched, and the first opening', '',
      table(['Network', 'Runs', 'Menu → chunk requested, median ms', 'Menu → chunk fetched, median ms', 'min–max', 'Long tasks after the menu (all runs)', 'Rings clicked as the menu shows → setup on screen, median ms', 'min–max'], [
        row('localhost', open.localhost),
        row(`throttled (${open.throttled.conditions.latencyMs} ms latency, ${open.throttled.conditions.downloadMbit} Mbit/s)`, open.throttled),
      ]), '', 'Cold cache on every run. The last two columns are the worst case: the player opens Rings before the background fetch has had any time.', '');
  }
  if (frames) {
    out.push(`## Frames (${frames.warmupSeconds} s warm-up, ${frames.measureSeconds} s measured)`, '',
      `Renderer: ${frames.scenarios[0]?.env.glRenderer}. Viewport ${frames.scenarios[0]?.page.viewport.join('×')}, DPR ${frames.scenarios[0]?.page.devicePixelRatio}, settings: ${frames.scenarios[0]?.page.prefs}.`, '',
      table(['Scenario', 'Frames', 'p50 ms', 'p95 ms', 'max ms', 'fps', 'Frames > 50 ms', 'Long tasks (n / total ms)', 'Main thread ms/frame (of which script)', 'Draw calls p50 / max', 'Triangles p50', 'Geometries', 'Textures', 'Programs', 'Resolution scale'],
        frames.scenarios.map((s: Json) => [s.name, s.frameMs.n, s.frameMs.p50, s.frameMs.p95, s.frameMs.max, s.fps, s.framesOver50ms, `${s.longTasks.count} / ${s.longTasks.totalMs}`, s.mainThread ? `${s.mainThread.taskMsPerFrame} (${s.mainThread.scriptMsPerFrame})` : '–', `${s.drawCallsPerFrame.p50} / ${s.drawCallsPerFrame.max}`, s.trianglesPerFrame.p50, s.memory.geometries, s.memory.textures, s.memory.programs, s.env.dynamicResolutionScale])), '',
      'What each scenario was seen doing when it ended:', '',
      ...frames.scenarios.filter((s: Json) => Object.keys(s.observed ?? {}).length).map((s: Json) => `- ${s.name}: ${Object.entries(s.observed).map(([k, v]) => `${k} ${v}`).join(', ')}`), '',
      'Frame times are comparable only between runs on the same machine under the same conditions. With vsync on, a machine that keeps up reports the refresh interval (16.7 ms at 60 Hz) whatever the frame costs: read the main-thread column, or run with AXIS_PERF_VSYNC=off. The app lowers its render resolution when frames run long (last column), which hides part of any slowdown.', '');
  }
  if (cycles) {
    const g = cycles.growth;
    out.push(`## Map cycling (${cycles.cycles} cycles × ${cycles.mapsPerCycle} maps after one warm-up cycle)`, '',
      table(['Resource', 'First', 'Last', 'Min', 'Max', 'Sustained growth'], Object.entries(g as Record<string, Json>).map(([k, v]) => [k, v.first, v.last, v.min, v.max, v.sustained ? '**yes**' : 'no'])), '',
      `Samples (geometries/textures/programs/heap MB): ${cycles.samples.map((s: Json) => `${s.geometries}/${s.textures}/${s.programs}/${s.jsHeapMB}`).join(', ')}`, '');
  }
  if (restarts) {
    const kinds = Object.keys(restarts.growth);
    out.push(`## Stop and start (${restarts.restarts} restarts after a warm-up, a Rings run in each)`, '',
      'Live WebGL objects: created by the page and not deleted, counted on the GL context itself.', '',
      table(['Object', 'First', 'Last', 'Min', 'Max', 'Sustained growth', 'With the app stopped'], Object.entries(restarts.growth as Record<string, Json>).map(([k, v]) => [k, v.first, v.last, v.min, v.max, v.sustained ? '**yes**' : 'no', restarts.stopped[k]])), '',
      `Samples (${kinds.join('/')}): ${restarts.samples.map((s: Json) => kinds.map((k) => s[k]).join('/')).join(', ')}`, '');
  }
  return out.join('\n');
}

function comparison(root: string): string {
  const rows: (string | number)[][] = [];
  for (const label of readdirSync(root).sort()) {
    const dir = path.join(root, label);
    const load = read(dir, 'load'), models = read(dir, 'model-load');
    if (!load) continue;
    const k = load.toMenu.byKind;
    rows.push([label, kB(load.jsToMenu.gzipBytes), kB(load.jsToMenu.rawBytes), kB(k.stylesheet?.gzipBytes ?? 0), load.toMenu.total.requests, kB(load.toMenu.total.wireBytes), kB(load.toMenu.total.gzipBytes),
      `${k.font?.requests ?? 0} / ${kB(k.font?.wireBytes ?? 0)}`, `${(load.dist['.woff2']?.files ?? 0) + (load.dist['.woff']?.files ?? 0)} / ${kB((load.dist['.woff2']?.bytes ?? 0) + (load.dist['.woff']?.bytes ?? 0))}`,
      models ? models.localhost.modelsToMenuMs.p50 : '–', models ? models.throttled.modelsToMenuMs.p50 : '–']);
  }
  return ['# AXIS performance: load comparison', '',
    table(['Label', 'JS to menu gzip kB', 'JS minified kB', 'CSS gzip kB', 'Requests to menu', 'Transfer to menu kB (preview server)', 'Transfer to menu kB (all gzip)', 'Fonts fetched n / kB', 'Fonts shipped n / kB', 'Models → menu ms (localhost)', 'Models → menu ms (throttled)'], rows), ''].join('\n');
}

export default function report(): void {
  if (!existsSync(OUT_DIR)) return;
  writeFileSync(path.join(OUT_DIR, 'summary.md'), summary(OUT_DIR));
  const root = path.dirname(OUT_DIR);
  writeFileSync(path.join(root, 'comparison.md'), comparison(root));
  console.log(`\nperf: results in ${path.relative(process.cwd(), OUT_DIR)}/ (summary.md), comparison in ${path.relative(process.cwd(), path.join(root, 'comparison.md'))}`);
}
