import { describe, expect, it, vi } from 'vitest';
import { AUDIO_CONFIG, createAudio, ringHitGain, type SoundId } from '../src/app/audio.ts';

interface FakeGainNode {
  gain: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface FakeSourceNode {
  buffer: AudioBuffer | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  playbackRate: { value: number };
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function makeFakeAudioContext(durations: Record<string, number> = { boost: 3.33, ringHit: 1.62 }) {
  const sources: FakeSourceNode[] = [];
  const gains: FakeGainNode[] = [];
  let state: AudioContextState = 'suspended';
  let currentTime = 1.0;

  const ctx = {
    get state() { return state; },
    get currentTime() { return currentTime; },
    set currentTime(v: number) { currentTime = v; },
    destination: {} as AudioDestinationNode,
    resume: vi.fn<() => Promise<void>>(async () => { state = 'running'; }),
    close: vi.fn<() => Promise<void>>(async () => { state = 'closed'; }),
    decodeAudioData: vi.fn<(buf: ArrayBuffer) => Promise<AudioBuffer>>(async (buf: ArrayBuffer) => {
      const tag = new TextDecoder().decode(buf);
      return { duration: durations[tag] ?? 2.0 } as AudioBuffer;
    }),
    createGain: vi.fn<() => GainNode>(() => {
      const node: FakeGainNode = {
        gain: {
          value: 1,
          setValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.gain.value = v; }),
          linearRampToValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.gain.value = v; }),
          cancelScheduledValues: vi.fn<(t: number) => void>(),
        },
        connect: vi.fn<(dest: AudioNode) => void>(),
        disconnect: vi.fn<() => void>(),
      };
      gains.push(node);
      return node as unknown as GainNode;
    }),
    createBufferSource: vi.fn<() => AudioBufferSourceNode>(() => {
      const node: FakeSourceNode = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: { value: 1 },
        onended: null,
        connect: vi.fn<(dest: AudioNode) => void>(),
        disconnect: vi.fn<() => void>(),
        start: vi.fn<(when?: number, offset?: number) => void>(),
        stop: vi.fn<(when?: number) => void>(),
      };
      sources.push(node);
      return node as unknown as AudioBufferSourceNode;
    }),
  };

  return { ctx: ctx as unknown as AudioContext, raw: ctx, sources, gains };
}

const bytes = (tag: string) => new TextEncoder().encode(tag).buffer;
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('ringHitGain', () => {
  it('scales monotonically with impact speed and clamps to configured bounds', () => {
    expect(ringHitGain(0)).toBeCloseTo(AUDIO_CONFIG.ringHitMinGain);
    expect(ringHitGain(1)).toBeCloseTo(AUDIO_CONFIG.ringHitMinGain);
    expect(ringHitGain(AUDIO_CONFIG.ringHitMaxSpeed)).toBeCloseTo(AUDIO_CONFIG.ringHitMaxGain);
    expect(ringHitGain(200)).toBeCloseTo(AUDIO_CONFIG.ringHitMaxGain);
    expect(ringHitGain(18)).toBeGreaterThan(ringHitGain(4));
    expect(ringHitGain(18)).toBeLessThan(ringHitGain(36));
    expect(ringHitGain(Number.NaN)).toBeCloseTo(AUDIO_CONFIG.ringHitMaxGain);
  });
});

describe('createAudio', () => {
  it('preloads on unlock, loops boost with smooth fade-in and fade-out, and reuses cached buffers', async () => {
    const fake = makeFakeAudioContext();
    const fetched: string[] = [];
    const fetchBuffer = vi.fn<(url: string, signal: AbortSignal) => Promise<ArrayBuffer>>(async (url: string) => {
      fetched.push(url);
      return bytes(url.includes('Rocket') ? 'boost' : 'ringHit');
    });
    const audio = createAudio({
      createContext: () => fake.ctx,
      fetchBuffer,
      urlFor: (id: SoundId) => (id === 'boost' ? '/sounds/Rocket%20Launch.mp3' : '/sounds/Deep%20Metal%20Bump.wav'),
    });

    audio.unlock();
    await flush();
    expect(fake.raw.resume).toHaveBeenCalledTimes(1);
    expect(fetched).toEqual(['/sounds/Rocket%20Launch.mp3', '/sounds/Deep%20Metal%20Bump.wav']);

    audio.setBoost(true);
    audio.setBoost(true); // idempotent while active
    expect(fake.sources).toHaveLength(1);
    expect(fake.sources[0].loop).toBe(true);
    expect(fake.sources[0].loopStart).toBe(AUDIO_CONFIG.boostLoopStartSec);
    expect(fake.sources[0].loopEnd).toBe(AUDIO_CONFIG.boostLoopEndSec);
    expect(fake.sources[0].start).toHaveBeenCalledWith(1.0, 0);
    expect(fake.gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      AUDIO_CONFIG.boostGain,
      1.0 + AUDIO_CONFIG.boostFadeInSec,
    );

    fake.raw.currentTime = 2.5;
    audio.setBoost(false);
    expect(fake.gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.0001,
      2.5 + AUDIO_CONFIG.boostFadeOutSec,
    );
    expect(fake.sources[0].stop).toHaveBeenCalledWith(2.5 + AUDIO_CONFIG.boostFadeOutSec + 0.015);

    // Boosting again uses the cached buffer without refetching.
    audio.setBoost(true);
    expect(fake.sources).toHaveLength(2);
    expect(fetchBuffer).toHaveBeenCalledTimes(2);
    audio.dispose();
  });

  it('starts boost once the buffer finishes decoding if still held, and skips if released before decode', async () => {
    const fake = makeFakeAudioContext();
    let resolveBoost!: (buf: ArrayBuffer) => void;
    const fetchBuffer = vi.fn<(url: string, signal: AbortSignal) => Promise<ArrayBuffer>>(
      () => new Promise<ArrayBuffer>((resolve) => { resolveBoost = resolve; }),
    );
    const audio = createAudio({ createContext: () => fake.ctx, fetchBuffer });

    audio.setBoost(true);
    expect(fake.sources).toHaveLength(0);
    audio.setBoost(false); // released before fetch completes
    resolveBoost(bytes('boost'));
    await flush();
    expect(fake.sources).toHaveLength(0);

    // Next press uses the decoded buffer immediately.
    audio.setBoost(true);
    expect(fake.sources).toHaveLength(1);
    audio.dispose();
  });

  it('plays ring hits from the transient offset, scales gain by speed, and debounces rapid scrapes', async () => {
    const fake = makeFakeAudioContext();
    let clock = 1000;
    const audio = createAudio({
      createContext: () => fake.ctx,
      fetchBuffer: async (url) => bytes(url.includes('Rocket') ? 'boost' : 'ringHit'),
      now: () => clock,
      random: () => 0.5, // zero jitter
    });

    audio.unlock();
    await flush();

    audio.playRingHit(25);
    expect(fake.sources).toHaveLength(1);
    expect(fake.sources[0].start).toHaveBeenCalledWith(1.0, AUDIO_CONFIG.ringHitOffsetSec);
    expect(fake.sources[0].playbackRate.value).toBe(1);
    expect(fake.gains[0].gain.value).toBeCloseTo(ringHitGain(25));

    // Within cooldown: ignored
    clock += AUDIO_CONFIG.ringHitCooldownMs - 10;
    audio.playRingHit(40);
    expect(fake.sources).toHaveLength(1);

    // Past cooldown: plays again
    clock += 20;
    audio.playRingHit(5);
    expect(fake.sources).toHaveLength(2);
    expect(fake.gains[1].gain.value).toBeCloseTo(ringHitGain(5));
    audio.dispose();
  });

  it('respects setEnabled(false) by muting active boost and blocking subsequent playback', async () => {
    const fake = makeFakeAudioContext();
    const audio = createAudio({
      createContext: () => fake.ctx,
      fetchBuffer: async (url) => bytes(url.includes('Rocket') ? 'boost' : 'ringHit'),
      now: () => 500,
    });

    audio.unlock();
    await flush();
    audio.setBoost(true);
    expect(fake.sources).toHaveLength(1);

    audio.setEnabled(false);
    expect(fake.sources[0].stop).toHaveBeenCalledTimes(1);

    audio.setBoost(true);
    audio.playRingHit(30);
    expect(fake.sources).toHaveLength(1);

    audio.setEnabled(true);
    audio.playRingHit(30);
    expect(fake.sources).toHaveLength(2);
    audio.dispose();
  });

  it('degrades silently when AudioContext is unavailable or fetch fails', async () => {
    const silent = createAudio({ createContext: () => null });
    expect(() => {
      silent.unlock();
      silent.setBoost(true);
      silent.playRingHit(20);
      silent.setBoost(false);
      silent.dispose();
    }).not.toThrow();

    const fake = makeFakeAudioContext();
    const failing = createAudio({
      createContext: () => fake.ctx,
      fetchBuffer: async () => { throw new Error('network down'); },
    });
    failing.unlock();
    failing.setBoost(true);
    failing.playRingHit(20);
    await flush();
    expect(fake.sources).toHaveLength(0);
    failing.dispose();
  });

  it('aborts in-flight loads, closes the context, and ignores later calls on dispose', async () => {
    const fake = makeFakeAudioContext();
    let capturedSignal: AbortSignal | undefined;
    const audio = createAudio({
      createContext: () => fake.ctx,
      fetchBuffer: async (_url, signal) => {
        capturedSignal = signal;
        return new Promise<ArrayBuffer>(() => {});
      },
    });

    audio.unlock();
    expect(capturedSignal?.aborted).toBe(false);

    audio.dispose();
    audio.dispose(); // idempotent
    expect(capturedSignal?.aborted).toBe(true);
    expect(fake.raw.close).toHaveBeenCalledTimes(1);

    audio.setBoost(true);
    audio.playRingHit(20);
    expect(fake.sources).toHaveLength(0);
  });
});
