import { DEFAULT_UK_PLATE_WEIGHTS } from '../engine/plate/generator';
import { renderPlateToCanvas } from '../engine/plate/renderer';
import { QUALITY_CONFIG, SceneCompositor } from '../engine/render/compositor';
import type { ThreeSceneCompositor } from '../engine/render/threeCompositor';
import { SCENES } from '../engine/traffic/scenes';
import { TrafficSimulation } from '../engine/traffic/simulation';
import type {
  DrivingSide,
  PaceLevel,
  QualityTier,
  SceneId,
  SimulatorSettings,
} from '../engine/types';
import { loadExtendedFleet, UK_VEHICLE_CATALOG } from '../engine/vehicles/catalog';

const STORAGE_KEY = 'traffic-cam-settings-v2';

const DEFAULT_SETTINGS: SimulatorSettings = {
  sceneId: 'abbey-road',
  pace: 'normal',
  quality: 'high',
  drivingSide: 'left',
  simSpeed: 1,
  paused: false,
  plateScale: 1.35,
  renderMode: '2.5d',
  plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS },
};

function loadSettings(): SimulatorSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
    const params = new URLSearchParams(window.location.search);

    const isScene = (v: unknown): v is SceneId =>
      typeof v === 'string' && Object.prototype.hasOwnProperty.call(SCENES, v);
    const isPace = (v: unknown): v is PaceLevel =>
      v === 'quiet' || v === 'normal' || v === 'busy';
    const isQuality = (v: unknown): v is QualityTier =>
      v === 'low' || v === 'medium' || v === 'high' || v === 'ultra';
    const isSide = (v: unknown): v is DrivingSide => v === 'left' || v === 'right';
    const isSpeed = (v: unknown): v is 0.5 | 1 | 1.5 => v === 0.5 || v === 1 || v === 1.5;
    const isPlateScale = (v: unknown): v is 1 | 1.35 => v === 1 || v === 1.35;
    const isRenderMode = (v: unknown): v is '3d' | '2.5d' => v === '3d' || v === '2.5d';

    const sceneParam = params.get('scene');
    const paceParam = params.get('pace');
    const qualityParam = params.get('quality');
    const sideParam = params.get('side');

    const rawWeights =
      parsed.plateWeights && typeof parsed.plateWeights === 'object'
        ? (parsed.plateWeights as Record<string, unknown>)
        : {};
    const plateWeights = { ...DEFAULT_UK_PLATE_WEIGHTS };
    for (const key of Object.keys(DEFAULT_UK_PLATE_WEIGHTS) as Array<keyof typeof DEFAULT_UK_PLATE_WEIGHTS>) {
      const val = rawWeights[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        plateWeights[key] = val;
      }
    }

    return {
      sceneId: isScene(sceneParam)
        ? sceneParam
        : isScene(parsed.sceneId)
          ? parsed.sceneId
          : DEFAULT_SETTINGS.sceneId,
      pace: isPace(paceParam)
        ? paceParam
        : isPace(parsed.pace)
          ? parsed.pace
          : DEFAULT_SETTINGS.pace,
      quality: isQuality(qualityParam)
        ? qualityParam
        : isQuality(parsed.quality)
          ? parsed.quality
          : DEFAULT_SETTINGS.quality,
      drivingSide: isSide(sideParam)
        ? sideParam
        : isSide(parsed.drivingSide)
          ? parsed.drivingSide
          : DEFAULT_SETTINGS.drivingSide,
      simSpeed: isSpeed(parsed.simSpeed) ? parsed.simSpeed : DEFAULT_SETTINGS.simSpeed,
      paused: typeof parsed.paused === 'boolean' ? parsed.paused : DEFAULT_SETTINGS.paused,
      plateScale: isPlateScale(parsed.plateScale)
        ? parsed.plateScale
        : DEFAULT_SETTINGS.plateScale,
      renderMode: isRenderMode(parsed.renderMode)
        ? parsed.renderMode
        : DEFAULT_SETTINGS.renderMode,
      plateWeights,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS } };
  }
}

function saveSettings(settings: SimulatorSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    const url = new URL(window.location.href);
    url.searchParams.set('scene', settings.sceneId);
    url.searchParams.set('pace', settings.pace);
    url.searchParams.set('side', settings.drivingSide);
    url.searchParams.set('quality', settings.quality);
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore storage errors in private browsing
  }
}

const QUALITY_TIERS: QualityTier[] = ['low', 'medium', 'high', 'ultra'];
const QUALITY_NAMES: Record<QualityTier, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  ultra: 'Ultra',
};

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

const PLATE_PRESETS: Record<string, typeof DEFAULT_UK_PLATE_WEIGHTS> = {
  'uk-standard': { ...DEFAULT_UK_PLATE_WEIGHTS },
  'uk-classic': {
    ...DEFAULT_UK_PLATE_WEIGHTS,
    gbCurrent: 45,
    gbPrefix: 25,
    gbSuffix: 12,
    gbDateless: 10,
  },
  'uk-visitors': {
    ...DEFAULT_UK_PLATE_WEIGHTS,
    gbCurrent: 55,
    roi: 15,
    foreign: 20,
  },
};

function matchesPlatePreset(
  weights: typeof DEFAULT_UK_PLATE_WEIGHTS,
  preset: typeof DEFAULT_UK_PLATE_WEIGHTS
): boolean {
  return (Object.keys(preset) as Array<keyof typeof DEFAULT_UK_PLATE_WEIGHTS>).every(
    (k) => weights[k] === preset[k]
  );
}

export function initTrafficCamApp(): () => void {
  const shell = requireEl<HTMLElement>('app-shell');
  const backdropImg = requireEl<HTMLImageElement>('scene-backdrop');
  let canvas3d = requireEl<HTMLCanvasElement>('cam-canvas-3d');
  const canvas2d = requireEl<HTMLCanvasElement>('cam-canvas-2d');
  const camBadgeText = requireEl<HTMLElement>('cam-badge-text');

  const btnScene = requireEl<HTMLButtonElement>('btn-scene');
  const btnPace = requireEl<HTMLButtonElement>('btn-pace');
  const btnPause = requireEl<HTMLButtonElement>('btn-pause');
  const btnRandom = requireEl<HTMLButtonElement>('btn-random');
  const btnReset = requireEl<HTMLButtonElement>('btn-reset');
  const btnWatch = requireEl<HTMLButtonElement>('btn-watch');
  const btnExitWatch = requireEl<HTMLButtonElement>('btn-exit-watch');
  const btnSettings = requireEl<HTMLButtonElement>('btn-settings');
  const btnAbout = requireEl<HTMLButtonElement>('btn-about');
  const btnClosePopup = requireEl<HTMLButtonElement>('btn-close-popup');
  const btnRetryLoad = requireEl<HTMLButtonElement>('btn-retry-load');
  const loadErrorBanner = requireEl<HTMLElement>('load-error-banner');
  const renderModeHint = requireEl<HTMLElement>('render-mode-hint');

  const settingsDialog = requireEl<HTMLDialogElement>('settings-dialog');
  const aboutDialog = requireEl<HTMLDialogElement>('about-dialog');
  const qualityRange = requireEl<HTMLInputElement>('quality-range');
  const qualityLabel = requireEl<HTMLElement>('quality-label');

  const popup = requireEl<HTMLElement>('plate-popup');
  const popupPlateCanvas = requireEl<HTMLCanvasElement>('popup-plate-canvas');
  const popupMeta = requireEl<HTMLElement>('plate-popup-meta');

  // Cache button lists once instead of querying the DOM on every UI update
  const renderModeBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-render-mode]')];
  const sideBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-side]')];
  const speedBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-speed]')];
  const plateScaleBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-plate-scale]')];
  const platePresetBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-plate-preset]')];

  let settings = loadSettings();
  let selectedVehicleUid: number | null = null;

  let activeFleet = UK_VEHICLE_CATALOG;
  let compositor3d: ThreeSceneCompositor | null = null;
  let threeModule: typeof import('../engine/render/threeCompositor') | null = null;
  let threeLoadingPromise: Promise<typeof import('../engine/render/threeCompositor') | null> | null = null;
  let webglUnavailable = false;
  let ro: ResizeObserver | null = null;
  const compositor2d = new SceneCompositor(canvas2d);
  const sim = new TrafficSimulation(SCENES[settings.sceneId], activeFleet, settings);

  let sceneLoadSeq = 0;
  let renderModeSeq = 0;
  let appliedSceneId: SceneId = settings.sceneId;

  function applySimScene(sceneId: SceneId): void {
    sim.setScene(SCENES[sceneId]);
    appliedSceneId = sceneId;
  }

  function fallbackTo2d(): void {
    webglUnavailable = true;
    settings.renderMode = '2.5d';
    saveSettings(settings);
    syncUiFromSettings();
    void compositor2d.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet);
  }

  function loadThreeModule(): Promise<typeof import('../engine/render/threeCompositor') | null> {
    if (threeModule) return Promise.resolve(threeModule);
    if (threeLoadingPromise) return threeLoadingPromise;
    threeLoadingPromise = import('../engine/render/threeCompositor')
      .then((mod) => {
        threeModule = mod;
        return mod;
      })
      .catch(() => {
        // Transient network/chunk error: allow retry rather than permanently locking out WebGL
        threeLoadingPromise = null;
        settings.renderMode = '2.5d';
        saveSettings(settings);
        syncUiFromSettings();
        void compositor2d.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet);
        return null;
      });
    return threeLoadingPromise;
  }

  function disposeCompositor3d(): void {
    if (!compositor3d) return;
    compositor3d.dispose();
    compositor3d = null;
    // forceContextLoss() permanently poisons the canvas's WebGL context, so replace it with a fresh element
    const oldCanvas = canvas3d;
    const freshCanvas = oldCanvas.cloneNode(false) as HTMLCanvasElement;
    oldCanvas.replaceWith(freshCanvas);
    canvas3d = freshCanvas;
    canvas3d.addEventListener('pointerdown', (e) => handleCanvasTap(e, canvas3d));
    ro?.unobserve(oldCanvas);
    ro?.observe(freshCanvas);
  }

  function recreateCanvas3dIfNeeded(): void {
    const desiredAntialias = threeModule
      ? threeModule.QUALITY_CONFIG[settings.quality].antialias
      : settings.quality !== 'low';
    if (compositor3d && compositor3d.antialiasEnabled !== desiredAntialias) {
      disposeCompositor3d();
    }
  }

  function ensureCompositor3dSync(): ThreeSceneCompositor | null {
    if (!threeModule || webglUnavailable) return null;
    recreateCanvas3dIfNeeded();
    if (!compositor3d) {
      try {
        compositor3d = new threeModule.ThreeSceneCompositor(canvas3d, backdropImg, settings.quality);
      } catch {
        fallbackTo2d();
        return null;
      }
    }
    return compositor3d;
  }

  function getActiveCompositor(): ThreeSceneCompositor | SceneCompositor {
    if (settings.renderMode === '3d' && !webglUnavailable) {
      const comp3d = ensureCompositor3dSync();
      if (comp3d) return comp3d;
      void loadThreeModule().then((mod) => {
        if (mod && settings.renderMode === '3d' && !webglUnavailable) {
          const ready = ensureCompositor3dSync();
          if (ready) {
            void ready.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet);
            syncUiFromSettings();
          }
        }
      });
    }
    return compositor2d;
  }

  async function resolveActiveCompositor(): Promise<ThreeSceneCompositor | SceneCompositor> {
    if (settings.renderMode === '3d' && !webglUnavailable) {
      await loadThreeModule();
      const comp3d = ensureCompositor3dSync();
      if (comp3d) return comp3d;
    }
    return compositor2d;
  }

  // Wait briefly for the bundled plate font so starter vehicles don't bake a fallback font
  const fontReady =
    typeof document !== 'undefined' && document.fonts?.ready
      ? Promise.race([document.fonts.ready, new Promise<void>((r) => setTimeout(r, 800))])
      : Promise.resolve();

  // Preload initial scene & vehicles, then spawn starter cars and lazily load extended fleet
  const bootSceneSeq = sceneLoadSeq;
  Promise.all([
    resolveActiveCompositor().then((comp) => comp.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet)),
    fontReady,
  ]).then(() => {
      if (bootSceneSeq === sceneLoadSeq) {
        const scene = SCENES[settings.sceneId];
        if (scene.lanes[0]) sim.spawnInLane(scene.lanes[0], 26);
        if (scene.lanes[1]) sim.spawnInLane(scene.lanes[1], 18);
      }

      loadExtendedFleet()
        .then(async (extended) => {
          if (extended !== activeFleet && extended.length > 0) {
            activeFleet = extended;
            const comp = await resolveActiveCompositor();
            await comp.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet);
            sim.updateFleet(activeFleet);
          }
        })
        .catch(() => {
          // Non-fatal: continue running with built-in catalog
        });
    });

  // Safari fallback for <dialog closedby="any"> per modern-web-guidance
  function attachDialogLightDismiss(dialog: HTMLDialogElement): void {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) dialog.close();
    });
  }

  attachDialogLightDismiss(settingsDialog);
  attachDialogLightDismiss(aboutDialog);

  function syncUiFromSettings(): void {
    const is3d = settings.renderMode === '3d';
    canvas3d.hidden = !is3d;
    backdropImg.hidden = !is3d;
    canvas2d.hidden = is3d;

    const scene = SCENES[settings.sceneId];
    camBadgeText.textContent = `${scene.name} · ${settings.drivingSide === 'left' ? 'UK Left' : 'Right'}`;
    btnScene.querySelector('.btn-label')!.textContent =
      settings.sceneId === 'abbey-road' ? 'Abbey Road' : 'Car Park';
    btnPace.querySelector('.btn-label')!.textContent =
      `Pace: ${settings.pace.charAt(0).toUpperCase() + settings.pace.slice(1)}`;
    btnPause.setAttribute('aria-pressed', String(settings.paused));
    btnPause.querySelector('.btn-icon')!.textContent = settings.paused ? '▶' : '⏸';
    btnPause.querySelector('.btn-label')!.textContent = settings.paused ? 'Play' : 'Pause';

    const qIdx = QUALITY_TIERS.indexOf(settings.quality);
    qualityRange.value = String(qIdx >= 0 ? qIdx : 2);
    qualityLabel.textContent = QUALITY_NAMES[settings.quality];

    renderModeBtns.forEach((el) => {
      const is3dBtn = el.dataset.renderMode === '3d';
      el.disabled = is3dBtn && webglUnavailable;
      el.setAttribute('aria-pressed', String(el.dataset.renderMode === settings.renderMode));
    });
    renderModeHint.textContent = webglUnavailable
      ? '3D Models are unavailable on this device (using Photorealistic 2.5D).'
      : 'Switch between real-time 3D models and photorealistic 2.5D sprites.';

    sideBtns.forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.side === settings.drivingSide));
    });
    speedBtns.forEach((el) => {
      const val = el.dataset.speed;
      const isActive =
        (val === 'pause' && settings.paused) ||
        (!settings.paused && Number(val) === settings.simSpeed);
      el.setAttribute('aria-pressed', String(isActive));
    });
    plateScaleBtns.forEach((el) => {
      el.setAttribute('aria-pressed', String(Number(el.dataset.plateScale) === settings.plateScale));
    });
    platePresetBtns.forEach((el) => {
      const presetKey = el.dataset.platePreset ?? '';
      const preset = PLATE_PRESETS[presetKey];
      const active = Boolean(preset && matchesPlatePreset(settings.plateWeights, preset));
      el.setAttribute('aria-pressed', String(active));
    });
  }

  function closePopup(): void {
    selectedVehicleUid = null;
    popup.hidden = true;
  }

  function showPopupForVehicle(uid: number): void {
    const v = sim.vehicles.find((item) => item.uid === uid);
    if (!v) {
      closePopup();
      return;
    }
    selectedVehicleUid = uid;
    const side = v.direction === 'approaching' ? 'front' : 'rear';
    renderPlateToCanvas(v.plate, side, popupPlateCanvas, 520, 112);
    popupMeta.textContent = `${v.def.makeModel} · ${v.plate.regionLabel}`;
    popup.hidden = false;
  }

  // Quick Bar Actions
  btnScene.addEventListener('click', async () => {
    const seq = ++sceneLoadSeq;
    settings.sceneId = settings.sceneId === 'abbey-road' ? 'car-park' : 'abbey-road';
    closePopup();
    saveSettings(settings);
    syncUiFromSettings();
    const scene = SCENES[settings.sceneId];
    await getActiveCompositor().preloadSceneAndFleet(scene, activeFleet);
    if (seq !== sceneLoadSeq) return;
    applySimScene(scene.id);
  });

  btnPace.addEventListener('click', () => {
    const order: PaceLevel[] = ['quiet', 'normal', 'busy'];
    const next = order[(order.indexOf(settings.pace) + 1) % order.length];
    settings.pace = next;
    sim.updateSettings(settings);
    saveSettings(settings);
    syncUiFromSettings();
  });

  function togglePause(): void {
    settings.paused = !settings.paused;
    sim.updateSettings(settings);
    saveSettings(settings);
    syncUiFromSettings();
  }

  btnPause.addEventListener('click', togglePause);

  btnRandom.addEventListener('click', async () => {
    const seq = ++sceneLoadSeq;
    const scenes: SceneId[] = ['abbey-road', 'car-park'];
    const paces: PaceLevel[] = ['quiet', 'normal', 'busy'];
    const nextScene = scenes[Math.floor(Math.random() * scenes.length)];
    const nextPace = paces[Math.floor(Math.random() * paces.length)];
    const sceneChanged = nextScene !== appliedSceneId;

    settings.sceneId = nextScene;
    settings.pace = nextPace;
    closePopup();
    sim.updateSettings(settings);
    saveSettings(settings);
    syncUiFromSettings();

    const scene = SCENES[settings.sceneId];
    // Always preload the selected scene so returning to appliedSceneId restores its backdrop;
    // only await before switching scenes so same-scene spawns happen immediately.
    const preloadPromise = getActiveCompositor().preloadSceneAndFleet(scene, activeFleet);
    if (sceneChanged) {
      await preloadPromise;
      if (seq !== sceneLoadSeq) return;
      applySimScene(scene.id);
    } else {
      if (scene.lanes[0]) sim.spawnInLane(scene.lanes[0], 32);
    }
  });

  btnReset.addEventListener('click', async () => {
    const seq = ++sceneLoadSeq;
    settings = {
      ...DEFAULT_SETTINGS,
      plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS },
    };
    disposeCompositor3d();
    closePopup();
    sim.updateSettings(settings);
    saveSettings(settings);
    syncUiFromSettings();

    const scene = SCENES[settings.sceneId];
    await getActiveCompositor().preloadSceneAndFleet(scene, activeFleet);
    if (seq !== sceneLoadSeq) return;
    applySimScene(scene.id);
  });

  function enterWatchMode(): void {
    shell.classList.add('watch-mode');
    if (shell.requestFullscreen && !document.fullscreenElement) {
      shell.requestFullscreen().catch(() => {});
    }
  }

  function exitWatchMode(e?: Event): void {
    if (e) e.stopPropagation();
    shell.classList.remove('watch-mode');
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  btnWatch.addEventListener('click', enterWatchMode);
  btnExitWatch.addEventListener('click', exitWatchMode);
  btnClosePopup.addEventListener('click', (e) => {
    e.stopPropagation();
    closePopup();
  });
  btnRetryLoad.addEventListener('click', async () => {
    loadErrorBanner.hidden = true;
    const comp = await resolveActiveCompositor();
    await comp.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet);
  });

  const onFullscreenChange = () => {
    if (!document.fullscreenElement) {
      shell.classList.remove('watch-mode');
    }
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (!popup.hidden) {
        closePopup();
        return;
      }
      if (shell.classList.contains('watch-mode')) {
        exitWatchMode();
        return;
      }
    }
    if (
      (e.key === 'i' || e.key === 'I') &&
      !settingsDialog.open &&
      !aboutDialog.open &&
      sim.vehicles.length > 0
    ) {
      const visible = [...sim.vehicles]
        .filter((v) => v.opacity > 0.05)
        .sort((a, b) => a.depthZM - b.depthZM);
      if (visible.length > 0) {
        const idx = visible.findIndex((v) => v.uid === selectedVehicleUid);
        showPopupForVehicle(visible[(idx + 1) % visible.length].uid);
      }
      return;
    }
    if (
      e.key === ' ' &&
      !settingsDialog.open &&
      !aboutDialog.open &&
      !(
        document.activeElement instanceof HTMLButtonElement ||
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLAnchorElement
      )
    ) {
      e.preventDefault();
      togglePause();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Settings & About Dialogs
  btnSettings.addEventListener('click', () => {
    settingsDialog.showModal();
  });

  btnAbout.addEventListener('click', () => {
    aboutDialog.showModal();
  });

  qualityRange.addEventListener('input', () => {
    const idx = Number(qualityRange.value);
    settings.quality = QUALITY_TIERS[idx] ?? 'high';
    recreateCanvas3dIfNeeded();
    saveSettings(settings);
    syncUiFromSettings();
  });

  renderModeBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      const requested = btn.dataset.renderMode === '2.5d' ? '2.5d' : '3d';
      if (requested === '3d' && webglUnavailable) return;
      const modeSeq = ++renderModeSeq;
      settings.renderMode = requested;
      if (requested === '2.5d') {
        disposeCompositor3d();
      }
      const comp = await resolveActiveCompositor();
      if (modeSeq !== renderModeSeq) return;
      saveSettings(settings);
      syncUiFromSettings();
      await comp.preloadSceneAndFleet(SCENES[settings.sceneId], activeFleet);
    });
  });

  sideBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const side = btn.dataset.side;
      if (side !== 'left' && side !== 'right') return;
      settings.drivingSide = side;
      sim.updateSettings(settings);
      saveSettings(settings);
      syncUiFromSettings();
    });
  });

  speedBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.speed;
      if (val === 'pause') {
        settings.paused = true;
      } else {
        const parsedSpeed = Number(val);
        if (parsedSpeed !== 0.5 && parsedSpeed !== 1 && parsedSpeed !== 1.5) return;
        settings.paused = false;
        settings.simSpeed = parsedSpeed;
      }
      sim.updateSettings(settings);
      saveSettings(settings);
      syncUiFromSettings();
    });
  });

  plateScaleBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      settings.plateScale = Number(btn.dataset.plateScale) === 1 ? 1 : 1.35;
      saveSettings(settings);
      syncUiFromSettings();
    });
  });

  platePresetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const presetKey = btn.dataset.platePreset ?? '';
      const preset = PLATE_PRESETS[presetKey];
      if (!preset) return;
      settings.plateWeights = { ...preset };
      sim.updateSettings(settings);
      saveSettings(settings);
      syncUiFromSettings();
    });
  });

  // Tap-to-Inspect Vehicle on Canvas
  function handleCanvasTap(e: PointerEvent, targetCanvas: HTMLCanvasElement): void {
    const rect = targetCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Search front-to-back (smallest depthZM first)
    const sortedFrontFirst = [...sim.vehicles].sort((a, b) => a.depthZM - b.depthZM);
    const hit = sortedFrontFirst.find(
      (v) =>
        x >= v.screenRect.x &&
        x <= v.screenRect.x + v.screenRect.w &&
        y >= v.screenRect.y &&
        y <= v.screenRect.y + v.screenRect.h
    );

    if (hit) {
      showPopupForVehicle(hit.uid);
    } else {
      closePopup();
    }
  }

  canvas3d.addEventListener('pointerdown', (e) => handleCanvasTap(e, canvas3d));
  canvas2d.addEventListener('pointerdown', (e) => handleCanvasTap(e, canvas2d));
  popup.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    closePopup();
  });

  syncUiFromSettings();

  // Main Animation Loop respecting Quality Slider FPS target & tab visibility
  let lastTime = performance.now();
  let lastRenderTime = 0;
  let accumulatedDt = 0;
  let rafId = 0;
  let destroyed = false;

  const canvasSizeCache = new WeakMap<HTMLCanvasElement, { width: number; height: number }>();
  ro =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver((entries) => {
          for (const entry of entries) {
            if (entry.target instanceof HTMLCanvasElement) {
              canvasSizeCache.set(entry.target, {
                width: entry.contentRect.width,
                height: entry.contentRect.height,
              });
            }
          }
        })
      : null;
  ro?.observe(canvas2d);
  ro?.observe(canvas3d);

  const onVisibilityChange = () => {
    if (!document.hidden) {
      lastTime = performance.now();
      accumulatedDt = 0;
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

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

      const scene = SCENES[settings.sceneId];
      const flipped = settings.drivingSide !== scene.defaultDrivingSide;
      const activeCanvas = settings.renderMode === '3d' && !webglUnavailable ? canvas3d : canvas2d;
      const cached = canvasSizeCache.get(activeCanvas);
      const cw = cached?.width ?? activeCanvas.clientWidth;
      const ch = cached?.height ?? activeCanvas.clientHeight;
      const activeComp = getActiveCompositor();
      activeComp.render(
        scene,
        sim.vehicles,
        settings.quality,
        selectedVehicleUid,
        flipped,
        settings.plateScale,
        cw > 0 && ch > 0 ? { width: cw, height: ch } : undefined
      );
      loadErrorBanner.hidden = !activeComp.hasBackdropError(scene);

      // Auto-close popup once inspected vehicle exits frame, fades out, or leaves sim
      if (selectedVehicleUid !== null) {
        const selected = sim.vehicles.find((v) => v.uid === selectedVehicleUid);
        if (!selected || selected.opacity <= 0.02) {
          closePopup();
        } else if (selected.screenRect.w > 0 && selected.screenRect.h > 0) {
          const r = selected.screenRect;
          const offScreen = r.x + r.w < 0 || r.x > cw || r.y + r.h < 0 || r.y > ch;
          if (offScreen) {
            closePopup();
          }
        }
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  rafId = requestAnimationFrame(frame);

  return () => {
    destroyed = true;
    cancelAnimationFrame(rafId);
    ro?.disconnect();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    window.removeEventListener('keydown', onKeyDown);
    compositor3d?.dispose();
  };
}
