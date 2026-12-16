import * as THREE from 'three';

export const LATTICE_PITCH = 0.2;
export const HALF_INDICES_MIN = -13;
export const HALF_INDICES_MAX = 12;
export const FOOTPRINT_MAX_SQ = 664;

export const Y_FLOOR = 0.0;
export const Y_CENTER = 3.25;
export const R_OUTER = 2.58;
export const R_CORE = 1.48;
export const Y_CEIL = 7.4;
export const D_CM = Y_CEIL - Y_CENTER;

export const ROD_RADIUS = 0.0125;
export const FILAMENT_RADIUS = 0.00145;
export const ROD_COUNT_EXPECTED = 524;

export interface RodLattice {
  readonly count: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly rXZ: Float32Array;
  readonly length: Float32Array;
  readonly yTop: Float32Array;
  readonly yBot: Float32Array;
  readonly filLength: Float32Array;
  readonly styleId: Float32Array;
  readonly rodData: Float32Array;
  readonly neighbors: Int16Array;
}

export function buildRodLattice(): RodLattice {
  const entries: Array<{
    ix: number;
    iz: number;
    x: number;
    z: number;
    rXZ: number;
    length: number;
    yTop: number;
    yBot: number;
    filLength: number;
    styleId: number;
  }> = [];

  const gridToIndex = new Map<string, number>();

  for (let ix = HALF_INDICES_MIN; ix <= HALF_INDICES_MAX; ix++) {
    const a = 2 * ix + 1;
    const a2 = a * a;
    for (let iz = HALF_INDICES_MIN; iz <= HALF_INDICES_MAX; iz++) {
      const b = 2 * iz + 1;
      if (a2 + b * b > FOOTPRINT_MAX_SQ) continue;

      const x = (ix + 0.5) * LATTICE_PITCH;
      const z = (iz + 0.5) * LATTICE_PITCH;
      const rXZ = Math.hypot(x, z);
      const length = 2 * Math.sqrt(Math.max(0, R_OUTER * R_OUTER - rXZ * rXZ));
      const yTop = Y_CENTER + length * 0.5;
      const yBot = Y_CENTER - length * 0.5;
      const filLength = Y_CEIL - yTop;

      const isPorcelain = (((ix + iz) % 3) + 3) % 3 === 0 ? 1 : 0;
      const isChroma = rXZ > 0.65 && rXZ < 2.55 && (ix & 1) === 0 ? 2 : 0;
      const styleId = isPorcelain + isChroma;

      const idx = entries.length;
      gridToIndex.set(`${ix},${iz}`, idx);
      entries.push({ ix, iz, x, z, rXZ, length, yTop, yBot, filLength, styleId });
    }
  }

  const count = entries.length;
  const x = new Float32Array(count);
  const z = new Float32Array(count);
  const rXZ = new Float32Array(count);
  const length = new Float32Array(count);
  const yTop = new Float32Array(count);
  const yBot = new Float32Array(count);
  const filLength = new Float32Array(count);
  const styleId = new Float32Array(count);
  const rodData = new Float32Array(count * 4);
  const neighbors = new Int16Array(count * 4);

  for (let i = 0; i < count; i++) {
    const e = entries[i];
    x[i] = e.x;
    z[i] = e.z;
    rXZ[i] = e.rXZ;
    length[i] = e.length;
    yTop[i] = e.yTop;
    yBot[i] = e.yBot;
    filLength[i] = e.filLength;
    styleId[i] = e.styleId;

    const o4 = i * 4;
    rodData[o4] = e.x;
    rodData[o4 + 1] = e.z;
    rodData[o4 + 2] = e.length;
    rodData[o4 + 3] = e.styleId;

    neighbors[o4] = gridToIndex.get(`${e.ix + 1},${e.iz}`) ?? -1;
    neighbors[o4 + 1] = gridToIndex.get(`${e.ix - 1},${e.iz}`) ?? -1;
    neighbors[o4 + 2] = gridToIndex.get(`${e.ix},${e.iz + 1}`) ?? -1;
    neighbors[o4 + 3] = gridToIndex.get(`${e.ix},${e.iz - 1}`) ?? -1;
  }

  return {
    count,
    x,
    z,
    rXZ,
    length,
    yTop,
    yBot,
    filLength,
    styleId,
    rodData,
    neighbors,
  };
}

/**
 * Precision-turned chamfered aluminum rod (unit height y in [-0.5, +0.5], 14 radial segments,
 * 112 exact triangles) with split sharp normals for flat caps, 45° beveled tips, and cylindrical shaft.
 */
export function createTurnedRodGeometry(radialSegments = 14): THREE.BufferGeometry {
  const rShaft = ROD_RADIUS;
  const rCap = ROD_RADIUS - 0.003;
  const yChamfer = 0.5 - 0.0028;
  const invSqrt2 = Math.SQRT1_2;

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const cosA = new Float32Array(radialSegments + 1);
  const sinA = new Float32Array(radialSegments + 1);
  for (let s = 0; s <= radialSegments; s++) {
    const a = (s / radialSegments) * Math.PI * 2;
    cosA[s] = Math.cos(a);
    sinA[s] = Math.sin(a);
  }

  const pushVertex = (px: number, py: number, pz: number, nx: number, ny: number, nz: number) => {
    const idx = positions.length / 3;
    positions.push(px, py, pz);
    normals.push(nx, ny, nz);
    return idx;
  };

  const addBand = (
    r0: number,
    y0: number,
    ny0: number,
    nr0: number,
    r1: number,
    y1: number,
    ny1: number,
    nr1: number,
  ) => {
    const base = positions.length / 3;
    for (let s = 0; s <= radialSegments; s++) {
      const c = cosA[s];
      const si = sinA[s];
      pushVertex(r0 * c, y0, r0 * si, nr0 * c, ny0, nr0 * si);
      pushVertex(r1 * c, y1, r1 * si, nr1 * c, ny1, nr1 * si);
    }
    for (let s = 0; s < radialSegments; s++) {
      const i0 = base + s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i1, i2);
      indices.push(i2, i1, i3);
    }
  };

  // Bottom chamfer: y = -0.5 -> -yChamfer
  addBand(rCap, -0.5, -invSqrt2, invSqrt2, rShaft, -yChamfer, -invSqrt2, invSqrt2);
  // Main cylindrical shaft: y = -yChamfer -> +yChamfer
  addBand(rShaft, -yChamfer, 0, 1, rShaft, yChamfer, 0, 1);
  // Top chamfer: y = +yChamfer -> +0.5
  addBand(rShaft, yChamfer, invSqrt2, invSqrt2, rCap, 0.5, invSqrt2, invSqrt2);

  // Bottom cap (normal -Y)
  const botCenter = pushVertex(0, -0.5, 0, 0, -1, 0);
  const botRingBase = positions.length / 3;
  for (let s = 0; s <= radialSegments; s++) {
    pushVertex(rCap * cosA[s], -0.5, rCap * sinA[s], 0, -1, 0);
  }
  for (let s = 0; s < radialSegments; s++) {
    indices.push(botCenter, botRingBase + s, botRingBase + s + 1);
  }

  // Top cap (normal +Y)
  const topCenter = pushVertex(0, 0.5, 0, 0, 1, 0);
  const topRingBase = positions.length / 3;
  for (let s = 0; s <= radialSegments; s++) {
    pushVertex(rCap * cosA[s], 0.5, rCap * sinA[s], 0, 1, 0);
  }
  for (let s = 0; s < radialSegments; s++) {
    indices.push(topCenter, topRingBase + s + 1, topRingBase + s);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

export function createFilamentGeometry(): THREE.CylinderGeometry {
  return new THREE.CylinderGeometry(FILAMENT_RADIUS, FILAMENT_RADIUS, 1.0, 6, 1, true);
}
