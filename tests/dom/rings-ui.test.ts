import { beforeEach, describe, expect, it } from 'vitest';
import { moveRings } from '../../src/app/nav/pad-nav.ts';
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

  it('offers the two routes and marks the chosen one; level by level is the default', () => {
    const el = setup();
    const routes = [...el.querySelectorAll<HTMLElement>('[data-act="rings-route"]')];
    expect(routes.map((b) => b.dataset.v)).toEqual(['course', 'endless']);
    expect(routes.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.v)).toEqual(['course']);
    expect(el.querySelector('.rings-route-desc')!.textContent).toBe(t('rings.route.course.d'));
    expect(el.querySelector('[data-act="rings-mode"]')).not.toBeNull();
    expect(el.querySelector('#rings-lvl-btn')).not.toBeNull();
  });

  it('on Endless, the mode and start level make way for its rules and its own best; the run is the map and Endless', () => {
    const el = setup({ route: 'endless', mode: 'hard', startLevel: 7, levelPickerOpen: true, best: { timeSec: 640.2, deaths: 9, date: '' } });
    const routes = [...el.querySelectorAll<HTMLElement>('[data-act="rings-route"]')];
    expect(routes.filter((b) => b.classList.contains('sel')).map((b) => b.dataset.v)).toEqual(['endless']);
    expect(el.querySelector('.rings-route-desc')!.textContent).toBe(t('rings.route.endless.d'));
    expect(el.querySelector('[data-act="rings-mode"]')).toBeNull();
    expect(el.querySelector('#rings-lvl-btn')).toBeNull();
    expect(el.querySelector('[role="listbox"]')).toBeNull();
    expect(el.querySelector('.rings-endless-rules')!.textContent).toBe(t('rings.endless.rules'));
    expect(el.querySelector('.rings-lvl-note')!.textContent).toContain(t('rings.bestVal', formatRingsTime(640.2), 9));
    const go = el.querySelector<HTMLElement>('[data-act="rings-go"]')!;
    expect(go.hasAttribute('data-focus')).toBe(true);
    expect(go.querySelector('.val')!.textContent).toBe(`${t('rings.map.beach')} · ${t('rings.route.endless')}`);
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

  it('names an Endless run by its map and Endless, and counts its levels and rings as any run', () => {
    const el = mount(renderRingsHud('forest', 'impossible', 'chase', 'endless'));
    expect(el.querySelector('.rings-clock label')!.textContent).toBe(`${t('rings.map.forest')} · ${t('rings.route.endless')}`);
    const sim = new RingsSim({ mapId: 'forest', mode: 'impossible', route: 'endless' });
    updateRingsHud(sim, 'chase', null);
    const text = (id: string) => document.getElementById(id)!.textContent;
    expect(text('r-level')).toBe(`1/${TOTAL_RINGS_LEVELS}`);
    expect(text('r-ring')).toBe(`1/${sim.currentLevel.rings.length}`);
    expect(text('r-title')).toBe(sim.currentLevel.title.en);
  });
});

describe('Rings setup navigation', () => {
  const buttons = () => [...document.body.querySelectorAll<HTMLElement>('button')];
  const focused = () => document.activeElement as HTMLElement;

  it('moves down a row at a time and lands on the choice already selected', () => {
    setup();
    const items = buttons();
    const beach = items.find((b) => b.dataset.v === 'beach')!;
    const ice = items.find((b) => b.dataset.v === 'ice')!;
    const fire = items.find((b) => b.dataset.v === 'fire')!;
    const course = items.find((b) => b.dataset.act === 'rings-route' && b.dataset.v === 'course')!;
    moveRings(items, beach, 1, 0);
    expect(focused()).toBe(fire);
    moveRings(items, ice, 0, 1);
    expect(focused()).toBe(items.find((b) => b.dataset.v === 'forest'));
    moveRings(items, fire, 1, 0);
    expect(focused()).toBe(course);
    // Coming back up skips the rest of the map grid and returns to the selected map.
    moveRings(items, course, -1, 0);
    expect(focused()).toBe(beach);
  });

  it('crosses the level list by row, and enters it on the chosen level', () => {
    setup({ levelPickerOpen: true, startLevel: 6 });
    const items = buttons();
    const level = (n: number) => items.find((b) => b.dataset.act === 'rings-lvl-pick' && b.dataset.v === String(n))!;
    const trigger = document.getElementById('rings-lvl-btn')!;
    moveRings(items, trigger, 1, 0);
    expect(focused()).toBe(level(6));
    moveRings(items, level(6), 1, 0);
    expect(focused()).toBe(level(10));
    moveRings(items, level(6), 0, 1);
    expect(focused()).toBe(level(7));
  });

  it('follows the lines on screen when the grid is two columns wide', () => {
    setup();
    const items = buttons();
    const maps = items.filter((b) => b.dataset.act === 'rings-map');
    maps.forEach((el, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      el.getBoundingClientRect = () => ({ top: row * 40, left: col * 80, width: 70, height: 30, right: col * 80 + 70, bottom: row * 40 + 30, x: col * 80, y: row * 40, toJSON() { return {}; } }) as DOMRect;
    });
    moveRings(items, maps[0], 1, 0);
    expect(focused()).toBe(maps[2]);
    moveRings(items, maps[1], 1, 0);
    expect(focused()).toBe(maps[3]);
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

  it('names an Endless run by its route, not its mode', () => {
    const el = mount(renderRingsSummary({ ...base, mode: 'hard', route: 'endless', ranked: true, isNewBest: false, best: { timeSec: 90, deaths: 0, date: '' } }));
    expect(el.querySelector('header .dim')!.textContent).toBe(t('rings.route.endless'));
    expect(el.querySelector('.msg')!.textContent).toBe(t('rings.sum.congrats', `${t('rings.map.beach')} (${t('rings.route.endless')})`, formatRingsTime(95.2), 120));
    expect(el.querySelector('.msg.warn')).toBeNull();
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
