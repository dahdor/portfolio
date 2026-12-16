attribute float aElevation;
attribute float aPhase;
attribute float aRimWeight;

uniform float uTime;
uniform float uLaserY;
uniform float uLaserIntensity;
uniform float uLaserRadius;
uniform vec3 uPointerWorld;
uniform float uPointerActive;
uniform float uPixelRatio;
uniform float uStaticReveal;

varying float vEnergy;
varying float vRimWeight;
varying float vDepthFade;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vec4 mvPosition = viewMatrix * worldPos;

  float dy = aElevation - uLaserY;
  float scanWake = smoothstep(-2.2, 0.0, dy) * step(dy, 0.18) * exp(dy * 0.85);
  float laserEdge = exp(-pow(dy / 0.14, 2.0));

  float distToPtr = distance(worldPos.xyz, uPointerWorld);
  float ptrGlow = exp(-distToPtr * 0.22) * uPointerActive;
  float radialMask = mix(exp(-length(worldPos.xz - uPointerWorld.xz) / max(uLaserRadius, 0.1)) * uPointerActive, 1.0, uLaserIntensity);

  float shimmer = 0.88 + 0.12 * sin(uTime * 1.4 + aPhase * 6.28318);
  float wakeEnergy = max(scanWake, laserEdge * 1.15) * radialMask * (0.35 + 0.95 * uLaserIntensity);
  float staticEnergy = uStaticReveal * aRimWeight * 0.75;

  vEnergy = clamp(wakeEnergy + ptrGlow * 0.68 + staticEnergy, 0.0, 1.0) * shimmer;
  vRimWeight = aRimWeight;

  float camDist = max(-mvPosition.z, 1.0);
  vDepthFade = (1.0 - smoothstep(42.0, 82.0, camDist)) * smoothstep(0.6, 2.4, aElevation);

  float sizePx = (1.6 + vEnergy * 2.9 + aRimWeight * 0.72) * (24.0 / camDist) * uPixelRatio;
  gl_PointSize = clamp(sizePx, 1.0, 7.5);
  gl_Position = projectionMatrix * mvPosition;
}
