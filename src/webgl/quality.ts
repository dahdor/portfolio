export type QualityTier = 'HIGH' | 'MEDIUM' | 'LOW';

export interface QualityProfile {
  tier: QualityTier;
  maxDpr: number;
  waterOctaves: 2 | 4 | 6;
  waterSegments: number;
  planarReflection: boolean;
  reflectionScale: number;
  bloomMode: 'full' | 'half' | 'none';
}

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  HIGH: {
    tier: 'HIGH',
    maxDpr: 2.0,
    waterOctaves: 6,
    waterSegments: 128,
    planarReflection: true,
    reflectionScale: 0.5,
    bloomMode: 'full',
  },
  MEDIUM: {
    tier: 'MEDIUM',
    maxDpr: 1.5,
    waterOctaves: 4,
    waterSegments: 80,
    planarReflection: true,
    reflectionScale: 0.35,
    bloomMode: 'half',
  },
  LOW: {
    tier: 'LOW',
    maxDpr: 1.0,
    waterOctaves: 2,
    waterSegments: 48,
    planarReflection: false,
    reflectionScale: 0,
    bloomMode: 'none',
  },
};

export function detectInitialQuality(gl: WebGLRenderingContext | WebGL2RenderingContext): QualityTier {
  const cores = navigator.hardwareConcurrency ?? 4;
  const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const isSmallScreen = Math.min(window.innerWidth, window.innerHeight) < 768;
  const isMobile = isCoarsePointer || isSmallScreen;

  let rendererInfo = '';
  const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
  if (debugExt) {
    rendererInfo = String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) ?? '').toLowerCase();
  }

  const isSoftware =
    rendererInfo.includes('swiftshader') ||
    rendererInfo.includes('llvmpipe') ||
    rendererInfo.includes('software') ||
    rendererInfo.includes('microsoft basic render');

  if (isSoftware) {
    return 'LOW';
  }

  const isAppleSilicon = rendererInfo.includes('apple') && !isMobile;
  const isDiscreteGpu =
    rendererInfo.includes('nvidia') ||
    rendererInfo.includes('geforce') ||
    rendererInfo.includes('rtx') ||
    rendererInfo.includes('radeon') ||
    rendererInfo.includes('rx ') ||
    rendererInfo.includes('arc');

  if (!isMobile && (isDiscreteGpu || isAppleSilicon || cores >= 6)) {
    return 'HIGH';
  }

  if (isMobile && cores <= 4) {
    return 'LOW';
  }

  return 'MEDIUM';
}

export function stepDownTier(tier: QualityTier): QualityTier | null {
  if (tier === 'HIGH') return 'MEDIUM';
  if (tier === 'MEDIUM') return 'LOW';
  return null;
}

export class FrameWatchdog {
  private warmupRemaining = 3.0;
  private sampleCount = 0;
  private frameTimeSumMs = 0;
  private consecutiveSlowWindows = 0;
  private readonly windowSize = 60;
  private readonly budgetMs = 25.0;

  tick(dtSeconds: number): boolean {
    if (this.warmupRemaining > 0) {
      this.warmupRemaining -= dtSeconds;
      return false;
    }

    // Clamp tab-switch stalls so backgrounding never triggers a false downgrade
    const frameMs = Math.min(dtSeconds * 1000, 120);
    this.frameTimeSumMs += frameMs;
    this.sampleCount += 1;

    if (this.sampleCount >= this.windowSize) {
      const avgMs = this.frameTimeSumMs / this.sampleCount;
      this.sampleCount = 0;
      this.frameTimeSumMs = 0;

      if (avgMs > this.budgetMs) {
        this.consecutiveSlowWindows += 1;
        if (this.consecutiveSlowWindows >= 2) {
          this.consecutiveSlowWindows = 0;
          this.warmupRemaining = 2.0;
          return true;
        }
      } else {
        this.consecutiveSlowWindows = 0;
      }
    }

    return false;
  }

  reset(): void {
    this.warmupRemaining = 2.5;
    this.sampleCount = 0;
    this.frameTimeSumMs = 0;
    this.consecutiveSlowWindows = 0;
  }
}
