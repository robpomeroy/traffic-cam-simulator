import {
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  type Material,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { versionedAssetUrl } from '../assets';
import { PlateCanvasPool } from '../plate/platePool';
import type {
  ActiveVehicle,
  QualityTier,
  SceneDefinition,
  VehicleDefinition,
} from '../types';
import { GltfVehicleLoader } from './gltfVehicles';
import { QUALITY_CONFIG } from './quality';
import {
  buildVehicleMesh,
  makeShadowTexture,
  ThreeAssetPool,
  type BuiltVehicleMesh,
} from './threeVehicles';
import type { RoadCameraConfig } from '../traffic/perspective';

export { QUALITY_CONFIG };

/**
 * Configures a Three.js PerspectiveCamera to match a cover-fitted 16:9 backdrop
 * while strictly preserving square pixels (no horizontal/vertical squashing).
 */
export function applyCameraConfig(
  camera: PerspectiveCamera,
  camCfg: RoadCameraConfig,
  width: number,
  height: number,
  drivingSideFlipped = false
): void {
  const aspect = width / Math.max(1, height);
  const imgAspect = 16 / 9;
  const effectiveFocalY =
    aspect > imgAspect ? camCfg.focalY * (aspect / imgAspect) : camCfg.focalY;
  const effectiveVpY =
    aspect > imgAspect ? 0.5 + (camCfg.vpY - 0.5) * (aspect / imgAspect) : camCfg.vpY;
  const effectiveVpX = drivingSideFlipped ? 1 - camCfg.vpX : camCfg.vpX;

  const fovRad = 2 * Math.atan(0.5 / effectiveFocalY);
  camera.fov = MathUtils.radToDeg(fovRad);
  camera.aspect = aspect;
  camera.far = Math.max(300, camCfg.farZ + 40);
  camera.position.set(0, camCfg.cameraHeightM, 0);

  // Aim the camera downward toward the road plane so the horizon aligns naturally with vpY
  const tanPitch = (1 - 2 * effectiveVpY) / (2 * effectiveFocalY);
  camera.lookAt(0, camCfg.cameraHeightM - tanPitch, -1);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  // Shift horizontal vanishing point while keeping proj.elements[0] and [5] at square pixel ratio
  const vpXScale = aspect < imgAspect ? imgAspect / aspect : 1;
  camera.projectionMatrix.elements[8] = -(2 * effectiveVpX - 1) * vpXScale;
}

interface VehicleRenderEntry {
  built: BuiltVehicleMesh;
  frontTex: CanvasTexture | null;
  rearTex: CanvasTexture | null;
  baseFrontPlateZ: number;
  baseRearPlateZ: number;
  lastDepth: number;
  isGltfFallback: boolean;
}

export class ThreeSceneCompositor {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private entries = new Map<number, VehicleRenderEntry>();
  private backdropImg: HTMLImageElement;
  private selectionRing: Mesh;
  private shadowTex: CanvasTexture;
  private assetPool = new ThreeAssetPool();
  private gltfLoader = new GltfVehicleLoader();
  private envRenderTarget: WebGLRenderTarget | null = null;
  private platePool = new PlateCanvasPool();
  private pendingBackdropSrc: string | null = null;
  private pendingBackdropPromise: Promise<void> | null = null;
  private resolvePendingBackdrop: (() => void) | null = null;
  private pendingOnLoad: (() => void) | null = null;
  private pendingOnError: (() => void) | null = null;
  private failedBackdropSrc: string | null = null;
  public readonly antialiasEnabled: boolean;

  public hasBackdropError(sceneDef: SceneDefinition): boolean {
    return this.failedBackdropSrc === versionedAssetUrl(sceneDef.backdropSrc);
  }

  constructor(
    private canvas: HTMLCanvasElement,
    backdropEl: HTMLImageElement,
    initialQuality: QualityTier = 'high'
  ) {
    this.backdropImg = backdropEl;
    this.antialiasEnabled = QUALITY_CONFIG[initialQuality].antialias;
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: this.antialiasEnabled,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = SRGBColorSpace;

    // Neutral daylight rig matching UK overcast sky
    const hemi = new HemisphereLight(0xf8fafc, 0x334155, 1.45);
    this.scene.add(hemi);

    const sun = new DirectionalLight(0xffffff, 1.25);
    sun.position.set(8, 18, 12);
    this.scene.add(sun);

    // Subtle procedural overcast environment map for realistic PBR metallic/glass reflections
    try {
      const pmrem = new PMREMGenerator(this.renderer);
      const envScene = new Scene();
      envScene.background = new Color(0xcbd5e1);
      envScene.add(new HemisphereLight(0xf8fafc, 0x475569, 1.6));
      this.envRenderTarget = pmrem.fromScene(envScene, 0.04);
      this.scene.environment = this.envRenderTarget.texture;
      pmrem.dispose();
    } catch {
      // Non-fatal: continue with direct lights if environment generation is unavailable
    }

    this.camera = new PerspectiveCamera(45, 16 / 9, 0.5, 220);

    // Subtle selection highlight ring on the ground
    const ringGeo = new RingGeometry(1.4, 1.65, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new MeshBasicMaterial({
      color: 0xfacc15,
      side: DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    this.selectionRing = new Mesh(ringGeo, ringMat);
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);
    this.shadowTex = makeShadowTexture();
  }

  public retryFailedModels(): void {
    this.gltfLoader.clearFailed();
  }

  public async preloadSceneAndFleet(
    sceneDef: SceneDefinition,
    fleet: VehicleDefinition[]
  ): Promise<void> {
    const modelPreload = this.gltfLoader.preload(fleet);
    const versionedSrc = versionedAssetUrl(sceneDef.backdropSrc);
    if (this.pendingBackdropSrc === versionedSrc && this.pendingBackdropPromise) {
      await Promise.all([this.pendingBackdropPromise, modelPreload]);
      return;
    }
    if (
      this.backdropImg.getAttribute('src') === versionedSrc &&
      this.backdropImg.complete &&
      this.backdropImg.naturalWidth > 0 &&
      this.failedBackdropSrc !== versionedSrc
    ) {
      await modelPreload;
      return;
    }

    // Settle any superseded pending backdrop request so callers never hang
    if (this.resolvePendingBackdrop) {
      this.detachBackdropHandlers();
      const prevResolve = this.resolvePendingBackdrop;
      this.resolvePendingBackdrop = null;
      this.pendingBackdropPromise = null;
      this.pendingBackdropSrc = null;
      prevResolve();
    }

    // Remove src BEFORE attaching handlers on retry so browsers never fire a spurious error for src=""
    const isRetry = this.backdropImg.getAttribute('src') === versionedSrc;
    if (isRetry) {
      this.backdropImg.removeAttribute('src');
    }
    this.failedBackdropSrc = null;
    this.pendingBackdropSrc = versionedSrc;
    this.pendingBackdropPromise = new Promise<void>((resolve) => {
      const settle = () => {
        if (this.resolvePendingBackdrop === settle) {
          this.detachBackdropHandlers();
          this.resolvePendingBackdrop = null;
          this.pendingBackdropPromise = null;
          this.pendingBackdropSrc = null;
        }
        resolve();
      };
      const onLoad = () => {
        if (this.backdropImg.getAttribute('src') !== versionedSrc) return;
        if (this.failedBackdropSrc === versionedSrc) this.failedBackdropSrc = null;
        settle();
      };
      const onError = () => {
        if (this.backdropImg.getAttribute('src') !== versionedSrc) return;
        this.failedBackdropSrc = versionedSrc;
        settle();
      };
      this.resolvePendingBackdrop = settle;
      this.pendingOnLoad = onLoad;
      this.pendingOnError = onError;
      this.backdropImg.onload = onLoad;
      this.backdropImg.onerror = onError;
      this.backdropImg.src = versionedSrc;
    });
    await Promise.all([this.pendingBackdropPromise, modelPreload]);
  }

  private detachBackdropHandlers(): void {
    if (this.pendingOnLoad && this.backdropImg.onload === this.pendingOnLoad) {
      this.backdropImg.onload = null;
    }
    if (this.pendingOnError && this.backdropImg.onerror === this.pendingOnError) {
      this.backdropImg.onerror = null;
    }
    this.pendingOnLoad = null;
    this.pendingOnError = null;
  }

  private syncCamera(
    sceneDef: SceneDefinition,
    width: number,
    height: number,
    drivingSideFlipped: boolean
  ): void {
    applyCameraConfig(
      this.camera,
      sceneDef.camera3d ?? sceneDef.camera,
      width,
      height,
      drivingSideFlipped
    );
  }

  private getOrCreateEntry(v: ActiveVehicle): VehicleRenderEntry {
    const existing = this.entries.get(v.uid);
    if (existing) {
      if (existing.isGltfFallback && this.gltfLoader.hasModel(v.def)) {
        this.disposeEntry(existing);
        this.entries.delete(v.uid);
      } else {
        return existing;
      }
    }

    const gltfBuilt = this.gltfLoader.instantiate(v.def, v.colorHex, this.shadowTex);
    const built = gltfBuilt ?? buildVehicleMesh(v.def, v.colorHex, this.shadowTex, this.assetPool);
    const isGltfFallback = Boolean(v.def.model3d && !gltfBuilt);
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    const plateCanvas = this.platePool.getOrRender(v);
    let frontTex: CanvasTexture | null = null;
    if (v.direction === 'approaching') {
      frontTex = new CanvasTexture(plateCanvas);
      frontTex.colorSpace = SRGBColorSpace;
      frontTex.anisotropy = maxAniso;
      (built.frontPlateMesh.material as MeshBasicMaterial).map = frontTex;
      (built.frontPlateMesh.material as MeshBasicMaterial).needsUpdate = true;
    }

    let rearTex: CanvasTexture | null = null;
    if (v.direction === 'departing') {
      rearTex = new CanvasTexture(plateCanvas);
      rearTex.colorSpace = SRGBColorSpace;
      rearTex.anisotropy = maxAniso;
      (built.rearPlateMesh.material as MeshBasicMaterial).map = rearTex;
      (built.rearPlateMesh.material as MeshBasicMaterial).needsUpdate = true;
    }

    this.scene.add(built.group);

    const entry: VehicleRenderEntry = {
      built,
      frontTex,
      rearTex,
      baseFrontPlateZ: built.frontPlateMesh.position.z,
      baseRearPlateZ: built.rearPlateMesh.position.z,
      lastDepth: v.depthZM,
      isGltfFallback,
    };
    this.entries.set(v.uid, entry);
    return entry;
  }

  private disposeEntry(entry: VehicleRenderEntry): void {
    this.scene.remove(entry.built.group);
    entry.frontTex?.dispose();
    entry.rearTex?.dispose();
    // Dispose per-vehicle materials only; shared BufferGeometries live in this.assetPool
    entry.built.group.traverse((obj) => {
      if (obj instanceof Mesh) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }

  public dispose(): void {
    this.detachBackdropHandlers();
    if (this.resolvePendingBackdrop) {
      const settle = this.resolvePendingBackdrop;
      this.resolvePendingBackdrop = null;
      this.pendingBackdropPromise = null;
      this.pendingBackdropSrc = null;
      settle();
    }
    for (const entry of this.entries.values()) {
      this.disposeEntry(entry);
    }
    this.entries.clear();
    this.selectionRing.geometry.dispose();
    (this.selectionRing.material as Material).dispose();
    this.platePool.dispose();
    this.gltfLoader.dispose();
    this.assetPool.dispose();
    this.envRenderTarget?.dispose();
    this.envRenderTarget = null;
    this.shadowTex.dispose();
    this.renderer.forceContextLoss();
    this.renderer.dispose();
  }

  public render(
    sceneDef: SceneDefinition,
    vehicles: ActiveVehicle[],
    quality: QualityTier,
    selectedVehicleUid: number | null,
    drivingSideFlipped: boolean,
    plateScale = 1.35,
    viewport?: { width: number; height: number }
  ): void {
    const q = QUALITY_CONFIG[quality];
    const vwCss = viewport?.width || this.canvas.clientWidth || 1;
    const vhCss = viewport?.height || this.canvas.clientHeight || 1;
    const rect = { width: vwCss, height: vhCss };
    const dpr = Math.min(window.devicePixelRatio || 1, q.maxDpr);

    if (
      this.canvas.width !== Math.round(rect.width * dpr) ||
      this.canvas.height !== Math.round(rect.height * dpr)
    ) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(rect.width, rect.height, false);
    }

    this.backdropImg.style.transform = drivingSideFlipped ? 'scaleX(-1)' : '';
    this.syncCamera(sceneDef, rect.width, rect.height, drivingSideFlipped);

    // Prune exited vehicles
    const activeIds = new Set(vehicles.map((v) => v.uid));
    this.platePool.prune(activeIds);
    for (const [uid, entry] of this.entries.entries()) {
      if (!activeIds.has(uid)) {
        this.disposeEntry(entry);
        this.entries.delete(uid);
      }
    }

    this.selectionRing.visible = false;

    const projVec = new Vector3();

    for (const v of vehicles) {
      const entry = this.getOrCreateEntry(v);
      const { built } = entry;

      const visible = v.opacity > 0.01;
      built.group.visible = visible;
      if (!visible) {
        v.screenRect = { x: 0, y: 0, w: 0, h: 0 };
        continue;
      }

      const isFading = v.opacity < 0.99;
      for (const mat of built.fadeMaterials) {
        if (mat.transparent !== isFading) {
          mat.transparent = isFading;
          mat.depthWrite = !isFading;
          mat.needsUpdate = true;
        }
        mat.opacity = v.opacity;
      }
      built.shadowMat.opacity = v.opacity;

      built.group.position.set(v.lateralXM, 0, -v.depthZM);
      // Approaching vehicles face +Z (toward camera); departing face -Z (away from camera)
      built.group.rotation.y = v.direction === 'approaching' ? 0 : Math.PI;

      // Apply plate readability scale and nudge outward slightly to avoid clipping front grille
      const zNudge = plateScale > 1 ? 0.045 * (plateScale - 1) : 0;
      built.frontPlateMesh.scale.set(plateScale, plateScale, 1);
      built.frontPlateMesh.position.z = entry.baseFrontPlateZ + zNudge;
      built.rearPlateMesh.scale.set(plateScale, plateScale, 1);
      built.rearPlateMesh.position.z = entry.baseRearPlateZ - zNudge;

      // Smoothly illuminate 3D taillights when braking
      const brakeIntensity = 0.25 + v.brakeIntensity * 2.2;
      if (built.brakeMats && built.brakeMats.length > 0) {
        for (const m of built.brakeMats) m.emissiveIntensity = brakeIntensity;
      } else if (built.brakeMat) {
        built.brakeMat.emissiveIntensity = brakeIntensity;
      }

      // Spin wheels proportionally to distance travelled
      const deltaZ = Math.abs(v.depthZM - entry.lastDepth);
      entry.lastDepth = v.depthZM;
      for (const w of built.wheels) {
        w.rotation.x += deltaZ * 2.5;
      }

      // Selection ring
      if (v.uid === selectedVehicleUid) {
        this.selectionRing.visible = true;
        this.selectionRing.position.set(v.lateralXM, 0.03, -v.depthZM);
      }

      // Compute 2D screen bounding box from actual 3D vehicle width & height
      const halfW = v.def.widthMetres * 0.55;
      const centerH = built.heightM * 0.5;
      projVec.set(v.lateralXM, centerH, -v.depthZM).project(this.camera);
      const sx = ((projVec.x + 1) * 0.5) * rect.width;

      projVec.set(v.lateralXM + halfW, centerH, -v.depthZM).project(this.camera);
      const edgeX = ((projVec.x + 1) * 0.5) * rect.width;
      const boxW = Math.max(24, Math.abs(edgeX - sx) * 2);

      projVec.set(v.lateralXM, built.heightM, -v.depthZM).project(this.camera);
      const topY = ((1 - projVec.y) * 0.5) * rect.height;
      projVec.set(v.lateralXM, 0, -v.depthZM).project(this.camera);
      const bottomY = ((1 - projVec.y) * 0.5) * rect.height;
      const boxH = Math.max(24, Math.abs(bottomY - topY));

      v.screenRect = {
        x: sx - boxW / 2,
        y: Math.min(topY, bottomY),
        w: boxW,
        h: boxH,
      };
    }

    this.renderer.render(this.scene, this.camera);
  }
}
