import * as THREE from 'three';
import skyFrag from './shaders/sky.frag.glsl?raw';
import type { StormState } from './StormRig';

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;

  void main() {
    vWorldDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export class SkyDome {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;

  private readonly uniforms: {
    uTime: { value: number };
    uFlashIntensity: { value: number };
    uFlashDir: { value: THREE.Vector3 };
    uFlashColor: { value: THREE.Color };
    uSpriteIntensity: { value: number };
    uSpriteAfterglow: { value: number };
    uSpriteDir: { value: THREE.Vector3 };
    uCharge: { value: number };
    uAmbientBreath: { value: number };
  };

  constructor() {
    this.uniforms = {
      uTime: { value: 0 },
      uFlashIntensity: { value: 0 },
      uFlashDir: { value: new THREE.Vector3(0, 0.14, -1) },
      uFlashColor: { value: new THREE.Color('#7B8AA8') },
      uSpriteIntensity: { value: 0 },
      uSpriteAfterglow: { value: 0 },
      uSpriteDir: { value: new THREE.Vector3(0, 0.32, -1) },
      uCharge: { value: 0 },
      uAmbientBreath: { value: 0 },
    };

    const geometry = new THREE.SphereGeometry(180, 48, 32);
    const material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: skyFrag,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  update(storm: StormState, cameraPosition: THREE.Vector3): void {
    this.mesh.position.set(cameraPosition.x, 0, cameraPosition.z);

    this.uniforms.uTime.value = storm.time;
    this.uniforms.uFlashIntensity.value = storm.flashIntensity;
    this.uniforms.uFlashDir.value.copy(storm.flashDir);
    this.uniforms.uFlashColor.value.copy(storm.flashColor);
    this.uniforms.uSpriteIntensity.value = storm.spriteIntensity;
    this.uniforms.uSpriteAfterglow.value = storm.spriteAfterglow;
    this.uniforms.uSpriteDir.value.copy(storm.spriteDir);
    this.uniforms.uCharge.value = storm.charge;
    this.uniforms.uAmbientBreath.value = storm.ambientBreath;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
