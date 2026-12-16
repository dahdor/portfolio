uniform float uTime;
uniform float uReducedMotion;
uniform vec2  uVelocity;
uniform float uSpeed;
uniform float uPressSquash;
uniform vec4  uPulses[4];
uniform float uPulseAmp[4];

varying vec3 vWorldPos;
varying vec3 vViewPos;
varying vec3 vViewNormal;
varying vec3 vLocalPos;
varying float vRippleSlope;

vec3 deformSurface(vec3 unitPos, out float rippleEnergy) {
  vec3 p = unitPos * vec3(1.36, 0.94, 0.46);

  float radial = length(unitPos.xy);
  float crownFlatten = 1.0 - 0.10 * smoothstep(0.0, 0.85, 1.0 - radial);
  p.z *= crownFlatten;

  float motionScale = mix(1.0, 0.15, uReducedMotion);
  float n = snoise(unitPos * 0.78 + vec3(uTime * 0.14 * motionScale, -uTime * 0.11 * motionScale, 0.35));
  p += normalize(p) * (n * 0.024);

  p.xy *= (1.0 + uPressSquash * 0.035);
  p.z  *= (1.0 - uPressSquash * 0.085);

  float clampedSpeed = min(uSpeed, 5.0) * (1.0 - uReducedMotion);
  if (clampedSpeed > 0.001) {
    vec2 dir = normalize(uVelocity + vec2(1e-5));
    vec2 perp = vec2(-dir.y, dir.x);
    float along = dot(p.xy, dir);
    float across = dot(p.xy, perp);
    float stretch = 1.0 + clampedSpeed * 0.018;
    float invStretch = 1.0 / sqrt(stretch);
    float shear = -0.006 * clampedSpeed * (1.0 - abs(unitPos.z));
    p.xy = dir * (along * stretch + shear) + perp * (across * invStretch);
    p.z *= invStretch;
  }

  rippleEnergy = 0.0;
  float rippleDisp = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uPulses[i].w;
    if (age >= 0.0 && age < 2.4) {
      float d = distance(unitPos, normalize(uPulses[i].xyz));
      float waveFront = age * 2.25;
      float ring = sin((d - waveFront) * 18.0);
      float envelope = exp(-pow((d - waveFront) * 2.8, 2.0)) * exp(-age * 2.4) * uPulseAmp[i];
      rippleDisp += ring * envelope * 0.042;
      rippleEnergy += abs(envelope);
    }
  }
  float faceMask = smoothstep(0.10, 0.58, abs(unitPos.z));
  p += vec3(unitPos.xy * (0.22 * faceMask), unitPos.z) * rippleDisp;
  return p;
}

void main() {
  vec3 unitPos = normalize(position);

  vec3 up = abs(unitPos.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 tangent = normalize(cross(up, unitPos));
  vec3 bitangent = cross(unitPos, tangent);

  float eps = 0.012;
  float r0, r1, r2;
  vec3 p0 = deformSurface(unitPos, r0);
  vec3 p1 = deformSurface(normalize(unitPos + tangent * eps), r1);
  vec3 p2 = deformSurface(normalize(unitPos + bitangent * eps), r2);

  vec3 localNormal = normalize(cross(p1 - p0, p2 - p0));
  if (dot(localNormal, unitPos) < 0.0) {
    localNormal = -localNormal;
  }

  vLocalPos = p0;
  vRippleSlope = r0;

  vec4 worldPos = modelMatrix * vec4(p0, 1.0);
  vec4 viewPos  = viewMatrix * worldPos;
  vWorldPos   = worldPos.xyz;
  vViewPos    = viewPos.xyz;
  vViewNormal = normalize(normalMatrix * localNormal);

  gl_Position = projectionMatrix * viewPos;
}
