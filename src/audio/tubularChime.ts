// D Lydian Pentatonic spanning D4 -> E6; longer core rods ring lower, shorter perimeter rods shimmer higher.
const SCALE_HZ = [
  293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0, 987.77, 1174.66, 1318.51,
] as const;

const EULER_BERNOULLI_MODE2 = 2.756;
const MAX_VOICES = 8;
const COOLDOWN_MS = 65;
const MASTER_GAIN = 0.22;
const FADE_SEC = 0.08;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class TubularChimeEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private enabled = false;
  private activeVoices = 0;
  private lastTriggerTimeMs = 0;

  get isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.18;

    const master = ctx.createGain();
    master.gain.value = 0;

    const dry = ctx.createGain();
    dry.gain.value = 0.78;

    const wet = ctx.createGain();
    wet.gain.value = 0.22;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.buildGalleryImpulse(ctx);

    dry.connect(compressor);
    wet.connect(convolver);
    convolver.connect(compressor);
    compressor.connect(master);
    master.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = master;
    this.dryBus = dry;
    this.wetBus = wet;
    return ctx;
  }

  private buildGalleryImpulse(ctx: AudioContext): AudioBuffer {
    const duration = 1.5;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    // Deterministic seeded PRNG for warm museum concrete reflection tail
    let seed = 0x5f3759df;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.exp(-t * 4.2) * (1 - t);
        const raw = nextRand() * env;
        lp = lp * 0.68 + raw * 0.32;
        data[i] = lp * 0.45;
      }
    }
    return buffer;
  }

  setEnabled(on: boolean): boolean {
    this.enabled = on;
    if (on) {
      const ctx = this.ensureContext();
      if (!ctx || !this.masterGain) {
        this.enabled = false;
        return false;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const now = ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(MASTER_GAIN, now + FADE_SEC);
      return true;
    }

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0, now + FADE_SEC);
    }
    return false;
  }

  triggerRod(rodX: number, rodLength: number, strength: number): void {
    if (!this.enabled || !this.ctx || !this.dryBus || !this.wetBus) return;
    if (this.ctx.state !== 'running') return;
    if (this.activeVoices >= MAX_VOICES) return;

    const nowMs = performance.now();
    if (nowMs - this.lastTriggerTimeMs < COOLDOWN_MS) return;
    this.lastTriggerTimeMs = nowMs;

    // Map rod length [0.79, 5.16] inversely to scale index [11 -> 0]
    const lenNorm = clamp((rodLength - 0.79) / (5.16 - 0.79), 0, 1);
    const scaleIdx = clamp(Math.round((1 - lenNorm) * (SCALE_HZ.length - 1)), 0, SCALE_HZ.length - 1);
    const f1 = SCALE_HZ[scaleIdx];
    const f2 = f1 * EULER_BERNOULLI_MODE2;

    const velocity = clamp((strength - 0.28) / 1.4, 0.14, 1.0);
    const panVal = clamp(rodX / 2.6, -0.75, 0.75);
    this.spawnVoice(f1, f2, velocity, panVal, 0);
  }

  triggerPartBloom(): void {
    if (!this.enabled || !this.ctx || !this.dryBus || !this.wetBus) return;
    if (this.ctx.state !== 'running') return;

    const notes: ReadonlyArray<[number, number, number]> = [
      [SCALE_HZ[0], -0.42, 0.0],
      [SCALE_HZ[3], 0.0, 0.07],
      [SCALE_HZ[6], 0.42, 0.14],
    ];
    for (const [f1, pan, delay] of notes) {
      if (this.activeVoices >= MAX_VOICES) break;
      this.spawnVoice(f1, f1 * EULER_BERNOULLI_MODE2, 0.48, pan, delay);
    }
  }

  private spawnVoice(f1: number, f2: number, velocity: number, panVal: number, delaySec: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.dryBus || !this.wetBus) return;

    const t0 = ctx.currentTime + delaySec;
    const decay1 = 1.35;
    const decay2 = 0.42;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(f1, t0);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(f2, t0);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(0.32 * velocity, t0 + 0.006);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + decay1);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.linearRampToValueAtTime(0.32 * 0.16 * velocity, t0 + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + decay2);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(panVal, t0);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(panner);
    g2.connect(panner);
    panner.connect(this.dryBus);
    panner.connect(this.wetBus);

    this.activeVoices++;
    osc1.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      osc1.disconnect();
      osc2.disconnect();
      g1.disconnect();
      g2.disconnect();
      panner.disconnect();
    };

    osc1.start(t0);
    osc2.start(t0);
    osc1.stop(t0 + decay1 + 0.04);
    osc2.stop(t0 + decay2 + 0.04);
  }

  dispose(): void {
    this.enabled = false;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.dryBus = null;
      this.wetBus = null;
    }
  }
}
