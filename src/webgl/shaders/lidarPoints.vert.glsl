attribute float aElevation;
attribute float aPhase;
attribute float aRimWeight;
attribute float aSlope;

uniform float uTime;
uniform float uLaserY;
uniform float uLaserIntensity;
uniform float uLaserRadius;
uniform vec3 uPointerWorld;
uniform float uPointerActive;
uniform float uPointerHitRock;
uniform float uPixelRatio;
uniform float uMaxPointSize;
uniform float uStaticReveal;

varying float vEnergy;
varying float vRimWeight;
varying float vDepthFade;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vec4 mvPosition = viewMatrix * worldPos;

  float isSummitPt = (1.0 - smoothstep(0.14, 0.44, aSlope)) * smoothstep(9.5, 9.85, aElevation);
  float wallPt = 1.0 - isSummitPt;

  // Vertical cliff slice (strictly gated to cliff walls & cornice, handing off cleanly at summit)
  float vertHandOff = 1.0 - smoothstep(10.08, 10.28, uLaserY);
  float dy = aElevation - uLaserY;
  float vWake = smoothstep(-1.85, 0.0, dy) * step(dy, 0.10) * exp(clamp(dy, -20.0, 0.10) * 0.95);
  float vEdgeArg = dy / 0.085;
  float vEdge = exp(-(vEdgeArg * vEdgeArg));
  float vEnergyRaw = max(vWake * 0.82, vEdge * 1.15) * wallPt * vertHandOff;

  // Horizontal summit survey wave synced with tepui.frag.glsl (zero full-floor blowout)
  float summitT = clamp((uLaserY - 9.75) / 0.90, 0.0, 1.0);
  float summitEnv = smoothstep(0.0, 0.06, summitT) * (1.0 - smoothstep(0.90, 1.0, summitT));
  float waveZ = mix(-2.2, 12.8, summitT);
  float dz = worldPos.z - waveZ;
  float sEdgeArg = dz / 0.24;
  float sEdge = exp(-(sEdgeArg * sEdgeArg));
  float sWake = smoothstep(-1.6, 0.0, dz) * step(dz, 0.08) * exp(clamp(dz, -20.0, 0.08) * 1.85);
  float sEnergyRaw = max(sWake * 0.68, sEdge * 1.15) * isSummitPt * summitEnv * uLaserIntensity;

  float activeRockPtr = uPointerActive * uPointerHitRock;
  float distToPtr = distance(worldPos.xyz, uPointerWorld);
  float ptrGlow = exp(-distToPtr * 0.34) * activeRockPtr * mix(1.0, 0.14, isSummitPt);
  float radialMask = mix(exp(-length(worldPos.xz - uPointerWorld.xz) / max(uLaserRadius, 0.1)) * activeRockPtr, 1.0, uLaserIntensity);

  float shimmer = 0.90 + 0.10 * sin(uTime * 1.5 + aPhase * 6.28318);
  float wakeEnergy = vEnergyRaw * radialMask * (0.30 + 0.90 * uLaserIntensity) + sEnergyRaw;
  float staticEnergy = uStaticReveal * aRimWeight * 0.72;

  vEnergy = clamp(wakeEnergy + ptrGlow * 0.58 + staticEnergy, 0.0, 1.0) * shimmer;
  vRimWeight = aRimWeight;

  float camDist = max(-mvPosition.z, 1.0);
  vDepthFade = (1.0 - smoothstep(42.0, 84.0, camDist)) * smoothstep(0.6, 2.4, aElevation);

  // Surgical pinpoint sizing capped strictly at uMaxPointSize (~3.0px) — zero snowballs
  float sizePx = (1.05 + vEnergy * 1.15 + aRimWeight * 0.24) * clamp(19.0 / camDist, 0.55, 1.2) * min(uPixelRatio, 1.45);
  gl_PointSize = clamp(sizePx, 1.0, uMaxPointSize);
  gl_Position = projectionMatrix * mvPosition;
}
