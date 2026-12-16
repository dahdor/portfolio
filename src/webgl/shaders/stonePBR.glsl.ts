import * as THREE from 'three';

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
  // Quintic smoothstep eliminates C1 cell-edge creases in gradient perturbation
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
  const float e = 0.015;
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
    uHonedRoughness: { value: opts.honedRoughness },
    uRawRoughness: { value: opts.rawRoughness },
    uVeinStrength: { value: opts.veinStrength },
    uIsBasalt: { value: opts.isBasalt ? 1 : 0 },
  };

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.baseColor),
    roughness: opts.honedRoughness,
    metalness: opts.metalness ?? (opts.isBasalt ? 0.05 : 0.01),
    envMapIntensity: opts.envMapIntensity ?? (opts.isBasalt ? 0.85 : 0.62),
  });

  material.customProgramCacheKey = () => (opts.isBasalt ? 'non-finito-basalt-v2' : 'non-finito-tufa-v2');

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
        attribute float aStencilMask;
        varying vec3 vObjPos;
        varying float vRawMask;
        varying float vChiselMask;
        varying float vCavityAo;
        varying float vStencilMask;
        varying vec2 vStencilUv;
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
        vRawMask = aRawMask;
        vChiselMask = aChiselMask;
        vCavityAo = aCavityAo;
        vStencilMask = aStencilMask;
        vStencilUv = uv;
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
        uniform float uHonedRoughness;
        uniform float uRawRoughness;
        uniform float uVeinStrength;
        uniform float uIsBasalt;

        varying vec3 vObjPos;
        varying float vRawMask;
        varying float vChiselMask;
        varying float vCavityAo;
        varying float vStencilMask;
        varying vec2 vStencilUv;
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
        // Delicate domain-warped 3D mineral veining running seamlessly across cut dihedral corners
        vec3 pWarp = vObjPos * 2.15;
        float warpA = fbmStone(pWarp + vec3(2.1, -1.4, 3.7));
        float warpB = fbmStone(pWarp * 1.45 + vec3(warpA * 1.9));
        float veinSignal = abs(sin((vObjPos.x * 3.4 + vObjPos.y * 1.7 - vObjPos.z * 2.2) + warpB * 4.8));
        float vein = pow(1.0 - clamp(veinSignal, 0.0, 1.0), 15.0) * uVeinStrength;

        // Subtle organic mineral tonal variation (smooth, anti-aliased)
        float broadVar = fbmStone(vObjPos * 4.2) - 0.5;
        float fineGrain = vnoise3(vObjPos * 22.0) - 0.5;

        vec3 stoneCol = uBaseColor;
        stoneCol = mix(stoneCol, uVeinColor, vein * (1.0 - vRawMask * 0.5));
        stoneCol += (broadVar * 0.018 + fineGrain * 0.012) * (uIsBasalt > 0.5 ? 0.55 : 1.4);

        // Chisel flutes catch whisper-fine stone dust striations along tool grooves
        if (vChiselMask > 0.01) {
          float fluteDust = vnoise3(vObjPos * vec3(10.0, 38.0, 10.0));
          stoneCol = mix(stoneCol, uVeinColor * 0.35, vChiselMask * fluteDust * 0.16);
        }

        // Raw quarry faces gather subtle pale chalky dust in fractured recesses
        float rawDust = vRawMask * (0.28 + 0.72 * (1.0 - vCavityAo));
        stoneCol = mix(stoneCol, uDustColor, rawDust * (uIsBasalt > 0.5 ? 0.22 : 0.24));

        // Baked cellular vertex AO
        float aoFactor = mix(0.58, 1.03, clamp(vCavityAo, 0.0, 1.0));
        stoneCol *= aoFactor;

        // Recessed lapidary stencil cavity shading
        vec4 stencilSample = vec4(0.5, 0.5, 1.0, 1.0);
        if (vStencilMask > 0.02) {
          stencilSample = texture2D(uStencilAtlas, vStencilUv);
          float groove = (1.0 - stencilSample.a) * vStencilMask;
          float cavityDark = uIsBasalt > 0.5 ? 0.62 : 0.46;
          stoneCol *= (1.0 - groove * cavityDark);
        }

        // Surgical vermilion mason's quarry chalk line (in linear color space for true #D92626)
        float chalkNoise = (vnoise3(vObjPos * 34.0) - 0.5) * 0.0055;
        float planeDist = abs(dot(vObjPos, uCutPlaneNormal) - uCutPlaneOffset + chalkNoise);
        float lineWidth = mix(0.0044, 0.0085, uTension);
        float lineCore = 1.0 - smoothstep(lineWidth * 0.32, lineWidth, planeDist);
        float chalkBreakup = smoothstep(0.16, 0.58, vnoise3(vObjPos * 56.0));
        float lineAlpha = lineCore * mix(0.72, 1.0, chalkBreakup) * clamp(uLineBaseOpacity + uTension * 0.85, 0.0, 1.0);
        vec3 vermilionLinear = vec3(0.68, 0.018, 0.018);
        stoneCol = mix(stoneCol, vermilionLinear, lineAlpha);

        diffuseColor.rgb = stoneCol;
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        float pitNoise = fbmStone(vObjPos * 14.0);
        float honedR = uHonedRoughness + (pitNoise - 0.5) * 0.09 - vChiselMask * 0.04;
        float rawR = uRawRoughness + (pitNoise - 0.5) * 0.07;
        roughnessFactor = clamp(mix(honedR, rawR, vRawMask), 0.26, 0.98);
        `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        // Smooth analytical object-space stone grain normal perturbation (zero 2x2 pixel-quad aliasing)
        float grainFreq = mix(11.0, 16.0, vRawMask);
        float grainAmp = mix(0.014, 0.055, vRawMask) * (uIsBasalt > 0.5 ? 0.85 : 1.15);
        vec3 objGrad = stoneGrad3(vObjPos * grainFreq);
        vec3 viewGrad = vNormCol0 * objGrad.x + vNormCol1 * objGrad.y + vNormCol2 * objGrad.z;
        normal = normalize(normal - viewGrad * grainAmp);

        // Stencil recessed normal perturbation in screen-space cotangent frame
        if (vStencilMask > 0.02) {
          vec3 stN = stencilSample.rgb * 2.0 - 1.0;
          vec3 posV = -vViewPosition;
          vec3 dPosX = dFdx(posV);
          vec3 dPosY = dFdy(posV);
          vec2 dUvX = dFdx(vStencilUv);
          vec2 dUvY = dFdy(vStencilUv);
          float uvDet = dUvX.x * dUvY.y - dUvX.y * dUvY.x;
          if (abs(uvDet) > 1e-7) {
            vec3 T = normalize((dPosX * dUvY.y - dPosY * dUvX.y) / uvDet);
            vec3 B = normalize((-dPosX * dUvY.x + dPosY * dUvX.x) / uvDet);
            float sStr = uStencilStrength * vStencilMask;
            normal = normalize(normal + (T * stN.x + B * stN.y) * sStr);
          }
        }
        `,
      );
  };

  return { material, uniforms };
}
