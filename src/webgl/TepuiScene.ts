import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  LessEqualDepth,
  LinearSRGBColorSpace,
  Mesh,
  NoToneMapping,
  PerspectiveCamera,
  Points,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { CameraRig } from './CameraRig';
import { PostPipeline } from './PostPipeline';
import {
  raycastTepuiAnalytical,
  SUMMIT_ELEVATION_Y,
  worldYToAltitudeMeters,
} from './geometry/heightfield';
import {
  createDistantMesasGeometry,
  createRoraimaGeometry,
} from './geometry/createTepuiGeometry';
import { createLidarPointsGeometry } from './geometry/createLidarPoints';
import {
  CLOUD_LAYER_CONFIGS,
  createCloudLayerGeometry,
} from './geometry/createCloudLayers';

import tepuiVert from './shaders/tepui.vert.glsl?raw';
import tepuiFrag from './shaders/tepui.frag.glsl?raw';
import cloudVert from './shaders/cloudSea.vert.glsl?raw';
import cloudFrag from './shaders/cloudSea.frag.glsl?raw';
import lidarVert from './shaders/lidarPoints.vert.glsl?raw';
import lidarFrag from './shaders/lidarPoints.frag.glsl?raw';
import skyVert from './shaders/atmosphereSky.vert.glsl?raw';
import skyFrag from './shaders/atmosphereSky.frag.glsl?raw';

export interface TelemetryFrame {
  altitudeMeters: number;
  normalizedAltitude: number;
  laserY: number;
  isScanning: boolean;
}

export interface TepuiSceneCallbacks {
  onTelemetryFrame: (frame: TelemetryFrame) => void;
  onScanStateChange: (scanning: boolean) => void;
  onSummitCross: () => void;
  onContextLost: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep01(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

// Fast rise through low cloud deck, lingering cleanly across the 490m vertical quartzite wall & summit
function scanEase(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 1.65);
}

export class TepuiScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly cameraRig: CameraRig;
  private readonly post: PostPipeline;
  private readonly callbacks: TepuiSceneCallbacks;

  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: ShaderMaterial[] = [];

  private readonly tepuiMaterial: ShaderMaterial;
  private readonly distantMaterial: ShaderMaterial;
  private readonly lidarMaterial: ShaderMaterial;
  private readonly skyMaterial: ShaderMaterial;
  private readonly cloudMaterials: ShaderMaterial[] = [];

  private readonly raycaster = new Raycaster();
  private readonly pointerNdc = new Vector2();
  private readonly pointerWorld = new Vector3(3.5, 6.2, 11.6);
  private readonly targetPointerWorld = new Vector3(3.5, 6.2, 11.6);

  private readonly sunDir = new Vector3(-0.68, 0.24, 0.69).normalize();

  private rafId = 0;
  private disposed = false;
  private isMobile: boolean;
  private dpr: number;
  private reducedMotion: boolean;
  private scrollProgress = 0;
  private elapsed = 0;
  private lastTimestamp = 0;

  // Pointer & LIDAR scan state
  private pointerOver = false;
  private pointerActive = 0;
  private pointerHitRockTarget = false;
  private pointerHitRock = 0;
  private laserY = 0.0;
  private passiveLaserY = 6.2;
  private laserIntensity = 0;
  private laserRadius = 7.5;

  // Active sweep envelope
  private scanActive = false;
  private scanHolding = false;
  private scanElapsed = 0;
  private scanDuration = 2.2;
  private scanPeakPower = 1.0;
  private scanCrossedSummit = false;
  private staticReveal = 0;
  private staticRevealTarget = 0;

  // Adaptive performance monitor (rolling 30-frame window)
  private frameTimeAccum = 0;
  private frameSampleCount = 0;
  private lastReportedAlt = -1;
  private lastReportedNorm = -1;
  private lastReportedScanning = false;
  private resizeObserver: ResizeObserver | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    reducedMotion: boolean,
    callbacks: TepuiSceneCallbacks,
  ) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    this.callbacks = callbacks;

    this.isMobile = window.matchMedia('(max-width: 768px), (pointer: coarse)').matches;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2.0);

    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight, false);
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.autoClear = false;

    this.scene = new Scene();

    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    this.camera = new PerspectiveCamera(44, width / Math.max(height, 1), 0.2, 420);
    this.cameraRig = new CameraRig(reducedMotion);
    this.cameraRig.setViewport(width, height);

    this.post = new PostPipeline(this.renderer, width, height, this.dpr, this.isMobile);

    // 1. Atmospheric Sky Dome (Draw call #1)
    const skyGeo = new SphereGeometry(240, 32, 24);
    this.skyMaterial = new ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: BackSide,
      depthWrite: false,
      depthFunc: LessEqualDepth,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir },
      },
    });
    const skyMesh = new Mesh(skyGeo, this.skyMaterial);
    skyMesh.frustumCulled = false;
    skyMesh.renderOrder = -10;
    this.scene.add(skyMesh);
    this.geometries.push(skyGeo);
    this.materials.push(this.skyMaterial);

    // 2. Central Mount Roraima Tepui (Draw call #2)
    const gridSegments = this.isMobile ? 160 : 260;
    const roraimaGeo = createRoraimaGeometry(gridSegments);
    this.tepuiMaterial = new ShaderMaterial({
      vertexShader: tepuiVert,
      fragmentShader: tepuiFrag,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir },
        uLaserY: { value: -0.4 },
        uLaserIntensity: { value: 0 },
        uLaserRadius: { value: 7.5 },
        uPointerWorld: { value: this.pointerWorld },
        uPointerActive: { value: 0 },
        uPointerHitRock: { value: 0 },
        uCameraPos: { value: this.camera.position },
        uIsDistant: { value: 0 },
        uStaticReveal: { value: 0 },
      },
    });
    const roraimaMesh = new Mesh(roraimaGeo, this.tepuiMaterial);
    this.scene.add(roraimaMesh);
    this.geometries.push(roraimaGeo);
    this.materials.push(this.tepuiMaterial);

    // 3. Merged Distant Kukenán & Horizon Silhouette Mesas (Draw call #3)
    const distantGeo = createDistantMesasGeometry();
    this.distantMaterial = this.tepuiMaterial.clone();
    this.distantMaterial.uniforms.uIsDistant!.value = 1;
    this.distantMaterial.uniforms.uSunDir!.value = this.sunDir;
    this.distantMaterial.uniforms.uCameraPos!.value = this.camera.position;
    const distantMesh = new Mesh(distantGeo, this.distantMaterial);
    this.scene.add(distantMesh);
    this.geometries.push(distantGeo);
    this.materials.push(this.distantMaterial);

    // 4. Volumetric 3-Layer Drifting Cloud Sea (Draw calls #4, #5, #6)
    const octaves = 4.0;
    for (const cfg of CLOUD_LAYER_CONFIGS) {
      const cloudGeo = createCloudLayerGeometry(cfg.size, cfg.height);
      const cloudMat = new ShaderMaterial({
        vertexShader: cloudVert,
        fragmentShader: cloudFrag,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uLayerHeight: { value: cfg.height },
          uSpeed: { value: cfg.speed },
          uDensity: { value: cfg.density },
          uOpacity: { value: cfg.opacity },
          uNoiseScale: { value: cfg.noiseScale },
          uOctaves: { value: octaves },
          uSunDir: { value: this.sunDir },
          uCameraPos: { value: this.camera.position },
          uLaserY: { value: -0.4 },
          uLaserIntensity: { value: 0 },
        },
      });
      const cloudMesh = new Mesh(cloudGeo, cloudMat);
      cloudMesh.renderOrder = cfg.renderOrder;
      this.scene.add(cloudMesh);
      this.geometries.push(cloudGeo);
      this.materials.push(cloudMat);
      this.cloudMaterials.push(cloudMat);
    }

    // 5. GPU LIDAR Point-Cloud Halo (Draw call #7)
    const pointCount = this.isMobile ? 7500 : 18000;
    const lidarGeo = createLidarPointsGeometry(pointCount);
    this.lidarMaterial = new ShaderMaterial({
      vertexShader: lidarVert,
      fragmentShader: lidarFrag,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uLaserY: { value: -0.4 },
        uLaserIntensity: { value: 0 },
        uLaserRadius: { value: 7.5 },
        uPointerWorld: { value: this.pointerWorld },
        uPointerActive: { value: 0 },
        uPointerHitRock: { value: 0 },
        uPixelRatio: { value: this.dpr },
        uMaxPointSize: { value: this.isMobile ? 2.6 : 3.2 },
        uStaticReveal: { value: 0 },
      },
    });
    const lidarPoints = new Points(lidarGeo, this.lidarMaterial);
    lidarPoints.renderOrder = 4;
    this.scene.add(lidarPoints);
    this.geometries.push(lidarGeo);
    this.materials.push(this.lidarMaterial);

    this.canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(this.canvas);

    // Autonomous inaugural LIDAR sweep settles cleanly back to calm graphite contours by ~1.4s.
    if (!this.reducedMotion) {
      this.startScanSweep(1.1, 0.65, false);
    } else {
      this.scrollProgress = 1.0;
      this.laserY = SUMMIT_ELEVATION_Y;
    }

    // Prime initial camera & render synchronously so frame 1 is painted immediately.
    this.cameraRig.update(this.camera, this.scrollProgress, 0.016);
    this.updateUniforms(0);
    this.post.render(this.scene, this.camera, 0, 0);

    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public setScrollProgress(progress: number): void {
    this.scrollProgress = clamp(progress, 0, 1);
  }

  public setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
    this.cameraRig.setReducedMotion(value);
    if (value) {
      this.scanActive = false;
      this.scanHolding = false;
      this.laserIntensity = 0;
      this.laserY = SUMMIT_ELEVATION_Y;
      this.callbacks.onScanStateChange(false);
    }
  }

  public setPointerScreen(clientX: number, clientY: number): void {
    if (this.reducedMotion) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);

    this.pointerOver = true;
    this.pointerNdc.set(ndcX, ndcY);
    this.cameraRig.setPointerNdc(ndcX, ndcY);

    // Analytic heightfield raymarch (< 0.02ms, zero mesh triangle raycasting)
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const { origin, direction } = this.raycaster.ray;
    const hit = raycastTepuiAnalytical(
      origin.x,
      origin.y,
      origin.z,
      direction.x,
      direction.y,
      direction.z,
    );
    if (hit) {
      this.pointerHitRockTarget = true;
      this.targetPointerWorld.set(hit.x, hit.y, hit.z);
      this.passiveLaserY = clamp(hit.y, 0.2, 10.35);
    } else {
      this.pointerHitRockTarget = false;
      this.passiveLaserY = clamp(1.2 + (ndcY * 0.5 + 0.5) * 9.0, 0.4, 10.2);
    }
  }

  public clearPointer(): void {
    this.pointerOver = false;
    this.pointerHitRockTarget = false;
    this.cameraRig.setPointerNdc(0, 0);
  }

  public triggerScan(holding = false): void {
    if (this.reducedMotion) {
      this.staticRevealTarget = 1;
      window.setTimeout(() => {
        if (!this.disposed) this.staticRevealTarget = 0;
      }, 950);
      return;
    }
    this.startScanSweep(2.2, 1.0, holding);
  }

  public releaseScanHold(): void {
    this.scanHolding = false;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.post.dispose();
    for (const geo of this.geometries) geo.dispose();
    for (const mat of this.materials) mat.dispose();
    this.renderer.dispose();
  }

  private startScanSweep(duration: number, peakPower: number, holding: boolean): void {
    this.scanActive = true;
    this.scanHolding = holding;
    this.scanElapsed = 0;
    this.scanDuration = duration;
    this.scanPeakPower = peakPower;
    this.scanCrossedSummit = false;
    this.laserY = -0.4;
    this.callbacks.onScanStateChange(true);
  }

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.callbacks.onContextLost();
  };

  private readonly handleResize = (): void => {
    if (this.disposed) return;
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    if (width <= 0 || height <= 0) return;

    this.isMobile = window.matchMedia('(max-width: 768px), (pointer: coarse)').matches;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2.0);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.cameraRig.setViewport(width, height);
    this.post.resize(width, height, this.dpr);
    this.lidarMaterial.uniforms.uPixelRatio!.value = this.dpr;
    this.lidarMaterial.uniforms.uMaxPointSize!.value = this.isMobile ? 2.6 : 3.2;
  };

  private updateUniforms(dt: number): void {
    // Re-evaluate analytic rock hit while pointer stays in viewport so scrolling into Act 3
    // sky immediately clears stale cliff hits without waiting for pointer movement.
    if (this.pointerOver && !this.reducedMotion) {
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const { origin, direction } = this.raycaster.ray;
      const hit = raycastTepuiAnalytical(
        origin.x,
        origin.y,
        origin.z,
        direction.x,
        direction.y,
        direction.z,
      );
      if (hit) {
        this.pointerHitRockTarget = true;
        this.targetPointerWorld.set(hit.x, hit.y, hit.z);
        this.passiveLaserY = clamp(hit.y, 0.2, 10.35);
      } else {
        this.pointerHitRockTarget = false;
      }
    }

    const damp = 1 - Math.exp(-8.5 * dt);
    this.pointerWorld.lerp(this.targetPointerWorld, damp);

    const targetPtrActive = this.pointerOver && !this.reducedMotion ? 1 : 0;
    this.pointerActive += (targetPtrActive - this.pointerActive) * (1 - Math.exp(-6.0 * dt));

    const summitCalm = 1 - smoothstep01((this.scrollProgress - 0.72) / 0.16) * 0.65;
    const targetHitRock =
      this.pointerOver && this.pointerHitRockTarget && !this.reducedMotion ? summitCalm : 0;
    this.pointerHitRock += (targetHitRock - this.pointerHitRock) * (1 - Math.exp(-7.5 * dt));

    // Reduced-motion gentle static contour fade
    this.staticReveal += (this.staticRevealTarget - this.staticReveal) * (1 - Math.exp(-8.0 * dt));

    let scanPeakForPost = 0;

    if (this.scanActive) {
      this.scanElapsed += dt;
      const t = this.scanElapsed / this.scanDuration;
      if (t < 1.0) {
        const eased = scanEase(t);
        const startY = this.scrollProgress > 0.72 ? 9.35 : 0.2;
        this.laserY = startY + eased * (10.65 - startY);
        const fadeIn = smoothstep01(t / 0.14);
        const fadeOut = 1 - smoothstep01((t - 0.76) / 0.24);
        this.laserIntensity = fadeIn * fadeOut * this.scanPeakPower;
        this.laserRadius = 90.0;
        scanPeakForPost = fadeIn * fadeOut * this.scanPeakPower;

        if (!this.scanCrossedSummit && this.laserY >= 10.0) {
          this.scanCrossedSummit = true;
          this.callbacks.onSummitCross();
        }
      } else if (this.scanHolding) {
        // Loop continuous elevation pulse while user holds pointer / SCAN
        this.scanElapsed = 0;
        this.scanCrossedSummit = false;
      } else {
        this.scanActive = false;
        this.callbacks.onScanStateChange(false);
      }
    } else {
      // Passive pointer elevation slice decays briskly to quiet graphite contours
      this.laserIntensity += (0 - this.laserIntensity) * (1 - Math.exp(-8.5 * dt));
      const targetY = this.pointerOver
        ? this.passiveLaserY
        : 1.8 + this.scrollProgress * 8.3;
      this.laserY += (targetY - this.laserY) * (1 - Math.exp(-7.5 * dt));
      this.laserRadius += (7.5 - this.laserRadius) * (1 - Math.exp(-4.5 * dt));
    }

    const activeTime = this.reducedMotion ? 0 : this.elapsed;
    this.skyMaterial.uniforms.uTime!.value = activeTime;

    this.tepuiMaterial.uniforms.uTime!.value = activeTime;
    this.tepuiMaterial.uniforms.uLaserY!.value = this.laserY;
    this.tepuiMaterial.uniforms.uLaserIntensity!.value = this.laserIntensity;
    this.tepuiMaterial.uniforms.uLaserRadius!.value = this.laserRadius;
    this.tepuiMaterial.uniforms.uPointerActive!.value = this.pointerActive;
    this.tepuiMaterial.uniforms.uPointerHitRock!.value = this.pointerHitRock;
    this.tepuiMaterial.uniforms.uStaticReveal!.value = this.staticReveal;

    this.distantMaterial.uniforms.uTime!.value = activeTime;

    for (const cloudMat of this.cloudMaterials) {
      cloudMat.uniforms.uTime!.value = activeTime;
      cloudMat.uniforms.uLaserY!.value = this.laserY;
      cloudMat.uniforms.uLaserIntensity!.value = this.laserIntensity;
    }

    this.lidarMaterial.uniforms.uTime!.value = activeTime;
    this.lidarMaterial.uniforms.uLaserY!.value = this.laserY;
    this.lidarMaterial.uniforms.uLaserIntensity!.value = this.laserIntensity;
    this.lidarMaterial.uniforms.uLaserRadius!.value = this.laserRadius;
    this.lidarMaterial.uniforms.uPointerActive!.value = this.pointerActive;
    this.lidarMaterial.uniforms.uPointerHitRock!.value = this.pointerHitRock;
    this.lidarMaterial.uniforms.uStaticReveal!.value = this.staticReveal;

    // Emit high-frequency telemetry directly to imperative DOM ref subscriber (0 Vue re-renders)
    const displayY =
      this.scanActive || this.pointerOver
        ? this.laserY
        : clamp(this.camera.position.y - 0.5, 0.0, SUMMIT_ELEVATION_Y);
    const altMeters = clamp(worldYToAltitudeMeters(displayY), 1800, 2810);
    const normAlt = clamp((altMeters - 1800) / (2810 - 1800), 0, 1);

    if (
      Math.abs(altMeters - this.lastReportedAlt) >= 1 ||
      Math.abs(normAlt - this.lastReportedNorm) >= 0.002 ||
      this.scanActive !== this.lastReportedScanning
    ) {
      this.lastReportedAlt = altMeters;
      this.lastReportedNorm = normAlt;
      this.lastReportedScanning = this.scanActive;
      this.callbacks.onTelemetryFrame({
        altitudeMeters: altMeters,
        normalizedAltitude: normAlt,
        laserY: this.laserY,
        isScanning: this.scanActive,
      });
    }

    this.post.render(this.scene, this.camera, activeTime, scanPeakForPost);
  }

  private readonly loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDtMs = now - this.lastTimestamp;
    this.lastTimestamp = now;
    const dt = Math.min(rawDtMs / 1000, 0.05);

    if (!document.hidden) {
      if (!this.reducedMotion) {
        this.elapsed += dt;
      }

      // Rolling 30-frame adaptive quality safeguard
      if (this.post.isBloomEnabled() && rawDtMs > 0 && rawDtMs < 150) {
        this.frameTimeAccum += rawDtMs;
        this.frameSampleCount++;
        if (this.frameSampleCount >= 30) {
          const avgMs = this.frameTimeAccum / this.frameSampleCount;
          if (avgMs > 22.5) {
            this.post.setBloomEnabled(false);
          }
          this.frameTimeAccum = 0;
          this.frameSampleCount = 0;
        }
      }

      this.cameraRig.update(this.camera, this.scrollProgress, dt);
      this.updateUniforms(dt);
    }
  };
}
