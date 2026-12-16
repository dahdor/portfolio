import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import './styles.css';

import { Experience } from './engine/Experience';
import { mountBrutalistFallback } from './fallback/BrutalistFallback';
import { HudController } from './hud/HudController';

function supportsWebGL(): boolean {
  try {
    const testCanvas = document.createElement('canvas');
    const gl =
      testCanvas.getContext('webgl2') ||
      testCanvas.getContext('webgl') ||
      testCanvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function boot(): void {
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('viewport') as HTMLCanvasElement | null;
  const fallbackRoot = document.getElementById('fallback-root');

  if (!stage || !canvas || !fallbackRoot) return;

  let experience: Experience | null = null;

  const hud = new HudController({
    onToggleMode: () => experience?.toggleMode(),
    onToggleSound: () => experience?.toggleSound(),
  });

  const engageFallback = (): void => {
    experience = null;
    mountBrutalistFallback(stage, canvas, fallbackRoot);
  };

  if (!supportsWebGL()) {
    engageFallback();
    return;
  }

  try {
    experience = new Experience(canvas, hud, engageFallback);
  } catch {
    engageFallback();
  }
}

boot();
