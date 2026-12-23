import { describe, expect, it } from 'vitest';
import { isValidVehicleDefinition, UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';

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
  });
});
