import { versionedAssetUrl } from '../assets';
import type { VehicleDefinition } from '../types';

export const UK_VEHICLE_CATALOG: VehicleDefinition[] = [
  {
    id: 'uk-hatchback',
    makeModel: 'Ford Fiesta / Compact Hatchback',
    category: 'hatchback',
    isElectric: false,
    isClassic: false,
    allowRecolor: true,
    colors: ['#cbd5e1', '#1e293b', '#2563eb', '#dc2626', '#f8fafc', '#475569'],
    ukWeight: 36,
    widthMetres: 1.82,
    front: {
      src: '/assets/vehicles/hatchback-front.webp',
      paintMaskSrc: '/assets/vehicles/hatchback-front-mask.png',
      width: 640,
      height: 538,
      plateQuad: {
        tl: [0.342, 0.716],
        tr: [0.656, 0.716],
        br: [0.656, 0.794],
        bl: [0.341, 0.794],
      },
    },
    rear: {
      src: '/assets/vehicles/hatchback-rear.webp',
      paintMaskSrc: '/assets/vehicles/hatchback-rear-mask.png',
      brakeOverlaySrc: '/assets/vehicles/hatchback-rear-brakes.webp',
      width: 640,
      height: 642,
      plateQuad: {
        tl: [0.344, 0.530],
        tr: [0.658, 0.531],
        br: [0.656, 0.598],
        bl: [0.341, 0.597],
      },
    },
  },
  {
    id: 'uk-suv',
    makeModel: 'Nissan Qashqai / Family SUV',
    category: 'suv',
    isElectric: false,
    isClassic: false,
    allowRecolor: true,
    colors: ['#94a3b8', '#0f172a', '#1d4ed8', '#b91c1c', '#f1f5f9', '#065f46'],
    ukWeight: 32,
    widthMetres: 1.92,
    front: {
      src: '/assets/vehicles/suv-front.webp',
      paintMaskSrc: '/assets/vehicles/suv-front-mask.png',
      width: 640,
      height: 535,
      plateQuad: {
        tl: [0.345, 0.682],
        tr: [0.656, 0.682],
        br: [0.656, 0.753],
        bl: [0.347, 0.755],
      },
    },
    rear: {
      src: '/assets/vehicles/suv-rear.webp',
      paintMaskSrc: '/assets/vehicles/suv-rear-mask.png',
      brakeOverlaySrc: '/assets/vehicles/suv-rear-brakes.webp',
      width: 640,
      height: 567,
      plateQuad: {
        tl: [0.347, 0.485],
        tr: [0.652, 0.485],
        br: [0.655, 0.552],
        bl: [0.347, 0.554],
      },
    },
  },
  {
    id: 'uk-van',
    makeModel: 'Ford Transit / Commercial Van',
    category: 'van',
    isElectric: false,
    isClassic: false,
    allowRecolor: false,
    colors: ['#f8fafc'],
    ukWeight: 16,
    widthMetres: 2.08,
    front: {
      src: '/assets/vehicles/van-front.webp',
      width: 680,
      height: 651,
      plateQuad: {
        tl: [0.375, 0.775],
        tr: [0.625, 0.775],
        br: [0.625, 0.848],
        bl: [0.375, 0.848],
      },
    },
    rear: {
      src: '/assets/vehicles/van-rear.webp',
      brakeOverlaySrc: '/assets/vehicles/van-rear-brakes.webp',
      width: 680,
      height: 831,
      plateQuad: {
        tl: [0.215, 0.815],
        tr: [0.456, 0.815],
        br: [0.456, 0.863],
        bl: [0.215, 0.863],
      },
    },
  },
  {
    id: 'uk-ev-saloon',
    makeModel: 'Tesla Model 3 / Electric Saloon',
    category: 'ev',
    isElectric: true,
    isClassic: false,
    allowRecolor: true,
    colors: ['#f8fafc', '#1e293b', '#2563eb', '#dc2626', '#64748b'],
    ukWeight: 11,
    widthMetres: 1.88,
    front: {
      src: '/assets/vehicles/ev-front.webp',
      paintMaskSrc: '/assets/vehicles/ev-front-mask.png',
      width: 640,
      height: 482,
      plateQuad: {
        tl: [0.350, 0.724],
        tr: [0.650, 0.724],
        br: [0.650, 0.812],
        bl: [0.350, 0.812],
      },
    },
    rear: {
      src: '/assets/vehicles/ev-rear.webp',
      paintMaskSrc: '/assets/vehicles/ev-rear-mask.png',
      brakeOverlaySrc: '/assets/vehicles/ev-rear-brakes.webp',
      width: 640,
      height: 546,
      plateQuad: {
        tl: [0.352, 0.630],
        tr: [0.648, 0.630],
        br: [0.647, 0.703],
        bl: [0.353, 0.703],
      },
    },
  },
  {
    id: 'uk-london-bus',
    makeModel: 'London Double-Decker Bus',
    category: 'bus',
    isElectric: false,
    isClassic: false,
    allowRecolor: false,
    colors: ['#dc2626'],
    ukWeight: 6,
    widthMetres: 2.55,
    front: {
      src: '/assets/vehicles/bus-front.webp',
      width: 760,
      height: 1322,
      plateQuad: {
        tl: [0.411, 0.909],
        tr: [0.590, 0.909],
        br: [0.590, 0.929],
        bl: [0.411, 0.929],
      },
    },
    rear: {
      src: '/assets/vehicles/bus-rear.webp',
      brakeOverlaySrc: '/assets/vehicles/bus-rear-brakes.webp',
      width: 760,
      height: 1310,
      plateQuad: {
        tl: [0.387, 0.785],
        tr: [0.608, 0.785],
        br: [0.608, 0.813],
        bl: [0.387, 0.813],
      },
    },
  },
];

const VALID_CATEGORIES = new Set<VehicleDefinition['category']>([
  'hatchback',
  'supermini',
  'saloon',
  'suv',
  'van',
  'ev',
  'bus',
  'taxi',
  'hgv',
]);

function isSafeLocalAssetPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/assets/vehicles/') &&
    !value.includes('..') &&
    !value.includes('//')
  );
}

function isValidPlateQuad(q: unknown): boolean {
  if (!q || typeof q !== 'object') return false;
  const quad = q as Record<string, unknown>;
  for (const corner of ['tl', 'tr', 'br', 'bl']) {
    const pt = quad[corner];
    if (
      !Array.isArray(pt) ||
      pt.length !== 2 ||
      typeof pt[0] !== 'number' ||
      typeof pt[1] !== 'number' ||
      !Number.isFinite(pt[0]) ||
      !Number.isFinite(pt[1]) ||
      pt[0] < 0 ||
      pt[0] > 1 ||
      pt[1] < 0 ||
      pt[1] > 1
    ) {
      return false;
    }
  }
  return true;
}

function isValidAngle(angle: unknown): boolean {
  if (!angle || typeof angle !== 'object') return false;
  const a = angle as Record<string, unknown>;
  if (!isSafeLocalAssetPath(a.src)) return false;
  if (a.paintMaskSrc !== undefined && !isSafeLocalAssetPath(a.paintMaskSrc)) return false;
  if (a.brakeOverlaySrc !== undefined && !isSafeLocalAssetPath(a.brakeOverlaySrc)) return false;
  if (
    typeof a.width !== 'number' ||
    typeof a.height !== 'number' ||
    !Number.isFinite(a.width) ||
    !Number.isFinite(a.height) ||
    a.width <= 0 ||
    a.height <= 0
  ) {
    return false;
  }
  return isValidPlateQuad(a.plateQuad);
}

function isValidYawAngle(angle: unknown): boolean {
  if (!isValidAngle(angle)) return false;
  const a = angle as Record<string, unknown>;
  if (typeof a.yawDeg !== 'number' || !Number.isFinite(a.yawDeg) || a.yawDeg < 0 || a.yawDeg > 45) {
    return false;
  }
  if (
    a.widthScale !== undefined &&
    (typeof a.widthScale !== 'number' ||
      !Number.isFinite(a.widthScale) ||
      a.widthScale <= 0 ||
      a.widthScale > 4)
  ) {
    return false;
  }
  if (
    a.anchorX !== undefined &&
    (typeof a.anchorX !== 'number' ||
      !Number.isFinite(a.anchorX) ||
      a.anchorX < 0 ||
      a.anchorX > 1)
  ) {
    return false;
  }
  return true;
}

function isSafeLocalModelPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('/assets/models/') &&
    (value.endsWith('.glb') || value.endsWith('.gltf')) &&
    !value.includes('..') &&
    !value.includes('//')
  );
}

function isVec3Tuple(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

function isValidModel3d(model: unknown): boolean {
  if (!model || typeof model !== 'object') return false;
  const m = model as Record<string, unknown>;
  if (!isSafeLocalModelPath(m.glbSrc)) return false;
  if (!isVec3Tuple(m.frontPlatePos) || !isVec3Tuple(m.rearPlatePos)) return false;
  if (
    m.bodyMaterialNames !== undefined &&
    (!Array.isArray(m.bodyMaterialNames) || !m.bodyMaterialNames.every((s) => typeof s === 'string'))
  ) {
    return false;
  }
  if (
    m.brakeMaterialNames !== undefined &&
    (!Array.isArray(m.brakeMaterialNames) || !m.brakeMaterialNames.every((s) => typeof s === 'string'))
  ) {
    return false;
  }
  return true;
}

export function isValidVehicleDefinition(v: unknown): v is VehicleDefinition {
  if (!v || typeof v !== 'object') return false;
  const obj = v as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !/^[a-z0-9-]+$/i.test(obj.id)) return false;
  if (typeof obj.makeModel !== 'string' || obj.makeModel.trim().length === 0) return false;
  if (!VALID_CATEGORIES.has(obj.category as VehicleDefinition['category'])) return false;
  if (typeof obj.isElectric !== 'boolean' || typeof obj.isClassic !== 'boolean') return false;
  if (typeof obj.allowRecolor !== 'boolean') return false;
  if (!Array.isArray(obj.colors) || obj.colors.length === 0 || !obj.colors.every((c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))) {
    return false;
  }
  if (typeof obj.ukWeight !== 'number' || !Number.isFinite(obj.ukWeight) || obj.ukWeight < 0) return false;
  if (typeof obj.widthMetres !== 'number' || !Number.isFinite(obj.widthMetres) || obj.widthMetres <= 0) return false;
  if (obj.frontViews !== undefined && (!Array.isArray(obj.frontViews) || !obj.frontViews.every(isValidYawAngle))) {
    return false;
  }
  if (obj.rearViews !== undefined && (!Array.isArray(obj.rearViews) || !obj.rearViews.every(isValidYawAngle))) {
    return false;
  }
  if (obj.model3d !== undefined && !isValidModel3d(obj.model3d)) {
    return false;
  }
  return isValidAngle(obj.front) && isValidAngle(obj.rear);
}

/**
 * Loads any additional vehicles from /assets/vehicles/fleet.json, strictly
 * validating each entry before merging into the built-in UK_VEHICLE_CATALOG.
 */
export async function loadExtendedFleet(): Promise<VehicleDefinition[]> {
  try {
    const res = await fetch(versionedAssetUrl('/assets/vehicles/fleet.json'));
    if (!res.ok) return UK_VEHICLE_CATALOG;
    const raw: unknown = await res.json();
    if (!Array.isArray(raw)) return UK_VEHICLE_CATALOG;
    const byId = new Map<string, VehicleDefinition>(UK_VEHICLE_CATALOG.map((v) => [v.id, v]));
    for (const entry of raw) {
      if (isValidVehicleDefinition(entry)) {
        byId.set(entry.id, entry);
      }
    }
    return [...byId.values()];
  } catch {
    return UK_VEHICLE_CATALOG;
  }
}
