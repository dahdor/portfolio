uniform float uTime;
uniform vec3 uSunDir;

varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float y = dir.y;

  // Linear RGB high-altitude volcanic slate & overcast silver-mist atmosphere
  vec3 skyZenith = vec3(0.007, 0.009, 0.013);
  vec3 skyUpper = vec3(0.017, 0.022, 0.033);
  vec3 skyMid = vec3(0.046, 0.058, 0.080);
  vec3 cloudMist = vec3(0.225, 0.268, 0.342);
  vec3 cloudShadow = vec3(0.054, 0.070, 0.102);
  vec3 horizonGlow = vec3(0.465, 0.520, 0.595);

  // Continuous C2 vertical profile — zero piecewise seams at any elevation angle
  vec3 col = mix(cloudShadow, cloudMist, smoothstep(-0.34, 0.02, y));
  col = mix(col, skyMid, smoothstep(0.00, 0.22, y));
  col = mix(col, skyUpper, smoothstep(0.14, 0.46, y));
  col = mix(col, skyZenith, smoothstep(0.36, 0.86, y));

  // Smooth Gaussian temperature-inversion silver band hugging the horizon
  float invDelta = (y - 0.005) / 0.095;
  float inversionBand = exp(-(invDelta * invDelta));
  col = mix(col, horizonGlow, inversionBand * 0.46);

  // Soft azimuth boost toward cold raking sun
  vec3 sunDir = normalize(uSunDir);
  vec3 horiz = vec3(dir.x, 0.0, dir.z);
  float hLen = length(horiz);
  vec3 hDir = hLen > 1e-4 ? horiz / hLen : vec3(1.0, 0.0, 0.0);
  vec3 sunHoriz = normalize(vec3(sunDir.x, 0.0, sunDir.z));
  float azDot = max(dot(hDir, sunHoriz), 0.0);
  float sunAzimuth = azDot * azDot * azDot;
  float sprDelta = (y - 0.015) / 0.15;
  float horizonSpread = exp(-(sprDelta * sprDelta));
  col *= 1.0 + sunAzimuth * horizonSpread * 0.20;
  float sd = max(dot(dir, sunDir), 0.0);
  float sd2 = sd * sd;
  float sd4 = sd2 * sd2;
  float yRatio = y / 0.28;
  col += horizonGlow * (sd4 * sd4 * sd2) * 0.14 * exp(-(yRatio * yRatio));

  // Subtle sheared high-altitude overcast cloud veils
  vec2 skyUv = dir.xz / (abs(y) + 0.26);
  float veil1 = noise2(skyUv * 0.65 + vec2(uTime * 0.006, uTime * 0.003));
  float veil2 = noise2(skyUv * 1.45 - vec2(uTime * 0.004, -uTime * 0.002));
  float veil = smoothstep(0.35, 0.82, veil1 * 0.65 + veil2 * 0.35);
  float veilMask = smoothstep(0.04, 0.24, y) * (1.0 - smoothstep(0.40, 0.78, y));
  col = mix(col, mix(skyMid, cloudMist, 0.32), veil * veilMask * 0.22);

  // Triangular-PDF dithering eliminates 8-bit gradient banding
  float n1 = hash21(gl_FragCoord.xy + fract(uTime));
  float n2 = hash21(gl_FragCoord.xy * 1.37 - fract(uTime));
  col += (n1 - n2) * (1.5 / 255.0);

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
