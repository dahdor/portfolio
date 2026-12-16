import * as THREE from 'three';

function createTravertineMineralTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#EAE6DF';
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal sedimentary mineral grain without baked grid lines
  for (let i = 0; i < 280; i++) {
    const y = (i / 280) * size;
    const alpha = 0.012 + ((i * 73) % 100) / 4800;
    ctx.fillStyle = i % 2 === 0 ? `rgba(186, 178, 165, ${alpha})` : `rgba(250, 247, 241, ${alpha})`;
    ctx.fillRect(0, y, size, 1.2 + (i % 2));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createContactAoTexture(innerAlpha: number, exponent: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      // Subtle organic elliptical asymmetry mimicking the monolith base footprint + raking shadow bias
      const r = Math.hypot(nx * 0.94 - 0.06, ny * 1.06 + 0.04);
      const t = Math.max(0, 1 - r);
      const a = Math.pow(t, exponent) * innerAlpha;
      const idx = (y * size + x) * 4;
      data[idx] = 24;
      data[idx + 1] = 22;
      data[idx + 2] = 20;
      data[idx + 3] = Math.round(Math.min(1, a) * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class GalleryRoom {
  readonly group = new THREE.Group();
  readonly plinthTopY = -1.56;
  readonly floorY = -1.82;
  private disposables: Array<{ dispose: () => void }> = [];

  constructor(scene: THREE.Scene) {
    scene.background = new THREE.Color(0xeae6df);
    scene.fog = new THREE.Fog(0xeae6df, 12.0, 26);

    const floorTex = createTravertineMineralTexture();
    this.disposables.push(floorTex);

    // Sweeping architectural cyclorama: flat travertine floor curving into smooth skylight plaster wall
    const cycGeo = this.createCycloramaGeometry();
    const cycMat = new THREE.MeshStandardMaterial({
      color: 0xf0ece5,
      map: floorTex,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.52,
    });
    cycMat.customProgramCacheKey = () => 'gallery-cyclorama-v2';

    const floorYUniform = { value: this.floorY };
    cycMat.onBeforeCompile = (shader) => {
      shader.uniforms.uFloorY = floorYUniform;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          varying vec3 vCycLocalPos;
          `,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          #include <begin_vertex>
          vCycLocalPos = position;
          `,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `
          #include <common>
          uniform float uFloorY;
          varying vec3 vCycLocalPos;
          `,
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          #include <color_fragment>
          // Floor-only travertine expansion joints: strictly fade to 0.0 BEFORE the floor-to-wall cove
          float flatFloorMask =
            smoothstep(uFloorY + 0.09, uFloorY + 0.01, vCycLocalPos.y) *
            smoothstep(-2.35, -1.05, vCycLocalPos.z);

          if (flatFloorMask > 0.001) {
            vec2 tileCoord = (vCycLocalPos.xz + vec2(0.82, 0.45)) / 1.72;
            vec2 grid = abs(fract(tileCoord - 0.5) - 0.5) / max(fwidth(tileCoord), vec2(0.001));
            float line = 1.0 - clamp(min(grid.x, grid.y), 0.0, 1.0);
            float jointStrength = line * flatFloorMask * 0.28;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72, jointStrength);
          }

          // Subtle architectural upper-left skylight plaster gradient on the curved & vertical wall
          float wallMask = smoothstep(uFloorY + 0.35, uFloorY + 3.2, vCycLocalPos.y);
          float skyGrad = clamp(0.54 - vCycLocalPos.x * 0.045 + (vCycLocalPos.y - 0.5) * 0.045, 0.0, 1.0);
          vec3 plasterCool = vec3(0.76, 0.73, 0.68);
          vec3 plasterWarm = vec3(0.92, 0.89, 0.84);
          vec3 wallTint = mix(plasterCool, plasterWarm, skyGrad);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.90 + wallTint * 0.16), wallMask);
          `,
        )
        .replace(
          '#include <dithering_fragment>',
          /* glsl */ `
          // Gentle gallery skylight bounce lift keeps the distant plaster wall luminous (#EAE6DF) while floor shadows stay deep
          float wallBounceMask = smoothstep(uFloorY + 0.45, uFloorY + 2.6, vCycLocalPos.y);
          gl_FragColor.rgb += vec3(0.115, 0.108, 0.098) * wallBounceMask;
          #include <dithering_fragment>
          `,
        );
    };

    const cyclorama = new THREE.Mesh(cycGeo, cycMat);
    cyclorama.receiveShadow = true;
    this.group.add(cyclorama);
    this.disposables.push(cycGeo, cycMat);

    // Architectural shadow-gap plinth: dark recessed shadow reveal under travertine slab
    const revealGeo = new THREE.BoxGeometry(2.14, 0.09, 1.86);
    const revealMat = new THREE.MeshStandardMaterial({
      color: 0x262422,
      roughness: 0.96,
      metalness: 0.0,
    });
    const revealMesh = new THREE.Mesh(revealGeo, revealMat);
    revealMesh.position.set(0, this.floorY + 0.045, 0);
    revealMesh.castShadow = true;
    revealMesh.receiveShadow = true;
    this.group.add(revealMesh);
    this.disposables.push(revealGeo, revealMat);

    // Subtle grounded ambient occlusion halo beneath the plinth on the travertine floor
    const plinthFloorAoTex = createContactAoTexture(0.36, 1.9);
    const plinthFloorAoGeo = new THREE.PlaneGeometry(3.2, 2.8);
    const plinthFloorAoMat = new THREE.MeshBasicMaterial({
      map: plinthFloorAoTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const plinthFloorAo = new THREE.Mesh(plinthFloorAoGeo, plinthFloorAoMat);
    plinthFloorAo.rotation.x = -Math.PI * 0.5;
    plinthFloorAo.position.set(0.12, this.floorY + 0.002, 0.06);
    this.group.add(plinthFloorAo);
    this.disposables.push(plinthFloorAoTex, plinthFloorAoGeo, plinthFloorAoMat);

    const plinthGeo = new THREE.BoxGeometry(2.44, 0.19, 2.14);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0xd6cfc3,
      map: floorTex,
      roughness: 0.89,
      metalness: 0.01,
      envMapIntensity: 0.44,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.position.set(0, this.plinthTopY - 0.095, 0);
    plinthMesh.castShadow = true;
    plinthMesh.receiveShadow = true;
    this.group.add(plinthMesh);
    this.disposables.push(plinthGeo, plinthMat);

    // Grounded contact-shadow AO decal directly beneath the volcanic basalt monolith on the plinth
    const monolithAoTex = createContactAoTexture(0.68, 1.75);
    const monolithAoGeo = new THREE.PlaneGeometry(1.78, 1.56);
    const monolithAoMat = new THREE.MeshBasicMaterial({
      map: monolithAoTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const monolithAo = new THREE.Mesh(monolithAoGeo, monolithAoMat);
    monolithAo.rotation.x = -Math.PI * 0.5;
    monolithAo.position.set(0.08, this.plinthTopY + 0.0018, 0.04);
    this.group.add(monolithAo);
    this.disposables.push(monolithAoTex, monolithAoGeo, monolithAoMat);

    // Hairline vermilion architectural datum tick embedded at front-left corner of plinth
    const tickGeo = new THREE.BoxGeometry(0.18, 0.006, 0.012);
    const tickMat = new THREE.MeshBasicMaterial({ color: 0xd92626 });
    const tickMesh = new THREE.Mesh(tickGeo, tickMat);
    tickMesh.position.set(-1.02, this.plinthTopY + 0.002, 1.066);
    this.group.add(tickMesh);
    this.disposables.push(tickGeo, tickMat);

    scene.add(this.group);
  }

  private createCycloramaGeometry(): THREE.BufferGeometry {
    const width = 34;
    const widthSegs = 2;
    const profile: Array<{ y: number; z: number; v: number }> = [];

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

    const coveSteps = 14;
    for (let i = 1; i <= coveSteps; i++) {
      const a = (i / coveSteps) * (Math.PI * 0.5);
      const z = curveStartZ - Math.sin(a) * curveRadius;
      const y = this.floorY + curveRadius - Math.cos(a) * curveRadius;
      profile.push({ y, z, v: 0.45 + (i / coveSteps) * 0.25 });
    }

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
