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

const SHADOW_VERT = /* glsl */ `
  attribute vec2 aMonoPos;
  attribute vec3 aMonoSize;

  varying vec3 vWorldPos;
  varying vec2 vMonoPos;
  varying vec3 vMonoSize;

  void main() {
    vMonoPos = aMonoPos;
    vMonoSize = aMonoSize;
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const SHADOW_FRAG = /* glsl */ `
  uniform float uTravelZ;
  uniform float uBaySpacing;
  uniform vec3 uShadowColor;

  varying vec3 vWorldPos;
  varying vec2 vMonoPos;
  varying vec3 vMonoSize;

  void main() {
    vec2 rel = vWorldPos.xz - vMonoPos;
    vec2 halfBox = vMonoSize.xz * 0.5;

    // 1. Razor-grounded contact AO footprint hugging the flat monolith base
    vec2 q = abs(rel) - halfBox;
    float boxSdf = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float contactAO = exp(-max(0.0, boxSdf) * 4.2) * 0.76;

    // 2. Directional skylight cast shadow along (-X, +Z) across concrete deck
    vec2 castVec = vec2(-0.46, 0.38) * min(vMonoSize.y * 0.54, 4.8);
    float castLenSq = max(0.001, dot(castVec, castVec));
    float t = clamp(dot(rel, castVec) / castLenSq, 0.0, 1.0);
    vec2 shifted = rel - castVec * t;
    vec2 qs = abs(shifted) - (halfBox - 0.03);
    float castSdf = length(max(qs, 0.0)) + min(max(qs.x, qs.y), 0.0);
    float penumbra = 0.10 + t * 0.38;
    float castMask = (1.0 - smoothstep(-0.04, penumbra, castSdf)) * (1.0 - t * 0.44);

    // Modulate cast shadow slightly by overhead skylight shafts
    float scrollZ = vWorldPos.z - uTravelZ;
    float skylightPhase = (scrollZ + vWorldPos.x * 0.16) / uBaySpacing;
    float p = fract(skylightPhase);
    float shaft = smoothstep(0.24, 0.285, p) * (1.0 - smoothstep(0.56, 0.61, p));
    float shaftMod = 0.68 + 0.32 * shaft;

    float depth = max(0.0, -vWorldPos.z + 4.0);
    float fogFactor = smoothstep(74.0, 250.0, depth);
    float fade = 1.0 - fogFactor * fogFactor;
    float camNearFade = smoothstep(cameraPosition.z - 0.4, cameraPosition.z - 2.6, vWorldPos.z);

    float alpha = clamp(max(contactAO, castMask * 0.62 * shaftMod), 0.0, 0.78) * fade * camNearFade;
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(uShadowColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function pushTri(
  out: number[],
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number
): void {
  out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
}

function buildArchitecturalSlabGeometry(): THREE.BufferGeometry {
  // Architectural cast-concrete slab spanning [-0.5, +0.5]:
  // 100% flat razor-crisp base at y = -0.5 (flush with deck y = 0), crisp 45° vertical chamfers, tight top crown bevel
  const h = 0.5;
  const c = 0.055;
  const topDrop = 0.008;
  const topInset = 0.015;
  const yBot = -0.5;
  const yShoulder = 0.5 - topDrop;
  const yTop = 0.5;

  // CCW octagonal ring viewed from +Y
  const outer: Array<[number, number]> = [
    [-h + c, h],
    [h - c, h],
    [h, h - c],
    [h, -h + c],
    [h - c, -h],
    [-h + c, -h],
    [-h, -h + c],
    [-h, h - c],
  ];

  const hi = h - topInset;
  const ci = c;
  const inner: Array<[number, number]> = [
    [-hi + ci, hi],
    [hi - ci, hi],
    [hi, hi - ci],
    [hi, -hi + ci],
    [hi - ci, -hi],
    [-hi + ci, -hi],
    [-hi, -hi + ci],
    [-hi, hi - ci],
  ];

  const v: number[] = [];

  for (let i = 0; i < 8; i++) {
    const next = (i + 1) % 8;
    const [x0, z0] = outer[i];
    const [x1, z1] = outer[next];
    const [ix0, iz0] = inner[i];
    const [ix1, iz1] = inner[next];

    // Vertical wall / 45° corner chamfer face from flat base y = -0.5 to crown shoulder
    pushTri(v, x0, yBot, z0, x1, yBot, z1, x1, yShoulder, z1);
    pushTri(v, x0, yBot, z0, x1, yShoulder, z1, x0, yShoulder, z0);

    // Tight architectural top crown chamfer
    pushTri(v, x0, yShoulder, z0, x1, yShoulder, z1, ix1, yTop, iz1);
    pushTri(v, x0, yShoulder, z0, ix1, yTop, iz1, ix0, yTop, iz0);

    // Flat top crown cap
    pushTri(v, 0, yTop, 0, ix0, yTop, iz0, ix1, yTop, iz1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  return geo;
}

export class MonolithField {
  public readonly group = new THREE.Group();
  public readonly mesh: THREE.InstancedMesh;
  public readonly shadowMesh: THREE.InstancedMesh;
  public readonly monoliths: MonolithState[] = [];

  private readonly material: THREE.ShaderMaterial;
  private readonly shadowMaterial: THREE.ShaderMaterial;
  private readonly flashAttr: THREE.InstancedBufferAttribute;
  private readonly flashEdgeAttr: THREE.InstancedBufferAttribute;
  private readonly flashProgressAttr: THREE.InstancedBufferAttribute;
  private readonly monoPosAttr: THREE.InstancedBufferAttribute;
  private readonly monoSizeAttr: THREE.InstancedBufferAttribute;
  private readonly dummy = new THREE.Object3D();
  private readonly sortedIndices = new Int32Array(MONOLITH_COUNT);
  private readonly distSqScratch = new Float32Array(MONOLITH_COUNT);

  private spawnPhase = 0;
  private openChannelX = 0;
  private stratumCounter = 0;
  private readonly spawnRangeMinZ = -268;
  private readonly recycleZ = 12;
  private readonly interaction: MonolithInteraction = {
    grazed: false,
    grazeSide: 0,
    deflected: false,
    deflectPushX: 0,
    deflectPushY: 0,
    clampX: null,
  };

  constructor() {
    const geo = buildArchitecturalSlabGeometry();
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
        uColorMonolith: { value: new THREE.Color('#B9B5AC') },
        uColorShadow: { value: new THREE.Color('#7E7A72') },
        uColorAO: { value: new THREE.Color('#535049') },
        uColorHaze: { value: new THREE.Color('#EAE8E2') },
        uColorCrimson: { value: new THREE.Color('#E11D25') },
        uBaySpacing: { value: BAY_SPACING },
      },
      transparent: true,
      depthWrite: false,
      toneMapped: true,
    });

    this.mesh = new THREE.InstancedMesh(geo, this.material, MONOLITH_COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.group.add(this.mesh);

    // Instanced floor contact AO + directional cast shadow skirt (1 draw call at y = 0.018)
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);
    this.monoPosAttr = new THREE.InstancedBufferAttribute(new Float32Array(MONOLITH_COUNT * 2), 2);
    this.monoSizeAttr = new THREE.InstancedBufferAttribute(new Float32Array(MONOLITH_COUNT * 3), 3);
    shadowGeo.setAttribute('aMonoPos', this.monoPosAttr);
    shadowGeo.setAttribute('aMonoSize', this.monoSizeAttr);

    this.shadowMaterial = new THREE.ShaderMaterial({
      vertexShader: SHADOW_VERT,
      fragmentShader: SHADOW_FRAG,
      uniforms: {
        uTravelZ: { value: 0 },
        uBaySpacing: { value: BAY_SPACING },
        uShadowColor: { value: new THREE.Color('#3D3A34') },
      },
      transparent: true,
      depthWrite: false,
      toneMapped: true,
    });

    this.shadowMesh = new THREE.InstancedMesh(shadowGeo, this.shadowMaterial, MONOLITH_COUNT);
    this.shadowMesh.frustumCulled = false;
    this.shadowMesh.renderOrder = 1;
    this.group.add(this.shadowMesh);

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
    this.syncInstances(0, 8.4);
  }

  private nextRandom(): number {
    this.spawnPhase += 1;
    const x = Math.sin(this.spawnPhase * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  private advanceOpenChannel(): number {
    this.stratumCounter += 1;
    const target =
      Math.sin(this.stratumCounter * 0.56) * 3.6 +
      Math.cos(this.stratumCounter * 0.27) * 1.25;
    this.openChannelX = THREE.MathUtils.clamp(target, -4.4, 4.4);
    return this.openChannelX;
  }

  private placeInStratum(m: MonolithState, z: number, sidePreference: number): void {
    const rW = this.nextRandom();
    const rH = this.nextRandom();
    const rD = this.nextRandom();
    const rOffset = this.nextRandom();

    const w = 1.6 + rW * 1.05;
    const h = 4.2 + rH * 7.2;
    const d = 1.5 + rD * 0.75;

    const hw = w * 0.5;
    const clearMargin = hw + 2.35;
    const corridorWallLimit = 8.8 - hw;

    const leftSpace = (this.openChannelX - clearMargin) - (-corridorWallLimit);
    const rightSpace = corridorWallLimit - (this.openChannelX + clearMargin);

    let placeRight = sidePreference >= 0;
    if (placeRight && rightSpace < 0.5) placeRight = false;
    if (!placeRight && leftSpace < 0.5) placeRight = true;

    let x: number;
    if (placeRight && rightSpace >= 0.35) {
      x = this.openChannelX + clearMargin + rOffset * Math.max(0.1, rightSpace - 0.2);
    } else if (leftSpace >= 0.35) {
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
    m.vx = -Math.sign(m.x || 1) * 0.34;
    m.flash = 0;
    m.flashEdge = 1;
    m.flashProgress = 0;
    m.wasGrazed = false;
    m.wasHit = false;
    m.grazeSide = 1;
  }

  private seedField(): void {
    // Choreographed opening pair so autopilot naturally threads 2 crisp crimson clearances within 3 seconds
    const m0 = this.monoliths[0];
    m0.x = -2.45;
    m0.w = 2.05;
    m0.h = 8.4;
    m0.d = 1.85;
    m0.y = m0.h * 0.5;
    m0.z = -38;
    m0.vx = 0.34;

    const m1 = this.monoliths[1];
    m1.x = 2.55;
    m1.w = 2.15;
    m1.h = 9.2;
    m1.d = 1.9;
    m1.y = m1.h * 0.5;
    m1.z = -74;
    m1.vx = -0.34;

    const m2 = this.monoliths[2];
    m2.x = -3.1;
    m2.w = 1.95;
    m2.h = 6.6;
    m2.d = 1.75;
    m2.y = m2.h * 0.5;
    m2.z = -106;
    m2.vx = 0.34;

    let z = -124;
    let idx = 3;
    while (idx < MONOLITH_COUNT) {
      this.advanceOpenChannel();
      const firstSide = idx % 2 === 0 ? -1 : 1;
      this.placeInStratum(this.monoliths[idx], z, firstSide);
      idx += 1;

      if (idx < MONOLITH_COUNT && this.nextRandom() > 0.34) {
        this.placeInStratum(this.monoliths[idx], z - (2.2 + this.nextRandom() * 3.4), -firstSide);
        idx += 1;
      }

      z -= 13.0 + this.nextRandom() * 3.8;
    }
  }

  public update(
    dt: number,
    worldSpeed: number,
    travelZ: number,
    craftPos: THREE.Vector3,
    craftRoll: number,
    camPos: THREE.Vector3,
    minX: number,
    maxX: number,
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
    const flashDecay = reducedMotion ? 1.0 / 1.3 : 1.0 / 0.85;
    const sweepSpeed = reducedMotion ? 1.15 : 2.25;

    let furthestZ = this.spawnRangeMinZ;
    for (let i = 0; i < MONOLITH_COUNT; i++) {
      if (this.monoliths[i].z < furthestZ) {
        furthestZ = this.monoliths[i].z;
      }
    }

    const craftHalfH = 0.24;
    const craftHalfD = 1.15;
    // Generous roll-aware wing clearance prevents 1.24m swept wingtips from clipping monoliths at 444 KM/H
    const rollWingSpan = Math.max(
      1.40,
      1.42 * Math.abs(Math.cos(craftRoll)) + 0.24 * Math.abs(Math.sin(craftRoll))
    );

    for (let i = 0; i < MONOLITH_COUNT; i++) {
      const m = this.monoliths[i];
      const prevZ = m.z;
      m.z += dz;

      if (Math.abs(m.x) > 0.7) {
        const pull = -Math.sign(m.x) * 0.32;
        m.x += pull * dt;
      }

      if (m.flash > 0) {
        m.flash = Math.max(0, m.flash - dt * flashDecay);
        m.flashProgress = Math.min(1.25, m.flashProgress + dt * sweepSpeed);
      }

      if (m.z > -5.5 && prevZ < 4.0) {
        const hw = m.w * 0.5;
        const hd = m.d * 0.5;

        const dx = craftPos.x - m.x;
        const absDx = Math.abs(dx);
        const underTop = craftPos.y - craftHalfH < m.h;
        const zClosest = prevZ <= 0 && m.z >= 0 ? 0 : Math.min(Math.abs(prevZ), Math.abs(m.z));

        const solidX = hw + rollWingSpan;
        const solidZ = hd + craftHalfD + 0.26;

        if (zClosest < solidZ && absDx < solidX && craftPos.y < m.h + 0.42) {
          m.wasHit = true;
          out.deflected = true;
          let pushDir = dx >= 0 ? 1 : -1;
          const rightCandidate = m.x + solidX + 0.12;
          const leftCandidate = m.x - solidX - 0.12;
          if (pushDir > 0 && rightCandidate > maxX && leftCandidate >= minX) {
            pushDir = -1;
          } else if (pushDir < 0 && leftCandidate < minX && rightCandidate <= maxX) {
            pushDir = 1;
          }

          const overTop = craftPos.y > m.h - 0.55;
          if (overTop) {
            out.deflectPushY += 10.5;
          } else {
            out.deflectPushX += pushDir * 14.5;
            out.clampX = m.x + pushDir * (solidX + 0.12);
          }
        } else {
          // Generous rewarding near-miss corridor outside wingtip safety envelope
          const grazeX = hw + 2.85;
          const grazeZ = hd + 1.45;
          const grazeY = m.h + 1.25;

          if (zClosest < grazeZ && absDx < grazeX && craftPos.y < grazeY) {
            m.wasGrazed = true;
            if (!underTop && absDx < hw + 0.45) {
              m.grazeSide = 0;
            } else {
              m.grazeSide = dx >= 0 ? 1 : -1;
            }
          }
        }
      }

      // Trigger crimson edge-flash early at z > -0.4 while monolith is still heroically in-frame
      if (prevZ <= -0.4 && m.z > -0.4 && m.wasGrazed && !m.wasHit) {
        m.flash = 1.0;
        m.flashEdge = m.grazeSide;
        m.flashProgress = 0.0;
        out.grazed = true;
        out.grazeSide = m.grazeSide;
      }

      if (m.z > this.recycleZ) {
        this.advanceOpenChannel();
        const nextZ = Math.min(this.spawnRangeMinZ, furthestZ - (12.2 + this.nextRandom() * 4.4));
        const side = i % 2 === 0 ? -1 : 1;
        this.placeInStratum(m, nextZ, side);
        furthestZ = nextZ;
      }
    }

    this.material.uniforms.uTravelZ.value = travelZ;
    this.shadowMaterial.uniforms.uTravelZ.value = travelZ;
    this.syncInstances(camPos.x, camPos.z);
    return out;
  }

  private syncInstances(camX: number, camZ: number): void {
    const d = this.dummy;
    const flashArr = this.flashAttr.array as Float32Array;
    const edgeArr = this.flashEdgeAttr.array as Float32Array;
    const progArr = this.flashProgressAttr.array as Float32Array;
    const posArr = this.monoPosAttr.array as Float32Array;
    const sizeArr = this.monoSizeAttr.array as Float32Array;

    // Back-to-front painter's sort so smooth near-camera dissolve has exact occlusion order
    for (let i = 0; i < MONOLITH_COUNT; i++) {
      const m = this.monoliths[i];
      const dx = m.x - camX;
      const dz = m.z - camZ;
      this.distSqScratch[i] = dx * dx + dz * dz;
      this.sortedIndices[i] = i;
    }
    for (let i = 1; i < MONOLITH_COUNT; i++) {
      const idx = this.sortedIndices[i];
      const key = this.distSqScratch[idx];
      let j = i - 1;
      while (j >= 0 && this.distSqScratch[this.sortedIndices[j]] < key) {
        this.sortedIndices[j + 1] = this.sortedIndices[j];
        j -= 1;
      }
      this.sortedIndices[j + 1] = idx;
    }

    for (let slot = 0; slot < MONOLITH_COUNT; slot++) {
      const m = this.monoliths[this.sortedIndices[slot]];

      d.position.set(m.x, m.y, m.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(m.w, m.h, m.d);
      d.updateMatrix();
      this.mesh.setMatrixAt(slot, d.matrix);

      flashArr[slot] = m.flash;
      edgeArr[slot] = m.flashEdge;
      progArr[slot] = m.flashProgress;

      // Sync instanced contact + cast shadow skirt quad at y = 0.018
      const castLen = Math.min(m.h * 0.54, 4.8);
      const castX = -0.46 * castLen;
      const castZ = 0.38 * castLen;
      const quadW = m.w + Math.abs(castX) + 2.6;
      const quadD = m.d + Math.abs(castZ) + 2.6;

      d.position.set(m.x + castX * 0.5, 0.018, m.z + castZ * 0.5);
      d.rotation.set(0, 0, 0);
      d.scale.set(quadW, 1, quadD);
      d.updateMatrix();
      this.shadowMesh.setMatrixAt(slot, d.matrix);

      posArr[slot * 2] = m.x;
      posArr[slot * 2 + 1] = m.z;
      sizeArr[slot * 3] = m.w;
      sizeArr[slot * 3 + 1] = m.h;
      sizeArr[slot * 3 + 2] = m.d;
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.flashAttr.needsUpdate = true;
    this.flashEdgeAttr.needsUpdate = true;
    this.flashProgressAttr.needsUpdate = true;
    this.shadowMesh.instanceMatrix.needsUpdate = true;
    this.monoPosAttr.needsUpdate = true;
    this.monoSizeAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.shadowMesh.geometry.dispose();
    this.shadowMaterial.dispose();
  }
}
