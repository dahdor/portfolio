import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';

const EMAIL = 'dahdxr@gmail.com';

interface CornerChromeProps {
  soundOn: boolean;
  onToggleSound: () => void;
  hasInteracted: boolean;
  reducedMotion: boolean;
  showCue: boolean;
  liveMessage: string;
}

export function CornerChrome({
  soundOn,
  onToggleSound,
  hasInteracted,
  reducedMotion,
  showCue,
  liveMessage,
}: CornerChromeProps) {
  const [copied, setCopied] = useState(false);
  const [copyAnnouncement, setCopyAnnouncement] = useState('');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleEmailClick = useCallback((e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      return;
    }

    e.preventDefault();
    navigator.clipboard
      .writeText(EMAIL)
      .then(() => {
        setCopied(true);
        setCopyAnnouncement('Email copied to clipboard');
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopied(false);
          copyTimerRef.current = null;
        }, 1800);
      })
      .catch(() => {
        window.location.href = `mailto:${EMAIL}`;
      });
  }, []);

  return (
    <header className="corner-chrome" aria-label="Archival metadata and links">
      <div
        className="chrome-anchor chrome-top-left"
        aria-label="Based in Caracas, Venezuela"
      >
        <span className="chrome-dot" aria-hidden="true" />
        <span className="chrome-loc">
          <span>CARACAS</span>
          <span className="chrome-sep-inline" aria-hidden="true">
            ·
          </span>
          <span>VE</span>
        </span>
      </div>

      <div className="chrome-anchor chrome-top-right">
        <button
          type="button"
          className="chrome-control chrome-sound"
          aria-pressed={soundOn}
          onClick={onToggleSound}
        >
          <span>SOUND</span>
          <span className="chrome-sep-inline" aria-hidden="true">
            ·
          </span>
          <span className="chrome-sound-state">{soundOn ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      <nav className="chrome-anchor chrome-bottom-left" aria-label="Contact and links">
        <a
          className="chrome-control"
          href="https://github.com/dahdor"
          target="_blank"
          rel="noopener noreferrer"
        >
          GITHUB ↗
        </a>
        <span className="chrome-sep" aria-hidden="true">
          ·
        </span>
        <a
          className={`chrome-control chrome-email${copied ? ' is-copied' : ''}`}
          href={`mailto:${EMAIL}`}
          onClick={handleEmailClick}
          aria-label="Copy email address dahdxr@gmail.com"
        >
          <span className="chrome-email-slot">{EMAIL}</span>
          <span className="chrome-email-copied" aria-hidden={!copied}>
            COPIED
          </span>
        </a>
        <span className="chrome-sep" aria-hidden="true">
          ·
        </span>
        <a
          className="chrome-control"
          href="/cv.pdf"
          target="_blank"
          rel="noopener noreferrer"
        >
          CV ↓
        </a>
      </nav>

      {showCue && (
        <div
          className={`chrome-anchor chrome-bottom-right${hasInteracted ? ' is-hidden' : ''}`}
          aria-hidden="true"
        >
          {reducedMotion ? 'DRAG · PULSE' : 'DRAG · FLING · PULSE'}
        </div>
      )}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {copyAnnouncement || liveMessage}
      </div>
    </header>
  );
}
