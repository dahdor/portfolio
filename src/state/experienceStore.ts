export type ExperiencePhase = 'ACT_1996' | 'FRACTURING' | 'GALLERY' | 'NON_FINITO';

export type ShellName = 'NOISE' | 'HYPE' | 'BLOAT' | 'EGO';

export const SHELL_NAMES: readonly ShellName[] = ['NOISE', 'HYPE', 'BLOAT', 'EGO'] as const;
export const SHELL_THRESHOLDS: readonly number[] = [0.16, 0.36, 0.56, 0.76] as const;

export interface ExperienceState {
  phase: ExperiencePhase;
  scrollProgress: number;
  cleavedCount: number;
  soundEnabled: boolean;
  reducedMotion: boolean;
  isMobile: boolean;
}

type Listener = (state: ExperienceState, prev: ExperienceState) => void;

class ExperienceStore {
  private state: ExperienceState;
  private listeners = new Set<Listener>();

  constructor() {
    this.state = {
      phase: 'ACT_1996',
      scrollProgress: 0,
      cleavedCount: 0,
      soundEnabled: false,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      isMobile: window.innerWidth <= 768 || window.matchMedia('(pointer: coarse)').matches,
    };
  }

  get(): ExperienceState {
    return this.state;
  }

  set(partial: Partial<ExperienceState>): void {
    const prev = this.state;
    const next = { ...prev, ...partial };
    if (
      prev.phase === next.phase &&
      prev.scrollProgress === next.scrollProgress &&
      prev.cleavedCount === next.cleavedCount &&
      prev.soundEnabled === next.soundEnabled &&
      prev.reducedMotion === next.reducedMotion &&
      prev.isMobile === next.isMobile
    ) {
      return;
    }
    this.state = next;
    for (const listener of this.listeners) {
      listener(next, prev);
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const experienceStore = new ExperienceStore();
