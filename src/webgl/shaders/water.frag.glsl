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
uniform float uUsePlanarReflection;
uniform sampler2D uReflectionMap;
uniform vec4 uRipples[8];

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
  vec3 voidCol = vec3(0.00091, 0.00121, 0.00182);
  vec3 mesoCol = vec3(0.00213, 0.00273, 0.00480);
  vec3 slate = vec3(0.00605, 0.00857, 0.01599);

  vec3 col = mix(voidCol, mesoCol, exp(-ry * 4.5));
  col += slate * exp(-abs(ry - 0.06) * 11.0) * 0.58;

  // Catatumbo horizon flash streak across water crests (cold silver-slate, zero purple)
  vec3 fDir = normalize(vec3(uFlashDir.x, max(uFlashDir.y, 0.08), uFlashDir.z));
  float fAlign = max(dot(R, fDir), 0.0);
  float fStreak = pow(fAlign, 18.0) * 1.15 + pow(fAlign, 96.0) * 2.6;
  vec3 flashCol = vec3(0.26, 0.31, 0.40);
  col += flashCol * uFlashIntensity * fStreak * 0.48;

  // Mesospheric Red Sprite crimson highway reflection
  float spriteEnergy = max(uSpriteIntensity, uSpriteAfterglow);
  if (spriteEnergy > 0.002) {
    vec3 sDir = normalize(vec3(uSpriteDir.x, 0.26, uSpriteDir.z));
    float sAlign = max(dot(R, sDir), 0.0);
    float sBand = pow(sAlign, 10.0) * 0.85 + pow(sAlign, 64.0) * 2.4;
    vec3 spriteCol = mix(vec3(0.098, 0.004, 0.014), vec3(0.85, 0.018, 0.055), clamp(uSpriteIntensity * 1.2, 0.0, 1.0));
    col += spriteCol * (uSpriteIntensity * 1.35 + uSpriteAfterglow * 0.58) * sBand;
  }

  return col;
}

void main() {
  vec2 xz = vWorldPos.xz;
  float distFromOrigin = length(xz);
  float distFromCam = length(cameraPosition - vWorldPos);

  // Distance attenuation of high-frequency waves prevents far-horizon aliasing
  float detailFade = exp(-distFromCam * 0.014);
  vec2 grad = waveGradient(xz, uTime) * (0.35 + 0.65 * detailFade);

  // 8-slot interactive pointer wake ring buffer
  for (int i = 0; i < 8; i++) {
    vec4 rip = uRipples[i];
    if (rip.w > 0.001) {
      float age = uTime - rip.z;
      if (age > 0.0 && age < 4.5) {
        vec2 delta = xz - rip.xy;
        float d = length(delta);
        float front = age * 2.65;
        float env = exp(-pow((d - front) * 0.85, 2.0)) * exp(-age * 1.15) * rip.w;
        if (env > 0.0005 && d > 0.001) {
          float waveSlope = cos((d - front) * 4.4) * env * 0.22;
          grad += (delta / d) * waveSlope;
        }
      }
    }
  }

  // Concentric Faraday capillary rings around monolith base during Hold-to-Charge
  float faradayGlint = 0.0;
  if (uCharge > 0.005 && distFromOrigin > 0.7 && distFromOrigin < 7.2) {
    float fEnv = smoothstep(0.8, 1.45, distFromOrigin) * smoothstep(6.8, 1.8, distFromOrigin);
    // Standing 18-spatial-frequency capillary oscillation tightening radially
    float freq = mix(11.0, 18.0, uCharge);
    float ringWave = cos(distFromOrigin * freq - uTime * 14.0);
    float ringSlope = ringWave * fEnv * uCharge * 0.26;
    grad += (xz / max(distFromOrigin, 0.001)) * ringSlope;
    faradayGlint = max(ringWave, 0.0) * fEnv * uCharge;
  }

  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = max(dot(N, V), 0.0);

  // Schlick Fresnel (F0 = 0.025, power 5.0)
  float fresnel = 0.025 + 0.975 * pow(1.0 - NdotV, 5.0);

  // Deep obsidian lake body (linear RGB)
  vec3 deepWater = mix(vec3(0.0006, 0.0009, 0.0014), vec3(0.0015, 0.0021, 0.0034), smoothstep(-0.08, 0.08, vWaveHeight));

  // Analytical sky & storm streak reflection
  vec3 R = reflect(-V, N);
  vec3 reflCol = sampleAnalyticalSky(R);

  // Monolith reflection: 0.5x planar RTT on HIGH tier, analytical proxy on MEDIUM/LOW
  if (uUsePlanarReflection > 0.5) {
    vec2 projUv = vReflCoord.xy / max(vReflCoord.w, 0.0001);
    vec2 distortedUv = clamp(projUv + N.xz * (0.042 + 0.03 * uCharge), 0.002, 0.998);
    vec3 planarSample = texture2D(uReflectionMap, distortedUv).rgb;
    float planarWeight = smoothstep(75.0, 6.0, distFromOrigin);
    reflCol = mix(reflCol, planarSample, planarWeight * 0.88);
  } else {
    // Soft inverted radial crimson glow proxy beneath the monolith perturbed by wave normals
    vec2 proxyPos = xz + N.xz * 2.4;
    float monoEnergy = clamp(uInducedFlash * 0.85 + uCharge * 1.1 + uDischarge * 1.8, 0.0, 2.2);
    if (monoEnergy > 0.01) {
      // Elongated along view ray toward camera like a shimmering water reflection
      vec2 toCam = normalize(cameraPosition.xz);
      float along = dot(proxyPos, toCam);
      float across = length(proxyPos - toCam * along);
      float streakMask = smoothstep(-1.5, 1.0, along) * exp(-max(along, 0.0) * 0.19) * exp(-(across * across) * 0.32);
      vec3 crimsonProxy = mix(vec3(0.18, 0.004, 0.012), vec3(1.05, 0.025, 0.068), clamp(uDischarge + uCharge * 0.5, 0.0, 1.0));
      reflCol += crimsonProxy * streakMask * monoEnergy * 0.72;
    }
  }

  // Subtle crimson rim shimmer on Faraday capillary ring crests
  if (faradayGlint > 0.001) {
    reflCol += vec3(0.78, 0.016, 0.048) * pow(faradayGlint, 2.2) * (0.28 + 0.65 * uCharge);
  }

  // Waterline meniscus contact glow right around monolith base
  float baseRing = exp(-pow((distFromOrigin - 1.55) / 0.72, 2.0));
  float baseEnergy = uCharge * 0.65 + uDischarge * 1.2 + uInducedFlash * 0.35;
  vec3 col = mix(deepWater, reflCol, clamp(fresnel * 1.18, 0.0, 1.0));
  col += vec3(0.58, 0.012, 0.034) * baseRing * baseEnergy * (0.14 + 0.22 * max(N.x + N.z, 0.0));

  // Seamless radial exponential horizon fog matching sky.frag.glsl
  float fogFactor = 1.0 - exp(-pow(distFromOrigin * 0.0145, 2.35));
  fogFactor = clamp(fogFactor + smoothstep(82.0, 118.0, distFromOrigin), 0.0, 1.0);
  vec3 voidCol = vec3(0.00091, 0.00121, 0.00182);
  vec3 horizonFog = voidCol + vec3(0.018, 0.0018, 0.0042) * (uSpriteAfterglow * 0.65 + uFlashIntensity * 0.35 + uCharge * 0.22);
  col = mix(col, horizonFog, fogFactor);

  gl_FragColor = vec4(col, 1.0);
}
