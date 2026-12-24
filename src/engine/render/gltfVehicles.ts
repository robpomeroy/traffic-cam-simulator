import {
  Box3,
  type CanvasTexture,
  Color,
  DoubleSide,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { versionedAssetUrl } from '../assets';
import type { VehicleDefinition } from '../types';
import type { BuiltVehicleMesh } from './threeVehicles';

/**
 * Loads, caches, and instantiates real glTF/GLB vehicle models for ThreeSceneCompositor.
 * Models are normalised to `def.widthMetres`, centred on X/Z with tyres resting at Y=0,
 * and fitted with front/rear CanvasTexture number plates and tight ground contact shadows.
 */
export class GltfVehicleLoader {
  private loader = new GLTFLoader();
  private cache = new Map<string, Group>();
  private loading = new Map<string, Promise<Group | null>>();
  private failed = new Set<string>();
  private sharedPlateGeo = new PlaneGeometry(0.56, 0.12);
  private sharedShadowGeo = new PlaneGeometry(1, 1);

  constructor() {
    this.sharedShadowGeo.rotateX(-Math.PI / 2);
  }

  public hasModel(def: VehicleDefinition): boolean {
    return Boolean(def.model3d && this.cache.has(def.model3d.glbSrc));
  }

  public async preload(fleet: VehicleDefinition[]): Promise<void> {
    const urls = new Set<string>();
    for (const def of fleet) {
      if (def.model3d?.glbSrc && !this.cache.has(def.model3d.glbSrc) && !this.failed.has(def.model3d.glbSrc)) {
        urls.add(def.model3d.glbSrc);
      }
    }
    await Promise.allSettled([...urls].map((u) => this.loadOne(u)));
  }

  private loadOne(glbSrc: string): Promise<Group | null> {
    const existing = this.cache.get(glbSrc);
    if (existing) return Promise.resolve(existing);
    const inFlight = this.loading.get(glbSrc);
    if (inFlight) return inFlight;

    const p = new Promise<Group | null>((resolve) => {
      this.loader.load(
        versionedAssetUrl(glbSrc),
        (gltf: GLTF) => {
          this.cache.set(glbSrc, gltf.scene);
          this.loading.delete(glbSrc);
          resolve(gltf.scene);
        },
        undefined,
        () => {
          this.failed.add(glbSrc);
          this.loading.delete(glbSrc);
          resolve(null);
        }
      );
    });
    this.loading.set(glbSrc, p);
    return p;
  }

  public instantiate(
    def: VehicleDefinition,
    colorHex: string,
    shadowTex: CanvasTexture
  ): BuiltVehicleMesh | null {
    const spec = def.model3d;
    if (!spec) return null;
    const template = this.cache.get(spec.glbSrc);
    if (!template) return null;

    const group = new Group();
    const model = template.clone(true);

    // Normalise width to def.widthMetres, centre X/Z, and place bottom of tyres at Y=0
    const box = new Box3().setFromObject(model);
    const size = new Vector3();
    const center = new Vector3();
    box.getSize(size);
    box.getCenter(center);

    const scale = def.widthMetres / Math.max(0.1, size.x);
    model.scale.setScalar(scale);
    model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    group.add(model);

    const fadeMaterials: Material[] = [];
    const paintColor = new Color(colorHex);
    const bodyNames = new Set(spec.bodyMaterialNames ?? []);
    const brakeNames = new Set(spec.brakeMaterialNames ?? []);
    let paintMat: MeshStandardMaterial | null = null;
    let brakeMat: MeshStandardMaterial | null = null;

    model.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const cloned = mats.map((m) => {
        const next = m.clone();
        if (next instanceof MeshStandardMaterial) {
          if (def.allowRecolor && (bodyNames.has(next.name) || (bodyNames.size === 0 && /paint|body|carpaint/i.test(next.name)))) {
            next.color.copy(paintColor);
            paintMat = next;
          }
          if (brakeNames.has(next.name) || (brakeNames.size === 0 && /brake|tail/i.test(next.name))) {
            next.emissive.setHex(0xdc2626);
            brakeMat = next;
          }
        }
        fadeMaterials.push(next);
        return next;
      });
      obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
    });

    const fallbackPaintMat = paintMat ?? new MeshStandardMaterial({ color: paintColor });
    const fallbackBrakeMat = brakeMat ?? new MeshStandardMaterial({ color: 0xdc2626, emissive: 0xdc2626, emissiveIntensity: 0.25 });

    // Front & rear crisp number plate planes
    const frontMat = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide });
    const rearMat = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide });
    fadeMaterials.push(frontMat, rearMat);

    const frontPlateMesh = new Mesh(this.sharedPlateGeo, frontMat);
    frontPlateMesh.position.set(...spec.frontPlatePos);
    group.add(frontPlateMesh);

    const rearPlateMesh = new Mesh(this.sharedPlateGeo, rearMat);
    rearPlateMesh.position.set(...spec.rearPlatePos);
    rearPlateMesh.rotation.y = Math.PI;
    group.add(rearPlateMesh);

    // Tight ground contact shadow
    const scaledBox = new Box3().setFromObject(model);
    const scaledSize = new Vector3();
    scaledBox.getSize(scaledSize);

    const shadowMat = new MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 1,
    });
    const shadowMesh = new Mesh(this.sharedShadowGeo, shadowMat);
    shadowMesh.scale.set(scaledSize.x * 1.18, 1, scaledSize.z * 1.08);
    shadowMesh.position.set(0, 0.015, 0);
    group.add(shadowMesh);

    return {
      group,
      frontPlateMesh,
      rearPlateMesh,
      paintMat: fallbackPaintMat,
      brakeMat: fallbackBrakeMat,
      wheels: [],
      lengthM: Math.max(2.0, scaledSize.z),
      heightM: Math.max(1.2, scaledSize.y),
      fadeMaterials,
      shadowMat,
    };
  }

  public dispose(): void {
    this.sharedPlateGeo.dispose();
    this.sharedShadowGeo.dispose();
    this.cache.clear();
    this.loading.clear();
    this.failed.clear();
  }
}
