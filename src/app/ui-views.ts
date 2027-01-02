/**
 * The views that show data from outside the source code: stored settings, records and bindings, and what the
 * Gamepad API reports. They were lifted out of game.ts so they can be rendered in a test without WebGL
 * (this file must not import three.js or the scene).
 *
 * Every view is built with `html` (see dom.ts): a value is always a text node or an attribute set through the DOM,
 * never parsed as markup.
 */
import pkg from '../../package.json';
import { controller, bindingLabel, keyLabel } from './controller.ts';
import { html } from './dom.ts';
import { ICONS } from './ui/icons.ts';
import { PICTURE_LEVELS, advised, device, levelOf, pictureOf } from './picture.ts';
import { SCENERY_DETAILS } from './rings/scenery-detail.ts';
import { store, ACTIONS, CAM_KEYS, CAM_LIMITS, GUIDE_POS, SCREEN_ROLLS, isDefaultCam, type ActionId, type RunKind } from './store.ts';
import { t, fmt, getLang, type Key } from './i18n.ts';
import { RING_CAM_MODES } from '../core/rings/camera.ts';
import { GUIDE_MODES, LEVELS, LEVEL_CONFIG } from '../core/scoring.ts';
import { ENDLESS_LIVES_OPTIONS, RECENT_WINDOW, type BoardEntry } from '../core/endless.ts';
import { TOUCH_SECONDS } from '../core/touch.ts';
import type { GuideAction, RollSet } from '../core/guide.ts';

/** Settings are grouped the way Rocket League does it: how the game plays, how it is controlled, how it looks. */
export const SETTINGS_TABS = ['gameplay', 'camera', 'controls', 'interface'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** Which board the ball-touch run goes on with the current settings. */
export const touchKind = (): RunKind => (store.prefs.touchGhost ? 'touch' : 'touchFree');
/** Next to a run button: the top score to beat, or, with infinite tries, that the run is judged on accuracy instead. */
export const recordTag = (run: RunKind) => (store.prefs.endlessLives > 0 ? `${t('menu.record')} ${store.endlessBest(store.prefs.guideMode, run)}` : `${t('lives.inf')} · ${t('menu.accuracy')}`);

const touchOnly = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: none) and (pointer: coarse)').matches;
/**
 * A controller's name as a person knows it. A browser reports "DualSense Wireless Controller (STANDARD GAMEPAD
 * Vendor: 054c Product: 0ce6)": the part in brackets is for a driver, and on a phone it took two lines.
 */
export function padName(id: string): string {
  return (id.replace(/\s*\([^)]*(?:vendor|product|gamepad)[^)]*\)/gi, '').trim() || id).slice(0, 60);
}

export function deviceLine(): string {
  const k = controller.deviceKind();
  document.documentElement.classList.toggle('nopad', !k);
  return k ? t(`dev.${k}` as Key) : t(touchOnly() ? (store.prefs.screenControls ? 'dev.screen' : 'dev.touchNone') : 'dev.none');
}

/** Face buttons that match T / X / back on the device in hand. Keyboard names stay in front. */
export function menuGlyphs(): [string, string, string] {
  const k = controller.lastDevice === 'pad' ? controller.deviceKind() : null;
  if (k === 'xbox') return ['T · Y', 'X · A', 'B'];
  if (k === 'ps4' || k === 'ps5') return ['T · △', 'X · ✕', '○'];
  return ['T', 'X', 'Esc'];
}
export function navHint(): string { return t('menu.nav', ...menuGlyphs()); }

export function rollsNote(): string {
  const u = store.prefs.rolls, b = controller.boundRolls();
  if (!u.left && !u.right && !u.mod) return t('set.rolls.none');
  const missing = (['left', 'right', 'mod'] as const).filter((k) => u[k] && !b[k]).map((k) => t(k === 'left' ? 'act.rollLeft' : k === 'right' ? 'act.rollRight' : 'act.airRoll'));
  return missing.length ? t('set.rolls.unbound', missing.join(', ')) : '';
}

/** One chip per roll input in `rolls`: the ones unticked in Settings are left out. The key or button name on a chip is text. */
export function chips(on: { l: boolean; m: boolean; r: boolean }, rec: GuideAction | null, rolls: RollSet, labels = true): DocumentFragment {
  const chip = (a: ActionId, isOn: boolean, isRec: boolean) => {
    const k = labels ? controller.actionLabel(a) : null;
    return html`<span class="chip${isOn ? ' on' : ''}${isRec ? ' rec' : ''}">${t(`act.${a}` as Key)}${k ? html`<span class="kbd">${k}</span>` : ''}</span>`;
  };
  return html`${rolls.left ? chip('rollLeft', on.l, rec?.roll === 'left') : ''}${rolls.mod ? chip('airRoll', on.m, rec?.roll === 'mod') : ''}${rolls.right ? chip('rollRight', on.r, rec?.roll === 'right') : ''}`;
}

export function menuView(): DocumentFragment {
  const p = store.prefs;
  return html`<div class="menu-col">
    <div><h1 class="logo">${t('app.title')}</h1><p class="sub">${t('app.subtitle')}</p></div>
    <p class="menu-hint">${t('menu.hint')}</p>
    <nav>
      <button class="btn primary" data-act="start" data-focus>${t('menu.match')}</button>
      <button class="btn" data-act="endless">${t('menu.endless')}</button>
      <button class="btn" data-act="touch">${t('menu.touch')}</button>
      <button class="btn menu-rings-btn" data-act="rings"><span class="badge-new">${t('menu.new')}</span>${t('menu.rings')}</button>
      <button class="btn" data-act="practice">${t('menu.practice')}</button>
      <button class="btn" data-act="cars">${t('menu.car')}<span class="val">${t(`car.${p.car}` as Key)}</span></button>
      <button class="btn" data-act="settings">${t('menu.settings')}</button>
    </nav>
    <div class="meta"><span>${t('menu.record')} · ${t(`level.${p.level}` as Key)} · ${t(`mode.${p.guideMode}` as Key)}: <b class="num">${store.getRecord(p.level, p.guideMode)}</b></span>
    <span id="menu-device">${deviceLine()}</span><span class="dim navhint">${navHint()}</span></div>
  </div>
  <aside class="corner"><strong>${t('credits.by')}</strong><span class="dim num">v${pkg.version}</span><button class="link" data-act="credits">${t('credits.sources')}</button></aside>`;
}

/** The top-score table of an endless run. `rank` is the row this run took, or -1. Every cell comes from stored data and is text. */
export function boardTable(board: readonly BoardEntry[], rank: number): DocumentFragment {
  const day = (iso: string) => new Date(iso).toLocaleDateString(getLang(), { day: 'numeric', month: 'short' });
  return html`<table class="board"><thead><tr><th>#</th><th>${t('sum.score')}</th><th>${t('sum.poses')}</th><th><span class="th-full">${t('sum.reached')}</span><span class="th-short">${t('hud.level')}</span></th><th><span class="th-full">${t('sum.best')}</span><span class="th-short">${t('hud.streak')}</span></th><th>${t('sum.date')}</th></tr></thead>
    <tbody>${board.map((b, i) => html`<tr class="${i === rank ? 'me' : ''}"><td>${i + 1}</td><td>${b.score}</td><td>${b.waves}</td><td>${t(`level.${b.level}` as Key)}</td><td>${b.bestStreak}</td><td>${i === rank ? t('sum.thisRun') : day(b.date)}</td></tr>`)}</tbody></table>`;
}

export interface SettingsOpts {
  /** The overlay's back button, already built. */
  back: Node;
  tab: SettingsTab;
  /** Opened from the pause menu of a match: a level change restarts it, and the run keeps its timer, tries and guide. */
  inRun: boolean;
}

export function settingsView(o: SettingsOpts): DocumentFragment {
  const pr = store.profile, p = store.prefs, tu = pr.tuning;
  const kind = controller.deviceKind();
  const nAxes = Math.max(4, controller.pad()?.axes.length ?? 4);
  const axisSel = (id: 'axisX' | 'axisY') => html`<select data-in="axis" data-k="${id}">${Array.from({ length: nAxes }, (_, i) => html`<option value="${i}" ?selected="${pr[id] === i}">${i}</option>`)}</select>`;
  const pair = (k: 'sensitivity' | 'deadzone', min: number, max: number, step: number) =>
    html`<input type="range" min="${min}" max="${max}" step="${step}" value="${tu[k]}" data-in="tune" data-k="${k}"><input type="number" min="${min}" max="${max}" step="${step}" value="${tu[k]}" data-in="tune" data-k="${k}">`;
  const check = (inp: string, v: boolean) => html`<input id="set-${inp}" type="checkbox" data-in="${inp}" ?checked="${v}">`;
  const useRoll = (k: keyof RollSet) => html`<input id="set-roll-${k}" data-k="${k}" type="checkbox" data-in="use-roll" ?checked="${p.rolls[k]}">`;
  const bind = (a: ActionId) => {
    const padL = kind ? bindingLabel(pr.pad[a], kind) : bindingLabel(pr.pad[a], 'generic');
    const dupP = controller.duplicatesOf(a, 'pad'), dupK = controller.duplicatesOf(a, 'key');
    const dups = [...new Set([...dupP, ...dupK])];
    // One button per slot: it shows what is bound and a press on it binds again. Where the row is narrow the
    // word "Assign" is left out and the device's drawing stands in for the column heading. Its name for a screen
    // reader says the action, the device, what is bound now, and what a press does.
    const name = t(`act.${a}` as Key);
    return html`<div class="bindrow"><b>${name}</b>
      <span class="slot" data-dev="pad"><button class="btn small bind-btn" data-act="bind-pad" data-v="${a}" aria-label="${name}, ${t('set.pad')}: ${padL ?? '—'}. ${t('set.assign')}"><span class="slot-dev" aria-hidden="true">${ICONS.pad()}</span><span class="kbd">${padL ?? '—'}</span><span class="bind-word">${t('set.assign')}</span></button><button class="btn small ghost bind-clear" data-act="clear-pad" data-v="${a}" aria-label="${name}: ${t('set.clear')} (${t('set.pad')})">${ICONS.clear()}</button></span>
      <span class="slot" data-dev="key"><button class="btn small bind-btn" data-act="bind-key" data-v="${a}" aria-label="${name}, ${t('set.key')}: ${keyLabel(pr.keys[a]) ?? '—'}. ${t('set.assign')}"><span class="slot-dev" aria-hidden="true">${ICONS.keys()}</span><span class="kbd">${keyLabel(pr.keys[a]) ?? '—'}</span><span class="bind-word">${t('set.assign')}</span></button><button class="btn small ghost bind-clear" data-act="clear-key" data-v="${a}" aria-label="${name}: ${t('set.clear')} (${t('set.key')})">${ICONS.clear()}</button></span>
      ${dups.length ? html`<span class="msg warn span-all">${t('set.dup', dups.map((d) => t(`act.${d}` as Key)).join(', '))}</span>` : ''}</div>`;
  };
  const lv = LEVELS.map((l) => `${t(`level.${l}` as Key)} ${LEVEL_CONFIG[l].arrivalSec} s`).join(' · ');
  const inRun = o.inRun;
  const tabs = html`<div class="tabs" role="tablist" aria-label="${t('set.title')}">${SETTINGS_TABS.map((k) => html`<button class="btn small tab${o.tab === k ? ' sel' : ''}" role="tab" aria-selected="${o.tab === k}" data-act="set-tab" data-v="${k}" ?data-focus="${o.tab === k}">${t(`set.tab.${k}` as Key)}</button>`)}</div>`;
  const gameplay = () => html`
    ${inRun ? html`<p class="msg warn">${t('pause.diffNote')}</p>` : ''}
    <h3>${t('menu.difficulty')}</h3>
    <div class="stack">${LEVELS.map((l) => html`<button class="btn${p.level === l ? ' sel' : ''}" data-act="set-level" data-v="${l}">
      <span class="opt">${t(`level.${l}` as Key)}<small>${p.timerSec ? t(`level.${l}.d` as Key).replace(/· [\d.,]+ s ·/, () => `· ${fmt(p.timerSec, 1)} s ·`) : t(`level.${l}.d` as Key)}</small></span><span class="val">${t('menu.record')} ${store.getRecord(l, p.guideMode)}</span></button>`)}</div>
    ${inRun ? html`<div class="field"><label>${t('set.ghostSpeed')}</label><div class="ctl msg">${lv}</div></div>` : html`<h3>${t('timer.title')}</h3>
    <div class="row">${[0, ...TOUCH_SECONDS].map((v) => html`<button class="btn small${p.timerSec === v ? ' sel' : ''}" data-act="set-timer" data-v="${v}" aria-pressed="${p.timerSec === v}">${v ? `${fmt(v, 1)} s` : t('touch.speed.auto')}</button>`)}</div>
    <p class="msg hint">${p.timerSec ? t('timer.fixed', fmt(p.timerSec, 1)) : t('touch.speed.d', LEVELS.map((l) => `${t(`level.${l}` as Key)} ${fmt(LEVEL_CONFIG[l].arrivalSec, 1)} s`).join(' · '))}</p>
    <h3>${t('lives.title')}</h3>
    <div class="row">${ENDLESS_LIVES_OPTIONS.map((v) => html`<button class="btn small${p.endlessLives === v ? ' sel' : ''}" data-act="set-lives" data-v="${v}" aria-pressed="${p.endlessLives === v}">${v ? t('lives.n', String(v)) : t('lives.inf')}</button>`)}</div>
    <p class="msg ${p.endlessLives ? 'hint' : ''}">${p.endlessLives ? t('lives.n.d', String(p.endlessLives)) : t('lives.inf.d', RECENT_WINDOW)}</p>
    <h3>${t('menu.guide')}</h3>
    <div class="stack">${GUIDE_MODES.map((m) => html`<button class="btn${p.guideMode === m ? ' sel' : ''}" data-act="set-mode" data-v="${m}">
      <span class="opt">${t(`mode.${m}` as Key)}<small>${t(`mode.${m}.d` as Key)}</small></span></button>`)}</div>`}
    <h3>${t('set.game')}</h3>
    <div class="field"><label>${t('set.practiceArrival')}</label><div class="ctl"><input type="number" min="1" max="10" step="0.5" value="${p.practiceArrivalSec}" data-in="p-arrival"></div></div>
    <div class="field"><label>${t('set.briefDelay')}</label><div class="ctl"><input type="number" min="0.5" max="5" step="0.5" value="${p.briefDelaySec}" data-in="brief"></div></div>
    <div class="field field-check"><label for="set-auto">${t('set.auto')}</label><div class="ctl">${check('auto', p.autoAdvance)}</div></div>
    <div class="row mt-8"><button class="btn small danger" data-act="reset-stats">${t('set.resetStats')}</button></div>`;
  const pic = pictureOf(p), level = levelOf(p);
  const iface = () => html`
    <div class="field"><label>${t('set.language')}</label><div class="ctl"><button class="btn small" data-act="lang">${t('set.langSwitch')}</button></div></div>
    <div class="field"><label>${t('set.guidePos')}</label><div class="ctl">${GUIDE_POS.map((v) => html`<button class="btn small${p.guidePos === v ? ' sel' : ''}" data-act="guide-pos" data-v="${v}" aria-pressed="${p.guidePos === v}">${t(`set.guidePos.${v}` as Key)}</button>`)}</div></div>
    <div class="field field-check"><label for="set-zone">${t('set.zone')}</label><div class="ctl">${check('zone', p.zoneBox)}</div></div>
    <div class="field field-check"><label for="set-hitbox">${t('set.hitbox')}</label><div class="ctl">${check('hitbox', p.showHitbox)}</div></div>
    <div class="field"><label>${t('set.picture')}</label><div class="ctl">${PICTURE_LEVELS.map((v) => html`<button class="btn small${level === v ? ' sel' : ''}" data-act="picture-level" data-v="${v}" aria-pressed="${level === v}">${t(`set.picture.${v}` as Key)}</button>`)}</div></div>
    <p class="msg" id="picture-note">${t(`set.picture.for.${device()}` as Key)} <strong>${t(`set.picture.${advised(device())}` as Key)}</strong>${level === advised(device()) ? ` (${t('set.picture.inUse')})` : ''}</p>
    <div class="field"><label>${t('set.scenery')}</label><div class="ctl">${SCENERY_DETAILS.map((v) => html`<button class="btn small${pic.scenery === v ? ' sel' : ''}" data-act="scenery" data-v="${v}" aria-pressed="${pic.scenery === v}">${t(`set.scenery.${v}` as Key)}</button>`)}</div></div>
    <div class="field field-check"><label for="set-mist">${t('set.mist')}</label><div class="ctl">${check('mist', pic.mist)}</div></div>
    <div class="field field-check"><label for="set-effects">${t('set.effects')}</label><div class="ctl">${check('effects', p.effects)}</div></div>
    <div class="field field-check"><label for="set-realistic">${t('set.realistic')}</label><div class="ctl">${check('realistic', p.realistic)}</div></div>
    <div class="field field-check"><label for="set-landscape">${t('set.landscape')}</label><div class="ctl">${check('landscape', p.landscape)}</div></div>
    <div class="field field-check"><label for="set-sound">${t('set.sound')}</label><div class="ctl">${check('sound', p.sound)}</div></div>
    <div class="field field-check"><label for="set-reduced">${t('set.reduced')}</label><div class="ctl">${check('reduced', p.reducedMotion)}</div></div>`;
  const camera = () => html`
    <p class="msg hint">${t('set.cam.d')}</p>
    <div class="field"><label>${t('set.camPreset')}</label><div class="ctl"><select data-in="cam-preset" aria-label="${t('set.camPreset')}"><option value="default" ?selected="${isDefaultCam(p)}">${t('set.camPreset.default')}</option><option value="custom" ?selected="${!isDefaultCam(p)}">${t('set.camPreset.custom')}</option></select></div></div>
    <div class="field"><label>${t('set.ringCamMode')}</label><div class="ctl">${RING_CAM_MODES.map((v) => html`<button class="btn small${p.ringCamMode === v ? ' sel' : ''}" data-act="ring-cam-mode" data-v="${v}" aria-pressed="${p.ringCamMode === v}">${t(`set.ringCamMode.${v}` as Key)}</button>`)}</div></div>
    ${CAM_KEYS.map((k) => { const l = CAM_LIMITS[k]; return html`<div class="field"><label>${t(`set.${k}` as Key)}</label><div class="ctl"><input type="range" min="${l.min}" max="${l.max}" step="${l.step}" value="${p[k]}" data-in="cam" data-k="${k}" aria-label="${t(`set.${k}` as Key)}"><input type="number" min="${l.min}" max="${l.max}" step="${l.step}" value="${p[k]}" data-in="cam" data-k="${k}" aria-label="${t(`set.${k}` as Key)}"></div></div>`; })}
    <div class="field field-check"><label for="set-cam-invert">${t('set.camInvertSwivel')}</label><div class="ctl">${check('cam-invert', p.camInvertSwivel)}</div></div>`;
  const prof = (k: 'steeringSensitivity' | 'freeLookDeadzone', label: Key, min: number, max: number, step: number) =>
    html`<div class="field"><label>${t(label)}</label><div class="ctl"><input type="range" min="${min}" max="${max}" step="${step}" value="${pr[k]}" data-in="prof" data-k="${k}" aria-label="${t(label)}"><input type="number" min="${min}" max="${max}" step="${step}" value="${pr[k]}" data-in="prof" data-k="${k}" aria-label="${t(label)}"></div></div>`;
  // The controller's own name (`Gamepad.id`) is whatever the device reports: it is shown as text, cut to 60 characters.
  const deviceName = controller.deviceName();
  const controls = () => html`
    <p class="msg" id="set-device">${t('set.device')}: ${deviceLine()}${deviceName ? html` — <span class="num">${padName(deviceName)}</span>` : ''}</p>
    <h3>${t('set.digital')}</h3>
    <div class="field field-check"><label for="set-screen-controls">${t('set.screenControls')}</label><div class="ctl">${check('screen-controls', p.screenControls)}</div></div>
    <p class="msg">${t('set.screenControls.d')}</p>
    ${p.screenControls ? html`<div class="field"><label>${t('set.screenRoll')}</label><div class="ctl">${SCREEN_ROLLS.map((v) => html`<button class="btn small pill${p.screenRoll === v ? ' sel' : ''}" data-act="screen-roll" data-v="${v}" aria-pressed="${p.screenRoll === v}">${t(v === 'left' ? 'pad.rollLeft' : 'pad.rollRight')}</button>`)}<button class="btn small" data-act="layout-edit">${t('set.editLayout')}</button></div></div>
    <div class="field field-check"><label for="set-screen-mirror">${t('set.screenMirror')}</label><div class="ctl">${check('screen-mirror', p.screenMirror)}</div></div>
    <p class="msg">${t('set.editLayout.d')}</p>` : ''}
    <h3>${t('set.stickGroup')}</h3>
    ${prof('steeringSensitivity', 'set.steerSens', 0.5, 5, 0.05)}
    <div class="field"><label>${t('set.sens')}</label><div class="ctl">${pair('sensitivity', 0.5, 5, 0.05)}</div></div>
    <div class="field"><label>${t('set.dead')}</label><div class="ctl">${pair('deadzone', 0, 0.5, 0.01)}</div></div>
    ${prof('freeLookDeadzone', 'set.freeLookDead', 0, 0.5, 0.01)}
    <div class="field"><label>${t('set.dodgeDead')}</label><div class="ctl"><input type="range" min="0.1" max="0.95" step="0.05" value="${pr.dodgeDeadzone}" data-in="dodge-dead"><input type="number" min="0.1" max="0.95" step="0.05" value="${pr.dodgeDeadzone}" data-in="dodge-dead"></div></div>
    <div class="field field-check"><label for="set-invert">${t('set.invert')}</label><div class="ctl">${check('invert', tu.invertPitch)}</div></div>
    <div class="field"><label>${t('set.stick')}</label><div class="ctl"><select data-in="stick"><option value="left" ?selected="${pr.axisX === 0}">${t('set.stick.left')}</option><option value="right" ?selected="${pr.axisX === 2}">${t('set.stick.right')}</option></select>
      <span class="msg">${t('set.axisX')}</span>${axisSel('axisX')}<span class="msg">${t('set.axisY')}</span>${axisSel('axisY')}</div></div>
    <h3>${t('set.rolls')}</h3>
    <p class="msg">${t('set.rolls.d')}</p>
    <div class="field field-check"><label for="set-roll-left">${t('act.rollLeft')}</label><div class="ctl">${useRoll('left')}</div></div>
    <div class="field field-check"><label for="set-roll-right">${t('act.rollRight')}</label><div class="ctl">${useRoll('right')}</div></div>
    <div class="field field-check"><label for="set-roll-mod">${t('set.rolls.mod')}</label><div class="ctl">${useRoll('mod')}</div></div>
    <p class="msg" id="rolls-note">${rollsNote()}</p>
    <h3>${t('set.bindings')}</h3>
    <div class="bindrow bindhead dim"><span></span><span>${t('set.pad')}</span><span>${t('set.key')}</span></div>
    ${ACTIONS.map(bind)}
    <p class="msg" id="cap-status">${t('set.keys')}</p>
    <h3>${t('set.diag')}</h3>
    <div class="diag stick-diag"><canvas id="diag-stick" width="110" height="110"></canvas><dl>
      <dt>${t('set.raw')}</dt><dd id="d-raw"></dd><dt>${t('set.eff')}</dt><dd id="d-eff"></dd><dt>${t('set.out')}</dt><dd id="d-out"></dd><dt>${t('menu.guide')}</dt><dd id="d-ms"></dd></dl></div>
    <p class="msg diag-note">${t('set.diag.note')}</p>
    <div class="row mt-8"><button class="btn small danger" data-act="reset-profile">${t('set.reset')}</button></div>`;
  const body = o.tab === 'gameplay' ? gameplay() : o.tab === 'camera' ? camera() : o.tab === 'controls' ? controls() : iface();
  return html`<div class="card wide"><header><h2>${t('set.title')}</h2>${o.back}${tabs}</header><div class="tabpage" role="tabpanel">${body}</div></div>`;
}
