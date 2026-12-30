import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeValidWidthScale,
  isStaleOrMissing,
  loadBatchState,
  saveBatchState,
  shouldRebuild,
  stripAngleBuildFields,
} from '../scripts/lib/batchState.mjs';

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-batch-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('scripts/lib/batchState.mjs', () => {
  it('validates widthScale against (0, 4] and warns on out-of-range ratios', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(computeValidWidthScale(750, 600, 'car-front-10')).toBe(1.25);
    expect(computeValidWidthScale(0, 600, 'car-front-10')).toBeNull();
    expect(computeValidWidthScale(3000, 600, 'car-front-20')).toBeNull();
    expect(computeValidWidthScale(Number.NaN, 600, 'car-front-20')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('detects missing, stale, forced, and derived-output rebuild conditions', () => {
    const dir = makeTempDir();
    const raw = path.join(dir, 'raw.png');
    const out = path.join(dir, 'out.webp');
    const derived = path.join(dir, 'out-mask.png');
    fs.writeFileSync(raw, 'raw');

    const missingRaw = path.join(dir, 'missing-raw.png');
    expect(shouldRebuild(null, out)).toBe(false);
    expect(isStaleOrMissing(missingRaw, out)).toBe(false);
    expect(shouldRebuild(missingRaw, out, [derived], false)).toBe(false);
    expect(shouldRebuild(missingRaw, out, [derived], true)).toBe(false);
    expect(isStaleOrMissing(raw, out)).toBe(true);
    expect(shouldRebuild(raw, out)).toBe(true);

    fs.writeFileSync(out, 'out');
    fs.writeFileSync(derived, 'mask');
    const now = Date.now() / 1000;
    fs.utimesSync(raw, now - 10, now - 10);
    fs.utimesSync(out, now - 5, now - 5);
    fs.utimesSync(derived, now, now);

    expect(isStaleOrMissing(raw, out)).toBe(false);
    expect(shouldRebuild(raw, out, [derived], false)).toBe(false);
    expect(shouldRebuild(raw, out, [derived], true)).toBe(true);

    // Out newer than derived triggers rebuild
    fs.utimesSync(out, now + 5, now + 5);
    expect(shouldRebuild(raw, out, [derived], false)).toBe(true);
  });

  it('loads, saves, and handles corrupt or missing batch state files', () => {
    const dir = makeTempDir();
    const statePath = path.join(dir, '.batch-state.json');
    expect(loadBatchState(statePath)).toEqual({});

    saveBatchState(statePath, { 'test-car': { rearBrakeChecked: true, frontCropWidth: 910 } });
    expect(loadBatchState(statePath)).toEqual({
      'test-car': { rearBrakeChecked: true, frontCropWidth: 910 },
    });

    const nestedStatePath = path.join(dir, 'nested', 'sub', '.batch-state.json');
    saveBatchState(nestedStatePath, { 'nested-car': { rearBrakeChecked: false } });
    expect(loadBatchState(nestedStatePath)).toEqual({
      'nested-car': { rearBrakeChecked: false },
    });

    fs.writeFileSync(statePath, '{not json');
    expect(loadBatchState(statePath)).toEqual({});
  });

  it('strips internal build-pipeline fields from published sprite angles', () => {
    const raw = {
      src: '/assets/vehicles/test-rear.webp',
      width: 640,
      height: 480,
      sha256: 'abc123',
      cropWidth: 920,
      brakeChecked: true,
    };
    expect(stripAngleBuildFields(raw)).toEqual({
      src: '/assets/vehicles/test-rear.webp',
      width: 640,
      height: 480,
    });
  });
});
