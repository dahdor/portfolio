import * as THREE from 'three';
import { D_CM, Y_CEIL, Y_CENTER, type RodLattice } from '../scene/rodLattice';

export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;
export const MAX_SUBSTEPS = 4;

const G_EFF = 6.8;
const DAMPING = 0.88;
const NEIGHBOR_COUPLING = 0.36;
const POINTER_SIGMA_SQ_2 = 2 * 0.42 * 0.42;
const POINTER_BRUSH_GAIN = 0.58;
const POINTER_PART_GAIN = 0.98;
const PART_TAU = 0.26;
const PART_CORRIDOR_SIGMA_SQ = 1.48 * 1.48;
const PART_GAIN = 5.4;
const PART_MAX_ANGLE = 0.36;
const CAM_KEEPOUT_RADIUS = 1.2;
const CAM_KEEPOUT_GAIN = 4.8;
const AIR_AMPLITUDE = 0.016;
const ANGLE_SOFT_LIMIT = 0.44;

export interface PointerRayInput {
  active: boolean;
  originX: number;
  originY: number;
  originZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  velX: number;
  velZ: number;
  speedNorm: number;
}

export interface StepOptions {
  partActive: boolean;
  reducedMotion: boolean;
  cameraX: number;
  cameraY: number;
  cameraZ: number;
  pointer: PointerRayInput;
}

export interface ChimeImpulse {
  rodIndex: number;
  rodX: number;
  rodLength: number;
  strength: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function softLimitAngle(angle: number, limit: number): number {
  const knee = limit * 0.78;
  const absA = Math.abs(angle);
  if (absA <= knee) return angle;
  const span = limit - knee;
  return Math.sign(angle) * (knee + span * Math.tanh((absA - knee) / span));
}

export class PendulumField {
  readonly lattice: RodLattice;
  readonly count: number;
  readonly lEff: Float32Array;
  readonly omega2: Float32Array;

  readonly thetaX: Float32Array;
  readonly thetaZ: Float32Array;
  readonly velX: Float32Array;
  readonly velZ: Float32Array;
  readonly swayEnergy: Float32Array;

  private readonly accX: Float32Array;
  private readonly accZ: Float32Array;
  private accumulator = 0;
  private elapsedTime = 0;
  private partEnvelope = 0;
  private lastStrongImpulse: ChimeImpulse | null = null;

  constructor(lattice: RodLattice) {
    this.lattice = lattice;
    this.count = lattice.count;
    this.lEff = new Float32Array(this.count);
    this.omega2 = new Float32Array(this.count);

    this.thetaX = new Float32Array(this.count);
    this.thetaZ = new Float32Array(this.count);
    this.velX = new Float32Array(this.count);
    this.velZ = new Float32Array(this.count);
    this.swayEnergy = new Float32Array(this.count);

    this.accX = new Float32Array(this.count);
    this.accZ = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      const L = lattice.length[i];
      const le = D_CM + (L * L) / (12 * D_CM);
      this.lEff[i] = le;
      this.omega2[i] = G_EFF / le;
    }
  }

  get partAmount(): number {
    return this.partEnvelope;
  }

  consumeChimeImpulse(): ChimeImpulse | null {
    const out = this.lastStrongImpulse;
    this.lastStrongImpulse = null;
    return out;
  }

  step(frameDt: number, options: StepOptions): number {
    const clampedDt = clamp(Number.isFinite(frameDt) ? frameDt : 0, 0, MAX_FRAME_DT);
    this.accumulator += clampedDt;

    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
      this.substep(FIXED_DT, options);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === MAX_SUBSTEPS && this.accumulator > FIXED_DT) {
      this.accumulator = FIXED_DT;
    }
    return steps;
  }

  private substep(dt: number, options: StepOptions): void {
    this.elapsedTime += dt;

    const targetPart = options.partActive ? 1 : 0;
    const partAlpha = 1 - Math.exp(-dt / PART_TAU);
    this.partEnvelope += (targetPart - this.partEnvelope) * partAlpha;

    const { count, lattice, omega2, thetaX, thetaZ, velX, velZ, accX, accZ, swayEnergy } = this;
    const { x: restX, z: restZ, yBot, yTop, neighbors, length: rodLen } = lattice;

    const ptr = options.pointer;
    const ptrActive = ptr.active;
    const ptrScale = options.reducedMotion ? 0.35 : 1.0;
    const ptrVelX = clamp(ptr.velX, -4.5, 4.5);
    const ptrVelZ = clamp(ptr.velZ, -4.5, 4.5);
    const ptrPartScale = 0.35 + 0.65 * clamp(ptr.speedNorm, 0, 1);
    const rayDenomXZ = ptr.dirX * ptr.dirX + ptr.dirZ * ptr.dirZ;
    const tSphereCenter = ptrActive
      ? -ptr.originX * ptr.dirX + (Y_CENTER - ptr.originY) * ptr.dirY - ptr.originZ * ptr.dirZ
      : 0;

    const airScale = options.reducedMotion ? 0 : AIR_AMPLITUDE;
    const tAir = this.elapsedTime * 0.42;
    const partEnv = this.partEnvelope;
    const camX = options.cameraX;
    const camZ = options.cameraZ;
    const camY = options.cameraY;
    const camKeepoutVertical = camY > 0.2 && camY < Y_CEIL + 0.5;

    const camDistXZ = Math.hypot(camX, camZ);
    let rightX = 1;
    let rightZ = 0;
    if (camDistXZ > 1e-4) {
      const fwdX = -camX / camDistXZ;
      const fwdZ = -camZ / camDistXZ;
      rightX = -fwdZ;
      rightZ = fwdX;
    }

    let peakImpulseDelta = 0;
    let peakImpulseIdx = -1;

    for (let i = 0; i < count; i++) {
      const tx = thetaX[i];
      const tz = thetaZ[i];
      const vx = velX[i];
      const vz = velZ[i];
      const w2 = omega2[i];

      let ax = -w2 * Math.sin(tx) - DAMPING * vx;
      let az = -w2 * Math.sin(tz) - DAMPING * vz;

      const rx0 = restX[i];
      const rz0 = restZ[i];
      const sLat = rx0 * rightX + rz0 * rightZ;
      const rodSidePos = sLat >= 0;

      // 4-neighbor aerodynamic wake coupling (attenuated across the open PART corridor)
      const nBase = i * 4;
      let sumNx = 0;
      let sumNz = 0;
      for (let k = 0; k < 4; k++) {
        const ni = neighbors[nBase + k];
        if (ni >= 0) {
          let wCouple = 1.0;
          if (partEnv > 1e-4) {
            const nSidePos = restX[ni] * rightX + restZ[ni] * rightZ >= 0;
            if (nSidePos !== rodSidePos) {
              wCouple = 1.0 - partEnv;
            }
          }
          sumNx += wCouple * (thetaX[ni] - tx);
          sumNz += wCouple * (thetaZ[ni] - tz);
        }
      }
      ax += NEIGHBOR_COUPLING * sumNx;
      az += NEIGHBOR_COUPLING * sumNz;

      // Ambient gallery breathing (strictly 0 under reduced motion)
      if (airScale > 0) {
        const phase = tAir + 0.65 * rx0 + 0.45 * rz0;
        ax += airScale * Math.sin(phase);
        az += airScale * 0.65 * Math.cos(phase * 0.87 + 1.1);
      }

      // Camera-aligned bilateral PART corridor perpendicular to live sightline
      if (partEnv > 1e-4) {
        const side = rodSidePos ? 1 : -1;
        const expArg = clamp((sLat * sLat) / PART_CORRIDOR_SIGMA_SQ, 0, 20);
        const partAngle = side * PART_MAX_ANGLE * Math.exp(-expArg);
        const thetaTargetX = partAngle * rightX;
        const thetaTargetZ = partAngle * rightZ;
        ax += partEnv * PART_GAIN * (thetaTargetX - tx);
        az += partEnv * PART_GAIN * (thetaTargetZ - tz);
      }

      // Live suspended body center
      const curX = rx0 + D_CM * Math.sin(tx);
      const curZ = rz0 + D_CM * Math.sin(tz);

      // Pointer Penetrable brush & parting torque
      if (ptrActive) {
        let tRay: number;
        if (rayDenomXZ > 1e-6) {
          tRay = ((curX - ptr.originX) * ptr.dirX + (curZ - ptr.originZ) * ptr.dirZ) / rayDenomXZ;
        } else {
          tRay = Math.abs(ptr.dirY) > 1e-6 ? (Y_CEIL - D_CM - ptr.originY) / ptr.dirY : 0;
        }
        if (tRay > 0) {
          const rayX = ptr.originX + tRay * ptr.dirX;
          const rayY = ptr.originY + tRay * ptr.dirY;
          const rayZ = ptr.originZ + tRay * ptr.dirZ;
          const clampedRodY = clamp(rayY, yBot[i] - 0.15, yTop[i] + 0.15);

          const dx = curX - rayX;
          const dy = clampedRodY - rayY;
          const dz = curZ - rayZ;
          const distSq = dx * dx + dy * dy + dz * dz;

          if (distSq < 3.6) {
            const depthWeight = clamp(1.0 - (tRay - tSphereCenter + 0.35) / 3.4, 0.22, 1.0);
            const w = Math.exp(clamp(-distSq / POINTER_SIGMA_SQ_2, -20, 0)) * ptrScale * depthWeight;
            let fpx = w * POINTER_BRUSH_GAIN * ptrVelX;
            let fpz = w * POINTER_BRUSH_GAIN * ptrVelZ;

            const distXZ = Math.hypot(dx, dz);
            if (distXZ > 1e-4) {
              const partMag = w * POINTER_PART_GAIN * ptrPartScale;
              fpx += partMag * (dx / distXZ);
              fpz += partMag * (dz / distXZ);
            }

            ax += fpx;
            az += fpz;

            const impulseDelta = Math.hypot(fpx, fpz) * dt * 12;
            if (impulseDelta > peakImpulseDelta) {
              peakImpulseDelta = impulseDelta;
              peakImpulseIdx = i;
            }
          }
        }
      }

      // Beat 1 camera-lens physical radial keepout
      if (camKeepoutVertical) {
        const cdx = curX - camX;
        const cdz = curZ - camZ;
        const cDist = Math.hypot(cdx, cdz);
        if (cDist < CAM_KEEPOUT_RADIUS && cDist > 1e-4) {
          const u = 1 - cDist / CAM_KEEPOUT_RADIUS;
          const repulse = CAM_KEEPOUT_GAIN * u * u;
          ax += repulse * (cdx / cDist);
          az += repulse * (cdz / cDist);
        }
      }

      accX[i] = ax;
      accZ[i] = az;
    }

    // Symplectic Euler + soft angular saturation
    const energyLerp = 1 - Math.exp(-dt * 7.5);
    for (let i = 0; i < count; i++) {
      let vx = velX[i] + accX[i] * dt;
      let vz = velZ[i] + accZ[i] * dt;

      let tx = softLimitAngle(thetaX[i] + vx * dt, ANGLE_SOFT_LIMIT);
      let tz = softLimitAngle(thetaZ[i] + vz * dt, ANGLE_SOFT_LIMIT);

      vx = clamp(vx, -4.5, 4.5);
      vz = clamp(vz, -4.5, 4.5);

      velX[i] = vx;
      velZ[i] = vz;
      thetaX[i] = tx;
      thetaZ[i] = tz;

      const targetEnergy = clamp((Math.hypot(tx, tz) * 2.4 + Math.hypot(vx, vz) * 0.55), 0, 1);
      swayEnergy[i] += (targetEnergy - swayEnergy[i]) * energyLerp;
    }

    if (peakImpulseIdx >= 0 && peakImpulseDelta > 0.22) {
      if (!this.lastStrongImpulse || peakImpulseDelta > this.lastStrongImpulse.strength) {
        this.lastStrongImpulse = {
          rodIndex: peakImpulseIdx,
          rodX: restX[peakImpulseIdx],
          rodLength: rodLen[peakImpulseIdx],
          strength: clamp(peakImpulseDelta, 0, 2.5),
        };
      }
    }
  }

  /**
   * Composes exact rigid pivot transforms for rod i and its collinear filament.
   * Right-handed XYZ(rx = -thetaZ, ry = 0, rz = +thetaX) maps hanging -Y toward +X for +thetaX and +Z for +thetaZ.
   */
  composeRodAndFilamentMatrices(
    index: number,
    outRodMatrix: THREE.Matrix4,
    outFilMatrix: THREE.Matrix4,
  ): void {
    const ax = this.lattice.x[index];
    const az = this.lattice.z[index];
    const L = this.lattice.length[index];
    const Lfil = this.lattice.filLength[index];

    const rx = -this.thetaZ[index];
    const rz = this.thetaX[index];

    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);

    // Rotation R = Rx(rx) * Rz(rz) columns:
    // col0 = (cz, cx*sz, sx*sz)
    // col1 = (-sz, cx*cz, sx*cz)
    // col2 = (0, -sx, cx)
    const r00 = cz;
    const r10 = cx * sz;
    const r20 = sx * sz;

    const r01 = -sz;
    const r11 = cx * cz;
    const r21 = sx * cz;

    const r02 = 0;
    const r12 = -sx;
    const r22 = cx;

    // Rod center = A + R * (0, -D_CM, 0)
    const rodTx = ax - r01 * D_CM;
    const rodTy = Y_CEIL - r11 * D_CM;
    const rodTz = az - r21 * D_CM;

    const re = outRodMatrix.elements;
    re[0] = r00;
    re[1] = r10;
    re[2] = r20;
    re[3] = 0;
    re[4] = r01 * L;
    re[5] = r11 * L;
    re[6] = r21 * L;
    re[7] = 0;
    re[8] = r02;
    re[9] = r12;
    re[10] = r22;
    re[11] = 0;
    re[12] = rodTx;
    re[13] = rodTy;
    re[14] = rodTz;
    re[15] = 1;

    // Filament center = A + R * (0, -Lfil / 2, 0)
    const halfFil = Lfil * 0.5;
    const filTx = ax - r01 * halfFil;
    const filTy = Y_CEIL - r11 * halfFil;
    const filTz = az - r21 * halfFil;

    const fe = outFilMatrix.elements;
    fe[0] = r00;
    fe[1] = r10;
    fe[2] = r20;
    fe[3] = 0;
    fe[4] = r01 * Lfil;
    fe[5] = r11 * Lfil;
    fe[6] = r21 * Lfil;
    fe[7] = 0;
    fe[8] = r02;
    fe[9] = r12;
    fe[10] = r22;
    fe[11] = 0;
    fe[12] = filTx;
    fe[13] = filTy;
    fe[14] = filTz;
    fe[15] = 1;
  }

  writeInstancedMatrices(rodsMesh: THREE.InstancedMesh, filamentsMesh: THREE.InstancedMesh): void {
    const rodArr = rodsMesh.instanceMatrix.array as Float32Array;
    const filArr = filamentsMesh.instanceMatrix.array as Float32Array;
    const { count, lattice, thetaX, thetaZ } = this;
    const { x, z, length, filLength } = lattice;

    for (let i = 0; i < count; i++) {
      const ax = x[i];
      const az = z[i];
      const L = length[i];
      const Lfil = filLength[i];

      const rx = -thetaZ[i];
      const rz = thetaX[i];

      const cx = Math.cos(rx);
      const sx = Math.sin(rx);
      const cz = Math.cos(rz);
      const sz = Math.sin(rz);

      const r00 = cz;
      const r10 = cx * sz;
      const r20 = sx * sz;

      const r01 = -sz;
      const r11 = cx * cz;
      const r21 = sx * cz;

      const r12 = -sx;
      const r22 = cx;

      const o = i * 16;

      rodArr[o] = r00;
      rodArr[o + 1] = r10;
      rodArr[o + 2] = r20;
      rodArr[o + 3] = 0;
      rodArr[o + 4] = r01 * L;
      rodArr[o + 5] = r11 * L;
      rodArr[o + 6] = r21 * L;
      rodArr[o + 7] = 0;
      rodArr[o + 8] = 0;
      rodArr[o + 9] = r12;
      rodArr[o + 10] = r22;
      rodArr[o + 11] = 0;
      rodArr[o + 12] = ax - r01 * D_CM;
      rodArr[o + 13] = Y_CEIL - r11 * D_CM;
      rodArr[o + 14] = az - r21 * D_CM;
      rodArr[o + 15] = 1;

      const halfFil = Lfil * 0.5;
      filArr[o] = r00;
      filArr[o + 1] = r10;
      filArr[o + 2] = r20;
      filArr[o + 3] = 0;
      filArr[o + 4] = r01 * Lfil;
      filArr[o + 5] = r11 * Lfil;
      filArr[o + 6] = r21 * Lfil;
      filArr[o + 7] = 0;
      filArr[o + 8] = 0;
      filArr[o + 9] = r12;
      filArr[o + 10] = r22;
      filArr[o + 11] = 0;
      filArr[o + 12] = ax - r01 * halfFil;
      filArr[o + 13] = Y_CEIL - r11 * halfFil;
      filArr[o + 14] = az - r21 * halfFil;
      filArr[o + 15] = 1;
    }

    rodsMesh.instanceMatrix.needsUpdate = true;
    filamentsMesh.instanceMatrix.needsUpdate = true;
  }
}
