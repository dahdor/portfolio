import * as THREE from 'three';

const PAPER_BASE = '#F5F2EB';
const INK_CARBON = '#0B0B0D';
const INK_HAIRLINE = 'rgba(11, 11, 13, 0.09)';
const OPTIC_CRIMSON = '#D9162B';

export class PosterCanvas {
  readonly canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;

  constructor() {
    this.canvas = document.createElement('canvas');
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Failed to acquire 2D context for archival poster');
    }
    this.ctx = ctx;
    this.texture = this.createTexture();
  }

  private createTexture(): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  }

  render(viewportW: number, viewportH: number, dpr: number): THREE.CanvasTexture {
    const safeW = Math.max(1, Math.round(viewportW));
    const safeH = Math.max(1, Math.round(viewportH));
    const pixelW = Math.max(1, Math.round(safeW * dpr));
    const pixelH = Math.max(1, Math.round(safeH * dpr));

    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
      // Recreate CanvasTexture on dimension change so WebGL2 immutable texStorage2D reallocates cleanly
      this.texture.dispose();
      this.texture = this.createTexture();
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = PAPER_BASE;
    ctx.fillRect(0, 0, safeW, safeH);

    const isMobile = safeW < 640;
    const rawFontSize = isMobile
      ? Math.max(66, Math.min(safeW * 0.232, 150))
      : Math.max(132, Math.min(safeW * 0.215, 320));
    const fontSize = Math.min(rawFontSize, safeH * 0.44);

    const cx = safeW * 0.5;
    const cy = safeH * 0.5;

    // Four subtle 12px archival registration crosshairs symmetrically framing the wordmark
    const regDx = Math.min(safeW * (isMobile ? 0.34 : 0.26), fontSize * 1.48);
    const regDy = Math.min(safeH * (isMobile ? 0.23 : 0.27), fontSize * 0.88);
    const arm = 6;
    ctx.strokeStyle = INK_HAIRLINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const marks: readonly [number, number][] = [
      [cx - regDx, cy - regDy],
      [cx + regDx, cy - regDy],
      [cx - regDx, cy + regDy],
      [cx + regDx, cy + regDy],
    ];
    for (const [mx, my] of marks) {
      const px = Math.round(mx) + 0.5;
      const py = Math.round(my) + 0.5;
      ctx.moveTo(px - arm, py);
      ctx.lineTo(px + arm, py);
      ctx.moveTo(px, py - arm);
      ctx.lineTo(px, py + arm);
    }
    ctx.stroke();

    // Single razor-sharp 5px archival crimson registration datum pip clearly above dahdor & glass crown
    const pipY = Math.max(safeH * 0.135, cy - Math.max(fontSize * 0.96, isMobile ? 168 : 265));
    ctx.fillStyle = OPTIC_CRIMSON;
    ctx.beginPath();
    ctx.arc(cx, pipY, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Monumental jet carbon poster typography
    ctx.fillStyle = INK_CARBON;
    ctx.font = `700 ${fontSize}px "DM Sans Variable", "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textBaseline = 'middle';
    const word = 'dahdor';
    const tracking = -0.052 * fontSize;
    const baselineY = cy + fontSize * 0.03;

    if (typeof ctx.letterSpacing === 'string') {
      ctx.letterSpacing = `${tracking}px`;
      ctx.textAlign = 'center';
      ctx.fillText(word, cx, baselineY);
      ctx.letterSpacing = '0px';
    } else {
      ctx.textAlign = 'left';
      const widths = [...word].map((ch) => ctx.measureText(ch).width);
      const totalWidth =
        widths.reduce((sum, w) => sum + w, 0) + tracking * (word.length - 1);
      let cursorX = cx - totalWidth * 0.5;
      for (let i = 0; i < word.length; i++) {
        ctx.fillText(word[i], cursorX, baselineY);
        cursorX += widths[i] + tracking;
      }
    }

    ctx.restore();
    this.texture.needsUpdate = true;
    return this.texture;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
