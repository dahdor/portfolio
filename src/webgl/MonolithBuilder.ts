import * as THREE from 'three';
import { fbm3, smoothstep, worleyFacet3 } from './noise3d';
import type { StencilSlot } from './StencilAtlas';
import { createStoneMaterial, type StoneMaterialUniforms } from './shaders/stonePBR.glsl';

interface CutPlane {
  normal: THREE.Vector3;
  offset: number;
}

const CUT_PLANES: CutPlane[] = [
  // Primary front honed architectural plane (bears recessed DAHDOR relief)
  { normal: new THREE.Vector3(0.10, 0.025, 0.994).normalize(), offset: 0.37 },
  // Sweeping upper-right architectural crown bevel (revealed by NOISE)
  { normal: new THREE.Vector3(0.78, 0.36, 0.51).normalize(), offset: 0.67 },
  // Tall faceted left flank (bears per-pixel gradina chisel flutes, revealed by HYPE)
  { normal: new THREE.Vector3(-0.91, 0.09, 0.405).normalize(), offset: 0.60 },
  // Canted brutalist crown table cut
  { normal: new THREE.Vector3(-0.16, 0.975, 0.15).normalize(), offset: 1.32 },
  // Right-rear architectural flank (revealed by EGO)
  { normal: new THREE.Vector3(0.92, 0.08, -0.38).normalize(), offset: 0.56 },
  // Clean rear planar back
  { normal: new THREE.Vector3(-0.12, 0.04, -0.992).normalize(), offset: 0.44 },
  // Left-rear chamfer
  { normal: new THREE.Vector3(-0.78, 0.12, -0.61).normalize(), offset: 0.58 },
];

export const MASON_LINE_NORMAL = new THREE.Vector3(-0.30, 0.953, 0.04).normalize();
export const MASON_LINE_OFFSET = -0.31;

export function splitSharpNormals(
  geometry: THREE.BufferGeometry,
  creaseDeg = 24,
  rawCreaseDeg?: number,
  transitionCreaseDeg?: number,
): THREE.BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const posAttr = nonIndexed.getAttribute('position') as THREE.BufferAttribute;
  const rawAttr = nonIndexed.getAttribute('aRawMask') as THREE.BufferAttribute | undefined;
  const count = posAttr.count;
  const triCount = count / 3;

  const faceNormals: THREE.Vector3[] = new Array(triCount);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();

  // Bucket vertices by quantized position so smooth adjacent faces average cleanly while sharp chamfers stay knife-edged.
  const buckets = new Map<string, number[]>();
  const keyOf = (idx: number): string => {
    const x = Math.round(posAttr.getX(idx) * 2000);
    const y = Math.round(posAttr.getY(idx) * 2000);
    const z = Math.round(posAttr.getZ(idx) * 2000);
    return `${x},${y},${z}`;
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;
    a.fromBufferAttribute(posAttr, i0);
    b.fromBufferAttribute(posAttr, i1);
    c.fromBufferAttribute(posAttr, i2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    const fn = new THREE.Vector3().crossVectors(ab, ac).normalize();
    faceNormals[t] = fn;

    for (const idx of [i0, i1, i2]) {
      const k = keyOf(idx);
      let list = buckets.get(k);
      if (!list) {
        list = [];
        buckets.set(k, list);
      }
      list.push(t);
    }
  }

  const honedCos = Math.cos(THREE.MathUtils.degToRad(creaseDeg));
  const rawCos = Math.cos(THREE.MathUtils.degToRad(rawCreaseDeg ?? creaseDeg));
  const transCos = Math.cos(THREE.MathUtils.degToRad(transitionCreaseDeg ?? creaseDeg));
  const normals = new Float32Array(count * 3);
  const accum = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const baseN = faceNormals[t];
    for (let v = 0; v < 3; v++) {
      const idx = t * 3 + v;
      const rawVal = rawAttr ? rawAttr.getX(idx) : 0;
      const cosThreshold =
        rawVal > 0.45 ? rawCos : rawVal > 0.02 ? transCos : honedCos;
      const neighbors = buckets.get(keyOf(idx))!;
      accum.set(0, 0, 0);
      for (let n = 0; n < neighbors.length; n++) {
        const fn = faceNormals[neighbors[n]];
        if (fn.dot(baseN) >= cosThreshold) {
          accum.add(fn);
        }
      }
      if (accum.lengthSq() < 1e-8) {
        accum.copy(baseN);
      } else {
        accum.normalize();
      }
      normals[idx * 3] = accum.x;
      normals[idx * 3 + 1] = accum.y;
      normals[idx * 3 + 2] = accum.z;
    }
  }

  nonIndexed.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return nonIndexed;
}

export interface MonolithResult {
  mesh: THREE.Mesh;
  uniforms: StoneMaterialUniforms;
  isRawBaseHit: (localPoint: THREE.Vector3) => boolean;
  dispose: () => void;
}

export function buildMonolith(
  stencilAtlas: THREE.Texture,
  dahdorSlot: StencilSlot,
  isMobile: boolean,
): MonolithResult {
  const detail = isMobile ? 20 : 32;
  const baseGeo = new THREE.IcosahedronGeometry(1, detail);
  const pos = baseGeo.getAttribute('position') as THREE.BufferAttribute;
  const vCount = pos.count;

  // Deduplicate sphere corners once so displacement & seam-belt relaxation stay 100% watertight
  const vertToUnique = new Int32Array(vCount);
  const uniqueMap = new Map<string, number>();
  const uniqueCoords: number[] = [];

  for (let i = 0; i < vCount; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
    let uid = uniqueMap.get(key);
    if (uid === undefined) {
      uid = uniqueCoords.length / 3;
      uniqueMap.set(key, uid);
      uniqueCoords.push(x, y, z);
    }
    vertToUnique[i] = uid;
  }

  const uCount = uniqueCoords.length / 3;
  const uPos = new Float32Array(uniqueCoords);
  const uRawMasks = new Float32Array(uCount);
  const uCavityAos = new Float32Array(uCount);

  const adjSets: Array<Set<number>> = Array.from({ length: uCount }, () => new Set<number>());
  for (let i = 0; i < vCount; i += 3) {
    const a = vertToUnique[i];
    const b = vertToUnique[i + 1];
    const c = vertToUnique[i + 2];
    adjSets[a].add(b).add(c);
    adjSets[b].add(a).add(c);
    adjSets[c].add(a).add(b);
  }

  const p = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const frontPlane = CUT_PLANES[0];

  // Orthonormal basis on front plane for fragment-space DAHDOR lapidary relief projection
  const frontRight = new THREE.Vector3(0, 1, 0).cross(frontPlane.normal).normalize();
  const frontUp = new THREE.Vector3().crossVectors(frontPlane.normal, frontRight).normalize();

  for (let u = 0; u < uCount; u++) {
    p.set(uPos[u * 3], uPos[u * 3 + 1], uPos[u * 3 + 2]);

    // Tall monumental Chillida/Noguchi architectural stele envelope
    p.x *= 0.78;
    p.y *= 1.54;
    p.z *= 0.64;

    // Restrained upward architectural taper
    const taper = 1 - Math.max(0, p.y) * 0.065;
    p.x *= taper;
    p.z *= taper;

    // Non finito fracture starts cleanly below the vermilion mason's line so zero straddling triangles flip along it
    const boundaryVal = p.y - 0.315 * p.x + 0.028 * fbm3(p.x * 2.3, p.y * 2.3, p.z * 2.3, 3);
    const rawMask = 1 - smoothstep(-0.58, -0.43, boundaryVal);
    uRawMasks[u] = rawMask;

    // Stage A: Two-pass architectural planar slicing with clean chamfer radius eliminates dihedral zipper beads
    const honedWeight = 1 - smoothstep(0.15, 0.85, rawMask) * 0.72;
    const k = 0.024;
    for (let pass = 0; pass < 2; pass++) {
      for (let c = 0; c < CUT_PLANES.length; c++) {
        const plane = CUT_PLANES[c];
        const d = p.dot(plane.normal) - plane.offset;
        if (d > -k) {
          const excess = Math.max(0, d + k);
          const push = d > k ? d : (excess * excess) / (4 * k);
          p.addScaledVector(plane.normal, -push * honedWeight);
        }
      }
    }

    // Clean architectural seating cut at the very bottom
    if (p.y < -1.36) {
      p.y = -1.36;
    }

    // Stage C: Cubic-onset crystalline basalt fracture cleavage strictly below the mason's line
    let cavityAo = 0.96;
    if (rawMask > 0.005) {
      const wf = worleyFacet3(p.x * 3.6 + 1.1, p.y * 3.2 - 0.8, p.z * 3.6 + 2.3);
      const cellEdge = 1 - Math.min(1, (wf.f2 - wf.f1) * 1.95);
      const sharpCrest = Math.pow(cellEdge, 1.65);
      const facetTilt = wf.planeProj * 0.115 + (wf.cellHash - 0.5) * 0.065;
      const strataStep = Math.floor(p.y * 6.5 + wf.cellHash * 1.6) / 6.5;
      const shelfEdge = (p.y - strataStep) * 0.16;
      const microFracture = fbm3(p.x * 6.8, p.y * 8.2, p.z * 6.8, 3) * 0.028;

      radial.set(p.x, p.y * 0.14, p.z).normalize();
      const dispWeight = rawMask * rawMask * rawMask;
      const disp = (sharpCrest * 0.095 + facetTilt + shelfEdge + microFracture - 0.025) * dispWeight;
      p.addScaledVector(radial, disp);

      if (p.y < -1.36) p.y = -1.36;

      const recess = Math.max(0, Math.min(1, 0.58 + sharpCrest * 0.38 + wf.planeProj * 0.22));
      const baseRawAo = 0.44 + 0.56 * recess;
      // Gently recess the narrow transition undercut below the red chalk line so overhead light never glares on it
      const seamBelt = smoothstep(0.02, 0.16, rawMask) * (1 - smoothstep(0.28, 0.52, rawMask));
      cavityAo = THREE.MathUtils.lerp(baseRawAo, 0.56, seamBelt * 0.65);
    } else {
      const seamProx = Math.abs(boundaryVal + 0.34);
      cavityAo = 0.88 + 0.12 * smoothstep(0.0, 0.15, seamProx);
    }
    uCavityAos[u] = cavityAo;

    uPos[u * 3] = p.x;
    uPos[u * 3 + 1] = p.y;
    uPos[u * 3 + 2] = p.z;
  }

  // Two passes of neighbor relaxation strictly across the narrow transition belt (0.02 < rawMask < 0.35)
  const smoothBuf = new Float32Array(uPos.length);
  for (let pass = 0; pass < 2; pass++) {
    smoothBuf.set(uPos);
    for (let u = 0; u < uCount; u++) {
      const rm = uRawMasks[u];
      if (rm <= 0.02 || rm >= 0.38) continue;
      const beltWeight =
        smoothstep(0.02, 0.12, rm) * (1 - smoothstep(0.24, 0.38, rm)) * 0.48;
      const neighbors = adjSets[u];
      if (neighbors.size === 0 || beltWeight <= 0.001) continue;
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (const n of neighbors) {
        ax += uPos[n * 3];
        ay += uPos[n * 3 + 1];
        az += uPos[n * 3 + 2];
      }
      const inv = 1 / neighbors.size;
      smoothBuf[u * 3] = THREE.MathUtils.lerp(uPos[u * 3], ax * inv, beltWeight);
      smoothBuf[u * 3 + 1] = THREE.MathUtils.lerp(uPos[u * 3 + 1], ay * inv, beltWeight);
      smoothBuf[u * 3 + 2] = THREE.MathUtils.lerp(uPos[u * 3 + 2], az * inv, beltWeight);
    }
    uPos.set(smoothBuf);
  }

  const rawMasks = new Float32Array(vCount);
  const chiselMasks = new Float32Array(vCount);
  const cavityAos = new Float32Array(vCount);

  for (let i = 0; i < vCount; i++) {
    const u = vertToUnique[i];
    pos.setXYZ(i, uPos[u * 3], uPos[u * 3 + 1], uPos[u * 3 + 2]);
    rawMasks[i] = uRawMasks[u];
    chiselMasks[i] = 0;
    cavityAos[i] = uCavityAos[u];
  }

  baseGeo.setAttribute('aRawMask', new THREE.BufferAttribute(rawMasks, 1));
  baseGeo.setAttribute('aChiselMask', new THREE.BufferAttribute(chiselMasks, 1));
  baseGeo.setAttribute('aCavityAo', new THREE.BufferAttribute(cavityAos, 1));

  // Crisp 24° honed faces, smooth 40° transition belt, and razor-sharp 18° crystalline basalt facets
  const sharpGeo = splitSharpNormals(baseGeo, 24, 18, 40);
  baseGeo.dispose();

  // Analytical smooth-max cut-plane normals on the honed stele eliminate icosahedron chamfer knuckles completely
  const sPos = sharpGeo.getAttribute('position') as THREE.BufferAttribute;
  const sNorm = sharpGeo.getAttribute('normal') as THREE.BufferAttribute;
  const sRaw = sharpGeo.getAttribute('aRawMask') as THREE.BufferAttribute;
  const meshN = new THREE.Vector3();
  const analyticN = new THREE.Vector3();

  for (let i = 0; i < sPos.count; i++) {
    const rm = sRaw.getX(i);
    if (rm >= 0.36) continue;

    p.fromBufferAttribute(sPos, i);
    let maxD = -1e9;
    for (let c = 0; c < CUT_PLANES.length; c++) {
      const d = p.dot(CUT_PLANES[c].normal) - CUT_PLANES[c].offset;
      if (d > maxD) maxD = d;
    }

    const cutInfluence = smoothstep(-0.045, -0.005, maxD);
    const honedFade = 1 - smoothstep(0.05, 0.36, rm);
    const blend = cutInfluence * honedFade;
    if (blend <= 0.001) continue;

    let wx = 0;
    let wy = 0;
    let wz = 0;
    for (let c = 0; c < CUT_PLANES.length; c++) {
      const plane = CUT_PLANES[c];
      const d = p.dot(plane.normal) - plane.offset;
      const w = Math.exp(Math.max(-28, (d - maxD) * 44));
      wx += plane.normal.x * w;
      wy += plane.normal.y * w;
      wz += plane.normal.z * w;
    }
    analyticN.set(wx, wy, wz).normalize();
    meshN.fromBufferAttribute(sNorm, i);
    meshN.lerp(analyticN, blend).normalize();
    sNorm.setXYZ(i, meshN.x, meshN.y, meshN.z);
  }
  sNorm.needsUpdate = true;

  const stencilCenter = frontPlane.normal
    .clone()
    .multiplyScalar(frontPlane.offset)
    .addScaledVector(frontUp, 0.30)
    .addScaledVector(frontRight, -0.01);

  const { material, uniforms } = createStoneMaterial({
    baseColor: '#22211F',
    veinColor: '#5E5A53',
    dustColor: '#4A4640',
    cutPlaneNormal: MASON_LINE_NORMAL,
    cutPlaneOffset: MASON_LINE_OFFSET,
    lineBaseOpacity: 0.92,
    stencilAtlas,
    stencilStrength: 2.35,
    stencilProjection: {
      planeNormal: frontPlane.normal,
      planeOffset: frontPlane.offset,
      planeTolerance: 0.055,
      center: stencilCenter,
      right: frontRight,
      up: frontUp,
      width: 0.72,
      height: 0.19,
      slot: dahdorSlot,
    },
    honedRoughness: 0.56,
    rawRoughness: 0.95,
    veinStrength: 0.095,
    isBasalt: true,
    metalness: 0.01,
    envMapIntensity: 0.42,
  });

  const mesh = new THREE.Mesh(sharpGeo, material);
  mesh.name = 'monolith-core';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.set(0, -0.2, 0);

  const isRawBaseHit = (localPoint: THREE.Vector3): boolean => {
    const boundaryVal =
      localPoint.y -
      0.315 * localPoint.x +
      0.042 * fbm3(localPoint.x * 2.3, localPoint.y * 2.3, localPoint.z * 2.3, 3);
    return boundaryVal < -0.33;
  };

  return {
    mesh,
    uniforms,
    isRawBaseHit,
    dispose: () => {
      sharpGeo.dispose();
      material.dispose();
    },
  };
}
