import type { StormAudioBridge } from '../webgl/StormRig';

export class CatatumboAudio implements StormAudioBridge {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private humGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = false;

  isEnabled(): boolean {
    return this.enabled;
  }

  async toggle(): Promise<boolean> {
    if (!this.ctx) {
      this.initGraph();
    }
    if (!this.ctx || !this.masterGain) {
      return false;
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.enabled = !this.enabled;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.enabled ? 0.82 : 0.0, now, this.enabled ? 0.28 : 0.16);
    return this.enabled;
  }

  private initGraph(): void {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;

    const ctx = new AudioCtor();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 4-second procedural pink noise buffer (Paul Kellet filter)
    const sampleCount = Math.floor(ctx.sampleRate * 4);
    const buffer = ctx.createBuffer(2, sampleCount, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < sampleCount; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
        b6 = white * 0.115926;
      }
    }
    this.noiseBuffer = buffer;

    // 1. Nocturnal Sub-Drone (41.2 Hz sine + 41.55 Hz triangle + 82.4 Hz harmonic)
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 95;
    droneFilter.Q.value = 1.2;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.22;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.value = 41.2;

    const oscDetune = ctx.createOscillator();
    oscDetune.type = 'triangle';
    oscDetune.frequency.value = 41.55;
    const detuneGain = ctx.createGain();
    detuneGain.gain.value = 0.42;

    const oscHarm = ctx.createOscillator();
    oscHarm.type = 'sine';
    oscHarm.frequency.value = 82.4;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.18;

    oscSub.connect(droneFilter);
    oscDetune.connect(detuneGain).connect(droneFilter);
    oscHarm.connect(harmGain).connect(droneFilter);
    droneFilter.connect(droneGain).connect(master);

    oscSub.start();
    oscDetune.start();
    oscHarm.start();
    this.droneFilter = droneFilter;

    // 2. Lake Maracaibo Wind (pink noise -> dual bandpass 340Hz & 780Hz swept by 0.07Hz LFO)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buffer;
    windSrc.loop = true;

    const bpLow = ctx.createBiquadFilter();
    bpLow.type = 'bandpass';
    bpLow.frequency.value = 340;
    bpLow.Q.value = 1.4;

    const bpHigh = ctx.createBiquadFilter();
    bpHigh.type = 'bandpass';
    bpHigh.frequency.value = 780;
    bpHigh.Q.value = 1.4;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.07;

    const lfoDepthLow = ctx.createGain();
    lfoDepthLow.gain.value = 85;
    const lfoDepthHigh = ctx.createGain();
    lfoDepthHigh.gain.value = 160;

    lfo.connect(lfoDepthLow).connect(bpLow.frequency);
    lfo.connect(lfoDepthHigh).connect(bpHigh.frequency);

    const windGain = ctx.createGain();
    windGain.gain.value = 0.05; // ~-26 dB

    windSrc.connect(bpLow).connect(windGain);
    windSrc.connect(bpHigh).connect(windGain);
    windGain.connect(master);

    windSrc.start();
    lfo.start();
    this.windGain = windGain;

    // 3. High-Voltage Field Hum (60Hz + 120Hz sawtooth -> narrow bandpass Q=8.0)
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'bandpass';
    humFilter.frequency.value = 120;
    humFilter.Q.value = 8.0;

    const humGain = ctx.createGain();
    humGain.gain.value = 0;

    const hum60 = ctx.createOscillator();
    hum60.type = 'sawtooth';
    hum60.frequency.value = 60;

    const hum120 = ctx.createOscillator();
    hum120.type = 'sawtooth';
    hum120.frequency.value = 120;
    const hum120Gain = ctx.createGain();
    hum120Gain.gain.value = 0.55;

    hum60.connect(humFilter);
    hum120.connect(hum120Gain).connect(humFilter);
    humFilter.connect(humGain).connect(master);

    hum60.start();
    hum120.start();
    this.humGain = humGain;
  }

  update(charge: number, scrollProgress: number): void {
    if (!this.ctx || !this.enabled) return;

    const now = this.ctx.currentTime;
    const actTwoBell =
      Math.max(0, Math.min(1, (scrollProgress - 0.28) / 0.24)) *
      (1 - Math.max(0, Math.min(1, (scrollProgress - 0.66) / 0.2)));

    if (this.droneFilter) {
      const targetCutoff = 95 + Math.max(charge, actTwoBell * 0.55) * 165;
      this.droneFilter.frequency.setTargetAtTime(targetCutoff, now, 0.14);
    }

    if (this.windGain) {
      const targetWind = 0.05 + actTwoBell * 0.05; // -26 dB -> -20 dB
      this.windGain.gain.setTargetAtTime(targetWind, now, 0.25);
    }

    if (this.humGain) {
      const humTarget = charge > 0.22 ? ((charge - 0.22) / 0.78) * 0.095 : 0;
      this.humGain.gain.setTargetAtTime(humTarget, now, 0.08);
    }
  }

  onDischarge(strength: number, panX: number, isSprite: boolean): void {
    if (!this.ctx || !this.enabled || !this.masterGain || !this.noiseBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const clampedStrength = Math.max(0.15, Math.min(1.1, strength));

    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = Math.max(-0.85, Math.min(0.85, panX));
      panner.connect(this.masterGain);
    }
    const out: AudioNode = panner ?? this.masterGain;

    // 4a. Instantaneous 20ms high-pass (3.2 kHz) micro-static crackle on discharge peak
    if (isSprite || clampedStrength > 0.5) {
      const crackleSrc = ctx.createBufferSource();
      crackleSrc.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3200;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.065 * clampedStrength, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

      crackleSrc.connect(hp).connect(env).connect(out);
      crackleSrc.start(now, Math.random() * 2.5, 0.035);
    }

    // 4b. Delayed distant thunder (0.4s-1.1s delay, sweeping lowpass 160Hz -> 42Hz, 2.4s decay)
    const delay = 0.4 + Math.random() * 0.7;
    const thunderStart = now + delay;

    const thunderSrc = ctx.createBufferSource();
    thunderSrc.buffer = this.noiseBuffer;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160, thunderStart);
    lp.frequency.exponentialRampToValueAtTime(42, thunderStart + 2.4);
    lp.Q.value = 1.6;

    const thunderGain = ctx.createGain();
    thunderGain.gain.setValueAtTime(0.0001, thunderStart);
    thunderGain.gain.linearRampToValueAtTime(0.34 * clampedStrength, thunderStart + 0.14);
    thunderGain.gain.exponentialRampToValueAtTime(0.0001, thunderStart + 2.55);

    thunderSrc.connect(lp).connect(thunderGain).connect(out);
    thunderSrc.start(thunderStart, Math.random() * 1.2, 2.7);
  }

  playMicroTick(): void {
    if (!this.ctx || !this.enabled || !this.masterGain) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 1800;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 2.5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.038, now + 0.002); // ~-28 dB
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);

    osc.connect(bp).connect(env).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.016);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
