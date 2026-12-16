import * as THREE from 'three';
import afterburnerFrag from '../shaders/afterburner.glsl?raw';

const AFTERBURNER_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

function pushTri(
  out: number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  c: readonly [number, number, number]
): void {
  out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

function pushMirrorTri(
  out: number[],
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  c: readonly [number, number, number]
): void {
  pushTri(out, a, b, c);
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
        const phase = (x / cell + y / cell) % 4;
        const isWarp = phase < 2;
        ctx.fillStyle = isWarp ? 'rgb(148, 120, 245)' : 'rgb(108, 138, 245)';
        ctx.fillRect(x, y, cell - 1, cell - 1);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(11, 11);
  return tex;
}

function buildHullGeometry(): THREE.BufferGeometry {
  const v: number[] = [];

  // Central stealth fuselage spine & canopy (nose along -Z, tail along +Z)
  const nose: [number, number, number] = [0.0, 0.02, -1.78];
  const spineFwd: [number, number, number] = [0.0, 0.22, -0.62];
  const spinePeak: [number, number, number] = [0.0, 0.27, 0.12];
  const spineDeck: [number, number, number] = [0.0, 0.16, 0.86];
  const spineTail: [number, number, number] = [0.0, 0.12, 1.06];

  const keelFwd: [number, number, number] = [0.0, -0.07, -0.64];
  const keelMid: [number, number, number] = [0.0, -0.14, 0.18];
  const keelTail: [number, number, number] = [0.0, -0.06, 1.06];

  // Inner canopy crease & sculpted twin shoulder intake chines
  const canopyMid: [number, number, number] = [0.16, 0.18, 0.10];
  const canopyAft: [number, number, number] = [0.17, 0.12, 0.88];

  const chineFwd: [number, number, number] = [0.23, 0.03, -0.58];
  const intakeTop: [number, number, number] = [0.34, 0.14, 0.12];
  const intakeRearTop: [number, number, number] = [0.31, 0.11, 1.03];
  const chineMid: [number, number, number] = [0.44, 0.05, 0.14];
  const chineRear: [number, number, number] = [0.37, 0.05, 1.03];
  const chineLow: [number, number, number] = [0.28, -0.06, 1.03];

  const wingMid: [number, number, number] = [0.85, 0.0, 0.42];
  const wingTipFwd: [number, number, number] = [1.24, -0.055, 0.86];
  const wingTipAft: [number, number, number] = [1.20, -0.065, 1.02];
  const wingRootAft: [number, number, number] = [0.46, 0.015, 0.99];

  // Forward stealth canopy facets
  pushMirrorTri(v, nose, chineFwd, spineFwd);
  pushMirrorTri(v, spineFwd, chineFwd, canopyMid);
  pushMirrorTri(v, spineFwd, canopyMid, spinePeak);
  pushMirrorTri(v, spinePeak, canopyMid, canopyAft);
  pushMirrorTri(v, spinePeak, canopyAft, spineDeck);
  pushMirrorTri(v, spineDeck, canopyAft, spineTail);

  // Twin shoulder intake sponsons (crisp rear-visible architectural facets)
  pushMirrorTri(v, chineFwd, intakeTop, canopyMid);
  pushMirrorTri(v, canopyMid, intakeTop, intakeRearTop);
  pushMirrorTri(v, canopyMid, intakeRearTop, canopyAft);
  pushMirrorTri(v, chineFwd, chineMid, intakeTop);
  pushMirrorTri(v, intakeTop, chineMid, chineRear);
  pushMirrorTri(v, intakeTop, chineRear, intakeRearTop);

  // Lower keel & belly facets
  pushMirrorTri(v, nose, keelFwd, chineFwd);
  pushMirrorTri(v, keelFwd, keelMid, chineFwd);
  pushMirrorTri(v, chineFwd, keelMid, chineMid);
  pushMirrorTri(v, keelMid, keelTail, chineLow);
  pushMirrorTri(v, keelMid, chineLow, chineMid);
  pushMirrorTri(v, chineMid, chineLow, chineRear);

  // Swept origami delta wings (top surfaces with crisp aero camber)
  pushMirrorTri(v, chineFwd, wingMid, chineMid);
  pushMirrorTri(v, chineMid, wingMid, wingRootAft);
  pushMirrorTri(v, wingMid, wingTipFwd, wingTipAft);
  pushMirrorTri(v, wingMid, wingTipAft, wingRootAft);
  pushMirrorTri(v, chineMid, wingRootAft, chineRear);

  // Swept delta wings underside
  const wingTipUnder: [number, number, number] = [1.20, -0.085, 0.95];
  const wingRootUnder: [number, number, number] = [0.44, -0.05, 0.97];
  pushMirrorTri(v, chineFwd, chineMid, wingMid);
  pushMirrorTri(v, chineMid, wingRootUnder, wingMid);
  pushMirrorTri(v, wingMid, wingTipUnder, wingTipFwd);
  pushMirrorTri(v, wingMid, wingRootUnder, wingTipUnder);
  pushMirrorTri(v, chineMid, chineLow, wingRootUnder);

  // Wing trailing edge cap
  pushMirrorTri(v, wingTipFwd, wingTipUnder, wingTipAft);
  pushMirrorTri(v, wingTipAft, wingTipUnder, wingRootUnder);
  pushMirrorTri(v, wingTipAft, wingRootUnder, wingRootAft);

  // Slimmed knife-edge twin canted dorsal fins (~30% thinner profile, steeper stealth sweep)
  const finBaseFwd: [number, number, number] = [0.25, 0.135, 0.34];
  const finBaseAft: [number, number, number] = [0.29, 0.105, 1.05];
  const finBaseOut: [number, number, number] = [0.335, 0.095, 1.04];
  const finTipFwd: [number, number, number] = [0.46, 0.385, 0.88];
  const finTipAft: [number, number, number] = [0.475, 0.365, 1.12];

  pushMirrorTri(v, finBaseFwd, finBaseAft, finTipFwd);
  pushMirrorTri(v, finBaseAft, finTipAft, finTipFwd);
  pushMirrorTri(v, finBaseFwd, finTipFwd, finBaseOut);
  pushMirrorTri(v, finBaseOut, finTipFwd, finTipAft);
  pushMirrorTri(v, finBaseAft, finBaseOut, finTipAft);

  // Rear transom bulkheads flanking the recessed nozzle cavity
  const burnTop: [number, number, number] = [0.18, 0.095, 1.06];
  const burnBot: [number, number, number] = [0.16, -0.025, 1.06];
  pushMirrorTri(v, spineTail, canopyAft, burnTop);
  pushMirrorTri(v, canopyAft, intakeRearTop, burnTop);
  pushMirrorTri(v, intakeRearTop, chineRear, burnTop);
  pushMirrorTri(v, chineRear, chineLow, burnBot);
  pushMirrorTri(v, chineRear, burnBot, burnTop);
  pushMirrorTri(v, keelTail, burnBot, chineLow);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));

  const vertCount = v.length / 3;
  const uvs = new Float32Array(vertCount * 2);
  for (let i = 0; i < vertCount; i++) {
    uvs[i * 2] = v[i * 3] * 0.42 + 0.5;
    uvs[i * 2 + 1] = v[i * 3 + 2] * 0.36 + 0.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildMachinedTrimGeometry(): THREE.BufferGeometry {
  const v: number[] = [];

  // Machined dorsal spine ridge catching overhead skylight blades
  const s0: [number, number, number] = [0.0, 0.032, -1.78];
  const s1L: [number, number, number] = [0.026, 0.224, -0.62];
  const s2L: [number, number, number] = [0.030, 0.274, 0.12];
  const s3L: [number, number, number] = [0.026, 0.164, 0.86];
  const s4L: [number, number, number] = [0.022, 0.126, 1.06];

  const c1: [number, number, number] = [0.0, 0.232, -0.62];
  const c2: [number, number, number] = [0.0, 0.282, 0.12];
  const c3: [number, number, number] = [0.0, 0.172, 0.86];
  const c4: [number, number, number] = [0.0, 0.132, 1.06];

  pushMirrorTri(v, s0, s1L, c1);
  pushMirrorTri(v, c1, s1L, s2L);
  pushMirrorTri(v, c1, s2L, c2);
  pushMirrorTri(v, c2, s2L, s3L);
  pushMirrorTri(v, c2, s3L, c3);
  pushMirrorTri(v, c3, s3L, s4L);
  pushMirrorTri(v, c3, s4L, c4);

  // Twin shoulder chine titanium crease strips (catching light directly from behind)
  const sh0: [number, number, number] = [0.335, 0.145, 0.12];
  const sh0Out: [number, number, number] = [0.358, 0.135, 0.13];
  const sh1: [number, number, number] = [0.305, 0.116, 1.035];
  const sh1Out: [number, number, number] = [0.328, 0.105, 1.035];
  pushMirrorTri(v, sh0, sh0Out, sh1);
  pushMirrorTri(v, sh0Out, sh1Out, sh1);

  // Swept leading-edge wing chamfer blades
  const w0: [number, number, number] = [0.23, 0.036, -0.58];
  const w0In: [number, number, number] = [0.26, 0.044, -0.51];
  const w1: [number, number, number] = [0.86, 0.004, 0.41];
  const w1In: [number, number, number] = [0.82, 0.013, 0.46];
  const w2: [number, number, number] = [1.25, -0.052, 0.855];
  const w2In: [number, number, number] = [1.19, -0.048, 0.90];
  pushMirrorTri(v, w0, w1, w0In);
  pushMirrorTri(v, w0In, w1, w1In);
  pushMirrorTri(v, w1, w2, w1In);
  pushMirrorTri(v, w1In, w2, w2In);

  // Slim fin leading-edge & trailing-edge highlights
  const f0: [number, number, number] = [0.25, 0.14, 0.335];
  const f0In: [number, number, number] = [0.265, 0.134, 0.395];
  const f1: [number, number, number] = [0.464, 0.39, 0.875];
  const f1In: [number, number, number] = [0.468, 0.376, 0.93];
  const f2: [number, number, number] = [0.478, 0.368, 1.125];
  pushMirrorTri(v, f0, f0In, f1);
  pushMirrorTri(v, f0In, f1In, f1);
  pushMirrorTri(v, f1, f1In, f2);

  // Sculpted machined dark-titanium nozzle shroud framing recessed afterburner slit
  const nTopOut: [number, number, number] = [0.22, 0.115, 1.055];
  const nTopLip: [number, number, number] = [0.195, 0.098, 1.115];
  const nTopCtrOut: [number, number, number] = [0.0, 0.125, 1.055];
  const nTopCtrLip: [number, number, number] = [0.0, 0.106, 1.115];

  const nSideOut: [number, number, number] = [0.245, 0.032, 1.055];
  const nSideLip: [number, number, number] = [0.215, 0.032, 1.115];

  const nBotOut: [number, number, number] = [0.195, -0.042, 1.055];
  const nBotLip: [number, number, number] = [0.168, -0.028, 1.115];
  const nBotCtrOut: [number, number, number] = [0.0, -0.052, 1.055];
  const nBotCtrLip: [number, number, number] = [0.0, -0.036, 1.115];

  // Outer nozzle shroud beveled cowl
  pushMirrorTri(v, nTopCtrOut, nTopOut, nTopCtrLip);
  pushMirrorTri(v, nTopOut, nTopLip, nTopCtrLip);
  pushMirrorTri(v, nTopOut, nSideOut, nTopLip);
  pushMirrorTri(v, nSideOut, nSideLip, nTopLip);
  pushMirrorTri(v, nSideOut, nBotOut, nSideLip);
  pushMirrorTri(v, nBotOut, nBotLip, nSideLip);
  pushMirrorTri(v, nBotOut, nBotCtrOut, nBotLip);
  pushMirrorTri(v, nBotCtrOut, nBotCtrLip, nBotLip);

  // Rear nozzle rim bezel thickness (visible straight-on from chase camera)
  const nTopIn: [number, number, number] = [0.175, 0.084, 1.105];
  const nTopCtrIn: [number, number, number] = [0.0, 0.090, 1.105];
  const nSideIn: [number, number, number] = [0.192, 0.032, 1.105];
  const nBotIn: [number, number, number] = [0.150, -0.018, 1.105];
  const nBotCtrIn: [number, number, number] = [0.0, -0.024, 1.105];

  pushMirrorTri(v, nTopCtrLip, nTopLip, nTopCtrIn);
  pushMirrorTri(v, nTopLip, nTopIn, nTopCtrIn);
  pushMirrorTri(v, nTopLip, nSideLip, nTopIn);
  pushMirrorTri(v, nSideLip, nSideIn, nTopIn);
  pushMirrorTri(v, nSideLip, nBotLip, nSideIn);
  pushMirrorTri(v, nBotLip, nBotIn, nSideIn);
  pushMirrorTri(v, nBotLip, nBotCtrLip, nBotIn);
  pushMirrorTri(v, nBotCtrLip, nBotCtrIn, nBotIn);

  // Twin rear lower aero diffuser strakes
  const d0: [number, number, number] = [0.14, -0.05, 0.72];
  const d1: [number, number, number] = [0.15, -0.095, 1.07];
  const d2: [number, number, number] = [0.17, -0.045, 1.07];
  pushMirrorTri(v, d0, d2, d1);
  pushMirrorTri(v, d0, d1, d2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildAfterburnerGeometry(): THREE.BufferGeometry {
  // Recessed trapezoidal exhaust slit nestled inside the titanium nozzle shroud
  const positions = new Float32Array([
    -0.178, 0.084, 1.088,
     0.178, 0.084, 1.088,
     0.150, -0.020, 1.088,

    -0.178, 0.084, 1.088,
     0.150, -0.020, 1.088,
    -0.150, -0.020, 1.088,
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
  public readonly nozzleLocalOffset = new THREE.Vector3(0, 0.032, 1.11);
  public readonly leftTipLocalOffset = new THREE.Vector3(-1.20, -0.062, 0.96);
  public readonly rightTipLocalOffset = new THREE.Vector3(1.20, -0.062, 0.96);

  private readonly afterburnerMat: THREE.ShaderMaterial;
  private readonly carbonNormal: THREE.CanvasTexture;
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor() {
    this.carbonNormal = createCarbonNormalMap();
    this.disposables.push(this.carbonNormal);

    const hullGeo = buildHullGeometry();
    const hullMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#040507'),
      roughness: 0.44,
      metalness: 0.28,
      normalMap: this.carbonNormal,
      normalScale: new THREE.Vector2(0.30, 0.30),
      envMapIntensity: 0.28,
      flatShading: true,
    });

    // Inject selective chamfer/edge skylight rim without washing out flat horizontal wing planes
    hullMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vCraftWorldPos;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vCraftWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vCraftWorldPos;`
        )
        .replace(
          '#include <tonemapping_fragment>',
          `vec3 craftView = normalize(cameraPosition - vCraftWorldPos);
          vec3 craftFaceN = normalize(cross(dFdx(vCraftWorldPos), dFdy(vCraftWorldPos)));
          float craftNdv = clamp(abs(dot(craftFaceN, craftView)), 0.0, 1.0);
          float craftRim = pow(1.0 - craftNdv, 5.5);
          float nonFlatWing = 1.0 - smoothstep(0.84, 0.98, abs(craftFaceN.y)) * 0.78;
          float craftSkyCatch = (smoothstep(-0.15, 0.72, craftFaceN.y) * 0.8 + 0.2) * nonFlatWing;
          gl_FragColor.rgb += vec3(0.95, 0.94, 0.91) * craftRim * craftSkyCatch * 0.22;
          #include <tonemapping_fragment>`
        );
    };

    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    this.group.add(hullMesh);
    this.disposables.push(hullGeo, hullMat);

    const trimGeo = buildMachinedTrimGeometry();
    const trimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3A3D45'),
      roughness: 0.18,
      metalness: 0.95,
      envMapIntensity: 2.15,
      flatShading: true,
    });
    const trimMesh = new THREE.Mesh(trimGeo, trimMat);
    this.group.add(trimMesh);
    this.disposables.push(trimGeo, trimMat);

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
