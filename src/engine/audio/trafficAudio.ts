import type { ActiveVehicle } from '../types';

interface VehicleVoice {
  vehicleUid: number | null;
  releasedAt: number;
  osc: OscillatorNode;
  oscGain: GainNode;
  filter: BiquadFilterNode;
  noiseGain: GainNode;
  panner: StereoPannerNode | null;
  outGain: GainNode;
}

const MAX_VOICES = 3;
const VOICE_COOLDOWN_SEC = 0.32;
const SUSPEND_DELAY_MS = 260;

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
  private suspendedByEngine = false;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;

  public isEnabled(): boolean {
    return this.enabled;
  }

  private cancelPendingSuspend(): void {
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
  }

  private scheduleSuspend(): void {
    if (!this.ctx || typeof this.ctx.suspend !== 'function') return;
    if (this.ctx.state !== 'running' || this.suspendTimer !== null) return;
    this.suspendTimer = setTimeout(() => {
      this.suspendTimer = null;
      if (this.ctx && this.ctx.state === 'running') {
        this.suspendedByEngine = true;
        void this.ctx.suspend().catch(() => {});
      }
    }, SUSPEND_DELAY_MS);
  }

  public resumeIfSuspended(): void {
    if (!this.enabled || !this.ctx) return;
    this.cancelPendingSuspend();
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.suspendedByEngine = false;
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
      this.scheduleSuspend();
      return;
    }
    this.cancelPendingSuspend();
    this.ensureContext();
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        this.suspendedByEngine = false;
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

        const panner =
          typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
        if (panner) panner.pan.value = 0;

        const outGain = ctx.createGain();
        outGain.gain.value = 0;

        osc.connect(oscGain);
        noiseSource.connect(filter);
        filter.connect(noiseGain);
        if (panner) {
          oscGain.connect(panner);
          noiseGain.connect(panner);
          panner.connect(outGain);
        } else {
          oscGain.connect(outGain);
          noiseGain.connect(outGain);
        }
        outGain.connect(masterGain);

        osc.start();
        voices.push({ vehicleUid: null, releasedAt: -Infinity, osc, oscGain, filter, noiseGain, panner, outGain });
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
      v.vehicleUid = null;
      v.releasedAt = now;
      v.outGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  public update(
    vehicles: ActiveVehicle[],
    paused: boolean,
    hidden: boolean,
    viewportWidth?: number,
    viewportHeight?: number
  ): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (paused || hidden) {
      this.silenceAll();
      this.scheduleSuspend();
      return;
    }

    this.cancelPendingSuspend();
    if (this.suspendedByEngine && this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      this.suspendedByEngine = false;
      void this.ctx.resume().catch(() => {});
    }

    this.masterGain.gain.setTargetAtTime(this.volume * 0.28, now, 0.08);

    const vw =
      viewportWidth && viewportWidth > 0
        ? viewportWidth
        : typeof window !== 'undefined'
          ? window.innerWidth
          : 0;
    const vh =
      viewportHeight && viewportHeight > 0
        ? viewportHeight
        : typeof window !== 'undefined'
          ? window.innerHeight
          : 0;
    const nearest = vehicles
      .filter((v) => {
        if (!Number.isFinite(v.opacity) || !Number.isFinite(v.depthZM)) return false;
        if (v.opacity <= 0.05 || v.depthZM <= 0) return false;
        const r = v.screenRect;
        if (r && r.w > 0 && r.h > 0 && vw > 0 && vh > 0) {
          return r.x + r.w > 0 && r.x < vw && r.y + r.h > 0 && r.y < vh;
        }
        return true;
      })
      .sort((a, b) => a.depthZM - b.depthZM)
      .slice(0, MAX_VOICES);

    const activeUids = new Set(nearest.map((v) => v.uid));
    // Release voices whose vehicle left the top-3 before assigning newly entered vehicles
    for (const voice of this.voices) {
      if (voice.vehicleUid !== null && !activeUids.has(voice.vehicleUid)) {
        voice.vehicleUid = null;
        voice.releasedAt = now;
        voice.outGain.gain.setTargetAtTime(0, now, 0.08);
      }
    }

    const assignedByUid = new Map<number, VehicleVoice>();
    for (const voice of this.voices) {
      if (voice.vehicleUid !== null) assignedByUid.set(voice.vehicleUid, voice);
    }

    for (const veh of nearest) {
      let voice = assignedByUid.get(veh.uid);
      const isNewBinding = !voice;
      if (!voice) {
        // Wait for fade-out cooldown before reusing a released voice to avoid waveform-switch clicks
        voice = this.voices.find(
          (v) => v.vehicleUid === null && now - v.releasedAt >= VOICE_COOLDOWN_SEC
        );
        if (!voice) continue;
        voice.vehicleUid = veh.uid;
        assignedByUid.set(veh.uid, voice);
      }

      // Inverse-distance attenuation scaled gently so close vehicles feel present without clipping
      const distGain = Math.min(1, 14 / Math.max(8, veh.depthZM));
      const rawSpeed = Number.isFinite(veh.speedMps) ? veh.speedMps : 0;
      const speedNorm = Math.min(2.2, Math.max(0.05, rawSpeed / 12));
      const isHeavy = veh.def.category === 'bus' || veh.def.category === 'hgv';
      const isEv = veh.def.isElectric;

      if (isEv) {
        if (isNewBinding) voice.osc.type = 'sine';
        voice.osc.frequency.setTargetAtTime(160 + speedNorm * 145, now, 0.08);
        voice.oscGain.gain.setTargetAtTime(0.18, now, 0.08);
        voice.filter.frequency.setTargetAtTime(420 + speedNorm * 520, now, 0.08);
        voice.noiseGain.gain.setTargetAtTime(0.32 * Math.min(1.2, speedNorm), now, 0.08);
      } else if (isHeavy) {
        if (isNewBinding) voice.osc.type = 'sawtooth';
        voice.osc.frequency.setTargetAtTime(44 + speedNorm * 32, now, 0.08);
        voice.oscGain.gain.setTargetAtTime(0.28, now, 0.08);
        voice.filter.frequency.setTargetAtTime(240 + speedNorm * 340, now, 0.08);
        voice.noiseGain.gain.setTargetAtTime(0.55 * Math.min(1.3, speedNorm), now, 0.08);
      } else {
        if (isNewBinding) voice.osc.type = 'triangle';
        voice.osc.frequency.setTargetAtTime(64 + speedNorm * 58, now, 0.08);
        voice.oscGain.gain.setTargetAtTime(0.22, now, 0.08);
        voice.filter.frequency.setTargetAtTime(380 + speedNorm * 460, now, 0.08);
        voice.noiseGain.gain.setTargetAtTime(0.42 * Math.min(1.2, speedNorm), now, 0.08);
      }

      if (voice.panner) {
        const lat = Number.isFinite(veh.lateralXM) ? veh.lateralXM : 0;
        const pan = Math.max(-0.85, Math.min(0.85, lat / 8));
        voice.panner.pan.setTargetAtTime(pan, now, 0.1);
      }
      voice.outGain.gain.setTargetAtTime(distGain * veh.opacity, now, 0.1);
    }
  }

  public dispose(): void {
    this.cancelPendingSuspend();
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
      v.panner?.disconnect();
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
