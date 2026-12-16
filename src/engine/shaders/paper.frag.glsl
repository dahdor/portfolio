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

  vec2 relLens = (vUv - uLensScreenPos) / max(uLensScreenRadii, vec2(0.001));
  float alongLens = dot(relLens, uVelocityDir);
  vec2 stretchedLens = relLens - uVelocityDir * (alongLens * min(uKineticEnergy, 1.0) * 0.06);
  float rLens = length(stretchedLens);

  // Offset soft drop shadow cleanly outside the crystal perimeter so the refracted belly stays luminous
  vec2 shadowOffset = vec2(0.020, -0.028) * (1.0 + uLensTilt * 0.24);
  vec2 relShadow = (vUv - (uLensScreenPos + shadowOffset)) / max(uLensScreenRadii, vec2(0.001));
  float alongShadow = dot(relShadow, uVelocityDir);
  vec2 stretchedShadow = relShadow - uVelocityDir * (alongShadow * min(uKineticEnergy, 1.0) * 0.06);
  float rShadow = length(stretchedShadow);

  float outsideGlass = smoothstep(0.86, 1.04, rLens);
  float rimShadow = exp(-pow((rShadow - 1.02) * 2.5, 2.0)) * 0.105 * outsideGlass
                  + smoothstep(1.36, 0.92, rShadow) * 0.048 * outsideGlass;
  paperCol *= (1.0 - rimShadow);

  // Warm luminous caustic lift calibrated inside paper headroom so cotton grain never clips white
  float causticCore = exp(-rLens * rLens * 2.2) * 0.022 + smoothstep(0.98, 0.35, rLens) * 0.008;
  paperCol += vec3(1.0, 0.994, 0.978) * causticCore * inkFactor;

  float crimsonEdge = exp(-pow((rLens - 0.78) * 3.8, 2.0)) * uKineticEnergy * 0.042 * inkFactor;
  paperCol = mix(paperCol, vec3(0.851, 0.086, 0.169), crimsonEdge);

  gl_FragColor = vec4(clamp(paperCol, 0.0, 1.0), 1.0);
}
