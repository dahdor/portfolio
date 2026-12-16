uniform sampler2D tInput;
uniform vec2 uTexelSize;
uniform vec2 uDirection;
uniform float uExtractBright;

varying vec2 vUv;

float safeChannel(float v) {
  return v >= 0.0 && v < 65000.0 ? min(v, 16.0) : 0.0;
}

vec3 safeRgb(vec3 c) {
  return vec3(safeChannel(c.r), safeChannel(c.g), safeChannel(c.b));
}

vec3 extractEmissive(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float maxChan = max(c.r, max(c.g, c.b));
  // Weight max channel so pure HDR crimson laser & LIDAR points pass > 0.95 while silver clouds stay untouched
  float energy = max(luma, maxChan * 0.92);
  float knee = smoothstep(0.92, 1.24, energy);
  return c * knee;
}

vec3 samplePixel(vec2 uv) {
  vec3 c = safeRgb(texture2D(tInput, uv).rgb);
  return uExtractBright > 0.5 ? extractEmissive(c) : c;
}

void main() {
  // 9-tap separable Gaussian kernel
  vec2 stepUv = uTexelSize * uDirection;
  vec3 result = samplePixel(vUv) * 0.22702703;

  result += samplePixel(vUv + stepUv * 1.38461538) * 0.31621622;
  result += samplePixel(vUv - stepUv * 1.38461538) * 0.31621622;

  result += samplePixel(vUv + stepUv * 3.23076923) * 0.07027027;
  result += samplePixel(vUv - stepUv * 3.23076923) * 0.07027027;

  gl_FragColor = vec4(result, 1.0);
}
