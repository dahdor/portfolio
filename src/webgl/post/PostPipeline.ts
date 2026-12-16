import { BloomEffect, EffectComposer, EffectPass, RenderPass } from 'postprocessing';
import * as THREE from 'three';
import type { QualityProfile } from '../quality';
import type { StormState } from '../StormRig';
import { NocturneGradeEffect } from './NocturneGradeEffect';

export class PostPipeline {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly gradeEffect: NocturneGradeEffect;
  private bloomEffect: BloomEffect | null = null;
  private effectPass: EffectPass | null = null;
  private readonly camera: THREE.PerspectiveCamera;
  private reducedMotion: boolean;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    profile: QualityProfile,
    reducedMotion: boolean,
  ) {
    this.camera = camera;
    this.reducedMotion = reducedMotion;

    this.composer = new EffectComposer(renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 0,
    });

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.gradeEffect = new NocturneGradeEffect();
    this.rebuildEffects(profile);
  }

  private rebuildEffects(profile: QualityProfile): void {
    if (this.effectPass) {
      this.composer.removePass(this.effectPass);
      this.effectPass.dispose();
      this.effectPass = null;
    }
    if (this.bloomEffect) {
      this.bloomEffect.dispose();
      this.bloomEffect = null;
    }

    if (profile.bloomMode === 'none') {
      this.effectPass = new EffectPass(this.camera, this.gradeEffect);
    } else {
      this.bloomEffect = new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 0.94,
        luminanceSmoothing: 0.18,
        intensity: 0.5,
        radius: 0.68,
        resolutionScale: profile.bloomMode === 'half' ? 0.5 : 1.0,
      });
      this.effectPass = new EffectPass(this.camera, this.bloomEffect, this.gradeEffect);
    }

    this.composer.addPass(this.effectPass);
  }

  applyQuality(profile: QualityProfile): void {
    this.rebuildEffects(profile);
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height, false);
  }

  render(storm: StormState, dt: number): void {
    if (this.bloomEffect) {
      this.bloomEffect.intensity = 0.5 + storm.discharge * 0.45 + storm.spriteIntensity * 0.18;
    }
    this.gradeEffect.updateGrade(storm.time, storm.discharge, this.reducedMotion);
    this.composer.render(dt);
  }

  dispose(): void {
    this.bloomEffect?.dispose();
    this.gradeEffect.dispose();
    this.composer.dispose();
  }
}
