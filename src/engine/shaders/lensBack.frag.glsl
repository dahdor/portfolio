varying vec3 vViewPos;
varying vec3 vViewNormal;

void main() {
  // Outward view-space back normal keeps convex xy curvature aligned with the front interface
  vec3 n = normalize(vViewNormal);
  // Pack view-space depth [4.0, 12.0] into [0, 1] so both HalfFloat and UnsignedByte FBOs preserve thickness
  float packedDepth = clamp((-vViewPos.z - 4.0) / 8.0, 0.0, 1.0);
  gl_FragColor = vec4(n.xy * 0.5 + 0.5, packedDepth, 1.0);
}
