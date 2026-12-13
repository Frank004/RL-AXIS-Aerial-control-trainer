import { expect } from 'vitest';

/**
 * Strings an attacker would try. The marker they aim to set is harmless: a property on the global object.
 * Each covers one way out of a text or attribute context: a tag, a quote that closes an attribute, an event
 * handler, an entity, a closing script tag, a script URL, and the `$` patterns `String.replace` expands.
 */
export const HOSTILE = [
  '<img src=x onerror="globalThis.__axisProbe=1">',
  '"><svg onload="globalThis.__axisProbe=1"></svg>',
  "' onmouseover='globalThis.__axisProbe=1' x='",
  '</script><script>globalThis.__axisProbe=1</script>',
  '&lt;b&gt;&amp;&#60;i&#62;<b>bold</b>',
  'javascript:globalThis.__axisProbe=1',
  "<a href=\"javascript:globalThis.__axisProbe=1\">$& $' $` {0}</a>",
] as const;

/** Tag names and attribute names of every element under `root`, in document order. Attribute values and text are left out on purpose. */
export function shape(root: ParentNode): string[] {
  return Array.from(root.querySelectorAll('*'), (el) => `${el.tagName.toLowerCase()}[${Array.from(el.attributes, (a) => a.name).sort().join(',')}]`);
}

/**
 * Elements that only exist if a hostile string was parsed as markup, and handler attributes anywhere.
 * The app has pictures of its own (the Rings map cards), so an `<img>` counts only with the payload's `src=x`;
 * any other added element is caught by comparing `shape` with the harmless render.
 */
export function injected(root: ParentNode): string[] {
  const found: string[] = [];
  for (const el of Array.from(root.querySelectorAll('*'))) {
    if (['SCRIPT', 'IFRAME', 'OBJECT', 'EMBED'].includes(el.tagName) || (el.tagName === 'IMG' && el.getAttribute('src') === 'x')) found.push(`<${el.tagName.toLowerCase()}>`);
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name)) found.push(`${el.tagName.toLowerCase()}@${a.name}`);
      if (/^\s*javascript:/i.test(a.value) && ['href', 'src', 'action', 'formaction', 'xlink:href'].includes(a.name)) found.push(`${el.tagName.toLowerCase()}@${a.name}=javascript:`);
    }
  }
  return found;
}

/**
 * The view built with a hostile value must have exactly the elements and attributes of the same view built with a
 * harmless one (`benign`), must carry the hostile string as readable text, and must have run nothing.
 */
export function expectInert(view: ParentNode, benign: ParentNode, literal?: string): void {
  expect(shape(view), 'same elements and attribute names as the harmless render').toEqual(shape(benign));
  expect(injected(view)).toEqual([]);
  if (literal !== undefined) expect(view.textContent ?? '', 'the hostile string is shown as text').toContain(literal);
  expect((globalThis as { __axisProbe?: unknown }).__axisProbe, 'no handler ran').toBeUndefined();
}

/** Puts a fragment in the live document, where a parsed `<img onerror>` or `<script>` would be active. */
export function attach(view: Node): HTMLElement {
  const host = document.createElement('div');
  host.append(view);
  document.body.append(host);
  return host;
}
