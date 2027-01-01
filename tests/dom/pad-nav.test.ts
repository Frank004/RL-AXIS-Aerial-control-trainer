// @vitest-environment happy-dom
//
// Moving through a menu by where its controls are on screen (pad-nav.ts, `spatialNext`). There is no
// layout here, so each control is given the box it would have.
import { beforeEach, describe, expect, it } from 'vitest';
import { moveRings, moveSettings, spatialNext } from '../../src/app/nav/pad-nav.ts';
import { markNav } from '../../src/app/ui/dom-util.ts';

/** Give `el` a box, as a browser would after layout. */
function place(el: HTMLElement, x: number, y: number, w: number, h: number) {
  el.getBoundingClientRect = () => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON() { return {}; } }) as DOMRect;
}
function buttons(names: string[]): Record<string, HTMLElement> {
  const made: Record<string, HTMLElement> = {};
  for (const n of names) { const b = document.createElement('button'); b.dataset.act = n; document.body.append(b); made[n] = b; }
  return made;
}

beforeEach(() => { document.body.replaceChildren(); });

describe('moving by position', () => {
  it('says nothing when nothing is laid out, so the caller steps in order', () => {
    const b = buttons(['a', 'b', 'c']);
    const items = Object.values(b);
    expect(spatialNext(items, b.a, 1, 0)).toBeNull();
    expect(spatialNext(items, b.a, 0, 1)).toBeNull();
  });

  it('crosses a two-column menu the way it looks: down keeps the column, right keeps the line', () => {
    // The main menu on a phone held sideways: three lines of two, then one button across.
    const b = buttons(['start', 'endless', 'touch', 'rings', 'practice', 'cars', 'settings']);
    const items = Object.values(b);
    ['start', 'endless', 'touch', 'rings', 'practice', 'cars'].forEach((n, i) => place(b[n], (i % 2) * 260, Math.floor(i / 2) * 50, 250, 44));
    place(b.settings, 0, 150, 510, 44);

    expect(spatialNext(items, b.start, 1, 0)).toBe(b.touch);
    expect(spatialNext(items, b.endless, 1, 0)).toBe(b.rings);
    expect(spatialNext(items, b.rings, -1, 0)).toBe(b.endless);
    expect(spatialNext(items, b.start, 0, 1)).toBe(b.endless);
    expect(spatialNext(items, b.rings, 0, -1)).toBe(b.touch);
    // From either side of the last pair, down lands on the button that spans both.
    expect(spatialNext(items, b.practice, 1, 0)).toBe(b.settings);
    expect(spatialNext(items, b.cars, 1, 0)).toBe(b.settings);
    // Back up from it: the nearest line, and the first of that line when both are as close.
    expect(spatialNext(items, b.settings, -1, 0)).toBe(b.practice);
  });

  it('has nothing to give past an edge: no line under the last one, no control beside a lone one', () => {
    const b = buttons(['one', 'two', 'three']);
    const items = Object.values(b);
    place(b.one, 0, 0, 300, 44); place(b.two, 0, 50, 300, 44); place(b.three, 0, 100, 300, 44);
    expect(spatialNext(items, b.three, 1, 0)).toBeNull(); // the caller wraps round to the first
    expect(spatialNext(items, b.one, -1, 0)).toBeNull();
    expect(spatialNext(items, b.two, 0, 1)).toBeNull();
    expect(spatialNext(items, b.two, 0, -1)).toBeNull();
    expect(spatialNext(items, b.one, 1, 0)).toBe(b.two);
  });

  it('reaches a control off to one side when it is the only one that way (the credits link under the menu)', () => {
    const b = buttons(['settings', 'credits']);
    const items = Object.values(b);
    place(b.settings, 60, 600, 360, 48);
    place(b.credits, 1100, 760, 120, 24);
    expect(spatialNext(items, b.settings, 1, 0)).toBe(b.credits);
    expect(spatialNext(items, b.credits, -1, 0)).toBe(b.settings);
    expect(spatialNext(items, b.settings, 0, 1)).toBeNull(); // not on the same line
  });

  it('a control scrolled behind the bar of a card is not beside the bar\'s button', () => {
    document.body.innerHTML = '<div class="card"><header><button id="back"></button></header><button id="opt"></button><button id="go"></button></div>';
    const back = document.getElementById('back')!, opt = document.getElementById('opt')!, go = document.getElementById('go')!;
    place(back, 460, 20, 80, 44); place(opt, 30, -60, 250, 110); place(go, 30, 270, 150, 44);
    expect(spatialNext([back, opt, go], back, 0, -1)).toBeNull();
    expect(spatialNext([back, opt, go], opt, 0, 1)).toBeNull();
  });

  it('leaves out a control that is not shown', () => {
    const b = buttons(['top', 'hidden', 'bottom']);
    const items = Object.values(b);
    place(b.top, 0, 0, 200, 44); place(b.hidden, 0, 50, 0, 0); place(b.bottom, 0, 100, 200, 44);
    expect(spatialNext(items, b.top, 1, 0)).toBe(b.bottom);
  });
});

describe('the Rings page, by where its lines are', () => {
  /** The page as it is on a wide window: maps on the left (three a line), the options on the right, two bars. */
  function page() {
    document.body.innerHTML = `
      <div class="rings-top"><button data-act="close"></button></div>
      <div class="rings-maps">${['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'retro'].map((m) => `<button data-act="rings-map" data-v="${m}"${m === 'ice' ? ' class="sel"' : ''}></button>`).join('')}</div>
      <div class="rings-modes" id="route"><button data-act="rings-route" data-v="course" class="sel"></button><button data-act="rings-route" data-v="endless"></button></div>
      <div class="rings-modes" id="mode"><button data-act="rings-mode" data-v="normal"></button><button data-act="rings-mode" data-v="hard" class="sel"></button><button data-act="rings-mode" data-v="impossible"></button></div>
      <button data-act="rings-lvl-open"></button>
      <button data-act="rings-boost"></button>
      <div class="rings-setup-foot"><button data-act="rings-go"></button><button data-act="rings-controls"></button></div>`;
    const items = [...document.body.querySelectorAll<HTMLElement>('button')];
    const get = (act: string, v?: string) => items.find((b) => b.dataset.act === act && (v === undefined || b.dataset.v === v))!;
    place(get('close'), 20, 10, 90, 40);
    ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'retro'].forEach((m, i) => place(get('rings-map', m), 20 + (i % 3) * 220, 80 + Math.floor(i / 3) * 170, 210, 160));
    place(get('rings-route', 'course'), 720, 100, 230, 44); place(get('rings-route', 'endless'), 960, 100, 230, 44);
    place(get('rings-mode', 'normal'), 720, 200, 150, 44); place(get('rings-mode', 'hard'), 880, 200, 150, 44); place(get('rings-mode', 'impossible'), 1040, 200, 150, 44);
    place(get('rings-lvl-open'), 720, 300, 470, 50);
    place(get('rings-boost'), 720, 420, 470, 50);
    // the launch bar is written Play first and shown Play last
    place(get('rings-go'), 900, 720, 340, 50); place(get('rings-controls'), 20, 725, 200, 44);
    return { items, get };
  }
  const focused = () => document.activeElement as HTMLElement;

  it('down stays in its column: past the last map comes the launch bar, not the top of the other column', () => {
    const { items, get } = page();
    moveRings(items, get('rings-map', 'jungle'), 1, 0);
    expect(focused()).toBe(get('rings-map', 'retro')); // the last line of the grid, though it is not full
    moveRings(items, get('rings-map', 'retro'), 1, 0);
    expect(focused()).toBe(get('rings-go'));
    moveRings(items, get('rings-route', 'course'), 1, 0);
    expect(focused()).toBe(get('rings-mode', 'hard')); // the chosen one of the line below
    moveRings(items, get('rings-boost'), 1, 0);
    expect(focused()).toBe(get('rings-go'));
  });

  it('up stays in its column too, and into the maps it lands on the chosen one', () => {
    const { items, get } = page();
    moveRings(items, get('rings-go'), -1, 0);
    expect(focused()).toBe(get('rings-boost'));
    moveRings(items, get('rings-controls'), -1, 0);
    expect(focused()).toBe(get('rings-map', 'ice'));
    moveRings(items, get('rings-route', 'endless'), -1, 0);
    expect(focused()).toBe(get('close')); // nothing over it in its column: the bar at the top
    moveRings(items, get('rings-map', 'fire'), -1, 0);
    expect(focused()).toBe(get('rings-map', 'beach'));
  });

  it('left and right past the end of a line cross to the control beside it', () => {
    const { items, get } = page();
    moveRings(items, get('rings-map', 'forest'), 0, 1);
    expect(focused()).toBe(get('rings-route', 'course'));
    moveRings(items, get('rings-route', 'course'), 0, -1);
    expect(focused()).toBe(get('rings-map', 'forest'));
    moveRings(items, get('rings-map', 'beach'), 0, 1);
    expect(focused()).toBe(get('rings-map', 'ice'));
    // the launch bar is crossed as it is seen
    moveRings(items, get('rings-controls'), 0, 1);
    expect(focused()).toBe(get('rings-go'));
    moveRings(items, get('rings-go'), 0, -1);
    expect(focused()).toBe(get('rings-controls'));
  });

  it('on an upright tablet the options sit two by two: down goes to the one under, not the one beside', () => {
    const { items, get } = page();
    // maps across the top, then Route | Mode on one line, Level | Boost on the next
    ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'retro'].forEach((m, i) => place(get('rings-map', m), 20 + (i % 3) * 250, 80 + Math.floor(i / 3) * 190, 240, 180));
    place(get('rings-route', 'course'), 20, 700, 180, 44); place(get('rings-route', 'endless'), 205, 700, 180, 44);
    place(get('rings-mode', 'normal'), 400, 700, 120, 44); place(get('rings-mode', 'hard'), 525, 700, 120, 44); place(get('rings-mode', 'impossible'), 650, 700, 120, 44);
    place(get('rings-lvl-open'), 20, 800, 365, 50);
    place(get('rings-boost'), 400, 800, 370, 50);
    place(get('rings-go'), 430, 1200, 340, 50); place(get('rings-controls'), 20, 1205, 200, 44);
    moveRings(items, get('rings-route', 'course'), 1, 0);
    expect(focused()).toBe(get('rings-lvl-open'));
    moveRings(items, get('rings-mode', 'hard'), 1, 0);
    expect(focused()).toBe(get('rings-boost'));
    moveRings(items, get('rings-route', 'endless'), 0, 1);
    expect(focused()).toBe(get('rings-mode', 'normal'));
    moveRings(items, get('rings-boost'), -1, 0);
    expect(focused()).toBe(get('rings-mode', 'hard'));
  });

  it('up off the launch bar takes the line next to it, not a map far up the page that is in line with Play', () => {
    const { items, get } = page();
    // Endless on an upright tablet: the maps across the top, Route and Boost down the left, Play at the right of its bar
    for (const gone of [get('rings-mode', 'normal'), get('rings-mode', 'hard'), get('rings-mode', 'impossible'), get('rings-lvl-open')]) gone.remove();
    const left = items.filter((e) => e.isConnected);
    ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'retro'].forEach((m, i) => place(get('rings-map', m), 20 + (i % 3) * 250, 80 + Math.floor(i / 3) * 190, 240, 180));
    place(get('rings-route', 'course'), 20, 700, 180, 44); place(get('rings-route', 'endless'), 205, 700, 180, 44);
    place(get('rings-boost'), 20, 800, 365, 50);
    place(get('rings-go'), 430, 1200, 340, 50); place(get('rings-controls'), 20, 1205, 200, 44);
    moveRings(left, get('rings-go'), -1, 0);
    expect(focused()).toBe(get('rings-boost'));
    moveRings(left, get('rings-boost'), -1, 0);
    expect(focused()).toBe(get('rings-route', 'course'));
    // two panes side by side, the options pane short (Endless on a wide window): Play, under the options, goes up
    // into its own pane though the last line of maps in the other pane is nearer
    ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'retro'].forEach((m, i) => place(get('rings-map', m), 20 + (i % 3) * 220, 80 + Math.floor(i / 3) * 170, 210, 160));
    place(get('rings-route', 'course'), 720, 100, 230, 44); place(get('rings-route', 'endless'), 960, 100, 230, 44);
    place(get('rings-boost'), 720, 200, 470, 50);
    place(get('rings-go'), 900, 720, 340, 50); place(get('rings-controls'), 20, 725, 200, 44);
    moveRings(left, get('rings-go'), -1, 0);
    expect(focused()).toBe(get('rings-boost'));
    // a line straight over the button and about as near is still the one taken
    ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'retro'].forEach((m, i) => place(get('rings-map', m), 20 + (i % 3) * 250, 80 + Math.floor(i / 3) * 190, 240, 180));
    place(get('rings-route', 'course'), 400, 660, 180, 44); place(get('rings-route', 'endless'), 585, 660, 180, 44);
    place(get('rings-boost'), 400, 720, 365, 50);
    place(get('rings-go'), 20, 800, 340, 50); place(get('rings-controls'), 400, 805, 200, 44);
    moveRings(left, get('rings-go'), -1, 0);
    expect(focused()).toBe(get('rings-map', 'ice'));
  });
});

describe('Settings', () => {
  it('the table of bindings is crossed by its columns', () => {
    document.body.innerHTML = ['boost', 'jump', 'gas'].map((a) => `<div class="bindrow"><button data-act="bind-pad" data-v="${a}"></button><button data-act="clear-pad" data-v="${a}"></button><button data-act="bind-key" data-v="${a}"></button><button data-act="clear-key" data-v="${a}"></button></div>`).join('')
      + '<div class="field"><input type="checkbox" id="x"></div>';
    const items = [...document.body.querySelectorAll<HTMLElement>('button, input')];
    const get = (act: string, v: string) => items.find((b) => b.dataset.act === act && b.dataset.v === v)!;
    moveSettings(items, get('bind-key', 'boost'), 1, 0);
    expect(document.activeElement).toBe(get('bind-key', 'jump'));
    moveSettings(items, get('clear-key', 'gas'), -1, 0);
    expect(document.activeElement).toBe(get('clear-key', 'jump'));
    // out of the table: the row's first control, as everywhere else
    moveSettings(items, get('bind-key', 'gas'), 1, 0);
    expect(document.activeElement).toBe(items[items.length - 1]);
    moveSettings(items, items[items.length - 1], -1, 0);
    expect(document.activeElement).toBe(get('bind-pad', 'gas'));
  });

  it('a control brought into view going up is not left under the header that stays at the top of the card', () => {
    document.body.innerHTML = '<div class="card"><header><button data-act="close"></button></header><div class="field"><button id="a"></button></div></div>';
    const card = document.querySelector<HTMLElement>('.card')!, head = card.querySelector<HTMLElement>('header')!, a = document.getElementById('a')!;
    card.scrollTop = 300;
    Object.defineProperty(card, 'scrollTop', { value: 300, writable: true });
    place(head, 0, 0, 400, 110); // stuck at the top
    place(a, 20, 70, 200, 44); // scrollIntoView stopped here: inside the card, under the header
    markNav(a);
    expect(card.scrollTop).toBe(300 - (110 + 8 - 70));
    // a control clear of the header is left alone, and so is one inside it
    place(a, 20, 140, 200, 44);
    markNav(a);
    expect(card.scrollTop).toBe(252);
    markNav(head.querySelector('button')!);
    expect(card.scrollTop).toBe(252);
  });

  it('a row whose options took two lines (a phone): down goes to the line under before it leaves the row', () => {
    document.body.innerHTML = '<div class="row" id="above"><button data-act="a"></button></div>'
      + '<div class="row" id="timer">' + [1, 2, 3, 4, 5, 6].map((n) => `<button data-act="t" data-v="${n}"${n === 2 ? ' aria-pressed="true"' : ''}></button>`).join('') + '</div>'
      + '<div class="row" id="below"><button data-act="b"></button></div>';
    const items = [...document.body.querySelectorAll<HTMLElement>('button')];
    const opt = (n: number) => items.find((b) => b.dataset.v === String(n))!;
    place(items[0], 0, 0, 300, 40);
    [1, 2, 3].forEach((n, i) => place(opt(n), i * 100, 50, 90, 40));
    [4, 5, 6].forEach((n, i) => place(opt(n), i * 100, 100, 90, 40));
    place(items[items.length - 1], 0, 150, 300, 40);
    moveSettings(items, opt(3), 1, 0);
    expect(document.activeElement).toBe(opt(6)); // the one under it
    moveSettings(items, opt(6), 1, 0);
    expect(document.activeElement).toBe(items[items.length - 1]); // the row's last line: on to the next row
    moveSettings(items, items[items.length - 1], -1, 0);
    expect(document.activeElement).toBe(opt(5)); // back up: the line met first, at the option over where it came from (not the chosen one, a line further)
    moveSettings(items, opt(5), -1, 0);
    expect(document.activeElement).toBe(opt(2));
    moveSettings(items, items[0], 1, 0);
    expect(document.activeElement).toBe(opt(2)); // from above: the chosen option is on the line met first
  });

  describe('the bar with Back and the tabs', () => {
    const bar = () => {
      document.body.innerHTML = '<div class="card"><header><button data-act="close"></button><div class="tabs">'
        + ['gameplay', 'camera', 'controls', 'interface'].map((k) => `<button data-act="set-tab" data-v="${k}"${k === 'camera' ? ' class="sel"' : ''}></button>`).join('')
        + '</div></header><div class="row"><button data-act="first"></button><button data-act="second"></button></div></div>';
      const items = [...document.body.querySelectorAll<HTMLElement>('button')];
      const tab = (k: string) => items.find((b) => b.dataset.v === k)!;
      return { items, back: items[0], tab, first: items[5] };
    };

    it('on one line (a phone on its side) is one row: Back is beside the first tab, and down from Back goes to the page', () => {
      const { items, back, tab, first } = bar();
      place(back, 10, 10, 90, 44);
      ['gameplay', 'camera', 'controls', 'interface'].forEach((k, i) => place(tab(k), 110 + i * 110, 12, 100, 40));
      place(first, 10, 80, 200, 44); place(items[6], 220, 80, 200, 44);
      expect(moveSettings(items, back, 0, 1)).toBe(tab('gameplay'));
      expect(moveSettings(items, tab('gameplay'), 0, -1)).toBe(back);
      expect(moveSettings(items, tab('camera'), 0, 1)).toBe(tab('controls'));
      expect(moveSettings(items, back, 1, 0)).toBe(first); // not sideways to a tab
      expect(moveSettings(items, first, -1, 0)).toBe(tab('camera')); // up into the bar: the tab that is open
    });

    it('on two lines stays two rows: Back has nothing beside it and the tabs are under it', () => {
      const { items, back, tab, first } = bar();
      place(back, 300, 10, 90, 44);
      ['gameplay', 'camera', 'controls', 'interface'].forEach((k, i) => place(tab(k), 10 + i * 100, 64, 90, 40));
      place(first, 10, 120, 200, 44); place(items[6], 220, 120, 200, 44);
      expect(moveSettings(items, back, 0, 1)).toBe(back);
      expect(moveSettings(items, tab('gameplay'), 0, -1)).toBe(tab('interface')); // round the tabs, as before
      expect(moveSettings(items, back, 1, 0)).toBe(tab('camera'));
      expect(moveSettings(items, tab('camera'), -1, 0)).toBe(back);
    });

    it('with nothing laid out stays two rows', () => {
      const { items, back, tab } = bar();
      expect(moveSettings(items, back, 1, 0)).toBe(tab('camera'));
    });
  });

  it('a row with one control that left and right do not change keeps the focus: nothing is beside it', () => {
    document.body.innerHTML = '<div class="field"><input type="number" id="n" value="1" step="0.1"></div><div class="field field-check"><input type="checkbox" id="c"></div><div class="field"><input type="range" id="r" value="5"></div>';
    const items = [...document.body.querySelectorAll<HTMLElement>('input')];
    items.forEach((e, i) => place(e, 0, i * 50, 200, 40));
    const box = document.getElementById('c')!, num = document.getElementById('n') as HTMLInputElement;
    box.focus();
    expect(moveSettings(items, box, 0, -1)).toBe(box);
    expect(moveSettings(items, box, 0, 1)).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(num.value).toBe('1'); // the number box above was not reached, nor changed
  });
});
