import * as THREE from 'three';

export type LensMode = 'IDLE_ORBIT' | 'DRAGGING' | 'FREE_FLING' | 'INVITE';

export interface RicochetEvent {
  localNormal: THREE.Vector3;
  impactSpeed: number;
  normX: number;
}

const MAX_FLING_SPEED = 16.0;
const AIR_DRAG = 1.42;
const WALL_RESTITUTION = 0.74;
const EQUILIBRIUM_OMEGA = 2.6;
const INVITE_OMEGA = 6.2;
const TILT_OMEGA = 9.0;
const PULSE_LIFETIME = 2.4;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rubberband(overshoot: number, dimension: number, c = 0.55): number {
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot));
}

function stepCriticallyDamped(
  x: number,
  v: number,
  target: number,
  omega: number,
  dt: number,
): [number, number] {
  const dx = x - target;
  const e = Math.exp(-omega * dt);
  const nextX = target + (dx + (v + omega * dx) * dt) * e;
  const nextV = (v - (v + omega * dx) * omega * dt) * e;
  return [nextX, nextV];
}

export class LensPhysics {
  readonly pos = new THREE.Vector2(0, 0);
  readonly vel = new THREE.Vector2(0, 0);
  readonly rot = new THREE.Vector2(0, 0);
  private readonly rotVel = new THREE.Vector2(0, 0);

  readonly pulses: THREE.Vector4[] = [
    new THREE.Vector4(0, 0, 1, -1),
    new THREE.Vector4(0, 0, 1, -1),
    new THREE.Vector4(0, 0, 1, -1),
    new THREE.Vector4(0, 0, 1, -1),
  ];
  readonly pulseAmps: number[] = [0, 0, 0, 0];
  private nextPulseSlot = 0;

  mode: LensMode = 'IDLE_ORBIT';
  smoothSpeed = 0;
  kineticEnergy = 0;
  pressSquash = 0;
  hoverScale = 1;

  worldW = 8.02;
  worldH = 5.01;
  baseScale = 1.08;
  boundX = 2.6;
  boundY = 1.4;

  reducedMotion = false;
  isHovered = false;

  private grabOffset = new THREE.Vector2(0, 0);
  private dragPrevPos = new THREE.Vector2(0, 0);
  private dragVelocity = new THREE.Vector2(0, 0);
  private pointerWorld = new THREE.Vector2(0, 0);
  private pointerActive = false;
  private isFinePointer = true;
  private flingElapsed = 0;
  private inviteTarget = new THREE.Vector2(0, 0);
  private inviteElapsed = 0;
  private pressTarget = 0;
  private orbitPhase = 0.65;

  onRicochet?: (event: RicochetEvent) => void;

  configureViewport(worldW: number, worldH: number, aspect: number, isFinePointer: boolean): void {
    this.worldW = worldW;
    this.worldH = worldH;
    this.isFinePointer = isFinePointer;

    if (aspect < 0.85) {
      this.baseScale = clamp(worldW * 0.178, 0.38, 0.5);
    } else {
      this.baseScale = clamp(worldW * 0.145, 0.92, 1.24);
    }

    const halfLensX = 1.36 * this.baseScale;
    const halfLensY = 0.94 * this.baseScale;
    const chromePadX = worldW * (aspect < 0.85 ? 0.05 : 0.055);
    const chromePadY = worldH * (aspect < 0.85 ? 0.145 : 0.115);

    this.boundX = Math.max(0.22, worldW * 0.5 - halfLensX * 1.06 - chromePadX * 0.6);
    this.boundY = Math.max(0.25, worldH * 0.5 - halfLensY * 1.08 - chromePadY * 0.75);

    this.pos.x = clamp(this.pos.x, -this.boundX, this.boundX);
    this.pos.y = clamp(this.pos.y, -this.boundY, this.boundY);
  }

  getNormalizedX(): number {
    return this.boundX > 0.01 ? clamp(this.pos.x / this.boundX, -1, 1) : 0;
  }

  getOrbitPoint(time: number): [number, number] {
    if (this.reducedMotion) {
      return [0, 0];
    }
    const isPortrait = this.worldW < this.worldH;
    let ox = this.worldW * (isPortrait ? 0.15 : 0.17) * Math.sin(time * 0.42);
    let oy = (isPortrait ? this.worldW * 0.028 : this.worldH * 0.058) * Math.sin(time * 0.84);

    if (this.isFinePointer && this.pointerActive) {
      ox += (clamp(this.pointerWorld.x, -this.boundX, this.boundX) - ox) * 0.22;
      oy += (clamp(this.pointerWorld.y, -this.boundY, this.boundY) - oy) * 0.22;
    }

    return [clamp(ox, -this.boundX * 0.88, this.boundX * 0.88), clamp(oy, -this.boundY * 0.88, this.boundY * 0.88)];
  }

  hitTest(worldX: number, worldY: number, isCoarse: boolean): boolean {
    const expand = isCoarse ? 1.22 : 1.04;
    const rx = 1.36 * this.baseScale * this.hoverScale * expand;
    const ry = 0.94 * this.baseScale * this.hoverScale * expand;
    const dx = (worldX - this.pos.x) / rx;
    const dy = (worldY - this.pos.y) / ry;
    return dx * dx + dy * dy <= 1.0;
  }

  setPointerHover(worldX: number, worldY: number, active: boolean, isCoarse: boolean): boolean {
    this.pointerWorld.set(worldX, worldY);
    this.pointerActive = active;
    this.isHovered = active && this.hitTest(worldX, worldY, isCoarse);
    return this.isHovered;
  }

  beginDrag(pointerWorldX: number, pointerWorldY: number): void {
    this.mode = 'DRAGGING';
    this.grabOffset.set(this.pos.x - pointerWorldX, this.pos.y - pointerWorldY);
    this.dragPrevPos.copy(this.pos);
    this.dragVelocity.set(0, 0);
    this.vel.set(0, 0);
    this.pressTarget = 1;
  }

  moveDrag(pointerWorldX: number, pointerWorldY: number, dt: number): void {
    if (this.mode !== 'DRAGGING') return;
    const rawX = pointerWorldX + this.grabOffset.x;
    const rawY = pointerWorldY + this.grabOffset.y;

    const clampedX =
      Math.abs(rawX) > this.boundX
        ? Math.sign(rawX) * (this.boundX + rubberband(Math.abs(rawX) - this.boundX, this.worldW * 0.35))
        : rawX;
    const clampedY =
      Math.abs(rawY) > this.boundY
        ? Math.sign(rawY) * (this.boundY + rubberband(Math.abs(rawY) - this.boundY, this.worldH * 0.35))
        : rawY;

    this.dragPrevPos.copy(this.pos);
    this.pos.set(clampedX, clampedY);

    if (dt > 0.001) {
      const instVx = clamp((this.pos.x - this.dragPrevPos.x) / dt, -MAX_FLING_SPEED, MAX_FLING_SPEED);
      const instVy = clamp((this.pos.y - this.dragPrevPos.y) / dt, -MAX_FLING_SPEED, MAX_FLING_SPEED);
      this.dragVelocity.x += (instVx - this.dragVelocity.x) * 0.45;
      this.dragVelocity.y += (instVy - this.dragVelocity.y) * 0.45;
    }
  }

  endDrag(releaseVx: number, releaseVy: number, isTap: boolean, tapWorldX: number, tapWorldY: number): void {
    this.pressTarget = 0;

    if (isTap) {
      this.triggerTapPulse(tapWorldX, tapWorldY);
      return;
    }

    if (this.reducedMotion) {
      this.mode = 'INVITE';
      this.inviteTarget.set(clamp(this.pos.x, -this.boundX, this.boundX), clamp(this.pos.y, -this.boundY, this.boundY));
      this.inviteElapsed = 0;
      this.vel.set(0, 0);
      return;
    }

    const speed = Math.hypot(releaseVx, releaseVy);
    const scale = speed > MAX_FLING_SPEED ? MAX_FLING_SPEED / speed : 1;
    this.vel.set(releaseVx * scale, releaseVy * scale);
    this.mode = 'FREE_FLING';
    this.flingElapsed = 0;
  }

  triggerTapPulse(worldX: number, worldY: number): void {
    const rx = Math.max(0.01, 1.36 * this.baseScale);
    const ry = Math.max(0.01, 0.94 * this.baseScale);
    const lx = clamp((worldX - this.pos.x) / rx, -0.92, 0.92);
    const ly = clamp((worldY - this.pos.y) / ry, -0.92, 0.92);
    const lz = Math.sqrt(Math.max(0.08, 1 - lx * lx - ly * ly));

    this.spawnPulse(lx, ly, lz, this.worldW < this.worldH ? 0.65 : 0.92);

    if (!this.reducedMotion) {
      const kickLen = Math.hypot(lx, ly);
      if (kickLen > 0.08) {
        this.vel.x += (-lx / kickLen) * 0.9;
        this.vel.y += (-ly / kickLen) * 0.9;
      } else {
        this.vel.x += (Math.random() - 0.5) * 0.4;
        this.vel.y += 0.35;
      }
      this.mode = 'FREE_FLING';
      this.flingElapsed = 1.5;
    } else {
      this.mode = 'IDLE_ORBIT';
    }
  }

  triggerCenterPulse(amplitude = 1.0): void {
    this.spawnPulse(0, 0, 1, amplitude);
  }

  inviteToPoint(worldX: number, worldY: number): void {
    this.inviteTarget.set(clamp(worldX, -this.boundX, this.boundX), clamp(worldY, -this.boundY, this.boundY));
    this.inviteElapsed = 0;
    this.mode = 'INVITE';

    const dx = this.inviteTarget.x - this.pos.x;
    const dy = this.inviteTarget.y - this.pos.y;
    const len = Math.hypot(dx, dy);
    if (len > 0.05) {
      this.spawnPulse((dx / len) * 0.65, (dy / len) * 0.65, 0.76, 0.65);
    } else {
      this.spawnPulse(0, 0, 1, 0.65);
    }
  }

  applyImpulse(vx: number, vy: number): void {
    if (this.reducedMotion) {
      const nextX = clamp(this.pos.x + Math.sign(vx) * 0.45, -this.boundX, this.boundX);
      const nextY = clamp(this.pos.y + Math.sign(vy) * 0.35, -this.boundY, this.boundY);
      this.inviteToPoint(nextX, nextY);
      return;
    }

    this.vel.x = clamp(this.vel.x + vx, -MAX_FLING_SPEED, MAX_FLING_SPEED);
    this.vel.y = clamp(this.vel.y + vy, -MAX_FLING_SPEED, MAX_FLING_SPEED);
    this.mode = 'FREE_FLING';
    this.flingElapsed = 0;

    const len = Math.hypot(vx, vy) || 1;
    this.spawnPulse((-vx / len) * 0.7, (-vy / len) * 0.7, 0.7, 0.75);
  }

  recenter(): void {
    this.inviteTarget.set(0, 0);
    this.inviteElapsed = 0;
    this.mode = 'INVITE';
    this.spawnPulse(0, 0, 1, 0.5);
  }

  spawnPulse(lx: number, ly: number, lz: number, amplitude: number): void {
    const len = Math.hypot(lx, ly, lz) || 1;
    const slot = this.nextPulseSlot;
    this.nextPulseSlot = (this.nextPulseSlot + 1) % 4;
    this.pulses[slot].set(lx / len, ly / len, lz / len, 0);
    this.pulseAmps[slot] = clamp(amplitude, 0.15, 1.0);
  }

  update(dt: number): void {
    const safeDt = Math.min(dt, 0.05);
    this.orbitPhase += safeDt;

    // Advance 4-slot optical ripple ring buffer
    let pulseEnergy = 0;
    for (let i = 0; i < 4; i++) {
      const age = this.pulses[i].w;
      if (age >= 0) {
        const nextAge = age + safeDt;
        if (nextAge >= PULSE_LIFETIME) {
          this.pulses[i].w = -1;
          this.pulseAmps[i] = 0;
        } else {
          this.pulses[i].w = nextAge;
          pulseEnergy += Math.exp(-nextAge * 2.4) * this.pulseAmps[i];
        }
      }
    }

    if (this.mode === 'DRAGGING') {
      this.dragVelocity.multiplyScalar(Math.exp(-12 * safeDt));
      this.vel.copy(this.dragVelocity);
    } else if (this.mode === 'FREE_FLING') {
      this.flingElapsed += safeDt;
      const dragFactor = Math.exp(-AIR_DRAG * safeDt);
      this.vel.multiplyScalar(dragFactor);
      this.pos.x += this.vel.x * safeDt;
      this.pos.y += this.vel.y * safeDt;

      // Elastic wall ricochet
      if (Math.abs(this.pos.x) > this.boundX) {
        const sign = Math.sign(this.pos.x);
        const impactSpeed = Math.abs(this.vel.x);
        this.pos.x = sign * this.boundX;
        this.vel.x = -this.vel.x * WALL_RESTITUTION;
        if (impactSpeed > 0.6) {
          const amp = clamp(impactSpeed / 11.5, 0.2, 0.62);
          this.spawnPulse(sign * 0.70, 0, 0.71, amp);
          this.onRicochet?.({
            localNormal: new THREE.Vector3(sign, 0, 0),
            impactSpeed,
            normX: sign,
          });
        }
      }
      if (Math.abs(this.pos.y) > this.boundY) {
        const sign = Math.sign(this.pos.y);
        const impactSpeed = Math.abs(this.vel.y);
        this.pos.y = sign * this.boundY;
        this.vel.y = -this.vel.y * WALL_RESTITUTION;
        if (impactSpeed > 0.6) {
          const amp = clamp(impactSpeed / 11.5, 0.2, 0.62);
          this.spawnPulse(0, sign * 0.70, 0.71, amp);
          this.onRicochet?.({
            localNormal: new THREE.Vector3(0, sign, 0),
            impactSpeed,
            normX: this.getNormalizedX(),
          });
        }
      }

      const speed = this.vel.length();
      if (speed < 0.55 || this.flingElapsed > 2.4) {
        this.mode = 'IDLE_ORBIT';
      }
    } else if (this.mode === 'INVITE') {
      this.inviteElapsed += safeDt;
      const omega = this.reducedMotion ? 9.5 : INVITE_OMEGA;
      const [nx, nvx] = stepCriticallyDamped(this.pos.x, this.vel.x, this.inviteTarget.x, omega, safeDt);
      const [ny, nvy] = stepCriticallyDamped(this.pos.y, this.vel.y, this.inviteTarget.y, omega, safeDt);
      this.pos.set(nx, ny);
      this.vel.set(nvx, nvy);

      const dist = this.pos.distanceTo(this.inviteTarget);
      if (dist < 0.025 && this.vel.length() < 0.08 && this.inviteElapsed > 0.65) {
        if (!this.reducedMotion) {
          this.mode = 'IDLE_ORBIT';
        }
      }
    } else {
      const [ox, oy] = this.getOrbitPoint(this.orbitPhase);
      const [nx, nvx] = stepCriticallyDamped(this.pos.x, this.vel.x, ox, EQUILIBRIUM_OMEGA, safeDt);
      const [ny, nvy] = stepCriticallyDamped(this.pos.y, this.vel.y, oy, EQUILIBRIUM_OMEGA, safeDt);
      this.pos.set(nx, ny);
      this.vel.set(nvx, nvy);
    }

    // Smooth press squash & hover scale
    const pressLerp = 1 - Math.exp(-18 * safeDt);
    this.pressSquash += (this.pressTarget - this.pressSquash) * pressLerp;

    const targetScale = this.mode === 'DRAGGING' ? 1.02 : this.isHovered && this.isFinePointer ? 1.03 : 1.0;
    const scaleLerp = 1 - Math.exp(-11 * safeDt);
    this.hoverScale += (targetScale - this.hoverScale) * scaleLerp;

    // Tactile angular tilt: combines velocity lean + desktop magnetic gaze
    let targetRotX = 0;
    let targetRotY = 0;
    if (!this.reducedMotion) {
      if (this.isFinePointer && this.pointerActive && this.mode !== 'FREE_FLING') {
        const dx = this.pointerWorld.x - this.pos.x;
        const dy = this.pointerWorld.y - this.pos.y;
        targetRotY += clamp(dx * 0.14, -0.24, 0.24);
        targetRotX += clamp(-dy * 0.14, -0.22, 0.22);
      }
      targetRotY += clamp(this.vel.x * 0.032, -0.22, 0.22);
      targetRotX += clamp(-this.vel.y * 0.032, -0.2, 0.2);
    }

    const [rx, rvx] = stepCriticallyDamped(this.rot.x, this.rotVel.x, targetRotX, TILT_OMEGA, safeDt);
    const [ry, rvy] = stepCriticallyDamped(this.rot.y, this.rotVel.y, targetRotY, TILT_OMEGA, safeDt);
    this.rot.set(rx, ry);
    this.rotVel.set(rvx, rvy);

    // Smooth speed & kinetic energy (gates crimson dispersion)
    const rawSpeed = this.vel.length();
    const speedLerp = 1 - Math.exp(-(rawSpeed > this.smoothSpeed ? 14 : 6.5) * safeDt);
    this.smoothSpeed += (rawSpeed - this.smoothSpeed) * speedLerp;

    const rawKinetic = clamp(this.smoothSpeed * 0.22 + pulseEnergy * 0.9, 0, 1) * (this.reducedMotion ? 0.25 : 1);
    const kinLerp = 1 - Math.exp(-10 * safeDt);
    this.kineticEnergy += (rawKinetic - this.kineticEnergy) * kinLerp;
  }
}
