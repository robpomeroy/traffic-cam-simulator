export type PlateFormat =
  | 'gb-current'
  | 'gb-ni'
  | 'gb-prefix'
  | 'gb-suffix'
  | 'gb-dateless'
  | 'roi'
  | 'foreign-fr'
  | 'foreign-de'
  | 'foreign-nl'
  | 'foreign-pl'
  | 'foreign-es'
  | 'foreign-be'
  | 'uk-diplomatic';

export type PlateSideBand =
  | 'none'
  | 'uk-union'
  | 'gb-union'
  | 'gb-eu'
  | 'sco'
  | 'cym'
  | 'irl-eu'
  | 'eu-fr'
  | 'eu-de'
  | 'eu-nl'
  | 'eu-pl'
  | 'eu-es'
  | 'eu-be';

export interface PlateMixWeights {
  gbCurrent: number;
  gbNi: number;
  gbPrefix: number;
  gbSuffix: number;
  gbDateless: number;
  roi: number;
  foreign: number;
  diplomatic: number;
}

export interface GeneratedPlate {
  /** Formatted registration text, e.g. "BD24 XKL" or "241-D-18492" */
  text: string;
  format: PlateFormat;
  countryCode: string;
  countryName: string;
  /** Human-readable origin/region, e.g. "Birmingham, UK" or "Dublin, Ireland" */
  regionLabel: string;
  frontBg: string;
  rearBg: string;
  textColor: string;
  sideBand: PlateSideBand;
  isElectric: boolean;
  isClassic: boolean;
  /** Optional small top label (e.g. Irish county name "BAILE ÁTHA CLIATH") */
  topLabel?: string;
  /** Estimated registration year if applicable */
  year?: number;
}

export interface PlateGenerateOptions {
  now?: Date;
  isElectric?: boolean;
  isClassic?: boolean;
  weights?: Partial<PlateMixWeights>;
  forceFormat?: PlateFormat;
  rng?: () => number;
}
