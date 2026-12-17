import { generatePlate } from '../plate/generator';
import { renderPlateToCanvas } from '../plate/renderer';
import type {
  ActiveVehicle,
  PaceLevel,
  SceneDefinition,
  SimulatorSettings,
  TrafficLane,
  VehicleDefinition,
} from '../types';
import { projectRoadPoint } from './perspective';

const PACE_SPAWN_INTERVAL: Record<PaceLevel, [number, number]> = {
  quiet: [4.8, 8.5],
  normal: [2.4, 4.6],
  busy: [1.3, 2.6],
};

function pickWeightedVehicle(fleet: VehicleDefinition[]): VehicleDefinition {
  const total = fleet.reduce((sum, v) => sum + v.ukWeight, 0);
  let r = Math.random() * total;
  for (const v of fleet) {
    r -= v.ukWeight;
    if (r <= 0) return v;
  }
  return fleet[0];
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

  public setScene(scene: SceneDefinition): void {
    this.scene = scene;
    this.vehicles = [];
    this.resetLaneTimers();
    if (this.fleet.length > 0 && this.scene.lanes.length > 0) {
      this.spawnInLane(this.scene.lanes[0], 24);
    }
  }

  public updateSettings(settings: SimulatorSettings): void {
    this.settings = settings;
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

    const { nearZ, farZ } = this.scene.camera;
    const spawnZ =
      overrideDepthZM ?? (lane.direction === 'approaching' ? farZ : nearZ);

    // Ensure minimum physical headway (14 metres) from any vehicle near spawnZ
    const tooClose = this.vehicles.some(
      (v) => v.laneId === lane.id && Math.abs(v.depthZM - spawnZ) < 14
    );
    if (tooClose) return null;

    const def = pickWeightedVehicle(this.fleet);
    const colorHex = def.colors[Math.floor(Math.random() * def.colors.length)] ?? '#cbd5e1';
    const plate = generatePlate({
      now: new Date(),
      isElectric: def.isElectric,
      isClassic: def.isClassic,
      weights: this.settings.plateWeights,
    });

    const frontPlateCanvas =
      typeof document !== 'undefined'
        ? renderPlateToCanvas(plate, 'front', undefined, 640, 140)
        : (null as unknown as HTMLCanvasElement);
    const rearPlateCanvas =
      typeof document !== 'undefined'
        ? renderPlateToCanvas(plate, 'rear', undefined, 640, 140)
        : (null as unknown as HTMLCanvasElement);

    const eff = this.getEffectiveLateralX(lane);
    const proj = projectRoadPoint(this.scene.camera, eff.lateralXM, spawnZ, def.widthMetres);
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
      x: proj.x,
      y: proj.y,
      widthNorm: proj.widthNorm,
      opacity: proj.opacity,
      brakeIntensity: 0,
      waitTimer: 0,
      hasStoppedAtZone: false,
      frontPlateCanvas,
      rearPlateCanvas,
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

    const { nearZ, farZ } = this.scene.camera;

    // 2. Update each vehicle in 3D metres
    for (const v of this.vehicles) {
      const lane = this.scene.lanes.find((l) => l.id === v.laneId);
      if (!lane) continue;

      const eff = this.getEffectiveLateralX(lane);
      v.lateralXM = eff.lateralXM;
      v.flipX = eff.flipX;

      // Measure physical gap in metres to the vehicle ahead in the same lane
      let gapAheadM = Infinity;
      for (const other of this.vehicles) {
        if (other.uid === v.uid || other.laneId !== v.laneId) continue;
        if (v.direction === 'approaching' && other.depthZM < v.depthZM) {
          gapAheadM = Math.min(gapAheadM, v.depthZM - other.depthZM);
        } else if (v.direction === 'departing' && other.depthZM > v.depthZM) {
          gapAheadM = Math.min(gapAheadM, other.depthZM - v.depthZM);
        }
      }

      let shouldStop = gapAheadM < 11.5;

      // Stop zone (e.g., Abbey Road zebra crossing)
      if (
        !shouldStop &&
        lane.stopZone &&
        !v.hasStoppedAtZone &&
        Math.abs(v.depthZM - lane.stopZone.depthZM) < 1.2
      ) {
        v.hasStoppedAtZone = true;
        if (Math.random() < lane.stopZone.stopProbability) {
          v.waitTimer =
            lane.stopZone.minWaitSec +
            Math.random() * (lane.stopZone.maxWaitSec - lane.stopZone.minWaitSec);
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

      const proj = projectRoadPoint(
        this.scene.camera,
        v.lateralXM,
        v.depthZM,
        v.def.widthMetres
      );
      v.x = proj.x;
      v.y = proj.y;
      v.widthNorm = proj.widthNorm;
      v.opacity = proj.opacity;
    }

    // 3. Remove only once completely past nearZ (off bottom edge) or farZ (faded into horizon)
    this.vehicles = this.vehicles.filter((v) =>
      v.direction === 'approaching' ? v.depthZM >= nearZ : v.depthZM <= farZ
    );
  }
}
