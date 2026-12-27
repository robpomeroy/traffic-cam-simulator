import { TrafficAudioEngine } from '../engine/audio/trafficAudio';
import { QUALITY_CONFIG } from '../engine/render/compositor';
import { SCENES } from '../engine/traffic/scenes';
import { TrafficSimulation } from '../engine/traffic/simulation';
import type { SceneId } from '../engine/types';
import { loadExtendedFleet, UK_VEHICLE_CATALOG } from '../engine/vehicles/catalog';
import { CompositorManager } from './compositorManager';
import { ControlsController } from './controlsController';
import { requireEl } from './dom';
import { loadSettings, saveSettings } from './settingsStore';

export function initTrafficCamApp(): () => void {
  const backdropImg = requireEl<HTMLImageElement>('scene-backdrop');
  const canvas3d = requireEl<HTMLCanvasElement>('cam-canvas-3d');
  const canvas2d = requireEl<HTMLCanvasElement>('cam-canvas-2d');

  let settings = loadSettings();
  let activeFleet = UK_VEHICLE_CATALOG;
  let sceneLoadSeq = 0;
  let appliedSceneId: SceneId = settings.sceneId;

  const sim = new TrafficSimulation(SCENES[settings.sceneId], activeFleet, settings);
  const audio = new TrafficAudioEngine();
  audio.setVolume(settings.audioVolume);
  audio.setEnabled(settings.audioEnabled);

  let controls: ControlsController;
  const compositors = new CompositorManager({
    canvas2d,
    canvas3d,
    backdropImg,
    getSettings: () => settings,
    getActiveFleet: () => activeFleet,
    onFallbackTo2d: () => {
      saveSettings(settings);
      controls.syncUiFromSettings();
    },
    onCanvas3dReplaced: (freshCanvas) => {
      controls.attachCanvas3dPointer(freshCanvas);
    },
    onAsyncReady: () => {
      controls.syncUiFromSettings();
    },
  });

  controls = new ControlsController({
    compositors,
    sim,
    getSettings: () => settings,
    setSettings: (next) => {
      settings = next;
    },
    getActiveFleet: () => activeFleet,
    getAppliedSceneId: () => appliedSceneId,
    onApplySimScene: (sceneId) => {
      sim.setScene(SCENES[sceneId]);
      appliedSceneId = sceneId;
    },
    nextSceneLoadSeq: () => ++sceneLoadSeq,
    getSceneLoadSeq: () => sceneLoadSeq,
    onAudioChange: (enabled, volume) => {
      audio.setVolume(volume);
      audio.setEnabled(enabled);
    },
  });

  controls.syncUiFromSettings();

  // Wait briefly for the bundled plate font so starter vehicles don't bake a fallback font
  const fontReady =
    typeof document !== 'undefined' && document.fonts?.ready
      ? Promise.race([document.fonts.ready, new Promise<void>((r) => setTimeout(r, 800))])
      : Promise.resolve();

  const bootSceneSeq = sceneLoadSeq;
  Promise.all([
    compositors
      .resolveActiveCompositor()
      .then((comp) => comp.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet)),
    fontReady,
  ]).then(() => {
    if (destroyed) return;
    if (bootSceneSeq === sceneLoadSeq) {
      const scene = SCENES[settings.sceneId];
      if (scene.lanes[0]) sim.spawnInLane(scene.lanes[0], 26);
      if (scene.lanes[1]) sim.spawnInLane(scene.lanes[1], 18);
    }

    loadExtendedFleet()
      .then(async (extended) => {
        if (destroyed) return;
        if (extended !== activeFleet && extended.length > 0) {
          activeFleet = extended;
          const comp = await compositors.resolveActiveCompositor();
          if (destroyed) return;
          await comp.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet);
          if (destroyed) return;
          sim.updateFleet(activeFleet);
        }
      })
      .catch(() => {
        // Non-fatal: continue running with built-in catalog
      });
  });

  // Main animation loop respecting quality slider FPS target & tab visibility
  let lastTime = performance.now();
  let lastRenderTime = 0;
  let accumulatedDt = 0;
  let rafId = 0;
  let destroyed = false;

  const onVisibilityChange = () => {
    if (document.hidden) {
      audio.update(sim.vehicles, settings.paused, true);
    } else {
      lastTime = performance.now();
      accumulatedDt = 0;
    }
  };
  const onFirstUserGesture = () => {
    audio.resumeIfSuspended();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('pointerdown', onFirstUserGesture, { passive: true });
  document.addEventListener('keydown', onFirstUserGesture, { passive: true });

  function frame(now: number): void {
    if (destroyed) return;
    if (document.hidden) {
      lastTime = now;
      rafId = requestAnimationFrame(frame);
      return;
    }

    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    accumulatedDt += dt;

    const minFrameMs = 1000 / QUALITY_CONFIG[settings.quality].targetFps;
    if (now - lastRenderTime >= minFrameMs - 1) {
      lastRenderTime = now;
      sim.step(Math.min(0.05, accumulatedDt));
      accumulatedDt = 0;

      const scene = SCENES[appliedSceneId];
      const flipped = settings.drivingSide !== scene.defaultDrivingSide;
      const activeCanvas = compositors.getActiveCanvas();
      const { width: cw, height: ch } = compositors.getViewportSize(activeCanvas);
      const activeComp = compositors.getActiveCompositor();
      activeComp.render(
        scene,
        sim.vehicles,
        settings.quality,
        controls.getSelectedVehicleUid(),
        flipped,
        settings.plateScale,
        cw > 0 && ch > 0 ? { width: cw, height: ch } : undefined
      );
      controls.setBackdropErrorVisible(activeComp.hasBackdropError(SCENES[settings.sceneId]));
      controls.checkPopupBounds(cw, ch);
      audio.update(sim.vehicles, settings.paused, document.hidden, cw, ch);
    }

    rafId = requestAnimationFrame(frame);
  }

  rafId = requestAnimationFrame(frame);

  return () => {
    destroyed = true;
    cancelAnimationFrame(rafId);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('pointerdown', onFirstUserGesture);
    document.removeEventListener('keydown', onFirstUserGesture);
    controls.destroy();
    audio.dispose();
    compositors.dispose();
  };
}
