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

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);

  return mix(nxy0, nxy1, f.z);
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

void main() {
  vec3 rd = normalize(vWorldDir);
  float y = rd.y;

  // 1. Abyssal night zenith & subtle mesospheric depth (linear RGB)
  vec3 voidCol = vec3(0.00091, 0.00121, 0.00182);    // #030406
  vec3 mesoCol = vec3(0.00213, 0.00273, 0.00480);    // #07090F
  vec3 anvilSlate = vec3(0.00605, 0.00857, 0.01599); // #121722

  float horizonBand = exp(-max(y, 0.0) * 4.8);
  vec3 col = mix(voidCol, mesoCol, horizonBand * 0.95 + smoothstep(0.0, 0.35, y) * 0.18);

  // Subtle ambient horizon atmospheric lift so the monolith silhouette reads in darkness
  col += anvilSlate * exp(-abs(y - 0.055) * 12.0) * (0.55 + uAmbientBreath * 0.25);

  // 2. Cumulonimbus Storm Anvil Deck (0.0 < rd.y < 0.24)
  float drift = uTime * 0.006;
  vec3 cloudCoord = vec3(rd.x * 2.9 + drift, rd.y * 8.2, rd.z * 2.9 - drift * 0.65);
  float warp = fbm3(cloudCoord * 0.85 + vec3(0.0, -uTime * 0.003, 0.0));
  float nMain = fbm3(cloudCoord + vec3(warp * 0.9, warp * 0.32, -warp * 0.7));
  float nDetail = fbm3(cloudCoord * 2.35 - vec3(drift * 1.4, warp * 0.4, 0.0));

  // Towering anvil deck silhouette concentrated along low horizon
  float anvilTop = 0.16 + nMain * 0.13 + (nDetail - 0.5) * 0.04;
  float anvilMask = smoothstep(anvilTop + 0.045, anvilTop - 0.055, y) * smoothstep(-0.02, 0.02, y);
  float cloudDensity = clamp((nMain * 0.72 + nDetail * 0.38 - 0.24) * 1.85, 0.0, 1.0) * anvilMask;

  // Optical depth is thickest in the lower core, thinner along billowing anvil rims
  float opticalDepth = cloudDensity * (1.35 - smoothstep(0.05, 0.23, y) * 0.75);

  // Henyey-Greenstein internal sheet scatter + Beer-Lambert edge glow
  vec3 flashDir = normalize(uFlashDir);
  float cosTheta = dot(rd, flashDir);
  float phase = henyeyGreenstein(cosTheta, 0.62);
  float cellProximity = exp(-max(1.0 - cosTheta, 0.0) * 9.0);
  float beer = exp(-opticalDepth * 2.35);
  float powder = 1.0 - exp(-opticalDepth * 4.8);
  float edgeScatter = beer * (0.35 + 0.65 * powder);

  float sheetEnergy = uFlashIntensity * (0.35 + 1.45 * cellProximity + 0.45 * phase);
  // Pure cold silver-slate internal cloud scatter + separate crimson sprite spill (zero purple)
  vec3 silverScatter = vec3(0.24, 0.29, 0.38);
  vec3 crimsonSpill = vec3(0.62, 0.012, 0.032);
  vec3 cloudBaseCol = mix(anvilSlate * 0.34, anvilSlate * 0.78, smoothstep(0.02, 0.19, y));
  vec3 cloudLit = cloudBaseCol + silverScatter * sheetEnergy * (0.12 + 0.95 * edgeScatter);
  cloudLit += crimsonSpill * (uSpriteIntensity * 0.65 + uSpriteAfterglow * 0.32 + uCharge * 0.28) * edgeScatter * (0.2 + 0.8 * cellProximity);

  // Blend dark towering cloud body over night sky
  col = mix(col, cloudLit, clamp(cloudDensity * 1.15, 0.0, 0.96));

  // Add subtle atmospheric scatter halo leaking just above the cloud rim during flashes
  float rimLeak = smoothstep(anvilTop - 0.03, anvilTop + 0.02, y) * exp(-max(y - anvilTop, 0.0) * 15.0);
  col += (silverScatter * sheetEnergy + crimsonSpill * (uSpriteIntensity * 0.55 + uSpriteAfterglow * 0.25)) * rimLeak * 0.28;

  // 1b. Sparse micro-starfield above rd.y > 0.22, occluded by storm deck
  if (y > 0.20) {
    vec2 starUv = vec2(atan(rd.z, rd.x) * 38.0, asin(clamp(y, 0.0, 1.0)) * 76.0);
    vec2 cell = floor(starUv);
    vec2 local = fract(starUv) - 0.5;
    float rnd = hash12(cell);
    if (rnd > 0.992) {
      vec2 jitter = vec2(hash12(cell + 19.3), hash12(cell + 47.1)) - 0.5;
      float d = length(local - jitter * 0.55);
      float twinkle = 0.75 + 0.25 * sin(uTime * (1.2 + rnd * 2.4) + rnd * 62.0);
      float star = smoothstep(0.11, 0.0, d) * smoothstep(0.22, 0.42, y) * (1.0 - cloudDensity * 1.35);
      col += vec3(0.68, 0.74, 0.86) * star * twinkle * 0.24;
    }
  }

  // 3. Mesospheric Red Sprites (0.14 < rd.y < 0.48)
  float spriteEnergy = max(uSpriteIntensity, uSpriteAfterglow);
  if (spriteEnergy > 0.002 && y > 0.09 && y < 0.62) {
    vec3 sDir = normalize(vec3(uSpriteDir.x, 0.0, uSpriteDir.z));
    vec3 sRight = normalize(cross(vec3(0.0, 1.0, 0.0), sDir));
    float forward = dot(normalize(vec3(rd.x, 0.0, rd.z)), sDir);

    if (forward > 0.2) {
      float sx = dot(rd, sRight) / max(forward, 0.25);
      float sy = y;

      // Halo Crown: soft diffuse mesospheric bell peaking near sy = 0.34
      float crownX = sx / 0.24;
      float crownY = (sy - 0.345) / 0.082;
      float crownBell = exp(-(crownX * crownX + crownY * crownY));

      // Secondary wide atmospheric blush around the sprite crown
      float wideBlush = exp(-((sx / 0.44) * (sx / 0.44) + ((sy - 0.29) / 0.16) * ((sy - 0.29) / 0.16)));

      // Vertical Plasma Tendrils: horizontally compressed, vertically stretched FBM filaments
      float tendrilWindow = smoothstep(0.125, 0.225, sy) * smoothstep(0.415, 0.285, sy);
      float horizontalEnv = exp(-(sx * sx) / (0.017 + 0.014 * smoothstep(0.36, 0.16, sy)));

      // Branching lateral spread downward toward the cloud tops
      float warpX = (fbm2(vec2(sx * 9.0, sy * 5.0 + uTime * 0.12)) - 0.5) * 0.16;
      vec2 filUv = vec2((sx + warpX * smoothstep(0.35, 0.15, sy)) * 26.0, sy * 2.8);
      float f1 = fbm2(filUv + vec2(3.1, uTime * 0.08));
      float f2 = fbm2(filUv * vec2(1.9, 1.3) - vec2(1.7, 0.4));

      // Sharp ionized vertical columns (no zig-zags)
      float ridged = 1.0 - abs(f1 * 2.0 - 1.0);
      float filaments = pow(clamp(ridged, 0.0, 1.0), 3.2) * (0.45 + 0.55 * f2);

      // Subtle discrete column clusters (carrot / columniform sprite morphology)
      float columns = 0.55 + 0.45 * pow(0.5 + 0.5 * cos(sx * 44.0 + f2 * 3.2), 2.0);
      float tendrils = filaments * columns * tendrilWindow * horizontalEnv;

      // Upper bright body vs lower bruised crimson tendrils (linear RGB)
      vec3 spriteCrimson = vec3(0.694, 0.0079, 0.0319);  // #D91632
      vec3 plasmaHot = vec3(1.85, 0.048, 0.115);         // HDR > 1.0 for selective bloom
      vec3 tendrilBruise = vec3(0.098, 0.0040, 0.0144);  // #580D20

      float heightRatio = smoothstep(0.14, 0.35, sy);
      vec3 tendrilCol = mix(tendrilBruise, spriteCrimson, heightRatio);
      tendrilCol = mix(tendrilCol, plasmaHot, smoothstep(0.24, 0.36, sy) * clamp(uSpriteIntensity, 0.0, 1.0) * 0.72);

      // Dual-stage persistence: crisp filaments on uSpriteIntensity, haunting halo + stain on uSpriteAfterglow
      vec3 spriteLight =
        tendrilCol * tendrils * (uSpriteIntensity * 3.4 + uSpriteAfterglow * 0.58) +
        mix(spriteCrimson, plasmaHot, 0.35 * uSpriteIntensity) * crownBell * (uSpriteIntensity * 0.88 + uSpriteAfterglow * 0.38) +
        tendrilBruise * wideBlush * (uSpriteIntensity * 0.32 + uSpriteAfterglow * 0.24);

      // Cloud deck gently occludes only the lowest sprite roots
      float spriteOcclusion = 1.0 - cloudDensity * smoothstep(0.22, 0.12, sy) * 0.85;
      col += spriteLight * spriteOcclusion;
    }
  }

  // 4. Horizon Atmospheric Fog Blend matching water.frag.glsl
  float mist = 1.0 - smoothstep(-0.01, 0.075, y);
  vec3 horizonFog = voidCol + vec3(0.018, 0.0018, 0.0042) * (uSpriteAfterglow * 0.65 + uFlashIntensity * 0.35 + uCharge * 0.22);
  col = mix(col, horizonFog, mist);

  gl_FragColor = vec4(col, 1.0);
}
