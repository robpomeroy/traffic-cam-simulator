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
});
