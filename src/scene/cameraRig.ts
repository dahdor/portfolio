import * as THREE from 'three';

export interface CameraBeat {
  readonly fov: number;
  readonly pos: readonly [number, number, number];
  readonly lookAt: readonly [number, number, number];
}

export interface CameraPose {
  readonly fov: number;
  readonly position: THREE.Vector3;
  readonly lookAt: THREE.Vector3;
}

export const DESKTOP_BEATS: readonly [CameraBeat, CameraBeat, CameraBeat] = [
  { fov: 36, pos: [5.4, 3.65, 10.1], lookAt: [-0.25, 3.05, 0.0] },
  { fov: 40, pos: [-3.45, 2.42, 2.98], lookAt: [0.35, 3.15, -0.25] },
  { fov: 35, pos: [0.95, 3.45, 11.45], lookAt: [-1.95, 3.08, 0.0] },
];

export const MOBILE_BEATS: readonly [CameraBeat, CameraBeat, CameraBeat] = [
  { fov: 48, pos: [5.8, 3.85, 13.2], lookAt: [0.0, 2.75, 0.0] },
  { fov: 48, pos: [-4.2, 2.65, 5.4], lookAt: [0.15, 3.2, 0.0] },
  { fov: 48, pos: [2.2, 3.6, 14.6], lookAt: [0.0, 1.45, 0.0] },
];

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

interface SplineSet {
  posCurve: THREE.CatmullRomCurve3;
  lookCurve: THREE.CatmullRomCurve3;
  fovs: readonly [number, number, number];
}

function buildSplineSet(beats: readonly [CameraBeat, CameraBeat, CameraBeat]): SplineSet {
  return {
    posCurve: new THREE.CatmullRomCurve3(
      beats.map((b) => new THREE.Vector3(b.pos[0], b.pos[1], b.pos[2])),
      false,
      'centripetal',
      0.5,
    ),
    lookCurve: new THREE.CatmullRomCurve3(
      beats.map((b) => new THREE.Vector3(b.lookAt[0], b.lookAt[1], b.lookAt[2])),
      false,
      'centripetal',
      0.5,
    ),
    fovs: [beats[0].fov, beats[1].fov, beats[2].fov],
  };
}

function sampleFov(fovs: readonly [number, number, number], u: number): number {
  if (u <= 0.5) {
    const t = smoothstep(0, 0.5, u);
    return fovs[0] + (fovs[1] - fovs[0]) * t;
  }
  const t = smoothstep(0.5, 1.0, u);
  return fovs[1] + (fovs[2] - fovs[1]) * t;
}

export class CameraRig {
  private readonly desktop: SplineSet;
  private readonly mobile: SplineSet;
  private readonly tmpDeskPos = new THREE.Vector3();
  private readonly tmpMobPos = new THREE.Vector3();
  private readonly tmpDeskLook = new THREE.Vector3();
  private readonly tmpMobLook = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  private smoothParallaxX = 0;
  private smoothParallaxY = 0;

  constructor() {
    this.desktop = buildSplineSet(DESKTOP_BEATS);
    this.mobile = buildSplineSet(MOBILE_BEATS);
  }

  evaluateBasePose(u: number, aspect: number, outPos: THREE.Vector3, outLook: THREE.Vector3): number {
    const t = clamp(u, 0, 1);
    const deskWeight = smoothstep(0.6, 1.15, aspect);

    this.desktop.posCurve.getPoint(t, this.tmpDeskPos);
    this.desktop.lookCurve.getPoint(t, this.tmpDeskLook);
    const deskFov = sampleFov(this.desktop.fovs, t);

    if (deskWeight >= 0.999) {
      outPos.copy(this.tmpDeskPos);
      outLook.copy(this.tmpDeskLook);
      return deskFov;
    }

    this.mobile.posCurve.getPoint(t, this.tmpMobPos);
    this.mobile.lookCurve.getPoint(t, this.tmpMobLook);
    const mobFov = sampleFov(this.mobile.fovs, t);

    if (deskWeight <= 0.001) {
      outPos.copy(this.tmpMobPos);
      outLook.copy(this.tmpMobLook);
      return mobFov;
    }

    outPos.lerpVectors(this.tmpMobPos, this.tmpDeskPos, deskWeight);
    outLook.lerpVectors(this.tmpMobLook, this.tmpDeskLook, deskWeight);
    return mobFov + (deskFov - mobFov) * deskWeight;
  }

  applyToCamera(
    camera: THREE.PerspectiveCamera,
    u: number,
    aspect: number,
    ndcX: number,
    ndcY: number,
    dt: number,
    enableParallax: boolean,
  ): void {
    const fov = this.evaluateBasePose(u, aspect, camera.position, this.tmpDeskLook);

    const targetPx = enableParallax ? clamp(ndcX, -1, 1) * 0.4 : 0;
    const targetPy = enableParallax ? clamp(ndcY, -1, 1) * 0.16 : 0;
    const alpha = enableParallax ? 1 - Math.exp(-Math.min(dt, 0.05) * 4.5) : 1;

    this.smoothParallaxX += (targetPx - this.smoothParallaxX) * alpha;
    this.smoothParallaxY += (targetPy - this.smoothParallaxY) * alpha;

    if (Math.abs(this.smoothParallaxX) > 1e-4 || Math.abs(this.smoothParallaxY) > 1e-4) {
      this.forward.subVectors(this.tmpDeskLook, camera.position).normalize();
      this.right.crossVectors(this.forward, this.up).normalize();
      camera.position.addScaledVector(this.right, this.smoothParallaxX);
      camera.position.y += this.smoothParallaxY;
    }

    if (Math.abs(camera.fov - fov) > 1e-3 || Math.abs(camera.aspect - aspect) > 1e-4) {
      camera.fov = fov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }

    camera.lookAt(this.tmpDeskLook);
  }
}
