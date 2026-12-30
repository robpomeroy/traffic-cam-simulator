import { describe, expect, it } from 'vitest';
import { DEFAULT_UK_PLATE_WEIGHTS } from '../src/engine/plate/generator';
import { SCENES } from '../src/engine/traffic/scenes';
import { TrafficSimulation } from '../src/engine/traffic/simulation';
import type { SimulatorSettings } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';

const BASE_SETTINGS: SimulatorSettings = {
  sceneId: 'abbey-road',
  pace: 'busy',
  quality: 'high',
  drivingSide: 'left',
  simSpeed: 1,
  paused: false,
  plateScale: 1,
  renderMode: '3d',
  plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS },
  audioEnabled: false,
  audioVolume: 0.5,
};

describe('TrafficSimulation — Deadlock & Flow Regression', () => {
  it('keeps Abbey Road traffic flowing for 60 simulated seconds without freezing', () => {
    const sim = new TrafficSimulation(SCENES['abbey-road'], UK_VEHICLE_CATALOG, BASE_SETTINGS);
    const seenUids = new Set<number>();

    // Step 60 seconds at 30 Hz
    for (let i = 0; i < 60 * 30; i++) {
      sim.step(1 / 30);
      for (const v of sim.vehicles) {
        seenUids.add(v.uid);
      }
    }

    // Many vehicles should have spawned AND exited cleanly (not frozen in a single queue)
    expect(seenUids.size).toBeGreaterThan(18);
    expect(seenUids.size - sim.vehicles.length).toBeGreaterThan(10);
    expect(sim.vehicles.length).toBeGreaterThan(0);
    expect(sim.vehicles.length).toBeLessThan(36);

    // At least one vehicle should be actively moving
    const movingCount = sim.vehicles.filter((v) => v.speedMps > 1.0).length;
    expect(movingCount).toBeGreaterThan(0);
  });

  it('keeps Car Park traffic flowing for 60 simulated seconds without freezing', () => {
    const sim = new TrafficSimulation(
      SCENES['car-park'],
      UK_VEHICLE_CATALOG,
      { ...BASE_SETTINGS, sceneId: 'car-park' }
    );
    const seenUids = new Set<number>();

    for (let i = 0; i < 60 * 30; i++) {
      sim.step(1 / 30);
      for (const v of sim.vehicles) {
        seenUids.add(v.uid);
      }
    }

    expect(seenUids.size).toBeGreaterThan(14);
    expect(sim.vehicles.length).toBeGreaterThan(0);
  });

  it('refreshes vehicle lateral positions immediately when settings change while paused', () => {
    const sim = new TrafficSimulation(SCENES['abbey-road'], UK_VEHICLE_CATALOG, {
      ...BASE_SETTINGS,
      paused: true,
    });
    const v = sim.spawnInLane(SCENES['abbey-road'].lanes[0], 20);
    expect(v).not.toBeNull();
    const initialLateral = v!.lateralXM;
    const initialX = v!.x;

    sim.updateSettings({ ...BASE_SETTINGS, paused: true, drivingSide: 'right' });

    expect(v!.lateralXM).toBeCloseTo(-initialLateral, 5);
    expect(v!.x).not.toBeCloseTo(initialX, 3);
    expect(v!.flipX).toBe(true);
  });

  it('keeps 6-lane Motorway flowing and enforces lane allowedCategories', () => {
    const fleet = [
      ...UK_VEHICLE_CATALOG,
      { ...UK_VEHICLE_CATALOG[0], id: 'test-hgv', category: 'hgv' as const, widthMetres: 2.55, ukWeight: 100 },
    ];
    const sim = new TrafficSimulation(SCENES.motorway, fleet, {
      ...BASE_SETTINGS,
      sceneId: 'motorway',
      renderMode: '2.5d',
    });

    const fastLane = SCENES.motorway.lanes[0];
    for (let i = 0; i < 10; i++) {
      sim.vehicles = [];
      const spawned = sim.spawnInLane(fastLane, 40);
      expect(spawned).not.toBeNull();
      expect(fastLane.allowedCategories).toContain(spawned!.def.category);
    }

    sim.vehicles = [];
    const seen = new Set<number>();
    for (let i = 0; i < 30 * 30; i++) {
      sim.step(1 / 30);
      for (const v of sim.vehicles) seen.add(v.uid);
    }
    expect(seen.size).toBeGreaterThan(20);
  });

  it('keeps heavy-vehicle categories eligible on preferMultiYawWithinCategory lanes', () => {
    const yawCar = {
      ...UK_VEHICLE_CATALOG[0],
      id: 'yaw-car',
      category: 'hatchback' as const,
      ukWeight: 10,
      frontViews: [{ ...UK_VEHICLE_CATALOG[0].front, yawDeg: 20, widthScale: 1.3 }],
      rearViews: [{ ...UK_VEHICLE_CATALOG[0].rear, yawDeg: 20, widthScale: 1.3 }],
    };
    const hgvOnly = {
      ...UK_VEHICLE_CATALOG[0],
      id: 'test-hgv',
      category: 'hgv' as const,
      widthMetres: 2.55,
      ukWeight: 1000,
    };
    const sim = new TrafficSimulation(SCENES.motorway, [yawCar, hgvOnly], {
      ...BASE_SETTINGS,
      sceneId: 'motorway',
      renderMode: '2.5d',
    });

    const outerLane = SCENES.motorway.lanes.find((l) => l.preferMultiYawWithinCategory)!;
    let sawHgv = false;
    for (let i = 0; i < 20; i++) {
      sim.vehicles = [];
      const spawned = sim.spawnInLane(outerLane, 40);
      if (spawned?.def.category === 'hgv') {
        sawHgv = true;
        break;
      }
    }
    expect(sawHgv).toBe(true);
  });

  it('spawns starter vehicles comfortably before stop zones in setScene()', () => {
    const sim = new TrafficSimulation(SCENES.motorway, UK_VEHICLE_CATALOG, {
      ...BASE_SETTINGS,
      sceneId: 'motorway',
    });
    sim.setScene(SCENES['abbey-road']);
    expect(sim.vehicles[0].depthZM).toBeGreaterThanOrEqual(30);
    sim.setScene(SCENES.motorway);
    expect(sim.vehicles[0].depthZM).toBe(SCENES.motorway.camera3d!.nearZ + 20);

    // Departing lane with stopZone spawns before (less than) its stopZone depth
    const depScene = {
      ...SCENES['abbey-road'],
      lanes: [
        {
          id: 'dep-stop',
          direction: 'departing' as const,
          lateralXM: -1.5,
          cruiseSpeedMps: 8,
          flipX: false,
          stopZone: { depthZM: 28, stopProbability: 1, minWaitSec: 1, maxWaitSec: 2 },
        },
      ],
    };
    sim.setScene(depScene);
    expect(sim.vehicles[0].depthZM).toBeLessThanOrEqual(16);

    // Motorway approaching starter lanes stay well past nearZ in both 2.5d and 3d modes
    for (const mode of ['2.5d', '3d'] as const) {
      const mwSim = new TrafficSimulation(SCENES.motorway, UK_VEHICLE_CATALOG, {
        ...BASE_SETTINGS,
        sceneId: 'motorway',
        renderMode: mode,
      });
      mwSim.spawnStarterVehicles(true);
      const nearZ = (mode === '3d' ? SCENES.motorway.camera3d! : SCENES.motorway.camera).nearZ;
      expect(mwSim.vehicles).toHaveLength(2);
      for (const v of mwSim.vehicles) {
        expect(v.depthZM).toBeGreaterThanOrEqual(nearZ + 20);
      }
    }
  });

  it('excludes HGVs from narrow scenes and buses from car park / country lane', () => {
    for (const lane of SCENES['abbey-road'].lanes) {
      expect(lane.allowedCategories).toBeDefined();
      expect(lane.allowedCategories).not.toContain('hgv');
    }
    for (const lane of SCENES['car-park'].lanes) {
      expect(lane.allowedCategories).toBeDefined();
      expect(lane.allowedCategories).not.toContain('hgv');
      expect(lane.allowedCategories).not.toContain('bus');
    }
    for (const lane of SCENES['country-lane'].lanes) {
      expect(lane.allowedCategories).toBeDefined();
      expect(lane.allowedCategories).not.toContain('hgv');
      expect(lane.allowedCategories).not.toContain('bus');
    }
  });
});
