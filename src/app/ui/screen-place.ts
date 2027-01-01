/** Puts the on-screen controls where `screen-layout.ts` says: shared by the controls over the game and by their editor. */
import { blockRise, cornerExtra, gaugeBeside, place, type Hold, type LayoutItem } from '../screen-layout.ts';
import type { ScreenMode } from '../screen-input.ts';
import { store } from '../store.ts';

let queries: [portrait: MediaQueryList, compact: MediaQueryList] | null = null;
/** How the screen is held now. `compact` is the stylesheet's test for a phone on its side. */
export function holdNow(): Hold {
  if (typeof matchMedia === 'undefined') return { portrait: false, compact: false };
  queries ??= [matchMedia('(orientation: portrait)'), matchMedia('(max-height: 520px) and (orientation: landscape)')];
  return { portrait: queries[0].matches, compact: queries[1].matches };
}

/** One control, by its centre. Its text grows with it. */
export function placeItem(el: HTMLElement, item: LayoutItem, mode: ScreenMode, hold: Hold) {
  const at = place(item, mode, hold, store.prefs);
  if (!at) return;
  el.style.left = at.left; el.style.top = at.top;
  el.style.width = `${at.w}px`; el.style.height = `${at.h}px`;
  el.style.setProperty('--k', String(store.prefs.screenSizes[item]));
}

const VARS = ['--sc-rise', '--sc-extra', '--sc-meter', '--sc-meter-x', '--sc-meter-y', '--sc-beside'];
/**
 * What the rest of the page needs to know, on `<html>`: which controls are up (the stylesheet moves what they would
 * cover), which hand they are for, and where the boost gauge goes, which belongs to the Rings screen.
 */
export function markPage(mode: ScreenMode | null, hold: Hold) {
  const root = document.documentElement, p = store.prefs;
  for (const v of VARS) root.style.removeProperty(v);
  delete root.dataset.controls; delete root.dataset.hand; delete root.dataset.meter;
  if (!mode) return;
  root.dataset.controls = mode;
  if (p.screenMirror) root.dataset.hand = 'left';
  root.style.setProperty('--sc-rise', `${blockRise(mode, hold, p.screenSizes)}px`);
  root.style.setProperty('--sc-extra', `${cornerExtra(p.screenSizes)}px`);
  root.style.setProperty('--sc-meter', String(p.screenSizes.meter));
  const gauge = mode === 'drive' ? place('meter', mode, hold, p) : null;
  if (!gauge) {
    const aside = mode === 'drive' ? gaugeBeside(hold, p.screenSizes) : null;
    if (aside !== null) { root.dataset.meter = 'beside'; root.style.setProperty('--sc-beside', `${aside}px`); }
    return;
  }
  root.dataset.meter = 'moved';
  root.style.setProperty('--sc-meter-x', gauge.left);
  root.style.setProperty('--sc-meter-y', gauge.top);
}

