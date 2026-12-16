import * as THREE from 'three';

export interface StencilSlot {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
}

export type StencilKey = 'NOISE' | 'HYPE' | 'BLOAT' | 'EGO' | 'DAHDOR';

const LABELS: readonly StencilKey[] = ['NOISE', 'HYPE', 'BLOAT', 'EGO', 'DAHDOR'];
const ATLAS_SIZE = 1024;
const STRIP_H = 192;
const STRIP_GAP = 12;

export interface StencilAtlasResult {
  texture: THREE.DataTexture;
  slots: Record<StencilKey, StencilSlot>;
  dispose: () => void;
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  tracking: number,
): void {
  const chars = [...text];
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalWidth = widths.reduce((a, b) => a + b, 0) + tracking * (chars.length - 1);
  let cursor = centerX - totalWidth * 0.5;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cursor, centerY);
    cursor += widths[i] + tracking;
  }
}

export function createStencilAtlas(): StencilAtlasResult {
  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = ATLAS_SIZE;
  heightCanvas.height = ATLAS_SIZE;
  const ctx = heightCanvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

  const slots = {} as Record<StencilKey, StencilSlot>;

  LABELS.forEach((label, index) => {
    const topPx = 8 + index * (STRIP_H + STRIP_GAP);
    const centerY = topPx + STRIP_H * 0.54;
    const isWordmark = label === 'DAHDOR';
    const fontSize = isWordmark ? 94 : 112;
    const tracking = isWordmark ? 26 : 18;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, topPx, ATLAS_SIZE, STRIP_H);
    ctx.clip();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `${isWordmark ? '400' : '600'} ${fontSize}px Georgia, "Times New Roman", serif`;

    // Layered blurred strokes synthesize a chiseled V-groove depth profile.
    ctx.filter = 'blur(5px)';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    drawSpacedText(ctx, label, ATLAS_SIZE * 0.5, centerY, tracking);

    ctx.filter = 'blur(2.2px)';
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    drawSpacedText(ctx, label, ATLAS_SIZE * 0.5, centerY, tracking);

    ctx.filter = 'blur(0.6px)';
    ctx.fillStyle = 'rgba(0,0,0,0.86)';
    drawSpacedText(ctx, label, ATLAS_SIZE * 0.5, centerY, tracking);

    ctx.filter = 'none';
    ctx.restore();

    // Flip Y for WebGL UV orientation with inner padding to eliminate mipmap bleed across adjacent strips.
    const padY = 8 / ATLAS_SIZE;
    slots[label] = {
      uMin: 0.06,
      uMax: 0.94,
      vMin: 1 - (topPx + STRIP_H) / ATLAS_SIZE + padY,
      vMax: 1 - topPx / ATLAS_SIZE - padY,
    };
  });

  const src = ctx.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE).data;
  const out = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  const strength = 4.6;

  const sampleH = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(ATLAS_SIZE - 1, x));
    const cy = Math.max(0, Math.min(ATLAS_SIZE - 1, y));
    return src[(cy * ATLAS_SIZE + cx) * 4] / 255;
  };

  for (let y = 0; y < ATLAS_SIZE; y++) {
    const outRow = ATLAS_SIZE - 1 - y;
    for (let x = 0; x < ATLAS_SIZE; x++) {
      const hL = sampleH(x - 1, y);
      const hR = sampleH(x + 1, y);
      const hU = sampleH(x, y - 1);
      const hD = sampleH(x, y + 1);
      const hC = sampleH(x, y);

      const dx = (hR - hL) * strength;
      const dy = (hU - hD) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);

      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;

      const idx = (outRow * ATLAS_SIZE + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = Math.round(hC * 255);
    }
  }

  const texture = new THREE.DataTexture(out, ATLAS_SIZE, ATLAS_SIZE, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  return {
    texture,
    slots,
    dispose: () => texture.dispose(),
  };
}
