attribute float aSlope;
attribute float aRim;
attribute float aCrack;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vSlope;
varying float vRim;
varying float vCrack;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vSlope = aSlope;
  vRim = aRim;
  vCrack = aCrack;

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
