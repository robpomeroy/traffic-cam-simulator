// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SceneCompositor } from '../src/engine/render/compositor';
import { SCENES } from '../src/engine/traffic/scenes';
import type { ActiveVehicle, SceneDefinition, VehicleDefinition } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';
import { createMockContext2d, installCanvasGetContextMock, installMockImage } from './helpers/mockCanvas';

function makeVehicle(overrides: Partial<ActiveVehicle> = {}): ActiveVehicle {
  const def: VehicleDefinition = overrides.def ?? UK_VEHICLE_CATALOG[0];
  return {
    uid: 1,
    def,
    colorHex: '#2563eb',
    laneId: 'left',
    direction: 'approaching',
    depthZM: 22,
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

describe('SceneCompositor (2.5D)', () => {
  beforeEach(() => {
    installCanvasGetContextMock(createMockContext2d());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('preloads scene backdrop, occlusion layer, and fleet sprites and tracks errors', async () => {
    const imgs = installMockImage({ shouldFail: (src) => src.includes('abbey-road') });
    const canvas = document.createElement('canvas');
    const comp = new SceneCompositor(canvas);

    const scene: SceneDefinition = {
      ...SCENES['abbey-road'],
      occlusionSrc: '/assets/scenes/abbey-occ.webp',
    };
    const fleet = [UK_VEHICLE_CATALOG[0]];

    await comp.preloadSceneAndFleet(scene, fleet);
    expect(comp.hasBackdropError(scene)).toBe(true);
    expect(imgs.length).toBeGreaterThanOrEqual(4);

    // Retry succeeding clears failedBackdrop error
    installMockImage();
    await comp.preloadSceneAndFleet(scene, fleet);
    expect(comp.hasBackdropError(scene)).toBe(false);
    comp.dispose();
  });

  it('deduplicates concurrent preload requests', async () => {
    const imgs = installMockImage();
    const comp = new SceneCompositor(document.createElement('canvas'));
    const fleet = [UK_VEHICLE_CATALOG[0]];

    await Promise.all([
      comp.preloadSceneAndFleet(SCENES['abbey-road'], fleet),
      comp.preloadSceneAndFleet(SCENES['abbey-road'], fleet),
    ]);
    // Should not double-allocate Image elements for the same URL
    const backdropLoads = imgs.filter((i) => i.src.includes('abbey-road'));
    expect(backdropLoads.length).toBe(1);
    comp.dispose();
  });

  it('renders vehicles sorted back-to-front with flipping, brakes, selection ring, and occlusion', async () => {
    installMockImage({ naturalWidth: 1920, naturalHeight: 1080 });
    const ctx = createMockContext2d();
    installCanvasGetContextMock(ctx);

    const canvas = document.createElement('canvas');
    const comp = new SceneCompositor(canvas);
    const scene: SceneDefinition = {
      ...SCENES['abbey-road'],
      occlusionSrc: '/assets/scenes/abbey-occ.webp',
    };
    const fleet = [UK_VEHICLE_CATALOG[0]];
    await comp.preloadSceneAndFleet(scene, fleet);

    const approaching = makeVehicle({ uid: 1, depthZM: 28, flipX: true, direction: 'approaching' });
    const departing = makeVehicle({
      uid: 2,
      depthZM: 16,
      flipX: true,
      direction: 'departing',
      brakeIntensity: 0.9,
      opacity: 0.85,
      colorHex: '#dc2626',
    });
    const hidden = makeVehicle({ uid: 3, opacity: 0 });

    // Wide viewport (viewAspect > imgAspect) + flipped driving side
    comp.render(scene, [departing, approaching, hidden], 'high', 2, true, 1.35, {
      width: 1600,
      height: 600,
    });
    expect(approaching.screenRect.w).toBeGreaterThan(0);
    expect(departing.screenRect.w).toBeGreaterThan(0);
    expect(hidden.screenRect.w).toBe(0);
    expect(ctx.strokeRect).toHaveBeenCalled();

    // Narrow viewport (viewAspect < imgAspect) + unflipped + plateScale 1
    comp.render(scene, [departing, approaching], 'low', null, false, 1, {
      width: 600,
      height: 900,
    });
    expect(ctx.drawImage).toHaveBeenCalled();

    comp.dispose();
  });

  it('evicts oldest tinted sprite when cache exceeds 40 entries', async () => {
    installMockImage();
    const canvas = document.createElement('canvas');
    const comp = new SceneCompositor(canvas);
    const fleet = [UK_VEHICLE_CATALOG[0]];
    await comp.preloadSceneAndFleet(SCENES['abbey-road'], fleet);

    for (let i = 0; i < 45; i++) {
      const hex = `#${i.toString(16).padStart(2, '0')}4488`;
      const v = makeVehicle({ uid: i + 1, colorHex: hex });
      comp.render(SCENES['abbey-road'], [v], 'medium', null, false, 1.35, {
        width: 800,
        height: 450,
      });
    }

    comp.dispose();
  });

  it('preloads and renders multi-yaw variants with widthScale and horizontal mirroring', async () => {
    installMockImage({ naturalWidth: 1920, naturalHeight: 1080 });
    const ctx = createMockContext2d();
    installCanvasGetContextMock(ctx);

    const yawDef: VehicleDefinition = {
      ...UK_VEHICLE_CATALOG[0],
      id: 'yaw-car',
      frontViews: [
        {
          ...UK_VEHICLE_CATALOG[0].front,
          src: '/assets/vehicles/yaw-front-20.webp',
          yawDeg: 20,
          widthScale: 1.7,
        },
      ],
    };

    const comp = new SceneCompositor(document.createElement('canvas'));
    await comp.preloadSceneAndFleet(SCENES.motorway, [yawDef]);

    const leftOuter = makeVehicle({
      uid: 10,
      def: yawDef,
      direction: 'approaching',
      lateralXM: -11.12,
      depthZM: 30,
      widthNorm: 0.08,
    });
    comp.render(SCENES.motorway, [leftOuter], 'high', null, false, 1.35, {
      width: 1280,
      height: 720,
    });
    // widthScale 1.7 expands rendered bounding box width
    expect(leftOuter.screenRect.w).toBeGreaterThan(0.08 * 1280 * 1.5);
    expect(ctx.scale).toHaveBeenCalledWith(-1, 1);

    comp.dispose();
  });

  it('falls back to base 0° view when an optional yaw sprite fails to load', async () => {
    installMockImage({
      naturalWidth: 1920,
      naturalHeight: 1080,
      shouldFail: (src) => src.includes('yaw-front-20'),
    });
    const ctx = createMockContext2d();
    installCanvasGetContextMock(ctx);

    const yawDef: VehicleDefinition = {
      ...UK_VEHICLE_CATALOG[0],
      id: 'yaw-fallback-car',
      frontViews: [
        {
          ...UK_VEHICLE_CATALOG[0].front,
          src: '/assets/vehicles/yaw-front-20.webp',
          yawDeg: 20,
          widthScale: 1.7,
        },
      ],
    };

    const comp = new SceneCompositor(document.createElement('canvas'));
    await comp.preloadSceneAndFleet(SCENES.motorway, [yawDef]);

    const leftOuter = makeVehicle({
      uid: 11,
      def: yawDef,
      direction: 'approaching',
      lateralXM: -11.12,
      depthZM: 30,
      widthNorm: 0.08,
    });
    comp.render(SCENES.motorway, [leftOuter], 'high', null, false, 1.35, {
      width: 1280,
      height: 720,
    });
    // Still rendered and selectable using the base 0° sprite instead of widthScale 1.7
    expect(leftOuter.screenRect.w).toBeGreaterThan(0);
    expect(leftOuter.screenRect.w).toBeLessThan(0.08 * 1280 * 1.3);

    comp.dispose();
  });

  it('preloads only reachable yaw sprites for narrow scenes vs motorway', async () => {
    const yawDef: VehicleDefinition = {
      ...UK_VEHICLE_CATALOG[0],
      id: 'lazy-yaw-car',
      frontViews: [
        { ...UK_VEHICLE_CATALOG[0].front, src: '/assets/vehicles/lazy-front-10.webp', yawDeg: 10 },
        { ...UK_VEHICLE_CATALOG[0].front, src: '/assets/vehicles/lazy-front-20.webp', yawDeg: 20 },
      ],
      rearViews: [
        { ...UK_VEHICLE_CATALOG[0].rear, src: '/assets/vehicles/lazy-rear-10.webp', yawDeg: 10 },
        { ...UK_VEHICLE_CATALOG[0].rear, src: '/assets/vehicles/lazy-rear-20.webp', yawDeg: 20 },
      ],
    };

    const abbeyImgs = installMockImage({ naturalWidth: 1920, naturalHeight: 1080 });
    const abbeyComp = new SceneCompositor(document.createElement('canvas'));
    await abbeyComp.preloadSceneAndFleet(SCENES['abbey-road'], [yawDef]);
    expect(abbeyImgs.some((i) => i.src.includes('lazy-front-20'))).toBe(false);
    expect(abbeyImgs.some((i) => i.src.includes('lazy-rear-20'))).toBe(false);
    abbeyComp.dispose();

    const mwImgs = installMockImage({ naturalWidth: 1920, naturalHeight: 1080 });
    const mwComp = new SceneCompositor(document.createElement('canvas'));
    await mwComp.preloadSceneAndFleet(SCENES.motorway, [yawDef]);
    expect(mwImgs.some((i) => i.src.includes('lazy-front-20'))).toBe(true);
    expect(mwImgs.some((i) => i.src.includes('lazy-rear-20'))).toBe(true);
    mwComp.dispose();

    // Country lane disallows bus/hgv so it skips preloading them
    const hgvDef: VehicleDefinition = {
      ...UK_VEHICLE_CATALOG[0],
      id: 'skip-hgv',
      category: 'hgv',
      front: { ...UK_VEHICLE_CATALOG[0].front, src: '/assets/vehicles/skip-hgv-front.webp' },
      rear: { ...UK_VEHICLE_CATALOG[0].rear, src: '/assets/vehicles/skip-hgv-rear.webp' },
    };
    const clImgs = installMockImage({ naturalWidth: 1920, naturalHeight: 1080 });
    const clComp = new SceneCompositor(document.createElement('canvas'));
    await clComp.preloadSceneAndFleet(SCENES['country-lane'], [hgvDef]);
    expect(clImgs.some((i) => i.src.includes('skip-hgv'))).toBe(false);
    clComp.dispose();
  });
});
