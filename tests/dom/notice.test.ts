// @vitest-environment happy-dom
import indexHtml from '../../index.html?raw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '../../src/app/i18n.ts';
import { showNotice, warnOnSaveError } from '../../src/app/notice.ts';
import { store } from '../../src/app/store.ts';
import { HOSTILE, shape } from './hostile.ts';

let ui: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  ui = document.createElement('main');
  ui.id = 'ui';
  document.body.append(ui);
  setLang('en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  store.onSaveError = null;
  document.body.replaceChildren();
});

describe('notice', () => {
  it.each(HOSTILE)('shows %j as text', (bad) => {
    const el = showNotice(ui, bad);
    expect(el.textContent).toBe(bad);
    expect(shape(ui)).toEqual(['div[class,id,role]']);
  });

  it('is one element that takes no focus, and hides itself', () => {
    const el = showNotice(ui, 'first', 5000);
    expect(showNotice(ui, 'second', 5000)).toBe(el);
    expect(ui.querySelectorAll('#notice').length).toBe(1);
    expect(el.textContent).toBe('second');
    expect(el.getAttribute('role')).toBe('status');
    expect(el.className).toBe('notice');
    // Nothing in it for the keyboard or the controller to land on: menu navigation is untouched.
    expect(ui.querySelectorAll('button, input, select, a, [tabindex]').length).toBe(0);
    expect(el.hidden).toBe(false);
    vi.advanceTimersByTime(4999);
    expect(el.hidden).toBe(false);
    vi.advanceTimersByTime(1);
    expect(el.hidden).toBe(true);
  });
});

describe('a save that fails', () => {
  /** A storage that is full: reads work, every write throws. */
  const failSaves = () => {
    const setItem = vi.fn<(k: string, v: string) => void>(() => { throw new Error('QuotaExceededError <img src=x onerror="globalThis.__axisProbe=1">'); });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 });
    return setItem;
  };

  it('is told once, in the current language, however many saves fail', () => {
    warnOnSaveError(ui);
    const setItem = failSaves();
    store.savePrefs();
    const el = ui.querySelector<HTMLElement>('#notice')!;
    expect(el.textContent).toBe(t('store.saveFailed'));
    expect(el.hidden).toBe(false);

    vi.advanceTimersByTime(60_000);
    expect(el.hidden).toBe(true);
    store.savePrefs(); store.saveProfile(); store.resetStats();
    expect(setItem).toHaveBeenCalledTimes(4);
    expect(el.hidden, 'a full quota does not bring the message back').toBe(true);
    expect(ui.querySelectorAll('#notice').length).toBe(1);
  });

  it('never shows what the browser threw', () => {
    warnOnSaveError(ui);
    failSaves();
    store.savePrefs();
    expect(ui.textContent).not.toContain('Quota');
    expect(ui.querySelectorAll('img').length).toBe(0);
  });

  it('says nothing while saving works', () => {
    warnOnSaveError(ui);
    store.savePrefs();
    expect(ui.querySelector('#notice')).toBeNull();
  });

  it('has the message in both languages', () => {
    const en = t('store.saveFailed');
    setLang('es');
    const es = t('store.saveFailed');
    expect(en).not.toBe('store.saveFailed');
    expect(es).not.toBe(en);
  });
});

describe('the source keeps one way to turn text into markup', () => {
  // A guard for the next change: a new innerHTML (or a cousin) in src/ fails here and has to be argued for.
  const SINK = /\.(innerHTML|outerHTML)\s*[+]?=|insertAdjacentHTML|document\.write|createContextualFragment|DOMParser|setHTMLUnsafe|\.srcdoc\s*=/;
  // Every source file as text (Vite reads them; the test needs no file-system access of its own).
  const sources: Record<string, string> = {
    ...import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true }),
    '../../index.html': indexHtml,
  };
  it('only dom.ts parses HTML, and only the fixed text of a template', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const hits = Object.entries(sources).flatMap(([f, text]) => text.split('\n').flatMap((line, i) => (SINK.test(line) ? [`${f.replace('../../', '')}:${i + 1}: ${line.trim()}`] : [])));
    expect(hits).toEqual([expect.stringMatching(/^src\/app\/dom\.ts:\d+: tpl\.innerHTML = src;$/)]);
  });
});
