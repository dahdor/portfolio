import { BufferAttribute, BufferGeometry, PlaneGeometry } from 'three';

export interface CloudLayerConfig {
  height: number;
  size: number;
  opacity: number;
  speed: number;
  density: number;
  noiseScale: number;
  renderOrder: number;
}

export const CLOUD_LAYER_CONFIGS: ReadonlyArray<CloudLayerConfig> = [
  {
    height: 0.65,
    size: 300,
    opacity: 0.98,
    speed: 0.65,
    density: 1.0,
    noiseScale: 0.036,
    renderOrder: 1,
  },
  {
    height: 1.75,
    size: 270,
    opacity: 0.84,
    speed: 1.05,
    density: 0.88,
    noiseScale: 0.048,
    renderOrder: 2,
  },
  {
    height: 3.1,
    size: 230,
    opacity: 0.56,
    speed: 1.55,
    density: 0.78,
    noiseScale: 0.064,
    renderOrder: 3,
  },
];

export function createCloudLayerGeometry(size: number, height: number): BufferGeometry {
  const segs = 64;
  const geo = new PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const rSq = x * x + z * z;
    // Gentle horizon curvature drop keeps distant cloud deck meeting the mist band cleanly.
    const drop = -0.00014 * rSq;
    pos.setY(i, height + drop);
  }
  pos.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}
