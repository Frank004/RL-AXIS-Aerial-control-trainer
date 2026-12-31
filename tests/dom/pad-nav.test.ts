// @vitest-environment happy-dom
//
// Moving through a menu by where its controls are on screen (pad-nav.ts, `spatialNext`). There is no
// layout here, so each control is given the box it would have.
import { beforeEach, describe, expect, it } from 'vitest';
import { spatialNext } from '../../src/app/nav/pad-nav.ts';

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

  it('leaves out a control that is not shown', () => {
    const b = buttons(['top', 'hidden', 'bottom']);
    const items = Object.values(b);
    place(b.top, 0, 0, 200, 44); place(b.hidden, 0, 50, 0, 0); place(b.bottom, 0, 100, 200, 44);
    expect(spatialNext(items, b.top, 1, 0)).toBe(b.bottom);
  });
});
