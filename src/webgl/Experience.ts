import * as THREE from 'three';
import { CameraRig } from './CameraRig';
import { Monolith } from './Monolith';
import { PostPipeline } from './post/PostPipeline';
import {
  detectInitialQuality,
  FrameWatchdog,
  QUALITY_PROFILES,
  stepDownTier,
  type QualityTier,
} from './quality';
import { SkyDome } from './SkyDome';
import { StormRig, type StormAudioBridge } from './StormRig';
import { WaterPlane } from './WaterPlane';

export class Experience {
  readonly storm: StormRig;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly skyDome: SkyDome;
  private readonly monolith: Monolith;
  private readonly waterPlane: WaterPlane;
  private readonly postPipeline: PostPipeline;
  private readonly watchdog = new FrameWatchdog();

  private readonly ambientLight: THREE.HemisphereLight;
  private readonly stormDirLight: THREE.DirectionalLight;
  private readonly corePointLight: THREE.PointLight;

  private qualityTier: QualityTier;
  private width = window.innerWidth;
  private height = window.innerHeight;
  private contextLost = false;

  private readonly handleContextLost: (event: Event) => void;
  private readonly handleContextRestored: () => void;

  constructor(canvas: HTMLCanvasElement, reducedMotion: boolean) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor('#030406', 1);

    const gl = this.renderer.getContext();
    this.qualityTier = detectInitialQuality(gl);
    const profile = QUALITY_PROFILES[this.qualityTier];

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxDpr));
    this.renderer.setSize(this.width, this.height, false);

    this.scene = new THREE.Scene();
    this.storm = new StormRig(reducedMotion);
    this.cameraRig = new CameraRig(this.width / Math.max(this.height, 1), reducedMotion);

    // Subtle brooding nocturnal lighting + dynamic storm key light + internal core bounce
    this.ambientLight = new THREE.HemisphereLight('#232C40', '#05070C', 0.34);
    this.scene.add(this.ambientLight);

    this.stormDirLight = new THREE.DirectionalLight('#7B8AA8', 0.25);
    this.stormDirLight.position.set(-12, 18, -32);
    this.scene.add(this.stormDirLight);

    this.corePointLight = new THREE.PointLight('#D91632', 0, 14, 2.0);
    this.corePointLight.position.set(0, 3.8, 0.0);
    this.scene.add(this.corePointLight);

    this.skyDome = new SkyDome();
    this.scene.add(this.skyDome.mesh);

    this.monolith = new Monolith();
    this.scene.add(this.monolith.group);

    this.waterPlane = new WaterPlane(profile, this.width, this.height);
    this.scene.add(this.waterPlane.mesh);

    this.postPipeline = new PostPipeline(
      this.renderer,
      this.scene,
      this.cameraRig.camera,
      profile,
      reducedMotion,
    );
    this.postPipeline.setSize(this.width, this.height);

    this.handleContextLost = (event: Event) => {
      event.preventDefault();
      this.contextLost = true;
    };
    this.handleContextRestored = () => {
      this.contextLost = false;
      this.resize(window.innerWidth, window.innerHeight);
    };

    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  async compile(): Promise<void> {
    if (typeof this.renderer.compileAsync === 'function') {
      await this.renderer.compileAsync(this.scene, this.cameraRig.camera);
    } else {
      this.renderer.compile(this.scene, this.cameraRig.camera);
    }
  }

  setAudioBridge(bridge: StormAudioBridge): void {
    this.storm.setAudioBridge(bridge);
  }

  setReducedMotion(reduced: boolean): void {
    this.storm.setReducedMotion(reduced);
    this.cameraRig.setReducedMotion(reduced);
    this.postPipeline.setReducedMotion(reduced);
  }

  setPointer(ndcX: number, ndcY: number, injectWake: boolean): void {
    this.cameraRig.setPointerNdc(ndcX, ndcY);
    if (injectWake) {
      this.waterPlane.injectPointerRipple(ndcX, ndcY, this.cameraRig.camera, this.storm.state.time, 0.72);
    }
  }

  injectImpactRipple(ndcX: number, ndcY: number): void {
    this.waterPlane.injectPointerRipple(ndcX, ndcY, this.cameraRig.camera, this.storm.state.time, 1.0);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);

    const profile = QUALITY_PROFILES[this.qualityTier];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxDpr));
    this.renderer.setSize(this.width, this.height, false);
    this.waterPlane.resize(this.width, this.height);
    this.postPipeline.setSize(this.width, this.height);
  }

  renderFrame(dt: number, scrollProgress: number): void {
    if (this.contextLost) return;

    if (this.watchdog.tick(dt)) {
      const nextTier = stepDownTier(this.qualityTier);
      if (nextTier) {
        this.applyQualityTier(nextTier);
      }
    }

    this.storm.update(dt, scrollProgress);
    const s = this.storm.state;

    this.cameraRig.update(
      scrollProgress,
      s.charge,
      s.time,
      dt,
      this.width / Math.max(this.height, 1),
    );

    // Sync scene lights to Catatumbo storm state
    this.stormDirLight.position.copy(s.flashDir).multiplyScalar(42);
    this.stormDirLight.color.copy(s.flashColor);
    this.stormDirLight.intensity = 0.2 + s.flashIntensity * 1.85 + s.spriteIntensity * 1.15;

    this.ambientLight.intensity = 0.28 + s.flashIntensity * 0.38 + s.spriteAfterglow * 0.26;

    const coreEnergy = s.charge * 2.2 + s.discharge * 4.8 + s.inducedFlash * 0.9 + s.heartline * 0.7;
    this.corePointLight.intensity = coreEnergy;

    this.skyDome.update(s, this.cameraRig.camera.position);
    this.monolith.update(s, dt);
    this.waterPlane.update(s);

    // Render 0.5x planar reflection on HIGH tier before main post-processed frame
    this.waterPlane.renderPlanarReflection(this.renderer, this.scene, this.cameraRig.camera);
    this.postPipeline.render(s, dt);
  }

  private applyQualityTier(nextTier: QualityTier): void {
    this.qualityTier = nextTier;
    const profile = QUALITY_PROFILES[nextTier];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maxDpr));
    this.renderer.setSize(this.width, this.height, false);
    this.waterPlane.applyQuality(profile, this.width, this.height);
    this.postPipeline.applyQuality(profile);
    this.watchdog.reset();
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.postPipeline.dispose();
    this.waterPlane.dispose();
    this.monolith.dispose();
    this.skyDome.dispose();
    this.renderer.dispose();
  }
}
