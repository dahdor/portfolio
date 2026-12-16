import * as THREE from 'three';

export class FilmGrainPass {
  private rt: THREE.WebGLRenderTarget;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private material: THREE.ShaderMaterial;
  private quad: THREE.Mesh;

  constructor(width: number, height: number, dpr: number) {
    this.rt = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * dpr)),
      Math.max(1, Math.floor(height * dpr)),
      {
        type: THREE.HalfFloatType,
        samples: 4,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      },
    );

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        uTime: { value: 0 },
        uGrainStrength: { value: 0.018 },
        uVignetteStrength: { value: 0.12 },
        uExposure: { value: 1.06 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uGrainStrength;
        uniform float uVignetteStrength;
        uniform float uExposure;
        varying vec2 vUv;

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        vec3 acesFilm(vec3 x) {
          const float a = 2.51;
          const float b = 0.03;
          const float c = 2.43;
          const float d = 0.59;
          const float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          vec3 hdr = texture2D(tDiffuse, vUv).rgb * uExposure;
          vec3 col = acesFilm(hdr);

          // Linear to sRGB
          col = pow(col, vec3(1.0 / 2.2));

          // Soft gallery vignette
          vec2 centered = (vUv - 0.5) * vec2(1.18, 1.0);
          float vig = smoothstep(0.32, 1.08, dot(centered, centered));
          col *= (1.0 - vig * uVignetteStrength);

          // 1.8% monochrome editorial stone-paper grain
          float grain = hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5;
          col += grain * uGrainStrength;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const geo = new THREE.PlaneGeometry(2, 2);
    this.quad = new THREE.Mesh(geo, this.material);
    this.scene.add(this.quad);
  }

  getRenderTarget(): THREE.WebGLRenderTarget {
    return this.rt;
  }

  setSize(width: number, height: number, dpr: number): void {
    this.rt.setSize(
      Math.max(1, Math.floor(width * dpr)),
      Math.max(1, Math.floor(height * dpr)),
    );
  }

  setGrainEnabled(enabled: boolean): void {
    this.material.uniforms.uGrainStrength.value = enabled ? 0.018 : 0.008;
  }

  render(renderer: THREE.WebGLRenderer, time: number): void {
    this.material.uniforms.uTime.value = time;
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.rt.dispose();
    this.quad.geometry.dispose();
    this.material.dispose();
  }
}
