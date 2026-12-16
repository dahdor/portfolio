uniform float uTime;
uniform float uBoost;
uniform float uGrazePulse;
uniform float uVortexIntensity;
uniform float uCamZ;
uniform vec3 uColorCrimson;
uniform vec3 uColorHot;
uniform vec3 uColorInk;
uniform vec3 uColorVortex;

varying vec2 vUv;
varying float vChannel;
varying float vWorldZ;

void main() {
  // Smoothly dissolve wake well before the chase camera plane so it never clips across the lens
  float camFade = 1.0 - smoothstep(uCamZ - 4.2, uCamZ - 1.1, vWorldZ);
  if (camFade < 0.005) discard;

  if (vChannel > 0.5) {
    // Wingtip aerodynamic micro-vortex filaments
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float core = pow(clamp(across, 0.0, 1.0), 1.9);
    float along = pow(1.0 - smoothstep(0.0, 0.92, vUv.x), 1.4) * smoothstep(0.0, 0.06, vUv.x);
    float alpha = core * along * uVortexIntensity * camFade * 0.34;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColorVortex, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }

  // Primary daylight-safe crimson slipstream wake
  float tailLimit = mix(0.62, 0.99, uBoost);
  float alongMask = 1.0 - smoothstep(0.04, tailLimit, vUv.x);
  alongMask = pow(clamp(alongMask, 0.0, 1.0), mix(1.25, 0.95, uBoost));

  float radial = abs(vUv.y * 2.0 - 1.0);
  // Razor-crisp ink-like ribbon silhouette (sharp edge, glowing center filament)
  float profile = smoothstep(1.0, 0.22, radial);
  float innerCore = pow(clamp(1.0 - radial * 1.65, 0.0, 1.0), 2.2);

  // Supersonic Mach-diamond pressure chevrons scrolling along wake during Boost
  float chevronWave = sin((vUv.x * 32.0 - uTime * 26.0) + radial * 7.5);
  float machDiamonds = smoothstep(0.32, 0.92, chevronWave) * uBoost * (1.0 - vUv.x * 0.72);

  // Deep ink-crimson outer contour + pure high-chroma crimson body + hot core filament
  vec3 col = mix(uColorInk, uColorCrimson, smoothstep(0.05, 0.36, 1.0 - radial));
  float heat = clamp(innerCore * (0.28 + 0.65 * uBoost + 0.52 * uGrazePulse) + machDiamonds * 0.42, 0.0, 1.0);
  col = mix(col, uColorHot, heat * (1.0 - vUv.x * 0.55));

  float attachSmooth = smoothstep(0.0, 0.025, vUv.x);
  float alpha = profile * alongMask * camFade * mix(0.92, 0.98, uBoost) * (0.55 + 0.45 * attachSmooth);
  alpha = clamp(alpha + innerCore * alongMask * camFade * uGrazePulse * 0.25, 0.0, 0.98);

  if (alpha < 0.005) discard;

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
