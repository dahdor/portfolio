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

function appendBox(
  positions: number[],
  normals: number[],
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  rotX = 0
): void {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rotX !== 0) {
    geo.rotateX(rotX);
  }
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
  const pos: number[] = [];
  const norm: number[] = [];

  // Continuous recessed outer backing shear wall
  appendBox(pos, norm, -2.55, CORRIDOR_HEIGHT * 0.5, 0, 1.5, CORRIDOR_HEIGHT + 0.8, BAY_SPACING + 0.08);

  // Stepped brutalist lower plinth
  appendBox(pos, norm, -0.75, 0.65, 0, 2.2, 1.3, BAY_SPACING + 0.04);
  appendBox(pos, norm, -0.25, 0.24, 0, 1.25, 0.48, BAY_SPACING + 0.04);

  // Primary monumental vertical pier at bay centerline
  appendBox(pos, norm, -0.82, CORRIDOR_HEIGHT * 0.5, 0, 1.76, CORRIDOR_HEIGHT, 2.6);

  // Twin flanking fluted concrete ribs creating deep chiaroscuro recesses
  appendBox(pos, norm, -1.12, CORRIDOR_HEIGHT * 0.5, -3.55, 1.38, CORRIDOR_HEIGHT, 1.48);
  appendBox(pos, norm, -1.12, CORRIDOR_HEIGHT * 0.5, 3.55, 1.38, CORRIDOR_HEIGHT, 1.48);

  // Deep shadow-reveal vertical pilasters at bay ends
  appendBox(pos, norm, -1.42, CORRIDOR_HEIGHT * 0.5, -5.5, 1.08, CORRIDOR_HEIGHT, 0.92);
  appendBox(pos, norm, -1.42, CORRIDOR_HEIGHT * 0.5, 5.5, 1.08, CORRIDOR_HEIGHT, 0.92);

  // Overhanging upper gallery beam
  appendBox(pos, norm, -0.82, CORRIDOR_HEIGHT - 0.65, 0, 2.2, 1.32, BAY_SPACING + 0.06);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  return geo;
}

function buildCeilingLouverGeometry(): THREE.BufferGeometry {
  // Dual pitched concrete louvers per 12m bay + lateral soffit parapets so high-FOV boost never exposes blank void
  const pos: number[] = [];
  const norm: number[] = [];
  const spanW = CORRIDOR_HALF_WIDTH * 2 + 2.8;
  const pitchRad = THREE.MathUtils.degToRad(28);

  // Primary deep concrete ceiling girder
  appendBox(pos, norm, 0, 0.0, 0.0, spanW, 2.05, 3.85, pitchRad);

  // Secondary intermediate sun-baffle blade bisecting the skylight bay
  appendBox(pos, norm, 0, 0.35, -6.0, spanW, 1.65, 2.75, pitchRad);

  // Upper longitudinal concrete skylight side-soffits framing the central light slot
  appendBox(pos, norm, -(CORRIDOR_HALF_WIDTH - 1.6), 0.72, -3.0, 3.8, 1.35, BAY_SPACING + 0.12);
  appendBox(pos, norm, CORRIDOR_HALF_WIDTH - 1.6, 0.72, -3.0, 3.8, 1.35, BAY_SPACING + 0.12);

  // High upper louver cap strip eliminating any vertical sky-gap breakout at 70° portrait FOV
  appendBox(pos, norm, 0, 1.68, -2.9, spanW, 0.55, 2.2, pitchRad);
  appendBox(pos, norm, 0, 1.68, -8.9, spanW, 0.55, 2.2, pitchRad);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  return geo;
}

export class CanyonSystem {
  public readonly group = new THREE.Group();
  public readonly concreteMaterial: THREE.ShaderMaterial;

  private readonly ribMesh: THREE.InstancedMesh;
  private readonly louverMesh: THREE.InstancedMesh;
  private readonly bayZ: Float32Array;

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
        uColorLight: { value: new THREE.Color('#EFECE6') },
        uColorShadow: { value: new THREE.Color('#8E8A81') },
        uColorAO: { value: new THREE.Color('#5A5750') },
        uColorHaze: { value: new THREE.Color('#EAE8E2') },
        uColorCrimson: { value: new THREE.Color('#E11D25') },
        uBaySpacing: { value: BAY_SPACING },
      },
      toneMapped: true,
    });
    this.disposables.push(this.concreteMaterial);

    // 1. Concrete Floor Deck
    const floorGeo = new THREE.PlaneGeometry(26.5, 340);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMesh = new THREE.Mesh(floorGeo, this.concreteMaterial);
    floorMesh.position.set(0, 0, -142);
    this.group.add(floorMesh);
    this.disposables.push(floorGeo);

    // 2. Brutalist Fluted Wall Ribs (52 instances)
    const ribGeo = buildBrutalistRibGeometry();
    this.ribMesh = new THREE.InstancedMesh(ribGeo, this.concreteMaterial, BAY_COUNT * 2);
    this.ribMesh.frustumCulled = false;
    this.group.add(this.ribMesh);
    this.disposables.push(ribGeo);

    // 3. Angled Concrete Ceiling Louvers & Coffer Baffles (26 instances)
    const louverGeo = buildCeilingLouverGeometry();
    this.louverMesh = new THREE.InstancedMesh(louverGeo, this.concreteMaterial, BAY_COUNT);
    this.louverMesh.frustumCulled = false;
    this.group.add(this.louverMesh);
    this.disposables.push(louverGeo);

    this.bayZ = new Float32Array(BAY_COUNT);
    for (let i = 0; i < BAY_COUNT; i++) {
      this.bayZ[i] = 24.0 - i * BAY_SPACING;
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
      if (z > 24.0) {
        z -= TUNNEL_LOOP_LENGTH;
      }
      this.bayZ[i] = z;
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

      d.position.set(-CORRIDOR_HALF_WIDTH, 0, z);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.ribMesh.setMatrixAt(i * 2, d.matrix);

      d.position.set(CORRIDOR_HALF_WIDTH, 0, z);
      d.rotation.set(0, Math.PI, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.ribMesh.setMatrixAt(i * 2 + 1, d.matrix);

      d.position.set(0, CORRIDOR_HEIGHT + 0.05, z - 1.2);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.louverMesh.setMatrixAt(i, d.matrix);
    }

    this.ribMesh.instanceMatrix.needsUpdate = true;
    this.louverMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
