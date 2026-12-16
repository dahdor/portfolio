export class AudioEngine {
  public enabled = false;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private turbineGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private readonly onVisibilityChange = (): void => {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (document.hidden) {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
    } else if (this.enabled) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(1.0, now, 0.14);
    }
  };

  constructor() {
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  public toggle(): boolean {
    if (this.enabled) {
      this.disable();
    } else {
      this.enable();
    }
    return this.enabled;
  }

  private createPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  private initContext(): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.connect(ctx.destination);
    this.masterGain = master;

    // 1. Continuous aerodynamic tunnel pink-noise bed
    const noiseBuf = this.createPinkNoiseBuffer(ctx);
    this.noiseBuffer = noiseBuf;
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(340, ctx.currentTime);
    windFilter.Q.setValueAtTime(1.2, ctx.currentTime);
    this.windFilter = windFilter;

    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.065, ctx.currentTime);
    this.windGain = windGain;

    noiseSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    noiseSrc.start();

    // 2. Machined dual detuned sub-turbine hum
    const turbineFilter = ctx.createBiquadFilter();
    turbineFilter.type = 'lowpass';
    turbineFilter.frequency.setValueAtTime(175, ctx.currentTime);

    const turbineGain = ctx.createGain();
    turbineGain.gain.setValueAtTime(0.038, ctx.currentTime);
    this.turbineGain = turbineGain;

    const oscA = ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.setValueAtTime(58, ctx.currentTime);

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(58.6, ctx.currentTime);

    oscA.connect(turbineFilter);
    oscB.connect(turbineFilter);
    turbineFilter.connect(turbineGain);
    turbineGain.connect(master);

    oscA.start();
    oscB.start();

    this.oscA = oscA;
    this.oscB = oscB;
  }

  private enable(): void {
    if (!this.ctx) {
      this.initContext();
    }
    if (!this.ctx || !this.masterGain) return;

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    this.enabled = true;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(1.0, now, 0.14);
  }

  private disable(): void {
    this.enabled = false;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(0.0001, now, 0.1);
  }

  public update(boostFactor: number, worldSpeed: number): void {
    if (!this.enabled || !this.ctx || !this.windFilter || !this.windGain || !this.oscA || !this.oscB || !this.turbineGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const speedNorm = Math.max(0, Math.min(1, (worldSpeed - 30) / 60));

    const cutoff = 300 + speedNorm * 680 + boostFactor * 220;
    const q = 1.1 + boostFactor * 2.1;
    this.windFilter.frequency.setTargetAtTime(cutoff, now, 0.08);
    this.windFilter.Q.setTargetAtTime(q, now, 0.08);
    this.windGain.gain.setTargetAtTime(0.055 + boostFactor * 0.042, now, 0.08);

    const basePitch = 58 + boostFactor * 50 + speedNorm * 8;
    this.oscA.frequency.setTargetAtTime(basePitch, now, 0.09);
    this.oscB.frequency.setTargetAtTime(basePitch + 0.65, now, 0.09);
    this.turbineGain.gain.setTargetAtTime(0.032 + boostFactor * 0.025, now, 0.09);
  }

  public triggerNearMiss(side: number): void {
    if (!this.enabled || !this.ctx || !this.masterGain || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Stereo-panned Doppler air-whoosh (opposite side from craft push = side of monolith)
    const pan = ctx.createStereoPanner();
    const panVal = side === 0 ? 0 : Math.max(-0.85, Math.min(0.85, -side * 0.72));
    pan.pan.setValueAtTime(panVal, now);
    pan.connect(this.masterGain);

    const whooshSrc = ctx.createBufferSource();
    whooshSrc.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, now);
    filter.frequency.setValueAtTime(1900, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.24);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.18, now + 0.035);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.25);

    whooshSrc.connect(filter);
    filter.connect(env);
    env.connect(pan);
    whooshSrc.start(now, Math.random() * 1.2, 0.27);

    // Crisp damped metallic harmonic glint (920 Hz sine, 55ms decay)
    const glint = ctx.createOscillator();
    glint.type = 'sine';
    glint.frequency.setValueAtTime(920, now);
    glint.frequency.exponentialRampToValueAtTime(640, now + 0.06);

    const glintEnv = ctx.createGain();
    glintEnv.gain.setValueAtTime(0.045, now);
    glintEnv.gain.exponentialRampToValueAtTime(0.0005, now + 0.065);

    glint.connect(glintEnv);
    glintEnv.connect(pan);
    glint.start(now);
    glint.stop(now + 0.075);
  }

  public triggerDeflection(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(46, now + 0.11);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.12, now);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public dispose(): void {
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
