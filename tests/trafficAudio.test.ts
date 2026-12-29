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

  it('binds voices stably per vehicleUid, suspends after fade when hidden, and never spams resume on autoplay block', () => {
    vi.useFakeTimers();
    const mockCtx = {
      ...makeAudioContextMock(),
      state: 'suspended',
      suspend: vi.fn(() => Promise.resolve()),
    };
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function () {
        return mockCtx;
      })
    );
    const engine = new TrafficAudioEngine();
    engine.setEnabled(true);
    mockCtx.resume.mockClear();

    const v1 = makeVeh(1, 20, 'hatchback', false);
    const v2 = makeVeh(2, 15, 'ev', true);
    v1.screenRect = { x: 100, y: 100, w: 80, h: 60 };
    v2.screenRect = { x: 100, y: 100, w: 80, h: 60 };
    // Offscreen vehicle should be ignored even if closest
    const offscreen = makeVeh(3, 5, 'hgv', false);
    offscreen.screenRect = { x: 2000, y: 100, w: 80, h: 60 };
    // NaN lateralXM must not throw
    v1.lateralXM = Number.NaN;

    // While autoplay-blocked (state === 'suspended' without engine suspend), update() must NOT spam resume()
    engine.update([v1, v2, offscreen], false, false, 1280, 720);
    const oscs = mockCtx.createOscillator.mock.results.map(
      (r) => r.value as { type: string; frequency: { setTargetAtTime: ReturnType<typeof vi.fn> } }
    );
    // v2 (EV, closest visible) gets sine; v1 (hatchback) gets a triangle osc that actually receives updates; offscreen HGV gets NO sawtooth voice
    const evOsc = oscs.find((o) => o.type === 'sine');
    const carOsc = oscs.find((o) => o.type === 'triangle' && o.frequency.setTargetAtTime.mock.calls.length > 0);
    expect(evOsc).toBeDefined();
    expect(carOsc).toBeDefined();
    expect(oscs.some((o) => o.type === 'sawtooth')).toBe(false);
    const carCallsBefore = carOsc!.frequency.setTargetAtTime.mock.calls.length;

    engine.update([v1, v2], false, false, 1280, 720);
    expect(mockCtx.resume).not.toHaveBeenCalled();

    // Once running, swapping depth order preserves each vehicle's bound voice and keeps updating the hatchback's oscillator
    mockCtx.state = 'running';
    v1.depthZM = 10;
    v2.depthZM = 25;
    engine.update([v1, v2], false, false, 1280, 720);
    expect(evOsc!.type).toBe('sine');
    expect(carOsc!.type).toBe('triangle');
    expect(carOsc!.frequency.setTargetAtTime.mock.calls.length).toBeGreaterThan(carCallsBefore);

    engine.update([v1], false, true, 1280, 720);
    expect(mockCtx.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(mockCtx.suspend).toHaveBeenCalledTimes(1);

    // Resuming from engine-initiated suspend calls resume() once
    mockCtx.state = 'suspended';
    engine.update([v1], false, false, 1280, 720);
    expect(mockCtx.resume).toHaveBeenCalledTimes(1);

    engine.dispose();
    vi.useRealTimers();
  });

  it('handles missing createStereoPanner, non-finite volume, and suspend on disable', () => {
    vi.useFakeTimers();
    const baseCtx = makeAudioContextMock();
    const mockCtx = {
      ...baseCtx,
      state: 'running',
      createStereoPanner: undefined as unknown,
      suspend: vi.fn(() => Promise.resolve()),
    };
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function () {
        return mockCtx;
      })
    );
    const engine = new TrafficAudioEngine();
    engine.dispose(); // no-op before context creation
    engine.resumeIfSuspended(); // no-op while disabled
    engine.setVolume(Number.NaN);
    engine.setEnabled(true);
    engine.resumeIfSuspended(); // no-op while running
    engine.setVolume(0.4);
    engine.update([makeVeh(9, 12, 'bus', false)], false, false);
    engine.setEnabled(false);
    engine.setEnabled(true); // cancels pending suspend timer
    vi.advanceTimersByTime(300);
    expect(mockCtx.suspend).not.toHaveBeenCalled();
    engine.setEnabled(false);
    vi.advanceTimersByTime(300);
    expect(mockCtx.suspend).toHaveBeenCalledTimes(1);
    engine.dispose();
    vi.useRealTimers();
  });
});
