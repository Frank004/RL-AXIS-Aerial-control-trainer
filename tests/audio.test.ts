import { describe, expect, it, vi } from 'vitest';
import { AUDIO_CONFIG, createAudio, createSeamlessLoopBuffer, ringHitGain, type AmbientId, type SoundId } from '../src/app/audio.ts';
import { AMBIENT_CONFIG, AMBIENT_FADE_IN_SEC, AMBIENT_FADE_OUT_SEC, AMBIENT_MAX_GAIN, limiterTrimGain } from '../src/app/audio-synth.ts';

interface FakeGainNode {
  gain: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    setTargetAtTime: ReturnType<typeof vi.fn>;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface FakeOscillatorNode {
  type: OscillatorType;
  frequency: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    setTargetAtTime: ReturnType<typeof vi.fn>;
  };
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface FakeBiquadFilterNode {
  type: BiquadFilterType;
  Q: { value: number };
  frequency: {
    value: number;
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    setTargetAtTime: ReturnType<typeof vi.fn>;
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

interface FakeCompressorNode {
  threshold: { value: number };
  knee: { value: number };
  ratio: { value: number };
  attack: { value: number };
  release: { value: number };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function makeFakeAudioContext(durations: Record<string, number> = { boost: 3.33, ringHit: 1.62 }) {
  const sources: FakeSourceNode[] = [];
  const gains: FakeGainNode[] = [];
  const oscillators: FakeOscillatorNode[] = [];
  const filters: FakeBiquadFilterNode[] = [];
  const compressors: FakeCompressorNode[] = [];
  let state: AudioContextState = 'suspended';
  let currentTime = 1.0;

  const ctx = {
    sampleRate: 44100,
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
    createBuffer: vi.fn<(channels: number, length: number, sampleRate: number) => AudioBuffer>((channels, length, sampleRate) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        sampleRate,
        length,
        duration: length / sampleRate,
        numberOfChannels: channels,
        getChannelData: (c: number) => data[c],
      } as unknown as AudioBuffer;
    }),
    createGain: vi.fn<() => GainNode>(() => {
      const node: FakeGainNode = {
        gain: {
          value: 1,
          setValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.gain.value = v; }),
          linearRampToValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.gain.value = v; }),
          exponentialRampToValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.gain.value = v; }),
          setTargetAtTime: vi.fn<(v: number, t: number, tc: number) => void>((v: number) => { node.gain.value = v; }),
          cancelScheduledValues: vi.fn<(t: number) => void>(),
        },
        connect: vi.fn<(dest: AudioNode) => void>(),
        disconnect: vi.fn<() => void>(),
      };
      gains.push(node);
      return node as unknown as GainNode;
    }),
    createOscillator: vi.fn<() => OscillatorNode>(() => {
      const node: FakeOscillatorNode = {
        type: 'sine',
        frequency: {
          value: 440,
          setValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.frequency.value = v; }),
          exponentialRampToValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.frequency.value = v; }),
          setTargetAtTime: vi.fn<(v: number, t: number, tc: number) => void>((v: number) => { node.frequency.value = v; }),
        },
        onended: null,
        connect: vi.fn<(dest: AudioNode) => void>(),
        disconnect: vi.fn<() => void>(),
        start: vi.fn<(when?: number) => void>(),
        stop: vi.fn<(when?: number) => void>(),
      };
      oscillators.push(node);
      return node as unknown as OscillatorNode;
    }),
    createBiquadFilter: vi.fn<() => BiquadFilterNode>(() => {
      const node: FakeBiquadFilterNode = {
        type: 'lowpass',
        Q: { value: 1 },
        frequency: {
          value: 350,
          setValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.frequency.value = v; }),
          exponentialRampToValueAtTime: vi.fn<(v: number, t: number) => void>((v: number) => { node.frequency.value = v; }),
          setTargetAtTime: vi.fn<(v: number, t: number, tc: number) => void>((v: number) => { node.frequency.value = v; }),
        },
        connect: vi.fn<(dest: AudioNode) => void>(),
        disconnect: vi.fn<() => void>(),
      };
      filters.push(node);
      return node as unknown as BiquadFilterNode;
    }),
    createDynamicsCompressor: vi.fn<() => DynamicsCompressorNode>(() => {
      const node: FakeCompressorNode = {
        threshold: { value: -24 },
        knee: { value: 30 },
        ratio: { value: 12 },
        attack: { value: 0.003 },
        release: { value: 0.25 },
        connect: vi.fn<(dest: AudioNode) => void>(),
        disconnect: vi.fn<() => void>(),
      };
      compressors.push(node);
      return node as unknown as DynamicsCompressorNode;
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

  /** The gains the voices made, in order: the bus makes its own input and trim first. */
  const voiceGains = () => gains.slice(compressors.length ? 2 : 1);
  /** Every node, of any kind, that connects straight to the destination. */
  const atDestination = () => [...gains, ...compressors, ...oscillators, ...filters, ...sources]
    .filter((node) => node.connect.mock.calls.some(([dest]) => dest === ctx.destination));

  return { ctx: ctx as unknown as AudioContext, raw: ctx, sources, gains, oscillators, filters, compressors, voiceGains, atDestination };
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

describe('createSeamlessLoopBuffer', () => {
  it('builds an RMS-leveled ping-pong loop buffer with equal-power crossfades', () => {
    const sr = 1000;
    const total = 1500; // 1.5s
    const srcData = new Float32Array(total);
    // Simulate a rocket burn that decays from 0.2 to 0.1 over the slice
    for (let i = 0; i < total; i++) srcData[i] = i < 500 ? 0.2 : 0.1;
    const srcBuf = {
      sampleRate: sr,
      length: total,
      duration: total / sr,
      numberOfChannels: 1,
      getChannelData: () => srcData,
    } as unknown as AudioBuffer;

    const fakeCtx = {
      createBuffer: (channels: number, length: number, sampleRate: number) => {
        const data = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          sampleRate,
          length,
          duration: length / sampleRate,
          numberOfChannels: channels,
          getChannelData: (c: number) => data[c],
        } as unknown as AudioBuffer;
      },
    } as unknown as AudioContext;

    const out = createSeamlessLoopBuffer(fakeCtx, srcBuf, 0.03, 1.03, 0.22);
    // segLen = 1000, xf = 220, half = 780, ping-pong length = 1560
    expect(out.length).toBe(1560);
    expect(out.duration).toBeCloseTo(1.56);
    const ch0 = out.getChannelData(0);
    // RMS leveling brings both start and tail regions near target RMS (~0.17)
    expect(ch0[300]).toBeCloseTo(AUDIO_CONFIG.boostTargetRms, 2);
    expect(ch0[700]).toBeCloseTo(AUDIO_CONFIG.boostTargetRms, 2);
    // Mid-crossfade of equal-amplitude streams blends cleanly with sqrt(2) peak
    expect(ch0[110]).toBeGreaterThan(AUDIO_CONFIG.boostTargetRms);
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
    // Dual staggered layers (rate 1.0 + detuned secondary layer)
    expect(fake.sources).toHaveLength(2);
    expect(fake.sources[0].loop).toBe(true);
    expect(fake.sources[1].loop).toBe(true);
    expect(fake.sources[0].playbackRate.value).toBe(1);
    expect(fake.sources[1].playbackRate.value).toBe(AUDIO_CONFIG.boostSecondaryRate);
    expect(fake.sources[0].loopStart).toBe(AUDIO_CONFIG.boostLoopStartSec);
    expect(fake.sources[0].loopEnd).toBe(AUDIO_CONFIG.boostLoopEndSec);
    expect(fake.sources[0].start).toHaveBeenCalledWith(1.0, AUDIO_CONFIG.boostLoopStartSec);
    expect(fake.voiceGains()[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      AUDIO_CONFIG.boostGain,
      1.0 + AUDIO_CONFIG.boostFadeInSec,
    );

    fake.raw.currentTime = 2.5;
    audio.setBoost(false);
    expect(fake.voiceGains()[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0.0001,
      2.5 + AUDIO_CONFIG.boostFadeOutSec,
    );
    expect(fake.sources[0].stop).toHaveBeenCalledWith(2.5 + AUDIO_CONFIG.boostFadeOutSec + 0.015);
    expect(fake.sources[1].stop).toHaveBeenCalledWith(2.5 + AUDIO_CONFIG.boostFadeOutSec + 0.015);

    // Boosting again uses the cached buffer without refetching.
    audio.setBoost(true);
    expect(fake.sources).toHaveLength(4);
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

    // Next press uses the decoded buffer immediately (2 dual boost layers).
    audio.setBoost(true);
    expect(fake.sources).toHaveLength(2);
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
    expect(fake.voiceGains()[0].gain.value).toBeCloseTo(ringHitGain(25));

    // Within cooldown: ignored
    clock += AUDIO_CONFIG.ringHitCooldownMs - 10;
    audio.playRingHit(40);
    expect(fake.sources).toHaveLength(1);

    // Past cooldown: plays again
    clock += 20;
    audio.playRingHit(5);
    expect(fake.sources).toHaveLength(2);
    expect(fake.voiceGains()[1].gain.value).toBeCloseTo(ringHitGain(5));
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
    expect(fake.sources).toHaveLength(2);

    audio.setEnabled(false);
    expect(fake.sources[0].stop).toHaveBeenCalledTimes(1);
    expect(fake.sources[1].stop).toHaveBeenCalledTimes(1);

    audio.setBoost(true);
    audio.playRingHit(30);
    expect(fake.sources).toHaveLength(2);

    audio.setEnabled(true);
    audio.playRingHit(30);
    expect(fake.sources).toHaveLength(3);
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

  it('synthesizes jump, double_jump, flip, land, and bounce car cues and respects mute', () => {
    const fake = makeFakeAudioContext();
    const audio = createAudio({ createContext: () => fake.ctx });

    audio.playCarAction('jump');
    audio.playCarAction('double_jump');
    audio.playCarAction('flip');
    audio.playCarAction('land');
    audio.playCarAction('bounce');

    // jump (2), double_jump (2), flip (2), land (3: thud + smack + settle), bounce (2) = 11 oscillators
    expect(fake.oscillators).toHaveLength(11);
    expect(fake.sources).toHaveLength(5);
    expect(fake.filters).toHaveLength(5);

    audio.setEnabled(false);
    audio.playCarAction('jump');
    expect(fake.oscillators).toHaveLength(11);
    audio.dispose();
  });

  it('squeals the tyres only while the car slides, louder the harder it slides, on the same noise loop', () => {
    const fake = makeFakeAudioContext();
    const audio = createAudio({ createContext: () => fake.ctx });
    audio.setDrive({ active: true, speedRatio: 0.7, throttle: 1 });
    expect(fake.sources).toHaveLength(1); // the squeal shares the tyre noise
    const skidGain = fake.gains.at(-1)!;
    expect(skidGain.gain.value).toBeLessThan(0.001); // gripping: silent

    audio.setDrive({ active: true, speedRatio: 0.7, throttle: 1, slide: 0.4 });
    const part = skidGain.gain.value;
    expect(part).toBeGreaterThan(0.01);
    audio.setDrive({ active: true, speedRatio: 0.7, throttle: 1, slide: 1 });
    expect(skidGain.gain.value).toBeGreaterThan(part);

    audio.setDrive({ active: true, speedRatio: 0.7, throttle: 1, slide: 0 });
    expect(skidGain.gain.value).toBeLessThan(0.001); // grip back: silent again

    audio.setDrive({ active: true, speedRatio: 0.7, throttle: 1, slide: 1 });
    audio.setEnabled(false); // sound off stops the squeal with the engine
    expect(fake.sources[0].stop).toHaveBeenCalledTimes(1);
    audio.dispose();
  });

  it('drives continuous engine pitch/filter with speed and throttle, and fades out when stopping or muting', () => {
    const fake = makeFakeAudioContext();
    const audio = createAudio({ createContext: () => fake.ctx });

    // Idle state does not spin up engine oscillators
    audio.setDrive({ active: true, speedRatio: 0, throttle: 0 });
    expect(fake.oscillators).toHaveLength(0);

    // Accelerating starts the 3-oscillator engine + tire noise loop
    audio.setDrive({ active: true, speedRatio: 0.2, throttle: 1 });
    expect(fake.oscillators).toHaveLength(3);
    expect(fake.sources).toHaveLength(1);
    const lowFreq = fake.oscillators[0].frequency.value;

    // Higher speed raises pitch without recreating the graph
    audio.setDrive({ active: true, speedRatio: 0.9, throttle: 1 });
    expect(fake.oscillators).toHaveLength(3);
    expect(fake.oscillators[0].frequency.value).toBeGreaterThan(lowFreq);

    // Going airborne stops the engine cleanly
    audio.setDrive(null);
    expect(fake.oscillators[0].stop).toHaveBeenCalledTimes(1);
    expect(fake.sources[0].stop).toHaveBeenCalledTimes(1);

    // Driving again starts a fresh voice, which dispose stops immediately
    audio.setDrive({ active: true, speedRatio: 0.5, throttle: 0.8 });
    expect(fake.oscillators).toHaveLength(6);
    audio.dispose();
    expect(fake.oscillators[3].stop).toHaveBeenCalledTimes(1);
  });
});

const playEverything = async (audio: ReturnType<typeof createAudio>) => {
  audio.unlock();
  await flush();
  audio.setBoost(true);
  audio.playRingHit(30);
  audio.setDrive({ active: true, speedRatio: 0.7, throttle: 1, slide: 1 });
  for (const action of ['jump', 'double_jump', 'flip', 'land', 'bounce'] as const) audio.playCarAction(action);
  audio.setAmbient('beach');
};
const loaded = async (url: string) => bytes(url.includes('Rocket') ? 'boost' : 'ringHit');

describe('output bus', () => {
  it('is the only way to the destination, through a limiter and the trim that undoes its makeup gain', async () => {
    const fake = makeFakeAudioContext();
    const audio = createAudio({ createContext: () => fake.ctx, fetchBuffer: loaded });
    await playEverything(audio);

    const [input, trim] = fake.gains;
    const [limiter] = fake.compressors;
    expect(fake.compressors).toHaveLength(1);
    expect(fake.atDestination()).toEqual([trim]);
    expect(input.connect.mock.calls).toEqual([[limiter]]);
    expect(limiter.connect.mock.calls).toEqual([[trim]]);
    expect(input.gain.value).toBe(1);
    expect([limiter.threshold, limiter.knee, limiter.ratio, limiter.attack, limiter.release].map((p) => p.value))
      .toEqual([-1, 0, 20, 0.003, 0.25]);
    expect(trim.gain.value).toBeCloseTo(limiterTrimGain());
    expect(20 * Math.log10(limiterTrimGain())).toBeCloseTo(-0.57, 2);
    // boost master, ring hit, engine, tyre, squeal, eleven sweeps, five bursts and the ambient bed
    const intoBus = [...fake.gains].filter((g) => g.connect.mock.calls.some(([dest]) => dest === input));
    expect(intoBus).toHaveLength(1 + 1 + 3 + 11 + 5 + 1);
    audio.dispose();
  });

  it('still plays every voice when the context has no compressor', async () => {
    const fake = makeFakeAudioContext();
    (fake.raw as { createDynamicsCompressor?: unknown }).createDynamicsCompressor = undefined;
    const audio = createAudio({ createContext: () => fake.ctx, fetchBuffer: loaded });
    await playEverything(audio);

    expect(fake.atDestination()).toEqual([fake.gains[0]]);
    expect(fake.sources.length).toBeGreaterThan(0);
    for (const src of fake.sources) expect(src.start).toHaveBeenCalled();
    audio.dispose();
  });

  it('is released on dispose', () => {
    const fake = makeFakeAudioContext();
    const audio = createAudio({ createContext: () => fake.ctx, fetchBuffer: loaded });
    audio.unlock();
    audio.dispose();
    for (const node of [...fake.gains, ...fake.compressors]) expect(node.disconnect).toHaveBeenCalled();
  });
});

describe('ambient bed', () => {
  const ids: AmbientId[] = ['beach', 'ice', 'forest', 'fire', 'caves', 'jungle', 'gauntlet'];
  const unlockedAudio = () => {
    const fake = makeFakeAudioContext();
    const audio = createAudio({ createContext: () => fake.ctx, fetchBuffer: loaded });
    const setAmbient = (id: AmbientId | null) => audio.setAmbient(id);
    audio.unlock();
    return { fake, audio, setAmbient };
  };

  it('has a quiet, slowly breathing bed for every Rings map', () => {
    expect(Object.keys(AMBIENT_CONFIG).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      const spec = AMBIENT_CONFIG[id];
      expect(spec.level).toBeLessThanOrEqual(AMBIENT_MAX_GAIN);
      expect(spec.lfoHz).toBeLessThan(0.3);
      expect(spec.swell).toBeGreaterThan(0);
      expect(spec.swell).toBeLessThanOrEqual(1);
      expect(spec.sweepHz).toBeLessThan(spec.freqHz);
      if (spec.filter === 'lowpass') expect(spec.q).toBeLessThanOrEqual(0);

      const { fake, audio, setAmbient } = unlockedAudio();
      setAmbient(id);
      const [swell, fade, depth] = fake.voiceGains();
      // The swell tops out at unity, so the fade gain is the peak of the bed.
      expect(swell.gain.value + depth.gain.value).toBeCloseTo(1);
      expect(fade.gain.value).toBeLessThanOrEqual(AMBIENT_MAX_GAIN);
      expect(fade.gain.linearRampToValueAtTime).toHaveBeenCalledWith(spec.level, 1.0 + AMBIENT_FADE_IN_SEC);
      expect(fake.filters[0].type).toBe(spec.filter);
      expect(fake.sources[0].loop).toBe(true);
      expect(fake.sources[0].start).toHaveBeenCalled();
      expect(fake.oscillators[0].start).toHaveBeenCalled();
      audio.dispose();
    }
  });

  it('waits for unlock and for sound to be on, then starts', () => {
    const fake = makeFakeAudioContext();
    const audio = createAudio({ createContext: () => fake.ctx, fetchBuffer: loaded });
    audio.setAmbient('ice');
    expect(fake.sources).toHaveLength(0);

    audio.setEnabled(false);
    audio.unlock();
    audio.setAmbient('ice');
    expect(fake.sources).toHaveLength(0);

    audio.setEnabled(true);
    audio.unlock();
    audio.setAmbient('ice');
    expect(fake.sources).toHaveLength(1);
    audio.dispose();
  });

  it('builds nothing new while the same map goes on, and fades out and releases on null', () => {
    const { fake, audio, setAmbient } = unlockedAudio();
    setAmbient('forest');
    const built = fake.gains.length;
    setAmbient('forest');
    setAmbient('forest');
    expect(fake.sources).toHaveLength(1);
    expect(fake.gains).toHaveLength(built);

    const nodes = [...fake.voiceGains(), ...fake.filters, ...fake.sources, ...fake.oscillators];
    fake.raw.currentTime = 5;
    setAmbient(null);
    setAmbient(null);
    expect(fake.voiceGains()[1].gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.0001, 5 + AMBIENT_FADE_OUT_SEC);
    expect(fake.sources[0].stop).toHaveBeenCalledTimes(1);
    expect(fake.oscillators[0].stop).toHaveBeenCalledTimes(1);
    for (const node of nodes) expect(node.disconnect).not.toHaveBeenCalled();
    fake.sources[0].onended?.();
    for (const node of nodes) expect(node.disconnect).toHaveBeenCalled();
    audio.dispose();
  });

  it('never fades out from above its own level, even where the automated value cannot be read back', () => {
    const { fake, audio, setAmbient } = unlockedAudio();
    setAmbient('caves');
    const fade = fake.voiceGains()[1];
    fade.gain.value = 1;
    setAmbient(null);
    expect(fade.gain.setValueAtTime).toHaveBeenLastCalledWith(AMBIENT_CONFIG.caves.level, 1.0);
    audio.dispose();
  });

  it('crossfades to another map', () => {
    const { fake, audio, setAmbient } = unlockedAudio();
    setAmbient('beach');
    setAmbient('caves');
    expect(fake.sources).toHaveLength(2);
    expect(fake.sources[0].stop).toHaveBeenCalledTimes(1);
    expect(fake.sources[1].stop).not.toHaveBeenCalled();
    audio.dispose();
  });

  it('stops when sound is turned off and comes back when it is on again', () => {
    const { fake, audio, setAmbient } = unlockedAudio();
    setAmbient('fire');
    audio.setEnabled(false);
    expect(fake.sources[0].stop).toHaveBeenCalledTimes(1);
    setAmbient('fire');
    expect(fake.sources).toHaveLength(1);
    audio.setEnabled(true);
    setAmbient('fire');
    expect(fake.sources).toHaveLength(2);
    audio.dispose();
  });

  it('is released at once on dispose, a bed still fading out included, and stays silent after', () => {
    const { fake, audio, setAmbient } = unlockedAudio();
    setAmbient('jungle');
    setAmbient('gauntlet');
    audio.dispose();
    for (const node of [...fake.gains, ...fake.filters, ...fake.sources, ...fake.oscillators]) {
      expect(node.disconnect).toHaveBeenCalled();
    }
    setAmbient('beach');
    expect(fake.sources).toHaveLength(2);
  });
});
