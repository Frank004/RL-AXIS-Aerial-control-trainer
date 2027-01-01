/**
 * Procedural Web Audio synthesis for car mechanics:
 *  - `jump`: punchy hydraulic spring pop + deck push-off thump + rising pneumatic air release
 *  - `double_jump`: crisp, brighter mid-air pneumatic pop
 *  - `flip`: directional air-whip whoosh + mechanical torque punch
 *  - `land`: heavy chassis/tire touchdown impact + secondary suspension rebound settle
 *  - `bounce`: tactile rubbery ball/impact bounce
 *  - `createDriveVoice`: continuous RC-buggy engine + tire roll reactive to ground speed & throttle
 *  - `createAmbientBed`: quiet background air for a Rings map, filtered noise that slowly breathes
 *  - `createOutputBus`: the one limited output every voice connects to
 *
 * Original synthesis inspired by Rocket League's tactile RC-car feel (no external audio assets needed).
 */

export type CarSoundAction = 'jump' | 'double_jump' | 'flip' | 'land' | 'bounce';

export interface DriveAudioState {
  active: boolean;
  /** Normalized ground speed in [0, 1]. */
  speedRatio: number;
  /** Normalized gas/brake pressure in [0, 1]. */
  throttle: number;
  /** How hard the tyres slide sideways in [0, 1] (a powerslide); 0 or absent while they grip. */
  slide?: number;
  /** Wheels off everything: the engine sounds, the tyres do not. */
  airborne?: boolean;
}

export interface DriveVoice {
  update(state: DriveAudioState | null): void;
  stop(immediate?: boolean): void;
}

/** One ambient bed per Rings map. The ids match `RingsMapId`, which lives in the lazy Rings chunk. */
export type AmbientId = 'beach' | 'ice' | 'forest' | 'fire' | 'caves' | 'jungle' | 'gauntlet';

export interface AmbientSpec {
  filter: BiquadFilterType;
  freqHz: number;
  /** In Web Audio a low-pass Q is resonance in dB (0 adds nothing); a band-pass Q narrows the band. */
  q: number;
  /** What the noise is multiplied by, before its filter; never above `AMBIENT_MAX_GAIN`. */
  level: number;
  /** How far the slow swell dips below the peak, as a fraction of it in [0, 1]. */
  swell: number;
  lfoHz: number;
  /** How far the same swell moves the filter frequency, each way. */
  sweepHz: number;
}

/**
 * The most a bed's gain may be. The gain is what the noise is multiplied by before its filter, and a
 * filter keeps only a small part of the noise: each `level` below is set so that its bed comes out at
 * about -40 dBFS RMS, some 14 dB under the boost loop (measured in an offline render, not by ear).
 */
export const AMBIENT_MAX_GAIN = 0.2;
export const AMBIENT_FADE_IN_SEC = 0.8;
export const AMBIENT_FADE_OUT_SEC = 0.6;
/** The beds loop a longer stretch of noise than the cues do: a one-second loop under a slow swell can be heard coming round. */
export const AMBIENT_NOISE_SEC = 4;

export const AMBIENT_CONFIG: Readonly<Record<AmbientId, AmbientSpec>> = {
  /** Slow sea wash. */
  beach: { filter: 'lowpass', freqHz: 700, q: 0, level: 0.1, swell: 0.6, lfoHz: 0.11, sweepHz: 180 },
  /** Thin high wind. */
  ice: { filter: 'bandpass', freqHz: 2200, q: 6, level: 0.133, swell: 0.4, lfoHz: 0.17, sweepHz: 400 },
  /** Soft mid wind. */
  forest: { filter: 'bandpass', freqHz: 850, q: 1.2, level: 0.094, swell: 0.35, lfoHz: 0.13, sweepHz: 180 },
  /** Low rumble. */
  fire: { filter: 'lowpass', freqHz: 160, q: 0, level: 0.183, swell: 0.3, lfoHz: 0.23, sweepHz: 35 },
  /** Dark low drone of air. */
  caves: { filter: 'lowpass', freqHz: 250, q: 0, level: 0.141, swell: 0.3, lfoHz: 0.05, sweepHz: 50 },
  /** Soft humid air. */
  jungle: { filter: 'bandpass', freqHz: 1300, q: 1, level: 0.068, swell: 0.25, lfoHz: 0.19, sweepHz: 250 },
  /** Light faint breeze. */
  gauntlet: { filter: 'bandpass', freqHz: 1000, q: 1.4, level: 0.093, swell: 0.35, lfoHz: 0.15, sweepHz: 200 },
};

/**
 * The output stage. A limiter only: below its threshold it leaves every voice at the level it had. The
 * threshold sits just under full scale (a peak of about 0.89), so the levels tuned by ear are touched
 * only where the sum of what plays would have clipped.
 */
export const BUS_CONFIG = {
  thresholdDb: -1,
  kneeDb: 0,
  ratio: 20,
  attackSec: 0.003,
  releaseSec: 0.25,
} as const;

export const SYNTH_CONFIG = {
  noiseDurationSec: 1.0,
  jump: {
    sweepStartHz: 120,
    sweepEndHz: 320,
    sweepDurSec: 0.19,
    sweepHoldSec: 0.035,
    sweepGain: 0.42,
    thumpStartHz: 165,
    thumpEndHz: 72,
    thumpDurSec: 0.09,
    thumpHoldSec: 0.015,
    thumpGain: 0.36,
    airStartHz: 900,
    airEndHz: 1800,
    airQ: 1.3,
    airDurSec: 0.14,
    airHoldSec: 0.02,
    airGain: 0.42,
  },
  doubleJump: {
    sweepStartHz: 185,
    sweepEndHz: 480,
    sweepDurSec: 0.16,
    sweepHoldSec: 0.028,
    sweepGain: 0.4,
    thumpStartHz: 240,
    thumpEndHz: 115,
    thumpDurSec: 0.08,
    thumpHoldSec: 0.015,
    thumpGain: 0.28,
    airHz: 1850,
    airQ: 1.5,
    airDurSec: 0.12,
    airHoldSec: 0.018,
    airGain: 0.45,
  },
  flip: {
    whooshDurSec: 0.28,
    whooshLowHz: 300,
    whooshPeakHz: 1750,
    whooshQ: 1.7,
    whooshGain: 0.55,
    punchStartHz: 230,
    punchEndHz: 75,
    punchDurSec: 0.13,
    punchHoldSec: 0.02,
    punchGain: 0.42,
    overtoneStartHz: 440,
    overtoneEndHz: 160,
    overtoneDurSec: 0.1,
    overtoneHoldSec: 0.015,
    overtoneGain: 0.2,
  },
  land: {
    thudStartHz: 155,
    thudEndHz: 48,
    thudDurSec: 0.2,
    thudHoldSec: 0.03,
    thudGain: 0.52,
    smackStartHz: 290,
    smackEndHz: 95,
    smackDurSec: 0.11,
    smackHoldSec: 0.018,
    smackGain: 0.3,
    noiseDurSec: 0.2,
    noiseHoldSec: 0.022,
    noiseStartHz: 1500,
    noiseEndHz: 240,
    noiseQ: 1.0,
    noiseGain: 0.52,
    settleDelaySec: 0.065,
    settleStartHz: 125,
    settleEndHz: 65,
    settleDurSec: 0.11,
    settleHoldSec: 0.015,
    settleGain: 0.22,
  },
  bounce: {
    bodyStartHz: 170,
    bodyEndHz: 92,
    bodyDurSec: 0.16,
    bodyHoldSec: 0.025,
    bodyGain: 0.46,
    overStartHz: 340,
    overEndHz: 210,
    overDurSec: 0.11,
    overHoldSec: 0.015,
    overGain: 0.24,
    slapHz: 1100,
    slapQ: 1.2,
    slapDurSec: 0.09,
    slapHoldSec: 0.012,
    slapGain: 0.35,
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
    /** Tyre squeal while sliding: the tyre noise through two narrow bands that rise with the slide. */
    skidLowHz: 1150,
    skidHighHz: 2450,
    skidRiseHz: 260,
    skidLowQ: 7,
    skidHighQ: 11,
    /** High: the narrow bands keep only a few percent of the noise, so this sits just over the engine at full slide. */
    skidMaxGain: 1.2,
    /** The squeal comes in quickly and lets go a little slower, as tyres regaining grip do. */
    skidAttackSec: 0.03,
    skidReleaseSec: 0.09,
    smoothingSec: 0.04,
    fadeOutSec: 0.08,
  },
} as const;

const clamp01 = (v: number) => (v > 1 ? 1 : v < 0 ? 0 : v);

/** Create a reusable 1-second white-noise buffer for filtered bursts and tire roll. */
export function createNoiseBuffer(ctx: AudioContext, durationSec: number = SYNTH_CONFIG.noiseDurationSec): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function') return null;
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sr * durationSec));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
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

export interface OutputBus {
  /** What every voice connects to instead of the context destination. */
  input: AudioNode;
  dispose(): void;
}

/**
 * A Web Audio compressor adds a makeup gain of its own, even to signals under the threshold: the
 * inverse of what it does to a full-scale signal, to the power of 0.6. This is the gain that undoes it.
 */
export function limiterTrimGain(): number {
  const { thresholdDb, ratio } = BUS_CONFIG;
  const fullScaleDb = thresholdDb - thresholdDb / ratio;
  return Math.pow(10, (0.6 * fullScaleDb) / 20);
}

/** A unity input, a limiter, and the trim that keeps quiet signals at unity. Without a compressor, a plain input. */
export function createOutputBus(ctx: AudioContext): OutputBus {
  const input = ctx.createGain();
  input.gain.value = 1;
  if (typeof ctx.createDynamicsCompressor !== 'function') {
    input.connect(ctx.destination);
    return { input, dispose: () => safeDisconnect(input) };
  }

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = BUS_CONFIG.thresholdDb;
  limiter.knee.value = BUS_CONFIG.kneeDb;
  limiter.ratio.value = BUS_CONFIG.ratio;
  limiter.attack.value = BUS_CONFIG.attackSec;
  limiter.release.value = BUS_CONFIG.releaseSec;
  const trim = ctx.createGain();
  trim.gain.value = limiterTrimGain();

  input.connect(limiter);
  limiter.connect(trim);
  trim.connect(ctx.destination);
  return {
    input,
    dispose: () => { safeDisconnect(input); safeDisconnect(limiter); safeDisconnect(trim); },
  };
}

export interface AmbientBed {
  /** Fade out and release, or release at once. */
  stop(immediate?: boolean): void;
}

/**
 * The looping noise through one filter, a swell gain that a slow oscillator moves between
 * `1 - swell` and 1, and a fade gain that holds the level. `onReleased` runs once its nodes are gone.
 */
export function createAmbientBed(
  ctx: AudioContext,
  noiseBuf: AudioBuffer | null,
  out: AudioNode,
  id: AmbientId,
  onReleased: () => void,
): AmbientBed | null {
  if (!noiseBuf || typeof ctx.createBufferSource !== 'function' || typeof ctx.createBiquadFilter !== 'function') return null;
  const spec = AMBIENT_CONFIG[id];
  const t0 = ctx.currentTime;

  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = spec.filter;
  filter.Q.value = spec.q;
  filter.frequency.setValueAtTime(spec.freqHz, t0);
  const swell = ctx.createGain();
  swell.gain.value = 1 - spec.swell / 2;
  const level = Math.min(AMBIENT_MAX_GAIN, spec.level);
  const fade = ctx.createGain();
  fade.gain.setValueAtTime(0.0001, t0);
  fade.gain.linearRampToValueAtTime(level, t0 + AMBIENT_FADE_IN_SEC);

  src.connect(filter);
  filter.connect(swell);
  swell.connect(fade);
  fade.connect(out);

  const nodes: AudioNode[] = [src, filter, swell, fade];
  let lfo: OscillatorNode | null = null;
  if (typeof ctx.createOscillator === 'function') {
    lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(spec.lfoHz, t0);
    const depth = ctx.createGain();
    depth.gain.value = spec.swell / 2;
    const sweep = ctx.createGain();
    sweep.gain.value = spec.sweepHz;
    lfo.connect(depth);
    depth.connect(swell.gain);
    lfo.connect(sweep);
    sweep.connect(filter.frequency);
    nodes.push(lfo, depth, sweep);
    lfo.start(t0);
  }
  src.start(t0);

  let stopping = false;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    for (const node of nodes) safeDisconnect(node);
    onReleased();
  };
  const stopNow = () => {
    safeStop(src);
    if (lfo) safeStop(lfo);
    release();
  };

  return {
    stop(immediate = false) {
      if (immediate) { stopNow(); return; }
      if (stopping) return;
      stopping = true;
      const now = ctx.currentTime;
      const end = now + AMBIENT_FADE_OUT_SEC;
      try {
        fade.gain.cancelScheduledValues(now);
        // Not every browser reads an automated value back, and the untouched default of a gain is 1.
        fade.gain.setValueAtTime(Math.min(level, Math.max(0.0001, fade.gain.value)), now);
        fade.gain.linearRampToValueAtTime(0.0001, end);
        src.onended = release;
        src.stop(end + 0.015);
        if (lfo) lfo.stop(end + 0.015);
      } catch {
        stopNow();
      }
    },
  };
}

/**
 * Punchy attack-hold-decay envelope: holds peak energy long enough to cut cleanly through speakers
 * before decaying naturally to silence (instead of collapsing in 25 ms like an exponential ramp to 0.0001).
 */
function schedulePunchEnvelope(
  param: AudioParam,
  t0: number,
  durSec: number,
  peakGain: number,
  holdSec: number,
  attackSec = 0.004,
): void {
  const holdEnd = t0 + Math.min(durSec * 0.45, attackSec + holdSec);
  const tailEnd = t0 + durSec * 0.88;
  param.setValueAtTime(0.0001, t0);
  param.linearRampToValueAtTime(peakGain, t0 + attackSec);
  param.setValueAtTime(peakGain, holdEnd);
  param.exponentialRampToValueAtTime(Math.max(0.001, peakGain * 0.03), tailEnd);
  param.linearRampToValueAtTime(0.0001, t0 + durSec);
}

function playSweep(
  ctx: AudioContext,
  out: AudioNode,
  type: OscillatorType,
  startHz: number,
  endHz: number,
  durSec: number,
  peakGain: number,
  holdSec: number,
  delaySec = 0,
): void {
  if (typeof ctx.createOscillator !== 'function') return;
  const t0 = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(startHz, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, endHz), t0 + durSec);
  schedulePunchEnvelope(gain.gain, t0, durSec, peakGain, holdSec);

  osc.connect(gain);
  gain.connect(out);
  osc.onended = () => { safeDisconnect(osc); safeDisconnect(gain); };
  osc.start(t0);
  osc.stop(t0 + durSec + 0.015);
}

function playNoiseBurst(
  ctx: AudioContext,
  out: AudioNode,
  noiseBuf: AudioBuffer | null,
  filterType: BiquadFilterType,
  startHz: number,
  peakHz: number,
  endHz: number,
  q: number,
  durSec: number,
  peakGain: number,
  holdSec: number,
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

  if (swell) {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peakGain, t0 + durSec * 0.34);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain * 0.04), t0 + durSec * 0.9);
    gain.gain.linearRampToValueAtTime(0.0001, t0 + durSec);
  } else {
    schedulePunchEnvelope(gain.gain, t0, durSec, peakGain, holdSec);
  }

  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.onended = () => { safeDisconnect(src); safeDisconnect(filter); safeDisconnect(gain); };
  src.start(t0);
  src.stop(t0 + durSec + 0.015);
}

/** Synthesize a single car mechanical cue (`jump`, `double_jump`, `flip`, `land`, or `bounce`). */
export function playCarAction(ctx: AudioContext, out: AudioNode, noiseBuf: AudioBuffer | null, action: CarSoundAction): void {
  if (action === 'jump') {
    const c = SYNTH_CONFIG.jump;
    playSweep(ctx, out, 'triangle', c.sweepStartHz, c.sweepEndHz, c.sweepDurSec, c.sweepGain, c.sweepHoldSec);
    playSweep(ctx, out, 'sine', c.thumpStartHz, c.thumpEndHz, c.thumpDurSec, c.thumpGain, c.thumpHoldSec);
    playNoiseBurst(ctx, out, noiseBuf, 'bandpass', c.airStartHz, c.airEndHz, c.airEndHz, c.airQ, c.airDurSec, c.airGain, c.airHoldSec);
    return;
  }
  if (action === 'double_jump') {
    const c = SYNTH_CONFIG.doubleJump;
    playSweep(ctx, out, 'triangle', c.sweepStartHz, c.sweepEndHz, c.sweepDurSec, c.sweepGain, c.sweepHoldSec);
    playSweep(ctx, out, 'sine', c.thumpStartHz, c.thumpEndHz, c.thumpDurSec, c.thumpGain, c.thumpHoldSec);
    playNoiseBurst(ctx, out, noiseBuf, 'bandpass', c.airHz, c.airHz, c.airHz, c.airQ, c.airDurSec, c.airGain, c.airHoldSec);
    return;
  }
  if (action === 'flip') {
    const c = SYNTH_CONFIG.flip;
    playNoiseBurst(ctx, out, noiseBuf, 'bandpass', c.whooshLowHz, c.whooshPeakHz, c.whooshLowHz * 1.4, c.whooshQ, c.whooshDurSec, c.whooshGain, 0, true);
    playSweep(ctx, out, 'triangle', c.punchStartHz, c.punchEndHz, c.punchDurSec, c.punchGain, c.punchHoldSec);
    playSweep(ctx, out, 'sine', c.overtoneStartHz, c.overtoneEndHz, c.overtoneDurSec, c.overtoneGain, c.overtoneHoldSec);
    return;
  }
  if (action === 'bounce') {
    const c = SYNTH_CONFIG.bounce;
    playSweep(ctx, out, 'sine', c.bodyStartHz, c.bodyEndHz, c.bodyDurSec, c.bodyGain, c.bodyHoldSec);
    playSweep(ctx, out, 'triangle', c.overStartHz, c.overEndHz, c.overDurSec, c.overGain, c.overHoldSec);
    playNoiseBurst(ctx, out, noiseBuf, 'bandpass', c.slapHz, c.slapHz, c.slapHz, c.slapQ, c.slapDurSec, c.slapGain, c.slapHoldSec);
    return;
  }
  const c = SYNTH_CONFIG.land;
  playSweep(ctx, out, 'sine', c.thudStartHz, c.thudEndHz, c.thudDurSec, c.thudGain, c.thudHoldSec);
  playSweep(ctx, out, 'triangle', c.smackStartHz, c.smackEndHz, c.smackDurSec, c.smackGain, c.smackHoldSec);
  playNoiseBurst(ctx, out, noiseBuf, 'lowpass', c.noiseStartHz, c.noiseStartHz, c.noiseEndHz, c.noiseQ, c.noiseDurSec, c.noiseGain, c.noiseHoldSec);
  playSweep(ctx, out, 'sine', c.settleStartHz, c.settleEndHz, c.settleDurSec, c.settleGain, c.settleHoldSec, c.settleDelaySec);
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
  skidLow: BiquadFilterNode | null;
  skidHigh: BiquadFilterNode | null;
  skidGain: GainNode | null;
}

/**
 * Continuous speed-and-throttle-reactive driving voice (RC rally engine + tire roll).
 * Lazily spawns its Web Audio graph when driving starts and cleanly tears it down on stop.
 */
export function createDriveVoice(ctx: AudioContext, noiseBuf: AudioBuffer | null, out: AudioNode): DriveVoice {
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
    engineGain.connect(out);

    mainOsc.start(t0);
    subOsc.start(t0);
    overOsc.start(t0);

    let tireSrc: AudioBufferSourceNode | null = null;
    let tireFilter: BiquadFilterNode | null = null;
    let tireGain: GainNode | null = null;
    let skidLow: BiquadFilterNode | null = null;
    let skidHigh: BiquadFilterNode | null = null;
    let skidGain: GainNode | null = null;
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
      tireGain.connect(out);
      tireSrc.start(t0);
      // The squeal shares the tyre noise: two narrow bands, silent until the car slides.
      skidLow = ctx.createBiquadFilter();
      skidLow.type = 'bandpass';
      skidLow.frequency.setValueAtTime(c.skidLowHz, t0);
      skidLow.Q.value = c.skidLowQ;
      skidHigh = ctx.createBiquadFilter();
      skidHigh.type = 'bandpass';
      skidHigh.frequency.setValueAtTime(c.skidHighHz, t0);
      skidHigh.Q.value = c.skidHighQ;
      skidGain = ctx.createGain();
      skidGain.gain.setValueAtTime(0.0001, t0);
      tireSrc.connect(skidLow);
      tireSrc.connect(skidHigh);
      skidLow.connect(skidGain);
      skidHigh.connect(skidGain);
      skidGain.connect(out);
    }

    graph = { mainOsc, subOsc, overOsc, mainMix, subMix, overMix, filter, engineGain, tireSrc, tireFilter, tireGain, skidLow, skidHigh, skidGain };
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
      if (g.skidLow) safeDisconnect(g.skidLow);
      if (g.skidHigh) safeDisconnect(g.skidHigh);
      if (g.skidGain) safeDisconnect(g.skidGain);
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
      if (g.skidGain) {
        g.skidGain.gain.cancelScheduledValues(t0);
        g.skidGain.gain.setValueAtTime(Math.max(0.0001, g.skidGain.gain.value), t0);
        g.skidGain.gain.linearRampToValueAtTime(0.0001, end);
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
      const tGain = state.airborne ? 0 : c.tireMaxGain * speed;

      g.mainOsc.frequency.setTargetAtTime(freq, t0, smooth);
      g.subOsc.frequency.setTargetAtTime(freq, t0, smooth);
      g.overOsc.frequency.setTargetAtTime(freq * c.overtoneRatio, t0, smooth);
      g.filter.frequency.setTargetAtTime(cutoff, t0, smooth);
      g.engineGain.gain.setTargetAtTime(eGain, t0, smooth);
      if (g.tireGain) g.tireGain.gain.setTargetAtTime(tGain, t0, smooth);
      if (g.skidGain && g.skidLow && g.skidHigh) {
        const slide = clamp01(state.slide ?? 0);
        const target = Math.max(0.0001, c.skidMaxGain * slide);
        const rising = target > g.skidGain.gain.value;
        g.skidGain.gain.setTargetAtTime(target, t0, rising ? c.skidAttackSec : c.skidReleaseSec);
        g.skidLow.frequency.setTargetAtTime(c.skidLowHz + c.skidRiseHz * slide, t0, smooth);
        g.skidHigh.frequency.setTargetAtTime(c.skidHighHz + c.skidRiseHz * 2 * slide, t0, smooth);
      }
    },

    stop(immediate = false) {
      tearDown(immediate);
    },
  };
}
