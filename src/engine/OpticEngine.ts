import * as THREE from 'three';
import { CrystalAudio } from '../audio/CrystalAudio';
import { InputController } from './InputController';
import { LensPhysics } from './LensPhysics';
import { PosterCanvas } from './PosterCanvas';
import snoise3dGlsl from './shaders/snoise3d.glsl?raw';
import lensVertGlsl from './shaders/lens.vert.glsl?raw';
import lensBackFragGlsl from './shaders/lensBack.frag.glsl?raw';
import lensFragGlsl from './shaders/lens.frag.glsl?raw';
import fullscreenVertGlsl from './shaders/fullscreen.vert.glsl?raw';
import paperFragGlsl from './shaders/paper.frag.glsl?raw';
import blitFragGlsl from './shaders/blit.frag.glsl?raw';

export interface OpticEngineCallbacks {
  onFirstInteract: () => void;
  onAudioChange: (enabled: boolean) => void;
  onContextLost: (lost: boolean) => void;
  onReducedMotionChange: (reduced: boolean) => void;
}

const CAMERA_FOV = 34;
const CAMERA_Z = 8.2;
const WORLD_HEIGHT = 2 * CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV * 0.5));

export class OpticEngine {
  private canvas: HTMLCanvasElement;
  private callbacks: OpticEngineCallbacks;

  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private quadCamera: THREE.OrthographicCamera;

  private quadGeo: THREE.PlaneGeometry;
  private lensGeo: THREE.IcosahedronGeometry;

  private paperScene: THREE.Scene;
  private blitScene: THREE.Scene;
  private lensBackScene: THREE.Scene;
  private lensFrontScene: THREE.Scene;

  private paperMaterial: THREE.ShaderMaterial;
  private blitMaterial: THREE.ShaderMaterial;
  private lensBackMaterial: THREE.ShaderMaterial;
  private lensFrontMaterial: THREE.ShaderMaterial;

  private lensBackMesh: THREE.Mesh;
  private lensFrontMesh: THREE.Mesh;

  private posterCanvas: PosterCanvas;
  private posterRT: THREE.WebGLRenderTarget;
  private backFaceRT: THREE.WebGLRenderTarget;
  private backFaceType: THREE.TextureDataType;

  private physics: LensPhysics;
  private input: InputController;
  private audio: CrystalAudio;

  private sharedUniforms: {
    uTime: { value: number };
    uReducedMotion: { value: number };
    uVelocity: { value: THREE.Vector2 };
    uSpeed: { value: number };
    uPressSquash: { value: number };
    uPulses: { value: THREE.Vector4[] };
    uPulseAmp: { value: number[] };
  };

  private drawSize = new THREE.Vector2(1, 1);
  private projCenter = new THREE.Vector3();
  private projRight = new THREE.Vector3();
  private projTop = new THREE.Vector3();
  private velDir = new THREE.Vector2(1, 0);

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private disposed = false;
  private contextLost = false;
  private paused = false;

  private viewportW = 1;
  private viewportH = 1;
  private dprCap = 2;
  private isMobileDevice = false;
  private degradedTier = false;
  private frameTimes: number[] = [];
  private resizeTimer: number | null = null;

  private reducedMotionQuery: MediaQueryList;
  private finePointerQuery: MediaQueryList;

  constructor(canvas: HTMLCanvasElement, callbacks: OpticEngineCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
    this.isMobileDevice = !this.finePointerQuery.matches || window.innerWidth < 640;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      depth: true,
      stencil: false,
    });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;

    const gl = this.renderer.getContext();
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    const supportsHalfFloatRT =
      (isWebGL2 && Boolean(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'))) ||
      (!isWebGL2 && Boolean(gl.getExtension('OES_texture_half_float') && gl.getExtension('EXT_color_buffer_half_float')));
    this.backFaceType = supportsHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 30);
    this.camera.position.set(0, 0, CAMERA_Z);
    this.camera.lookAt(0, 0, 0);

    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.posterCanvas = new PosterCanvas();
    this.physics = new LensPhysics();
    this.physics.reducedMotion = this.reducedMotionQuery.matches;
    this.audio = new CrystalAudio();

    this.physics.onRicochet = (ev) => {
      this.audio.playRicochet(ev.normX, ev.impactSpeed);
    };

    this.posterRT = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.posterRT.texture.colorSpace = THREE.NoColorSpace;

    const backSize = this.isMobileDevice ? 512 : 1024;
    this.backFaceRT = new THREE.WebGLRenderTarget(backSize, backSize, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: this.backFaceType,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.backFaceRT.texture.colorSpace = THREE.NoColorSpace;

    const lensVertexSource = `${snoise3dGlsl}\n${lensVertGlsl}`;
    this.sharedUniforms = {
      uTime: { value: 0 },
      uReducedMotion: { value: this.physics.reducedMotion ? 1 : 0 },
      uVelocity: { value: new THREE.Vector2(0, 0) },
      uSpeed: { value: 0 },
      uPressSquash: { value: 0 },
      uPulses: { value: this.physics.pulses },
      uPulseAmp: { value: this.physics.pulseAmps },
    };

    this.paperMaterial = new THREE.ShaderMaterial({
      vertexShader: fullscreenVertGlsl,
      fragmentShader: paperFragGlsl,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPosterCanvasTex: { value: this.posterCanvas.texture },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uLensScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
        uLensScreenRadii: { value: new THREE.Vector2(0.14, 0.14) },
        uLensTilt: { value: 0 },
        uKineticEnergy: { value: 0 },
        uVelocityDir: { value: new THREE.Vector2(1, 0) },
      },
    });

    this.blitMaterial = new THREE.ShaderMaterial({
      vertexShader: fullscreenVertGlsl,
      fragmentShader: blitFragGlsl,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: this.posterRT.texture },
      },
    });

    this.lensBackMaterial = new THREE.ShaderMaterial({
      vertexShader: lensVertexSource,
      fragmentShader: lensBackFragGlsl,
      side: THREE.BackSide,
      depthTest: true,
      depthWrite: true,
      uniforms: {
        ...this.sharedUniforms,
      },
    });

    this.lensFrontMaterial = new THREE.ShaderMaterial({
      vertexShader: lensVertexSource,
      fragmentShader: lensFragGlsl,
      side: THREE.FrontSide,
      depthTest: true,
      depthWrite: true,
      uniforms: {
        ...this.sharedUniforms,
        uPosterTex: { value: this.posterRT.texture },
        uBackTex: { value: this.backFaceRT.texture },
        uResolution: { value: new THREE.Vector2(1, 1) },
      },
    });

    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    const detail = this.isMobileDevice ? 48 : 64;
    this.lensGeo = new THREE.IcosahedronGeometry(1.0, detail);

    this.paperScene = new THREE.Scene();
    this.paperScene.add(new THREE.Mesh(this.quadGeo, this.paperMaterial));

    this.blitScene = new THREE.Scene();
    this.blitScene.add(new THREE.Mesh(this.quadGeo, this.blitMaterial));

    this.lensBackScene = new THREE.Scene();
    this.lensBackMesh = new THREE.Mesh(this.lensGeo, this.lensBackMaterial);
    this.lensBackScene.add(this.lensBackMesh);

    this.lensFrontScene = new THREE.Scene();
    this.lensFrontMesh = new THREE.Mesh(this.lensGeo, this.lensFrontMaterial);
    this.lensFrontScene.add(this.lensFrontMesh);

    this.input = new InputController(canvas, this.physics, {
      onFirstInteract: () => this.callbacks.onFirstInteract(),
      onGrab: (normX) => this.audio.playGrab(normX),
      onPulse: (normX, amp) => this.audio.playPulse(normX, amp),
      onToggleAudio: () => {
        const next = this.toggleAudio();
        this.callbacks.onAudioChange(next);
      },
    });

    this.handleResize(true);
    this.attachListeners();
    void this.awaitWebfonts();
    this.startLoop();
  }

  private async awaitWebfonts(): Promise<void> {
    if (!('fonts' in document)) return;
    try {
      await document.fonts.load('700 120px "DM Sans Variable"', 'dahdor');
      await document.fonts.ready;
    } catch {
      // Proceed with fallback system sans if font loading fails
    }
    if (!this.disposed) {
      const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
      this.paperMaterial.uniforms.uPosterCanvasTex.value = this.posterCanvas.render(
        this.viewportW,
        this.viewportH,
        dpr,
      );
    }
  }

  private attachListeners(): void {
    window.addEventListener('resize', this.onWindowResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas.addEventListener('webglcontextlost', this.onWebGLContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.onWebGLContextRestored, false);
    this.reducedMotionQuery.addEventListener('change', this.onReducedMotionChange);
    this.finePointerQuery.addEventListener('change', this.onPointerCapabilityChange);
  }

  private onWindowResize = (): void => {
    this.handleResize(false);
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
    }
    this.resizeTimer = window.setTimeout(() => {
      this.resizeTimer = null;
      if (!this.disposed) {
        const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
        this.paperMaterial.uniforms.uPosterCanvasTex.value = this.posterCanvas.render(
          this.viewportW,
          this.viewportH,
          dpr,
        );
      }
    }, 80);
  };

  private handleResize(rebuildPoster: boolean): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);

    this.viewportW = w;
    this.viewportH = h;

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.getDrawingBufferSize(this.drawSize);

    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    const worldW = WORLD_HEIGHT * aspect;
    this.physics.configureViewport(worldW, WORLD_HEIGHT, aspect, this.finePointerQuery.matches);

    const drawW = Math.max(1, Math.round(this.drawSize.x));
    const drawH = Math.max(1, Math.round(this.drawSize.y));
    this.posterRT.setSize(drawW, drawH);

    this.paperMaterial.uniforms.uResolution.value.set(drawW, drawH);
    this.lensFrontMaterial.uniforms.uResolution.value.set(drawW, drawH);

    if (rebuildPoster) {
      this.paperMaterial.uniforms.uPosterCanvasTex.value = this.posterCanvas.render(w, h, dpr);
    }
  }

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.paused = true;
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else {
      this.paused = false;
      this.lastTime = performance.now();
      if (!this.disposed && !this.contextLost && this.rafId === null) {
        this.startLoop();
      }
    }
  };

  private onWebGLContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.callbacks.onContextLost(true);
  };

  private onWebGLContextRestored = (): void => {
    this.contextLost = false;
    this.handleResize(true);
    this.callbacks.onContextLost(false);
    this.lastTime = performance.now();
    this.startLoop();
  };

  private onReducedMotionChange = (e: MediaQueryListEvent): void => {
    this.physics.reducedMotion = e.matches;
    this.sharedUniforms.uReducedMotion.value = e.matches ? 1 : 0;
    this.callbacks.onReducedMotionChange(e.matches);
  };

  private onPointerCapabilityChange = (): void => {
    this.handleResize(false);
  };

  toggleAudio(): boolean {
    return this.audio.toggle();
  }

  setAudioEnabled(next: boolean): boolean {
    return this.audio.setEnabled(next);
  }

  private checkAdaptiveQuality(dt: number): void {
    if (!this.isMobileDevice || this.degradedTier || dt > 0.25) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 20) return;

    const avg = this.frameTimes.reduce((sum, t) => sum + t, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;

    if (avg > 1 / 48) {
      this.degradedTier = true;
      this.dprCap = 1.35;
      this.backFaceRT.setSize(256, 256);
      this.handleResize(true);
    }
  }

  private startLoop(): void {
    if (this.disposed || this.contextLost || this.paused) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      if (this.disposed || this.contextLost || this.paused) return;
      this.rafId = requestAnimationFrame(tick);

      const rawDt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      this.elapsed += dt;

      this.checkAdaptiveQuality(rawDt);
      this.physics.update(dt);
      this.renderFrame();
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private renderFrame(): void {
    const scale = this.physics.baseScale * this.physics.hoverScale;

    this.lensFrontMesh.position.set(this.physics.pos.x, this.physics.pos.y, 0.32);
    this.lensFrontMesh.rotation.set(this.physics.rot.x, this.physics.rot.y, 0);
    this.lensFrontMesh.scale.setScalar(scale);

    this.lensBackMesh.position.copy(this.lensFrontMesh.position);
    this.lensBackMesh.rotation.copy(this.lensFrontMesh.rotation);
    this.lensBackMesh.scale.copy(this.lensFrontMesh.scale);

    this.sharedUniforms.uTime.value = this.elapsed;
    this.sharedUniforms.uVelocity.value.copy(this.physics.vel);
    this.sharedUniforms.uSpeed.value = this.physics.smoothSpeed;
    this.sharedUniforms.uPressSquash.value = this.physics.pressSquash;

    // Project exact lens center and XY radii into poster UV for analytical shadow & caustic core
    this.projCenter.copy(this.lensFrontMesh.position).project(this.camera);
    const uvX = this.projCenter.x * 0.5 + 0.5;
    const uvY = this.projCenter.y * 0.5 + 0.5;

    this.projRight
      .set(this.lensFrontMesh.position.x + 1.36 * scale, this.lensFrontMesh.position.y, this.lensFrontMesh.position.z)
      .project(this.camera);
    this.projTop
      .set(this.lensFrontMesh.position.x, this.lensFrontMesh.position.y + 0.94 * scale, this.lensFrontMesh.position.z)
      .project(this.camera);

    const radU = Math.max(0.02, Math.abs(this.projRight.x * 0.5 + 0.5 - uvX));
    const radV = Math.max(0.02, Math.abs(this.projTop.y * 0.5 + 0.5 - uvY));

    this.paperMaterial.uniforms.uLensScreenPos.value.set(uvX, uvY);
    this.paperMaterial.uniforms.uLensScreenRadii.value.set(radU, radV);
    this.paperMaterial.uniforms.uLensTilt.value = Math.hypot(this.physics.rot.x, this.physics.rot.y);
    this.paperMaterial.uniforms.uKineticEnergy.value = this.physics.kineticEnergy;

    if (this.physics.vel.lengthSq() > 0.0025) {
      this.velDir.copy(this.physics.vel).normalize();
    }
    this.paperMaterial.uniforms.uVelocityDir.value.copy(this.velDir);

    // Pass 1: Archival cotton paper + poster + analytical rim shadow & focused caustic -> posterRT
    this.renderer.setRenderTarget(this.posterRT);
    this.renderer.render(this.paperScene, this.quadCamera);

    // Clear blue channel near lens center plane depth (~8.16) so grazing bilinear reads avoid depth spikes
    this.renderer.setRenderTarget(this.backFaceRT);
    this.renderer.setClearColor(0x808084, 0);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.lensBackScene, this.camera);

    // Pass 3a: Blit posterRT to MSAA screen
    this.renderer.setRenderTarget(null);
    this.renderer.clear(false, true, false);
    this.renderer.render(this.blitScene, this.quadCamera);

    // Pass 3b: Optical monolith front face with double-Snell refraction & crimson dispersion
    this.renderer.render(this.lensFrontScene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }

    window.removeEventListener('resize', this.onWindowResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas.removeEventListener('webglcontextlost', this.onWebGLContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onWebGLContextRestored);
    this.reducedMotionQuery.removeEventListener('change', this.onReducedMotionChange);
    this.finePointerQuery.removeEventListener('change', this.onPointerCapabilityChange);

    this.input.dispose();
    this.audio.dispose();
    this.posterCanvas.dispose();

    this.quadGeo.dispose();
    this.lensGeo.dispose();
    this.paperMaterial.dispose();
    this.blitMaterial.dispose();
    this.lensBackMaterial.dispose();
    this.lensFrontMaterial.dispose();
    this.posterRT.dispose();
    this.backFaceRT.dispose();
    this.renderer.dispose();
  }
}
