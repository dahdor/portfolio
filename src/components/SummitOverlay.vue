<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { CONTACT_EMAIL, useClipboardEmail } from '../composables/useClipboardEmail';

const props = defineProps<{
  reducedMotion: boolean;
  hasScannedOnce: boolean;
}>();

const { emailCopied, liveMessage, handleEmailClick } = useClipboardEmail();

const act1Ref = ref<HTMLElement | null>(null);
const act3Ref = ref<HTMLElement | null>(null);
const wordmarkRef = ref<HTMLElement | null>(null);
const taglineRef = ref<HTMLElement | null>(null);
const navRef = ref<HTMLElement | null>(null);
const colophonRef = ref<HTMLElement | null>(null);

const isCoarsePointer =
  typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)').matches : false;
const summitInteractive = ref(props.reducedMotion);

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOut(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function applyScrollVisuals(progress: number): void {
  const p = props.reducedMotion ? 1 : clamp01(progress);

  // Act 1 cues fade cleanly past 18–22% scroll
  if (act1Ref.value) {
    const act1Opacity = props.reducedMotion
      ? 0
      : 1 - clamp01((p - 0.04) / 0.17);
    act1Ref.value.style.opacity = act1Opacity.toFixed(3);
    act1Ref.value.style.transform = `translate3d(0, ${(1 - act1Opacity) * -8}px, 0)`;
  }

  // Act 3 choreographed summit reveal (p = 0.78 -> 0.96)
  const wordT = props.reducedMotion ? 1 : easeOut((p - 0.78) / 0.11);
  const tagT = props.reducedMotion ? 1 : easeOut((p - 0.82) / 0.10);
  const navT = props.reducedMotion ? 1 : easeOut((p - 0.86) / 0.10);
  const colT = props.reducedMotion ? 1 : easeOut((p - 0.88) / 0.10);

  if (act3Ref.value) {
    act3Ref.value.style.opacity = wordT > 0.005 ? '1' : '0';
  }
  if (wordmarkRef.value) {
    wordmarkRef.value.style.opacity = wordT.toFixed(3);
    wordmarkRef.value.style.clipPath =
      wordT >= 0.995 ? 'none' : `inset(0 0 ${((1 - wordT) * 100).toFixed(1)}% 0)`;
    wordmarkRef.value.style.transform = `translate3d(0, ${((1 - wordT) * 18).toFixed(1)}px, 0)`;
  }
  if (taglineRef.value) {
    taglineRef.value.style.opacity = tagT.toFixed(3);
    taglineRef.value.style.transform = `translate3d(0, ${((1 - tagT) * 12).toFixed(1)}px, 0)`;
  }
  if (navRef.value) {
    navRef.value.style.opacity = navT.toFixed(3);
    navRef.value.style.transform = `translate3d(0, ${((1 - navT) * 10).toFixed(1)}px, 0)`;
  }
  if (colophonRef.value) {
    colophonRef.value.style.opacity = colT.toFixed(3);
  }

  const nextInteractive = props.reducedMotion || p >= 0.78;
  if (summitInteractive.value !== nextInteractive) {
    summitInteractive.value = nextInteractive;
  }
}

const onSummitFocus = () => {
  if (!summitInteractive.value) {
    window.scrollTo({
      top: document.documentElement.scrollHeight - window.innerHeight,
      behavior: props.reducedMotion ? 'auto' : 'smooth',
    });
  }
};

watch(
  () => props.reducedMotion,
  (val) => {
    applyScrollVisuals(val ? 1 : 0);
  },
);

onMounted(() => {
  applyScrollVisuals(props.reducedMotion ? 1 : 0);
});

defineExpose({ applyScrollVisuals });
</script>

<template>
  <main class="overlay-root">
    <!-- Act 1 subtle atmospheric anchors -->
    <div ref="act1Ref" class="act1-cues" aria-hidden="true">
      <span class="cue-left">RORAIMA · 2,810 M</span>
      <span class="cue-right" :class="{ 'is-dimmed': props.hasScannedOnce }">
        {{ isCoarsePointer ? 'SWIPE UP' : 'SCROLL · HOLD TO SCAN' }}
      </span>
    </div>

    <!-- Act 3 summit monumental lockup -->
    <section
      ref="act3Ref"
      class="summit-stage"
      :class="{ 'is-interactive': summitInteractive }"
      aria-label="dahdor"
    >
      <div class="summit-scrim" aria-hidden="true" />

      <div class="summit-content">
        <h1 ref="wordmarkRef" class="wordmark">dahdor</h1>
        <p ref="taglineRef" class="tagline">Off the edge of the map.</p>

        <nav ref="navRef" class="summit-links" aria-label="Primary links">
          <a
            href="https://github.com/dahdor"
            target="_blank"
            rel="noopener noreferrer"
            class="summit-link"
            @focus="onSummitFocus"
          >
            <span class="link-text">GITHUB</span>
            <span class="link-arrow arrow-ne" aria-hidden="true">↗</span>
          </a>

          <a
            :href="`mailto:${CONTACT_EMAIL}`"
            class="summit-link link-email"
            :class="{ 'is-copied': emailCopied }"
            @click="handleEmailClick"
            @focus="onSummitFocus"
          >
            <span v-if="emailCopied" class="copied-state">
              <span class="copied-dot" aria-hidden="true" />
              <span>COPIED</span>
            </span>
            <span v-else class="link-text">{{ CONTACT_EMAIL }}</span>
          </a>

          <a
            href="/cv.pdf"
            target="_blank"
            rel="noopener noreferrer"
            class="summit-link"
            @focus="onSummitFocus"
          >
            <span class="link-text">CV</span>
            <span class="link-arrow arrow-down" aria-hidden="true">↓</span>
          </a>
        </nav>

        <span class="sr-only" aria-live="polite">{{ liveMessage }}</span>
      </div>

      <p ref="colophonRef" class="colophon">DIEGO HERNÁNDEZ</p>
    </section>
  </main>
</template>

<style scoped>
.overlay-root {
  position: fixed;
  inset: 0;
  z-index: 10;
  pointer-events: none;
}

.act1-cues {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 calc(var(--hud-inset-x) + var(--safe-right))
    calc(var(--hud-inset-y) + var(--safe-bottom))
    calc(var(--hud-inset-x) + var(--safe-left));
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgba(238, 242, 247, 0.84);
  text-shadow: 0 1px 16px rgba(10, 14, 20, 0.9);
  font-variant-numeric: tabular-nums;
  will-change: opacity, transform;
}

.cue-right {
  transition: opacity 400ms ease;
}

.cue-right.is-dimmed {
  opacity: 0.65;
}

.summit-stage {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0 calc(var(--hud-inset-x) + 1rem);
  padding-bottom: 32.5vh;
  opacity: 0;
  pointer-events: none;
}

.summit-scrim {
  position: fixed;
  inset: 0;
  background: radial-gradient(
    ellipse 60% 44% at 50% 38%,
    rgba(12, 16, 22, 0.56) 0%,
    rgba(12, 16, 22, 0.24) 48%,
    rgba(12, 16, 22, 0) 78%
  );
  pointer-events: none;
}

.summit-content {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.wordmark {
  font-family: var(--font-display);
  font-weight: 500;
  font-variation-settings: 'wdth' 112;
  font-size: clamp(3.75rem, 11vw, 9.5rem);
  letter-spacing: -0.045em;
  line-height: 0.92;
  color: var(--ink-primary);
  text-shadow: 0 2px 36px rgba(12, 15, 20, 0.35);
  will-change: transform, opacity, clip-path;
}

.tagline {
  margin-top: clamp(0.85rem, 1.8vh, 1.35rem);
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(0.95rem, 1.35vw, 1.15rem);
  letter-spacing: 0.01em;
  color: rgba(238, 242, 247, 0.84);
  text-shadow: 0 1px 16px rgba(10, 14, 20, 0.65);
  will-change: transform, opacity;
}

.summit-links {
  margin-top: clamp(1.6rem, 3.2vh, 2.5rem);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 0.85rem 2.5rem;
  will-change: transform, opacity;
}

.summit-stage.is-interactive .summit-links {
  pointer-events: auto;
}

.summit-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 36px;
  padding: 0.35rem 0;
  font-family: var(--font-mono);
  font-size: 12.5px;
  font-weight: 500;
  letter-spacing: 0.08em;
  color: var(--ink-primary);
  text-shadow: 0 1px 12px rgba(10, 14, 20, 0.72);
  transition: color 220ms var(--ease-out-expo);
}

.summit-link::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 4px;
  height: 1px;
  background-color: rgba(238, 242, 247, 0.7);
  transform: scaleX(0);
  transform-origin: left center;
  transition: transform 220ms var(--ease-out-expo), background-color 220ms ease;
}

.summit-link:hover::after,
.summit-link:focus-visible::after {
  transform: scaleX(1);
}

.summit-link.is-copied::after {
  background-color: var(--lidar-crimson);
  transform: scaleX(1);
}

.link-arrow {
  display: inline-block;
  font-size: 12px;
  opacity: 0.78;
  transition: transform 220ms var(--ease-out-expo), opacity 220ms ease;
}

.summit-link:hover .arrow-ne {
  transform: translate3d(2px, -2px, 0);
  opacity: 1;
}

.summit-link:hover .arrow-down {
  transform: translate3d(0, 2px, 0);
  opacity: 1;
}

.link-email {
  min-width: 11.4rem;
  justify-content: center;
}

.copied-state {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  color: var(--ink-primary);
  letter-spacing: 0.14em;
}

.copied-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background-color: var(--lidar-crimson);
  box-shadow: 0 0 8px rgba(229, 36, 46, 0.85);
}

.colophon {
  position: fixed;
  left: calc(var(--hud-inset-x) + var(--safe-left));
  bottom: calc(var(--hud-inset-y) + var(--safe-bottom));
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: rgba(238, 242, 247, 0.56);
  text-shadow: 0 1px 12px rgba(10, 14, 20, 0.85);
  user-select: none;
}

@media (max-width: 768px) {
  .act1-cues {
    font-size: 10px;
    letter-spacing: 0.11em;
    padding-bottom: calc(var(--hud-inset-y) + var(--safe-bottom) + 3.4rem);
  }

  .summit-stage {
    padding: 0 1rem 34vh;
  }

  .summit-links {
    margin-top: 1.45rem;
    flex-wrap: nowrap;
    gap: 0 1.05rem;
  }

  .summit-link {
    min-height: 44px;
    font-size: 11px;
    letter-spacing: 0.06em;
    white-space: nowrap;
  }

  .link-email {
    min-width: 8.4rem;
  }

  .colophon {
    bottom: calc(var(--hud-inset-y) + var(--safe-bottom) + 0.75rem);
  }
}
</style>
