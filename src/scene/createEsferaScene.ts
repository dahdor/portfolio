import * as THREE from 'three';
import {
  buildRodLattice,
  createFilamentGeometry,
  createTurnedRodGeometry,
  Y_CENTER,
} from './rodLattice';
import { createRodMaterial } from './rodMaterial';
import { createFloorContactAOMaterial, createTramaWallMaterial } from './tramaWallMaterial';
import { CameraRig } from './cameraRig';
import { PendulumField, type PointerRayInput } from '../physics/pendulumField';
import type { TubularChimeEngine } from '../audio/tubularChime';

export interface EsferaController {
  setScrollProgress: (u: number) => void;
  setPartActive: (active: boolean) => void;
  setReducedMotion: (reduced: boolean) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

function buildGalleryPMREM(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#D9D4C9');

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  const createdMaterials: THREE.Material[] = [];

  const addPanel = (
    hex: string,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number],
    scale: [number, number],
  ) => {
    const color = new THREE.Color(hex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    createdMaterials.push(mat);
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], 1);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  };

  // Overhead north-clerestory skylight strip
  addPanel('#FFFDF8', 3.4, [0, 12, 0.5], [0, 0, 0], [18, 5.5]);
  // Left-front architectural key window for vertical specular rod highlights
  addPanel('#FFF8EC', 4.6, [-7, 6, 5], [0, 3, 0], [6.5, 9.5]);
  // Cool sky fill window
  addPanel('#DCE6F4', 1.3, [8, 5, -3], [0, 3, 0], [8, 7]);
  // Warm limestone floor bounce
  addPanel('#EAE6DC', 0.95, [0, -8, 0], [0, 0, 0], [24, 24]);
  // Dark architectural negative-fill rear baffle for cylindrical form contrast
  addPanel('#181A1F', 1.0, [0, 4, -12], [0, 3, 0], [16, 12]);

  const rt = pmrem.fromScene(envScene, 0.032);
  panelGeo.dispose();
  for (const m of createdMaterials) m.dispose();
  pmrem.dispose();
  return rt;
}

export function createEsferaScene(
  canvas: HTMLCanvasElement,
  chime: TubularChimeEngine,
  initialReducedMotion: boolean,
): EsferaController | null {
  let renderer: THREE.WebGLRenderer;
  try {
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return null;

    renderer = new THREE.WebGLRenderer({
      canvas,
      context: gl,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const initW = Math.max(1, window.innerWidth);
  const initH = Math.max(1, window.innerHeight);
  renderer.setSize(initW, initH, false);

  const scene = new THREE.Scene();
  const galleryBg = new THREE.Color('#F0EDE6');
  scene.background = galleryBg;
  scene.fog = new THREE.Fog('#F0EDE6', 22, 56);

  const envRT = buildGalleryPMREM(renderer);
  scene.environment = envRT.texture;

  // Direct museum lighting
  const keyLight = new THREE.DirectionalLight('#FFFBF2', 2.65);
  keyLight.position.set(6.2, 10.8, 7.2);
  keyLight.target.position.set(0, 2.8, 0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -5.2;
  keyLight.shadow.camera.right = 5.2;
  keyLight.shadow.camera.bottom = -4.2;
  keyLight.shadow.camera.top = 5.6;
  keyLight.shadow.camera.near = 3.0;
  keyLight.shadow.camera.far = 24.0;
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 0.018;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const hemiLight = new THREE.HemisphereLight('#F7F9FC', '#DFD8CA', 0.88);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight('#DCE8FA', 0.62);
  rimLight.position.set(-6.5, 4.5, -6.0);
  rimLight.castShadow = false;
  scene.add(rimLight);

  // Build exact 524-rod lattice and physics field
  const lattice = buildRodLattice();
  const physics = new PendulumField(lattice);

  // Draw Call 1: 524 precision-turned aluminum rods
  const rodGeo = createTurnedRodGeometry(14);
  rodGeo.setAttribute('aRodData', new THREE.InstancedBufferAttribute(lattice.rodData, 4));
  const swayAttr = new THREE.InstancedBufferAttribute(physics.swayEnergy, 1);
  swayAttr.setUsage(THREE.DynamicDrawUsage);
  rodGeo.setAttribute('aSwayEnergy', swayAttr);

  const rodMat = createRodMaterial();
  const rodsMesh = new THREE.InstancedMesh(rodGeo, rodMat, lattice.count);
  rodsMesh.castShadow = true;
  rodsMesh.receiveShadow = false;
  rodsMesh.frustumCulled = false;
  rodsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(rodsMesh);

  // Draw Call 2: 524 hairline suspension filaments dissolving upward into skylight
  const filGeo = createFilamentGeometry();
  const filMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: new THREE.Color('#7F7B72') },
    },
    vertexShader: `
varying float vWorldY;
void main() {
  vec4 wp = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  wp = modelMatrix * wp;
  vWorldY = wp.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: `
uniform vec3 uColor;
varying float vWorldY;
void main() {
  float fadeUp = 1.0 - smoothstep(5.35, 7.25, vWorldY);
  float alpha = 0.44 * fadeUp;
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(uColor, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const filamentsMesh = new THREE.InstancedMesh(filGeo, filMat, lattice.count);
  filamentsMesh.castShadow = false;
  filamentsMesh.receiveShadow = false;
  filamentsMesh.frustumCulled = false;
  filamentsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(filamentsMesh);

  // Draw Call 3: Band-limited Soto Trama striated backdrop wall
  const wallGeo = new THREE.PlaneGeometry(38, 16);
  const wallMat = createTramaWallMaterial();
  const tramaWall = new THREE.Mesh(wallGeo, wallMat);
  tramaWall.position.set(0, 4.0, -10.5);
  tramaWall.renderOrder = -1;
  scene.add(tramaWall);

  // Draw Call 4: Seamless gallery floor cast shadow plane
  const floorShadowGeo = new THREE.PlaneGeometry(34, 34);
  const floorShadowMat = new THREE.ShadowMaterial({
    color: 0x1a1c20,
    opacity: 0.19,
    depthWrite: false,
  });
  const floorShadow = new THREE.Mesh(floorShadowGeo, floorShadowMat);
  floorShadow.rotation.x = -Math.PI * 0.5;
  floorShadow.position.y = 0;
  floorShadow.receiveShadow = true;
  scene.add(floorShadow);

  // Draw Call 5: Subtle Gaussian radial floor contact AO decal
  const floorAOGeo = new THREE.PlaneGeometry(8.5, 8.5);
  const floorAOMat = createFloorContactAOMaterial();
  const floorContactAO = new THREE.Mesh(floorAOGeo, floorAOMat);
  floorContactAO.rotation.x = -Math.PI * 0.5;
  floorContactAO.position.y = 0.002;
  scene.add(floorContactAO);

  // Camera & interactive state
  const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.1, 100);
  const cameraRig = new CameraRig();
  const raycaster = new THREE.Raycaster();
  const ptrNdc = new THREE.Vector2(0, 0);
  const interactionPlane = new THREE.Plane();
  const planeNormal = new THREE.Vector3();
  const sphereCenter = new THREE.Vector3(0, Y_CENTER, 0);
  const hitWorld = new THREE.Vector3();
  const prevHitWorld = new THREE.Vector3();

  let scrollU = 0;
  let partActive = false;
  let reducedMotion = initialReducedMotion;
  let width = initW;
  let height = initH;
  let isTouchPointer = false;
  let hasPrevHit = false;
  let pointerInside = false;
  let lastPointerMoveMs = 0;

  const pointerInput: PointerRayInput = {
    active: false,
    originX: 0,
    originY: 0,
    originZ: 0,
    dirX: 0,
    dirY: 0,
    dirZ: -1,
    velX: 0,
    velZ: 0,
    speedNorm: 0,
  };

  let smoothVelX = 0;
  let smoothVelZ = 0;

  const updatePointerRay = (clientX: number, clientY: number, touch: boolean) => {
    isTouchPointer = touch;
    pointerInside = true;
    lastPointerMoveMs = performance.now();
    ptrNdc.x = (clientX / Math.max(1, width)) * 2 - 1;
    ptrNdc.y = -(clientY / Math.max(1, height)) * 2 + 1;

    raycaster.setFromCamera(ptrNdc, camera);
    pointerInput.originX = raycaster.ray.origin.x;
    pointerInput.originY = raycaster.ray.origin.y;
    pointerInput.originZ = raycaster.ray.origin.z;
    pointerInput.dirX = raycaster.ray.direction.x;
    pointerInput.dirY = raycaster.ray.direction.y;
    pointerInput.dirZ = raycaster.ray.direction.z;

    planeNormal.subVectors(camera.position, sphereCenter).normalize();
    interactionPlane.setFromNormalAndCoplanarPoint(planeNormal, sphereCenter);
    if (raycaster.ray.intersectPlane(interactionPlane, hitWorld)) {
      if (hasPrevHit) {
        const dtApprox = 1 / 60;
        const instVx = (hitWorld.x - prevHitWorld.x) / dtApprox;
        const instVz = (hitWorld.z - prevHitWorld.z) / dtApprox;
        smoothVelX = smoothVelX * 0.5 + instVx * 0.5;
        smoothVelZ = smoothVelZ * 0.5 + instVz * 0.5;
      }
      prevHitWorld.copy(hitWorld);
      hasPrevHit = true;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    updatePointerRay(e.clientX, e.clientY, e.pointerType === 'touch');
  };

  const onPointerDown = (e: PointerEvent) => {
    updatePointerRay(e.clientX, e.clientY, e.pointerType === 'touch');
  };

  const onPointerLeave = () => {
    pointerInside = false;
    hasPrevHit = false;
  };

  const onPointerUp = () => {
    if (isTouchPointer) {
      pointerInside = false;
      hasPrevHit = false;
    }
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointerleave', onPointerLeave, { passive: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true });

  // Compose rest matrices & execute synchronous Frame 0 before first paint
  physics.writeInstancedMatrices(rodsMesh, filamentsMesh);
  cameraRig.applyToCamera(camera, scrollU, width / height, 0, 0, 0.016, false);
  renderer.render(scene, camera);

  let rafId = 0;
  let lastTimeMs = performance.now();
  let disposed = false;

  const tick = (nowMs: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);

    const dt = Math.min(Math.max((nowMs - lastTimeMs) * 0.001, 0), 0.05);
    lastTimeMs = nowMs;

    const enableParallax = !reducedMotion && !isTouchPointer;
    cameraRig.applyToCamera(
      camera,
      scrollU,
      width / height,
      pointerInside ? ptrNdc.x : 0,
      pointerInside ? ptrNdc.y : 0,
      dt,
      enableParallax,
    );

    const ptrFresh = pointerInside && nowMs - lastPointerMoveMs < 240;
    const velDecay = Math.exp(-dt * 12);
    smoothVelX *= velDecay;
    smoothVelZ *= velDecay;

    if (ptrFresh) {
      raycaster.setFromCamera(ptrNdc, camera);
      pointerInput.active = true;
      pointerInput.originX = raycaster.ray.origin.x;
      pointerInput.originY = raycaster.ray.origin.y;
      pointerInput.originZ = raycaster.ray.origin.z;
      pointerInput.dirX = raycaster.ray.direction.x;
      pointerInput.dirY = raycaster.ray.direction.y;
      pointerInput.dirZ = raycaster.ray.direction.z;
      pointerInput.velX = smoothVelX;
      pointerInput.velZ = smoothVelZ;
      pointerInput.speedNorm = Math.min(Math.hypot(smoothVelX, smoothVelZ) / 4.5, 1);
    } else {
      pointerInput.active = false;
      pointerInput.velX = 0;
      pointerInput.velZ = 0;
      pointerInput.speedNorm = 0;
    }

    physics.step(dt, {
      partActive,
      reducedMotion,
      cameraX: camera.position.x,
      cameraY: camera.position.y,
      cameraZ: camera.position.z,
      pointer: pointerInput,
    });

    const impulse = physics.consumeChimeImpulse();
    if (impulse) {
      chime.triggerRod(impulse.rodX, impulse.rodLength, impulse.strength);
    }

    physics.writeInstancedMatrices(rodsMesh, filamentsMesh);
    swayAttr.needsUpdate = true;

    renderer.render(scene, camera);
  };

  rafId = requestAnimationFrame(tick);

  return {
    setScrollProgress(u: number) {
      scrollU = u < 0 ? 0 : u > 1 ? 1 : u;
    },
    setPartActive(active: boolean) {
      if (active && !partActive) {
        chime.triggerPartBloom();
      }
      partActive = active;
    },
    setReducedMotion(reduced: boolean) {
      reducedMotion = reduced;
    },
    resize(newW: number, newH: number) {
      width = Math.max(1, newW);
      height = Math.max(1, newH);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      cameraRig.applyToCamera(
        camera,
        scrollU,
        width / height,
        pointerInside ? ptrNdc.x : 0,
        pointerInside ? ptrNdc.y : 0,
        0.016,
        !reducedMotion && !isTouchPointer,
      );
      renderer.render(scene, camera);
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerup', onPointerUp);

      rodGeo.dispose();
      rodMat.dispose();
      filGeo.dispose();
      filMat.dispose();
      wallGeo.dispose();
      wallMat.dispose();
      floorShadowGeo.dispose();
      floorShadowMat.dispose();
      floorAOGeo.dispose();
      floorAOMat.dispose();
      envRT.dispose();
      renderer.dispose();
    },
  };
}
