// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initTrafficCamApp } from '../src/client/app';
import { UK_VEHICLE_CATALOG } from '../src/engine/vehicles/catalog';
import { mountAppDom } from './helpers/appDom';
import { createMockContext2d, installCanvasGetContextMock, installMockImage } from './helpers/mockCanvas';

describe('initTrafficCamApp()', () => {
  let rafCallbacks: Array<FrameRequestCallback> = [];

  beforeEach(() => {
    rafCallbacks = [];
    installCanvasGetContextMock(createMockContext2d());
    installMockImage();
    mountAppDom();
    localStorage.clear();

    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve([UK_VEHICLE_CATALOG[0]]),
        })
      )
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('boots, runs animation frames, respects visibilitychange, and cleans up on destroy', async () => {
    const destroy = initTrafficCamApp();
    expect(rafCallbacks.length).toBeGreaterThanOrEqual(1);

    // Execute a rendered animation frame while visible
    const cb1 = rafCallbacks.shift()!;
    cb1(1000);
    expect(rafCallbacks.length).toBeGreaterThanOrEqual(1);

    // Execute a frame while document.hidden is true
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    const cb2 = rafCallbacks.shift()!;
    cb2(1016);
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });

    // Simulate visibilitychange resume
    document.dispatchEvent(new Event('visibilitychange'));

    // Flush async boot promises (preload + fontReady + extended fleet merge)
    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });
    await new Promise((r) => setTimeout(r, 20));

    destroy();
    expect(cancelAnimationFrame).toHaveBeenCalled();
  });

  it('applies persisted audioEnabled on startup and silences audio when tab is hidden', async () => {
    const masterGain = { value: 0, setTargetAtTime: vi.fn() };
    const createNode = () => ({
      type: 'triangle',
      buffer: null as unknown,
      loop: false,
      gain: { value: 0, setTargetAtTime: vi.fn() },
      frequency: { value: 0, setTargetAtTime: vi.fn() },
      Q: { value: 0, setTargetAtTime: vi.fn() },
      pan: { value: 0, setTargetAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    });
    const mockCtx = {
      currentTime: 0,
      sampleRate: 44100,
      state: 'suspended',
      destination: {},
      resume: vi.fn(() => Promise.resolve()),
      close: vi.fn(() => Promise.resolve()),
      createGain: vi.fn(() => ({ ...createNode(), gain: masterGain })),
      createOscillator: vi.fn(() => createNode()),
      createBiquadFilter: vi.fn(() => createNode()),
      createStereoPanner: vi.fn(() => createNode()),
      createBuffer: vi.fn((_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) })),
      createBufferSource: vi.fn(() => createNode()),
    };
    const AudioCtxCtor = vi.fn(function () {
      return mockCtx;
    });
    vi.stubGlobal('AudioContext', AudioCtxCtor);
    localStorage.setItem(
      'traffic-cam-settings-v2',
      JSON.stringify({ audioEnabled: true, audioVolume: 0.6 })
    );

    const destroy = initTrafficCamApp();
    expect(AudioCtxCtor).toHaveBeenCalledTimes(1);
    expect(mockCtx.resume).toHaveBeenCalledTimes(1);

    masterGain.setTargetAtTime.mockClear();
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    expect(masterGain.setTargetAtTime).toHaveBeenCalledWith(0, 0, expect.any(Number));

    mockCtx.resume.mockClear();
    document.dispatchEvent(new Event('pointerdown'));
    expect(mockCtx.resume).toHaveBeenCalledTimes(1);

    destroy();
    expect(mockCtx.close).toHaveBeenCalledTimes(1);
  });

  it('aborts boot callbacks cleanly if destroyed before preload resolves', async () => {
    const destroy = initTrafficCamApp();
    destroy();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(cancelAnimationFrame).toHaveBeenCalled();
  });
});
