import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

export interface ScrollChoreographyOptions {
  trackRef: Ref<HTMLElement | null>;
  reducedMotion: Ref<boolean>;
  onProgress: (progress: number) => void;
  onActChange: (act: 1 | 2 | 3) => void;
}

export function useScrollChoreography(options: ScrollChoreographyOptions) {
  let lenis: Lenis | null = null;
  let trigger: ScrollTrigger | null = null;
  let tickerFn: ((time: number) => void) | null = null;
  let currentAct: 1 | 2 | 3 = 1;

  const emitProgress = (rawProgress: number) => {
    const p = Math.max(0, Math.min(1, rawProgress));
    options.onProgress(p);
    const nextAct: 1 | 2 | 3 = p < 0.34 ? 1 : p < 0.72 ? 2 : 3;
    if (nextAct !== currentAct) {
      currentAct = nextAct;
      options.onActChange(nextAct);
    }
  };

  const teardown = () => {
    if (trigger) {
      trigger.kill();
      trigger = null;
    }
    if (tickerFn) {
      gsap.ticker.remove(tickerFn);
      tickerFn = null;
    }
    if (lenis) {
      lenis.destroy();
      lenis = null;
    }
  };

  const setup = () => {
    teardown();

    if (options.reducedMotion.value) {
      currentAct = 3;
      options.onActChange(3);
      options.onProgress(1);
      return;
    }

    const track = options.trackRef.value;
    if (!track) return;

    lenis = new Lenis({
      lerp: 0.085,
      smoothWheel: true,
      syncTouch: false,
      wheelMultiplier: 0.92,
    });

    lenis.on('scroll', ScrollTrigger.update);

    tickerFn = (time: number) => {
      lenis?.raf(time * 1000);
    };
    gsap.ticker.add(tickerFn);
    gsap.ticker.lagSmoothing(0);

    trigger = ScrollTrigger.create({
      trigger: track,
      start: 'top top',
      end: 'bottom bottom',
      scrub: true,
      onUpdate: (self) => {
        emitProgress(self.progress);
      },
    });

    // Synchronize initial scroll position (e.g. if browser restores scroll offset on reload).
    emitProgress(trigger.progress);
  };

  onMounted(setup);
  watch(options.reducedMotion, setup);
  onBeforeUnmount(teardown);
}
