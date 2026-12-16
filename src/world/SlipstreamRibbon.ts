import * as THREE from 'three';
import ribbonTrailFrag from '../shaders/ribbonTrail.glsl?raw';

const MAIN_SEGMENTS = 76;
const VORTEX_SEGMENTS = 36;
const SAMPLE_SPACING = 0.22;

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
  bx: Float32Array;
  by: Float32Array;
  vertexOffset: number;
  crossVertexOffset?: number;
}

function createTrack(
  segments: number,
  vertexOffset: number,
  crossVertexOffset?: number
): RibbonTrack {
  return {
    segments,
    x: new Float32Array(segments),
    y: new Float32Array(segments),
    z: new Float32Array(segments),
    bx: new Float32Array(segments),
    by: new Float32Array(segments),
    vertexOffset,
    crossVertexOffset,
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

  private initialized = false;

  constructor() {
    // Main crossed dual-plane ribbon (2 orthogonal strips) + 2 wingtip condensation wisps in 1 draw call
    const totalVerts = (MAIN_SEGMENTS * 2 + VORTEX_SEGMENTS * 2) * 2;
    this.positions = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const channels = new Float32Array(totalVerts);

    const mainVerts = MAIN_SEGMENTS * 2;
    this.mainTrack = createTrack(MAIN_SEGMENTS, 0, mainVerts);
    this.leftVortex = createTrack(VORTEX_SEGMENTS, mainVerts * 2);
    this.rightVortex = createTrack(VORTEX_SEGMENTS, mainVerts * 2 + VORTEX_SEGMENTS * 2);

    const indices: number[] = [];
    this.initStripGeometry(MAIN_SEGMENTS, this.mainTrack.vertexOffset, 0.0, uvs, channels, indices);
    this.initStripGeometry(MAIN_SEGMENTS, this.mainTrack.crossVertexOffset!, 0.25, uvs, channels, indices);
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

  private seedTrack(
    track: RibbonTrack,
    x: number,
    y: number,
    z: number,
    bx: number,
    by: number
  ): void {
    for (let i = 0; i < track.segments; i++) {
      track.x[i] = x;
      track.y[i] = y;
      track.z[i] = z + i * SAMPLE_SPACING;
      track.bx[i] = bx;
      track.by[i] = by;
    }
  }

  private advanceTrack(
    track: RibbonTrack,
    headX: number,
    headY: number,
    headZ: number,
    bx: number,
    by: number,
    dz: number,
    dt: number,
    curlSign: number
  ): void {
    const n = track.segments;

    for (let i = 1; i < n; i++) {
      track.z[i] += dz;
      if (curlSign !== 0) {
        const curl = curlSign * 0.1 * dt;
        track.x[i] += track.by[i] * curl;
        track.y[i] -= track.bx[i] * curl * 0.35;
      }
    }

    // Fixed-distance interpolated resampling prevents degenerate zero-length elbow kinks
    let shifts = 0;
    while (track.z[1] - headZ >= SAMPLE_SPACING && shifts < 10) {
      const gap = track.z[1] - headZ;
      const t = (gap - SAMPLE_SPACING) / gap;
      const nx = headX + (track.x[1] - headX) * t;
      const ny = headY + (track.y[1] - headY) * t;
      const nz = track.z[1] - SAMPLE_SPACING;
      let nbx = bx + (track.bx[1] - bx) * t;
      let nby = by + (track.by[1] - by) * t;
      const bLen = Math.hypot(nbx, nby) || 1;
      nbx /= bLen;
      nby /= bLen;

      for (let i = n - 1; i >= 2; i--) {
        track.x[i] = track.x[i - 1];
        track.y[i] = track.y[i - 1];
        track.z[i] = track.z[i - 1];
        track.bx[i] = track.bx[i - 1];
        track.by[i] = track.by[i - 1];
      }

      track.x[1] = nx;
      track.y[1] = ny;
      track.z[1] = nz;
      track.bx[1] = nbx;
      track.by[1] = nby;
      shifts += 1;
    }

    track.x[0] = headX;
    track.y[0] = headY;
    track.z[0] = headZ;
    track.bx[0] = bx;
    track.by[0] = by;

    // Z-weighted Laplacian smoothing keeps fast snap-turns silk-smooth without distorting straight segments
    for (let i = 1; i < n - 1; i++) {
      const spanZ = track.z[i + 1] - track.z[i - 1];
      if (spanZ <= 0.0001) continue;
      const w = THREE.MathUtils.clamp((track.z[i] - track.z[i - 1]) / spanZ, 0, 1);
      const interpX = track.x[i - 1] + (track.x[i + 1] - track.x[i - 1]) * w;
      const interpY = track.y[i - 1] + (track.y[i + 1] - track.y[i - 1]) * w;
      track.x[i] += (interpX - track.x[i]) * 0.26;
      track.y[i] += (interpY - track.y[i]) * 0.26;
    }
  }

  private writeTrackVertices(
    track: RibbonTrack,
    nozzleHalfWidth: number,
    peakHalfWidth: number,
    tailHalfWidth: number,
    crossScale = 0
  ): void {
    const n = track.segments;
    const base = track.vertexOffset;
    const crossBase = track.crossVertexOffset;
    const pos = this.positions;

    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      // Pin head cleanly to exhaust nozzle width, swell aerodynamically into plume, then taper sleekly
      const swell = THREE.MathUtils.smoothstep(t, 0.0, 0.09);
      const decay = Math.pow(THREE.MathUtils.clamp((t - 0.06) / 0.94, 0, 1), 0.72);
      const bodyW = THREE.MathUtils.lerp(peakHalfWidth, tailHalfWidth, decay);
      const hw = THREE.MathUtils.lerp(nozzleHalfWidth, bodyW, swell);
      const bx = track.bx[i];
      const by = track.by[i];
      const ox = bx * hw;
      const oy = by * hw;
      const x = track.x[i];
      const y = track.y[i];
      const z = track.z[i];

      const v0 = (base + i * 2) * 3;
      pos[v0] = x - ox;
      pos[v0 + 1] = y - oy;
      pos[v0 + 2] = z;

      const v1 = v0 + 3;
      pos[v1] = x + ox;
      pos[v1 + 1] = y + oy;
      pos[v1 + 2] = z;

      if (crossBase !== undefined && crossScale > 0) {
        const chw = hw * crossScale;
        const cox = -by * chw;
        const coy = bx * chw;

        const cv0 = (crossBase + i * 2) * 3;
        pos[cv0] = x - cox;
        pos[cv0 + 1] = y - coy;
        pos[cv0 + 2] = z;

        const cv1 = cv0 + 3;
        pos[cv1] = x + cox;
        pos[cv1 + 1] = y + coy;
        pos[cv1 + 2] = z;
      }
    }
  }

  public update(
    dt: number,
    time: number,
    worldSpeed: number,
    camZ: number,
    nozzleWorld: THREE.Vector3,
    leftTipWorld: THREE.Vector3,
    rightTipWorld: THREE.Vector3,
    roll: number,
    boost: number,
    grazePulse: number
  ): void {
    const bx = Math.cos(roll);
    const by = Math.sin(roll);

    if (!this.initialized) {
      this.seedTrack(this.mainTrack, nozzleWorld.x, nozzleWorld.y, nozzleWorld.z, bx, by);
      this.seedTrack(this.leftVortex, leftTipWorld.x, leftTipWorld.y, leftTipWorld.z, bx, by);
      this.seedTrack(this.rightVortex, rightTipWorld.x, rightTipWorld.y, rightTipWorld.z, bx, by);
      this.initialized = true;
    }

    const dz = worldSpeed * dt;
    this.advanceTrack(this.mainTrack, nozzleWorld.x, nozzleWorld.y, nozzleWorld.z, bx, by, dz, dt, 0.0);
    this.advanceTrack(this.leftVortex, leftTipWorld.x, leftTipWorld.y, leftTipWorld.z, bx, by, dz, dt, -0.35);
    this.advanceTrack(this.rightVortex, rightTipWorld.x, rightTipWorld.y, rightTipWorld.z, bx, by, dz, dt, 0.35);

    const nozzleW = THREE.MathUtils.lerp(0.115, 0.16, boost);
    const mainPeakW = THREE.MathUtils.lerp(0.135, 0.27, boost) + grazePulse * 0.055;
    const mainTailW = mainPeakW * THREE.MathUtils.lerp(0.24, 0.42, boost);
    this.writeTrackVertices(this.mainTrack, nozzleW, mainPeakW, mainTailW, 0.54);

    const vortexW = THREE.MathUtils.lerp(0.02, 0.038, boost);
    this.writeTrackVertices(this.leftVortex, vortexW, vortexW * 1.1, vortexW * 1.45);
    this.writeTrackVertices(this.rightVortex, vortexW, vortexW * 1.1, vortexW * 1.45);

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
