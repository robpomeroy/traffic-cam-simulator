import { generatePlate } from '../plate/generator';
import type {
  ActiveVehicle,
  PaceLevel,
  SceneDefinition,
  SimulatorSettings,
  TrafficLane,
  VehicleDefinition,
} from '../types';
import { projectRoadPoint, type RoadCameraConfig } from './perspective';

const PACE_SPAWN_INTERVAL: Record<PaceLevel, [number, number]> = {
  quiet: [4.8, 8.5],
  normal: [2.4, 4.6],
  busy: [1.3, 2.6],
};

function pickWeightedVehicle(
  fleet: VehicleDefinition[],
  lane?: TrafficLane
): VehicleDefinition {
  const candidates =
    lane?.allowedCategories && lane.allowedCategories.length > 0
      ? fleet.filter((v) => lane.allowedCategories!.includes(v.category))
      : fleet;
  const pool = candidates.length > 0 ? candidates : fleet;
  const weightOf = (v: VehicleDefinition): number => {
    const mult = lane?.categoryWeights?.[v.category] ?? 1;
    return Math.max(0, v.ukWeight * mult);
  };
  const total = pool.reduce((sum, v) => sum + weightOf(v), 0);
  let chosen = pool[0];
  if (total > 0) {
    let r = Math.random() * total;
    for (const v of pool) {
      r -= weightOf(v);
      if (r <= 0) {
        chosen = v;
        break;
      }
    }
  }
  // Prefer multi-yaw sprites within the chosen category so heavy vehicles (HGV/van/bus) stay eligible
  if (lane?.preferMultiYawWithinCategory) {
    const sameCatYaw = pool.filter(
      (v) =>
        v.category === chosen.category &&
        v.frontViews &&
        v.frontViews.length > 0 &&
        v.rearViews &&
        v.rearViews.length > 0
    );
    if (sameCatYaw.length > 0) {
      const catTotal = sameCatYaw.reduce((sum, v) => sum + weightOf(v), 0);
      if (catTotal <= 0) return sameCatYaw[0];
      let r = Math.random() * catTotal;
      for (const v of sameCatYaw) {
        r -= weightOf(v);
        if (r <= 0) return v;
      }
      return sameCatYaw[0];
    }
  }
  return chosen;
}

function vehicleLengthMetres(def: VehicleDefinition): number {
  switch (def.category) {
    case 'hgv':
      return 12.2;
    case 'bus':
      return 10.2;
    case 'van':
      return 5.0;
    default:
      return 4.4;
  }
}

function getNearExitDepth(nearZ: number, def: VehicleDefinition): number {
  // Keep tall vehicles (buses/HGVs) active longer so their upper roof clears the viewport before removal
  return def.category === 'bus' || def.category === 'hgv'
    ? Math.max(1.2, nearZ - 1.8)
    : nearZ;
}

export class TrafficSimulation {
  private nextUid = 1;
  private laneTimers = new Map<string, number>();
  public vehicles: ActiveVehicle[] = [];

  constructor(
    private scene: SceneDefinition,
    private fleet: VehicleDefinition[],
    private settings: SimulatorSettings
  ) {
    this.resetLaneTimers();
  }

  public spawnStarterVehicles(includeSecondLane = false): void {
    const { nearZ, farZ } = this.getActiveCamera();
    if (this.fleet.length === 0 || this.scene.lanes.length === 0) return;
    const spawnSafeInLane = (lane: TrafficLane, baseZ: number) => {
      const vMax = lane.cruiseSpeedMps * 1.08;
      const marginM = Math.max(12, (vMax * vMax) / (2 * 5.8) + 4);
      let z =
        lane.direction === 'approaching'
          ? Math.min(farZ - 10, Math.max(nearZ + 20, baseZ))
          : Math.max(nearZ + 6, baseZ);
      if (lane.stopZone) {
        if (lane.direction === 'approaching') {
          z = Math.min(farZ - 10, Math.max(z, lane.stopZone.depthZM + marginM));
        } else {
          const beforeStop = lane.stopZone.depthZM - marginM;
          z = beforeStop >= nearZ + 4 ? beforeStop : Math.min(farZ - 10, lane.stopZone.depthZM + 4);
        }
      }
      this.spawnInLane(lane, z);
    };
    spawnSafeInLane(this.scene.lanes[0], 32);
    if (includeSecondLane && this.scene.lanes[1]) {
      spawnSafeInLane(this.scene.lanes[1], 18);
    }
  }

  public setScene(scene: SceneDefinition): void {
    this.scene = scene;
    this.vehicles = [];
    this.resetLaneTimers();
    this.spawnStarterVehicles(false);
  }

  private getActiveCamera(): RoadCameraConfig {
    return this.settings.renderMode === '3d'
      ? (this.scene.camera3d ?? this.scene.camera)
      : this.scene.camera;
  }

  private getEffectiveVpXOffset(lane: TrafficLane): number {
    const offset = lane.vpXOffset ?? 0;
    return this.settings.drivingSide !== this.scene.defaultDrivingSide ? -offset : offset;
  }

  public updateSettings(settings: SimulatorSettings): void {
    this.settings = settings;
    const cam = this.getActiveCamera();
    // Immediately refresh lateral lane positions & projections so toggling driving side while paused updates visually
    for (const v of this.vehicles) {
      const lane = this.scene.lanes.find((l) => l.id === v.laneId);
      if (!lane) continue;
      const eff = this.getEffectiveLateralX(lane);
      v.lateralXM = eff.lateralXM;
      v.flipX = eff.flipX;
      const proj = projectRoadPoint(cam, v.lateralXM, v.depthZM, v.def.widthMetres);
      v.x = proj.x + this.getEffectiveVpXOffset(lane);
      v.y = proj.y;
      v.widthNorm = proj.widthNorm;
      v.opacity = proj.opacity;
    }
  }

  public updateFleet(fleet: VehicleDefinition[]): void {
    this.fleet = fleet;
  }

  private resetLaneTimers(): void {
    this.laneTimers.clear();
    for (const lane of this.scene.lanes) {
      this.laneTimers.set(lane.id, 0.3 + Math.random() * 1.2);
    }
  }

  private getEffectiveLateralX(lane: TrafficLane): { lateralXM: number; flipX: boolean } {
    if (this.settings.drivingSide === this.scene.defaultDrivingSide) {
      return { lateralXM: lane.lateralXM, flipX: lane.flipX };
    }
    return { lateralXM: -lane.lateralXM, flipX: !lane.flipX };
  }

  public spawnInLane(lane: TrafficLane, overrideDepthZM?: number): ActiveVehicle | null {
    if (this.fleet.length === 0) return null;

    const cam = this.getActiveCamera();
    const { nearZ, farZ } = cam;
    const def = pickWeightedVehicle(this.fleet, lane);
    const spawnZ =
      overrideDepthZM ??
      (lane.direction === 'approaching' ? farZ : getNearExitDepth(nearZ, def));

    // Ensure dynamic physical headway accounting for body lengths and stopping distance
    const decel = 5.8;
    const stopDist = (lane.cruiseSpeedMps * lane.cruiseSpeedMps) / (2 * decel);
    const myHalfLen = vehicleLengthMetres(def) * 0.5;
    const tooClose = this.vehicles.some((v) => {
      if (v.laneId !== lane.id) return false;
      const leaderHalfLen = vehicleLengthMetres(v.def) * 0.5;
      const minGap = Math.max(14, myHalfLen + leaderHalfLen + 3.0 + stopDist);
      return Math.abs(v.depthZM - spawnZ) < minGap;
    });
    if (tooClose) return null;

    const colorHex = def.colors[Math.floor(Math.random() * def.colors.length)] ?? '#cbd5e1';
    const plate = generatePlate({
      now: new Date(),
      isElectric: def.isElectric,
      isClassic: def.isClassic,
      weights: this.settings.plateWeights,
    });

    const eff = this.getEffectiveLateralX(lane);
    const proj = projectRoadPoint(cam, eff.lateralXM, spawnZ, def.widthMetres);
    const cruise = lane.cruiseSpeedMps * (0.92 + Math.random() * 0.16);

    const vehicle: ActiveVehicle = {
      uid: this.nextUid++,
      def,
      plate,
      colorHex,
      laneId: lane.id,
      direction: lane.direction,
      flipX: eff.flipX,
      depthZM: spawnZ,
      lateralXM: eff.lateralXM,
      speedMps: cruise,
      maxSpeedMps: cruise,
      x: proj.x + this.getEffectiveVpXOffset(lane),
      y: proj.y,
      widthNorm: proj.widthNorm,
      opacity: proj.opacity,
      brakeIntensity: 0,
      waitTimer: 0,
      hasStoppedAtZone: false,
      screenRect: { x: 0, y: 0, w: 0, h: 0 },
    };

    this.vehicles.push(vehicle);
    return vehicle;
  }

  public step(dtRaw: number): void {
    if (this.settings.paused) return;
    const dt = Math.min(dtRaw, 0.05) * this.settings.simSpeed;

    // 1. Spawn timers per lane
    const [minInt, maxInt] = PACE_SPAWN_INTERVAL[this.settings.pace];
    for (const lane of this.scene.lanes) {
      const remaining = (this.laneTimers.get(lane.id) ?? 1) - dt;
      if (remaining <= 0) {
        this.spawnInLane(lane);
        this.laneTimers.set(lane.id, minInt + Math.random() * (maxInt - minInt));
      } else {
        this.laneTimers.set(lane.id, remaining);
      }
    }

    const stepCam = this.getActiveCamera();
    const { nearZ, farZ } = stepCam;

    // 2. Update each vehicle in 3D metres
    for (const v of this.vehicles) {
      const lane = this.scene.lanes.find((l) => l.id === v.laneId);
      if (!lane) continue;

      const eff = this.getEffectiveLateralX(lane);
      v.lateralXM = eff.lateralXM;
      v.flipX = eff.flipX;

      // Measure physical gap in metres to the vehicle ahead in the same lane
      const decel = 5.8;
      const stopDist = (v.speedMps * v.speedMps) / (2 * decel);
      const myHalfLen = vehicleLengthMetres(v.def) * 0.5;
      let gapAheadM = Infinity;
      let leaderHalfLen = 2.2;
      for (const other of this.vehicles) {
        if (other.uid === v.uid || other.laneId !== v.laneId) continue;
        const delta =
          v.direction === 'approaching'
            ? v.depthZM - other.depthZM
            : other.depthZM - v.depthZM;
        if (delta > 0 && delta < gapAheadM) {
          gapAheadM = delta;
          leaderHalfLen = vehicleLengthMetres(other.def) * 0.5;
        }
      }

      const desiredClearance = myHalfLen + leaderHalfLen + 3.0 + stopDist;
      let shouldStop = gapAheadM < desiredClearance;

      // Stop zone (e.g., Abbey Road zebra crossing): begin braking at stopping distance before the line
      if (!shouldStop && lane.stopZone && !v.hasStoppedAtZone) {
        const distToStop =
          v.direction === 'approaching'
            ? v.depthZM - lane.stopZone.depthZM
            : lane.stopZone.depthZM - v.depthZM;
        const triggerDist = Math.max(1.2, stopDist + 0.8);
        if (distToStop >= 0 && distToStop <= triggerDist) {
          v.hasStoppedAtZone = true;
          if (Math.random() < lane.stopZone.stopProbability) {
            v.waitTimer =
              lane.stopZone.minWaitSec +
              Math.random() * (lane.stopZone.maxWaitSec - lane.stopZone.minWaitSec);
          }
        }
      }

      if (v.waitTimer > 0) {
        v.waitTimer -= dt;
        shouldStop = true;
      }

      // Smooth acceleration / braking in m/s
      let targetBrake = 0;

      if (shouldStop) {
        v.speedMps = Math.max(0, v.speedMps - dt * 5.8);
        targetBrake = 1;
      } else {
        v.speedMps = Math.min(v.maxSpeedMps, v.speedMps + dt * 3.4);
        targetBrake = 0;
      }

      // Smoothly ramp brake light intensity so it never flickers
      const rampRate = dt * 6.5;
      if (v.brakeIntensity < targetBrake) {
        v.brakeIntensity = Math.min(targetBrake, v.brakeIntensity + rampRate);
      } else {
        v.brakeIntensity = Math.max(targetBrake, v.brakeIntensity - rampRate);
      }

      if (v.direction === 'approaching') {
        v.depthZM -= v.speedMps * dt;
      } else {
        v.depthZM += v.speedMps * dt;
      }

      const proj = projectRoadPoint(stepCam, v.lateralXM, v.depthZM, v.def.widthMetres);
      v.x = proj.x + this.getEffectiveVpXOffset(lane);
      v.y = proj.y;
      v.widthNorm = proj.widthNorm;
      v.opacity = proj.opacity;
    }

    // 3. Remove exited vehicles (compositors own and recycle plate canvases via PlateCanvasPool)
    this.vehicles = this.vehicles.filter((v) =>
      v.direction === 'approaching'
        ? v.depthZM >= getNearExitDepth(nearZ, v.def)
        : v.depthZM <= farZ
    );
  }
}
