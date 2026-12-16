<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps<{
  canvasReady: boolean;
}>();

const emit = defineEmits<{
  mount: [canvas: HTMLCanvasElement];
  unmount: [];
  pointerMove: [x: number, y: number];
  pointerLeave: [];
  scanStart: [holding: boolean];
  scanEnd: [];
}>();

const canvasEl = ref<HTMLCanvasElement | null>(null);
let touchHoldTimer: number | null = null;
let touchStartY = 0;
let touchStartX = 0;
let pointerDownForScan = false;

const isInteractiveTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('a, button, [role="button"], input, textarea'));
};

const clearTouchTimer = () => {
  if (touchHoldTimer !== null) {
    window.clearTimeout(touchHoldTimer);
    touchHoldTimer = null;
  }
};

const onPointerMove = (e: PointerEvent) => {
  if (e.pointerType === 'touch') {
    if (
      touchHoldTimer !== null &&
      (Math.abs(e.clientY - touchStartY) > 10 || Math.abs(e.clientX - touchStartX) > 10)
    ) {
      clearTouchTimer();
    }
    return;
  }
  emit('pointerMove', e.clientX, e.clientY);
};

const onPointerDown = (e: PointerEvent) => {
  if (isInteractiveTarget(e.target)) return;

  if (e.pointerType === 'touch') {
    touchStartX = e.clientX;
    touchStartY = e.clientY;
    clearTouchTimer();
    touchHoldTimer = window.setTimeout(() => {
      touchHoldTimer = null;
      pointerDownForScan = true;
      emit('scanStart', true);
    }, 260);
    return;
  }

  if (e.button === 0) {
    pointerDownForScan = true;
    emit('scanStart', true);
  }
};

const onPointerUpOrCancel = () => {
  clearTouchTimer();
  if (pointerDownForScan) {
    pointerDownForScan = false;
    emit('scanEnd');
  }
};

const onWindowMouseLeave = () => {
  emit('pointerLeave');
  onPointerUpOrCancel();
};

onMounted(() => {
  if (canvasEl.value) {
    emit('mount', canvasEl.value);
  }
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointerup', onPointerUpOrCancel, { passive: true });
  window.addEventListener('pointercancel', onPointerUpOrCancel, { passive: true });
  window.addEventListener('blur', onPointerUpOrCancel);
  document.documentElement.addEventListener('mouseleave', onWindowMouseLeave);
});

onBeforeUnmount(() => {
  clearTouchTimer();
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerdown', onPointerDown);
  window.removeEventListener('pointerup', onPointerUpOrCancel);
  window.removeEventListener('pointercancel', onPointerUpOrCancel);
  window.removeEventListener('blur', onPointerUpOrCancel);
  document.documentElement.removeEventListener('mouseleave', onWindowMouseLeave);
  emit('unmount');
});
</script>

<template>
  <canvas
    ref="canvasEl"
    class="tepui-canvas"
    :class="{ 'is-ready': props.canvasReady }"
    aria-hidden="true"
  />
</template>

<style scoped>
.tepui-canvas {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  display: block;
  z-index: 0;
  opacity: 0;
  transition: opacity 600ms ease-out;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
}

.tepui-canvas.is-ready {
  opacity: 1;
}
</style>
