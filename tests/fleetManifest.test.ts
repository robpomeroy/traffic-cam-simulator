import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isValidVehicleDefinition } from '../src/engine/vehicles/catalog';

const PUBLIC_DIR = path.resolve('public');
const FLEET_PATH = path.join(PUBLIC_DIR, 'assets/vehicles/fleet.json');
const FORBIDDEN_BUILD_FIELDS = ['sha256', 'cropWidth', 'brakeChecked'] as const;

type Point = [number, number];
interface PlateQuad {
  tl: Point;
  tr: Point;
  br: Point;
  bl: Point;
}
interface AngleEntry {
  src: string;
  paintMaskSrc?: string;
  brakeOverlaySrc?: string;
  width: number;
  height: number;
  yawDeg?: number;
  widthScale?: number;
  plateQuad: PlateQuad;
  [key: string]: unknown;
}
interface FleetEntry {
  id: string;
  producer?: string;
  makeModel: string;
  category: string;
  widthMetres: number;
  ukWeight: number;
  front: AngleEntry;
  rear: AngleEntry;
  frontViews?: AngleEntry[];
  rearViews?: AngleEntry[];
}

function assertValidQuad(label: string, q: PlateQuad) {
  for (const corner of [q.tl, q.tr, q.br, q.bl]) {
    expect(corner, `${label} corner`).toHaveLength(2);
    expect(corner[0], `${label} x in [0,1]`).toBeGreaterThanOrEqual(0);
    expect(corner[0], `${label} x in [0,1]`).toBeLessThanOrEqual(1);
    expect(corner[1], `${label} y in [0,1]`).toBeGreaterThanOrEqual(0);
    expect(corner[1], `${label} y in [0,1]`).toBeLessThanOrEqual(1);
  }
  expect(q.tl[0], `${label} tl.x < tr.x`).toBeLessThan(q.tr[0]);
  expect(q.bl[0], `${label} bl.x < br.x`).toBeLessThan(q.br[0]);
  expect(q.tl[1], `${label} tl.y < bl.y`).toBeLessThan(q.bl[1]);
  expect(q.tr[1], `${label} tr.y < br.y`).toBeLessThan(q.br[1]);
}

function assertAngleValid(label: string, angle: AngleEntry, isYaw: boolean) {
  for (const key of FORBIDDEN_BUILD_FIELDS) {
    expect(angle, `${label} must not leak build field "${key}"`).not.toHaveProperty(key);
  }
  expect(angle.width, `${label} width`).toBeGreaterThan(0);
  expect(angle.height, `${label} height`).toBeGreaterThan(0);
  if (isYaw) {
    expect(angle.widthScale, `${label} widthScale`).toBeGreaterThan(0);
    expect(angle.widthScale, `${label} widthScale`).toBeLessThanOrEqual(4);
  }
  assertValidQuad(label, angle.plateQuad);
  for (const ref of [angle.src, angle.paintMaskSrc, angle.brakeOverlaySrc]) {
    if (!ref) continue;
    const abs = path.join(PUBLIC_DIR, ref.replace(/^\/+/, ''));
    expect(fs.existsSync(abs), `${label} referenced asset missing: ${ref}`).toBe(true);
  }
}

describe('public/assets/vehicles/fleet.json integrity', () => {
  const fleet = JSON.parse(fs.readFileSync(FLEET_PATH, 'utf8')) as FleetEntry[];

  it('has unique IDs and valid dimensions/weights for every vehicle', () => {
    const ids = new Set<string>();
    expect(fleet.length).toBeGreaterThan(0);
    for (const v of fleet) {
      expect(ids.has(v.id), `duplicate id ${v.id}`).toBe(false);
      ids.add(v.id);
      expect(v.widthMetres).toBeGreaterThan(0);
      expect(v.ukWeight).toBeGreaterThan(0);
    }
  });

  it('validates all entries with isValidVehicleDefinition, file existence, quad winding, and no leaked build fields', () => {
    for (const v of fleet) {
      expect(isValidVehicleDefinition(v), `${v.id} must satisfy catalog contract`).toBe(true);
      assertAngleValid(`${v.id}.front`, v.front, false);
      assertAngleValid(`${v.id}.rear`, v.rear, false);
      for (const y of v.frontViews ?? []) {
        assertAngleValid(`${v.id}.front-${y.yawDeg}`, y, true);
      }
      for (const y of v.rearViews ?? []) {
        assertAngleValid(`${v.id}.rear-${y.yawDeg}`, y, true);
      }
    }
  });

  it('includes a valid CC-BY attribution in src/data/credits.json for every blender vehicle', () => {
    const creditsPath = path.resolve('src/data/credits.json');
    const credits = JSON.parse(fs.readFileSync(creditsPath, 'utf8')) as Array<{
      id: string;
      vehicle: string;
      sourceName: string;
      sourceUrl: string;
      author: string;
      authorUrl: string;
      license: string;
    }>;
    const creditsById = new Map(credits.map((c) => [c.id, c]));
    expect(creditsById.size, 'duplicate id in src/data/credits.json').toBe(credits.length);
    for (const v of fleet) {
      if (v.producer === 'blender') {
        const credit = creditsById.get(v.id);
        expect(credit, `missing credit entry in src/data/credits.json for "${v.id}"`).toBeDefined();
        expect(credit!.vehicle?.trim().length, `${v.id} credit.vehicle`).toBeGreaterThan(0);
        expect(credit!.sourceName?.trim().length, `${v.id} credit.sourceName`).toBeGreaterThan(0);
        expect(credit!.author?.trim().length, `${v.id} credit.author`).toBeGreaterThan(0);
        expect(credit!.sourceUrl, `${v.id} credit.sourceUrl`).toMatch(/^https:\/\//);
        expect(credit!.authorUrl, `${v.id} credit.authorUrl`).toMatch(/^https:\/\//);
        expect(credit!.license, `${v.id} credit.license`).toMatch(/CC Attribution|CC-BY/i);
      }
    }
  });
});
