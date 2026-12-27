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

const PAINT_NAME_RE = /(?:^|[_\-\s])(paint|carpaint|body)(?:$|[_\-\s])/i;
const PAINT_EXCLUDE_RE = /(?:underbody|trim|interior|glass|wheel|tyre|tire|chrome|detail)/i;
const BRAKE_NAME_RE = /(?:^|[_\-\s])(brake|brakelight|taillight|tail)(?:$|[_\-\s])/i;
const BRAKE_EXCLUDE_RE = /(?:disc|caliper|pad|detail|retail)/i;

const TEXTURE_MAP_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'envMap',
] as const;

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
  private disposed = false;
  private sharedPlateGeo = new PlaneGeometry(0.56, 0.12);
  private sharedShadowGeo = new PlaneGeometry(1, 1);

  constructor() {
    this.sharedShadowGeo.rotateX(-Math.PI / 2);
  }

  public hasModel(def: VehicleDefinition): boolean {
    return Boolean(def.model3d && this.cache.has(def.model3d.glbSrc));
  }

  public clearFailed(): void {
    this.failed.clear();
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
    if (this.disposed) return Promise.resolve(null);
    const existing = this.cache.get(glbSrc);
    if (existing) return Promise.resolve(existing);
    const inFlight = this.loading.get(glbSrc);
    if (inFlight) return inFlight;

    let settled = false;
    const p = new Promise<Group | null>((resolve) => {
      this.loader.load(
        versionedAssetUrl(glbSrc),
        (gltf: GLTF) => {
          settled = true;
          this.loading.delete(glbSrc);
          if (this.disposed) {
            this.disposeTemplate(gltf.scene);
            resolve(null);
            return;
          }
          this.cache.set(glbSrc, gltf.scene);
          resolve(gltf.scene);
        },
        undefined,
        () => {
          settled = true;
          this.loading.delete(glbSrc);
          if (!this.disposed) {
            this.failed.add(glbSrc);
          }
          resolve(null);
        }
      );
    });
    if (!settled) {
      this.loading.set(glbSrc, p);
    }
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
    const brakeMats: MeshStandardMaterial[] = [];

    model.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const cloned = mats.map((m) => {
        const next = m.clone();
        if (next instanceof MeshStandardMaterial) {
          const isPaintMatch =
            bodyNames.has(next.name) ||
            (bodyNames.size === 0 &&
              PAINT_NAME_RE.test(next.name) &&
              !PAINT_EXCLUDE_RE.test(next.name));
          if (def.allowRecolor && isPaintMatch) {
            next.color.copy(paintColor);
            paintMat = next;
          }
          const isBrakeMatch =
            brakeNames.has(next.name) ||
            (brakeNames.size === 0 &&
              BRAKE_NAME_RE.test(next.name) &&
              !BRAKE_EXCLUDE_RE.test(next.name));
          if (isBrakeMatch) {
            next.emissive.setHex(0xdc2626);
            brakeMats.push(next);
          }
        }
        fadeMaterials.push(next);
        return next;
      });
      obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
    });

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
      paintMat,
      brakeMat: brakeMats[0] ?? null,
      brakeMats,
      wheels: [],
      lengthM: Math.max(2.0, scaledSize.z),
      heightM: Math.max(1.2, scaledSize.y),
      fadeMaterials,
      shadowMat,
    };
  }

  private disposeTemplate(
    template: Group,
    disposedGeos = new Set<unknown>(),
    disposedMats = new Set<unknown>(),
    disposedTexs = new Set<unknown>()
  ): void {
    template.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m || disposedMats.has(m)) continue;
        disposedMats.add(m);
        const rec = m as unknown as Record<string, { dispose?: () => void } | null | undefined>;
        for (const key of TEXTURE_MAP_KEYS) {
          const tex = rec[key];
          if (tex && typeof tex.dispose === 'function' && !disposedTexs.has(tex)) {
            disposedTexs.add(tex);
            tex.dispose();
          }
        }
        m.dispose();
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    const disposedGeos = new Set<unknown>();
    const disposedMats = new Set<unknown>();
    const disposedTexs = new Set<unknown>();
    for (const template of this.cache.values()) {
      this.disposeTemplate(template, disposedGeos, disposedMats, disposedTexs);
    }
    this.sharedPlateGeo.dispose();
    this.sharedShadowGeo.dispose();
    this.cache.clear();
    this.loading.clear();
    this.failed.clear();
  }
}
