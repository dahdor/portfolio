uniform float uTime;
uniform float uLayerHeight;
uniform float uSpeed;
uniform float uDensity;
uniform float uOpacity;
uniform float uNoiseScale;
uniform float uOctaves;
uniform vec3 uSunDir;
uniform vec3 uCameraPos;
uniform float uLaserY;
uniform float uLaserIntensity;

varying vec3 vWorldPos;
varying vec2 vUv;
varying float vBillow;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbmCloud(vec2 p) {
  float sum = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uOctaves) break;
    sum += noise2(p) * amp;
    p = rot * p * 2.04 + vec2(17.1, 9.4);
    amp *= 0.49;
  }
  return sum;
}

float segDistSq(vec2 p, vec2 a, vec2 b, inout bool inside) {
  vec2 e = b - a;
  vec2 w = p - a;
  float t = clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
  vec2 d = w - e * t;
  bool cond = (a.y > p.y) != (b.y > p.y);
  if (cond && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) {
    inside = !inside;
  }
  return dot(d, d);
}

// Fast analytic 2D planform SDF matching RORAIMA_POLYGON for cliff-wrap feathering & orographic mist.
float tepuiPlanformApprox(vec2 p) {
  vec2 v0 = vec2(3.5, 11.6);
  vec2 v1 = vec2(9.8, 3.0);
  vec2 v2 = vec2(8.2, -9.8);
  vec2 v3 = vec2(2.6, -20.5);
  vec2 v4 = vec2(-7.8, -19.8);
  vec2 v5 = vec2(-10.2, -3.5);
  vec2 v6 = vec2(-4.2, 7.6);

  bool inside = false;
  float d2 = 1e9;
  d2 = min(d2, segDistSq(p, v6, v0, inside));
  d2 = min(d2, segDistSq(p, v0, v1, inside));
  d2 = min(d2, segDistSq(p, v1, v2, inside));
  d2 = min(d2, segDistSq(p, v2, v3, inside));
  d2 = min(d2, segDistSq(p, v3, v4, inside));
  d2 = min(d2, segDistSq(p, v4, v5, inside));
  d2 = min(d2, segDistSq(p, v5, v6, inside));
  float d = sqrt(d2);
  return inside ? -d : d;
}

void main() {
  vec3 toFrag = vWorldPos - uCameraPos;
  float camDist = max(length(toFrag), 1e-4);
  vec3 viewDir = toFrag / camDist;
  float forwardScatter = pow(max(dot(viewDir, normalize(uSunDir)), 1e-5), 2.8);
  float topDown = max(
    smoothstep(0.08, 0.42, abs(viewDir.y)) * smoothstep(4.5, 7.6, uCameraPos.y),
    smoothstep(7.2, 11.2, uCameraPos.y) * 0.78
  );

  vec2 wind = vec2(0.016, 0.008) * uTime * uSpeed;
  vec2 p = vWorldPos.xz * uNoiseScale + wind * 8.5;

  // Domain-warped volumetric cloud billows with sharper cumulus ridges
  vec2 warp = vec2(
    fbmCloud(p + vec2(3.1, 1.7) + wind * 2.2),
    fbmCloud(p + vec2(-2.4, 5.3) - wind * 1.6)
  );
  float n = fbmCloud(p + (warp - 0.5) * 1.65);
  float detail = fbmCloud(p * 2.35 - wind * 3.4);

  float cliffDist = tepuiPlanformApprox(vWorldPos.xz);
  float isUpperWisp = smoothstep(2.0, 2.8, uLayerHeight);

  // Compute approximate Roraima cliff/talus elevation so cloud planes feather organically where they meet terrain
  float talusOut = max(cliffDist - 2.15, 0.0);
  float radialFromCenter = length(vWorldPos.xz - vec2(0.0, -4.0));
  float skirtDrop = smoothstep(28.0, 48.0, radialFromCenter) * 3.5;
  float approxTerrainY = cliffDist <= 2.15
    ? mix(10.1, 5.15, smoothstep(0.0, 2.15, max(cliffDist, 0.0)))
    : 5.15 * exp(-0.145 * talusOut) - 0.85 * smoothstep(2.5, 16.0, talusOut) - skirtDrop;

  float terrainGap = vWorldPos.y - approxTerrainY;
  float rockClearance = smoothstep(-0.15, mix(1.45, 2.10, isUpperWisp), terrainGap + (n - 0.5) * 0.78);
  // Orographic cloud buildup swelling organically around Mount Roraima's lower talus flanks
  float oroDelta = (cliffDist - mix(13.5, 8.5, isUpperWisp)) / mix(5.5, 6.8, isUpperWisp);
  float orographic = exp(-(oroDelta * oroDelta)) * mix(0.20, 0.36, isUpperWisp);

  float radialDist = length(vWorldPos.xz);
  float outerFade = 1.0 - smoothstep(84.0, 138.0, radialDist);

  float lowAngleBoost = 1.0 - topDown;
  float cloudField = n * 0.62 + detail * 0.38 + (vBillow - 0.5) * 0.16 + orographic;
  // Upper layer forms sculpted drifting wisps curling near cliffs; lower layers form a dense billowing sea
  float lowCut = mix(0.24, 0.44, isUpperWisp);
  float highCut = mix(0.72, 0.80, isUpperWisp);
  float density = smoothstep(lowCut, highCut, cloudField) * uDensity;
  if (isUpperWisp > 0.5) {
    float cliffZone = 0.35 + 0.65 * exp(-max(cliffDist - 2.0, 0.0) * 0.055);
    float farWispFade = 1.0 - smoothstep(42.0, 74.0, radialDist);
    density *= cliffZone * farWispFade;
  }

  float alpha = density * uOpacity * rockClearance * outerFade;
  if (alpha < 0.008) discard;

  // Rich sculpted troughs at low Act 1 angles; airy luminous sunlit silver cumulus when viewing downward in Act 2/3
  vec3 cloudTrough = mix(vec3(0.014, 0.021, 0.036), vec3(0.118, 0.155, 0.212), topDown);
  vec3 cloudBody = mix(vec3(0.162, 0.202, 0.272), vec3(0.245, 0.292, 0.362), topDown);
  vec3 cloudCrest = vec3(0.62, 0.68, 0.76);

  // Directional sunward self-shadowing + 3D vertex billow crest highlight
  vec2 sunStep = normalize(uSunDir.xz) * 0.42;
  float sunSample = fbmCloud(p + (warp - 0.5) * 1.65 + sunStep);
  float detailSun = fbmCloud(p * 2.35 - wind * 3.4 + sunStep * 1.6);
  float ridgeGain = mix(6.4, 3.2, topDown);
  float fineRidge = (detail - detailSun) * mix(2.2, 0.45, topDown);
  float ridgeShade = clamp((n - sunSample) * ridgeGain + fineRidge + mix(0.38, 0.48, topDown), 0.0, 1.0);
  float crestLight = clamp(ridgeShade * 0.72 + vBillow * (0.38 + lowAngleBoost * 0.08) + detail * 0.20 - 0.20, 0.0, 1.0);

  float heightRatio = clamp(uLayerHeight / 3.1, 0.0, 1.0);
  vec3 baseCol = mix(cloudTrough, cloudBody, smoothstep(0.14, 0.66, crestLight + heightRatio * 0.18));
  baseCol = mix(baseCol, cloudCrest, smoothstep(0.48, 0.92, crestLight * 0.88 + forwardScatter * 0.34 + heightRatio * 0.22));

  // Subtle crimson LIDAR under-scatter glow through the mist during low-altitude scan initiation
  float laserBelow = smoothstep(2.8, 0.0, uLaserY) * (0.25 + 0.75 * uLaserIntensity);
  float cliffHalo = exp(-max(cliffDist, 0.0) * 0.12);
  baseCol += vec3(0.784, 0.018, 0.027) * 0.22 * laserBelow * cliffHalo * density;

  // Keep foreground billows crisp and high-contrast; blend smoothly into silver mist only beyond camDist > 48
  float mistBlend = smoothstep(48.0, 145.0, camDist);
  vec3 farMist = mix(vec3(0.225, 0.268, 0.342), cloudCrest * 0.76, forwardScatter * 0.58);
  baseCol = mix(baseCol, farMist, mistBlend * 0.68);

  gl_FragColor = vec4(baseCol, clamp(alpha, 0.0, 0.96));
}
