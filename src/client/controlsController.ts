import { DEFAULT_UK_PLATE_WEIGHTS } from '../engine/plate/generator';
import { renderPlateToCanvas } from '../engine/plate/renderer';
import { SCENES } from '../engine/traffic/scenes';
import type { TrafficSimulation } from '../engine/traffic/simulation';
import type { ActiveVehicle, PaceLevel, SceneId, SimulatorSettings, VehicleDefinition } from '../engine/types';
import type { CompositorManager } from './compositorManager';
import { attachDialogLightDismiss, requireEl } from './dom';
import {
  DEFAULT_SETTINGS,
  matchesPlatePreset,
  PLATE_PRESETS,
  QUALITY_NAMES,
  QUALITY_TIERS,
  saveSettings,
} from './settingsStore';

function isVehicleOnScreen(v: ActiveVehicle, cw: number, ch: number): boolean {
  const r = v.screenRect;
  return (
    v.opacity > 0.05 &&
    r.w > 0 &&
    r.h > 0 &&
    r.x + r.w >= 0 &&
    r.x <= cw &&
    r.y + r.h >= 0 &&
    r.y <= ch
  );
}

export const SCENE_ORDER: SceneId[] = ['abbey-road', 'car-park', 'motorway', 'country-lane'];

const SCENE_SHORT_LABELS: Record<SceneId, string> = {
  'abbey-road': 'Abbey Road',
  'car-park': 'Car Park',
  motorway: 'Motorway',
  'country-lane': 'Country Lane',
};

export interface ControlsControllerOptions {
  compositors: CompositorManager;
  sim: TrafficSimulation;
  getSettings: () => SimulatorSettings;
  setSettings: (next: SimulatorSettings) => void;
  getActiveFleet: () => VehicleDefinition[];
  getAppliedSceneId: () => SceneId;
  onApplySimScene: (sceneId: SceneId) => void;
  nextSceneLoadSeq: () => number;
  getSceneLoadSeq: () => number;
  onAudioChange?: (enabled: boolean, volume: number) => void;
}

export class ControlsController {
  private shell = requireEl<HTMLElement>('app-shell');
  private backdropImg = requireEl<HTMLImageElement>('scene-backdrop');
  private canvas2d = requireEl<HTMLCanvasElement>('cam-canvas-2d');
  private camBadgeText = requireEl<HTMLElement>('cam-badge-text');

  private btnScene = requireEl<HTMLButtonElement>('btn-scene');
  private btnPace = requireEl<HTMLButtonElement>('btn-pace');
  private btnPause = requireEl<HTMLButtonElement>('btn-pause');
  private btnRandom = requireEl<HTMLButtonElement>('btn-random');
  private btnReset = requireEl<HTMLButtonElement>('btn-reset');
  private btnWatch = requireEl<HTMLButtonElement>('btn-watch');
  private btnExitWatch = requireEl<HTMLButtonElement>('btn-exit-watch');
  private btnSettings = requireEl<HTMLButtonElement>('btn-settings');
  private btnAbout = requireEl<HTMLButtonElement>('btn-about');
  private btnClosePopup = requireEl<HTMLButtonElement>('btn-close-popup');
  private btnRetryLoad = requireEl<HTMLButtonElement>('btn-retry-load');
  private loadErrorBanner = requireEl<HTMLElement>('load-error-banner');
  private renderModeHint = requireEl<HTMLElement>('render-mode-hint');

  private settingsDialog = requireEl<HTMLDialogElement>('settings-dialog');
  private aboutDialog = requireEl<HTMLDialogElement>('about-dialog');
  private qualityRange = requireEl<HTMLInputElement>('quality-range');
  private qualityLabel = requireEl<HTMLElement>('quality-label');
  private audioVolumeRange = requireEl<HTMLInputElement>('audio-volume-range');
  private audioVolumeLabel = requireEl<HTMLElement>('audio-volume-label');

  private popup = requireEl<HTMLElement>('plate-popup');
  private popupPlateCanvas = requireEl<HTMLCanvasElement>('popup-plate-canvas');
  private popupMeta = requireEl<HTMLElement>('plate-popup-meta');

  private sceneBtns: HTMLButtonElement[];
  private renderModeBtns: HTMLButtonElement[];
  private sideBtns: HTMLButtonElement[];
  private speedBtns: HTMLButtonElement[];
  private plateScaleBtns: HTMLButtonElement[];
  private platePresetBtns: HTMLButtonElement[];
  private audioBtns: HTMLButtonElement[];

  private selectedVehicleUid: number | null = null;
  private sceneLoadFailed = false;
  private onFullscreenChange: () => void;
  private onKeyDown: (e: KeyboardEvent) => void;

  constructor(private opts: ControlsControllerOptions) {
    this.sceneBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-scene]')];
    this.renderModeBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-render-mode]')];
    this.sideBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-side]')];
    this.speedBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-speed]')];
    this.plateScaleBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-plate-scale]')];
    this.platePresetBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-plate-preset]')];
    this.audioBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-audio]')];

    attachDialogLightDismiss(this.settingsDialog);
    attachDialogLightDismiss(this.aboutDialog);

    this.onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        this.shell.classList.remove('watch-mode');
      }
    };

    this.onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!this.popup.hidden) {
          this.closePopup();
          return;
        }
        if (this.shell.classList.contains('watch-mode')) {
          this.exitWatchMode();
          return;
        }
      }
      if (
        (e.key === 'i' || e.key === 'I') &&
        !this.settingsDialog.open &&
        !this.aboutDialog.open &&
        this.opts.sim.vehicles.length > 0
      ) {
        const activeCanvas = this.opts.compositors.getActiveCanvas();
        const { width: cw, height: ch } = this.opts.compositors.getViewportSize(activeCanvas);
        const visible = [...this.opts.sim.vehicles]
          .filter((v) => isVehicleOnScreen(v, cw, ch))
          .sort((a, b) => a.depthZM - b.depthZM);
        if (visible.length > 0) {
          const idx = visible.findIndex((v) => v.uid === this.selectedVehicleUid);
          this.showPopupForVehicle(visible[(idx + 1) % visible.length].uid);
        }
        return;
      }
      if (
        e.key === ' ' &&
        !this.settingsDialog.open &&
        !this.aboutDialog.open &&
        !(
          document.activeElement instanceof HTMLButtonElement ||
          document.activeElement instanceof HTMLInputElement ||
          document.activeElement instanceof HTMLAnchorElement
        )
      ) {
        e.preventDefault();
        this.togglePause();
      }
    };

    this.bindEvents();
  }

  public getSelectedVehicleUid(): number | null {
    return this.selectedVehicleUid;
  }

  public setBackdropErrorVisible(visible: boolean): void {
    this.loadErrorBanner.hidden = !(visible || this.sceneLoadFailed);
  }

  public closePopup(): void {
    this.selectedVehicleUid = null;
    this.popup.hidden = true;
  }

  public showPopupForVehicle(uid: number): void {
    const v = this.opts.sim.vehicles.find((item) => item.uid === uid);
    if (!v) {
      this.closePopup();
      return;
    }
    this.selectedVehicleUid = uid;
    const side = v.direction === 'approaching' ? 'front' : 'rear';
    renderPlateToCanvas(v.plate, side, this.popupPlateCanvas, 520, 112);
    this.popupMeta.textContent = `${v.def.makeModel} · ${v.plate.regionLabel}`;
    this.popup.hidden = false;
  }

  public attachCanvas3dPointer(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (e) => this.handleCanvasTap(e, canvas));
  }

  public syncUiFromSettings(): void {
    const settings = this.opts.getSettings();
    const is3d = settings.renderMode === '3d';
    const canvas3d = this.opts.compositors.getCanvas3d();
    const webglUnavailable = this.opts.compositors.isWebglUnavailable();

    canvas3d.hidden = !is3d;
    this.backdropImg.hidden = !is3d;
    this.canvas2d.hidden = is3d;

    const scene = SCENES[settings.sceneId];
    this.camBadgeText.textContent = `${scene.name} · ${settings.drivingSide === 'left' ? 'UK Left' : 'Right'}`;
    this.btnScene.querySelector('.btn-label')!.textContent = SCENE_SHORT_LABELS[settings.sceneId];
    this.sceneBtns.forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.scene === settings.sceneId));
    });
    this.btnPace.querySelector('.btn-label')!.textContent =
      `Pace: ${settings.pace.charAt(0).toUpperCase() + settings.pace.slice(1)}`;
    this.btnPause.setAttribute('aria-pressed', String(settings.paused));
    this.btnPause.querySelector('.btn-icon')!.textContent = settings.paused ? '▶' : '⏸';
    this.btnPause.querySelector('.btn-label')!.textContent = settings.paused ? 'Play' : 'Pause';

    const qIdx = QUALITY_TIERS.indexOf(settings.quality);
    this.qualityRange.value = String(qIdx >= 0 ? qIdx : 2);
    this.qualityLabel.textContent = QUALITY_NAMES[settings.quality];

    this.renderModeBtns.forEach((el) => {
      const is3dBtn = el.dataset.renderMode === '3d';
      el.disabled = is3dBtn && webglUnavailable;
      el.setAttribute('aria-pressed', String(el.dataset.renderMode === settings.renderMode));
    });
    this.renderModeHint.textContent = webglUnavailable
      ? '3D Models are unavailable on this device (using Photorealistic 2.5D).'
      : 'Switch between real-time 3D models and photorealistic 2.5D sprites.';

    this.sideBtns.forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.side === settings.drivingSide));
    });
    this.speedBtns.forEach((el) => {
      const val = el.dataset.speed;
      const isActive =
        (val === 'pause' && settings.paused) ||
        (!settings.paused && Number(val) === settings.simSpeed);
      el.setAttribute('aria-pressed', String(isActive));
    });
    this.plateScaleBtns.forEach((el) => {
      el.setAttribute('aria-pressed', String(Number(el.dataset.plateScale) === settings.plateScale));
    });
    this.platePresetBtns.forEach((el) => {
      const presetKey = el.dataset.platePreset ?? '';
      const preset = PLATE_PRESETS[presetKey];
      const active = Boolean(preset && matchesPlatePreset(settings.plateWeights, preset));
      el.setAttribute('aria-pressed', String(active));
    });
    this.audioBtns.forEach((el) => {
      const isOn = el.dataset.audio === 'on';
      el.setAttribute('aria-pressed', String(isOn === settings.audioEnabled));
    });
    const volPct = Math.round(settings.audioVolume * 100);
    if (this.audioVolumeRange) this.audioVolumeRange.value = String(volPct);
    if (this.audioVolumeLabel) this.audioVolumeLabel.textContent = `${volPct}%`;
  }

  public checkPopupBounds(cw: number, ch: number): void {
    if (this.selectedVehicleUid === null) return;
    const selected = this.opts.sim.vehicles.find((v) => v.uid === this.selectedVehicleUid);
    if (!selected || !isVehicleOnScreen(selected, cw, ch)) {
      this.closePopup();
    }
  }

  private togglePause(): void {
    const settings = this.opts.getSettings();
    settings.paused = !settings.paused;
    this.opts.sim.updateSettings(settings);
    saveSettings(settings);
    this.syncUiFromSettings();
  }

  private enterWatchMode(): void {
    this.shell.classList.add('watch-mode');
    if (this.shell.requestFullscreen && !document.fullscreenElement) {
      this.shell.requestFullscreen().catch(() => {});
    }
  }

  private exitWatchMode(e?: Event): void {
    if (e) e.stopPropagation();
    this.shell.classList.remove('watch-mode');
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  private handleCanvasTap(e: PointerEvent, targetCanvas: HTMLCanvasElement): void {
    const rect = targetCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Search front-to-back (smallest depthZM first), ignoring faded/unrendered/off-screen vehicles
    const sortedFrontFirst = [...this.opts.sim.vehicles].sort((a, b) => a.depthZM - b.depthZM);
    const hit = sortedFrontFirst.find(
      (v) =>
        isVehicleOnScreen(v, rect.width, rect.height) &&
        x >= v.screenRect.x &&
        x <= v.screenRect.x + v.screenRect.w &&
        y >= v.screenRect.y &&
        y <= v.screenRect.y + v.screenRect.h
    );

    if (hit) {
      this.showPopupForVehicle(hit.uid);
    } else {
      this.closePopup();
    }
  }

  private async selectScene(sceneId: SceneId): Promise<void> {
    const seq = this.opts.nextSceneLoadSeq();
    this.sceneLoadFailed = false;
    const settings = this.opts.getSettings();
    settings.sceneId = sceneId;
    this.closePopup();
    saveSettings(settings);
    this.syncUiFromSettings();
    const scene = SCENES[settings.sceneId];
    try {
      await this.opts.compositors
        .getActiveCompositor()
        .preloadSceneAndFleet(scene, this.opts.getActiveFleet());
      if (seq !== this.opts.getSceneLoadSeq()) return;
      this.opts.onApplySimScene(scene.id);
    } catch {
      if (seq === this.opts.getSceneLoadSeq()) {
        this.sceneLoadFailed = true;
        this.loadErrorBanner.hidden = false;
      }
    }
  }

  private bindEvents(): void {
    this.btnScene.addEventListener('click', () => {
      const settings = this.opts.getSettings();
      const idx = SCENE_ORDER.indexOf(settings.sceneId);
      const nextScene = SCENE_ORDER[(idx + 1) % SCENE_ORDER.length];
      void this.selectScene(nextScene);
    });

    this.sceneBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const requested = btn.dataset.scene as SceneId | undefined;
        if (!requested || !Object.prototype.hasOwnProperty.call(SCENES, requested)) return;
        void this.selectScene(requested);
      });
    });

    this.btnPace.addEventListener('click', () => {
      const settings = this.opts.getSettings();
      const order: PaceLevel[] = ['quiet', 'normal', 'busy'];
      settings.pace = order[(order.indexOf(settings.pace) + 1) % order.length];
      this.opts.sim.updateSettings(settings);
      saveSettings(settings);
      this.syncUiFromSettings();
    });

    this.btnPause.addEventListener('click', () => this.togglePause());

    this.btnRandom.addEventListener('click', async () => {
      const seq = this.opts.nextSceneLoadSeq();
      const settings = this.opts.getSettings();
      const paces: PaceLevel[] = ['quiet', 'normal', 'busy'];
      const nextScene = SCENE_ORDER[Math.floor(Math.random() * SCENE_ORDER.length)];
      const nextPace = paces[Math.floor(Math.random() * paces.length)];
      const sceneChanged = nextScene !== this.opts.getAppliedSceneId();

      settings.sceneId = nextScene;
      settings.pace = nextPace;
      this.closePopup();
      this.opts.sim.updateSettings(settings);
      saveSettings(settings);
      this.syncUiFromSettings();

      const scene = SCENES[settings.sceneId];
      this.sceneLoadFailed = false;
      try {
        const preloadPromise = this.opts.compositors
          .getActiveCompositor()
          .preloadSceneAndFleet(scene, this.opts.getActiveFleet());
        await preloadPromise;
        if (seq !== this.opts.getSceneLoadSeq()) return;
        if (sceneChanged) {
          this.opts.onApplySimScene(scene.id);
        } else if (scene.lanes[0]) {
          this.opts.sim.spawnInLane(scene.lanes[0], 32);
        }
      } catch {
        if (seq === this.opts.getSceneLoadSeq()) {
          this.sceneLoadFailed = true;
          this.loadErrorBanner.hidden = false;
        }
      }
    });

    this.btnReset.addEventListener('click', async () => {
      const seq = this.opts.nextSceneLoadSeq();
      const nextSettings: SimulatorSettings = {
        ...DEFAULT_SETTINGS,
        plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS },
      };
      this.opts.setSettings(nextSettings);
      this.opts.compositors.disposeCompositor3d();
      this.closePopup();
      this.opts.sim.updateSettings(nextSettings);
      saveSettings(nextSettings);
      this.opts.onAudioChange?.(nextSettings.audioEnabled, nextSettings.audioVolume);
      this.syncUiFromSettings();

      const scene = SCENES[nextSettings.sceneId];
      this.sceneLoadFailed = false;
      try {
        await this.opts.compositors
          .getActiveCompositor()
          .preloadSceneAndFleet(scene, this.opts.getActiveFleet());
        if (seq !== this.opts.getSceneLoadSeq()) return;
        this.opts.onApplySimScene(scene.id);
      } catch {
        if (seq === this.opts.getSceneLoadSeq()) {
          this.sceneLoadFailed = true;
          this.loadErrorBanner.hidden = false;
        }
      }
    });

    this.btnWatch.addEventListener('click', () => this.enterWatchMode());
    this.btnExitWatch.addEventListener('click', (e) => this.exitWatchMode(e));
    this.btnClosePopup.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closePopup();
    });
    this.btnRetryLoad.addEventListener('click', async () => {
      const seq = this.opts.nextSceneLoadSeq();
      this.sceneLoadFailed = false;
      this.loadErrorBanner.hidden = true;
      const targetSceneId = this.opts.getSettings().sceneId;
      try {
        const comp = await this.opts.compositors.resolveActiveCompositor();
        if ('retryFailedModels' in comp && typeof comp.retryFailedModels === 'function') {
          comp.retryFailedModels();
        }
        await comp.preloadSceneAndFleet(SCENES[targetSceneId], this.opts.getActiveFleet());
        if (seq !== this.opts.getSceneLoadSeq()) return;
        if (targetSceneId !== this.opts.getAppliedSceneId()) {
          this.opts.onApplySimScene(targetSceneId);
        }
      } catch {
        if (seq === this.opts.getSceneLoadSeq()) {
          this.sceneLoadFailed = true;
          this.loadErrorBanner.hidden = false;
        }
      }
    });

    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    window.addEventListener('keydown', this.onKeyDown);

    this.btnSettings.addEventListener('click', () => this.settingsDialog.showModal());
    this.btnAbout.addEventListener('click', () => this.aboutDialog.showModal());

    this.qualityRange.addEventListener('input', () => {
      const settings = this.opts.getSettings();
      settings.quality = QUALITY_TIERS[Number(this.qualityRange.value)] ?? 'high';
      this.opts.compositors.recreateCanvas3dIfNeeded();
      saveSettings(settings);
      this.syncUiFromSettings();
    });

    this.renderModeBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        const requested = btn.dataset.renderMode === '2.5d' ? '2.5d' : '3d';
        await this.opts.compositors.switchRenderMode(requested);
        const settings = this.opts.getSettings();
        this.opts.sim.updateSettings(settings);
        saveSettings(settings);
        this.syncUiFromSettings();
      });
    });

    this.sideBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const side = btn.dataset.side;
        if (side !== 'left' && side !== 'right') return;
        const settings = this.opts.getSettings();
        settings.drivingSide = side;
        this.opts.sim.updateSettings(settings);
        saveSettings(settings);
        this.syncUiFromSettings();
      });
    });

    this.speedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const settings = this.opts.getSettings();
        const val = btn.dataset.speed;
        if (val === 'pause') {
          settings.paused = true;
        } else {
          const parsedSpeed = Number(val);
          if (parsedSpeed !== 0.5 && parsedSpeed !== 1 && parsedSpeed !== 1.5) return;
          settings.paused = false;
          settings.simSpeed = parsedSpeed;
        }
        this.opts.sim.updateSettings(settings);
        saveSettings(settings);
        this.syncUiFromSettings();
      });
    });

    this.plateScaleBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const settings = this.opts.getSettings();
        settings.plateScale = Number(btn.dataset.plateScale) === 1 ? 1 : 1.35;
        saveSettings(settings);
        this.syncUiFromSettings();
      });
    });

    this.platePresetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = PLATE_PRESETS[btn.dataset.platePreset ?? ''];
        if (!preset) return;
        const settings = this.opts.getSettings();
        settings.plateWeights = { ...preset };
        this.opts.sim.updateSettings(settings);
        saveSettings(settings);
        this.syncUiFromSettings();
      });
    });

    this.audioBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const settings = this.opts.getSettings();
        settings.audioEnabled = btn.dataset.audio === 'on';
        saveSettings(settings);
        this.opts.onAudioChange?.(settings.audioEnabled, settings.audioVolume);
        this.syncUiFromSettings();
      });
    });

    this.audioVolumeRange?.addEventListener('input', () => {
      const settings = this.opts.getSettings();
      const raw = Number(this.audioVolumeRange!.value);
      settings.audioVolume = Math.max(0, Math.min(1, Number.isFinite(raw) ? raw / 100 : 0.5));
      saveSettings(settings);
      this.opts.onAudioChange?.(settings.audioEnabled, settings.audioVolume);
      this.syncUiFromSettings();
    });

    this.attachCanvas3dPointer(this.opts.compositors.getCanvas3d());
    this.canvas2d.addEventListener('pointerdown', (e) => this.handleCanvasTap(e, this.canvas2d));
    this.popup.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.closePopup();
    });
  }

  public destroy(): void {
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
