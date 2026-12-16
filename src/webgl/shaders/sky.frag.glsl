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

// Crisp dendritic mesospheric Red Sprite streamer with domain-warped lightning kinks & capillary forks
vec2 spriteColumn(vec2 p, float cx, float topY, float botY, float halfW, float seed, float time) {
  float vMask = smoothstep(botY - 0.012, botY + 0.048, p.y) * smoothstep(topY + 0.018, topY - 0.014, p.y);
  if (vMask <= 0.001 || abs(p.x - cx) > 0.072) return vec2(0.0);

  float dy = clamp((p.y - botY) / max(topY - botY, 0.001), 0.0, 1.0);

  // Domain-warped fBM kinks replace smooth sine sway for authentic ionized plasma fractures
  float macroKink = (fbm2(vec2(p.y * 13.5 + seed * 5.7, seed * 3.1 + time * 0.22)) - 0.5) * 0.014 * (1.0 - dy * 0.45);
  float microKink = (noise2(vec2(p.y * 44.0 + seed * 17.3, seed * 9.1)) - 0.5) * 0.0044 * (1.0 - dy * 0.30);
  float dx = p.x - (cx + macroKink + microKink);

  // Razor-crisp filament cross-section (narrow ionized spine + delicate crimson sheath)
  float widthProfile = halfW * mix(0.68, 1.08, dy);
  float coreShaft = exp(-pow(abs(dx) / max(widthProfile, 0.0006), 1.45));
  float sheath = exp(-abs(dx) / max(widthProfile * 2.8, 0.0015)) * 0.16;

  // 4 asymmetric downward-forking dendritic capillary branches fraying toward cloud tops
  float h1 = hash12(vec2(seed, 1.9));
  float h2 = hash12(vec2(seed, 4.7));
  float h3 = hash12(vec2(seed, 8.3));
  float dir1 = h1 > 0.5 ? 1.0 : -1.0;

  float p1 = smoothstep(0.68, 0.06, dy);
  float k1 = (noise2(vec2(p.y * 32.0 + seed * 4.1, 2.3)) - 0.5) * 0.0042;
  float off1 = dir1 * (0.007 + 0.015 * h2) * pow(p1, 0.85) + k1 * p1;
  float b1 = exp(-pow(abs(dx - off1) / (halfW * 0.54), 1.4)) * p1 * 0.72;

  float p2 = smoothstep(0.54, 0.04, dy);
  float k2 = (noise2(vec2(p.y * 38.0 + seed * 9.4, 6.1)) - 0.5) * 0.0045;
  float off2 = -dir1 * (0.009 + 0.017 * h3) * pow(p2, 0.92) + k2 * p2;
  float b2 = exp(-pow(abs(dx - off2) / (halfW * 0.48), 1.4)) * p2 * 0.64;

  // Secondary sub-forks splitting off primary roots in lower third
  float p3 = smoothstep(0.38, 0.02, dy);
  float off3 = off1 + dir1 * (0.005 + 0.011 * h1) * p3;
  float b3 = exp(-pow(abs(dx - off3) / (halfW * 0.36), 1.35)) * p3 * 0.48;

  float p4 = smoothstep(0.32, 0.02, dy);
  float off4 = off2 - dir1 * (0.004 + 0.009 * h2) * p4;
  float b4 = exp(-pow(abs(dx - off4) / (halfW * 0.34), 1.35)) * p4 * 0.42;

  float branches = b1 + b2 + b3 + b4;

  // Irregular plasma beading along the ionized channel
  float beadNoise = noise2(vec2(p.y * 74.0 + seed * 19.0, seed * 2.7));
  float bead = 0.66 + 0.44 * smoothstep(0.28, 0.82, beadNoise);
  float core = (coreShaft + sheath + branches) * vMask * bead;

  // Tight, crisp ionized plasma node (never a bloated vertical pill) + secondary upper knot
  float nodeY1 = mix(botY, topY, 0.77 + (h1 - 0.5) * 0.08);
  float nodeY2 = mix(botY, topY, 0.56 + (h2 - 0.5) * 0.10);
  float node1 = exp(-(pow(abs(dx) / (halfW * 1.18), 1.6) + pow((p.y - nodeY1) / 0.0125, 2.0)));
  float node2 = exp(-(pow(abs(dx) / (halfW * 0.92), 1.6) + pow((p.y - nodeY2) / 0.0095, 2.0))) * 0.55;
  return vec2(core, (node1 + node2) * vMask);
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

      // Delicate high-altitude diffuse saucer halo crowning the primary asymmetric jellyfish core
      float crownX = (sx - 0.018) / 0.165;
      float crownY = (sy - 0.376) / 0.028;
      float crownHalo = exp(-(crownX * crownX + crownY * crownY));

      // Subtle localized ionospheric ruby blush strictly enveloping the dendritic cluster
      float localBlush = exp(-(((sx - 0.005) / 0.25) * ((sx - 0.005) / 0.25) + ((sy - 0.285) / 0.082) * ((sy - 0.285) / 0.082)));

      // Organic asymmetric Catatumbo sprite cluster: 1 dramatic jellyfish core + staggered satellite tendrils
      vec2 c0 = spriteColumn(sp,  0.022, 0.394, 0.124, 0.0033, 5.1, uTime);
      vec2 c1 = spriteColumn(sp,  0.004, 0.378, 0.132, 0.0026, 3.7, uTime);
      vec2 c2 = spriteColumn(sp,  0.044, 0.368, 0.136, 0.0027, 6.4, uTime);
      vec2 c3 = spriteColumn(sp, -0.021, 0.354, 0.142, 0.0022, 12.1, uTime);
      vec2 c4 = spriteColumn(sp,  0.068, 0.344, 0.152, 0.0021, 7.9, uTime);
      // Staggered left sub-cluster separated by natural dark mesospheric gap
      vec2 c5 = spriteColumn(sp, -0.098, 0.358, 0.144, 0.0028, 2.3, uTime);
      vec2 c6 = spriteColumn(sp, -0.126, 0.326, 0.162, 0.0020, 1.1, uTime);
      vec2 c7 = spriteColumn(sp, -0.078, 0.332, 0.156, 0.0018, 14.3, uTime);
      // Faint trailing far-right needles
      vec2 c8 = spriteColumn(sp,  0.118, 0.322, 0.166, 0.0019, 9.2, uTime);
      vec2 c9 = spriteColumn(sp,  0.154, 0.298, 0.178, 0.0018, 10.6, uTime);

      float filamentSum =
        c0.x * 1.32 + c1.x * 1.08 + c2.x * 1.02 + c3.x * 0.86 + c4.x * 0.74 +
        c5.x * 0.96 + c6.x * 0.64 + c7.x * 0.58 + c8.x * 0.62 + c9.x * 0.46;
      float headSum =
        c0.y * 1.35 + c1.y * 1.02 + c2.y * 0.96 + c3.y * 0.78 + c4.y * 0.68 +
        c5.y * 0.92 + c6.y * 0.58 + c7.y * 0.52 + c8.y * 0.55 + c9.y * 0.42;

      // High-frequency fine capillary hair filaments fraying beneath the jellyfish core
      float fineWarp = (fbm2(vec2(sx * 24.0, sy * 14.0)) - 0.5) * 0.026;
      float fineHair = pow(1.0 - abs(fbm2(vec2((sx + fineWarp) * 104.0, sy * 6.2 + uTime * 0.18)) * 2.0 - 1.0), 5.6);
      float hairEnv = (exp(-pow((sx - 0.02) / 0.09, 2.0)) + 0.55 * exp(-pow((sx + 0.10) / 0.055, 2.0)))
        * smoothstep(0.125, 0.21, sy) * smoothstep(0.35, 0.23, sy);

      float totalStreamers = filamentSum * (0.82 + 0.34 * fineHair) + fineHair * hairEnv * 0.44;

      // Deep nitrogen-crimson palette (linear RGB — razor crisp against pitch-black mesosphere)
      vec3 tendrilBruise = vec3(0.085, 0.0022, 0.0095);
      vec3 spriteCrimson = vec3(0.95, 0.0075, 0.024);
      vec3 plasmaCore = vec3(2.95, 0.028, 0.076);
      vec3 headHot = vec3(3.75, 0.22, 0.30);

      float heightRatio = smoothstep(0.14, 0.33, sy);
      vec3 streamerCol = mix(tendrilBruise, spriteCrimson, heightRatio);
      streamerCol = mix(streamerCol, plasmaCore, smoothstep(0.24, 0.36, sy) * clamp(uSpriteIntensity, 0.0, 1.0) * 0.88);

      vec3 spriteLight =
        streamerCol * totalStreamers * (uSpriteIntensity * 2.25 + uSpriteAfterglow * 0.38) +
        headHot * pow(clamp(headSum, 0.0, 1.4), 1.55) * uSpriteIntensity * 0.88 +
        spriteCrimson * crownHalo * (uSpriteIntensity * 0.46 + uSpriteAfterglow * 0.20) +
        tendrilBruise * localBlush * (uSpriteIntensity * 0.26 + uSpriteAfterglow * 0.16);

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
