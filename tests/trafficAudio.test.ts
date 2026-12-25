// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TrafficAudioEngine } from '../src/engine/audio/trafficAudio';
import type { ActiveVehicle } from '../src/engine/types';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';

function makeAudioContextMock() {
  const createParam = () => ({
    value: 0,
    setTargetAtTime: vi.fn(),
  });
  const createNode = () => ({
    gain: createParam(),
    frequency: createParam(),
    Q: createParam(),
    pan: createParam(),
    type: 'triangle',
    buffer: null as unknown,
    loop: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  });
  const ctx = {
    currentTime: 0,
    sampleRate: 44100,
    state: 'suspended',
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    createGain: vi.fn(() => createNode()),
    createOscillator: vi.fn(() => createNode()),
    createBiquadFilter: vi.fn(() => createNode()),
    createStereoPanner: vi.fn(() => createNode()),
    createBuffer: vi.fn((_c: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    })),
    createBufferSource: vi.fn(() => createNode()),
  };
  return ctx;
}

function makeVeh(uid: number, depthZM: number, category: ActiveVehicle['def']['category'], isElectric = false): ActiveVehicle {
  return {
    uid,
    def: { ...UK_VEHICLE_CATALOG[0], category, isElectric },
    colorHex: '#2563eb',
    laneId: 'l0',
    direction: 'approaching',
    flipX: false,
    depthZM,
    lateralXM: uid % 2 === 0 ? 2 : -2,
    speedMps: 14,
    maxSpeedMps: 14,
    x: 0.5,
    y: 0.7,
    widthNorm: 0.2,
    opacity: 1,
    brakeIntensity: 0,
    waitTimer: 0,
    hasStoppedAtZone: false,
    plate: {
      text: 'AB74 CDE',
      format: 'gb-current',
      countryCode: 'UK',
      countryName: 'United Kingdom',
      regionLabel: 'GB · Current',
      frontBg: '#f8fafc',
      rearBg: '#facc15',
      textColor: '#0f172a',
      sideBand: 'uk-union',
      isElectric,
      isClassic: false,
    },
    screenRect: { x: 0, y: 0, w: 100, h: 100 },
  };
}

describe('TrafficAudioEngine', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lazily creates AudioContext only when enabled and synthesises up to 3 nearest vehicles', () => {
    const mockCtx = makeAudioContextMock();
    const AudioCtxCtor = vi.fn(function () {
      return mockCtx;
    });
    vi.stubGlobal('AudioContext', AudioCtxCtor);

    const engine = new TrafficAudioEngine();
    expect(engine.isEnabled()).toBe(false);
    expect(AudioCtxCtor).not.toHaveBeenCalled();

    // Update while disabled is a no-op
    engine.update([makeVeh(1, 15, 'hatchback')], false, false);
    expect(AudioCtxCtor).not.toHaveBeenCalled();

    engine.setVolume(0.7);
    engine.setEnabled(true);
    expect(engine.isEnabled()).toBe(true);
    expect(AudioCtxCtor).toHaveBeenCalledTimes(1);
    expect(mockCtx.resume).toHaveBeenCalledTimes(1);
    // 3 voices allocated
    expect(mockCtx.createOscillator).toHaveBeenCalledTimes(3);

    // Mix EV, HGV, car, and a 4th further vehicle (ignored)
    engine.update(
      [
        makeVeh(1, 12, 'ev', true),
        makeVeh(2, 18, 'hgv', false),
        makeVeh(3, 25, 'hatchback', false),
        makeVeh(4, 40, 'saloon', false),
      ],
      false,
      false
    );

    // Empty road silences voices cleanly
    engine.update([], false, false);
    // Paused and hidden also silence cleanly
    engine.update([makeVeh(1, 10, 'hatchback')], true, false);
    engine.update([makeVeh(1, 10, 'hatchback')], false, true);

    engine.setEnabled(false);
    expect(engine.isEnabled()).toBe(false);
    engine.dispose();
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });
});
