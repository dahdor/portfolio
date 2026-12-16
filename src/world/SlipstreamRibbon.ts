import * as THREE from 'three';
import ribbonTrailFrag from '../shaders/ribbonTrail.glsl?raw';

const MAIN_SEGMENTS = 84;
const VORTEX_SEGMENTS = 36;
const SAMPLE_SPACING = 0.18;

const RIBBON_VERT = /* glsl */ `
  attribute float aChannel;
  varying vec2 vUv;
  varying float vChannel;
  varying float vWorldZ;

  void main() {
    vUv = uv;
    vChannel = aChannel;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldZ = worldPosition.z;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

interface RibbonTrack {
  segments: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  vertexOffset: number;
}

function createTrack(segments: number, vertexOffset: number): RibbonTrack {
  return {
    segments,
    x: new Float32Array(segments),
    y: new Float32Array(segments),
    z: new Float32Array(segments),
    vertexOffset,
  };
}

export class SlipstreamRibbon {
  public readonly mesh: THREE.Mesh;

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;

  private readonly mainTrack: RibbonTrack;
  private readonly leftVortex: RibbonTrack;
  private readonly rightVortex: RibbonTrack;

  private readonly tanX = new Float32Array(MAIN_SEGMENTS);
  private readonly tanY = new Float32Array(MAIN_SEGMENTS);
  private readonly tanZ = new Float32Array(MAIN_SEGMENTS);
  private readonly smoothTanX = new Float32Array(MAIN_SEGMENTS);
  private readonly smoothTanY = new Float32Array(MAIN_SEGMENTS);
  private readonly smoothTanZ = new Float32Array(MAIN_SEGMENTS);
  private readonly perpX = new Float32Array(MAIN_SEGMENTS);
  private readonly perpY = new Float32Array(MAIN_SEGMENTS);
  private readonly smoothPerpX = new Float32Array(MAIN_SEGMENTS);
  private readonly smoothPerpY = new Float32Array(MAIN_SEGMENTS);

  private initialized = false;

  constructor() {
    const totalVerts = (MAIN_SEGMENTS + VORTEX_SEGMENTS * 2) * 2;
    this.positions = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const channels = new Float32Array(totalVerts);

    const mainVerts = MAIN_SEGMENTS * 2;
    this.mainTrack = createTrack(MAIN_SEGMENTS, 0);
    this.leftVortex = createTrack(VORTEX_SEGMENTS, mainVerts);
    this.rightVortex = createTrack(VORTEX_SEGMENTS, mainVerts + VORTEX_SEGMENTS * 2);

    const indices: number[] = [];
    this.initStripGeometry(MAIN_SEGMENTS, this.mainTrack.vertexOffset, 0.0, uvs, channels, indices);
    this.initStripGeometry(VORTEX_SEGMENTS, this.leftVortex.vertexOffset, 1.0, uvs, channels, indices);
    this.initStripGeometry(VORTEX_SEGMENTS, this.rightVortex.vertexOffset, 1.0, uvs, channels, indices);

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setAttribute('aChannel', new THREE.BufferAttribute(channels, 1));
    this.geometry.setIndex(indices);

    this.material = new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERT,
      fragmentShader: ribbonTrailFrag,
      uniforms: {
        uTime: { value: 0 },
        uBoost: { value: 0 },
        uGrazePulse: { value: 0 },
        uVortexIntensity: { value: 0 },
        uCamZ: { value: 8.4 },
        uColorCrimson: { value: new THREE.Color('#E11D25') },
        uColorHot: { value: new THREE.Color('#FF6A5E') },
        uColorInk: { value: new THREE.Color('#A80C15') },
        uColorVortex: { value: new THREE.Color('#FFFFFF') },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      toneMapped: true,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  private initStripGeometry(
    segments: number,
    baseOffset: number,
    channel: number,
    uvs: Float32Array,
    channels: Float32Array,
    indices: number[]
  ): void {
    for (let i = 0; i < segments; i++) {
      const u = i / (segments - 1);
      const vi = baseOffset + i * 2;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = 0;
      uvs[(vi + 1) * 2] = u;
      uvs[(vi + 1) * 2 + 1] = 1;

      channels[vi] = channel;
      channels[vi + 1] = channel;

      if (i < segments - 1) {
        const a = vi;
        const b = vi + 1;
        const c = vi + 2;
        const d = vi + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  private seedTrack(track: RibbonTrack, x: number, y: number, z: number): void {
    for (let i = 0; i < track.segments; i++) {
      track.x[i] = x;
      track.y[i] = y;
      track.z[i] = z + i * SAMPLE_SPACING;
    }
  }

  private advanceTrack(
    track: RibbonTrack,
    headX: number,
    headY: number,
    headZ: number,
    dz: number,
    dt: number,
    curlSign: number
  ): void {
    const n = track.segments;
    const jumpX = headX - track.x[0];
    const maxStepX = Math.max(0.11, dz * 0.42);
    if (Math.abs(jumpX) > maxStepX) {
      const excessX = jumpX - Math.sign(jumpX) * maxStepX;
      const dampEnd = Math.min(6, n - 1);
      for (let i = 1; i <= dampEnd; i++) {
        const w = 1 - i / (dampEnd + 1);
        track.x[i] += excessX * w * 0.55;
      }
    }

    for (let i = 1; i < n; i++) {
      track.z[i] += dz;
      if (curlSign !== 0) {
        const curl = curlSign * 0.08 * dt;
        track.x[i] += curl;
        track.y[i] -= Math.abs(curl) * 0.25;
      }
    }

    let shifts = 0;
    while (track.z[1] - headZ >= SAMPLE_SPACING && shifts < 12) {
      const gap = track.z[1] - headZ;
      const t = (gap - SAMPLE_SPACING) / gap;
      const nx = headX + (track.x[1] - headX) * t;
      const ny = headY + (track.y[1] - headY) * t;
      const nz = track.z[1] - SAMPLE_SPACING;

      for (let i = n - 1; i >= 2; i--) {
        track.x[i] = track.x[i - 1];
        track.y[i] = track.y[i - 1];
        track.z[i] = track.z[i - 1];
      }

      track.x[1] = nx;
      track.y[1] = ny;
      track.z[1] = nz;
      shifts += 1;
    }

    track.x[0] = headX;
    track.y[0] = headY;
    track.z[0] = headZ;

    const rootSmoothEnd = Math.min(22, n - 2);
    for (let pass = 0; pass < 4; pass++) {
      const maxIdx = pass < 2 ? n - 2 : rootSmoothEnd;
      for (let i = 1; i <= maxIdx; i++) {
        const spanZ = track.z[i + 1] - track.z[i - 1];
        if (spanZ <= 0.0001) continue;
        const w = THREE.MathUtils.clamp((track.z[i] - track.z[i - 1]) / spanZ, 0, 1);
        const interpX = track.x[i - 1] + (track.x[i + 1] - track.x[i - 1]) * w;
        const interpY = track.y[i - 1] + (track.y[i + 1] - track.y[i - 1]) * w;
        const factor = i <= 14 ? 0.36 : i <= rootSmoothEnd ? 0.28 : 0.22;
        track.x[i] += (interpX - track.x[i]) * factor;
        track.y[i] += (interpY - track.y[i]) * factor;
      }
    }
  }

  private writeTrackVertices(
    track: RibbonTrack,
    camX: number,
    camY: number,
    camZ: number,
    camRightX: number,
    camRightY: number,
    camRightZ: number,
    camUpX: number,
    camUpY: number,
    camUpZ: number,
    camFwdX: number,
    camFwdY: number,
    camFwdZ: number,
    rollCos: number,
    rollSin: number,
    blendNozzleRoll: boolean,
    nozzleHalfWidth: number,
    peakHalfWidth: number,
    tailHalfWidth: number
  ): void {
    const n = track.segments;
    const base = track.vertexOffset;
    const pos = this.positions;
    const txArr = this.tanX;
    const tyArr = this.tanY;
    const tzArr = this.tanZ;
    const stxArr = this.smoothTanX;
    const styArr = this.smoothTanY;
    const stzArr = this.smoothTanZ;
    const pxArr = this.perpX;
    const pyArr = this.perpY;
    const spxArr = this.smoothPerpX;
    const spyArr = this.smoothPerpY;

    for (let i = 0; i < n; i++) {
      const i0 = i === 0 ? 0 : i - 1;
      const i1 = i === n - 1 ? n - 1 : i + 1;
      const dx = track.x[i1] - track.x[i0];
      const dy = track.y[i1] - track.y[i0];
      const dz = Math.max(track.z[i1] - track.z[i0], 0.001);
      const invLen = 1 / Math.hypot(dx, dy, dz);
      txArr[i] = dx * invLen;
      tyArr[i] = dy * invLen;
      tzArr[i] = dz * invLen;
    }

    for (let pass = 0; pass < 2; pass++) {
      const srcX = pass === 0 ? txArr : stxArr;
      const srcY = pass === 0 ? tyArr : styArr;
      const srcZ = pass === 0 ? tzArr : stzArr;
      const dstX = pass === 0 ? stxArr : txArr;
      const dstY = pass === 0 ? styArr : tyArr;
      const dstZ = pass === 0 ? stzArr : tzArr;

      for (let i = 0; i < n; i++) {
        if (i === 0 || i === n - 1) {
          dstX[i] = srcX[i];
          dstY[i] = srcY[i];
          dstZ[i] = srcZ[i];
        } else {
          const sx = srcX[i - 1] * 0.25 + srcX[i] * 0.5 + srcX[i + 1] * 0.25;
          const sy = srcY[i - 1] * 0.25 + srcY[i] * 0.5 + srcY[i + 1] * 0.25;
          const sz = Math.max(srcZ[i - 1] * 0.25 + srcZ[i] * 0.5 + srcZ[i + 1] * 0.25, 0.001);
          const invLen = 1 / Math.hypot(sx, sy, sz);
          dstX[i] = sx * invLen;
          dstY[i] = sy * invLen;
          dstZ[i] = sz * invLen;
        }
      }
    }

    // Project smoothed tangent into isotropic camera-plane perspective coords with dy2 < 0
    // so perp2.x = -dy2 > 0 strictly everywhere (zero sign flips, zero edge-on collapse)
    for (let i = 0; i < n; i++) {
      const rx = track.x[i] - camX;
      const ry = track.y[i] - camY;
      const rz = track.z[i] - camZ;

      const vx = rx * camRightX + ry * camRightY + rz * camRightZ;
      const vy = rx * camUpX + ry * camUpY + rz * camUpZ;
      const vz = rx * camFwdX + ry * camFwdY + rz * camFwdZ;
      const depth = Math.max(vz, 1.2);

      const tx = txArr[i];
      const ty = tyArr[i];
      const tz = tzArr[i];

      const tcx = tx * camRightX + ty * camRightY + tz * camRightZ;
      const tcy = tx * camUpX + ty * camUpY + tz * camUpZ;
      const tcz = tx * camFwdX + ty * camFwdY + tz * camFwdZ;

      const dx2 = tcx * depth - vx * tcz;
      const dy2 = Math.min(tcy * depth - vy * tcz, -0.08 * depth);

      const pX = -dy2;
      const pY = dx2;
      const pInv = 1 / Math.max(Math.hypot(pX, pY), 1e-5);
      pxArr[i] = pX * pInv;
      pyArr[i] = pY * pInv;
    }

    for (let pass = 0; pass < 2; pass++) {
      const srcX = pass === 0 ? pxArr : spxArr;
      const srcY = pass === 0 ? pyArr : spyArr;
      const dstX = pass === 0 ? spxArr : pxArr;
      const dstY = pass === 0 ? spyArr : pyArr;

      for (let i = 0; i < n; i++) {
        if (i === 0 || i === n - 1) {
          dstX[i] = srcX[i];
          dstY[i] = srcY[i];
        } else {
          const sx = srcX[i - 1] * 0.25 + srcX[i] * 0.5 + srcX[i + 1] * 0.25;
          const sy = srcY[i - 1] * 0.25 + srcY[i] * 0.5 + srcY[i + 1] * 0.25;
          const inv = 1 / Math.max(Math.hypot(sx, sy), 1e-5);
          dstX[i] = sx * inv;
          dstY[i] = sy * inv;
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const swell = THREE.MathUtils.smoothstep(t, 0.0, 0.08);
      const decay = Math.pow(THREE.MathUtils.clamp((t - 0.06) / 0.94, 0, 1), 0.72);
      const bodyW = THREE.MathUtils.lerp(peakHalfWidth, tailHalfWidth, decay);
      const hw = THREE.MathUtils.lerp(nozzleHalfWidth, bodyW, swell);

      const x = track.x[i];
      const y = track.y[i];
      const z = track.z[i];

      const px = pxArr[i];
      const py = pyArr[i];

      let sx = camRightX * px + camUpX * py;
      let sy = camRightY * px + camUpY * py;
      let sz = camRightZ * px + camUpZ * py;

      if (blendNozzleRoll && i < 6) {
        const nozzleRollW = (1 - i / 6) * 0.22;
        sx = sx + (rollCos - sx) * nozzleRollW;
        sy = sy + (rollSin - sy) * nozzleRollW;
        sz = sz * (1 - nozzleRollW);
      }

      const sInv = 1 / Math.max(Math.hypot(sx, sy, sz), 1e-4);
      sx *= sInv;
      sy *= sInv;
      sz *= sInv;

      const ox = sx * hw;
      const oy = sy * hw;
      const oz = sz * hw;

      const v0 = (base + i * 2) * 3;
      pos[v0] = x - ox;
      pos[v0 + 1] = y - oy;
      pos[v0 + 2] = z - oz;

      const v1 = v0 + 3;
      pos[v1] = x + ox;
      pos[v1 + 1] = y + oy;
      pos[v1 + 2] = z + oz;
    }
  }

  public update(
    dt: number,
    time: number,
    worldSpeed: number,
    camera: THREE.Camera,
    nozzleWorld: THREE.Vector3,
    leftTipWorld: THREE.Vector3,
    rightTipWorld: THREE.Vector3,
    roll: number,
    boost: number,
    grazePulse: number
  ): void {
    const rollCos = Math.cos(roll);
    const rollSin = Math.sin(roll);

    const e = camera.matrixWorld.elements;
    const camRightX = e[0];
    const camRightY = e[1];
    const camRightZ = e[2];
    const camUpX = e[4];
    const camUpY = e[5];
    const camUpZ = e[6];
    const camFwdX = -e[8];
    const camFwdY = -e[9];
    const camFwdZ = -e[10];
    const camX = camera.position.x;
    const camY = camera.position.y;
    const camZ = camera.position.z;

    if (!this.initialized) {
      this.seedTrack(this.mainTrack, nozzleWorld.x, nozzleWorld.y, nozzleWorld.z);
      this.seedTrack(this.leftVortex, leftTipWorld.x, leftTipWorld.y, leftTipWorld.z);
      this.seedTrack(this.rightVortex, rightTipWorld.x, rightTipWorld.y, rightTipWorld.z);
      this.initialized = true;
    }

    const dz = worldSpeed * dt;
    this.advanceTrack(this.mainTrack, nozzleWorld.x, nozzleWorld.y, nozzleWorld.z, dz, dt, 0.0);
    this.advanceTrack(this.leftVortex, leftTipWorld.x, leftTipWorld.y, leftTipWorld.z, dz, dt, -0.35);
    this.advanceTrack(this.rightVortex, rightTipWorld.x, rightTipWorld.y, rightTipWorld.z, dz, dt, 0.35);

    const nozzleW = THREE.MathUtils.lerp(0.14, 0.175, boost);
    const mainPeakW = THREE.MathUtils.lerp(0.16, 0.27, boost) + grazePulse * 0.055;
    const mainTailW = mainPeakW * THREE.MathUtils.lerp(0.24, 0.42, boost);
    this.writeTrackVertices(
      this.mainTrack,
      camX,
      camY,
      camZ,
      camRightX,
      camRightY,
      camRightZ,
      camUpX,
      camUpY,
      camUpZ,
      camFwdX,
      camFwdY,
      camFwdZ,
      rollCos,
      rollSin,
      true,
      nozzleW,
      mainPeakW,
      mainTailW
    );

    const vortexW = THREE.MathUtils.lerp(0.02, 0.036, boost);
    this.writeTrackVertices(
      this.leftVortex,
      camX,
      camY,
      camZ,
      camRightX,
      camRightY,
      camRightZ,
      camUpX,
      camUpY,
      camUpZ,
      camFwdX,
      camFwdY,
      camFwdZ,
      rollCos,
      rollSin,
      false,
      vortexW,
      vortexW * 1.1,
      vortexW * 1.45
    );
    this.writeTrackVertices(
      this.rightVortex,
      camX,
      camY,
      camZ,
      camRightX,
      camRightY,
      camRightZ,
      camUpX,
      camUpY,
      camUpZ,
      camFwdX,
      camFwdY,
      camFwdZ,
      rollCos,
      rollSin,
      false,
      vortexW,
      vortexW * 1.1,
      vortexW * 1.45
    );

    this.posAttr.needsUpdate = true;

    const rollIntensity = THREE.MathUtils.smoothstep(Math.abs(roll), 0.32, 0.72);
    const vortexIntensity = Math.min(1, Math.max(boost * 0.85, rollIntensity * 0.75));

    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uBoost.value = boost;
    u.uGrazePulse.value = grazePulse;
    u.uVortexIntensity.value = vortexIntensity;
    u.uCamZ.value = camZ;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
