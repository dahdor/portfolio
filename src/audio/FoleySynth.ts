export class FoleySynth {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private roomSend: DelayNode | null = null;
  private enabled = false;
  private lastTickTime = 0;

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(next: boolean): boolean {
    this.enabled = next;
    if (next) {
      this.ensureContext();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(next ? 0.55 : 0, this.ctx.currentTime, 0.03);
    }
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.55 : 0;
      this.masterGain.connect(this.ctx.destination);

      this.roomSend = this.ctx.createDelay(0.4);
      this.roomSend.delayTime.value = 0.072;
      const fb = this.ctx.createGain();
      fb.gain.value = 0.28;
      const damp = this.ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 2100;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.24;

      this.roomSend.connect(damp);
      damp.connect(fb);
      fb.connect(this.roomSend);
      damp.connect(wet);
      wet.connect(this.masterGain);

      const sampleCount = Math.floor(this.ctx.sampleRate * 0.6);
      this.noiseBuffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  playTensionTick(intensity = 0.5): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this.lastTickTime < 140) return;
    this.lastTickTime = now;

    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.masterGain) return;
    const t = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3800 + intensity * 900, t);
    filter.Q.value = 6.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.08 + intensity * 0.08, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    src.start(t, Math.random() * 0.2, 0.016);
  }

  playShatter(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.masterGain || !this.roomSend) return;
    const t = ctx.currentTime;

    const snap = ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1400, t);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.32, t);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    snap.connect(hp);
    hp.connect(snapGain);
    snapGain.connect(this.masterGain);
    snapGain.connect(this.roomSend);
    snap.start(t, 0, 0.13);

    const thump = ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(135, t);
    thump.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.24, t);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(t);
    thump.stop(t + 0.19);

    for (let i = 0; i < 6; i++) {
      const delay = 0.025 + i * 0.042 + Math.random() * 0.025;
      const clink = ctx.createBufferSource();
      clink.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200 + i * 420 + Math.random() * 500, t + delay);
      bp.Q.value = 11;

      const pan = ctx.createStereoPanner();
      pan.pan.value = (i / 5) * 1.4 - 0.7;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t + delay);
      gain.gain.exponentialRampToValueAtTime(0.11 / (1 + i * 0.15), t + delay + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.055);

      clink.connect(bp);
      bp.connect(gain);
      gain.connect(pan);
      pan.connect(this.masterGain);
      pan.connect(this.roomSend);
      clink.start(t + delay, Math.random() * 0.2, 0.06);
    }
  }

  playCleave(shellIndex: number): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.masterGain || !this.roomSend) return;
    const t = ctx.currentTime;
    const pitchScale = 1 - shellIndex * 0.07;

    const mallet = ctx.createOscillator();
    mallet.type = 'sine';
    mallet.frequency.setValueAtTime(3600 * pitchScale, t);
    mallet.frequency.exponentialRampToValueAtTime(1550 * pitchScale, t + 0.018);
    const malletGain = ctx.createGain();
    malletGain.gain.setValueAtTime(0.14, t);
    malletGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
    mallet.connect(malletGain);
    malletGain.connect(this.masterGain);
    malletGain.connect(this.roomSend);
    mallet.start(t);
    mallet.stop(t + 0.036);

    const crackle = ctx.createBufferSource();
    crackle.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1750, t);
    const crackleGain = ctx.createGain();
    crackleGain.gain.setValueAtTime(0.28, t + 0.004);
    crackleGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.088);
    crackle.connect(hp);
    hp.connect(crackleGain);
    crackleGain.connect(this.masterGain);
    crackleGain.connect(this.roomSend);
    crackle.start(t + 0.004, Math.random() * 0.15, 0.095);

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(108 * pitchScale, t);
    body.frequency.exponentialRampToValueAtTime(48 * pitchScale, t + 0.155);
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.32, t);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    body.connect(bodyGain);
    bodyGain.connect(this.masterGain);
    bodyGain.connect(this.roomSend);
    body.start(t);
    body.stop(t + 0.18);
  }

  playBaseTap(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer || !this.masterGain || !this.roomSend) return;
    const t = ctx.currentTime;

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(142, t);
    thud.frequency.exponentialRampToValueAtTime(64, t + 0.085);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.095);
    thud.connect(gain);
    gain.connect(this.masterGain);
    gain.connect(this.roomSend);
    thud.start(t);
    thud.stop(t + 0.1);

    const dust = ctx.createBufferSource();
    dust.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 950;
    bp.Q.value = 1.8;
    const dustGain = ctx.createGain();
    dustGain.gain.setValueAtTime(0.06, t);
    dustGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    dust.connect(bp);
    bp.connect(dustGain);
    dustGain.connect(this.masterGain);
    dust.start(t, Math.random() * 0.2, 0.05);
  }
}
