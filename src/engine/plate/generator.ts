import type {
  GeneratedPlate,
  PlateFormat,
  PlateGenerateOptions,
  PlateMixWeights,
  PlateSideBand,
} from './types';
import {
  DVLA_REGIONS,
  GB_SUFFIX_LETTERS,
  GB_YEAR_LETTERS,
  NI_COUNTY_CODES,
  ROI_COUNTIES,
} from './ukData';

export const DEFAULT_UK_PLATE_WEIGHTS: PlateMixWeights = {
  gbCurrent: 78,
  gbNi: 6,
  gbPrefix: 4,
  gbSuffix: 1.5,
  gbDateless: 2.5,
  roi: 3.5,
  foreign: 4,
  diplomatic: 0.5,
};

export interface AgeCodeEntry {
  code: string;
  year: number;
}

function getUkYearMonth(now: Date): { year: number; month: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London',
      year: 'numeric',
      month: 'numeric',
    }).formatToParts(now);
    const year = Number(parts.find((p) => p.type === 'year')?.value);
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    if (Number.isFinite(year) && Number.isFinite(month)) {
      return { year, month };
    }
  } catch {
    // Fallback to UTC if Intl timeZone is unavailable
  }
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
}

/**
 * Returns all valid GB 2001+ age identifiers up to `now` (never future-dated).
 * March–August of year Y unlocks `YY` (from 2002 onwards).
 * September–February of year Y unlocks `YY + 50` (from Sept 2001 onwards).
 */
export function getValidGbAgeCodes(now: Date = new Date()): AgeCodeEntry[] {
  const { year, month } = getUkYearMonth(now);
  const entries: AgeCodeEntry[] = [];

  for (let y = 2001; y <= year; y++) {
    const yy = y % 100;
    // March release: YY (started 2002)
    if (y >= 2002) {
      if (y < year || month >= 3) {
        entries.push({ code: String(yy).padStart(2, '0'), year: y });
      }
    }
    // September release: YY + 50 (started Sept 2001)
    if (y < year || month >= 9) {
      entries.push({ code: String(yy + 50).padStart(2, '0'), year: y });
    }
  }

  return entries;
}

export interface RoiPeriodEntry {
  code: string;
  year: number;
}

/**
 * Returns all valid Republic of Ireland 2013+ half-year identifiers up to `now`.
 * Jan–Jun unlocks `YY1`, Jul–Dec unlocks `YY2`.
 */
export function getValidRoiHalfYears(now: Date = new Date()): RoiPeriodEntry[] {
  const { year, month } = getUkYearMonth(now);
  const entries: RoiPeriodEntry[] = [];

  for (let y = 2013; y <= year; y++) {
    const yy = String(y % 100).padStart(2, '0');
    entries.push({ code: `${yy}1`, year: y });
    if (y < year || month >= 7) {
      entries.push({ code: `${yy}2`, year: y });
    }
  }

  return entries;
}

function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

function pickChar(str: string, rng: () => number): string {
  return str[Math.floor(rng() * str.length)];
}

function randInt(min: number, max: number, rng: () => number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function pickWeightedFormat(weights: PlateMixWeights, isClassic: boolean, rng: () => number): PlateFormat {
  if (isClassic) {
    return rng() < 0.7 ? 'gb-suffix' : 'gb-dateless';
  }

  const foreignFormats: PlateFormat[] = [
    'foreign-fr',
    'foreign-de',
    'foreign-nl',
    'foreign-pl',
    'foreign-es',
    'foreign-be',
  ];

  const buckets: Array<{ weight: number; resolve: () => PlateFormat }> = [
    { weight: Math.max(0, weights.gbCurrent), resolve: () => 'gb-current' },
    { weight: Math.max(0, weights.gbNi), resolve: () => 'gb-ni' },
    { weight: Math.max(0, weights.gbPrefix), resolve: () => 'gb-prefix' },
    { weight: Math.max(0, weights.gbSuffix), resolve: () => 'gb-suffix' },
    { weight: Math.max(0, weights.gbDateless), resolve: () => 'gb-dateless' },
    { weight: Math.max(0, weights.roi), resolve: () => 'roi' },
    { weight: Math.max(0, weights.foreign), resolve: () => pick(foreignFormats, rng) },
    { weight: Math.max(0, weights.diplomatic), resolve: () => 'uk-diplomatic' },
  ];

  const total = buckets.reduce((sum, b) => sum + b.weight, 0);
  if (total <= 0) return 'gb-current';

  let roll = rng() * total;
  for (const bucket of buckets) {
    roll -= bucket.weight;
    if (roll <= 0) return bucket.resolve();
  }
  return 'gb-current';
}

function pickGbSideBand(year: number, firstLetter: string, rng: () => number): PlateSideBand {
  const r = rng();
  if (firstLetter === 'S' && r < 0.35) return 'sco';
  if (firstLetter === 'C' && r < 0.35) return 'cym';
  if (year >= 2021) {
    if (r < 0.35) return 'uk-union';
    if (r < 0.45) return 'gb-union';
    return 'none';
  }
  if (r < 0.25) return 'gb-eu';
  if (r < 0.42) return 'gb-union';
  return 'none';
}

function generateGbCurrent(now: Date, isElectric: boolean, rng: () => number): GeneratedPlate {
  const regionKeys = Object.keys(DVLA_REGIONS);
  const firstLetter = pick(regionKeys, rng);
  const regionInfo = DVLA_REGIONS[firstLetter];
  const secondLetter = pickChar(regionInfo.secondLetters, rng);

  const validAges = getValidGbAgeCodes(now);
  // Weight slightly toward newer cars (past ~15 years) while still allowing 2002+
  const recentBias = rng();
  const minIdx = recentBias < 0.78 ? Math.max(0, validAges.length - 28) : 0;
  const ageEntry = validAges[randInt(minIdx, validAges.length - 1, rng)];

  const suffix =
    pickChar(GB_SUFFIX_LETTERS, rng) +
    pickChar(GB_SUFFIX_LETTERS, rng) +
    pickChar(GB_SUFFIX_LETTERS, rng);

  return {
    text: `${firstLetter}${secondLetter}${ageEntry.code} ${suffix}`,
    format: 'gb-current',
    countryCode: 'UK',
    countryName: 'United Kingdom',
    regionLabel: `${regionInfo.region}, UK`,
    frontBg: '#f8fafc',
    rearBg: '#facc15',
    textColor: '#0f172a',
    sideBand: pickGbSideBand(ageEntry.year, firstLetter, rng),
    isElectric,
    isClassic: false,
    year: ageEntry.year,
  };
}

function generateGbNi(isElectric: boolean, rng: () => number): GeneratedPlate {
  const county = pick(NI_COUNTY_CODES, rng);
  const useThreeLetters = rng() < 0.82;
  const prefixLetters = useThreeLetters
    ? pickChar('ABCDEFGHJKLMNPRSTUVWXY', rng) + county.code
    : county.code;
  const digits = randInt(1, 9999, rng);

  return {
    text: `${prefixLetters} ${digits}`,
    format: 'gb-ni',
    countryCode: 'UK',
    countryName: 'United Kingdom (NI)',
    regionLabel: `${county.county}, Northern Ireland`,
    frontBg: '#f8fafc',
    rearBg: '#facc15',
    textColor: '#0f172a',
    sideBand: rng() < 0.25 ? 'uk-union' : 'none',
    isElectric,
    isClassic: false,
  };
}

// DVLA excludes I, Q, and Z from historic prefix & suffix 3-letter groups
const GB_HISTORIC_LETTERS = 'ABCDEFGHJKLMNOPRSTUVWXY';
// Consonant-only alphabet for Spanish (DGT) and Dutch (RDW) plates (excludes vowels)
const EU_CONSONANTS = 'BCDFGHJKLMNPRSTVWXYZ';

function generateGbPrefix(rng: () => number): GeneratedPlate {
  // 1983 (A) to 2001 (Y)
  const yearIdx = randInt(0, GB_YEAR_LETTERS.length - 1, rng);
  const yearChar = GB_YEAR_LETTERS[yearIdx];
  const digits = randInt(1, 999, rng);
  const suffix =
    pickChar(GB_HISTORIC_LETTERS, rng) +
    pickChar(GB_HISTORIC_LETTERS, rng) +
    pickChar(GB_HISTORIC_LETTERS, rng);

  return {
    text: `${yearChar}${digits} ${suffix}`,
    format: 'gb-prefix',
    countryCode: 'UK',
    countryName: 'United Kingdom',
    regionLabel: 'Great Britain (1983–2001 Prefix)',
    frontBg: '#f8fafc',
    rearBg: '#facc15',
    textColor: '#0f172a',
    sideBand: 'none',
    isElectric: false,
    isClassic: false,
    year: 1983 + Math.min(18, yearIdx),
  };
}

function generateGbSuffix(isClassic: boolean, rng: () => number): GeneratedPlate {
  const yearChar = pickChar(GB_YEAR_LETTERS, rng);
  const digits = randInt(1, 999, rng);
  const letters =
    pickChar(GB_HISTORIC_LETTERS, rng) +
    pickChar(GB_HISTORIC_LETTERS, rng) +
    pickChar(GB_HISTORIC_LETTERS, rng);

  const blackAndSilver = isClassic && rng() < 0.75;

  return {
    text: `${letters} ${digits}${yearChar}`,
    format: 'gb-suffix',
    countryCode: 'UK',
    countryName: 'United Kingdom',
    regionLabel: blackAndSilver ? 'Historic UK (Black & Silver)' : 'Great Britain (1963–1983 Suffix)',
    frontBg: blackAndSilver ? '#111827' : '#f8fafc',
    rearBg: blackAndSilver ? '#111827' : '#facc15',
    textColor: blackAndSilver ? '#e2e8f0' : '#0f172a',
    sideBand: 'none',
    isElectric: false,
    isClassic: blackAndSilver,
  };
}

function generateGbDateless(isElectric: boolean, isClassic: boolean, rng: () => number): GeneratedPlate {
  const letters = () => pickChar(GB_SUFFIX_LETTERS, rng) + pickChar(GB_SUFFIX_LETTERS, rng);
  const pattern = rng();
  let text: string;
  if (pattern < 0.35) {
    text = `${randInt(1, 999, rng)} ${letters()}`;
  } else if (pattern < 0.7) {
    text = `${letters()} ${randInt(1, 999, rng)}`;
  } else {
    text = `${pickChar(GB_HISTORIC_LETTERS, rng)} ${randInt(1, 999, rng)}`;
  }

  return {
    text,
    format: 'gb-dateless',
    countryCode: 'UK',
    countryName: 'United Kingdom',
    regionLabel: 'UK Cherished / Dateless Plate',
    frontBg: isClassic ? '#111827' : '#f8fafc',
    rearBg: isClassic ? '#111827' : '#facc15',
    textColor: isClassic ? '#e2e8f0' : '#0f172a',
    sideBand: 'none',
    isElectric,
    isClassic,
  };
}

function generateRoi(now: Date, isElectric: boolean, rng: () => number): GeneratedPlate {
  // Weighted county selection
  const totalWeight = ROI_COUNTIES.reduce((s, c) => s + c.weight, 0);
  let r = rng() * totalWeight;
  let county = ROI_COUNTIES[0];
  for (const c of ROI_COUNTIES) {
    r -= c.weight;
    if (r <= 0) {
      county = c;
      break;
    }
  }

  const useModern = rng() < 0.85;
  let yearCode: string;
  let year: number;
  if (useModern) {
    const periods = getValidRoiHalfYears(now);
    const chosen = periods[randInt(Math.max(0, periods.length - 16), periods.length - 1, rng)];
    yearCode = chosen.code;
    year = chosen.year;
  } else {
    year = randInt(2004, 2012, rng);
    yearCode = String(year % 100).padStart(2, '0');
  }

  const seq = randInt(100, 48000, rng);

  return {
    text: `${yearCode}-${county.code}-${seq}`,
    format: 'roi',
    countryCode: 'IRL',
    countryName: 'Ireland',
    regionLabel: `${county.english}, Ireland`,
    frontBg: '#f8fafc',
    rearBg: '#f8fafc', // ROI uses white front AND rear
    textColor: '#0f172a',
    sideBand: 'irl-eu',
    isElectric,
    isClassic: false,
    topLabel: county.irish,
    year,
  };
}

function generateForeign(format: PlateFormat, isElectric: boolean, rng: () => number): GeneratedPlate {
  const L = () => pickChar('ABCDEFGHJKLMNPRSTUVWXYZ', rng);
  const C = () => pickChar(EU_CONSONANTS, rng);
  const D = (min: number, max: number) => randInt(min, max, rng);

  switch (format) {
    case 'foreign-fr':
      return {
        text: `${L()}${L()}-${D(100, 999)}-${L()}${L()}`,
        format,
        countryCode: 'F',
        countryName: 'France',
        regionLabel: 'France (Visitor)',
        frontBg: '#f8fafc',
        rearBg: '#f8fafc',
        textColor: '#0f172a',
        sideBand: 'eu-fr',
        isElectric,
        isClassic: false,
      };
    case 'foreign-de': {
      const city = pick(['B', 'M', 'HH', 'K', 'F', 'S', 'D'], rng);
      return {
        text: `${city} ${L()}${L()} ${D(100, 9999)}`,
        format,
        countryCode: 'D',
        countryName: 'Germany',
        regionLabel: 'Germany (Visitor)',
        frontBg: '#f8fafc',
        rearBg: '#f8fafc',
        textColor: '#0f172a',
        sideBand: 'eu-de',
        isElectric,
        isClassic: false,
      };
    }
    case 'foreign-nl':
      return {
        text: `${C()}-${D(100, 999)}-${C()}${C()}`,
        format,
        countryCode: 'NL',
        countryName: 'Netherlands',
        regionLabel: 'Netherlands (Visitor)',
        frontBg: '#facc15',
        rearBg: '#facc15', // Netherlands uses yellow front AND rear
        textColor: '#0f172a',
        sideBand: 'eu-nl',
        isElectric,
        isClassic: false,
      };
    case 'foreign-pl': {
      const prefix = pick(['WA', 'KR', 'GD', 'PO', 'DW', 'WW'], rng);
      return {
        text: `${prefix} ${D(10000, 99999)}`,
        format,
        countryCode: 'PL',
        countryName: 'Poland',
        regionLabel: 'Poland (Visitor)',
        frontBg: '#f8fafc',
        rearBg: '#f8fafc',
        textColor: '#0f172a',
        sideBand: 'eu-pl',
        isElectric,
        isClassic: false,
      };
    }
    case 'foreign-es':
      return {
        text: `${D(1000, 9999)} ${C()}${C()}${C()}`,
        format,
        countryCode: 'E',
        countryName: 'Spain',
        regionLabel: 'Spain (Visitor)',
        frontBg: '#f8fafc',
        rearBg: '#f8fafc',
        textColor: '#0f172a',
        sideBand: 'eu-es',
        isElectric,
        isClassic: false,
      };
    case 'foreign-be':
    default:
      return {
        text: `${D(1, 2)}-${L()}${L()}${L()}-${D(100, 999)}`,
        format: 'foreign-be',
        countryCode: 'B',
        countryName: 'Belgium',
        regionLabel: 'Belgium (Visitor)',
        frontBg: '#f8fafc',
        rearBg: '#f8fafc',
        textColor: '#991b1b', // Belgian crimson-red characters
        sideBand: 'eu-be',
        isElectric,
        isClassic: false,
      };
  }
}

function generateDiplomatic(rng: () => number): GeneratedPlate {
  const mission = randInt(101, 299, rng);
  const seq = randInt(101, 499, rng);
  return {
    text: `${mission} D ${seq}`,
    format: 'uk-diplomatic',
    countryCode: 'UK',
    countryName: 'United Kingdom (Diplomatic)',
    regionLabel: 'Diplomatic Corps, London',
    frontBg: '#f8fafc',
    rearBg: '#facc15',
    textColor: '#0f172a',
    sideBand: 'none',
    isElectric: false,
    isClassic: false,
  };
}

/**
 * Generates an authentic, date-validated registration plate.
 */
export function generatePlate(options: PlateGenerateOptions = {}): GeneratedPlate {
  const now = options.now ?? new Date();
  const rng = options.rng ?? Math.random;
  const isElectric = options.isElectric ?? false;
  const isClassic = options.isClassic ?? false;
  const weights: PlateMixWeights = {
    ...DEFAULT_UK_PLATE_WEIGHTS,
    ...options.weights,
  };

  const format = options.forceFormat ?? pickWeightedFormat(weights, isClassic, rng);

  switch (format) {
    case 'gb-current':
      return generateGbCurrent(now, isElectric, rng);
    case 'gb-ni':
      return generateGbNi(isElectric, rng);
    case 'gb-prefix':
      return generateGbPrefix(rng);
    case 'gb-suffix':
      return generateGbSuffix(isClassic, rng);
    case 'gb-dateless':
      return generateGbDateless(isElectric, isClassic, rng);
    case 'roi':
      return generateRoi(now, isElectric, rng);
    case 'uk-diplomatic':
      return generateDiplomatic(rng);
    case 'foreign-fr':
    case 'foreign-de':
    case 'foreign-nl':
    case 'foreign-pl':
    case 'foreign-es':
    case 'foreign-be':
      return generateForeign(format, isElectric, rng);
  }
}
