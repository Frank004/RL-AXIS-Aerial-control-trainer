// The stylesheet, read as text: rules that went wrong once and that a test can hold in place without a browser.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const diagSource = readFileSync(new URL('../src/app/diag.ts', import.meta.url), 'utf8');

/** Every rule of the sheet, flat: the rules inside an `@media` block are lifted out with the block's condition. */
function rules(): { media: string; selector: string; body: string }[] {
  const found: { media: string; selector: string; body: string }[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const walk = (src: string, media: string) => {
    let i = 0;
    while (i < src.length) {
      const open = src.indexOf('{', i);
      if (open < 0) break;
      let depth = 1, j = open + 1;
      while (j < src.length && depth > 0) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
      const head = src.slice(i, open).trim(), body = src.slice(open + 1, j - 1);
      if (head.startsWith('@media')) walk(body, head);
      else if (!head.startsWith('@')) found.push({ media, selector: head, body });
      i = j;
    }
  };
  walk(text, '');
  return found;
}
const all = rules();
const selectorsOf = (r: { selector: string }) => r.selector.split(',').map((s) => s.trim());

describe('the stick calibrator of Settings › Controls stays in the page', () => {
  it('no rule lifts `.diag` out of the flow: the `?diag` readout has a class of its own', () => {
    const lifted = all.filter((r) => selectorsOf(r).some((s) => /(^|\s)\.diag(\s|$|:)/.test(s)) && /position\s*:\s*(fixed|absolute)/.test(r.body));
    expect(lifted).toEqual([]);
    expect(all.some((r) => selectorsOf(r).includes('.diag-readout') && /position\s*:\s*fixed/.test(r.body))).toBe(true);
    expect(diagSource).toContain("el.className = 'diag-readout'");
    expect(diagSource).not.toMatch(/className = 'diag'/);
  });
});

describe('buttons in play show their drawing where there is no room for their word', () => {
  it('hides the word on a narrow window and on a phone held sideways, and keeps the button a full touch target', () => {
    for (const media of ['@media (max-width: 860px)', '@media (max-height: 520px) and (orientation: landscape)']) {
      const inBlock = all.filter((r) => r.media === media);
      expect(inBlock.some((r) => selectorsOf(r).includes('.hud-btn .hud-btn-text') && /display\s*:\s*none/.test(r.body))).toBe(true);
      const size = inBlock.find((r) => selectorsOf(r).includes('.btn.small.hud-btn'));
      expect(size?.body).toMatch(/width\s*:\s*44px/);
      expect(size?.body).toMatch(/min-height\s*:\s*44px/);
    }
  });
});

describe('the Rings setup is a page, not a card', () => {
  it('the overlay under it drops its padding and its backdrop, and only the middle part scrolls', () => {
    const full = all.find((r) => r.media === '' && selectorsOf(r).includes('#overlay.full'));
    expect(full?.body).toMatch(/padding\s*:\s*0/);
    const page = all.find((r) => r.media === '' && selectorsOf(r).includes('.rings-screen'));
    expect(page?.body).toMatch(/inset\s*:\s*0/);
    expect(page?.body).toMatch(/overflow\s*:\s*hidden/);
    const scroll = all.find((r) => r.media === '' && selectorsOf(r).includes('.rings-scroll'));
    expect(scroll?.body).toMatch(/overflow\s*:\s*auto/);
    // The level list shows every level: it never scrolls inside the page.
    const list = all.filter((r) => selectorsOf(r).includes('.rings-lvl-list'));
    expect(list.length).toBeGreaterThan(0);
    for (const r of list) expect(r.body).not.toMatch(/max-height|overflow\s*:\s*(auto|scroll)/);
  });
});
