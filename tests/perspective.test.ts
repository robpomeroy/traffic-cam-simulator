import { describe, expect, it } from 'vitest';
import { projectRoadPoint, type RoadCameraConfig } from '../src/engine/traffic/perspective';

const ABBEY_CAM: RoadCameraConfig = {
  vpX: 0.5,
  vpY: 0.34,
  cameraHeightM: 4.2,
  focalX: 0.62,
  focalY: 0.85,
  nearZ: 2.6,
  farZ: 120,
};

describe('PerspectiveRoadCamera', () => {
  it('projects lane centrelines toward the vanishing point without crossing', () => {
    const nearLeft = projectRoadPoint(ABBEY_CAM, -1.75, 10, 1.85);
    const farLeft = projectRoadPoint(ABBEY_CAM, -1.75, 60, 1.85);
    const nearRight = projectRoadPoint(ABBEY_CAM, 1.75, 10, 1.85);
    const farRight = projectRoadPoint(ABBEY_CAM, 1.75, 60, 1.85);

    expect(nearLeft.x).toBeLessThan(farLeft.x);
    expect(farLeft.x).toBeLessThan(ABBEY_CAM.vpX);
    expect(nearRight.x).toBeGreaterThan(farRight.x);
    expect(farRight.x).toBeGreaterThan(ABBEY_CAM.vpX);
  });

  it('scales vehicle width monotonically as depth decreases', () => {
    const far = projectRoadPoint(ABBEY_CAM, -1.75, 60, 1.85);
    const mid = projectRoadPoint(ABBEY_CAM, -1.75, 20, 1.85);
    const near = projectRoadPoint(ABBEY_CAM, -1.75, 8, 1.85);

    expect(far.widthNorm).toBeLessThan(mid.widthNorm);
    expect(mid.widthNorm).toBeLessThan(near.widthNorm);
    expect(near.y).toBeGreaterThan(mid.y);
    expect(mid.y).toBeGreaterThan(far.y);
  });

  it('fades opacity smoothly near farZ and places nearZ off-screen below bottom', () => {
    const horizon = projectRoadPoint(ABBEY_CAM, -1.75, 120, 1.85);
    const bottom = projectRoadPoint(ABBEY_CAM, -1.75, 2.6, 1.85);

    expect(horizon.opacity).toBe(0);
    expect(bottom.y).toBeGreaterThan(1.5);
  });
});
