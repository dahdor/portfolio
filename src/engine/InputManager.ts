export interface InputCallbacks {
  onSteerEngage: () => void;
  onBoostChange: (active: boolean) => void;
  onModeToggleShortcut: () => void;
  onSoundToggleShortcut: () => void;
}

export class InputManager {
  public targetNormX = 0;
  public targetNormY = 0;
  public keyAxisX = 0;
  public keyAxisY = 0;
  public usingKeyboard = false;
  public isBoosting = false;
  public hasSteered = false;
  public hasBoosted = false;
  public lastActivityMs = performance.now();

  private readonly canvas: HTMLCanvasElement;
  private readonly boostPill: HTMLButtonElement | null;
  private readonly hudCornerZones: HTMLElement[];
  private readonly callbacks: InputCallbacks;

  private pointerStartX: number | null = null;
  private pointerStartY: number | null = null;
  private pointerEngaged = false;

  private mouseBoostHeld = false;
  private keyBoostHeld = false;
  private pillBoostHeld = false;
  private pillPointerId: number | null = null;
  private touchHoldBoost = false;

  private activeTouchId: number | null = null;
  private touchPrevX = 0;
  private touchPrevY = 0;
  private touchOriginX = 0;
  private touchOriginY = 0;
  private touchHoldTimer: number | null = null;
  private activeTouches = new Set<number>();

  private readonly keys = new Set<string>();
  private readonly ac = new AbortController();

  constructor(
    canvas: HTMLCanvasElement,
    boostPill: HTMLButtonElement | null,
    callbacks: InputCallbacks
  ) {
    this.canvas = canvas;
    this.boostPill = boostPill;
    this.hudCornerZones = Array.from(
      document.querySelectorAll<HTMLElement>('.hud-bl, .hud-tr, .hud-br')
    );
    this.callbacks = callbacks;

    this.bindEvents();
  }

  public syncTargetFromNorm(normX: number, normY: number): void {
    this.targetNormX = Math.max(-1, Math.min(1, normX));
    this.targetNormY = Math.max(-1, Math.min(1, normY));
  }

  public resetPointerGate(): void {
    this.pointerStartX = null;
    this.pointerStartY = null;
    this.pointerEngaged = false;
  }

  private isInteractiveHudTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return target.closest('a, button') !== null;
  }

  private isPointerInHudZone(e: PointerEvent): boolean {
    if (this.isInteractiveHudTarget(e.target)) return true;
    const h = window.innerHeight;
    if (e.clientY > 130 && e.clientY < h - 120) return false;
    const pad = 12;
    for (let i = 0; i < this.hudCornerZones.length; i++) {
      const rect = this.hudCornerZones[i].getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (
        e.clientX >= rect.left - pad &&
        e.clientX <= rect.right + pad &&
        e.clientY >= rect.top - pad &&
        e.clientY <= rect.bottom + pad
      ) {
        return true;
      }
    }
    return false;
  }

  private markActivity(): void {
    this.lastActivityMs = performance.now();
  }

  private updateBoostState(): void {
    const next =
      this.mouseBoostHeld ||
      this.keyBoostHeld ||
      this.pillBoostHeld ||
      this.touchHoldBoost;
    if (next !== this.isBoosting) {
      this.isBoosting = next;
      if (next) {
        this.hasBoosted = true;
        this.markActivity();
      }
      if (this.boostPill) {
        this.boostPill.classList.toggle('is-active', this.pillBoostHeld);
      }
      this.callbacks.onBoostChange(next);
    }
  }

  private updateKeyAxes(): void {
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const up = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const down = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;

    this.keyAxisX = right - left;
    this.keyAxisY = up - down;
  }

  private clearTouchHoldTimer(): void {
    if (this.touchHoldTimer !== null) {
      window.clearTimeout(this.touchHoldTimer);
      this.touchHoldTimer = null;
    }
  }

  private bindEvents(): void {
    const opts = { signal: this.ac.signal };

    window.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        if (this.isPointerInHudZone(e)) return;
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);

        if (this.pointerStartX === null || this.pointerStartY === null) {
          this.pointerStartX = e.clientX;
          this.pointerStartY = e.clientY;
        }

        const moved = Math.hypot(
          e.clientX - this.pointerStartX,
          e.clientY - this.pointerStartY
        );

        if (!this.pointerEngaged && moved > 12) {
          this.pointerEngaged = true;
          this.hasSteered = true;
          this.usingKeyboard = false;
          this.markActivity();
          this.callbacks.onSteerEngage();
        }

        if (this.pointerEngaged) {
          this.usingKeyboard = false;
          this.targetNormX = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1));
          this.targetNormY = Math.max(-1, Math.min(1, 1 - (e.clientY / h) * 2));
          this.markActivity();
        }
      },
      opts
    );

    window.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        if (e.button !== 0) return;
        if (this.isInteractiveHudTarget(e.target)) return;
        this.mouseBoostHeld = true;
        this.updateBoostState();
      },
      opts
    );

    window.addEventListener(
      'pointerup',
      (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        if (this.mouseBoostHeld) {
          this.mouseBoostHeld = false;
          this.updateBoostState();
        }
      },
      opts
    );

    window.addEventListener(
      'blur',
      () => {
        this.keys.clear();
        this.updateKeyAxes();
        this.mouseBoostHeld = false;
        this.keyBoostHeld = false;
        this.pillBoostHeld = false;
        this.pillPointerId = null;
        this.touchHoldBoost = false;
        this.clearTouchHoldTimer();
        this.activeTouches.clear();
        this.activeTouchId = null;
        this.updateBoostState();
      },
      opts
    );

    window.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;

        if (e.code === 'KeyM') {
          if (!e.repeat) this.callbacks.onSoundToggleShortcut();
          return;
        }

        if (e.code === 'KeyP' || (e.code === 'Tab' && document.activeElement === document.body)) {
          if (e.code === 'Tab') e.preventDefault();
          if (!e.repeat) this.callbacks.onModeToggleShortcut();
          return;
        }

        if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
          if (e.code === 'Space' && !this.isInteractiveHudTarget(e.target)) {
            e.preventDefault();
          }
          if (!this.isInteractiveHudTarget(e.target)) {
            this.keyBoostHeld = true;
            this.updateBoostState();
          }
          return;
        }

        if (
          e.code === 'KeyW' ||
          e.code === 'KeyA' ||
          e.code === 'KeyS' ||
          e.code === 'KeyD' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight'
        ) {
          e.preventDefault();
          this.keys.add(e.code);
          this.updateKeyAxes();
          this.usingKeyboard = true;
          this.hasSteered = true;
          this.markActivity();
          this.callbacks.onSteerEngage();
        }
      },
      opts
    );

    window.addEventListener(
      'keyup',
      (e: KeyboardEvent) => {
        if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
          this.keyBoostHeld = false;
          this.updateBoostState();
          return;
        }
        if (this.keys.delete(e.code)) {
          this.updateKeyAxes();
        }
      },
      opts
    );

    // Canvas multi-touch relative steering (1.35x thumb-offset) + two-finger / stationary-hold boost
    this.canvas.addEventListener(
      'touchstart',
      (e: TouchEvent) => {
        e.preventDefault();
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          this.activeTouches.add(t.identifier);

          if (this.activeTouchId === null) {
            this.activeTouchId = t.identifier;
            this.touchPrevX = t.clientX;
            this.touchPrevY = t.clientY;
            this.touchOriginX = t.clientX;
            this.touchOriginY = t.clientY;
            this.usingKeyboard = false;
            this.hasSteered = true;
            this.markActivity();
            this.callbacks.onSteerEngage();

            this.clearTouchHoldTimer();
            this.touchHoldTimer = window.setTimeout(() => {
              if (this.activeTouchId !== null) {
                this.touchHoldBoost = true;
                this.updateBoostState();
              }
            }, 320);
          }
        }

        if (this.activeTouches.size >= 2) {
          this.clearTouchHoldTimer();
          this.touchHoldBoost = true;
          this.updateBoostState();
        }
      },
      { passive: false, signal: this.ac.signal }
    );

    this.canvas.addEventListener(
      'touchmove',
      (e: TouchEvent) => {
        e.preventDefault();
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);

        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === this.activeTouchId) {
            const dx = t.clientX - this.touchPrevX;
            const dy = t.clientY - this.touchPrevY;
            this.touchPrevX = t.clientX;
            this.touchPrevY = t.clientY;

            if (Math.hypot(t.clientX - this.touchOriginX, t.clientY - this.touchOriginY) > 14) {
              this.clearTouchHoldTimer();
            }

            const sensitivity = 1.35;
            this.targetNormX = Math.max(
              -1,
              Math.min(1, this.targetNormX + (dx / (w * 0.42)) * sensitivity)
            );
            this.targetNormY = Math.max(
              -1,
              Math.min(1, this.targetNormY - (dy / (h * 0.42)) * sensitivity)
            );
            this.markActivity();
          }
        }
      },
      { passive: false, signal: this.ac.signal }
    );

    const endCanvasTouches = (e: TouchEvent): void => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        this.activeTouches.delete(t.identifier);
        if (t.identifier === this.activeTouchId) {
          this.activeTouchId = null;
          this.clearTouchHoldTimer();
        }
      }
      if (this.activeTouches.size < 2 && this.activeTouchId === null) {
        this.touchHoldBoost = false;
        this.updateBoostState();
      } else if (this.activeTouches.size === 1) {
        this.touchHoldBoost = false;
        this.updateBoostState();
      }
    };

    this.canvas.addEventListener('touchend', endCanvasTouches, { passive: true, signal: this.ac.signal });
    this.canvas.addEventListener('touchcancel', endCanvasTouches, { passive: true, signal: this.ac.signal });

    // Dedicated mobile Boost pill unified on Pointer Events + pointer capture
    if (this.boostPill) {
      const pill = this.boostPill;

      const releasePill = (e: PointerEvent): void => {
        if (this.pillPointerId !== null && e.pointerId !== this.pillPointerId) return;
        if (pill.hasPointerCapture(e.pointerId)) {
          try {
            pill.releasePointerCapture(e.pointerId);
          } catch {
            // Pointer capture already released by browser
          }
        }
        this.pillPointerId = null;
        if (this.pillBoostHeld) {
          this.pillBoostHeld = false;
          this.updateBoostState();
        }
      };

      pill.addEventListener(
        'pointerdown',
        (e: PointerEvent) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          this.pillPointerId = e.pointerId;
          try {
            pill.setPointerCapture(e.pointerId);
          } catch {
            // Synthetic pointer events may not support capture
          }
          this.pillBoostHeld = true;
          this.updateBoostState();
        },
        opts
      );

      pill.addEventListener('pointerup', releasePill, opts);
      pill.addEventListener('pointercancel', releasePill, opts);
      pill.addEventListener('lostpointercapture', releasePill, opts);
    }
  }

  public dispose(): void {
    this.clearTouchHoldTimer();
    this.ac.abort();
  }
}
