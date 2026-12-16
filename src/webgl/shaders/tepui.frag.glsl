uniform float uTime;
uniform vec3 uSunDir;
uniform float uLaserY;
uniform float uLaserIntensity;
uniform float uLaserRadius;
uniform vec3 uPointerWorld;
uniform float uPointerActive;
uniform float uPointerHitRock;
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

// Continuous C1 triplanar sedimentary rock strata (smooth derivatives prevent dFdx stripe glitches)
float triplanarStrata(vec3 wp, vec3 n) {
  vec3 a = abs(n);
  vec3 a2 = a * a;
  vec3 w = a2 * a2;
  w /= max(w.x + w.y + w.z, 1e-4);

  float sx = fbm3(vec3(wp.z * 0.34, wp.y * 2.85, 2.1));
  float sz = fbm3(vec3(wp.x * 0.34, wp.y * 2.85, 5.7));
  float sy = fbm3(vec3(wp.x * 0.42, wp.z * 0.42, 8.3));
  float base = sx * w.x + sy * w.y + sz * w.z;

  float phase = wp.y * 5.2 + base * 3.4;
  float bedded = 0.5 + 0.34 * sin(phase) + 0.16 * sin(phase * 2.1 + 1.1);
  return mix(base, bedded, 0.36);
}

float safeChannel(float v) {
  return (v >= 0.0 && v < 65000.0) ? min(v, 16.0) : 0.0;
}

void main() {
  vec3 toCam = uCameraPos - vWorldPos;
  float dist = max(length(toCam), 1e-4);
  vec3 V = toCam / dist;
  float nLen2 = dot(vNormal, vNormal);
  vec3 N = nLen2 > 1e-10 ? vNormal * inversesqrt(nLen2) : vec3(0.0, 1.0, 0.0);

  float isSummitFlat = (1.0 - smoothstep(0.12, 0.46, vSlope)) * smoothstep(8.6, 9.85, vWorldPos.y);

  // Screen-space quartzite strata, angular slab grain & vertical fluting relief
  float strata = 0.5;
  float flute = 0.5;
  float slabGrain = 0.5;
  if (uIsDistant < 0.5) {
    strata = triplanarStrata(vWorldPos, N);
    flute = ridged2(vWorldPos.xz * 2.15 + vec2(0.0, vWorldPos.y * 0.16));
    slabGrain = fbm3(vec3(vWorldPos.xz * 3.6, vWorldPos.y * 1.8));
    float fineMineral = noise3D(vWorldPos * 8.5);

    // Keep horizontal summit slabs crisp and matte-flat (no wavy bumps), push sharp relief on vertical cliffs
    float cliffRelief = strata * 0.58 + flute * 0.36 + slabGrain * 0.18;
    float summitRelief = slabGrain * 0.24 + fineMineral * 0.14 - vCrack * 0.42;
    float relief = mix(summitRelief, cliffRelief, vSlope);

    vec3 dpdx = dFdx(vWorldPos);
    vec3 dpdy = dFdy(vWorldPos);
    float drdx = dFdx(relief);
    float drdy = dFdy(relief);

    vec3 r1 = cross(dpdy, N);
    vec3 r2 = cross(N, dpdx);
    float det = dot(dpdx, r1);
    float bumpScale = mix(0.14, 0.54, vSlope) * (1.0 - smoothstep(46.0, 96.0, dist));
    vec3 surfGrad = sign(det) * (drdx * r1 + drdy * r2);
    vec3 perturbed = abs(det) * N - surfGrad * bumpScale;
    float pLen2 = dot(perturbed, perturbed);
    N = pLen2 > 1e-10 ? perturbed * inversesqrt(pLen2) : N;
  } else {
    strata = fbm3(vec3(vWorldPos.xz * 0.22, vWorldPos.y * 1.9));
  }

  // Precambrian Roraima quartzite mineral palette (linear RGB)
  vec3 rockDeep = vec3(0.011, 0.014, 0.019);
  vec3 rockLit = vec3(0.062, 0.078, 0.112);
  vec3 rockQuartz = vec3(0.102, 0.118, 0.146);
  vec3 summitStoneDark = vec3(0.022, 0.026, 0.034);
  vec3 summitStoneDry = vec3(0.056, 0.064, 0.078);

  float strataBand = smoothstep(0.28, 0.78, strata);
  vec3 albedo = mix(rockDeep, rockLit, strataBand * 0.78 + vSlope * 0.22);
  albedo = mix(albedo, rockQuartz, smoothstep(0.66, 0.90, strata) * vSlope * 0.48);

  // Matte weathered volcanic quartzite slabs on summit plateau with crisp dry mineral variation
  vec3 summitAlbedo = mix(summitStoneDark, summitStoneDry, smoothstep(0.32, 0.74, slabGrain));
  albedo = mix(albedo, summitAlbedo, isSummitFlat * 0.85);

  // Deep charcoal crevice AO carves stepped quartzite slabs sharply
  float creviceAO = mix(0.58, 0.78, isSummitFlat);
  albedo *= 1.0 - vCrack * creviceAO;

  // Dry mineral dust along cornice rim edge
  albedo += vec3(0.024, 0.029, 0.037) * vRim * smoothstep(8.2, 10.2, vWorldPos.y) * smoothstep(0.16, 0.58, vSlope);

  // High-altitude cold raking mountain sunlight (14 deg) + matte mineral GGX micro-specular
  vec3 L = normalize(uSunDir);
  vec3 halfVec = L + V;
  float hLen2 = dot(halfVec, halfVec);
  vec3 H = hLen2 > 1e-10 ? halfVec * inversesqrt(hLen2) : N;
  float NdotL = dot(N, L);
  float wrappedDiff = clamp((NdotL + 0.14) / 1.14, 0.0, 1.0);
  float NdotV = max(dot(N, V), 0.001);
  float NdotH = max(dot(N, H), 0.0);
  float VdotH = max(dot(V, H), 0.0);

  // High roughness (0.84-0.90) on horizontal quartzite slabs eliminates ocean-water sheen
  float rough = mix(0.86, 0.58, vSlope);
  rough = clamp(rough + isSummitFlat * (0.04 - vCrack * 0.04), 0.52, 0.91);
  float r2 = rough * rough;
  float a2 = r2 * r2;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  float D = a2 / max(3.14159265 * denom * denom, 1e-4);
  float fBase = clamp(1.0 - VdotH, 0.0, 1.0);
  float fBase2 = fBase * fBase;
  float F = 0.03 + 0.97 * (fBase2 * fBase2 * fBase);
  float G = 1.0 / max(NdotL * NdotV * 4.0 + 0.25, 0.25);
  float spec = D * F * G * clamp(NdotL, 0.0, 1.0);
  float specWeight = mix(0.08, 0.25, vSlope);

  vec3 sunColor = vec3(0.76, 0.81, 0.90) * 1.44;
  vec3 skyZenithAmb = vec3(0.064, 0.082, 0.118);
  vec3 cloudBounce = vec3(0.20, 0.25, 0.33);

  float upFactor = N.y * 0.5 + 0.5;
  float cloudProx = 1.0 - smoothstep(0.0, 6.8, vWorldPos.y);
  vec3 ambient = mix(cloudBounce * (0.45 + 0.65 * cloudProx), skyZenithAmb, upFactor) * 0.66;

  // Suppress grazing ocean-sheen Fresnel on horizontal summit slabs; preserve silhouette rim on cliffs
  float fresnel = pow(max(1.0 - NdotV, 1e-4), 3.6);
  float rimFresnelMask = clamp(vSlope * 0.85 + vRim * smoothstep(0.20, 0.58, vSlope) * 0.65, 0.0, 1.0);
  vec3 rimGlow = vec3(0.28, 0.34, 0.42) * fresnel * rimFresnelMask * smoothstep(0.6, 6.8, vWorldPos.y) * 0.72;

  vec3 color = albedo * (ambient + sunColor * wrappedDiff) + sunColor * spec * specWeight + rimGlow;

  // Architectural topographic contours (100m major, 25m minor) & surgical LIDAR crimson sweep
  if (uIsDistant < 0.5) {
    float contourFade = (1.0 - smoothstep(38.0, 84.0, dist)) * smoothstep(0.4, 2.6, vWorldPos.y);
    float majorCoord = vWorldPos.y * 1.0;
    float majorFw = max(fwidth(majorCoord), 1e-4);
    float majorLine = 1.0 - min(abs(fract(majorCoord - 0.5) - 0.5) / (majorFw * 1.12), 1.0);

    float minorCoord = vWorldPos.y * 4.0;
    float minorFw = max(fwidth(minorCoord), 1e-4);
    float minorLine = 1.0 - min(abs(fract(minorCoord - 0.5) - 0.5) / (minorFw * 1.08), 1.0);

    // Subtle resting graphite-silver contours on cliffs and stepped slab edges (quiet on flat summit tops)
    float slopeWeight = mix(0.22, 1.0, smoothstep(0.08, 0.45, vSlope));
    float restContour = (majorLine * 0.16 + minorLine * 0.055) * contourFade * slopeWeight;
    color += vec3(0.42, 0.48, 0.58) * restContour;

    // 1. Vertical cliff elevation slice: strictly slope/rim-gated + fwidth-scaled 2-4px razor cut
    float wallMask = clamp(
      smoothstep(0.20, 0.58, vSlope) + vRim * 0.45 * smoothstep(0.14, 0.48, vSlope),
      0.0,
      1.0
    );
    float vertHandOff = 1.0 - smoothstep(10.08, 10.28, uLaserY);
    float dy = vWorldPos.y - uLaserY;
    float fwY = max(fwidth(vWorldPos.y), 0.004);
    float coreW = clamp(fwY * 1.55, 0.014, 0.044);
    float haloW = clamp(fwY * 4.6, 0.048, 0.125);

    float vCoreArg = dy / coreW;
    float vHaloArg = dy / haloW;
    float vCore = exp(-(vCoreArg * vCoreArg)) * wallMask * vertHandOff;
    float vHalo = exp(-(vHaloArg * vHaloArg)) * 0.24 * wallMask * vertHandOff;
    float vWake = smoothstep(-2.0, 0.0, dy) * step(dy, 0.04) * exp(clamp(dy, -20.0, 0.04) * 1.15) * wallMask * vertHandOff;

    float pointerDist = length(vWorldPos.xz - uPointerWorld.xz);
    float activeRockPtr = uPointerActive * uPointerHitRock;
    float localMask = exp(-pointerDist / max(uLaserRadius, 0.1)) * activeRockPtr;
    float scanMask = clamp(mix(localMask, 1.0, uLaserIntensity), 0.0, 1.0);
    float activePower = max(activeRockPtr * 0.58, uLaserIntensity);

    // 2. Summit plateau horizontal survey wave when uLaserY > 9.75
    float summitT = clamp((uLaserY - 9.75) / 0.90, 0.0, 1.0);
    float summitEnv = smoothstep(0.0, 0.06, summitT) * (1.0 - smoothstep(0.90, 1.0, summitT));
    float waveZ = mix(-2.2, 12.8, summitT);
    float dz = vWorldPos.z - waveZ;
    float fwZ = max(fwidth(vWorldPos.z), 0.008);
    float sCoreW = clamp(fwZ * 1.75, 0.025, 0.075);
    float sHaloW = clamp(fwZ * 4.2, 0.062, 0.165);

    float sCoreArg = dz / sCoreW;
    float sHaloArg = dz / sHaloW;
    float sCore = exp(-(sCoreArg * sCoreArg)) * isSummitFlat * summitEnv * uLaserIntensity;
    float sHalo = exp(-(sHaloArg * sHaloArg)) * 0.22 * isSummitFlat * summitEnv * uLaserIntensity;
    float sWake = smoothstep(-1.6, 0.0, dz) * step(dz, 0.05) * exp(clamp(dz, -20.0, 0.05) * 1.85) * isSummitFlat * summitEnv * uLaserIntensity;

    // Hairline contour glint strictly within 2 units of active rock raycast hit (zero broad crevice glow)
    float summitPtrFissure = majorLine * exp(-pointerDist / 1.8) * activeRockPtr * isSummitFlat * (1.0 - uLaserIntensity) * 0.12;

    // HDR surgical crimson laser core (triggers tight selective bloom without pastel-pink blowout)
    vec3 lidarCoreHDR = vec3(1.88, 0.17, 0.21);
    vec3 lidarCrimson = vec3(0.92, 0.026, 0.038);

    color += lidarCoreHDR * (vCore * scanMask * (0.45 + 0.95 * activePower) + sCore * 1.35);
    color += lidarCrimson * (vHalo * scanMask * activePower * 0.68 + sHalo * 0.62);

    // Contours & hairline fissures caught inside tight decaying wake ignite cleanly in crimson
    float cliffWakeLines = (majorLine * 1.55 + minorLine * 0.75 + vRim * 0.25) * vWake * scanMask;
    float crackVal = clamp(vCrack, 0.0, 1.0);
    float crackSq = crackVal * crackVal;
    float crackHairline = crackSq * crackSq * crackVal;
    float summitWakeFissures = (majorLine * 0.65 + crackHairline * 0.28) * sWake;
    color += lidarCrimson * (cliffWakeLines * (0.55 + 1.05 * uLaserIntensity) + summitWakeFissures * 0.85 + summitPtrFissure);

    // Reduced-motion gentle static crimson contour highlight on SCAN trigger
    if (uStaticReveal > 0.001) {
      float staticMask = (majorLine * 1.1 + vCrack * isSummitFlat * 0.85 + vRim * wallMask * 0.6) * uStaticReveal * contourFade;
      color += lidarCrimson * staticMask * 0.88;
    }
  }

  // Height-stratified aerial perspective mist blending into silver cloud deck & slate mid-sky
  vec3 fogMidSlate = vec3(0.044, 0.056, 0.078);
  vec3 fogCloudMist = vec3(0.225, 0.268, 0.342);
  vec3 fogHorizon = vec3(0.44, 0.50, 0.58);

  float heightBand = smoothstep(0.0, 9.6, vWorldPos.y);
  vec3 fogColor = mix(fogCloudMist, fogMidSlate, smoothstep(0.14, 0.94, heightBand));

  vec3 viewDir = -V;
  float vd = max(dot(viewDir, L), 0.0);
  float sunScatter = vd * vd * vd;
  fogColor = mix(fogColor, fogHorizon, sunScatter * (1.0 - heightBand * 0.62) * 0.44);

  float distFog = 1.0 - exp(-dist * mix(0.0106, 0.0172, uIsDistant));
  // Dissolve lowest talus skirt cleanly into cloud sea; deep buried mesh skirts match lower sky dome exactly
  float cloudImmersion = smoothstep(1.95, 0.05, vWorldPos.y) * 0.82;
  float skirtDissolve = smoothstep(1.15, -0.22, vWorldPos.y);
  cloudImmersion = max(cloudImmersion, skirtDissolve);

  vec3 skyUnderCloud = mix(vec3(0.054, 0.070, 0.102), vec3(0.225, 0.268, 0.342), smoothstep(-0.34, 0.02, viewDir.y));
  float buriedSkirt = smoothstep(0.15, -1.65, vWorldPos.y);
  float act2TalusBlend = smoothstep(1.35, 0.10, vWorldPos.y) * (1.0 - buriedSkirt) * smoothstep(0.08, 0.40, -viewDir.y);
  fogColor = mix(fogColor, vec3(0.29, 0.34, 0.41), act2TalusBlend * 0.48);
  fogColor = mix(fogColor, skyUnderCloud, buriedSkirt);

  float totalFog = clamp(max(distFog, cloudImmersion), 0.0, 1.0);
  if (uIsDistant > 0.5) {
    totalFog = clamp(max(totalFog, 0.56), 0.0, 1.0);
    fogColor = mix(fogColor, mix(vec3(0.24, 0.29, 0.37), skyUnderCloud, buriedSkirt), 0.32);
    fogColor = mix(fogColor, skyUnderCloud, buriedSkirt);
  }

  color = mix(color, fogColor, totalFog);
  color = vec3(safeChannel(color.r), safeChannel(color.g), safeChannel(color.b));
  gl_FragColor = vec4(color, 1.0);
}
