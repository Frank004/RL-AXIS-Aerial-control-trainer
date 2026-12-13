/**
 * Local stand-in for the Vercel static deployment, used only by the header test suite.
 *
 * It serves `dist/` and puts on every response exactly the headers `vercel.json` declares for that
 * path. No dependencies. Two listeners in one process:
 *
 *  - the app origin (AXIS_HEADERS_PORT, default 4328): `dist/` with the `vercel.json` headers;
 *  - a second origin (AXIS_EMBED_PORT, default 4338): the same `dist/` with NO security headers,
 *    plus two pages that put AXIS in an iframe: `/embed/protected` frames the app origin and
 *    `/embed/control` frames this header-less copy. The control proves the embedding page works,
 *    so an empty frame on the protected one is the policy and not a broken test page.
 *
 * What it does not reproduce: anything Vercel adds by itself (HSTS, cache headers, its 404 page,
 * compression). Those are checked on a real preview deployment, see docs/SECURITY_HEADERS.md.
 *
 * Run: `npm run build && node scripts/serve-with-headers.ts`
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface HeaderRule { source: string; match: RegExp; headers: [key: string, value: string][] }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A `source` as a pattern. Vercel reads it with path-to-regexp; only the part this project uses
 * is implemented: literal path text and unnamed regex groups such as `(.*)`. Named segments
 * (`:path*`) and anything else are refused, so a rule is never applied differently from Vercel
 * without anyone noticing.
 */
export function compileSource(source: string): RegExp {
  if (!source.startsWith('/')) throw new Error(`vercel.json: header source must start with "/": ${source}`);
  if (/[:?+{}[\]\\^$|]/.test(source.replaceAll('(.*)', ''))) throw new Error(`vercel.json: header source syntax not supported by the local server: ${source}`);
  const body = source.split('(.*)').map((s) => s.replace(/[.*()\\]/g, '\\$&')).join('(.*)');
  return new RegExp(`^${body}$`);
}

/** The `headers` rules of a parsed `vercel.json`. Throws on anything it would not apply the way Vercel does. */
export function parseHeaderRules(config: unknown): HeaderRule[] {
  if (!isRecord(config)) throw new Error('vercel.json: not an object');
  const list = config.headers ?? [];
  if (!Array.isArray(list)) throw new Error('vercel.json: "headers" must be an array');
  return list.map((rule: unknown) => {
    if (!isRecord(rule) || typeof rule.source !== 'string' || !Array.isArray(rule.headers)) throw new Error('vercel.json: a header rule needs "source" and "headers"');
    const extra = Object.keys(rule).filter((k) => k !== 'source' && k !== 'headers');
    if (extra.length) throw new Error(`vercel.json: header rule option not supported by the local server: ${extra.join(', ')}`);
    const headers = rule.headers.map((h: unknown): [string, string] => {
      if (!isRecord(h) || typeof h.key !== 'string' || typeof h.value !== 'string') throw new Error('vercel.json: a header needs a string "key" and "value"');
      return [h.key, h.value];
    });
    return { source: rule.source, match: compileSource(rule.source), headers };
  });
}

export function loadHeaderRules(file: string): HeaderRule[] {
  return parseHeaderRules(JSON.parse(readFileSync(file, 'utf8')));
}

/** Headers for a request path: every matching rule applies, a later rule replaces an earlier one's key. */
export function headersFor(rules: readonly HeaderRule[], pathname: string): Record<string, string> {
  const out = new Map<string, [string, string]>();
  for (const r of rules) if (r.match.test(pathname)) for (const [k, v] of r.headers) out.set(k.toLowerCase(), [k, v]);
  return Object.fromEntries(out.values());
}

// With `nosniff`, a script or stylesheet sent with the wrong type is refused: every type the build emits is listed.
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

type Extra = (pathname: string) => { type: string; body: string } | null;

function staticHandler(root: string, rules: readonly HeaderRule[], extra?: Extra) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    let pathname = '/';
    try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname); } catch { /* malformed escape: treated as not found below */ pathname = '\0'; }
    const send = (status: number, type: string, body: Buffer | string) => {
      res.writeHead(status, { ...headersFor(rules, pathname), 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') { send(405, 'text/plain; charset=utf-8', 'Method not allowed'); return; }
    const page = extra?.(pathname);
    if (page) { send(200, page.type, page.body); return; }
    const file = normalize(join(root, pathname.endsWith('/') ? `${pathname}index.html` : pathname));
    if (pathname.includes('\0') || !(file === root || file.startsWith(root + sep))) { send(404, 'text/plain; charset=utf-8', 'Not found'); return; }
    try {
      if (!(await stat(file)).isFile()) throw new Error('not a file');
      send(200, TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', await readFile(file));
    } catch {
      send(404, 'text/plain; charset=utf-8', 'Not found');
    }
  };
}

function embedPage(title: string, src: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>`
    + `<body><h1>${title}</h1><iframe id="axis" title="AXIS" width="900" height="600" src="${src}"></iframe></body></html>`;
}

export interface Servers { app: Server; embed: Server; close(): Promise<void> }

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((ok, fail) => { server.once('error', fail); server.listen(port, host, () => { server.off('error', fail); ok(); }); });
}

export async function start(o: { root: string; vercelJson: string; host: string; appPort: number; embedPort: number }): Promise<Servers> {
  const root = resolve(o.root);
  if (!(await stat(join(root, 'index.html')).catch(() => null))?.isFile()) throw new Error(`${root} has no index.html: run "npm run build" first`);
  const rules = loadHeaderRules(o.vercelJson);
  const appOrigin = `http://${o.host}:${o.appPort}`;
  const pages: Record<string, string> = {
    '/embed/protected': embedPage('Embeds AXIS served with the vercel.json headers', `${appOrigin}/`),
    '/embed/control': embedPage('Embeds AXIS served without headers (control)', '/'),
  };
  const app = createServer((req, res) => { void staticHandler(root, rules)(req, res); });
  const embed = createServer((req, res) => { void staticHandler(root, [], (p) => (p in pages ? { type: 'text/html; charset=utf-8', body: pages[p] } : null))(req, res); });
  await listen(app, o.appPort, o.host);
  await listen(embed, o.embedPort, o.host);
  const end = (s: Server) => new Promise<void>((ok) => { s.close(() => ok()); s.closeAllConnections(); });
  return { app, embed, close: async () => { await Promise.all([end(app), end(embed)]); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = fileURLToPath(new URL('..', import.meta.url));
  const host = process.env.AXIS_HEADERS_HOST || '127.0.0.1';
  const appPort = Number(process.env.AXIS_HEADERS_PORT) || 4328;
  const embedPort = Number(process.env.AXIS_EMBED_PORT) || 4338;
  const servers = await start({ root: join(here, 'dist'), vercelJson: join(here, 'vercel.json'), host, appPort, embedPort });
  console.log(`AXIS with vercel.json headers: http://${host}:${appPort}/`);
  console.log(`Embedding pages (no headers):  http://${host}:${embedPort}/embed/protected  http://${host}:${embedPort}/embed/control`);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { void servers.close().then(() => process.exit(0)); });
}
