import { onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { TepuiScene, type TelemetryFrame } from '../webgl/TepuiScene';
import { SoundEngine } from '../audio/SoundEngine';

export type TelemetryListener = (frame: TelemetryFrame) => void;

function detectWebGLSupport(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

export function useTepuiEngine(reducedMotion: Ref<boolean>) {
  const webglSupported = ref<boolean>(true);
  const canvasReady = ref<boolean>(false);
  const isScanning = ref<boolean>(false);
  const soundEnabled = ref<boolean>(false);
  const hasScannedOnce = ref<boolean>(false);

  const sound = new SoundEngine();
  const telemetryListeners = new Set<TelemetryListener>();
  let scene: TepuiScene | null = null;
  let lastProgress = reducedMotion.value ? 1 : 0;

  const subscribeTelemetry = (listener: TelemetryListener): (() => void) => {
    telemetryListeners.add(listener);
    return () => {
      telemetryListeners.delete(listener);
    };
  };

  const mountCanvas = (canvas: HTMLCanvasElement): void => {
    if (!detectWebGLSupport()) {
      webglSupported.value = false;
      return;
    }

    try {
      scene = new TepuiScene(canvas, reducedMotion.value, {
        onTelemetryFrame: (frame) => {
          for (const listener of telemetryListeners) {
            listener(frame);
          }
        },
        onScanStateChange: (scanning) => {
          isScanning.value = scanning;
        },
        onSummitCross: () => {
          sound.triggerSummitLockPing();
        },
        onContextLost: () => {
          webglSupported.value = false;
        },
      });
      scene.setScrollProgress(lastProgress);
      requestAnimationFrame(() => {
        canvasReady.value = true;
      });
    } catch {
      webglSupported.value = false;
    }
  };

  const unmountCanvas = (): void => {
    if (scene) {
      scene.dispose();
      scene = null;
    }
  };

  const setScrollProgress = (progress: number): void => {
    lastProgress = progress;
    scene?.setScrollProgress(progress);
    sound.updateScrollAtmosphere(progress);
  };

  const setPointerScreen = (clientX: number, clientY: number): void => {
    scene?.setPointerScreen(clientX, clientY);
  };

  const clearPointer = (): void => {
    scene?.clearPointer();
  };

  const triggerScan = (holding = false): void => {
    hasScannedOnce.value = true;
    scene?.triggerScan(holding);
    sound.triggerScanSweep();
  };

  const releaseScanHold = (): void => {
    scene?.releaseScanHold();
  };

  const toggleSound = async (): Promise<void> => {
    const next = !soundEnabled.value;
    const active = await sound.setEnabled(next);
    soundEnabled.value = active;
    if (active) {
      sound.updateScrollAtmosphere(lastProgress);
    }
  };

  watch(reducedMotion, (val) => {
    scene?.setReducedMotion(val);
    if (val) {
      lastProgress = 1;
      scene?.setScrollProgress(1);
    }
  });

  onBeforeUnmount(() => {
    unmountCanvas();
    sound.dispose();
    telemetryListeners.clear();
  });

  return {
    webglSupported,
    canvasReady,
    isScanning,
    soundEnabled,
    hasScannedOnce,
    mountCanvas,
    unmountCanvas,
    subscribeTelemetry,
    setScrollProgress,
    setPointerScreen,
    clearPointer,
    triggerScan,
    releaseScanHold,
    toggleSound,
  };
}
