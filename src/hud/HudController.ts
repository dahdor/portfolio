import type { ControlMode } from '../engine/FlightPhysics';

export interface HudCallbacks {
  onToggleMode: () => void;
  onToggleSound: () => void;
}

export class HudController {
  public readonly boostPill: HTMLButtonElement | null;

  private readonly speedEl: HTMLElement | null;
  private readonly modeToggleBtn: HTMLButtonElement | null;
  private readonly modeSteerEl: HTMLElement | null;
  private readonly modeAutoEl: HTMLElement | null;
  private readonly boostDotEl: HTMLElement | null;
  private readonly clearancesWrapEl: HTMLElement | null;
  private readonly clearancesEl: HTMLElement | null;
  private readonly soundToggleBtn: HTMLButtonElement | null;
  private readonly soundStateEl: HTMLElement | null;
  private readonly emailLink: HTMLAnchorElement | null;
  private readonly desktopCueEl: HTMLElement | null;
  private readonly mobileCueEl: HTMLElement | null;
  private readonly liveStatusEl: HTMLElement | null;

  private lastSpeed = -1;
  private lastSpeedBoost = false;
  private clearances = 0;
  private lastBoostDot = false;
  private desktopCueDimmed = false;
  private mobileCueDimmed = false;
  private copyTimer: number | null = null;
  private flashTimer: number | null = null;
  private readonly ac = new AbortController();

  constructor(callbacks?: HudCallbacks) {
    this.speedEl = document.querySelector<HTMLElement>('[data-speed]');
    this.modeToggleBtn = document.querySelector<HTMLButtonElement>('[data-mode-toggle]');
    this.modeSteerEl = document.querySelector<HTMLElement>('[data-mode-steer]');
    this.modeAutoEl = document.querySelector<HTMLElement>('[data-mode-auto]');
    this.boostDotEl = document.querySelector<HTMLElement>('[data-boost-dot]');
    this.clearancesWrapEl = document.querySelector<HTMLElement>('[data-clearances-wrap]');
    this.clearancesEl = document.querySelector<HTMLElement>('[data-clearances]');
    this.soundToggleBtn = document.querySelector<HTMLButtonElement>('[data-sound-toggle]');
    this.soundStateEl = document.querySelector<HTMLElement>('[data-sound-state]');
    this.emailLink = document.querySelector<HTMLAnchorElement>('[data-copy-email]');
    this.desktopCueEl = document.querySelector<HTMLElement>('[data-desktop-cue]');
    this.mobileCueEl = document.querySelector<HTMLElement>('[data-mobile-cue]');
    this.boostPill = document.querySelector<HTMLButtonElement>('[data-boost-pill]');
    this.liveStatusEl = document.querySelector<HTMLElement>('[data-live-status]');

    const opts = { signal: this.ac.signal };

    if (this.modeToggleBtn && callbacks) {
      this.modeToggleBtn.addEventListener('click', () => callbacks.onToggleMode(), opts);
    }

    if (this.soundToggleBtn && callbacks) {
      this.soundToggleBtn.addEventListener('click', () => callbacks.onToggleSound(), opts);
    }

    if (this.emailLink) {
      this.emailLink.addEventListener('click', (e: MouseEvent) => {
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
          return;
        }
        e.preventDefault();
        navigator.clipboard
          .writeText('dahdxr@gmail.com')
          .then(() => {
            this.showCopiedFeedback();
          })
          .catch(() => {
            window.location.href = 'mailto:dahdxr@gmail.com';
          });
      }, opts);
    }
  }

  private showCopiedFeedback(): void {
    if (!this.emailLink) return;
    this.emailLink.classList.add('is-copied');
    if (this.liveStatusEl) {
      this.liveStatusEl.textContent = 'Email copied to clipboard';
    }
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer);
    }
    this.copyTimer = window.setTimeout(() => {
      this.emailLink?.classList.remove('is-copied');
      if (this.liveStatusEl) {
        this.liveStatusEl.textContent = '';
      }
      this.copyTimer = null;
    }, 1600);
  }

  public setMode(mode: ControlMode): void {
    const isSteer = mode === 'steer';
    this.modeSteerEl?.classList.toggle('is-active', isSteer);
    this.modeAutoEl?.classList.toggle('is-active', !isSteer);
    this.modeToggleBtn?.setAttribute('aria-pressed', String(isSteer));
  }

  public setSoundEnabled(enabled: boolean): void {
    if (this.soundStateEl) {
      this.soundStateEl.textContent = enabled ? 'ON' : 'OFF';
    }
    this.soundToggleBtn?.setAttribute('aria-pressed', String(enabled));
  }

  public incrementClearances(): void {
    this.clearances += 1;
    if (this.clearancesEl) {
      this.clearancesEl.textContent = String(this.clearances).padStart(2, '0');
    }
    if (this.clearancesWrapEl) {
      this.clearancesWrapEl.classList.add('is-flash');
      if (this.flashTimer !== null) {
        window.clearTimeout(this.flashTimer);
      }
      this.flashTimer = window.setTimeout(() => {
        this.clearancesWrapEl?.classList.remove('is-flash');
        this.flashTimer = null;
      }, 220);
    }
  }

  public updateFrame(
    kmh: number,
    boostFactor: number,
    hasSteered: boolean,
    hasBoosted: boolean
  ): void {
    const rounded = Math.round(kmh);
    if (rounded !== this.lastSpeed && this.speedEl) {
      this.lastSpeed = rounded;
      this.speedEl.textContent = String(rounded);
    }

    const highSpeed = rounded > 340;
    if (highSpeed !== this.lastSpeedBoost && this.speedEl) {
      this.lastSpeedBoost = highSpeed;
      this.speedEl.classList.toggle('is-boost-speed', highSpeed);
    }

    const boostActive = boostFactor > 0.25;
    if (boostActive !== this.lastBoostDot && this.boostDotEl) {
      this.lastBoostDot = boostActive;
      this.boostDotEl.classList.toggle('is-boost', boostActive);
    }

    if (!this.desktopCueDimmed && hasSteered && hasBoosted && this.desktopCueEl) {
      this.desktopCueDimmed = true;
      this.desktopCueEl.classList.add('is-dimmed');
    }

    if (!this.mobileCueDimmed && hasSteered && this.mobileCueEl) {
      this.mobileCueDimmed = true;
      this.mobileCueEl.classList.add('is-dimmed');
    }
  }

  public dispose(): void {
    if (this.copyTimer !== null) window.clearTimeout(this.copyTimer);
    if (this.flashTimer !== null) window.clearTimeout(this.flashTimer);
    this.ac.abort();
  }
}
