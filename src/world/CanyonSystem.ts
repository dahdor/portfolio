import * as THREE from 'three';
import concreteTunnelFrag from '../shaders/concreteTunnel.glsl?raw';

export const BAY_SPACING = 12.0;
export const BAY_COUNT = 26;
export const TUNNEL_LOOP_LENGTH = BAY_SPACING * BAY_COUNT;
export const CORRIDOR_HALF_WIDTH = 11.0;
export const CORRIDOR_HEIGHT = 13.5;

const CONCRETE_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec4 worldPosition = vec4(position, 1.0);
    vec3 worldNorm = normal;

    #ifdef USE_INSTANCING
      worldPosition = instanceMatrix * worldPosition;
      worldNorm = mat3(instanceMatrix) * worldNorm;
    #endif

    worldPosition = modelMatrix * worldPosition;
    vWorldPos = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * worldNorm);

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const GODRAY_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const GODRAY_FRAG = /* glsl */ `
  uniform vec3 uColorRay;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float facing = abs(dot(normalize(vWorldNormal), viewDir));
    float fresnelFade = smoothstep(0.08, 0.55, facing);

    float horiz = sin(vUv.x * 3.14159265);
    float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
    float depthFade = 1.0 - smoothstep(45.0, 125.0, max(0.0, -vWorldPos.z));
    float nearFade = smoothstep(-2.0, -14.0, vWorldPos.z);

    float alpha = horiz * vert * fresnelFade * depthFade * nearFade * 0.085;
    if (alpha < 0.002) discard;

    gl_FragColor = vec4(uColorRay, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function appendBox(
  positions: number[],
  normals: number[],
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number
): void {
  const geo = new THREE.BoxGeometry(w, h, d);
  const nonIndexed = geo.toNonIndexed();
  const posAttr = nonIndexed.getAttribute('position');
  const normAttr = nonIndexed.getAttribute('normal');
  for (let i = 0; i < posAttr.count; i++) {
    positions.push(posAttr.getX(i) + cx, posAttr.getY(i) + cy, posAttr.getZ(i) + cz);
    normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
  }
  geo.dispose();
  nonIndexed.dispose();
}

function buildBrutalistRibGeometry(): THREE.BufferGeometry {
  // Single monolithic bay wall module facing +X (left wall; right wall is mirrored via scale.x = -1 or rotation.y = PI)
  // Inner face sits at local x = 0, extending outward into -X up to -3.6, spanning z in [-6, +6]
  const pos: number[] = [];
  const norm: number[] = [];

  // Continuous recessed outer backing concrete shear wall (prevents sky leaking through sides)
  appendBox(pos, norm, -2.55, CORRIDOR_HEIGHT * 0.5, 0, 1.5, CORRIDOR_HEIGHT + 0.6, BAY_SPACING + 0.08);

  // Sloped brutalist lower plinth / stepped concrete base
  appendBox(pos, norm, -0.75, 0.65, 0, 2.2, 1.3, BAY_SPACING + 0.04);
  appendBox(pos, norm, -0.25, 0.24, 0, 1.25, 0.48, BAY_SPACING + 0.04);

  // Primary monumental vertical pier at bay centerline (z = 0)
  appendBox(pos, norm, -0.85, CORRIDOR_HEIGHT * 0.5, 0, 1.7, CORRIDOR_HEIGHT, 2.55);

  // Twin flanking fluted concrete ribs creating crisp vertical chiaroscuro recesses
  appendBox(pos, norm, -1.15, CORRIDOR_HEIGHT * 0.5, -3.55, 1.35, CORRIDOR_HEIGHT, 1.45);
  appendBox(pos, norm, -1.15, CORRIDOR_HEIGHT * 0.5, 3.55, 1.35, CORRIDOR_HEIGHT, 1.45);

  // Deep shadow-reveal vertical pilasters at bay ends
  appendBox(pos, norm, -1.45, CORRIDOR_HEIGHT * 0.5, -5.5, 1.05, CORRIDOR_HEIGHT, 0.9);
  appendBox(pos, norm, -1.45, CORRIDOR_HEIGHT * 0.5, 5.5, 1.05, CORRIDOR_HEIGHT, 0.9);

  // Overhanging upper architectural cornice / concrete gallery beam
  appendBox(pos, norm, -0.82, CORRIDOR_HEIGHT - 0.62, 0, 2.15, 1.24, BAY_SPACING + 0.06);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  return geo;
}

function buildCeilingLouverGeometry(): THREE.BufferGeometry {
  // Deep pitched concrete ceiling beam pitched at 32° to sculpt overhead skylight slots
  const geo = new THREE.BoxGeometry(CORRIDOR_HALF_WIDTH * 2 + 2.8, 1.65, 4.1);
  geo.rotateX(THREE.MathUtils.degToRad(32));
  return geo;
}

export class CanyonSystem {
  public readonly group = new THREE.Group();
  public readonly concreteMaterial: THREE.ShaderMaterial;

  private readonly ribMesh: THREE.InstancedMesh;
  private readonly louverMesh: THREE.InstancedMesh;
  private readonly godRayMesh: THREE.InstancedMesh;
  private readonly bayZ: Float32Array;
  private readonly godRayZ: Float32Array;
  private readonly godRayCount = 10;
  private readonly godRayLoopLength = 10 * BAY_SPACING;

  private readonly dummy = new THREE.Object3D();
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor() {
    this.concreteMaterial = new THREE.ShaderMaterial({
      vertexShader: CONCRETE_VERT,
      fragmentShader: concreteTunnelFrag,
      uniforms: {
        uTravelZ: { value: 0 },
        uCraftPos: { value: new THREE.Vector3(0, 2.8, 0) },
        uCraftRoll: { value: 0 },
        uBoost: { value: 0 },
        uColorLight: { value: new THREE.Color('#E3E1DB') },
        uColorShadow: { value: new THREE.Color('#B9B4AA') },
        uColorAO: { value: new THREE.Color('#8E897F') },
        uColorHaze: { value: new THREE.Color('#EAE8E2') },
        uColorCrimson: { value: new THREE.Color('#E11D25') },
        uBaySpacing: { value: BAY_SPACING },
      },
      toneMapped: true,
    });
    this.disposables.push(this.concreteMaterial);

    // 1. Concrete Floor Deck (single draw call)
    const floorGeo = new THREE.PlaneGeometry(26.5, 330);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMesh = new THREE.Mesh(floorGeo, this.concreteMaterial);
    floorMesh.position.set(0, 0, -142);
    this.group.add(floorMesh);
    this.disposables.push(floorGeo);

    // 2. Brutalist Fluted Wall Ribs (52 instances = 26 left + 26 right, 1 draw call)
    const ribGeo = buildBrutalistRibGeometry();
    this.ribMesh = new THREE.InstancedMesh(ribGeo, this.concreteMaterial, BAY_COUNT * 2);
    this.ribMesh.frustumCulled = false;
    this.group.add(this.ribMesh);
    this.disposables.push(ribGeo);

    // 3. Angled Concrete Ceiling Louvers (26 instances, 1 draw call)
    const louverGeo = buildCeilingLouverGeometry();
    this.louverMesh = new THREE.InstancedMesh(louverGeo, this.concreteMaterial, BAY_COUNT);
    this.louverMesh.frustumCulled = false;
    this.group.add(this.louverMesh);
    this.disposables.push(louverGeo);

    // 4. Volumetric Skylight Dust Shafts (10 angled translucent planes, 1 draw call)
    const rayGeo = new THREE.PlaneGeometry(CORRIDOR_HALF_WIDTH * 1.92, 16.5);
    const rayMat = new THREE.ShaderMaterial({
      vertexShader: GODRAY_VERT,
      fragmentShader: GODRAY_FRAG,
      uniforms: {
        uColorRay: { value: new THREE.Color('#FAF8F2') },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: true,
    });
    this.godRayMesh = new THREE.InstancedMesh(rayGeo, rayMat, this.godRayCount);
    this.godRayMesh.frustumCulled = false;
    this.group.add(this.godRayMesh);
    this.disposables.push(rayGeo, rayMat);

    this.bayZ = new Float32Array(BAY_COUNT);
    for (let i = 0; i < BAY_COUNT; i++) {
      this.bayZ[i] = 18.0 - i * BAY_SPACING;
    }

    this.godRayZ = new Float32Array(this.godRayCount);
    for (let i = 0; i < this.godRayCount; i++) {
      this.godRayZ[i] = 6.0 - i * BAY_SPACING;
    }

    this.syncInstances();
  }

  public update(
    dt: number,
    worldSpeed: number,
    travelZ: number,
    craftPos: THREE.Vector3,
    craftRoll: number,
    boost: number
  ): void {
    const dz = worldSpeed * dt;

    for (let i = 0; i < BAY_COUNT; i++) {
      let z = this.bayZ[i] + dz;
      if (z > 18.0) {
        z -= TUNNEL_LOOP_LENGTH;
      }
      this.bayZ[i] = z;
    }

    for (let i = 0; i < this.godRayCount; i++) {
      let z = this.godRayZ[i] + dz;
      if (z > 14.0) {
        z -= this.godRayLoopLength;
      }
      this.godRayZ[i] = z;
    }

    this.syncInstances();

    const u = this.concreteMaterial.uniforms;
    u.uTravelZ.value = travelZ;
    (u.uCraftPos.value as THREE.Vector3).copy(craftPos);
    u.uCraftRoll.value = craftRoll;
    u.uBoost.value = boost;
  }

  private syncInstances(): void {
    const d = this.dummy;

    for (let i = 0; i < BAY_COUNT; i++) {
      const z = this.bayZ[i];

      // Left concrete rib wall
      d.position.set(-CORRIDOR_HALF_WIDTH, 0, z);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.ribMesh.setMatrixAt(i * 2, d.matrix);

      // Right concrete rib wall (rotated 180 deg around Y so inner fluted face points -X)
      d.position.set(CORRIDOR_HALF_WIDTH, 0, z);
      d.rotation.set(0, Math.PI, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.ribMesh.setMatrixAt(i * 2 + 1, d.matrix);

      // Overhead angled concrete ceiling louver
      d.position.set(0, CORRIDOR_HEIGHT + 0.15, z - 2.2);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.louverMesh.setMatrixAt(i, d.matrix);
    }

    for (let i = 0; i < this.godRayCount; i++) {
      const z = this.godRayZ[i];
      d.position.set(-0.6, 7.2, z);
      d.rotation.set(-0.32, 0, -0.14);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.godRayMesh.setMatrixAt(i, d.matrix);
    }

    this.ribMesh.instanceMatrix.needsUpdate = true;
    this.louverMesh.instanceMatrix.needsUpdate = true;
    this.godRayMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
