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

float ridgedFbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.55;
  for (int i = 0; i < 3; i++) {
    float n = 1.0 - abs(noise3(p) * 2.0 - 1.0);
    sum += amp * n * n;
    p = p * 2.15 + vec3(4.3, -6.1, 2.7);
    amp *= 0.5;
  }
  return sum;
}

void main() {
  // Base recessed stone-black at rest — zero permanent neon (linear RGB)
  vec3 restCol = vec3(0.0012, 0.0003, 0.0005); // near #0B0305

  // Vertical electromagnetic induction wave sweeping upward through the seams
  float inductionWave = 0.5 + 0.5 * sin(vWorldPos.y * 1.4 - uTime * 8.0);
  float secondaryWave = 0.5 + 0.5 * sin(vWorldPos.y * 3.1 - uTime * 13.5 + vWorldPos.x * 2.0);

  // High-frequency plasma filament texture inside fissures
  vec3 filamentCoord = vWorldPos * vec3(1.85, 0.85, 1.85) + vec3(0.0, -uTime * 1.4, 0.0);
  float filaments = ridgedFbm(filamentCoord);
  float sharpVein = smoothstep(0.28, 0.92, filaments);

  // Heartline breathing in Act III (concentrated along central vertical height)
  float heartProfile = exp(-pow((vWorldPos.y - 3.6) / 3.1, 2.0));
  float heartEnergy = uHeartline * heartProfile * (0.45 + 0.55 * sharpVein);

  // Combined transient excitation
  float chargeCurve = pow(clamp(uCharge, 0.0, 1.0), 1.45);
  float waveMod = mix(0.65, 1.25, inductionWave * 0.7 + secondaryWave * 0.3);
  float excitation =
    chargeCurve * 1.45 * waveMod +
    uDischarge * 2.6 * (0.7 + 0.3 * secondaryWave) +
    uInducedFlash * 0.95 * (0.55 + 0.45 * inductionWave) +
    uHoverPulse * 0.62 * (0.6 + 0.4 * inductionWave) +
    heartEnergy * 0.58;

  // Height attenuation so energy tapers softly at submerged base and top summit
  float verticalMask = smoothstep(-0.3, 0.45, vWorldPos.y) * smoothstep(8.5, 7.1, vWorldPos.y);
  excitation *= verticalMask * (0.38 + 0.78 * sharpVein);

  vec3 ember = vec3(0.195, 0.0045, 0.012);         // #7A0E1C linear
  vec3 crimson = vec3(0.694, 0.0079, 0.0319);      // #D91632 linear
  vec3 plasmaHot = vec3(2.85, 0.075, 0.185);       // HDR > 1.0 selective bloom
  vec3 plasmaWhite = vec3(3.6, 1.85, 2.05);        // #FFD4DA micro-peak core

  vec3 glow = mix(restCol, ember, smoothstep(0.0, 0.32, excitation));
  glow = mix(glow, crimson, smoothstep(0.25, 0.75, excitation));
  glow = mix(glow, plasmaHot, smoothstep(0.65, 1.65, excitation));

  // Micro-millisecond core highlight only during intense discharge
  float hotCore = smoothstep(0.85, 1.0, uDischarge) * smoothstep(0.62, 0.95, sharpVein);
  glow = mix(glow, plasmaWhite, hotCore * 0.85);

  gl_FragColor = vec4(glow, 1.0);
}
