uniform float uTime;
uniform float uBoost;
uniform float uGrazePulse;
uniform vec3 uColorCrimson;
uniform vec3 uColorHot;

varying vec2 vUv;

void main() {
  vec2 centered = vUv * 2.0 - 1.0;
  float edge = 1.0 - smoothstep(0.15, 1.0, length(centered * vec2(0.85, 1.25)));

  float flicker = 0.92 + 0.08 * sin(uTime * 54.0 + centered.x * 8.0) * sin(uTime * 31.0);
  float intensity = mix(0.68, 1.48, uBoost) + uGrazePulse * 0.42;

  vec3 col = mix(uColorCrimson * 0.55, uColorCrimson, smoothstep(0.0, 0.55, edge));
  col = mix(col, uColorHot, clamp(edge * (0.22 + 0.78 * uBoost + 0.35 * uGrazePulse), 0.0, 1.0));
  col *= intensity * flicker;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
