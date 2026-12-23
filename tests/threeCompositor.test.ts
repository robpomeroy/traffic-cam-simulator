// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCENES } from '../src/engine/traffic/scenes';
import type { ActiveVehicle } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';
import { createMockContext2d, installCanvasGetContextMock } from './helpers/mockCanvas';

const mockRendererMethods = {
  setPixelRatio: vi.fn(),
  setSize: vi.fn(),
  render: vi.fn(),
  dispose: vi.fn(),
  forceContextLoss: vi.fn(),
  outputColorSpace: '',
  capabilities: { getMaxAnisotropy: () => 4 },
};

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');
  class MockWebGLRenderer {
    outputColorSpace = '';
    capabilities = mockRendererMethods.capabilities;
    setPixelRatio = mockRendererMethods.setPixelRatio;
    setSize = mockRendererMethods.setSize;
    render = mockRendererMethods.render;
    dispose = mockRendererMethods.dispose;
    forceContextLoss = mockRendererMethods.forceContextLoss;
  }
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

import { ThreeSceneCompositor } from '../src/engine/render/threeCompositor';

function makeVehicle(overrides: Partial<ActiveVehicle> = {}): ActiveVehicle {
  return {
    uid: 1,
    def: UK_VEHICLE_CATALOG[0],
    colorHex: '#2563eb',
    laneId: 'left',
    direction: 'approaching',
    depthZM: 24,
    lateralXM: -1.8,
    x: 0.35,
    y: 0.72,
    widthNorm: 0.22,
    speedMps: 10,
    maxSpeedMps: 10,
    brakeIntensity: 0,
    waitTimer: 0,
    hasStoppedAtZone: false,
    opacity: 1,
    flipX: false,
    plate: {
      text: 'AB74 CDE',
      format: 'gb-current',
      countryCode: 'UK',
      countryName: 'United Kingdom',
      regionLabel: 'GB · Current',
      frontBg: '#f8fafc',
      rearBg: '#facc15',
      textColor: '#0f172a',
      sideBand: 'uk-union',
      isElectric: false,
      isClassic: false,
    },
    screenRect: { x: 0, y: 0, w: 0, h: 0 },
    ...overrides,
  };
}

describe('ThreeSceneCompositor (3D)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installCanvasGetContextMock(createMockContext2d());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preloads backdrop, deduplicates requests, handles errors, and retries safely', async () => {
    const canvas = document.createElement('canvas');
    const img = document.createElement('img');
    const comp = new ThreeSceneCompositor(canvas, img, 'high');
    expect(comp.antialiasEnabled).toBe(true);

    // Concurrent load deduplication (same underlying onload handler retained)
    const p1 = comp.preloadSceneAndFleet(SCENES['abbey-road'], []);
    const firstHandler = img.onload;
    const p2 = comp.preloadSceneAndFleet(SCENES['abbey-road'], []);
    expect(img.onload).toBe(firstHandler);

    // Trigger load error
    img.onerror?.(new Event('error'));
    await Promise.all([p1, p2]);
    expect(comp.hasBackdropError(SCENES['abbey-road'])).toBe(true);

    // Retry same src removes attribute before attaching handlers
    const removeSpy = vi.spyOn(img, 'removeAttribute');
    const retryPromise = comp.preloadSceneAndFleet(SCENES['abbey-road'], []);
    expect(removeSpy).toHaveBeenCalledWith('src');
    Object.defineProperty(img, 'complete', { value: true, configurable: true });
    Object.defineProperty(img, 'naturalWidth', { value: 1920, configurable: true });
    img.onload?.(new Event('load'));
    await retryPromise;
    expect(comp.hasBackdropError(SCENES['abbey-road'])).toBe(false);

    // Already-loaded fast path
    await comp.preloadSceneAndFleet(SCENES['abbey-road'], []);

    // Superseding an in-flight request settles the previous promise
    const first = comp.preloadSceneAndFleet(SCENES['car-park'], []);
    const second = comp.preloadSceneAndFleet(SCENES['abbey-road'], []);
    await first;
    img.onload?.(new Event('load'));
    await second;

    comp.dispose();
    expect(mockRendererMethods.forceContextLoss).toHaveBeenCalledTimes(1);
    expect(mockRendererMethods.dispose).toHaveBeenCalledTimes(1);
  });

  it('renders approaching/departing vehicles, updates fade/brakes/wheels, and prunes exited entries', () => {
    const canvas = document.createElement('canvas');
    const img = document.createElement('img');
    const comp = new ThreeSceneCompositor(canvas, img, 'low');
    expect(comp.antialiasEnabled).toBe(false);

    const approaching = makeVehicle({ uid: 1, direction: 'approaching', depthZM: 25, opacity: 1 });
    const departing = makeVehicle({
      uid: 2,
      direction: 'departing',
      depthZM: 15,
      opacity: 0.5,
      brakeIntensity: 0.8,
    });
    const hidden = makeVehicle({ uid: 3, opacity: 0 });

    comp.render(SCENES['abbey-road'], [approaching, departing, hidden], 'low', 1, false, 1.35, {
      width: 1280,
      height: 720,
    });
    expect(approaching.screenRect.w).toBeGreaterThanOrEqual(24);
    expect(departing.screenRect.h).toBeGreaterThanOrEqual(24);
    // Camera world matrix must be updated before projecting screenRect on frame 1
    // (an identity matrix on a vehicle at y=0..height would project to the bottom half differently)
    expect(approaching.screenRect.y).toBeGreaterThan(0);
    expect(approaching.screenRect.y).toBeLessThan(720);
    expect(mockRendererMethods.setSize).toHaveBeenCalledWith(1280, 720, false);
    expect(mockRendererMethods.render).toHaveBeenCalledTimes(1);

    // Second frame: move vehicles, flip driving side, prune vehicle 2 & 3
    approaching.depthZM = 20;
    approaching.opacity = 0.6;
    comp.render(SCENES['abbey-road'], [approaching], 'low', null, true, 1, {
      width: 1280,
      height: 720,
    });
    expect(img.style.transform).toBe('scaleX(-1)');
    expect(mockRendererMethods.render).toHaveBeenCalledTimes(2);

    comp.dispose();
  });
});
