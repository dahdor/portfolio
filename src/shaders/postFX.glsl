uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uBoost;
uniform float uGrazePulse;
uniform float uExposure;

varying vec2 vUv;

vec3 acesFilmic(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 fromCenter = vUv - 0.5;
  float dist = length(fromCenter);

  // Boost and graze-gated micro-chromatic dispersion strictly toward screen periphery
  float chromaAmt = (uBoost * 0.0018 + uGrazePulse * 0.0012) * smoothstep(0.18, 0.72, dist);
  vec2 offset = fromCenter * chromaAmt;

  float r = texture2D(tDiffuse, vUv + offset).r;
  float g = texture2D(tDiffuse, vUv).g;
  float b = texture2D(tDiffuse, vUv - offset).b;
  vec3 linearCol = vec3(r, g, b);

  // Calibrated daylight gallery exposure + ACES Filmic rolloff
  vec3 mapped = acesFilmic(linearCol * uExposure);

  // Subtle boost-only peripheral aerodynamic focus vignette (zero dark corners at cruise)
  float vig = 1.0 - smoothstep(0.42, 0.92, dist) * (0.08 * uBoost + 0.04 * uGrazePulse);
  mapped *= vig;

  // Linear to sRGB
  vec3 srgb = pow(max(mapped, 0.0), vec3(1.0 / 2.2));

  // Whisper-subtle architectural film grain to eliminate sky banding
  float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) * 0.014;
  srgb = clamp(srgb + grain, 0.0, 1.0);

  gl_FragColor = vec4(srgb, 1.0);
}
