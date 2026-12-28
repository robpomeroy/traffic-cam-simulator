// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompositorManager } from '../src/client/compositorManager';
import { ControlsController } from '../src/client/controlsController';
import { DEFAULT_SETTINGS } from '../src/client/settingsStore';
import { DEFAULT_UK_PLATE_WEIGHTS } from '../src/engine/plate/generator';
import { SCENES } from '../src/engine/traffic/scenes';
import { TrafficSimulation } from '../src/engine/traffic/simulation';
import type { SceneId, SimulatorSettings } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';
import { mountAppDom } from './helpers/appDom';
import { createMockContext2d, installCanvasGetContextMock } from './helpers/mockCanvas';

describe('ControlsController', () => {
  beforeEach(() => {
    installCanvasGetContextMock(createMockContext2d());
    mountAppDom();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('syncs UI, handles quick bar controls, dialogs, watch mode, and keyboard shortcuts', async () => {
    let settings: SimulatorSettings = {
      ...DEFAULT_SETTINGS,
      plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS },
    };
    let appliedSceneId: SceneId = settings.sceneId;
    let seq = 0;

    const sim = new TrafficSimulation(SCENES[settings.sceneId], UK_VEHICLE_CATALOG, settings);
    sim.spawnInLane(SCENES['abbey-road'].lanes[0], 22);
    sim.vehicles[0].opacity = 1;
    sim.vehicles[0].screenRect = { x: 100, y: 100, w: 120, h: 120 };

    const preload = vi.fn(() => Promise.resolve());
    const switchRenderMode = vi.fn(() => Promise.resolve());
    const compositors = {
      getCanvas3d: () => document.getElementById('cam-canvas-3d') as HTMLCanvasElement,
      getActiveCanvas: () => document.getElementById('cam-canvas-2d') as HTMLCanvasElement,
      getViewportSize: () => ({ width: 1280, height: 720 }),
      isWebglUnavailable: () => false,
      getActiveCompositor: () => ({ preloadSceneAndFleet: preload }),
      resolveActiveCompositor: () => Promise.resolve({ preloadSceneAndFleet: preload }),
      switchRenderMode,
      disposeCompositor3d: vi.fn(),
      recreateCanvas3dIfNeeded: vi.fn(),
    } as unknown as CompositorManager;

    const ctrl = new ControlsController({
      compositors,
      sim,
      getSettings: () => settings,
      setSettings: (next) => {
        settings = next;
      },
      getActiveFleet: () => UK_VEHICLE_CATALOG,
      getAppliedSceneId: () => appliedSceneId,
      onApplySimScene: (id) => {
        appliedSceneId = id;
        sim.setScene(SCENES[id]);
      },
      nextSceneLoadSeq: () => ++seq,
      getSceneLoadSeq: () => seq,
    });

    ctrl.syncUiFromSettings();
    expect(document.getElementById('cam-badge-text')?.textContent).toContain('Abbey Road');

    // Pace cycle
    document.getElementById('btn-pace')!.click();
    expect(settings.pace).toBe('busy');

    // Pause toggle via button and Space key
    document.getElementById('btn-pause')!.click();
    expect(settings.paused).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(settings.paused).toBe(false);

    // Inspect vehicle via 'i' key and dismiss via Escape
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
    expect(ctrl.getSelectedVehicleUid()).toBe(sim.vehicles[0].uid);
    expect(document.getElementById('plate-popup')!.hidden).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(ctrl.getSelectedVehicleUid()).toBeNull();

    // Auto-close popup when vehicle moves offscreen
    ctrl.showPopupForVehicle(sim.vehicles[0].uid);
    sim.vehicles[0].screenRect = { x: 2000, y: 100, w: 100, h: 100 };
    ctrl.checkPopupBounds(1280, 720);
    expect(ctrl.getSelectedVehicleUid()).toBeNull();

    // Tap-to-inspect hit & miss
    sim.vehicles[0].screenRect = { x: 50, y: 50, w: 100, h: 100 };
    const c2d = document.getElementById('cam-canvas-2d') as HTMLCanvasElement;
    c2d.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      right: 1280,
      bottom: 720,
      width: 1280,
      height: 720,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    c2d.dispatchEvent(new PointerEvent('pointerdown', { clientX: 80, clientY: 80 }));
    expect(ctrl.getSelectedVehicleUid()).toBe(sim.vehicles[0].uid);
    c2d.dispatchEvent(new PointerEvent('pointerdown', { clientX: 500, clientY: 500 }));
    expect(ctrl.getSelectedVehicleUid()).toBeNull();

    // Ignore faded, zero-rect (0,0), and off-screen vehicles on both tap and 'i' key
    sim.vehicles[0].opacity = 0;
    sim.vehicles[0].screenRect = { x: 50, y: 50, w: 100, h: 100 };
    c2d.dispatchEvent(new PointerEvent('pointerdown', { clientX: 80, clientY: 80 }));
    expect(ctrl.getSelectedVehicleUid()).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
    expect(ctrl.getSelectedVehicleUid()).toBeNull();

    sim.vehicles[0].opacity = 1;
    sim.vehicles[0].screenRect = { x: 0, y: 0, w: 0, h: 0 };
    c2d.dispatchEvent(new PointerEvent('pointerdown', { clientX: 0, clientY: 0 }));
    expect(ctrl.getSelectedVehicleUid()).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
    expect(ctrl.getSelectedVehicleUid()).toBeNull();

    sim.vehicles[0].screenRect = { x: 2000, y: 100, w: 120, h: 120 };
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i' }));
    expect(ctrl.getSelectedVehicleUid()).toBeNull();

    // Watch mode & fullscreenchange exit
    const shell = document.getElementById('app-shell')!;
    document.getElementById('btn-watch')!.click();
    expect(shell.classList.contains('watch-mode')).toBe(true);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(shell.classList.contains('watch-mode')).toBe(false);

    // Settings controls
    document.getElementById('btn-settings')!.click();
    document.getElementById('btn-about')!.click();
    (document.querySelector('[data-side="right"]') as HTMLButtonElement).click();
    expect(settings.drivingSide).toBe('right');
    (document.querySelector('[data-speed="0.5"]') as HTMLButtonElement).click();
    expect(settings.simSpeed).toBe(0.5);
    (document.querySelector('[data-speed="pause"]') as HTMLButtonElement).click();
    expect(settings.paused).toBe(true);
    (document.querySelector('[data-plate-scale="1"]') as HTMLButtonElement).click();
    expect(settings.plateScale).toBe(1);
    (document.querySelector('[data-plate-preset="uk-classic"]') as HTMLButtonElement).click();
    expect(settings.plateWeights.gbPrefix).toBe(25);

    const range = document.getElementById('quality-range') as HTMLInputElement;
    range.value = '0';
    range.dispatchEvent(new Event('input'));
    expect(settings.quality).toBe('low');

    (document.querySelector('[data-render-mode="3d"]') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(switchRenderMode).toHaveBeenCalledWith('3d');

    // Scene switch (cycles Abbey Road -> Car Park -> Motorway -> Country Lane) & direct selector
    document.getElementById('btn-scene')!.click();
    await Promise.resolve();
    expect(settings.sceneId).toBe('car-park');
    (document.querySelector('[data-scene="motorway"]') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(settings.sceneId).toBe('motorway');

    // Traffic audio toggle & volume slider
    (document.querySelector('[data-audio="on"]') as HTMLButtonElement).click();
    expect(settings.audioEnabled).toBe(true);
    const volRange = document.getElementById('audio-volume-range') as HTMLInputElement;
    volRange.value = '80';
    volRange.dispatchEvent(new Event('input'));
    expect(settings.audioVolume).toBeCloseTo(0.8, 2);

    document.getElementById('btn-reset')!.click();
    await Promise.resolve();
    expect(settings.sceneId).toBe('abbey-road');

    ctrl.setBackdropErrorVisible(true);
    expect(document.getElementById('load-error-banner')!.hidden).toBe(false);
    document.getElementById('btn-retry-load')!.click();
    await Promise.resolve();
    expect(document.getElementById('load-error-banner')!.hidden).toBe(true);

    ctrl.destroy();
  });

  it('keeps error banner visible on preload exception, retries scene load, and resets audio', async () => {
    let settings: SimulatorSettings = {
      ...DEFAULT_SETTINGS,
      audioEnabled: true,
      plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS },
    };
    let appliedSceneId: SceneId = settings.sceneId;
    let seq = 0;
    const sim = new TrafficSimulation(SCENES[settings.sceneId], UK_VEHICLE_CATALOG, settings);
    const onAudioChange = vi.fn();
    let shouldReject = true;
    const preload = vi.fn(() =>
      shouldReject ? Promise.reject(new Error('offline')) : Promise.resolve()
    );
    const comp = { preloadSceneAndFleet: preload };
    const compositors = {
      getCanvas3d: () => document.getElementById('cam-canvas-3d') as HTMLCanvasElement,
      getActiveCanvas: () => document.getElementById('cam-canvas-2d') as HTMLCanvasElement,
      getViewportSize: () => ({ width: 1280, height: 720 }),
      isWebglUnavailable: () => false,
      getActiveCompositor: () => comp,
      resolveActiveCompositor: () => Promise.resolve(comp),
      switchRenderMode: vi.fn(() => Promise.resolve()),
      disposeCompositor3d: vi.fn(),
      recreateCanvas3dIfNeeded: vi.fn(),
    } as unknown as CompositorManager;

    const ctrl = new ControlsController({
      compositors,
      sim,
      getSettings: () => settings,
      setSettings: (next) => { settings = next; },
      getActiveFleet: () => UK_VEHICLE_CATALOG,
      getAppliedSceneId: () => appliedSceneId,
      onApplySimScene: (id) => { appliedSceneId = id; sim.setScene(SCENES[id]); },
      nextSceneLoadSeq: () => ++seq,
      getSceneLoadSeq: () => seq,
      onAudioChange,
    });

    // Trigger preload failure via scene button
    (document.querySelector('[data-scene="motorway"]') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 10));
    expect(document.getElementById('load-error-banner')!.hidden).toBe(false);
    // Even if frame() passes hasBackdropError === false, banner stays visible
    ctrl.setBackdropErrorVisible(false);
    expect(document.getElementById('load-error-banner')!.hidden).toBe(false);

    // Retry applies the pending scene once preload succeeds
    shouldReject = false;
    document.getElementById('btn-retry-load')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(appliedSceneId).toBe('motorway');
    expect(document.getElementById('load-error-banner')!.hidden).toBe(true);

    // Randomise button runs cleanly (both ok and failing)
    document.getElementById('btn-random')!.click();
    await new Promise((r) => setTimeout(r, 10));
    shouldReject = true;
    document.getElementById('btn-random')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(document.getElementById('load-error-banner')!.hidden).toBe(false);

    // Reset synchronises audio engine back to default disabled state
    shouldReject = false;
    document.getElementById('btn-reset')!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(onAudioChange).toHaveBeenCalledWith(DEFAULT_SETTINGS.audioEnabled, DEFAULT_SETTINGS.audioVolume);
    expect(appliedSceneId).toBe(DEFAULT_SETTINGS.sceneId);

    // Exit watch mode via button, close popup via button, missing vehicle popup, and Escape with nothing open
    document.getElementById('btn-watch')!.click();
    document.getElementById('btn-exit-watch')!.click();
    expect(document.getElementById('app-shell')!.classList.contains('watch-mode')).toBe(false);
    ctrl.showPopupForVehicle(999999);
    expect(ctrl.getSelectedVehicleUid()).toBeNull();
    sim.spawnInLane(SCENES['abbey-road'].lanes[0], 20);
    ctrl.showPopupForVehicle(sim.vehicles[0].uid);
    document.getElementById('btn-close-popup')!.click();
    expect(ctrl.getSelectedVehicleUid()).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    // Explicit setting selections and keyboard shortcuts update observable state
    (document.querySelector('[data-side="right"]') as HTMLButtonElement).click();
    expect(settings.drivingSide).toBe('right');
    (document.querySelector('[data-side="left"]') as HTMLButtonElement).click();
    expect(settings.drivingSide).toBe('left');
    (document.querySelector('[data-speed="1"]') as HTMLButtonElement).click();
    expect(settings.simSpeed).toBe(1);
    (document.querySelector('[data-plate-scale="1.35"]') as HTMLButtonElement).click();
    expect(settings.plateScale).toBe(1.35);
    (document.querySelector('[data-audio="off"]') as HTMLButtonElement).click();
    expect(settings.audioEnabled).toBe(false);

    const shell = document.getElementById('app-shell')!;
    document.getElementById('btn-watch')!.click();
    expect(shell.classList.contains('watch-mode')).toBe(true);
    document.getElementById('btn-exit-watch')!.click();
    expect(shell.classList.contains('watch-mode')).toBe(false);
    const wasPaused = settings.paused;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(settings.paused).toBe(!wasPaused);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(settings.paused).toBe(wasPaused);
    ctrl.checkPopupBounds(1280, 720);
    expect(document.getElementById('plate-popup')!.hidden).toBe(true);

    ctrl.destroy();
  });
});
