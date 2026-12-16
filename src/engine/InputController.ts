import type { LensPhysics } from './LensPhysics';

interface VelocitySample {
  x: number;
  y: number;
  t: number;
}

export interface InputCallbacks {
  onFirstInteract: () => void;
  onGrab: (normX: number) => void;
  onPulse: (normX: number, amplitude: number) => void;
  onToggleAudio: () => void;
}

const VELOCITY_WINDOW_MS = 80;
const TAP_MAX_DIST_PX = 8;
const TAP_MAX_DURATION_MS = 240;

export class InputController {
  private canvas: HTMLCanvasElement;
  private physics: LensPhysics;
  private callbacks: InputCallbacks;

  private activePointerId: number | null = null;
  private downClientX = 0;
  private downClientY = 0;
  private downTime = 0;
  private totalTravelPx = 0;
  private lastClientX = 0;
  private lastClientY = 0;
  private lastMoveTime = 0;
  private samples: VelocitySample[] = [];
  private interacted = false;

  constructor(canvas: HTMLCanvasElement, physics: LensPhysics, callbacks: InputCallbacks) {
    this.canvas = canvas;
    this.physics = physics;
    this.callbacks = callbacks;

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('keydown', this.onKeyDown);
  }

  private markInteracted(): void {
    if (!this.interacted) {
      this.interacted = true;
      this.callbacks.onFirstInteract();
    }
  }

  private clientToWorld(clientX: number, clientY: number): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    return [nx * (this.physics.worldW * 0.5), ny * (this.physics.worldH * 0.5)];
  }

  private pushSample(worldX: number, worldY: number, now: number): void {
    this.samples.push({ x: worldX, y: worldY, t: now });
    const cutoff = now - VELOCITY_WINDOW_MS;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
  }

  private computeReleaseVelocity(now: number): [number, number] {
    const cutoff = now - VELOCITY_WINDOW_MS;
    const valid = this.samples.filter((s) => s.t >= cutoff);
    if (valid.length < 2) return [0, 0];

    let weightedVx = 0;
    let weightedVy = 0;
    let totalWeight = 0;

    for (let i = 1; i < valid.length; i++) {
      const prev = valid[i - 1];
      const curr = valid[i];
      const dtSec = (curr.t - prev.t) / 1000;
      if (dtSec < 0.001) continue;
      const weight = i;
      weightedVx += ((curr.x - prev.x) / dtSec) * weight;
      weightedVy += ((curr.y - prev.y) / dtSec) * weight;
      totalWeight += weight;
    }

    if (totalWeight <= 0) return [0, 0];
    return [weightedVx / totalWeight, weightedVy / totalWeight];
  }

  private updateCursor(): void {
    if (this.activePointerId !== null) {
      this.canvas.style.cursor = 'grabbing';
    } else if (this.physics.isHovered) {
      this.canvas.style.cursor = 'grab';
    } else {
      this.canvas.style.cursor = 'default';
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.activePointerId !== null) return;

    const isCoarse = e.pointerType !== 'mouse';
    const [wx, wy] = this.clientToWorld(e.clientX, e.clientY);
    const hitGlass = this.physics.hitTest(wx, wy, isCoarse);

    this.markInteracted();

    if (hitGlass) {
      this.activePointerId = e.pointerId;
      this.downClientX = e.clientX;
      this.downClientY = e.clientY;
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      this.downTime = performance.now();
      this.lastMoveTime = this.downTime;
      this.totalTravelPx = 0;
      this.samples = [{ x: wx, y: wy, t: this.downTime }];

      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events without an active pointer session do not support capture
      }

      this.physics.beginDrag(wx, wy);
      this.callbacks.onGrab(this.physics.getNormalizedX());
      this.updateCursor();
    } else {
      this.physics.inviteToPoint(wx, wy);
      this.callbacks.onPulse(this.physics.getNormalizedX(), 0.65);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const isCoarse = e.pointerType !== 'mouse';
    const [wx, wy] = this.clientToWorld(e.clientX, e.clientY);

    if (this.activePointerId === e.pointerId) {
      const now = performance.now();
      const dtSec = Math.max(0.001, (now - this.lastMoveTime) / 1000);
      this.totalTravelPx += Math.hypot(e.clientX - this.lastClientX, e.clientY - this.lastClientY);
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      this.lastMoveTime = now;

      this.physics.moveDrag(wx, wy, dtSec);
      this.pushSample(wx, wy, now);
      return;
    }

    if (!isCoarse) {
      this.physics.setPointerHover(wx, wy, true, false);
      this.updateCursor();
    }
  };

  private finishDrag(e: PointerEvent, cancelled: boolean): void {
    if (this.activePointerId !== e.pointerId) return;

    const now = performance.now();
    const [wx, wy] = this.clientToWorld(e.clientX, e.clientY);
    const duration = now - this.downTime;
    const displacement = Math.hypot(e.clientX - this.downClientX, e.clientY - this.downClientY);
    const isTap =
      !cancelled &&
      duration < TAP_MAX_DURATION_MS &&
      displacement < TAP_MAX_DIST_PX &&
      this.totalTravelPx < TAP_MAX_DIST_PX * 1.5;

    const [vx, vy] = cancelled ? [0, 0] : this.computeReleaseVelocity(now);

    try {
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if pointer capture was already released
    }

    this.activePointerId = null;
    this.samples = [];

    this.physics.endDrag(vx, vy, isTap, wx, wy);
    if (isTap) {
      this.callbacks.onPulse(this.physics.getNormalizedX(), 0.9);
    }

    if (e.pointerType === 'mouse') {
      this.physics.setPointerHover(wx, wy, true, false);
    } else {
      this.physics.setPointerHover(wx, wy, false, true);
    }
    this.updateCursor();
  }

  private onPointerUp = (e: PointerEvent): void => {
    this.finishDrag(e, false);
  };

  private onPointerCancel = (e: PointerEvent): void => {
    this.finishDrag(e, true);
  };

  private onPointerLeave = (): void => {
    if (this.activePointerId !== null) return;
    this.physics.setPointerHover(0, 0, false, false);
    this.updateCursor();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const active = document.activeElement;
    const isInteractiveFocus =
      active instanceof HTMLButtonElement ||
      active instanceof HTMLAnchorElement ||
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement;

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        this.markInteracted();
        this.physics.applyImpulse(-4.8, 0);
        this.callbacks.onPulse(this.physics.getNormalizedX(), 0.6);
        break;
      case 'ArrowRight':
        e.preventDefault();
        this.markInteracted();
        this.physics.applyImpulse(4.8, 0);
        this.callbacks.onPulse(this.physics.getNormalizedX(), 0.6);
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.markInteracted();
        this.physics.applyImpulse(0, 4.8);
        this.callbacks.onPulse(this.physics.getNormalizedX(), 0.6);
        break;
      case 'ArrowDown':
        e.preventDefault();
        this.markInteracted();
        this.physics.applyImpulse(0, -4.8);
        this.callbacks.onPulse(this.physics.getNormalizedX(), 0.6);
        break;
      case ' ':
        if (isInteractiveFocus) return;
        e.preventDefault();
        this.markInteracted();
        this.physics.triggerCenterPulse(1.0);
        this.callbacks.onPulse(this.physics.getNormalizedX(), 0.95);
        break;
      case 'r':
      case 'R':
        if (isInteractiveFocus) return;
        this.markInteracted();
        this.physics.recenter();
        break;
      case 'm':
      case 'M':
        if (isInteractiveFocus) return;
        this.callbacks.onToggleAudio();
        break;
    }
  };

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
