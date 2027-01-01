import {
  RINGS_MAPS,
  RINGS_MAP_META,
  RINGS_MODES,
  RINGS_ROUTES,
  formatRingsTime,
  getRingsCourse,
  type ResetReason,
  type RingsCamera,
  type RingsMapId,
  type RingsMode,
  type RingsRoute,
  type RingsSim,
} from '../../core/rings/index.ts';
import { controller } from '../controller.ts';
import { html, mount } from '../dom.ts';
import { getLang, t, type Key } from '../i18n.ts';
import { store, type RingsBest } from '../store.ts';
import { ICONS } from '../ui/icons.ts';

export interface RingsSetupOpts {
  mapId: RingsMapId;
  mode: RingsMode;
  /** Level by level, or Endless. Defaults to level by level. */
  route?: RingsRoute;
  startLevel: number;
  /** The boost tank option: spend boost, refill at every ring. Off by default. */
  boostTank?: boolean;
  levelPickerOpen?: boolean;
  /** The best time of the chosen map on the chosen route. */
  best: RingsBest | undefined;
  /** The overlay's back button, already built. */
  backButton: Node;
}

/** What the HUD and the summary call a run: its map and its mode, or its map and Endless. */
export function ringsRunLabel(mapId: RingsMapId, mode: RingsMode, route: RingsRoute = 'course'): string {
  return `${t(`rings.map.${mapId}` as Key)} · ${route === 'endless' ? t('rings.route.endless') : t(`rings.mode.${mode}` as Key)}`;
}

/** In-engine screenshots of each world, shown on the map cards (`public/rings/`). */
const MAP_SHOT: Record<RingsMapId, string> = {
  beach: `${import.meta.env.BASE_URL}rings/beach.jpg`,
  ice: `${import.meta.env.BASE_URL}rings/ice.jpg`,
  forest: `${import.meta.env.BASE_URL}rings/forest.jpg`,
  fire: `${import.meta.env.BASE_URL}rings/fire.jpg`,
  caves: `${import.meta.env.BASE_URL}rings/caves.jpg`,
  jungle: `${import.meta.env.BASE_URL}rings/jungle.jpg`,
  gauntlet: `${import.meta.env.BASE_URL}rings/gauntlet.jpg`,
};

const MAX_TIER = Math.max(...RINGS_MAPS.map((m) => RINGS_MAP_META[m].tier));
/**
 * The boost gauge: bars in a circle over 270° of the dial, open at the bottom, that light up from
 * orange to green as the tank fills and grow along the way. Radii in the 100-unit viewBox.
 */
const METER_SEGS = 20;
const METER_SEG_IN = 33;
const METER_SEG_MIN = 5;
const METER_SEG_MAX = 11;
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(MAX_TIER - n);

const isTouchOnly = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(hover: none) and (pointer: coarse)').matches;

const mapRingsRange = (mapId: RingsMapId): string => {
  const counts = getRingsCourse(mapId).map((lvl) => lvl.rings.length);
  const min = Math.min(...counts);
  const max = Math.max(...counts);
  return min === max ? String(min) : `${min}–${max}`;
};

/** The names of the bound keys and buttons come from the profile and the controller: they go in as text. */
function controlsSummary(): DocumentFragment {
  const lbl = (a: 'gas' | 'brake' | 'jump' | 'boost' | 'handbrake' | 'reset') => controller.actionLabel(a) ?? '—';
  const hasPad = !!controller.deviceKind();
  if (controller.onScreenOnly()) return html`<p class="msg rings-controls-msg">${t('rings.controlsScreen', t(store.prefs.screenRoll === 'right' ? 'act.rollRight' : 'act.rollLeft'))}</p>`;
  if (isTouchOnly() && !hasPad) {
    return html`<p class="msg warn rings-controls-msg">${t('rings.controlsTouchNone')}</p>`;
  }
  const key = isTouchOnly() || (hasPad && controller.lastDevice === 'pad')
    ? 'rings.controlsPad'
    : 'rings.controlsDyn';
  return html`<p class="msg rings-controls-msg">${t(key, lbl('gas'), lbl('brake'), lbl('jump'), lbl('boost'), lbl('handbrake'), lbl('reset'))}</p>`;
}

/**
 * Builds the Rings setup screen: a page of its own that fills the window, so nothing is cut off
 * by a card. The maps are on one side, the route and its options on the other (one under the
 * other on an upright phone), and the launch bar stays in reach at the bottom.
 *
 * On the level-by-level route it offers the checkpoint mode and the start level. Endless always
 * starts at Level 1 and the checkpoint mode has no effect on it, so those two controls make way
 * for its rules and its own best time.
 */
export function renderRingsSetup(o: RingsSetupOpts): DocumentFragment {
  const lang = getLang();
  const route = o.route ?? 'course';
  const endless = route === 'endless';
  const course = getRingsCourse(o.mapId);
  const currentLvl = course[Math.max(0, Math.min(course.length - 1, o.startLevel - 1))];
  const pickerOpen = !endless && !!o.levelPickerOpen;
  const tank = !!o.boostTank;
  const bestLine = o.best
    ? t('rings.bestVal', formatRingsTime(o.best.timeSec), o.best.deaths)
    : t('rings.noBest');
  const chosen = RINGS_MAP_META[o.mapId];

  const check = () => html`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.4 3 3 6-6.6"/></svg>`;

  const view = html`<div class="rings-screen rings-setup">
    <header class="rings-top"><h2>${t('rings.title')}</h2>${o.backButton}</header>

    <div class="rings-scroll" data-scroller><div class="rings-body">
      <section class="rings-pane rings-pane-maps">
        <div class="rings-maps" role="group" aria-label="${t('rings.map.title')}">
          ${RINGS_MAPS.map((m) => {
            const meta = RINGS_MAP_META[m];
            const selected = o.mapId === m;
            const card = html`<button class="btn rings-map-btn${selected ? ' sel' : ''}" data-act="rings-map" data-v="${m}" aria-pressed="${selected}">
              <span class="rings-map-shot">
                <img alt="" width="720" height="405" decoding="async">
                <span class="rings-map-check">${check()}</span>
                <span class="rings-stars" aria-label="${meta.tier}/${MAX_TIER}">${stars(meta.tier)}</span>
              </span>
              <span class="rings-map-info">
                <span class="rings-map-head">${t(`rings.map.${m}` as Key)}</span>
                <span class="rings-map-count num">${t('rings.map.ringsPerLvl', mapRingsRange(m))}</span>
              </span>
            </button>`;
            // The accent colour and the picture are set as properties, never written into markup.
            card.querySelector<HTMLElement>('button')!.style.setProperty('--map-accent', meta.accent);
            card.querySelector('img')!.src = MAP_SHOT[m];
            return card;
          })}
        </div>
        <div class="rings-map-detail">
          <p class="rings-map-detail-head">
            <b class="rings-map-detail-name">${t(`rings.map.${o.mapId}` as Key)}</b>
            <span class="rings-map-detail-stars" aria-hidden="true">${stars(chosen.tier)}</span>
            <span class="rings-map-detail-count num">${t('rings.map.ringsPerLvl', mapRingsRange(o.mapId))}</span>
          </p>
          <p class="rings-map-blurb">${t(`rings.map.${o.mapId}.d` as Key)}</p>
        </div>
      </section>

      <section class="rings-pane rings-pane-opts">
        <div class="rings-options">
          <section class="rings-opt rings-opt-route">
            <h3>${t('rings.route.title')}</h3>
            <div class="row rings-modes rings-routes" role="group" aria-label="${t('rings.route.title')}">
              ${RINGS_ROUTES.map((r) => {
                const selected = route === r;
                return html`<button class="btn small${selected ? ' sel' : ''}" data-act="rings-route" data-v="${r}" aria-pressed="${selected}">${t(`rings.route.${r}` as Key)}</button>`;
              })}
            </div>
            <p class="msg rings-route-desc">${t(`rings.route.${route}.d` as Key)}</p>
          </section>

          ${endless ? html`<section class="rings-opt rings-opt-endless">
            <h3>${t('rings.route.endless')}</h3>
            <p class="msg rings-endless-rules">${t('rings.endless.rules')}</p>
            <p class="msg rings-lvl-note">${t('rings.best')}: ${bestLine}</p>
          </section>` : html`<section class="rings-opt rings-opt-mode">
            <h3>${t('rings.mode.title')}</h3>
            <div class="row rings-modes" role="group" aria-label="${t('rings.mode.title')}">
              ${RINGS_MODES.map((m) => {
                const selected = o.mode === m;
                return html`<button class="btn small${selected ? ' sel' : ''}" data-act="rings-mode" data-v="${m}" aria-pressed="${selected}">${t(`rings.mode.${m}` as Key)}</button>`;
              })}
            </div>
            <p class="msg rings-mode-desc">${t(`rings.mode.${o.mode}.d` as Key)}</p>
          </section>

          <section class="rings-opt rings-opt-level">
            <h3 id="rings-lvl-label">${t('rings.startLevel')}</h3>
            <button id="rings-lvl-btn" class="btn rings-lvl-trigger" data-act="rings-lvl-toggle" aria-expanded="${pickerOpen}" aria-haspopup="listbox" aria-labelledby="rings-lvl-label rings-lvl-cur">
              <span class="rings-lvl-cur" id="rings-lvl-cur"><span class="rings-lvl-num num">${currentLvl.number}</span>${currentLvl.title[lang]}</span>
              <span class="val rings-lvl-chev" aria-hidden="true">${pickerOpen ? '▴' : '▾'}</span>
            </button>
            <p class="msg rings-lvl-note${o.startLevel > 1 ? ' warn' : ''}">${o.startLevel > 1 ? t('rings.practiceNote') : `${t('rings.best')}: ${bestLine}`}</p>
          </section>`}
        </div>
        ${pickerOpen ? html`<div class="rings-lvl-list" role="listbox" aria-label="${t('rings.startLevel')}">
          ${course.map((lvl) => {
            const sel = lvl.number === o.startLevel;
            return html`<button class="btn small rings-lvl-opt${sel ? ' sel' : ''}" role="option" aria-selected="${sel}" data-act="rings-lvl-pick" data-v="${lvl.number}" ?data-focus="${sel}">
              <span class="rings-lvl-num num">${lvl.number}</span>
              <span class="rings-lvl-name">${lvl.title[lang]}</span>
            </button>`;
          })}
        </div>` : ''}

        <section class="rings-opt rings-opt-boost">
          <h3 id="rings-boost-label">${t('rings.boost.title')}</h3>
          <button class="btn rings-switch${tank ? ' on' : ''}" role="switch" aria-checked="${tank}" data-act="rings-boost" aria-labelledby="rings-boost-label rings-boost-name">
            <span class="rings-switch-track" aria-hidden="true"><span class="rings-switch-knob"></span></span>
            <span class="rings-switch-name" id="rings-boost-name">${t('rings.boost.tank')}</span>
            <span class="val rings-switch-state">${t(tank ? 'rings.boost.on' : 'rings.boost.off')}</span>
          </button>
          <p class="msg rings-boost-desc">${t(tank ? 'rings.boost.on.d' : 'rings.boost.off.d')}</p>
        </section>

        ${controlsSummary()}
      </section>
    </div></div>

    <footer class="rings-setup-foot">
      <button class="btn primary rings-launch-btn" data-act="rings-go" ?data-focus="${!pickerOpen}">
        ${ICONS.play()}<span>${t('rings.launch')}</span>
      </button>
      <button class="btn rings-controls-btn" data-act="rings-controls" aria-label="${t('rings.remapControls')}" title="${t('rings.remapControls')}">
        ${ICONS.pad()}
        <span class="rings-btn-full">${t('rings.remapControls')}</span>
        <span class="rings-btn-short">${t('rings.remapShort')}</span>
      </button>
    </footer>
  </div>`;
  view.querySelector<HTMLElement>('.rings-map-detail')!.style.setProperty('--map-accent', chosen.accent);
  return view;
}

/** Static shell for the in-game Rings HUD. */
export function renderRingsHud(mapId: RingsMapId, mode: RingsMode, cam: RingsCamera, route: RingsRoute = 'course'): DocumentFragment {
  const accent = RINGS_MAP_META[mapId].accent;
  const camFull = t(`rings.cam.${cam}` as Key);
  const resetLbl = t('rings.hud.reset');
  const pauseLbl = t('hud.pause');

  const view = html`<div class="rings-hud-chrome">
    <div class="hud-top rings-hud-top">
      <div class="stat rings-stat rings-stat-level"><label>${t('hud.level')}</label><b id="r-level" class="rings-lvl"></b></div>
      <div class="stat rings-stat rings-stat-ring"><label>${t('rings.hud.ring')}</label><b id="r-ring"></b></div>
      <div class="clock rings-clock">
        <div class="stat"><label>${ringsRunLabel(mapId, mode, route)}</label></div>
        <b id="r-time" class="num">00:00.0</b>
        <div class="bar rings-boost-bar"><i id="r-boost"></i></div>
      </div>
      <div class="stat rings-stat rings-stat-deaths"><label>${t('rings.hud.deaths')}</label><b id="r-deaths" class="lives">0</b></div>
      <div class="rings-hud-actions">
        <button class="btn small hud-btn rings-act-btn rings-cam-btn" data-act="rings-cam" id="r-cam" data-cam="${cam}" aria-label="${camFull}" title="${camFull}">
          ${ICONS.cam()}${ICONS.camRing()}<span id="r-cam-full" class="hud-btn-text">${camFull}</span>
        </button>
        <button class="btn small hud-btn rings-act-btn" data-act="rings-reset" aria-label="${resetLbl}" title="${resetLbl}">
          ${ICONS.reset()}<span class="hud-btn-text">${resetLbl}</span>
        </button>
        <button class="btn small hud-btn rings-act-btn" data-act="pause" aria-label="${pauseLbl}" title="${pauseLbl}">
          ${ICONS.pause()}<span class="hud-btn-text">${pauseLbl}</span>
        </button>
      </div>
    </div>
    <div class="rings-submeta">
      <span id="r-title" class="rings-title-pill"></span>
      <span id="r-flip" class="rings-flip-pill"></span>
    </div>
  </div>
  <div class="banner rings-banner" id="r-banner" hidden></div>
  <div class="rings-boost-meter" id="r-meter">
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <filter id="r-meter-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.6"/></filter>
      </defs>
      <circle class="rings-meter-bezel" cx="50" cy="50" r="48"/>
      <circle class="rings-meter-face" cx="50" cy="50" r="45"/>
      <g class="rings-meter-segs rings-meter-segs-glow"></g>
      <g class="rings-meter-segs" id="r-meter-segs"></g>
    </svg>
    <b id="r-meter-num" class="num">100</b>
    <label>${t('hud.boost')}</label>
  </div>`;
  view.querySelector<HTMLElement>('#r-level')!.style.color = accent;
  view.querySelector<HTMLElement>('#r-title')!.style.borderColor = `${accent}66`;
  // The dial's bars are made in the SVG namespace: a nested template would make HTML `line`s, which
  // the SVG does not draw. Two copies: one blurred behind for the glow, one sharp on top.
  for (const group of view.querySelectorAll('.rings-meter-segs')) {
    for (let i = 0; i < METER_SEGS; i++) {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      const grow = i / (METER_SEGS - 1);
      l.setAttribute('x1', '50'); l.setAttribute('y1', String(50 - METER_SEG_IN));
      l.setAttribute('x2', '50'); l.setAttribute('y2', String(50 - METER_SEG_IN - METER_SEG_MIN - (METER_SEG_MAX - METER_SEG_MIN) * grow));
      l.setAttribute('transform', `rotate(${-135 + (270 * (i + 0.5)) / METER_SEGS} 50 50)`);
      l.setAttribute('stroke', `hsl(${Math.round(18 + grow * 112)} 95% ${Math.round(56 - grow * 8)}%)`);
      group.appendChild(l);
    }
  }
  return view;
}

export interface RingsBannerState {
  text: string;
  sub: string;
  /** `ask` is the question a first press of Reset puts up. */
  kind: 'info' | 'pass' | 'fail' | 'ask';
}

/** What each banner shows now, so it is rebuilt only when that changes. Kept here, not on the element, so nothing is added to the page. */
const bannerShown = new WeakMap<Element, string>();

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

  set('r-level', `${lvl.number}/${sim.course.length}`);
  set('r-ring', `${Math.min(sim.ringIndex + 1, lvl.rings.length)}/${lvl.rings.length}`);
  set('r-time', formatRingsTime(sim.elapsedSec));
  // The clock only counts past the start line: show it held while the car is on the platform or dead.
  document.getElementById('r-time')?.classList.toggle('held', !sim.clockRunning && sim.phase !== 'finished');
  set('r-deaths', String(sim.deaths));
  set('r-title', lvl.title[lang]);

  // The camera button names the camera in use and shows its drawing: the word is hidden where there is no room for it.
  const camFull = t(`rings.cam.${cam}` as Key);
  set('r-cam-full', camFull);
  const camBtn = document.getElementById('r-cam');
  if (camBtn && camBtn.getAttribute('aria-label') !== camFull) {
    camBtn.setAttribute('aria-label', camFull);
    camBtn.setAttribute('title', camFull);
  }
  if (camBtn && camBtn.dataset.cam !== cam) camBtn.dataset.cam = cam;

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

  // With the tank the bar is the boost left; with the infinite boost it only marks the flame.
  const boostBar = document.getElementById('r-boost');
  if (boostBar) {
    const frac = sim.boostTank ? sim.boostFrac : sim.state.boosting ? 1 : 0;
    boostBar.style.width = `${Math.round(frac * 1000) / 10}%`;
    const bar = boostBar.parentElement;
    if (bar) {
      bar.classList.toggle('tank', sim.boostTank);
      bar.classList.toggle('low', sim.boostTank && frac < 0.25);
    }
  }

  // The gauge: the arc is what is left in the tank (always full with the infinite boost), the
  // number the boost in it, and it lights up while the flame is on.
  const meter = document.getElementById('r-meter');
  if (meter) {
    const frac = sim.boostFrac;
    const flame = sim.phase !== 'resetting' && sim.state.boosting;
    const lit = Math.round(METER_SEGS * frac);
    for (const group of meter.querySelectorAll('.rings-meter-segs')) {
      group.childNodes.forEach((n, i) => { if (n instanceof Element) n.classList.toggle('lit', i < lit); });
    }
    set('r-meter-num', sim.boostTank ? String(Math.round(sim.state.boost)) : '∞');
    meter.classList.toggle('on', flame);
    meter.classList.toggle('low', sim.boostTank && frac < 0.25);
    meter.classList.toggle('empty', sim.boostTank && sim.state.boost <= 0);
    meter.classList.toggle('inf', !sim.boostTank);
  }

  const bEl = document.getElementById('r-banner');
  if (!bEl) return;
  let kind = '';
  let cls = '';
  let text = '';
  let sub = '';
  if (banner) {
    kind = banner.kind;
    cls = banner.kind === 'fail' ? 'wave miss' : banner.kind === 'pass' ? 'wave hit' : banner.kind === 'ask' ? 'rings-ask' : '';
    text = banner.text;
    sub = banner.sub;
  } else if (sim.phase === 'ready') {
    kind = 'ready';
    cls = 'rings-ready-title';
    text = lvl.title[lang];
    sub = t(controller.onScreenOnly() ? 'rings.readyPromptScreen' : isTouchOnly() && !controller.deviceKind() ? 'rings.readyPromptTouch' : 'rings.readyPrompt');
  }
  bEl.hidden = !kind;
  if (bEl.dataset.kind !== kind) bEl.dataset.kind = kind;
  const shown = JSON.stringify([kind, cls, text, sub]);
  if (bannerShown.get(bEl) === shown) return;
  bannerShown.set(bEl, shown);
  if (!kind) mount(bEl);
  else mount(bEl, html`<span class="${cls}">${text}</span>${sub ? html`<small>${sub}</small>` : ''}`);
}

export function resetReasonText(reason: ResetReason, mapId: RingsMapId = 'ice'): string {
  if (reason === 'water') return t(`rings.reason.floor.${mapId}` as Key);
  if (reason === 'obstacle') return t(`rings.reason.obstacle.${mapId}` as Key);
  return t(`rings.reason.${reason}` as Key);
}

/** Builds the completion summary card when finishing Level 20. */
export function renderRingsSummary(o: {
  mapId: RingsMapId;
  elapsedSec: number;
  deaths: number;
  ringsPassed: number;
  mode: RingsMode;
  route?: RingsRoute;
  ranked: boolean;
  isNewBest: boolean;
  best: RingsBest | undefined;
  navHint: string;
}): DocumentFragment {
  const tile = (label: string, v: string, cls = '') =>
    html`<div class="tile ${cls}"><label>${label}</label><b>${v}</b></div>`;
  const bestLabel = o.best ? formatRingsTime(o.best.timeSec) : '—';
  const route = o.route ?? 'course';
  const modeName = route === 'endless' ? t('rings.route.endless') : t(`rings.mode.${o.mode}` as Key);
  return html`<div class="card wide rings-summary">
    <header>
      <h2>${t('rings.sum.title')} · ${t(`rings.map.${o.mapId}` as Key)}</h2>
      <span class="dim">${modeName}${o.ranked ? '' : ` · ${t('rings.unrankedTag')}`}</span>
    </header>
    <div class="tiles rings-summary-tiles">
      ${tile(t('rings.hud.time'), formatRingsTime(o.elapsedSec), `rings-tile-hero ${o.isNewBest ? 'new' : ''}`)}
      ${tile(t('rings.hud.deaths'), String(o.deaths))}
      ${tile(o.isNewBest ? t('sum.newRecord') : t('rings.best'), bestLabel, o.isNewBest ? 'new' : '')}
    </div>
    <p class="msg">${t('rings.sum.congrats', `${t(`rings.map.${o.mapId}` as Key)} (${modeName})`, formatRingsTime(o.elapsedSec), o.ringsPassed)}</p>
    ${!o.ranked ? html`<p class="msg warn">${t('rings.practiceNote')}</p>` : ''}
    <div class="row rings-summary-actions">
      <button class="btn primary rings-again-btn" data-act="rings-again" data-focus>${t('rings.sum.again')}</button>
      <button class="btn" data-act="rings-setup">${t('rings.sum.setup')}</button>
      <button class="btn" data-act="menu" data-back>${t('sum.menu')}</button>
    </div>
    <p class="msg navhint">${o.navHint}</p>
  </div>`;
}
