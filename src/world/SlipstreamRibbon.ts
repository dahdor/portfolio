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

  private initialized = false;

  constructor() {
    // Single continuous camera-facing primary ribbon + 2 wingtip condensation wisps in 1 draw call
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

    // 2-pass Z-weighted Laplacian smoothing eliminates sharp elbow kinks on instant snap turns
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < n - 1; i++) {
        const spanZ = track.z[i + 1] - track.z[i - 1];
        if (spanZ <= 0.0001) continue;
        const w = THREE.MathUtils.clamp((track.z[i] - track.z[i - 1]) / spanZ, 0, 1);
        const interpX = track.x[i - 1] + (track.x[i + 1] - track.x[i - 1]) * w;
        const interpY = track.y[i - 1] + (track.y[i + 1] - track.y[i - 1]) * w;
        const factor = i < 14 ? 0.34 : 0.24;
        track.x[i] += (interpX - track.x[i]) * factor;
        track.y[i] += (interpY - track.y[i]) * factor;
      }
    }
  }

  private writeTrackVertices(
    track: RibbonTrack,
    camPos: THREE.Vector3,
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

    // 1. Central-difference unit tangents along the ribbon spline
    for (let i = 0; i < n; i++) {
      const i0 = i === 0 ? 0 : i - 1;
      const i1 = i === n - 1 ? n - 1 : i + 1;
      let dx = track.x[i1] - track.x[i0];
      let dy = track.y[i1] - track.y[i0];
      let dz = track.z[i1] - track.z[i0];
      if (dz < 0.001) dz = 0.001;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      txArr[i] = dx * invLen;
      tyArr[i] = dy * invLen;
      tzArr[i] = dz * invLen;
    }

    // 2. 3-tap tangent box smooth guarantees C1-continuous ribbon normals with zero crease folds
    for (let i = 0; i < n; i++) {
      if (i === 0 || i === n - 1) {
        stxArr[i] = txArr[i];
        styArr[i] = tyArr[i];
        stzArr[i] = tzArr[i];
      } else {
        const sx = txArr[i - 1] * 0.25 + txArr[i] * 0.5 + txArr[i + 1] * 0.25;
        const sy = tyArr[i - 1] * 0.25 + tyArr[i] * 0.5 + tyArr[i + 1] * 0.25;
        const sz = tzArr[i - 1] * 0.25 + tzArr[i] * 0.5 + tzArr[i + 1] * 0.25;
        const invLen = 1 / (Math.hypot(sx, sy, sz) || 1);
        stxArr[i] = sx * invLen;
        styArr[i] = sy * invLen;
        stzArr[i] = sz * invLen;
      }
    }

    let prevSx = 1;
    let prevSy = 0;
    let prevSz = 0;

    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const swell = THREE.MathUtils.smoothstep(t, 0.0, 0.08);
      const decay = Math.pow(THREE.MathUtils.clamp((t - 0.06) / 0.94, 0, 1), 0.72);
      const bodyW = THREE.MathUtils.lerp(peakHalfWidth, tailHalfWidth, decay);
      const hw = THREE.MathUtils.lerp(nozzleHalfWidth, bodyW, swell);

      const x = track.x[i];
      const y = track.y[i];
      const z = track.z[i];

      const tx = stxArr[i];
      const ty = styArr[i];
      const tz = stzArr[i];

      // World-horizontal perpendicular axis: normalize(cross((0,1,0), T)) = normalize((tz, 0, -tx))
      const hLen = Math.hypot(tz, tx) || 1;
      const hx = tz / hLen;
      const hz = -tx / hLen;

      // Camera-facing billboard axis: cross(T, normalize(camPos - P))
      const vx = camPos.x - x;
      const vy = camPos.y - y;
      const vz = camPos.z - z;
      const vInv = 1 / (Math.hypot(vx, vy, vz) || 1);
      const nvx = vx * vInv;
      const nvy = vy * vInv;
      const nvz = vz * vInv;

      let cx = ty * nvz - tz * nvy;
      let cy = tz * nvx - tx * nvz;
      let cz = tx * nvy - ty * nvx;
      const cLen = Math.hypot(cx, cy, cz);

      let sx = hx;
      let sy = 0;
      let sz = hz;

      if (cLen > 0.0001) {
        cx /= cLen;
        cy /= cLen;
        cz /= cLen;
        // Align camera-facing axis consistently with horizontal right to avoid sightline sign flips
        if (cx * hx + cz * hz < 0) {
          cx = -cx;
          cy = -cy;
          cz = -cz;
        }
        const camWeight = THREE.MathUtils.smoothstep(cLen, 0.08, 0.34);
        sx = hx + (cx - hx) * camWeight;
        sy = cy * camWeight;
        sz = hz + (cz - hz) * camWeight;
      }

      // Blend subtly toward wing roll strictly at nozzle exit so ribbon seats cleanly inside the exhaust slit
      if (blendNozzleRoll && i < 6) {
        const nozzleRollW = (1 - i / 6) * 0.16;
        let rx = rollCos;
        let ry = rollSin;
        if (rx * sx + ry * sy < 0) {
          rx = -rx;
          ry = -ry;
        }
        sx = sx + (rx - sx) * nozzleRollW;
        sy = sy + (ry - sy) * nozzleRollW;
        sz = sz * (1 - nozzleRollW);
      }

      const sInv = 1 / (Math.hypot(sx, sy, sz) || 1);
      sx *= sInv;
      sy *= sInv;
      sz *= sInv;

      if (i > 0 && sx * prevSx + sy * prevSy + sz * prevSz < 0) {
        sx = -sx;
        sy = -sy;
        sz = -sz;
      }
      prevSx = sx;
      prevSy = sy;
      prevSz = sz;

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
    camPos: THREE.Vector3,
    nozzleWorld: THREE.Vector3,
    leftTipWorld: THREE.Vector3,
    rightTipWorld: THREE.Vector3,
    roll: number,
    boost: number,
    grazePulse: number
  ): void {
    const rollCos = Math.cos(roll);
    const rollSin = Math.sin(roll);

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
      camPos,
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
      camPos,
      rollCos,
      rollSin,
      false,
      vortexW,
      vortexW * 1.1,
      vortexW * 1.45
    );
    this.writeTrackVertices(
      this.rightVortex,
      camPos,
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
    u.uCamZ.value = camPos.z;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
