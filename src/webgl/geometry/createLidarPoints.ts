import { BufferAttribute, BufferGeometry } from 'three';
import {
  CLIFF_BAND_WIDTH,
  mulberry32,
  RORAIMA_POLYGON,
  sampleTepuiFull,
  sampleTepuiNormal,
  tepuiPlanformSDF,
} from './heightfield';

interface PerimeterPoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

function buildPerimeterLookup(samples: number): PerimeterPoint[] {
  const n = RORAIMA_POLYGON.length;
  const lengths: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = RORAIMA_POLYGON[i]!;
    const b = RORAIMA_POLYGON[(i + 1) % n]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    lengths.push(len);
    total += len;
  }

  const pts: PerimeterPoint[] = [];
  for (let s = 0; s < samples; s++) {
    let target = (s / samples) * total;
    let segIdx = 0;
    while (segIdx < n - 1 && target > lengths[segIdx]!) {
      target -= lengths[segIdx]!;
      segIdx++;
    }
    const a = RORAIMA_POLYGON[segIdx]!;
    const b = RORAIMA_POLYGON[(segIdx + 1) % n]!;
    const segLen = lengths[segIdx] || 1;
    const t = target / segLen;
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[1] + (b[1] - a[1]) * t;

    const ex = (b[0] - a[0]) / segLen;
    const ez = (b[1] - a[1]) / segLen;
    // RORAIMA_POLYGON is clockwise in XZ; outward normal points away from centroid.
    let nx = -ez;
    let nz = ex;
    if (nx * x + nz * (z + 4.0) < 0) {
      nx = -nx;
      nz = -nz;
    }
    pts.push({ x, z, nx, nz });
  }
  return pts;
}

// 3-step gradient walk snaps (x, z) cleanly onto a target SDF iso-contour along the fractured cliff.
function projectToSdfContour(
  startX: number,
  startZ: number,
  targetD: number,
): [number, number] {
  let x = startX;
  let z = startZ;
  const eps = 0.14;
  for (let iter = 0; iter < 3; iter++) {
    const d = tepuiPlanformSDF(x, z);
    const err = d - targetD;
    if (Math.abs(err) < 0.015) break;
    const gx = (tepuiPlanformSDF(x + eps, z) - tepuiPlanformSDF(x - eps, z)) / (2 * eps);
    const gz = (tepuiPlanformSDF(x, z + eps) - tepuiPlanformSDF(x, z - eps)) / (2 * eps);
    const gLenSq = gx * gx + gz * gz;
    if (gLenSq < 1e-4) break;
    const step = Math.max(-1.4, Math.min(1.4, err / Math.sqrt(gLenSq)));
    x -= (gx / Math.sqrt(gLenSq)) * step;
    z -= (gz / Math.sqrt(gLenSq)) * step;
  }
  return [x, z];
}

export function createLidarPointsGeometry(count: number): BufferGeometry {
  const rand = mulberry32(28105146);

  const positions = new Float32Array(count * 3);
  const elevations = new Float32Array(count);
  const phases = new Float32Array(count);
  const rimWeights = new Float32Array(count);
  const slopes = new Float32Array(count);

  const writePoint = (
    idx: number,
    x: number,
    z: number,
    rimBias: number,
  ): void => {
    const sample = sampleTepuiFull(x, z);
    const [nx, ny, nz] = sampleTepuiNormal(x, z, 0.07);
    const offset = 0.032 + rand() * 0.012;

    const p3 = idx * 3;
    positions[p3] = x + nx * offset;
    positions[p3 + 1] = sample.height + ny * offset;
    positions[p3 + 2] = z + nz * offset;

    elevations[idx] = sample.height;
    phases[idx] = rand();
    rimWeights[idx] = Math.max(sample.rim, rimBias);
    slopes[idx] = 1 - Math.max(0, Math.min(1, ny));
  };

  let written = 0;

  // 44%: structured horizontal elevation strata along the sheer quartzite cliff
  const strataTarget = Math.floor(count * 0.44);
  const strataBands = 14;
  const perBand = Math.floor(strataTarget / strataBands);
  const bandPerimeter = buildPerimeterLookup(perBand);

  for (let b = 0; b < strataBands && written < strataTarget; b++) {
    const targetD = ((b + 0.5) / strataBands) * (CLIFF_BAND_WIDTH * 0.96);
    for (let i = 0; i < bandPerimeter.length && written < strataTarget; i++) {
      const p = bandPerimeter[i]!;
      const jitter = (rand() - 0.5) * 0.05;
      const [sx, sz] = projectToSdfContour(
        p.x + p.nx * targetD + jitter,
        p.z + p.nz * targetD + jitter,
        targetD,
      );
      writePoint(written++, sx, sz, b === 0 ? 0.85 : 0.25);
    }
  }

  // 22%: vertical geological fracture ribs descending from cornice to talus
  const ribTarget = written + Math.floor(count * 0.22);
  const ribCount = 56;
  const ribAnchors = buildPerimeterLookup(ribCount);
  const ptsPerRib = Math.max(1, Math.floor((ribTarget - written) / ribCount));

  for (let r = 0; r < ribCount && written < ribTarget; r++) {
    const anchor = ribAnchors[r]!;
    for (let k = 0; k < ptsPerRib && written < ribTarget; k++) {
      const frac = k / Math.max(ptsPerRib - 1, 1);
      const targetD = frac * (CLIFF_BAND_WIDTH * 1.05);
      const [sx, sz] = projectToSdfContour(
        anchor.x + anchor.nx * targetD,
        anchor.z + anchor.nz * targetD,
        targetD,
      );
      writePoint(written++, sx, sz, frac < 0.08 ? 0.95 : 0.3);
    }
  }

  // 14%: razor-clean architectural cornice rim trace along La Proa silhouette
  const rimTarget = written + Math.floor(count * 0.14);
  const rimPerimeter = buildPerimeterLookup(Math.max(1, rimTarget - written));
  for (let i = 0; i < rimPerimeter.length && written < rimTarget; i++) {
    const p = rimPerimeter[i]!;
    const [sx, sz] = projectToSdfContour(p.x, p.z, 0.02 + (rand() - 0.5) * 0.04);
    writePoint(written++, sx, sz, 1.0);
  }

  // 12%: summit plateau geological fracture fissures (caught cleanly by Act 3 horizontal wave)
  const summitTarget = written + Math.floor(count * 0.12);
  let guard = 0;
  while (written < summitTarget && guard < (summitTarget - written) * 32) {
    guard++;
    const x = (rand() * 2 - 1) * 13.5;
    const z = -22 + rand() * 35;
    const sample = sampleTepuiFull(x, z);
    if (sample.sdf < -0.25 && sample.crack > 0.38) {
      writePoint(written++, x, z, sample.crack * 0.65);
    }
  }

  // Remaining ~8%: structured upper talus elevation contours
  const talusBands = 5;
  const talusRemaining = Math.max(1, count - written);
  const perTalusBand = Math.ceil(talusRemaining / talusBands);
  const talusPerimeter = buildPerimeterLookup(perTalusBand);

  for (let b = 0; b < talusBands && written < count; b++) {
    const targetD = CLIFF_BAND_WIDTH + 0.9 + b * 1.35;
    for (let i = 0; i < talusPerimeter.length && written < count; i++) {
      const p = talusPerimeter[i]!;
      const [sx, sz] = projectToSdfContour(
        p.x + p.nx * targetD,
        p.z + p.nz * targetD,
        targetD,
      );
      writePoint(written++, sx, sz, 0.15);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aElevation', new BufferAttribute(elevations, 1));
  geometry.setAttribute('aPhase', new BufferAttribute(phases, 1));
  geometry.setAttribute('aRimWeight', new BufferAttribute(rimWeights, 1));
  geometry.setAttribute('aSlope', new BufferAttribute(slopes, 1));
  geometry.computeBoundingSphere();

  return geometry;
}
