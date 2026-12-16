const LYDIAN_HZ = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66] as const;

export class CrystalAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private lowpass: BiquadFilterNode | null = null;
  private enabled = false;

  get isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 3200;
    lowpass.Q.value = 0.55;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.16;

    lowpass.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.ctx = ctx;
    this.lowpass = lowpass;
    this.masterGain = masterGain;
    return ctx;
  }

  setEnabled(next: boolean): boolean {
    if (next) {
      const ctx = this.ensureContext();
      if (!ctx) {
        this.enabled = false;
        return false;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      this.enabled = true;
      this.playPulse(0, 0.55);
      return true;
    }
    this.enabled = false;
    return false;
  }

  toggle(): boolean {
    return this.setEnabled(!this.enabled);
  }

  private pickFrequency(normX: number): number {
    const t = Math.max(0, Math.min(1, normX * 0.5 + 0.5));
    const idx = Math.min(LYDIAN_HZ.length - 1, Math.floor(t * LYDIAN_HZ.length));
    return LYDIAN_HZ[idx];
  }

  private triggerCrystalVoice(
    normX: number,
    gainScale: number,
    decays: readonly [number, number, number],
    rimBoost = 1,
  ): void {
    if (!this.enabled || !this.ctx || !this.lowpass) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const f0 = this.pickFrequency(normX);
    const pan = Math.max(-0.65, Math.min(0.65, normX * 0.65));

    const panner =
      typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(pan, now);
      panner.connect(this.lowpass);
    }
    const target = panner ?? this.lowpass;

    const partials: readonly [number, number, number][] = [
      [1.0, 1.0 * gainScale, decays[0]],
      [2.32, 0.28 * rimBoost * gainScale, decays[1]],
      [4.18, 0.09 * gainScale, decays[2]],
    ];

    for (const [ratio, peak, decay] of partials) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0 * ratio, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(Math.max(0.0002, peak), now + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.006 + decay);

      osc.connect(env);
      env.connect(target);
      osc.start(now);
      osc.stop(now + 0.02 + decay);
    }
  }

  playPulse(normX: number, amplitude = 0.75): void {
    const level = Math.max(0.15, Math.min(0.85, amplitude * 0.78));
    this.triggerCrystalVoice(normX, level, [1.15, 0.58, 0.26]);
  }

  playRicochet(normX: number, impactSpeed: number): void {
    const level = Math.max(0.12, Math.min(0.85, impactSpeed / 12));
    this.triggerCrystalVoice(normX, level, [0.78, 0.45, 0.2], 1.35);
  }

  playGrab(normX: number): void {
    if (!this.enabled || !this.ctx || !this.lowpass) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.065);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.08, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

    const panner =
      typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(Math.max(-0.5, Math.min(0.5, normX * 0.5)), now);
      env.connect(panner);
      panner.connect(this.lowpass);
    } else {
      env.connect(this.lowpass);
    }

    osc.connect(env);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  dispose(): void {
    this.enabled = false;
    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    if (this.lowpass) {
      this.lowpass.disconnect();
      this.lowpass = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
