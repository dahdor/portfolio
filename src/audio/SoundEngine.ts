export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rumbleGain: GainNode | null = null;
  private hissGain: GainNode | null = null;
  private hissFilter: BiquadFilterNode | null = null;
  private enabled = false;
  private initialized = false;
  private lastSummitPingAt = 0;

  constructor() {
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public async setEnabled(next: boolean): Promise<boolean> {
    if (next && !this.initialized) {
      this.initGraph();
    }
    if (!this.ctx || !this.masterGain) {
      this.enabled = false;
      return false;
    }

    if (next) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.85, now + 0.3);
      this.enabled = true;
    } else {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.28);
      this.enabled = false;
    }

    return this.enabled;
  }

  public updateScrollAtmosphere(progress: number): void {
    if (!this.enabled || !this.ctx || !this.rumbleGain || !this.hissGain || !this.hissFilter) {
      return;
    }
    const p = Math.max(0, Math.min(1, progress));
    const now = this.ctx.currentTime;

    // Sub-ridge rumble recedes as camera climbs out of the cloud deck; thin summit air opens up.
    const rumble = 0.06 - p * 0.04;
    const hiss = 0.02 + p * 0.036;
    const hissFreq = 480 + p * 440;

    this.rumbleGain.gain.setTargetAtTime(rumble, now, 0.14);
    this.hissGain.gain.setTargetAtTime(hiss, now, 0.14);
    this.hissFilter.frequency.setTargetAtTime(hissFreq, now, 0.18);
  }

  public triggerScanSweep(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const duration = 1.9;

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc2.type = 'triangle';

    osc1.frequency.setValueAtTime(210, now);
    osc1.frequency.exponentialRampToValueAtTime(780, now + duration);
    osc2.frequency.setValueAtTime(420, now);
    osc2.frequency.exponentialRampToValueAtTime(1560, now + duration);

    const osc2Gain = this.ctx.createGain();
    osc2Gain.gain.value = 0.24;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 4.0;
    filter.frequency.setValueAtTime(260, now);
    filter.frequency.exponentialRampToValueAtTime(980, now + duration);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.125, now + 0.09);
    env.gain.exponentialRampToValueAtTime(0.065, now + duration * 0.78);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.18);

    const delay = this.ctx.createDelay(0.5);
    delay.delayTime.value = 0.24;
    const feedback = this.ctx.createGain();
    feedback.gain.value = 0.28;
    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0.42;

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(env);

    env.connect(this.masterGain);
    env.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wetGain);
    wetGain.connect(this.masterGain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + duration + 0.25);
    osc2.stop(now + duration + 0.25);
  }

  public triggerSummitLockPing(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) {
      return;
    }

    const nowMs = performance.now();
    if (nowMs - this.lastSummitPingAt < 650) {
      return;
    }
    this.lastSummitPingAt = nowMs;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1174.66, now); // D6 harmonic lock

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.095, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc.connect(env);
    env.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + 0.26);
  }

  public dispose(): void {
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.rumbleGain = null;
    this.hissGain = null;
    this.hissFilter = null;
    this.initialized = false;
    this.enabled = false;
  }

  private initGraph(): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }

    const ctx = new AudioCtx();
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(ctx.destination);

    // 4-second looping pink-filtered noise buffer (Paul Kellet filter).
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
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
      const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      data[i] = pink * 0.09;
    }

    // Crossfade loop seam cleanly so zero click occurs at 4s boundary.
    const fadeSamples = Math.floor(sampleRate * 0.06);
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const endIdx = length - fadeSamples + i;
      data[i] = data[i]! * t + data[endIdx]! * (1 - t);
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = buffer;
    noiseSource.loop = true;

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 140;
    rumbleFilter.Q.value = 0.7;

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.06;

    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 540;
    hissFilter.Q.value = 1.8;

    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.024;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 110;
    lfo.connect(lfoDepth);
    lfoDepth.connect(hissFilter.frequency);

    noiseSource.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(masterGain);

    noiseSource.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(masterGain);

    noiseSource.start();
    lfo.start();

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.rumbleGain = rumbleGain;
    this.hissGain = hissGain;
    this.hissFilter = hissFilter;
    this.initialized = true;
  }

  private readonly onVisibilityChange = (): void => {
    if (!this.ctx || !this.enabled) {
      return;
    }
    if (document.hidden) {
      void this.ctx.suspend();
    } else {
      void this.ctx.resume();
    }
  };
}
