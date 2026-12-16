import * as THREE from 'three';

const MAX_FILAMENTS = 48;

const FILAMENT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying float vDepth;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vDepth = max(0.0, -worldPosition.z);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const FILAMENT_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vDepth;

  void main() {
    float taper = sin(vUv.x * 3.14159265);
    float fogFade = 1.0 - smoothstep(35.0, 145.0, vDepth);
    float alpha = taper * fogFade * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class SpeedFilaments {
  public readonly mesh: THREE.InstancedMesh;

  private readonly material: THREE.ShaderMaterial;
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly z: Float32Array;
  private readonly speedMul: Float32Array;
  private readonly baseLen: Float32Array;
  private readonly dummy = new THREE.Object3D();
  private activeCount = MAX_FILAMENTS;

  constructor() {
    // Ultra-thin aerodynamic hairline aligned along Z (length = 1, stretched per frame)
    const geo = new THREE.BoxGeometry(0.015, 0.015, 1.0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: FILAMENT_VERT,
      fragmentShader: FILAMENT_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color('#2A2B2F') },
        uOpacity: { value: 0.14 },
      },
      transparent: true,
      depthWrite: false,
      toneMapped: true,
    });

    this.mesh = new THREE.InstancedMesh(geo, this.material, MAX_FILAMENTS);
    this.mesh.frustumCulled = false;

    this.x = new Float32Array(MAX_FILAMENTS);
    this.y = new Float32Array(MAX_FILAMENTS);
    this.z = new Float32Array(MAX_FILAMENTS);
    this.speedMul = new Float32Array(MAX_FILAMENTS);
    this.baseLen = new Float32Array(MAX_FILAMENTS);

    for (let i = 0; i < MAX_FILAMENTS; i++) {
      this.respawn(i, true);
    }
    this.sync(46, 0);
  }

  private respawn(i: number, spreadZ: boolean): void {
    // Strictly peripheral placement (|x| > 5.6 or y > 6.6) so central flight frame remains razor-clean
    const upperBand = i % 3 === 0;
    if (upperBand) {
      this.x[i] = (Math.random() * 2 - 1) * 9.5;
      this.y[i] = 6.8 + Math.random() * 4.8;
    } else {
      const side = i % 2 === 0 ? -1 : 1;
      this.x[i] = side * (6.2 + Math.random() * 3.9);
      this.y[i] = 0.8 + Math.random() * 10.5;
    }
    this.z[i] = spreadZ ? -145 + Math.random() * 155 : -130 - Math.random() * 35;
    this.speedMul[i] = 1.15 + Math.random() * 0.45;
    this.baseLen[i] = 2.6 + Math.random() * 3.4;
  }

  public setTier2(isTier2: boolean): void {
    this.activeCount = isTier2 ? 24 : MAX_FILAMENTS;
    this.mesh.count = this.activeCount;
  }

  public update(dt: number, worldSpeed: number, boost: number, reducedMotion: boolean): void {
    this.mesh.visible = !reducedMotion;
    if (reducedMotion) return;

    for (let i = 0; i < this.activeCount; i++) {
      this.z[i] += worldSpeed * this.speedMul[i] * dt;
      if (this.z[i] > 14) {
        this.respawn(i, false);
      }
    }

    this.sync(worldSpeed, boost);
  }

  private sync(worldSpeed: number, boost: number): void {
    const speedStretch = THREE.MathUtils.clamp(worldSpeed / 46, 0.5, 2.6);
    const d = this.dummy;

    for (let i = 0; i < this.activeCount; i++) {
      d.position.set(this.x[i], this.y[i], this.z[i]);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, this.baseLen[i] * speedStretch * (1 + boost * 0.75));
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(0.14, 0.36, boost);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
