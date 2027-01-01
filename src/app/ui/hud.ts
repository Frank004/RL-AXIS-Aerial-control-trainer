/**
 * What is on screen during play: the main menu, the HUD of a round, the pad panel with the
 * stick and the hint, the Rings HUD mount and the label that rides on the ball.
 * These functions draw from the state; they do not change the game.
 */
import { controller } from '../controller.ts';
import { html, mount } from '../dom.ts';
import { guideRolls, instruction } from '../hints.ts';
import { t, fmt, fmtPct, getLang, type Key } from '../i18n.ts';
import { S } from '../state.ts';
import { StickWidget } from '../stick.ts';
import { store } from '../store.ts';
import { chips, menuView } from '../ui-views.ts';
import { $, focusFirst } from './dom-util.ts';
import { ICONS } from './icons.ts';
import { RECENT_WINDOW } from '../../core/endless.ts';
import { TICK_RATE } from '../../core/physics.ts';
import { ROUNDS_PER_MATCH, matchPercent, thresholdDeg } from '../../core/scoring.ts';

/** The stylesheet moves the guide, and whatever it would cover, from this attribute. */
export function placeGuide() { document.documentElement.dataset.guide = store.prefs.guidePos; }

export function renderPadPanel() {
  mount($('padpanel'), html`<div class="pad"><canvas id="stick" width="150" height="150"></canvas><div class="info">
    <div class="phase" id="g-phase"></div><div class="text" id="g-text"></div><div class="chips" id="g-chips"></div>
    <div class="legend"><span class="you"><i></i>${t('guide.you')}</span><span class="sug"><i></i>${t('guide.suggested')}</span>
    <button class="link" data-act="hint" id="g-hint" hidden>${t('hud.hint')}</button></div></div></div>`);
  S.padStick = new StickWidget($<HTMLCanvasElement>('stick'));
  S.padKey = '';
  watchPadPanel();
}

let padWatch: ResizeObserver | null = null;
/**
 * The guide's height, kept in `--pad-h` for what the stylesheet seats on top of it: on an upright phone the
 * guide is a sheet at the bottom whose height follows its words, and the practice readout and demo sit over it.
 */
function watchPadPanel() {
  if (padWatch || typeof ResizeObserver === 'undefined') return;
  const el = $('padpanel');
  padWatch = new ResizeObserver(() => { document.documentElement.style.setProperty('--pad-h', `${el.offsetHeight}px`); });
  padWatch.observe(el);
}

export function drawPad(hintButton: boolean) {
  const rec = S.guide.visible ? S.guide.shown : null;
  S.padStick?.draw({ x: S.eff.ex, y: S.eff.ey }, rec ? { x: rec.sx, y: rec.sy } : null, { center: true });
  const on = { l: S.raw.rollLeft > 0.05, m: S.raw.airRoll, r: S.raw.rollRight > 0.05 };
  const rolls = guideRolls();
  const text = rec ? instruction(rec, S.guide.phase, on.l || on.m || on.r) : '';
  const key = `${text}|${rec ? S.guide.phase : ''}|${on.l}${on.m}${on.r}|${rec?.roll}|${rolls.left}${rolls.mod}${rolls.right}|${controller.lastDevice}|${hintButton}`;
  if (key === S.padKey) return;
  S.padKey = key;
  $('g-phase').textContent = rec ? t(`guide.${S.guide.phase}` as Key) : '';
  $('g-text').textContent = text;
  mount($('g-chips'), chips(on, rec, rolls));
  $('g-hint').hidden = !hintButton;
}

export function renderMenu() {
  mount($('menu'), menuView());
  focusFirst($('menu'));
}

/** True while an infinite run is being played: it is rated on accuracy, never on score or record. */
const infiniteRun = () => !!S.match?.endless && S.match.endless.lives === 0;

export function renderHud() {
  const arcade = S.round?.kind === 'arcade';
  // Three groups (the run's counters, the clock, the pose and the pause): a wide screen lays them out as one row
  // and a small one gives each group its own place, so nothing lands on the clock.
  mount($('hud'), html`<div class="hud-top">
    <div class="hud-stats">${arcade ? html`<div class="stat"><label>${t('hud.round')}</label><b id="h-round"></b></div>
    ${infiniteRun() ? html`<div class="stat"><label>${t('hud.accuracy')}</label><b id="h-acc"></b></div>` : html`<div class="stat"><label>${t('hud.score')}</label><b id="h-score"></b></div>`}
    <div class="stat"><label>${t('hud.streak')}</label><b id="h-streak"></b></div>
    ${infiniteRun() ? html`<div class="stat"><label>${t('hud.recent', RECENT_WINDOW)}</label><b id="h-recent"></b></div>` : html`<div class="stat"><label>${t('hud.record')}</label><b id="h-record"></b></div>`}
    ${S.match?.endless ? html`<div class="stat"><label>${t('hud.level')}</label><b id="h-level"></b></div>
    <div class="stat"><label>${t('hud.lives')}</label><b id="h-lives" class="lives"></b></div>` : ''}
    ${S.match?.endless?.touch ? html`<div class="stat stat-touch"><label>${t('hud.touch')}</label><b id="h-touch" class="touch"></b></div>` : ''}` : ''}</div>
    <div class="clock" id="h-clockbox"><div class="stat"><label>${t('hud.contact')}</label></div><b id="h-clock" class="num"></b><div class="bar"><i id="h-bar"></i></div></div>
    <div class="hud-side">
      <div class="stat" id="h-matchbox"><label>${t('hud.match')}</label><b id="h-match"></b></div>
      <div class="stat boost" id="h-boostbox"><label>${t('hud.boost')}</label><b id="h-boost">○</b></div>
      <button class="btn small hud-btn" data-act="pause" aria-label="${t('hud.pause')}" title="${t('hud.pause')}">${ICONS.pause()}<span class="hud-btn-text">${t('hud.pause')}</span></button>
    </div>
  </div><div class="banner" id="h-banner"></div><div class="balltag" id="h-balltag" hidden></div>`);
}

export function updateHud() {
  if (!S.round) return;
  const set = (id: string, v: string) => { const e = document.getElementById(id); if (e && e.textContent !== v) e.textContent = v; };
  if (S.match && S.round.kind === 'arcade') {
    set('h-round', S.match.endless ? String(S.match.idx + 1) : `${S.match.idx + 1}/${ROUNDS_PER_MATCH}`); set('h-streak', String(S.match.scorer.streak));
    if (infiniteRun()) { // rates, not totals: a run that never ends on its own has no score or record worth reading
      const r = S.match.endless!.rating;
      set('h-acc', r.poses ? `${fmtPct(r.accuracy, 0)}%` : '–'); set('h-recent', r.poses ? `${fmtPct(r.recent, 0)}%` : '–');
    } else { set('h-score', String(S.match.scorer.score)); set('h-record', String(Math.max(S.match.record, S.match.endless && S.match.endless.lives > 0 ? S.match.scorer.score : 0))); }
    if (S.match.endless) {
      const lives = S.match.endless.lives, left = Math.max(0, lives - S.match.endless.misses);
      set('h-level', t(`level.${S.match.spec.level}` as Key)); set('h-lives', lives > 0 ? '●'.repeat(left) + '○'.repeat(lives - left) : '∞');
      if (S.round.setup.ball) set('h-touch', t(`touch.${S.round.setup.ball.part}` as Key));
    }
  }
  const rem = Math.max(0, S.round.sim.remainingTicks() - (S.round.phase === 'active' ? S.round.alpha : 0)) / TICK_RATE;
  set('h-clock', fmt(rem, 2));
  $('h-bar').style.width = `${(100 * rem * TICK_RATE) / S.round.setup.durationTicks}%`;
  $('h-clockbox').classList.toggle('urgent', rem < 1 && S.round.phase === 'active');
  const bb = document.getElementById('h-boostbox');
  if (bb) { const on = S.round.phase === 'active' && S.round.sim.boosting; set('h-boost', on ? '●' : '○'); bb.classList.toggle('on', on); }
  const mode = S.round.kind === 'arcade' ? S.match!.mode : 'learn';
  const live = mode !== 'eval' || S.round.phase === 'result';
  $('h-matchbox').style.visibility = live ? 'visible' : 'hidden';
  if (live) set('h-match', `${fmtPct(matchPercent(S.round.phase === 'result' ? S.round.sim.finalErrorDeg : S.round.sim.errorDeg()), 1)}%`);
  const fl = S.match?.endless?.flash ?? null;
  const up = (S.match?.endless?.levelUp ?? 0) > 0;
  // The banner is rebuilt only when what it says changes: `shown` holds every value that goes into it.
  const prep = S.round.phase === 'prep', neutral = !prep && S.awaitNeutral && S.round.phase === 'active';
  const title = prep ? (S.round.kind === 'arcade' ? `${t('hud.round')} ${S.match!.idx + 1}` : t('prac.timed')) : '';
  const wave = !prep && !neutral && fl ? `${fl.hit ? '✓' : '✕'} ${fmtPct(fl.pct, 0)}%` : '';
  const levelUp = !prep && !neutral && up ? `${t('hud.levelUp')} · ${t(`level.${S.match!.spec.level}` as Key)}` : '';
  const shown = JSON.stringify([prep, neutral, title, wave, !!fl?.hit, levelUp, getLang()]);
  const b = $('h-banner');
  b.classList.toggle('side', !!S.round.setup.ball); // out of the way of the label on the ball
  if (bannerShown.get(b) === shown) return;
  bannerShown.set(b, shown);
  if (prep) mount(b, html`${title}<small>${t('hud.ready')}</small>`);
  else if (neutral) mount(b, html`<small>${t('pause.neutral')}</small>`);
  else mount(b, html`${wave ? html`<span class="wave ${fl!.hit ? 'hit' : 'miss'}">${wave}</span>` : ''}${levelUp ? html`<small class="up">${levelUp}</small>` : ''}`);
}

/** What each HUD banner shows now. Kept here, not on the element, so nothing is added to the page. */
export const bannerShown = new WeakMap<Element, string>();

export function mountRingsHud() {
  const hud = S.rings.hudView();
  if (!hud) return;
  mount($('hud'), hud);
  S.rings.refreshHud();
}

/** A label rides above the ball naming the part of the car to hit it with. */
export function placeBallTag() {
  const el = document.getElementById('h-balltag');
  if (!el) return;
  const b = S.round?.setup.ball;
  const at = b && !S.review && !$('hud').hidden ? S.scene.ballAnchor() : null;
  el.hidden = !at;
  if (!at || !b) return;
  const text = t(`touch.${b.part}` as Key);
  if (el.textContent !== text) el.textContent = text;
  const hudBottom = ($('hud').firstElementChild?.getBoundingClientRect().bottom ?? 60) + 36; // label height and its arrow
  el.style.transform = `translate(-50%, -100%) translate(${Math.round(at.x)}px, ${Math.round(Math.max(hudBottom, at.y))}px)`;
  el.classList.toggle('ok', S.round!.phase === 'active' && S.round!.sim.errorDeg() <= thresholdDeg(S.round!.thresholdPct));
}
