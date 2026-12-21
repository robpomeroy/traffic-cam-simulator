import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyCameraConfig } from '../src/engine/render/threeCompositor';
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

  it('preserves square pixels in 3D camera projection across viewport aspects', () => {
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 220);
    const viewports: Array<[number, number]> = [
      [1920, 1080], // 16:9 desktop
      [1024, 1366], // portrait iPad
      [2560, 1080], // ultrawide
    ];

    for (const [w, h] of viewports) {
      const aspect = w / h;
      applyCameraConfig(camera, ABBEY_CAM, w, h);
      const { elements } = camera.projectionMatrix;
      expect(elements[0] * aspect).toBeCloseTo(elements[5], 5);
    }
  });

  it('mirrors principal point X when driving side is flipped and aligns ultrawide horizon', () => {
    const offCenterCam: RoadCameraConfig = { ...ABBEY_CAM, vpX: 0.52, vpY: 0.2 };
    const camNormal = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 220);
    const camFlipped = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 220);
    applyCameraConfig(camNormal, offCenterCam, 1920, 1080, false);
    applyCameraConfig(camFlipped, offCenterCam, 1920, 1080, true);
    expect(camFlipped.projectionMatrix.elements[8]).toBeCloseTo(
      -camNormal.projectionMatrix.elements[8],
      5
    );

    // Ultrawide viewport: horizon should match cover-cropped backdrop vpY
    const ultrawide = new THREE.PerspectiveCamera(45, 2560 / 1080, 0.5, 220);
    applyCameraConfig(ultrawide, ABBEY_CAM, 2560, 1080, false);
    ultrawide.updateMatrixWorld();
    const farPoint = new THREE.Vector3(0, ABBEY_CAM.cameraHeightM, -10000).project(ultrawide);
    const projectedY = (1 - farPoint.y) * 0.5;
    const expectedVpY = 0.5 + (ABBEY_CAM.vpY - 0.5) * ((2560 / 1080) / (16 / 9));
    expect(projectedY).toBeCloseTo(expectedVpY, 3);
  });
});
