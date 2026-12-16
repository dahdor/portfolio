import * as THREE from 'three';
import postFxFrag from '../shaders/postFX.glsl?raw';
import { AudioEngine } from '../audio/AudioEngine';
import { HudController } from '../hud/HudController';
import { CanyonSystem, TUNNEL_LOOP_LENGTH } from '../world/CanyonSystem';
import { CraftMesh } from '../world/CraftMesh';
import { MonolithField } from '../world/MonolithField';
import { SlipstreamRibbon } from '../world/SlipstreamRibbon';
import { SpeedFilaments } from '../world/SpeedFilaments';
import { FlightPhysics } from './FlightPhysics';
import { InputManager } from './InputManager';
import { createStudioEnvironment } from './StudioEnv';

const POST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export class Experience {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly studioEnv: THREE.Texture;

  private readonly canyon: CanyonSystem;
  private readonly monoliths: MonolithField;
  private readonly craft: CraftMesh;
  private readonly ribbon: SlipstreamRibbon;
  private readonly filaments: SpeedFilaments;

  private readonly physics: FlightPhysics;
  private readonly input: InputManager;
  private readonly audio: AudioEngine;
  private readonly hud: HudController;

  private postTarget: THREE.WebGLRenderTarget | null = null;
  private postScene: THREE.Scene | null = null;
  private postCamera: THREE.OrthographicCamera | null = null;
  private postMaterial: THREE.ShaderMaterial | null = null;
  private postQuadGeo: THREE.PlaneGeometry | null = null;

  private isTier2 = false;
  private reducedMotion = false;
  private isDisposed = false;
  private contextLostTimer: number | null = null;
  private rafId = 0;

  private lastTimeMs = performance.now();
  private elapsed = 0;
  private travelZ = 0;

  private lowFpsAccum = 0;
  private smoothFps = 60;

  private readonly camPos = new THREE.Vector3(0, 2.6, 8.4);
  private readonly lookTarget = new THREE.Vector3(0, 2.2, -26);
  private readonly nozzleWorld = new THREE.Vector3();
  private readonly leftTipWorld = new THREE.Vector3();
  private readonly rightTipWorld = new THREE.Vector3();
  private readonly rollAxis = new THREE.Vector3(0, 0, 1);
  private readonly rollQuat = new THREE.Quaternion();

  private readonly onFatalContextLost: () => void;
  private readonly ac = new AbortController();

  constructor(
    canvas: HTMLCanvasElement,
    hud: HudController,
    onFatalContextLost: () => void
  ) {
    this.canvas = canvas;
    this.hud = hud;
    this.onFatalContextLost = onFatalContextLost;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    });

    const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
    const maxTex = this.renderer.capabilities.maxTextureSize;
    this.isTier2 = isCoarsePointer || maxTex < 8192;

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = this.isTier2
      ? THREE.ACESFilmicToneMapping
      : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#EAE8E2');

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.25, 340);
    this.camera.position.copy(this.camPos);

    // Localized craft studio lighting + procedural PMREM softbox reflections
    this.studioEnv = createStudioEnvironment(this.renderer);
    this.scene.environment = this.studioEnv;

    const keyLight = new THREE.DirectionalLight('#FFFDF7', 1.85);
    keyLight.position.set(6, 23.5, -6);
    this.scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight('#F5F3ED', '#B8B3A8', 1.15);
    this.scene.add(hemiLight);

    // World architecture & actors (strictly <= 10 draw calls total)
    this.canyon = new CanyonSystem();
    this.scene.add(this.canyon.group);

    this.monoliths = new MonolithField();
    this.scene.add(this.monoliths.mesh);

    this.craft = new CraftMesh();
    this.scene.add(this.craft.group);

    this.ribbon = new SlipstreamRibbon();
    this.scene.add(this.ribbon.mesh);

    this.filaments = new SpeedFilaments();
    this.filaments.setTier2(this.isTier2);
    this.scene.add(this.filaments.mesh);

    if (!this.isTier2) {
      this.setupPostFX();
    }

    this.physics = new FlightPhysics();
    this.audio = new AudioEngine();
    this.input = new InputManager(canvas, hud.boostPill, {
      onSteerEngage: () => {
        if (this.physics.setMode('steer', this.input)) {
          this.hud.setMode('steer');
        }
      },
      onBoostChange: () => {},
      onModeToggleShortcut: () => this.toggleMode(),
      onSoundToggleShortcut: () => this.toggleSound(),
    });

    this.setupMotionPreference();
    this.bindLifecycleEvents();
    this.handleResize();

    this.hud.setMode(this.physics.mode);
    this.hud.setSoundEnabled(this.audio.enabled);

    this.lastTimeMs = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private setupPostFX(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.0);

    this.postTarget = new THREE.WebGLRenderTarget(
      Math.floor(w * dpr),
      Math.floor(h * dpr),
      {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      }
    );

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postQuadGeo = new THREE.PlaneGeometry(2, 2);
    this.postMaterial = new THREE.ShaderMaterial({
      vertexShader: POST_VERT,
      fragmentShader: postFxFrag,
      uniforms: {
        tDiffuse: { value: this.postTarget.texture },
        uTime: { value: 0 },
        uBoost: { value: 0 },
        uGrazePulse: { value: 0 },
        uExposure: { value: 1.06 },
      },
      depthWrite: false,
      depthTest: false,
    });
    const quad = new THREE.Mesh(this.postQuadGeo, this.postMaterial);
    this.postScene.add(quad);
  }

  private downgradeToTier2(): void {
    if (this.isTier2) return;
    this.isTier2 = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.filaments.setTier2(true);

    this.postTarget?.dispose();
    this.postMaterial?.dispose();
    this.postQuadGeo?.dispose();
    this.postTarget = null;
    this.postScene = null;
    this.postCamera = null;
    this.postMaterial = null;
    this.postQuadGeo = null;

    this.handleResize();
  }

  private setupMotionPreference(): void {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (matches: boolean): void => {
      this.reducedMotion = matches;
      this.physics.setReducedMotion(matches);
    };
    apply(mq.matches);
    mq.addEventListener('change', (e) => apply(e.matches), { signal: this.ac.signal });
  }

  private bindLifecycleEvents(): void {
    const opts = { signal: this.ac.signal };

    window.addEventListener('resize', () => this.handleResize(), opts);

    this.canvas.addEventListener(
      'webglcontextlost',
      (e: Event) => {
        e.preventDefault();
        window.cancelAnimationFrame(this.rafId);
        if (this.contextLostTimer !== null) {
          window.clearTimeout(this.contextLostTimer);
        }
        this.contextLostTimer = window.setTimeout(() => {
          this.dispose();
          this.onFatalContextLost();
        }, 1500);
      },
      opts
    );

    this.canvas.addEventListener(
      'webglcontextrestored',
      () => {
        if (this.contextLostTimer !== null) {
          window.clearTimeout(this.contextLostTimer);
          this.contextLostTimer = null;
        }
        this.lastTimeMs = performance.now();
        this.rafId = window.requestAnimationFrame(this.tick);
      },
      opts
    );
  }

  public toggleMode(): void {
    const next = this.physics.mode === 'auto' ? 'steer' : 'auto';
    if (this.physics.setMode(next, this.input)) {
      this.hud.setMode(next);
    }
  }

  public toggleSound(): void {
    const enabled = this.audio.toggle();
    this.hud.setSoundEnabled(enabled);
  }

  private handleResize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const maxDpr = this.isTier2 ? 1.5 : 2.0;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.physics.setAspect(aspect);

    if (this.postTarget) {
      this.postTarget.setSize(Math.floor(w * dpr), Math.floor(h * dpr));
    }
  }

  private readonly tick = (nowMs: number): void => {
    if (this.isDisposed) return;
    this.rafId = window.requestAnimationFrame(this.tick);

    const rawDt = Math.max(0.001, (nowMs - this.lastTimeMs) * 0.001);
    this.lastTimeMs = nowMs;

    if (document.hidden) return;

    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    // Adaptive FPS watchdog for Tier 1 -> Tier 2 seamless downshift
    if (!this.isTier2 && rawDt < 0.2) {
      const instFps = 1 / rawDt;
      this.smoothFps += (instFps - this.smoothFps) * 0.08;
      if (this.smoothFps < 52) {
        this.lowFpsAccum += dt;
        if (this.lowFpsAccum >= 2.0) {
          this.downgradeToTier2();
        }
      } else {
        this.lowFpsAccum = Math.max(0, this.lowFpsAccum - dt * 0.5);
      }
    }

    // 1. Flight physics & autopilot
    this.physics.update(dt, this.elapsed, this.monoliths.monoliths, this.input, (mode) => {
      this.hud.setMode(mode);
    });

    const speed = this.physics.worldSpeed;
    this.travelZ = (this.travelZ + speed * dt) % TUNNEL_LOOP_LENGTH;

    // 2. Monolith current, near-miss grazes & elastic deflections
    const interaction = this.monoliths.update(
      dt,
      speed,
      this.travelZ,
      this.physics.pos,
      this.reducedMotion
    );

    if (interaction.grazed) {
      this.hud.incrementClearances();
      this.audio.triggerNearMiss(interaction.grazeSide);
    }
    if (interaction.deflected) {
      this.audio.triggerDeflection();
    }
    this.physics.applyMonolithInteraction(interaction);

    // 3. Update craft transform & afterburner shader
    this.craft.group.position.copy(this.physics.pos);
    this.craft.group.rotation.set(
      this.physics.pitch,
      this.physics.yaw,
      this.physics.roll,
      'YXZ'
    );
    this.craft.group.updateMatrixWorld();
    this.craft.update(this.elapsed, this.physics.boostFactor, this.physics.grazePulse);

    // 4. Update crimson slipstream ribbon & wingtip micro-vortices
    this.nozzleWorld.copy(this.craft.nozzleLocalOffset).applyMatrix4(this.craft.group.matrixWorld);
    this.leftTipWorld.copy(this.craft.leftTipLocalOffset).applyMatrix4(this.craft.group.matrixWorld);
    this.rightTipWorld.copy(this.craft.rightTipLocalOffset).applyMatrix4(this.craft.group.matrixWorld);

    this.ribbon.update(
      dt,
      this.elapsed,
      speed,
      this.camera.position.z,
      this.nozzleWorld,
      this.leftTipWorld,
      this.rightTipWorld,
      this.physics.roll,
      this.physics.boostFactor,
      this.physics.grazePulse
    );

    // 5. Update brutalist concrete canyon & peripheral speed filaments
    this.canyon.update(
      dt,
      speed,
      this.travelZ,
      this.physics.pos,
      this.physics.roll,
      this.physics.boostFactor
    );
    this.filaments.update(dt, speed, this.physics.boostFactor, this.reducedMotion);

    // 6. Chase camera choreography (responsive portrait/desktop FOV, banking follow, boost tremor)
    const isPortrait = this.camera.aspect < 1.0;
    const camLerp = 1 - Math.exp(-6.5 * dt);
    const goalCamX = this.physics.pos.x * 0.48;
    const goalCamY = this.physics.pos.y * 0.68 + (isPortrait ? 1.55 : 1.75);
    const goalCamZ = (isPortrait ? 9.2 : 8.4) - this.physics.boostFactor * 0.72;

    this.camPos.x += (goalCamX - this.camPos.x) * camLerp;
    this.camPos.y += (goalCamY - this.camPos.y) * camLerp;
    this.camPos.z += (goalCamZ - this.camPos.z) * camLerp;

    let tremorX = 0;
    let tremorY = 0;
    if (!this.reducedMotion && this.physics.boostFactor > 0.15) {
      const amp = ((this.physics.boostFactor - 0.15) / 0.85) * 0.016;
      tremorX = (Math.sin(this.elapsed * 67.0) * 0.6 + Math.sin(this.elapsed * 113.0) * 0.4) * amp;
      tremorY = (Math.cos(this.elapsed * 79.0) * 0.6 + Math.sin(this.elapsed * 131.0) * 0.4) * amp;
    }

    this.camera.position.set(this.camPos.x + tremorX, this.camPos.y + tremorY, this.camPos.z);

    // Slight downward look bias in portrait mode keeps craft elevated above thumb drag zone
    const portraitLookBias = isPortrait ? -0.55 : -0.15;
    this.lookTarget.set(
      this.physics.pos.x * 0.56,
      this.physics.pos.y * 0.62 + portraitLookBias,
      -26
    );
    this.camera.lookAt(this.lookTarget);

    // Subtle 14% banking horizon tilt
    this.rollQuat.setFromAxisAngle(this.rollAxis, this.physics.roll * 0.14);
    this.camera.quaternion.multiply(this.rollQuat);

    const baseFov = isPortrait ? 58 : 48;
    const maxFov = isPortrait ? 70 : 62;
    const targetFov = this.reducedMotion
      ? baseFov
      : THREE.MathUtils.lerp(baseFov, maxFov, this.physics.boostFactor) +
        this.physics.grazePulse * 1.8;

    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // 7. Render (Tier 1 single-pass postFX or Tier 2 direct framebuffer)
    if (!this.isTier2 && this.postTarget && this.postScene && this.postCamera && this.postMaterial) {
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.setRenderTarget(this.postTarget);
      this.renderer.render(this.scene, this.camera);

      this.postMaterial.uniforms.uTime.value = this.elapsed;
      this.postMaterial.uniforms.uBoost.value = this.physics.boostFactor;
      this.postMaterial.uniforms.uGrazePulse.value = this.physics.grazePulse;

      this.renderer.setRenderTarget(null);
      this.renderer.render(this.postScene, this.postCamera);
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // 8. Sync HUD telemetry & procedural audio
    this.hud.updateFrame(
      this.physics.displayKmh,
      this.physics.boostFactor,
      this.input.hasSteered,
      this.input.hasBoosted
    );
    this.audio.update(this.physics.boostFactor, speed);
  };

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    window.cancelAnimationFrame(this.rafId);
    if (this.contextLostTimer !== null) {
      window.clearTimeout(this.contextLostTimer);
    }
    this.ac.abort();
    this.input.dispose();
    this.audio.dispose();
    this.canyon.dispose();
    this.monoliths.dispose();
    this.craft.dispose();
    this.ribbon.dispose();
    this.filaments.dispose();
    this.studioEnv.dispose();
    this.postTarget?.dispose();
    this.postMaterial?.dispose();
    this.postQuadGeo?.dispose();
    this.renderer.dispose();
  }
}
