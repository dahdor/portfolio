import * as THREE from 'three';

export interface StormAudioBridge {
  onDischarge(strength: number, panX: number, isSprite: boolean): void;
}

export interface StormState {
  time: number;
  flashIntensity: number;
  flashDir: THREE.Vector3;
  flashColor: THREE.Color;
  spriteIntensity: number;
  spriteAfterglow: number;
  spriteDir: THREE.Vector3;
  charge: number;
  discharge: number;
  inducedFlash: number;
  heartline: number;
  hoverPulse: number;
  ambientBreath: number;
}

const SHEET_COLOR = new THREE.Color('#9AA6BC');
const SPRITE_COLOR = new THREE.Color('#D91632');

export class StormRig {
  readonly state: StormState = {
    time: 0,
    flashIntensity: 0,
    flashDir: new THREE.Vector3(-0.35, 0.14, -0.92).normalize(),
    flashColor: new THREE.Color('#7B8AA8'),
    spriteIntensity: 0,
    spriteAfterglow: 0,
    spriteDir: new THREE.Vector3(0.06, 0.36, -0.93).normalize(),
    charge: 0,
    discharge: 0,
    inducedFlash: 0,
    heartline: 0,
    hoverPulse: 0,
    ambientBreath: 0,
  };

  private isCharging = false;
  private chargeProgress = 0;
  private peakHoldTime = 0;
  private dischargeAge = 10;
  private dischargePeakStrength = 0;
  private activeFlashAge = 10;
  private activeFlashStrength = 0;
  private activeFlashDoublePulse = false;
  private activeSpriteAge = 10;
  private activeSpriteStrength = 0;
  private nextEventTimer = 2.6;
  private hoverTarget = 0;
  private reducedMotion = false;
  private audioBridge: StormAudioBridge | null = null;

  constructor(reducedMotion: boolean) {
    this.reducedMotion = reducedMotion;
  }

  setAudioBridge(bridge: StormAudioBridge): void {
    this.audioBridge = bridge;
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  triggerOpeningFlash(): void {
    if (this.reducedMotion) {
      this.state.ambientBreath = 0.6;
      return;
    }
    this.fireSheetFlash(0.58, -0.24, false);
    this.nextEventTimer = 4.8;
  }

  setCharging(active: boolean): void {
    if (this.reducedMotion) {
      if (active) {
        this.hoverTarget = Math.max(this.hoverTarget, 0.55);
      }
      return;
    }

    if (active && !this.isCharging) {
      this.isCharging = true;
      this.peakHoldTime = 0;
    } else if (!active && this.isCharging) {
      this.isCharging = false;
      this.peakHoldTime = 0;
      if (this.chargeProgress > 0.2) {
        this.fireSpriteDischarge(Math.min(1.0, 0.58 + this.chargeProgress * 0.45));
      }
    }
  }

  pulseHover(strength = 0.24): void {
    this.hoverTarget = Math.max(this.hoverTarget, strength);
  }

  update(dt: number, scrollProgress: number): void {
    const clampedDt = Math.min(dt, 0.05);
    this.state.time += clampedDt;

    const actTwoTension =
      THREE.MathUtils.smoothstep(scrollProgress, 0.26, 0.54) *
      (1.0 - THREE.MathUtils.smoothstep(scrollProgress, 0.68, 0.86));

    // Act III steady breathing crimson heartline + mirrored water shimmer beneath dahdor
    const actThreeFactor = THREE.MathUtils.smoothstep(scrollProgress, 0.68, 0.9);
    const slowHeart = 0.62 + 0.38 * Math.pow(0.5 + 0.5 * Math.sin(this.state.time * 1.15), 2.0);
    this.state.heartline = actThreeFactor * slowHeart * 1.15;

    this.state.hoverPulse += (this.hoverTarget - this.state.hoverPulse) * Math.min(1, clampedDt * 11);
    this.hoverTarget *= Math.exp(-clampedDt * 3.8);

    if (this.reducedMotion) {
      const sereneCycle = 0.5 + 0.5 * Math.sin((this.state.time * Math.PI * 2) / 12.0);
      this.state.ambientBreath = sereneCycle;
      this.state.flashIntensity = 0.04 + sereneCycle * 0.09;
      this.state.flashColor.copy(SHEET_COLOR);
      this.state.spriteIntensity = sereneCycle * 0.06;
      this.state.spriteAfterglow = 0.03 + sereneCycle * 0.11;
      this.state.charge = actTwoTension * 0.24;
      this.state.discharge = 0;
      this.state.inducedFlash = 0.05 + sereneCycle * 0.1 + actTwoTension * 0.24;
      return;
    }

    this.state.ambientBreath = 0.5 + 0.5 * Math.sin(this.state.time * 0.42);

    if (this.isCharging) {
      this.chargeProgress = Math.min(1.0, this.chargeProgress + clampedDt / 1.35);
      if (this.chargeProgress >= 1.0) {
        this.peakHoldTime += clampedDt;
        if (this.peakHoldTime >= 0.35) {
          this.isCharging = false;
          this.peakHoldTime = 0;
          this.fireSpriteDischarge(1.0);
          this.chargeProgress = 0.0;
        }
      }
    } else {
      this.peakHoldTime = 0;
      this.chargeProgress = Math.max(0.0, this.chargeProgress - clampedDt * 2.4);
    }

    const easedUserCharge = Math.pow(this.chargeProgress, 1.35);
    const ambientActTwoCharge = actTwoTension * (0.28 + 0.08 * Math.sin(this.state.time * 1.9));
    this.state.charge = THREE.MathUtils.clamp(Math.max(easedUserCharge, ambientActTwoCharge), 0, 1);

    if (!this.isCharging) {
      this.nextEventTimer -= clampedDt;
      if (this.nextEventTimer <= 0) {
        this.triggerAutonomousEvent(scrollProgress);
      }
    }

    this.activeFlashAge += clampedDt;
    let sheetEnv = 0;
    if (this.activeFlashAge < 1.2) {
      const a = this.activeFlashAge;
      const primary = Math.exp(-a * 7.5) * THREE.MathUtils.smoothstep(a, 0.0, 0.025);
      const secondary = this.activeFlashDoublePulse
        ? 0.62 * Math.exp(-Math.max(a - 0.16, 0) * 10.5) * THREE.MathUtils.smoothstep(a, 0.14, 0.18)
        : 0;
      sheetEnv = Math.min(1.0, (primary + secondary) * this.activeFlashStrength);
    }

    // Mesospheric Red Sprite dual-stage persistence: 25ms rise, ~150ms crisp peak, 680ms crimson afterglow
    this.activeSpriteAge += clampedDt;
    let spritePeak = 0;
    let spriteGlow = 0;
    if (this.activeSpriteAge < 2.8) {
      const a = this.activeSpriteAge;
      const rise = THREE.MathUtils.smoothstep(a, 0.0, 0.025);
      const peakDecay = a < 0.15 ? 1.0 : Math.exp(-(a - 0.15) * 7.4);
      spritePeak = rise * peakDecay * this.activeSpriteStrength;

      const glowRise = THREE.MathUtils.smoothstep(a, 0.0, 0.045);
      const glowDecay = Math.exp(-Math.max(a - 0.08, 0) / 0.68);
      spriteGlow = glowRise * glowDecay * this.activeSpriteStrength * 0.88;
    }

    this.dischargeAge += clampedDt;
    let dischargeEnv = 0;
    if (this.dischargeAge < 2.4) {
      const a = this.dischargeAge;
      const fastPeak = a < 0.09 ? 1.0 : Math.exp(-(a - 0.09) * 11.2);
      const tail = 0.44 * Math.exp(-Math.max(a - 0.06, 0) / 0.55);
      dischargeEnv = Math.min(1.0, Math.max(fastPeak, tail) * this.dischargePeakStrength);
    }

    // Keep silver sheet lightning strictly decoupled from crimson Red Sprite discharges
    this.state.flashIntensity = Math.min(1.25, sheetEnv + dischargeEnv * 0.18);
    this.state.spriteIntensity = Math.min(1.25, spritePeak);
    this.state.spriteAfterglow = Math.min(1.05, spriteGlow);
    this.state.discharge = dischargeEnv;

    const crimsonSwitch = THREE.MathUtils.smoothstep(
      spritePeak * 1.45 + dischargeEnv * 1.15,
      0.14,
      0.52,
    );
    this.state.flashColor.copy(SHEET_COLOR).lerp(SPRITE_COLOR, crimsonSwitch);

    this.state.inducedFlash = THREE.MathUtils.clamp(
      sheetEnv * 0.52 + spritePeak * 0.82 + spriteGlow * 0.34 + actTwoTension * 0.24,
      0,
      1.3,
    );
  }

  private triggerAutonomousEvent(scrollProgress: number): void {
    const inActOne = scrollProgress < 0.33;
    const inActTwo = scrollProgress >= 0.33 && scrollProgress < 0.72;
    const inActThree = scrollProgress > 0.78;

    const minDelay = inActTwo ? 2.2 : inActOne ? 4.5 : 5.8;
    const maxDelay = inActTwo ? 4.8 : inActOne ? 9.0 : 10.5;
    this.nextEventTimer = minDelay + Math.random() * (maxDelay - minDelay);

    const spriteChance = inActTwo ? 0.42 : inActThree ? 0.26 : 0.3;
    const azimX = (Math.random() - 0.5) * 1.15;

    if (Math.random() < spriteChance) {
      if (inActThree) {
        // Frame Act III ambient sprites off-center and restrained so dahdor and EMAIL/COPIED stay razor-clear
        const side = Math.random() < 0.5 ? -1 : 1;
        const offCenterAzim = side * (0.58 + Math.random() * 0.26);
        const strength = 0.44 + Math.random() * 0.18;
        this.fireAutonomousSprite(strength, offCenterAzim);
      } else {
        const strength = inActTwo ? 0.78 + Math.random() * 0.22 : 0.58 + Math.random() * 0.25;
        this.fireAutonomousSprite(strength, azimX * 0.7);
      }
    } else {
      const strength = inActTwo ? 0.65 + Math.random() * 0.3 : 0.44 + Math.random() * 0.32;
      this.fireSheetFlash(strength, azimX, Math.random() > 0.38);
    }
  }

  private fireSheetFlash(strength: number, azimX: number, doublePulse: boolean): void {
    this.activeFlashAge = 0;
    this.activeFlashStrength = strength;
    this.activeFlashDoublePulse = doublePulse;
    this.state.flashDir.set(azimX, 0.13 + Math.random() * 0.08, -1.0).normalize();
    this.audioBridge?.onDischarge(strength * 0.65, THREE.MathUtils.clamp(azimX, -0.85, 0.85), false);
  }

  private fireAutonomousSprite(strength: number, azimX: number): void {
    this.activeFlashAge = 0;
    this.activeFlashStrength = strength * 0.24;
    this.activeFlashDoublePulse = false;
    this.activeSpriteAge = 0;
    this.activeSpriteStrength = strength;

    this.state.flashDir.set(azimX, 0.14, -1.0).normalize();
    this.state.spriteDir.set(azimX * 0.55, 0.35, -1.0).normalize();
    this.audioBridge?.onDischarge(strength * 0.82, THREE.MathUtils.clamp(azimX, -0.85, 0.85), true);
  }

  private fireSpriteDischarge(strength: number): void {
    this.dischargeAge = 0;
    this.dischargePeakStrength = strength;
    this.activeFlashAge = 0;
    this.activeFlashStrength = strength * 0.26;
    this.activeFlashDoublePulse = false;
    this.activeSpriteAge = 0;
    this.activeSpriteStrength = Math.min(1.18, strength * 1.12);

    // Frame user-triggered Red Sprite erupting cleanly into the upper mesosphere behind the monolith
    const slightOffset = (Math.random() - 0.5) * 0.18;
    this.state.flashDir.set(slightOffset, 0.15, -1.0).normalize();
    this.state.spriteDir.set(slightOffset * 0.45, 0.36, -1.0).normalize();

    this.nextEventTimer = 4.2 + Math.random() * 3.5;
    this.audioBridge?.onDischarge(strength, slightOffset, true);
  }
}
