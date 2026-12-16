import * as THREE from 'three';

export function createRodMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 1.25,
  });

  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aRodData;
attribute float aSwayEnergy;
varying vec4 vRodData;
varying float vSwayEnergy;
varying float vLocalY;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vec4 rodLocalPos = vec4(transformed, 1.0);
float invLenSq = 1.0 / max(aRodData.z * aRodData.z, 0.04);
vec3 rodLocalNormal = vec3(objectNormal.x, objectNormal.y * invLenSq, objectNormal.z);
#ifdef USE_INSTANCING
  rodLocalPos = instanceMatrix * rodLocalPos;
  rodLocalNormal = mat3(instanceMatrix) * rodLocalNormal;
#endif
vec4 rodWorldPos = modelMatrix * rodLocalPos;
vWorldPos = rodWorldPos.xyz;
vWorldNormal = normalize(mat3(modelMatrix) * rodLocalNormal + vec3(0.0, 1e-5, 0.0));
vLocalY = position.y;
vRodData = aRodData;
vSwayEnergy = aSwayEnergy;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec4 vRodData;
varying float vSwayEnergy;
varying float vLocalY;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float restY = vLocalY * vRodData.z;
float r3d = length(vec3(vRodData.x, restY, vRodData.y));
float aaCore = max(fwidth(r3d), 0.004);
float coreMask = 1.0 - smoothstep(1.48 - aaCore, 1.48 + aaCore, r3d);

float styleIdx = floor(vRodData.w + 0.5);
float isChroma = step(1.5, styleIdx);
float isPorcelain = step(0.5, styleIdx - isChroma * 2.0);

vec3 obsidian = vec3(0.011, 0.012, 0.015);
vec3 porcelain = vec3(0.913, 0.888, 0.823);
vec3 vermilion = vec3(0.738, 0.025, 0.014);
vec3 shellCol = mix(obsidian, porcelain, isPorcelain);

vec3 V = normalize(cameraPosition - vWorldPos + vec3(0.0, 0.0, 1e-5));
vec3 N = normalize(vWorldNormal + vec3(0.0, 1e-5, 0.0));
vec3 camRight = normalize(cross(vec3(0.0, 1.0, 0.0), V) + vec3(1e-5, 0.0, 0.0));
float ndv = clamp(dot(N, V), 0.0, 1.0);
float fresnel = pow(max(1.0 - ndv, 1e-5), 1.55);
float side = dot(N, camRight);
float safeVz = abs(V.z) < 1e-5 ? 1e-5 : V.z;
float azimWave = 0.5 + 0.5 * sin(atan(V.x, safeVz) * 3.5 + vRodData.x * 1.15 - vRodData.y * 0.65);
vec3 radialXZ = normalize(vec3(vRodData.x, 0.0, vRodData.y) + vec3(1e-5, 0.0, 0.0));
float sphereSide = dot(radialXZ, camRight);
float motionGate = clamp(0.55 + vSwayEnergy * 0.45, 0.55, 1.0);
float induceMask = isChroma * (1.0 - coreMask) * motionGate * (0.55 + 0.45 * azimWave);

vec3 ochre = vec3(0.768, 0.323, 0.013);
vec3 cobalt = vec3(0.013, 0.078, 0.687);
float ochreBias = 0.84 + 0.32 * clamp(-sphereSide, 0.0, 1.0);
float cobaltBias = 0.84 + 0.32 * clamp(sphereSide, 0.0, 1.0);
float wOchre = clamp(smoothstep(0.12, 0.72, -side) * fresnel * induceMask * 0.76 * ochreBias, 0.0, 0.88);
float wCobalt = clamp(smoothstep(0.12, 0.72, side) * fresnel * induceMask * 0.72 * cobaltBias, 0.0, 0.84);

shellCol = mix(shellCol, ochre, wOchre);
shellCol = mix(shellCol, cobalt, wCobalt);
vec3 finalPigment = mix(shellCol, vermilion, coreMask);

float sphereAO = mix(0.66, 1.0, smoothstep(0.35, 2.55, r3d));
float coreAO = mix(0.76, 1.0, smoothstep(0.25, 1.48, r3d));
float ao = mix(sphereAO, coreAO, coreMask);
float heightShade = mix(0.92, 1.03, smoothstep(0.7, 5.7, vWorldPos.y));
float floorBounce = 1.0 - smoothstep(0.65, 2.5, vWorldPos.y);
diffuseColor.rgb = finalPigment * ao * heightShade + 0.042 * floorBounce * vec3(0.871, 0.847, 0.791);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float shellRough = mix(0.34, 0.28, isPorcelain);
roughnessFactor = mix(shellRough, 0.32, coreMask);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
float shellMetal = mix(0.36, 0.10, isPorcelain);
metalnessFactor = mix(shellMetal, 0.14, coreMask);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += (wOchre * ochre * 0.38 + wCobalt * cobalt * 0.42) + coreMask * 0.032 * vermilion;`,
      );
  };

  material.customProgramCacheKey = () => 'esfera-rod-v3';
  return material;
}
