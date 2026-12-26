import { describe, expect, it } from 'vitest';
import { buildVehicleMesh, ThreeAssetPool } from '../src/engine/render/threeVehicles';
import type { VehicleDefinition } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';

describe('ThreeAssetPool & buildVehicleMesh', () => {
  it('reuses shared geometries across spawns and builds all 8 vehicle categories', () => {
    const pool = new ThreeAssetPool();
    const categories: Array<VehicleDefinition['category']> = [
      'hatchback',
      'supermini',
      'saloon',
      'suv',
      'van',
      'ev',
      'bus',
      'taxi',
      'hgv',
    ];

    const base = UK_VEHICLE_CATALOG[0];
    for (const category of categories) {
      const def: VehicleDefinition = { ...base, id: `test-${category}`, category };
      const builtA = buildVehicleMesh(def, '#dc2626', undefined, pool);
      const builtB = buildVehicleMesh(def, '#2563eb', undefined, pool);
      expect(builtA.wheels).toHaveLength(4);
      expect(builtB.wheels).toHaveLength(4);
      expect(builtA.frontPlateMesh.geometry).toBe(builtB.frontPlateMesh.geometry);
      expect(builtA.rearPlateMesh.geometry).toBe(builtB.rearPlateMesh.geometry);
    }

    pool.dispose();
  });
});
