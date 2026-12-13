// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { html, mount } from '../../src/app/dom.ts';
import { HOSTILE, attach, expectInert, injected, shape } from './hostile.ts';

afterEach(() => { document.body.replaceChildren(); });

describe('the checks themselves', () => {
  // happy-dom never runs inline handlers, so "no handler ran" alone would pass on vulnerable code.
  // These two show the structural checks do catch markup built from a string.
  it('see an element made by parsing a hostile string', () => {
    const host = document.createElement('div');
    host.innerHTML = `<p>${HOSTILE[0]}</p>`; // the old way, on purpose
    expect(injected(host)).toEqual(['<img>', 'img@onerror']);
    const safe = document.createElement('div');
    safe.append(html`<p>${'pad'}</p>`);
    expect(shape(host)).not.toEqual(shape(safe));
  });
  it('see an attribute added by a quote that closes the value', () => {
    const host = document.createElement('div');
    host.innerHTML = `<input value="${'3" onfocus="globalThis.__axisProbe=1'}">`; // the old way, on purpose
    expect(injected(host)).toEqual(['input@onfocus']);
  });
});

describe('html: values between tags', () => {
  it.each(HOSTILE)('shows %j as text and adds no element', (bad) => {
    const view = attach(html`<p class="msg">Device: <span class="num">${bad}</span></p>`);
    const benign = attach(html`<p class="msg">Device: <span class="num">${'Xbox pad'}</span></p>`);
    expectInert(view, benign, bad);
    expect(view.querySelector('.num')!.textContent).toBe(bad);
    expect(view.querySelector('.num')!.childElementCount).toBe(0);
  });

  it('keeps numbers, skips empty values and takes nested fragments and lists', () => {
    const rows = [1, 2].map((n) => html`<li>${n}</li>`);
    const view = attach(html`<ul>${rows}${null}${undefined}${false}${''}</ul><b>${0}</b>${html`<i>${'x'}</i>`}`);
    expect(view.innerHTML).toBe('<ul><li>1</li><li>2</li></ul><b>0</b><i>x</i>');
  });

  it('does not parse a hostile string inside a list or a nested fragment', () => {
    const bad = HOSTILE[0];
    const view = attach(html`<tbody>${[bad].map((v) => html`<tr><td>${v}</td></tr>`)}</tbody>`);
    expect(view.querySelectorAll('img').length).toBe(0);
    expect(view.querySelector('td')!.textContent).toBe(bad);
  });

  it('builds select options and svg in place', () => {
    const view = attach(html`<select>${[1, 0.5].map((v) => html`<option value="${v}" ?selected="${v === 0.5}">${v}×</option>`)}</select>${html`<svg viewBox="0 0 16 16"><path d="M0 0"/></svg>`}`);
    const select = view.querySelector('select')!;
    expect(Array.from(select.options, (o) => o.textContent)).toEqual(['1×', '0.5×']);
    expect(select.value).toBe('0.5');
    expect(view.querySelector('svg')!.namespaceURI).toBe('http://www.w3.org/2000/svg');
  });
});

describe('html: values in attributes', () => {
  it.each(HOSTILE)('keeps %j inside the attribute it was given', (bad) => {
    const view = attach(html`<input type="number" value="${bad}" data-in="p-arrival"><button class="btn${' sel'}" data-v="${bad}" aria-label="clear ${bad}" title="${bad}">x</button>`);
    const benign = attach(html`<input type="number" value="${'3'}" data-in="p-arrival"><button class="btn${' sel'}" data-v="${'a'}" aria-label="clear ${'a'}" title="${'a'}">x</button>`);
    expectInert(view, benign);
    const input = view.querySelector('input')!, button = view.querySelector('button')!;
    expect(input.getAttribute('value')).toBe(bad);
    expect(button.getAttribute('data-v')).toBe(bad);
    expect(button.getAttribute('aria-label')).toBe(`clear ${bad}`);
    expect(button.getAttribute('title')).toBe(bad);
    expect(button.className).toBe('btn sel');
    expect(button.textContent).toBe('x');
  });

  it('writes flags as "true" and "false" and switches ?attributes on and off', () => {
    const view = attach(html`<button aria-pressed="${true}" ?data-focus="${true}"></button><button aria-pressed="${false}" ?data-focus="${false}"></button><input type="checkbox" ?checked="${1}">`);
    const [a, b] = Array.from(view.querySelectorAll('button'));
    expect(a.getAttribute('aria-pressed')).toBe('true');
    expect(a.hasAttribute('data-focus')).toBe(true);
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.hasAttribute('data-focus')).toBe(false);
    expect(view.querySelector('input')!.checked).toBe(true);
    expect(view.innerHTML).not.toContain('?');
  });

  it('a hostile flag value only switches the attribute on', () => {
    const view = attach(html`<input type="checkbox" ?checked="${HOSTILE[1]}">`);
    expect(shape(view)).toEqual(['input[checked,type]']);
    expect(view.querySelector('input')!.getAttribute('checked')).toBe('');
  });
});

describe('html: places a value may not go', () => {
  const bad = 'globalThis.__axisProbe=1';
  it('refuses event handlers, style and URLs', () => {
    expect(() => html`<button onclick="${bad}">x</button>`).toThrow(/attribute "onclick"/);
    expect(() => html`<img onerror="${bad}">`).toThrow(/attribute "onerror"/);
    expect(() => html`<p style="color:${bad}">x</p>`).toThrow(/attribute "style"/);
    expect(() => html`<a href="${bad}">x</a>`).toThrow(/attribute "href"/);
    expect(() => html`<img src="${bad}">`).toThrow(/attribute "src"/);
    expect(() => html`<iframe srcdoc="${bad}"></iframe>`).toThrow(/attribute "srcdoc"/);
    expect(() => html`<button ?onclick="${bad}">x</button>`).toThrow(/attribute "\?onclick"/);
  });
  it('refuses a value as a tag, an attribute name or a bare attribute', () => {
    expect(() => html`<button ${'data-focus'}>x</button>`).toThrow(/tag or attribute name/);
    expect(() => html`<button ${'on'}click="x">x</button>`).toThrow(/tag or attribute name/);
    expect(() => html`<${'img'} src="x">`).toThrow(/^html: /);
    expect(() => html`<button class=${'btn'} ${bad}>x</button>`).toThrow(/tag or attribute name/);
  });
  it('refuses a value inside script, style or textarea text', () => {
    expect(() => html`<script>${bad}</script>`).toThrow(/raw text/);
    expect(() => html`<style>${bad}</style>`).toThrow(/raw text/);
    expect(() => html`<textarea>${bad}</textarea>`).toThrow(/raw text/);
  });
  it('refuses a node or a list as an attribute value', () => {
    expect(() => html`<p title="${[1, 2] as never}">x</p>`).toThrow(TypeError);
    expect(() => html`<p title="${document.createElement('b') as never}">x</p>`).toThrow(TypeError);
  });
  it('cannot be called with text that is not a template literal', () => {
    const forged = Object.assign([`<img src=x onerror="${bad}">`], { raw: ['x'] });
    expect(() => html(forged as unknown as TemplateStringsArray)).toThrow(TypeError);
    expect(() => (html as unknown as (s: string) => unknown)('<b>x</b>')).toThrow(TypeError);
  });
  it('static style, href and handlers typed in the template are left as written', () => {
    const view = attach(html`<p style="margin-top:8px"><a class="link" href="https://example.com/" rel="noopener">${'x'}</a></p>`);
    expect(view.querySelector('p')!.getAttribute('style')).toBe('margin-top:8px');
    expect(view.querySelector('a')!.getAttribute('href')).toBe('https://example.com/');
  });
});

describe('mount', () => {
  it.each(HOSTILE)('replaces the content and keeps %j as text', (bad) => {
    const host = attach(html`<div id="box"><b>old</b></div>`).querySelector<HTMLElement>('#box')!;
    mount(host, bad, html`<small>${bad}</small>`);
    expect(shape(host)).toEqual(['small[]']);
    expect(host.textContent).toBe(bad + bad);
    mount(host);
    expect(host.childNodes.length).toBe(0);
  });
});
