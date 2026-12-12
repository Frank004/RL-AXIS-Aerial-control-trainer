import {
  RINGS_MAPS,
  RINGS_MAP_META,
  RINGS_MODES,
  TOTAL_RINGS_LEVELS,
  formatRingsTime,
  getRingsCourse,
  type ResetReason,
  type RingsCamera,
  type RingsMapId,
  type RingsMode,
  type RingsSim,
} from '../../core/rings/index.ts';
import { controller } from '../controller.ts';
import { getLang, t, type Key } from '../i18n.ts';
import type { RingsBest } from '../store.ts';

export interface RingsSetupOpts {
  mapId: RingsMapId;
  mode: RingsMode;
  startLevel: number;
  best: RingsBest | undefined;
  backButtonHtml: string;
}

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(4 - n);

/** Renders the Rings setup modal with the 4 escalating maps, checkpoint mode, and start level. */
export function renderRingsSetupHtml(o: RingsSetupOpts): string {
  const lang = getLang();
  const course = getRingsCourse(o.mapId);
  const bestLine = o.best
    ? t('rings.bestVal', formatRingsTime(o.best.timeSec), o.best.deaths)
    : t('rings.noBest');

  const lbl = (a: 'gas' | 'brake' | 'jump' | 'boost') => controller.actionLabel(a) ?? '—';

  return `<div class="card wide">
    <header><h2>${t('rings.title')}</h2>${o.backButtonHtml}</header>
    <p class="msg">${t('rings.intro')}</p>

    <h3>${t('rings.map.title')}</h3>
    <div class="grid2 rings-maps">
      ${RINGS_MAPS.map((m) => {
        const meta = RINGS_MAP_META[m];
        return `<button class="btn rings-map-btn${o.mapId === m ? ' sel' : ''}" data-act="rings-map" data-v="${m}" style="--map-accent:${meta.accent}">
          <span class="opt">
            <span class="rings-map-head"><i class="rings-dot"></i>${t(`rings.map.${m}` as Key)}</span>
            <small>${t(`rings.map.${m}.d` as Key)}</small>
          </span>
          <span class="val rings-stars" aria-label="${meta.tier}/4">${stars(meta.tier)}</span>
        </button>`;
      }).join('')}
    </div>

    <h3>${t('rings.mode.title')}</h3>
    <div class="grid3">
      ${RINGS_MODES.map((m) => `<button class="btn${o.mode === m ? ' sel' : ''}" data-act="rings-mode" data-v="${m}">
        <span class="opt">${t(`rings.mode.${m}` as Key)}</span>
      </button>`).join('')}
    </div>
    <p class="msg">${t(`rings.mode.${o.mode}.d` as Key)}</p>

    <div class="field">
      <label for="rings-start-lvl">${t('rings.startLevel')}</label>
      <div class="ctl">
        <select id="rings-start-lvl" data-in="rings-start-lvl">
          ${course.map((lvl) => `<option value="${lvl.number}" ${lvl.number === o.startLevel ? 'selected' : ''}>${lvl.number}. ${lvl.title[lang]}</option>`).join('')}
        </select>
      </div>
      ${o.startLevel > 1 ? `<div class="note">${t('rings.practiceNote')}</div>` : ''}
    </div>

    <div class="kv"><span>${t('rings.best')} (${t(`rings.map.${o.mapId}` as Key)} · ${t(`rings.mode.${o.mode}` as Key)})</span><b>${bestLine}</b></div>
    <p class="msg">${t('rings.controlsDyn', lbl('gas'), lbl('brake'), lbl('jump'), lbl('boost'))}</p>

    <div class="row">
      <button class="btn primary" data-act="rings-go" data-focus>${t('rings.launch')}</button>
      <button class="btn" data-act="rings-controls">${t('rings.remapControls')}</button>
    </div>
  </div>`;
}

/** Static shell HTML for the in-game Rings HUD. */
export function renderRingsHudHtml(mapId: RingsMapId, mode: RingsMode, cam: RingsCamera): string {
  const accent = RINGS_MAP_META[mapId].accent;
  return `<div class="hud-top rings-hud-top">
    <div class="stat"><label>${t('hud.level')}</label><b id="r-level" class="rings-lvl" style="color:${accent}"></b></div>
    <div class="stat"><label>${t('rings.hud.ring')}</label><b id="r-ring"></b></div>
    <div class="clock rings-clock">
      <div class="stat"><label>${t(`rings.map.${mapId}` as Key)} · ${t(`rings.mode.${mode}` as Key)}</label></div>
      <b id="r-time" class="num">00:00.0</b>
      <div class="bar rings-boost-bar"><i id="r-boost"></i></div>
    </div>
    <div class="stat"><label>${t('rings.hud.deaths')}</label><b id="r-deaths" class="lives">0</b></div>
    <div class="rings-hud-actions">
      <button class="btn small" data-act="rings-cam" id="r-cam">${t(`rings.cam.${cam}` as Key)}</button>
      <button class="btn small" data-act="rings-reset">${t('rings.hud.reset')}</button>
      <button class="btn small" data-act="pause">${t('hud.pause')}</button>
    </div>
  </div>
  <div class="rings-submeta">
    <span id="r-title" class="rings-title-pill" style="border-color:${accent}66"></span>
    <span id="r-flip" class="rings-flip-pill"></span>
  </div>
  <div class="banner" id="r-banner"></div>`;
}

export interface RingsBannerState {
  text: string;
  sub: string;
  kind: 'info' | 'pass' | 'fail';
}

/** Updates live Rings HUD fields without rebuilding DOM nodes. */
export function updateRingsHud(
  sim: RingsSim,
  cam: RingsCamera,
  banner: RingsBannerState | null,
): void {
  const set = (id: string, v: string) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== v) el.textContent = v;
  };
  const lang = getLang();
  const lvl = sim.currentLevel;

  set('r-level', `${lvl.number}/${TOTAL_RINGS_LEVELS}`);
  set('r-ring', `${Math.min(sim.ringIndex + 1, lvl.rings.length)}/${lvl.rings.length}`);
  set('r-time', formatRingsTime(sim.elapsedSec));
  set('r-deaths', String(sim.deaths));
  set('r-title', lvl.title[lang]);
  set('r-cam', t(`rings.cam.${cam}` as Key));

  const flipEl = document.getElementById('r-flip');
  if (flipEl) {
    let fText: string;
    let fState: string;
    if (sim.state.grounded) {
      fText = t('rings.state.grounded');
      fState = 'ground';
    } else if (sim.state.flipActiveTime > 0) {
      fText = t('rings.state.flipping');
      fState = 'active';
    } else if (sim.state.hasFlip) {
      fText = Number.isFinite(sim.state.flipTimer)
        ? t('rings.state.flipReady', sim.state.flipTimer.toFixed(1))
        : t('rings.state.flipInf');
      fState = 'ready';
    } else {
      fText = t('rings.state.noFlip');
      fState = 'spent';
    }
    if (flipEl.textContent !== fText) flipEl.textContent = fText;
    flipEl.dataset.state = fState;
  }

  const boostBar = document.getElementById('r-boost');
  if (boostBar) {
    boostBar.style.width = sim.state.boosting ? '100%' : '0%';
  }

  const bEl = document.getElementById('r-banner');
  if (!bEl) return;
  let html = '';
  if (banner) {
    const cls = banner.kind === 'fail' ? 'wave miss' : banner.kind === 'pass' ? 'wave hit' : '';
    html = `<span class="${cls}">${banner.text}</span>${banner.sub ? `<small>${banner.sub}</small>` : ''}`;
  } else if (sim.phase === 'ready') {
    html = `${lvl.title[lang]}<small>${t('rings.readyPrompt')}</small>`;
  }
  if (bEl.innerHTML !== html) bEl.innerHTML = html;
}

export function resetReasonText(reason: ResetReason, mapId: RingsMapId = 'ice'): string {
  if (reason === 'water') return t(`rings.reason.floor.${mapId}` as Key);
  if (reason === 'obstacle') return t(`rings.reason.obstacle.${mapId}` as Key);
  return t(`rings.reason.${reason}` as Key);
}

/** Renders the completion summary card when finishing Level 20. */
export function renderRingsSummaryHtml(o: {
  mapId: RingsMapId;
  elapsedSec: number;
  deaths: number;
  ringsPassed: number;
  mode: RingsMode;
  ranked: boolean;
  isNewBest: boolean;
  best: RingsBest | undefined;
  navHint: string;
}): string {
  const tile = (label: string, v: string, cls = '') =>
    `<div class="tile ${cls}"><label>${label}</label><b>${v}</b></div>`;
  const bestLabel = o.best ? formatRingsTime(o.best.timeSec) : '—';
  return `<div class="card wide">
    <header>
      <h2>${t('rings.sum.title')} · ${t(`rings.map.${o.mapId}` as Key)}</h2>
      <span class="dim">${t(`rings.mode.${o.mode}` as Key)}${o.ranked ? '' : ` · ${t('rings.unrankedTag')}`}</span>
    </header>
    <div class="tiles">
      ${tile(t('rings.hud.time'), formatRingsTime(o.elapsedSec), o.isNewBest ? 'new' : '')}
      ${tile(t('rings.hud.deaths'), String(o.deaths))}
      ${tile(o.isNewBest ? t('sum.newRecord') : t('rings.best'), bestLabel, o.isNewBest ? 'new' : '')}
    </div>
    <p class="msg">${t('rings.sum.congrats', `${t(`rings.map.${o.mapId}` as Key)} (${t(`rings.mode.${o.mode}` as Key)})`, formatRingsTime(o.elapsedSec), o.ringsPassed)}</p>
    ${!o.ranked ? `<p class="msg warn">${t('rings.practiceNote')}</p>` : ''}
    <div class="row">
      <button class="btn primary" data-act="rings-again" data-focus>${t('rings.sum.again')}</button>
      <button class="btn" data-act="rings-setup">${t('rings.sum.setup')}</button>
      <button class="btn" data-act="menu" data-back>${t('sum.menu')}</button>
    </div>
    <p class="msg navhint">${o.navHint}</p>
  </div>`;
}
