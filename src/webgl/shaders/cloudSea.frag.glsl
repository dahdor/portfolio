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
  vec2 wind = vec2(0.016, 0.008) * uTime * uSpeed;
  vec2 p = vWorldPos.xz * uNoiseScale + wind * 8.5;

  // Domain-warped volumetric cloud billows
  vec2 warp = vec2(
    fbmCloud(p + vec2(3.1, 1.7) + wind * 2.2),
    fbmCloud(p + vec2(-2.4, 5.3) - wind * 1.6)
  );
  float n = fbmCloud(p + (warp - 0.5) * 1.45);
  float detail = fbmCloud(p * 2.15 - wind * 3.1);

  float cliffDist = tepuiPlanformApprox(vWorldPos.xz);

  // Feather cleanly inside the rock footprint so no hard polygon seam cuts the cliff
  float rockClearance = smoothstep(-0.4, 2.4, cliffDist);
  // Orographic cloud buildup swelling +18% around Mount Roraima's lower sheer walls
  float orographic = exp(-pow((cliffDist - 2.2) / 3.4, 2.0)) * 0.18;

  float radialDist = length(vWorldPos.xz);
  float outerFade = 1.0 - smoothstep(78.0, 128.0, radialDist);

  float density = smoothstep(0.28, 0.74, n * 0.72 + detail * 0.28 + orographic) * uDensity;
  float alpha = density * uOpacity * rockClearance * outerFade;

  if (alpha < 0.008) discard;

  // Luminous silver-mist forward scattering toward raking sun & sculpted slate cloud troughs
  vec3 cloudShadow = vec3(0.034, 0.046, 0.068);
  vec3 cloudMist = vec3(0.235, 0.278, 0.352);
  vec3 horizonGlow = vec3(0.552, 0.604, 0.672);

  // Sample slightly sunward for pseudo self-shadowing billow crests
  float sunSample = fbmCloud(p + (warp - 0.5) * 1.45 + normalize(uSunDir.xz) * 0.28);
  float crestLight = clamp((n - sunSample) * 3.1 + 0.48, 0.0, 1.0);

  vec3 viewDir = normalize(vWorldPos - uCameraPos);
  float forwardScatter = pow(max(dot(viewDir, normalize(uSunDir)), 0.0), 3.0);

  float heightRatio = clamp(uLayerHeight / 2.2, 0.0, 1.0);
  vec3 baseCol = mix(cloudShadow, cloudMist, clamp(crestLight * 0.72 + heightRatio * 0.36, 0.0, 1.0));
  baseCol = mix(baseCol, horizonGlow, (forwardScatter * 0.52 + crestLight * 0.25) * (0.45 + 0.55 * heightRatio));

  // Subtle crimson LIDAR under-scatter glow through the mist during low-altitude scan initiation
  float laserBelow = smoothstep(2.8, 0.0, uLaserY) * (0.25 + 0.75 * uLaserIntensity);
  float cliffHalo = exp(-max(cliffDist, 0.0) * 0.12);
  baseCol += vec3(0.784, 0.018, 0.027) * 0.24 * laserBelow * cliffHalo * density;

  // Soft horizon atmospheric blend
  float camDist = length(uCameraPos - vWorldPos);
  float mistBlend = 1.0 - exp(-camDist * 0.0095);
  vec3 farMist = mix(cloudMist, horizonGlow * 0.78, forwardScatter * 0.65);
  baseCol = mix(baseCol, farMist, mistBlend * 0.65);

  gl_FragColor = vec4(baseCol, clamp(alpha, 0.0, 0.96));
}
