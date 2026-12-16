import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  buildRodLattice,
  createFilamentGeometry,
  createTurnedRodGeometry,
  D_CM,
  R_OUTER,
  ROD_COUNT_EXPECTED,
  Y_CEIL,
  Y_CENTER,
} from '../scene/rodLattice';
import { PendulumField, type PointerRayInput } from '../physics/pendulumField';
import { CameraRig, DESKTOP_BEATS, MOBILE_BEATS } from '../scene/cameraRig';
import { createRodMaterial } from '../scene/rodMaterial';

function projectSphereBounds(
  camera: THREE.PerspectiveCamera,
  center: THREE.Vector3,
  radius: number,
): { minX: number; maxX: number; minY: number; maxY: number } {
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const p = new THREE.Vector3();
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const phi = (i / steps) * Math.PI;
    for (let j = 0; j < steps * 2; j++) {
      const theta = (j / (steps * 2)) * Math.PI * 2;
      p.set(
        center.x + radius * Math.sin(phi) * Math.cos(theta),
        center.y + radius * Math.cos(phi),
        center.z + radius * Math.sin(phi) * Math.sin(theta),
      );
      p.project(camera);
      // Screen coordinates: x in [0, 1] left->right, y in [0, 1] top->bottom
      const sx = (p.x + 1) * 0.5;
      const sy = (1 - p.y) * 0.5;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
  }
  return { minX, maxX, minY, maxY };
}

describe('Esfera 524-rod lattice & geometry', () => {
  const lattice = buildRodLattice();

  test('produces exact N = 524 rods with 4-fold symmetry and zero x = 0 rods', () => {
    expect(lattice.count).toBe(ROD_COUNT_EXPECTED);

    let q1 = 0;
    let q2 = 0;
    let q3 = 0;
    let q4 = 0;
    let minAbsX = Infinity;
    let minLen = Infinity;
    let maxLen = -Infinity;
    let minBot = Infinity;
    let maxTop = -Infinity;

    for (let i = 0; i < lattice.count; i++) {
      const x = lattice.x[i];
      const z = lattice.z[i];
      expect(Math.abs(x)).toBeGreaterThan(0.05);
      expect(Math.abs(z)).toBeGreaterThan(0.05);
      if (Math.abs(x) < minAbsX) minAbsX = Math.abs(x);

      if (x > 0 && z > 0) q1++;
      else if (x < 0 && z > 0) q2++;
      else if (x < 0 && z < 0) q3++;
      else q4++;

      if (lattice.length[i] < minLen) minLen = lattice.length[i];
      if (lattice.length[i] > maxLen) maxLen = lattice.length[i];
      if (lattice.yBot[i] < minBot) minBot = lattice.yBot[i];
      if (lattice.yTop[i] > maxTop) maxTop = lattice.yTop[i];
    }

    expect(q1).toBe(131);
    expect(q2).toBe(131);
    expect(q3).toBe(131);
    expect(q4).toBe(131);
    expect(minAbsX).toBeCloseTo(0.1, 6);
    expect(minLen).toBeGreaterThan(0.79);
    expect(maxLen).toBeLessThan(5.16);
    expect(minBot).toBeGreaterThan(0.67);
    expect(maxTop).toBeLessThan(5.84);
  });

  test('rod and filament geometries stay strictly within triangle budget and have outward CCW winding', () => {
    const rodGeo = createTurnedRodGeometry(14);
    const filGeo = createFilamentGeometry();

    const rodTris = (rodGeo.index?.count ?? 0) / 3;
    const filTris = (filGeo.index?.count ?? 0) / 3;
    expect(rodTris).toBe(112);
    expect(filTris).toBe(12);
    expect((rodTris + filTris) * lattice.count).toBeLessThan(70000);

    const pos = rodGeo.getAttribute('position');
    const norm = rodGeo.getAttribute('normal');
    const idx = rodGeo.getIndex();
    expect(idx).not.toBeNull();

    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const faceN = new THREE.Vector3();
    const n0 = new THREE.Vector3();
    const n1 = new THREE.Vector3();
    const n2 = new THREE.Vector3();
    const avgN = new THREE.Vector3();

    for (let t = 0; t < rodTris; t++) {
      const a = idx!.getX(t * 3);
      const b = idx!.getX(t * 3 + 1);
      const c = idx!.getX(t * 3 + 2);

      v0.fromBufferAttribute(pos, a);
      v1.fromBufferAttribute(pos, b);
      v2.fromBufferAttribute(pos, c);

      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      faceN.crossVectors(e1, e2);
      expect(faceN.length()).toBeGreaterThan(0);

      n0.fromBufferAttribute(norm, a);
      n1.fromBufferAttribute(norm, b);
      n2.fromBufferAttribute(norm, c);
      avgN.copy(n0).add(n1).add(n2).normalize();

      expect(faceN.dot(avgN)).toBeGreaterThan(0);
      expect(faceN.dot(n0)).toBeGreaterThan(0);
      expect(faceN.dot(n1)).toBeGreaterThan(0);
      expect(faceN.dot(n2)).toBeGreaterThan(0);
    }

    rodGeo.dispose();
    filGeo.dispose();
  });
});

describe('Compound pendulum physics & pivot matrix exactness', () => {
  test('maintains exact compound pendulum frequency gradient, bounded sway, zero NaNs, and bilateral PART corridor', () => {
    const lattice = buildRodLattice();
    const field = new PendulumField(lattice);

    for (let i = 0; i < field.count; i++) {
      expect(field.lEff[i]).toBeGreaterThan(4.16);
      expect(field.lEff[i]).toBeLessThan(4.69);
    }

    const idlePointer: PointerRayInput = {
      active: false,
      originX: 0,
      originY: 3.25,
      originZ: 10,
      dirX: 0,
      dirY: 0,
      dirZ: -1,
      velX: 0,
      velZ: 0,
      speedNorm: 0,
    };

    // Verify camera-aligned bilateral PART corridor across Beat 0 oblique, Beat 1 grazing, and Beat 2
    const beatCameras = [DESKTOP_BEATS[0].pos, DESKTOP_BEATS[1].pos, DESKTOP_BEATS[2].pos];
    const rodM = new THREE.Matrix4();
    const filM = new THREE.Matrix4();
    const rodCenter = new THREE.Vector3();
    const rodTop = new THREE.Vector3();
    const filBot = new THREE.Vector3();
    const filTop = new THREE.Vector3();

    for (const [camX, camY, camZ] of beatCameras) {
      const beatField = new PendulumField(lattice);
      for (let f = 0; f < 150; f++) {
        beatField.step(1 / 60, {
          partActive: true,
          reducedMotion: true,
          cameraX: camX,
          cameraY: camY,
          cameraZ: camZ,
          pointer: idlePointer,
        });
      }

      const camDistXZ = Math.hypot(camX, camZ);
      const rightX = camZ / camDistXZ;
      const rightZ = -camX / camDistXZ;

      let minRightLat = Infinity;
      let maxLeftLat = -Infinity;

      for (let i = 0; i < beatField.count; i++) {
        const tx = beatField.thetaX[i];
        const tz = beatField.thetaZ[i];
        expect(Number.isFinite(tx)).toBe(true);
        expect(Number.isFinite(tz)).toBe(true);
        expect(Math.abs(tx)).toBeLessThan(0.45);
        expect(Math.abs(tz)).toBeLessThan(0.45);

        beatField.composeRodAndFilamentMatrices(i, rodM, filM);

        // Check collinearity: filament bottom meets rod top; filament top stays at ceiling anchor
        rodTop.set(0, 0.5, 0).applyMatrix4(rodM);
        filBot.set(0, -0.5, 0).applyMatrix4(filM);
        filTop.set(0, 0.5, 0).applyMatrix4(filM);
        expect(rodTop.distanceTo(filBot)).toBeLessThan(1e-4);
        expect(filTop.distanceTo(new THREE.Vector3(lattice.x[i], Y_CEIL, lattice.z[i]))).toBeLessThan(1e-4);

        // Check lateral non-crossing separation relative to live camera sightline
        rodCenter.set(0, 0, 0).applyMatrix4(rodM);
        const restLat = lattice.x[i] * rightX + lattice.z[i] * rightZ;
        const curLat = rodCenter.x * rightX + rodCenter.z * rightZ;
        if (restLat >= 0) {
          expect(curLat).toBeGreaterThan(restLat);
          if (curLat < minRightLat) minRightLat = curLat;
        } else {
          expect(curLat).toBeLessThan(restLat);
          if (curLat > maxLeftLat) maxLeftLat = curLat;
        }
      }

      const corridorWidth = minRightLat - maxLeftLat;
      expect(corridorWidth).toBeGreaterThan(1.55);
      expect(corridorWidth).toBeLessThan(2.25);
    }

    // Aggressive pointer sweep stress test: bounded within soft limit & localized ripple
    for (let f = 0; f < 120; f++) {
      const sweep = Math.sin(f * 0.25) * 2.4;
      field.step(1 / 60, {
        partActive: false,
        reducedMotion: false,
        cameraX: DESKTOP_BEATS[1].pos[0],
        cameraY: DESKTOP_BEATS[1].pos[1],
        cameraZ: DESKTOP_BEATS[1].pos[2],
        pointer: {
          active: true,
          originX: sweep,
          originY: 3.25,
          originZ: 6.0,
          dirX: 0,
          dirY: 0,
          dirZ: -1,
          velX: 12.0 * Math.cos(f * 0.25),
          velZ: -9.0 * Math.sin(f * 0.25),
          speedNorm: 1.0,
        },
      });
    }

    for (let i = 0; i < field.count; i++) {
      expect(Number.isFinite(field.thetaX[i])).toBe(true);
      expect(Number.isFinite(field.thetaZ[i])).toBe(true);
      expect(Math.abs(field.thetaX[i])).toBeLessThan(0.45);
      expect(Math.abs(field.thetaZ[i])).toBeLessThan(0.45);
    }
  });

  test('Beat 1 camera keepout repels nearby rods away from lens', () => {
    const lattice = buildRodLattice();
    const field = new PendulumField(lattice);
    // Place camera close to perimeter rod at (-1.7, 3.25, 1.7)
    const camX = -2.25;
    const camZ = 2.25;
    const idlePointer: PointerRayInput = {
      active: false,
      originX: 0,
      originY: 0,
      originZ: 0,
      dirX: 0,
      dirY: 0,
      dirZ: -1,
      velX: 0,
      velZ: 0,
      speedNorm: 0,
    };

    for (let f = 0; f < 90; f++) {
      field.step(1 / 60, {
        partActive: false,
        reducedMotion: true,
        cameraX: camX,
        cameraY: 3.0,
        cameraZ: camZ,
        pointer: idlePointer,
      });
    }

    let movedCount = 0;
    for (let i = 0; i < field.count; i++) {
      const restDist = Math.hypot(lattice.x[i] - camX, lattice.z[i] - camZ);
      if (restDist < 1.15) {
        const curX = lattice.x[i] + D_CM * Math.sin(field.thetaX[i]);
        const curZ = lattice.z[i] + D_CM * Math.sin(field.thetaZ[i]);
        const curDist = Math.hypot(curX - camX, curZ - camZ);
        expect(curDist).toBeGreaterThan(restDist);
        movedCount++;
      }
    }
    expect(movedCount).toBeGreaterThan(0);
  });
});

describe('Desktop (1440x900) & Mobile (390x844) 3-beat camera framing', () => {
  const rig = new CameraRig();
  const sphereCenter = new THREE.Vector3(0, Y_CENTER, 0);

  test('Desktop 1440x900 exact beats and Beat 0 / Beat 2 framing bounds', () => {
    const aspect = 1440 / 900;
    const cam = new THREE.PerspectiveCamera(36, aspect, 0.1, 100);

    // Beat 0
    rig.applyToCamera(cam, 0.0, aspect, 0, 0, 0.016, false);
    expect(cam.position.x).toBeCloseTo(DESKTOP_BEATS[0].pos[0], 3);
    expect(cam.position.y).toBeCloseTo(DESKTOP_BEATS[0].pos[1], 3);
    expect(cam.position.z).toBeCloseTo(DESKTOP_BEATS[0].pos[2], 3);
    const b0 = projectSphereBounds(cam, sphereCenter, R_OUTER);
    expect(b0.minX).toBeGreaterThan(0.1);
    expect(b0.maxX).toBeLessThan(0.95);
    expect(b0.minY).toBeGreaterThan(0.05);
    expect(b0.maxY).toBeLessThan(0.9);

    // Beat 1 exact midpoint
    rig.applyToCamera(cam, 0.5, aspect, 0, 0, 0.016, false);
    expect(cam.position.x).toBeCloseTo(DESKTOP_BEATS[1].pos[0], 3);
    expect(cam.position.y).toBeCloseTo(DESKTOP_BEATS[1].pos[1], 3);
    expect(cam.position.z).toBeCloseTo(DESKTOP_BEATS[1].pos[2], 3);

    // Beat 2: sphere clear of left placard (6%..39% X) and 100% uncropped
    rig.applyToCamera(cam, 1.0, aspect, 0, 0, 0.016, false);
    const b2 = projectSphereBounds(cam, sphereCenter, R_OUTER);
    expect(b2.minX).toBeGreaterThan(0.42);
    expect(b2.maxX).toBeLessThan(0.94);
    expect(b2.minY).toBeGreaterThan(0.05);
    expect(b2.maxY).toBeLessThan(0.92);
  });

  test('Mobile 390x844 exact beats and Beat 0 / Beat 2 uncropped framing bounds', () => {
    const aspect = 390 / 844;
    const cam = new THREE.PerspectiveCamera(48, aspect, 0.1, 100);

    // Beat 0: uncropped horizontally with margins on both sides
    rig.applyToCamera(cam, 0.0, aspect, 0, 0, 0.016, false);
    expect(cam.position.x).toBeCloseTo(MOBILE_BEATS[0].pos[0], 3);
    const b0 = projectSphereBounds(cam, sphereCenter, R_OUTER);
    expect(b0.minX).toBeGreaterThan(0.02);
    expect(b0.maxX).toBeLessThan(0.98);
    expect(b0.minY).toBeGreaterThan(0.05);
    expect(b0.maxY).toBeLessThan(0.75);

    // Beat 1 exact midpoint
    rig.applyToCamera(cam, 0.5, aspect, 0, 0, 0.016, false);
    expect(cam.position.x).toBeCloseTo(MOBILE_BEATS[1].pos[0], 3);

    // Beat 2: sphere floats cleanly in upper viewport, zero overlap with bottom placard (62%..96%)
    rig.applyToCamera(cam, 1.0, aspect, 0, 0, 0.016, false);
    const b2 = projectSphereBounds(cam, sphereCenter, R_OUTER);
    expect(b2.minX).toBeGreaterThan(0.02);
    expect(b2.maxX).toBeLessThan(0.98);
    expect(b2.minY).toBeGreaterThan(0.1);
    expect(b2.maxY).toBeLessThan(0.6);
  });
});

describe('Rod material GLSL style decoding', () => {
  test('decodes vRodData.w via rounded floor(vRodData.w + 0.5) instead of raw mod(vRodData.w, 2.0)', () => {
    const material = createRodMaterial();
    const shader = {
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: [
        '#include <common>',
        '#include <color_fragment>',
        '#include <roughnessmap_fragment>',
        '#include <metalnessmap_fragment>',
        '#include <emissivemap_fragment>',
      ].join('\n'),
    };

    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as never);

    expect(shader.fragmentShader).not.toContain('mod(vRodData.w');
    expect(shader.fragmentShader).toContain('floor(vRodData.w + 0.5)');
    expect(shader.fragmentShader).toContain('float isChroma = step(1.5, styleIdx);');
    expect(shader.fragmentShader).toContain('float isPorcelain = step(0.5, styleIdx - isChroma * 2.0);');

    const step = (edge: number, x: number) => (x < edge ? 0 : 1);
    for (const styleId of [0, 1, 2, 3]) {
      for (const eps of [-1e-5, -1e-7, 0, 1e-7, 1e-5]) {
        const styleIdx = Math.floor(styleId + eps + 0.5);
        const isChroma = step(1.5, styleIdx);
        const isPorcelain = step(0.5, styleIdx - isChroma * 2.0);
        expect(isChroma).toBe(styleId >= 2 ? 1 : 0);
        expect(isPorcelain).toBe(styleId % 2);
      }
    }

    material.dispose();
  });
});
