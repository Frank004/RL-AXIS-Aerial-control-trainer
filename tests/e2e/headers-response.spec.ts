import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { compileSource, headersFor, parseHeaderRules } from '../../scripts/serve-with-headers.ts';
import { EMBED_ORIGIN } from './headers-env.ts';

/**
 * The headers each kind of response carries. Two checks, on purpose:
 *  - they equal what vercel.json declares (the server applies the file, nothing more or less);
 *  - they satisfy the requirements written out below, independent of the file, so that loosening
 *    vercel.json fails here even though the server would follow it faithfully.
 */
interface VercelConfig { framework?: string; buildCommand?: string; outputDirectory?: string; headers?: { source: string; headers: { key: string; value: string }[] }[] }
const config = JSON.parse(readFileSync(fileURLToPath(new URL('../../vercel.json', import.meta.url)), 'utf8')) as VercelConfig;
const declared = Object.fromEntries((config.headers ?? []).flatMap((r) => r.headers.map((h) => [h.key.toLowerCase(), h.value])));

/** `directive -> sources` of a Content-Security-Policy value. */
function directives(policy: string): Map<string, string[]> {
  return new Map(policy.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...sources]) => [name, sources]));
}

function expectSecurityHeaders(headers: Record<string, string>, what: string) {
  for (const [key, value] of Object.entries(declared)) expect(headers[key], `${what}: ${key} as declared in vercel.json`).toBe(value);

  const csp = directives(headers['content-security-policy']);
  expect(csp.get('default-src'), what).toEqual(["'self'"]);
  expect(csp.get('script-src'), what).toEqual(["'self'"]);
  for (const d of ['object-src', 'base-uri', 'form-action', 'frame-ancestors']) expect(csp.get(d), `${what}: ${d}`).toEqual(["'none'"]);
  for (const [name, sources] of csp) {
    for (const s of sources) {
      // Own origin only: no other host, no scheme-wide source, no wildcard, nothing that runs strings as code.
      // No 'unsafe-inline' in any directive either: not for scripts, not for <style>, not for style attributes.
      expect(["'self'", "'none'"], `${what}: ${name} ${s}`).toContain(s);
    }
  }
  expect(headers['content-security-policy'], `${what}: no 'unsafe-*' keyword anywhere in the policy`).not.toMatch(/unsafe/i);
  expect(csp.has('style-src-attr'), `${what}: style attributes fall under style-src 'self'`).toBe(false);
  expect(csp.get('style-src'), what).toEqual(["'self'"]);
  expect(headers['x-content-type-options'], what).toBe('nosniff');
  expect(headers['x-frame-options'], what).toBe('DENY');
  expect(headers['referrer-policy'], what).toBe('no-referrer');
  expect(headers['cross-origin-opener-policy'], what).toBe('same-origin');
  expect(headers['permissions-policy'], what).toMatch(/(^|,\s*)gamepad=\(self\)(,|$)/);
}

test.describe('response headers', () => {
  test('vercel.json keeps its build settings and declares one rule for every path', () => {
    expect(config.framework).toBe('vite');
    expect(config.buildCommand).toBe('npm run build');
    expect(config.outputDirectory).toBe('dist');
    expect((config.headers ?? []).map((r) => r.source)).toEqual(['/(.*)']);
  });

  test('HTML, JS, CSS, GLB, fonts, images and a missing path all carry them', async ({ request }) => {
    const index = await request.get('/');
    expect(index.status()).toBe(200);
    const html = await index.text();
    const script = /<script[^>]+src="([^"]+\.js)"/.exec(html)?.[1];
    const sheet = /<link[^>]+href="([^"]+\.css)"/.exec(html)?.[1];
    expect(script, 'the built page names its script').toBeTruthy();
    expect(sheet, 'the built page names its stylesheet').toBeTruthy();
    expect(html, 'no inline script in the built page').not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/);
    expect(html, 'no inline style in the built page').not.toMatch(/<style|\sstyle=/);
    const css = await (await request.get(sheet!)).text();
    const woff2 = /url\(([^)]+\.woff2)\)/.exec(css)?.[1];
    const woff = /url\(([^)]+\.woff)\)/.exec(css)?.[1];
    expect(woff2 && woff, 'the stylesheet names its fonts').toBeTruthy();

    const expected: [path: string, status: number, type: RegExp][] = [
      ['/', 200, /^text\/html/],
      ['/index.html', 200, /^text\/html/],
      [script!, 200, /^text\/javascript/],
      [sheet!, 200, /^text\/css/],
      ['/models/rally.glb', 200, /^model\/gltf-binary/],
      ['/models/box.glb', 200, /^model\/gltf-binary/],
      [woff2!, 200, /^font\/woff2/],
      [woff!, 200, /^font\/woff$/],
      ['/rings/beach.jpg', 200, /^image\/jpeg/],
      ['/flags/pr.svg', 200, /^image\/svg\+xml/],
      ['/favicon.svg', 200, /^image\/svg\+xml/],
      ['/no-such-page', 404, /^text\/plain/],
    ];
    for (const [path, status, type] of expected) {
      const r = await request.get(path);
      expect(r.status(), path).toBe(status);
      expect(r.headers()['content-type'], path).toMatch(type);
      expectSecurityHeaders(r.headers(), path);
    }
  });

  test('the second origin used as a control sends none of them', async ({ request }) => {
    const r = await request.get(`${EMBED_ORIGIN}/`);
    expect(r.status()).toBe(200);
    for (const key of Object.keys(declared)) expect(r.headers()[key], key).toBeUndefined();
  });

  test('the local server refuses vercel.json rules it would not apply like Vercel', () => {
    expect(compileSource('/(.*)').test('/assets/a.js')).toBe(true);
    expect(compileSource('/assets/(.*)').test('/models/box.glb')).toBe(false);
    expect(compileSource('/a.b').test('/aXb')).toBe(false);
    expect(() => compileSource('/:path*')).toThrow(/not supported/);
    expect(() => compileSource('/(a|b)')).toThrow(/not supported/);
    expect(() => parseHeaderRules({ headers: [{ source: '/(.*)', has: [{ type: 'host', value: 'x' }], headers: [] }] })).toThrow(/not supported/);
    expect(() => parseHeaderRules({ headers: [{ source: '/(.*)', headers: [{ key: 'X-A' }] }] })).toThrow(/string/);
    const rules = parseHeaderRules({ headers: [{ source: '/(.*)', headers: [{ key: 'X-A', value: '1' }, { key: 'X-B', value: '1' }] }, { source: '/assets/(.*)', headers: [{ key: 'x-a', value: '2' }] }] });
    expect(headersFor(rules, '/index.html')).toEqual({ 'X-A': '1', 'X-B': '1' });
    expect(headersFor(rules, '/assets/a.js')).toEqual({ 'x-a': '2', 'X-B': '1' });
  });
});
