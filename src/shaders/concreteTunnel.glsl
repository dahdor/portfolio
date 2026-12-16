uniform float uTravelZ;
uniform vec3 uCraftPos;
uniform float uCraftRoll;
uniform float uBoost;
uniform vec3 uColorLight;
uniform vec3 uColorShadow;
uniform vec3 uColorAO;
uniform vec3 uColorHaze;
uniform vec3 uColorCrimson;
uniform float uBaySpacing;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;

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
  vec3 n = normalize(vWorldNormal);
  float scrollZ = vWorldPos.z - uTravelZ;
  float wrappedZ = mod(scrollZ, uBaySpacing * 4.0);

  vec3 sunDir = normalize(vec3(0.28, 0.92, -0.26));

  // Razor-crisp angled skylight blades slicing across floor deck and fluted concrete walls
  float skylightPhase = (scrollZ + vWorldPos.y * 0.46 + vWorldPos.x * 0.16) / uBaySpacing;
  float p = fract(skylightPhase);
  float shaft = smoothstep(0.24, 0.285, p) * (1.0 - smoothstep(0.56, 0.61, p));

  // Subtle poured concrete micro-variation (clean architectural finish, no gritty noise)
  vec2 concreteUV = abs(n.y) > 0.65
    ? vec2(vWorldPos.x, wrappedZ)
    : vec2(wrappedZ, vWorldPos.y);
  float broadMottle = (valueNoise(concreteUV * 0.42) - 0.5) * 0.028;
  float fineVariation = (valueNoise(concreteUV * 3.4) - 0.5) * 0.012;

  // Architectural control joints, wind-tunnel deck lanes, and Tadao Ando formwork seams
  float bayJoint = smoothstep(0.982, 0.996, abs(sin(scrollZ * 3.14159265 / uBaySpacing)));
  float seamDark = bayJoint * 0.11;

  if (n.y > 0.75) {
    float centerGroove = 1.0 - smoothstep(0.016, 0.055, abs(vWorldPos.x));
    float innerLane = 1.0 - smoothstep(0.014, 0.048, abs(abs(vWorldPos.x) - 3.8));
    float outerLane = 1.0 - smoothstep(0.014, 0.048, abs(abs(vWorldPos.x) - 7.6));
    seamDark += centerGroove * 0.08 + innerLane * 0.05 + outerLane * 0.05;
  } else if (abs(n.x) > 0.6) {
    float liftLine = 1.0 - smoothstep(0.012, 0.036, abs(fract(vWorldPos.y / 2.4) - 0.5) * 2.4);
    seamDark += liftLine * 0.048;

    vec2 tieCell = vec2(fract(wrappedZ / 3.0) - 0.5, fract(vWorldPos.y / 2.4) - 0.5) * vec2(3.0, 2.4);
    float tieHole = 1.0 - smoothstep(0.034, 0.065, length(tieCell));
    float wallBand = step(1.5, vWorldPos.y) * step(vWorldPos.y, 12.2);
    seamDark += tieHole * wallBand * 0.14;
  }

  // Deep architectural crevice ambient occlusion
  float wallProximity = smoothstep(6.2, 11.1, abs(vWorldPos.x));
  float floorProximity = 1.0 - smoothstep(0.0, 2.8, vWorldPos.y);
  float ceilProximity = smoothstep(10.0, 13.5, vWorldPos.y);
  float fluteDepthAO = smoothstep(11.0, 12.8, abs(vWorldPos.x));
  float creaseAO = 1.0
    - 0.42 * wallProximity * floorProximity
    - 0.34 * wallProximity * ceilProximity
    - 0.40 * fluteDepthAO;

  // Grounded delta-wing analytical floor shadow & subtle afterburner deck bounce
  float craftShadow = 1.0;
  float boostBounce = 0.0;
  if (n.y > 0.75) {
    vec2 sunProjOffset = vec2(-0.26, 0.24) * uCraftPos.y * 0.22;
    vec2 d = vWorldPos.xz - (vec2(uCraftPos.x, 0.05) + sunProjOffset);

    float rollScale = max(0.58, abs(cos(uCraftRoll)));
    float blur = 0.26 + uCraftPos.y * 0.22;

    // Delta-wing chevron footprint: razor nose at z = -1.55, swept trailing wingspan at z = +1.05
    float zNorm = clamp((d.y + 1.55) / 2.60, 0.0, 1.0);
    float wingHalfSpan = mix(0.18, 1.28, pow(zNorm, 0.88)) * rollScale;
    float wingEdgeDist = max(0.0, abs(d.x) - wingHalfSpan);
    float zOut = max(0.0, max(-1.55 - d.y, d.y - 1.08));
    // Trailing-edge notch cutout matching swept delta silhouette
    float notch = smoothstep(0.52, 0.0, abs(d.x)) * smoothstep(0.55, 1.08, d.y) * 0.22;
    float deltaDist = length(vec2(wingEdgeDist, zOut)) + notch;

    float shadowMask = exp(-pow(deltaDist / blur, 1.75));
    float strength = clamp(0.68 - uCraftPos.y * 0.082, 0.24, 0.68);
    craftShadow = 1.0 - strength * shadowMask;

    vec2 bd = vWorldPos.xz - vec2(uCraftPos.x, 2.2);
    vec2 bq = bd / vec2(1.25 + uCraftPos.y * 0.36, 2.6 + uBoost * 2.2);
    float altAtten = clamp(1.0 - uCraftPos.y * 0.19, 0.0, 1.0);
    boostBounce = (0.04 + 0.15 * uBoost) * altAtten * exp(-dot(bq, bq) * 1.8);
  }

  // Sculptural Tadao Ando daylight chiaroscuro
  float sunDot = clamp(dot(n, sunDir), 0.0, 1.0);
  float wallBias = n.x * 0.22;
  float skyFill = 0.18 + 0.42 * clamp(n.y * 0.5 + 0.5, 0.0, 1.0) + wallBias;
  float ambientFloor = clamp(0.12 + skyFill * 0.34, 0.04, 0.44);
  float lit = mix(ambientFloor, 1.0, shaft * (0.48 + 0.52 * sunDot));

  // Ceiling louver undersides & upper coffer baffles sit in sculptural concrete shadow while preserving top-HUD legibility
  if (vWorldPos.y > 11.8 && n.y < -0.15) {
    lit = max(0.24, lit * 0.34);
  } else if (vWorldPos.y > 12.2 && abs(n.z) > 0.35) {
    lit = mix(max(0.28, lit * 0.34), lit * 0.68, step(0.0, n.z));
  }

  // Deep front/back pier separation
  if (abs(n.z) > 0.7 && vWorldPos.y <= 12.2) {
    lit = mix(lit, lit * 0.38 + (n.z > 0.0 ? 0.14 : -0.08), 0.72);
  }

  vec3 baseCol = mix(uColorShadow, uColorLight, clamp(lit, 0.0, 1.0));
  baseCol = mix(uColorAO, baseCol, clamp(creaseAO, 0.0, 1.0));
  baseCol *= craftShadow;
  baseCol = mix(baseCol, uColorCrimson, boostBounce);
  baseCol -= seamDark;
  baseCol += broadMottle + fineVariation;

  // Pearlescent architectural horizon veil
  float depth = max(0.0, -vWorldPos.z + 4.0);
  float fogFactor = smoothstep(74.0, 260.0, depth);
  vec3 col = mix(baseCol, uColorHaze, fogFactor * fogFactor);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
