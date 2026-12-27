import { DEFAULT_UK_PLATE_WEIGHTS } from '../engine/plate/generator';
import { SCENES } from '../engine/traffic/scenes';
import type {
  DrivingSide,
  PaceLevel,
  QualityTier,
  SceneId,
  SimulatorSettings,
} from '../engine/types';

export const STORAGE_KEY = 'traffic-cam-settings-v2';

export const DEFAULT_SETTINGS: SimulatorSettings = {
  sceneId: 'abbey-road',
  pace: 'normal',
  quality: 'high',
  drivingSide: 'left',
  simSpeed: 1,
  paused: false,
  plateScale: 1.35,
  renderMode: '2.5d',
  plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS },
  audioEnabled: false,
  audioVolume: 0.5,
};

export const QUALITY_TIERS: QualityTier[] = ['low', 'medium', 'high', 'ultra'];
export const QUALITY_NAMES: Record<QualityTier, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  ultra: 'Ultra',
};

export const PLATE_PRESETS: Record<string, typeof DEFAULT_UK_PLATE_WEIGHTS> = {
  'uk-standard': { ...DEFAULT_UK_PLATE_WEIGHTS },
  'uk-classic': {
    ...DEFAULT_UK_PLATE_WEIGHTS,
    gbCurrent: 45,
    gbPrefix: 25,
    gbSuffix: 12,
    gbDateless: 10,
  },
  'uk-visitors': {
    ...DEFAULT_UK_PLATE_WEIGHTS,
    gbCurrent: 55,
    roi: 15,
    foreign: 20,
  },
};

export function matchesPlatePreset(
  weights: typeof DEFAULT_UK_PLATE_WEIGHTS,
  preset: typeof DEFAULT_UK_PLATE_WEIGHTS
): boolean {
  return (Object.keys(preset) as Array<keyof typeof DEFAULT_UK_PLATE_WEIGHTS>).every(
    (k) => weights[k] === preset[k]
  );
}

export function loadSettings(
  storage?: Pick<Storage, 'getItem'>,
  search?: string
): SimulatorSettings {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    const raw = store?.getItem(STORAGE_KEY);
    const parsed = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
    const params = new URLSearchParams(
      search ?? (typeof window !== 'undefined' ? window.location.search : '')
    );

    const isScene = (v: unknown): v is SceneId =>
      typeof v === 'string' && Object.prototype.hasOwnProperty.call(SCENES, v);
    const isPace = (v: unknown): v is PaceLevel =>
      v === 'quiet' || v === 'normal' || v === 'busy';
    const isQuality = (v: unknown): v is QualityTier =>
      v === 'low' || v === 'medium' || v === 'high' || v === 'ultra';
    const isSide = (v: unknown): v is DrivingSide => v === 'left' || v === 'right';
    const isSpeed = (v: unknown): v is 0.5 | 1 | 1.5 => v === 0.5 || v === 1 || v === 1.5;
    const isPlateScale = (v: unknown): v is 1 | 1.35 => v === 1 || v === 1.35;
    const isRenderMode = (v: unknown): v is '3d' | '2.5d' => v === '3d' || v === '2.5d';

    const sceneParam = params.get('scene');
    const paceParam = params.get('pace');
    const qualityParam = params.get('quality');
    const sideParam = params.get('side');

    const rawWeights =
      parsed.plateWeights && typeof parsed.plateWeights === 'object'
        ? (parsed.plateWeights as Record<string, unknown>)
        : {};
    const plateWeights = { ...DEFAULT_UK_PLATE_WEIGHTS };
    for (const key of Object.keys(DEFAULT_UK_PLATE_WEIGHTS) as Array<keyof typeof DEFAULT_UK_PLATE_WEIGHTS>) {
      const val = rawWeights[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        plateWeights[key] = val;
      }
    }

    return {
      sceneId: isScene(sceneParam)
        ? sceneParam
        : isScene(parsed.sceneId)
          ? parsed.sceneId
          : DEFAULT_SETTINGS.sceneId,
      pace: isPace(paceParam)
        ? paceParam
        : isPace(parsed.pace)
          ? parsed.pace
          : DEFAULT_SETTINGS.pace,
      quality: isQuality(qualityParam)
        ? qualityParam
        : isQuality(parsed.quality)
          ? parsed.quality
          : DEFAULT_SETTINGS.quality,
      drivingSide: isSide(sideParam)
        ? sideParam
        : isSide(parsed.drivingSide)
          ? parsed.drivingSide
          : DEFAULT_SETTINGS.drivingSide,
      simSpeed: isSpeed(parsed.simSpeed) ? parsed.simSpeed : DEFAULT_SETTINGS.simSpeed,
      paused: typeof parsed.paused === 'boolean' ? parsed.paused : DEFAULT_SETTINGS.paused,
      plateScale: isPlateScale(parsed.plateScale)
        ? parsed.plateScale
        : DEFAULT_SETTINGS.plateScale,
      renderMode: isRenderMode(parsed.renderMode)
        ? parsed.renderMode
        : DEFAULT_SETTINGS.renderMode,
      plateWeights,
      audioEnabled:
        typeof parsed.audioEnabled === 'boolean'
          ? parsed.audioEnabled
          : DEFAULT_SETTINGS.audioEnabled,
      audioVolume:
        typeof parsed.audioVolume === 'number' &&
        Number.isFinite(parsed.audioVolume) &&
        parsed.audioVolume >= 0 &&
        parsed.audioVolume <= 1
          ? parsed.audioVolume
          : DEFAULT_SETTINGS.audioVolume,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, plateWeights: { ...DEFAULT_UK_PLATE_WEIGHTS } };
  }
}

export function saveSettings(settings: SimulatorSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    const url = new URL(window.location.href);
    url.searchParams.set('scene', settings.sceneId);
    url.searchParams.set('pace', settings.pace);
    url.searchParams.set('side', settings.drivingSide);
    url.searchParams.set('quality', settings.quality);
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore storage errors in private browsing
  }
}
