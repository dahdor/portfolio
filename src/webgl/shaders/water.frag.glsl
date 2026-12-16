precision highp float;

#ifndef WAVE_OCTAVES
#define WAVE_OCTAVES 6
#endif

varying vec3 vWorldPos;
varying vec4 vReflCoord;
varying float vWaveHeight;

uniform float uTime;
uniform float uCharge;
uniform float uDischarge;
uniform float uFlashIntensity;
uniform vec3 uFlashDir;
uniform vec3 uFlashColor;
uniform float uSpriteIntensity;
uniform float uSpriteAfterglow;
uniform vec3 uSpriteDir;
uniform float uInducedFlash;
uniform float uHeartline;
uniform float uUsePlanarReflection;
uniform sampler2D uReflectionMap;
uniform vec4 uRipples[10];

const float PI = 3.14159265359;

// Analytical multi-octave Gerstner/capillary height derivative
vec2 waveGradient(vec2 p, float t) {
  vec2 grad = vec2(0.0);

  // Octave 1: Heavy nocturnal swell
  {
    vec2 d = vec2(0.24, 0.34);
    float ph = dot(p, d) + t * 0.65;
    grad += d * cos(ph) * 0.068;
  }
  // Octave 2: Cross swell
  {
    vec2 d = vec2(-0.42, 0.21);
    float ph = dot(p, d) + t * 0.88;
    grad += d * cos(ph) * 0.044;
  }

  #if WAVE_OCTAVES >= 4
  // Octave 3: Medium chop
  {
    vec2 d = vec2(0.58, -0.74);
    float ph = dot(p, d) + t * 1.25;
    grad += d * cos(ph) * 0.024;
  }
  // Octave 4: Counter chop
  {
    vec2 d = vec2(-1.05, -0.62);
    float ph = dot(p, d) + t * 1.55;
    grad += d * cos(ph) * 0.015;
  }
  #endif

  #if WAVE_OCTAVES >= 6
  // Octave 5: Fine capillary sheen
  {
    vec2 d = vec2(1.92, 1.38);
    float ph = dot(p, d) + t * 2.15;
    grad += d * cos(ph) * 0.0085;
  }
  // Octave 6: Micro-shimmer
  {
    vec2 d = vec2(-2.65, 2.12);
    float ph = dot(p, d) + t * 2.65;
    grad += d * cos(ph) * 0.0052;
  }
  #endif

  return grad;
}

vec3 sampleAnalyticalSky(vec3 R) {
  float ry = max(R.y, 0.0);
  vec3 voidCol = vec3(0.0012, 0.0018, 0.0032);
  vec3 mesoCol = vec3(0.0046, 0.0068, 0.0124);
  vec3 slate = vec3(0.0155, 0.0225, 0.0390);

  vec3 col = mix(voidCol, mesoCol, exp(-ry * 4.2));
  col += slate * exp(-abs(ry - 0.08) * 8.5) * 0.82;

  // Brooding nocturnal moonlit cloud luminance so tilted ripple normals catch crisp glassy sheen at rest
  vec3 moonDir = normalize(vec3(-0.42, 0.42, -0.80));
  float moonAlign = max(dot(R, moonDir), 0.0);
  col += vec3(0.028, 0.040, 0.068) * (pow(moonAlign, 6.0) * 0.42 + pow(moonAlign, 38.0) * 1.35);

  float spriteDominance = smoothstep(0.05, 0.42, max(uSpriteIntensity, uSpriteAfterglow * 0.7));

  // Catatumbo horizon sheet-flash streak across water crests (suppressed during crimson sprites)
  vec3 fDir = normalize(vec3(uFlashDir.x, max(uFlashDir.y, 0.08), uFlashDir.z));
  float fAlign = max(dot(R, fDir), 0.0);
  float fStreak = pow(fAlign, 18.0) * 0.95 + pow(fAlign, 96.0) * 2.4;
  vec3 flashCol = vec3(0.24, 0.29, 0.39);
  col += flashCol * uFlashIntensity * (1.0 - spriteDominance * 0.88) * fStreak * 0.46;

  // Localized molten crimson Red Sprite reflection highway (never flooding the whole lake pink)
  float spriteEnergy = max(uSpriteIntensity, uSpriteAfterglow);
  if (spriteEnergy > 0.002) {
    vec3 sDir = normalize(vec3(uSpriteDir.x, 0.26, uSpriteDir.z));
    float sAlign = max(dot(R, sDir), 0.0);
    float sHighway = pow(sAlign, 16.0) * 0.55 + pow(sAlign, 84.0) * 2.8;
    vec3 spriteCol = mix(vec3(0.14, 0.0025, 0.008), vec3(1.15, 0.012, 0.036), clamp(uSpriteIntensity * 1.15, 0.0, 1.0));
    col += spriteCol * (uSpriteIntensity * 1.15 + uSpriteAfterglow * 0.42) * sHighway;
  }

  return col;
}

void main() {
  vec2 xz = vWorldPos.xz;
  float distFromOrigin = length(xz);
  float distFromCam = length(cameraPosition - vWorldPos);

  // Distance attenuation of high-frequency waves prevents far-horizon aliasing
  float detailFade = exp(-distFromCam * 0.014);
  vec2 baseGrad = waveGradient(xz, uTime) * (0.36 + 0.64 * detailFade);
  vec2 grad = baseGrad;

  // 10-slot interactive pointer wake ring buffer — crisp glassy liquid ripples
  float wakeCrest = 0.0;
  for (int i = 0; i < 10; i++) {
    vec4 rip = uRipples[i];
    if (rip.w > 0.001) {
      float age = uTime - rip.z;
      if (age > 0.0 && age < 5.2) {
        vec2 delta = xz - rip.xy;
        float d = length(delta);
        float front = age * 2.85;
        float env = exp(-pow((d - front) * 0.78, 2.0)) * exp(-age * 0.85) * rip.w;
        if (env > 0.0005 && d > 0.001) {
          float primary = cos((d - front) * 5.2);
          float harmonic = sin((d - front) * 9.8) * 0.34;
          float waveSlope = (primary + harmonic) * env * 0.44;
          grad += (delta / d) * waveSlope;
          wakeCrest += max(primary, 0.0) * env;
        }
      }
    }
  }

  // Organic wave-modulated standing Faraday capillary waves around monolith base during charge
  float faradayNormalEnergy = 0.0;
  if (uCharge > 0.005 && distFromOrigin > 0.72 && distFromOrigin < 7.6) {
    float fEnv = smoothstep(0.82, 1.55, distFromOrigin) * smoothstep(7.4, 2.0, distFromOrigin);
    float angle = atan(xz.y, xz.x);
    // Modulate radial phase organically with lake swells + azimuthal modes (zero painted bullseye decals)
    float waveWarp = (baseGrad.x * 2.8 + baseGrad.y * 2.8)
      + sin(angle * 5.0 + uTime * 1.4) * 0.16
      + sin(angle * 9.0 - uTime * 2.1) * 0.08;
    float organicR = distFromOrigin + waveWarp;
    float freq = mix(9.5, 15.5, uCharge);
    float ringWave = cos(organicR * freq - uTime * 12.5);
    float secondary = cos(organicR * freq * 1.68 + uTime * 7.2 + angle * 3.0) * 0.35;
    float radialSlope = (ringWave + secondary) * fEnv * uCharge * 0.34;
    vec2 radialDir = xz / max(distFromOrigin, 0.001);
    grad += radialDir * radialSlope;
    // Slight tangential capillary shimmer
    grad += vec2(-radialDir.y, radialDir.x) * sin(angle * 7.0 + organicR * 4.0 - uTime * 6.0) * fEnv * uCharge * 0.06;
    faradayNormalEnergy = max(ringWave + secondary * 0.5, 0.0) * fEnv * uCharge;
  }

  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = max(dot(N, V), 0.0);

  // Physical Schlick Fresnel keeping dark liquid obsidian depth at steeper viewing angles
  float fresnel = 0.028 + 0.972 * pow(1.0 - NdotV, 5.0);

  // Deep obsidian lake body (linear RGB)
  vec3 deepWater = mix(
    vec3(0.0007, 0.0010, 0.0017),
    vec3(0.0018, 0.0026, 0.0044),
    smoothstep(-0.08, 0.08, vWaveHeight)
  );

  // Analytical sky & localized specular storm reflection
  vec3 R = reflect(-V, N);
  vec3 reflCol = sampleAnalyticalSky(R);

  // Monolith & scene reflection: planar RTT on HIGH (0.5x) & MEDIUM (0.35x), crisp liquid analytical proxy on LOW
  vec2 toCam = normalize(cameraPosition.xz);
  vec2 proxyPos = xz + N.xz * 2.1;
  float along = dot(proxyPos, toCam);
  float across = length(proxyPos - toCam * along);

  if (uUsePlanarReflection > 0.5) {
    vec2 projUv = vReflCoord.xy / max(vReflCoord.w, 0.0001);
    vec2 distortedUv = clamp(projUv + N.xz * (0.048 + 0.032 * uCharge), 0.002, 0.998);
    vec3 planarSample = texture2D(uReflectionMap, distortedUv).rgb;
    float planarWeight = smoothstep(76.0, 6.0, distFromOrigin);
    // Keep peak-discharge water dark liquid obsidian with crisp localized reflections (never a flat pink sheet)
    float dischargeAtten = mix(0.84, 0.38, smoothstep(0.08, 0.88, uSpriteIntensity + uDischarge * 0.55));
    reflCol = mix(reflCol, planarSample * dischargeAtten, planarWeight * 0.82);
  } else {
    // Liquid obsidian analytical reflection fallback for LOW tier: wave-broken specular striping + silhouette
    float silWidth = mix(1.52, 0.52, clamp(along / 15.0, 0.0, 1.0));
    float waveBreak = sin(along * 2.4 + N.z * 14.0 + uTime * 1.1) * 0.14;
    float silMask = smoothstep(-0.3, 0.5, along) * smoothstep(17.5, 1.0, along)
      * smoothstep(silWidth * 1.12 + waveBreak, silWidth * 0.38, across);
    reflCol *= 1.0 - silMask * 0.88;

    // Crisp horizontal wave-broken liquid specular bands facing camera + moonlight
    float camFacingSlope = clamp(dot(N.xz, toCam) * 6.5 + 0.5, 0.0, 1.0);
    float microStripe = smoothstep(0.46, 0.88, camFacingSlope) * (0.55 + 0.45 * sin(dot(xz, toCam) * 3.8 + N.x * 16.0 - uTime * 1.4));
    vec3 moonSpecDir = normalize(vec3(-0.38, 0.38, -0.84));
    vec3 Hmoon = normalize(moonSpecDir + V);
    float liquidSpec = pow(max(dot(N, Hmoon), 0.0), 56.0);
    reflCol += vec3(0.026, 0.038, 0.064) * microStripe * (1.0 - silMask * 0.82);
    reflCol += vec3(0.075, 0.105, 0.165) * liquidSpec * (1.0 - silMask * 0.72);

    // Wave-broken basalt edge silhouette reflection framing the dark monolith shadow
    float silEdge = smoothstep(-0.05, 0.55, along) * smoothstep(14.0, 1.1, along)
      * exp(-pow((across - silWidth * 0.92) / 0.20, 2.0));
    reflCol += vec3(0.055, 0.076, 0.122) * silEdge * (0.28 + 1.15 * microStripe);
  }

  // Shimmering vertical crimson heartline & monolith core reflection highway (ALL tiers, anchors Act III!)
  float monoEnergy = clamp(
    uHeartline * 1.35 + uInducedFlash * 0.65 + uCharge * 1.05 + uDischarge * 1.55,
    0.0,
    2.2
  );
  if (monoEnergy > 0.01) {
    float rippleShimmer = 0.55 + 0.45 * smoothstep(-0.04, 0.09, N.z * toCam.y + N.x * toCam.x + abs(N.x) * 0.4);
    float narrowRibbon = smoothstep(-0.4, 0.8, along) * exp(-max(along, 0.0) * 0.16) * exp(-(across * across) * 1.15);
    float widerGlow = smoothstep(-0.8, 1.0, along) * exp(-max(along, 0.0) * 0.20) * exp(-(across * across) * 0.24);
    vec3 heartCrimson = mix(
      vec3(0.75, 0.006, 0.018),
      vec3(1.55, 0.016, 0.044),
      clamp(uDischarge * 0.8 + uCharge * 0.4 + uHeartline * 0.35, 0.0, 1.0)
    );
    float tierBoost = uUsePlanarReflection > 0.5 ? 0.58 : 0.92;
    reflCol += heartCrimson * (narrowRibbon * 1.15 + widerGlow * 0.28) * monoEnergy * rippleShimmer * tierBoost;
  }

  // Crisp localized specular reflection of the monolith core on perturbed Faraday ripples
  if (faradayNormalEnergy > 0.001) {
    vec3 coreDir = normalize(vec3(-xz.x, 3.2, -xz.y));
    vec3 H = normalize(coreDir + V);
    float spec = pow(max(dot(N, H), 0.0), 42.0);
    reflCol += vec3(1.05, 0.012, 0.032) * (spec * 1.45 + faradayNormalEnergy * 0.16) * uCharge;
  }

  // Delicate grazing silver-slate specular sheen on pointer wake crests so Act I ripples feel unmistakably alive
  if (wakeCrest > 0.001) {
    vec3 wakeLight = vec3(0.055, 0.078, 0.125) + vec3(0.32, 0.008, 0.022) * (uCharge * 0.5 + uSpriteAfterglow * 0.35);
    reflCol += wakeLight * pow(clamp(wakeCrest, 0.0, 1.6), 1.35) * (0.42 + 0.58 * fresnel);
  }

  vec3 col = mix(deepWater, reflCol, clamp(fresnel * 0.94, 0.028, 0.88));

  // Subtle meniscus contact light right around monolith waterline
  float baseRing = exp(-pow((distFromOrigin - 1.52) / 0.68, 2.0));
  float baseEnergy = uCharge * 0.55 + uDischarge * 1.05 + uHeartline * 0.42 + uInducedFlash * 0.25;
  col += vec3(0.62, 0.008, 0.022) * baseRing * baseEnergy * (0.14 + 0.24 * max(N.x + N.z, 0.0));

  // Seamless radial exponential horizon fog matching sky.frag.glsl (ZERO hard black bar!)
  vec3 horizDir = normalize(vec3(vWorldPos.x, 0.0, vWorldPos.z) + vec3(0.0, 0.0, -0.0001));
  vec3 sDirFlat = normalize(vec3(uSpriteDir.x, 0.0, uSpriteDir.z));
  vec3 fDirFlat = normalize(vec3(uFlashDir.x, 0.0, uFlashDir.z));
  float spriteDominance = smoothstep(0.05, 0.42, max(uSpriteIntensity, uSpriteAfterglow * 0.7));
  float spriteAz = pow(max(dot(horizDir, sDirFlat), 0.0), 3.0);
  float flashAz = pow(max(dot(horizDir, fDirFlat), 0.0), 2.5);

  vec3 horizonBase = vec3(0.0044, 0.0066, 0.0118);
  vec3 horizonFlash = vec3(0.036, 0.046, 0.068) * uFlashIntensity * (1.0 - spriteDominance * 0.88) * (0.45 + 0.55 * flashAz);
  vec3 horizonCrimson = vec3(0.072, 0.0020, 0.0062) * (uSpriteIntensity * 0.88 + uSpriteAfterglow * 0.48 + uCharge * 0.26) * (0.32 + 0.68 * spriteAz);
  vec3 horizonFog = horizonBase + horizonFlash + horizonCrimson;

  float fogFactor = 1.0 - exp(-pow(distFromOrigin * 0.0155, 2.15));
  fogFactor = clamp(fogFactor + smoothstep(82.0, 118.0, distFromOrigin), 0.0, 1.0);
  col = mix(col, horizonFog, fogFactor);

  gl_FragColor = vec4(col, 1.0);
}
