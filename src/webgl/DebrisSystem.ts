import * as THREE from 'three';
import { createDustMaterial } from './shaders/dustPlume.glsl';

interface ChipState {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: THREE.Vector3;
}

interface DustState {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseSize: number;
  maxAlpha: number;
}

export class DebrisSystem {
  readonly group = new THREE.Group();
  private chipMesh: THREE.InstancedMesh;
  private chips: ChipState[] = [];
  private chipGeo: THREE.DodecahedronGeometry;
  private chipMat: THREE.MeshStandardMaterial;
  private chipCursor = 0;

  private dustPoints: THREE.Points;
  private dustGeo: THREE.BufferGeometry;
  private dustMat: THREE.ShaderMaterial;
  private dusts: DustState[] = [];
  private dustPositions: Float32Array;
  private dustSizes: Float32Array;
  private dustAlphas: Float32Array;
  private dustCursor = 0;

  private floorY = -1.55;
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene, isMobile: boolean) {
    const chipCount = isMobile ? 24 : 48;
    const dustCount = isMobile ? 18 : 36;

    // Angular low-poly fractured limestone shard geometry
    this.chipGeo = new THREE.DodecahedronGeometry(0.042, 0);
    const posAttr = this.chipGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const stretch = 0.72 + ((i * 37) % 10) * 0.06;
      posAttr.setXYZ(i, vx * stretch, vy * 0.68, vz * 1.15);
    }
    this.chipGeo.computeVertexNormals();

    this.chipMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.48,
    });

    this.chipMesh = new THREE.InstancedMesh(this.chipGeo, this.chipMat, chipCount);
    this.chipMesh.castShadow = true;
    this.chipMesh.receiveShadow = true;
    this.chipMesh.frustumCulled = false;

    const limestoneTint = new THREE.Color(0xc5beb0);
    for (let i = 0; i < chipCount; i++) {
      this.chips.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: new THREE.Vector3(0, 0, 0),
      });
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.chipMesh.setMatrixAt(i, this.dummy.matrix);
      this.chipMesh.setColorAt(i, limestoneTint);
    }
    this.chipMesh.instanceMatrix.needsUpdate = true;
    if (this.chipMesh.instanceColor) {
      this.chipMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.chipMesh);

    this.dustPositions = new Float32Array(dustCount * 3);
    this.dustSizes = new Float32Array(dustCount);
    this.dustAlphas = new Float32Array(dustCount);
    const dustSeeds = new Float32Array(dustCount);

    for (let i = 0; i < dustCount; i++) {
      dustSeeds[i] = Math.random();
      this.dusts.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        baseSize: 1,
        maxAlpha: 0,
      });
    }

    this.dustGeo = new THREE.BufferGeometry();
    this.dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    this.dustGeo.setAttribute('aSize', new THREE.BufferAttribute(this.dustSizes, 1));
    this.dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.dustAlphas, 1));
    this.dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeeds, 1));

    this.dustMat = createDustMaterial();
    this.dustPoints = new THREE.Points(this.dustGeo, this.dustMat);
    this.dustPoints.frustumCulled = false;
    this.group.add(this.dustPoints);

    scene.add(this.group);
  }

  emitCleaveBurst(origin: THREE.Vector3, normal: THREE.Vector3): void {
    const limestoneTint = new THREE.Color(0xc5beb0);
    const chipsToSpawn = Math.min(this.chips.length, 22);
    for (let i = 0; i < chipsToSpawn; i++) {
      const idx = this.chipCursor;
      const c = this.chips[idx];
      this.chipCursor = (this.chipCursor + 1) % this.chips.length;
      this.chipMesh.setColorAt(idx, limestoneTint);

      c.active = true;
      c.age = 0;
      c.life = 1.6 + Math.random() * 1.1;

      c.pos.set(
        origin.x + (Math.random() - 0.5) * 0.55,
        origin.y + (Math.random() - 0.5) * 0.65,
        origin.z + (Math.random() - 0.5) * 0.45,
      );

      const speed = 1.4 + Math.random() * 2.6;
      c.vel.set(
        normal.x * speed + (Math.random() - 0.5) * 1.9,
        normal.y * speed * 0.7 + 0.8 + Math.random() * 1.6,
        normal.z * speed + (Math.random() - 0.5) * 1.9,
      );

      c.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      c.rotVel.set(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
      );

      const s = 0.55 + Math.random() * 1.15;
      c.scale.set(s * (0.7 + Math.random() * 0.6), s * 0.72, s * (0.8 + Math.random() * 0.5));
    }
    if (this.chipMesh.instanceColor) {
      this.chipMesh.instanceColor.needsUpdate = true;
    }

    const dustToSpawn = Math.min(this.dusts.length, 16);
    for (let i = 0; i < dustToSpawn; i++) {
      const d = this.dusts[this.dustCursor];
      this.dustCursor = (this.dustCursor + 1) % this.dusts.length;

      d.active = true;
      d.age = 0;
      d.life = 1.7 + Math.random() * 1.25;
      d.pos.set(
        origin.x + (Math.random() - 0.5) * 0.55,
        origin.y + (Math.random() - 0.5) * 0.65,
        origin.z + (Math.random() - 0.5) * 0.45,
      );
      d.vel.set(
        normal.x * (0.42 + Math.random() * 0.68) + (Math.random() - 0.5) * 0.36,
        0.16 + Math.random() * 0.38,
        normal.z * (0.42 + Math.random() * 0.68) + (Math.random() - 0.5) * 0.36,
      );
      d.baseSize = 1.15 + Math.random() * 1.3;
      d.maxAlpha = 0.58 + Math.random() * 0.28;
    }
  }

  emitChalkPuff(worldPos: THREE.Vector3): void {
    // Directional mineral dust wisps shearing out from the raw basalt impact point
    const count = Math.min(this.dusts.length, 9);
    for (let i = 0; i < count; i++) {
      const d = this.dusts[this.dustCursor];
      this.dustCursor = (this.dustCursor + 1) % this.dusts.length;

      d.active = true;
      d.age = 0;
      d.life = 0.95 + Math.random() * 0.5;
      d.pos.set(
        worldPos.x + (Math.random() - 0.5) * 0.08,
        worldPos.y + (Math.random() - 0.5) * 0.06,
        worldPos.z + 0.02,
      );
      d.vel.set(
        0.12 + (Math.random() - 0.35) * 0.55,
        0.14 + Math.random() * 0.32,
        0.24 + Math.random() * 0.38,
      );
      d.baseSize = 0.58 + Math.random() * 0.58;
      d.maxAlpha = 0.56;
    }

    // Tiny sharp dark volcanic basalt micro-chips catching raking light
    const basaltTint = new THREE.Color(0x3a3733);
    const glintChips = Math.min(this.chips.length, 6);
    for (let i = 0; i < glintChips; i++) {
      const idx = this.chipCursor;
      const c = this.chips[idx];
      this.chipCursor = (this.chipCursor + 1) % this.chips.length;
      this.chipMesh.setColorAt(idx, basaltTint);

      c.active = true;
      c.age = 0;
      c.life = 0.95 + Math.random() * 0.55;
      c.pos.set(
        worldPos.x + (Math.random() - 0.5) * 0.06,
        worldPos.y + (Math.random() - 0.5) * 0.06,
        worldPos.z + 0.03,
      );
      c.vel.set(
        (Math.random() - 0.5) * 1.45,
        0.75 + Math.random() * 1.15,
        0.65 + Math.random() * 1.1,
      );
      c.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      c.rotVel.set(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
      );
      const s = 0.24 + Math.random() * 0.32;
      c.scale.set(s * 1.2, s * 0.45, s * 0.85);
    }
    if (this.chipMesh.instanceColor) {
      this.chipMesh.instanceColor.needsUpdate = true;
    }
  }

  setLightDirection(dir: THREE.Vector3): void {
    (this.dustMat.uniforms.uLightDir.value as THREE.Vector3).copy(dir);
  }

  setPixelRatio(dpr: number): void {
    this.dustMat.uniforms.uPixelRatio.value = dpr;
  }

  clear(): void {
    for (let i = 0; i < this.chips.length; i++) {
      this.chips[i].active = false;
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.chipMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.chipMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.dusts.length; i++) {
      this.dusts[i].active = false;
      this.dustAlphas[i] = 0;
    }
    (this.dustGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }

  update(dt: number): void {
    let anyChipChanged = false;
    for (let i = 0; i < this.chips.length; i++) {
      const c = this.chips[i];
      if (!c.active) continue;
      anyChipChanged = true;
      c.age += dt;
      if (c.age >= c.life) {
        c.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.chipMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      c.vel.y -= 9.8 * dt;
      c.pos.addScaledVector(c.vel, dt);

      const boundFloor = Math.abs(c.pos.x) < 1.24 && Math.abs(c.pos.z) < 1.09 ? this.floorY : -1.8;
      if (c.pos.y < boundFloor) {
        c.pos.y = boundFloor;
        c.vel.y = Math.abs(c.vel.y) * 0.28;
        c.vel.x *= 0.68;
        c.vel.z *= 0.68;
        c.rotVel.multiplyScalar(0.55);
      }

      c.rot.x += c.rotVel.x * dt;
      c.rot.y += c.rotVel.y * dt;
      c.rot.z += c.rotVel.z * dt;

      const fade = c.age > c.life * 0.72 ? 1 - (c.age - c.life * 0.72) / (c.life * 0.28) : 1;
      this.dummy.position.copy(c.pos);
      this.dummy.rotation.copy(c.rot);
      this.dummy.scale.copy(c.scale).multiplyScalar(Math.max(0, fade));
      this.dummy.updateMatrix();
      this.chipMesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (anyChipChanged) {
      this.chipMesh.instanceMatrix.needsUpdate = true;
    }

    let anyDustChanged = false;
    for (let i = 0; i < this.dusts.length; i++) {
      const d = this.dusts[i];
      if (!d.active) continue;
      anyDustChanged = true;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        this.dustAlphas[i] = 0;
        continue;
      }

      const t = d.age / d.life;
      d.vel.multiplyScalar(1 - Math.min(0.9, dt * 1.45));
      d.pos.addScaledVector(d.vel, dt);
      d.pos.y += 0.05 * dt;

      this.dustPositions[i * 3] = d.pos.x;
      this.dustPositions[i * 3 + 1] = d.pos.y;
      this.dustPositions[i * 3 + 2] = d.pos.z;

      const env = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * Math.pow(1 - t, 1.45);
      this.dustSizes[i] = d.baseSize * (0.75 + t * 1.35);
      this.dustAlphas[i] = env * d.maxAlpha;
    }

    if (anyDustChanged) {
      (this.dustGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.dustGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (this.dustGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    this.chipGeo.dispose();
    this.chipMat.dispose();
    this.dustGeo.dispose();
    this.dustMat.dispose();
  }
}
