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

vec3 sampleStudioEnv(vec3 R) {
  vec3 floorBounce = vec3(0.96, 0.945, 0.91);
  vec3 studioMid   = vec3(0.84, 0.83, 0.81);
  vec3 col = mix(floorBounce, studioMid, smoothstep(-0.3, 0.45, R.y));

  // Primary overhead rectangular gallery softbox (slightly upper-left)
  vec2 boxUv = vec2(R.x + 0.24, R.y - 0.62);
  float softbox = smoothstep(0.42, 0.16, max(abs(boxUv.x) * 0.85, abs(boxUv.y) * 1.35))
                * smoothstep(-0.2, 0.6, R.z);
  col += vec3(1.15, 1.12, 1.06) * softbox;

  // Grazing right rim fill strip for sculptural bevel read
  float rimStrip = smoothstep(0.28, 0.05, abs(R.x - 0.78)) * smoothstep(-0.4, 0.5, R.y);
  col += vec3(0.65, 0.64, 0.62) * rimStrip;

  // Subtle dark museum baffle band -> crisp dark crystal bevel definition on warm paper
  float darkBaffle = smoothstep(0.32, 0.04, abs(R.y + 0.08)) * smoothstep(0.15, 0.75, abs(R.x));
  col *= (1.0 - darkBaffle * 0.62);

  return col;
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec2 screenUv = gl_FragCoord.xy / uResolution;
  vec3 V = normalize(-vViewPos);
  vec3 Nfront = normalize(vViewNormal);
  float NdotV = clamp(dot(Nfront, V), 0.0, 1.0);

  vec4 backData = texture2D(uBackTex, screenUv);
  float hasBack = step(0.5, backData.a);
  vec2 backNxy = backData.rg * 2.0 - 1.0;
  float backNz = sqrt(max(0.0, 1.0 - dot(backNxy, backNxy)));
  vec3 NbackSample = normalize(vec3(backNxy, backNz));
  vec3 Nback = mix(Nfront, NbackSample, hasBack);

  float frontDepth = -vViewPos.z;
  float backDepth = backData.b * 8.0 + 4.0;
  float rawThickness = mix(0.25 * NdotV + 0.08, backDepth - frontDepth, hasBack);
  float thickness = clamp(rawThickness, 0.08, 1.45);

  // Combined double-interface optical normal (entry + constructive convex exit curvature)
  vec3 Nopt = normalize(Nfront * 0.72 + Nback * 0.28);

  // Kinetic energy gates crimson chromatic dispersion (pure colorless museum crystal at rest)
  float kinetic = clamp(uSpeed * 0.20 + vRippleSlope * 1.15, 0.0, 1.0)
                * (1.0 - 0.75 * uReducedMotion);

  float refrStrength = (0.078 + 0.052 * thickness) * (1.0 - 0.22 * NdotV);

  vec3 refrDirG = refract(-V, Nopt, 1.0 / 1.48);
  vec2 baseOffset = refrDirG.xy * refrStrength;
  baseOffset.x *= (uResolution.y / uResolution.x);

  // Sleek velocity-aligned + radial dispersion vector (sculpted crimson, zero neon-green rainbow noise)
  vec2 velBias = uSpeed > 0.05 ? normalize(uVelocity) * (0.0085 * kinetic) : vec2(0.0);
  vec2 dispVec = baseOffset * (0.012 + 0.16 * kinetic) + velBias;

  vec2 uvR1 = clamp(screenUv + baseOffset + dispVec * 1.15, 0.002, 0.998);
  vec2 uvR2 = clamp(screenUv + baseOffset + dispVec * 0.55, 0.002, 0.998);
  vec2 uvG  = clamp(screenUv + baseOffset,                  0.002, 0.998);
  vec2 uvB1 = clamp(screenUv + baseOffset - dispVec * 0.45, 0.002, 0.998);
  vec2 uvB2 = clamp(screenUv + baseOffset - dispVec * 0.85, 0.002, 0.998);

  vec3 cLead1  = texture2D(uPosterTex, uvR1).rgb;
  vec3 cLead2  = texture2D(uPosterTex, uvR2).rgb;
  vec3 cCenter = texture2D(uPosterTex, uvG).rgb;
  vec3 cTrail1 = texture2D(uPosterTex, uvB1).rgb;
  vec3 cTrail2 = texture2D(uPosterTex, uvB2).rgb;

  float lumCenter = luma(cCenter);
  float lumLead   = 0.55 * luma(cLead1) + 0.45 * luma(cLead2);
  float lumTrail  = 0.55 * luma(cTrail1) + 0.45 * luma(cTrail2);

  // Crisp optical base color stays museum-clean; crimson & deep ruby-slate carve strictly along high-contrast refracted edges in motion
  vec3 rubyCrimson = vec3(0.851, 0.086, 0.169);
  vec3 deepGarnet  = vec3(0.28, 0.05, 0.09);

  float crimsonFringe = clamp((lumCenter - lumLead) * 2.4, 0.0, 1.0) * kinetic;
  float garnetFringe  = clamp((lumCenter - lumTrail) * 1.9, 0.0, 1.0) * kinetic;
  float edgeGlow      = clamp(abs(lumLead - lumTrail) * 1.8, 0.0, 1.0) * kinetic;

  vec3 refracted = cCenter;
  refracted = mix(refracted, rubyCrimson, clamp(crimsonFringe * 0.92 + edgeGlow * 0.25, 0.0, 0.95));
  refracted = mix(refracted, deepGarnet, garnetFringe * 0.48);

  // Subtle Beer-Lambert optical glass attenuation
  vec3 absorption = exp(-vec3(0.015, 0.014, 0.020) * thickness * 2.0);
  refracted *= absorption;

  // Schlick Fresnel + procedural studio environment
  float F0 = 0.042;
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, Nfront);
  vec3 envCol = sampleStudioEnv(R);

  // Sculptural dark internal TIR rim band for crisp 3D glass edge readability against #F5F2EB paper
  float tirBand = smoothstep(0.44, 0.14, NdotV) * smoothstep(0.02, 0.16, NdotV);
  refracted *= (1.0 - tirBand * 0.26);

  // Subtle outer bevel dark hairline so silhouette stays razor-defined even over blank ivory paper
  float bevelLine = smoothstep(0.22, 0.04, NdotV) * 0.14;
  refracted *= (1.0 - bevelLine);

  // Dual studio specular highlights (softbox sheen + pinpoint optical glint)
  vec3 L1 = normalize(vec3(-0.38, 0.62, 0.85));
  vec3 H1 = normalize(L1 + V);
  float specBroad = pow(max(dot(Nfront, H1), 0.0), 36.0) * 0.16;
  float specPin   = pow(max(dot(Nfront, H1), 0.0), 260.0) * 0.76;

  // Secondary lower-right subtle warm paper bounce glint
  vec3 L2 = normalize(vec3(0.55, -0.45, 0.70));
  vec3 H2 = normalize(L2 + V);
  float specRim = pow(max(dot(Nfront, H2), 0.0), 64.0) * 0.08;

  vec3 finalCol = mix(refracted, envCol, clamp(fresnel * 0.82, 0.0, 0.86));
  finalCol += vec3(1.0, 0.995, 0.98) * (specBroad + specPin + specRim);

  // Razor-thin crimson internal caustic rim sparkle ONLY on peak kinetic energy
  float kineticRim = pow(1.0 - NdotV, 5.5) * kinetic * 0.38;
  finalCol = mix(finalCol, rubyCrimson, kineticRim);

  gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}
