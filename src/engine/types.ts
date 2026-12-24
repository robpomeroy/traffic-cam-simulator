import type { GeneratedPlate, PlateMixWeights } from './plate/types';
import type { RoadCameraConfig } from './traffic/perspective';

export type SceneId = 'abbey-road' | 'car-park' | 'motorway' | 'country-lane';
export type PaceLevel = 'quiet' | 'normal' | 'busy';
export type QualityTier = 'low' | 'medium' | 'high' | 'ultra';
export type DrivingSide = 'left' | 'right';
export type RenderMode = '3d' | '2.5d';

export interface PlateQuad {
  /** Normalized [0..1] coordinates relative to the sprite image bounding box */
  tl: [number, number];
  tr: [number, number];
  br: [number, number];
  bl: [number, number];
}

export interface VehicleSpriteAngle {
  src: string;
  /** Optional body-paint mask PNG (white alpha = paintable body panels) */
  paintMaskSrc?: string;
  /** Optional pixel-exact taillight glow overlay extracted from the sprite */
  brakeOverlaySrc?: string;
  width: number;
  height: number;
  plateQuad: PlateQuad;
}

export interface YawSpriteAngle extends VehicleSpriteAngle {
  /** Canonical camera yaw in degrees [0..45] (vehicle on right side of camera, inner flank visible). */
  yawDeg: number;
  /** Trimmed silhouette width multiplier relative to the 0° straight-on sprite (default 1). */
  widthScale?: number;
  /** Horizontal ground-contact anchor [0..1] inside the trimmed sprite (default 0.5). */
  anchorX?: number;
}

export interface VehicleModel3d {
  /** Safe local path to a .glb/.gltf model under /assets/models/ */
  glbSrc: string;
  /** Normalized plate centre [x, y, z] in metres relative to the scaled model */
  frontPlatePos: [number, number, number];
  rearPlatePos: [number, number, number];
  /** Optional material names to tint with vehicle paint colorHex */
  bodyMaterialNames?: string[];
  /** Optional material names whose emissiveIntensity tracks brakeIntensity */
  brakeMaterialNames?: string[];
}

export interface VehicleDefinition {
  id: string;
  makeModel: string;
  category: 'hatchback' | 'suv' | 'saloon' | 'ev' | 'supermini' | 'van' | 'taxi' | 'bus' | 'hgv';
  isElectric: boolean;
  isClassic: boolean;
  allowRecolor: boolean;
  colors: string[];
  ukWeight: number;
  /** Real-world vehicle width in metres (e.g. 1.85m for a car, 2.5m for a bus) */
  widthMetres: number;
  front: VehicleSpriteAngle;
  rear: VehicleSpriteAngle;
  /** Optional multi-yaw front sprites (e.g. 10°, 20°) for wide multi-lane scenes. */
  frontViews?: YawSpriteAngle[];
  /** Optional multi-yaw rear sprites (e.g. 10°, 20°) for wide multi-lane scenes. */
  rearViews?: YawSpriteAngle[];
  /** Optional real 3D glTF model for ThreeSceneCompositor (eliminates crabbing at all angles). */
  model3d?: VehicleModel3d;
}

export interface TrafficLane {
  id: string;
  /** 'approaching' moves from farZ -> nearZ (front plate); 'departing' moves nearZ -> farZ (rear plate) */
  direction: 'approaching' | 'departing';
  /** Lateral offset from road centreline in metres (negative = left, positive = right) */
  lateralXM: number;
  /** Base cruise speed in metres/sec */
  cruiseSpeedMps: number;
  /** Optional stop zone depth in metres (e.g. zebra crossing) */
  stopZone?: {
    depthZM: number;
    stopProbability: number;
    minWaitSec: number;
    maxWaitSec: number;
  };
  /** Whether sprite should be horizontally flipped for this lane */
  flipX: boolean;
  /** Optional allowlist of vehicle categories permitted in this lane */
  allowedCategories?: VehicleDefinition['category'][];
  /** Optional per-category weight multipliers for this lane */
  categoryWeights?: Partial<Record<VehicleDefinition['category'], number>>;
  /** Optional horizontal screen offset [normalized] to compensate for asymmetric backdrops */
  vpXOffset?: number;
  /** When true, prefer vehicles with multi-yaw sprites (frontViews & rearViews) for wide outer lanes */
  requireMultiYaw?: boolean;
}

export interface SceneDefinition {
  id: SceneId;
  name: string;
  subtitle: string;
  backdropSrc: string;
  occlusionSrc?: string;
  defaultDrivingSide: DrivingSide;
  camera: RoadCameraConfig;
  /** Optional independent camera calibration for ThreeSceneCompositor (3D Models mode) */
  camera3d?: RoadCameraConfig;
  lanes: TrafficLane[];
}

export interface ActiveVehicle {
  uid: number;
  def: VehicleDefinition;
  plate: GeneratedPlate;
  colorHex: string;
  laneId: string;
  direction: 'approaching' | 'departing';
  flipX: boolean;
  /** Depth from camera in metres */
  depthZM: number;
  /** Lateral offset in metres */
  lateralXM: number;
  /** Current speed in m/s */
  speedMps: number;
  maxSpeedMps: number;
  /** Projected normalized screen coords */
  x: number;
  y: number;
  widthNorm: number;
  opacity: number;
  /** Smooth brake light intensity [0..1] */
  brakeIntensity: number;
  waitTimer: number;
  hasStoppedAtZone: boolean;
  screenRect: { x: number; y: number; w: number; h: number };
}

export interface SimulatorSettings {
  sceneId: SceneId;
  pace: PaceLevel;
  quality: QualityTier;
  drivingSide: DrivingSide;
  simSpeed: 0.5 | 1 | 1.5;
  paused: boolean;
  /** Number plate scale multiplier for readability (1 = realistic, 1.35 = enhanced) */
  plateScale: 1 | 1.35;
  renderMode: RenderMode;
  plateWeights: PlateMixWeights;
  /** Optional procedural Web Audio traffic sound (off by default) */
  audioEnabled: boolean;
  /** Master volume for procedural traffic audio [0..1] */
  audioVolume: number;
}
