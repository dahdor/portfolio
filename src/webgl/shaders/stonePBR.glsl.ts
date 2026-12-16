import * as THREE from 'three';
import type { StencilSlot } from '../StencilAtlas';

export interface StencilProjection {
  planeNormal: THREE.Vector3;
  planeOffset: number;
  planeTolerance: number;
  center: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  width: number;
  height: number;
  slot: StencilSlot;
}

export interface StoneMaterialUniforms {
  uBaseColor: { value: THREE.Color };
  uVeinColor: { value: THREE.Color };
  uDustColor: { value: THREE.Color };
  uCutPlaneNormal: { value: THREE.Vector3 };
  uCutPlaneOffset: { value: number };
  uTension: { value: number };
  uLineBaseOpacity: { value: number };
  uStencilAtlas: { value: THREE.Texture };
  uStencilStrength: { value: number };
  uStencilEnabled: { value: number };
  uStencilPlaneNormal: { value: THREE.Vector3 };
  uStencilPlaneOffset: { value: number };
  uStencilPlaneTol: { value: number };
  uStencilCenter: { value: THREE.Vector3 };
  uStencilRight: { value: THREE.Vector3 };
  uStencilUp: { value: THREE.Vector3 };
  uStencilSize: { value: THREE.Vector2 };
  uStencilSlot: { value: THREE.Vector4 };
  uHonedRoughness: { value: number };
  uRawRoughness: { value: number };
  uVeinStrength: { value: number };
  uIsBasalt: { value: number };
}

export interface StoneMaterialOptions {
  baseColor: string;
  veinColor: string;
  dustColor: string;
  cutPlaneNormal: THREE.Vector3;
  cutPlaneOffset: number;
  lineBaseOpacity: number;
  stencilAtlas: THREE.Texture;
  stencilStrength: number;
  stencilProjection?: StencilProjection;
  honedRoughness: number;
  rawRoughness: number;
  veinStrength: number;
  isBasalt: boolean;
  metalness?: number;
  envMapIntensity?: number;
}

const NOISE_GLSL = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  return mix(
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

float fbmStone(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise3(p);
    p = p * 2.04 + vec3(13.1, 7.7, 5.3);
    a *= 0.5;
  }
  return v;
}

vec3 stoneGrad3(vec3 p) {
  const float e = 0.014;
  float c = vnoise3(p);
  return vec3(
    vnoise3(p + vec3(e, 0.0, 0.0)) - c,
    vnoise3(p + vec3(0.0, e, 0.0)) - c,
    vnoise3(p + vec3(0.0, 0.0, e)) - c
  ) / e;
}
`;

export function createStoneMaterial(opts: StoneMaterialOptions): {
  material: THREE.MeshStandardMaterial;
  uniforms: StoneMaterialUniforms;
} {
  const proj = opts.stencilProjection;
  const uniforms: StoneMaterialUniforms = {
    uBaseColor: { value: new THREE.Color(opts.baseColor) },
    uVeinColor: { value: new THREE.Color(opts.veinColor) },
    uDustColor: { value: new THREE.Color(opts.dustColor) },
    uCutPlaneNormal: { value: opts.cutPlaneNormal.clone().normalize() },
    uCutPlaneOffset: { value: opts.cutPlaneOffset },
    uTension: { value: 0 },
    uLineBaseOpacity: { value: opts.lineBaseOpacity },
    uStencilAtlas: { value: opts.stencilAtlas },
    uStencilStrength: { value: opts.stencilStrength },
    uStencilEnabled: { value: proj ? 1 : 0 },
    uStencilPlaneNormal: { value: proj ? proj.planeNormal.clone().normalize() : new THREE.Vector3(0, 0, 1) },
    uStencilPlaneOffset: { value: proj ? proj.planeOffset : 0 },
    uStencilPlaneTol: { value: proj ? proj.planeTolerance : 0.06 },
    uStencilCenter: { value: proj ? proj.center.clone() : new THREE.Vector3() },
    uStencilRight: { value: proj ? proj.right.clone().normalize() : new THREE.Vector3(1, 0, 0) },
    uStencilUp: { value: proj ? proj.up.clone().normalize() : new THREE.Vector3(0, 1, 0) },
    uStencilSize: { value: proj ? new THREE.Vector2(proj.width, proj.height) : new THREE.Vector2(1, 1) },
    uStencilSlot: {
      value: proj
        ? new THREE.Vector4(
            proj.slot.uMin,
            proj.slot.vMin,
            proj.slot.uMax - proj.slot.uMin,
            proj.slot.vMax - proj.slot.vMin,
          )
        : new THREE.Vector4(0, 0, 1, 1),
    },
    uHonedRoughness: { value: opts.honedRoughness },
    uRawRoughness: { value: opts.rawRoughness },
    uVeinStrength: { value: opts.veinStrength },
    uIsBasalt: { value: opts.isBasalt ? 1 : 0 },
  };

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.baseColor),
    roughness: opts.honedRoughness,
    metalness: opts.metalness ?? 0.01,
    envMapIntensity: opts.envMapIntensity ?? (opts.isBasalt ? 0.42 : 0.36),
  });

  material.customProgramCacheKey = () => (opts.isBasalt ? 'non-finito-basalt-v4' : 'non-finito-tufa-v4');

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute float aRawMask;
        attribute float aChiselMask;
        attribute float aCavityAo;
        varying vec3 vObjPos;
        varying vec3 vObjNormal;
        varying float vRawMask;
        varying float vChiselMask;
        varying float vCavityAo;
        varying vec3 vNormCol0;
        varying vec3 vNormCol1;
        varying vec3 vNormCol2;
        `,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vObjPos = position;
        vObjNormal = normalize(normal);
        vRawMask = aRawMask;
        vChiselMask = aChiselMask;
        vCavityAo = aCavityAo;
        vNormCol0 = normalMatrix[0];
        vNormCol1 = normalMatrix[1];
        vNormCol2 = normalMatrix[2];
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform vec3 uBaseColor;
        uniform vec3 uVeinColor;
        uniform vec3 uDustColor;
        uniform vec3 uCutPlaneNormal;
        uniform float uCutPlaneOffset;
        uniform float uTension;
        uniform float uLineBaseOpacity;
        uniform sampler2D uStencilAtlas;
        uniform float uStencilStrength;
        uniform float uStencilEnabled;
        uniform vec3 uStencilPlaneNormal;
        uniform float uStencilPlaneOffset;
        uniform float uStencilPlaneTol;
        uniform vec3 uStencilCenter;
        uniform vec3 uStencilRight;
        uniform vec3 uStencilUp;
        uniform vec2 uStencilSize;
        uniform vec4 uStencilSlot;
        uniform float uHonedRoughness;
        uniform float uRawRoughness;
        uniform float uVeinStrength;
        uniform float uIsBasalt;

        varying vec3 vObjPos;
        varying vec3 vObjNormal;
        varying float vRawMask;
        varying float vChiselMask;
        varying float vCavityAo;
        varying vec3 vNormCol0;
        varying vec3 vNormCol1;
        varying vec3 vNormCol2;

        ${NOISE_GLSL}
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        // Subtle geological mineral strata & fine feldspar veins (never electric or glossy)
        vec3 pWarp = vObjPos * 1.95;
        float warpA = fbmStone(pWarp + vec3(2.1, -1.4, 3.7));
        float warpB = fbmStone(pWarp * 1.38 + vec3(warpA * 1.65));
        float strataCoord = (vObjPos.x * 2.8 + vObjPos.y * 1.6 - vObjPos.z * 1.9) + warpB * 4.2;
        float veinSignal = abs(sin(strataCoord));
        float fineVein = pow(1.0 - clamp(veinSignal, 0.0, 1.0), 22.0) * 0.68;
        float mineralCloud = smoothstep(0.32, 0.78, warpB) * 0.32;
        float vein = (fineVein + mineralCloud) * uVeinStrength;

        // Multi-scale volcanic pore / travertine sedimentary grain
        float broadVar = fbmStone(vObjPos * 3.8) - 0.5;
        float fineGrain = vnoise3(vObjPos * 26.0) - 0.5;
        float microPore = vnoise3(vObjPos * 62.0) - 0.5;

        vec3 stoneCol = uBaseColor;
        stoneCol = mix(stoneCol, uVeinColor, vein * (1.0 - vRawMask * 0.55));
        stoneCol += (broadVar * 0.022 + fineGrain * 0.011 + microPore * 0.007) * (uIsBasalt > 0.5 ? 0.52 : 1.35);

        // Per-fragment left-flank gradina toothed-chisel flutes (analytical plane mask, crisp museum toolmarks)
        float activeFlute = 0.0;
        float fluteVal = 0.0;
        float flutePhase = 0.0;
        float fluteStroke = 1.0;
        if (uIsBasalt > 0.5 && vRawMask < 0.25) {
          vec3 fluteN = normalize(vec3(-0.91, 0.09, 0.405));
          float distFlute = abs(dot(vObjPos, fluteN) - 0.60);
          float flutePlane = 1.0 - smoothstep(0.008, 0.022, distFlute);
          float fluteFacing = smoothstep(0.72, 0.90, dot(normalize(vObjNormal), fluteN));
          float fluteSpan = smoothstep(-0.32, -0.18, vObjPos.y) * (1.0 - smoothstep(1.04, 1.18, vObjPos.y));
          float fluteMask = flutePlane * fluteFacing * fluteSpan * (1.0 - smoothstep(0.02, 0.20, vRawMask));
          flutePhase = vObjPos.y * 92.0 + vObjPos.z * 18.0 + (vnoise3(vObjPos * 5.2) - 0.5) * 0.85;
          fluteStroke = 0.76 + 0.24 * vnoise3(vec3(vObjPos.x * 4.5, vObjPos.y * 6.0, vObjPos.z * 9.5));
          float fluteAa = 1.0 - smoothstep(1.0, 2.8, fwidth(flutePhase));
          fluteVal = (sin(flutePhase) * 0.74 + sin(flutePhase * 2.0 + 0.35) * 0.20) * fluteStroke;
          activeFlute = fluteMask * fluteAa;
          if (activeFlute > 0.01) {
            float grooveValley = smoothstep(0.25, -0.82, fluteVal);
            float grooveDust = grooveValley * (0.55 + 0.45 * vnoise3(vObjPos * 36.0));
            stoneCol = mix(stoneCol, uDustColor * 0.92, activeFlute * grooveDust * 0.058);
          }
        }

        // Raw quarry faces gather subtle pale mineral dust in recessed fractures; limestone deepens crevices
        float cavityDepth = 1.0 - clamp(vCavityAo, 0.0, 1.0);
        if (uIsBasalt > 0.5) {
          float rawDust = vRawMask * (0.14 + 0.55 * cavityDepth);
          stoneCol = mix(stoneCol, uDustColor, rawDust * 0.18);
          stoneCol *= mix(0.52, 1.02, clamp(vCavityAo, 0.0, 1.0));
        } else {
          // Weathered travertine/limestone crevices darken warmly toward #8A8276
          float creviceWeight = smoothstep(0.08, 0.72, cavityDepth);
          stoneCol = mix(stoneCol, uDustColor, creviceWeight * 0.62);
          stoneCol *= mix(0.72, 1.03, clamp(vCavityAo, 0.0, 1.0));
        }

        // Strict fragment-space planar stencil projection (zero vertex-UV triangle interpolation bleed)
        vec4 stencilSample = vec4(0.5, 0.5, 1.0, 1.0);
        float stencilMask = 0.0;
        if (uStencilEnabled > 0.5 && vRawMask < 0.42) {
          vec3 relSt = vObjPos - uStencilCenter;
          float uLocal = dot(relSt, uStencilRight) / uStencilSize.x + 0.5;
          float vLocal = dot(relSt, uStencilUp) / uStencilSize.y + 0.5;
          float planeDistSt = abs(dot(vObjPos, uStencilPlaneNormal) - uStencilPlaneOffset);
          float facingSt = dot(normalize(vObjNormal), uStencilPlaneNormal);

          if (
            uLocal > 0.02 && uLocal < 0.98 &&
            vLocal > 0.02 && vLocal < 0.98 &&
            planeDistSt < uStencilPlaneTol &&
            facingSt > 0.62
          ) {
            vec2 atlasUv = uStencilSlot.xy + vec2(uLocal, vLocal) * uStencilSlot.zw;
            stencilSample = texture2D(uStencilAtlas, atlasUv);
            float edgeFade =
              smoothstep(0.02, 0.06, uLocal) *
              (1.0 - smoothstep(0.94, 0.98, uLocal)) *
              smoothstep(0.02, 0.07, vLocal) *
              (1.0 - smoothstep(0.93, 0.98, vLocal)) *
              (1.0 - smoothstep(uStencilPlaneTol * 0.65, uStencilPlaneTol, planeDistSt));
            stencilMask = edgeFade;

            float rawGroove = clamp(1.0 - stencilSample.a, 0.0, 1.0);
            float groove = smoothstep(0.04, 0.94, rawGroove) * stencilMask;
            float cavityDark = uIsBasalt > 0.5 ? 0.56 : 0.48;
            stoneCol *= (1.0 - groove * cavityDark);
          }
        }

        // Thin architectural vermilion mason's chalk line with fwidth AA and front-only gating on outer shells
        float jitterAmp = uIsBasalt > 0.5 ? 0.0032 : 0.0018;
        float chalkJitter = (vnoise3(vObjPos * 38.0) - 0.5) * jitterAmp;
        float planeDist = abs(dot(vObjPos, uCutPlaneNormal) - uCutPlaneOffset + chalkJitter);
        float pdFw = max(fwidth(planeDist), 0.0005);
        float baseWidth = mix(0.0028, 0.0056, uTension);
        float aaOuter = max(baseWidth, pdFw * 1.45);
        float aaInner = min(aaOuter * 0.42, max(baseWidth * 0.28, pdFw * 0.45));
        float lineCore = 1.0 - smoothstep(aaInner, aaOuter, planeDist);
        float coverageScale = clamp(baseWidth / max(aaOuter, 0.0001), 0.58, 1.0);
        float chalkGrain = smoothstep(0.20, 0.65, vnoise3(vObjPos * 74.0) * 0.65 + vnoise3(vObjPos * 28.0) * 0.35);
        float creviceMask = smoothstep(0.46, 0.84, clamp(vCavityAo, 0.0, 1.0));
        float shellFrontGate = uIsBasalt > 0.5
          ? 1.0
          : smoothstep(0.35, 0.58, dot(normalize(vObjNormal), vec3(0.0, 0.0, 1.0)));
        float lineAlpha =
          lineCore *
          coverageScale *
          shellFrontGate *
          mix(0.45, 1.0, chalkGrain) *
          mix(0.55, 1.0, creviceMask) *
          clamp(uLineBaseOpacity + uTension * 0.75, 0.0, 1.0);
        vec3 vermilionLinear = vec3(0.58, 0.02, 0.018);
        stoneCol = mix(stoneCol, vermilionLinear, lineAlpha);

        diffuseColor.rgb = stoneCol;
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float pitNoise = fbmStone(vObjPos * 16.0);
        float fluteRough = activeFlute > 0.01 ? smoothstep(0.2, -0.8, fluteVal) * activeFlute * 0.09 : 0.0;
        float honedR = uHonedRoughness + (pitNoise - 0.5) * 0.08 + fluteRough;
        float rawR = uRawRoughness + (pitNoise - 0.5) * 0.06;
        roughnessFactor = clamp(mix(honedR, rawR, vRawMask), 0.44, 0.98);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        // Smooth analytical object-space volcanic pore / travertine micro-grain
        float grainFreq = mix(18.0, 24.0, vRawMask);
        float grainAmp = mix(0.018, 0.058, vRawMask) * (uIsBasalt > 0.5 ? 0.92 : 1.12);
        vec3 objGrad = stoneGrad3(vObjPos * grainFreq);
        vec3 viewGrad = vNormCol0 * objGrad.x + vNormCol1 * objGrad.y + vNormCol2 * objGrad.z;
        normal = normalize(normal - viewGrad * grainAmp);

        // Analytical per-pixel gradina toothed-chisel flute normal perturbation (crisp museum micro-grooves)
        if (activeFlute > 0.01) {
          float dFlute = (cos(flutePhase) * 0.74 + cos(flutePhase * 2.0 + 0.35) * 0.40) * fluteStroke;
          vec3 fluteAxisObj = normalize(vec3(0.0, 92.0, 18.0));
          vec3 fluteAxisView = normalize(vNormCol0 * fluteAxisObj.x + vNormCol1 * fluteAxisObj.y + vNormCol2 * fluteAxisObj.z);
          normal = normalize(normal - fluteAxisView * (dFlute * activeFlute * 0.11));
        }

        // Analytical object-space tangent frame for V-cut lapidary stencil relief
        if (stencilMask > 0.01) {
          vec3 stN = stencilSample.rgb * 2.0 - 1.0;
          float stMag = length(stN.xy);
          if (stMag > 0.012) {
            vec3 T = normalize(vNormCol0 * uStencilRight.x + vNormCol1 * uStencilRight.y + vNormCol2 * uStencilRight.z);
            vec3 B = normalize(vNormCol0 * uStencilUp.x + vNormCol1 * uStencilUp.y + vNormCol2 * uStencilUp.z);
            float sStr = uStencilStrength * stencilMask;
            normal = normalize(normal + (T * stN.x + B * stN.y) * sStr);
          }
        }
        `,
      );
  };

  return { material, uniforms };
}
