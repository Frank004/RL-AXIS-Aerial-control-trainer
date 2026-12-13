import { beforeEach, describe, expect, it } from 'vitest';
import { renderRingsHud, renderRingsSetup, renderRingsSummary, updateRingsHud } from '../../src/app/rings/rings-ui.ts';
import { setLang, t } from '../../src/app/i18n.ts';
import { RINGS_MAPS, RINGS_MODES, RingsSim, TOTAL_RINGS_LEVELS, formatRingsTime } from '../../src/core/rings/index.ts';

/** The Rings menus are DOM-fragment renderers: they can be mounted in happy-dom without the WebGL scene. */
const mount = (view: Node) => { document.body.replaceChildren(view); return document.body; };
const back = () => { const b = document.createElement('button'); b.dataset.act = 'close'; b.setAttribute('data-back', ''); b.textContent = 'back'; return b; };
const setup = (o: Partial<Parameters<typeof renderRingsSetup>[0]> = {}) =>
  mount(renderRingsSetup({ mapId: 'beach', mode: 'normal', startLevel: 1, best: undefined, backButton: back(), ...o }));

beforeEach(() => { setLang('en'); document.body.innerHTML = ''; });

describe('Rings setup menu', () => {
  it('lists every map and mode and marks the selected ones', () => {
    const el = setup({ mapId: 'forest', mode: RINGS_MODES[1] });
    const maps = [...el.querySelectorAll<HTMLElement>('[data-act="rings-map"]')];
    expect(maps.map((b) => b.dataset.v)).toEqual([...RINGS_MAPS]);
    expect(maps.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.v)).toEqual(['forest']);
    const modes = [...el.querySelectorAll<HTMLElement>('[data-act="rings-mode"]')];
    expect(modes.map((b) => b.dataset.v)).toEqual([...RINGS_MODES]);
    expect(modes.filter((b) => b.classList.contains('sel')).map((b) => b.dataset.v)).toEqual([RINGS_MODES[1]]);
    expect(el.querySelector('.rings-map-blurb')!.textContent).toBe(t('rings.map.forest.d'));
    expect(el.querySelector('h2')!.textContent).toBe(t('rings.title'));
    expect(el.querySelector('[data-back]')).not.toBeNull();
  });

  it('gives the launch button the default focus and summarises the run', () => {
    const el = setup();
    const go = el.querySelector<HTMLElement>('[data-act="rings-go"]')!;
    expect(go.hasAttribute('data-focus')).toBe(true);
    expect(go.querySelector('.val')!.textContent).toBe(`${t('rings.map.beach')} · ${t('rings.mode.normal')}`);
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    expect(el.querySelector('#rings-lvl-btn')!.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('.rings-lvl-note')!.textContent).toContain(t('rings.noBest'));
  });

  it('shows the best time when there is one', () => {
    const el = setup({ best: { timeSec: 83.4, deaths: 2, date: '2026-01-01T00:00:00.000Z' } });
    expect(el.querySelector('.rings-lvl-note')!.textContent).toContain(t('rings.bestVal', formatRingsTime(83.4), 2));
  });

  it('opens the level list with the current level selected and focused', () => {
    const el = setup({ startLevel: 7, levelPickerOpen: true });
    const options = [...el.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
    expect(options).toHaveLength(TOTAL_RINGS_LEVELS);
    const selected = options.filter((o) => o.getAttribute('aria-selected') === 'true');
    expect(selected.map((o) => o.dataset.v)).toEqual(['7']);
    expect(selected[0].hasAttribute('data-focus')).toBe(true);
    expect(el.querySelector('[data-act="rings-go"]')!.hasAttribute('data-focus')).toBe(false);
    expect(el.querySelector('#rings-lvl-btn')!.getAttribute('aria-expanded')).toBe('true');
  });

  it('warns that a run from a later level is practice only', () => {
    const el = setup({ startLevel: 4 });
    const note = el.querySelector('.rings-lvl-note')!;
    expect(note.classList.contains('warn')).toBe(true);
    expect(note.textContent).toBe(t('rings.practiceNote'));
    expect(el.querySelector('[data-act="rings-go"] .val')!.textContent).toMatch(/· 4$/);
  });

  it('renders in Spanish after a language switch', () => {
    const english = setup().querySelector('h2')!.textContent;
    setLang('es');
    const el = setup();
    expect(el.querySelector('h2')!.textContent).toBe(t('rings.title'));
    expect(el.querySelector('[data-act="rings-go"] span')!.textContent).toBe(t('rings.launch'));
    expect(el.querySelector('.rings-map-blurb')!.textContent).not.toBe('');
    expect(document.documentElement.lang).toBe('es');
    expect(typeof english).toBe('string');
  });
});

describe('Rings HUD', () => {
  it('fills the live fields from the simulation and shows the ready prompt', () => {
    mount(renderRingsHud('ice', 'normal', 'chase'));
    const sim = new RingsSim({ mapId: 'ice', mode: 'normal', startLevel: 1 });
    updateRingsHud(sim, 'chase', null);
    const text = (id: string) => document.getElementById(id)!.textContent;
    expect(text('r-level')).toBe(`1/${TOTAL_RINGS_LEVELS}`);
    expect(text('r-ring')).toBe(`1/${sim.currentLevel.rings.length}`);
    expect(text('r-time')).toBe(formatRingsTime(0));
    expect(document.getElementById('r-time')!.classList.contains('held')).toBe(true);
    expect(text('r-deaths')).toBe('0');
    expect(document.getElementById('r-flip')!.dataset.state).toBe('ground');
    const banner = document.getElementById('r-banner')!;
    expect(banner.hidden).toBe(false);
    expect(banner.dataset.kind).toBe('ready');
    expect(banner.querySelector('small')!.textContent).toBe(t('rings.readyPrompt'));
    expect(document.getElementById('r-cam')!.getAttribute('aria-label')).toBe(t('rings.cam.chase'));
  });

  it('swaps the camera label and shows a banner passed in', () => {
    mount(renderRingsHud('ice', 'normal', 'chase'));
    const sim = new RingsSim({ mapId: 'ice', mode: 'normal', startLevel: 1 });
    updateRingsHud(sim, 'beacon', { text: 'Out', sub: 'again', kind: 'fail' });
    expect(document.getElementById('r-cam')!.getAttribute('aria-label')).toBe(t('rings.cam.beacon'));
    const banner = document.getElementById('r-banner')!;
    expect(banner.dataset.kind).toBe('fail');
    expect(banner.querySelector('.miss')!.textContent).toBe('Out');
    expect(banner.querySelector('small')!.textContent).toBe('again');
  });

  it('exposes pause, reset and camera as actions', () => {
    const el = mount(renderRingsHud('fire', 'normal', 'chase'));
    for (const act of ['rings-cam', 'rings-reset', 'pause']) expect(el.querySelector(`[data-act="${act}"]`)).not.toBeNull();
    expect(el.querySelector('.rings-clock label')!.textContent).toBe(`${t('rings.map.fire')} · ${t('rings.mode.normal')}`);
  });
});

describe('Rings summary', () => {
  const base = { mapId: 'beach' as const, elapsedSec: 95.2, deaths: 3, ringsPassed: 120, mode: 'normal' as const, navHint: 'hint' };

  it('shows time, deaths and the best; a new best is flagged', () => {
    const el = mount(renderRingsSummary({ ...base, ranked: true, isNewBest: true, best: { timeSec: 95.2, deaths: 3, date: '' } }));
    const tiles = [...el.querySelectorAll('.tile')];
    expect(tiles.map((x) => x.querySelector('b')!.textContent)).toEqual([formatRingsTime(95.2), '3', formatRingsTime(95.2)]);
    expect(tiles[2].querySelector('label')!.textContent).toBe(t('sum.newRecord'));
    expect(tiles[2].classList.contains('new')).toBe(true);
    expect(el.querySelector('.msg.warn')).toBeNull();
    expect(el.querySelector('[data-act="rings-again"]')!.hasAttribute('data-focus')).toBe(true);
    expect(el.querySelector('[data-act="menu"]')!.hasAttribute('data-back')).toBe(true);
    expect(el.querySelector('[data-act="rings-setup"]')).not.toBeNull();
  });

  it('marks an unranked run and shows a dash when there is no best', () => {
    const el = mount(renderRingsSummary({ ...base, ranked: false, isNewBest: false, best: undefined }));
    expect(el.querySelector('header .dim')!.textContent).toContain(t('rings.unrankedTag'));
    expect(el.querySelector('.msg.warn')!.textContent).toBe(t('rings.practiceNote'));
    const tiles = [...el.querySelectorAll('.tile')];
    expect(tiles[2].querySelector('b')!.textContent).toBe('—');
    expect(tiles[2].querySelector('label')!.textContent).toBe(t('rings.best'));
  });
});
