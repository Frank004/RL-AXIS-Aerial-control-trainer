/** The review screen: the recorded attempt next to the guide's correction, with a timeline. */
import { html, mount } from '../dom.ts';
import { t, fmt, getLang } from '../i18n.ts';
import { S, type ReviewCtx } from '../state.ts';
import { StickWidget } from '../stick.ts';
import { chips } from '../ui-views.ts';
import { $, show, focusFirst } from './dom-util.ts';
import type { RollSet } from '../../core/guide.ts';
import { angleBetweenDeg, type Quat } from '../../core/math.ts';
import { thresholdDeg } from '../../core/scoring.ts';

/** The review screen: the attempt and the correction side by side, over the round's HUD. */
export function renderReview(v: ReviewCtx) {
  show('result', false); show('hud', false); show('padpanel', false);
  const col = (id: string, title: string, cls = '') => html`<div class="rev-col ${cls}"><div class="row"><b>${title}</b><span class="msg" id="rv-note-${id}"></span></div><div class="vp" id="rv-view-${id}"></div>
    <div class="foot"><canvas id="rv-stick-${id}" width="92" height="92"></canvas><div class="data"><div class="chips" id="rv-chips-${id}"></div>
    <div>${t('hud.error')} <b class="num" id="rv-err-${id}"></b> · ${t('rev.atContact')} <b class="num" id="rv-final-${id}"></b></div></div></div></div>`;
  mount($('review'), html`<header><h2>${t('rev.title')}</h2><button class="btn small" data-act="rev-done" data-back>${t('rev.done')}</button></header>
    <div class="rev-views">${col('a', t('rev.attempt'))}${col('b', t('rev.correction'), 'corr')}</div>
    <div class="rev-bar"><input type="range" id="rv-time" min="0" max="${v.rec.length}" step="1" value="0" data-in="rv-time" aria-label="${t('rev.tick')}">
      <div class="row"><button class="btn small primary" data-act="rev-play" id="rv-play" data-focus>${t('rev.play')}</button>
        <button class="btn small" data-act="rev-prev" aria-label="−1 ${t('rev.step')}">−1 <span class="rev-word">${t('rev.step')}</span></button><button class="btn small" data-act="rev-next" aria-label="+1 ${t('rev.step')}">+1 <span class="rev-word">${t('rev.step')}</span></button>
        <label class="row"><span class="rev-word">${t('rev.speed')}</span> <select data-in="rv-speed" aria-label="${t('rev.speed')}">${[1, 0.5, 0.25, 0.1].map((v) => html`<option value="${v}" ?selected="${v === 0.5}">${v}×</option>`)}</select></label>
        <span class="num" id="rv-tick"></span>
        <button class="btn small" data-act="rev-from">${t('rev.from')}</button><span class="msg" id="rv-from"></span></div></div>`);
  show('review', true);
  S.revSticks = [new StickWidget($<HTMLCanvasElement>('rv-stick-a')), new StickWidget($<HTMLCanvasElement>('rv-stick-b'))];
  focusFirst($('review'));
}

/** Review chips (no key names, language included) are rebuilt only when they change: the review redraws every frame. */
export const chipsShown = new WeakMap<Element, string>();

export function setChips(el: HTMLElement, on: { l: boolean; m: boolean; r: boolean }, rolls: RollSet) {
  const shown = `${on.l}${on.m}${on.r}|${rolls.left}${rolls.mod}${rolls.right}|${getLang()}`;
  if (chipsShown.get(el) === shown) return;
  chipsShown.set(el, shown);
  mount(el, chips(on, null, rolls, false));
}

/** One frame of the review screen. `moved`: playback advanced, so the slider and the play button follow. */
export function drawReview(v: ReviewCtx, q: { a: Quat; b: Quat }, moved: boolean) {
  if (moved) {
    if (!v.playing) $('rv-play').textContent = t('rev.play');
    $<HTMLInputElement>('rv-time').value = String(Math.floor(v.t));
  }
  const tick = Math.floor(v.t);
  const ea = v.rec.effAt(tick), ra = v.rec.rawAt(tick);
  const [stickA, stickB] = S.revSticks ?? [];
  stickA?.draw({ x: ea.ex, y: ea.ey }, null);
  // What the player pressed is always shown, even a roll that is not ticked in Settings.
  const on = { l: ra.rollLeft > 0.05, m: ra.airRoll, r: ra.rollRight > 0.05 };
  const pressedRolls = { left: v.rolls.left || on.l, mod: v.rolls.mod || on.m, right: v.rolls.right || on.r };
  setChips($('rv-chips-a'), on, pressedRolls);
  // At the contact tick the last action of the correction stays up, not what the player pressed.
  const inBranch = tick >= v.branchStart && v.branch.ticks > 0;
  const act = inBranch ? v.branch.actions[Math.min(v.branch.ticks - 1, tick - v.branchStart)] : null;
  if (act) {
    // The suggestion is drawn as in the HUD: hollow ring and arrow, with the centre mark when the stick should rest.
    stickB?.draw(null, { x: act.sx, y: act.sy }, { center: true });
    setChips($('rv-chips-b'), { l: act.roll === 'left', m: act.roll === 'mod', r: act.roll === 'right' }, v.rolls);
  } else { stickB?.draw({ x: ea.ex, y: ea.ey }, null); setChips($('rv-chips-b'), on, pressedRolls); }
  $('rv-err-a').textContent = `${fmt(angleBetweenDeg(q.a, v.setup.target), 1)}°`;
  $('rv-err-b').textContent = `${fmt(angleBetweenDeg(q.b, v.setup.target), 1)}°`;
  $('rv-final-a').textContent = `${fmt(v.rec.errorAt(v.rec.length), 2)}°`;
  $('rv-final-b').textContent = `${fmt(v.branch.finalErrDeg, 2)}°`;
  $('rv-tick').textContent = `${t('rev.tick')} ${tick}/${v.rec.length}`;
  $('rv-from').textContent = t('rev.fromTick', v.branchStart);
  $('rv-note-b').textContent = v.branch.finalErrDeg > thresholdDeg(v.thresholdPct) ? t('rev.partial') : tick < v.branchStart ? t('rev.same') : '';
}
