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

  vec3 sunDir = normalize(vec3(0.24, 0.94, -0.24));

  // Sharp periodic overhead skylight shafts projected along angled ceiling louvers
  float skylightPhase = (scrollZ + vWorldPos.y * 0.44 + vWorldPos.x * 0.12) / uBaySpacing;
  float p = fract(skylightPhase);
  float shaft = smoothstep(0.20, 0.29, p) * (1.0 - smoothstep(0.60, 0.71, p));

  // Multi-scale poured concrete micro-grain
  vec2 concreteUV = abs(n.y) > 0.65
    ? vec2(vWorldPos.x, wrappedZ)
    : vec2(wrappedZ, vWorldPos.y);
  float fineGrain = (hash21(floor(concreteUV * 22.0)) - 0.5) * 0.024;
  float broadMottle = (valueNoise(concreteUV * 0.48) - 0.5) * 0.036;

  // Architectural joints, deck lanes, and Tadao Ando formwork tie-holes
  float bayJoint = smoothstep(0.980, 0.996, abs(sin(scrollZ * 3.14159265 / uBaySpacing)));
  float seamDark = bayJoint * 0.085;

  if (n.y > 0.75) {
    // Wind-tunnel longitudinal expansion grooves on floor deck
    float centerGroove = 1.0 - smoothstep(0.018, 0.06, abs(vWorldPos.x));
    float innerLane = 1.0 - smoothstep(0.015, 0.05, abs(abs(vWorldPos.x) - 3.8));
    float outerLane = 1.0 - smoothstep(0.015, 0.05, abs(abs(vWorldPos.x) - 7.6));
    seamDark += (centerGroove * 0.065 + innerLane * 0.042 + outerLane * 0.042);
  } else if (abs(n.x) > 0.6) {
    // Horizontal formwork pour-lift lines and cone-bolt tie-holes on vertical concrete
    float liftLine = 1.0 - smoothstep(0.012, 0.038, abs(fract(vWorldPos.y / 2.4) - 0.5) * 2.4);
    seamDark += liftLine * 0.038;

    vec2 tieCell = vec2(fract(wrappedZ / 3.0) - 0.5, fract(vWorldPos.y / 2.4) - 0.5) * vec2(3.0, 2.4);
    float tieHole = 1.0 - smoothstep(0.035, 0.068, length(tieCell));
    float wallBand = step(1.5, vWorldPos.y) * step(vWorldPos.y, 12.2);
    seamDark += tieHole * wallBand * 0.11;
  }

  // Deep architectural crevice ambient occlusion
  float wallProximity = smoothstep(6.8, 11.1, abs(vWorldPos.x));
  float floorProximity = 1.0 - smoothstep(0.0, 2.6, vWorldPos.y);
  float ceilProximity = smoothstep(10.4, 13.5, vWorldPos.y);
  float fluteDepthAO = smoothstep(11.0, 12.8, abs(vWorldPos.x));
  float creaseAO = 1.0
    - 0.34 * wallProximity * floorProximity
    - 0.24 * wallProximity * ceilProximity
    - 0.28 * fluteDepthAO;

  // Analytical craft ground shadow and subtle boost crimson bounce on floor
  float craftShadow = 1.0;
  float boostBounce = 0.0;
  if (n.y > 0.75) {
    vec2 d = vWorldPos.xz - vec2(uCraftPos.x, 0.15);
    d.x *= 1.0 + abs(uCraftRoll) * 0.42;
    float spread = 0.98 + uCraftPos.y * 0.28;
    vec2 q = d / vec2(spread * 1.15, spread * 1.62);
    float distSq = dot(q, q);
    float strength = clamp(0.56 - uCraftPos.y * 0.06, 0.12, 0.50);
    craftShadow = 1.0 - strength * exp(-distSq * 1.9);

    vec2 bd = vWorldPos.xz - vec2(uCraftPos.x, 2.0);
    vec2 bq = bd / vec2(1.3 + uCraftPos.y * 0.4, 2.8 + uBoost * 2.0);
    float altAtten = clamp(1.0 - uCraftPos.y * 0.20, 0.0, 1.0);
    boostBounce = (0.04 + 0.12 * uBoost) * altAtten * exp(-dot(bq, bq) * 1.7);
  }

  float sunDot = clamp(dot(n, sunDir), 0.0, 1.0);
  // Subtle directional wall contrast: left wall (+X normal) catches grazing daylight, right wall (-X normal) sits in richer architectural shade
  float wallBias = n.x * 0.14;
  float skyFill = 0.28 + 0.52 * clamp(n.y * 0.5 + 0.5, 0.0, 1.0) + wallBias;
  float lit = mix(clamp(0.14 * skyFill, 0.0, 0.35), 1.0, shaft * (0.46 + 0.54 * sunDot));

  // Recessed ribs and ceiling louver undersides sit in deep cool-warm brutalist shadow
  if (vWorldPos.y > 12.1 && n.y < -0.25) {
    lit *= 0.28;
  }

  // Front/back faces of vertical piers get strong chiaroscuro depth separation
  if (abs(n.z) > 0.7) {
    lit = mix(lit, lit * 0.52 + (n.z > 0.0 ? 0.12 : -0.06), 0.65);
  }

  vec3 baseCol = mix(uColorShadow, uColorLight, clamp(lit, 0.0, 1.0));
  baseCol = mix(uColorAO, baseCol, clamp(creaseAO, 0.0, 1.0));
  baseCol *= craftShadow;
  baseCol = mix(baseCol, uColorCrimson, boostBounce);
  baseCol -= seamDark;
  baseCol += fineGrain + broadMottle;

  // Pearlescent daylight horizon veil (starts cleanly behind midground so architecture pops)
  float depth = max(0.0, -vWorldPos.z + 4.0);
  float fogFactor = smoothstep(68.0, 255.0, depth);
  vec3 col = mix(baseCol, uColorHaze, fogFactor * fogFactor);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
