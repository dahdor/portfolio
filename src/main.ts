import '@fontsource-variable/geist/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './styles/tokens.css';
import './styles/layout.css';

import Lenis from 'lenis';
import { CatatumboAudio } from './audio/CatatumboAudio';
import { OverlayController } from './ui/OverlayController';
import { Experience } from './webgl/Experience';

function isWebGL2Available(): boolean {
  try {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    return Boolean(gl);
  } catch {
    return false;
  }
}

function getScrollProgress(): number {
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  return Math.max(0, Math.min(1, window.scrollY / maxScroll));
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('a, button'));
}

async function boot(): Promise<void> {
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMotionQuery.matches;

  const audio = new CatatumboAudio();
  let experience: Experience | null = null;

  const overlay = new OverlayController(
    audio,
    {
      onLinkHover: () => {
        experience?.storm.pulseHover(0.24);
      },
    },
    reducedMotion,
  );

  const canvas = document.getElementById('nocturne-canvas') as HTMLCanvasElement | null;
  if (!canvas || !isWebGL2Available()) {
    overlay.showFallbackImmediate();
    return;
  }

  try {
    experience = new Experience(canvas, reducedMotion);
    experience.setAudioBridge(audio);
    await experience.compile();
  } catch {
    overlay.showFallbackImmediate();
    return;
  }

  let lenis: Lenis | null = null;
  let scrollProgress = getScrollProgress();

  const initLenis = () => {
    if (reducedMotion || lenis) return;
    lenis = new Lenis({
      lerp: 0.075,
      smoothWheel: true,
      syncTouch: false,
      touchMultiplier: 1.0,
    });
    lenis.on('scroll', (instance) => {
      scrollProgress = instance.progress;
    });
  };

  initLenis();

  window.addEventListener(
    'scroll',
    () => {
      if (!lenis) {
        scrollProgress = getScrollProgress();
      }
    },
    { passive: true },
  );

  // Desktop pointer parallax + water wake & hold-to-charge; Mobile long-press (>= 180ms, < 10px drift)
  let activePointerId: number | null = null;
  let longPressTimer: number | null = null;
  let pressStartX = 0;
  let pressStartY = 0;
  let chargingFromPointer = false;
  let chargingFromKeyboard = false;

  const cancelLongPress = () => {
    if (longPressTimer !== null) {
      window.clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  const syncChargeState = () => {
    const active = chargingFromPointer || chargingFromKeyboard;
    experience?.storm.setCharging(active);
    overlay.setChargingState(active);
    if (active) {
      overlay.markUserCharged();
    }
  };

  window.addEventListener('pointermove', (event) => {
    const ndcX = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ndcY = -((event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1);

    if (event.pointerType === 'mouse') {
      experience?.setPointer(ndcX, ndcY, true);
    } else if (activePointerId === event.pointerId && longPressTimer !== null) {
      const dx = event.clientX - pressStartX;
      const dy = event.clientY - pressStartY;
      if (dx * dx + dy * dy > 100) {
        cancelLongPress();
      }
    }
  });

  window.addEventListener('pointerdown', (event) => {
    if (event.button > 0 || isInteractiveTarget(event.target)) return;

    const ndcX = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
    const ndcY = -((event.clientY / Math.max(window.innerHeight, 1)) * 2 - 1);

    activePointerId = event.pointerId;
    pressStartX = event.clientX;
    pressStartY = event.clientY;

    if (event.pointerType === 'touch') {
      cancelLongPress();
      longPressTimer = window.setTimeout(() => {
        longPressTimer = null;
        chargingFromPointer = true;
        experience?.injectImpactRipple(ndcX, ndcY);
        syncChargeState();
      }, 180);
    } else {
      chargingFromPointer = true;
      experience?.injectImpactRipple(ndcX, ndcY);
      syncChargeState();
    }
  });

  const endPointerCharge = (event: PointerEvent) => {
    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    cancelLongPress();
    activePointerId = null;
    if (chargingFromPointer) {
      chargingFromPointer = false;
      syncChargeState();
    }
  };

  window.addEventListener('pointerup', endPointerCharge);
  window.addEventListener('pointercancel', endPointerCharge);

  // Spacebar hold-to-charge (ignores focus on interactive buttons/links)
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Space' || event.repeat || isInteractiveTarget(event.target)) return;
    event.preventDefault();
    chargingFromKeyboard = true;
    syncChargeState();
  });

  window.addEventListener('keyup', (event) => {
    if (event.code !== 'Space') return;
    if (chargingFromKeyboard) {
      chargingFromKeyboard = false;
      syncChargeState();
    }
  });

  window.addEventListener('blur', () => {
    cancelLongPress();
    activePointerId = null;
    if (chargingFromPointer || chargingFromKeyboard) {
      chargingFromPointer = false;
      chargingFromKeyboard = false;
      syncChargeState();
    }
  });

  const handleResize = () => {
    experience?.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', handleResize);

  reducedMotionQuery.addEventListener('change', (event) => {
    reducedMotion = event.matches;
    experience?.setReducedMotion(reducedMotion);
    overlay.setReducedMotion(reducedMotion);
    if (reducedMotion && lenis) {
      lenis.destroy();
      lenis = null;
      scrollProgress = getScrollProgress();
    } else if (!reducedMotion && !lenis) {
      initLenis();
    }
  });

  // First-frame opening choreography: single soft Catatumbo flash reveals lake & monolith
  experience.storm.triggerOpeningFlash();
  overlay.revealOpening();

  let lastTime = performance.now();
  const frame = (now: number) => {
    const dt = Math.min((now - lastTime) * 0.001, 0.1);
    lastTime = now;

    lenis?.raf(now);
    experience?.renderFrame(dt, scrollProgress);
    if (experience) {
      audio.update(experience.storm.state.charge, scrollProgress);
    }
    overlay.updateScroll(scrollProgress);

    window.requestAnimationFrame(frame);
  };

  window.requestAnimationFrame(frame);
}

void boot();
