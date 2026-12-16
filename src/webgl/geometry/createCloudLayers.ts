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
    height: 0.15,
    size: 280,
    opacity: 0.96,
    speed: 0.72,
    density: 1.0,
    noiseScale: 0.024,
    renderOrder: 1,
  },
  {
    height: 1.15,
    size: 255,
    opacity: 0.72,
    speed: 1.08,
    density: 0.82,
    noiseScale: 0.032,
    renderOrder: 2,
  },
  {
    height: 2.15,
    size: 220,
    opacity: 0.42,
    speed: 1.52,
    density: 0.62,
    noiseScale: 0.044,
    renderOrder: 3,
  },
];

export function createCloudLayerGeometry(size: number, height: number): BufferGeometry {
  const segs = 40;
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
