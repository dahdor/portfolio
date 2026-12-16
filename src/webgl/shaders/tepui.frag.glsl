uniform float uTime;
uniform vec3 uSunDir;
uniform float uLaserY;
uniform float uLaserIntensity;
uniform float uLaserRadius;
uniform vec3 uPointerWorld;
uniform float uPointerActive;
uniform vec3 uCameraPos;
uniform float uIsDistant;
uniform float uStaticReveal;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vSlope;
varying float vRim;
varying float vCrack;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise3D(p);
    p = p * 2.03 + vec3(13.7, 7.1, 19.3);
    a *= 0.5;
  }
  return v;
}

float ridged2(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 2; i++) {
    float n = 1.0 - abs(noise3D(vec3(p, 1.37)) * 2.0 - 1.0);
    v += n * n * a;
    p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.1;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 V = normalize(uCameraPos - vWorldPos);
  float dist = length(uCameraPos - vWorldPos);
  vec3 N = normalize(vNormal);

  // Screen-space quartzite strata, micro-grain & vertical fluting relief (skip on distant silhouettes)
  float strata = 0.5;
  float flute = 0.5;
  if (uIsDistant < 0.5) {
    strata = fbm3(vec3(vWorldPos.xz * 0.45, vWorldPos.y * 2.95));
    flute = ridged2(vWorldPos.xz * 2.05 + vec2(0.0, vWorldPos.y * 0.14));
    float rockGrain = fbm3(vec3(vWorldPos.xz * 2.4, vWorldPos.y * 1.4));
    float relief = strata * 0.52 + flute * 0.34 * vSlope + rockGrain * 0.26;

    vec3 dpdx = dFdx(vWorldPos);
    vec3 dpdy = dFdy(vWorldPos);
    float drdx = dFdx(relief);
    float drdy = dFdy(relief);

    vec3 r1 = cross(dpdy, N);
    vec3 r2 = cross(N, dpdx);
    float det = dot(dpdx, r1);
    float bumpScale = mix(0.32, 0.48, vSlope) * (1.0 - smoothstep(45.0, 95.0, dist));
    vec3 surfGrad = sign(det) * (drdx * r1 + drdy * r2);
    N = normalize(abs(det) * N - surfGrad * bumpScale);
  }

  // Precambrian Roraima quartzite mineral palette (linear RGB)
  vec3 rockDeep = vec3(0.011, 0.014, 0.019);
  vec3 rockLit = vec3(0.064, 0.082, 0.118);
  vec3 rockQuartz = vec3(0.095, 0.114, 0.148);
  vec3 summitMossSlate = vec3(0.032, 0.039, 0.050);

  float strataBand = smoothstep(0.32, 0.76, strata);
  vec3 albedo = mix(rockDeep, rockLit, strataBand * 0.78 + vSlope * 0.22);
  // Subtle paler quartzite bands on sheer faces & weathered dark summit slabs
  albedo = mix(albedo, rockQuartz, smoothstep(0.68, 0.92, strata) * vSlope * 0.45);
  albedo = mix(albedo, summitMossSlate, (1.0 - vSlope) * smoothstep(9.0, 10.1, vWorldPos.y) * 0.45);
  albedo *= 1.0 - vCrack * 0.58;
  // Crisp bright cornice rim mineral edge
  albedo += vec3(0.022, 0.028, 0.038) * vRim * smoothstep(8.2, 10.2, vWorldPos.y);

  // High-altitude cold raking mountain sunlight (14 deg) + GGX micro-specular
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float NdotL = dot(N, L);
  float wrappedDiff = clamp((NdotL + 0.16) / 1.16, 0.0, 1.0);
  float NdotV = max(dot(N, V), 0.001);
  float NdotH = max(dot(N, H), 0.0);
  float VdotH = max(dot(V, H), 0.0);

  float rough = mix(0.58, 0.36, clamp(vCrack * 0.85 + (1.0 - vSlope) * 0.28, 0.0, 1.0));
  float a2 = pow(rough, 4.0);
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / max(3.14159265 * denom * denom, 1e-4);
  float F = 0.04 + 0.96 * pow(1.0 - VdotH, 5.0);
  float G = 1.0 / max(NdotL * NdotV * 4.0 + 0.25, 0.25);
  float spec = D * F * G * clamp(NdotL, 0.0, 1.0);

  vec3 sunColor = vec3(0.74, 0.80, 0.90) * 1.42;
  vec3 skyZenithAmb = vec3(0.068, 0.088, 0.128);
  vec3 cloudBounce = vec3(0.21, 0.26, 0.34);

  float upFactor = N.y * 0.5 + 0.5;
  float cloudProx = 1.0 - smoothstep(0.0, 6.8, vWorldPos.y);
  vec3 ambient = mix(cloudBounce * (0.45 + 0.65 * cloudProx), skyZenithAmb, upFactor) * 0.68;

  // Rim Fresnel catches luminous silver-mist horizon along La Proa silhouette
  float fresnel = pow(1.0 - NdotV, 3.4);
  vec3 rimGlow = vec3(0.32, 0.38, 0.46) * fresnel * (0.35 + 0.55 * vRim) * smoothstep(0.2, 6.5, vWorldPos.y);

  vec3 color = albedo * (ambient + sunColor * wrappedDiff) + sunColor * spec * 0.28 + rimGlow;

  // Architectural topographic contours (100m major, 25m minor) & surgical LIDAR crimson sweep
  if (uIsDistant < 0.5) {
    float contourFade = (1.0 - smoothstep(38.0, 82.0, dist)) * smoothstep(0.4, 2.6, vWorldPos.y);
    float majorCoord = vWorldPos.y * 1.0;
    float majorFw = max(fwidth(majorCoord), 1e-4);
    float majorLine = 1.0 - min(abs(fract(majorCoord - 0.5) - 0.5) / (majorFw * 1.15), 1.0);

    float minorCoord = vWorldPos.y * 4.0;
    float minorFw = max(fwidth(minorCoord), 1e-4);
    float minorLine = 1.0 - min(abs(fract(minorCoord - 0.5) - 0.5) / (minorFw * 1.1), 1.0);

    // Subtle resting graphite-silver contours stronger on cliff faces
    float slopeWeight = mix(0.62, 1.0, vSlope);
    float restContour = (majorLine * 0.18 + minorLine * 0.065) * contourFade * slopeWeight;
    color += vec3(0.42, 0.48, 0.58) * restContour;

    // Surgical crimson LIDAR elevation slice
    float dy = vWorldPos.y - uLaserY;
    float core = exp(-pow(dy / 0.068, 2.0));
    float halo = exp(-pow(dy / 0.28, 2.0)) * 0.36;
    float wake = smoothstep(-2.35, 0.0, dy) * step(dy, 0.06) * exp(dy * 1.05);

    float pointerDist = length(vWorldPos.xz - uPointerWorld.xz);
    float localMask = exp(-pointerDist / max(uLaserRadius, 0.1)) * uPointerActive;
    float scanMask = clamp(mix(localMask, 1.0, uLaserIntensity), 0.0, 1.0);
    float activePower = max(uPointerActive * 0.65, uLaserIntensity);

    // HDR crimson-white laser core (exceeds bloom threshold > 0.95 cleanly)
    vec3 lidarCoreHDR = vec3(2.25, 0.25, 0.30);
    vec3 lidarCrimson = vec3(0.92, 0.028, 0.040);

    color += lidarCoreHDR * core * scanMask * (0.55 + 1.05 * activePower);
    color += lidarCrimson * halo * scanMask * activePower * 0.72;

    // Contours & summit fissures caught inside decaying wake ignite sharply in crimson
    float ignitedContour = (majorLine * 1.65 + minorLine * 0.85 + vRim * 0.28) * wake * scanMask;
    color += lidarCrimson * ignitedContour * (0.65 + 1.1 * uLaserIntensity);

    // Reduced-motion gentle static crimson contour highlight on SCAN trigger
    if (uStaticReveal > 0.001) {
      float staticMask = (majorLine * 1.2 + vRim * 0.65) * uStaticReveal * contourFade;
      color += lidarCrimson * staticMask * 0.9;
    }
  }

  // Height-stratified aerial perspective mist blending into silver cloud deck & slate mid-sky
  vec3 fogMidSlate = vec3(0.024, 0.030, 0.044);
  vec3 fogCloudMist = vec3(0.262, 0.305, 0.381);
  vec3 fogHorizon = vec3(0.42, 0.47, 0.54);

  float heightBand = smoothstep(0.0, 9.2, vWorldPos.y);
  vec3 fogColor = mix(fogCloudMist, fogMidSlate, smoothstep(0.12, 0.92, heightBand));

  // Sun-azimuth atmospheric scatter warms the horizon haze slightly toward luminous silver
  vec3 viewDir = normalize(vWorldPos - uCameraPos);
  float sunScatter = pow(max(dot(viewDir, L), 0.0), 3.0);
  fogColor = mix(fogColor, fogHorizon, sunScatter * (1.0 - heightBand * 0.65) * 0.48);

  float distFog = 1.0 - exp(-dist * mix(0.0112, 0.0138, uIsDistant));
  float cloudImmersion = smoothstep(2.45, 0.05, vWorldPos.y) * 0.92;
  float totalFog = clamp(max(distFog, cloudImmersion), 0.0, 0.98);

  color = mix(color, fogColor, totalFog);
  gl_FragColor = vec4(color, 1.0);
}
