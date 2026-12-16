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
  float camFade = 1.0 - smoothstep(uCamZ - 4.4, uCamZ - 1.2, vWorldZ);
  if (camFade < 0.005) discard;

  if (vChannel > 0.5) {
    // Whisper-subtle pale-white aerodynamic condensation wisps at wingtips
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float core = pow(clamp(across, 0.0, 1.0), 2.4);
    float along = pow(1.0 - smoothstep(0.0, 0.85, vUv.x), 1.8) * smoothstep(0.0, 0.09, vUv.x);
    float alpha = core * along * uVortexIntensity * camFade * 0.14;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uColorVortex, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }

  // Primary crossed dual-plane lacquered crimson slipstream wake
  float isVerticalCross = step(0.15, vChannel);
  float tailLimit = mix(0.68, 0.99, uBoost);
  float alongMask = 1.0 - smoothstep(0.03, tailLimit, vUv.x);
  alongMask = pow(clamp(alongMask, 0.0, 1.0), mix(1.18, 0.92, uBoost));

  float radial = abs(vUv.y * 2.0 - 1.0);
  // Crisp lacquered ink silhouette — sharp crimson edge, zero blurry pink airbrush halo
  float profile = smoothstep(1.0, 0.58, radial);
  float innerCore = pow(clamp(1.0 - radial * 1.85, 0.0, 1.0), 2.0);

  // Supersonic Boost Mach-diamond shock chevrons focused crisply along the inner core
  float phase = vUv.x * 28.0 - uTime * 30.0;
  float cell = fract(phase);
  float diamond = 1.0 - abs(cell * 2.0 - 1.0);
  float chevronLine = 1.0 - smoothstep(0.03, 0.16, abs(radial - diamond * 0.42));
  float shockNode = exp(-pow(abs(cell - 0.5) * 5.2, 2.0)) * (1.0 - smoothstep(0.0, 0.34, radial));
  float machDiamonds = clamp(chevronLine * 0.52 + shockNode * 0.88, 0.0, 1.0) * uBoost * (1.0 - vUv.x * 0.72);

  vec3 col = mix(uColorInk, uColorCrimson, smoothstep(0.04, 0.36, 1.0 - radial));
  float heat = clamp(innerCore * (0.20 + 0.52 * uBoost + 0.46 * uGrazePulse) + machDiamonds * 0.56, 0.0, 1.0);
  col = mix(col, uColorHot, heat * (1.0 - vUv.x * 0.48));
  col = mix(col, vec3(1.0, 0.86, 0.82), shockNode * uBoost * (1.0 - vUv.x * 0.68) * 0.42);

  float attachSmooth = smoothstep(0.0, 0.025, vUv.x);
  float crossAlphaMul = mix(1.0, 0.78, isVerticalCross);
  float alpha = profile * alongMask * camFade * mix(0.94, 0.98, uBoost) * crossAlphaMul * (0.65 + 0.35 * attachSmooth);
  alpha = clamp(alpha + innerCore * alongMask * camFade * uGrazePulse * 0.22, 0.0, 0.98);

  if (alpha < 0.005) discard;

  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
