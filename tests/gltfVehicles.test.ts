// @vitest-environment happy-dom
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GltfVehicleLoader } from '../src/engine/render/gltfVehicles';
import { makeShadowTexture } from '../src/engine/render/threeVehicles';
import type { VehicleDefinition } from '../src/engine/types';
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

  it('matches token-bounded paint/brake materials, ignores detail/underbody, and disposes GPU resources', () => {
    installCanvasGetContextMock(createMockContext2d());
    const loader = new GltfVehicleLoader();
    const shadow = makeShadowTexture();

    const template = new Group();
    const bodyGeo = new BoxGeometry(2, 1.5, 4);
    const bodyTex = new Texture();
    const bodyMat = new MeshStandardMaterial({ name: 'car_body', map: bodyTex });
    const detailMat = new MeshStandardMaterial({ name: 'trim_detail' });
    const brakeMat1 = new MeshStandardMaterial({ name: 'taillight_left' });
    const brakeMat2 = new MeshStandardMaterial({ name: 'brake_right' });
    const underbodyMat = new MeshStandardMaterial({ name: 'underbody_metal' });

    const meshA = new Mesh(bodyGeo, bodyMat);
    const meshB = new Mesh(bodyGeo, [detailMat, brakeMat1, brakeMat2, underbodyMat]);
    template.add(meshA, meshB);

    const def: VehicleDefinition = {
      ...UK_VEHICLE_CATALOG[0],
      id: 'gltf-test-car',
      allowRecolor: true,
      model3d: {
        glbSrc: '/assets/models/test.glb',
        frontPlatePos: [0, 0.4, 2],
        rearPlatePos: [0, 0.5, -2],
      },
    };

    // Inject cached template directly to test instantiate() & dispose() without network/blob parsing
    (loader as unknown as { cache: Map<string, Group> }).cache.set('/assets/models/test.glb', template);
    expect(loader.hasModel(def)).toBe(true);

    const built = loader.instantiate(def, '#dc2626', shadow)!;
    expect(built).not.toBeNull();
    expect(built.paintMat).not.toBeNull();
    expect(built.brakeMats).toHaveLength(2);
    // detail/underbody must not be matched as brake or paint
    expect(built.brakeMats!.some((m) => m.name === 'trim_detail')).toBe(false);

    const geoDispose = vi.spyOn(bodyGeo, 'dispose');
    const texDispose = vi.spyOn(bodyTex, 'dispose');
    const matDispose = vi.spyOn(bodyMat, 'dispose');
    loader.dispose();
    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(texDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    shadow.dispose();
  });

  it('clearFailed() allows retrying a previously failed glbSrc', async () => {
    const loader = new GltfVehicleLoader();
    const internal = loader as unknown as {
      failed: Set<string>;
      loader: { load: (url: string, onLoad: (g: { scene: Group }) => void, onProg: undefined, onErr: () => void) => void };
    };
    let attempts = 0;
    internal.loader.load = (_url, onLoad, _onProg, onErr) => {
      attempts++;
      if (attempts === 1) onErr();
      else onLoad({ scene: new Group() });
    };
    const def: VehicleDefinition = {
      ...UK_VEHICLE_CATALOG[0],
      model3d: { glbSrc: '/assets/models/retry.glb', frontPlatePos: [0, 0.4, 2], rearPlatePos: [0, 0.5, -2] },
    };
    await loader.preload([def]);
    expect(loader.hasModel(def)).toBe(false);
    await loader.preload([def]);
    expect(attempts).toBe(1);
    loader.clearFailed();
    await loader.preload([def]);
    expect(attempts).toBe(2);
    expect(loader.hasModel(def)).toBe(true);
    loader.dispose();
  });

  it('disposes late-arriving glTF scenes if loader was disposed mid-flight', async () => {
    const loader = new GltfVehicleLoader();
    const internal = loader as unknown as {
      loader: { load: (url: string, onLoad: (g: { scene: Group }) => void) => void };
    };
    let resolveLoad: ((g: { scene: Group }) => void) | null = null;
    internal.loader.load = (_url, onLoad) => {
      resolveLoad = onLoad;
    };
    const def: VehicleDefinition = {
      ...UK_VEHICLE_CATALOG[0],
      model3d: { glbSrc: '/assets/models/late.glb', frontPlatePos: [0, 0.4, 2], rearPlatePos: [0, 0.5, -2] },
    };
    const preloadPromise = loader.preload([def]);
    loader.dispose();

    const lateScene = new Group();
    const geo = new BoxGeometry(1, 1, 1);
    const mat = new MeshStandardMaterial();
    lateScene.add(new Mesh(geo, mat));
    const geoDispose = vi.spyOn(geo, 'dispose');
    const matDispose = vi.spyOn(mat, 'dispose');

    resolveLoad!({ scene: lateScene });
    await preloadPromise;

    expect(loader.hasModel(def)).toBe(false);
    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
  });
});
