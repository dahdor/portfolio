import * as THREE from 'three';
import waterVert from './shaders/water.vert.glsl?raw';
import waterFrag from './shaders/water.frag.glsl?raw';
import type { QualityProfile } from './quality';
import type { StormState } from './StormRig';

const BIAS_MATRIX = new THREE.Matrix4().set(
  0.5, 0.0, 0.0, 0.5,
  0.0, 0.5, 0.0, 0.5,
  0.0, 0.0, 0.5, 0.5,
  0.0, 0.0, 0.0, 1.0,
);

const WATER_CLIP_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02);

export class WaterPlane {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  private reflectionTarget: THREE.WebGLRenderTarget | null = null;
  private readonly reflectionCamera = new THREE.PerspectiveCamera();
  private readonly reflectionMatrix = new THREE.Matrix4();
  private readonly raycaster = new THREE.Raycaster();
  private readonly waterGeoPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hitPoint = new THREE.Vector3();

  private readonly ripples: THREE.Vector4[] = Array.from(
    { length: 10 },
    () => new THREE.Vector4(0, 0, -100, 0),
  );
  private rippleCursor = 0;
  private lastRippleTime = -10;
  private lastRipplePos = new THREE.Vector2(999, 999);
  private planarEnabled: boolean;
  private reflectionScale: number;

  private readonly uniforms: {
    uTime: { value: number };
    uCharge: { value: number };
    uDischarge: { value: number };
    uFlashIntensity: { value: number };
    uFlashDir: { value: THREE.Vector3 };
    uFlashColor: { value: THREE.Color };
    uSpriteIntensity: { value: number };
    uSpriteAfterglow: { value: number };
    uSpriteDir: { value: THREE.Vector3 };
    uInducedFlash: { value: number };
    uHeartline: { value: number };
    uUsePlanarReflection: { value: number };
    uReflectionMap: { value: THREE.Texture | null };
    uReflectionMatrix: { value: THREE.Matrix4 };
    uRipples: { value: THREE.Vector4[] };
  };

  constructor(profile: QualityProfile, width: number, height: number) {
    this.planarEnabled = profile.planarReflection;
    this.reflectionScale = profile.reflectionScale;

    this.uniforms = {
      uTime: { value: 0 },
      uCharge: { value: 0 },
      uDischarge: { value: 0 },
      uFlashIntensity: { value: 0 },
      uFlashDir: { value: new THREE.Vector3(0, 0.14, -1) },
      uFlashColor: { value: new THREE.Color('#7B8AA8') },
      uSpriteIntensity: { value: 0 },
      uSpriteAfterglow: { value: 0 },
      uSpriteDir: { value: new THREE.Vector3(0, 0.32, -1) },
      uInducedFlash: { value: 0 },
      uHeartline: { value: 0 },
      uUsePlanarReflection: { value: this.planarEnabled ? 1.0 : 0.0 },
      uReflectionMap: { value: null },
      uReflectionMatrix: { value: this.reflectionMatrix },
      uRipples: { value: this.ripples },
    };

    const geometry = new THREE.PlaneGeometry(240, 240, profile.waterSegments, profile.waterSegments);
    geometry.rotateX(-Math.PI / 2);

    const material = new THREE.ShaderMaterial({
      vertexShader: waterVert,
      fragmentShader: waterFrag,
      uniforms: this.uniforms,
      defines: {
        WAVE_OCTAVES: profile.waterOctaves,
      },
      fog: false,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.y = 0;

    if (this.planarEnabled) {
      this.initReflectionTarget(width, height);
    }
  }

  private initReflectionTarget(width: number, height: number): void {
    const scale = this.reflectionScale > 0 ? this.reflectionScale : 0.35;
    const rw = Math.max(128, Math.floor(width * scale));
    const rh = Math.max(128, Math.floor(height * scale));

    this.reflectionTarget?.dispose();
    this.reflectionTarget = new THREE.WebGLRenderTarget(rw, rh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.uniforms.uReflectionMap.value = this.reflectionTarget.texture;
  }

  applyQuality(profile: QualityProfile, width: number, height: number): void {
    const scaleChanged = this.reflectionScale !== profile.reflectionScale;
    this.planarEnabled = profile.planarReflection;
    this.reflectionScale = profile.reflectionScale;
    this.uniforms.uUsePlanarReflection.value = this.planarEnabled ? 1.0 : 0.0;

    if (this.planarEnabled && (!this.reflectionTarget || scaleChanged)) {
      this.initReflectionTarget(width, height);
    } else if (!this.planarEnabled && this.reflectionTarget) {
      this.reflectionTarget.dispose();
      this.reflectionTarget = null;
      this.uniforms.uReflectionMap.value = null;
    }

    if (this.mesh.material.defines.WAVE_OCTAVES !== profile.waterOctaves) {
      this.mesh.material.defines.WAVE_OCTAVES = profile.waterOctaves;
      this.mesh.material.needsUpdate = true;
    }

    const nextGeo = new THREE.PlaneGeometry(240, 240, profile.waterSegments, profile.waterSegments);
    nextGeo.rotateX(-Math.PI / 2);
    this.mesh.geometry.dispose();
    this.mesh.geometry = nextGeo;
  }

  resize(width: number, height: number): void {
    if (this.planarEnabled && this.reflectionTarget) {
      const scale = this.reflectionScale > 0 ? this.reflectionScale : 0.35;
      const rw = Math.max(128, Math.floor(width * scale));
      const rh = Math.max(128, Math.floor(height * scale));
      this.reflectionTarget.setSize(rw, rh);
    }
  }

  injectPointerRipple(
    ndcX: number,
    ndcY: number,
    camera: THREE.PerspectiveCamera,
    currentTime: number,
    strength = 0.85,
  ): void {
    if (currentTime - this.lastRippleTime < 0.055 && strength < 1.0) return;

    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const hit = this.raycaster.ray.intersectPlane(this.waterGeoPlane, this.hitPoint);
    if (!hit) return;

    if (hit.lengthSq() > 46 * 46) return;

    const dx = hit.x - this.lastRipplePos.x;
    const dz = hit.z - this.lastRipplePos.y;
    if (dx * dx + dz * dz < 0.18 && strength < 1.0) return;

    this.ripples[this.rippleCursor].set(hit.x, hit.z, currentTime, strength);
    this.rippleCursor = (this.rippleCursor + 1) % this.ripples.length;
    this.lastRippleTime = currentTime;
    this.lastRipplePos.set(hit.x, hit.z);
  }

  renderPlanarReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera,
  ): void {
    if (!this.planarEnabled || !this.reflectionTarget) return;

    this.reflectionCamera.fov = mainCamera.fov;
    this.reflectionCamera.aspect = mainCamera.aspect;
    this.reflectionCamera.near = mainCamera.near;
    this.reflectionCamera.far = mainCamera.far;
    this.reflectionCamera.updateProjectionMatrix();

    const pos = mainCamera.position;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(mainCamera.quaternion);
    const target = pos.clone().add(forward);

    this.reflectionCamera.position.set(pos.x, -pos.y, pos.z);
    this.reflectionCamera.up.set(0, 1, 0);
    this.reflectionCamera.lookAt(target.x, -target.y, target.z);
    this.reflectionCamera.updateMatrixWorld();

    this.reflectionMatrix
      .copy(BIAS_MATRIX)
      .multiply(this.reflectionCamera.projectionMatrix)
      .multiply(this.reflectionCamera.matrixWorldInverse);

    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    const prevClippingPlanes = renderer.clippingPlanes;
    renderer.xr.enabled = false;
    renderer.clippingPlanes = [WATER_CLIP_PLANE];
    this.mesh.visible = false;

    renderer.setRenderTarget(this.reflectionTarget);
    renderer.clear();
    renderer.render(scene, this.reflectionCamera);

    this.mesh.visible = true;
    renderer.clippingPlanes = prevClippingPlanes;
    renderer.setRenderTarget(prevTarget);
    renderer.xr.enabled = prevXr;
  }

  update(storm: StormState): void {
    this.uniforms.uTime.value = storm.time;
    this.uniforms.uCharge.value = storm.charge;
    this.uniforms.uDischarge.value = storm.discharge;
    this.uniforms.uFlashIntensity.value = storm.flashIntensity;
    this.uniforms.uFlashDir.value.copy(storm.flashDir);
    this.uniforms.uFlashColor.value.copy(storm.flashColor);
    this.uniforms.uSpriteIntensity.value = storm.spriteIntensity;
    this.uniforms.uSpriteAfterglow.value = storm.spriteAfterglow;
    this.uniforms.uSpriteDir.value.copy(storm.spriteDir);
    this.uniforms.uInducedFlash.value = storm.inducedFlash;
    this.uniforms.uHeartline.value = storm.heartline;
  }

  dispose(): void {
    this.reflectionTarget?.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
