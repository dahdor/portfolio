import * as THREE from 'three';
import ribbonTrailFrag from '../shaders/ribbonTrail.glsl?raw';

const MAIN_SEGMENTS = 72;
const VORTEX_SEGMENTS = 36;
const SAMPLE_SPACING = 0.24;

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
}

function createTrack(segments: number, vertexOffset: number): RibbonTrack {
  return {
    segments,
    x: new Float32Array(segments),
    y: new Float32Array(segments),
    z: new Float32Array(segments),
    bx: new Float32Array(segments),
    by: new Float32Array(segments),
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

  private initialized = false;

  constructor() {
    const totalVerts = (MAIN_SEGMENTS + VORTEX_SEGMENTS * 2) * 2;
    this.positions = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const channels = new Float32Array(totalVerts);

    this.mainTrack = createTrack(MAIN_SEGMENTS, 0);
    this.leftVortex = createTrack(VORTEX_SEGMENTS, MAIN_SEGMENTS * 2);
    this.rightVortex = createTrack(VORTEX_SEGMENTS, (MAIN_SEGMENTS + VORTEX_SEGMENTS) * 2);

    const indices: number[] = [];
    this.initTrackGeometry(this.mainTrack, 0.0, uvs, channels, indices);
    this.initTrackGeometry(this.leftVortex, 1.0, uvs, channels, indices);
    this.initTrackGeometry(this.rightVortex, 1.0, uvs, channels, indices);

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
        uColorHot: { value: new THREE.Color('#FF5A4E') },
        uColorInk: { value: new THREE.Color('#9E0E17') },
        uColorVortex: { value: new THREE.Color('#2A2B2F') },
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

  private initTrackGeometry(
    track: RibbonTrack,
    channel: number,
    uvs: Float32Array,
    channels: Float32Array,
    indices: number[]
  ): void {
    const n = track.segments;
    const base = track.vertexOffset;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const vi = base + i * 2;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = 0;
      uvs[(vi + 1) * 2] = u;
      uvs[(vi + 1) * 2 + 1] = 1;

      channels[vi] = channel;
      channels[vi + 1] = channel;

      if (i < n - 1) {
        const a = vi;
        const b = vi + 1;
        const c = vi + 2;
        const d = vi + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  private seedTrack(track: RibbonTrack, x: number, y: number, z: number, bx: number, by: number): void {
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
      const curl = curlSign * 0.14 * dt;
      track.x[i] += track.by[i] * curl;
      track.y[i] -= track.bx[i] * curl * 0.4;
    }

    track.x[0] = headX;
    track.y[0] = headY;
    track.z[0] = headZ;
    track.bx[0] = bx;
    track.by[0] = by;

    let shifts = 0;
    while (track.z[1] - track.z[0] >= SAMPLE_SPACING && shifts < 6) {
      for (let i = n - 1; i >= 1; i--) {
        track.x[i] = track.x[i - 1];
        track.y[i] = track.y[i - 1];
        track.z[i] = track.z[i - 1];
        track.bx[i] = track.bx[i - 1];
        track.by[i] = track.by[i - 1];
      }
      shifts += 1;
    }
  }

  private writeTrackVertices(
    track: RibbonTrack,
    headHalfWidth: number,
    tailHalfWidth: number
  ): void {
    const n = track.segments;
    const base = track.vertexOffset;
    const pos = this.positions;

    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const hw = THREE.MathUtils.lerp(headHalfWidth, tailHalfWidth, Math.pow(t, 0.78));
      const ox = track.bx[i] * hw;
      const oy = track.by[i] * hw;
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
    this.advanceTrack(this.mainTrack, nozzleWorld.x, nozzleWorld.y, nozzleWorld.z, bx, by, dz, dt, 0.12);
    this.advanceTrack(this.leftVortex, leftTipWorld.x, leftTipWorld.y, leftTipWorld.z, bx, by, dz, dt, -0.5);
    this.advanceTrack(this.rightVortex, rightTipWorld.x, rightTipWorld.y, rightTipWorld.z, bx, by, dz, dt, 0.5);

    const mainHeadW = THREE.MathUtils.lerp(0.11, 0.30, boost) + grazePulse * 0.06;
    const mainTailW = mainHeadW * THREE.MathUtils.lerp(0.28, 0.65, boost);
    this.writeTrackVertices(this.mainTrack, mainHeadW, mainTailW);

    const vortexW = THREE.MathUtils.lerp(0.018, 0.032, boost);
    this.writeTrackVertices(this.leftVortex, vortexW, vortexW * 0.3);
    this.writeTrackVertices(this.rightVortex, vortexW, vortexW * 0.3);

    this.posAttr.needsUpdate = true;

    const rollIntensity = THREE.MathUtils.smoothstep(Math.abs(roll), 0.24, 0.65);
    const vortexIntensity = Math.min(1, Math.max(boost * 0.9, rollIntensity * 0.85));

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
