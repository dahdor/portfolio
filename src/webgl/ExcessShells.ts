import * as THREE from 'three';
import { fbm3, smoothstep, worley3 } from './noise3d';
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
  stencilFace: 'front' | 'left' | 'right';
  cutPlaneNormal: THREE.Vector3;
  cutPlaneOffset: number;
  seedOffset: number;
}

const SHELL_SPECS: readonly ShellSpec[] = [
  {
    name: 'NOISE',
    threshold: SHELL_THRESHOLDS[0],
    size: [0.88, 1.12, 0.78],
    restPos: new THREE.Vector3(0.46, 0.52, 0.32),
    restRot: new THREE.Euler(0.02, 0.24, -0.04),
    cleaveDir: new THREE.Vector3(1.55, 0.58, 0.82),
    spinAxis: new THREE.Vector3(0.42, 0.85, -0.58).normalize(),
    stencilFace: 'front',
    cutPlaneNormal: new THREE.Vector3(-0.92, -0.34, -0.18).normalize(),
    cutPlaneOffset: 0.24,
    seedOffset: 1.7,
  },
  {
    name: 'HYPE',
    threshold: SHELL_THRESHOLDS[1],
    size: [0.74, 1.52, 0.86],
    restPos: new THREE.Vector3(-0.56, 0.16, 0.14),
    restRot: new THREE.Euler(-0.02, -0.32, 0.03),
    cleaveDir: new THREE.Vector3(-1.68, 0.26, 0.45),
    spinAxis: new THREE.Vector3(-0.35, -0.78, 0.62).normalize(),
    stencilFace: 'front',
    cutPlaneNormal: new THREE.Vector3(0.94, -0.22, -0.25).normalize(),
    cutPlaneOffset: 0.22,
    seedOffset: 7.3,
  },
  {
    name: 'BLOAT',
    threshold: SHELL_THRESHOLDS[2],
    size: [1.02, 0.96, 0.6],
    restPos: new THREE.Vector3(-0.02, -0.24, 0.44),
    restRot: new THREE.Euler(0.02, 0.1, -0.02),
    cleaveDir: new THREE.Vector3(-0.72, -0.34, 1.56),
    spinAxis: new THREE.Vector3(0.82, -0.42, 0.35).normalize(),
    stencilFace: 'front',
    cutPlaneNormal: new THREE.Vector3(0.06, 0.96, -0.26).normalize(),
    cutPlaneOffset: 0.3,
    seedOffset: 13.9,
  },
  {
    name: 'EGO',
    threshold: SHELL_THRESHOLDS[3],
    size: [0.84, 1.6, 0.78],
    restPos: new THREE.Vector3(0.46, 0.08, -0.32),
    restRot: new THREE.Euler(-0.03, 0.56, 0.04),
    cleaveDir: new THREE.Vector3(1.42, 0.54, -1.04),
    spinAxis: new THREE.Vector3(-0.55, 0.72, 0.44).normalize(),
    stencilFace: 'front',
    cutPlaneNormal: new THREE.Vector3(-0.88, -0.22, 0.42).normalize(),
    cutPlaneOffset: 0.24,
    seedOffset: 21.4,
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
  mesh: THREE.Mesh;
  uniforms: StoneMaterialUniforms;
  cleaved: boolean;
  hoverBoost: number;
  currentTension: number;
  disposables: Array<{ dispose: () => void }>;
}

function createRoughLimestoneGeometry(
  spec: ShellSpec,
  slot: StencilSlot,
  isMobile: boolean,
): THREE.BufferGeometry {
  const [w, h, d] = spec.size;
  const segX = isMobile ? 9 : 15;
  const segY = isMobile ? 11 : 17;
  const segZ = isMobile ? 7 : 11;

  const box = new THREE.BoxGeometry(w, h, d, segX, segY, segZ);
  const pos = box.getAttribute('position') as THREE.BufferAttribute;
  const vCount = pos.count;

  const rawMasks = new Float32Array(vCount);
  const chiselMasks = new Float32Array(vCount);
  const cavityAos = new Float32Array(vCount);
  const stencilMasks = new Float32Array(vCount);
  const uvs = new Float32Array(vCount * 2);

  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const s = spec.seedOffset;

  for (let i = 0; i < vCount; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / hw;
    const ny = y / hh;
    const nz = z / hd;

    // Slight quarry block bevel and asymmetrical taper
    const taperY = 1 - ny * 0.08;
    x *= taperY;
    z *= taperY;

    // Identify primary stencil front plane (+z) with uniform world-space epigraphic aspect ratio (matches 1024x192 atlas strip)
    const isFrontPlane = nz > 0.92;
    const stencilW = Math.min(w * 0.84, 0.78);
    const stencilH = stencilW * 0.21;
    const uNorm = (x + stencilW * 0.5) / stencilW;
    const vNorm = (y + stencilH * 0.5) / stencilH;

    // Sculpt rough fractured limestone relief on non-stencil edges and flanks
    const wCell = worley3(x * 3.1 + s, y * 2.8 - s * 0.4, z * 3.1 + s * 0.7);
    const ridge = Math.min(1, (wCell.f2 - wCell.f1) * 1.5);
    const broad = fbm3(x * 1.9 + s, y * 1.9, z * 1.9 - s, 3);
    const fine = fbm3(x * 5.6 - s, y * 5.6 + s, z * 5.6, 2);

    // Keep the stencil label band flatter so engraved lettering catches raking light crisply
    const inStencilBand =
      isFrontPlane && uNorm > -0.05 && uNorm < 1.05 && vNorm > -0.05 && vNorm < 1.05;
    const roughnessDispWeight = inStencilBand ? 0.14 : 1.0;

    // Chamfer harsh box corners organically
    const cornerDist = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const cornerPull = Math.max(0, cornerDist - 1.18) * 0.14;

    const len = Math.max(0.001, Math.sqrt(x * x + y * y + z * z));
    const disp = ((ridge - 0.35) * 0.095 + broad * 0.075 + fine * 0.022) * roughnessDispWeight - cornerPull;

    x += (x / len) * disp;
    y += (y / len) * disp * 0.82;
    z += (z / len) * disp;

    pos.setXYZ(i, x, y, z);

    rawMasks[i] = inStencilBand ? 0.32 : 0.9;
    chiselMasks[i] = inStencilBand ? 0.22 : 0.0;
    cavityAos[i] = 0.68 + 0.34 * smoothstep(0.05, 0.6, ridge);

    if (isFrontPlane && uNorm >= 0 && uNorm <= 1 && vNorm >= 0 && vNorm <= 1) {
      const fade =
        smoothstep(0, 0.08, uNorm) *
        (1 - smoothstep(0.92, 1, uNorm)) *
        smoothstep(0, 0.12, vNorm) *
        (1 - smoothstep(0.88, 1, vNorm));
      stencilMasks[i] = fade;
      uvs[i * 2] = THREE.MathUtils.lerp(slot.uMin, slot.uMax, uNorm);
      uvs[i * 2 + 1] = THREE.MathUtils.lerp(slot.vMin, slot.vMax, vNorm);
    } else {
      stencilMasks[i] = 0;
      uvs[i * 2] = 0;
      uvs[i * 2 + 1] = 0;
    }
  }

  box.setAttribute('aRawMask', new THREE.BufferAttribute(rawMasks, 1));
  box.setAttribute('aChiselMask', new THREE.BufferAttribute(chiselMasks, 1));
  box.setAttribute('aCavityAo', new THREE.BufferAttribute(cavityAos, 1));
  box.setAttribute('aStencilMask', new THREE.BufferAttribute(stencilMasks, 1));
  box.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

  const sharp = splitSharpNormals(box, 38);
  box.dispose();
  return sharp;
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
  ) {
    this.group.position.set(0, -0.2, 0);

    SHELL_SPECS.forEach((spec, idx) => {
      const geo = createRoughLimestoneGeometry(spec, slots[spec.name], isMobile);
      const { material, uniforms } = createStoneMaterial({
        baseColor: '#B5AEA1',
        veinColor: '#CFC8BC',
        dustColor: '#CCC5B8',
        cutPlaneNormal: spec.cutPlaneNormal,
        cutPlaneOffset: spec.cutPlaneOffset,
        lineBaseOpacity: 0.78,
        stencilAtlas,
        stencilStrength: 2.55,
        honedRoughness: 0.84,
        rawRoughness: 0.95,
        veinStrength: 0.22,
        isBasalt: false,
        metalness: 0.01,
        envMapIntensity: 0.48,
      });

      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `shell-${spec.name}`;
      mesh.userData.shellIndex = idx;
      mesh.userData.shellName = spec.name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.copy(spec.restPos);
      mesh.rotation.copy(spec.restRot);
      this.group.add(mesh);

      this.shells.push({
        spec,
        mesh,
        uniforms,
        cleaved: false,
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
    return SHELL_SPECS[index]?.threshold ?? 0.92;
  }

  setAllCleavedInstant(): void {
    for (const s of this.shells) {
      s.cleaved = true;
      s.mesh.visible = false;
    }
  }

  resetAll(): void {
    for (const s of this.shells) {
      s.cleaved = false;
      s.hoverBoost = 0;
      s.currentTension = 0;
      s.mesh.visible = true;
      s.mesh.position.copy(s.spec.restPos);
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
    const tensionBand = 0.16;
    const flightBand = 0.15;

    for (let i = 0; i < this.shells.length; i++) {
      const s = this.shells[i];
      const { spec, mesh } = s;

      if (reducedMotion) {
        mesh.visible = false;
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
          this.worldOriginTmp.copy(spec.restPos).add(this.group.position);
          onCleave({
            index: i,
            name: spec.name,
            worldOrigin: this.worldOriginTmp.clone(),
            normal: spec.cleaveDir.clone().normalize(),
          });
        }

        const flyT = Math.min(1, (scrollProgress - spec.threshold) / flightBand);
        if (flyT >= 0.995) {
          mesh.visible = false;
        } else {
          mesh.visible = true;
          const eased = 1 - Math.pow(1 - flyT, 2.1);
          const gravityDrop = -2.45 * flyT * flyT;

          mesh.position.copy(spec.restPos);
          mesh.position.x += spec.cleaveDir.x * eased * 2.1;
          mesh.position.y += spec.cleaveDir.y * eased * 1.45 + gravityDrop;
          mesh.position.z += spec.cleaveDir.z * eased * 1.85;

          this.baseQuat.setFromEuler(spec.restRot);
          this.spinQuat.setFromAxisAngle(spec.spinAxis, eased * 1.65);
          this.tempQuat.multiplyQuaternions(this.spinQuat, this.baseQuat);
          mesh.quaternion.copy(this.tempQuat);

          const shrink = flyT > 0.65 ? 1 - smoothstep(0.65, 1, flyT) * 0.92 : 1;
          mesh.scale.setScalar(Math.max(0.01, shrink));
          s.uniforms.uTension.value = Math.max(0, 1 - flyT * 2.5);
        }
      } else {
        if (s.cleaved) {
          s.cleaved = false;
        }
        mesh.visible = true;
        mesh.scale.setScalar(1);

        const rawTension = smoothstep(preStart, spec.threshold, scrollProgress);
        const tension = Math.min(1, rawTension + s.hoverBoost * 0.42 + (isNextShell ? 0.14 : 0));
        s.currentTension += (tension - s.currentTension) * Math.min(1, dt * 14);
        s.uniforms.uTension.value = s.currentTension;

        const creep = rawTension * 0.068 + s.hoverBoost * 0.022;
        const vibAmp = rawTension > 0.25 ? (rawTension - 0.25) * 0.0045 : 0;
        const vibX = Math.sin(time * 58 + i * 3.1) * vibAmp;
        const vibY = Math.cos(time * 64 + i * 1.7) * vibAmp;

        mesh.position.copy(spec.restPos);
        mesh.position.addScaledVector(spec.cleaveDir, creep * 0.45);
        mesh.position.x += vibX;
        mesh.position.y += vibY;
        mesh.rotation.copy(spec.restRot);
        mesh.rotation.z += rawTension * 0.028 * (spec.cleaveDir.x > 0 ? -1 : 1);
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
