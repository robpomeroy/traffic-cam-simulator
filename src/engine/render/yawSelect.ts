import type { RoadCameraConfig } from '../traffic/perspective';
import type { VehicleDefinition, YawSpriteAngle } from '../types';

export interface SelectedSpriteView {
  angle: YawSpriteAngle;
  flipX: boolean;
  cacheKeySuffix: string;
}

/**
 * Computes a constant foreground reference depth (in metres) for a scene camera
 * (corresponding to ground contact at screen y = 0.76). Using this fixed depth
 * keeps each vehicle locked to one consistent yaw sprite for its entire straight
 * path, avoiding jerky mid-path sprite swaps as depthZM changes.
 */
export function computeLaneReferenceDepth(cam: RoadCameraConfig): number {
  return Math.max(1.5, (cam.cameraHeightM * cam.focalY) / Math.max(0.15, 0.76 - cam.vpY));
}

/**
 * Selects the closest matching yaw sprite bucket (e.g. 0°, 10°, 20°) for a vehicle's
 * 3D horizontal viewing angle relative to the camera centreline.
 *
 * Canonical multi-yaw sprites are authored with the vehicle on the right side of the
 * camera (`lateralXM > 0`, inner/left screen flank visible). For left-side lanes
 * (`lateralXM < 0`), non-zero yaw sprites are mirrored horizontally (`flipX = true`).
 */
export function selectSpriteView(
  def: VehicleDefinition,
  direction: 'approaching' | 'departing',
  lateralXM: number,
  depthZM: number,
  fallbackFlipX: boolean
): SelectedSpriteView {
  const signedDeg = (Math.atan2(lateralXM, Math.max(1.5, depthZM)) * 180) / Math.PI;
  const absDeg = Math.abs(signedDeg);

  const baseAngle = direction === 'approaching' ? def.front : def.rear;
  const baseCandidate: YawSpriteAngle = {
    ...baseAngle,
    yawDeg: 0,
    widthScale: 1,
  };

  const extras = direction === 'approaching' ? def.frontViews : def.rearViews;
  let best = baseCandidate;

  // Keep slight viewing angles (< 7°) on the straight-on 0° sprite so 2-lane scenes
  // (Abbey Road ~5.8°, Car Park ~5.3°, Country Lane ~5.4°) and Motorway lane 1 don't
  // snap prematurely to the 10° yaw sprite and widen heavy vehicles.
  if (absDeg >= 7.0 && extras && extras.length > 0) {
    let bestDiff = Math.abs(absDeg - 0);
    for (const candidate of extras) {
      const diff = Math.abs(absDeg - candidate.yawDeg);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = candidate;
      }
    }
  }

  const flipX = best.yawDeg === 0 ? fallbackFlipX : signedDeg < 0;
  return {
    angle: best,
    flipX,
    cacheKeySuffix: `${direction}:${best.yawDeg}`,
  };
}
