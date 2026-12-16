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

const ENV_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ENV_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vDir;

  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;

    // Deep nocturnal storm sky + cool moonlit cloud horizon band for volcanic basalt IBL
    vec3 zenith = vec3(0.008, 0.012, 0.022);
    vec3 horizon = vec3(0.085, 0.118, 0.175);
    vec3 nadir = vec3(0.012, 0.016, 0.024);

    float upBand = exp(-max(y, 0.0) * 4.2);
    vec3 col = y >= 0.0
      ? mix(zenith, horizon, upBand * 0.85)
      : mix(nadir, horizon * 0.42, exp(y * 5.0));

    // High overhead nocturnal moonlight key lobe so basalt facets separate cleanly without side-grazing white glare
    vec3 moonKey = normalize(vec3(-0.28, 0.72, 0.63));
    float keyLobe = pow(max(dot(d, moonKey), 0.0), 5.0);
    col += vec3(0.12, 0.16, 0.24) * keyLobe;

    // Secondary storm-anvil cool rim from behind-right
    vec3 anvilRim = normalize(vec3(0.62, 0.22, -0.75));
    float rimLobe = pow(max(dot(d, anvilRim), 0.0), 10.0);
    col += vec3(0.16, 0.21, 0.32) * rimLobe;

    // Subtle specular cloud band modulation across azimuth
    float cloudStrata = 0.5 + 0.5 * sin(atan(d.z, d.x) * 3.0 + y * 9.0);
    col += vec3(0.032, 0.044, 0.068) * exp(-abs(y - 0.14) * 10.0) * cloudStrata;

    gl_FragColor = vec4(col, 1.0);
  }
`;

function createNocturnalEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const envGeo = new THREE.SphereGeometry(20, 32, 24);
  const envMat = new THREE.ShaderMaterial({
    vertexShader: ENV_VERT,
    fragmentShader: ENV_FRAG,
    side: THREE.BackSide,
  });
  const envMesh = new THREE.Mesh(envGeo, envMat);
  envScene.add(envMesh);

  const envRT = pmrem.fromScene(envScene, 0.035);

  envGeo.dispose();
  envMat.dispose();
  pmrem.dispose();
  return envRT;
}

export class Experience {
  readonly storm: StormRig;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly cameraRig: CameraRig;
  private readonly skyDome: SkyDome;
  private readonly monolith: Monolith;
  private readonly waterPlane: WaterPlane;
  private readonly postPipeline: PostPipeline;
  private readonly watchdog = new FrameWatchdog();

  private readonly ambientLight: THREE.HemisphereLight;
  private readonly moonKeyLight: THREE.DirectionalLight;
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
      antialias: true,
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
    this.envRT = createNocturnalEnvironment(this.renderer);
    this.scene.environment = this.envRT.texture;

    this.storm = new StormRig(reducedMotion);
    this.cameraRig = new CameraRig(this.width / Math.max(this.height, 1), reducedMotion);

    // Brooding nocturnal hemisphere + soft directional moon key so volcanic basalt relief reads in stillness
    this.ambientLight = new THREE.HemisphereLight('#2C3952', '#060910', 0.48);
    this.scene.add(this.ambientLight);

    this.moonKeyLight = new THREE.DirectionalLight('#6C80A6', 0.28);
    this.moonKeyLight.position.set(-6, 26, 16);
    this.scene.add(this.moonKeyLight);

    this.stormDirLight = new THREE.DirectionalLight('#8697B8', 0.22);
    this.stormDirLight.position.set(-12, 18, -32);
    this.scene.add(this.stormDirLight);

    this.corePointLight = new THREE.PointLight('#D91632', 0, 14, 2.0);
    this.corePointLight.position.set(0, 3.8, 0.25);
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
      this.waterPlane.injectPointerRipple(ndcX, ndcY, this.cameraRig.camera, this.storm.state.time, 0.85);
    }
  }

  injectImpactRipple(ndcX: number, ndcY: number): void {
    this.waterPlane.injectPointerRipple(ndcX, ndcY, this.cameraRig.camera, this.storm.state.time, 1.15);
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

    // Sync directional storm key light cleanly to silver sheet lightning vs deep crimson Red Sprite
    const spriteBias = THREE.MathUtils.smoothstep(s.spriteIntensity + s.spriteAfterglow * 0.5, 0.08, 0.45);
    this.stormDirLight.position
      .copy(spriteBias > 0.35 ? s.spriteDir : s.flashDir)
      .multiplyScalar(42);
    this.stormDirLight.color.copy(s.flashColor);
    this.stormDirLight.intensity = 0.24 + s.flashIntensity * 1.45 + s.spriteIntensity * 1.15;

    this.ambientLight.intensity = 0.48 + s.flashIntensity * 0.28 + s.spriteAfterglow * 0.14;
    this.moonKeyLight.intensity = 0.28 + s.ambientBreath * 0.06;

    const coreEnergy = s.charge * 1.9 + s.discharge * 3.8 + s.inducedFlash * 0.65 + s.heartline * 0.95;
    this.corePointLight.intensity = coreEnergy;

    this.skyDome.update(s, this.cameraRig.camera.position);
    this.monolith.update(s, dt);
    this.waterPlane.update(s);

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
    this.envRT.dispose();
    this.renderer.dispose();
  }
}
