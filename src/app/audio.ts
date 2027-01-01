/**
 * Game sound effects powered by the Web Audio API.
 *
 * File-backed cues in `public/sounds/`:
 *  - `boost`: continuous rocket thrust seamlessly crossfade-looped while boost is held, fading out on release.
 *  - `ringHit`: one-shot metallic impact scaled by collision speed when hitting a ring rim in Rings.
 *
 * Synthesized car cues (delegated to `audio-synth.ts`):
 *  - `playCarAction`: jump, double jump, flip/dodge, and platform landing impacts.
 *  - `setDrive`: continuous RC-buggy engine + tire roll reactive to ground speed and throttle.
 *  - `setAmbient`: quiet background air of the Rings map in play.
 *
 * Every voice goes through one output bus with a limiter, so that cues playing together do not clip.
 *
 * Everything degrades silently where Web Audio is absent (headless DOM tests) or when a fetch/decode
 * fails, and every pending request or audio node is released on `dispose`.
 */
import {
  AMBIENT_NOISE_SEC,
  createAmbientBed,
  createDriveVoice,
  createNoiseBuffer,
  createOutputBus,
  playCarAction as synthCarAction,
  type AmbientBed,
  type AmbientId,
  type CarSoundAction,
  type DriveAudioState,
  type DriveVoice,
  type OutputBus,
} from './audio-synth.ts';

export type { AmbientId, CarSoundAction, DriveAudioState } from './audio-synth.ts';

export const SOUND_FILES = {
  boost: 'Rocket Launch.mp3',
  ringHit: 'Deep Metal Bump.wav',
} as const;

export type SoundId = keyof typeof SOUND_FILES;

export const AUDIO_CONFIG = {
  /** Sustained pure-rocket slice inside `Rocket Launch.mp3` used for RMS-leveled ping-pong looping. */
  boostLoopStartSec: 0.03,
  boostLoopEndSec: 1.03,
  boostCrossfadeSec: 0.22,
  boostRmsWindowSec: 0.12,
  boostTargetRms: 0.17,
  boostMaxLevelGain: 2.4,
  /** Dual staggered detuned boost layers prevent periodic flutter when boost is held continuously. */
  boostPrimaryGain: 0.72,
  boostSecondaryGain: 0.52,
  boostSecondaryRate: 0.89,
  boostGain: 0.34,
  boostFadeInSec: 0.035,
  boostFadeOutSec: 0.1,
  /** `Deep Metal Bump.wav` has ~175 ms of leading silence before the metallic transient. */
  ringHitOffsetSec: 0.17,
  ringHitMinGain: 1.1,
  ringHitMaxGain: 2.3,
  /** Impact speed (AXIS units/s) at which a ring hit reaches maximum gain. */
  ringHitMaxSpeed: 36,
  /** Cooldown (ms) between ring hits so rim scrapes do not trigger rapid overlapping copies. */
  ringHitCooldownMs: 110,
  /** Subtle playback-rate jitter around 1.0 so consecutive impacts feel natural. */
  ringHitPitchJitter: 0.06,
} as const;

export interface AudioApi {
  /** Enable or mute all sound effects. Muting immediately fades out active boost and engine sounds. */
  setEnabled(enabled: boolean): void;
  /** Create/resume the AudioContext on a user gesture and begin preloading sound buffers. */
  unlock(): void;
  /** Continuous boost sound: fades in and loops cleanly while held, fades out when released. */
  setBoost(active: boolean): void;
  /** Continuous platform driving engine + tire roll; pass null when airborne, stopped, or paused. */
  setDrive(state: DriveAudioState | null): void;
  /**
   * Background air of a Rings map: fades in, crossfades on a change and fades out on null. Safe to call
   * every frame. It waits for `unlock`, so it never makes an audio context before the player has clicked or pressed a key.
   */
  setAmbient(id: AmbientId | null): void;
  /** One-shot car mechanical cue (jump, double jump, flip/dodge, or platform landing). */
  playCarAction(action: CarSoundAction): void;
  /** One-shot metallic impact when colliding with a ring rim in Rings mode. */
  playRingHit(impactSpeed?: number): void;
  /** Stop active voices, abort in-flight loads, and close the AudioContext. Idempotent. */
  dispose(): void;
}

export interface AudioDeps {
  createContext?: () => AudioContext | null;
  fetchBuffer?: (url: string, signal: AbortSignal) => Promise<ArrayBuffer>;
  urlFor?: (id: SoundId) => string;
  now?: () => number;
  random?: () => number;
}

interface ActiveBoostVoice {
  sources: AudioBufferSourceNode[];
  layerGains: GainNode[];
  masterGain: GainNode;
}

type AudioContextCtor = new () => AudioContext;

function defaultCreateContext(): AudioContext | null {
  const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

async function defaultFetchBuffer(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
}

function defaultUrlFor(id: SoundId): string {
  return `${import.meta.env.BASE_URL}sounds/${encodeURIComponent(SOUND_FILES[id])}`;
}

/** Normalize collision speed into [ringHitMinGain, ringHitMaxGain]. */
export function ringHitGain(impactSpeed: number = AUDIO_CONFIG.ringHitMaxSpeed): number {
  const speed = Number.isFinite(impactSpeed) ? impactSpeed : AUDIO_CONFIG.ringHitMaxSpeed;
  const t = Math.min(1, Math.max(0, (speed - 1) / (AUDIO_CONFIG.ringHitMaxSpeed - 1)));
  return AUDIO_CONFIG.ringHitMinGain + t * (AUDIO_CONFIG.ringHitMaxGain - AUDIO_CONFIG.ringHitMinGain);
}

/**
 * Build an RMS-leveled ping-pong (forward + reversed) loop buffer from `[startSec, endSec]` of `src`
 * with equal-power crossfades at both turnarounds. Because broadband rocket roar is time-symmetric,
 * this produces a long (~1.56 s), level, seamless thruster loop with zero volume dip or seam.
 */
export function createSeamlessLoopBuffer(
  ctx: AudioContext,
  src: AudioBuffer,
  startSec: number,
  endSec: number,
  crossfadeSec: number,
): AudioBuffer {
  if (typeof ctx.createBuffer !== 'function' || typeof src.getChannelData !== 'function') return src;
  const sr = src.sampleRate;
  if (!Number.isFinite(sr) || sr <= 0 || src.duration <= endSec + 0.02) return src;

  const start = Math.max(0, Math.floor(startSec * sr));
  const end = Math.min(src.length, Math.floor(endSec * sr));
  const segLen = end - start;
  const xf = Math.floor(crossfadeSec * sr);
  const half = segLen - xf;
  if (half <= 0 || xf <= 0 || segLen <= xf) return src;

  const chCount = src.numberOfChannels;
  const channels = Array.from({ length: chCount }, (_, c) => src.getChannelData(c).subarray(start, end));

  // Smooth moving-RMS leveling so the tail of the rocket burn stays as full as the beginning.
  const winHalf = Math.max(1, Math.floor((AUDIO_CONFIG.boostRmsWindowSec * sr) / 2));
  const csum = new Float64Array(segLen + 1);
  for (let i = 0; i < segLen; i++) {
    let e = 0;
    for (let c = 0; c < chCount; c++) { const s = channels[c][i]; e += s * s; }
    csum[i + 1] = csum[i] + e / chCount;
  }
  const gains = new Float32Array(segLen);
  for (let i = 0; i < segLen; i++) {
    const a = Math.max(0, i - winHalf);
    const b = Math.min(segLen, i + winHalf);
    const rms = Math.sqrt((csum[b] - csum[a]) / Math.max(1, b - a));
    gains[i] = Math.min(AUDIO_CONFIG.boostMaxLevelGain, AUDIO_CONFIG.boostTargetRms / Math.max(0.03, rms));
  }

  const out = ctx.createBuffer(chCount, half * 2, sr);
  const halfPi = Math.PI * 0.5;
  for (let c = 0; c < chCount; c++) {
    const inp = channels[c];
    const lev = new Float32Array(segLen);
    for (let i = 0; i < segLen; i++) lev[i] = Math.max(-1, Math.min(1, inp[i] * gains[i]));

    const dst = out.getChannelData(c);
    // First half: forward slice (crossfade from reversed tail into forward head)
    for (let i = 0; i < half; i++) {
      if (i < xf) {
        const t = i / xf;
        const revTail = lev[segLen - 1 - (half + i)];
        dst[i] = lev[i] * Math.sin(t * halfPi) + revTail * Math.cos(t * halfPi);
      } else {
        dst[i] = lev[i];
      }
    }
    // Second half: reversed slice (crossfade from forward tail into reversed head)
    for (let i = 0; i < half; i++) {
      const rev = lev[segLen - 1 - i];
      if (i < xf) {
        const t = i / xf;
        dst[half + i] = rev * Math.sin(t * halfPi) + lev[half + i] * Math.cos(t * halfPi);
      } else {
        dst[half + i] = rev;
      }
    }
  }
  return out;
}

/** Silent stand-in for environments or tests without audio. */
export function createNoopAudio(): AudioApi {
  return {
    setEnabled() {},
    unlock() {},
    setBoost() {},
    setDrive() {},
    setAmbient() {},
    playCarAction() {},
    playRingHit() {},
    dispose() {},
  };
}

export function createAudio(deps: AudioDeps = {}): AudioApi {
  const createContext = deps.createContext ?? defaultCreateContext;
  const fetchBuffer = deps.fetchBuffer ?? defaultFetchBuffer;
  const urlFor = deps.urlFor ?? defaultUrlFor;
  const nowMs = deps.now ?? (() => performance.now());
  const random = deps.random ?? Math.random;

  let ctx: AudioContext | null = null;
  let noiseBuf: AudioBuffer | null = null;
  /** The longer noise the beds loop, made when the first bed starts. */
  let ambientNoise: AudioBuffer | null = null;
  let driveVoice: DriveVoice | null = null;
  let bus: OutputBus | null = null;
  let unlocked = false;
  let ambient: { id: AmbientId; bed: AmbientBed } | null = null;
  /** Every bed that still holds nodes, the ones fading out included. */
  const beds = new Set<AmbientBed>();
  let contextUnavailable = false;
  let enabled = true;
  let disposed = false;
  let boostWanted = false;
  let activeBoost: ActiveBoostVoice | null = null;
  let lastRingHitMs = -Infinity;

  const abortCtrl = new AbortController();
  const buffers: Partial<Record<SoundId, AudioBuffer>> = {};
  const loading: Partial<Record<SoundId, Promise<AudioBuffer | null>>> = {};

  function ensureContext(): AudioContext | null {
    if (disposed || contextUnavailable) return null;
    if (!ctx) {
      ctx = createContext();
      if (!ctx) {
        contextUnavailable = true;
        return null;
      }
      noiseBuf = createNoiseBuffer(ctx);
      bus = createOutputBus(ctx);
      driveVoice = createDriveVoice(ctx, noiseBuf, bus.input);
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function loadBuffer(id: SoundId): Promise<AudioBuffer | null> {
    if (buffers[id]) return Promise.resolve(buffers[id]);
    if (loading[id]) return loading[id];
    const audioCtx = ensureContext();
    if (!audioCtx) return Promise.resolve(null);

    const task = fetchBuffer(urlFor(id), abortCtrl.signal)
      .then((raw) => {
        if (disposed) return null;
        return audioCtx.decodeAudioData(raw);
      })
      .then((decoded) => {
        if (disposed || !decoded) return null;
        const prepared =
          id === 'boost'
            ? createSeamlessLoopBuffer(
                audioCtx,
                decoded,
                AUDIO_CONFIG.boostLoopStartSec,
                AUDIO_CONFIG.boostLoopEndSec,
                AUDIO_CONFIG.boostCrossfadeSec,
              )
            : decoded;
        buffers[id] = prepared;
        return prepared;
      })
      .catch(() => null)
      .finally(() => {
        if (loading[id] === task) delete loading[id];
      });

    loading[id] = task;
    return task;
  }

  function stopAmbient(): void {
    ambient?.bed.stop(false);
    ambient = null;
  }

  function startBoostVoice(audioCtx: AudioContext, buf: AudioBuffer): void {
    if (disposed || !enabled || !boostWanted || activeBoost || !bus) return;

    const t0 = audioCtx.currentTime;
    const masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0.0001, t0);
    masterGain.gain.linearRampToValueAtTime(AUDIO_CONFIG.boostGain, t0 + AUDIO_CONFIG.boostFadeInSec);
    masterGain.connect(bus.input);

    // Fallback sub-region bounds only when `createSeamlessLoopBuffer` could not process the buffer.
    const useSubRegion = buf.duration > AUDIO_CONFIG.boostLoopEndSec + 0.7;
    const loopStart = useSubRegion ? AUDIO_CONFIG.boostLoopStartSec : 0;
    const loopEnd = useSubRegion ? AUDIO_CONFIG.boostLoopEndSec : buf.duration;
    const loopSpan = Math.max(0.05, loopEnd - loopStart);

    // Dual staggered layers at incommensurate playback rates eliminate periodic loop flutter when held.
    const layers = [
      { rate: 1, gain: AUDIO_CONFIG.boostPrimaryGain, offset: loopStart },
      { rate: AUDIO_CONFIG.boostSecondaryRate, gain: AUDIO_CONFIG.boostSecondaryGain, offset: loopStart + loopSpan * 0.5 },
    ];
    const sources: AudioBufferSourceNode[] = [];
    const layerGains: GainNode[] = [];

    for (const layer of layers) {
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = layer.rate;
      if (useSubRegion) {
        src.loopStart = loopStart;
        src.loopEnd = loopEnd;
      }
      const lg = audioCtx.createGain();
      lg.gain.value = layer.gain;
      src.connect(lg);
      lg.connect(masterGain);
      sources.push(src);
      layerGains.push(lg);
    }

    const voice: ActiveBoostVoice = { sources, layerGains, masterGain };
    activeBoost = voice;
    sources[0].onended = () => {
      if (activeBoost === voice) activeBoost = null;
      for (const s of sources) { try { s.disconnect(); } catch { /* already disconnected */ } }
      for (const lg of layerGains) { try { lg.disconnect(); } catch { /* already disconnected */ } }
      try { masterGain.disconnect(); } catch { /* already disconnected */ }
    };
    for (let i = 0; i < sources.length; i++) {
      sources[i].start(t0, layers[i].offset);
    }
  }

  function stopBoostVoice(immediate = false): void {
    const voice = activeBoost;
    if (!voice) return;
    activeBoost = null;

    const audioCtx = ctx;
    if (!audioCtx || immediate) {
      for (const s of voice.sources) {
        try { s.stop(); } catch { /* already stopped */ }
        try { s.disconnect(); } catch { /* already disconnected */ }
      }
      for (const lg of voice.layerGains) { try { lg.disconnect(); } catch { /* already disconnected */ } }
      try { voice.masterGain.disconnect(); } catch { /* already disconnected */ }
      return;
    }

    const t0 = audioCtx.currentTime;
    const end = t0 + AUDIO_CONFIG.boostFadeOutSec;
    try {
      voice.masterGain.gain.cancelScheduledValues(t0);
      voice.masterGain.gain.setValueAtTime(Math.max(0.0001, voice.masterGain.gain.value), t0);
      voice.masterGain.gain.linearRampToValueAtTime(0.0001, end);
      for (const s of voice.sources) s.stop(end + 0.015);
    } catch {
      for (const s of voice.sources) { try { s.stop(); } catch { /* already stopped */ } }
    }
  }

  function triggerRingHit(audioCtx: AudioContext, buf: AudioBuffer, impactSpeed?: number): void {
    if (disposed || !enabled || !bus) return;

    const source = audioCtx.createBufferSource();
    source.buffer = buf;
    const jitter = (random() * 2 - 1) * AUDIO_CONFIG.ringHitPitchJitter;
    source.playbackRate.value = 1 + jitter;

    const gain = audioCtx.createGain();
    gain.gain.value = ringHitGain(impactSpeed);

    source.connect(gain);
    gain.connect(bus.input);
    source.onended = () => {
      try { source.disconnect(); } catch { /* already disconnected */ }
      try { gain.disconnect(); } catch { /* already disconnected */ }
    };

    const offset = buf.duration > AUDIO_CONFIG.ringHitOffsetSec + 0.05 ? AUDIO_CONFIG.ringHitOffsetSec : 0;
    source.start(audioCtx.currentTime, offset);
  }

  return {
    setEnabled(next) {
      enabled = next;
      if (!enabled) {
        boostWanted = false;
        stopBoostVoice(false);
        driveVoice?.stop(false);
        stopAmbient();
      }
    },

    unlock() {
      if (disposed || !enabled) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      unlocked = true;
      void loadBuffer('boost');
      void loadBuffer('ringHit');
    },

    setBoost(active) {
      if (disposed) return;
      const want = active && enabled;
      if (want === boostWanted && (want ? !!activeBoost : !activeBoost)) return;
      boostWanted = want;

      if (!want) {
        stopBoostVoice(false);
        return;
      }

      const audioCtx = ensureContext();
      if (!audioCtx) return;
      const cached = buffers.boost;
      if (cached) {
        startBoostVoice(audioCtx, cached);
      } else {
        void loadBuffer('boost').then((buf) => {
          if (buf && boostWanted && !disposed && ctx) startBoostVoice(ctx, buf);
        });
      }
    },

    setDrive(state) {
      if (disposed) return;
      if (!enabled || !state || !state.active) {
        driveVoice?.update(null);
        return;
      }
      if (state.speedRatio < 0.02 && state.throttle < 0.05) {
        driveVoice?.update(null);
        return;
      }
      const audioCtx = ensureContext();
      if (!audioCtx || !driveVoice) return;
      driveVoice.update(state);
    },

    setAmbient(id) {
      if (disposed) return;
      const want = enabled && unlocked ? id : null;
      if (want === (ambient?.id ?? null)) return;
      stopAmbient();
      if (!want) return;
      const audioCtx = ensureContext();
      if (!audioCtx || !bus) return;
      ambientNoise ??= createNoiseBuffer(audioCtx, AMBIENT_NOISE_SEC);
      const bed: AmbientBed | null = createAmbientBed(audioCtx, ambientNoise, bus.input, want, () => {
        if (bed) beds.delete(bed);
      });
      if (!bed) return;
      beds.add(bed);
      ambient = { id: want, bed };
    },

    playCarAction(action) {
      if (disposed || !enabled) return;
      const audioCtx = ensureContext();
      if (!audioCtx || !bus) return;
      synthCarAction(audioCtx, bus.input, noiseBuf, action);
    },

    playRingHit(impactSpeed) {
      if (disposed || !enabled) return;
      const t = nowMs();
      if (t - lastRingHitMs < AUDIO_CONFIG.ringHitCooldownMs) return;
      lastRingHitMs = t;

      const audioCtx = ensureContext();
      if (!audioCtx) return;
      const cached = buffers.ringHit;
      if (cached) {
        triggerRingHit(audioCtx, cached, impactSpeed);
      } else {
        void loadBuffer('ringHit').then((buf) => {
          if (buf && enabled && !disposed && ctx) triggerRingHit(ctx, buf, impactSpeed);
        });
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      boostWanted = false;
      abortCtrl.abort();
      stopBoostVoice(true);
      driveVoice?.stop(true);
      driveVoice = null;
      ambient = null;
      for (const bed of beds) bed.stop(true);
      bus?.dispose();
      bus = null;
      noiseBuf = null;
      ambientNoise = null;
      const audioCtx = ctx;
      ctx = null;
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => {});
      }
    },
  };
}
