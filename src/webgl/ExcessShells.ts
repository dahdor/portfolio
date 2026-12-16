import * as THREE from 'three';
import { fbm3, smoothstep, worleyFacet3 } from './noise3d';
import { splitSharpNormals } from './MonolithBuilder';
import type { StencilKey, StencilSlot } from './StencilAtlas';
import { createStoneMaterial, type StoneMaterialUniforms } from './shaders/stonePBR.glsl';
import { SHELL_THRESHOLDS, type ShellName } from '../state/experienceStore';

interface ShellSpec {
  name: ShellName;
  threshold: number;
  size: [number, number, number];
  restPos: THREE.Vector3;
  restRot: THREE.Euler;
  cleaveDir: THREE.Vector3;
  spinAxis: THREE.Vector3;
  stencilOffsetX: number;
  stencilOffsetY: number;
  cutPlaneNormal: THREE.Vector3;
  cutPlaneOffset: number;
  seedOffset: number;
  topLeftTaper: number;
  topRightTaper: number;
  crownSlope: number;
  bottomMiterIntercept: number | null;
}

const SHELL_SPECS: readonly ShellSpec[] = [
  {
    name: 'NOISE',
    threshold: SHELL_THRESHOLDS[0],
    size: [0.80, 1.06, 0.64],
    restPos: new THREE.Vector3(0.22, 0.77, 0.24),
    restRot: new THREE.Euler(0.01, 0.10, -0.012),
    cleaveDir: new THREE.Vector3(1.65, 0.62, 0.85),
    spinAxis: new THREE.Vector3(0.38, 0.86, -0.52).normalize(),
    stencilOffsetX: 0.03,
    stencilOffsetY: 0.02,
    cutPlaneNormal: new THREE.Vector3(-0.996, -0.08, 0).normalize(),
    cutPlaneOffset: 0.36,
    seedOffset: 1.7,
    topLeftTaper: 0.0,
    topRightTaper: 0.25,
    crownSlope: -0.06,
    bottomMiterIntercept: null,
  },
  {
    name: 'HYPE',
    threshold: SHELL_THRESHOLDS[1],
    size: [0.70, 1.56, 0.68],
    restPos: new THREE.Vector3(-0.37, 0.44, 0.18),
    restRot: new THREE.Euler(-0.008, -0.11, 0.008),
    cleaveDir: new THREE.Vector3(-1.72, 0.28, 0.48),
    spinAxis: new THREE.Vector3(-0.34, -0.8, 0.56).normalize(),
    stencilOffsetX: -0.03,
    stencilOffsetY: 0.07,
    cutPlaneNormal: new THREE.Vector3(0.996, 0.08, 0).normalize(),
    cutPlaneOffset: 0.31,
    seedOffset: 7.3,
    topLeftTaper: 0.27,
    topRightTaper: 0.0,
    crownSlope: 0.06,
    bottomMiterIntercept: -0.24,
  },
  {
    name: 'BLOAT',
    threshold: SHELL_THRESHOLDS[2],
    size: [0.88, 0.64, 0.44],
    restPos: new THREE.Vector3(0.08, 0.02, 0.37),
    restRot: new THREE.Euler(0.01, 0.06, -0.008),
    cleaveDir: new THREE.Vector3(-0.68, -0.36, 1.62),
    spinAxis: new THREE.Vector3(0.84, -0.38, 0.32).normalize(),
    stencilOffsetX: 0.0,
    stencilOffsetY: 0.03,
    cutPlaneNormal: new THREE.Vector3(0.04, 0.999, 0).normalize(),
    cutPlaneOffset: 0.28,
    seedOffset: 13.9,
    topLeftTaper: 0.0,
    topRightTaper: 0.05,
    crownSlope: 0.0,
    bottomMiterIntercept: -0.23,
  },
  {
    name: 'EGO',
    threshold: SHELL_THRESHOLDS[3],
    size: [0.66, 1.14, 0.58],
    restPos: new THREE.Vector3(0.58, 0.48, 0.04),
    restRot: new THREE.Euler(0.0, 0.50, 0.01),
    cleaveDir: new THREE.Vector3(1.58, 0.52, -0.96),
    spinAxis: new THREE.Vector3(-0.52, 0.74, 0.42).normalize(),
    stencilOffsetX: -0.02,
    stencilOffsetY: 0.06,
    cutPlaneNormal: new THREE.Vector3(-0.996, 0.08, 0).normalize(),
    cutPlaneOffset: 0.29,
    seedOffset: 21.4,
    topLeftTaper: 0.02,
    topRightTaper: 0.22,
    crownSlope: -0.06,
    bottomMiterIntercept: -0.14,
  },
];

export interface CleaveEvent {
  index: number;
  name: ShellName;
  worldOrigin: THREE.Vector3;
  normal: THREE.Vector3;
}

interface ShellRuntime {
  spec: ShellSpec;
  restPos: THREE.Vector3;
  mesh: THREE.Mesh;
  uniforms: StoneMaterialUniforms;
  cleaved: boolean;
  cleavedTime: number;
  hoverBoost: number;
  currentTension: number;
  disposables: Array<{ dispose: () => void }>;
}

function createQuarryMantleGeometry(spec: ShellSpec, isMobile: boolean): THREE.BufferGeometry {
  const [w, h, d] = spec.size;
  const segX = isMobile ? 10 : 16;
  const segY = isMobile ? 12 : 18;
  const segZ = isMobile ? 7 : 10;

  const box = new THREE.BoxGeometry(w, h, d, segX, segY, segZ);
  const pos = box.getAttribute('position') as THREE.BufferAttribute;
  const vCount = pos.count;

  const rawMasks = new Float32Array(vCount);
  const chiselMasks = new Float32Array(vCount);
  const cavityAos = new Float32Array(vCount);

  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const s = spec.seedOffset;

  const cosY = Math.cos(spec.restRot.y);
  const sinY = Math.sin(spec.restRot.y);

  for (let i = 0; i < vCount; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / hw;
    const ny = y / hh;
    const nz = z / hd;
    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);

    const isFrontFace = nz > 0.94;

    // Architectural crown taper on upper outer shoulders (~18–22 deg) so 00/04 reads as one cohesive tapered stele mantle
    if (ny > 0.08) {
      const upperT = (ny - 0.08) / 0.92;
      if (nx < 0 && spec.topLeftTaper > 0) {
        const pull = spec.topLeftTaper * upperT * (-nx);
        x += pull;
      } else if (nx > 0 && spec.topRightTaper > 0) {
        const pull = spec.topRightTaper * upperT * nx;
        x -= pull;
      }
      if (spec.crownSlope !== 0) {
        y += nx * spec.crownSlope * upperT;
      }
    }

    // Crisp 45-degree chiseled architectural edge bevels (zero pillow rounding)
    const bevelCutXY = Math.max(0, ax + ay - 1.88) * 0.048;
    const bevelCutXZ = Math.max(0, ax + az - 1.88) * 0.048;
    const bevelCutYZ = Math.max(0, ay + az - 1.88) * 0.048;

    if (bevelCutXY > 0) {
      x -= Math.sign(nx) * bevelCutXY;
      y -= Math.sign(ny) * bevelCutXY;
    }
    if (bevelCutXZ > 0) {
      x -= Math.sign(nx) * bevelCutXZ;
      if (!isFrontFace) z -= Math.sign(nz) * bevelCutXZ;
    }
    if (bevelCutYZ > 0) {
      y -= Math.sign(ny) * bevelCutYZ;
      if (!isFrontFace) z -= Math.sign(nz) * bevelCutYZ;
    }

    // Subtle upward architectural batter on flanks while preserving dead-flat front stencil plane
    const batter = 1 - ny * 0.032;
    x *= batter;
    if (!isFrontFace) {
      z *= batter;
    }

    // Diagonal bottom miter matching the monolith's mason's line so raw basalt base never pierces any slab
    if (spec.bottomMiterIntercept !== null) {
      const wx = spec.restPos.x + x * cosY + z * sinY;
      const minWorldY = 0.315 * wx + spec.bottomMiterIntercept;
      const minLocalY = minWorldY - spec.restPos.y;
      if (y < minLocalY) {
        y = minLocalY;
      }
    }

    // Angular planar quarry fracture facets on sides/back; crisp dressed stone face on front (+z)
    const wf = worleyFacet3(x * 3.4 + s, y * 3.1 - s * 0.4, z * 3.4 + s * 0.7);
    const cellEdge = 1 - Math.min(1, (wf.f2 - wf.f1) * 1.85);
    const strata = fbm3(x * 2.4 + s, y * 6.2, z * 2.4 - s, 3);
    const microChip = fbm3(x * 6.4 - s, y * 6.4 + s, z * 6.4, 2);

    if (isFrontFace) {
      const frontDisp = strata * 0.0042 + microChip * 0.002;
      z = hd + frontDisp;
      rawMasks[i] = 0.24;
      chiselMasks[i] = 0.0;
      cavityAos[i] = 0.84 + 0.16 * smoothstep(0.05, 0.7, 1 - cellEdge);
    } else {
      const fractureDisp =
        cellEdge * 0.032 + wf.planeProj * 0.038 + strata * 0.022 + microChip * 0.01 - 0.012;

      if (ax >= ay && ax >= az) {
        x += Math.sign(nx) * fractureDisp;
      } else if (ay >= ax && ay >= az) {
        y += Math.sign(ny) * fractureDisp * 0.75;
      } else {
        z += Math.sign(nz) * fractureDisp;
      }

      // Re-enforce bottom miter after fracture displacement so bottom vertices stay cleanly above the raw base
      if (spec.bottomMiterIntercept !== null) {
        const wx = spec.restPos.x + x * cosY + z * sinY;
        const minLocalY = 0.315 * wx + spec.bottomMiterIntercept - spec.restPos.y;
        if (y < minLocalY) y = minLocalY;
      }

      rawMasks[i] = 0.88;
      chiselMasks[i] = 0.0;
      const recess = Math.max(0, Math.min(1, 0.56 + cellEdge * 0.34 + wf.planeProj * 0.24));
      cavityAos[i] = 0.48 + 0.52 * recess;
    }

    pos.setXYZ(i, x, y, z);
  }

  box.setAttribute('aRawMask', new THREE.BufferAttribute(rawMasks, 1));
  box.setAttribute('aChiselMask', new THREE.BufferAttribute(chiselMasks, 1));
  box.setAttribute('aCavityAo', new THREE.BufferAttribute(cavityAos, 1));

  // Sharp 22-degree crease angle keeps every chiseled bevel and quarry facet crisp
  const sharp = splitSharpNormals(box, 22);
  box.dispose();
  return sharp;
}

// Compute deterministic outward front-normal push so ZERO monolith vertices can ever pierce a shell's front face
function computeClearanceAdjustedPos(
  spec: ShellSpec,
  shellGeo: THREE.BufferGeometry,
  monolithGeo?: THREE.BufferGeometry,
): THREE.Vector3 {
  const adjusted = spec.restPos.clone();
  if (!monolithGeo) return adjusted;

  shellGeo.computeBoundingBox();
  const bbox = shellGeo.boundingBox!;
  const frontZ = spec.size[2] * 0.5;
  const clearanceMargin = 0.048;

  const quat = new THREE.Quaternion().setFromEuler(spec.restRot);
  const invQuat = quat.clone().invert();
  const monoPos = monolithGeo.getAttribute('position') as THREE.BufferAttribute;
  const localPt = new THREE.Vector3();

  let maxPenetration = 0;
  for (let i = 0; i < monoPos.count; i++) {
    localPt
      .set(monoPos.getX(i), monoPos.getY(i), monoPos.getZ(i))
      .sub(adjusted)
      .applyQuaternion(invQuat);

    if (
      localPt.x >= bbox.min.x - 0.04 &&
      localPt.x <= bbox.max.x + 0.04 &&
      localPt.y >= bbox.min.y - 0.04 &&
      localPt.y <= bbox.max.y + 0.04
    ) {
      const penetration = localPt.z - (frontZ - clearanceMargin);
      if (penetration > maxPenetration) {
        maxPenetration = penetration;
      }
    }
  }

  if (maxPenetration > 0) {
    const frontNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();
    adjusted.addScaledVector(frontNormal, maxPenetration);
  }
  return adjusted;
}

export class ExcessShells {
  readonly group = new THREE.Group();
  private shells: ShellRuntime[] = [];
  private hoveredIndex = -1;
  private tempQuat = new THREE.Quaternion();
  private spinQuat = new THREE.Quaternion();
  private baseQuat = new THREE.Quaternion();
  private worldOriginTmp = new THREE.Vector3();

  constructor(
    stencilAtlas: THREE.Texture,
    slots: Record<StencilKey, StencilSlot>,
    isMobile: boolean,
    monolithGeometry?: THREE.BufferGeometry,
  ) {
    this.group.position.set(0, -0.2, 0);

    SHELL_SPECS.forEach((spec, idx) => {
      const [w, , d] = spec.size;
      const geo = createQuarryMantleGeometry(spec, isMobile);
      const restPos = computeClearanceAdjustedPos(spec, geo, monolithGeometry);
      const stencilW = Math.min(w * 0.74, 0.62);
      const stencilH = stencilW * 0.22;

      const { material, uniforms } = createStoneMaterial({
        baseColor: '#BEB6A6',
        veinColor: '#9E9586',
        dustColor: '#847C70',
        cutPlaneNormal: spec.cutPlaneNormal,
        cutPlaneOffset: spec.cutPlaneOffset,
        lineBaseOpacity: 0.72,
        stencilAtlas,
        stencilStrength: 2.45,
        stencilProjection: {
          planeNormal: new THREE.Vector3(0, 0, 1),
          planeOffset: d * 0.5,
          planeTolerance: 0.048,
          center: new THREE.Vector3(spec.stencilOffsetX, spec.stencilOffsetY, d * 0.5),
          right: new THREE.Vector3(1, 0, 0),
          up: new THREE.Vector3(0, 1, 0),
          width: stencilW,
          height: stencilH,
          slot: slots[spec.name],
        },
        honedRoughness: 0.86,
        rawRoughness: 0.96,
        veinStrength: 0.14,
        isBasalt: false,
        metalness: 0.01,
        envMapIntensity: 0.34,
      });

      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `shell-${spec.name}`;
      mesh.userData.shellIndex = idx;
      mesh.userData.shellName = spec.name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.copy(restPos);
      mesh.rotation.copy(spec.restRot);
      this.group.add(mesh);

      this.shells.push({
        spec,
        restPos,
        mesh,
        uniforms,
        cleaved: false,
        cleavedTime: 0,
        hoverBoost: 0,
        currentTension: 0,
        disposables: [geo, material],
      });
    });
  }

  getInteractiveMeshes(): THREE.Mesh[] {
    return this.shells.filter((s) => !s.cleaved && s.mesh.visible).map((s) => s.mesh);
  }

  setHoveredIndex(index: number): void {
    this.hoveredIndex = index;
  }

  getThresholdFor(index: number): number {
    return SHELL_SPECS[index]?.threshold ?? 0.76;
  }

  setAllCleavedInstant(): void {
    for (const s of this.shells) {
      s.cleaved = true;
      s.cleavedTime = 2;
      s.mesh.visible = false;
      s.mesh.castShadow = false;
    }
  }

  resetAll(): void {
    for (const s of this.shells) {
      s.cleaved = false;
      s.cleavedTime = 0;
      s.hoverBoost = 0;
      s.currentTension = 0;
      s.mesh.visible = true;
      s.mesh.castShadow = true;
      s.mesh.position.copy(s.restPos);
      s.mesh.rotation.copy(s.spec.restRot);
      s.mesh.scale.setScalar(1);
      s.uniforms.uTension.value = 0;
    }
  }

  update(
    scrollProgress: number,
    time: number,
    dt: number,
    reducedMotion: boolean,
    onCleave: (event: CleaveEvent) => void,
  ): number {
    let cleavedCount = 0;
    const tensionBand = 0.14;
    const flightBand = 0.145;

    for (let i = 0; i < this.shells.length; i++) {
      const s = this.shells[i];
      const { spec, mesh, restPos } = s;

      if (reducedMotion) {
        mesh.visible = false;
        mesh.castShadow = false;
        s.cleaved = true;
        cleavedCount++;
        continue;
      }

      const targetHover = this.hoveredIndex === i && !s.cleaved ? 1 : 0;
      s.hoverBoost += (targetHover - s.hoverBoost) * Math.min(1, dt * 10);

      const isNextShell = i === cleavedCount;
      const preStart = spec.threshold - tensionBand;

      if (scrollProgress >= spec.threshold) {
        cleavedCount++;
        if (!s.cleaved) {
          s.cleaved = true;
          s.cleavedTime = 0;
          this.worldOriginTmp.copy(restPos).add(this.group.position);
          onCleave({
            index: i,
            name: spec.name,
            worldOrigin: this.worldOriginTmp.clone(),
            normal: spec.cleaveDir.clone().normalize(),
          });
        } else {
          s.cleavedTime += dt;
        }

        // Hybrid scroll + ballistic fall guarantees cleaved slabs always clear cleanly out of frame by scroll ~0.905
        const scrollFlyT = (scrollProgress - spec.threshold) / flightBand;
        const ballisticFlyT = s.cleavedTime / 0.85;
        const flyT = Math.min(1, Math.max(scrollFlyT, ballisticFlyT));

        if (flyT >= 0.995) {
          mesh.visible = false;
          mesh.castShadow = false;
        } else {
          mesh.visible = true;
          mesh.castShadow = flyT < 0.72;
          const eased = 1 - Math.pow(1 - flyT, 2.15);
          const gravityDrop = -2.95 * flyT * flyT;

          mesh.position.copy(restPos);
          mesh.position.x += spec.cleaveDir.x * eased * 2.25;
          mesh.position.y += spec.cleaveDir.y * eased * 1.35 + gravityDrop;
          mesh.position.z += spec.cleaveDir.z * eased * 1.95;

          this.baseQuat.setFromEuler(spec.restRot);
          this.spinQuat.setFromAxisAngle(spec.spinAxis, eased * 1.72);
          this.tempQuat.multiplyQuaternions(this.spinQuat, this.baseQuat);
          mesh.quaternion.copy(this.tempQuat);

          const shrink = flyT > 0.62 ? 1 - smoothstep(0.62, 1, flyT) * 0.95 : 1;
          mesh.scale.setScalar(Math.max(0.01, shrink));
          s.uniforms.uTension.value = Math.max(0, 1 - flyT * 2.6);
        }
      } else {
        if (s.cleaved) {
          s.cleaved = false;
          s.cleavedTime = 0;
        }
        mesh.visible = true;
        mesh.castShadow = true;
        mesh.scale.setScalar(1);

        const rawTension = smoothstep(preStart, spec.threshold, scrollProgress);
        const tension = Math.min(1, rawTension + s.hoverBoost * 0.42 + (isNextShell ? 0.14 : 0));
        s.currentTension += (tension - s.currentTension) * Math.min(1, dt * 14);
        s.uniforms.uTension.value = s.currentTension;

        const creep = rawTension * 0.062 + s.hoverBoost * 0.02;
        const vibAmp = rawTension > 0.25 ? (rawTension - 0.25) * 0.004 : 0;
        const vibX = Math.sin(time * 58 + i * 3.1) * vibAmp;
        const vibY = Math.cos(time * 64 + i * 1.7) * vibAmp;

        mesh.position.copy(restPos);
        mesh.position.addScaledVector(spec.cleaveDir, creep * 0.42);
        mesh.position.x += vibX;
        mesh.position.y += vibY;
        mesh.rotation.copy(spec.restRot);
        mesh.rotation.z += rawTension * 0.024 * (spec.cleaveDir.x > 0 ? -1 : 1);
      }
    }

    return cleavedCount;
  }

  dispose(): void {
    for (const s of this.shells) {
      for (const d of s.disposables) {
        d.dispose();
      }
    }
  }
}
