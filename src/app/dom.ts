/**
 * DOM building without HTML injection.
 *
 * `html` is a tagged template. Only its literal parts (the text typed in the source file) are ever parsed as HTML.
 * Every `${value}` is put in afterwards through the DOM: as a text node where it sits between tags, with
 * `setAttribute` where it sits inside a quoted attribute value. A value is never parsed, so a string holding
 * `<img onerror=…>`, a quote or `</script>` shows up as those very characters and cannot add elements,
 * attributes or handlers. Nothing here depends on a Content-Security-Policy.
 *
 * Where a value may go:
 *  - between tags: text, a number, a node or fragment (another `html`), or a list of those. `null`, `undefined`, `false` and `''` add nothing.
 *  - in a quoted attribute value, alone or next to fixed text: `class="btn${on ? ' sel' : ''}"`, `data-v="${id}"`.
 *  - `?name="${flag}"`: the attribute `name` is present when the flag is truthy (`?checked`, `?data-focus`).
 *
 * Refused (throws): a value in a tag or attribute name, and a value in an attribute that runs or loads something
 * (`on…`, `style`, `href`, `src`, `srcdoc`, `action`, `formaction`). Set those from code, with DOM properties.
 */
export type Part = string | number | boolean | null | undefined | Node | readonly Part[];

const MARK = 'axis-hole-';
const MARK_RE = /axis-hole-(\d+):/g;
const WHOLE_RE = /^axis-hole-(\d+):$/;
/** Attributes whose value is code, a URL or CSS. They take no template values. */
const ACTIVE_ATTR = /^(on.*|style|srcdoc|href|src|action|formaction|xlink:href)$/i;

/** Elements whose content is not ordinary text. A browser keeps a hole there as plain characters (caught below); this covers parsers that do not. */
const RAW_TEXT = /^(script|style|textarea|title)$/i;

const templates = new WeakMap<TemplateStringsArray, HTMLTemplateElement>();

function eachNode(root: Node, visit: (n: Node) => void) {
  // Collected first: visiting replaces nodes.
  const all: Node[] = [];
  const walk = (n: Node) => { for (const c of Array.from(n.childNodes)) { all.push(c); walk(c); } };
  walk(root);
  all.forEach(visit);
}

function compile(strings: TemplateStringsArray): HTMLTemplateElement {
  if (!Array.isArray(strings) || !Array.isArray(strings.raw) || !Object.isFrozen(strings)) throw new TypeError('html must be used as a template tag');
  const holes = strings.length - 1;
  let src = '';
  for (let i = 0; i < strings.length; i++) {
    if (strings[i].includes(MARK)) throw new Error('html: reserved marker in template text');
    src += strings[i];
    if (i < holes) src += src.lastIndexOf('<') > src.lastIndexOf('>') ? `${MARK}${i}:` : `<!--${MARK}${i}:-->`;
  }
  const tpl = document.createElement('template');
  tpl.innerHTML = src;
  // Every hole must have landed where it can be filled safely; anything else is a mistake in the template.
  let found = 0;
  eachNode(tpl.content, (n) => {
    if (n.nodeType === 8) {
      if (!WHOLE_RE.test((n as Comment).data)) return;
      if (RAW_TEXT.test(n.parentNode?.nodeName ?? '')) throw new Error('html: a value cannot go in raw text (script, style, textarea, title)');
      found++;
      return;
    }
    if (n.nodeType !== 1) { if ((n.nodeValue ?? '').includes(MARK)) throw new Error('html: a value cannot go in raw text (script, style, textarea, title)'); return; }
    for (const a of Array.from((n as Element).attributes)) {
      if (a.name.includes(MARK)) throw new Error('html: a value cannot be a tag or attribute name; use ?name="${flag}"');
      const n2 = a.value.match(MARK_RE)?.length ?? 0;
      if (!n2) continue;
      if (a.name.startsWith('?') ? !WHOLE_RE.test(a.value) || ACTIVE_ATTR.test(a.name.slice(1)) : ACTIVE_ATTR.test(a.name)) throw new Error(`html: a value cannot go in the attribute "${a.name}"`);
      found += n2;
    }
  });
  if (found !== holes) throw new Error('html: a value sits where it cannot be filled in safely');
  templates.set(strings, tpl);
  return tpl;
}

/** Text for an attribute value: a flag reads "true" or "false", as `aria-pressed` wants. Only plain values: a node or a list in an attribute is a mistake. */
function attrText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') throw new TypeError('html: only text or a number can go in an attribute');
  return String(v);
}

function append(into: Node[], v: Part) {
  if (v === null || v === undefined || v === false || v === '') return;
  if (Array.isArray(v)) { for (const x of v) append(into, x); return; }
  into.push(typeof v === 'object' ? (v as Node) : document.createTextNode(String(v)));
}

export function html(strings: TemplateStringsArray, ...values: Part[]): DocumentFragment {
  const tpl = templates.get(strings) ?? compile(strings);
  const frag = document.importNode(tpl.content, true);
  eachNode(frag, (n) => {
    if (n.nodeType === 8) {
      const m = WHOLE_RE.exec((n as Comment).data);
      if (!m) return;
      const nodes: Node[] = [];
      append(nodes, values[+m[1]]);
      (n as Comment).replaceWith(...nodes);
    } else if (n.nodeType === 1) {
      const el = n as Element;
      for (const a of Array.from(el.attributes)) {
        if (!a.value.includes(MARK)) continue;
        if (a.name.startsWith('?')) {
          const on = !!values[+WHOLE_RE.exec(a.value)![1]];
          el.removeAttribute(a.name);
          if (on) el.setAttribute(a.name.slice(1), '');
        } else el.setAttribute(a.name, a.value.replace(MARK_RE, (_, i: string) => attrText(values[+i])));
      }
    }
  });
  return frag;
}

/** Replaces what `el` shows with the given parts. Text stays text. */
export function mount(el: Element, ...parts: Part[]): void {
  const nodes: Node[] = [];
  append(nodes, parts);
  el.replaceChildren(...nodes);
}
