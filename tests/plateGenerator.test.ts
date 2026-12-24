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

  it('respects Europe/London GMT/BST release boundaries regardless of host timezone', () => {
    // 2026-02-28 23:59:59 GMT -> still February in UK
    const beforeMar = getValidGbAgeCodes(new Date('2026-02-28T23:59:59Z')).map((c) => c.code);
    expect(beforeMar).not.toContain('26');

    // 2026-03-01 00:00:00 GMT -> March in UK
    const atMar = getValidGbAgeCodes(new Date('2026-03-01T00:00:00Z')).map((c) => c.code);
    expect(atMar).toContain('26');

    // 2026-08-31 22:59:59Z == 2026-08-31 23:59:59 BST -> still August in UK
    const beforeSep = getValidGbAgeCodes(new Date('2026-08-31T22:59:59Z')).map((c) => c.code);
    expect(beforeSep).not.toContain('76');

    // 2026-08-31 23:00:00Z == 2026-09-01 00:00:00 BST -> September in UK
    const atSep = getValidGbAgeCodes(new Date('2026-08-31T23:00:00Z')).map((c) => c.code);
    expect(atSep).toContain('76');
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
      expect(plate.text.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('allows valid short dateless plates such as A 1', () => {
    const values = [0.8, 0, 0];
    let idx = 0;
    const plate = generatePlate({
      forceFormat: 'gb-dateless',
      rng: () => values[idx++ % values.length],
    });
    expect(plate.text).toBe('A 1');
    expect(plate.text.length).toBe(3);
  });

  it('excludes Z from historic prefix/suffix plates and keeps dateless letters grouped', () => {
    for (let i = 0; i < 300; i++) {
      const prefix = generatePlate({ forceFormat: 'gb-prefix' });
      expect(prefix.text).toMatch(/^[ABCDEFGHJKLMNOPRSTUVWXY]\d{1,3} [ABCDEFGHJKLMNOPRSTUVWXY]{3}$/);

      const suffix = generatePlate({ forceFormat: 'gb-suffix' });
      expect(suffix.text).toMatch(/^[ABCDEFGHJKLMNOPRSTUVWXY]{3} \d{1,3}[ABCDEFGHJKLMNOPRSTUVWXY]$/);

      const dateless = generatePlate({ forceFormat: 'gb-dateless' });
      // Must be a single letter group and a single digit group in either order
      expect(dateless.text).toMatch(/^(\d{1,3} [A-Z]{2}|[A-Z]{2} \d{1,3}|[A-Z] \d{1,3})$/);
    }
  });

  it('excludes vowels from Spanish and Dutch visitor plates', () => {
    for (let i = 0; i < 200; i++) {
      const es = generatePlate({ forceFormat: 'foreign-es' });
      expect(es.text).toMatch(/^\d{4} [BCDFGHJKLMNPRSTVWXYZ]{3}$/);

      const nl = generatePlate({ forceFormat: 'foreign-nl' });
      expect(nl.text).toMatch(/^[GHJKLMNPRSTVXZ]-\d{3}-[GHJKLMNPRSTVXZ]{2}$/);
    }
  });

  it('clamps misconfigured clocks (pre-2001, pre-2013, post-2049) without throwing', () => {
    const dates = [
      new Date('1970-01-01T00:00:00Z'),
      new Date('2000-01-01T00:00:00Z'),
      new Date('2012-06-01T00:00:00Z'),
      new Date('2055-06-01T00:00:00Z'),
    ];
    for (const now of dates) {
      const gbCodes = getValidGbAgeCodes(now);
      expect(gbCodes.length).toBeGreaterThan(0);
      expect(gbCodes.every((c) => c.code.length === 2)).toBe(true);
      const roiCodes = getValidRoiHalfYears(now);
      expect(roiCodes.length).toBeGreaterThan(0);
      expect(generatePlate({ now, forceFormat: 'gb-current' }).text.length).toBeGreaterThanOrEqual(7);
      expect(generatePlate({ now, forceFormat: 'roi' }).text.length).toBeGreaterThanOrEqual(7);
    }
  });

  it('enforces GB classic pre-1980 rule and blocks banned trigrams across GB, ES, and BE', () => {
    const banned = new Set(['ASS', 'BUM', 'FUK', 'SEX', 'SHT', 'TIT', 'VAG', 'WTF']);
    for (let i = 0; i < 400; i++) {
      const gb = generatePlate({ forceFormat: 'gb-current' });
      expect(banned.has(gb.text.slice(-3))).toBe(false);

      const es = generatePlate({ forceFormat: 'foreign-es' });
      expect(banned.has(es.text.slice(-3))).toBe(false);

      const be = generatePlate({ forceFormat: 'foreign-be' });
      const beMid = be.text.split('-')[1] ?? '';
      expect(banned.has(beMid)).toBe(false);

      const suffix = generatePlate({ forceFormat: 'gb-suffix', isClassic: true });
      if (suffix.isClassic) {
        expect(suffix.year).toBeLessThan(1980);
      }
    }
  });
});
