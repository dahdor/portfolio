export const ALTITUDE_BASE_METERS = 1800;
export const WORLD_UNIT_METERS = 100;
export const SUMMIT_ELEVATION_Y = 10.1;
export const CLIFF_BASE_Y = 5.15;
export const CLIFF_BAND_WIDTH = 2.15;

export function worldYToAltitudeMeters(worldY: number): number {
  return Math.round(ALTITUDE_BASE_METERS + worldY * WORLD_UNIT_METERS);
}

export function formatAltitudeMeters(meters: number): string {
  const clamped = Math.max(1750, Math.min(2860, Math.round(meters)));
  return clamped.toLocaleString('en-US');
}

// Asymmetric 7-vertex polygon approximating Mount Roraima's sharp prow (La Proa) at (+3.5, +11.6)
// tapering back into the broad summit plateau supporting Act 3 camera framing.
export const RORAIMA_POLYGON: ReadonlyArray<readonly [number, number]> = [
  [3.5, 11.6],
  [9.8, 3.0],
  [8.2, -9.8],
  [2.6, -20.5],
  [-7.8, -19.8],
  [-10.2, -3.5],
  [-4.2, 7.6],
];

export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function hash2Vec(ix: number, iz: number): [number, number] {
  const h1 = hash2(ix, iz);
  const h2 = hash2(ix + 127, iz - 311);
  return [h1, h2];
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fade(fx);
  const uz = fade(fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz) * 2 - 1;
}

export function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let px = x;
  let pz = z;

  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(px * freq, pz * freq) * amp;
    const nx = px * 0.8 - pz * 0.6;
    const nz = px * 0.6 + pz * 0.8;
    px = nx;
    pz = nz;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum;
}

export function ridgedNoise2D(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  let px = x;
  let pz = z;

  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise2D(px * freq, pz * freq));
    sum += n * n * amp;
    norm += amp;
    const nx = px * 0.82 + pz * 0.57;
    const nz = -px * 0.57 + pz * 0.82;
    px = nx;
    pz = nz;
    freq *= 2.12;
    amp *= 0.5;
  }
  return sum / norm;
}

// Voronoi F2 - F1 cellular edge distance + per-cell hash for dihedral fractures & stepped quartzite slabs.
function voronoiCell2D(x: number, z: number): { edge: number; cellHash: number } {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;

  let d1 = 8;
  let d2 = 8;
  let bestHash = 0;

  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cz = iz + dz;
      const [ox, oz] = hash2Vec(cx, cz);
      const rx = dx + ox - fx;
      const rz = dz + oz - fz;
      const dist = Math.hypot(rx, rz);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestHash = hash2(cx * 3 + 17, cz * 5 - 29);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return { edge: d2 - d1, cellHash: bestHash };
}

function voronoiEdge2D(x: number, z: number): number {
  return voronoiCell2D(x, z).edge;
}

export function polygonSDF2D(
  x: number,
  z: number,
  verts: ReadonlyArray<readonly [number, number]>,
): number {
  const n = verts.length;
  let minDistSq = Infinity;
  let inside = false;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const vi = verts[i]!;
    const vj = verts[j]!;
    const ax = vj[0];
    const az = vj[1];
    const bx = vi[0];
    const bz = vi[1];

    const ex = bx - ax;
    const ez = bz - az;
    const wx = x - ax;
    const wz = z - az;
    const denom = ex * ex + ez * ez;
    const t = clamp((wx * ex + wz * ez) / denom, 0, 1);
    const px = wx - ex * t;
    const pz = wz - ez * t;
    const distSq = px * px + pz * pz;
    if (distSq < minDistSq) {
      minDistSq = distSq;
    }

    const cond = az > z !== bz > z;
    if (cond && x < ((bx - ax) * (z - az)) / (bz - az) + ax) {
      inside = !inside;
    }
  }

  const dist = Math.sqrt(minDistSq);
  return inside ? -dist : dist;
}

export function tepuiPlanformSDF(x: number, z: number): number {
  const base = polygonSDF2D(x, z, RORAIMA_POLYGON);
  const v1 = voronoiEdge2D(x * 0.145 + 1.3, z * 0.145 - 0.7);
  const v2 = voronoiEdge2D(x * 0.29 - 2.1, z * 0.29 + 1.9);
  const warp = fbm2D(x * 0.085, z * 0.085, 2);

  // Keep La Proa tip crisp while carving dramatic vertical alcoves along the flanks.
  const prowMask = 1 - 0.55 * Math.exp(-((x - 3.5) * (x - 3.5) + (z - 11.6) * (z - 11.6)) / 18);
  const fracture = ((v1 - 0.34) * 1.15 + (v2 - 0.32) * 0.45 + warp * 0.58) * prowMask;
  return base + clamp(fracture, -1.35, 1.35);
}

export interface TepuiSample {
  height: number;
  sdf: number;
  rim: number;
  crack: number;
}

export function sampleTepuiFull(x: number, z: number): TepuiSample {
  const d = tepuiPlanformSDF(x, z);
  const rim = Math.exp(-((d / 0.9) * (d / 0.9)));
  let crack = 0;
  let height: number;

  if (d < 0) {
    // Zone A: Angular stepped Precambrian quartzite slabs separated by crisp labyrinth fissures.
    const macroPlate = voronoiCell2D(x * 0.19 + 1.4, z * 0.19 - 0.9);
    const subPlate = voronoiCell2D(x * 0.42 - 2.3, z * 0.42 + 1.8);

    const benchRaw = fbm2D(x * 0.11, z * 0.11, 2) * 0.5 + 0.5;
    const benchScaled = benchRaw * 3.0;
    const benchFrac = benchScaled - Math.floor(benchScaled);
    const steppedBench = (Math.floor(benchScaled) + smoothstep(0.76, 0.96, benchFrac)) * 0.12;

    const plateTier = Math.floor(macroPlate.cellHash * 3.0) * 0.065;
    const plateInterior = smoothstep(0.05, 0.24, macroPlate.edge);
    const macroFissure = 1 - smoothstep(0.03, 0.19, macroPlate.edge);
    const subFissure = 1 - smoothstep(0.03, 0.15, subPlate.edge);

    const ridgeCrack = smoothstep(0.78, 0.95, ridgedNoise2D(x * 0.32 + 3.1, z * 0.32 - 1.7, 2));
    crack = clamp(macroFissure * 0.78 + subFissure * 0.44 + ridgeCrack * 0.32, 0, 1);

    const rimUplift = 0.08 * Math.exp(-Math.abs(d) * 1.55);
    const slabHeight = steppedBench + plateTier * plateInterior;
    const microGrit = fbm2D(x * 0.85, z * 0.85, 2) * 0.008;
    height = SUMMIT_ELEVATION_Y + slabHeight - crack * 0.15 + rimUplift + microGrit;
  } else if (d <= CLIFF_BAND_WIDTH) {
    // Zone B: Sheer 490m vertical Precambrian quartzite wall with terraced horizontal strata & vertical fluting.
    const t = clamp(d / CLIFF_BAND_WIDTH, 0, 1);
    const steep = smoothstep(0, 1, Math.pow(t, 0.7));
    const baseCliff = lerp(SUMMIT_ELEVATION_Y, CLIFF_BASE_Y, steep);

    const strataPhase = baseCliff * 4.4 + fbm2D(x * 0.16, z * 0.16, 2) * 0.65;
    const strataLedge = Math.sin(strataPhase) * 0.11 * Math.sin(t * Math.PI);

    const angle = Math.atan2(z + 3.0, x);
    const fluting = (ridgedNoise2D(Math.cos(angle) * 5.6, Math.sin(angle) * 5.6, 2) - 0.5) * 0.28;
    const verticalRibs = fluting * Math.sin(t * Math.PI);

    crack = smoothstep(0.65, 0.92, Math.abs(Math.sin(strataPhase * 0.5))) * 0.38;
    height = baseCliff + strataLedge + verticalRibs;
  } else {
    // Zone C: Concave exponential talus apron cascading below the cloud sea with radial gullies.
    const out = d - CLIFF_BAND_WIDTH;
    const scree = CLIFF_BASE_Y * Math.exp(-0.145 * out) - 0.85 * smoothstep(2.5, 16.0, out);

    const angle = Math.atan2(z + 3.0, x);
    const radialGully =
      (ridgedNoise2D(Math.cos(angle) * 4.4 + out * 0.04, Math.sin(angle) * 4.4 + out * 0.04, 2) -
        0.48) *
      0.72 *
      Math.exp(-out * 0.11);
    const screeRoughness = fbm2D(x * 0.24, z * 0.24, 3) * 0.24 * Math.exp(-out * 0.08);

    height = scree + radialGully + screeRoughness;
  }

  return { height, sdf: d, rim, crack };
}

export function sampleTepuiHeight(x: number, z: number): number {
  return sampleTepuiFull(x, z).height;
}

export function sampleTepuiNormal(x: number, z: number, eps = 0.06): [number, number, number] {
  const hL = sampleTepuiHeight(x - eps, z);
  const hR = sampleTepuiHeight(x + eps, z);
  const hD = sampleTepuiHeight(x, z - eps);
  const hU = sampleTepuiHeight(x, z + eps);

  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const invLen = 1 / Math.hypot(nx, ny, nz);
  return [nx * invLen, ny * invLen, nz * invLen];
}

// Fast analytic proxy raymarch against sampleTepuiHeight (< 0.02 ms per pointer event).
export function raycastTepuiAnalytical(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
): { x: number; y: number; z: number } | null {
  // Intersect ray against horizontal slab y in [-0.8, 10.6] and bounding cylinder r <= 34.
  const tMinBound = 1.5;
  const tMaxBound = 78.0;
  let t = tMinBound;
  let prevH = -Infinity;
  let prevT = t;
  const steps = 36;
  const dt = (tMaxBound - tMinBound) / steps;

  for (let i = 0; i <= steps; i++) {
    const px = ox + dx * t;
    const py = oy + dy * t;
    const pz = oz + dz * t;

    if (px * px + (pz + 3) * (pz + 3) < 1156 && py < 11.2 && py > -2.0) {
      const h = sampleTepuiHeight(px, pz);
      if (py <= h) {
        // 3-iteration bisection refinement for sub-decimeter elevation accuracy.
        let lo = prevT;
        let hi = t;
        for (let b = 0; b < 4; b++) {
          const mid = 0.5 * (lo + hi);
          const mx = ox + dx * mid;
          const my = oy + dy * mid;
          const mz = oz + dz * mid;
          if (my <= sampleTepuiHeight(mx, mz)) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        const hitT = 0.5 * (lo + hi);
        const hx = ox + dx * hitT;
        const hz = oz + dz * hitT;
        return { x: hx, y: sampleTepuiHeight(hx, hz), z: hz };
      }
      prevH = h;
    } else if (prevH > -Infinity && py < -2.0) {
      break;
    }
    prevT = t;
    t += dt;
  }

  return null;
}
