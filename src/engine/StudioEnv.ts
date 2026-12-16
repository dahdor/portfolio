import * as THREE from 'three';

export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Architectural daylight concrete gallery gradient (zenith sky -> horizon haze -> floor bounce)
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0.0, '#F6F4EE');
    bg.addColorStop(0.35, '#EAE8E2');
    bg.addColorStop(0.54, '#D6D3CB');
    bg.addColorStop(0.75, '#BFB9AE');
    bg.addColorStop(1.0, '#A59F94');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // High-contrast overhead brutalist skylight softbox strips for crisp carbon chamfer catchlights
    ctx.fillStyle = '#FFFFFF';
    for (let i = 0; i < 6; i++) {
      const x = i * 44 + 8;
      ctx.fillRect(x, 6, 22, 34);
    }

    // Dark louver ribs between skylight openings to create specular edge contrast during banking
    ctx.fillStyle = '#8F8A80';
    for (let i = 0; i < 6; i++) {
      const x = i * 44 + 32;
      ctx.fillRect(x, 4, 10, 28);
    }

    // Subtle lateral gallery bounce panels
    const sideGrad = ctx.createLinearGradient(0, 44, 0, 74);
    sideGrad.addColorStop(0, 'rgba(255, 253, 248, 0.55)');
    sideGrad.addColorStop(1, 'rgba(227, 225, 219, 0.0)');
    ctx.fillStyle = sideGrad;
    ctx.fillRect(0, 44, width, 30);
  }

  const equirect = new THREE.CanvasTexture(canvas);
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.SRGBColorSpace;
  equirect.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromEquirectangular(equirect);

  equirect.dispose();
  pmrem.dispose();

  return rt.texture;
}
