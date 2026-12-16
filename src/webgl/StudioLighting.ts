import * as THREE from 'three';

export class StudioLighting {
  readonly group = new THREE.Group();
  readonly keySpot: THREE.SpotLight;
  readonly keyTarget = new THREE.Object3D();
  private hemi: THREE.HemisphereLight;
  private bounce: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget;

  private baseAzimuthDeg = -42;
  private targetAzimuthDeg = -42;
  private currentAzimuthDeg = -42;
  private pointerX = 0;
  private pointerY = 0;
  private revealAmount = 1;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, isMobile: boolean) {
    this.envRT = this.buildStudioPMREM(renderer);
    scene.environment = this.envRT.texture;

    this.hemi = new THREE.HemisphereLight(0xf6f3ee, 0xcfc7ba, 0.72);
    this.group.add(this.hemi);

    this.keySpot = new THREE.SpotLight(0xfff7eb, 52, 22, Math.PI / 5.0, 0.42, 1.5);
    this.keySpot.castShadow = true;
    const shadowSize = isMobile ? 1024 : 2048;
    this.keySpot.shadow.mapSize.set(shadowSize, shadowSize);
    this.keySpot.shadow.camera.near = 2.5;
    this.keySpot.shadow.camera.far = 16.5;
    this.keySpot.shadow.bias = -0.0003;
    this.keySpot.shadow.normalBias = 0.024;
    this.keySpot.shadow.radius = 2.4;

    this.keyTarget.position.set(0, -0.22, 0);
    this.keySpot.target = this.keyTarget;
    this.group.add(this.keySpot);
    this.group.add(this.keyTarget);

    this.bounce = new THREE.DirectionalLight(0xe5dcd0, 0.52);
    this.bounce.position.set(4.5, -0.8, 3.2);
    this.group.add(this.bounce);

    this.rimLight = new THREE.DirectionalLight(0xf1f4fa, 0.42);
    this.rimLight.position.set(3.2, 3.6, -4.4);
    this.group.add(this.rimLight);

    this.updateSpotPosition();
    scene.add(this.group);
  }

  private buildStudioPMREM(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0xdad4ca);

    const softboxGeo = new THREE.PlaneGeometry(1, 1);

    // Warm skylight upper-left softbox
    const keyBox = new THREE.Mesh(
      softboxGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff8ed).multiplyScalar(2.6), side: THREE.DoubleSide }),
    );
    keyBox.position.set(-5.5, 5.2, 4.2);
    keyBox.scale.set(6.5, 4.5, 1);
    keyBox.lookAt(0, 0, 0);
    envScene.add(keyBox);

    // Cool gallery north-wall soft fill right
    const fillBox = new THREE.Mesh(
      softboxGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe3ebf4).multiplyScalar(1.35), side: THREE.DoubleSide }),
    );
    fillBox.position.set(6.5, 2.2, 1.5);
    fillBox.scale.set(6.0, 5.0, 1);
    fillBox.lookAt(0, 0, 0);
    envScene.add(fillBox);

    // Warm travertine floor bounce
    const floorBounce = new THREE.Mesh(
      softboxGeo,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0xddd5c8).multiplyScalar(1.1), side: THREE.DoubleSide }),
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
    this.targetAzimuthDeg = this.baseAzimuthDeg + count * 5.2;
    this.keySpot.angle = Math.PI / (4.8 + count * 0.14);
  }

  setPointer(nx: number, ny: number): void {
    this.pointerX = nx;
    this.pointerY = ny;
  }

  setRevealAmount(t: number): void {
    this.revealAmount = Math.max(0, Math.min(1, t));
    this.hemi.intensity = 0.34 + this.revealAmount * 0.34;
    this.keySpot.intensity = 34 + this.revealAmount * 22;
    this.bounce.intensity = 0.22 + this.revealAmount * 0.26;
  }

  getKeyLightDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.keySpot.position).sub(this.keyTarget.position).normalize();
  }

  update(dt: number, grazingWeight: number): void {
    const desiredAz = this.targetAzimuthDeg + this.pointerX * 9.5 * grazingWeight;
    this.currentAzimuthDeg += (desiredAz - this.currentAzimuthDeg) * Math.min(1, dt * 4.5);
    this.updateSpotPosition(grazingWeight);
  }

  private updateSpotPosition(grazingWeight = 0): void {
    const azRad = THREE.MathUtils.degToRad(this.currentAzimuthDeg);
    const elRad = THREE.MathUtils.degToRad(38 + this.pointerY * 5.5 * grazingWeight);
    const radius = 8.4;

    const x = Math.sin(azRad) * Math.cos(elRad) * radius;
    const y = Math.sin(elRad) * radius + 0.5;
    const z = Math.cos(azRad) * Math.cos(elRad) * radius;
    this.keySpot.position.set(x, y, z);
  }

  dispose(): void {
    this.envRT.dispose();
    this.keySpot.shadow.map?.dispose();
  }
}
