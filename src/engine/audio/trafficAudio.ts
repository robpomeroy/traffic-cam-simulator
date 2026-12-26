import type { ActiveVehicle } from '../types';

interface VehicleVoice {
  osc: OscillatorNode;
  oscGain: GainNode;
  filter: BiquadFilterNode;
  noiseGain: GainNode;
  panner: StereoPannerNode;
  outGain: GainNode;
}

const MAX_VOICES = 3;

function createNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const len = sampleRate * 2;
  const buf = ctx.createBuffer(1, len, sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    // Soft pink-ish tilt for natural road/tyre hiss
    last = (last + 0.04 * white) / 1.04;
    data[i] = last * 3.0;
  }
  return buf;
}

/**
 * Zero-download procedural Web Audio API traffic synthesizer.
 * Lazily creates an AudioContext only when enabled by the user, tracks up to
 * 3 closest visible vehicles, and smoothly attenuates to silence when paused,
 * hidden, or when the road is empty.
 */
export class TrafficAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private voices: VehicleVoice[] = [];
  private enabled = false;
  private volume = 0.5;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public resumeIfSuspended(): void {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.5));
    if (this.ctx && this.masterGain) {
      const target = this.enabled ? this.volume * 0.28 : 0;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.silenceAll();
      return;
    }
    this.ensureContext();
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        void this.ctx.resume().catch(() => {});
      }
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(this.volume * 0.28, this.ctx.currentTime, 0.08);
      }
    }
  }

  private ensureContext(): void {
    if (this.ctx) return;
    const AudioCtx =
      typeof window !== 'undefined'
        ? (window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const masterGain = ctx.createGain();
      masterGain.gain.value = 0;
      masterGain.connect(ctx.destination);

      const noiseBuffer = createNoiseBuffer(ctx);
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const voices: VehicleVoice[] = [];
      for (let i = 0; i < MAX_VOICES; i++) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = 70;

        const oscGain = ctx.createGain();
        oscGain.gain.value = 0;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 480;
        filter.Q.value = 0.9;

        const noiseGain = ctx.createGain();
        noiseGain.gain.value = 0;

        const panner = ctx.createStereoPanner();
        panner.pan.value = 0;

        const outGain = ctx.createGain();
        outGain.gain.value = 0;

        osc.connect(oscGain);
        oscGain.connect(panner);

        noiseSource.connect(filter);
        filter.connect(noiseGain);
        noiseGain.connect(panner);

        panner.connect(outGain);
        outGain.connect(masterGain);

        osc.start();
        voices.push({ osc, oscGain, filter, noiseGain, panner, outGain });
      }

      noiseSource.start();

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.noiseSource = noiseSource;
      this.voices = voices;
    } catch {
      this.ctx = null;
    }
  }

  private silenceAll(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0, now, 0.08);
    }
    for (const v of this.voices) {
      v.outGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  public update(vehicles: ActiveVehicle[], paused: boolean, hidden: boolean): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (paused || hidden) {
      this.silenceAll();
      return;
    }

    this.masterGain.gain.setTargetAtTime(this.volume * 0.28, now, 0.08);

    const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 0;
    const nearest = vehicles
      .filter((v) => {
        if (v.opacity <= 0.05 || v.depthZM <= 0) return false;
        const r = v.screenRect;
        if (r && r.w > 0 && r.h > 0 && vw > 0 && vh > 0) {
          return r.x + r.w > 0 && r.x < vw && r.y + r.h > 0 && r.y < vh;
        }
        return true;
      })
      .sort((a, b) => a.depthZM - b.depthZM)
      .slice(0, MAX_VOICES);

    for (let i = 0; i < MAX_VOICES; i++) {
      const voice = this.voices[i];
      const veh = nearest[i];
      if (!veh) {
        voice.outGain.gain.setTargetAtTime(0, now, 0.12);
        continue;
      }

      // Inverse-distance attenuation scaled gently so close vehicles feel present without clipping
      const distGain = Math.min(1, 14 / Math.max(8, veh.depthZM));
      const speedNorm = Math.min(2.2, Math.max(0.05, veh.speedMps / 12));
      const isHeavy = veh.def.category === 'bus' || veh.def.category === 'hgv';
      const isEv = veh.def.isElectric;

      if (isEv) {
        voice.osc.type = 'sine';
        voice.osc.frequency.setTargetAtTime(160 + speedNorm * 145, now, 0.08);
        voice.oscGain.gain.setTargetAtTime(0.18, now, 0.08);
        voice.filter.frequency.setTargetAtTime(420 + speedNorm * 520, now, 0.08);
        voice.noiseGain.gain.setTargetAtTime(0.32 * Math.min(1.2, speedNorm), now, 0.08);
      } else if (isHeavy) {
        voice.osc.type = 'sawtooth';
        voice.osc.frequency.setTargetAtTime(44 + speedNorm * 32, now, 0.08);
        voice.oscGain.gain.setTargetAtTime(0.28, now, 0.08);
        voice.filter.frequency.setTargetAtTime(240 + speedNorm * 340, now, 0.08);
        voice.noiseGain.gain.setTargetAtTime(0.55 * Math.min(1.3, speedNorm), now, 0.08);
      } else {
        voice.osc.type = 'triangle';
        voice.osc.frequency.setTargetAtTime(64 + speedNorm * 58, now, 0.08);
        voice.oscGain.gain.setTargetAtTime(0.22, now, 0.08);
        voice.filter.frequency.setTargetAtTime(380 + speedNorm * 460, now, 0.08);
        voice.noiseGain.gain.setTargetAtTime(0.42 * Math.min(1.2, speedNorm), now, 0.08);
      }

      const pan = Math.max(-0.85, Math.min(0.85, veh.lateralXM / 8));
      voice.panner.pan.setTargetAtTime(pan, now, 0.1);
      voice.outGain.gain.setTargetAtTime(distGain * veh.opacity, now, 0.1);
    }
  }

  public dispose(): void {
    if (!this.ctx) return;
    try {
      this.noiseSource?.stop();
    } catch {
      // Ignore if already stopped
    }
    for (const v of this.voices) {
      try {
        v.osc.stop();
      } catch {
        // Ignore if already stopped
      }
      v.osc.disconnect();
      v.oscGain.disconnect();
      v.filter.disconnect();
      v.noiseGain.disconnect();
      v.panner.disconnect();
      v.outGain.disconnect();
    }
    this.noiseSource?.disconnect();
    this.masterGain?.disconnect();
    void this.ctx.close().catch(() => {});
    this.ctx = null;
    this.masterGain = null;
    this.noiseSource = null;
    this.voices = [];
  }
}
