uniform float uTime;
uniform float uBoost;
uniform float uGrazePulse;
uniform vec3 uColorCrimson;
uniform vec3 uColorHot;

varying vec2 vUv;

void main() {
  vec2 centered = vUv * 2.0 - 1.0;
  float radial = length(centered * vec2(0.88, 1.18));
  float core = 1.0 - smoothstep(0.08, 0.96, radial);
  float slitHot = 1.0 - smoothstep(0.0, 0.48, length(centered * vec2(0.75, 1.55)));

  float flicker = 0.94 + 0.06 * sin(uTime * 54.0 + centered.x * 8.0) * sin(uTime * 31.0);
  float intensity = mix(1.05, 1.92, uBoost) + uGrazePulse * 0.55;

  vec3 col = mix(uColorCrimson * 0.42, uColorCrimson, smoothstep(0.0, 0.52, core));
  col = mix(col, uColorHot, clamp(slitHot * (0.38 + 0.62 * uBoost + 0.35 * uGrazePulse), 0.0, 1.0));
  col = mix(col, vec3(1.0, 0.88, 0.84), slitHot * slitHot * (0.18 + 0.62 * uBoost));
  col *= intensity * flicker;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
