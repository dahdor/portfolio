<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { TelemetryFrame } from '../webgl/TepuiScene';
import { formatAltitudeMeters } from '../webgl/geometry/heightfield';
import type { TelemetryListener } from '../composables/useTepuiEngine';

const props = defineProps<{
  actIndex: 1 | 2 | 3;
  soundEnabled: boolean;
  isScanning: boolean;
  reducedMotion: boolean;
  subscribeTelemetry: (listener: TelemetryListener) => () => void;
}>();

const emit = defineEmits<{
  toggleSound: [];
  scanStart: [holding: boolean];
  scanEnd: [];
}>();

const altValueEl = ref<HTMLElement | null>(null);
const vernierTrackEl = ref<HTMLElement | null>(null);
const vernierNotchEl = ref<HTMLElement | null>(null);

const ticks = Array.from({ length: 21 }, (_, idx) => ({
  idx,
  major: idx % 4 === 0,
}));

let unsubscribe: (() => void) | null = null;
let trackHeight = 160;

const measureTrack = () => {
  if (vernierTrackEl.value) {
    trackHeight = vernierTrackEl.value.clientHeight || 160;
  }
};

const onScanPointerDown = (e: PointerEvent) => {
  if (e.pointerType !== 'touch' && e.button !== 0) return;
  emit('scanStart', true);
};

const onScanPointerUp = () => {
  emit('scanEnd');
};

const onScanKeyClick = (e: MouseEvent) => {
  // Keyboard activation (detail === 0) triggers a single clean pulse.
  if (e.detail === 0) {
    emit('scanStart', false);
  }
};

onMounted(() => {
  measureTrack();
  window.addEventListener('resize', measureTrack, { passive: true });

  unsubscribe = props.subscribeTelemetry((frame: TelemetryFrame) => {
    if (altValueEl.value) {
      altValueEl.value.textContent = formatAltitudeMeters(frame.altitudeMeters);
    }
    if (vernierNotchEl.value) {
      const y = (1 - frame.normalizedAltitude) * trackHeight;
      vernierNotchEl.value.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
    }
  });
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', measureTrack);
  unsubscribe?.();
  unsubscribe = null;
});
</script>

<template>
  <header class="telemetry-bar">
    <div class="telemetry-coords">5.14°N 60.76°W</div>

    <div class="telemetry-right">
      <div class="telemetry-alt" aria-label="Current elevation">
        <span class="alt-label">ALT</span>
        <span ref="altValueEl" class="alt-value">2,810</span>
        <span class="alt-unit">M</span>
      </div>

      <span class="telemetry-sep" aria-hidden="true">·</span>

      <button
        type="button"
        class="sound-toggle"
        :class="{ 'is-on': props.soundEnabled }"
        :aria-pressed="props.soundEnabled"
        @click="emit('toggleSound')"
      >
        <span class="sound-dot" aria-hidden="true" />
        <span>SOUND · {{ props.soundEnabled ? 'ON' : 'OFF' }}</span>
      </button>
    </div>
  </header>

  <aside
    class="vernier"
    :class="{ 'is-scanning': props.isScanning, 'is-summit': props.actIndex === 3 }"
    aria-hidden="true"
  >
    <span class="vernier-bound">2,810</span>
    <div ref="vernierTrackEl" class="vernier-track">
      <span
        v-for="tick in ticks"
        :key="tick.idx"
        class="vernier-tick"
        :class="{ 'is-major': tick.major }"
      />
      <div ref="vernierNotchEl" class="vernier-notch" />
    </div>
    <span class="vernier-bound">1,800</span>
  </aside>

  <div
    class="scan-pill-wrap"
    :class="{
      'is-visible': props.actIndex >= 2 || props.reducedMotion,
      'is-scanning': props.isScanning,
    }"
  >
    <button
      type="button"
      class="scan-pill"
      aria-label="Trigger LIDAR elevation scan"
      @pointerdown="onScanPointerDown"
      @pointerup="onScanPointerUp"
      @pointerleave="onScanPointerUp"
      @pointercancel="onScanPointerUp"
      @click="onScanKeyClick"
    >
      <span class="scan-dot" aria-hidden="true" />
      <span>SCAN</span>
    </button>
  </div>
</template>

<style scoped>
.telemetry-bar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(var(--hud-inset-y) + var(--safe-top))
    calc(var(--hud-inset-x) + var(--safe-right)) 0
    calc(var(--hud-inset-x) + var(--safe-left));
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 400;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  user-select: none;
}

.telemetry-coords {
  white-space: nowrap;
}

.telemetry-right {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.telemetry-alt {
  display: inline-flex;
  align-items: baseline;
  gap: 0.35rem;
  white-space: nowrap;
}

.alt-value {
  color: var(--ink-primary);
  min-width: 3.35rem;
  text-align: right;
  display: inline-block;
}

.telemetry-sep {
  opacity: 0.45;
}

.sound-toggle {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.35rem 0.25rem;
  margin: -0.35rem -0.25rem;
  color: var(--ink-muted);
  transition: color 200ms var(--ease-out-expo);
  white-space: nowrap;
}

.sound-toggle:hover {
  color: var(--ink-primary);
}

.sound-toggle.is-on {
  color: var(--ink-primary);
}

.sound-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background-color: var(--hairline-strong);
  transition: background-color 220ms ease, box-shadow 220ms ease;
}

.sound-toggle.is-on .sound-dot {
  background-color: var(--lidar-crimson);
  box-shadow: 0 0 8px rgba(229, 36, 46, 0.8);
}

.vernier {
  position: fixed;
  right: calc(var(--hud-inset-x) + var(--safe-right));
  top: 50%;
  transform: translateY(-50%);
  z-index: 15;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.5rem;
  pointer-events: none;
  user-select: none;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.12em;
  color: rgba(238, 242, 247, 0.64);
  filter: drop-shadow(0 1px 3px rgba(12, 15, 20, 0.65));
  font-variant-numeric: tabular-nums;
  transition: opacity 320ms var(--ease-out-expo);
}

.vernier-track {
  position: relative;
  height: min(32vh, 210px);
  width: 18px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-end;
}

.vernier-tick {
  display: block;
  width: 5px;
  height: 1px;
  background-color: rgba(238, 242, 247, 0.26);
}

.vernier-tick.is-major {
  width: 10px;
  background-color: rgba(238, 242, 247, 0.56);
}

.vernier-notch {
  position: absolute;
  top: 0;
  right: 0;
  width: 16px;
  height: 2px;
  margin-top: -1px;
  background-color: var(--lidar-crimson);
  box-shadow: 0 0 10px rgba(229, 36, 46, 0.72);
  will-change: transform;
  transform: translate3d(0, 0, 0);
}

.vernier.is-scanning .vernier-notch {
  width: 22px;
  box-shadow: 0 0 14px rgba(255, 107, 115, 0.95);
}

.scan-pill-wrap {
  position: fixed;
  right: calc(var(--hud-inset-x) + var(--safe-right));
  bottom: calc(var(--hud-inset-y) + var(--safe-bottom));
  z-index: 20;
  opacity: 0;
  transform: translate3d(0, 6px, 0);
  pointer-events: none;
  transition: opacity 320ms var(--ease-out-expo), transform 320ms var(--ease-out-expo);
}

.scan-pill-wrap.is-visible {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  pointer-events: auto;
}

.scan-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 36px;
  padding: 0.45rem 0.85rem;
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-primary);
  background: rgba(14, 18, 24, 0.72);
  border: 1px solid rgba(238, 242, 247, 0.26);
  border-radius: 2px;
  box-shadow: 0 2px 14px rgba(8, 11, 16, 0.45);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  transition:
    color 200ms var(--ease-out-expo),
    border-color 200ms var(--ease-out-expo),
    transform 140ms var(--ease-out-expo),
    background-color 200ms var(--ease-out-expo);
}

.scan-pill:hover {
  color: var(--ink-primary);
  border-color: rgba(238, 242, 247, 0.44);
  background: rgba(14, 18, 24, 0.86);
}

.scan-pill:active {
  transform: scale(0.96);
}

.scan-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background-color: var(--lidar-crimson);
  opacity: 0.72;
  transition: opacity 180ms ease, box-shadow 180ms ease;
}

.scan-pill-wrap.is-scanning .scan-pill {
  color: var(--ink-primary);
  border-color: rgba(229, 36, 46, 0.55);
}

.scan-pill-wrap.is-scanning .scan-dot {
  opacity: 1;
  box-shadow: 0 0 10px rgba(229, 36, 46, 0.95);
}

@media (max-width: 768px) {
  .telemetry-bar {
    font-size: 10px;
    letter-spacing: 0.11em;
  }

  .telemetry-right {
    gap: 0.5rem;
  }

  .alt-value {
    min-width: 2.85rem;
  }

  .vernier {
    right: calc(0.75rem + var(--safe-right));
  }

  .vernier.is-summit {
    opacity: 0;
  }

  .vernier-bound {
    display: none;
  }

  .vernier-track {
    height: min(24vh, 148px);
  }

  .scan-pill-wrap {
    opacity: 1;
    transform: translate3d(0, 0, 0);
    pointer-events: auto;
  }

  .scan-pill {
    min-height: 44px;
    padding: 0.55rem 0.95rem;
  }
}
</style>
