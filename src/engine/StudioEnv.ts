import * as THREE from 'three';

export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // High-contrast architectural studio dome so obsidian carbon stays dark while bevels flash white
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0.0, '#6E6B64');
    bg.addColorStop(0.28, '#46443F');
    bg.addColorStop(0.52, '#353431');
    bg.addColorStop(0.76, '#504D46');
    bg.addColorStop(1.0, '#2A2926');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Razor-sharp overhead skylight softbox slits for metallic titanium & carbon chamfer glints
    ctx.fillStyle = '#FFFFFF';
    for (let i = 0; i < 6; i++) {
      const x = i * 42 + 6;
      ctx.fillRect(x, 4, 18, 30);
    }

    // Deep concrete louver shadow bands between skylight slits
    ctx.fillStyle = '#18181A';
    for (let i = 0; i < 6; i++) {
      const x = i * 42 + 26;
      ctx.fillRect(x, 2, 14, 34);
    }

    // Narrow horizon architectural key strip
    const sideGrad = ctx.createLinearGradient(0, 50, 0, 68);
    sideGrad.addColorStop(0, 'rgba(248, 246, 240, 0.55)');
    sideGrad.addColorStop(1, 'rgba(72, 70, 65, 0.0)');
    ctx.fillStyle = sideGrad;
    ctx.fillRect(0, 50, width, 18);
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
