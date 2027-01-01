// @vitest-environment happy-dom
//
// The real views, rendered with hostile values where data comes from outside the source code:
// the controller's name (Gamepad API), key and button bindings, and anything read from storage.
// The values are written straight into the store in memory, past the storage decoders (AXIS-01),
// so these tests prove the rendering is safe on its own. No Content-Security-Policy is involved.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { controller, keyLabel } from '../../src/app/controller.ts';
import { html, mount } from '../../src/app/dom.ts';
import { setLang, t } from '../../src/app/i18n.ts';
import { renderRingsHud, renderRingsSetup, renderRingsSummary, updateRingsHud } from '../../src/app/rings/rings-ui.ts';
import { ACTIONS, defaultProfile, store, type Prefs } from '../../src/app/store.ts';
import { defaultPrefs, defaultStats } from '../../src/app/store-decode.ts';
import { boardTable, chips, menuView, padName, settingsView, type SettingsTab } from '../../src/app/ui-views.ts';
import { RingsSim } from '../../src/core/rings/index.ts';
import type { BoardEntry } from '../../src/core/endless.ts';
import { TOUCH_SECONDS } from '../../src/core/touch.ts';
import { HOSTILE, attach, expectInert } from './hostile.ts';

const ALL_ROLLS = { left: true, right: true, mod: true };
const OFF = { l: false, m: false, r: false };

/** What the Gamepad API would hand over for a controller that reports `id` as its name. `null` unplugs it. */
function plugPad(id: string | null) {
  const pad = { id, index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => (id === null ? [] : [pad]) });
  controller.padIndex = null;
}
/** Any value in a slot typed as something narrower: what a stored value is when nothing checked it. */
const raw = <T>(v: unknown) => v as T;
const back = () => html`<button class="btn small" data-act="close" data-back>Back</button>`;
const settings = (tab: SettingsTab, inRun = false) => attach(settingsView({ back: back(), tab, inRun }));

beforeEach(() => {
  store.prefs = defaultPrefs();
  store.profile = defaultProfile();
  store.stats = defaultStats();
  controller.lastDevice = 'keyboard';
  plugPad(null);
  setLang('en');
  delete (globalThis as { __axisProbe?: unknown }).__axisProbe;
});
afterEach(() => { document.body.replaceChildren(); });

describe('controller name from the Gamepad API', () => {
  it.each(HOSTILE)('Settings › Controls shows %j as text', (bad) => {
    plugPad('Generic USB pad');
    const benign = settings('controls');
    plugPad(bad);
    const view = settings('controls');
    expectInert(view, benign, bad.slice(0, 60));
    const name = view.querySelector('#set-device .num')!;
    expect(name.textContent).toBe(bad.slice(0, 60)); // cut to 60 characters, as before
    expect(name.childElementCount).toBe(0);
    expect(view.querySelector('#set-device')!.childElementCount).toBe(1);
  });

  it.each(HOSTILE)('the menu and the Rings setup stay intact with a controller named %j', (bad) => {
    plugPad('Generic USB pad');
    const benignMenu = attach(menuView()), benignRings = attach(renderRingsSetup({ mapId: 'beach', mode: 'normal', startLevel: 1, best: undefined, backButton: back() }));
    plugPad(bad);
    expectInert(attach(menuView()), benignMenu);
    expectInert(attach(renderRingsSetup({ mapId: 'beach', mode: 'normal', startLevel: 1, best: undefined, backButton: back() })), benignRings);
  });
});

describe('the controller name as it is shown', () => {
  it('leaves out what the browser adds in brackets about the vendor and the product', () => {
    expect(padName('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('DualSense Wireless Controller');
    expect(padName('Xbox Wireless Controller (Vendor: 045e Product: 0b13)')).toBe('Xbox Wireless Controller');
    expect(padName('054c-0ce6-DualSense Wireless Controller')).toBe('054c-0ce6-DualSense Wireless Controller');
  });
  it('keeps a name that is nothing but such a bracket, and other brackets', () => {
    expect(padName('(Vendor: 054c Product: 0ce6)')).toBe('(Vendor: 054c Product: 0ce6)');
    expect(padName('Pro Controller (USB)')).toBe('Pro Controller (USB)');
  });
  it('is cut to 60 characters', () => {
    expect(padName('x'.repeat(80))).toHaveLength(60);
  });
});

describe('key and button bindings', () => {
  it.each(HOSTILE)('a key binding %j is text in Settings, on the chips and in the Rings setup', (bad) => {
    for (const a of ACTIONS) store.profile.keys[a] = 'KeyZ'; // every action on one key, so both renders show the same warnings
    const benign = { set: settings('controls'), chips: attach(chips(OFF, null, ALL_ROLLS)), rings: attach(renderRingsSetup({ mapId: 'ice', mode: 'normal', startLevel: 1, best: undefined, backButton: back() })) };
    for (const a of ACTIONS) store.profile.keys[a] = bad;
    const shownAs = keyLabel(bad)!;

    const set = settings('controls');
    expectInert(set, benign.set, shownAs);
    const keyCells = Array.from(set.querySelectorAll('.bindrow:not(.dim) .slot:nth-of-type(2) .kbd'));
    expect(keyCells.length).toBe(ACTIONS.length);
    for (const cell of keyCells) { expect(cell.textContent).toBe(shownAs); expect(cell.childElementCount).toBe(0); }
    // The buttons next to it still carry the action id, not the hostile string.
    expect(Array.from(set.querySelectorAll('[data-act="bind-key"]'), (b) => b.getAttribute('data-v'))).toEqual([...ACTIONS]);

    const pad = attach(chips(OFF, null, ALL_ROLLS));
    expectInert(pad, benign.chips, shownAs);
    expect(Array.from(pad.querySelectorAll('.chip .kbd'), (k) => k.textContent)).toEqual([shownAs, shownAs, shownAs]);

    const rings = attach(renderRingsSetup({ mapId: 'ice', mode: 'normal', startLevel: 1, best: undefined, backButton: back() }));
    expectInert(rings, benign.rings, shownAs);
    expect(rings.querySelector('.rings-controls-msg')!.childElementCount).toBe(0);
  });

  it.each(HOSTILE)('a stored button or axis number %j is text', (bad) => {
    plugPad('Generic USB pad');
    controller.lastDevice = 'pad';
    for (const a of ACTIONS) store.profile.pad[a] = { kind: 'button', index: 40 };
    store.profile.pad.rollRight = { kind: 'axis', index: 9, dir: 1 };
    const benign = { set: settings('controls'), chips: attach(chips(OFF, null, ALL_ROLLS)) };
    for (const a of ACTIONS) store.profile.pad[a] = { kind: 'button', index: raw<number>(bad) };
    store.profile.pad.rollRight = { kind: 'axis', index: raw<number>(bad), dir: 1 };

    const set = settings('controls');
    expectInert(set, benign.set, `Button ${bad}`);
    expect(set.querySelector('.bindrow:not(.dim) .slot .kbd')!.textContent).toBe(`Button ${bad}`);
    const pad = attach(chips(OFF, null, ALL_ROLLS));
    expectInert(pad, benign.chips, `Axis ${bad}+`);
    expect(Array.from(pad.querySelectorAll('.kbd'), (k) => k.childElementCount)).toEqual([0, 0, 0]);
  });
});

describe('values read from storage', () => {
  const TEXT_PREFS: (keyof Prefs)[] = ['level', 'guideMode', 'car'];
  it.each(HOSTILE)('the menu shows a stored setting %j as text', (bad) => {
    for (const field of TEXT_PREFS) {
      store.prefs = defaultPrefs();
      const benign = attach(menuView());
      (store.prefs as unknown as Record<string, unknown>)[field] = bad;
      expectInert(attach(menuView()), benign, bad);
    }
  });

  it.each(HOSTILE)('records and best times %j are text in the menu', (bad) => {
    store.stats.records['easy:learn'] = { score: 10, date: '2026-01-01', seed: 1 };
    store.stats.endless.learn = [{ score: 5, waves: 1, level: 'easy', bestStreak: 1, date: '2026-01-01' }];
    const benign = attach(menuView());
    store.stats.records['easy:learn'] = { score: raw<number>(bad), date: bad, seed: raw<number>(bad) };
    store.stats.endless.learn = [{ score: raw<number>(bad), waves: raw<number>(bad), level: raw<'easy'>(bad), bestStreak: raw<number>(bad), date: bad }];
    store.stats.rings['beach:normal'] = { timeSec: raw<number>(bad), deaths: raw<number>(bad), date: bad };
    const view = attach(menuView());
    expectInert(view, benign, bad);
    expect(view.querySelector('.meta b.num')!.textContent).toBe(bad);
  });

  it.each(HOSTILE)('Settings › Gameplay keeps %j out of the markup and inside its own attribute', (bad) => {
    const benign = settings('gameplay');
    Object.assign(store.prefs, { timerSec: bad, endlessLives: bad, practiceArrivalSec: bad, briefDelaySec: bad });
    store.stats.records['easy:learn'] = { score: raw<number>(bad), date: bad, seed: 0 };
    const view = settings('gameplay');
    expectInert(view, benign, bad);
    expect(view.querySelector('[data-in="p-arrival"]')!.getAttribute('value')).toBe(bad);
    expect(view.querySelector('[data-in="brief"]')!.getAttribute('value')).toBe(bad);
    expect(Array.from(view.querySelectorAll('[data-act="set-timer"]'), (b) => b.getAttribute('data-v'))).toEqual([0, ...TOUCH_SECONDS].map(String));
  });

  it.each(HOSTILE)('Settings › Controls keeps a stored tuning value %j inside the value attribute', (bad) => {
    const benign = settings('controls');
    Object.assign(store.profile.tuning, { sensitivity: bad, deadzone: bad });
    Object.assign(store.profile, { dodgeDeadzone: bad, steeringSensitivity: bad, freeLookDeadzone: bad, axisX: bad, axisY: bad });
    const view = settings('controls');
    // Only "selected" may differ: no axis option matches a hostile axis number.
    const unselect = (root: ParentNode) => { root.querySelectorAll('option').forEach((o) => o.removeAttribute('selected')); return root; };
    expectInert(unselect(view), unselect(benign));
    const values = Array.from(view.querySelectorAll('[data-in="tune"], [data-in="dodge-dead"]'), (i) => i.getAttribute('value'));
    expect(values).toEqual([bad, bad, bad, bad, bad, bad]);
    expect(Array.from(view.querySelectorAll('[data-in="prof"]'), (i) => i.getAttribute('value'))).toEqual([bad, bad, bad, bad]);
  });

  it.each(HOSTILE)('the interface tab and the in-run settings stay intact with %j in every setting', (bad) => {
    const benign = { iface: settings('interface'), run: settings('gameplay', true) };
    for (const k of ['guidePos', 'lang', 'ballSkin', 'level', 'guideMode', 'car'] as const) (store.prefs as unknown as Record<string, unknown>)[k] = bad;
    expectInert(settings('interface'), benign.iface);
    expectInert(settings('gameplay', true), benign.run);
  });

  it.each(HOSTILE)('the top-score table shows a stored row %j as text', (bad) => {
    const good: BoardEntry = { score: 900, waves: 9, level: 'medium', bestStreak: 4, date: '2026-03-04T00:00:00.000Z' };
    const benign = attach(boardTable([good, good], 1));
    const row: BoardEntry = { score: raw<number>(bad), waves: raw<number>(bad), level: raw<'easy'>(bad), bestStreak: raw<number>(bad), date: bad };
    const view = attach(boardTable([row, row], 1));
    expectInert(view, benign, bad);
    const cells = Array.from(view.querySelectorAll('tbody tr:first-child td'), (td) => td.textContent);
    expect(cells.slice(1, 5)).toEqual([bad, bad, `level.${bad}`, bad]);
    expect(cells[5]).not.toContain('<'); // a date that is not a date reads "Invalid Date"
    expect(view.querySelectorAll('tbody tr').length).toBe(2);
    expect(view.querySelector('tbody tr.me td:last-child')!.textContent).toBe('This run');
  });

  it.each(HOSTILE)('the Rings setup shows a stored best time %j as text', (bad) => {
    const opts = { mapId: 'beach', mode: 'normal', startLevel: 1, backButton: back() } as const;
    const benign = attach(renderRingsSetup({ ...opts, best: { timeSec: 61.5, deaths: 2, date: '2026-01-01' } }));
    const view = attach(renderRingsSetup({ ...opts, backButton: back(), best: { timeSec: raw<number>(bad), deaths: raw<number>(bad), date: bad } }));
    expectInert(view, benign, bad);
    expect(view.querySelector('.rings-lvl-note')!.childElementCount).toBe(0);
  });
});

describe('Rings HUD and summary', () => {
  it.each(HOSTILE)('a banner text %j is text', (bad) => {
    const sim = new RingsSim({ mapId: 'beach', mode: 'normal', startLevel: 1 });
    const hud = (text: string) => {
      document.body.replaceChildren(); // the HUD is found by id: only one in the page at a time
      const host = attach(renderRingsHud('beach', 'normal', 'chase'));
      updateRingsHud(sim, 'chase', { text, sub: text, kind: 'fail' });
      return host;
    };
    const benign = hud('Fell in the water');
    const view = hud(bad);
    expectInert(view, benign, bad);
    const banner = view.querySelector('#r-banner')!;
    expect(banner.querySelector('span')!.textContent).toBe(bad);
    expect(banner.querySelector('small')!.textContent).toBe(bad);
    expect(banner.children.length).toBe(2);
    // Shown again with the same text: nothing is rebuilt.
    const span = banner.querySelector('span');
    updateRingsHud(sim, 'chase', { text: bad, sub: bad, kind: 'fail' });
    expect(banner.querySelector('span')).toBe(span);
    updateRingsHud(sim, 'chase', null);
    expect(banner.querySelector('.rings-ready-title')!.textContent).toBe(sim.currentLevel.title.en);
  });

  it.each(HOSTILE)('the summary shows %j as text', (bad) => {
    const run = { mapId: 'ice', elapsedSec: 300, deaths: 3, ringsPassed: 200, mode: 'normal', ranked: false, isNewBest: false, best: undefined } as const;
    const benign = attach(renderRingsSummary({ ...run, navHint: 'T next · X select' }));
    const view = attach(renderRingsSummary({ ...run, deaths: raw<number>(bad), ringsPassed: raw<number>(bad), navHint: bad }));
    expectInert(view, benign, bad);
    expect(view.querySelector('.navhint')!.textContent).toBe(bad);
    expect(view.querySelector('[data-focus]')!.getAttribute('data-act')).toBe('rings-again');
  });
});

describe('what the views still look like', () => {
  // A few fixed points the rest of the app and the end-to-end tests rely on.
  it('menu: buttons in order, first one takes the focus', () => {
    const view = attach(menuView());
    expect(Array.from(view.querySelectorAll('nav [data-act]'), (b) => b.getAttribute('data-act'))).toEqual(['start', 'endless', 'touch', 'rings', 'practice', 'cars', 'settings']);
    expect(view.querySelector('[data-focus]')!.getAttribute('data-act')).toBe('start');
    expect(view.querySelector('[data-act="start"]')!.textContent).toBe(t('menu.match'));
    // The car's name is the only line under a menu button.
    expect(Array.from(view.querySelectorAll('nav .val'), (v) => v.parentElement!.getAttribute('data-act'))).toEqual(['cars']);
    expect(view.querySelector('#menu-device')!.textContent).toBe(t('dev.none'));
  });
  it('settings: the open tab is marked and takes the focus; checkboxes follow the store', () => {
    store.prefs.rolls = { left: true, right: false, mod: true };
    const view = settings('controls');
    const tab = view.querySelector('[data-focus]')!;
    expect(tab.getAttribute('data-v')).toBe('controls');
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(tab.className).toBe('btn small tab sel');
    expect(Array.from(view.querySelectorAll<HTMLInputElement>('[data-in="use-roll"]'), (c) => [c.dataset.k, c.checked])).toEqual([['left', true], ['right', false], ['mod', true]]);
    expect(view.querySelector<HTMLSelectElement>('[data-in="stick"]')!.value).toBe('left');
    expect(view.querySelector('#set-device')!.childElementCount).toBe(0); // no controller: no name
    expect(view.querySelector('.bindrow:not(.dim) .slot:nth-of-type(2) .kbd')!.textContent).toBe(keyLabel(store.profile.keys[ACTIONS[0]]) ?? '—');
  });
  it('settings: a switch is tied to its label, so a tap anywhere on the line turns it', () => {
    for (const tab of ['gameplay', 'camera', 'controls', 'interface'] as const) {
      const view = settings(tab);
      const boxes = [...view.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
      expect(boxes.length).toBeGreaterThan(0);
      for (const box of boxes) {
        expect(box.id).not.toBe('');
        const field = box.closest('.field')!;
        expect(field.classList.contains('field-check')).toBe(true);
        expect(field.querySelector('label')!.getAttribute('for')).toBe(box.id);
      }
      expect(new Set(boxes.map((b) => b.id)).size).toBe(boxes.length);
    }
  });
  it('settings: each binding slot is one button that shows what is bound, with a named cross to clear it', () => {
    const view = settings('controls');
    const rows = [...view.querySelectorAll('.bindrow:not(.bindhead)')];
    expect(rows).toHaveLength(ACTIONS.length);
    rows.forEach((row, i) => {
      const a = ACTIONS[i];
      for (const dev of ['pad', 'key'] as const) {
        const slot = row.querySelector(`.slot[data-dev="${dev}"]`)!;
        const bind = slot.querySelector<HTMLElement>(`[data-act="bind-${dev}"]`)!;
        expect(bind.dataset.v).toBe(a);
        expect(bind.querySelector('.kbd')).not.toBeNull();
        expect(bind.querySelector('svg.ico')).not.toBeNull(); // which device, where there is no column heading
        expect(bind.querySelector('.bind-word')!.textContent).toBe(t('set.assign'));
        expect(bind.getAttribute('aria-label')).toContain(t('set.assign'));
        const clear = slot.querySelector<HTMLElement>(`[data-act="clear-${dev}"]`)!;
        expect(clear.dataset.v).toBe(a);
        expect(clear.getAttribute('aria-label')).toContain(t('set.clear'));
        expect(clear.querySelector('svg.ico')).not.toBeNull();
      }
    });
  });
  it('settings: the stick calibrator sits in the page under its heading, with its four readings', () => {
    const view = settings('controls');
    const cal = view.querySelector('.stick-diag')!;
    expect(cal.closest('.tabpage')).not.toBeNull();
    expect(cal.previousElementSibling!.tagName).toBe('H3');
    expect(cal.previousElementSibling!.textContent).toBe(t('set.diag'));
    expect(cal.querySelector('canvas#diag-stick')).not.toBeNull();
    expect(Array.from(cal.querySelectorAll('dd'), (d) => d.id)).toEqual(['d-raw', 'd-eff', 'd-out', 'd-ms']);
    expect(Array.from(cal.querySelectorAll('dt'), (d) => d.textContent)).toEqual([t('set.raw'), t('set.eff'), t('set.out'), t('menu.guide')]);
    // Only on the Controls tab.
    expect(settings('gameplay').querySelector('.stick-diag')).toBeNull();
  });
  it('marks the texts a small screen can do without, and leaves the ones that warn', () => {
    expect(attach(menuView()).querySelector('.menu-hint')!.textContent).toBe(t('menu.hint'));
    expect(settings('camera').querySelector('.hint')!.textContent).toBe(t('set.cam.d'));
    // What ticking a roll does to the hints and the rounds is a consequence, not a repeat of the control: it stays.
    expect([...settings('controls').querySelectorAll('.hint')]).toEqual([]);
    expect([...settings('controls').querySelectorAll('p.msg')].map((h) => h.textContent)).toContain(t('set.rolls.d'));
    for (const tab of ['gameplay', 'camera', 'controls', 'interface'] as const) expect(settings(tab).querySelector('.hint.warn')).toBeNull();
    expect(settings('gameplay', true).querySelector('.msg.warn')!.classList.contains('hint')).toBe(false);
  });
  it('chips: one per roll in use, with the pressed and suggested ones marked', () => {
    const host = attach(html`<div class="chips"></div>`).querySelector('.chips')!;
    mount(host, chips({ l: true, m: false, r: false }, { sx: 0, sy: 0, roll: 'right' }, { left: true, right: true, mod: false }, false));
    expect(Array.from(host.children, (c) => c.className)).toEqual(['chip on', 'chip rec']);
    expect(host.querySelectorAll('.kbd').length).toBe(0);
  });
});
