<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import TepuiCanvas from './components/TepuiCanvas.vue';
import TelemetryHud from './components/TelemetryHud.vue';
import SummitOverlay from './components/SummitOverlay.vue';
import TopographicFallback from './components/TopographicFallback.vue';
import { useReducedMotion } from './composables/useReducedMotion';
import { useTepuiEngine } from './composables/useTepuiEngine';
import { useScrollChoreography } from './composables/useScrollChoreography';

const { reducedMotion } = useReducedMotion();
const engine = useTepuiEngine(reducedMotion);

const scrollTrackRef = ref<HTMLElement | null>(null);
const overlayRef = ref<InstanceType<typeof SummitOverlay> | null>(null);
const actIndex = ref<1 | 2 | 3>(reducedMotion.value ? 3 : 1);

useScrollChoreography({
  trackRef: scrollTrackRef,
  reducedMotion,
  onProgress: (progress) => {
    engine.setScrollProgress(progress);
    overlayRef.value?.applyScrollVisuals(progress);
  },
  onActChange: (act) => {
    actIndex.value = act;
  },
});

let spaceScanning = false;

const isTypingOrControlFocused = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('a, button, input, textarea, select, [contenteditable]'));
};

const onKeyDown = (e: KeyboardEvent) => {
  if (e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (isTypingOrControlFocused(e.target) || !engine.webglSupported.value) return;
  e.preventDefault();
  spaceScanning = true;
  engine.triggerScan(true);
};

const onKeyUp = (e: KeyboardEvent) => {
  if (e.code === 'Space' && spaceScanning) {
    spaceScanning = false;
    engine.releaseScanHold();
  }
};

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
});
</script>

<template>
  <TopographicFallback v-if="!engine.webglSupported.value" />

  <template v-else>
    <div
      ref="scrollTrackRef"
      class="scroll-track"
      :class="{ 'is-reduced': reducedMotion }"
      aria-hidden="true"
    />

    <TepuiCanvas
      :canvas-ready="engine.canvasReady.value"
      @mount="engine.mountCanvas"
      @unmount="engine.unmountCanvas"
      @pointer-move="engine.setPointerScreen"
      @pointer-leave="engine.clearPointer"
      @scan-start="engine.triggerScan"
      @scan-end="engine.releaseScanHold"
    />

    <TelemetryHud
      :act-index="actIndex"
      :sound-enabled="engine.soundEnabled.value"
      :is-scanning="engine.isScanning.value"
      :reduced-motion="reducedMotion"
      :subscribe-telemetry="engine.subscribeTelemetry"
      @toggle-sound="engine.toggleSound"
      @scan-start="engine.triggerScan"
      @scan-end="engine.releaseScanHold"
    />

    <SummitOverlay
      ref="overlayRef"
      :reduced-motion="reducedMotion"
      :has-scanned-once="engine.hasScannedOnce.value"
    />
  </template>
</template>

<style scoped>
.scroll-track {
  position: relative;
  width: 100%;
  height: 280vh;
  pointer-events: none;
}

.scroll-track.is-reduced {
  height: 100dvh;
}
</style>
