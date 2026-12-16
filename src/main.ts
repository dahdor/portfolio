import './styles/main.css';
import { experienceStore } from './state/experienceStore';
import { FoleySynth } from './audio/FoleySynth';
import { rasterize1996Surface } from './dom/domToTexture';
import { Surface1996Controller } from './dom/surface1996';
import { MuseumHud } from './dom/museumHud';
import { ScrollChoreography } from './motion/ScrollChoreography';
import { Stage, type HoverInfo } from './webgl/Stage';

const SESSION_GALLERY_KEY = 'dahdor:gallery';

function supportsWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function loadGalleryFontsLazily(): void {
  const load = () => {
    void import('./styles/fonts');
  };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(load, { timeout: 900 });
  } else {
    globalThis.setTimeout(load, 120);
  }
}

function updateThemeColor(hex: string): void {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', hex);
}

function bootstrap(): void {
  const surfaceEl = document.getElementById('surface-1996')!;
  const fissureCanvas = document.getElementById('fissure-canvas') as HTMLCanvasElement;
  const webglCanvas = document.getElementById('webgl-canvas') as HTMLCanvasElement;
  const skipBtn = document.getElementById('skip-to-gallery') as HTMLButtonElement;
  const mobileCue = document.getElementById('mobile-fissure-cue')!;
  const scrollTrack = document.getElementById('scroll-track')!;
  const fallbackEl = document.getElementById('fallback-gallery')!;

  // Defer gallery webfonts until after Act I instant first paint
  loadGalleryFontsLazily();

  const foley = new FoleySynth();

  // No-WebGL graceful fallback: Act I still works, transitioning cleanly to editorial travertine placard
  if (!supportsWebGL()) {
    const enterFallback = () => {
      surfaceEl.classList.add('is-fading');
      document.documentElement.classList.add('in-gallery');
      updateThemeColor('#eae6df');
      window.setTimeout(() => {
        surfaceEl.classList.add('is-hidden');
        fallbackEl.hidden = false;
      }, 280);
    };
    skipBtn.textContent = '[enter gallery]';
    skipBtn.classList.add('is-visible');
    skipBtn.addEventListener('click', enterFallback);
    if (window.location.hash === '#gallery' || sessionStorage.getItem(SESSION_GALLERY_KEY) === '1') {
      surfaceEl.classList.add('is-hidden');
      fallbackEl.hidden = false;
      document.documentElement.classList.add('in-gallery');
      updateThemeColor('#eae6df');
    }
    return;
  }

  let latestPointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
  window.addEventListener('pointermove', (e) => {
    latestPointer.x = e.clientX;
    latestPointer.y = e.clientY;
    hud.moveCursor(e.clientX, e.clientY);
  });

  const scrollChoreography = new ScrollChoreography(scrollTrack);

  let stage: Stage | null = null;

  const hud = new MuseumHud({
    onToggleSound: () => {
      const next = !foley.isEnabled();
      foley.setEnabled(next);
      experienceStore.set({ soundEnabled: next });
    },
    onReplay1996: () => {
      try {
        sessionStorage.removeItem(SESSION_GALLERY_KEY);
      } catch {
        // Ignore private browsing storage restriction
      }
      if (window.location.hash === '#gallery') {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      scrollChoreography.destroy();
      hud.setCursor(false, '', 0, 0, false);
      experienceStore.set({ phase: 'ACT_1996', scrollProgress: 0, cleavedCount: 0 });
      stage?.resetFor1996Replay();
      surface1996.activate();
    },
  });

  const enterGalleryClean = (toNonFinito = false): void => {
    try {
      sessionStorage.setItem(SESSION_GALLERY_KEY, '1');
    } catch {
      // Ignore storage restriction
    }
    document.documentElement.classList.add('in-gallery');
    document.body.classList.add('in-gallery');
    updateThemeColor('#eae6df');

    const reduced = experienceStore.get().reducedMotion;
    const settleFinal = toNonFinito || reduced;
    stage?.enterGalleryImmediate(settleFinal);

    experienceStore.set({
      phase: settleFinal ? 'NON_FINITO' : 'GALLERY',
      scrollProgress: settleFinal ? 1 : 0,
      cleavedCount: settleFinal ? 4 : 0,
    });
    scrollChoreography.activate(settleFinal ? 1 : 0);
  };

  const triggerFractureSequence = (impactNx: number, impactNy: number): void => {
    if (experienceStore.get().phase !== 'ACT_1996') return;

    const reduced = experienceStore.get().reducedMotion;
    if (reduced) {
      surface1996.hideWithCrossfade(() => enterGalleryClean(true));
      return;
    }

    if (!stage) return;

    // 1:1 rasterize the live 1996 DOM right before hiding it so the 3D shatter handoff has zero flicker
    const domTex = rasterize1996Surface(surfaceEl, surface1996.getNormalizedFault());
    stage.prepareFracture(domTex, surface1996.getNormalizedFault());

    experienceStore.set({ phase: 'FRACTURING' });
    document.documentElement.classList.add('in-gallery');
    document.body.classList.add('is-fracturing');
    updateThemeColor('#eae6df');

    // Exact same frame handoff: hide DOM surface and launch 3D extruded Voronoi slabs
    surface1996.hideInstant();
    foley.playShatter();

    stage.triggerFracture(impactNx, impactNy, () => {
      try {
        sessionStorage.setItem(SESSION_GALLERY_KEY, '1');
      } catch {
        // Ignore storage restriction
      }
      document.body.classList.remove('is-fracturing');
      document.body.classList.add('in-gallery');
      experienceStore.set({ phase: 'GALLERY', scrollProgress: 0, cleavedCount: 0 });
      scrollChoreography.activate(0);
    });
  };

  const surface1996 = new Surface1996Controller(
    surfaceEl,
    fissureCanvas,
    skipBtn,
    mobileCue,
    {
      onFractureTrigger: (nx, ny) => triggerFractureSequence(nx, ny),
      onSkipToGallery: () => {
        surface1996.hideWithCrossfade(() => enterGalleryClean(false));
      },
      onPeepholeParallax: (nx, ny) => stage?.setAct1PeepholeParallax(nx, ny),
      onCursorState: (active, label, x, y, onWhite) => hud.setCursor(active, label, x, y, onWhite),
      onTensionTick: (intensity) => foley.playTensionTick(intensity),
    },
  );

  const handleHoverChange = (info: HoverInfo): void => {
    if (experienceStore.get().isMobile) return;
    if (info.kind === 'shell' && info.shellName) {
      hud.setCursor(true, `CHISEL — ${info.shellName}`, latestPointer.x, latestPointer.y, false);
    } else if (info.kind === 'raw-base') {
      hud.setCursor(true, 'RAW QUARRY', latestPointer.x, latestPointer.y, false);
    } else {
      hud.setCursor(false, '', latestPointer.x, latestPointer.y, false);
    }
  };

  stage = new Stage(webglCanvas, {
    onShellClick: (shellIndex) => {
      scrollChoreography.scrollToShell(shellIndex);
    },
    onRawBaseClick: () => {
      foley.playBaseTap();
      hud.flashStillCarving();
    },
    onCleave: (event) => {
      foley.playCleave(event.index);
    },
    onHoverChange: handleHoverChange,
  });

  // Returning-visitor or deep-link (#gallery) fast-path
  let skipAct1 = window.location.hash === '#gallery';
  try {
    if (sessionStorage.getItem(SESSION_GALLERY_KEY) === '1') {
      skipAct1 = true;
    }
  } catch {
    // Ignore storage restriction
  }

  if (skipAct1) {
    surface1996.hideInstant();
    enterGalleryClean(experienceStore.get().reducedMotion);
  } else {
    surface1996.activate();
  }

  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#gallery' && experienceStore.get().phase === 'ACT_1996') {
      surface1996.hideInstant();
      enterGalleryClean(experienceStore.get().reducedMotion);
    }
  });
}

bootstrap();
