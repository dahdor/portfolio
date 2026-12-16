uniform sampler2D uPosterCanvasTex;
uniform vec2  uResolution;
uniform vec2  uLensScreenPos;
uniform vec2  uLensScreenRadii;
uniform float uLensTilt;
uniform float uKineticEnergy;
uniform vec2  uVelocityDir;

varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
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
  vec4 poster = texture2D(uPosterCanvasTex, vUv);

  // Non-periodic multi-scale Japanese archival cotton paper grain & studio falloff
  vec2 px = vUv * uResolution;
  float fineGrain = (hash21(floor(px)) - 0.5) * 0.015;
  float cottonTooth = (valueNoise(px * 0.24) - 0.5) * 0.011;
  float vignette = smoothstep(1.22, 0.24, length((vUv - 0.5) * vec2(1.12, 1.0)));

  vec3 falloffTint = mix(vec3(0.955, 0.942, 0.910), vec3(1.0), vignette);
  vec3 paperCol = poster.rgb * falloffTint;
  float inkFactor = smoothstep(0.12, 0.72, poster.g);
  paperCol += (fineGrain + cottonTooth) * (0.3 + 0.7 * inkFactor);

  // Overhead gallery softbox angled slightly upper-left -> shadow casts down-right
  vec2 shadowOffset = vec2(0.016, -0.024) * (1.0 + uLensTilt * 0.22);
  vec2 rel = (vUv - (uLensScreenPos + shadowOffset)) / max(uLensScreenRadii, vec2(0.001));

  float along = dot(rel, uVelocityDir);
  vec2 stretchedRel = rel - uVelocityDir * (along * min(uKineticEnergy, 1.0) * 0.08);
  float r = length(stretchedRel);

  // Soft outer rim occlusion around lens perimeter
  float rimShadow = exp(-pow((r - 0.84) * 2.35, 2.0)) * 0.12
                  + smoothstep(1.42, 0.48, r) * 0.048;
  paperCol *= (1.0 - rimShadow);

  // Focused warm bright caustic core concentrated through convex lens belly
  float causticCore = exp(-r * r * 2.6) * 0.072;
  paperCol += vec3(1.0, 0.992, 0.965) * causticCore * inkFactor;

  // Whisper of crimson caustic edge ONLY during fast fling/pulse
  float crimsonEdge = exp(-pow((r - 0.62) * 3.8, 2.0)) * uKineticEnergy * 0.048 * inkFactor;
  paperCol = mix(paperCol, vec3(0.851, 0.086, 0.169), crimsonEdge);

  gl_FragColor = vec4(clamp(paperCol, 0.0, 1.0), 1.0);
}
