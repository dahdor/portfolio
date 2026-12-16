import * as THREE from 'three';
import type { MonolithInteraction, MonolithState } from '../world/MonolithField';
import type { InputManager } from './InputManager';

export type ControlMode = 'auto' | 'steer';

const STIFFNESS = 29.0;
const DAMPING = 9.4;
const CRUISE_SPEED = 46.0;
const BOOST_SPEED = 84.0;
const HANDOFF_DURATION = 0.26;
const IDLE_AUTO_RESUME_MS = 18000;

export class FlightPhysics {
  public readonly pos = new THREE.Vector3(0, 2.85, 0);
  public readonly vel = new THREE.Vector3(0, 0, 0);
  public readonly target = new THREE.Vector2(0, 2.85);

  public roll = 0;
  public pitch = 0;
  public yaw = 0;
  public worldSpeed = CRUISE_SPEED;
  public displayKmh = 248;
  public boostFactor = 0;
  public grazePulse = 0;
  public mode: ControlMode = 'auto';

  private readonly handoffOrigin = new THREE.Vector2(0, 2.85);
  private handoffT = 1;
  private deflectionDip = 0;
  private prevBoost = 0;
  private reducedMotion = false;

  public minX = -7.2;
  public maxX = 7.2;
  private minY = 1.05;
  private maxY = 6.2;

  public setAspect(aspect: number): void {
    if (aspect < 1.0) {
      this.minX = -4.2;
      this.maxX = 4.2;
      this.minY = 1.35;
      this.maxY = 6.6;
    } else {
      this.minX = -7.2;
      this.maxX = 7.2;
      this.minY = 1.05;
      this.maxY = 6.2;
    }
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  public setMode(next: ControlMode, input: InputManager): boolean {
    if (this.mode === next) return false;
    this.mode = next;
    this.handoffOrigin.copy(this.target);
    this.handoffT = 0;

    if (next === 'steer') {
      const normX = THREE.MathUtils.clamp(this.pos.x / this.maxX, -1, 1);
      const midY = (this.minY + this.maxY) * 0.5;
      const spanY = (this.maxY - this.minY) * 0.5;
      const normY = THREE.MathUtils.clamp((this.pos.y - midY) / spanY, -1, 1);
      if (input.usingKeyboard) {
        input.syncTargetFromNorm(normX, normY);
      }
    } else {
      input.resetPointerGate();
    }
    return true;
  }

  public applyMonolithInteraction(interaction: MonolithInteraction): void {
    if (interaction.grazed) {
      this.grazePulse = 1.0;
    }

    if (interaction.deflected) {
      this.vel.x += interaction.deflectPushX;
      this.vel.y += interaction.deflectPushY;
      if (interaction.clampX !== null) {
        this.pos.x = THREE.MathUtils.clamp(interaction.clampX, this.minX, this.maxX);
      }
      this.deflectionDip = 1.0;
    }
  }

  public update(
    rawDt: number,
    time: number,
    monoliths: readonly MonolithState[],
    input: InputManager,
    onModeAutoChanged?: (mode: ControlMode) => void
  ): void {
    const dt = Math.min(rawDt, 0.05);
    const nowMs = performance.now();

    if (
      this.mode === 'steer' &&
      !input.isBoosting &&
      nowMs - input.lastActivityMs > IDLE_AUTO_RESUME_MS
    ) {
      if (this.setMode('auto', input) && onModeAutoChanged) {
        onModeAutoChanged('auto');
      }
    }

    const boostGoal = !this.reducedMotion && input.isBoosting ? 1.0 : 0.0;
    const boostTau = boostGoal > this.boostFactor ? 0.14 : 0.28;
    const boostAlpha = 1 - Math.exp(-dt / boostTau);
    this.prevBoost = this.boostFactor;
    this.boostFactor += (boostGoal - this.boostFactor) * boostAlpha;
    const boostDerivative = dt > 0 ? (this.boostFactor - this.prevBoost) / dt : 0;

    this.grazePulse = Math.max(0, this.grazePulse - dt * (this.reducedMotion ? 0.85 : 2.0));
    this.deflectionDip = Math.max(0, this.deflectionDip - dt / 0.38);

    let desiredX: number;
    let desiredY: number;

    if (this.mode === 'auto') {
      const autoTarget = this.computeAutopilotTarget(time, monoliths);
      desiredX = autoTarget.x;
      desiredY = autoTarget.y;
    } else {
      if (input.usingKeyboard) {
        const rateX = 9.5 / Math.max(1, this.maxX);
        const rateY = 8.0 / Math.max(1, (this.maxY - this.minY) * 0.5);
        input.syncTargetFromNorm(
          input.targetNormX + input.keyAxisX * rateX * dt,
          input.targetNormY + input.keyAxisY * rateY * dt
        );
      }

      const midY = (this.minY + this.maxY) * 0.5;
      const spanY = (this.maxY - this.minY) * 0.5;
      desiredX = input.targetNormX * this.maxX;
      desiredY = midY + input.targetNormY * spanY;
    }

    if (this.handoffT < 1) {
      this.handoffT = Math.min(1, this.handoffT + dt / HANDOFF_DURATION);
      const ease = 1 - Math.pow(1 - this.handoffT, 3);
      this.target.x = THREE.MathUtils.lerp(this.handoffOrigin.x, desiredX, ease);
      this.target.y = THREE.MathUtils.lerp(this.handoffOrigin.y, desiredY, ease);
    } else {
      this.target.x = desiredX;
      this.target.y = desiredY;
    }

    const currentAccelX = -this.pos.x * 0.42;
    const stiffScale = this.reducedMotion ? 0.45 : 1.0;
    const dampScale = this.reducedMotion ? 0.85 : 1.0;

    const ax = (this.target.x - this.pos.x) * STIFFNESS * stiffScale - this.vel.x * DAMPING * dampScale + currentAccelX;
    const ay = (this.target.y - this.pos.y) * STIFFNESS * stiffScale - this.vel.y * DAMPING * dampScale;

    this.vel.x += ax * dt;
    this.vel.y += ay * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;

    if (this.pos.x < this.minX) {
      this.pos.x = this.minX;
      if (this.vel.x < 0) this.vel.x *= -0.2;
    } else if (this.pos.x > this.maxX) {
      this.pos.x = this.maxX;
      if (this.vel.x > 0) this.vel.x *= -0.2;
    }

    if (this.pos.y < this.minY) {
      this.pos.y = this.minY;
      if (this.vel.y < 0) this.vel.y *= -0.2;
    } else if (this.pos.y > this.maxY) {
      this.pos.y = this.maxY;
      if (this.vel.y > 0) this.vel.y *= -0.2;
    }

    const targetRoll = THREE.MathUtils.clamp(
      -this.vel.x * 0.068 - (this.target.x - this.pos.x) * 0.042,
      -0.78,
      0.78
    );
    const targetPitch = THREE.MathUtils.clamp(
      this.vel.y * 0.044 + boostDerivative * 0.05,
      -0.32,
      0.32
    );
    const targetYaw = THREE.MathUtils.clamp(-this.vel.x * 0.016, -0.2, 0.2);

    const attAlpha = 1 - Math.exp(-14.0 * dt);
    this.roll += (targetRoll - this.roll) * attAlpha;
    this.pitch += (targetPitch - this.pitch) * attAlpha;
    this.yaw += (targetYaw - this.yaw) * attAlpha;

    const baseForward = THREE.MathUtils.lerp(CRUISE_SPEED, BOOST_SPEED, this.boostFactor);
    const dipMul = 1.0 - this.deflectionDip * 0.16;
    const motionScale = this.reducedMotion ? 0.16 : 1.0;
    this.worldSpeed = baseForward * dipMul * motionScale;

    const speedMetric = this.worldSpeed * 5.2 + Math.abs(this.vel.x) * 1.45;
    const targetKmh = this.reducedMotion
      ? Math.max(32, speedMetric)
      : Math.max(198, speedMetric);
    this.displayKmh += (targetKmh - this.displayKmh) * (1 - Math.exp(-10 * dt));
  }

  private computeAutopilotTarget(
    time: number,
    monoliths: readonly MonolithState[]
  ): { x: number; y: number } {
    const tempo = this.reducedMotion ? 0.28 : 1.0;
    const lateralAmp = Math.min(2.8, this.maxX * 0.56);
    let tx = Math.sin(time * 0.48 * tempo) * lateralAmp;
    let ty = 2.85 + Math.cos(time * 0.34 * tempo) * 0.95;

    // Precision motorsport lookahead: scales with Boost speed so wingtips stay cleanly inside the graze corridor
    let repelX = 0;
    let repelY = 0;
    const lookaheadZ = -68 - this.boostFactor * 36;
    const repelGain = 6.2 + this.boostFactor * 3.0;

    for (let i = 0; i < monoliths.length; i++) {
      const m = monoliths[i];
      if (m.z < lookaheadZ || m.z > 1.2) continue;

      const hw = m.w * 0.5;
      const dx = this.pos.x - m.x;
      const absDx = Math.abs(dx);
      const safeDist = hw + 1.90 + this.boostFactor * 0.22;
      const influence = safeDist + 1.35;

      if (absDx < influence && this.pos.y < m.h + 1.0) {
        const zWeight = THREE.MathUtils.smoothstep(m.z, lookaheadZ, -10);
        const proximity = Math.max(0, 1 - absDx / influence);
        const pushDir =
          Math.abs(dx) < 0.24
            ? m.x >= 0
              ? -1
              : 1
            : Math.sign(dx);

        repelX += pushDir * proximity * proximity * zWeight * repelGain;

        if (m.h < 4.8 && absDx < hw + 1.55) {
          repelY += proximity * zWeight * 2.2;
        }
      }
    }

    tx = THREE.MathUtils.clamp(tx + repelX, this.minX * 0.85, this.maxX * 0.85);
    ty = THREE.MathUtils.clamp(ty + repelY, this.minY + 0.35, this.maxY - 0.5);
    return { x: tx, y: ty };
  }
}
