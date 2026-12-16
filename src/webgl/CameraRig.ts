import { CatmullRomCurve3, PerspectiveCamera, Vector3 } from 'three';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp(t, 0, 1);
  return 1 - inv * inv * inv;
}

export class CameraRig {
  private readonly desktopPosCurve: CatmullRomCurve3;
  private readonly desktopTargetCurve: CatmullRomCurve3;
  private readonly mobilePosCurve: CatmullRomCurve3;
  private readonly mobileTargetCurve: CatmullRomCurve3;

  private readonly tmpPos = new Vector3();
  private readonly tmpTarget = new Vector3();
  private readonly tmpForward = new Vector3();
  private readonly tmpRight = new Vector3();
  private readonly tmpUp = new Vector3();
  private readonly worldUp = new Vector3(0, 1, 0);

  private targetPointerX = 0;
  private targetPointerY = 0;
  private dampedPointerX = 0;
  private dampedPointerY = 0;
  private arrivalElapsed = 0;
  private readonly arrivalDuration = 1.6;
  private isPortrait = false;
  private reducedMotion = false;

  constructor(reducedMotion: boolean) {
    this.reducedMotion = reducedMotion;
    if (reducedMotion) {
      this.arrivalElapsed = this.arrivalDuration;
    }

    this.desktopPosCurve = new CatmullRomCurve3(
      [
        new Vector3(16.2, 2.9, 26.8),
        new Vector3(23.8, 5.6, 20.4),
        new Vector3(25.2, 8.7, 11.4),
        new Vector3(12.6, 12.6, -2.4),
        new Vector3(-1.6, 12.15, -1.6),
      ],
      false,
      'centripetal',
      0.5,
    );

    this.desktopTargetCurve = new CatmullRomCurve3(
      [
        new Vector3(0.4, 7.0, 1.5),
        new Vector3(1.6, 7.2, 1.4),
        new Vector3(1.8, 6.7, 4.4),
        new Vector3(3.2, 10.6, 8.2),
        new Vector3(3.8, 13.05, 22.0),
      ],
      false,
      'centripetal',
      0.5,
    );

    this.mobilePosCurve = new CatmullRomCurve3(
      [
        new Vector3(24.0, 4.4, 44.5),
        new Vector3(27.5, 6.2, 26.0),
        new Vector3(28.0, 8.9, 12.4),
        new Vector3(13.8, 12.8, -3.2),
        new Vector3(-1.8, 12.25, -2.4),
      ],
      false,
      'centripetal',
      0.5,
    );

    this.mobileTargetCurve = new CatmullRomCurve3(
      [
        new Vector3(0.5, 6.4, 1.0),
        new Vector3(1.6, 7.0, 1.2),
        new Vector3(2.2, 6.9, 4.0),
        new Vector3(3.0, 10.5, 8.0),
        new Vector3(3.5, 13.55, 22.0),
      ],
      false,
      'centripetal',
      0.5,
    );
  }

  public setViewport(width: number, height: number): void {
    this.isPortrait = width / Math.max(height, 1) < 0.85;
  }

  public setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
    if (value) {
      this.arrivalElapsed = this.arrivalDuration;
      this.targetPointerX = 0;
      this.targetPointerY = 0;
      this.dampedPointerX = 0;
      this.dampedPointerY = 0;
    }
  }

  public setPointerNdc(ndcX: number, ndcY: number): void {
    if (this.reducedMotion) return;
    this.targetPointerX = clamp(ndcX, -1, 1);
    this.targetPointerY = clamp(ndcY, -1, 1);
  }

  public update(camera: PerspectiveCamera, scrollProgress: number, dt: number): void {
    const p = this.reducedMotion ? 1.0 : clamp(scrollProgress, 0, 1);

    const posCurve = this.isPortrait ? this.mobilePosCurve : this.desktopPosCurve;
    const targetCurve = this.isPortrait ? this.mobileTargetCurve : this.desktopTargetCurve;

    posCurve.getPoint(p, this.tmpPos);
    targetCurve.getPoint(p, this.tmpTarget);

    // Arrival glide smoothly brings camera 1.6 units forward out of low mist into Act 1 framing.
    if (!this.reducedMotion && this.arrivalElapsed < this.arrivalDuration) {
      this.arrivalElapsed = Math.min(this.arrivalDuration, this.arrivalElapsed + dt);
      const ease = easeOutCubic(this.arrivalElapsed / this.arrivalDuration);
      const pullback = (1 - ease) * 1.6 * (1 - clamp(p * 3.5, 0, 1));
      this.tmpForward.subVectors(this.tmpTarget, this.tmpPos).normalize();
      this.tmpPos.addScaledVector(this.tmpForward, -pullback);
      this.tmpPos.y -= (1 - ease) * 0.25 * (1 - clamp(p * 3.5, 0, 1));
    }

    // Spring-damped pointer parallax along camera local axes.
    const damp = 1 - Math.exp(-5.5 * dt);
    this.dampedPointerX += (this.targetPointerX - this.dampedPointerX) * damp;
    this.dampedPointerY += (this.targetPointerY - this.dampedPointerY) * damp;

    this.tmpForward.subVectors(this.tmpTarget, this.tmpPos).normalize();
    this.tmpRight.crossVectors(this.tmpForward, this.worldUp).normalize();
    this.tmpUp.crossVectors(this.tmpRight, this.tmpForward).normalize();

    const parallaxScale = this.isPortrait ? 0.35 : 1.0;
    this.tmpPos.addScaledVector(this.tmpRight, this.dampedPointerX * 0.65 * parallaxScale);
    this.tmpPos.addScaledVector(this.tmpUp, this.dampedPointerY * 0.35 * parallaxScale);

    camera.position.copy(this.tmpPos);
    camera.lookAt(this.tmpTarget);

    const nextFov = this.computeFov(p);
    if (Math.abs(camera.fov - nextFov) > 0.01) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
  }

  private computeFov(p: number): number {
    if (this.isPortrait) {
      if (p < 0.34) return lerp(58, 52, p / 0.34);
      if (p < 0.72) return lerp(52, 48, (p - 0.34) / 0.38);
      return lerp(48, 56, (p - 0.72) / 0.28);
    }
    if (p < 0.34) return lerp(44, 41, p / 0.34);
    if (p < 0.72) return lerp(41, 38, (p - 0.34) / 0.38);
    return lerp(38, 46, (p - 0.72) / 0.28);
  }
}
