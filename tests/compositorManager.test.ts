// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompositorManager, type ThreeCompositorModule } from '../src/client/compositorManager';
import { DEFAULT_SETTINGS } from '../src/client/settingsStore';
import { DEFAULT_UK_PLATE_WEIGHTS } from '../src/engine/plate/generator';
import { QUALITY_CONFIG } from '../src/engine/render/quality';
import type { SimulatorSettings } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';
import { createMockContext2d, installCanvasGetContextMock, installMockImage } from './helpers/mockCanvas';

function makeSettings(overrides: Partial<SimulatorSettings> = {}): SimulatorSettings {
  return {
    ...DEFAULT_SETTINGS,
    plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS },
    ...overrides,
  };
}

describe('CompositorManager', () => {
  beforeEach(() => {
    installCanvasGetContextMock(createMockContext2d());
    installMockImage();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('switches between 2.5d and 3d, replaces canvas on 3d dispose, and recreates on antialias change', async () => {
    const canvas2d = document.createElement('canvas');
    const canvas3d = document.createElement('canvas');
    const backdrop = document.createElement('img');
    document.body.append(canvas2d, canvas3d, backdrop);

    const dispose3d = vi.fn();
    const preload3d = vi.fn(() => Promise.resolve());
    let createdCount = 0;

    class MockThreeSceneCompositor {
      antialiasEnabled: boolean;
      constructor(_canvas: HTMLCanvasElement, _img: HTMLImageElement, quality: 'low' | 'medium' | 'high' | 'ultra') {
        createdCount++;
        this.antialiasEnabled = QUALITY_CONFIG[quality].antialias;
      }
      preloadSceneAndFleet = preload3d;
      hasBackdropError = () => false;
      render = vi.fn();
      dispose = dispose3d;
    }

    const fakeThreeMod = {
      QUALITY_CONFIG,
      ThreeSceneCompositor: MockThreeSceneCompositor,
    } as unknown as ThreeCompositorModule;

    const settings = makeSettings({ renderMode: '2.5d', quality: 'high' });
    const onCanvas3dReplaced = vi.fn();
    const onAsyncReady = vi.fn();

    const mgr = new CompositorManager({
      canvas2d,
      canvas3d,
      backdropImg: backdrop,
      getSettings: () => settings,
      getActiveFleet: () => UK_VEHICLE_CATALOG,
      onFallbackTo2d: vi.fn(),
      onCanvas3dReplaced,
      onAsyncReady,
      threeLoader: () => Promise.resolve(fakeThreeMod),
    });

    expect(mgr.getActiveCanvas()).toBe(canvas2d);

    await mgr.switchRenderMode('3d');
    expect(settings.renderMode).toBe('3d');
    expect(createdCount).toBe(1);
    expect(mgr.getActiveCanvas()).toBe(canvas3d);
    expect(preload3d).toHaveBeenCalledTimes(1);
    expect(onAsyncReady).toHaveBeenCalled();

    // Changing quality to 'low' flips antialias -> disposes and replaces canvas3d
    settings.quality = 'low';
    mgr.recreateCanvas3dIfNeeded();
    expect(dispose3d).toHaveBeenCalledTimes(1);
    expect(onCanvas3dReplaced).toHaveBeenCalledTimes(1);
    const freshCanvas = mgr.getCanvas3d();
    expect(freshCanvas).not.toBe(canvas3d);

    // Switching back to 2.5d leaves clean state
    await mgr.switchRenderMode('2.5d');
    expect(mgr.getActiveCanvas()).toBe(canvas2d);

    mgr.dispose();
  });

  it('falls back cleanly when dynamic three import fails (recoverable) or WebGL constructor throws (permanent)', async () => {
    const canvas2d = document.createElement('canvas');
    const canvas3d = document.createElement('canvas');
    const backdrop = document.createElement('img');
    document.body.append(canvas2d, canvas3d, backdrop);

    const settings = makeSettings({ renderMode: '3d' });
    const onFallback = vi.fn();

    // First: transient loader error
    const mgr1 = new CompositorManager({
      canvas2d,
      canvas3d,
      backdropImg: backdrop,
      getSettings: () => settings,
      getActiveFleet: () => UK_VEHICLE_CATALOG,
      onFallbackTo2d: onFallback,
      onCanvas3dReplaced: vi.fn(),
      onAsyncReady: vi.fn(),
      threeLoader: () => Promise.reject(new Error('network error')),
    });

    await mgr1.resolveActiveCompositor();
    expect(settings.renderMode).toBe('2.5d');
    expect(mgr1.isWebglUnavailable()).toBe(false);
    expect(onFallback).toHaveBeenCalledWith(false);
    mgr1.dispose();

    // Second: WebGL constructor throws -> permanent fallback
    settings.renderMode = '3d';
    const mgr2 = new CompositorManager({
      canvas2d,
      canvas3d,
      backdropImg: backdrop,
      getSettings: () => settings,
      getActiveFleet: () => UK_VEHICLE_CATALOG,
      onFallbackTo2d: onFallback,
      onCanvas3dReplaced: vi.fn(),
      onAsyncReady: vi.fn(),
      threeLoader: () =>
        Promise.resolve({
          QUALITY_CONFIG,
          ThreeSceneCompositor: class {
            constructor() {
              throw new Error('WebGL unsupported');
            }
          },
        } as unknown as ThreeCompositorModule),
    });

    await mgr2.resolveActiveCompositor();
    expect(settings.renderMode).toBe('2.5d');
    expect(mgr2.isWebglUnavailable()).toBe(true);
    expect(onFallback).toHaveBeenCalledWith(true);

    // Further 3d switch is ignored once permanently unavailable
    await mgr2.switchRenderMode('3d');
    expect(settings.renderMode).toBe('2.5d');
    const vp = mgr2.getViewportSize(canvas2d);
    expect(vp.width).toBe(0);
    expect(vp.height).toBe(0);
    const canvasBefore = mgr2.getCanvas3d();
    mgr2.disposeCompositor3d();
    expect(mgr2.getCanvas3d()).toBe(canvasBefore);
    mgr2.recreateCanvas3dIfNeeded();
    expect(mgr2.isWebglUnavailable()).toBe(true);
    mgr2.dispose();
  });
});
