import * as THREE from 'three';
import monolithFrag from '../shaders/monolith.glsl?raw';
import { BAY_SPACING } from './CanyonSystem';

export const MONOLITH_COUNT = 36;

export interface MonolithState {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  vx: number;
  flash: number;
  flashEdge: number;
  flashProgress: number;
  wasGrazed: boolean;
  wasHit: boolean;
  grazeSide: number;
}

export interface MonolithInteraction {
  grazed: boolean;
  grazeSide: number;
  deflected: boolean;
  deflectPushX: number;
  deflectPushY: number;
  clampX: number | null;
}

const MONOLITH_VERT = /* glsl */ `
  attribute float aFlash;
  attribute float aFlashEdge;
  attribute float aFlashProgress;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying float vFlash;
  varying float vFlashEdge;
  varying float vFlashProgress;

  void main() {
    vLocalPos = position;
    vFlash = aFlash;
    vFlashEdge = aFlashEdge;
    vFlashProgress = aFlashProgress;

    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

function buildChamferedMonolithGeometry(): THREE.BufferGeometry {
  // Unit monolith spanning [-0.5, +0.5] on X, Y, Z with crisp architectural 45° vertical chamfers
  const c = 0.085;
  const h = 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-h + c, -h);
  shape.lineTo(h - c, -h);
  shape.lineTo(h, -h + c);
  shape.lineTo(h, h - c);
  shape.lineTo(h - c, h);
  shape.lineTo(-h + c, h);
  shape.lineTo(-h, h - c);
  shape.lineTo(-h, -h + c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.0,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.035,
    bevelSegments: 1,
    curveSegments: 1,
  });

  // Orient extrusion along Y so vertical chamfers sit on X/Z corners and unit bounds are [-0.5, +0.5]
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);
  geo.translate(-center.x, -center.y, -center.z);
  geo.scale(1 / size.x, 1 / size.y, 1 / size.z);
  geo.computeVertexNormals();
  return geo;
}

export class MonolithField {
  public readonly mesh: THREE.InstancedMesh;
  public readonly monoliths: MonolithState[] = [];

  private readonly material: THREE.ShaderMaterial;
  private readonly flashAttr: THREE.InstancedBufferAttribute;
  private readonly flashEdgeAttr: THREE.InstancedBufferAttribute;
  private readonly flashProgressAttr: THREE.InstancedBufferAttribute;
  private readonly dummy = new THREE.Object3D();

  private spawnPhase = 0;
  private openChannelX = 0;
  private stratumCounter = 0;
  private readonly spawnRangeMinZ = -268;
  private readonly recycleZ = 18;
  private readonly interaction: MonolithInteraction = {
    grazed: false,
    grazeSide: 0,
    deflected: false,
    deflectPushX: 0,
    deflectPushY: 0,
    clampX: null,
  };

  constructor() {
    const geo = buildChamferedMonolithGeometry();
    this.flashAttr = new THREE.InstancedBufferAttribute(new Float32Array(MONOLITH_COUNT), 1);
    this.flashEdgeAttr = new THREE.InstancedBufferAttribute(new Float32Array(MONOLITH_COUNT), 1);
    this.flashProgressAttr = new THREE.InstancedBufferAttribute(new Float32Array(MONOLITH_COUNT), 1);

    geo.setAttribute('aFlash', this.flashAttr);
    geo.setAttribute('aFlashEdge', this.flashEdgeAttr);
    geo.setAttribute('aFlashProgress', this.flashProgressAttr);

    this.material = new THREE.ShaderMaterial({
      vertexShader: MONOLITH_VERT,
      fragmentShader: monolithFrag,
      uniforms: {
        uTravelZ: { value: 0 },
        uColorMonolith: { value: new THREE.Color('#D3D0C8') },
        uColorShadow: { value: new THREE.Color('#B5B0A6') },
        uColorAO: { value: new THREE.Color('#8A857B') },
        uColorHaze: { value: new THREE.Color('#EAE8E2') },
        uColorCrimson: { value: new THREE.Color('#E11D25') },
        uBaySpacing: { value: BAY_SPACING },
      },
      toneMapped: true,
    });

    this.mesh = new THREE.InstancedMesh(geo, this.material, MONOLITH_COUNT);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < MONOLITH_COUNT; i++) {
      this.monoliths.push({
        x: 0,
        y: 3,
        z: -40 - i * 7,
        w: 2,
        h: 6,
        d: 1.8,
        vx: 0,
        flash: 0,
        flashEdge: 1,
        flashProgress: 0,
        wasGrazed: false,
        wasHit: false,
        grazeSide: 1,
      });
    }

    this.seedField();
    this.syncInstances();
  }

  private nextRandom(): number {
    // Deterministic Halton-like hash so initial framing always opens with an iconic composition
    this.spawnPhase += 1;
    const x = Math.sin(this.spawnPhase * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  private advanceOpenChannel(): number {
    this.stratumCounter += 1;
    const target =
      Math.sin(this.stratumCounter * 0.56) * 3.8 +
      Math.cos(this.stratumCounter * 0.27) * 1.3;
    this.openChannelX = THREE.MathUtils.clamp(target, -4.6, 4.6);
    return this.openChannelX;
  }

  private placeInStratum(m: MonolithState, z: number, sidePreference: number): void {
    const rW = this.nextRandom();
    const rH = this.nextRandom();
    const rD = this.nextRandom();
    const rOffset = this.nextRandom();

    const w = 1.55 + rW * 1.05;
    const h = 3.8 + rH * 7.6;
    const d = 1.45 + rD * 0.75;

    const hw = w * 0.5;
    const clearMargin = hw + 3.05;
    const corridorWallLimit = 8.9 - hw;

    // Pick candidate X guaranteed outside [openChannelX - clearMargin, openChannelX + clearMargin]
    const leftSpace = (this.openChannelX - clearMargin) - (-corridorWallLimit);
    const rightSpace = corridorWallLimit - (this.openChannelX + clearMargin);

    let placeRight = sidePreference >= 0;
    if (placeRight && rightSpace < 0.6) placeRight = false;
    if (!placeRight && leftSpace < 0.6) placeRight = true;

    let x: number;
    if (placeRight && rightSpace >= 0.4) {
      x = this.openChannelX + clearMargin + rOffset * Math.max(0.1, rightSpace - 0.2);
    } else if (leftSpace >= 0.4) {
      x = -corridorWallLimit + rOffset * Math.max(0.1, leftSpace - 0.2);
    } else {
      x = this.openChannelX >= 0 ? -corridorWallLimit : corridorWallLimit;
    }

    m.x = THREE.MathUtils.clamp(x, -corridorWallLimit, corridorWallLimit);
    m.y = h * 0.5;
    m.z = z;
    m.w = w;
    m.h = h;
    m.d = d;
    m.vx = -Math.sign(m.x || 1) * 0.36;
    m.flash = 0;
    m.flashEdge = 1;
    m.flashProgress = 0;
    m.wasGrazed = false;
    m.wasHit = false;
    m.grazeSide = 1;
  }

  private seedField(): void {
    // Distribute 36 monoliths across 22 strata from z = -34 to -268 with guaranteed-navigable channel
    let z = -34;
    let idx = 0;
    while (idx < MONOLITH_COUNT) {
      this.advanceOpenChannel();
      const firstSide = idx % 2 === 0 ? -1 : 1;
      this.placeInStratum(this.monoliths[idx], z, firstSide);
      idx += 1;

      if (idx < MONOLITH_COUNT && this.nextRandom() > 0.32) {
        this.placeInStratum(this.monoliths[idx], z - (1.8 + this.nextRandom() * 3.5), -firstSide);
        idx += 1;
      }

      z -= 13.5 + this.nextRandom() * 3.8;
    }
  }

  public update(
    dt: number,
    worldSpeed: number,
    travelZ: number,
    craftPos: THREE.Vector3,
    reducedMotion: boolean
  ): MonolithInteraction {
    const out = this.interaction;
    out.grazed = false;
    out.grazeSide = 0;
    out.deflected = false;
    out.deflectPushX = 0;
    out.deflectPushY = 0;
    out.clampX = null;

    const dz = worldSpeed * 0.92 * dt;
    const flashDecay = reducedMotion ? 1.0 / 1.2 : 1.0 / 0.62;
    const sweepSpeed = reducedMotion ? 1.15 : 2.35;

    let furthestZ = this.spawnRangeMinZ;
    for (let i = 0; i < MONOLITH_COUNT; i++) {
      if (this.monoliths[i].z < furthestZ) {
        furthestZ = this.monoliths[i].z;
      }
    }

    const craftHalfW = 0.72;
    const craftHalfH = 0.24;
    const craftHalfD = 1.05;

    for (let i = 0; i < MONOLITH_COUNT; i++) {
      const m = this.monoliths[i];
      const prevZ = m.z;
      m.z += dz;

      // Gentle centripetal current drift pulling monoliths slowly toward center lane (x = 0)
      if (Math.abs(m.x) > 0.65) {
        const pull = -Math.sign(m.x) * 0.36;
        m.x += pull * dt;
      }

      if (m.flash > 0) {
        m.flash = Math.max(0, m.flash - dt * flashDecay);
        m.flashProgress = Math.min(1.2, m.flashProgress + dt * sweepSpeed);
      }

      // Check near-miss & elastic deflection around craft (craft stays anchored at z = 0)
      if (m.z > -3.5 && m.z < 3.6) {
        const hw = m.w * 0.5;
        const hd = m.d * 0.5;

        const dx = craftPos.x - m.x;
        const absDx = Math.abs(dx);
        const underTop = craftPos.y - craftHalfH < m.h;

        // Inner elastic deflection envelope
        const solidX = hw + craftHalfW + 0.28;
        const solidZ = hd + craftHalfD + 0.15;

        if (Math.abs(m.z) < solidZ && absDx < solidX && craftPos.y < m.h + 0.42) {
          m.wasHit = true;
          out.deflected = true;
          const pushDir = dx >= 0 ? 1 : -1;
          const overTop = craftPos.y > m.h - 0.55;
          if (overTop) {
            out.deflectPushY += 10.5;
          } else {
            out.deflectPushX += pushDir * 13.5;
            out.clampX = m.x + pushDir * (solidX + 0.06);
          }
        } else {
          // Outer near-miss graze envelope
          const grazeX = hw + 1.25;
          const grazeZ = hd + 1.05;
          const grazeY = m.h + 1.05;

          if (Math.abs(m.z) < grazeZ && absDx < grazeX && craftPos.y < grazeY) {
            m.wasGrazed = true;
            if (!underTop && absDx < hw + 0.35) {
              m.grazeSide = 0;
            } else {
              m.grazeSide = dx >= 0 ? 1 : -1;
            }
          }
        }
      }

      // Commit clearance once monolith sweeps cleanly past craft nose/tail without impact
      if (prevZ <= 0.65 && m.z > 0.65 && m.wasGrazed && !m.wasHit) {
        m.flash = 1.0;
        m.flashEdge = m.grazeSide;
        m.flashProgress = 0.0;
        out.grazed = true;
        out.grazeSide = m.grazeSide;
      }

      // Seamless recycle beyond horizon fog veil
      if (m.z > this.recycleZ) {
        this.advanceOpenChannel();
        const nextZ = Math.min(this.spawnRangeMinZ, furthestZ - (12.5 + this.nextRandom() * 4.5));
        const side = i % 2 === 0 ? -1 : 1;
        this.placeInStratum(m, nextZ, side);
        furthestZ = nextZ;
      }
    }

    this.material.uniforms.uTravelZ.value = travelZ;
    this.syncInstances();
    return out;
  }

  private syncInstances(): void {
    const d = this.dummy;
    const flashArr = this.flashAttr.array as Float32Array;
    const edgeArr = this.flashEdgeAttr.array as Float32Array;
    const progArr = this.flashProgressAttr.array as Float32Array;

    for (let i = 0; i < MONOLITH_COUNT; i++) {
      const m = this.monoliths[i];
      d.position.set(m.x, m.y, m.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(m.w, m.h, m.d);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);

      flashArr[i] = m.flash;
      edgeArr[i] = m.flashEdge;
      progArr[i] = m.flashProgress;
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.flashAttr.needsUpdate = true;
    this.flashEdgeAttr.needsUpdate = true;
    this.flashProgressAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
