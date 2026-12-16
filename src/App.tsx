import { useCallback, useEffect, useRef, useState } from 'react';
import { CornerChrome } from './components/CornerChrome';
import { StaticPosterFallback } from './components/StaticPosterFallback';
import { OpticEngine } from './engine/OpticEngine';

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<OpticEngine | null>(null);

  const [soundOn, setSoundOn] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [webglUnsupported, setWebglUnsupported] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const [liveMessage, setLiveMessage] = useState('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      const engine = new OpticEngine(canvas, {
        onFirstInteract: () => setHasInteracted(true),
        onAudioChange: (enabled) => {
          setSoundOn(enabled);
          setLiveMessage(enabled ? 'Audio enabled' : 'Audio muted');
        },
        onContextLost: (lost) => setContextLost(lost),
        onReducedMotionChange: (reduced) => setReducedMotion(reduced),
      });
      engineRef.current = engine;

      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    } catch {
      setWebglUnsupported(true);
      return undefined;
    }
  }, []);

  const handleToggleSound = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const next = engine.toggleAudio();
    setSoundOn(next);
    setLiveMessage(next ? 'Audio enabled' : 'Audio muted');
  }, []);

  const showFallback = webglUnsupported || contextLost;

  return (
    <main className="optic-shell">
      <h1 className="sr-only">dahdor — Diego Hernández</h1>

      {!webglUnsupported && (
        <canvas
          ref={canvasRef}
          className="optic-canvas"
          style={contextLost ? { visibility: 'hidden', pointerEvents: 'none' } : undefined}
          aria-label="Interactive optical glass monolith over dahdor archival poster"
        />
      )}

      {showFallback && <StaticPosterFallback />}

      <CornerChrome
        soundOn={soundOn}
        onToggleSound={handleToggleSound}
        hasInteracted={hasInteracted}
        reducedMotion={reducedMotion}
        showCue={!showFallback}
        liveMessage={liveMessage}
      />
    </main>
  );
}
