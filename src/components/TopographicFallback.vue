<script setup lang="ts">
import { CONTACT_EMAIL, useClipboardEmail } from '../composables/useClipboardEmail';

const { emailCopied, liveMessage, handleEmailClick } = useClipboardEmail();

// Concentric procedural Mount Roraima contour rings scaled from the faceted prow planform
const basePoints: ReadonlyArray<readonly [number, number]> = [
  [3.5, 11.6],
  [9.8, 3.0],
  [8.2, -9.8],
  [2.6, -20.5],
  [-7.8, -19.8],
  [-10.2, -3.5],
  [-4.2, 7.6],
];

function buildContourPath(scale: number, offsetY: number): string {
  const cx = 600;
  const cy = 430 + offsetY;
  const sx = 24 * scale;
  const sy = 10.5 * scale;
  const pts = basePoints.map(([x, z]) => `${(cx + x * sx).toFixed(1)},${(cy + z * sy).toFixed(1)}`);
  return `M ${pts.join(' L ')} Z`;
}

const contours = [
  { d: buildContourPath(2.35, 155), crimson: false, opacity: 0.14 },
  { d: buildContourPath(2.05, 130), crimson: false, opacity: 0.18 },
  { d: buildContourPath(1.78, 106), crimson: false, opacity: 0.22 },
  { d: buildContourPath(1.52, 82), crimson: false, opacity: 0.26 },
  { d: buildContourPath(1.28, 56), crimson: false, opacity: 0.32 },
  { d: buildContourPath(1.12, 32), crimson: false, opacity: 0.38 },
  { d: buildContourPath(1.04, 14), crimson: false, opacity: 0.46 },
  { d: buildContourPath(0.98, 0), crimson: true, opacity: 0.92 },
];
</script>

<template>
  <div class="fallback-root">
    <svg
      class="topo-svg"
      viewBox="0 0 1200 760"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#16191F" />
          <stop offset="52%" stop-color="#2A303B" />
          <stop offset="84%" stop-color="#6B7687" />
          <stop offset="100%" stop-color="#8C96A6" />
        </linearGradient>
        <filter id="crimsonGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <rect width="1200" height="760" fill="url(#skyGrad)" />

      <g stroke="rgba(214,222,234,0.06)" stroke-width="1">
        <line x1="0" y1="190" x2="1200" y2="190" />
        <line x1="0" y1="380" x2="1200" y2="380" />
        <line x1="0" y1="570" x2="1200" y2="570" />
        <line x1="300" y1="0" x2="300" y2="760" />
        <line x1="600" y1="0" x2="600" y2="760" />
        <line x1="900" y1="0" x2="900" y2="760" />
      </g>

      <path
        v-for="(ring, idx) in contours"
        :key="idx"
        :d="ring.d"
        fill="none"
        :stroke="ring.crimson ? '#E5242E' : '#D6DEEA'"
        :stroke-opacity="ring.opacity"
        :stroke-width="ring.crimson ? 1.8 : 1"
        :filter="ring.crimson ? 'url(#crimsonGlow)' : undefined"
      />
    </svg>

    <header class="fallback-hud">
      <span>5.14°N 60.76°W</span>
      <span>ALT 2,810 M</span>
    </header>

    <main class="fallback-main">
      <h1 class="fallback-wordmark">dahdor</h1>
      <p class="fallback-tagline">Off the edge of the map.</p>

      <nav class="fallback-links" aria-label="Primary links">
        <a
          href="https://github.com/dahdor"
          target="_blank"
          rel="noopener noreferrer"
          class="fallback-link"
        >
          <span>GITHUB</span>
          <span aria-hidden="true">↗</span>
        </a>

        <a
          :href="`mailto:${CONTACT_EMAIL}`"
          class="fallback-link"
          @click="handleEmailClick"
        >
          <span v-if="emailCopied" class="copied-wrap">
            <span class="copied-dot" aria-hidden="true" />
            <span>COPIED</span>
          </span>
          <span v-else>{{ CONTACT_EMAIL }}</span>
        </a>

        <a
          href="/cv.pdf"
          target="_blank"
          rel="noopener noreferrer"
          class="fallback-link"
        >
          <span>CV</span>
          <span aria-hidden="true">↓</span>
        </a>
      </nav>
      <span class="sr-only" aria-live="polite">{{ liveMessage }}</span>
    </main>

    <footer class="fallback-colophon">DIEGO HERNÁNDEZ</footer>
  </div>
</template>

<style scoped>
.fallback-root {
  position: relative;
  width: 100vw;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  overflow: hidden;
  background: linear-gradient(180deg, #16191f 0%, #2a303b 55%, #8c96a6 100%);
}

.topo-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.fallback-hud {
  position: relative;
  z-index: 2;
  display: flex;
  justify-content: space-between;
  padding: calc(var(--hud-inset-y) + var(--safe-top)) var(--hud-inset-x) 0;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.fallback-main {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 0 1.5rem 6vh;
}

.fallback-wordmark {
  font-family: var(--font-display);
  font-weight: 500;
  font-variation-settings: 'wdth' 112;
  font-size: clamp(3.75rem, 11vw, 9.5rem);
  letter-spacing: -0.045em;
  line-height: 0.92;
  color: var(--ink-primary);
}

.fallback-tagline {
  margin-top: 1.1rem;
  font-size: clamp(0.95rem, 1.35vw, 1.15rem);
  color: var(--ink-secondary);
}

.fallback-links {
  margin-top: 2.25rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.75rem 2.5rem;
}

.fallback-link {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 44px;
  font-family: var(--font-mono);
  font-size: 12.5px;
  font-weight: 500;
  letter-spacing: 0.08em;
  color: var(--ink-primary);
}

.copied-wrap {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  letter-spacing: 0.14em;
}

.copied-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background-color: var(--lidar-crimson);
}

.fallback-colophon {
  position: relative;
  z-index: 2;
  padding: 0 var(--hud-inset-x) calc(var(--hud-inset-y) + var(--safe-bottom));
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--ink-whisper);
}
</style>
