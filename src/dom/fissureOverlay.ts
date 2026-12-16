import type { FaultPoint } from './domToTexture';

interface Point2D {
  x: number;
  y: number;
}

interface Branch {
  fromIndex: number;
  pts: Point2D[];
  triggerAt: number;
}

export class FissureOverlay {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private surfaceEl: HTMLElement;
  private width = 1;
  private height = 1;
  private dpr = 1;

  private normalizedFault: FaultPoint[] = [];
  private faultPx: Point2D[] = [];
  private branches: Branch[] = [];

  private drawProgress = 0;
  private active = false;
  private visible = false;

  // Critically damped spring for crack gap width (stiffness 220, damping 24)
  private gapWidth = 0;
  private gapVelocity = 0;
  private targetGapWidth = 0.8;
  private pointerX = -9999;
  private pointerY = -9999;
  private scrollTension = 0;
  private reducedMotion = false;

  constructor(canvas: HTMLCanvasElement, surfaceEl: HTMLElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.surfaceEl = surfaceEl;
    this.buildFaultGeometry();
    this.resize();
  }

  private buildFaultGeometry(): void {
    // Diagonal architectural fracture passing cleanly below the 1996 text & <hr>
    const isNarrow = window.innerWidth <= 720;
    const segments = isNarrow ? 24 : 26;
    const aspectScale = isNarrow
      ? Math.min(0.45, (window.innerWidth / Math.max(1, window.innerHeight)) * 0.76)
      : 1.0;
    const pts: FaultPoint[] = [];

    const startY = isNarrow ? 0.55 : 0.62;
    const endY = isNarrow ? 0.35 : 0.22;

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const nx = t;
      const baseY = startY + (endY - startY) * t;
      const rawJitter =
        i === 0 || i === segments
          ? 0
          : isNarrow
            ? Math.sin(t * Math.PI * 3.4 + 0.4) * 0.015 +
              Math.cos(t * Math.PI * 7.2) * 0.006 +
              Math.sin(t * Math.PI * 13.0) * 0.0025
            : Math.sin(i * 2.35) * 0.017 +
              Math.cos(i * 5.1) * 0.009 +
              Math.sin(i * 9.7) * 0.0045;
      const jitter = rawJitter * aspectScale;
      pts.push({ nx, ny: Math.max(0.18, Math.min(0.86, baseY + jitter)) });
    }

    if (isNarrow && pts.length > 2) {
      const smoothed = pts.map((p) => ({ ...p }));
      for (let i = 1; i < pts.length - 1; i++) {
        smoothed[i].ny = pts[i - 1].ny * 0.22 + pts[i].ny * 0.56 + pts[i + 1].ny * 0.22;
      }
      this.normalizedFault = smoothed;
      return;
    }

    this.normalizedFault = pts;
  }

  getNormalizedFault(): readonly FaultPoint[] {
    return this.normalizedFault;
  }

  setReducedMotion(val: boolean): void {
    this.reducedMotion = val;
  }

  resize(): void {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * this.dpr));

    this.buildFaultGeometry();
    this.faultPx = this.normalizedFault.map((p) => ({
      x: p.nx * this.width,
      y: p.ny * this.height,
    }));

    // Subtle secondary micro-hairline offshoots scaled proportionally to segment count
    const lastSeg = Math.max(1, this.faultPx.length - 1);
    const branchFractions = [0.23, 0.46, 0.69, 0.81];
    this.branches = branchFractions.map((frac, bIdx) => {
      const idx = Math.max(1, Math.min(lastSeg - 1, Math.round(frac * lastSeg)));
      const origin = this.faultPx[idx];
      const dir = bIdx % 2 === 0 ? 1 : -1;
      const len = Math.min(this.width, this.height) * (0.045 + (bIdx % 3) * 0.016);
      const angle = (dir > 0 ? 0.72 : -0.95) + (bIdx - 1.5) * 0.12;
      const p1 = {
        x: origin.x + Math.cos(angle) * len * 0.55,
        y: origin.y + Math.sin(angle) * len * 0.55,
      };
      const p2 = {
        x: p1.x + Math.cos(angle + dir * 0.28) * len * 0.45,
        y: p1.y + Math.sin(angle + dir * 0.28) * len * 0.45,
      };
      return {
        fromIndex: idx,
        pts: [origin, p1, p2],
        triggerAt: idx / this.faultPx.length,
      };
    });
  }

  reveal(): void {
    this.active = true;
    this.visible = true;
    if (this.reducedMotion) {
      this.drawProgress = 1;
      this.gapWidth = 1.2;
    }
  }

  hide(): void {
    this.active = false;
    this.visible = false;
    this.drawProgress = 0;
    this.gapWidth = 0;
    this.gapVelocity = 0;
    this.scrollTension = 0;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.surfaceEl.style.clipPath = '';
  }

  reset(): void {
    this.hide();
    this.pointerX = -9999;
    this.pointerY = -9999;
  }

  setPointer(x: number, y: number): void {
    this.pointerX = x;
    this.pointerY = y;
  }

  setScrollTension(t: number): void {
    this.scrollTension = Math.max(0, Math.min(1, t));
  }

  distanceToCrack(px: number, py: number): number {
    let minDistSq = Infinity;
    for (let i = 0; i < this.faultPx.length - 1; i++) {
      const a = this.faultPx[i];
      const b = this.faultPx[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      let t = 0;
      if (lenSq > 0.0001) {
        t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq));
      }
      const cx = a.x + dx * t;
      const cy = a.y + dy * t;
      const dSq = (px - cx) * (px - cx) + (py - cy) * (py - cy);
      if (dSq < minDistSq) minDistSq = dSq;
    }
    return Math.sqrt(minDistSq);
  }

  getTensionLevel(): number {
    if (!this.active) return 0;
    const d = this.distanceToCrack(this.pointerX, this.pointerY);
    const prox = Math.max(0, 1 - d / 180);
    return Math.max(prox, this.scrollTension);
  }

  update(dt: number): number {
    if (!this.visible) return 0;

    if (this.drawProgress < 1) {
      this.drawProgress = Math.min(1, this.drawProgress + dt * 2.4);
    }

    const dist = this.distanceToCrack(this.pointerX, this.pointerY);
    const prox = this.reducedMotion ? 0 : Math.max(0, 1 - dist / 180);
    const tension = Math.max(prox * prox, this.scrollTension);

    // Gap widens smoothly from 0.8px up to 5.5px on hover, and up to 16px on scroll pull
    this.targetGapWidth = this.reducedMotion
      ? 1.0
      : 0.8 + prox * prox * 4.7 + this.scrollTension * 13.5;

    const stiffness = 220;
    const damping = 24;
    const force = (this.targetGapWidth - this.gapWidth) * stiffness;
    this.gapVelocity += (force - this.gapVelocity * damping) * dt;
    this.gapWidth = Math.max(0, this.gapWidth + this.gapVelocity * dt);

    this.renderCrackAndSlit(tension);
    return tension;
  }

  private renderCrackAndSlit(tension: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const totalSegs = this.faultPx.length - 1;
    const drawnSegs = Math.max(1, Math.floor(totalSegs * this.drawProgress));

    const upperEdge: Point2D[] = [];
    const lowerEdge: Point2D[] = [];

    for (let i = 0; i <= drawnSegs; i++) {
      const curr = this.faultPx[i];
      const prev = this.faultPx[Math.max(0, i - 1)];
      const next = this.faultPx[Math.min(totalSegs, i + 1)];

      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;

      // Localized widening peaks near the pointer along the fault
      const dPtr = Math.hypot(curr.x - this.pointerX, curr.y - this.pointerY);
      const localBoost = this.reducedMotion ? 0 : Math.max(0, 1 - dPtr / 210);
      const edgeTaper = Math.sin((i / totalSegs) * Math.PI);
      const halfGap =
        (this.gapWidth * (0.35 + 0.65 * edgeTaper) + localBoost * this.gapWidth * 0.55) * 0.5;

      upperEdge.push({ x: curr.x + nx * halfGap, y: curr.y + ny * halfGap });
      lowerEdge.push({ x: curr.x - nx * halfGap, y: curr.y - ny * halfGap });
    }

    // Punch a live transparent slit through #surface-1996 so the sunlit 3D gallery shows directly behind it
    if (!this.reducedMotion && this.gapWidth > 1.05 && upperEdge.length >= 2) {
      let slit = `M ${upperEdge[0].x.toFixed(1)} ${upperEdge[0].y.toFixed(1)}`;
      for (let i = 1; i < upperEdge.length; i++) {
        slit += ` L ${upperEdge[i].x.toFixed(1)} ${upperEdge[i].y.toFixed(1)}`;
      }
      for (let i = lowerEdge.length - 1; i >= 0; i--) {
        slit += ` L ${lowerEdge[i].x.toFixed(1)} ${lowerEdge[i].y.toFixed(1)}`;
      }
      slit += ' Z';
      const w = this.width;
      const h = this.height;
      this.surfaceEl.style.clipPath = `path(evenodd, "M 0 0 H ${w} V ${h} H 0 Z ${slit}")`;
    } else {
      this.surfaceEl.style.clipPath = '';
    }

    // Subtle interior cast lip shadow along upper slit edge for physical plaster depth
    if (!this.reducedMotion && this.gapWidth > 1.5) {
      ctx.strokeStyle = 'rgba(26, 25, 24, 0.28)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      upperEdge.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y + 0.8);
        else ctx.lineTo(p.x, p.y + 0.8);
      });
      ctx.stroke();
    }

    // Surgical vermilion quarry crack lines along both lips
    ctx.strokeStyle = '#D92626';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.95 + tension * 0.45;

    ctx.beginPath();
    upperEdge.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();

    if (this.gapWidth > 1.15) {
      ctx.lineWidth = 0.75 + tension * 0.35;
      ctx.globalAlpha = 0.82;
      ctx.beginPath();
      lowerEdge.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Secondary branching micro-cracks appear as main fissure draws across them
    ctx.lineWidth = 0.65;
    ctx.strokeStyle = `rgba(217, 38, 38, ${0.52 + tension * 0.42})`;
    for (const branch of this.branches) {
      if (this.drawProgress < branch.triggerAt) continue;
      const localT = Math.min(1, (this.drawProgress - branch.triggerAt) * 5.5);
      const [p0, p1, p2] = branch.pts;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      if (localT < 0.5) {
        const k = localT * 2;
        ctx.lineTo(p0.x + (p1.x - p0.x) * k, p0.y + (p1.y - p0.y) * k);
      } else {
        const k = (localT - 0.5) * 2;
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p1.x + (p2.x - p1.x) * k, p1.y + (p2.y - p1.y) * k);
      }
      ctx.stroke();
    }

    ctx.restore();
  }
}
