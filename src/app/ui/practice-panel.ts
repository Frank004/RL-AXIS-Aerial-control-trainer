/** The free-practice panel: target editor, guide switches, demonstration, and the live error. */
import { html, mount } from '../dom.ts';
import { guideRolls, instruction } from '../hints.ts';
import { t, fmt, fmtPct, type Key } from '../i18n.ts';
import { S, type PracticeState } from '../state.ts';
import { StickWidget } from '../stick.ts';
import { store } from '../store.ts';
import { $ } from './dom-util.ts';
import { estimateTicksToReach, actionToRaw } from '../../core/guide.ts';
import { processInput } from '../../core/input.ts';
import { angleBetweenDeg } from '../../core/math.ts';
import { TICK_RATE, makeState, stateQuat } from '../../core/physics.ts';
import { POSE_LIBRARY, REACTION_SEC } from '../../core/rounds.ts';
import { matchPercent } from '../../core/scoring.ts';

export function estimate() {
  S.prac.estTicks = estimateTicksToReach(makeState(stateQuat(S.prac.state)), S.prac.target, 3, { tuning: store.profile.tuning, rolls: guideRolls() });
  const el = document.getElementById('p-est');
  if (!el) return;
  const need = S.prac.estTicks / TICK_RATE + REACTION_SEC;
  const short = need > store.prefs.practiceArrivalSec;
  el.className = `msg${short ? ' warn' : ''}`;
  el.textContent = t(short ? 'prac.needs' : 'prac.fits', fmt(need, 1));
}

export function renderPractice() {
  const s = (i: number, key: Key) => html`<div class="slider"><label for="p-s${i}">${t(key)}</label><input id="p-s${i}" type="range" min="-180" max="180" step="1" value="${Math.round(S.prac.pyr[i])}" data-in="pyr" data-i="${i}"><span class="num" id="p-v${i}">${Math.round(S.prac.pyr[i])}°</span></div>`;
  mount($('practice'), html`<div class="panel${S.prac.collapsed ? ' collapsed' : ''}">
    <div class="phead"><h2>${t('prac.title')}</h2><button class="btn small" data-act="p-toggle" aria-label="${t('prac.toggle')}" aria-expanded="${!S.prac.collapsed}">${S.prac.collapsed ? '▾' : '▴'}</button></div>
    <h3 class="ph-word">${t('prac.library')}</h3>
    <select id="p-lib" class="w-full" data-in="lib" data-focus aria-label="${t('prac.library')}">${POSE_LIBRARY.map((p, i) => html`<option value="${i}">${t(`pose.${p.id}` as Key)}</option>`)}</select>
    <h3 class="ph-word">${t('prac.editor')}</h3>
    ${s(0, 'prac.pitch')}${s(1, 'prac.yaw')}${s(2, 'prac.roll')}
    <p id="p-est" class="msg"></p>
    <button class="btn small" data-act="p-capture">${t('prac.capture')}</button>
    <button class="btn small" data-act="p-reset">${t('prac.reset')}</button>
    <h3>${t('prac.guide')}</h3>
    <label class="row" for="p-guide-box"><input id="p-guide-box" type="checkbox" data-in="p-guide" ?checked="${S.prac.guideOn}">${t('prac.guide')}</label>
    <label class="row" for="p-side-box"><input id="p-side-box" type="checkbox" data-in="p-side" ?checked="${S.prac.side}">${t('prac.side')}</label>
    <div class="row"><button class="btn small" data-act="p-demo" id="p-demo">${t(S.prac.demo ? 'prac.demoStop' : 'prac.demo')}</button>
      <select data-in="p-speed" aria-label="${t('prac.speed')}">${[1, 0.5, 0.25].map((v) => html`<option value="${v}" ?selected="${v === S.prac.demoSpeed}">${v}×</option>`)}</select></div>
    <h3>${t('prac.timed')}</h3>
    <div class="row"><input type="number" min="1" max="10" step="0.5" value="${store.prefs.practiceArrivalSec}" data-in="p-arrival" aria-label="${t('set.practiceArrival')}"><span class="msg">s</span>
      <button class="btn small primary" data-act="p-timed">${t('prac.timed')}</button></div>
    <h3>${t('set.diag')}</h3>
    <button class="btn small" data-act="p-cal" id="p-cal">${t(S.prac.cal ? 'prac.recStop' : 'prac.rec')}</button>
    <button class="btn small" data-act="pause">${t('hud.pause')}</button>
    <button class="btn small" data-act="menu">${t('prac.exit')}</button>
  </div>
  <div class="live"><div class="stat"><label>${t('hud.error')}</label></div><b id="p-err"></b><div class="num dim" id="p-pct"></div><div class="num dim boostnum" id="p-boost"></div></div>
  <div class="demo" id="p-demobox" hidden><div class="vp" id="p-demoview"></div>
    <div class="drow"><canvas id="p-demostick" width="70" height="70"></canvas><div><b>${t('prac.demoLabel')}</b><div id="p-demotext"></div></div></div></div>`);
  S.demoStick = new StickWidget($<HTMLCanvasElement>('p-demostick'));
}

/** The live numbers of free practice and, while a demonstration plays (`demo`), its stick and instruction. */
export function drawPractice(demo: PracticeState['demo'], ended: boolean) {
  const err = angleBetweenDeg(stateQuat(S.prac.state), S.prac.target);
  $('p-err').textContent = `${fmt(err, 1)}°`;
  $('p-pct').textContent = `${fmtPct(matchPercent(err), 2)}%`;
  const pb = document.getElementById('p-boost');
  if (pb) { pb.textContent = `${t('hud.boost')} ${S.prac.boosting ? '●' : '○'}`; pb.classList.toggle('on', S.prac.boosting); }
  $('p-demobox').hidden = !demo;
  if (!demo) return;
  if (ended) { $('p-demo').textContent = t('prac.demo'); return; }
  const a = demo.run.actions[Math.min(demo.run.ticks - 1, Math.floor(demo.t))];
  const e = processInput(actionToRaw(a), store.profile.tuning);
  S.demoStick?.draw({ x: e.ex, y: e.ey }, null);
  $('p-demotext').textContent = instruction(a, 'rotate', false);
}
