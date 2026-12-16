import * as THREE from 'three';

export function createDustMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uLightDir: { value: new THREE.Vector3(-0.62, 0.54, 0.56).normalize() },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute float aSeed;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vSeed;
      varying vec3 vWorldPos;

      void main() {
        vAlpha = aAlpha;
        vSeed = aSeed;
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = aSize * uPixelRatio * (270.0 / max(-mvPosition.z, 0.5));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uLightDir;
      varying float vAlpha;
      varying float vSeed;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm2(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        for (int i = 0; i < 3; i++) {
          v += a * noise2(p);
          p = p * 2.12 + vec2(7.3, -4.1);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        if (vAlpha <= 0.002) discard;
        vec2 uv = gl_PointCoord - 0.5;

        // Align directional shear along the raking spotlight vector with subtle per-wisp rotation
        vec2 lightAxis = normalize(vec2(uLightDir.x, -uLightDir.y) + vec2(0.001));
        float jitterAng = (vSeed - 0.5) * 0.72;
        float ca = cos(jitterAng);
        float sa = sin(jitterAng);
        vec2 dir = vec2(lightAxis.x * ca - lightAxis.y * sa, lightAxis.x * sa + lightAxis.y * ca);
        vec2 perp = vec2(-dir.y, dir.x);

        // Anisotropic wisp coordinates: elongated along raking draft, tapered across width (zero round airbrush dot)
        vec2 sheared = vec2(dot(uv, dir) * 0.85, dot(uv, perp) * 1.55);
        float radial = length(sheared);
        if (radial > 0.5) discard;

        // Domain-warped filamentous mineral chalk wisps
        vec2 warp = vec2(
          fbm2(sheared * 4.4 + vSeed * 19.1) - 0.5,
          fbm2(sheared * 4.4 - vSeed * 13.7 + vec2(3.1, 1.7)) - 0.5
        );
        float wispField = fbm2(sheared * vec2(4.2, 8.8) + warp * 1.45 + vSeed * 11.3);
        float streak = smoothstep(0.32, 0.86, wispField);
        float envelope = smoothstep(0.5, 0.06, radial);
        float alpha = pow(streak, 1.35) * envelope * vAlpha;
        if (alpha <= 0.003) discard;

        // Backlit raking-spotlight rim illumination along upper-left filament edges
        float rimCatch = clamp(dot(normalize(vec3(uv.x, -uv.y, 0.32)), uLightDir) * 0.55 + 0.48, 0.0, 1.0);
        vec3 stoneDustShadow = vec3(0.74, 0.70, 0.64);
        vec3 warmRakingBeam = vec3(0.98, 0.94, 0.86);
        vec3 col = mix(stoneDustShadow, warmRakingBeam, pow(rimCatch, 1.3) * 0.82);

        gl_FragColor = vec4(col, alpha * 0.46);
      }
    `,
  });
}
