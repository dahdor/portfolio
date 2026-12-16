uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uTime;
uniform float uBloomStrength;
uniform float uScanPeak;
uniform float uExposure;

varying vec2 vUv;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 acesFilmic(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float safeChannel(float v) {
  return v >= 0.0 && v < 65000.0 ? min(v, 16.0) : 0.0;
}

vec3 safeRgb(vec3 c) {
  return vec3(safeChannel(c.r), safeChannel(c.g), safeChannel(c.b));
}

vec3 linearToSrgb(vec3 c) {
  return mix(c * 12.92, pow(max(c, 1e-5), vec3(1.0 / 2.4)) * 1.055 - 0.055, step(0.0031308, c));
}

void main() {
  vec2 centered = vUv - 0.5;
  float radial = length(centered);

  // Micro-chromatic radial dispersion strictly during active LIDAR scan surges
  vec3 sceneCol;
  float dispersion = 0.0014 * uScanPeak * radial;
  if (dispersion > 0.00005) {
    vec2 dir = (centered / max(radial, 1e-5)) * dispersion;
    sceneCol.r = texture2D(tScene, vUv + dir).r;
    sceneCol.g = texture2D(tScene, vUv).g;
    sceneCol.b = texture2D(tScene, vUv - dir).b;
  } else {
    sceneCol = texture2D(tScene, vUv).rgb;
  }
  sceneCol = safeRgb(sceneCol);

  if (uBloomStrength > 0.001) {
    vec3 bloomCol = safeRgb(texture2D(tBloom, vUv).rgb);
    sceneCol += bloomCol * uBloomStrength;
  }

  vec3 mapped = acesFilmic(sceneCol * uExposure);
  vec3 srgb = linearToSrgb(mapped);

  // Subtle optical vignette (0.16 edge darkening)
  float vignette = 1.0 - smoothstep(0.38, 0.96, radial) * 0.16;
  srgb *= vignette;

  // Luminance-weighted fine film grain + triangular dithering
  float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
  float g1 = hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0);
  float g2 = hash12(gl_FragCoord.xy * 1.19 - fract(uTime * 11.7) * 100.0);
  float grain = (g1 - g2) * 0.015 * (1.0 - luma * 0.45);
  srgb = clamp(srgb + grain, 0.0, 1.0);

  gl_FragColor = vec4(srgb, 1.0);
}
