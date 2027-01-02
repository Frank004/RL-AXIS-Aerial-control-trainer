/**
 * What the 3D scene draws this frame: one full-screen view for the screen in play, plus the
 * small views inside cards and pickers. Reads the state, sets the scene, changes nothing else.
 */
import { CAR_KINDS, type CarKind } from './cars.ts';
import { practicePct } from './hints.ts';
import { reviewQuats } from './modes/review.ts';
import type { View, Tint, CamId, BallView, ZoneState, SuspensionView } from './scene.ts';
import { S, IDENT } from './state.ts';
import { store, BALL_SKINS } from './store.ts';
import { $ } from './ui/dom-util.ts';
import { angleBetweenDeg, qFromPYR, qSlerp, type Quat, type Vec3 } from '../core/math.ts';
import { DT, STATE_SIZE, stateQuat } from '../core/physics.ts';
import { ghostPosition } from '../core/rounds.ts';
import { poseErrorDeg } from '../core/roundsim.ts';
import { thresholdDeg } from '../core/scoring.ts';

export function sceneState(o: { car?: CarKind; env?: boolean; player?: Quat | null; playerPos?: Vec3; susp?: SuspensionView; ghost?: { q: Quat; pos: Vec3 } | null; path?: Vec3 | null; tint?: Tint; zone?: { q: Quat; pct: number; err: number; final?: boolean; box?: boolean } | null; ball?: (BallView & { at: Vec3; patch?: boolean }) | null; ballFx?: boolean }) {
  S.scene.setCar(o.car ?? store.prefs.car);
  S.scene.setBallSkin(store.prefs.ballSkin);
  S.scene.setEnv(o.env ?? true);
  S.scene.setPlayer(o.player ?? IDENT, o.player !== null, o.playerPos);
  S.scene.setSuspension(o.susp ?? null);
  S.scene.setGhost(o.ghost?.q ?? IDENT, o.ghost?.pos ?? [0, 0, 0], !!o.ghost);
  S.scene.setPath(o.path ?? null, o.ghost ? null : o.ball ?? null);
  S.scene.showBallFx(o.ballFx ?? false);
  S.scene.setTint(o.tint ?? 'ghost');
  const z = o.zone;
  const tol = z ? thresholdDeg(z.pct) : 0;
  // Same rule as the score: inside means the angle is within the level's tolerance.
  S.scene.setZone(z && store.prefs.zoneBox && z.box !== false ? { q: z.q, tolDeg: tol } : null);
  // The painted zone on the ball follows the same rule as the outline.
  S.scene.setBall(o.ball ?? null, o.ball?.at, o.ball?.patch ? (z && z.err <= tol ? 'in' : 'out') : null);
  const touching: ZoneState = z ? (z.err <= tol ? 'in' : z.final ? 'fail' : 'out') : 'out';
  S.scene.setHitbox(o.ball && store.prefs.showHitbox ? touching : null);
  S.scene.setOutline(touching);
}

export const STATIC_GHOST: Vec3 = [-5.2, 0.6, 2];

/** A screen taller than it is wide: the panels stack at the top and the scene is pushed down. */
export const UPRIGHT = matchMedia('(max-width: 860px) and (orientation: portrait)');

export const upright = () => UPRIGHT.matches;

/** A phone held sideways: the menu list fills the left, so the cars move right (same test as the stylesheet). */
export const SIDEWAYS = matchMedia('(max-height: 520px) and (orientation: landscape)');

export const sideways = () => SIDEWAYS.matches;

export function buildViews(): View[] {
  const views: View[] = [];
  if (S.review) {
    const v = S.review, q = reviewQuats(v);
    const gp = ghostPosition(v.setup, v.t);
    for (const [id, pq] of [['a', q.a], ['b', q.b]] as const) {
      views.push({ el: $(`rv-view-${id}`), cam: 'main', before: () => sceneState({ player: pq, ghost: { q: v.setup.target, pos: gp }, path: null, zone: { q: v.setup.target, pct: v.thresholdPct, err: angleBetweenDeg(pq, v.setup.target) } }) });
    }
    return views;
  }
  if (S.screen === 'menu' || S.screen === 'loading' || S.screen === 'summary') {
    views.push({ el: null, cam: 'menu', shiftX: sideways() ? 0.2 : 0, shiftY: upright() ? 0.3 : 0, before: () => sceneState({ player: stateQuat(S.showcase.state), ghost: { q: S.showcase.target, pos: [-4.8, 0, 0] } }) });
  } else if (S.screen === 'rings' && S.rings.running) {
    const f = S.rings.frame(S.spin, S.lastDt, S.scene.lowDetail, S.scene.realisticOn);
    if (f?.building) S.scene.excuseFrame();
    if (f) views.push({
      el: null,
      cam: 'rings',
      shiftY: upright() ? 0.05 : 0,
      before: () => {
        sceneState({ env: false, player: f.playerQuat, playerPos: f.playerPos, susp: f.susp, ghost: null });
        S.scene.setRingsCamera(f.camPos, f.camLook, f.fov);
        if (f.light) S.scene.setLight(f.light);
      },
    });
  } else if (S.round) {
    const r = S.round;
    const active = r.phase === 'active';
    const q = active ? qSlerp(stateQuat(r.sim.prev), stateQuat(r.sim.state), r.alpha) : stateQuat(r.sim.state);
    const reduced = store.prefs.reducedMotion;
    const gp = reduced ? (r.phase === 'result' ? [0, 0, 0] as Vec3 : STATIC_GHOST) : ghostPosition(r.setup, r.sim.tick + (active ? r.alpha : 0));
    const tint: Tint = r.phase === 'result' ? (r.result!.hit ? 'pass' : 'fail') : 'ghost';
    const free = !!r.setup.ball?.free; // ball touches without the ghost car
    const zone = { q: r.setup.target, pct: r.thresholdPct, err: r.phase === 'result' ? r.result!.errorDeg : poseErrorDeg(r.setup, q), final: r.phase === 'result', box: !free };
    const ball = r.setup.ball ? { ...r.setup.ball, at: gp, patch: free, car: free ? q : undefined } : null;
    views.push({ el: null, cam: ball ? 'ball' : 'main', before: () => sceneState({ player: q, ghost: free ? null : { q: r.setup.target, pos: gp }, path: reduced || r.phase === 'result' ? null : r.setup.ghostFrom, tint, zone, ball, ballFx: true }) });
    if (r.phase === 'result' && !$('result').hidden) {
      // same camera for both thumbnails so the two poses can be compared directly
      views.push({ el: $('th-you'), cam: 'thumb', before: () => sceneState({ env: false, player: q, ghost: null, zone }) });
      views.push({ el: $('th-target'), cam: 'thumb', before: () => sceneState({ env: false, player: null, ghost: { q: r.setup.target, pos: [0, 0, 0] }, tint }) });
    }
  } else if (S.screen === 'practice') {
    const a = S.prac.acc / DT;
    const q = qSlerp(stateQuat(S.prac.prev), stateQuat(S.prac.state), Math.min(1, a));
    const gpos: Vec3 = S.prac.side ? [0, 0, 5.6] : [-4.8, 0, 0];
    const cam: CamId = S.prac.side ? 'side' : 'practice';
    views.push({ el: null, cam, shiftY: upright() && !S.prac.collapsed ? 0.12 : 0, before: () => sceneState({ player: q, ghost: { q: S.prac.target, pos: gpos }, zone: { q: S.prac.target, pct: practicePct(), err: angleBetweenDeg(q, S.prac.target) } }) });
    const d = S.prac.demo;
    if (d) {
      const i = Math.min(d.run.ticks, Math.floor(d.t)) * STATE_SIZE, s = d.run.states;
      views.push({ el: $('p-demoview'), cam: 'thumb', before: () => sceneState({ env: false, player: [s[i], s[i + 1], s[i + 2], s[i + 3]], ghost: { q: S.prac.target, pos: [0, 0, 0] } }) });
    }
  }
  if (S.overlays[S.overlays.length - 1] === 'touch') {
    document.querySelectorAll<HTMLElement>('#overlay [data-skin]').forEach((el) => {
      const skin = BALL_SKINS.find((k) => k === el.dataset.skin);
      if (skin) views.push({ el, cam: 'ballpick', before: () => S.scene.previewBall(skin, S.spin * 0.7) });
    });
  }
  if (S.overlays[S.overlays.length - 1] === 'cars') {
    const q = qFromPYR(0, S.spin * 40, 0);
    document.querySelectorAll<HTMLElement>('#overlay [data-car]').forEach((el) => {
      const car = CAR_KINDS.find((k) => k === el.dataset.car);
      if (car) views.push({ el, cam: 'preview', before: () => sceneState({ car, env: false, player: q, ghost: null }) });
    });
  }
  return views;
}
