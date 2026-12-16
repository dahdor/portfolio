uniform float uTravelZ;
uniform vec3 uColorMonolith;
uniform vec3 uColorShadow;
uniform vec3 uColorAO;
uniform vec3 uColorHaze;
uniform vec3 uColorCrimson;
uniform float uBaySpacing;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalPos;
varying float vFlash;
varying float vFlashEdge;
varying float vFlashProgress;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 n = normalize(vWorldNormal);
  vec3 sunDir = normalize(vec3(0.24, 0.94, -0.24));

  float scrollZ = vWorldPos.z - uTravelZ;
  float skylightPhase = (scrollZ + vWorldPos.y * 0.44 + vWorldPos.x * 0.12) / uBaySpacing;
  float p = fract(skylightPhase);
  float shaft = smoothstep(0.20, 0.29, p) * (1.0 - smoothstep(0.60, 0.71, p));

  float sunDot = clamp(dot(n, sunDir), 0.0, 1.0);
  float frontRim = clamp(dot(n, normalize(vec3(0.0, 0.25, 0.96))), 0.0, 1.0);
  float sideShade = abs(n.x) * 0.24;
  float lit = mix(0.20, 0.92, shaft * (0.42 + 0.58 * sunDot)) - sideShade;

  // Cast concrete plaster micro-grain and grounded floor contact AO
  float grain = (hash21(floor((vLocalPos.xy + vLocalPos.z) * 44.0)) - 0.5) * 0.022;
  float baseAO = 1.0 - 0.42 * (1.0 - smoothstep(0.0, 1.8, vWorldPos.y));

  // Architectural chamfer catchlights along vertical & crown edges
  float bevelX = smoothstep(0.40, 0.49, abs(vLocalPos.x));
  float bevelZ = smoothstep(0.40, 0.49, abs(vLocalPos.z));
  float crownEdge = smoothstep(0.44, 0.495, vLocalPos.y);
  float chamferSpec = bevelX * bevelZ * (0.045 + 0.075 * frontRim) + crownEdge * 0.05;

  // Crisp subtle face contrast so drifting monoliths read as solid architectural volumes against haze
  vec3 col = mix(uColorShadow * 0.84, uColorMonolith, clamp(lit, 0.0, 1.0));
  col = mix(uColorAO * 0.86, col, baseAO);
  col += chamferSpec + grain;

  // Near-miss razor-sharp crimson edge-flash sweeping vertically up the grazed bevel
  if (vFlash > 0.002) {
    float edgeMask = 0.0;
    if (vFlashEdge > 0.5) {
      edgeMask = smoothstep(0.28, 0.48, vLocalPos.x);
    } else if (vFlashEdge < -0.5) {
      edgeMask = smoothstep(0.28, 0.48, -vLocalPos.x);
    } else {
      edgeMask = smoothstep(0.36, 0.49, vLocalPos.y);
    }

    float frontBias = smoothstep(-0.35, 0.48, vLocalPos.z);
    float yNorm = clamp(vLocalPos.y + 0.5, 0.0, 1.0);
    float sweepBand = exp(-pow((yNorm - vFlashProgress * 1.15) * 4.2, 2.0));
    float fullSeam = smoothstep(0.40, 0.495, abs(vLocalPos.x)) * (0.4 + 0.6 * frontBias);

    float intensity = vFlash * clamp(edgeMask * (0.55 + 0.9 * sweepBand) * (0.55 + 0.45 * frontBias) + fullSeam * 0.65, 0.0, 1.4);
    vec3 flashCol = mix(uColorCrimson, vec3(1.0, 0.42, 0.36), clamp(sweepBand * vFlash * 0.65, 0.0, 0.7));
    col = mix(col, flashCol, clamp(intensity, 0.0, 1.0));
  }

  // Match canyon pearlescent daylight fog
  float depth = max(0.0, -vWorldPos.z + 4.0);
  float fogFactor = smoothstep(68.0, 255.0, depth);
  col = mix(col, uColorHaze, fogFactor * fogFactor);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
