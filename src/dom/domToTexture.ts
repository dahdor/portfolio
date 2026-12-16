import * as THREE from 'three';

export interface FaultPoint {
  nx: number;
  ny: number;
}

export function rasterize1996Surface(
  surfaceEl: HTMLElement,
  faultPoints?: readonly FaultPoint[],
): THREE.CanvasTexture {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.floor(vw * dpr));
  canvas.height = Math.max(2, Math.floor(vh * dpr));

  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, vw, vh);

  // Draw <hr> elements accurately
  const hrs = surfaceEl.querySelectorAll('hr');
  hrs.forEach((hr) => {
    const r = hr.getBoundingClientRect();
    ctx.fillStyle = '#808080';
    ctx.fillRect(r.left, r.top, r.width, 1);
    ctx.fillStyle = '#D4D4D4';
    ctx.fillRect(r.left, r.top + 1, r.width, 1);
  });

  // Walk all text nodes with exact Range client rects so wrapping and font metrics match 1:1
  const walker = document.createTreeWalker(surfaceEl, NodeFilter.SHOW_TEXT);
  const range = document.createRange();

  let node = walker.nextNode();
  while (node) {
    const text = node.textContent;
    const parent = node.parentElement;
    if (text && text.trim().length > 0 && parent) {
      const style = window.getComputedStyle(parent);
      const fontSize = parseFloat(style.fontSize) || 16;
      const fontWeight = style.fontWeight || '400';
      const fontStyle = style.fontStyle || 'normal';
      const fontFamily = style.fontFamily || '"Times New Roman", Times, serif';
      const color = style.color || '#000000';
      const isLink = parent.tagName === 'A';

      ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
      ctx.fillStyle = color;
      ctx.textBaseline = 'alphabetic';

      // Measure word-by-word or per-line range chunks so multi-line wraps match identically
      let start = 0;
      while (start < text.length) {
        let end = start + 1;
        range.setStart(node, start);
        range.setEnd(node, end);
        const startRect = range.getBoundingClientRect();

        while (end < text.length) {
          range.setEnd(node, end + 1);
          const rects = range.getClientRects();
          if (rects.length > 1) {
            range.setEnd(node, end);
            break;
          }
          end++;
        }

        const chunk = text.slice(start, end);
        const rect = range.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && chunk.trim().length > 0) {
          const metrics = ctx.measureText(chunk);
          const ascent = metrics.actualBoundingBoxAscent || fontSize * 0.78;
          const baselineY = rect.top + (rect.height - ascent) * 0.45 + ascent;
          ctx.fillText(chunk, rect.left, baselineY);

          if (isLink) {
            ctx.fillStyle = color;
            ctx.fillRect(rect.left, baselineY + 1.5, rect.width, 1);
          }
        } else if (startRect.width === 0) {
          // Whitespace-only slice
        }

        start = end;
      }
    }
    node = walker.nextNode();
  }

  // Subtle vermilion fracture trace baked onto the surface right at the moment of split
  if (faultPoints && faultPoints.length > 1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(217, 38, 38, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    faultPoints.forEach((pt, idx) => {
      const px = pt.nx * vw;
      const py = pt.ny * vh;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
