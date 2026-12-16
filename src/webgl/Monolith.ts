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

interface TaggedFace {
  points: Polygon;
  isFissure: boolean;
}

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
  faces: TaggedFace[],
  planePoint: THREE.Vector3,
  planeNormal: THREE.Vector3,
  tagCapAsFissure = true,
): [TaggedFace[], TaggedFace[]] {
  const n = planeNormal.clone().normalize();
  const posFaces: TaggedFace[] = [];
  const negFaces: TaggedFace[] = [];
  const capPointsPos: THREE.Vector3[] = [];
  const capPointsNeg: THREE.Vector3[] = [];

  for (const face of faces) {
    const posPoly = clipPolygonHalfSpace(face.points, planePoint, n, true, capPointsPos);
    if (posPoly.length >= 3) posFaces.push({ points: posPoly, isFissure: face.isFissure });

    const negPoly = clipPolygonHalfSpace(face.points, planePoint, n, false, capPointsNeg);
    if (negPoly.length >= 3) negFaces.push({ points: negPoly, isFissure: face.isFissure });
  }

  if (posFaces.length > 0 && capPointsPos.length >= 3) {
    const capPos = buildCapPolygon(capPointsPos, n.clone().negate());
    if (capPos.length >= 3) posFaces.push({ points: capPos, isFissure: tagCapAsFissure });
  }
  if (negFaces.length > 0 && capPointsNeg.length >= 3) {
    const capNeg = buildCapPolygon(capPointsNeg, n);
    if (capNeg.length >= 3) negFaces.push({ points: capNeg, isFissure: tagCapAsFissure });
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
  steppedSummit = false,
): TaggedFace[] {
  const bottomRing: THREE.Vector3[] = [];
  const topRing: THREE.Vector3[] = [];
  const taper = topRadius / Math.max(baseRadius, 0.001);

  for (let i = 0; i < sides; i++) {
    const t = -(i / sides) * Math.PI * 2;
    const jitter = 0.89 + 0.14 * Math.sin(i * 2.35 + seed) + 0.05 * Math.cos(i * 3.7 - seed);
    const angle = t + Math.sin(i * 1.9 + seed) * 0.065;
    const rb = baseRadius * jitter;
    const rt = rb * taper;

    bottomRing.push(new THREE.Vector3(Math.cos(angle) * rb, yBottom, Math.sin(angle) * rb));
    topRing.push(new THREE.Vector3(Math.cos(angle) * rt, yTop, Math.sin(angle) * rt));
  }

  let faces: TaggedFace[] = [];
  faces.push({ points: [...bottomRing].reverse(), isFissure: false });
  faces.push({ points: [...topRing], isFissure: false });

  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    faces.push({
      points: [bottomRing[i], bottomRing[next], topRing[next], topRing[i]],
      isFissure: false,
    });
  }

  // Primary brutalist geological summit shear (exterior basalt cap, never a fissure wall)
  const shearOffset = Math.min(0.68, (yTop - yBottom) * 0.15);
  const summitNormal = new THREE.Vector3(0.38, 0.88, -0.26).normalize();
  const [, primarySheared] = slicePolyhedron(
    faces,
    new THREE.Vector3(0, yTop - shearOffset, 0),
    summitNormal,
    false,
  );
  if (primarySheared.length >= 4) {
    faces = primarySheared;
  }

  // Secondary Tepui counter-bevel shear for sculptural summit ridge asymmetry
  if (steppedSummit) {
    const counterNormal = new THREE.Vector3(-0.44, 0.84, 0.31).normalize();
    const [, counterSheared] = slicePolyhedron(
      faces,
      new THREE.Vector3(-0.18, yTop - shearOffset * 0.62, 0.08),
      counterNormal,
      false,
    );
    if (counterSheared.length >= 4) {
      faces = counterSheared;
    }
  }

  return faces;
}

function facesToGeometry(faces: TaggedFace[], shrinkTowardCentroid = 0.014): {
  geometry: THREE.BufferGeometry;
  centroid: THREE.Vector3;
} {
  const centroid = new THREE.Vector3();
  let vCount = 0;
  for (const face of faces) {
    for (const v of face.points) {
      centroid.add(v);
      vCount += 1;
    }
  }
  if (vCount > 0) centroid.divideScalar(vCount);

  const positions: number[] = [];
  const normals: number[] = [];
  const bevelWeights: number[] = [];
  const fissureWeights: number[] = [];

  for (const rawFace of faces) {
    const faceCenter = new THREE.Vector3();
    for (const v of rawFace.points) faceCenter.add(v);
    faceCenter.divideScalar(rawFace.points.length);

    const face = [...rawFace.points];
    const faceNormal = computePolygonNormal(face);
    const outward = faceCenter.clone().sub(centroid);
    if (faceNormal.dot(outward) < 0) {
      face.reverse();
      faceNormal.negate();
    }

    const fissureVal = rawFace.isFissure ? 1.0 : 0.0;
    const localCenter = faceCenter.clone().sub(centroid).multiplyScalar(1.0 - shrinkTowardCentroid);
    const outerRing = face.map((v) => v.clone().sub(centroid).multiplyScalar(1.0 - shrinkTowardCentroid));
    const insetRing = outerRing.map((v) => v.clone().lerp(localCenter, 0.032));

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
      fissureWeights.push(fissureVal, fissureVal, fissureVal);
    }

    // Subtle organic basalt bevel — softer normal tilt prevents harsh aliased specular lines
    for (let i = 0; i < outerRing.length; i++) {
      const next = (i + 1) % outerRing.length;
      const o0 = outerRing[i];
      const o1 = outerRing[next];
      const in0 = insetRing[i];
      const in1 = insetRing[next];

      const edgeDir = o0.clone().add(o1).multiplyScalar(0.5).normalize();
      const chamferNormal = faceNormal.clone().multiplyScalar(0.91).addScaledVector(edgeDir, 0.09).normalize();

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
        fissureWeights.push(fissureVal);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aBevel', new THREE.Float32BufferAttribute(bevelWeights, 1));
  geometry.setAttribute('aFissure', new THREE.Float32BufferAttribute(fissureWeights, 1));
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
    uSpriteAfterglow: { value: 0 },
    uCharge: { value: 0 },
    uDischarge: { value: 0 },
    uHeartline: { value: 0 },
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
      color: new THREE.Color('#141923'),
      metalness: 0.06,
      roughness: 0.52,
      envMapIntensity: 0.68,
    });

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFlashColor = this.obsidianUniforms.uFlashColor;
      shader.uniforms.uFlashIntensity = this.obsidianUniforms.uFlashIntensity;
      shader.uniforms.uSpriteIntensity = this.obsidianUniforms.uSpriteIntensity;
      shader.uniforms.uSpriteAfterglow = this.obsidianUniforms.uSpriteAfterglow;
      shader.uniforms.uCharge = this.obsidianUniforms.uCharge;
      shader.uniforms.uDischarge = this.obsidianUniforms.uDischarge;
      shader.uniforms.uHeartline = this.obsidianUniforms.uHeartline;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          attribute float aBevel;
          attribute float aFissure;
          varying vec3 vObsWorldPos;
          varying vec3 vObsWorldNormal;
          varying float vBevel;
          varying float vFissure;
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
          vFissure = aFissure;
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
          uniform float uSpriteAfterglow;
          uniform float uCharge;
          uniform float uDischarge;
          uniform float uHeartline;
          varying vec3 vObsWorldPos;
          varying vec3 vObsWorldNormal;
          varying float vBevel;
          varying float vFissure;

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

          // Multi-scale volcanic basalt + horizontal Tepui geological stratification
          float basaltHeight(vec3 wp) {
            float strataWarp = obsNoise(wp * vec3(1.1, 0.9, 1.1)) * 2.2;
            float strata = sin(wp.y * 4.4 + strataWarp) * 0.5 + 0.5;
            float macro = obsNoise(wp * vec3(2.1, 1.5, 2.1) + vec3(3.1, 0.0, 5.4));
            float pits = obsNoise(wp * 7.6 + vec3(11.3, 4.7, 8.1));
            float grain = obsNoise(wp * 19.5 - vec3(2.9, 13.4, 5.2));
            return strata * 0.24 + macro * 0.40 + pits * 0.24 + grain * 0.12;
          }

          // 4-tap tetrahedron finite-difference gradient for genuine basalt surface relief
          vec3 basaltGradient(vec3 p) {
            const float e = 0.022;
            vec2 k = vec2(1.0, -1.0);
            return (
              k.xyy * basaltHeight(p + k.xyy * e) +
              k.yyx * basaltHeight(p + k.yyx * e) +
              k.yxy * basaltHeight(p + k.yxy * e) +
              k.xxx * basaltHeight(p + k.xxx * e)
            ) / (4.0 * e);
          }
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
          #include <roughnessmap_fragment>
          float vBasalt = basaltHeight(vObsWorldPos);
          // Matte-to-satin volcanic basalt [0.44..0.68], damp obsidian [0.32..0.44] near lake spray (zero white chrome glare)
          float basaltRough = mix(0.44, 0.68, vBasalt);
          float wetMask = 1.0 - smoothstep(0.12, 2.1, vObsWorldPos.y + (vBasalt - 0.5) * 0.42);
          roughnessFactor = mix(basaltRough, mix(0.32, 0.44, vBasalt), wetMask);
          `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `
          #include <normal_fragment_maps>
          vec3 obsBaseN = normalize(vObsWorldNormal);
          vec3 obsGrad = basaltGradient(vObsWorldPos);
          vec3 obsTangentGrad = obsGrad - obsBaseN * dot(obsGrad, obsBaseN);
          // Stronger chiseled relief on exterior volcanic rock; slightly tighter grain on fractured interiors
          float bumpStrength = mix(0.18, 0.11, vFissure) * (1.0 - wetMask * 0.32);
          vec3 obsPerturbedWorldN = normalize(obsBaseN - obsTangentGrad * bumpStrength);
          normal = normalize((viewMatrix * vec4(obsPerturbedWorldN, 0.0)).xyz);
          `,
        )
        .replace(
          '#include <dithering_fragment>',
          /* glsl */ `
          vec3 obsV = normalize(cameraPosition - vObsWorldPos);
          vec3 obsN = obsPerturbedWorldN;
          float NdotV = max(dot(obsN, obsV), 0.0);
          float fresnelRim = pow(1.0 - NdotV, 3.2);

          // Subtle geological tonal variation + deep volcanic crevice AO on dormant fracture seams
          float internalEnergy = uCharge * 0.58 + uDischarge * 1.15 + uHeartline * 0.45;
          float fissureRegion = smoothstep(0.45, 0.92, vFissure);
          float creviceAO = mix(1.0, mix(0.26, 1.0, clamp(internalEnergy * 1.4, 0.0, 1.0)), fissureRegion);
          float strataTone = mix(0.84, 1.18, vBasalt);
          gl_FragColor.rgb *= strataTone * creviceAO;

          // Damp dormant bevel grazing highlights so uncharged seams read as dark volcanic chasms, never 1px white hairlines
          float dormantBevelAtten = mix(1.0, 0.32, vBevel * (1.0 - clamp(internalEnergy, 0.0, 1.0)));
          float exteriorMask = 1.0 - fissureRegion;

          // Grazing nocturnal skylight + subtle moonlit directional stone carving (zero wireframe edges)
          vec3 moonDir = normalize(vec3(-0.42, 0.64, -0.64));
          float moonWrap = max(dot(obsN, moonDir) * 0.6 + 0.4, 0.0);
          vec3 coldRim = vec3(0.024, 0.035, 0.060);
          vec3 rimLight = coldRim * (fresnelRim * 0.36 * dormantBevelAtten + moonWrap * 0.07) * exteriorMask;

          // Dynamic Catatumbo sheet flash (cold silver-slate) vs Red Sprite (deep crimson) stone grazing
          float spriteActive = max(uSpriteIntensity, uSpriteAfterglow * 0.65);
          vec3 silverRim = vec3(0.18, 0.23, 0.32) * uFlashIntensity * (1.0 - smoothstep(0.08, 0.55, spriteActive));
          vec3 crimsonRim = vec3(0.42, 0.008, 0.022) * spriteActive;
          rimLight += (silverRim + crimsonRim) * (fresnelRim * 0.56 * dormantBevelAtten + moonWrap * 0.15) * exteriorMask;

          // Strictly interior fracture walls catch deep molten crimson bounce from the internal Faraday core
          // Exterior basalt faces and ALL auxiliary plinths have vFissure == 0.0 -> ZERO outer TRON outlines
          float coreProx = smoothstep(1.55, 0.22, length(vObsWorldPos.xz));
          float fissureMask = smoothstep(0.5, 0.95, vFissure) * coreProx;
          float fissureBounce = internalEnergy * fissureMask * (0.35 + 0.65 * (1.0 - vBasalt * 0.45));
          rimLight += vec3(0.88, 0.012, 0.032) * fissureBounce;

          // Subtle damp lake spray sheen on lower exterior basalt near waterline
          float wetBand = (1.0 - smoothstep(0.0, 2.0, vObsWorldPos.y)) * exteriorMask;
          rimLight += (coldRim * 0.45 + silverRim * 0.26 + crimsonRim * 0.36) * fresnelRim * wetBand * dormantBevelAtten;

          gl_FragColor.rgb += rimLight;
          #include <dithering_fragment>
          `,
        );
    };

    material.customProgramCacheKey = () => 'nocturne-obsidian-v4';
    return material;
  }

  private buildFracturedSpire(): void {
    const baseSpire = createAsymmetricBasaltSpire(-2.0, 8.4, 1.44, 0.54, 8, 1.25, true);

    // Recessed internal Faraday core tucked strictly inside the outer silhouette
    const coreSpire = createAsymmetricBasaltSpire(0.0, 8.0, 1.15, 0.44, 8, 1.25, true);
    const { geometry: coreGeo, centroid: coreCenter } = facesToGeometry(coreSpire, 0.0);
    const coreMesh = new THREE.Mesh(coreGeo, this.veinsMaterial);
    coreMesh.position.copy(coreCenter);
    this.group.add(coreMesh);
    this.disposableGeometries.push(coreGeo);

    // Primary vertical tectonic cleavage aligned near-front so Act III crimson heartline reads clearly
    const [rightHalf, leftHalf] = slicePolyhedron(
      baseSpire,
      new THREE.Vector3(0.02, 3.6, 0.0),
      new THREE.Vector3(0.992, 0.075, 0.095),
      true,
    );

    const [rightUpper, rightLower] = slicePolyhedron(
      rightHalf,
      new THREE.Vector3(0.12, 2.35, 0.0),
      new THREE.Vector3(0.26, 0.91, 0.32),
      true,
    );
    const [leftUpper, leftLower] = slicePolyhedron(
      leftHalf,
      new THREE.Vector3(-0.12, 2.0, 0.0),
      new THREE.Vector3(-0.28, 0.90, 0.33),
      true,
    );

    const [rightTop, rightMid] = slicePolyhedron(
      rightUpper,
      new THREE.Vector3(0.08, 4.75, 0.0),
      new THREE.Vector3(-0.30, 0.89, -0.34),
      true,
    );
    const [leftTop, leftMid] = slicePolyhedron(
      leftUpper,
      new THREE.Vector3(-0.08, 4.45, 0.0),
      new THREE.Vector3(0.32, 0.88, -0.35),
      true,
    );

    const [rightMidFront, rightMidBack] = slicePolyhedron(
      rightMid,
      new THREE.Vector3(0.10, 3.45, -0.15),
      new THREE.Vector3(0.08, 0.12, 0.99),
      true,
    );
    const [leftMidFront, leftMidBack] = slicePolyhedron(
      leftMid,
      new THREE.Vector3(-0.10, 3.25, -0.12),
      new THREE.Vector3(-0.10, 0.14, 0.985),
      true,
    );
    const [rightCrown, rightShoulder] = slicePolyhedron(
      rightTop,
      new THREE.Vector3(0.04, 6.35, 0.0),
      new THREE.Vector3(0.34, 0.87, -0.36),
      true,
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
      const { geometry, centroid } = facesToGeometry(faces, 0.017);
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
      const faces = createAsymmetricBasaltSpire(-1.4, cfg.h, cfg.r, cfg.r * 0.68, 6, cfg.seed, false);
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
    this.obsidianUniforms.uSpriteAfterglow.value = storm.spriteAfterglow;
    this.obsidianUniforms.uCharge.value = storm.charge;
    this.obsidianUniforms.uDischarge.value = storm.discharge;
    this.obsidianUniforms.uHeartline.value = storm.heartline;

    this.veinUniforms.uTime.value = storm.time;
    this.veinUniforms.uCharge.value = storm.charge;
    this.veinUniforms.uDischarge.value = storm.discharge;
    this.veinUniforms.uInducedFlash.value = storm.inducedFlash;
    this.veinUniforms.uHeartline.value = storm.heartline;
    this.veinUniforms.uHoverPulse.value = storm.hoverPulse;

    const energy = Math.min(1.0, storm.charge * 0.92 + storm.discharge * 0.45);
    const heartGap = storm.heartline * 0.036;
    const stiffness = 62.0;
    const damping = 15.6;

    for (const slab of this.slabs) {
      const levitateRipple = Math.sin(storm.time * 2.4 + slab.phaseOffset) * 0.012 * storm.charge;
      const chargeDisp = energy > 0.01 ? 0.02 + energy * 0.14 + levitateRipple : 0.0;
      const targetDisp = Math.max(chargeDisp, heartGap);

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
