export interface RoadCameraConfig {
  /** Vanishing point X in normalized [0..1] backdrop coordinates */
  vpX: number;
  /** Vanishing point Y in normalized [0..1] backdrop coordinates */
  vpY: number;
  /** Camera height above road plane in metres */
  cameraHeightM: number;
  /** Horizontal focal factor (normalized width units per radian) */
  focalX: number;
  /** Vertical focal factor (normalized height units per radian) */
  focalY: number;
  /** Nearest Z distance in metres (below bottom of frame) */
  nearZ: number;
  /** Farthest Z distance in metres (near vanishing point) */
  farZ: number;
  /** Optional vehicle width readability multiplier (e.g. 1.22 on wide multi-lane motorways) */
  vehicleScaleBoost?: number;
}

export interface ProjectedPoint {
  /** Normalized screen X [0..1] */
  x: number;
  /** Normalized screen Y [0..1] (ground contact point) */
  y: number;
  /** Normalized vehicle width on screen (fraction of backdrop width) */
  widthNorm: number;
  /** Atmospheric distance opacity [0..1] for smooth horizon entry/exit */
  opacity: number;
}

/**
 * Projects a 3D world position on the road plane (X = lateral metres from centreline,
 * Z = depth metres from camera) into normalized [0..1] backdrop coordinates.
 */
export function projectRoadPoint(
  cam: RoadCameraConfig,
  lateralXM: number,
  depthZM: number,
  vehicleWidthM: number
): ProjectedPoint {
  const z = Math.max(1.5, depthZM);
  const x = cam.vpX + (lateralXM * cam.focalX) / z;
  const y = cam.vpY + (cam.cameraHeightM * cam.focalY) / z;
  const boost = cam.vehicleScaleBoost ?? 1;
  const widthNorm = (vehicleWidthM * boost * cam.focalX) / z;

  // Smooth fade-in/out near the far horizon so vehicles never pop in
  const fadeStart = cam.farZ * 0.85;
  let opacity = 1;
  if (z > fadeStart) {
    opacity = Math.max(0, Math.min(1, 1 - (z - fadeStart) / (cam.farZ - fadeStart)));
  }

  return { x, y, widthNorm, opacity };
}
