precision highp float;

varying vec3 vWorldPos;
varying vec3 vNormal;

uniform float uTime;
uniform float uCharge;
uniform float uDischarge;
uniform float uInducedFlash;
uniform float uHeartline;
uniform float uHoverPulse;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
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

// High-anisotropy vertical electric fracture filaments (zero circular blobs)
float electricFracture(vec3 p) {
  vec3 warp = vec3(
    noise3(p * vec3(2.6, 0.7, 2.6) + vec3(1.7, 0.0, 4.1)) - 0.5,
    0.0,
    noise3(p * vec3(2.6, 0.7, 2.6) + vec3(8.3, 2.1, 1.9)) - 0.5
  );
  vec3 q = p + warp * 0.42;

  float sum = 0.0;
  float amp = 0.58;
  for (int i = 0; i < 4; i++) {
    float n = 1.0 - abs(noise3(q) * 2.0 - 1.0);
    sum += amp * pow(clamp(n, 0.0, 1.0), 3.6);
    q = q * vec3(2.15, 1.65, 2.15) + vec3(4.3, -6.1, 2.7);
    amp *= 0.48;
  }
  return clamp(sum * 1.35, 0.0, 1.0);
}

void main() {
  // Abyssal volcanic slag floor when dormant
  vec3 restCol = vec3(0.0014, 0.00025, 0.00045);

  // Upward electromagnetic induction surge through the vertical tectonic chasm
  float surge1 = 0.5 + 0.5 * sin(vWorldPos.y * 1.55 - uTime * 7.6);
  float surge2 = 0.5 + 0.5 * sin(vWorldPos.y * 3.4 - uTime * 12.8 + vWorldPos.x * 2.4);

  vec3 filCoord = vWorldPos * vec3(5.4, 0.52, 5.4) + vec3(0.0, -uTime * 1.25, 0.0);
  float filaments = electricFracture(filCoord);
  float sharpVein = smoothstep(0.18, 0.88, filaments);
  // Razor-thin ~5% filament center thread for white-hot discharge peak only
  float razorThread = smoothstep(0.84, 0.99, filaments);

  // Act III steady breathing crimson heartline extending cleanly down to the waterline
  float heartProfile = smoothstep(-0.15, 0.55, vWorldPos.y) * smoothstep(7.6, 5.8, vWorldPos.y);
  float heartCore = exp(-abs(vWorldPos.x) * 2.4);
  float heartEnergy = uHeartline * heartProfile * (0.55 + 0.45 * heartCore) * (0.55 + 0.45 * sharpVein);

  float chargeCurve = pow(clamp(uCharge, 0.0, 1.0), 1.35);
  float waveMod = mix(0.68, 1.22, surge1 * 0.72 + surge2 * 0.28);
  float excitation =
    chargeCurve * 1.38 * waveMod +
    uDischarge * 2.45 * (0.72 + 0.28 * surge2) +
    uInducedFlash * 0.75 * (0.55 + 0.45 * surge1) +
    uHoverPulse * 0.58 * (0.6 + 0.4 * surge1) +
    heartEnergy * 1.15;

  float verticalMask = smoothstep(-0.25, 0.38, vWorldPos.y) * smoothstep(8.35, 7.05, vWorldPos.y);
  float veinField = excitation * verticalMask * (0.28 + 0.92 * sharpVein);

  // Deep molten nitrogen-crimson palette (linear RGB, strictly zero bubblegum pink)
  vec3 darkEmber = vec3(0.16, 0.0018, 0.0055);
  vec3 deepCrimson = vec3(0.82, 0.0065, 0.0195);
  vec3 moltenPlasma = vec3(2.55, 0.024, 0.062);
  vec3 filamentWhite = vec3(4.4, 0.72, 0.84);

  vec3 glow = mix(restCol, darkEmber, smoothstep(0.0, 0.28, veinField));
  glow = mix(glow, deepCrimson, smoothstep(0.22, 0.78, veinField));
  glow = mix(glow, moltenPlasma, smoothstep(0.68, 1.75, veinField));

  // White-hot core strictly confined to razor-thin ~5% filament centers at peak discharge
  float hotThread = smoothstep(0.55, 1.0, uDischarge) * razorThread * verticalMask;
  glow = mix(glow, filamentWhite, hotThread * 0.88);

  gl_FragColor = vec4(glow, 1.0);
}
