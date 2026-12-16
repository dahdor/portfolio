import gsap from 'gsap';
import type { CatatumboAudio } from '../audio/CatatumboAudio';

export interface OverlayCallbacks {
  onLinkHover: () => void;
  onSoundToggled?: (enabled: boolean) => void;
}

const EMAIL_ADDRESS = 'dahdxr@gmail.com';

export class OverlayController {
  private readonly soundButton: HTMLButtonElement;
  private readonly soundLabel: HTMLElement;
  private readonly actOneCue: HTMLElement;
  private readonly actTwoWhisper: HTMLElement;
  private readonly whisperText: HTMLElement;
  private readonly actThreePresence: HTMLElement;
  private readonly wordmarkMask: HTMLElement;
  private readonly wordmarkText: HTMLElement;
  private readonly quickRail: HTMLElement;
  private readonly audio: CatatumboAudio;
  private readonly callbacks: OverlayCallbacks;

  private idleTimer: number | null = null;
  private hasChargedOrScrolled = false;
  private actOneVisible = false;
  private actTwoActive = false;
  private actThreeActive = false;
  private copyResetTimers = new WeakMap<HTMLElement, number>();
  private reducedMotion: boolean;

  constructor(audio: CatatumboAudio, callbacks: OverlayCallbacks, reducedMotion: boolean) {
    this.audio = audio;
    this.callbacks = callbacks;
    this.reducedMotion = reducedMotion;

    this.soundButton = document.getElementById('sound-toggle') as HTMLButtonElement;
    this.soundLabel = this.soundButton.querySelector('.sound-label') as HTMLElement;
    this.actOneCue = document.getElementById('act-one-cue') as HTMLElement;
    this.actTwoWhisper = document.getElementById('act-two-whisper') as HTMLElement;
    this.whisperText = this.actTwoWhisper.querySelector('.whisper-text') as HTMLElement;
    this.actThreePresence = document.getElementById('act-three-presence') as HTMLElement;
    this.wordmarkMask = this.actThreePresence.querySelector('.wordmark-mask') as HTMLElement;
    this.wordmarkText = this.actThreePresence.querySelector('.wordmark-text') as HTMLElement;
    this.quickRail = document.getElementById('quick-rail') as HTMLElement;

    gsap.set(this.wordmarkText, { yPercent: reducedMotion ? 0 : 108 });
    this.wordmarkMask.classList.toggle('is-revealed', reducedMotion);
    this.bindEvents();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  revealOpening(): void {
    document.body.classList.add('is-ready');

    this.actOneVisible = true;
    gsap.to(this.actOneCue, {
      opacity: 1,
      y: 0,
      duration: this.reducedMotion ? 0.01 : 0.9,
      delay: this.reducedMotion ? 0 : 0.35,
      ease: 'power2.out',
    });

    // After 3.5s idle in Act I, crossfade SCROLL -> HOLD TO CHARGE hint
    this.idleTimer = window.setTimeout(() => {
      if (!this.hasChargedOrScrolled) {
        this.actOneCue.classList.add('show-charge-hint');
      }
    }, 3500);
  }

  markUserCharged(): void {
    if (!this.hasChargedOrScrolled) {
      this.hasChargedOrScrolled = true;
      this.hideActOneCue();
    }
  }

  setChargingState(charging: boolean): void {
    document.body.classList.toggle('is-charging', charging);
  }

  updateScroll(scrollProgress: number): void {
    // Act I cue fades out cleanly once scrollProgress > 0.06
    if (scrollProgress > 0.06 && !this.hasChargedOrScrolled) {
      this.hasChargedOrScrolled = true;
      this.hideActOneCue();
    } else if (scrollProgress <= 0.03 && !this.actOneVisible && !this.hasChargedOrScrolled) {
      this.actOneVisible = true;
      gsap.to(this.actOneCue, { opacity: 1, duration: 0.45, ease: 'power2.out' });
    }

    // Act II Whisper Beat ("Quiet until it isn't.") smoothly & deterministically bound to scroll 0.38-0.64
    const inFactor = Math.max(0, Math.min(1, (scrollProgress - 0.38) / 0.07));
    const outFactor = 1 - Math.max(0, Math.min(1, (scrollProgress - 0.58) / 0.07));
    const whisperAlpha = inFactor * outFactor;
    const isActTwoVisible = whisperAlpha > 0.01;
    if (isActTwoVisible !== this.actTwoActive) {
      this.actTwoActive = isActTwoVisible;
      this.actTwoWhisper.setAttribute('aria-hidden', String(!isActTwoVisible));
    }
    this.actTwoWhisper.style.opacity = whisperAlpha.toFixed(3);
    if (!this.reducedMotion) {
      const yShift = scrollProgress < 0.5 ? (1 - inFactor) * 110 : -(1 - outFactor) * 110;
      this.whisperText.style.transform = `translateY(${yShift.toFixed(1)}%)`;
    } else {
      this.whisperText.style.transform = 'translateY(0%)';
    }

    // Persistent Quick-Access Rail fades out as Act III enters
    this.quickRail.classList.toggle('is-hidden', scrollProgress > 0.7);

    // Act III Monumental Presence (scroll 0.74-1.00)
    const shouldShowActThree = scrollProgress >= 0.74;
    if (shouldShowActThree !== this.actThreeActive) {
      this.actThreeActive = shouldShowActThree;
      this.actThreePresence.classList.toggle('is-interactive', shouldShowActThree);

      gsap.killTweensOf([this.actThreePresence, this.wordmarkText]);
      if (shouldShowActThree) {
        if (this.reducedMotion) {
          this.wordmarkMask.classList.add('is-revealed');
        }
        gsap.to(this.actThreePresence, {
          opacity: 1,
          y: 0,
          duration: this.reducedMotion ? 0.01 : 0.72,
          ease: 'power3.out',
        });
        gsap.fromTo(
          this.wordmarkText,
          { yPercent: this.reducedMotion ? 0 : 108 },
          {
            yPercent: 0,
            duration: this.reducedMotion ? 0.01 : 0.78,
            ease: 'power3.out',
            onComplete: () => {
              if (this.actThreeActive) {
                this.wordmarkMask.classList.add('is-revealed');
              }
            },
          },
        );
      } else {
        this.wordmarkMask.classList.remove('is-revealed');
        gsap.to(this.actThreePresence, {
          opacity: 0,
          duration: this.reducedMotion ? 0.01 : 0.4,
          ease: 'power2.in',
        });
        if (!this.reducedMotion) {
          gsap.to(this.wordmarkText, {
            yPercent: 108,
            duration: 0.4,
            ease: 'power2.in',
          });
        }
      }
    }
  }

  showFallbackImmediate(): void {
    document.body.classList.add('no-webgl', 'is-ready');
    this.actOneCue.style.display = 'none';
    this.actTwoWhisper.style.display = 'none';
    this.quickRail.classList.add('is-hidden');
    this.actThreePresence.classList.add('is-interactive');
    this.actThreePresence.style.opacity = '1';
    this.wordmarkMask.classList.add('is-revealed');
    this.wordmarkText.style.transform = 'translateY(0%)';
    this.soundButton.style.display = 'none';
  }

  private hideActOneCue(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.actOneVisible = false;
    gsap.killTweensOf(this.actOneCue);
    gsap.to(this.actOneCue, {
      opacity: 0,
      y: this.reducedMotion ? 0 : 8,
      duration: this.reducedMotion ? 0.01 : 0.45,
      ease: 'power2.in',
    });
  }

  private bindEvents(): void {
    this.soundButton.addEventListener('click', async () => {
      const active = await this.audio.toggle();
      this.soundButton.setAttribute('aria-pressed', String(active));
      this.soundLabel.textContent = active ? 'SOUND ON' : 'SOUND OFF';
      this.callbacks.onSoundToggled?.(active);
    });

    const allLinks = document.querySelectorAll<HTMLAnchorElement>('[data-link]');
    allLinks.forEach((link) => {
      link.addEventListener('pointerenter', () => {
        this.callbacks.onLinkHover();
        this.audio.playMicroTick();
      });

      link.addEventListener('focus', () => {
        this.callbacks.onLinkHover();
      });

      if (link.dataset.link === 'email') {
        link.addEventListener('click', (event) => {
          // Shift+click triggers direct mailto; regular click copies email with inline COPIED feedback
          if (event.shiftKey) return;
          if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') return;

          event.preventDefault();
          void navigator.clipboard.writeText(EMAIL_ADDRESS).then(() => {
            this.audio.playMicroTick();
            this.callbacks.onLinkHover();
            this.flashCopiedState(link);
          });
        });
      }
    });
  }

  private flashCopiedState(link: HTMLAnchorElement): void {
    const prevTimer = this.copyResetTimers.get(link);
    if (prevTimer) window.clearTimeout(prevTimer);

    const railLabel = link.querySelector<HTMLElement>('.rail-email-label');
    link.classList.add('is-copied');
    if (railLabel) railLabel.textContent = 'COPIED';

    const timer = window.setTimeout(() => {
      link.classList.remove('is-copied');
      if (railLabel) railLabel.textContent = 'MAIL';
    }, 1800);
    this.copyResetTimers.set(link, timer);
  }

  dispose(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}
