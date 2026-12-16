import * as THREE from 'three';

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private readonly posCurve: THREE.CatmullRomCurve3;
  private readonly lookCurve: THREE.CatmullRomCurve3;

  private pointerTargetX = 0;
  private pointerTargetY = 0;
  private pointerX = 0;
  private pointerY = 0;
  private pointerVelX = 0;
  private pointerVelY = 0;
  private dollyCurrent = 0;
  private reducedMotion = false;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(aspect: number, reducedMotion: boolean) {
    this.reducedMotion = reducedMotion;
    this.camera = new THREE.PerspectiveCamera(38, aspect, 0.15, 320);

    // 3-Act choreography: Stillness -> Rule-of-Thirds Charge Orbit -> Monumental Presence
    // Act II pulls back to D ~ 14.5 so BOTH the sheared summit AND charging waterline stay framed
    this.posCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0.0, 1.15, 19.6),
        new THREE.Vector3(3.8, 1.85, 17.0),
        new THREE.Vector3(6.0, 2.95, 13.5),
        new THREE.Vector3(-4.4, 3.75, 13.8),
        new THREE.Vector3(-1.4, 2.55, 15.2),
        new THREE.Vector3(0.0, 2.15, 16.8),
      ],
      false,
      'catmullrom',
      0.5,
    );

    // Negative X lookAt in Act II anchors monolith cleanly on the right-third opposite the left whisper line
    this.lookCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0.0, 3.25, 0.0),
        new THREE.Vector3(-0.55, 3.55, 0.0),
        new THREE.Vector3(-1.45, 3.75, 0.0),
        new THREE.Vector3(-1.15, 3.85, 0.0),
        new THREE.Vector3(-0.28, 3.35, 0.0),
        new THREE.Vector3(0.0, 3.1, 0.0),
      ],
      false,
      'catmullrom',
      0.5,
    );

    this.update(0, 0, 0, 0.016, aspect);
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  setPointerNdc(ndcX: number, ndcY: number): void {
    this.pointerTargetX = THREE.MathUtils.clamp(ndcX, -1, 1);
    this.pointerTargetY = THREE.MathUtils.clamp(ndcY, -1, 1);
  }

  update(
    scrollProgress: number,
    charge: number,
    time: number,
    dt: number,
    aspect: number,
  ): void {
    const clampedDt = Math.min(dt, 0.05);
    const t = THREE.MathUtils.clamp(scrollProgress, 0, 1);

    this.posCurve.getPoint(t, this.tmpPos);
    this.lookCurve.getPoint(t, this.tmpLook);

    const portraitBlend = 1.0 - THREE.MathUtils.smoothstep(aspect, 0.45, 1.0);
    const baseFov =
      t < 0.55
        ? THREE.MathUtils.lerp(38, 42, THREE.MathUtils.smoothstep(t, 0.25, 0.55))
        : THREE.MathUtils.lerp(42, 36, THREE.MathUtils.smoothstep(t, 0.55, 0.92));

    const compensatedFov = THREE.MathUtils.lerp(baseFov, 50, portraitBlend);
    if (Math.abs(this.camera.fov - compensatedFov) > 0.01 || Math.abs(this.camera.aspect - aspect) > 0.001) {
      this.camera.fov = compensatedFov;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    if (portraitBlend > 0.001) {
      // Recenter horizontally on narrow portrait screens so monolith never clips side margins
      this.tmpLook.x *= 1.0 - portraitBlend * 0.85;
      this.tmpForward.subVectors(this.tmpPos, this.tmpLook).normalize();
      this.tmpPos.addScaledVector(this.tmpForward, portraitBlend * 2.2);
      this.tmpLook.y += portraitBlend * 0.35;
    }

    if (!this.reducedMotion) {
      const stiffness = 28.0;
      const damping = 10.6;
      const ax = (this.pointerTargetX - this.pointerX) * stiffness - this.pointerVelX * damping;
      const ay = (this.pointerTargetY - this.pointerY) * stiffness - this.pointerVelY * damping;
      this.pointerVelX += ax * clampedDt;
      this.pointerVelY += ay * clampedDt;
      this.pointerX += this.pointerVelX * clampedDt;
      this.pointerY += this.pointerVelY * clampedDt;

      this.tmpForward.subVectors(this.tmpLook, this.tmpPos).normalize();
      this.tmpRight.crossVectors(this.tmpForward, this.tmpUp).normalize();

      this.tmpPos.addScaledVector(this.tmpRight, this.pointerX * 0.45);
      this.tmpPos.y = Math.max(0.45, this.tmpPos.y + this.pointerY * 0.2);

      // Gentle charge dolly (-0.42 units) keeps both summit and Faraday waterline cleanly inside frame
      const targetDolly = charge * 0.42;
      this.dollyCurrent += (targetDolly - this.dollyCurrent) * Math.min(1, clampedDt * 6.5);
      this.tmpPos.addScaledVector(this.tmpForward, this.dollyCurrent);

      if (charge > 0.05) {
        const tremorAmp = Math.pow(charge, 1.6) * 0.015;
        const tx = Math.sin(time * 37.3) * Math.cos(time * 23.1) * tremorAmp;
        const ty = Math.cos(time * 41.7) * Math.sin(time * 19.4) * tremorAmp;
        this.tmpPos.x += tx;
        this.tmpPos.y += ty;
      }
    }

    this.camera.position.copy(this.tmpPos);
    this.camera.lookAt(this.tmpLook);

    if (!this.reducedMotion) {
      const roll = THREE.MathUtils.clamp(-this.pointerVelX * 0.012, -0.008, 0.008);
      this.camera.rotateZ(roll);
    }
  }
}
