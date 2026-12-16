import * as THREE from 'three';

function createTravertineFloorTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#E6E1D9';
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal sedimentary travertine streaks
  for (let i = 0; i < 420; i++) {
    const y = (i / 420) * size;
    const alpha = 0.015 + ((i * 73) % 100) / 3800;
    ctx.fillStyle = i % 2 === 0 ? `rgba(196, 189, 177, ${alpha})` : `rgba(248, 244, 237, ${alpha})`;
    ctx.fillRect(0, y, size, 1.5 + (i % 3));
  }

  // Fine architectural expansion joints
  ctx.strokeStyle = 'rgba(184, 176, 164, 0.52)';
  ctx.lineWidth = 1.4;
  const step = 256;
  for (let p = step; p < size; p += step) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class GalleryRoom {
  readonly group = new THREE.Group();
  readonly plinthTopY = -1.56;
  readonly floorY = -1.82;
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    scene.background = new THREE.Color(0xeae6df);
    scene.fog = new THREE.Fog(0xeae6df, 11.5, 24);

    const floorTex = createTravertineFloorTexture();
    this.disposables.push(floorTex);

    // Sweeping architectural cyclorama: flat floor curving smoothly upward into wall
    const cycGeo = this.createCycloramaGeometry();
    const cycMat = new THREE.MeshStandardMaterial({
      color: 0xeae6df,
      map: floorTex,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.45,
    });
    const cyclorama = new THREE.Mesh(cycGeo, cycMat);
    cyclorama.receiveShadow = true;
    this.group.add(cyclorama);
    this.disposables.push(cycGeo, cycMat);

    // Architectural shadow-gap plinth: dark recessed shadow reveal under bone travertine slab
    const revealGeo = new THREE.BoxGeometry(2.12, 0.09, 1.84);
    const revealMat = new THREE.MeshStandardMaterial({
      color: 0x3b3834,
      roughness: 0.95,
      metalness: 0.0,
    });
    const revealMesh = new THREE.Mesh(revealGeo, revealMat);
    revealMesh.position.set(0, this.floorY + 0.045, 0);
    revealMesh.castShadow = true;
    revealMesh.receiveShadow = true;
    this.group.add(revealMesh);
    this.disposables.push(revealGeo, revealMat);

    const plinthGeo = new THREE.BoxGeometry(2.44, 0.19, 2.14);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0xd0c9be,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.46,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.position.set(0, this.plinthTopY - 0.095, 0);
    plinthMesh.castShadow = true;
    plinthMesh.receiveShadow = true;
    this.group.add(plinthMesh);
    this.disposables.push(plinthGeo, plinthMat);

    // Hairline vermilion architectural datum tick embedded at front-left corner of plinth
    const tickGeo = new THREE.BoxGeometry(0.18, 0.006, 0.012);
    const tickMat = new THREE.MeshBasicMaterial({ color: 0xd92626 });
    const tickMesh = new THREE.Mesh(tickGeo, tickMat);
    tickMesh.position.set(-1.04, this.plinthTopY + 0.002, 1.066);
    this.group.add(tickMesh);
    this.disposables.push(tickGeo, tickMat);

    scene.add(this.group);
  }

  private createCycloramaGeometry(): THREE.BufferGeometry {
    const width = 34;
    const widthSegs = 2;
    const profile: Array<{ y: number; z: number; v: number }> = [];

    // Front floor to curve start
    const floorStartZ = 10.5;
    const curveStartZ = -2.4;
    const curveRadius = 4.6;
    const wallTopY = 12.5;

    const floorSteps = 8;
    for (let i = 0; i <= floorSteps; i++) {
      const t = i / floorSteps;
      const z = THREE.MathUtils.lerp(floorStartZ, curveStartZ, t);
      profile.push({ y: this.floorY, z, v: t * 0.45 });
    }

    // Smooth quarter-circle cove
    const coveSteps = 14;
    for (let i = 1; i <= coveSteps; i++) {
      const a = (i / coveSteps) * (Math.PI * 0.5);
      const z = curveStartZ - Math.sin(a) * curveRadius;
      const y = this.floorY + curveRadius - Math.cos(a) * curveRadius;
      profile.push({ y, z, v: 0.45 + (i / coveSteps) * 0.25 });
    }

    // Back wall rising up
    const wallZ = curveStartZ - curveRadius;
    profile.push({ y: wallTopY, z: wallZ, v: 1.0 });

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let j = 0; j < profile.length; j++) {
      const pt = profile[j];
      for (let i = 0; i <= widthSegs; i++) {
        const u = i / widthSegs;
        const x = (u - 0.5) * width;
        positions.push(x, pt.y, pt.z);
        uvs.push(u * 2.2, pt.v * 2.2);
      }
    }

    const rowStride = widthSegs + 1;
    for (let j = 0; j < profile.length - 1; j++) {
      for (let i = 0; i < widthSegs; i++) {
        const a = j * rowStride + i;
        const b = a + 1;
        const c = (j + 1) * rowStride + i;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
