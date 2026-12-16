import * as THREE from 'three';
import veinsFrag from './shaders/veins.frag.glsl?raw';
import type { StormState } from './StormRig';

const VEINS_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

type Polygon = THREE.Vector3[];

interface SlabEntry {
  mesh: THREE.Mesh;
  restPosition: THREE.Vector3;
  fractureNormal: THREE.Vector3;
  phaseOffset: number;
  displacement: number;
  velocity: number;
}

const EPS = 1e-5;

function computePolygonNormal(poly: Polygon): THREE.Vector3 {
  const normal = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 1; i < poly.length - 1; i++) {
    a.subVectors(poly[i], poly[0]);
    b.subVectors(poly[i + 1], poly[0]);
    normal.add(a.cross(b));
  }
  return normal.normalize();
}

function dedupePolygon(pts: Polygon): Polygon {
  const clean: Polygon = [];
  for (const p of pts) {
    if (clean.length === 0 || clean[clean.length - 1].distanceToSquared(p) > 1e-6) {
      clean.push(p);
    }
  }
  if (clean.length > 2 && clean[0].distanceToSquared(clean[clean.length - 1]) <= 1e-6) {
    clean.pop();
  }
  return clean.length >= 3 ? clean : [];
}

function clipPolygonHalfSpace(
  poly: Polygon,
  planePoint: THREE.Vector3,
  planeNormal: THREE.Vector3,
  keepPositive: boolean,
  capPoints: THREE.Vector3[],
): Polygon {
  const result: Polygon = [];
  const count = poly.length;
  if (count < 3) return result;

  const sign = keepPositive ? 1 : -1;
  const dists = poly.map((p) => p.clone().sub(planePoint).dot(planeNormal) * sign);

  for (let i = 0; i < count; i++) {
    const curr = poly[i];
    const next = poly[(i + 1) % count];
    const dCurr = dists[i];
    const dNext = dists[(i + 1) % count];
    const currInside = dCurr >= -EPS;
    const nextInside = dNext >= -EPS;

    if (currInside) {
      result.push(curr.clone());
      if (Math.abs(dCurr) <= EPS * 10) {
        capPoints.push(curr.clone());
      }
    }

    if (currInside !== nextInside) {
      const denom = dCurr - dNext;
      if (Math.abs(denom) > EPS) {
        const t = THREE.MathUtils.clamp(dCurr / denom, 0, 1);
        const hit = curr.clone().lerp(next, t);
        result.push(hit);
        capPoints.push(hit.clone());
      }
    }
  }

  return dedupePolygon(result);
}

function buildCapPolygon(points: THREE.Vector3[], outwardNormal: THREE.Vector3): Polygon {
  const unique: THREE.Vector3[] = [];
  for (const p of points) {
    if (!unique.some((u) => u.distanceToSquared(p) < 1e-5)) {
      unique.push(p);
    }
  }
  if (unique.length < 3) return [];

  const centroid = new THREE.Vector3();
  for (const p of unique) centroid.add(p);
  centroid.divideScalar(unique.length);

  const ref = Math.abs(outwardNormal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const tangentU = new THREE.Vector3().crossVectors(outwardNormal, ref).normalize();
  const tangentV = new THREE.Vector3().crossVectors(outwardNormal, tangentU).normalize();

  unique.sort((a, b) => {
    const da = a.clone().sub(centroid);
    const db = b.clone().sub(centroid);
    return Math.atan2(da.dot(tangentV), da.dot(tangentU)) - Math.atan2(db.dot(tangentV), db.dot(tangentU));
  });

  if (computePolygonNormal(unique).dot(outwardNormal) < 0) {
    unique.reverse();
  }
  return unique;
}

function slicePolyhedron(
  faces: Polygon[],
  planePoint: THREE.Vector3,
  planeNormal: THREE.Vector3,
): [Polygon[], Polygon[]] {
  const n = planeNormal.clone().normalize();
  const posFaces: Polygon[] = [];
  const negFaces: Polygon[] = [];
  const capPointsPos: THREE.Vector3[] = [];
  const capPointsNeg: THREE.Vector3[] = [];

  for (const face of faces) {
    const posPoly = clipPolygonHalfSpace(face, planePoint, n, true, capPointsPos);
    if (posPoly.length >= 3) posFaces.push(posPoly);

    const negPoly = clipPolygonHalfSpace(face, planePoint, n, false, capPointsNeg);
    if (negPoly.length >= 3) negFaces.push(negPoly);
  }

  if (posFaces.length > 0 && capPointsPos.length >= 3) {
    const capPos = buildCapPolygon(capPointsPos, n.clone().negate());
    if (capPos.length >= 3) posFaces.push(capPos);
  }
  if (negFaces.length > 0 && capPointsNeg.length >= 3) {
    const capNeg = buildCapPolygon(capPointsNeg, n);
    if (capNeg.length >= 3) negFaces.push(capNeg);
  }

  return [posFaces, negFaces];
}

function createAsymmetricBasaltSpire(
  yBottom: number,
  yTop: number,
  baseRadius: number,
  topRadius: number,
  sides: number,
  seed: number,
): Polygon[] {
  const bottomRing: THREE.Vector3[] = [];
  const topRing: THREE.Vector3[] = [];
  const taper = topRadius / Math.max(baseRadius, 0.001);

  // Strictly convex asymmetric 7-sided cross-section with exact homothetic taper so every side quad is mathematically coplanar
  for (let i = 0; i < sides; i++) {
    const t = -(i / sides) * Math.PI * 2;
    const jitter = 0.93 + 0.09 * Math.sin(i * 2.1 + seed);
    const angle = t + Math.sin(i * 1.7 + seed) * 0.05;
    const rb = baseRadius * jitter;
    const rt = rb * taper;

    bottomRing.push(new THREE.Vector3(Math.cos(angle) * rb, yBottom, Math.sin(angle) * rb));
    topRing.push(new THREE.Vector3(Math.cos(angle) * rt, yTop, Math.sin(angle) * rt));
  }

  const faces: Polygon[] = [];
  faces.push([...bottomRing].reverse());
  faces.push([...topRing]);

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    faces.push([bottomRing[i], bottomRing[next], topRing[next], topRing[i]]);
  }

  // Dramatic angled brutalist summit shear plane scaled to column height
  const shearOffset = Math.min(0.52, (yTop - yBottom) * 0.14);
  const summitNormal = new THREE.Vector3(0.32, 0.92, -0.22).normalize();
  const [, shearedSpire] = slicePolyhedron(faces, new THREE.Vector3(0, yTop - shearOffset, 0), summitNormal);
  return shearedSpire.length >= 4 ? shearedSpire : faces;
}

function facesToGeometry(faces: Polygon[], shrinkTowardCentroid = 0.014): {
  geometry: THREE.BufferGeometry;
  centroid: THREE.Vector3;
} {
  const centroid = new THREE.Vector3();
  let vCount = 0;
  for (const face of faces) {
    for (const v of face) {
      centroid.add(v);
      vCount += 1;
    }
  }
  if (vCount > 0) centroid.divideScalar(vCount);

  const positions: number[] = [];
  const normals: number[] = [];
  const bevelWeights: number[] = [];

  for (const rawFace of faces) {
    const faceCenter = new THREE.Vector3();
    for (const v of rawFace) faceCenter.add(v);
    faceCenter.divideScalar(rawFace.length);

    // Guarantee outward CCW winding for every convex polyhedron face
    const face = [...rawFace];
    let faceNormal = computePolygonNormal(face);
    const outward = faceCenter.clone().sub(centroid);
    if (faceNormal.dot(outward) < 0) {
      face.reverse();
      faceNormal.negate();
    }

    const localCenter = faceCenter.clone().sub(centroid).multiplyScalar(1.0 - shrinkTowardCentroid);
    const outerRing = face.map((v) => v.clone().sub(centroid).multiplyScalar(1.0 - shrinkTowardCentroid));
    const insetRing = outerRing.map((v) => v.clone().lerp(localCenter, 0.042));

    // Inner flat polygon fan (outward CCW)
    for (let i = 1; i < insetRing.length - 1; i++) {
      const a = insetRing[0];
      const b = insetRing[i];
      const c = insetRing[i + 1];
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      normals.push(
        faceNormal.x, faceNormal.y, faceNormal.z,
        faceNormal.x, faceNormal.y, faceNormal.z,
        faceNormal.x, faceNormal.y, faceNormal.z,
      );
      bevelWeights.push(0, 0, 0);
    }

    // Beveled 45-degree perimeter rim (outward CCW)
    for (let i = 0; i < outerRing.length; i++) {
      const next = (i + 1) % outerRing.length;
      const o0 = outerRing[i];
      const o1 = outerRing[next];
      const in0 = insetRing[i];
      const in1 = insetRing[next];

      const edgeDir = o0.clone().add(o1).multiplyScalar(0.5).normalize();
      const chamferNormal = faceNormal.clone().multiplyScalar(0.72).addScaledVector(edgeDir, 0.28).normalize();

      positions.push(
        o0.x, o0.y, o0.z,
        o1.x, o1.y, o1.z,
        in1.x, in1.y, in1.z,
        o0.x, o0.y, o0.z,
        in1.x, in1.y, in1.z,
        in0.x, in0.y, in0.z,
      );
      for (let k = 0; k < 6; k++) {
        normals.push(chamferNormal.x, chamferNormal.y, chamferNormal.z);
        bevelWeights.push(1.0);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aBevel', new THREE.Float32BufferAttribute(bevelWeights, 1));
  geometry.computeBoundingSphere();
  return { geometry, centroid };
}

export class Monolith {
  readonly group = new THREE.Group();

  private readonly slabs: SlabEntry[] = [];
  private readonly obsidianMaterial: THREE.MeshStandardMaterial;
  private readonly veinsMaterial: THREE.ShaderMaterial;
  private readonly disposableGeometries: THREE.BufferGeometry[] = [];

  private readonly obsidianUniforms = {
    uFlashColor: { value: new THREE.Color('#9AA6BC') },
    uFlashIntensity: { value: 0 },
    uSpriteIntensity: { value: 0 },
    uCharge: { value: 0 },
    uDischarge: { value: 0 },
  };

  private readonly veinUniforms = {
    uTime: { value: 0 },
    uCharge: { value: 0 },
    uDischarge: { value: 0 },
    uInducedFlash: { value: 0 },
    uHeartline: { value: 0 },
    uHoverPulse: { value: 0 },
  };

  constructor() {
    this.obsidianMaterial = this.createObsidianMaterial();
    this.veinsMaterial = new THREE.ShaderMaterial({
      vertexShader: VEINS_VERT,
      fragmentShader: veinsFrag,
      uniforms: this.veinUniforms,
      side: THREE.FrontSide,
    });

    this.buildFracturedSpire();
    this.buildAuxiliaryPlinths();
  }

  private createObsidianMaterial(): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#090B0F'),
      metalness: 0.16,
      roughness: 0.38,
    });

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFlashColor = this.obsidianUniforms.uFlashColor;
      shader.uniforms.uFlashIntensity = this.obsidianUniforms.uFlashIntensity;
      shader.uniforms.uSpriteIntensity = this.obsidianUniforms.uSpriteIntensity;
      shader.uniforms.uCharge = this.obsidianUniforms.uCharge;
      shader.uniforms.uDischarge = this.obsidianUniforms.uDischarge;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          attribute float aBevel;
          varying vec3 vObsWorldPos;
          varying vec3 vObsWorldNormal;
          varying float vBevel;
          `,
        )
        .replace(
          '#include <worldpos_vertex>',
          /* glsl */ `
          #include <worldpos_vertex>
          vec4 obsWp = modelMatrix * vec4(transformed, 1.0);
          vObsWorldPos = obsWp.xyz;
          vObsWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
          vBevel = aBevel;
          `,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform vec3 uFlashColor;
          uniform float uFlashIntensity;
          uniform float uSpriteIntensity;
          uniform float uCharge;
          uniform float uDischarge;
          varying vec3 vObsWorldPos;
          varying vec3 vObsWorldNormal;
          varying float vBevel;

          float obsHash(vec3 p) {
            p = fract(p * 0.1031);
            p += dot(p, p.zyx + 31.32);
            return fract((p.x + p.y) * p.z);
          }

          float obsNoise(vec3 x) {
            vec3 i = floor(x);
            vec3 f = fract(x);
            f = f * f * (3.0 - 2.0 * f);
            float n000 = obsHash(i);
            float n100 = obsHash(i + vec3(1.0, 0.0, 0.0));
            float n010 = obsHash(i + vec3(0.0, 1.0, 0.0));
            float n110 = obsHash(i + vec3(1.0, 1.0, 0.0));
            float n001 = obsHash(i + vec3(0.0, 0.0, 1.0));
            float n101 = obsHash(i + vec3(1.0, 0.0, 1.0));
            float n011 = obsHash(i + vec3(0.0, 1.0, 1.0));
            float n111 = obsHash(i + vec3(1.0, 1.0, 1.0));
            return mix(
              mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
              mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
              f.z
            );
          }

          float volcanicPits(vec3 wp) {
            float n1 = obsNoise(wp * 2.8);
            float n2 = obsNoise(wp * 9.2 + vec3(11.3, 4.7, 8.1));
            float n3 = obsNoise(wp * 21.0 - vec3(2.9, 13.4, 5.2));
            return n1 * 0.5 + n2 * 0.34 + n3 * 0.16;
          }
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
          #include <roughnessmap_fragment>
          float vPit = volcanicPits(vObsWorldPos);
          // Volcanic basalt roughness [0.26..0.48] dropping to 0.20 wet lake spray below y = 1.8
          float basaltRough = mix(0.26, 0.48, vPit);
          float wetMask = 1.0 - smoothstep(0.15, 1.85, vObsWorldPos.y + (vPit - 0.5) * 0.35);
          roughnessFactor = mix(basaltRough, 0.20, wetMask);
          `,
        )
        .replace(
          '#include <dithering_fragment>',
          /* glsl */ `
          vec3 obsV = normalize(cameraPosition - vObsWorldPos);
          vec3 obsN = normalize(vObsWorldNormal);
          float fresnelRim = pow(1.0 - max(dot(obsN, obsV), 0.0), 3.6);
          float chamferCatch = vBevel * (0.22 + 0.78 * fresnelRim);

          // Cold ambient storm edge scatter (#3D4759 linear)
          vec3 coldRim = vec3(0.038, 0.049, 0.078);
          vec3 rimLight = coldRim * (fresnelRim * 0.36 + chamferCatch * 0.26);

          // Dynamic Catatumbo sheet flash + Red Sprite silhouette carving
          vec3 silverRim = vec3(0.24, 0.28, 0.36) * uFlashIntensity;
          vec3 crimsonRim = vec3(0.68, 0.016, 0.042) * uSpriteIntensity;
          rimLight += (silverRim + crimsonRim) * (fresnelRim * 0.85 + chamferCatch * 0.65);

          // Internal crimson bounce leaking onto chamfered fissure edges ONLY when charged/discharged
          float veinLeak = (uCharge * 0.62 + uDischarge * 1.25) * chamferCatch;
          rimLight += vec3(0.75, 0.015, 0.044) * veinLeak;

          // Wet lake spray specular sheen near waterline
          float wetBand = 1.0 - smoothstep(0.0, 1.8, vObsWorldPos.y);
          rimLight += (coldRim * 0.55 + silverRim * 0.35 + crimsonRim * 0.35) * fresnelRim * wetBand;

          gl_FragColor.rgb += rimLight;
          #include <dithering_fragment>
          `,
        );
    };

    material.customProgramCacheKey = () => 'nocturne-obsidian-v2';
    return material;
  }

  private buildFracturedSpire(): void {
    const baseSpire = createAsymmetricBasaltSpire(-2.0, 8.4, 1.42, 0.52, 7, 1.15);

    // Recessed Internal Faraday Core sitting 0.08 units strictly inside the tapered outer silhouette at all heights
    const coreSpire = createAsymmetricBasaltSpire(0.0, 8.05, 1.14, 0.44, 7, 1.15);
    const { geometry: coreGeo, centroid: coreCenter } = facesToGeometry(coreSpire, 0.0);
    const coreMesh = new THREE.Mesh(coreGeo, this.veinsMaterial);
    coreMesh.position.copy(coreCenter);
    this.group.add(coreMesh);
    this.disposableGeometries.push(coreGeo);

    // 4-stage tectonic slicing yielding 9 exact interlocking basalt slabs
    const [rightHalf, leftHalf] = slicePolyhedron(
      baseSpire,
      new THREE.Vector3(0.04, 3.6, 0.0),
      new THREE.Vector3(0.95, 0.12, 0.28),
    );

    const [rightUpper, rightLower] = slicePolyhedron(
      rightHalf,
      new THREE.Vector3(0.12, 2.35, 0.0),
      new THREE.Vector3(0.26, 0.91, 0.32),
    );
    const [leftUpper, leftLower] = slicePolyhedron(
      leftHalf,
      new THREE.Vector3(-0.12, 2.0, 0.0),
      new THREE.Vector3(-0.28, 0.90, 0.33),
    );

    const [rightTop, rightMid] = slicePolyhedron(
      rightUpper,
      new THREE.Vector3(0.08, 4.75, 0.0),
      new THREE.Vector3(-0.30, 0.89, -0.34),
    );
    const [leftTop, leftMid] = slicePolyhedron(
      leftUpper,
      new THREE.Vector3(-0.08, 4.45, 0.0),
      new THREE.Vector3(0.32, 0.88, -0.35),
    );

    const [rightMidFront, rightMidBack] = slicePolyhedron(
      rightMid,
      new THREE.Vector3(0.12, 3.45, 0.0),
      new THREE.Vector3(0.18, 0.32, 0.93),
    );
    const [leftMidFront, leftMidBack] = slicePolyhedron(
      leftMid,
      new THREE.Vector3(-0.12, 3.25, 0.0),
      new THREE.Vector3(-0.18, 0.34, 0.92),
    );
    const [rightCrown, rightShoulder] = slicePolyhedron(
      rightTop,
      new THREE.Vector3(0.04, 6.35, 0.0),
      new THREE.Vector3(0.34, 0.87, -0.36),
    );

    const rawSlabs = [
      leftLower,
      rightLower,
      leftMidFront,
      leftMidBack,
      rightMidFront,
      rightMidBack,
      leftTop,
      rightShoulder,
      rightCrown,
    ].filter((faces) => faces.length >= 4);

    rawSlabs.forEach((faces, index) => {
      const { geometry, centroid } = facesToGeometry(faces, 0.018);
      const mesh = new THREE.Mesh(geometry, this.obsidianMaterial);
      mesh.position.copy(centroid);
      this.group.add(mesh);
      this.disposableGeometries.push(geometry);

      const radial = new THREE.Vector3(centroid.x, 0, centroid.z);
      if (radial.lengthSq() < 0.01) {
        radial.set(Math.cos(index * 1.9), 0, Math.sin(index * 1.9));
      }
      radial.normalize();
      const verticalLift = THREE.MathUtils.clamp((centroid.y - 1.5) / 6.5, 0.08, 0.65);
      const fractureNormal = new THREE.Vector3(radial.x, verticalLift * 0.52, radial.z).normalize();

      this.slabs.push({
        mesh,
        restPosition: centroid.clone(),
        fractureNormal,
        phaseOffset: index * 0.68,
        displacement: 0,
        velocity: 0,
      });
    });
  }

  private buildAuxiliaryPlinths(): void {
    const plinthConfigs: Array<{ x: number; z: number; h: number; r: number; rotY: number; seed: number }> = [
      { x: -4.8, z: 3.1, h: 1.35, r: 0.48, rotY: 0.4, seed: 2.1 },
      { x: 5.4, z: 2.3, h: 0.92, r: 0.42, rotY: 1.7, seed: 3.4 },
      { x: -7.2, z: -4.6, h: 1.52, r: 0.58, rotY: 2.6, seed: 4.8 },
      { x: 8.6, z: -3.4, h: 1.08, r: 0.50, rotY: 0.9, seed: 6.2 },
      { x: 2.9, z: 6.8, h: 0.68, r: 0.38, rotY: 3.1, seed: 7.5 },
    ];

    for (const cfg of plinthConfigs) {
      const faces = createAsymmetricBasaltSpire(-1.4, cfg.h, cfg.r, cfg.r * 0.68, 6, cfg.seed);
      const { geometry, centroid } = facesToGeometry(faces, 0.0);
      const mesh = new THREE.Mesh(geometry, this.obsidianMaterial);
      mesh.position.set(cfg.x + centroid.x, centroid.y, cfg.z + centroid.z);
      mesh.rotation.y = cfg.rotY;
      this.group.add(mesh);
      this.disposableGeometries.push(geometry);
    }
  }

  update(storm: StormState, dt: number): void {
    const clampedDt = Math.min(dt, 0.05);

    this.obsidianUniforms.uFlashColor.value.copy(storm.flashColor);
    this.obsidianUniforms.uFlashIntensity.value = storm.flashIntensity;
    this.obsidianUniforms.uSpriteIntensity.value = storm.spriteIntensity;
    this.obsidianUniforms.uCharge.value = storm.charge;
    this.obsidianUniforms.uDischarge.value = storm.discharge;

    this.veinUniforms.uTime.value = storm.time;
    this.veinUniforms.uCharge.value = storm.charge;
    this.veinUniforms.uDischarge.value = storm.discharge;
    this.veinUniforms.uInducedFlash.value = storm.inducedFlash;
    this.veinUniforms.uHeartline.value = storm.heartline;
    this.veinUniforms.uHoverPulse.value = storm.hoverPulse;

    const energy = Math.min(1.0, storm.charge * 0.92 + storm.discharge * 0.45);
    const stiffness = 62.0;
    const damping = 15.6;

    for (const slab of this.slabs) {
      const levitateRipple = Math.sin(storm.time * 2.4 + slab.phaseOffset) * 0.012 * storm.charge;
      const targetDisp = energy > 0.01 ? 0.02 + energy * 0.14 + levitateRipple : 0.0;

      const accel = (targetDisp - slab.displacement) * stiffness - slab.velocity * damping;
      slab.velocity += accel * clampedDt;
      slab.displacement = Math.max(0, slab.displacement + slab.velocity * clampedDt);

      slab.mesh.position
        .copy(slab.restPosition)
        .addScaledVector(slab.fractureNormal, slab.displacement);
    }
  }

  dispose(): void {
    for (const geo of this.disposableGeometries) {
      geo.dispose();
    }
    this.obsidianMaterial.dispose();
    this.veinsMaterial.dispose();
  }
}
