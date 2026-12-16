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
  private readonly evasionSides = new Map<MonolithState, number>();
  private readonly activeIndices: number[] = [];
  private handoffT = 1;
  private deflectionDip = 0;
  private prevBoost = 0;
  private reducedMotion = false;

  public minX = -7.2;
  public maxX = 7.2;
  private minY = 1.05;
  private maxY = 5.1;

  public setAspect(aspect: number): void {
    if (aspect < 1.0) {
      this.minX = -4.2;
      this.maxX = 4.2;
      this.minY = 1.35;
      this.maxY = 4.6;
    } else {
      this.minX = -7.2;
      this.maxX = 7.2;
      this.minY = 1.05;
      this.maxY = 5.1;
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
      if (
        interaction.deflectPushX !== 0 &&
        Math.sign(this.vel.x) !== Math.sign(interaction.deflectPushX)
      ) {
        this.vel.x *= 0.2;
      }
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

    for (const m of this.evasionSides.keys()) {
      if (m.z > 2.6 || m.z < -72) {
        this.evasionSides.delete(m);
      }
    }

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

    const boundaryAccelX = this.applyBoundaryLayerTarget(dt, monoliths);

    const currentAccelX = -this.pos.x * 0.42;
    const stiffScale = this.reducedMotion ? 0.45 : 1.0;
    const dampScale = this.reducedMotion ? 0.85 : 1.0;

    const ax =
      (this.target.x - this.pos.x) * STIFFNESS * stiffScale -
      this.vel.x * DAMPING * dampScale +
      currentAccelX +
      boundaryAccelX;
    const ay = (this.target.y - this.pos.y) * STIFFNESS * stiffScale - this.vel.y * DAMPING * dampScale;

    this.vel.x += ax * dt;
    this.vel.y += ay * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;

    this.enforceBoundaryLayerEnvelope(dt, monoliths);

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

  private collectSortedMonoliths(
    monoliths: readonly MonolithState[],
    minNextZ: number,
    maxZ: number,
    stepDz: number
  ): number {
    const out = this.activeIndices;
    out.length = 0;

    for (let i = 0; i < monoliths.length; i++) {
      const m = monoliths[i];
      if (m.z + stepDz < minNextZ || m.z > maxZ) continue;
      out.push(i);
    }

    for (let i = 1; i < out.length; i++) {
      const idx = out[i];
      const z = monoliths[idx].z;
      let j = i - 1;
      while (j >= 0 && monoliths[out[j]].z > z) {
        out[j + 1] = out[j];
        j -= 1;
      }
      out[j + 1] = idx;
    }

    return out.length;
  }

  private chooseBoundarySide(m: MonolithState, clearanceX: number, nextZ: number): number {
    const rightFits = m.x + clearanceX <= this.maxX - 0.05;
    const leftFits = m.x - clearanceX >= this.minX + 0.05;

    if (!rightFits && leftFits) {
      this.evasionSides.set(m, -1);
      return -1;
    }
    if (!leftFits && rightFits) {
      this.evasionSides.set(m, 1);
      return 1;
    }

    const locked = this.evasionSides.get(m);
    if (locked !== undefined) {
      return locked;
    }

    const dx = this.pos.x - m.x;
    const side = Math.abs(dx) > 0.16 ? Math.sign(dx) : m.x >= 0 ? -1 : 1;

    if (nextZ > -28.0 - this.boostFactor * 14.0) {
      this.evasionSides.set(m, side);
    }
    return side;
  }

  private applyBoundaryLayerTarget(
    dt: number,
    monoliths: readonly MonolithState[]
  ): number {
    const stepDz = this.worldSpeed * 0.92 * dt;
    const approachZ = -38.0 - this.boostFactor * 22.0;
    const hardClampZ = -28.0 - this.boostFactor * 16.0;
    const count = this.collectSortedMonoliths(monoliths, approachZ, 2.4, stepDz);
    let boundaryAccelX = 0;

    for (let k = 0; k < count; k++) {
      const m = monoliths[this.activeIndices[k]];
      const nextZ = m.z + stepDz;
      if (this.pos.y > m.h + 0.85 && this.target.y > m.h + 0.85) continue;

      const hw = m.w * 0.5;
      const cushionX = hw + 2.05 + this.boostFactor * 0.28;
      const pushDir = this.chooseBoundarySide(m, cushionX, nextZ);

      const targetSigned = pushDir * (this.target.x - m.x);
      if (targetSigned < cushionX) {
        const safeTargetX = THREE.MathUtils.clamp(
          m.x + pushDir * cushionX,
          this.minX,
          this.maxX
        );
        if (nextZ >= hardClampZ) {
          this.target.x = safeTargetX;
        } else {
          const entryT = THREE.MathUtils.smoothstep(nextZ, approachZ, hardClampZ);
          this.target.x = THREE.MathUtils.lerp(this.target.x, safeTargetX, entryT);
        }
      }

      const posSigned = pushDir * (this.pos.x - m.x);
      const predSigned = pushDir * (this.pos.x + this.vel.x * 0.14 - m.x);
      if (posSigned < cushionX || predSigned < cushionX) {
        const nearPen = Math.min(
          1.35,
          Math.max(
            Math.max(0, 1 - posSigned / cushionX),
            Math.max(0, 1 - predSigned / cushionX) * 0.85
          )
        );
        const zClose =
          THREE.MathUtils.smoothstep(nextZ, approachZ * 0.82, -5.0) *
          (1.0 - THREE.MathUtils.smoothstep(2.05, 2.4, m.z));
        if (this.vel.x * pushDir < 0) {
          this.vel.x *= 1 - Math.min(0.75, zClose * nearPen * 12.0 * dt);
        }
        boundaryAccelX +=
          pushDir * (24.0 + 38.0 * nearPen + this.boostFactor * 22.0) * zClose * nearPen;
      }
    }

    return boundaryAccelX;
  }

  private enforceBoundaryLayerEnvelope(
    dt: number,
    monoliths: readonly MonolithState[]
  ): void {
    const stepDz = this.worldSpeed * 0.92 * dt;
    const rampStartZ = -11.5 - this.boostFactor * 5.0;
    const rampFullZ = -3.8 - this.boostFactor * 1.4;
    const count = this.collectSortedMonoliths(monoliths, rampStartZ, 2.4, stepDz);

    for (let k = 0; k < count; k++) {
      const m = monoliths[this.activeIndices[k]];
      if (this.pos.y > m.h + 0.55) continue;

      const nextZ = m.z + stepDz;
      const hw = m.w * 0.5;
      const fullSafeX = hw + 1.68 + this.boostFactor * 0.16;
      const rampT = THREE.MathUtils.smoothstep(nextZ, rampStartZ, rampFullZ);
      const exitT = 1.0 - THREE.MathUtils.smoothstep(2.15, 2.4, m.z);
      const requiredSafeX = fullSafeX * rampT * exitT;
      if (requiredSafeX <= 0.001) continue;

      const pushDir = this.chooseBoundarySide(m, fullSafeX, nextZ);
      const signedDist = pushDir * (this.pos.x - m.x);
      if (signedDist < requiredSafeX) {
        const boundaryX = THREE.MathUtils.clamp(
          m.x + pushDir * requiredSafeX,
          this.minX,
          this.maxX
        );
        if (rampT >= 0.85 && exitT >= 0.99) {
          this.pos.x = boundaryX;
        } else {
          const blend = Math.min(1, rampT * 1.25 + dt * 15.0);
          this.pos.x = THREE.MathUtils.lerp(this.pos.x, boundaryX, blend);
        }
        if (this.vel.x * pushDir < 0) {
          this.vel.x *= Math.max(0, 1 - rampT * 0.88);
        }
      }
    }
  }

  private computeAutopilotTarget(
    time: number,
    monoliths: readonly MonolithState[]
  ): { x: number; y: number } {
    const tempo = this.reducedMotion ? 0.28 : 1.0;
    const lateralAmp = Math.min(2.8, this.maxX * 0.56);
    let tx = Math.sin(time * 0.48 * tempo) * lateralAmp;
    let ty = 2.85 + Math.cos(time * 0.34 * tempo) * 0.82;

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
      const safeDist = hw + 2.05 + this.boostFactor * 0.28;
      const influence = safeDist + 1.45;

      if (absDx < influence && this.pos.y < m.h + 1.0) {
        const zWeight = THREE.MathUtils.smoothstep(m.z, lookaheadZ, -12);
        const proximity = Math.max(0, 1 - absDx / influence);
        const pushDir = this.chooseBoundarySide(m, safeDist, m.z);

        repelX += pushDir * proximity * proximity * zWeight * repelGain;

        if (m.h < 4.5 && absDx < hw + 1.55) {
          repelY += proximity * zWeight * 1.6;
        }
      }
    }

    tx = THREE.MathUtils.clamp(tx + repelX, this.minX * 0.94, this.maxX * 0.94);
    ty = THREE.MathUtils.clamp(ty + repelY, this.minY + 0.35, this.maxY - 0.35);

    const approachZ = -38.0 - this.boostFactor * 22.0;
    const hardClampZ = -28.0 - this.boostFactor * 16.0;
    const count = this.collectSortedMonoliths(monoliths, approachZ, 2.4, 0);
    for (let k = 0; k < count; k++) {
      const m = monoliths[this.activeIndices[k]];
      if (ty > m.h + 0.85 && this.pos.y > m.h + 0.85) continue;

      const cushionX = m.w * 0.5 + 2.05 + this.boostFactor * 0.28;
      const pushDir = this.chooseBoundarySide(m, cushionX, m.z);
      if (pushDir * (tx - m.x) < cushionX) {
        const safeX = THREE.MathUtils.clamp(
          m.x + pushDir * cushionX,
          this.minX * 0.96,
          this.maxX * 0.96
        );
        if (m.z >= hardClampZ) {
          tx = safeX;
        } else {
          const entryT = THREE.MathUtils.smoothstep(m.z, approachZ, hardClampZ);
          tx = THREE.MathUtils.lerp(tx, safeX, entryT);
        }
      }
    }

    return { x: tx, y: ty };
  }
}
