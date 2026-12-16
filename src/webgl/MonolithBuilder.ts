import * as THREE from 'three';
import { fbm3, smoothstep, worley3 } from './noise3d';
import type { StencilSlot } from './StencilAtlas';
import { createStoneMaterial, type StoneMaterialUniforms } from './shaders/stonePBR.glsl';

interface CutPlane {
  normal: THREE.Vector3;
  offset: number;
}

const CUT_PLANES: CutPlane[] = [
  // Primary front honed architectural plane (bears recessed DAHDOR relief)
  { normal: new THREE.Vector3(0.16, 0.04, 0.986).normalize(), offset: 0.41 },
  // Sweeping upper-right crown chamfer (revealed by NOISE)
  { normal: new THREE.Vector3(0.76, 0.52, 0.39).normalize(), offset: 0.72 },
  // Tall faceted left flank (bears gradina chisel flutes, revealed by HYPE)
  { normal: new THREE.Vector3(-0.88, 0.11, 0.46).normalize(), offset: 0.51 },
  // Sharp asymmetrical diagonal apex cut
  { normal: new THREE.Vector3(-0.24, 0.94, 0.24).normalize(), offset: 1.18 },
  // Rear-right architectural bevel (revealed by EGO)
  { normal: new THREE.Vector3(0.74, 0.16, -0.65).normalize(), offset: 0.56 },
  // Clean rear planar back
  { normal: new THREE.Vector3(-0.14, 0.04, -0.99).normalize(), offset: 0.48 },
  // Left-rear chamfer
  { normal: new THREE.Vector3(-0.78, 0.15, -0.61).normalize(), offset: 0.56 },
];

export const MASON_LINE_NORMAL = new THREE.Vector3(-0.34, 0.94, 0.04).normalize();
export const MASON_LINE_OFFSET = -0.34;

export function splitSharpNormals(geometry: THREE.BufferGeometry, creaseDeg = 34): THREE.BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const posAttr = nonIndexed.getAttribute('position') as THREE.BufferAttribute;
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

  const cosThreshold = Math.cos(THREE.MathUtils.degToRad(creaseDeg));
  const normals = new Float32Array(count * 3);
  const accum = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const baseN = faceNormals[t];
    for (let v = 0; v < 3; v++) {
      const idx = t * 3 + v;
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
  // IcosahedronGeometry(1, detail) produces 20 * (detail + 1)^2 triangles:
  // detail 26 => 14,580 tris desktop, detail 15 => 5,120 tris mobile.
  const detail = isMobile ? 15 : 26;
  const baseGeo = new THREE.IcosahedronGeometry(1, detail);
  const pos = baseGeo.getAttribute('position') as THREE.BufferAttribute;
  const vCount = pos.count;

  const rawMasks = new Float32Array(vCount);
  const chiselMasks = new Float32Array(vCount);
  const cavityAos = new Float32Array(vCount);
  const stencilMasks = new Float32Array(vCount);
  const uvs = new Float32Array(vCount * 2);

  const p = new THREE.Vector3();
  const frontPlane = CUT_PLANES[0];
  const flutePlane = CUT_PLANES[2];

  // Orthonormal basis on front plane for razor-clean DAHDOR lapidary relief projection
  const frontRight = new THREE.Vector3(0, 1, 0).cross(frontPlane.normal).normalize();
  const frontUp = new THREE.Vector3().crossVectors(frontPlane.normal, frontRight).normalize();

  for (let i = 0; i < vCount; i++) {
    p.fromBufferAttribute(pos, i);

    // Tall asymmetrical stele envelope (~1.55 x 2.75 x 1.25)
    p.x *= 0.84;
    p.y *= 1.44;
    p.z *= 0.68;

    // Gentle upward sculptural taper
    const taper = 1 - Math.max(0, p.y) * 0.085;
    p.x *= taper;
    p.z *= taper;

    // Non finito boundary: upper two-thirds honed, lower-right shoulder & base raw quarry stone
    const boundaryVal = p.y - 0.36 * p.x + 0.14 * fbm3(p.x * 2.1, p.y * 2.1, p.z * 2.1, 3);
    const rawMask = 1 - smoothstep(-0.56, -0.18, boundaryVal);
    rawMasks[i] = rawMask;

    // Stage A: Architectural half-space planar slicing (strongest on honed region)
    const honedWeight = 1 - rawMask * 0.78;
    const k = 0.016;
    for (let c = 0; c < CUT_PLANES.length; c++) {
      const plane = CUT_PLANES[c];
      const d = p.dot(plane.normal) - plane.offset;
      if (d > -k) {
        const excess = Math.max(0, d + k);
        const push = d > k ? d : (excess * excess) / (4 * k);
        p.addScaledVector(plane.normal, -push * honedWeight);
      }
    }

    // Clean architectural seating cut at the very bottom
    if (p.y < -1.36) {
      p.y = -1.36;
    }

    // Stage B: Gradina toothed-chisel fluting on the tall left flank & upper-left shoulder
    const distToFlute = Math.abs(p.dot(flutePlane.normal) - flutePlane.offset);
    let chiselMask = 0;
    if (distToFlute < 0.075 && rawMask < 0.45 && p.y > -0.35 && p.y < 1.06) {
      chiselMask = (1 - smoothstep(0.015, 0.075, distToFlute)) * (1 - rawMask);
      const fluteCoord = p.y * 28.0 + p.z * 9.0 + fbm3(p.x * 3.5, p.y * 3.5, p.z * 3.5, 2) * 1.1;
      const groove = (Math.sin(fluteCoord) * 0.7 + Math.sin(fluteCoord * 2.0) * 0.22) * 0.022;
      p.addScaledVector(flutePlane.normal, groove * chiselMask);
    }
    chiselMasks[i] = chiselMask;

    // Stage C: Raw quarry volcanic basalt cleavage on the unfinished lower-right & base
    let cavityAo = 0.94;
    if (rawMask > 0.005) {
      const w = worley3(p.x * 3.8 + 1.3, p.y * 3.4 - 0.7, p.z * 3.8 + 2.1);
      const ridge = Math.min(1, (w.f2 - w.f1) * 1.65);
      const ledge = fbm3(p.x * 5.2, p.y * 7.8, p.z * 5.2, 4);
      const chiselFurrow = Math.sin(p.x * 22.0 + p.y * 14.0) * 0.018;
      const radial = new THREE.Vector3(p.x, p.y * 0.25, p.z).normalize();
      const disp = (ridge * 0.145 + ledge * 0.068 + chiselFurrow - 0.04) * rawMask;
      p.addScaledVector(radial, disp);

      // Keep plinth seating flat
      if (p.y < -1.36) p.y = -1.36;
      cavityAo = 0.56 + 0.44 * smoothstep(0.04, 0.55, ridge);
    } else {
      // Subtle darkening right near the raw/honed mason transition
      const seamProx = Math.abs(boundaryVal + 0.34);
      cavityAo = 0.88 + 0.12 * smoothstep(0.0, 0.16, seamProx);
    }
    cavityAos[i] = cavityAo;

    // Planar UV projection for recessed DAHDOR relief strictly on the upper-mid front honed face
    const distToFront = Math.abs(p.dot(frontPlane.normal) - frontPlane.offset);
    const localU = p.dot(frontRight);
    const localV = p.dot(frontUp);
    const uNorm = (localU + 0.44) / 0.88;
    const vNorm = (localV - 0.14) / 0.3;

    if (
      distToFront < 0.04 &&
      rawMask < 0.15 &&
      uNorm >= 0 &&
      uNorm <= 1 &&
      vNorm >= 0 &&
      vNorm <= 1
    ) {
      const edgeFade =
        smoothstep(0, 0.06, uNorm) *
        (1 - smoothstep(0.94, 1, uNorm)) *
        smoothstep(0, 0.1, vNorm) *
        (1 - smoothstep(0.9, 1, vNorm));
      stencilMasks[i] = edgeFade;
      uvs[i * 2] = THREE.MathUtils.lerp(dahdorSlot.uMin, dahdorSlot.uMax, uNorm);
      uvs[i * 2 + 1] = THREE.MathUtils.lerp(dahdorSlot.vMin, dahdorSlot.vMax, vNorm);
    } else {
      stencilMasks[i] = 0;
      uvs[i * 2] = 0;
      uvs[i * 2 + 1] = 0;
    }

    pos.setXYZ(i, p.x, p.y, p.z);
  }

  baseGeo.setAttribute('aRawMask', new THREE.BufferAttribute(rawMasks, 1));
  baseGeo.setAttribute('aChiselMask', new THREE.BufferAttribute(chiselMasks, 1));
  baseGeo.setAttribute('aCavityAo', new THREE.BufferAttribute(cavityAos, 1));
  baseGeo.setAttribute('aStencilMask', new THREE.BufferAttribute(stencilMasks, 1));
  baseGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

  const sharpGeo = splitSharpNormals(baseGeo, 34);
  baseGeo.dispose();

  const { material, uniforms } = createStoneMaterial({
    baseColor: '#1E1D1B',
    veinColor: '#A9A296',
    dustColor: '#4E4A44',
    cutPlaneNormal: MASON_LINE_NORMAL,
    cutPlaneOffset: MASON_LINE_OFFSET,
    lineBaseOpacity: 0.96,
    stencilAtlas,
    stencilStrength: 2.35,
    honedRoughness: 0.36,
    rawRoughness: 0.93,
    veinStrength: 0.26,
    isBasalt: true,
    metalness: 0.06,
    envMapIntensity: 0.78,
  });

  const mesh = new THREE.Mesh(sharpGeo, material);
  mesh.name = 'monolith-core';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.set(0, -0.2, 0);

  const isRawBaseHit = (localPoint: THREE.Vector3): boolean => {
    const boundaryVal =
      localPoint.y -
      0.36 * localPoint.x +
      0.14 * fbm3(localPoint.x * 2.1, localPoint.y * 2.1, localPoint.z * 2.1, 3);
    return boundaryVal < -0.26;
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
