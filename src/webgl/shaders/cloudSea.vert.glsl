uniform float uTime;
uniform float uSpeed;
uniform float uNoiseScale;
uniform float uLayerHeight;

varying vec3 vWorldPos;
varying vec2 vUv;
varying float vBillow;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);

  vec2 wind = vec2(0.016, 0.008) * uTime * uSpeed * 8.5;
  vec2 p = worldPos.xz * uNoiseScale + wind;

  // Gentle 3D cloud-deck billow undulation so low-angle cameras see sculpted volumetric ridges
  float w1 = sin(p.x * 1.85 + p.y * 1.12);
  float w2 = cos(p.x * 0.94 - p.y * 2.08 + 1.3);
  float w3 = sin((p.x + p.y) * 2.65 - 0.7);
  float billow = w1 * 0.45 + w2 * 0.35 + w3 * 0.20;

  float radialFade = 1.0 - smoothstep(65.0, 125.0, length(worldPos.xz));
  float amp = mix(0.46, 0.34, clamp(uLayerHeight / 3.0, 0.0, 1.0)) * radialFade;
  worldPos.y += billow * amp;

  vBillow = billow * 0.5 + 0.5;
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
