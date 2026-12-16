import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Lenis from 'lenis';
import { createEsferaScene, type EsferaController } from './scene/createEsferaScene';
import { TubularChimeEngine } from './audio/tubularChime';

const EMAIL = 'dahdxr@gmail.com';
const GITHUB_URL = 'https://github.com/dahdor';
const CV_URL = '/cv.pdf';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

interface PlacardContentProps {
  partActive: boolean;
  copied: boolean;
  onCopyEmail: (e: React.MouseEvent<HTMLAnchorElement>) => void;
}

function PlacardContent({ partActive, copied, onCopyEmail }: PlacardContentProps) {
  return (
    <>
      <h2 className="placard-wordmark">dahdor</h2>
      <p className="placard-thesis">Form assembled by movement.</p>
      <p className="placard-telemetry">
        524 RODS · 10.48°N CARACAS ·{' '}
        <span className="status-slot">
          <span style={{ opacity: partActive ? 0 : 1 }} aria-hidden={partActive}>
            KINETIC
          </span>
          <span className="status-corridor" style={{ opacity: partActive ? 1 : 0 }} aria-hidden={!partActive}>
            CORRIDOR
          </span>
        </span>
      </p>
      <hr className="placard-divider" />
      <nav className="placard-links" aria-label="Links">
        <a
          className="placard-link"
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          GITHUB ↗
        </a>
        <a
          className={`placard-link${copied ? ' is-copied' : ''}`}
          href={`mailto:${EMAIL}`}
          onClick={onCopyEmail}
          aria-label={copied ? 'Email copied to clipboard' : `Copy email address ${EMAIL}`}
        >
          <span className="copy-stack">
            <span style={{ opacity: copied ? 0 : 1 }} aria-hidden={copied}>
              {EMAIL}
            </span>
            <span className="copy-confirmed" style={{ opacity: copied ? 1 : 0 }} aria-hidden={!copied}>
              COPIED ✓
            </span>
          </span>
        </a>
        <a className="placard-link" href={CV_URL}>
          CV ↓
        </a>
      </nav>
    </>
  );
}

function EsferaFallbackSvg() {
  const rods = useMemo(() => {
    const lines: Array<{
      x: number;
      yTop: number;
      yBot: number;
      coreTop: number;
      coreBot: number;
      hasCore: boolean;
      porcelain: boolean;
    }> = [];
    const count = 36;
    const cx = 200;
    const cy = 220;
    const rOuter = 138;
    const rCore = 79;
    for (let i = 0; i < count; i++) {
      const norm = ((i + 0.5) / count) * 2 - 1;
      const dx = norm * (rOuter - 4);
      const halfH = Math.sqrt(Math.max(0, rOuter * rOuter - dx * dx));
      const coreSq = rCore * rCore - dx * dx;
      const hasCore = coreSq > 0;
      const halfCore = hasCore ? Math.sqrt(coreSq) : 0;
      lines.push({
        x: cx + dx,
        yTop: cy - halfH,
        yBot: cy + halfH,
        coreTop: cy - halfCore,
        coreBot: cy + halfCore,
        hasCore,
        porcelain: i % 3 === 0,
      });
    }
    return lines;
  }, []);

  return (
    <svg
      viewBox="0 0 400 410"
      role="img"
      aria-label="Suspended Esfera sculpture of vertical aluminum rods with concentric vermilion core"
    >
      <rect width="400" height="410" fill="#F0EDE6" />
      <ellipse cx="200" cy="390" rx="118" ry="10" fill="#1A1C20" opacity="0.12" />
      <line x1="62" y1="24" x2="338" y2="24" stroke="#DCD7CC" strokeWidth="4" strokeLinecap="round" />
      {rods.map((r, idx) => (
        <g key={idx}>
          <line x1={r.x} y1={26} x2={r.x} y2={r.yTop} stroke="#8F8B82" strokeWidth="0.6" opacity="0.65" />
          <line
            x1={r.x}
            y1={r.yTop}
            x2={r.x}
            y2={r.yBot}
            stroke={r.porcelain ? '#F5F2EB' : '#15171A'}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {r.porcelain && (
            <line
              x1={r.x}
              y1={r.yTop}
              x2={r.x}
              y2={r.yBot}
              stroke="#15171A"
              strokeWidth="2.4"
              strokeLinecap="round"
              opacity="0.14"
            />
          )}
          {r.hasCore && (
            <line
              x1={r.x}
              y1={r.coreTop}
              x2={r.x}
              y2={r.coreBot}
              stroke="#DF2C1F"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}
        </g>
      ))}
    </svg>
  );
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<EsferaController | null>(null);
  const chimeRef = useRef<TubularChimeEngine | null>(null);

  const beatZeroRef = useRef<HTMLDivElement | null>(null);
  const beatOneRef = useRef<HTMLDivElement | null>(null);
  const beatTwoRef = useRef<HTMLElement | null>(null);
  const railThumbRef = useRef<HTMLDivElement | null>(null);

  const [webglFailed, setWebglFailed] = useState(false);
  const [partToggled, setPartToggled] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');

  const copyTimerRef = useRef<number | null>(null);
  const partActive = partToggled || spaceHeld;

  const applyScrollHud = useCallback((u: number) => {
    const clamped = clamp01(u);

    const b0 = 1 - smoothstep(0.04, 0.25, clamped);
    if (beatZeroRef.current) {
      beatZeroRef.current.style.opacity = b0.toFixed(3);
      beatZeroRef.current.style.transform = `translate3d(0, ${((1 - b0) * 14).toFixed(1)}px, 0)`;
    }

    const b1In = smoothstep(0.34, 0.43, clamped);
    const b1Out = 1 - smoothstep(0.57, 0.66, clamped);
    const b1 = b1In * b1Out;
    if (beatOneRef.current) {
      beatOneRef.current.style.opacity = b1.toFixed(3);
      beatOneRef.current.style.transform = `translate3d(0, ${((1 - b1) * 8).toFixed(1)}px, 0)`;
    }

    const b2 = smoothstep(0.76, 0.94, clamped);
    if (beatTwoRef.current) {
      beatTwoRef.current.style.opacity = b2.toFixed(3);
      const visible = b2 > 0.05;
      beatTwoRef.current.style.pointerEvents = visible ? 'auto' : 'none';
      beatTwoRef.current.style.visibility = visible ? 'visible' : 'hidden';
    }

    if (railThumbRef.current) {
      railThumbRef.current.style.transform = `translate3d(0, ${(clamped * 91).toFixed(1)}px, 0)`;
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let isReduced = motionQuery.matches;

    const chime = new TubularChimeEngine();
    chimeRef.current = chime;

    const controller = createEsferaScene(canvas, chime, isReduced);
    if (!controller) {
      setWebglFailed(true);
      chime.dispose();
      return;
    }
    controllerRef.current = controller;

    const readNativeProgress = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      return clamp01(window.scrollY / maxScroll);
    };

    const initialU = readNativeProgress();
    controller.setScrollProgress(initialU);
    applyScrollHud(initialU);

    let lenis: Lenis | null = null;
    let lenisRaf = 0;

    const startLenis = () => {
      if (isReduced || lenis) return;
      lenis = new Lenis({
        lerp: 0.085,
        smoothWheel: true,
        syncTouch: false,
      });
      lenis.on('scroll', ({ progress }) => {
        const u = clamp01(progress);
        controller.setScrollProgress(u);
        applyScrollHud(u);
      });
      const loop = (time: number) => {
        if (!lenis) return;
        lenis.raf(time);
        lenisRaf = requestAnimationFrame(loop);
      };
      lenisRaf = requestAnimationFrame(loop);
    };

    const stopLenis = () => {
      if (lenisRaf) {
        cancelAnimationFrame(lenisRaf);
        lenisRaf = 0;
      }
      if (lenis) {
        lenis.destroy();
        lenis = null;
      }
    };

    if (!isReduced) {
      startLenis();
    }

    const onNativeScroll = () => {
      if (lenis) return;
      const u = readNativeProgress();
      controller.setScrollProgress(u);
      applyScrollHud(u);
    };

    const onResize = () => {
      controller.resize(window.innerWidth, window.innerHeight);
      const u = readNativeProgress();
      controller.setScrollProgress(u);
      applyScrollHud(u);
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      isReduced = e.matches;
      controller.setReducedMotion(isReduced);
      if (isReduced) {
        stopLenis();
      } else {
        startLenis();
      }
    };

    window.addEventListener('scroll', onNativeScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    motionQuery.addEventListener('change', onMotionChange);

    return () => {
      stopLenis();
      window.removeEventListener('scroll', onNativeScroll);
      window.removeEventListener('resize', onResize);
      motionQuery.removeEventListener('change', onMotionChange);
      controller.dispose();
      controllerRef.current = null;
      chime.dispose();
      chimeRef.current = null;
    };
  }, [applyScrollHud]);

  useEffect(() => {
    controllerRef.current?.setPartActive(partActive);
  }, [partActive]);

  useEffect(() => {
    const isInteractiveTag = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'A' || tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isInteractiveTag(document.activeElement)) return;
      e.preventDefault();
      if (!e.repeat) {
        setSpaceHeld(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpaceHeld(false);
      }
    };

    const onWindowBlur = () => {
      setSpaceHeld(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleTogglePart = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) e.currentTarget.blur();
    setPartToggled((prev) => !prev);
  };

  const handleToggleSound = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) e.currentTarget.blur();
    const chime = chimeRef.current;
    if (!chime) return;
    const next = !soundOn;
    const actual = chime.setEnabled(next);
    setSoundOn(actual);
    setLiveStatus(actual ? 'Gallery tubular chimes enabled' : 'Gallery tubular chimes muted');
  };

  const handleCopyEmail = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      return;
    }
    e.preventDefault();
    void navigator.clipboard
      .writeText(EMAIL)
      .then(() => {
        setCopied(true);
        setLiveStatus(`${EMAIL} copied to clipboard`);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopied(false);
          copyTimerRef.current = null;
        }, 2000);
      })
      .catch(() => {
        window.location.href = `mailto:${EMAIL}`;
      });
  };

  return (
    <>
      <canvas
        ref={canvasRef}
        className="gallery-canvas"
        aria-label="Interactive 524-rod suspended kinetic sculpture Esfera"
      />

      <div className="scroll-spacer" aria-hidden="true" />

      {!webglFailed && (
        <div className="hud-layer">
          <header className="hud-top">
            <div className="museum-index">
              <span className="index-dot" aria-hidden="true" />
              <span>ESFERA / 10.48°N</span>
            </div>

            <div className="hud-controls">
              <button
                type="button"
                className="hud-btn hud-btn-part"
                aria-pressed={partActive}
                aria-label="Part sculpture corridor (or hold Space)"
                onClick={handleTogglePart}
              >
                <span className="btn-pip" aria-hidden="true" />
                <span>PART</span>
              </button>
              <button
                type="button"
                className="hud-btn hud-btn-sound"
                aria-pressed={soundOn}
                aria-label={soundOn ? 'Mute tubular chimes' : 'Enable tubular chimes'}
                onClick={handleToggleSound}
              >
                <span className="btn-pip" aria-hidden="true" />
                <span>SOUND</span>
              </button>
            </div>
          </header>

          <div ref={beatZeroRef} className="beat-zero">
            <h1 className="beat-zero-wordmark">dahdor</h1>
            <p className="beat-zero-caption">BRUSH TO PART · SCROLL</p>
          </div>

          <div ref={beatOneRef} className="beat-one" style={{ opacity: 0 }}>
            02 / PENETRABLE
          </div>

          <section
            ref={beatTwoRef}
            className="placard"
            aria-label="Curatorial placard"
            style={{ opacity: 0, pointerEvents: 'none', visibility: 'hidden' }}
          >
            <PlacardContent
              partActive={partActive}
              copied={copied}
              onCopyEmail={handleCopyEmail}
            />
          </section>

          <div className="scroll-rail" aria-hidden="true">
            <div className="scroll-rail-track" />
            <div ref={railThumbRef} className="scroll-rail-thumb" />
          </div>
        </div>
      )}

      <div id="fallback" hidden={!webglFailed}>
        <section className="placard fallback-placard" aria-label="Curatorial placard">
          <PlacardContent
            partActive={false}
            copied={copied}
            onCopyEmail={handleCopyEmail}
          />
        </section>
        <div className="fallback-art">
          <EsferaFallbackSvg />
        </div>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {liveStatus}
      </div>
    </>
  );
}
