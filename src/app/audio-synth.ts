/**
 * Procedural Web Audio synthesis for car mechanics in Rings mode:
 *  - `jump`: hydraulic spring pop + deck push-off thump + pneumatic air puff
 *  - `double_jump`: brighter, tighter mid-air pneumatic pop
 *  - `flip`: directional air-whip whoosh + mechanical torque punch
 *  - `land`: weighted suspension thud + chassis/tire settle on platform impact
 *  - `createDriveVoice`: continuous RC-buggy engine + tire roll that tracks ground speed & throttle
 *
 * Original synthesis inspired by Rocket League's tactile RC-car feel (no external audio assets needed).
 */

export type CarSoundAction = 'jump' | 'double_jump' | 'flip' | 'land';

export interface DriveAudioState {
  active: boolean;
  /** Normalized ground speed in [0, 1]. */
  speedRatio: number;
  /** Normalized gas/brake pressure in [0, 1]. */
  throttle: number;
}

export interface DriveVoice {
  update(state: DriveAudioState | null): void;
  stop(immediate?: boolean): void;
}

export const SYNTH_CONFIG = {
  noiseDurationSec: 1.0,
  jump: {
    sweepStartHz: 95,
    sweepEndHz: 250,
    sweepDurSec: 0.13,
    sweepGain: 0.28,
    thumpStartHz: 130,
    thumpEndHz: 52,
    thumpDurSec: 0.055,
    thumpGain: 0.22,
    airHz: 1100,
    airQ: 1.4,
    airDurSec: 0.09,
    airGain: 0.18,
  },
  doubleJump: {
    sweepStartHz: 155,
    sweepEndHz: 390,
    sweepDurSec: 0.11,
    sweepGain: 0.25,
    thumpStartHz: 210,
    thumpEndHz: 95,
    thumpDurSec: 0.05,
    thumpGain: 0.15,
    airHz: 1750,
    airQ: 1.6,
    airDurSec: 0.08,
    airGain: 0.2,
  },
  flip: {
    whooshDurSec: 0.26,
    whooshLowHz: 280,
    whooshPeakHz: 1630,
    whooshQ: 1.8,
    whooshGain: 0.36,
    punchStartHz: 210,
    punchEndHz: 68,
    punchDurSec: 0.1,
    punchGain: 0.28,
    overtoneStartHz: 420,
    overtoneEndHz: 150,
    overtoneDurSec: 0.08,
    overtoneGain: 0.12,
  },
  land: {
    thudStartHz: 115,
    thudEndHz: 36,
    thudDurSec: 0.13,
    thudGain: 0.42,
    reboundStartHz: 240,
    reboundEndHz: 85,
    reboundDurSec: 0.05,
    reboundGain: 0.16,
    noiseDurSec: 0.15,
    noiseStartHz: 950,
    noiseEndHz: 200,
    noiseQ: 0.9,
    noiseGain: 0.26,
  },
  drive: {
    baseFreqHz: 58,
    speedFreqSpanHz: 108,
    throttleFreqBoostHz: 14,
    overtoneRatio: 2.006,
    filterBaseHz: 220,
    filterSpeedSpanHz: 520,
    filterThrottleSpanHz: 220,
    filterQ: 1.2,
    engineBaseGain: 0.045,
    engineSpeedGain: 0.105,
    engineThrottleGain: 0.035,
    tireFreqHz: 480,
    tireQ: 1.0,
    tireMaxGain: 0.06,
    smoothingSec: 0.04,
    fadeOutSec: 0.08,
  },
} as const;

const clamp01 = (v: number) => (v > 1 ? 1 : v < 0 ? 0 : v);

/** Create a reusable 1-second white-noise buffer for filtered bursts and tire roll. */
export function createNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function') return null;
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sr * SYNTH_CONFIG.noiseDurationSec));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  // Deterministic PRNG (Mulberry32-style LCG) so unit tests and audio timbre stay consistent.
  let seed = 0x51a7f319;
  for (let i = 0; i < len; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    data[i] = ((seed >>> 0) / 0x80000000) - 1;
  }
  return buf;
}

function safeDisconnect(node: AudioNode): void {
  try { node.disconnect(); } catch { /* already disconnected */ }
}

function safeStop(node: AudioScheduledSourceNode, when?: number): void {
  try {
    if (when === undefined) node.stop();
    else node.stop(when);
  } catch { /* already stopped */ }
}

function playSweep(
  ctx: AudioContext,
  type: OscillatorType,
  startHz: number,
  endHz: number,
  durSec: number,
  peakGain: number,
): void {
  if (typeof ctx.createOscillator !== 'function') return;
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(startHz, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, endHz), t0 + durSec);

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(peakGain, t0 + Math.min(0.006, durSec * 0.15));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.onended = () => { safeDisconnect(osc); safeDisconnect(gain); };
  osc.start(t0);
  osc.stop(t0 + durSec + 0.01);
}

function playNoiseBurst(
  ctx: AudioContext,
  noiseBuf: AudioBuffer | null,
  filterType: BiquadFilterType,
  startHz: number,
  peakHz: number,
  endHz: number,
  q: number,
  durSec: number,
  peakGain: number,
  swell = false,
): void {
  if (!noiseBuf || typeof ctx.createBiquadFilter !== 'function') return;
  const t0 = ctx.currentTime;
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  src.buffer = noiseBuf;
  src.loop = true;

  filter.type = filterType;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(startHz, t0);
  if (swell) {
    filter.frequency.exponentialRampToValueAtTime(peakHz, t0 + durSec * 0.42);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t0 + durSec);
  } else if (endHz !== startHz) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t0 + durSec);
  }

  gain.gain.setValueAtTime(0.0001, t0);
  if (swell) {
    gain.gain.linearRampToValueAtTime(peakGain, t0 + durSec * 0.32);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
  } else {
    gain.gain.linearRampToValueAtTime(peakGain, t0 + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durSec);
  }

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.onended = () => { safeDisconnect(src); safeDisconnect(filter); safeDisconnect(gain); };
  src.start(t0);
  src.stop(t0 + durSec + 0.01);
}

/** Synthesize a single car mechanical cue (`jump`, `double_jump`, `flip`, or `land`). */
export function playCarAction(ctx: AudioContext, noiseBuf: AudioBuffer | null, action: CarSoundAction): void {
  if (action === 'jump') {
    const c = SYNTH_CONFIG.jump;
    playSweep(ctx, 'triangle', c.sweepStartHz, c.sweepEndHz, c.sweepDurSec, c.sweepGain);
    playSweep(ctx, 'sine', c.thumpStartHz, c.thumpEndHz, c.thumpDurSec, c.thumpGain);
    playNoiseBurst(ctx, noiseBuf, 'bandpass', c.airHz, c.airHz, c.airHz, c.airQ, c.airDurSec, c.airGain);
    return;
  }
  if (action === 'double_jump') {
    const c = SYNTH_CONFIG.doubleJump;
    playSweep(ctx, 'triangle', c.sweepStartHz, c.sweepEndHz, c.sweepDurSec, c.sweepGain);
    playSweep(ctx, 'sine', c.thumpStartHz, c.thumpEndHz, c.thumpDurSec, c.thumpGain);
    playNoiseBurst(ctx, noiseBuf, 'bandpass', c.airHz, c.airHz, c.airHz, c.airQ, c.airDurSec, c.airGain);
    return;
  }
  if (action === 'flip') {
    const c = SYNTH_CONFIG.flip;
    playNoiseBurst(ctx, noiseBuf, 'bandpass', c.whooshLowHz, c.whooshPeakHz, c.whooshLowHz * 1.4, c.whooshQ, c.whooshDurSec, c.whooshGain, true);
    playSweep(ctx, 'triangle', c.punchStartHz, c.punchEndHz, c.punchDurSec, c.punchGain);
    playSweep(ctx, 'sine', c.overtoneStartHz, c.overtoneEndHz, c.overtoneDurSec, c.overtoneGain);
    return;
  }
  const c = SYNTH_CONFIG.land;
  playSweep(ctx, 'sine', c.thudStartHz, c.thudEndHz, c.thudDurSec, c.thudGain);
  playSweep(ctx, 'triangle', c.reboundStartHz, c.reboundEndHz, c.reboundDurSec, c.reboundGain);
  playNoiseBurst(ctx, noiseBuf, 'lowpass', c.noiseStartHz, c.noiseStartHz, c.noiseEndHz, c.noiseQ, c.noiseDurSec, c.noiseGain);
}

interface ActiveDriveGraph {
  mainOsc: OscillatorNode;
  subOsc: OscillatorNode;
  overOsc: OscillatorNode;
  mainMix: GainNode;
  subMix: GainNode;
  overMix: GainNode;
  filter: BiquadFilterNode;
  engineGain: GainNode;
  tireSrc: AudioBufferSourceNode | null;
  tireFilter: BiquadFilterNode | null;
  tireGain: GainNode | null;
}

/**
 * Continuous speed-and-throttle-reactive driving voice (RC rally engine + tire roll).
 * Lazily spawns its Web Audio graph when driving starts and cleanly tears it down on stop.
 */
export function createDriveVoice(ctx: AudioContext, noiseBuf: AudioBuffer | null): DriveVoice {
  let graph: ActiveDriveGraph | null = null;

  function startGraph(): ActiveDriveGraph | null {
    if (typeof ctx.createOscillator !== 'function' || typeof ctx.createBiquadFilter !== 'function') return null;
    const c = SYNTH_CONFIG.drive;
    const t0 = ctx.currentTime;

    const mainOsc = ctx.createOscillator();
    mainOsc.type = 'sawtooth';
    mainOsc.frequency.setValueAtTime(c.baseFreqHz, t0);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(c.baseFreqHz, t0);

    const overOsc = ctx.createOscillator();
    overOsc.type = 'sawtooth';
    overOsc.frequency.setValueAtTime(c.baseFreqHz * c.overtoneRatio, t0);

    const mainMix = ctx.createGain(); mainMix.gain.value = 0.45;
    const subMix = ctx.createGain(); subMix.gain.value = 0.35;
    const overMix = ctx.createGain(); overMix.gain.value = 0.2;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = c.filterQ;
    filter.frequency.setValueAtTime(c.filterBaseHz, t0);

    const engineGain = ctx.createGain();
    engineGain.gain.setValueAtTime(0.0001, t0);

    mainOsc.connect(mainMix); mainMix.connect(filter);
    subOsc.connect(subMix); subMix.connect(filter);
    overOsc.connect(overMix); overMix.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(ctx.destination);

    mainOsc.start(t0);
    subOsc.start(t0);
    overOsc.start(t0);

    let tireSrc: AudioBufferSourceNode | null = null;
    let tireFilter: BiquadFilterNode | null = null;
    let tireGain: GainNode | null = null;
    if (noiseBuf) {
      tireSrc = ctx.createBufferSource();
      tireSrc.buffer = noiseBuf;
      tireSrc.loop = true;
      tireFilter = ctx.createBiquadFilter();
      tireFilter.type = 'bandpass';
      tireFilter.frequency.setValueAtTime(c.tireFreqHz, t0);
      tireFilter.Q.value = c.tireQ;
      tireGain = ctx.createGain();
      tireGain.gain.setValueAtTime(0.0001, t0);
      tireSrc.connect(tireFilter);
      tireFilter.connect(tireGain);
      tireGain.connect(ctx.destination);
      tireSrc.start(t0);
    }

    graph = { mainOsc, subOsc, overOsc, mainMix, subMix, overMix, filter, engineGain, tireSrc, tireFilter, tireGain };
    return graph;
  }

  function tearDown(immediate = false): void {
    const g = graph;
    if (!g) return;
    graph = null;

    const cleanup = () => {
      safeDisconnect(g.mainOsc); safeDisconnect(g.subOsc); safeDisconnect(g.overOsc);
      safeDisconnect(g.mainMix); safeDisconnect(g.subMix); safeDisconnect(g.overMix);
      safeDisconnect(g.filter); safeDisconnect(g.engineGain);
      if (g.tireSrc) safeDisconnect(g.tireSrc);
      if (g.tireFilter) safeDisconnect(g.tireFilter);
      if (g.tireGain) safeDisconnect(g.tireGain);
    };

    if (immediate) {
      safeStop(g.mainOsc); safeStop(g.subOsc); safeStop(g.overOsc);
      if (g.tireSrc) safeStop(g.tireSrc);
      cleanup();
      return;
    }

    const t0 = ctx.currentTime;
    const end = t0 + SYNTH_CONFIG.drive.fadeOutSec;
    try {
      g.engineGain.gain.cancelScheduledValues(t0);
      g.engineGain.gain.setValueAtTime(Math.max(0.0001, g.engineGain.gain.value), t0);
      g.engineGain.gain.linearRampToValueAtTime(0.0001, end);
      if (g.tireGain) {
        g.tireGain.gain.cancelScheduledValues(t0);
        g.tireGain.gain.setValueAtTime(Math.max(0.0001, g.tireGain.gain.value), t0);
        g.tireGain.gain.linearRampToValueAtTime(0.0001, end);
      }
      g.mainOsc.onended = cleanup;
      const stopAt = end + 0.015;
      safeStop(g.mainOsc, stopAt);
      safeStop(g.subOsc, stopAt);
      safeStop(g.overOsc, stopAt);
      if (g.tireSrc) safeStop(g.tireSrc, stopAt);
    } catch {
      safeStop(g.mainOsc); safeStop(g.subOsc); safeStop(g.overOsc);
      if (g.tireSrc) safeStop(g.tireSrc);
      cleanup();
    }
  }

  return {
    update(state) {
      if (!state || !state.active) {
        tearDown(false);
        return;
      }
      const speed = clamp01(state.speedRatio);
      const throttle = clamp01(state.throttle);
      if (speed < 0.02 && throttle < 0.05) {
        tearDown(false);
        return;
      }

      const g = graph ?? startGraph();
      if (!g) return;

      const c = SYNTH_CONFIG.drive;
      const t0 = ctx.currentTime;
      const smooth = c.smoothingSec;
      const freq = c.baseFreqHz + c.speedFreqSpanHz * speed + c.throttleFreqBoostHz * throttle;
      const cutoff = c.filterBaseHz + c.filterSpeedSpanHz * speed + c.filterThrottleSpanHz * throttle;
      const eGain = c.engineBaseGain + c.engineSpeedGain * speed + c.engineThrottleGain * throttle;
      const tGain = c.tireMaxGain * speed;

      g.mainOsc.frequency.setTargetAtTime(freq, t0, smooth);
      g.subOsc.frequency.setTargetAtTime(freq, t0, smooth);
      g.overOsc.frequency.setTargetAtTime(freq * c.overtoneRatio, t0, smooth);
      g.filter.frequency.setTargetAtTime(cutoff, t0, smooth);
      g.engineGain.gain.setTargetAtTime(eGain, t0, smooth);
      if (g.tireGain) g.tireGain.gain.setTargetAtTime(tGain, t0, smooth);
    },

    stop(immediate = false) {
      tearDown(immediate);
    },
  };
}
