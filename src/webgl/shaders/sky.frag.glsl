precision highp float;

varying vec3 vWorldDir;

uniform float uTime;
uniform float uFlashIntensity;
uniform vec3 uFlashDir;
uniform vec3 uFlashColor;
uniform float uSpriteIntensity;
uniform float uSpriteAfterglow;
uniform vec3 uSpriteDir;
uniform float uCharge;
uniform float uAmbientBreath;

const float PI = 3.14159265359;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm3(vec3 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * noise3(p);
    p = p * 2.04 + vec3(17.1, 31.7, 11.3);
    amp *= 0.5;
  }
  return value;
}

float fbm2(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    value += amp * noise2(p);
    p = rot * p * 2.07 + vec2(13.4, 7.9);
    amp *= 0.5;
  }
  return value;
}

float henyeyGreenstein(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5));
}

// Single filamentary columniform / jellyfish Red Sprite streamer with downward branching roots
vec2 spriteColumn(vec2 p, float cx, float topY, float botY, float halfW, float seed, float time) {
  float dy = clamp((p.y - botY) / max(topY - botY, 0.001), 0.0, 1.0);
  float vMask = smoothstep(botY - 0.015, botY + 0.055, p.y) * smoothstep(topY + 0.025, topY - 0.018, p.y);
  if (vMask <= 0.001) return vec2(0.0);

  // Subtle natural curvature & downward capillary spread
  float sway = sin(p.y * 19.0 + seed * 11.0 + time * 0.35) * 0.0045 * (1.0 - dy);
  float dx = p.x - (cx + sway);

  // Crisp ionized upper head narrowing slightly into fine tendrils
  float widthProfile = halfW * mix(1.45, 0.85, dy);
  float mainShaft = exp(-(dx * dx) / (widthProfile * widthProfile));

  // Twin descending plasma fork branches in lower 55% of streamer
  float branchProgress = smoothstep(0.62, 0.08, dy);
  float spread = (0.010 + 0.018 * hash12(vec2(seed, 3.7))) * branchProgress;
  float b1 = exp(-pow(dx - spread, 2.0) / (halfW * halfW * 0.55));
  float b2 = exp(-pow(dx + spread * 0.85, 2.0) / (halfW * halfW * 0.48));
  float branches = (b1 + b2) * 0.58 * branchProgress;

  // Fine beaded ionization texture along the column
  float bead = 0.72 + 0.28 * sin(p.y * 86.0 + seed * 23.0);
  float core = (mainShaft + branches) * vMask * bead;

  // Intense bright head lobe near upper 30% of each column
  float headY = mix(botY, topY, 0.76);
  float head = exp(-((dx * dx) / (halfW * halfW * 1.65) + pow((p.y - headY) / 0.036, 2.0)));
  return vec2(core, head * vMask);
}

void main() {
  vec3 rd = normalize(vWorldDir);
  float y = rd.y;

  // 1. Abyssal night zenith & subtle nocturnal mesospheric atmosphere (linear RGB)
  vec3 voidCol = vec3(0.0011, 0.0016, 0.0028);
  vec3 mesoCol = vec3(0.0034, 0.0048, 0.0086);
  vec3 anvilSlate = vec3(0.0092, 0.0132, 0.0238);

  float horizonBand = exp(-max(y, 0.0) * 4.4);
  vec3 col = mix(voidCol, mesoCol, horizonBand * 0.92 + smoothstep(0.0, 0.32, y) * 0.14);

  // Subtle cool moonlit upper-atmosphere gradient behind the storm deck so silhouette reads at rest
  vec3 moonDir = normalize(vec3(-0.42, 0.55, -0.72));
  float moonGlow = pow(max(dot(rd, moonDir), 0.0), 4.0);
  col += vec3(0.0085, 0.0125, 0.0225) * moonGlow * smoothstep(0.02, 0.36, y);
  col += anvilSlate * exp(-abs(y - 0.065) * 9.5) * (0.68 + uAmbientBreath * 0.24);

  // 2. Brooding Moonlit Cumulonimbus Storm Anvil Deck (0.0 < rd.y < 0.28)
  float drift = uTime * 0.0055;
  vec3 cloudCoord = vec3(rd.x * 2.8 + drift, rd.y * 7.8, rd.z * 2.8 - drift * 0.62);
  float warp = fbm3(cloudCoord * 0.85 + vec3(0.0, -uTime * 0.0028, 0.0));
  float nMain = fbm3(cloudCoord + vec3(warp * 0.92, warp * 0.34, -warp * 0.72));
  float nDetail = fbm3(cloudCoord * 2.4 - vec3(drift * 1.35, warp * 0.38, 0.0));

  // Directional cloud ridge sample toward moonlight for genuine brooding volumetric depth at rest
  float nSunStep = fbm3(cloudCoord + vec3(warp * 0.92, warp * 0.34, -warp * 0.72) + moonDir * 0.18);
  float ridgeLight = clamp((nMain - nSunStep) * 3.8 + 0.32, 0.0, 1.0);

  float anvilTop = 0.17 + nMain * 0.13 + (nDetail - 0.5) * 0.045;
  float anvilMask = smoothstep(anvilTop + 0.048, anvilTop - 0.055, y) * smoothstep(-0.02, 0.025, y);
  float cloudDensity = clamp((nMain * 0.70 + nDetail * 0.40 - 0.23) * 1.9, 0.0, 1.0) * anvilMask;
  float opticalDepth = cloudDensity * (1.42 - smoothstep(0.05, 0.24, y) * 0.78);

  // Decouple cold silver sheet lightning from crimson Red Sprite discharges (zero dusty pink fog)
  float spriteEnergy = max(uSpriteIntensity, uSpriteAfterglow);
  float spriteDominance = smoothstep(0.05, 0.42, max(uSpriteIntensity, uSpriteAfterglow * 0.7));

  vec3 flashDir = normalize(uFlashDir);
  float cosTheta = dot(rd, flashDir);
  float phase = henyeyGreenstein(cosTheta, 0.60);
  float cellProximity = exp(-max(1.0 - cosTheta, 0.0) * 8.5);
  float beer = exp(-opticalDepth * 2.55);
  float powder = 1.0 - exp(-opticalDepth * 4.9);
  float edgeScatter = beer * (0.32 + 0.68 * powder);

  // Brooding charcoal-obsidian cloud bellies with subtle moonlit slate upper rims at rest
  vec3 cloudShadow = vec3(0.0022, 0.0031, 0.0054);
  vec3 cloudMoonRim = vec3(0.017, 0.024, 0.041);
  float topCrest = smoothstep(0.06, 0.21, y) * ridgeLight;
  vec3 cloudBaseCol = mix(cloudShadow, cloudMoonRim, topCrest * (0.58 + 0.42 * edgeScatter));

  // Sheet lightning scatter strictly suppressed during crimson sprite discharges
  float sheetEnergy = uFlashIntensity * (1.0 - spriteDominance * 0.90) * (0.28 + 1.35 * cellProximity + 0.42 * phase);
  vec3 silverScatter = vec3(0.22, 0.27, 0.36);

  // Deep molten crimson rim backlighting along anvil crests during charge & Red Sprite discharge
  vec3 sDirFlat = normalize(vec3(uSpriteDir.x, 0.0, uSpriteDir.z));
  vec3 rdFlat = normalize(vec3(rd.x, 0.0, rd.z));
  float spriteAz = pow(max(dot(rdFlat, sDirFlat), 0.0), 3.0);
  vec3 crimsonBacklit = vec3(0.72, 0.007, 0.020);
  float crimsonRimMask = edgeScatter * (0.22 + 0.78 * smoothstep(0.04, 0.20, y)) * (0.25 + 0.75 * spriteAz);

  vec3 cloudLit = cloudBaseCol;
  cloudLit += silverScatter * sheetEnergy * (0.10 + 0.92 * edgeScatter);
  cloudLit += crimsonBacklit * (uSpriteIntensity * 0.82 + uSpriteAfterglow * 0.36 + uCharge * 0.32) * crimsonRimMask;

  col = mix(col, cloudLit, clamp(cloudDensity * 1.18, 0.0, 0.97));

  // Crisp backlit rim halo escaping right over the upper anvil silhouette
  float rimLeak = smoothstep(anvilTop - 0.025, anvilTop + 0.018, y) * exp(-max(y - anvilTop, 0.0) * 16.0);
  col += silverScatter * sheetEnergy * rimLeak * 0.22;
  col += crimsonBacklit * (uSpriteIntensity * 0.52 + uSpriteAfterglow * 0.24 + uCharge * 0.16) * spriteAz * rimLeak * 0.42;

  // 2b. Razor-fine sub-pixel upper-mesosphere starfield (y > 0.35, zero polka dots)
  if (y > 0.35 && cloudDensity < 0.15) {
    vec2 starUv = vec2(atan(rd.z, rd.x) * 285.0, asin(clamp(y, 0.0, 1.0)) * 570.0);
    vec2 cell = floor(starUv);
    vec2 local = fract(starUv) - 0.5;
    float rnd = hash12(cell);
    if (rnd > 0.9968) {
      vec2 jitter = vec2(hash12(cell + 19.3), hash12(cell + 47.1)) - 0.5;
      float d = length(local - jitter * 0.52);
      float twinkle = 0.72 + 0.28 * sin(uTime * (1.1 + rnd * 2.2) + rnd * 62.0);
      float star = smoothstep(0.075, 0.0, d) * smoothstep(0.35, 0.54, y) * (1.0 - smoothstep(0.02, 0.15, cloudDensity));
      col += vec3(0.62, 0.70, 0.85) * star * twinkle * 0.18;
    }
  }

  // 3. Mesospheric Red Sprites — Crisp Columniform / Jellyfish Plasma Streamers (0.14 < rd.y < 0.58)
  if (spriteEnergy > 0.002 && y > 0.12 && y < 0.62) {
    vec3 sRight = normalize(cross(vec3(0.0, 1.0, 0.0), sDirFlat));
    float forward = dot(rdFlat, sDirFlat);

    if (forward > 0.22) {
      float sx = dot(rd, sRight) / max(forward, 0.28);
      float sy = y;
      vec2 sp = vec2(sx, sy);

      // Tight high-altitude diffuse crimson saucer halo crown framed cleanly inside dark upper mesosphere
      float crownX = sx / 0.21;
      float crownY = (sy - 0.355) / 0.038;
      float crownHalo = exp(-(crownX * crownX + crownY * crownY));

      // Subtle dark-ruby ionospheric blush strictly localized around the sprite cluster
      float localBlush = exp(-((sx / 0.30) * (sx / 0.30) + ((sy - 0.29) / 0.09) * ((sy - 0.29) / 0.09)));

      // 9 razor-crisp jellyfish/columniform sprite plasma streamers framed completely beneath dark zenith
      vec2 c0 = spriteColumn(sp, -0.155, 0.315, 0.165, 0.0052, 1.1, uTime);
      vec2 c1 = spriteColumn(sp, -0.102, 0.340, 0.150, 0.0066, 2.3, uTime);
      vec2 c2 = spriteColumn(sp, -0.052, 0.362, 0.138, 0.0078, 3.7, uTime);
      vec2 c3 = spriteColumn(sp, -0.006, 0.376, 0.130, 0.0086, 5.1, uTime);
      vec2 c4 = spriteColumn(sp,  0.034, 0.366, 0.138, 0.0076, 6.4, uTime);
      vec2 c5 = spriteColumn(sp,  0.082, 0.346, 0.150, 0.0068, 7.9, uTime);
      vec2 c6 = spriteColumn(sp,  0.130, 0.326, 0.162, 0.0056, 9.2, uTime);
      vec2 c7 = spriteColumn(sp,  0.178, 0.302, 0.175, 0.0046, 10.6, uTime);
      vec2 c8 = spriteColumn(sp, -0.026, 0.352, 0.145, 0.0044, 12.1, uTime);

      float filamentSum =
        c0.x * 0.62 + c1.x * 0.85 + c2.x * 1.05 + c3.x * 1.25 +
        c4.x * 1.12 + c5.x * 0.92 + c6.x * 0.78 + c7.x * 0.56 + c8.x * 0.95;
      float headSum =
        c0.y * 0.55 + c1.y * 0.82 + c2.y * 1.05 + c3.y * 1.28 +
        c4.y * 1.10 + c5.y * 0.88 + c6.y * 0.72 + c7.y * 0.48 + c8.y * 0.90;

      // High-frequency fine plasma hair filaments modulating the streamer bundle
      float fineWarp = (fbm2(vec2(sx * 18.0, sy * 10.0)) - 0.5) * 0.035;
      float fineHair = pow(1.0 - abs(fbm2(vec2((sx + fineWarp) * 68.0, sy * 4.8 + uTime * 0.15)) * 2.0 - 1.0), 4.2);
      float hairEnv = exp(-(sx * sx) / 0.018) * smoothstep(0.13, 0.22, sy) * smoothstep(0.37, 0.26, sy);

      float totalStreamers = filamentSum * (0.74 + 0.42 * fineHair) + fineHair * hairEnv * 0.58;

      // Deep nitrogen-crimson palette (linear RGB — razor crisp against pitch-black mesosphere)
      vec3 tendrilBruise = vec3(0.085, 0.0022, 0.0095);
      vec3 spriteCrimson = vec3(0.92, 0.0075, 0.024);
      vec3 plasmaCore = vec3(2.85, 0.028, 0.076);
      vec3 headHot = vec3(3.65, 0.20, 0.29);

      float heightRatio = smoothstep(0.14, 0.32, sy);
      vec3 streamerCol = mix(tendrilBruise, spriteCrimson, heightRatio);
      streamerCol = mix(streamerCol, plasmaCore, smoothstep(0.24, 0.35, sy) * clamp(uSpriteIntensity, 0.0, 1.0) * 0.85);

      vec3 spriteLight =
        streamerCol * totalStreamers * (uSpriteIntensity * 2.05 + uSpriteAfterglow * 0.34) +
        headHot * pow(clamp(headSum, 0.0, 1.4), 1.45) * uSpriteIntensity * 0.95 +
        spriteCrimson * crownHalo * (uSpriteIntensity * 0.62 + uSpriteAfterglow * 0.24) +
        tendrilBruise * localBlush * (uSpriteIntensity * 0.34 + uSpriteAfterglow * 0.20);

      // Storm anvil cleanly occludes only the lowest sprite streamer roots
      float spriteOcclusion = 1.0 - cloudDensity * smoothstep(0.21, 0.12, sy) * 0.9;
      col += spriteLight * spriteOcclusion;
    }
  }

  // 4. Seamless Dynamic Horizon Atmospheric Mist (exact match to water.frag.glsl — ZERO hard black stripe)
  vec3 fDirFlat = normalize(vec3(uFlashDir.x, 0.0, uFlashDir.z));
  float flashAz = pow(max(dot(rdFlat, fDirFlat), 0.0), 2.5);
  vec3 horizonBase = vec3(0.0044, 0.0066, 0.0118);
  vec3 horizonFlash = vec3(0.036, 0.046, 0.068) * uFlashIntensity * (1.0 - spriteDominance * 0.88) * (0.45 + 0.55 * flashAz);
  vec3 horizonCrimson = vec3(0.072, 0.0020, 0.0062) * (uSpriteIntensity * 0.88 + uSpriteAfterglow * 0.48 + uCharge * 0.26) * (0.32 + 0.68 * spriteAz);
  vec3 horizonFog = horizonBase + horizonFlash + horizonCrimson;

  float mist = pow(1.0 - smoothstep(-0.02, 0.14, y), 1.65);
  col = mix(col, horizonFog, mist);

  gl_FragColor = vec4(col, 1.0);
}
