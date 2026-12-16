varying float vEnergy;
varying float vRimWeight;
varying float vDepthFade;

void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float r = length(uv);
  if (r > 0.5) discard;

  // Crisp sub-pixel disc with precision architectural crosshair when ignited
  float disc = 1.0 - smoothstep(0.24, 0.48, r);
  float crossX = (1.0 - smoothstep(0.05, 0.11, abs(uv.y))) * (1.0 - smoothstep(0.32, 0.48, abs(uv.x)));
  float crossY = (1.0 - smoothstep(0.05, 0.11, abs(uv.x))) * (1.0 - smoothstep(0.32, 0.48, abs(uv.y)));
  float crosshair = max(crossX, crossY) * smoothstep(0.55, 0.85, vEnergy);
  float shape = max(disc, crosshair * 0.85);

  vec3 dormantCol = vec3(0.32, 0.37, 0.46);
  vec3 excitedCol = vec3(1.72, 0.19, 0.24);
  vec3 color = mix(dormantCol, excitedCol, smoothstep(0.06, 0.78, vEnergy));

  float dormantAlpha = mix(0.13, 0.26, vRimWeight);
  float alpha = mix(dormantAlpha, 0.96, vEnergy) * shape * vDepthFade;
  if (alpha < 0.01) discard;

  gl_FragColor = vec4(color, alpha);
}
