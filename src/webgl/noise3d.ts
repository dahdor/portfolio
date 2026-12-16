function fract(x: number): number {
  return x - Math.floor(x);
}

function hash3(x: number, y: number, z: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
  return fract(h);
}

function hash3Vec(x: number, y: number, z: number): [number, number, number] {
  return [
    hash3(x, y, z),
    hash3(x + 19.19, y + 47.31, z + 11.73),
    hash3(x + 63.41, y + 29.87, z + 89.13),
  ];
}

export function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;

  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

export function fbm3(x: number, y: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * (noise3(x * freq, y * freq, z * freq) * 2 - 1);
    freq *= 2.03;
    amp *= 0.5;
  }
  return value;
}

export function worley3(x: number, y: number, z: number): { f1: number; f2: number } {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  let f1 = 8;
  let f2 = 8;

  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const cz = iz + dz;
        const [ox, oy, oz] = hash3Vec(cx, cy, cz);
        const px = cx + ox - x;
        const py = cy + oy - y;
        const pz = cz + oz - z;
        const d = Math.sqrt(px * px + py * py + pz * pz);
        if (d < f1) {
          f2 = f1;
          f1 = d;
        } else if (d < f2) {
          f2 = d;
        }
      }
    }
  }
  return { f1, f2 };
}

export interface WorleyFacetSample {
  f1: number;
  f2: number;
  /** Signed projection onto this Voronoi cell's deterministic cleavage plane */
  planeProj: number;
  cellHash: number;
}

export function worleyFacet3(x: number, y: number, z: number): WorleyFacetSample {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  let f1 = 8;
  let f2 = 8;
  let bestDx = 0;
  let bestDy = 0;
  let bestDz = 0;
  let bestCx = ix;
  let bestCy = iy;
  let bestCz = iz;

  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const cz = iz + dz;
        const [ox, oy, oz] = hash3Vec(cx, cy, cz);
        const px = cx + ox - x;
        const py = cy + oy - y;
        const pz = cz + oz - z;
        const d = Math.sqrt(px * px + py * py + pz * pz);
        if (d < f1) {
          f2 = f1;
          f1 = d;
          bestDx = px;
          bestDy = py;
          bestDz = pz;
          bestCx = cx;
          bestCy = cy;
          bestCz = cz;
        } else if (d < f2) {
          f2 = d;
        }
      }
    }
  }

  const [nxRaw, nyRaw, nzRaw] = hash3Vec(bestCx + 3.1, bestCy - 7.4, bestCz + 11.9);
  const nx = nxRaw * 2 - 1;
  const ny = nyRaw * 2 - 1;
  const nz = nzRaw * 2 - 1;
  const invLen = 1 / Math.max(0.001, Math.hypot(nx, ny, nz));
  const planeProj = (bestDx * nx + bestDy * ny + bestDz * nz) * invLen;
  const cellHash = hash3(bestCx + 17.3, bestCy + 5.7, bestCz - 9.2);

  return { f1, f2, planeProj, cellHash };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
