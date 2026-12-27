import type {
  BufferGeometry,
  CanvasTexture,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
} from 'three';
import {
  BoxGeometry,
  CanvasTexture as ThreeCanvasTexture,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group as ThreeGroup,
  Mesh as ThreeMesh,
  MeshBasicMaterial as ThreeMeshBasicMaterial,
  MeshStandardMaterial as ThreeMeshStandardMaterial,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
} from 'three';
import type { VehicleDefinition } from '../types';

export interface BuiltVehicleMesh {
  group: Group;
  paintMat: MeshStandardMaterial | null;
  brakeMat: MeshStandardMaterial | null;
  brakeMats?: MeshStandardMaterial[];
  shadowMat: MeshBasicMaterial;
  fadeMaterials: Material[];
  frontPlateMesh: Mesh;
  rearPlateMesh: Mesh;
  wheels: Group[];
  lengthM: number;
  heightM: number;
}

interface SharedCategoryGeos {
  shadowGeo: BufferGeometry;
  bodyGeo: BufferGeometry;
  glassGeo: BufferGeometry;
  lowerWinGeo?: BufferGeometry;
  mirrorGeo?: BufferGeometry;
  grilleGeo: BufferGeometry;
  hlGeo: BufferGeometry;
  tlGeo: BufferGeometry;
  tyreGeo: BufferGeometry;
  rimGeo: BufferGeometry;
  hubGeo: BufferGeometry;
  plateGeo: BufferGeometry;
}

/**
 * Per-renderer pool caching shared extruded BufferGeometries per vehicle
 * category & width so spawning new vehicles never re-runs CPU triangulation.
 */
export class ThreeAssetPool {
  private geoCache = new Map<string, SharedCategoryGeos>();

  public getGeometries(def: VehicleDefinition, spec: ProfileSpec): SharedCategoryGeos {
    const key = `${def.category}:${def.widthMetres.toFixed(2)}`;
    const existing = this.geoCache.get(key);
    if (existing) return existing;

    const w = def.widthMetres;
    const wheelW = 0.22;
    const shadowGeo = new PlaneGeometry(w * 1.24, spec.length * 1.06);
    shadowGeo.rotateX(-Math.PI / 2);

    const tyreGeo = new CylinderGeometry(spec.wheelRadius, spec.wheelRadius, wheelW, 24);
    tyreGeo.rotateZ(Math.PI / 2);

    const rimGeo = new CylinderGeometry(spec.wheelRadius * 0.64, spec.wheelRadius * 0.64, wheelW + 0.015, 18);
    rimGeo.rotateZ(Math.PI / 2);

    const hubGeo = new CylinderGeometry(spec.wheelRadius * 0.22, spec.wheelRadius * 0.22, wheelW + 0.025, 12);
    hubGeo.rotateZ(Math.PI / 2);

    const geos: SharedCategoryGeos = {
      shadowGeo,
      bodyGeo: extrudeSideProfile(spec.bodyProfile, w * 0.94, 0.06),
      glassGeo: extrudeSideProfile(spec.glassProfile, w * 0.96, 0.02),
      lowerWinGeo: def.category === 'bus' ? new BoxGeometry(w * 0.92, 0.95, 0.08) : undefined,
      mirrorGeo: def.category !== 'bus' ? new BoxGeometry(0.16, 0.1, 0.14) : undefined,
      grilleGeo: new BoxGeometry(w * 0.46, 0.24, 0.06),
      hlGeo: new BoxGeometry(w * 0.18, 0.13, 0.06),
      tlGeo: new BoxGeometry(w * 0.22, 0.14, 0.06),
      tyreGeo,
      rimGeo,
      hubGeo,
      plateGeo: new PlaneGeometry(0.68, 0.15),
    };
    this.geoCache.set(key, geos);
    return geos;
  }

  public dispose(): void {
    for (const entry of this.geoCache.values()) {
      entry.shadowGeo.dispose();
      entry.bodyGeo.dispose();
      entry.glassGeo.dispose();
      entry.lowerWinGeo?.dispose();
      entry.mirrorGeo?.dispose();
      entry.grilleGeo.dispose();
      entry.hlGeo.dispose();
      entry.tlGeo.dispose();
      entry.tyreGeo.dispose();
      entry.rimGeo.dispose();
      entry.hubGeo.dispose();
      entry.plateGeo.dispose();
    }
    this.geoCache.clear();
  }
}

export function makeShadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0, 'rgba(10, 15, 28, 0.72)');
  grad.addColorStop(0.6, 'rgba(10, 15, 28, 0.34)');
  grad.addColorStop(1, 'rgba(10, 15, 28, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new ThreeCanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function createWheel(
  geos: SharedCategoryGeos,
  tyreMat: MeshStandardMaterial,
  rimMat: MeshStandardMaterial,
  hubMat: MeshStandardMaterial
): Group {
  const g = new ThreeGroup();
  g.add(
    new ThreeMesh(geos.tyreGeo, tyreMat),
    new ThreeMesh(geos.rimGeo, rimMat),
    new ThreeMesh(geos.hubGeo, hubMat)
  );
  return g;
}

/**
 * Extrudes a 2D side-profile shape (x = Z forward, y = Y up) centred along vehicle X.
 */
function extrudeSideProfile(
  points: Array<[number, number]>,
  width: number,
  bevelSize = 0.05
): BufferGeometry {
  const shape = new Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();

  const innerW = Math.max(0.1, width - bevelSize * 2);
  const geo = new ExtrudeGeometry(shape, {
    depth: innerW,
    bevelEnabled: bevelSize > 0,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 3,
    curveSegments: 8,
  });

  // ExtrudeGeometry extrudes along +Z from 0..innerW.
  // Rotate so shape X -> +Z (forward), shape Y -> +Y (up), extrusion -> centred X.
  geo.translate(0, 0, -innerW / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

interface ProfileSpec {
  length: number;
  height: number;
  wheelRadius: number;
  bodyProfile: Array<[number, number]>;
  glassProfile: Array<[number, number]>;
  plateY: number;
  frontPlateZ: number;
  rearPlateZ: number;
  headlightY: number;
  taillightY: number;
}

function getProfileSpec(category: VehicleDefinition['category']): ProfileSpec {
  switch (category) {
    case 'hgv':
      return {
        length: 12.2,
        height: 4.1,
        wheelRadius: 0.5,
        bodyProfile: [
          [-6.1, 0.42],
          [3.6, 0.42],
          [3.6, 0.78],
          [5.95, 0.78],
          [6.1, 1.3],
          [5.95, 3.05],
          [5.4, 3.35],
          [3.8, 3.35],
          [3.6, 4.05],
          [-5.95, 4.1],
          [-6.1, 3.85],
        ],
        glassProfile: [
          [4.65, 1.75],
          [5.85, 1.75],
          [5.65, 2.7],
          [4.65, 2.7],
        ],
        plateY: 0.58,
        frontPlateZ: 6.14,
        rearPlateZ: -6.14,
        headlightY: 0.96,
        taillightY: 0.88,
      };
    case 'bus':
      return {
        length: 10.2,
        height: 4.35,
        wheelRadius: 0.48,
        bodyProfile: [
          [-5.1, 0.35],
          [5.0, 0.35],
          [5.1, 1.35],
          [4.95, 4.1],
          [4.6, 4.35],
          [-4.85, 4.35],
          [-5.1, 4.0],
        ],
        glassProfile: [
          [-4.7, 2.55],
          [4.75, 2.55],
          [4.68, 3.85],
          [-4.65, 3.85],
        ],
        plateY: 0.56,
        frontPlateZ: 5.14,
        rearPlateZ: -5.14,
        headlightY: 0.85,
        taillightY: 0.95,
      };
    case 'van':
      return {
        length: 5.0,
        height: 2.32,
        wheelRadius: 0.35,
        bodyProfile: [
          [-2.5, 0.24],
          [2.48, 0.24],
          [2.5, 0.95],
          [1.95, 1.32],
          [1.25, 2.24],
          [-2.35, 2.3],
          [-2.5, 1.95],
        ],
        glassProfile: [
          [0.45, 1.35],
          [1.82, 1.35],
          [1.22, 2.12],
          [0.45, 2.12],
        ],
        plateY: 0.52,
        frontPlateZ: 2.54,
        rearPlateZ: -2.54,
        headlightY: 0.86,
        taillightY: 1.05,
      };
    case 'suv':
      return {
        length: 4.45,
        height: 1.68,
        wheelRadius: 0.36,
        bodyProfile: [
          [-2.22, 0.24],
          [2.18, 0.24],
          [2.22, 0.85],
          [1.85, 1.06],
          [1.1, 1.12],
          [0.48, 1.64],
          [-1.55, 1.64],
          [-2.12, 1.12],
          [-2.22, 0.85],
        ],
        glassProfile: [
          [-1.65, 1.08],
          [1.02, 1.08],
          [0.45, 1.56],
          [-1.48, 1.56],
        ],
        plateY: 0.52,
        frontPlateZ: 2.25,
        rearPlateZ: -2.25,
        headlightY: 0.86,
        taillightY: 0.98,
      };
    case 'ev':
      return {
        length: 4.65,
        height: 1.44,
        wheelRadius: 0.33,
        bodyProfile: [
          [-2.32, 0.18],
          [2.28, 0.18],
          [2.32, 0.65],
          [1.85, 0.88],
          [1.05, 0.96],
          [0.25, 1.42],
          [-1.1, 1.42],
          [-2.05, 1.02],
          [-2.32, 0.78],
        ],
        glassProfile: [
          [-1.78, 0.96],
          [0.98, 0.96],
          [0.24, 1.38],
          [-1.08, 1.38],
        ],
        plateY: 0.44,
        frontPlateZ: 2.35,
        rearPlateZ: -2.35,
        headlightY: 0.74,
        taillightY: 0.86,
      };
    case 'saloon':
      return {
        length: 4.68,
        height: 1.44,
        wheelRadius: 0.33,
        bodyProfile: [
          [-2.34, 0.19],
          [2.3, 0.19],
          [2.34, 0.68],
          [1.88, 0.92],
          [1.02, 0.98],
          [0.34, 1.42],
          [-1.08, 1.42],
          [-1.78, 0.98],
          [-2.3, 0.94],
          [-2.34, 0.72],
        ],
        glassProfile: [
          [-1.65, 0.98],
          [0.95, 0.98],
          [0.32, 1.36],
          [-1.05, 1.36],
        ],
        plateY: 0.44,
        frontPlateZ: 2.36,
        rearPlateZ: -2.36,
        headlightY: 0.74,
        taillightY: 0.86,
      };
    case 'supermini':
      return {
        length: 3.62,
        height: 1.48,
        wheelRadius: 0.29,
        bodyProfile: [
          [-1.81, 0.18],
          [1.77, 0.18],
          [1.81, 0.7],
          [1.48, 0.94],
          [0.85, 1.0],
          [0.28, 1.46],
          [-1.25, 1.46],
          [-1.72, 0.98],
          [-1.81, 0.72],
        ],
        glassProfile: [
          [-1.38, 0.96],
          [0.8, 0.96],
          [0.26, 1.38],
          [-1.18, 1.38],
        ],
        plateY: 0.42,
        frontPlateZ: 1.84,
        rearPlateZ: -1.84,
        headlightY: 0.74,
        taillightY: 0.86,
      };
    case 'taxi':
      return {
        length: 4.86,
        height: 1.86,
        wheelRadius: 0.35,
        bodyProfile: [
          [-2.43, 0.22],
          [2.39, 0.22],
          [2.43, 0.84],
          [2.05, 1.08],
          [1.25, 1.14],
          [0.68, 1.82],
          [-1.85, 1.82],
          [-2.35, 1.16],
          [-2.43, 0.86],
        ],
        glassProfile: [
          [-1.92, 1.12],
          [1.18, 1.12],
          [0.64, 1.74],
          [-1.78, 1.74],
        ],
        plateY: 0.5,
        frontPlateZ: 2.46,
        rearPlateZ: -2.46,
        headlightY: 0.84,
        taillightY: 0.96,
      };
    case 'hatchback':
    default:
      return {
        length: 4.05,
        height: 1.48,
        wheelRadius: 0.31,
        bodyProfile: [
          [-2.02, 0.19],
          [1.98, 0.19],
          [2.02, 0.72],
          [1.65, 0.94],
          [0.95, 1.0],
          [0.32, 1.46],
          [-1.4, 1.46],
          [-1.92, 0.98],
          [-2.02, 0.72],
        ],
        glassProfile: [
          [-1.55, 0.96],
          [0.88, 0.96],
          [0.3, 1.38],
          [-1.34, 1.38],
        ],
        plateY: 0.44,
        frontPlateZ: 2.05,
        rearPlateZ: -2.05,
        headlightY: 0.76,
        taillightY: 0.88,
      };
  }
}

export function buildVehicleMesh(
  def: VehicleDefinition,
  colorHex: string,
  shadowTex?: CanvasTexture,
  assetPool?: ThreeAssetPool
): BuiltVehicleMesh {
  const group = new ThreeGroup();
  const spec = getProfileSpec(def.category);
  const w = def.widthMetres;
  const localPool = assetPool ?? new ThreeAssetPool();
  const geos = localPool.getGeometries(def, spec);

  const paintMat = new ThreeMeshStandardMaterial({
    color: new Color(colorHex),
    metalness: def.category === 'bus' || def.category === 'van' ? 0.18 : 0.46,
    roughness: def.category === 'bus' || def.category === 'van' ? 0.38 : 0.25,
  });

  const glassMat = new ThreeMeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.88,
    roughness: 0.1,
  });

  const trimMat = new ThreeMeshStandardMaterial({
    color: 0x111827,
    roughness: 0.78,
  });

  const brakeMat = new ThreeMeshStandardMaterial({
    color: 0x991b1b,
    emissive: new Color(0xff1e1e),
    emissiveIntensity: 0.25,
    roughness: 0.28,
  });

  const headMat = new ThreeMeshStandardMaterial({
    color: 0xf8fafc,
    emissive: new Color(0xfef9c3),
    emissiveIntensity: 0.9,
    roughness: 0.18,
  });

  // Soft ground shadow (scoped to the owning WebGLRenderer context)
  const shadowMat = new ThreeMeshBasicMaterial({
    map: shadowTex ?? null,
    transparent: true,
    depthWrite: false,
  });
  const shadow = new ThreeMesh(geos.shadowGeo, shadowMat);
  shadow.position.y = 0.015;
  group.add(shadow);

  // Sculpted bevelled body (shared pooled geometry)
  group.add(new ThreeMesh(geos.bodyGeo, paintMat));

  // Sculpted glass cabin (shared pooled geometry)
  group.add(new ThreeMesh(geos.glassGeo, glassMat));

  // Lower bus windscreen on double-decker
  if (geos.lowerWinGeo) {
    const lowerWin = new ThreeMesh(geos.lowerWinGeo, glassMat);
    lowerWin.position.set(0, 1.45, spec.frontPlateZ - 0.04);
    group.add(lowerWin);
  }

  // Wing mirrors
  if (geos.mirrorGeo) {
    for (const side of [-1, 1]) {
      const m = new ThreeMesh(geos.mirrorGeo, paintMat);
      m.position.set(side * (w * 0.51), spec.headlightY + 0.26, spec.length * 0.14);
      group.add(m);
    }
  }

  // Front grille
  const grille = new ThreeMesh(geos.grilleGeo, trimMat);
  grille.position.set(0, spec.headlightY - 0.06, spec.frontPlateZ + 0.05);
  group.add(grille);

  // Headlights (+Z front)
  for (const side of [-1, 1]) {
    const hl = new ThreeMesh(geos.hlGeo, headMat);
    hl.position.set(side * (w * 0.35), spec.headlightY, spec.frontPlateZ + 0.055);
    group.add(hl);
  }

  // Taillights (-Z rear)
  for (const side of [-1, 1]) {
    const tl = new ThreeMesh(geos.tlGeo, brakeMat);
    tl.position.set(side * (w * 0.35), spec.taillightY, spec.rearPlateZ - 0.055);
    group.add(tl);
  }

  // 4 Wheels (shared pooled geometries AND 3 shared wheel materials per vehicle instead of 12)
  const tyreMat = new ThreeMeshStandardMaterial({ color: 0x171717, roughness: 0.88 });
  const rimMat = new ThreeMeshStandardMaterial({
    color: 0xdbeafe,
    metalness: 0.82,
    roughness: 0.2,
  });
  const hubMat = new ThreeMeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.4 });
  const wheels: Group[] = [];
  const wheelZ = spec.length * 0.31;
  const wheelX = w * 0.46;
  for (const wz of [wheelZ, -wheelZ]) {
    for (const wx of [-wheelX, wheelX]) {
      const wheel = createWheel(geos, tyreMat, rimMat, hubMat);
      wheel.position.set(wx, spec.wheelRadius, wz);
      group.add(wheel);
      wheels.push(wheel);
    }
  }

  // Crisp Front & Rear Number Plates (clear of the 0.06m ExtrudeGeometry bevel, with polygonOffset to prevent z-fighting)
  const frontPlateMat = new ThreeMeshBasicMaterial({
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const rearPlateMat = new ThreeMeshBasicMaterial({
    color: 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const frontPlateMesh = new ThreeMesh(geos.plateGeo, frontPlateMat);
  frontPlateMesh.position.set(0, spec.plateY, spec.frontPlateZ + 0.095);
  group.add(frontPlateMesh);

  const rearPlateMesh = new ThreeMesh(geos.plateGeo, rearPlateMat);
  rearPlateMesh.rotation.y = Math.PI;
  rearPlateMesh.position.set(0, spec.plateY + 0.04, spec.rearPlateZ - 0.095);
  group.add(rearPlateMesh);

  const fadeMaterialSet = new Set<Material>([
    paintMat,
    glassMat,
    trimMat,
    brakeMat,
    headMat,
    frontPlateMat,
    rearPlateMat,
  ]);
  for (const wheel of wheels) {
    wheel.traverse((obj) => {
      if (obj instanceof ThreeMesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) fadeMaterialSet.add(m);
      }
    });
  }

  return {
    group,
    paintMat,
    brakeMat,
    shadowMat,
    fadeMaterials: [...fadeMaterialSet],
    frontPlateMesh,
    rearPlateMesh,
    wheels,
    lengthM: spec.length,
    heightM: spec.height,
  };
}
