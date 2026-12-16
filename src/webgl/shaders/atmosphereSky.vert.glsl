varying vec3 vWorldDir;

void main() {
  vWorldDir = normalize(position);
  mat4 rotView = mat4(mat3(viewMatrix));
  vec4 clipPos = projectionMatrix * rotView * vec4(position, 1.0);
  gl_Position = clipPos.xyww;
}
