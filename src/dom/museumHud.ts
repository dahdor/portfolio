import { experienceStore, type ExperienceState } from '../state/experienceStore';

export interface MuseumHudCallbacks {
  onToggleSound: () => void;
  onReplay1996: () => void;
}

export class MuseumHud {
  private topHud: HTMLElement;
  private telemetryEl: HTMLElement;
  private soundBtn: HTMLButtonElement;
  private replayBtn: HTMLButtonElement;
  private placard: HTMLElement;
  private placardIndex: HTMLElement;
  private whisperFeedback: HTMLElement;
  private emailLink: HTMLAnchorElement;
  private copyBadge: HTMLElement;
  private carveCue: HTMLElement;
  private carveCueText: HTMLElement;
  private carveCueFill: HTMLElement;
  private cursorEl: HTMLElement;
  private cursorLabelEl: HTMLElement;

  private copyTimer = 0;
  private whisperTimer = 0;
  private unsubscribe: () => void;

  constructor(callbacks: MuseumHudCallbacks) {
    this.topHud = document.getElementById('museum-top-hud')!;
    this.telemetryEl = document.getElementById('hud-telemetry')!;
    this.soundBtn = document.getElementById('btn-sound') as HTMLButtonElement;
    this.replayBtn = document.getElementById('btn-replay-1996') as HTMLButtonElement;
    this.placard = document.getElementById('museum-placard')!;
    this.placardIndex = document.getElementById('placard-index')!;
    this.whisperFeedback = document.getElementById('placard-whisper-feedback')!;
    this.emailLink = document.getElementById('placard-email') as HTMLAnchorElement;
    this.copyBadge = document.getElementById('copy-badge')!;
    this.carveCue = document.getElementById('carve-cue')!;
    this.carveCueText = document.getElementById('carve-cue-text')!;
    this.carveCueFill = document.getElementById('carve-cue-fill')!;
    this.cursorEl = document.getElementById('custom-cursor')!;
    this.cursorLabelEl = this.cursorEl.querySelector('.cursor-label')!;

    this.soundBtn.addEventListener('click', callbacks.onToggleSound);
    this.replayBtn.addEventListener('click', callbacks.onReplay1996);
    this.emailLink.addEventListener('click', this.handleEmailClick);

    this.unsubscribe = experienceStore.subscribe((state) => this.sync(state));
    this.sync(experienceStore.get());
  }

  private handleEmailClick = (e: MouseEvent): void => {
    const email = 'dahdxr@gmail.com';
    if (navigator.clipboard?.writeText) {
      e.preventDefault();
      void navigator.clipboard.writeText(email).then(
        () => this.showCopiedBadge(),
        () => {
          window.location.href = `mailto:${email}`;
        },
      );
    }
  };

  private showCopiedBadge(): void {
    this.copyBadge.classList.add('is-visible');
    window.clearTimeout(this.copyTimer);
    this.copyTimer = window.setTimeout(() => {
      this.copyBadge.classList.remove('is-visible');
    }, 1800);
  }

  flashStillCarving(): void {
    this.whisperFeedback.textContent = 'Still carving.';
    this.whisperFeedback.classList.add('is-showing');
    window.clearTimeout(this.whisperTimer);
    this.whisperTimer = window.setTimeout(() => {
      this.whisperFeedback.classList.remove('is-showing');
    }, 1900);
  }

  setCursor(active: boolean, label: string, x: number, y: number, onWhite = false): void {
    document.body.classList.toggle('act1-cursor-white', onWhite);
    if (!active) {
      this.cursorEl.classList.remove('is-active');
      document.body.style.cursor = '';
      return;
    }
    this.cursorLabelEl.textContent = label;
    this.cursorEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    this.cursorEl.classList.add('is-active');
    document.body.style.cursor = 'none';
  }

  moveCursor(x: number, y: number): void {
    if (!this.cursorEl.classList.contains('is-active')) return;
    this.cursorEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  }

  private sync(state: ExperienceState): void {
    const inGallery = state.phase === 'GALLERY' || state.phase === 'NON_FINITO';
    const isNonFinito = state.phase === 'NON_FINITO' || state.cleavedCount >= 4;

    this.topHud.classList.toggle('is-visible', inGallery);
    this.topHud.setAttribute('aria-hidden', String(!inGallery));

    const padCount = String(state.cleavedCount).padStart(2, '0');
    this.telemetryEl.textContent = isNonFinito ? 'NON FINITO' : `${padCount}/04`;
    this.placardIndex.textContent = `NON FINITO — ${padCount}/04`;

    this.soundBtn.textContent = state.soundEnabled ? 'SOUND [ON]' : 'SOUND [OFF]';
    this.soundBtn.setAttribute('aria-pressed', String(state.soundEnabled));

    this.placard.classList.toggle('is-ambient', inGallery && !isNonFinito);
    this.placard.classList.toggle('is-settled', inGallery && isNonFinito);

    const showCue = inGallery && !isNonFinito && !state.reducedMotion;
    this.carveCue.classList.toggle('is-visible', showCue);
    this.carveCueText.textContent = state.isMobile
      ? `SWIPE OR TAP STONE — ${state.cleavedCount}/4`
      : `SCROLL OR CLICK STONE — ${state.cleavedCount}/4`;
    this.carveCueFill.style.width = `${Math.round(Math.min(1, state.scrollProgress / 0.88) * 100)}%`;
  }

  dispose(): void {
    this.unsubscribe();
    this.emailLink.removeEventListener('click', this.handleEmailClick);
    window.clearTimeout(this.copyTimer);
    window.clearTimeout(this.whisperTimer);
  }
}
