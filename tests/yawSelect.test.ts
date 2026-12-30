import { describe, expect, it } from 'vitest';
import { computeLaneReferenceDepth, selectSpriteView } from '../src/engine/render/yawSelect';
import { SCENES } from '../src/engine/traffic/scenes';
import type { VehicleDefinition } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';

const base = UK_VEHICLE_CATALOG[0];

const multiYawVehicle: VehicleDefinition = {
  ...base,
  id: 'yaw-test-car',
  frontViews: [
    { ...base.front, src: '/assets/vehicles/yaw-front-10.webp', yawDeg: 10, widthScale: 1.35 },
    { ...base.front, src: '/assets/vehicles/yaw-front-20.webp', yawDeg: 20, widthScale: 1.72 },
  ],
  rearViews: [
    { ...base.rear, src: '/assets/vehicles/yaw-rear-10.webp', yawDeg: 10, widthScale: 1.35 },
    { ...base.rear, src: '/assets/vehicles/yaw-rear-20.webp', yawDeg: 20, widthScale: 1.72 },
  ],
};

describe('selectSpriteView', () => {
  it('falls back to straight-on 0° sprite for 2-sprite vehicles', () => {
    const view = selectSpriteView(base, 'approaching', 10, 20, true);
    expect(view.angle.yawDeg).toBe(0);
    expect(view.angle.src).toBe(base.front.src);
    expect(view.flipX).toBe(true);
    expect(view.cacheKeySuffix).toBe('approaching:0');
  });

  it('selects 0°, 10°, and 20° buckets by viewing angle magnitude', () => {
    // ~2.9° -> 0°
    expect(selectSpriteView(multiYawVehicle, 'approaching', 1.5, 30, false).angle.yawDeg).toBe(0);
    // ~5.8° (e.g. Abbey Road departing lane) stays on 0° because cutoff is 7.0°
    const abbeyRefDepth = computeLaneReferenceDepth(SCENES['abbey-road'].camera);
    expect(selectSpriteView(multiYawVehicle, 'departing', -1.45, abbeyRefDepth, false).angle.yawDeg).toBe(0);
    // ~10.2° -> 10°
    const mid = selectSpriteView(multiYawVehicle, 'approaching', 5.4, 30, false);
    expect(mid.angle.yawDeg).toBe(10);
    expect(mid.flipX).toBe(false);
    expect(mid.angle.widthScale).toBe(1.35);
    // ~20.6° -> 20°
    const outer = selectSpriteView(multiYawVehicle, 'departing', 11.2, 30, false);
    expect(outer.angle.yawDeg).toBe(20);
    expect(outer.flipX).toBe(false);
    expect(outer.cacheKeySuffix).toBe('departing:20');
  });

  it('mirrors canonical right-lane yaw sprites when vehicle is on the left side (lateralXM < 0)', () => {
    const leftOuter = selectSpriteView(multiYawVehicle, 'departing', -11.2, 30, false);
    expect(leftOuter.angle.yawDeg).toBe(20);
    expect(leftOuter.flipX).toBe(true);
    expect(leftOuter.angle.widthScale).toBe(1.72);
  });

  it('computeLaneReferenceDepth locks each motorway lane to a constant yaw throughout its path', () => {
    const refDepth = computeLaneReferenceDepth(SCENES.motorway.camera);
    const lane2 = selectSpriteView(multiYawVehicle, 'departing', -7.47, refDepth, false);
    const lane3 = selectSpriteView(multiYawVehicle, 'departing', -11.12, refDepth, false);
    expect(lane2.angle.yawDeg).toBe(10);
    expect(lane2.flipX).toBe(true);
    expect(lane3.angle.yawDeg).toBe(20);
    expect(lane3.flipX).toBe(true);
  });
});
