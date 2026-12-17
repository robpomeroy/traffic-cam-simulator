/**
 * Authentic UK DVLA memory tags, NI county codes, and ROI county codes.
 */

export interface MemoryTagRegion {
  prefix: string;
  region: string;
}

/** First-letter DVLA region groups (excluding I, Q, Z) */
export const DVLA_REGIONS: Record<string, { region: string; secondLetters: string }> = {
  A: { region: 'Anglia', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  B: { region: 'Birmingham', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  C: { region: 'Cymru (Wales)', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  D: { region: 'Deeside to Shrewsbury', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  E: { region: 'Essex', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  F: { region: 'Forest & Fens', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  G: { region: 'Garden of England', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  H: { region: 'Hampshire & Dorset', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  K: { region: 'Milton Keynes & Northampton', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  L: { region: 'London', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  M: { region: 'Manchester & Merseyside', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  N: { region: 'North East', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  O: { region: 'Oxford', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  P: { region: 'Preston & Cumbria', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  R: { region: 'Reading', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  S: { region: 'Scotland', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  V: { region: 'Severn Valley', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  W: { region: 'West of England', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
  Y: { region: 'Yorkshire', secondLetters: 'ABCDEFGHJKLMNPRSTUVWXY' },
};

/** Valid suffix letters for GB 2001+ plates (no I or Q) */
export const GB_SUFFIX_LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';

/** Valid Prefix/Suffix year letters (1963-2001: A-Y excluding I, O, Q, U, Z) */
export const GB_YEAR_LETTERS = 'ABCDEFGHJKLMNPRSTVWXY';

/** Authentic Northern Ireland 2-letter county identifiers */
export const NI_COUNTY_CODES: Array<{ code: string; county: string }> = [
  { code: 'AZ', county: 'Belfast' },
  { code: 'BZ', county: 'County Down' },
  { code: 'CZ', county: 'Belfast' },
  { code: 'DZ', county: 'County Antrim' },
  { code: 'EZ', county: 'Belfast' },
  { code: 'FZ', county: 'Belfast' },
  { code: 'GZ', county: 'Belfast' },
  { code: 'IA', county: 'County Antrim' },
  { code: 'IB', county: 'County Armagh' },
  { code: 'IG', county: 'County Fermanagh' },
  { code: 'IJ', county: 'County Down' },
  { code: 'IL', county: 'County Fermanagh' },
  { code: 'IW', county: 'County Londonderry' },
  { code: 'JI', county: 'County Tyrone' },
  { code: 'KZ', county: 'County Antrim' },
  { code: 'LZ', county: 'County Armagh' },
  { code: 'MZ', county: 'Belfast' },
  { code: 'NZ', county: 'County Londonderry' },
  { code: 'OI', county: 'Belfast' },
  { code: 'OZ', county: 'Belfast' },
  { code: 'PZ', county: 'Belfast' },
  { code: 'RZ', county: 'County Antrim' },
  { code: 'SZ', county: 'County Down' },
  { code: 'TZ', county: 'Belfast' },
  { code: 'UI', county: 'County Londonderry' },
  { code: 'UZ', county: 'Belfast' },
  { code: 'VZ', county: 'County Tyrone' },
  { code: 'WZ', county: 'Belfast' },
  { code: 'XI', county: 'Belfast' },
  { code: 'XZ', county: 'County Armagh' },
  { code: 'YZ', county: 'County Londonderry' },
];

/** Authentic Republic of Ireland county codes + Irish names */
export const ROI_COUNTIES: Array<{ code: string; english: string; irish: string; weight: number }> = [
  { code: 'D', english: 'Dublin', irish: 'BAILE ÁTHA CLIATH', weight: 40 },
  { code: 'C', english: 'Cork', irish: 'CORCAIGH', weight: 15 },
  { code: 'G', english: 'Galway', irish: 'GAILLIMH', weight: 8 },
  { code: 'L', english: 'Limerick', irish: 'LUIMNEACH', weight: 7 },
  { code: 'KE', english: 'Kildare', irish: 'CILL DARA', weight: 6 },
  { code: 'MH', english: 'Meath', irish: 'AN MHÍ', weight: 5 },
  { code: 'WW', english: 'Wicklow', irish: 'CILL MHANTÁIN', weight: 5 },
  { code: 'WX', english: 'Wexford', irish: 'LOCH GARMAN', weight: 4 },
  { code: 'KY', english: 'Kerry', irish: 'CIARRAÍ', weight: 4 },
  { code: 'W', english: 'Waterford', irish: 'PORT LÁIRGE', weight: 4 },
  { code: 'CE', english: 'Clare', irish: 'AN CLÁR', weight: 3 },
  { code: 'KK', english: 'Kilkenny', irish: 'CILL CHAINNIGH', weight: 3 },
  { code: 'LH', english: 'Louth', irish: 'LÚ', weight: 3 },
  { code: 'DL', english: 'Donegal', irish: 'DÚN NA nGALL', weight: 3 },
];
