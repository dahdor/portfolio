import { FissureOverlay } from './fissureOverlay';
import type { FaultPoint } from './domToTexture';
import { experienceStore } from '../state/experienceStore';

export interface Surface1996Callbacks {
  onFractureTrigger: (impactNx: number, impactNy: number) => void;
  onSkipToGallery: () => void;
  onPeepholeParallax: (nx: number, ny: number) => void;
  onCursorState: (active: boolean, label: string, x: number, y: number, onWhite: boolean) => void;
  onTensionTick: (intensity: number) => void;
}

export class Surface1996Controller {
  readonly surfaceEl: HTMLElement;
  private fissure: FissureOverlay;
  private skipBtn: HTMLButtonElement;
  private mobileCue: HTMLElement;
  private callbacks: Surface1996Callbacks;
  private tremorTargets: HTMLElement[];

  private active = false;
  private fissureRevealed = false;
  private revealTimer = 0;
  private skipTimer = 0;
  private rafId = 0;
  private lastTime = 0;

  private scrollAccum = 0;
  private readonly scrollThreshold = 110;
  private touchStartY: number | null = null;
  private lastTickTension = 0;

  constructor(
    surfaceEl: HTMLElement,
    fissureCanvas: HTMLCanvasElement,
    skipBtn: HTMLButtonElement,
    mobileCue: HTMLElement,
    callbacks: Surface1996Callbacks,
  ) {
    this.surfaceEl = surfaceEl;
    this.skipBtn = skipBtn;
    this.mobileCue = mobileCue;
    this.callbacks = callbacks;
    this.fissure = new FissureOverlay(fissureCanvas, surfaceEl);
    this.tremorTargets = Array.from(surfaceEl.querySelectorAll('h1, p, hr'));

    this.skipBtn.addEventListener('click', this.handleSkipClick);
    window.addEventListener('resize', this.handleResize);
  }

  getNormalizedFault(): readonly FaultPoint[] {
    return this.fissure.getNormalizedFault();
  }

  activate(): void {
    if (this.active) return;
    this.active = true;
    this.fissureRevealed = false;
    this.scrollAccum = 0;
    this.touchStartY = null;
    this.lastTickTension = 0;

    const reduced = experienceStore.get().reducedMotion;
    this.fissure.setReducedMotion(reduced);
    this.fissure.reset();
    this.fissure.resize();

    document.documentElement.classList.remove('in-gallery');
    document.body.classList.remove('in-gallery');
    document.body.classList.add('locked-act1');
    this.updateThemeColor('#ffffff');

    this.surfaceEl.classList.remove('is-hidden', 'is-fading');
    this.surfaceEl.style.clipPath = '';
    this.clearTremor();

    this.skipBtn.textContent = reduced ? '[enter gallery]' : '[skip → gallery]';
    this.skipBtn.classList.remove('is-visible');
    this.mobileCue.classList.remove('is-visible');

    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('click', this.handleClick);
    window.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('touchstart', this.handleTouchStart, { passive: true });
    window.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    window.addEventListener('touchend', this.handleTouchEnd, { passive: true });

    this.revealTimer = window.setTimeout(() => this.revealFissure(), 1100);
    this.skipTimer = window.setTimeout(() => {
      if (this.active) this.skipBtn.classList.add('is-visible');
    }, 2200);

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  hideInstant(): void {
    this.deactivateListeners();
    this.fissure.hide();
    this.clearTremor();
    this.surfaceEl.classList.add('is-hidden');
    this.skipBtn.classList.remove('is-visible');
    this.mobileCue.classList.remove('is-visible');
    document.body.classList.remove('locked-act1');
    this.callbacks.onCursorState(false, '', 0, 0, false);
  }

  hideWithCrossfade(onDone: () => void): void {
    this.deactivateListeners();
    this.fissure.hide();
    this.clearTremor();
    this.skipBtn.classList.remove('is-visible');
    this.mobileCue.classList.remove('is-visible');
    document.body.classList.remove('locked-act1');
    this.callbacks.onCursorState(false, '', 0, 0, false);

    this.surfaceEl.classList.add('is-fading');
    window.setTimeout(() => {
      this.surfaceEl.classList.add('is-hidden');
      this.surfaceEl.classList.remove('is-fading');
      onDone();
    }, 290);
  }

  private deactivateListeners(): void {
    this.active = false;
    window.clearTimeout(this.revealTimer);
    window.clearTimeout(this.skipTimer);
    cancelAnimationFrame(this.rafId);

    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('click', this.handleClick);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('touchstart', this.handleTouchStart);
    window.removeEventListener('touchmove', this.handleTouchMove);
    window.removeEventListener('touchend', this.handleTouchEnd);
  }

  private revealFissure(): void {
    if (!this.active || this.fissureRevealed) return;
    this.fissureRevealed = true;
    this.fissure.reveal();
    this.mobileCue.classList.add('is-visible');
  }

  private updateThemeColor(hex: string): void {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', hex);
  }

  private handleResize = (): void => {
    this.fissure.resize();
  };

  private handleSkipClick = (e: MouseEvent): void => {
    e.stopPropagation();
    if (!this.active) return;
    this.callbacks.onSkipToGallery();
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.active) return;
    if (!this.fissureRevealed) {
      this.revealFissure();
    }

    const x = e.clientX;
    const y = e.clientY;
    this.fissure.setPointer(x, y);

    const nx = (x / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = -(y / Math.max(1, window.innerHeight)) * 2 + 1;
    this.callbacks.onPeepholeParallax(nx, ny);

    const dist = this.fissure.distanceToCrack(x, y);
    const overLink = (e.target as HTMLElement | null)?.closest('a, button') !== null;

    if (!overLink && dist <= 72 && this.fissureRevealed) {
      const label = experienceStore.get().reducedMotion ? 'ENTER' : 'BREAK';
      this.callbacks.onCursorState(true, label, x, y, true);
    } else {
      this.callbacks.onCursorState(false, '', x, y, true);
    }
  };

  private handleClick = (e: MouseEvent): void => {
    if (!this.active) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('a, button')) return;

    if (!this.fissureRevealed) {
      this.revealFissure();
      return;
    }

    const dist = this.fissure.distanceToCrack(e.clientX, e.clientY);
    if (dist <= 56) {
      const nx = e.clientX / Math.max(1, window.innerWidth);
      const ny = e.clientY / Math.max(1, window.innerHeight);
      this.callbacks.onFractureTrigger(nx, ny);
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    if (!this.fissureRevealed) {
      this.revealFissure();
    }

    if (e.deltaY > 0) {
      this.scrollAccum = Math.min(this.scrollThreshold + 12, this.scrollAccum + e.deltaY * 0.55);
      const tension = Math.min(1, this.scrollAccum / this.scrollThreshold);
      this.fissure.setScrollTension(tension);

      if (tension - this.lastTickTension > 0.2) {
        this.lastTickTension = tension;
        this.callbacks.onTensionTick(tension);
      }

      if (this.scrollAccum >= this.scrollThreshold) {
        this.callbacks.onFractureTrigger(0.5, 0.45);
      }
    }
  };

  private handleTouchStart = (e: TouchEvent): void => {
    if (!this.active || e.touches.length === 0) return;
    const t = e.touches[0];
    this.touchStartY = t.clientY;
    this.fissure.setPointer(t.clientX, t.clientY);
    if (!this.fissureRevealed) {
      this.revealFissure();
    }
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (!this.active || this.touchStartY === null || e.touches.length === 0) return;
    const t = e.touches[0];
    this.fissure.setPointer(t.clientX, t.clientY);
    const dy = this.touchStartY - t.clientY;
    if (dy > 4) {
      e.preventDefault();
      this.scrollAccum = Math.min(this.scrollThreshold + 10, dy * 1.15);
      const tension = Math.min(1, this.scrollAccum / this.scrollThreshold);
      this.fissure.setScrollTension(tension);

      if (this.scrollAccum >= this.scrollThreshold) {
        this.touchStartY = null;
        this.callbacks.onFractureTrigger(
          t.clientX / Math.max(1, window.innerWidth),
          t.clientY / Math.max(1, window.innerHeight),
        );
      }
    }
  };

  private handleTouchEnd = (): void => {
    this.touchStartY = null;
  };

  private applyTremor(tension: number, timeSec: number): void {
    if (experienceStore.get().reducedMotion || tension < 0.08) {
      this.clearTremor();
      return;
    }

    for (let i = 0; i < this.tremorTargets.length; i++) {
      const el = this.tremorTargets[i];
      const rect = el.getBoundingClientRect();
      const midX = rect.left + rect.width * 0.35;
      const midY = rect.top + rect.height * 0.5;
      const dist = this.fissure.distanceToCrack(midX, midY);
      const prox = dist < 110 ? 1 - dist / 110 : 0;
      const amp = Math.min(0.42, (prox * 0.35 + tension * 0.25) * tension);
      if (amp > 0.04) {
        const tx = Math.sin(timeSec * 62 + i * 2.1) * amp;
        const ty = Math.cos(timeSec * 54 + i * 1.4) * amp;
        el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
      } else {
        el.style.transform = '';
      }
    }
  }

  private clearTremor(): void {
    for (const el of this.tremorTargets) {
      el.style.transform = '';
    }
  }

  private loop = (now: number): void => {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // Elastic decay on partial scroll release so the page resists until snapped cleanly
    if (this.scrollAccum > 0 && this.touchStartY === null) {
      this.scrollAccum = Math.max(0, this.scrollAccum - dt * 135);
      this.fissure.setScrollTension(Math.min(1, this.scrollAccum / this.scrollThreshold));
      if (this.scrollAccum < 5) {
        this.lastTickTension = 0;
      }
    }

    const tension = this.fissure.update(dt);
    this.applyTremor(tension, now * 0.001);
  };

  dispose(): void {
    this.deactivateListeners();
    this.skipBtn.removeEventListener('click', this.handleSkipClick);
    window.removeEventListener('resize', this.handleResize);
  }
}
