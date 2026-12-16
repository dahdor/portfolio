import * as THREE from 'three';
import afterburnerFrag from '../shaders/afterburner.glsl?raw';

const AFTERBURNER_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

function pushTri(out: number[], a: readonly [number, number, number], b: readonly [number, number, number], c: readonly [number, number, number]): void {
  out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

function pushMirrorTri(
  out: number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  c: readonly [number, number, number]
): void {
  // Right side (+X)
  pushTri(out, a, b, c);
  // Mirrored left side (-X) with flipped winding so normals face outward
  pushTri(out, [-a[0], a[1], a[2]], [-c[0], c[1], c[2]], [-b[0], b[1], b[2]]);
}

function createCarbonNormalMap(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgb(128, 128, 255)';
    ctx.fillRect(0, 0, size, size);
    const cell = 4;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const phase = ((x / cell) + (y / cell)) % 4;
        const isWarp = phase < 2;
        ctx.fillStyle = isWarp ? 'rgb(142, 124, 248)' : 'rgb(114, 134, 248)';
        ctx.fillRect(x, y, cell - 1, cell - 1);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  return tex;
}

function buildHullGeometry(): THREE.BufferGeometry {
  const v: number[] = [];

  // Key symmetric sculptural origami coordinates (nose along -Z, tail along +Z)
  const nose: [number, number, number] = [0.0, 0.02, -1.72];
  const spineFwd: [number, number, number] = [0.0, 0.21, -0.58];
  const spinePeak: [number, number, number] = [0.0, 0.26, 0.14];
  const spineTail: [number, number, number] = [0.0, 0.14, 1.06];

  const keelFwd: [number, number, number] = [0.0, -0.07, -0.62];
  const keelMid: [number, number, number] = [0.0, -0.14, 0.18];
  const keelTail: [number, number, number] = [0.0, -0.05, 1.06];

  const chineFwd: [number, number, number] = [0.22, 0.03, -0.56];
  const chineMid: [number, number, number] = [0.42, 0.06, 0.14];
  const chineRear: [number, number, number] = [0.32, 0.08, 1.02];
  const chineLow: [number, number, number] = [0.28, -0.06, 1.02];

  const wingMid: [number, number, number] = [0.84, 0.0, 0.42];
  const wingTipFwd: [number, number, number] = [1.26, -0.06, 0.86];
  const wingTipAft: [number, number, number] = [1.22, -0.07, 1.02];
  const wingRootAft: [number, number, number] = [0.46, 0.01, 0.98];

  // Upper forward fuselage canopy facets
  pushMirrorTri(v, nose, chineFwd, spineFwd);
  pushMirrorTri(v, spineFwd, chineFwd, chineMid);
  pushMirrorTri(v, spineFwd, chineMid, spinePeak);
  pushMirrorTri(v, spinePeak, chineMid, chineRear);
  pushMirrorTri(v, spinePeak, chineRear, spineTail);

  // Lower keel & intake belly facets
  pushMirrorTri(v, nose, keelFwd, chineFwd);
  pushMirrorTri(v, keelFwd, keelMid, chineFwd);
  pushMirrorTri(v, chineFwd, keelMid, chineMid);
  pushMirrorTri(v, keelMid, keelTail, chineLow);
  pushMirrorTri(v, keelMid, chineLow, chineMid);
  pushMirrorTri(v, chineMid, chineLow, chineRear);

  // Swept origami delta wings (top surfaces)
  pushMirrorTri(v, chineFwd, wingMid, chineMid);
  pushMirrorTri(v, chineMid, wingMid, wingRootAft);
  pushMirrorTri(v, wingMid, wingTipFwd, wingTipAft);
  pushMirrorTri(v, wingMid, wingTipAft, wingRootAft);
  pushMirrorTri(v, chineMid, wingRootAft, chineRear);

  // Swept origami delta wings (underside with subtle thickness)
  const wingTipUnder: [number, number, number] = [1.22, -0.09, 0.94];
  const wingRootUnder: [number, number, number] = [0.44, -0.05, 0.96];
  pushMirrorTri(v, chineFwd, chineMid, wingMid);
  pushMirrorTri(v, chineMid, wingRootUnder, wingMid);
  pushMirrorTri(v, wingMid, wingTipUnder, wingTipFwd);
  pushMirrorTri(v, wingMid, wingRootUnder, wingTipUnder);
  pushMirrorTri(v, chineMid, chineLow, wingRootUnder);

  // Wing trailing edge cap
  pushMirrorTri(v, wingTipFwd, wingTipUnder, wingTipAft);
  pushMirrorTri(v, wingTipAft, wingTipUnder, wingRootUnder);
  pushMirrorTri(v, wingTipAft, wingRootUnder, wingRootAft);

  // Twin canted dorsal stabilizer fins angled outward at 24°
  const finBaseFwd: [number, number, number] = [0.22, 0.13, 0.28];
  const finBaseAft: [number, number, number] = [0.26, 0.10, 1.06];
  const finBaseOut: [number, number, number] = [0.33, 0.08, 1.04];
  const finTipFwd: [number, number, number] = [0.45, 0.42, 0.88];
  const finTipAft: [number, number, number] = [0.47, 0.39, 1.14];

  pushMirrorTri(v, finBaseFwd, finBaseAft, finTipFwd);
  pushMirrorTri(v, finBaseAft, finTipAft, finTipFwd);
  pushMirrorTri(v, finBaseFwd, finTipFwd, finBaseOut);
  pushMirrorTri(v, finBaseOut, finTipFwd, finTipAft);
  pushMirrorTri(v, finBaseAft, finBaseOut, finTipAft);

  // Rear transom around recessed afterburner cavity
  const burnTop: [number, number, number] = [0.16, 0.09, 1.06];
  const burnBot: [number, number, number] = [0.16, -0.02, 1.06];
  pushMirrorTri(v, spineTail, chineRear, burnTop);
  pushMirrorTri(v, chineRear, chineLow, burnBot);
  pushMirrorTri(v, chineRear, burnBot, burnTop);
  pushMirrorTri(v, keelTail, burnBot, chineLow);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));

  // Planar top-down UVs for directional carbon twill normal map
  const vertCount = v.length / 3;
  const uvs = new Float32Array(vertCount * 2);
  for (let i = 0; i < vertCount; i++) {
    uvs[i * 2] = v[i * 3] * 0.4 + 0.5;
    uvs[i * 2 + 1] = v[i * 3 + 2] * 0.35 + 0.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildBevelGeometry(): THREE.BufferGeometry {
  const v: number[] = [];

  // Machined metallic dorsal spine ridge strip catching razor skylight reflections
  const s0: [number, number, number] = [0.0, 0.032, -1.72];
  const s1L: [number, number, number] = [0.032, 0.214, -0.58];
  const s2L: [number, number, number] = [0.036, 0.266, 0.14];
  const s3L: [number, number, number] = [0.028, 0.146, 1.06];

  const c1: [number, number, number] = [0.0, 0.222, -0.58];
  const c2: [number, number, number] = [0.0, 0.274, 0.14];
  const c3: [number, number, number] = [0.0, 0.152, 1.06];

  pushMirrorTri(v, s0, s1L, c1);
  pushMirrorTri(v, c1, s1L, s2L);
  pushMirrorTri(v, c1, s2L, c2);
  pushMirrorTri(v, c2, s2L, s3L);
  pushMirrorTri(v, c2, s3L, c3);

  // Leading-edge wing chamfer blades
  const w0: [number, number, number] = [0.22, 0.035, -0.56];
  const w0In: [number, number, number] = [0.25, 0.044, -0.49];
  const w1: [number, number, number] = [0.85, 0.005, 0.41];
  const w1In: [number, number, number] = [0.81, 0.014, 0.46];
  const w2: [number, number, number] = [1.27, -0.056, 0.85];
  const w2In: [number, number, number] = [1.21, -0.052, 0.90];

  pushMirrorTri(v, w0, w1, w0In);
  pushMirrorTri(v, w0In, w1, w1In);
  pushMirrorTri(v, w1, w2, w1In);
  pushMirrorTri(v, w1In, w2, w2In);

  // Canted dorsal fin leading-edge metallic highlights
  const f0: [number, number, number] = [0.22, 0.136, 0.27];
  const f0In: [number, number, number] = [0.24, 0.130, 0.34];
  const f1: [number, number, number] = [0.456, 0.426, 0.875];
  const f1In: [number, number, number] = [0.462, 0.410, 0.94];
  const f2: [number, number, number] = [0.474, 0.394, 1.145];

  pushMirrorTri(v, f0, f0In, f1);
  pushMirrorTri(v, f0In, f1In, f1);
  pushMirrorTri(v, f1, f1In, f2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildAfterburnerGeometry(): THREE.BufferGeometry {
  // Trapezoidal recessed exhaust slit at tail (z = +1.075)
  const positions = new Float32Array([
    -0.17, 0.082, 1.075,
     0.17, 0.082, 1.075,
     0.14, -0.018, 1.075,

    -0.17, 0.082, 1.075,
     0.14, -0.018, 1.075,
    -0.14, -0.018, 1.075,
  ]);
  const uvs = new Float32Array([
    0, 1,
    1, 1,
    1, 0,

    0, 1,
    1, 0,
    0, 0,
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export class CraftMesh {
  public readonly group = new THREE.Group();
  public readonly nozzleLocalOffset = new THREE.Vector3(0, 0.032, 1.09);
  public readonly leftTipLocalOffset = new THREE.Vector3(-1.22, -0.065, 0.96);
  public readonly rightTipLocalOffset = new THREE.Vector3(1.22, -0.065, 0.96);

  private readonly afterburnerMat: THREE.ShaderMaterial;
  private readonly carbonNormal: THREE.CanvasTexture;
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor() {
    this.carbonNormal = createCarbonNormalMap();
    this.disposables.push(this.carbonNormal);

    const hullGeo = buildHullGeometry();
    const hullMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#040406'),
      roughness: 0.56,
      metalness: 0.14,
      normalMap: this.carbonNormal,
      normalScale: new THREE.Vector2(0.24, 0.24),
      envMapIntensity: 0.45,
      flatShading: true,
    });
    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    this.group.add(hullMesh);
    this.disposables.push(hullGeo, hullMat);

    const bevelGeo = buildBevelGeometry();
    const bevelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#25272C'),
      roughness: 0.16,
      metalness: 0.92,
      envMapIntensity: 2.2,
      flatShading: true,
    });
    const bevelMesh = new THREE.Mesh(bevelGeo, bevelMat);
    this.group.add(bevelMesh);
    this.disposables.push(bevelGeo, bevelMat);

    const burnGeo = buildAfterburnerGeometry();
    this.afterburnerMat = new THREE.ShaderMaterial({
      vertexShader: AFTERBURNER_VERT,
      fragmentShader: afterburnerFrag,
      uniforms: {
        uTime: { value: 0 },
        uBoost: { value: 0 },
        uGrazePulse: { value: 0 },
        uColorCrimson: { value: new THREE.Color('#E11D25') },
        uColorHot: { value: new THREE.Color('#FF6A5E') },
      },
      toneMapped: true,
    });
    const burnMesh = new THREE.Mesh(burnGeo, this.afterburnerMat);
    this.group.add(burnMesh);
    this.disposables.push(burnGeo, this.afterburnerMat);
  }

  public update(time: number, boost: number, grazePulse: number): void {
    this.afterburnerMat.uniforms.uTime.value = time;
    this.afterburnerMat.uniforms.uBoost.value = boost;
    this.afterburnerMat.uniforms.uGrazePulse.value = grazePulse;
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
