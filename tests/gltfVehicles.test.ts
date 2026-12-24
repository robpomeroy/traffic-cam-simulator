// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GltfVehicleLoader } from '../src/engine/render/gltfVehicles';
import { makeShadowTexture } from '../src/engine/render/threeVehicles';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';
import { createMockContext2d, installCanvasGetContextMock } from './helpers/mockCanvas';

describe('GltfVehicleLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('handles fleets without model3d gracefully and returns null on uncached instantiate', async () => {
    installCanvasGetContextMock(createMockContext2d());
    const loader = new GltfVehicleLoader();
    await loader.preload(UK_VEHICLE_CATALOG);
    expect(loader.hasModel(UK_VEHICLE_CATALOG[0])).toBe(false);
    const shadow = makeShadowTexture();
    expect(loader.instantiate(UK_VEHICLE_CATALOG[0], '#2563eb', shadow)).toBeNull();
    shadow.dispose();
    loader.dispose();
  });
});
