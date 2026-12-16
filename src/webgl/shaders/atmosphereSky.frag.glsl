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

  // Linear RGB high-altitude volcanic slate & overcast silver-mist sky bands
  vec3 skyZenith = vec3(0.008, 0.010, 0.014);
  vec3 skyMid = vec3(0.024, 0.030, 0.044);
  vec3 cloudShadow = vec3(0.068, 0.088, 0.127);
  vec3 cloudMist = vec3(0.262, 0.305, 0.381);
  vec3 horizonGlow = vec3(0.552, 0.604, 0.672);

  vec3 col;
  if (y >= 0.04) {
    float midT = smoothstep(0.04, 0.36, y);
    float zenT = smoothstep(0.32, 0.85, y);
    col = mix(cloudMist * 0.92, skyMid, midT);
    col = mix(col, skyZenith, zenT);
  } else if (y >= -0.04) {
    float bandT = smoothstep(-0.04, 0.04, y);
    float peak = sin(bandT * 3.14159265);
    col = mix(cloudMist, horizonGlow, peak * 0.68);
  } else {
    float lowT = smoothstep(-0.04, -0.34, y);
    col = mix(cloudMist * 0.85, cloudShadow, lowT);
  }

  // Soft azimuth boost toward cold raking sun near the luminous inversion horizon
  vec3 sunDir = normalize(uSunDir);
  float sunAzimuth = pow(max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z))), 0.0), 3.0);
  float horizonBand = exp(-pow((y - 0.025) / 0.14, 2.0));
  col *= 1.0 + sunAzimuth * horizonBand * 0.22;
  col += horizonGlow * pow(max(dot(dir, sunDir), 0.0), 10.0) * 0.18 * (1.0 - smoothstep(0.1, 0.45, abs(y)));

  // Subtle sheared high-altitude overcast cloud veils
  vec2 skyUv = dir.xz / (abs(y) + 0.26);
  float veil1 = noise2(skyUv * 0.65 + vec2(uTime * 0.006, uTime * 0.003));
  float veil2 = noise2(skyUv * 1.45 - vec2(uTime * 0.004, -uTime * 0.002));
  float veil = smoothstep(0.35, 0.82, veil1 * 0.65 + veil2 * 0.35);
  float veilMask = smoothstep(0.02, 0.22, y) * (1.0 - smoothstep(0.38, 0.78, y));
  col = mix(col, mix(skyMid, cloudMist, 0.35), veil * veilMask * 0.24);

  // Triangular-PDF dithering eliminates 8-bit gradient banding
  float n1 = hash21(gl_FragCoord.xy + fract(uTime));
  float n2 = hash21(gl_FragCoord.xy * 1.37 - fract(uTime));
  col += (n1 - n2) * (1.5 / 255.0);

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
