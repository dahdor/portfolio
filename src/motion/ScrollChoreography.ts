import Lenis from 'lenis';
import gsap from 'gsap';
import { experienceStore, SHELL_THRESHOLDS } from '../state/experienceStore';

export class ScrollChoreography {
  private trackEl: HTMLElement;
  private lenis: Lenis | null = null;
  private tickerCb: ((time: number) => void) | null = null;
  private nativeScrollHandler: (() => void) | null = null;

  constructor(trackEl: HTMLElement) {
    this.trackEl = trackEl;
  }

  activate(initialProgress = 0): void {
    this.destroy();

    const reduced = experienceStore.get().reducedMotion;
    if (reduced) {
      this.trackEl.classList.remove('is-active');
      experienceStore.set({ scrollProgress: 1, cleavedCount: 4, phase: 'NON_FINITO' });
      return;
    }

    this.trackEl.classList.add('is-active');

    this.lenis = new Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      touchMultiplier: 1.35,
    });

    this.lenis.on('scroll', ({ progress }: { progress: number }) => {
      const phase = experienceStore.get().phase;
      if (phase === 'GALLERY' || phase === 'NON_FINITO') {
        const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
        experienceStore.set({ scrollProgress: clamped });
      }
    });

    this.tickerCb = (time: number) => {
      this.lenis?.raf(time * 1000);
    };
    gsap.ticker.add(this.tickerCb);
    gsap.ticker.lagSmoothing(0);

    this.nativeScrollHandler = () => {
      const phase = experienceStore.get().phase;
      if (phase !== 'GALLERY' && phase !== 'NON_FINITO') return;
      const limit = Math.max(1, this.trackEl.offsetHeight - window.innerHeight);
      const p = Math.max(0, Math.min(1, window.scrollY / limit));
      experienceStore.set({ scrollProgress: p });
    };
    window.addEventListener('scroll', this.nativeScrollHandler, { passive: true });

    const maxScroll = Math.max(1, this.trackEl.offsetHeight - window.innerHeight);
    if (initialProgress > 0) {
      window.scrollTo(0, maxScroll * initialProgress);
      this.lenis.scrollTo(maxScroll * initialProgress, { immediate: true });
      experienceStore.set({ scrollProgress: initialProgress });
    } else {
      window.scrollTo(0, 0);
      this.lenis.scrollTo(0, { immediate: true });
      experienceStore.set({ scrollProgress: 0 });
    }
  }

  scrollToShell(shellIndex: number): void {
    const threshold = SHELL_THRESHOLDS[shellIndex];
    if (threshold === undefined) return;
    const targetProgress = shellIndex >= SHELL_THRESHOLDS.length - 1 ? 0.94 : Math.min(1, threshold + 0.05);
    const maxScroll = Math.max(1, this.trackEl.offsetHeight - window.innerHeight);
    const targetY = maxScroll * targetProgress;

    if (this.lenis) {
      this.lenis.scrollTo(targetY, { duration: 0.92 });
    } else {
      window.scrollTo({ top: targetY, behavior: 'smooth' });
    }
  }

  destroy(): void {
    if (this.nativeScrollHandler) {
      window.removeEventListener('scroll', this.nativeScrollHandler);
      this.nativeScrollHandler = null;
    }
    if (this.tickerCb) {
      gsap.ticker.remove(this.tickerCb);
      this.tickerCb = null;
    }
    if (this.lenis) {
      this.lenis.destroy();
      this.lenis = null;
    }
    this.trackEl.classList.remove('is-active');
    window.scrollTo(0, 0);
  }
}
