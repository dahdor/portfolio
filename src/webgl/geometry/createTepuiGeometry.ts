import { BufferAttribute, BufferGeometry } from 'three';
import {
  CLIFF_BAND_WIDTH,
  CLIFF_BASE_Y,
  fbm2D,
  polygonSDF2D,
  ridgedNoise2D,
  sampleTepuiFull,
  sampleTepuiNormal,
  tepuiPlanformSDF,
} from './heightfield';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function createRoraimaGeometry(segments: number): BufferGeometry {
  const vertsPerSide = segments + 1;
  const vertexCount = vertsPerSide * vertsPerSide;

  // Nonlinear axis warp packs higher resolution across Roraima's prow & summit while extending
  // the buried lower talus skirt out to ±54 units so wide mobile angles never expose a mesh edge.
  const warpAxis = (u: number, center: number, innerHalf: number, outerHalf: number): number => {
    const s = u * 2 - 1;
    const absS = Math.abs(s);
    const extra = absS > 0.72 ? Math.pow((absS - 0.72) / 0.28, 2.2) * (outerHalf - innerHalf) : 0;
    return center + Math.sign(s) * (absS * innerHalf + extra);
  };

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const slopes = new Float32Array(vertexCount);
  const rims = new Float32Array(vertexCount);
  const cracks = new Float32Array(vertexCount);

  const gradEps = 0.25;
  const cliffMid = CLIFF_BAND_WIDTH * 0.5;
  const relaxRange = 5.2;

  for (let iz = 0; iz <= segments; iz++) {
    const vz = iz / segments;
    const baseZ = warpAxis(vz, -4, 24, 54);

    for (let ix = 0; ix <= segments; ix++) {
      const vx = ix / segments;
      const baseX = warpAxis(vx, 0, 24, 54);
      const idx = iz * vertsPerSide + ix;

      // 1-pass deterministic perimeter relaxation pulls vertices smoothly toward the cliff face,
      // doubling geometric resolution along sheer walls and cornice rim without folding triangles.
      let x = baseX;
      let z = baseZ;
      if (ix > 1 && ix < segments - 1 && iz > 1 && iz < segments - 1) {
        const d0 = tepuiPlanformSDF(baseX, baseZ);
        const offset = d0 - cliffMid;
        const absOff = Math.abs(offset);
        if (absOff < relaxRange && absOff > 0.05) {
          const gx = tepuiPlanformSDF(baseX + gradEps, baseZ) - tepuiPlanformSDF(baseX - gradEps, baseZ);
          const gz = tepuiPlanformSDF(baseX, baseZ + gradEps) - tepuiPlanformSDF(baseX, baseZ - gradEps);
          const gLen = Math.hypot(gx, gz);
          if (gLen > 1e-4) {
            const bell = Math.sin((absOff / relaxRange) * Math.PI);
            const pull = Math.sign(offset) * bell * 0.44;
            x -= (gx / gLen) * pull;
            z -= (gz / gLen) * pull;
          }
        }
      }

      const sample = sampleTepuiFull(x, z);
      const normalEps = sample.sdf > -0.6 && sample.sdf < CLIFF_BAND_WIDTH + 0.6 ? 0.14 : 0.08;
      const [nx, ny, nz] = sampleTepuiNormal(x, z, normalEps);

      // Sink far skirt smoothly beneath the cloud deck so no hard terrain boundary ever appears.
      const radialFromCenter = Math.hypot(x, z + 4);
      const skirtDrop = smoothstep(28, 48, radialFromCenter) * 3.5;

      const p3 = idx * 3;
      positions[p3] = x;
      positions[p3 + 1] = sample.height - skirtDrop;
      positions[p3 + 2] = z;

      normals[p3] = nx;
      normals[p3 + 1] = ny;
      normals[p3 + 2] = nz;

      slopes[idx] = 1 - Math.max(0, Math.min(1, ny));
      rims[idx] = sample.rim;
      cracks[idx] = sample.crack;
    }
  }

  const indexCount = segments * segments * 6;
  const indices = new Uint32Array(indexCount);
  let ptr = 0;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * vertsPerSide + ix;
      const b = a + 1;
      const c = a + vertsPerSide;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('aSlope', new BufferAttribute(slopes, 1));
  geometry.setAttribute('aRim', new BufferAttribute(rims, 1));
  geometry.setAttribute('aCrack', new BufferAttribute(cracks, 1));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();

  return geometry;
}

interface DistantMesaSpec {
  centerX: number;
  centerZ: number;
  baseY: number;
  summitHeight: number;
  scaleX: number;
  scaleZ: number;
  rotation: number;
  seedOffset: number;
}

const DISTANT_MESA_POLYGON: ReadonlyArray<readonly [number, number]> = [
  [0.12, 1.04],
  [0.86, 0.56],
  [1.02, -0.18],
  [0.74, -0.82],
  [0.08, -1.04],
  [-0.78, -0.76],
  [-1.0, -0.08],
  [-0.68, 0.72],
];

const DISTANT_MESAS: ReadonlyArray<DistantMesaSpec> = [
  // Kukenán-tepui silhouette flanking left horizon in Act 1
  {
    centerX: -92,
    centerZ: -46,
    baseY: -0.4,
    summitHeight: 9.2,
    scaleX: 21.0,
    scaleZ: 14.5,
    rotation: 0.36,
    seedOffset: 11.3,
  },
  // Yuruaní-tepui faint silhouette far right-back in Act 1
  {
    centerX: -12,
    centerZ: -116,
    baseY: -0.9,
    summitHeight: 8.6,
    scaleX: 16.5,
    scaleZ: 12.0,
    rotation: -0.52,
    seedOffset: 27.9,
  },
  // Far left outer-third Kukenán-tepui flanking Act 3 summit vista (clear of center wordmark)
  {
    centerX: -36,
    centerZ: 126,
    baseY: -0.9,
    summitHeight: 9.1,
    scaleX: 20.5,
    scaleZ: 13.5,
    rotation: 0.24,
    seedOffset: 43.1,
  },
  // Far right outer-third mist-veiled mesa anchoring Act 3 horizon asymmetrically
  {
    centerX: 94,
    centerZ: 114,
    baseY: -1.1,
    summitHeight: 8.4,
    scaleX: 17.5,
    scaleZ: 12.0,
    rotation: -0.38,
    seedOffset: 61.7,
  },
];

function sampleDistantMesa(lx: number, lz: number, spec: DistantMesaSpec): { h: number; rim: number } {
  const c = Math.cos(spec.rotation);
  const s = Math.sin(spec.rotation);
  const rx = (lx * c - lz * s) / spec.scaleX;
  const rz = (lx * s + lz * c) / spec.scaleZ;

  const baseD = polygonSDF2D(rx, rz, DISTANT_MESA_POLYGON);
  const warp = fbm2D(rx * 2.4 + spec.seedOffset, rz * 2.4 - spec.seedOffset, 2) * 0.11;
  const d = (baseD + warp) * ((spec.scaleX + spec.scaleZ) * 0.5);

  const rim = Math.exp(-((d / 0.95) * (d / 0.95)));
  const cliffW = 1.35;
  let h: number;

  if (d < 0) {
    const rawBench = fbm2D(rx * 2.8 + spec.seedOffset, rz * 2.8, 2) * 0.5 + 0.5;
    const flatTerrace = Math.floor(rawBench * 2.0) * 0.12;
    h = spec.summitHeight + flatTerrace;
  } else if (d <= cliffW) {
    const t = smoothstep(0, 1, Math.pow(d / cliffW, 0.58));
    const strata = Math.sin(t * 14.0) * 0.08 * Math.sin(t * Math.PI);
    h = spec.summitHeight * (1 - t) + CLIFF_BASE_Y * 0.88 * t + strata;
  } else {
    const out = d - cliffW;
    const gullies = (ridgedNoise2D(rx * 3.8, rz * 3.8, 2) - 0.5) * 0.52 * Math.exp(-out * 0.14);
    const outerSkirtSink = smoothstep(4.5, 18.0, out) * 6.5;
    h = CLIFF_BASE_Y * 0.88 * Math.exp(-0.15 * out) - 0.85 + gullies - outerSkirtSink;
  }

  return { h: h + spec.baseY, rim };
}

export function createDistantMesasGeometry(): BufferGeometry {
  const segs = 72;
  const vSide = segs + 1;
  const vertsPerMesa = vSide * vSide;
  const indicesPerMesa = segs * segs * 6;
  const mesaCount = DISTANT_MESAS.length;

  const positions = new Float32Array(vertsPerMesa * mesaCount * 3);
  const normals = new Float32Array(vertsPerMesa * mesaCount * 3);
  const slopes = new Float32Array(vertsPerMesa * mesaCount);
  const rims = new Float32Array(vertsPerMesa * mesaCount);
  const cracks = new Float32Array(vertsPerMesa * mesaCount);
  const indices = new Uint32Array(indicesPerMesa * mesaCount);

  const eps = 0.25;
  let indexPtr = 0;

  for (let m = 0; m < mesaCount; m++) {
    const spec = DISTANT_MESAS[m]!;
    const vOffset = m * vertsPerMesa;
    const radius = Math.max(spec.scaleX, spec.scaleZ) * 2.15;

    for (let iz = 0; iz <= segs; iz++) {
      const lz = (iz / segs - 0.5) * 2 * radius;
      for (let ix = 0; ix <= segs; ix++) {
        const lx = (ix / segs - 0.5) * 2 * radius;
        const idx = vOffset + iz * vSide + ix;
        const sample = sampleDistantMesa(lx, lz, spec);

        const hL = sampleDistantMesa(lx - eps, lz, spec).h;
        const hR = sampleDistantMesa(lx + eps, lz, spec).h;
        const hD = sampleDistantMesa(lx, lz - eps, spec).h;
        const hU = sampleDistantMesa(lx, lz + eps, spec).h;
        const nx = hL - hR;
        const ny = 2 * eps;
        const nz = hD - hU;
        const inv = 1 / Math.hypot(nx, ny, nz);

        const p3 = idx * 3;
        positions[p3] = spec.centerX + lx;
        positions[p3 + 1] = sample.h;
        positions[p3 + 2] = spec.centerZ + lz;

        normals[p3] = nx * inv;
        normals[p3 + 1] = ny * inv;
        normals[p3 + 2] = nz * inv;

        slopes[idx] = 1 - Math.max(0, Math.min(1, ny * inv));
        rims[idx] = sample.rim;
        cracks[idx] = 0;
      }
    }

    for (let iz = 0; iz < segs; iz++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = vOffset + iz * vSide + ix;
        const b = a + 1;
        const c = a + vSide;
        const d = c + 1;
        indices[indexPtr++] = a;
        indices[indexPtr++] = c;
        indices[indexPtr++] = b;
        indices[indexPtr++] = b;
        indices[indexPtr++] = c;
        indices[indexPtr++] = d;
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('aSlope', new BufferAttribute(slopes, 1));
  geometry.setAttribute('aRim', new BufferAttribute(rims, 1));
  geometry.setAttribute('aCrack', new BufferAttribute(cracks, 1));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();

  return geometry;
}
