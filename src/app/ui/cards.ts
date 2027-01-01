/** The two cards that close a round and a run: the result of one pose, and the summary of a match or an endless run. */
import { html, mount } from '../dom.ts';
import { t, fmt, fmtPct, type Key } from '../i18n.ts';
import { S, type MatchCtx } from '../state.ts';
import { store } from '../store.ts';
import { boardTable, menuGlyphs, navHint } from '../ui-views.ts';
import { $, show, focusFirst } from './dom-util.ts';
import { rateInfinite, RECENT_WINDOW, type BoardEntry } from '../../core/endless.ts';
import { qRotate, DEG, type Vec3 } from '../../core/math.ts';
import { SIM_VERSION, stateQuat } from '../../core/physics.ts';
import { GENERATOR_VERSION } from '../../core/rounds.ts';
import { ROUNDS_PER_MATCH, Scorer, thresholdDeg } from '../../core/scoring.ts';

export function renderResult() {
  const r = S.round!, res = r.result!;
  const qp = stateQuat(r.sim.state), qt = r.setup.target;
  const vecAngle = (v: Vec3) => { const a = qRotate(qp, v), b = qRotate(qt, v); return Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * DEG; };
  const last = r.kind === 'arcade' && S.match!.idx >= ROUNDS_PER_MATCH - 1;
  mount($('result'), html`<div class="card${res.hit ? ' hit' : ''}" role="status">
    <div class="verdict">${t(res.hit ? 'res.hit' : 'res.miss')}</div>
    <div class="bigpct">${fmtPct(res.pct, 2)}%</div>
    <div class="kv"><span>${t('hud.error')}</span><b>${fmt(res.errorDeg, 2)}°</b></div>
    <div class="kv"><span>${t('res.threshold')}</span><b>${r.thresholdPct}% (${fmt(thresholdDeg(r.thresholdPct), 1)}°)</b></div>
    <div class="kv"><span>${t('res.nose')}</span><b>${fmt(vecAngle([0, 0, 1]), 1)}°</b></div>
    <div class="kv"><span>${t('res.roof')}</span><b>${fmt(vecAngle([0, 1, 0]), 1)}°</b></div>
    ${r.kind === 'arcade' ? html`<div class="kv"><span>${t('res.points')}</span><b>+${res.points}${res.bonus ? ` +${res.bonus} ${t('res.bonus')}` : ''}</b></div>` : ''}
    <div class="thumbs"><figure><div class="vp" id="th-you"></div><figcaption>${t('res.you')}</figcaption></figure>
      <figure><div class="vp" id="th-target"></div><figcaption>${t('res.target')}</figcaption></figure></div>
    <div class="stack">
      ${r.kind === 'arcade'
        ? html`<button class="btn primary" data-act="next" data-focus>${t(last ? 'res.finish' : 'res.next')}</button>`
        : html`<button class="btn primary" data-act="retry" data-focus>${t('res.retry')}</button>`}
      <button class="btn" data-act="review">${t('res.review')}</button>
      ${r.kind === 'arcade' ? html`<button class="btn" data-act="retry">${t('res.retry')}</button>` : ''}
      ${r.kind === 'timed' ? html`<button class="btn" data-act="timed-exit" data-back>${t('common.back')}</button>` : ''}
    </div>
    <p class="msg navhint">${t('res.switch', ...menuGlyphs())}</p></div>`);
  show('result', true);
  focusFirst($('result'));
}

/** The card at the end of a match or an endless run. */
export function renderSummary(m: MatchCtx, sum: ReturnType<Scorer['summary']>, board: BoardEntry[], ranked: boolean) {
  const tile = (label: string, v: string, cls = '') => html`<div class="tile ${cls}"><label>${label}</label><b>${v}</b></div>`;
  const rating = m.endless && m.endless.lives === 0 ? rateInfinite(m.scorer.results, m.endless.start) : null;
  mount($('summary'), html`<div class="card wide">
    <header><h2>${t(m.endless?.touch ? 'sum.touch' : m.endless ? 'sum.endless' : 'sum.title')}</h2><span class="dim">${t(`level.${m.spec.level}` as Key)} · ${t(`mode.${m.mode}` as Key)}${m.endless?.touch ? ` · ${t(m.endless.run === 'touch' ? 'touch.ghost.on' : 'touch.ghost.off')}` : ''}${(m.endless ? m.endless.seconds : m.spec.seconds) ? ` · ${fmt((m.endless ? m.endless.seconds : m.spec.seconds)!, 1)} s` : ''}${ranked ? '' : ` · ${t('lives.inf')}`}</span></header>
    <div class="tiles">
      ${tile(t('sum.hits'), `${sum.hits}/${sum.rounds}`)}${tile(t('sum.avg'), `${fmt(sum.avgPct, 2)}%`)}${tile(t('sum.median'), `${fmt(sum.medianErrDeg, 1)}°`)}
      ${tile(t('sum.best'), String(sum.bestStreak))}
      ${rating
        ? html`${tile(t('sum.accuracy'), rating.poses ? `${fmtPct(rating.accuracy, 1)}%` : '–', 'new')}${tile(t('sum.recent', RECENT_WINDOW), rating.poses ? `${fmtPct(rating.recent, 1)}%` : '–')}`
        : tile(t('sum.score'), String(sum.score))}
      ${rating ? '' : m.endless
        ? tile(t('sum.reached'), t(`level.${m.spec.level}` as Key))
        : tile(m.isNewRecord ? t('sum.newRecord') : t('sum.record'), String(store.getRecord(m.spec.level, m.mode)), m.isNewRecord ? 'new' : '')}
    </div>
    ${rating ? html`<h3>${t('sum.byLevel')}</h3>
    ${rating.byLevel.length === 0 ? html`<p class="msg">${t('sum.noPoses')}</p>` : html`<table class="board"><thead><tr><th>${t('sum.level')}</th><th>${t('sum.poses')}</th><th>${t('sum.hits')}</th><th>${t('sum.accuracy')}</th></tr></thead>
    <tbody>${rating.byLevel.map((l) => html`<tr><td>${t(`level.${l.level}` as Key)}</td><td>${l.poses}</td><td>${l.hits}</td><td>${fmtPct(l.accuracy, 1)}%</td></tr>`)}</tbody></table>`}
    <p class="msg">${t('sum.infNote')}</p>` : m.endless ? html`<h3>${t('sum.board')}${m.isNewRecord ? html` <span class="tag">${t('sum.newRecord')}</span>` : ''}</h3>
    ${board.length === 0 ? html`<p class="msg">${t('sum.emptyBoard')}</p>` : boardTable(board, m.endless.rank)}
    ${m.endless.rank < 0 && sum.score > 0 ? html`<p class="msg">${t('sum.offBoard')}</p>` : ''}` : ''}
    <div class="rounds">${m.scorer.results.slice(-40).map((r) => html`<div class="${r.hit ? 'hit' : ''}" title="${fmt(r.errorDeg, 1)}°">${r.hit ? '✓' : '✕'}<br>${fmtPct(r.pct, 0)}</div>`)}</div>
    <p class="msg">${t('sum.seed')} <span class="num">${m.spec.seed}</span><span class="hint"> · ${GENERATOR_VERSION} · ${SIM_VERSION}</span></p>
    <div class="row">
      <button class="btn primary" data-act="again" data-focus>${t('sum.again')}</button>
      ${m.endless ? '' : html`<button class="btn" data-act="repeat">${t('sum.repeat')}</button>`}
      <button class="btn" data-act="menu" data-back>${t('sum.menu')}</button>
    </div>
    <p class="msg navhint">${navHint()}</p></div>`);
  focusFirst($('summary'));
}
