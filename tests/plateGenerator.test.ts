import { describe, expect, it } from 'vitest';
import {
  generatePlate,
  getValidGbAgeCodes,
  getValidRoiHalfYears,
} from '../src/engine/plate/generator';

describe('Plate Engine — Strict Real-World Date Validation', () => {
  it('never generates future GB age codes before March 1', () => {
    const feb2026 = new Date('2026-02-15T12:00:00Z');
    const codes = getValidGbAgeCodes(feb2026).map((c) => c.code);
    expect(codes).toContain('75'); // Sept 2025
    expect(codes).not.toContain('26'); // March 2026 not yet released
    expect(codes).not.toContain('76'); // Sept 2026 not yet released
  });

  it('unlocks March YY on March 1 and YY+50 on September 1', () => {
    const mar2026 = new Date('2026-03-01T00:00:00Z');
    const marCodes = getValidGbAgeCodes(mar2026).map((c) => c.code);
    expect(marCodes).toContain('26');
    expect(marCodes).not.toContain('76');

    const dec2026 = new Date('2026-12-16T14:00:00Z');
    const decCodes = getValidGbAgeCodes(dec2026).map((c) => c.code);
    expect(decCodes).toContain('26');
    expect(decCodes).toContain('76');
    expect(decCodes).not.toContain('27');
    expect(decCodes).not.toContain('77');
  });

  it('never generates future ROI half-year codes', () => {
    const may2026 = new Date('2026-05-10T12:00:00Z');
    const mayCodes = getValidRoiHalfYears(may2026).map((c) => c.code);
    expect(mayCodes).toContain('261');
    expect(mayCodes).not.toContain('262');
    expect(mayCodes).not.toContain('271');

    const aug2026 = new Date('2026-08-10T12:00:00Z');
    const augCodes = getValidRoiHalfYears(aug2026).map((c) => c.code);
    expect(augCodes).toContain('261');
    expect(augCodes).toContain('262');
    expect(augCodes).not.toContain('271');
  });

  it('generates 1,000 GB current plates with zero invalid letters or future years', () => {
    const now = new Date('2026-12-16T14:00:00Z');
    const validAges = new Set(getValidGbAgeCodes(now).map((c) => c.code));

    for (let i = 0; i < 1000; i++) {
      const plate = generatePlate({ now, forceFormat: 'gb-current' });
      // Memory tag: valid DVLA region + A-Y (excl. I, Q, Z); Suffix: A-Z (excl. I, Q)
      expect(plate.text).toMatch(/^[ABCDEFGHKLMNOPRSVWY][A-HJ-PR-Y]\d{2} [A-HJ-PR-Z]{3}$/);
      const ageCode = plate.text.slice(2, 4);
      expect(validAges.has(ageCode)).toBe(true);
      expect(plate.frontBg).toBe('#f8fafc');
      expect(plate.rearBg).toBe('#facc15');
    }
  });

  it('generates ROI plates with white front and white rear', () => {
    const now = new Date('2026-12-16T14:00:00Z');
    for (let i = 0; i < 100; i++) {
      const plate = generatePlate({ now, forceFormat: 'roi' });
      expect(plate.frontBg).toBe('#f8fafc');
      expect(plate.rearBg).toBe('#f8fafc');
      expect(plate.sideBand).toBe('irl-eu');
      expect(plate.topLabel).toBeTruthy();
    }
  });

  it('generates all UK/ROI/foreign formats without throwing', () => {
    const formats = [
      'gb-current',
      'gb-ni',
      'gb-prefix',
      'gb-suffix',
      'gb-dateless',
      'roi',
      'foreign-fr',
      'foreign-de',
      'foreign-nl',
      'foreign-pl',
      'foreign-es',
      'foreign-be',
      'uk-diplomatic',
    ] as const;

    for (const fmt of formats) {
      const plate = generatePlate({ forceFormat: fmt });
      expect(plate.text.length).toBeGreaterThan(3);
    }
  });
});
