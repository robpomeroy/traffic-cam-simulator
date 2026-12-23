import { describe, expect, it, vi } from 'vitest';
import { PlateCanvasPool } from '../src/engine/plate/platePool';
import { generatePlate } from '../src/engine/plate/generator';
import type { ActiveVehicle } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';

function makeMockCanvas() {
  const ctx = {
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fillText: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    measureText: vi.fn(() => ({
      width: 220,
      actualBoundingBoxAscent: 50,
      actualBoundingBoxDescent: 2,
    })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'alphabetic',
  };
  return { width: 0, height: 0, getContext: vi.fn(() => ctx) };
}

function makeVehicle(uid: number, direction: 'approaching' | 'departing'): ActiveVehicle {
  return {
    uid,
    def: UK_VEHICLE_CATALOG[0],
    plate: generatePlate({ forceFormat: 'gb-current' }),
    colorHex: '#cbd5e1',
    laneId: 'lane-1',
    direction,
    flipX: false,
    depthZM: 20,
    lateralXM: 1.5,
    speedMps: 8,
    maxSpeedMps: 8,
    x: 0.5,
    y: 0.5,
    widthNorm: 0.1,
    opacity: 1,
    brakeIntensity: 0,
    waitTimer: 0,
    hasStoppedAtZone: false,
    screenRect: { x: 0, y: 0, w: 0, h: 0 },
  };
}

describe('PlateCanvasPool', () => {
  it('lazily renders once, recycles pruned canvases, and zeroes on dispose', () => {
    const createElement = vi.fn(() => makeMockCanvas());
    vi.stubGlobal('document', { createElement });

    const pool = new PlateCanvasPool(1);
    const v1 = makeVehicle(1, 'approaching');
    const v2 = makeVehicle(2, 'departing');
    const v3 = makeVehicle(3, 'approaching');

    const c1a = pool.getOrRender(v1);
    const c1b = pool.getOrRender(v1);
    expect(c1a).toBe(c1b);
    expect(createElement).toHaveBeenCalledTimes(1);

    pool.getOrRender(v2);
    expect(pool.activeCount).toBe(2);

    // Prune both -> only 1 kept in free pool (maxFree=1), other zeroed
    pool.prune(new Set());
    expect(pool.activeCount).toBe(0);
    expect(pool.freeCount).toBe(1);

    // Next vehicle reuses the pooled canvas without allocating a new one
    pool.getOrRender(v3);
    expect(createElement).toHaveBeenCalledTimes(2);

    pool.dispose();
    expect(pool.activeCount).toBe(0);
    expect(pool.freeCount).toBe(0);
    vi.unstubAllGlobals();
  });
});
