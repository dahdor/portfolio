import * as THREE from 'three';

export function createDustMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uLightDir: { value: new THREE.Vector3(-0.62, 0.65, 0.44).normalize() },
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
        gl_PointSize = aSize * uPixelRatio * (260.0 / max(-mvPosition.z, 0.5));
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
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        if (vAlpha <= 0.002) discard;
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv);
        if (r > 0.5) discard;

        float cloud = noise2(uv * 5.2 + vSeed * 17.3) * 0.65 + noise2(uv * 11.0 - vSeed * 9.1) * 0.35;
        float softDisc = smoothstep(0.5, 0.08, r);
        float alpha = softDisc * smoothstep(0.18, 0.82, cloud) * vAlpha;

        // Warm golden raking backlight catches upper-left edge of each mote
        float sunCatch = clamp(dot(normalize(vec3(uv.x, -uv.y, 0.45)), uLightDir) * 0.5 + 0.5, 0.0, 1.0);
        vec3 limestoneDust = vec3(0.84, 0.80, 0.74);
        vec3 warmBeam = vec3(0.99, 0.95, 0.87);
        vec3 col = mix(limestoneDust, warmBeam, sunCatch * 0.72);

        gl_FragColor = vec4(col, alpha * 0.44);
      }
    `,
  });
}
