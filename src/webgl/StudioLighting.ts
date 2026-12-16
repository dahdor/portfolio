import * as THREE from 'three';

export class StudioLighting {
  readonly group = new THREE.Group();
  readonly keySpot: THREE.SpotLight;
  readonly keyTarget = new THREE.Object3D();
  private hemi: THREE.HemisphereLight;
  private bounce: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget;

  private baseAzimuthDeg = -46;
  private targetAzimuthDeg = -46;
  private currentAzimuthDeg = -46;
  private pointerX = 0;
  private pointerY = 0;
  private revealAmount = 1;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, isMobile: boolean) {
    this.envRT = this.buildStudioPMREM(renderer);
    scene.environment = this.envRT.texture;

    this.hemi = new THREE.HemisphereLight(0xf2ede4, 0x9f978b, 0.30);
    this.group.add(this.hemi);

    this.keySpot = new THREE.SpotLight(0xfff5e6, 86, 24, Math.PI / 4.7, 0.30, 1.5);
    this.keySpot.castShadow = true;
    const shadowSize = isMobile ? 1024 : 2048;
    this.keySpot.shadow.mapSize.set(shadowSize, shadowSize);
    this.keySpot.shadow.camera.near = 2.4;
    this.keySpot.shadow.camera.far = 17.5;
    this.keySpot.shadow.bias = -0.00025;
    this.keySpot.shadow.normalBias = 0.018;
    this.keySpot.shadow.radius = 2.0;

    this.keyTarget.position.set(0.05, -0.32, 0);
    this.keySpot.target = this.keyTarget;
    this.group.add(this.keySpot);
    this.group.add(this.keyTarget);

    this.bounce = new THREE.DirectionalLight(0xdfd5c7, 0.20);
    this.bounce.position.set(4.6, -0.6, 3.0);
    this.group.add(this.bounce);

    this.rimLight = new THREE.DirectionalLight(0xeef2f8, 0.24);
    this.rimLight.position.set(3.4, 3.2, -4.6);
    this.group.add(this.rimLight);

    this.updateSpotPosition();
    scene.add(this.group);
  }

  private buildStudioPMREM(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x9e978c);

    const softboxGeo = new THREE.PlaneGeometry(1, 1);

    // Warm skylight upper-left architectural softbox
    const keyBox = new THREE.Mesh(
      softboxGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff6e8).multiplyScalar(2.1), side: THREE.DoubleSide }),
    );
    keyBox.position.set(-5.8, 4.6, 4.4);
    keyBox.scale.set(6.0, 4.2, 1);
    keyBox.lookAt(0, 0, 0);
    envScene.add(keyBox);

    // Restrained north-wall cool gallery fill right
    const fillBox = new THREE.Mesh(
      softboxGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd8e0ea).multiplyScalar(0.68), side: THREE.DoubleSide }),
    );
    fillBox.position.set(6.5, 2.0, 1.4);
    fillBox.scale.set(5.6, 4.4, 1);
    fillBox.lookAt(0, 0, 0);
    envScene.add(fillBox);

    // Subtle warm travertine floor bounce
    const floorBounce = new THREE.Mesh(
      softboxGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xc8bfb2).multiplyScalar(0.48), side: THREE.DoubleSide }),
    );
    floorBounce.position.set(0, -4.5, 0);
    floorBounce.rotation.x = -Math.PI * 0.5;
    floorBounce.scale.set(14, 14, 1);
    envScene.add(floorBounce);

    const rt = pmrem.fromScene(envScene, 0.04);
    softboxGeo.dispose();
    keyBox.material.dispose();
    fillBox.material.dispose();
    floorBounce.material.dispose();
    pmrem.dispose();
    return rt;
  }

  setCleavedCount(count: number): void {
    this.targetAzimuthDeg = this.baseAzimuthDeg + count * 4.5;
    this.keySpot.angle = Math.PI / (4.7 + count * 0.1);
  }

  setPointer(nx: number, ny: number): void {
    this.pointerX = nx;
    this.pointerY = ny;
  }

  setRevealAmount(t: number): void {
    this.revealAmount = Math.max(0, Math.min(1, t));
    this.hemi.intensity = 0.18 + this.revealAmount * 0.12;
    this.keySpot.intensity = 52 + this.revealAmount * 34;
    this.bounce.intensity = 0.10 + this.revealAmount * 0.10;
  }

  getKeyLightDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.keySpot.position).sub(this.keyTarget.position).normalize();
  }

  update(dt: number, grazingWeight: number): void {
    const desiredAz = this.targetAzimuthDeg + this.pointerX * 9.0 * grazingWeight;
    this.currentAzimuthDeg += (desiredAz - this.currentAzimuthDeg) * Math.min(1, dt * 4.5);
    this.updateSpotPosition(grazingWeight);
  }

  private updateSpotPosition(grazingWeight = 0): void {
    const azRad = THREE.MathUtils.degToRad(this.currentAzimuthDeg);
    const elRad = THREE.MathUtils.degToRad(32 + this.pointerY * 5.0 * grazingWeight);
    const radius = 8.4;

    const x = Math.sin(azRad) * Math.cos(elRad) * radius;
    const y = Math.sin(elRad) * radius + 0.35;
    const z = Math.cos(azRad) * Math.cos(elRad) * radius;
    this.keySpot.position.set(x, y, z);
  }

  dispose(): void {
    this.envRT.dispose();
    this.keySpot.shadow.map?.dispose();
  }
}
