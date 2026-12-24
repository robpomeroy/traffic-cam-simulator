import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  matchesPlatePreset,
  PLATE_PRESETS,
} from '../src/client/settingsStore';

function mockStorage(value: string | null) {
  return { getItem: () => value };
}

describe('settingsStore', () => {
  it('returns defaults when storage is empty or corrupted', () => {
    expect(loadSettings(mockStorage(null), '')).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(mockStorage('{not-json'), '')).toEqual(DEFAULT_SETTINGS);
  });

  it('rejects inherited property names like ?scene=toString', () => {
    const loaded = loadSettings(mockStorage(null), '?scene=toString');
    expect(loaded.sceneId).toBe(DEFAULT_SETTINGS.sceneId);
  });

  it('overrides stored settings with valid URL query parameters', () => {
    const stored = JSON.stringify({
      sceneId: 'abbey-road',
      pace: 'quiet',
      quality: 'low',
      drivingSide: 'left',
      simSpeed: 1.5,
      paused: true,
      plateScale: 1,
      renderMode: '3d',
      plateWeights: { gbCurrent: 45, foreign: -5 },
      audioEnabled: true,
      audioVolume: 0.75,
    });
    const loaded = loadSettings(
      mockStorage(stored),
      '?scene=car-park&pace=busy&side=right&quality=ultra'
    );
    expect(loaded.sceneId).toBe('car-park');
    expect(loaded.pace).toBe('busy');
    expect(loaded.drivingSide).toBe('right');
    expect(loaded.quality).toBe('ultra');
    expect(loaded.simSpeed).toBe(1.5);
    expect(loaded.paused).toBe(true);
    expect(loaded.plateScale).toBe(1);
    expect(loaded.renderMode).toBe('3d');
    expect(loaded.plateWeights.gbCurrent).toBe(45);
    expect(loaded.audioEnabled).toBe(true);
    expect(loaded.audioVolume).toBe(0.75);
    // Negative weight is rejected and retains default
    expect(loaded.plateWeights.foreign).toBe(DEFAULT_SETTINGS.plateWeights.foreign);
  });

  it('matches explicit plate presets accurately', () => {
    expect(matchesPlatePreset(PLATE_PRESETS['uk-standard'], PLATE_PRESETS['uk-standard'])).toBe(true);
    expect(matchesPlatePreset(PLATE_PRESETS['uk-classic'], PLATE_PRESETS['uk-standard'])).toBe(false);
    expect(matchesPlatePreset(PLATE_PRESETS['uk-visitors'], PLATE_PRESETS['uk-visitors'])).toBe(true);
  });
});
