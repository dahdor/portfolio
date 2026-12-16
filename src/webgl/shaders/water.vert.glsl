precision highp float;

uniform float uTime;
uniform float uCharge;
uniform mat4 uReflectionMatrix;

varying vec3 vWorldPos;
varying vec4 vReflCoord;
varying float vWaveHeight;

void main() {
  // Non-linear radial distribution keeps high vertex density near the monolith
  vec2 p = position.xz;
  float r = length(p);
  float normR = r / 120.0;
  float stretchedR = 120.0 * mix(normR, pow(normR, 1.65), 0.58);
  vec2 xz = r > 0.0001 ? (p / r) * stretchedR : vec2(0.0);

  // Heavy nocturnal oil-glass directional swell
  float t = uTime;
  float w1 = sin(dot(xz, vec2(0.16, 0.24)) + t * 0.62) * 0.075;
  float w2 = sin(dot(xz, vec2(-0.29, 0.14)) + t * 0.84) * 0.048;
  float w3 = sin(dot(xz, vec2(0.08, -0.37)) + t * 0.96) * 0.032;

  // Standing Faraday capillary lift around monolith base during hold-to-charge
  float distCenter = length(xz);
  float faradayEnv = smoothstep(0.75, 1.5, distCenter) * smoothstep(7.0, 2.2, distCenter);
  float faraday = sin(distCenter * 6.5 - t * 11.0) * 0.038 * faradayEnv * uCharge;

  float dispY = (w1 + w2 + w3) * smoothstep(115.0, 25.0, distCenter) + faraday;

  vec3 displaced = vec3(xz.x, dispY, xz.y);
  vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);

  vWorldPos = worldPosition.xyz;
  vWaveHeight = dispY;
  vReflCoord = uReflectionMatrix * worldPosition;

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
