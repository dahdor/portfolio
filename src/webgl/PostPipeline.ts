import {
  BufferAttribute,
  BufferGeometry,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
  type RenderTargetOptions,
} from 'three';
import fullscreenVert from './shaders/postFullscreen.vert.glsl?raw';
import bloomFrag from './shaders/postBloom.frag.glsl?raw';
import compositeFrag from './shaders/postComposite.frag.glsl?raw';

export class PostPipeline {
  private readonly renderer: WebGLRenderer;
  private readonly postCamera: OrthographicCamera;
  private readonly triangleGeo: BufferGeometry;
  private readonly bloomScene: Scene;
  private readonly compositeScene: Scene;

  private readonly bloomMaterial: ShaderMaterial;
  private readonly compositeMaterial: ShaderMaterial;

  private readonly sceneTarget: WebGLRenderTarget;
  private readonly bloomTargetA: WebGLRenderTarget;
  private readonly bloomTargetB: WebGLRenderTarget;

  private bloomEnabled = true;

  constructor(
    renderer: WebGLRenderer,
    width: number,
    height: number,
    dpr: number,
    isMobile: boolean,
  ) {
    this.renderer = renderer;
    this.postCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // Single clip-space fullscreen triangle avoids quad seam artifacts.
    this.triangleGeo = new BufferGeometry();
    this.triangleGeo.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    );
    this.triangleGeo.setAttribute(
      'uv',
      new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2),
    );

    const rtWidth = Math.max(1, Math.floor(width * dpr));
    const rtHeight = Math.max(1, Math.floor(height * dpr));
    const bloomW = Math.max(1, Math.floor(rtWidth * 0.25));
    const bloomH = Math.max(1, Math.floor(rtHeight * 0.25));

    const isWebGL2 = renderer.capabilities.isWebGL2;
    this.sceneTarget = new WebGLRenderTarget(rtWidth, rtHeight, {
      type: HalfFloatType,
      format: RGBAFormat,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: true,
      samples: isWebGL2 && !isMobile ? 4 : 0,
    });

    const bloomOpts: RenderTargetOptions = {
      type: HalfFloatType,
      format: RGBAFormat,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    };
    this.bloomTargetA = new WebGLRenderTarget(bloomW, bloomH, bloomOpts);
    this.bloomTargetB = new WebGLRenderTarget(bloomW, bloomH, bloomOpts);

    this.bloomMaterial = new ShaderMaterial({
      vertexShader: fullscreenVert,
      fragmentShader: bloomFrag,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        tInput: { value: null },
        uTexelSize: { value: new Vector2(1 / bloomW, 1 / bloomH) },
        uDirection: { value: new Vector2(1, 0) },
        uExtractBright: { value: 1.0 },
      },
    });

    this.compositeMaterial = new ShaderMaterial({
      vertexShader: fullscreenVert,
      fragmentShader: compositeFrag,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        tScene: { value: this.sceneTarget.texture },
        tBloom: { value: this.bloomTargetB.texture },
        uTime: { value: 0 },
        uBloomStrength: { value: 0.42 },
        uScanPeak: { value: 0 },
        uExposure: { value: 1.05 },
      },
    });

    this.bloomScene = new Scene();
    this.bloomScene.add(new Mesh(this.triangleGeo, this.bloomMaterial));

    this.compositeScene = new Scene();
    this.compositeScene.add(new Mesh(this.triangleGeo, this.compositeMaterial));
  }

  public setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled;
    this.compositeMaterial.uniforms.uBloomStrength!.value = enabled ? 0.42 : 0.0;
  }

  public isBloomEnabled(): boolean {
    return this.bloomEnabled;
  }

  public resize(width: number, height: number, dpr: number): void {
    const rtWidth = Math.max(1, Math.floor(width * dpr));
    const rtHeight = Math.max(1, Math.floor(height * dpr));
    const bloomW = Math.max(1, Math.floor(rtWidth * 0.25));
    const bloomH = Math.max(1, Math.floor(rtHeight * 0.25));

    this.sceneTarget.setSize(rtWidth, rtHeight);
    this.bloomTargetA.setSize(bloomW, bloomH);
    this.bloomTargetB.setSize(bloomW, bloomH);
    (this.bloomMaterial.uniforms.uTexelSize!.value as Vector2).set(1 / bloomW, 1 / bloomH);
  }

  public render(
    scene: Scene,
    camera: PerspectiveCamera,
    elapsed: number,
    scanPeak: number,
  ): void {
    // Pass 1: Render HDR linear scene into HalfFloat render target
    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    // Pass 2: Quarter-res selective HDR bloom (strictly laser & ignited survey points)
    if (this.bloomEnabled) {
      this.bloomMaterial.uniforms.tInput!.value = this.sceneTarget.texture;
      this.bloomMaterial.uniforms.uExtractBright!.value = 1.0;
      (this.bloomMaterial.uniforms.uDirection!.value as Vector2).set(1, 0);
      this.renderer.setRenderTarget(this.bloomTargetA);
      this.renderer.render(this.bloomScene, this.postCamera);

      this.bloomMaterial.uniforms.tInput!.value = this.bloomTargetA.texture;
      this.bloomMaterial.uniforms.uExtractBright!.value = 0.0;
      (this.bloomMaterial.uniforms.uDirection!.value as Vector2).set(0, 1);
      this.renderer.setRenderTarget(this.bloomTargetB);
      this.renderer.render(this.bloomScene, this.postCamera);
    }

    // Pass 3: ACES Filmic composite + micro chromatic dispersion + optical vignette + grain
    this.compositeMaterial.uniforms.uTime!.value = elapsed;
    this.compositeMaterial.uniforms.uScanPeak!.value = scanPeak;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.compositeScene, this.postCamera);
  }

  public dispose(): void {
    this.sceneTarget.dispose();
    this.bloomTargetA.dispose();
    this.bloomTargetB.dispose();
    this.bloomMaterial.dispose();
    this.compositeMaterial.dispose();
    this.triangleGeo.dispose();
  }
}
