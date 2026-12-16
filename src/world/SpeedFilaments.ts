import * as THREE from 'three';

const MAX_FILAMENTS = 44;

const FILAMENT_VERT = /* glsl */ `
  varying float vAlong;
  varying float vDepth;

  void main() {
    vAlong = position.z + 0.5;
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vDepth = max(0.0, -worldPosition.z);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const FILAMENT_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlong;
  varying float vDepth;

  void main() {
    float taper = pow(sin(clamp(vAlong, 0.0, 1.0) * 3.14159265), 1.85);
    float fogFade = 1.0 - smoothstep(32.0, 138.0, vDepth);
    float nearFade = smoothstep(1.5, 9.0, vDepth);
    float alpha = taper * fogFade * nearFade * uOpacity;
    if (alpha < 0.003) discard;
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
    const geo = new THREE.BoxGeometry(0.028, 0.024, 1.0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: FILAMENT_VERT,
      fragmentShader: FILAMENT_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color('#F7F5EF') },
        uOpacity: { value: 0.03 },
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
    // Strictly peripheral along outer fluted walls (|x| > 7.5, y below top HUD) so flight corridor stays unobstructed
    const side = i % 2 === 0 ? -1 : 1;
    this.x[i] = side * (7.55 + Math.random() * 2.55);
    this.y[i] = 1.15 + Math.random() * 7.6;
    this.z[i] = spreadZ ? -145 + Math.random() * 145 : -130 - Math.random() * 35;
    this.speedMul[i] = 1.2 + Math.random() * 0.45;
    this.baseLen[i] = 3.2 + Math.random() * 4.2;
  }

  public setTier2(isTier2: boolean): void {
    this.activeCount = isTier2 ? 22 : MAX_FILAMENTS;
    this.mesh.count = this.activeCount;
  }

  public update(dt: number, worldSpeed: number, boost: number, reducedMotion: boolean): void {
    this.mesh.visible = !reducedMotion;
    if (reducedMotion) return;

    for (let i = 0; i < this.activeCount; i++) {
      this.z[i] += worldSpeed * this.speedMul[i] * dt;
      if (this.z[i] > 12) {
        this.respawn(i, false);
      }
    }

    this.sync(worldSpeed, boost);
  }

  private sync(worldSpeed: number, boost: number): void {
    const speedStretch = THREE.MathUtils.clamp(worldSpeed / 46, 0.5, 2.5);
    const boostRamp = THREE.MathUtils.smoothstep(boost, 0.22, 0.95);
    const d = this.dummy;

    for (let i = 0; i < this.activeCount; i++) {
      d.position.set(this.x[i], this.y[i], this.z[i]);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, this.baseLen[i] * speedStretch * (1 + boostRamp * 1.45));
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(0.03, 0.38, boostRamp);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
