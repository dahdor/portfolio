import { BufferAttribute, BufferGeometry } from 'three';
import {
  mulberry32,
  sampleTepuiFull,
  sampleTepuiNormal,
  tepuiPlanformSDF,
} from './heightfield';

export function createLidarPointsGeometry(count: number): BufferGeometry {
  const rand = mulberry32(28105146);

  const positions = new Float32Array(count * 3);
  const elevations = new Float32Array(count);
  const phases = new Float32Array(count);
  const rimWeights = new Float32Array(count);

  const cliffTarget = Math.floor(count * 0.55);
  const rimTarget = Math.floor(count * 0.28);

  const writePoint = (
    idx: number,
    x: number,
    z: number,
    rimBias: number,
  ): void => {
    const sample = sampleTepuiFull(x, z);
    const [nx, ny, nz] = sampleTepuiNormal(x, z, 0.06);
    const offset = 0.075 + rand() * 0.025;

    const p3 = idx * 3;
    positions[p3] = x + nx * offset;
    positions[p3 + 1] = sample.height + ny * offset;
    positions[p3 + 2] = z + nz * offset;

    elevations[idx] = sample.height;
    phases[idx] = rand();
    rimWeights[idx] = Math.max(sample.rim, rimBias);
  };

  let written = 0;

  // 55%: sheer vertical quartzite cliff walls (0.0 <= d <= 2.1)
  let guard = 0;
  while (written < cliffTarget && guard < cliffTarget * 28) {
    guard++;
    const x = (rand() * 2 - 1) * 16.5;
    const z = -24 + rand() * 40;
    const d = tepuiPlanformSDF(x, z);
    if (d >= 0.0 && d <= 2.1) {
      writePoint(written++, x, z, 0.35);
    }
  }

  // 28%: sharp summit cornice rim (|d| < 0.35) tracing La Proa architectural silhouette
  guard = 0;
  const afterRim = cliffTarget + rimTarget;
  while (written < afterRim && guard < rimTarget * 60) {
    guard++;
    const x = (rand() * 2 - 1) * 14.5;
    const z = -23 + rand() * 38;
    const d = tepuiPlanformSDF(x, z);
    if (Math.abs(d) < 0.35) {
      writePoint(written++, x, z, 1.0);
    }
  }

  // 17%: summit plateau fissures & upper talus ribs
  guard = 0;
  while (written < count && guard < (count - written) * 20) {
    guard++;
    const x = (rand() * 2 - 1) * 20;
    const z = -26 + rand() * 44;
    const sample = sampleTepuiFull(x, z);
    const onFissure = sample.sdf < -0.25 && (sample.crack > 0.25 || rand() < 0.16);
    const onUpperTalus = sample.sdf > 2.0 && sample.sdf < 7.2 && sample.height > 1.4 && rand() < 0.35;
    if (onFissure || onUpperTalus) {
      writePoint(written++, x, z, sample.crack * 0.65);
    }
  }

  // Fill any remaining slots deterministically along the prow band.
  while (written < count) {
    const x = (rand() * 2 - 1) * 12;
    const z = -20 + rand() * 34;
    writePoint(written++, x, z, 0.4);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aElevation', new BufferAttribute(elevations, 1));
  geometry.setAttribute('aPhase', new BufferAttribute(phases, 1));
  geometry.setAttribute('aRimWeight', new BufferAttribute(rimWeights, 1));
  geometry.computeBoundingSphere();

  return geometry;
}
