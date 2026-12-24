import { describe, expect, it, vi } from 'vitest';
import {
  isValidVehicleDefinition,
  loadExtendedFleet,
  UK_VEHICLE_CATALOG,
} from '../src/engine/vehicles/catalog';

describe('isValidVehicleDefinition', () => {
  const validSample = UK_VEHICLE_CATALOG[0];

  it('accepts all built-in catalog definitions', () => {
    for (const def of UK_VEHICLE_CATALOG) {
      expect(isValidVehicleDefinition(def)).toBe(true);
    }
  });

  it('rejects external URLs, protocol-relative URLs, and path traversal', () => {
    expect(
      isValidVehicleDefinition({
        ...validSample,
        front: { ...validSample.front, src: 'https://evil.example/car.webp' },
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        front: { ...validSample.front, src: '//evil.example/car.webp' },
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        rear: { ...validSample.rear, src: '/assets/vehicles/../secret.webp' },
      })
    ).toBe(false);
  });

  it('rejects malformed fields, bad hex colours, and non-positive dimensions', () => {
    expect(isValidVehicleDefinition(null)).toBe(false);
    expect(isValidVehicleDefinition({ ...validSample, id: 'bad id!' })).toBe(false);
    expect(isValidVehicleDefinition({ ...validSample, colors: ['red'] })).toBe(false);
    expect(isValidVehicleDefinition({ ...validSample, widthMetres: 0 })).toBe(false);
    expect(isValidVehicleDefinition({ ...validSample, ukWeight: -1 })).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        front: { ...validSample.front, plateQuad: { tl: [0, 0] } },
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        front: {
          ...validSample.front,
          plateQuad: { tl: [10, 10], tr: [0.6, 0.5], br: [0.6, 0.6], bl: [0.4, 0.6] },
        },
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        rear: {
          ...validSample.rear,
          plateQuad: { tl: [-0.1, 0.5], tr: [0.6, 0.5], br: [0.6, 0.6], bl: [0.4, 0.6] },
        },
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        frontViews: [
          { ...validSample.front, yawDeg: 10, widthScale: 1.35, anchorX: 0.45 },
        ],
      })
    ).toBe(true);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        frontViews: [
          { ...validSample.front, yawDeg: 90 },
        ],
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        rearViews: [
          { ...validSample.rear, yawDeg: 10, widthScale: 0 },
        ],
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        rearViews: [
          { ...validSample.rear, yawDeg: 10, anchorX: 1.5 },
        ],
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        model3d: {
          glbSrc: '/assets/models/fiesta.glb',
          frontPlatePos: [0, 0.45, 2.0],
          rearPlatePos: [0, 0.55, -2.0],
          bodyMaterialNames: ['CarPaint'],
        },
      })
    ).toBe(true);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        model3d: {
          glbSrc: 'https://evil.example/car.glb',
          frontPlatePos: [0, 0.45, 2.0],
          rearPlatePos: [0, 0.55, -2.0],
        },
      })
    ).toBe(false);
    expect(
      isValidVehicleDefinition({
        ...validSample,
        model3d: {
          glbSrc: '/assets/models/fiesta.glb',
          frontPlatePos: [0, 0.45],
          rearPlatePos: [0, 0.55, -2.0],
        },
      })
    ).toBe(false);
  });

  it('loadExtendedFleet merges only valid entries and falls back on fetch failure', async () => {
    const validExtra = { ...validSample, id: 'custom-hatch', makeModel: 'Custom Hatch' };
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => [validExtra, { id: 'broken' }],
    });
    vi.stubGlobal('fetch', fetchMock);
    const merged = await loadExtendedFleet();
    expect(merged.some((v) => v.id === 'custom-hatch')).toBe(true);
    expect(merged.some((v) => v.id === 'broken')).toBe(false);

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const fallback = await loadExtendedFleet();
    expect(fallback).toEqual(UK_VEHICLE_CATALOG);
    vi.unstubAllGlobals();
  });
});
