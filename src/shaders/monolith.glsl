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

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float camDistZ = cameraPosition.z - vWorldPos.z;
  float nearDissolve = smoothstep(3.2, 5.8, camDistZ) * (1.0 - smoothstep(1.8, 3.6, vWorldPos.z));
  if (nearDissolve < 0.999) {
    if (nearDissolve <= 0.001) discard;
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (nearDissolve <= ign) discard;
  }

  vec3 n = normalize(vWorldNormal);
  vec3 sunDir = normalize(vec3(0.28, 0.92, -0.26));

  float scrollZ = vWorldPos.z - uTravelZ;
  float skylightPhase = (scrollZ + vWorldPos.y * 0.46 + vWorldPos.x * 0.16) / uBaySpacing;
  float p = fract(skylightPhase);
  float shaft = smoothstep(0.24, 0.285, p) * (1.0 - smoothstep(0.56, 0.61, p));

  // Crisp directional architectural face separation:
  // Sunlit top & +X face pop bright, front +Z sits in sculpted mid-tone, -X shadow flank drops dark
  float sunDot = clamp(dot(n, sunDir), 0.0, 1.0);
  float rightShade = clamp(-n.x, 0.0, 1.0) * 0.42;
  float leftCatch = clamp(n.x, 0.0, 1.0) * 0.24;
  float topCatch = clamp(n.y, 0.0, 1.0) * 0.32;
  float frontRim = clamp(dot(n, normalize(vec3(0.0, 0.22, 0.97))), 0.0, 1.0);

  float lit = mix(0.26, 0.96, shaft * (0.44 + 0.56 * sunDot)) + leftCatch + topCatch - rightShade;

  // Clean horizontal architectural formwork reveal seams every 1.8m in world height
  float liftPhase = fract(vWorldPos.y / 1.8);
  float seamLine = 1.0 - smoothstep(0.012, 0.036, abs(liftPhase - 0.5) * 1.8);
  float seamLip = smoothstep(0.02, 0.05, (liftPhase - 0.5) * 1.8) * (1.0 - smoothstep(0.05, 0.11, (liftPhase - 0.5) * 1.8));
  float wallMask = 1.0 - step(0.8, n.y);

  // Smooth broad poured-concrete variation (no noisy vertical plaster streaks)
  vec2 stoneUV = abs(n.x) > 0.5 ? vec2(vLocalPos.z * 2.2, vWorldPos.y * 0.42) : vec2(vLocalPos.x * 2.2, vWorldPos.y * 0.42);
  float tonalDrift = (valueNoise(stoneUV) - 0.5) * 0.032;

  // Deep grounded floor contact AO right at y = 0
  float baseAO = 1.0 - 0.52 * (1.0 - smoothstep(0.0, 1.5, vWorldPos.y));

  // Crisp architectural bevel catchlights along vertical 45° chamfers and top crown
  float isChamfer = smoothstep(0.25, 0.65, abs(n.x)) * smoothstep(0.25, 0.65, abs(n.z));
  float crownEdge = smoothstep(0.475, 0.498, vLocalPos.y);
  float chamferSpec = isChamfer * (0.06 + 0.10 * frontRim * (0.5 + 0.5 * shaft)) + crownEdge * 0.075;

  vec3 col = mix(uColorShadow, uColorMonolith, clamp(lit, 0.0, 1.0));
  col = mix(uColorAO, col, baseAO);
  col -= seamLine * wallMask * 0.068;
  col += seamLip * wallMask * 0.022;
  col += chamferSpec + tonalDrift;

  // Signature razor-sharp crimson near-miss edge-flash strictly on the grazed 45° chamfer & front lip
  if (vFlash > 0.002) {
    float flashCamFade = smoothstep(cameraPosition.z - 2.0, cameraPosition.z - 5.2, vWorldPos.z);
    float flashAmt = vFlash * flashCamFade;

    if (flashAmt > 0.002) {
      float rimBand = 0.0;

      if (abs(vFlashEdge) > 0.5) {
        float signedX = vFlashEdge > 0.5 ? vLocalPos.x : -vLocalPos.x;
        float sideMatch = smoothstep(0.36, 0.445, signedX);
        float chamferHit = isChamfer * sideMatch * smoothstep(0.05, 0.42, vLocalPos.z);
        float frontLip = smoothstep(0.82, 0.96, n.z) * smoothstep(0.415, 0.455, signedX);
        float excludeFlatSide = 1.0 - smoothstep(0.84, 0.94, abs(n.x));
        rimBand = clamp(chamferHit * 1.15 + frontLip * 0.92, 0.0, 1.0) * excludeFlatSide;
      } else {
        float crownMask = smoothstep(0.465, 0.494, vLocalPos.y);
        float frontCorner = smoothstep(0.36, 0.455, vLocalPos.z);
        rimBand = crownMask * frontCorner;
      }

      float yNorm = clamp(vLocalPos.y + 0.5, 0.0, 1.0);
      float sweepBand = exp(-pow((yNorm - vFlashProgress * 1.15) * 4.2, 2.0));

      float strike = clamp(rimBand * flashAmt * (0.80 + 0.58 * sweepBand), 0.0, 1.0);
      vec3 deepCrimson = uColorCrimson * 0.92;
      vec3 hotSpark = vec3(1.0, 0.22, 0.20);
      vec3 flashCol = mix(deepCrimson, hotSpark, clamp(sweepBand * flashAmt * 0.52, 0.0, 0.52));
      col = mix(col, flashCol, strike);
      col += deepCrimson * rimBand * sweepBand * flashAmt * 0.34;
    }
  }

  float depth = max(0.0, -vWorldPos.z + 4.0);
  float fogFactor = smoothstep(74.0, 260.0, depth);
  col = mix(col, uColorHaze, fogFactor * fogFactor);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
