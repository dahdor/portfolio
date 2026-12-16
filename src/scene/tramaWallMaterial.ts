import * as THREE from 'three';

/**
 * Band-limited Soto Trama vertical striation wall with analytical Nyquist damping
 * and elliptical alpha dissolution so boundary blends at Delta-E = 0.00 into #F0EDE6.
 */
export function createTramaWallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: `
varying vec3 vWorldPos;
void main() {
  float pitch = vWorldPos.x * 9.5;
  float fw = max(fwidth(pitch), 1e-4);
  float nyquistFade = exp(-clamp(fw * fw * 14.0, 0.0, 20.0));
  float wave = 0.5 + 0.5 * cos(pitch * 6.2831853);
  float groove = smoothstep(0.74, 0.94, wave) * nyquistFade;

  vec2 uvEll = vec2(vWorldPos.x / 13.8, (vWorldPos.y - 3.65) / 5.15);
  float wallMask = 1.0 - smoothstep(0.32, 0.98, length(uvEll));

  // Subtle architectural relief groove tint (alpha = 0 outside ellipse -> Delta-E = 0.00 seam)
  vec3 grooveInk = vec3(0.42, 0.40, 0.37);
  float alpha = groove * wallMask * 0.28;
  gl_FragColor = vec4(grooveInk, alpha);
  #include <colorspace_fragment>
}`,
  });
}

/**
 * Soft Gaussian radial contact AO decal hovering beneath the suspended sphere on y = 0.002.
 */
export function createFloorContactAOMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: `
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r2 = dot(p, p);
  float edgeFade = 1.0 - smoothstep(0.55, 0.98, sqrt(max(r2, 1e-6)));
  float gauss = exp(-clamp(r2 * 3.4, 0.0, 20.0));
  vec3 aoTint = vec3(0.025, 0.021, 0.017);
  gl_FragColor = vec4(aoTint, gauss * edgeFade * 0.075);
  #include <colorspace_fragment>
}`,
  });
}
