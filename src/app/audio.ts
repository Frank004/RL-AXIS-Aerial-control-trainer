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
 *
 * Everything degrades silently where Web Audio is absent (headless DOM tests) or when a fetch/decode
 * fails, and every pending request or audio node is released on `dispose`.
 */
import {
  createDriveVoice,
  createNoiseBuffer,
  playCarAction as synthCarAction,
  type CarSoundAction,
  type DriveAudioState,
  type DriveVoice,
} from './audio-synth.ts';

export type { CarSoundAction, DriveAudioState } from './audio-synth.ts';

export const SOUND_FILES = {
  boost: 'Rocket Launch.mp3',
  ringHit: 'Deep Metal Bump.wav',
} as const;

export type SoundId = keyof typeof SOUND_FILES;

export const AUDIO_CONFIG = {
  /** Sustained pure-rocket loop bounds inside `Rocket Launch.mp3` (with equal-power crossfade). */
  boostLoopStartSec: 0.05,
  boostLoopEndSec: 0.47,
  boostCrossfadeSec: 0.12,
  boostGain: 0.35,
  boostFadeInSec: 0.03,
  boostFadeOutSec: 0.09,
  /** `Deep Metal Bump.wav` has ~175 ms of leading silence before the metallic transient. */
  ringHitOffsetSec: 0.17,
  ringHitMinGain: 0.45,
  ringHitMaxGain: 1.15,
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
  source: AudioBufferSourceNode;
  gain: GainNode;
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
 * Slice `[startSec, endSec]` from `src` and overlap-blend its tail into its head with an
 * equal-power curve so looping produces a continuous thruster roar with no audible seam.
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
  const xf = Math.floor(crossfadeSec * sr);
  const bodyLen = end - start - xf;
  if (bodyLen <= 0 || xf <= 0 || start + bodyLen + xf > src.length) return src;

  const out = ctx.createBuffer(src.numberOfChannels, bodyLen, sr);
  const halfPi = Math.PI * 0.5;
  for (let ch = 0; ch < src.numberOfChannels; ch++) {
    const inp = src.getChannelData(ch);
    const dst = out.getChannelData(ch);
    for (let i = 0; i < xf; i++) {
      const t = i / xf;
      dst[i] = inp[start + i] * Math.sin(t * halfPi) + inp[start + bodyLen + i] * Math.cos(t * halfPi);
    }
    dst.set(inp.subarray(start + xf, start + bodyLen), xf);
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
  let driveVoice: DriveVoice | null = null;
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
      driveVoice = createDriveVoice(ctx, noiseBuf);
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

  function startBoostVoice(audioCtx: AudioContext, buf: AudioBuffer): void {
    if (disposed || !enabled || !boostWanted || activeBoost) return;

    const source = audioCtx.createBufferSource();
    source.buffer = buf;
    source.loop = true;
    const useSubRegion = buf.duration > AUDIO_CONFIG.boostLoopEndSec + 0.05;
    if (useSubRegion) {
      source.loopStart = AUDIO_CONFIG.boostLoopStartSec;
      source.loopEnd = AUDIO_CONFIG.boostLoopEndSec;
    }

    const gain = audioCtx.createGain();
    const t0 = audioCtx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(AUDIO_CONFIG.boostGain, t0 + AUDIO_CONFIG.boostFadeInSec);

    source.connect(gain);
    gain.connect(audioCtx.destination);

    const voice: ActiveBoostVoice = { source, gain };
    activeBoost = voice;
    source.onended = () => {
      if (activeBoost === voice) activeBoost = null;
      try { source.disconnect(); } catch { /* already disconnected */ }
      try { gain.disconnect(); } catch { /* already disconnected */ }
    };
    source.start(t0, useSubRegion ? AUDIO_CONFIG.boostLoopStartSec : 0);
  }

  function stopBoostVoice(immediate = false): void {
    const voice = activeBoost;
    if (!voice) return;
    activeBoost = null;

    const audioCtx = ctx;
    if (!audioCtx || immediate) {
      try { voice.source.stop(); } catch { /* already stopped */ }
      try { voice.source.disconnect(); } catch { /* already disconnected */ }
      try { voice.gain.disconnect(); } catch { /* already disconnected */ }
      return;
    }

    const t0 = audioCtx.currentTime;
    const end = t0 + AUDIO_CONFIG.boostFadeOutSec;
    try {
      voice.gain.gain.cancelScheduledValues(t0);
      voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), t0);
      voice.gain.gain.linearRampToValueAtTime(0.0001, end);
      voice.source.stop(end + 0.015);
    } catch {
      try { voice.source.stop(); } catch { /* already stopped */ }
    }
  }

  function triggerRingHit(audioCtx: AudioContext, buf: AudioBuffer, impactSpeed?: number): void {
    if (disposed || !enabled) return;

    const source = audioCtx.createBufferSource();
    source.buffer = buf;
    const jitter = (random() * 2 - 1) * AUDIO_CONFIG.ringHitPitchJitter;
    source.playbackRate.value = 1 + jitter;

    const gain = audioCtx.createGain();
    gain.gain.value = ringHitGain(impactSpeed);

    source.connect(gain);
    gain.connect(audioCtx.destination);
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
      }
    },

    unlock() {
      if (disposed || !enabled) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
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

    playCarAction(action) {
      if (disposed || !enabled) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      synthCarAction(audioCtx, noiseBuf, action);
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
      noiseBuf = null;
      const audioCtx = ctx;
      ctx = null;
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => {});
      }
    },
  };
}
