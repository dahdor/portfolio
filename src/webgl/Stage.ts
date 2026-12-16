import * as THREE from 'three';
import gsap from 'gsap';
import { StudioLighting } from './StudioLighting';
import { GalleryRoom } from './GalleryRoom';
import { createStencilAtlas, type StencilAtlasResult } from './StencilAtlas';
import { buildMonolith, type MonolithResult } from './MonolithBuilder';
import { ExcessShells, type CleaveEvent } from './ExcessShells';
import { DebrisSystem } from './DebrisSystem';
import { FracturePlane } from './FracturePlane';
import { FilmGrainPass } from './shaders/filmGrainPass';
import type { FaultPoint } from '../dom/domToTexture';
import { experienceStore, type ShellName } from '../state/experienceStore';

export interface HoverInfo {
  kind: 'none' | 'shell' | 'raw-base';
  shellIndex?: number;
  shellName?: ShellName;
}

export interface StageCallbacks {
  onShellClick: (shellIndex: number) => void;
  onRawBaseClick: () => void;
  onCleave: (event: CleaveEvent) => void;
  onHoverChange: (info: HoverInfo) => void;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private lighting: StudioLighting;
  private room: GalleryRoom;
  private atlas: StencilAtlasResult;
  private monolith: MonolithResult;
  private shells: ExcessShells;
  private debris: DebrisSystem;
  private fracturePlane: FracturePlane;
  private filmPass: FilmGrainPass;

  private sculpturePivot = new THREE.Group();
  private callbacks: StageCallbacks;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2(99, 99);
  private pointerNorm = { x: 0, y: 0 };
  private smoothPointer = { x: 0, y: 0 };

  private clock = new THREE.Clock();
  private rafId = 0;
  private isDisposed = false;
  private dpr = 1;
  private isMobile = false;

  // Camera dolly & damped recoil state
  private camState = {
    z: 7.4,
    fov: 42,
    yOffset: 0,
    lookY: -0.34,
  };
  private recoilOffset = new THREE.Vector3();
  private recoilVel = new THREE.Vector3();
  private baseTremor = 0;
  private idleDriftAngle = 0;
  private lastHoverKey = 'none';
  private keyLightDirTmp = new THREE.Vector3();
  private lastCleavedCount = 0;

  constructor(canvas: HTMLCanvasElement, callbacks: StageCallbacks) {
    this.callbacks = callbacks;
    this.isMobile = experienceStore.get().isMobile;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.75 : 2);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      this.isMobile ? 48 : 42,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.1,
      45,
    );
    this.applyInitialAct1Camera();

    this.lighting = new StudioLighting(this.renderer, this.scene, this.isMobile);
    this.room = new GalleryRoom(this.scene);
    this.atlas = createStencilAtlas();
    this.monolith = buildMonolith(this.atlas.texture, this.atlas.slots.DAHDOR, this.isMobile);
    this.shells = new ExcessShells(
      this.atlas.texture,
      this.atlas.slots,
      this.isMobile,
      this.monolith.mesh.geometry,
    );
    this.debris = new DebrisSystem(this.scene, this.isMobile);
    this.debris.setPixelRatio(this.dpr);
    this.fracturePlane = new FracturePlane(this.scene);
    this.filmPass = new FilmGrainPass(window.innerWidth, window.innerHeight, this.dpr);

    this.sculpturePivot.add(this.monolith.mesh);
    this.sculpturePivot.add(this.shells.group);
    this.scene.add(this.sculpturePivot);

    this.applyResponsiveFraming();

    // Warm up shaders silently during Act I so the first frame of Act II never hitches
    this.renderer.compile(this.scene, this.camera);

    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerleave', this.handlePointerLeave);
    canvas.addEventListener('click', this.handleCanvasClick);
    window.addEventListener('resize', this.handleResize);

    this.clock.start();
    this.tick();
  }

  private applyInitialAct1Camera(): void {
    this.camState.z = this.isMobile ? 7.8 : 7.4;
    this.camState.fov = this.isMobile ? 50 : 42;
    this.camState.yOffset = this.isMobile ? 0.05 : -0.02;
    this.camState.lookY = -0.34;
    this.camera.fov = this.camState.fov;
    const camY = Math.sin(0.06) * this.camState.z * 0.45 + this.camState.yOffset;
    this.camera.position.set(0, camY, this.camState.z);
    this.camera.lookAt(0, this.camState.lookY, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }

  private applyResponsiveFraming(): void {
    const mobilePortrait = window.innerWidth <= 720 && window.innerHeight > window.innerWidth;
    this.sculpturePivot.position.y = mobilePortrait ? 0.28 : 0;
    this.room.group.position.y = mobilePortrait ? 0.28 : 0;
  }

  setAct1PeepholeParallax(nx: number, ny: number): void {
    this.pointerNorm.x = nx;
    this.pointerNorm.y = ny;
  }

  prepareFracture(domTexture: THREE.CanvasTexture, faultPoints: readonly FaultPoint[]): void {
    this.applyInitialAct1Camera();
    this.lighting.setRevealAmount(0.55);
    this.fracturePlane.prepare(domTexture, this.camera, faultPoints, this.isMobile);
  }

  triggerFracture(impactNx: number, impactNy: number, onComplete: () => void): void {
    const targetZ = this.isMobile ? 6.95 : 6.35;
    const targetFov = this.isMobile ? 48 : 35;

    const revealProxy = { t: 0.55 };
    gsap.killTweensOf(this.camState);
    gsap.to(this.camState, {
      z: targetZ,
      fov: targetFov,
      lookY: -0.34,
      delay: 0.25,
      duration: 1.15,
      ease: 'power3.out',
      onUpdate: () => {
        this.camera.fov = this.camState.fov;
        this.camera.updateProjectionMatrix();
      },
    });
    gsap.to(revealProxy, {
      t: 1,
      duration: 1.15,
      ease: 'power2.out',
      onUpdate: () => this.lighting.setRevealAmount(revealProxy.t),
    });

    this.fracturePlane.trigger(impactNx, impactNy, onComplete);
  }

  enterGalleryImmediate(toNonFinito: boolean): void {
    gsap.killTweensOf(this.camState);
    this.camState.z = this.isMobile ? 6.95 : 6.35;
    this.camState.fov = this.isMobile ? 48 : 35;
    this.camState.lookY = -0.34;
    this.camera.fov = this.camState.fov;
    this.camera.updateProjectionMatrix();
    this.lighting.setRevealAmount(1);
    if (toNonFinito) {
      this.shells.setAllCleavedInstant();
      this.lighting.setCleavedCount(4);
      this.lastCleavedCount = 4;
    } else {
      this.shells.resetAll();
      this.lighting.setCleavedCount(0);
      this.lastCleavedCount = 0;
    }
  }

  resetFor1996Replay(): void {
    gsap.killTweensOf(this.camState);
    this.applyInitialAct1Camera();
    this.shells.resetAll();
    this.debris.clear();
    this.lighting.setCleavedCount(0);
    this.lighting.setRevealAmount(0.65);
    this.lastCleavedCount = 0;
    this.idleDriftAngle = 0;
    this.sculpturePivot.rotation.set(0, 0, 0);
  }

  private triggerRecoil(normal: THREE.Vector3): void {
    this.recoilVel.set(
      normal.x * 0.24 + 0.08,
      -0.16,
      0.14,
    );
  }

  private triggerBaseTremor(worldHit: THREE.Vector3): void {
    this.baseTremor = 1;
    this.debris.emitChalkPuff(worldHit);
  }

  private handlePointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerNdc.set(nx, ny);
    this.pointerNorm.x = nx;
    this.pointerNorm.y = ny;

    const phase = experienceStore.get().phase;
    if (phase !== 'GALLERY' && phase !== 'NON_FINITO') return;

    this.evaluateHover();
  };

  private handlePointerLeave = (): void => {
    this.pointerNdc.set(99, 99);
    this.shells.setHoveredIndex(-1);
    if (this.lastHoverKey !== 'none') {
      this.lastHoverKey = 'none';
      this.callbacks.onHoverChange({ kind: 'none' });
    }
  };

  private evaluateHover(): void {
    const state = experienceStore.get();
    if (state.reducedMotion) return;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const activeShells = this.shells.getInteractiveMeshes();
    if (activeShells.length > 0) {
      const hits = this.raycaster.intersectObjects(activeShells, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.shellIndex as number;
        const name = hits[0].object.userData.shellName as ShellName;
        this.shells.setHoveredIndex(idx);
        const key = `shell-${idx}`;
        if (this.lastHoverKey !== key) {
          this.lastHoverKey = key;
          this.callbacks.onHoverChange({ kind: 'shell', shellIndex: idx, shellName: name });
        }
        return;
      }
    }

    this.shells.setHoveredIndex(-1);

    if (state.cleavedCount >= 4) {
      const coreHits = this.raycaster.intersectObject(this.monolith.mesh, false);
      if (coreHits.length > 0) {
        const localPt = this.monolith.mesh.worldToLocal(coreHits[0].point.clone());
        if (this.monolith.isRawBaseHit(localPt)) {
          if (this.lastHoverKey !== 'raw-base') {
            this.lastHoverKey = 'raw-base';
            this.callbacks.onHoverChange({ kind: 'raw-base' });
          }
          return;
        }
      }
    }

    if (this.lastHoverKey !== 'none') {
      this.lastHoverKey = 'none';
      this.callbacks.onHoverChange({ kind: 'none' });
    }
  }

  private handleCanvasClick = (e: MouseEvent): void => {
    const state = experienceStore.get();
    if (state.phase !== 'GALLERY' && state.phase !== 'NON_FINITO') return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const activeShells = this.shells.getInteractiveMeshes();
    if (activeShells.length > 0) {
      const hits = this.raycaster.intersectObjects(activeShells, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.shellIndex as number;
        this.callbacks.onShellClick(idx);
        return;
      }
    }

    if (state.cleavedCount >= 4) {
      const coreHits = this.raycaster.intersectObject(this.monolith.mesh, false);
      if (coreHits.length > 0) {
        const localPt = this.monolith.mesh.worldToLocal(coreHits[0].point.clone());
        if (this.monolith.isRawBaseHit(localPt)) {
          this.triggerBaseTremor(coreHits[0].point);
          this.callbacks.onRawBaseClick();
        }
      }
    }
  };

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.isMobile = w <= 768 || window.matchMedia('(pointer: coarse)').matches;
    experienceStore.set({ isMobile: this.isMobile });

    this.dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.75 : 2);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.filmPass.setSize(w, h, this.dpr);
    this.debris.setPixelRatio(this.dpr);

    this.camera.aspect = w / h;
    if (experienceStore.get().phase === 'GALLERY' || experienceStore.get().phase === 'NON_FINITO') {
      this.camState.z = this.isMobile ? 6.95 : 6.35;
      this.camState.fov = this.isMobile ? 48 : 35;
      this.camState.lookY = -0.34;
      this.camera.fov = this.camState.fov;
    }
    this.camera.updateProjectionMatrix();
    this.applyResponsiveFraming();
  };

  private tick = (): void => {
    if (this.isDisposed) return;
    this.rafId = requestAnimationFrame(this.tick);

    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;
    const state = experienceStore.get();

    this.smoothPointer.x += (this.pointerNorm.x - this.smoothPointer.x) * Math.min(1, dt * 6);
    this.smoothPointer.y += (this.pointerNorm.y - this.smoothPointer.y) * Math.min(1, dt * 6);

    // Update Act II shatter shards if active
    this.fracturePlane.update(dt);

    // Update carving strata
    if (state.phase === 'GALLERY' || state.phase === 'NON_FINITO') {
      const cleavedCount = this.shells.update(
        state.scrollProgress,
        elapsed,
        dt,
        state.reducedMotion,
        (event) => {
          this.debris.emitCleaveBurst(event.worldOrigin, event.normal);
          this.triggerRecoil(event.normal);
          this.callbacks.onCleave(event);
        },
      );

      if (cleavedCount !== this.lastCleavedCount) {
        this.lastCleavedCount = cleavedCount;
        this.lighting.setCleavedCount(cleavedCount);
        const nextPhase = cleavedCount >= 4 ? 'NON_FINITO' : 'GALLERY';
        experienceStore.set({ cleavedCount, phase: nextPhase });
      }
    }

    // Damped camera recoil impulse (~180ms physical settle)
    const recoilStiffness = 280;
    const recoilDamping = 26;
    this.recoilVel.x += (-this.recoilOffset.x * recoilStiffness - this.recoilVel.x * recoilDamping) * dt;
    this.recoilVel.y += (-this.recoilOffset.y * recoilStiffness - this.recoilVel.y * recoilDamping) * dt;
    this.recoilVel.z += (-this.recoilOffset.z * recoilStiffness - this.recoilVel.z * recoilDamping) * dt;
    this.recoilOffset.addScaledVector(this.recoilVel, dt);

    // Camera museum orbit choreography
    let azimuth = 0;
    let elev = 0.08;

    if (state.phase === 'ACT_1996') {
      azimuth = this.smoothPointer.x * 0.09;
      elev = 0.06 + this.smoothPointer.y * 0.04;
    } else if (state.phase === 'FRACTURING') {
      azimuth = 0;
      elev = 0.06;
    } else if (!state.reducedMotion) {
      // Choreographed museum orbit: frames each shell squarely before its cleave (notably EGO at +27 deg) and settles at -9 deg for Act IV
      const p = state.scrollProgress;
      const arcAngle = THREE.MathUtils.degToRad(this.sampleGalleryAzimuthDeg(p));
      const pointerOrbit = this.smoothPointer.x * THREE.MathUtils.degToRad(state.cleavedCount >= 4 ? 5.2 : 3.0);
      azimuth = arcAngle + pointerOrbit;
      elev = 0.065 + Math.sin(p * Math.PI) * 0.055 + this.smoothPointer.y * 0.04;

      // Quiet sculptural drift in Act IV
      if (state.cleavedCount >= 4) {
        this.idleDriftAngle = Math.sin(elapsed * 0.32) * 0.045;
      } else {
        this.idleDriftAngle *= Math.max(0, 1 - dt * 4);
      }
      this.sculpturePivot.rotation.y = this.idleDriftAngle;
    }

    // Subtle dense stone tremor on base click ("Still carving.")
    let tremorX = 0;
    let tremorZ = 0;
    if (this.baseTremor > 0.005) {
      this.baseTremor = Math.max(0, this.baseTremor - dt * 4.2);
      const amp = this.baseTremor * this.baseTremor * 0.016;
      tremorX = Math.sin(elapsed * 95) * amp;
      tremorZ = Math.cos(elapsed * 82) * amp;
    }
    this.monolith.mesh.position.x = tremorX;
    this.monolith.mesh.position.z = tremorZ;

    const r = this.camState.z;
    const camX = Math.sin(azimuth) * r + this.recoilOffset.x;
    const camY = Math.sin(elev) * r * 0.45 + this.camState.yOffset + this.recoilOffset.y;
    const camZ = Math.cos(azimuth) * r + this.recoilOffset.z;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, this.camState.lookY, 0);

    // Update lighting grazing angle & debris system
    const grazingWeight = state.cleavedCount >= 4 && !state.reducedMotion ? 1 : 0.25;
    this.lighting.setPointer(this.smoothPointer.x, this.smoothPointer.y);
    this.lighting.update(dt, grazingWeight);
    this.debris.setLightDirection(this.lighting.getKeyLightDirection(this.keyLightDirTmp));
    if (!state.reducedMotion) {
      this.debris.update(dt);
    }

    this.filmPass.setGrainEnabled(!state.reducedMotion);

    // Render scene into HDR target, then composite single-pass ACES + vignette + stone-paper grain
    this.renderer.setRenderTarget(this.filmPass.getRenderTarget());
    this.renderer.render(this.scene, this.camera);
    this.filmPass.render(this.renderer, elapsed);
  };

  private sampleGalleryAzimuthDeg(p: number): number {
    const keys: ReadonlyArray<[number, number]> = [
      [0.0, -5],
      [0.14, 10],
      [0.34, -17],
      [0.52, 5],
      [0.71, 27],
      [0.91, -9],
      [1.0, -9],
    ];
    const clamped = Math.max(0, Math.min(1, p));
    for (let i = 0; i < keys.length - 1; i++) {
      const [t0, v0] = keys[i];
      const [t1, v1] = keys[i + 1];
      if (clamped <= t1) {
        const u = Math.max(0, Math.min(1, (clamped - t0) / Math.max(1e-5, t1 - t0)));
        const s = u * u * (3 - 2 * u);
        return v0 + (v1 - v0) * s;
      }
    }
    return -9;
  }

  dispose(): void {
    this.isDisposed = true;
    cancelAnimationFrame(this.rafId);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    canvas.removeEventListener('click', this.handleCanvasClick);
    window.removeEventListener('resize', this.handleResize);

    this.lighting.dispose();
    this.room.dispose();
    this.atlas.dispose();
    this.monolith.dispose();
    this.shells.dispose();
    this.debris.dispose();
    this.fracturePlane.dispose();
    this.filmPass.dispose();
    this.renderer.dispose();
  }
}
