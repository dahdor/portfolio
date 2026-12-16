varying float vEnergy;
varying float vRimWeight;
varying float vDepthFade;

void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float r = length(uv);
  if (r > 0.5) discard;

  // Crisp sub-pixel pinpoint disc
  float disc = 1.0 - smoothstep(0.18, 0.44, r);
  float core = 1.0 - smoothstep(0.0, 0.26, r);
  float shape = mix(disc, max(disc, core), vEnergy);

  vec3 dormantCol = vec3(0.36, 0.42, 0.52);
  vec3 excitedCol = vec3(1.55, 0.14, 0.18);
  vec3 color = mix(dormantCol, excitedCol, smoothstep(0.08, 0.72, vEnergy));

  // Quiet resting alpha preserves razor-sharp silhouette at rest
  float dormantAlpha = mix(0.06, 0.135, vRimWeight);
  float alpha = mix(dormantAlpha, 0.92, vEnergy) * shape * vDepthFade;
  if (alpha < 0.01) discard;

  gl_FragColor = vec4(color, alpha);
}
