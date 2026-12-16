uniform sampler2D uPosterTex;
uniform sampler2D uBackTex;
uniform vec2  uResolution;
uniform vec2  uVelocity;
uniform float uSpeed;
uniform float uTime;
uniform float uReducedMotion;

varying vec3 vWorldPos;
varying vec3 vViewPos;
varying vec3 vViewNormal;
varying vec3 vLocalPos;
varying float vRippleSlope;

vec3 sampleStudioEnv(vec3 R, float NdotV) {
  vec3 floorBounce = vec3(0.985, 0.975, 0.95);
  vec3 studioMid   = vec3(0.95, 0.94, 0.92);
  vec3 col = mix(floorBounce, studioMid, smoothstep(-0.3, 0.45, R.y));

  vec2 boxUv = vec2(R.x + 0.24, R.y - 0.58);
  float boxDist = max(abs(boxUv.x) * 0.95, abs(boxUv.y) * 1.55);
  float softbox = smoothstep(0.32, 0.22, boxDist) * smoothstep(-0.15, 0.55, R.z);
  col += vec3(1.25, 1.23, 1.19) * softbox;

  float rimStrip = smoothstep(0.24, 0.08, abs(R.x - 0.80)) * smoothstep(-0.35, 0.45, R.y);
  col += vec3(0.55, 0.54, 0.52) * rimStrip;

  float bevelMask = smoothstep(0.28, 0.08, NdotV);
  float darkBaffle = smoothstep(0.32, 0.06, abs(R.y + 0.08)) * smoothstep(0.20, 0.78, abs(R.x)) * bevelMask;
  col *= (1.0 - darkBaffle * 0.52);

  return col;
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec2 screenUv = gl_FragCoord.xy / uResolution;
  vec3 V = normalize(-vViewPos);
  vec3 Nfront = normalize(vViewNormal);
  float NdotV = clamp(dot(Nfront, V), 0.0, 1.0);

  vec4 backData = texture2D(uBackTex, screenUv);
  float hasBack = smoothstep(0.88, 0.99, backData.a) * smoothstep(0.06, 0.22, NdotV);
  vec2 backNxy = backData.rg * 2.0 - 1.0;
  float backNz = sqrt(max(0.0, 1.0 - dot(backNxy, backNxy)));
  vec3 NbackSample = normalize(vec3(backNxy, backNz));
  vec3 Nback = mix(Nfront, NbackSample, hasBack);

  float frontDepth = -vViewPos.z;
  float backDepth = backData.b * 8.0 + 4.0;
  float rawThickness = mix(0.25 * NdotV + 0.08, backDepth - frontDepth, hasBack);
  float thickness = clamp(rawThickness, 0.08, 1.45);

  vec3 Nopt = normalize(Nfront * 0.72 + Nback * 0.28);

  float kinetic = clamp(uSpeed * 0.20 + vRippleSlope * 1.15, 0.0, 1.0)
                * (1.0 - 0.75 * uReducedMotion);

  float refrStrength = (0.078 + 0.052 * thickness) * (1.0 - 0.22 * NdotV);

  vec3 refrDirG = refract(-V, Nopt, 1.0 / 1.48);
  vec2 baseOffset = refrDirG.xy * refrStrength;
  float aspectScale = uResolution.y / uResolution.x;
  baseOffset.x *= aspectScale;

  // Curvature-gated dispersion keeps flat center stems razor-crisp while carving ruby prisms along refraction bends
  vec2 velBias = uSpeed > 0.05
    ? normalize(uVelocity) * (0.0014 * kinetic) * (1.0 - NdotV * 0.8)
    : vec2(0.0);
  velBias.x *= aspectScale;

  float edgeCurvature = 0.35 + 0.85 * (1.0 - NdotV);
  vec2 dispVec = baseOffset * (0.014 + 0.138 * kinetic) * edgeCurvature + velBias;

  vec2 uvCenter = clamp(screenUv + baseOffset, 0.002, 0.998);
  vec3 cCenter = texture2D(uPosterTex, uvCenter).rgb;
  float lumCenter = luma(cCenter);

  float jitter = (ign(gl_FragCoord.xy) - 0.5) * 0.24;
  float leadAccum = 0.0;
  float leadWeightSum = 0.0;
  float trailAccum = 0.0;
  float trailWeightSum = 0.0;
  vec3 spectralCol = vec3(0.0);
  float spectralWeightSum = 0.0;

  // 9-tap continuous Cauchy dispersion loop with IGN sub-step dithering
  for (int i = -4; i <= 4; i++) {
    float s = (float(i) + jitter) / 4.0;
    float cauchy = s + 0.18 * s * abs(s);
    vec2 sampleUv = clamp(screenUv + baseOffset + dispVec * cauchy, 0.002, 0.998);
    vec3 tapCol = texture2D(uPosterTex, sampleUv).rgb;
    float tapLum = luma(tapCol);

    float falloff = exp(-0.5 * s * s);
    float wLead = smoothstep(-0.08, 0.92, s) * falloff;
    float wTrail = smoothstep(0.08, -0.92, s) * falloff;
    leadAccum += max(lumCenter - tapLum, 0.0) * wLead;
    leadWeightSum += wLead;
    trailAccum += max(lumCenter - tapLum, 0.0) * wTrail;
    trailWeightSum += wTrail;

    float coreW = exp(-2.4 * s * s);
    spectralCol += tapCol * coreW;
    spectralWeightSum += coreW;
  }

  float leadEdge = leadAccum / max(leadWeightSum, 0.001);
  float trailEdge = trailAccum / max(trailWeightSum, 0.001);

  vec3 rubyCrimson = vec3(0.851, 0.086, 0.169);
  vec3 deepGarnet  = vec3(0.26, 0.04, 0.07);

  float crimsonFringe = smoothstep(0.03, 0.86, leadEdge * 1.48) * kinetic;
  float garnetFringe  = smoothstep(0.04, 0.90, trailEdge * 1.25) * kinetic;

  vec3 refracted = mix(cCenter, spectralCol / max(spectralWeightSum, 0.001), kinetic * 0.30);
  refracted = mix(refracted, rubyCrimson, clamp(crimsonFringe * 0.90, 0.0, 0.92));
  refracted = mix(refracted, deepGarnet, garnetFringe * 0.40);

  // Water-clear optical crown glass attenuation preserving archival paper warmth without white clipping
  vec3 absorption = exp(-vec3(0.006, 0.005, 0.008) * thickness * 1.4);
  refracted *= absorption;

  float F0 = 0.045;
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, Nfront);
  vec3 envCol = sampleStudioEnv(R, NdotV);

  // Confine internal TIR strictly to the outer sculptural bevel
  float tirBand = smoothstep(0.28, 0.10, NdotV) * smoothstep(0.02, 0.11, NdotV);
  refracted *= (1.0 - tirBand * 0.24);

  vec3 L1 = normalize(vec3(-0.36, 0.60, 0.85));
  vec3 H1 = normalize(L1 + V);
  float specBroad = pow(max(dot(Nfront, H1), 0.0), 64.0) * 0.12;
  float specPin   = pow(max(dot(Nfront, H1), 0.0), 320.0) * 0.85;

  vec3 L2 = normalize(vec3(0.55, -0.45, 0.70));
  vec3 H2 = normalize(L2 + V);
  float specRim = pow(max(dot(Nfront, H2), 0.0), 72.0) * 0.07;

  vec3 finalCol = mix(refracted, envCol, clamp(fresnel * 0.72, 0.0, 0.76));

  // Razor-crisp outer crystal bevel contour applied after Fresnel so the glass perimeter reads cleanly over ivory paper
  float outerRim = smoothstep(0.20, 0.03, NdotV);
  float rimShading = mix(0.11, 0.18, smoothstep(-0.4, 0.5, Nfront.x - Nfront.y));
  finalCol *= (1.0 - outerRim * rimShading);

  finalCol += vec3(1.0, 0.996, 0.985) * (specBroad + specPin + specRim);

  float kineticRim = pow(1.0 - NdotV, 5.5) * kinetic * 0.36;
  finalCol = mix(finalCol, rubyCrimson, kineticRim);

  gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}
