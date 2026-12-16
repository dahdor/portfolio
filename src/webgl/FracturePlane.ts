import * as THREE from 'three';
import type { FaultPoint } from '../dom/domToTexture';

interface Vec2 {
  x: number;
  y: number;
}

interface ShardRuntime {
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  crackOffset: THREE.Vector3;
  crackTilt: THREE.Vector3;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  delay: number;
  released: boolean;
  active: boolean;
}

// Clip a convex polygon against the half-plane (p - mid) . normal <= 0
function clipPolygonHalfPlane(poly: Vec2[], mid: Vec2, normal: Vec2): Vec2[] {
  if (poly.length === 0) return [];
  const out: Vec2[] = [];
  const n = poly.length;

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const da = (a.x - mid.x) * normal.x + (a.y - mid.y) * normal.y;
    const db = (b.x - mid.x) * normal.x + (b.y - mid.y) * normal.y;
    const inA = da <= 0;
    const inB = db <= 0;

    if (inA && inB) {
      out.push(b);
    } else if (inA && !inB) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    } else if (!inA && inB) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      out.push(b);
    }
  }
  return out;
}

function buildVoronoiCells(seeds: Vec2[], halfW: number, halfH: number): Vec2[][] {
  const bounds: Vec2[] = [
    { x: -halfW, y: -halfH },
    { x: halfW, y: -halfH },
    { x: halfW, y: halfH },
    { x: -halfW, y: halfH },
  ];

  return seeds.map((sA, i) => {
    let poly = bounds;
    for (let j = 0; j < seeds.length; j++) {
      if (i === j) continue;
      const sB = seeds[j];
      const mid = { x: (sA.x + sB.x) * 0.5, y: (sA.y + sB.y) * 0.5 };
      const normal = { x: sB.x - sA.x, y: sB.y - sA.y };
      poly = clipPolygonHalfPlane(poly, mid, normal);
      if (poly.length < 3) break;
    }
    return poly;
  });
}

export class FracturePlane {
  readonly group = new THREE.Group();
  private shards: ShardRuntime[] = [];
  private frontMat: THREE.MeshStandardMaterial | null = null;
  private sideMat: THREE.MeshStandardMaterial | null = null;
  private faultSideMat: THREE.MeshStandardMaterial | null = null;
  private domTexture: THREE.CanvasTexture | null = null;
  private geometries: THREE.BufferGeometry[] = [];

  private isAnimating = false;
  private elapsed = 0;
  private viewW = 4.2;
  private viewH = 2.6;
  private onCompleteCallback: (() => void) | null = null;

  constructor(scene: THREE.Scene) {
    this.group.visible = false;
    scene.add(this.group);
  }

  prepare(
    domTexture: THREE.CanvasTexture,
    camera: THREE.PerspectiveCamera,
    faultPoints: readonly FaultPoint[],
    isMobile: boolean,
  ): void {
    this.disposeGeometryAndMaterials();
    this.domTexture = domTexture;

    camera.updateMatrixWorld(true);
    const dist = 3.8;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    this.group.position.copy(camera.position).addScaledVector(forward, dist);
    this.group.quaternion.copy(camera.quaternion);
    this.group.updateMatrixWorld(true);

    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const viewH = 2 * dist * Math.tan(vFov * 0.5);
    const viewW = viewH * camera.aspect;
    const halfW = viewW * 0.5;
    const halfH = viewH * 0.5;
    this.viewW = viewW;
    this.viewH = viewH;

    // Seed Voronoi points densely along both sides of the vermilion fault + upper-left typography + outer tiles
    const seeds: Vec2[] = [];
    const faultSeedCount = isMobile ? 6 : 12;
    const outerSeedCount = isMobile ? 7 : 14;

    const faultAt = (t: number): Vec2 => {
      const idx = Math.min(faultPoints.length - 1, Math.floor(t * (faultPoints.length - 1)));
      const p = faultPoints[idx];
      return {
        x: (p.nx - 0.5) * viewW,
        y: (0.5 - p.ny) * viewH,
      };
    };

    for (let i = 0; i < faultSeedCount; i++) {
      const t = (i + 0.5) / faultSeedCount;
      const fp = faultAt(t);
      const side = i % 2 === 0 ? 1 : -1;
      const offset = (0.045 + (i % 3) * 0.025) * viewH;
      seeds.push({
        x: fp.x + (Math.sin(i * 4.1) * 0.025 * viewW),
        y: fp.y + side * offset,
      });
    }

    // Intentional seeds in the upper-left 1996 typography zone so "dahdor" & tagline visibly fracture across slabs
    seeds.push(
      { x: (0.09 - 0.5) * viewW, y: (0.5 - 0.08) * viewH },
      { x: (0.24 - 0.5) * viewW, y: (0.5 - 0.13) * viewH },
    );

    // Golden-angle quasi-random spread for outer viewport plaster slabs
    for (let i = 0; i < outerSeedCount; i++) {
      const u = ((i + 0.5) / outerSeedCount) * 0.90 + 0.05;
      const v = ((i * 0.6180339) % 1) * 0.84 + 0.10;
      const x = (u - 0.5) * viewW;
      const y = (0.5 - v) * viewH;
      seeds.push({ x, y });
    }

    const cells = buildVoronoiCells(seeds, halfW, halfH);

    // High initial emissive matches #FFFFFF HTML surface identically on frame 0, then decays smoothly to lit PBR.
    this.frontMat = new THREE.MeshStandardMaterial({
      map: domTexture,
      emissiveMap: domTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.92,
      roughness: 0.86,
      metalness: 0.0,
    });

    this.sideMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xede9e1),
      roughness: 0.92,
      metalness: 0.0,
    });

    this.faultSideMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xd92626),
      roughness: 0.84,
      metalness: 0.0,
    });

    this.shards = [];

    cells.forEach((poly, cellIdx) => {
      if (poly.length < 3) return;

      let cx = 0;
      let cy = 0;
      for (const pt of poly) {
        cx += pt.x;
        cy += pt.y;
      }
      cx /= poly.length;
      cy /= poly.length;

      const shape = new THREE.Shape();
      poly.forEach((pt, idx) => {
        const lx = pt.x - cx;
        const ly = pt.y - cy;
        if (idx === 0) shape.moveTo(lx, ly);
        else shape.lineTo(lx, ly);
      });
      shape.closePath();

      const depth = 0.032;
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.0035,
        bevelSize: 0.003,
        bevelSegments: 1,
      });

      // Front face sits cleanly at local z = 0 with exact 1:1 viewport planar UVs
      geo.translate(0, 0, -depth);
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < posAttr.count; k++) {
        const wx = posAttr.getX(k) + cx;
        const wy = posAttr.getY(k) + cy;
        uvAttr.setXY(k, (wx + halfW) / viewW, (wy + halfH) / viewH);
      }
      uvAttr.needsUpdate = true;

      const isFaultAdjacent = cellIdx < faultSeedCount;
      const mesh = new THREE.Mesh(geo, [
        this.frontMat!,
        isFaultAdjacent ? this.faultSideMat! : this.sideMat!,
      ]);
      mesh.position.set(cx, cy, 0);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.geometries.push(geo);

      this.shards.push({
        mesh,
        basePos: new THREE.Vector3(cx, cy, 0),
        crackOffset: new THREE.Vector3(),
        crackTilt: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        delay: 0,
        released: false,
        active: false,
      });
    });

    this.group.visible = false;
    this.isAnimating = false;
    this.elapsed = 0;
  }

  trigger(impactNx: number, impactNy: number, onComplete: () => void): void {
    if (this.shards.length === 0) {
      onComplete();
      return;
    }

    this.group.visible = true;
    this.isAnimating = true;
    this.elapsed = 0;
    this.onCompleteCallback = onComplete;

    const ix = (impactNx - 0.5) * this.viewW;
    const iy = (0.5 - impactNy) * this.viewH;
    const maxSpan = Math.hypot(this.viewW, this.viewH) * 0.55;
    const holdDuration = 0.11;

    for (let i = 0; i < this.shards.length; i++) {
      const shard = this.shards[i];
      const p = shard.basePos;
      const dx = p.x - ix;
      const dy = p.y - iy;
      const dist = Math.hypot(dx, dy);
      const dirX = dist > 0.05 ? dx / dist : Math.cos(i * 1.9);
      const dirY = dist > 0.05 ? dy / dist : Math.sin(i * 1.9);

      const isUpperLeftText = p.y > this.viewH * 0.10 && p.x < this.viewW * 0.08;
      const proximity = Math.max(0, 1 - dist / Math.max(1.5, maxSpan));
      shard.delay = holdDuration + (isUpperLeftText ? 0.015 : (1 - proximity) * 0.085);
      shard.released = false;
      shard.active = true;

      // In-place structural crack separation during the 110ms hold so visitors see the 1996 page split into 3D tiles
      const crackGap = 0.02 + proximity * 0.022;
      const zStagger = ((i % 5) - 2) * 0.014;
      if (isUpperLeftText) {
        shard.crackOffset.set(0.032, -0.028, zStagger);
      } else {
        shard.crackOffset.set(dirX * crackGap, dirY * crackGap * 0.72, zStagger);
      }
      shard.crackTilt.set(
        dirY * (0.024 + proximity * 0.018),
        -dirX * (0.026 + proximity * 0.018),
        ((i % 2 === 0 ? 1 : -1) * 0.014),
      );

      if (isUpperLeftText) {
        // Gentle downward & inward tumble so "dahdor", links, <hr>, and tagline visibly fracture in frame
        shard.vel.set(
          0.95 + (i % 3) * 0.28,
          -0.62 - (i % 2) * 0.28,
          -0.32 + (i % 2 === 0 ? 0.45 : -0.15),
        );
        shard.rotVel.set(
          1.15 + Math.random() * 0.9,
          -0.95 - Math.random() * 0.85,
          (Math.random() - 0.5) * 1.2,
        );
      } else {
        const burst = (2.35 + proximity * 2.9) * 0.62;
        const upwardDamp = p.y > this.viewH * 0.15 ? 0.12 : 0.52;
        shard.vel.set(
          dirX * burst + (Math.random() - 0.5) * 0.55,
          dirY * burst * upwardDamp + (p.y > this.viewH * 0.15 ? -0.15 : 0.45 + proximity * 0.4),
          (0.42 + proximity * 0.88) * (i % 3 === 0 ? 1 : -0.62),
        );
        shard.rotVel.set(
          (Math.random() - 0.5) * 4.0 + dirY * 1.75,
          (Math.random() - 0.5) * 3.7 - dirX * 1.75,
          (Math.random() - 0.5) * 2.9,
        );
      }
    }
  }

  update(dt: number): void {
    if (!this.isAnimating) return;
    this.elapsed += dt;

    // Ramp flat emissive white down so recessed fracture edges catch raking studio light during the 110ms crack hold
    if (this.frontMat) {
      const k = Math.max(0, 1 - this.elapsed / 0.30);
      this.frontMat.emissiveIntensity = 0.92 * k * k;
    }

    let remaining = 0;
    const gravity = -14.2;

    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      if (!s.active) continue;

      if (this.elapsed < s.delay) {
        const holdT = Math.min(1, this.elapsed / Math.max(0.01, s.delay));
        const eased = 1 - Math.pow(1 - holdT, 2.4);
        s.mesh.position.copy(s.basePos).addScaledVector(s.crackOffset, eased);
        s.mesh.rotation.set(s.crackTilt.x * eased, s.crackTilt.y * eased, s.crackTilt.z * eased);
        remaining++;
        continue;
      }

      if (!s.released) {
        s.released = true;
        s.mesh.position.copy(s.basePos).add(s.crackOffset);
        s.mesh.rotation.set(s.crackTilt.x, s.crackTilt.y, s.crackTilt.z);
      }

      s.vel.y += gravity * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      s.mesh.rotation.z += s.rotVel.z * dt;

      if (s.mesh.position.y < -4.8 || this.elapsed > 1.48) {
        s.active = false;
        s.mesh.visible = false;
      } else {
        remaining++;
      }
    }

    if (remaining === 0) {
      this.isAnimating = false;
      this.group.visible = false;
      this.disposeGeometryAndMaterials();
      const cb = this.onCompleteCallback;
      this.onCompleteCallback = null;
      cb?.();
    }
  }

  private disposeGeometryAndMaterials(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    for (const g of this.geometries) g.dispose();
    this.geometries = [];
    this.frontMat?.dispose();
    this.sideMat?.dispose();
    this.faultSideMat?.dispose();
    this.domTexture?.dispose();
    this.frontMat = null;
    this.sideMat = null;
    this.faultSideMat = null;
    this.domTexture = null;
    this.shards = [];
  }

  dispose(): void {
    this.disposeGeometryAndMaterials();
  }
}
