import { afterEach, describe, expect, it, vi } from 'vitest';
import { fmt, fmtPct, getLang, onLang, setLang, t } from '../../src/app/i18n.ts';

afterEach(() => setLang('en'));

describe('language switch', () => {
  it('sets the document language and notifies listeners', () => {
    const heard = vi.fn<() => void>();
    onLang(heard);
    setLang('es');
    expect(getLang()).toBe('es');
    expect(document.documentElement.lang).toBe('es');
    expect(heard).toHaveBeenCalledTimes(1);
    setLang('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('translates the same key in both languages and fills placeholders', () => {
    const en = t('menu.settings');
    setLang('es');
    expect(t('menu.settings')).not.toBe(en);
    expect(t('lives.n', 3)).toContain('3');
    expect(t('lives.n', 3)).not.toContain('{0}');
  });

  it('formats numbers for the language and never rounds a percentage up', () => {
    expect(fmt(1234.5, 1)).toBe('1,234.5');
    expect(fmtPct(89.999, 2)).toBe('89.99');
    setLang('es');
    expect(fmt(2.5, 1)).toBe('2,5');
    expect(fmtPct(89.999, 2)).toBe('89,99');
  });
});
