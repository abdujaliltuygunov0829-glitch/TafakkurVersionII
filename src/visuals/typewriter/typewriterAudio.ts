// =============================================================================
// src/visuals/typewriter/typewriterAudio.ts
// Zero-dependency dual-event physical-modeling mechanical typewriter audio engine.
//
// Signal Chain:
//   voices -> optional StereoPanner -> profileToneFilter (lowpass)
//          -> mild warm WaveShaper -> lowShelfTrim -> DynamicsCompressorNode
//          -> masterGain (volume) -> AudioContext.destination
//
// Strictly lazy: AudioContext is NEVER created or resumed in `standard` or
// `muted` mode, and unlocks cleanly inside the first user gesture on iOS Safari.
// Zero external MP3/WAV files, zero network fetches, zero npm audio deps.
// =============================================================================

import type { TypewriterSoundProfile } from './composerPrefs.js';

interface AudioGraph {
  readonly ctx: AudioContext;
  readonly voiceBus: AudioNode;
  readonly profileToneFilter: BiquadFilterNode;
  readonly masterGain: GainNode;
  readonly whiteNoise: AudioBuffer;
  readonly pinkNoise: AudioBuffer;
}

interface VirtualKeyProfile {
  readonly snapHz: number;
  readonly metalModes: readonly [number, number, number];
  readonly bodyHz: number;
  readonly paperSnapHz: number;
  readonly reboundDelayMs: number;
  readonly reboundHz: number;
}

// 6 subtly distinct deterministic virtual key profiles simulating different
// typebar lever lengths and chassis mounting resonances across the keybed.
const VIRTUAL_KEY_PROFILES: readonly VirtualKeyProfile[] = [
  {
    snapHz: 2950,
    metalModes: [2150, 3420, 4680],
    bodyHz: 158,
    paperSnapHz: 1420,
    reboundDelayMs: 36,
    reboundHz: 2450,
  },
  {
    snapHz: 3650,
    metalModes: [2480, 3860, 4920],
    bodyHz: 184,
    paperSnapHz: 1780,
    reboundDelayMs: 42,
    reboundHz: 2820,
  },
  {
    snapHz: 2580,
    metalModes: [1980, 3140, 4310],
    bodyHz: 148,
    paperSnapHz: 1280,
    reboundDelayMs: 47,
    reboundHz: 2210,
  },
  {
    snapHz: 4120,
    metalModes: [2720, 4050, 4880],
    bodyHz: 204,
    paperSnapHz: 2050,
    reboundDelayMs: 33,
    reboundHz: 3080,
  },
  {
    snapHz: 3280,
    metalModes: [2290, 3590, 4540],
    bodyHz: 172,
    paperSnapHz: 1610,
    reboundDelayMs: 51,
    reboundHz: 2640,
  },
  {
    snapHz: 3820,
    metalModes: [2610, 3740, 4790],
    bodyHz: 194,
    paperSnapHz: 1890,
    reboundDelayMs: 39,
    reboundHz: 2940,
  },
];

const MAX_ACTIVE_VOICES = 24;

function buildWarmSaturationCurve(drive = 1.18): Float32Array<ArrayBuffer> {
  const samples = 512;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

function createNoiseBuffers(ctx: AudioContext): {
  whiteNoise: AudioBuffer;
  pinkNoise: AudioBuffer;
} {
  const length = Math.floor(ctx.sampleRate * 0.42);
  const whiteNoise = ctx.createBuffer(1, length, ctx.sampleRate);
  const pinkNoise = ctx.createBuffer(1, length, ctx.sampleRate);
  const wData = whiteNoise.getChannelData(0);
  const pData = pinkNoise.getChannelData(0);

  // Paul Kellet pink-noise filter state
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let maxPink = 0.001;

  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    wData[i] = white;

    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    pData[i] = pink;
    const absPink = Math.abs(pink);
    if (absPink > maxPink) maxPink = absPink;
  }

  // Normalize pink noise cleanly to ±0.92
  const invPink = 0.92 / maxPink;
  for (let i = 0; i < length; i += 1) {
    pData[i] = (pData[i] ?? 0) * invPink;
  }

  return { whiteNoise, pinkNoise };
}

class TypewriterAudioEngine {
  private graph: AudioGraph | null = null;
  private profile: TypewriterSoundProfile = 'classic';
  private volume = 0.7;
  private lastKeyAt = 0;
  private lastProfileIdx = -1;
  private rotationStep = 0;
  private activeVoices = 0;
  private previewTimers: number[] = [];

  setConfig(profile: TypewriterSoundProfile, volume: number): void {
    this.profile = profile;
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.7));
    if (this.graph) {
      const now = this.graph.ctx.currentTime;
      const effectiveGain = this.computeMasterGain();
      const toneCutoff = this.profile === 'soft' ? 2250 : 14000;
      this.graph.masterGain.gain.setTargetAtTime(effectiveGain, now, 0.015);
      this.graph.profileToneFilter.frequency.setTargetAtTime(toneCutoff, now, 0.02);
    }
  }

  private computeMasterGain(): number {
    if (this.profile === 'muted') return 0;
    return this.profile === 'soft' ? this.volume * 0.55 : this.volume * 0.9;
  }

  /**
   * Lazily initializes and unlocks ONE shared AudioContext inside a user gesture.
   * Returns null immediately if muted or Web Audio is unsupported.
   */
  private ensureGraph(): AudioGraph | null {
    if (this.profile === 'muted' || this.volume <= 0.001) return null;
    if (typeof window === 'undefined') return null;

    if (!this.graph) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return null;

      try {
        const ctx = new Ctor();
        const now = ctx.currentTime;

        // Profile tone filter (full open in classic, warm ~2.25 kHz roll-off in soft)
        const profileToneFilter = ctx.createBiquadFilter();
        profileToneFilter.type = 'lowpass';
        profileToneFilter.frequency.setValueAtTime(
          this.profile === 'soft' ? 2250 : 14000,
          now,
        );
        profileToneFilter.Q.setValueAtTime(0.65, now);

        // Mild warm analog saturation (gentle tanh curve, zero harsh fuzz)
        const warmShaper = ctx.createWaveShaper();
        warmShaper.curve = buildWarmSaturationCurve(1.18);
        warmShaper.oversample = 'none';

        // Subtle low-shelf trim to keep rapid thuds dry and tight, never boomy
        const lowShelfTrim = ctx.createBiquadFilter();
        lowShelfTrim.type = 'lowshelf';
        lowShelfTrim.frequency.setValueAtTime(125, now);
        lowShelfTrim.gain.setValueAtTime(-2.5, now);

        // Protective dynamics compressor for 100+ WPM bursts
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-16, now);
        compressor.knee.setValueAtTime(14, now);
        compressor.ratio.setValueAtTime(4, now);
        compressor.attack.setValueAtTime(0.002, now);
        compressor.release.setValueAtTime(0.075, now);

        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(this.computeMasterGain(), now);

        profileToneFilter.connect(warmShaper);
        warmShaper.connect(lowShelfTrim);
        lowShelfTrim.connect(compressor);
        compressor.connect(masterGain);
        masterGain.connect(ctx.destination);

        const { whiteNoise, pinkNoise } = createNoiseBuffers(ctx);

        this.graph = {
          ctx,
          voiceBus: profileToneFilter,
          profileToneFilter,
          masterGain,
          whiteNoise,
          pinkNoise,
        };
      } catch {
        return null;
      }
    }

    if (this.graph.ctx.state === 'suspended') {
      void this.graph.ctx.resume().catch(() => undefined);
    }

    return this.graph;
  }

  /** Subtle per-hit micro-jitter (±4–8%) blended with virtual key profiles. */
  private jitter(base: number, spread = 0.06): number {
    return base * (1 + (Math.random() * 2 - 1) * spread);
  }

  /** Non-repeating rotation across the 6 virtual key profiles. */
  private nextKeyProfile(): VirtualKeyProfile {
    this.rotationStep = (this.rotationStep + 1) % VIRTUAL_KEY_PROFILES.length;
    let idx =
      (this.rotationStep + Math.floor(Math.random() * 3)) %
      VIRTUAL_KEY_PROFILES.length;
    if (idx === this.lastProfileIdx) {
      idx = (idx + 1) % VIRTUAL_KEY_PROFILES.length;
    }
    this.lastProfileIdx = idx;
    return VIRTUAL_KEY_PROFILES[idx]!;
  }

  /** Tracks concurrent scheduled voices so dense bursts stay clean and unclipped. */
  private reserveVoiceSlot(durationSec: number): boolean {
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return false;
    this.activeVoices += 1;
    if (typeof window !== 'undefined') {
      window.setTimeout(
        () => {
          this.activeVoices = Math.max(0, this.activeVoices - 1);
        },
        Math.max(25, Math.ceil(durationSec * 1000) + 15),
      );
    } else {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }
    return true;
  }

  /** Gentle carriage-X stereo panner (safe fallback if StereoPannerNode unavailable). */
  private createVoiceOutput(graph: AudioGraph, carriageNorm: number): AudioNode {
    const pan = Math.max(-0.34, Math.min(0.34, (carriageNorm - 0.5) * 0.68));
    if (typeof graph.ctx.createStereoPanner === 'function') {
      const panner = graph.ctx.createStereoPanner();
      panner.pan.setValueAtTime(pan, graph.ctx.currentTime);
      panner.connect(graph.voiceBus);
      return panner;
    }
    return graph.voiceBus;
  }

  /** Schedules a short filtered noise burst from a pre-baked buffer. */
  private scheduleNoiseBurst(
    graph: AudioGraph,
    buffer: AudioBuffer,
    dest: AudioNode,
    startTime: number,
    options: {
      readonly filterType: BiquadFilterType;
      readonly freqHz: number;
      readonly endFreqHz?: number;
      readonly q?: number;
      readonly peakGain: number;
      readonly attackSec: number;
      readonly decaySec: number;
    },
  ): void {
    const { ctx } = graph;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = options.filterType;
    filter.frequency.setValueAtTime(options.freqHz, startTime);
    if (options.endFreqHz !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, options.endFreqHz),
        startTime + options.decaySec,
      );
    }
    if (options.q !== undefined) {
      filter.Q.setValueAtTime(options.q, startTime);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0005, options.peakGain),
      startTime + options.attackSec,
    );
    gain.gain.exponentialRampToValueAtTime(
      0.0004,
      startTime + options.attackSec + options.decaySec,
    );

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    const totalDur = options.attackSec + options.decaySec + 0.012;
    const maxOffset = Math.max(0, buffer.duration - totalDur - 0.01);
    src.start(startTime, Math.random() * maxOffset, totalDur);
  }

  /** Schedules a dry, restrained damped mechanical mode (never a loud rubbery sweep). */
  private scheduleDampedMode(
    graph: AudioGraph,
    dest: AudioNode,
    startTime: number,
    options: {
      readonly type: OscillatorType;
      readonly startHz: number;
      readonly endHz: number;
      readonly peakGain: number;
      readonly attackSec: number;
      readonly decaySec: number;
      readonly lowpassHz?: number;
    },
  ): void {
    const { ctx } = graph;
    const osc = ctx.createOscillator();
    osc.type = options.type;
    osc.frequency.setValueAtTime(options.startHz, startTime);
    if (options.endHz !== options.startHz) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(30, options.endHz),
        startTime + options.decaySec,
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(
      Math.max(0.0005, options.peakGain),
      startTime + options.attackSec,
    );
    gain.gain.exponentialRampToValueAtTime(
      0.0004,
      startTime + options.attackSec + options.decaySec,
    );

    osc.connect(gain);
    if (options.lowpassHz) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(options.lowpassHz, startTime);
      gain.connect(lp);
      lp.connect(dest);
    } else {
      gain.connect(dest);
    }

    osc.start(startTime);
    osc.stop(startTime + options.attackSec + options.decaySec + 0.015);
  }

  /**
   * 1. Character Keystroke (3-Phase Physical Event + 6 Virtual Key Profiles):
   *    Phase A (0–6ms):  Crisp typebar / ribbon strike + 2-3 high-Q steel guide resonances
   *    Phase B (0–26ms): Restrained warm platen body thud + dry paper snap
   *    Phase C (30–55ms): Quieter, drier escapement rebound micro-click (skipped on dense repeats)
   */
  playKeystroke(carriageNorm = 0.35, isRepeat = false): void {
    const nowMs = performance.now();
    const deltaMs = nowMs - this.lastKeyAt;
    const isDenseBurst = isRepeat || deltaMs < 42;
    if (deltaMs < (isRepeat ? 28 : 16)) return;
    this.lastKeyAt = nowMs;

    const graph = this.ensureGraph();
    if (!graph) return;
    if (!this.reserveVoiceSlot(isDenseBurst ? 0.04 : 0.085)) return;

    const t = graph.ctx.currentTime;
    const isSoft = this.profile === 'soft';
    const keyProf = this.nextKeyProfile();
    const dest = this.createVoiceOutput(graph, carriageNorm);

    const burstGainScale = isDenseBurst ? 0.56 : 1.0;
    const brightnessScale = isDenseBurst ? 0.72 : 1.0;

    // --- Phase A: Typebar / ribbon strike (0–6 ms) + high-Q steel guide modes ---
    this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, t, {
      filterType: 'highpass',
      freqHz: this.jitter(keyProf.snapHz * brightnessScale, 0.07),
      peakGain: this.jitter((isSoft ? 0.16 : 0.34) * burstGainScale, 0.07),
      attackSec: 0.0008,
      decaySec: isSoft ? 0.004 : 0.0055,
    });

    const modeCount = isSoft || isDenseBurst ? 2 : 3;
    for (let i = 0; i < modeCount; i += 1) {
      const modeHz = this.jitter(
        keyProf.metalModes[i]! * (isSoft ? 0.85 : 1.0),
        0.05,
      );
      this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, t + 0.0005 * i, {
        filterType: 'bandpass',
        freqHz: modeHz,
        q: isSoft ? 9 : 14 + i * 2,
        peakGain:
          this.jitter((isSoft ? 0.09 : 0.19 - i * 0.035) * burstGainScale, 0.07),
        attackSec: 0.0008,
        decaySec: 0.01 + i * 0.003,
      });
    }

    // --- Phase B: Paper & platen impact (0–26 ms) ---
    // Dry paper snap (1.1–2.4 kHz bandpass noise, 10–16 ms)
    this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, t + 0.001, {
      filterType: 'bandpass',
      freqHz: this.jitter(keyProf.paperSnapHz * brightnessScale, 0.07),
      q: 1.7,
      peakGain: this.jitter((isSoft ? 0.24 : 0.36) * burstGainScale, 0.07),
      attackSec: 0.0015,
      decaySec: isSoft ? 0.011 : 0.014,
    });

    // Restrained warm platen body thud (140–230 Hz damped mode, tiny pitch drop)
    const bodyStart = this.jitter(keyProf.bodyHz, 0.06);
    this.scheduleDampedMode(graph, dest, t + 0.001, {
      type: 'triangle',
      startHz: bodyStart,
      endHz: bodyStart * 0.78,
      peakGain: this.jitter((isSoft ? 0.17 : 0.24) * burstGainScale, 0.06),
      attackSec: 0.0018,
      decaySec: 0.022,
      lowpassHz: 420,
    });

    // --- Phase C: Key-up / escapement rebound (30–55 ms delayed) ---
    if (!isDenseBurst) {
      const reboundAt = t + this.jitter(keyProf.reboundDelayMs, 0.08) / 1000;
      const reboundGain = (isSoft ? 0.26 : 0.34);

      this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, reboundAt, {
        filterType: 'bandpass',
        freqHz: this.jitter(keyProf.reboundHz, 0.07),
        q: 2.5,
        peakGain: this.jitter(0.28 * reboundGain, 0.07),
        attackSec: 0.001,
        decaySec: 0.008,
      });

      // Tiny muted escapement spring tick
      this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, reboundAt + 0.0015, {
        filterType: 'bandpass',
        freqHz: this.jitter(1680, 0.08),
        q: 10,
        peakGain: this.jitter((isSoft ? 0.04 : 0.08) * reboundGain, 0.07),
        attackSec: 0.0008,
        decaySec: 0.012,
      });
    }
  }

  /**
   * 2. Spacebar: broader, deeper hollow-bar knock + slower rebound (45–65 ms).
   */
  playSpacebar(carriageNorm = 0.35, isRepeat = false): void {
    const nowMs = performance.now();
    const deltaMs = nowMs - this.lastKeyAt;
    const isDenseBurst = isRepeat || deltaMs < 42;
    if (deltaMs < (isRepeat ? 32 : 18)) return;
    this.lastKeyAt = nowMs;

    const graph = this.ensureGraph();
    if (!graph) return;
    if (!this.reserveVoiceSlot(isDenseBurst ? 0.05 : 0.11)) return;

    const t = graph.ctx.currentTime;
    const isSoft = this.profile === 'soft';
    const dest = this.createVoiceOutput(graph, carriageNorm);
    const scale = isDenseBurst ? 0.56 : 1.0;

    // Hollow-bar resonant knock (280–650 Hz pink noise)
    this.scheduleNoiseBurst(graph, graph.pinkNoise, dest, t, {
      filterType: 'bandpass',
      freqHz: this.jitter(isSoft ? 360 : 460, 0.08),
      q: 1.35,
      peakGain: this.jitter((isSoft ? 0.36 : 0.52) * scale, 0.07),
      attackSec: 0.002,
      decaySec: 0.036,
    });

    // Subtle plastic/metal bar edge click
    this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, t, {
      filterType: 'bandpass',
      freqHz: this.jitter(1280, 0.08),
      q: 2.0,
      peakGain: this.jitter((isSoft ? 0.11 : 0.19) * scale, 0.07),
      attackSec: 0.001,
      decaySec: 0.012,
    });

    // Muted chassis thud (restrained, dry)
    this.scheduleDampedMode(graph, dest, t + 0.001, {
      type: 'triangle',
      startHz: this.jitter(114, 0.06),
      endHz: 80,
      peakGain: this.jitter((isSoft ? 0.2 : 0.29) * scale, 0.06),
      attackSec: 0.0025,
      decaySec: 0.03,
      lowpassHz: 320,
    });

    // Slower spacebar rebound (45–65 ms delayed)
    if (!isDenseBurst) {
      const reboundAt = t + this.jitter(54, 0.12) / 1000;
      this.scheduleNoiseBurst(graph, graph.pinkNoise, dest, reboundAt, {
        filterType: 'bandpass',
        freqHz: this.jitter(720, 0.08),
        q: 1.8,
        peakGain: this.jitter(isSoft ? 0.1 : 0.16, 0.08),
        attackSec: 0.0015,
        decaySec: 0.014,
      });
    }
  }

  /**
   * 3. Backspace: tight, dry mechanical ratchet tick (minimal low boom).
   */
  playBackspace(carriageNorm = 0.35, isRepeat = false): void {
    const nowMs = performance.now();
    const deltaMs = nowMs - this.lastKeyAt;
    const isDenseBurst = isRepeat || deltaMs < 42;
    if (deltaMs < (isRepeat ? 32 : 20)) return;
    this.lastKeyAt = nowMs;

    const graph = this.ensureGraph();
    if (!graph) return;
    if (!this.reserveVoiceSlot(0.035)) return;

    const t = graph.ctx.currentTime;
    const isSoft = this.profile === 'soft';
    const dest = this.createVoiceOutput(graph, carriageNorm);
    const scale = isDenseBurst ? 0.54 : 1.0;

    // Crisp dampened ratchet tooth click
    this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, t, {
      filterType: 'bandpass',
      freqHz: this.jitter(isSoft ? 1750 : 2550, 0.07),
      q: 3.1,
      peakGain: this.jitter((isSoft ? 0.2 : 0.34) * scale, 0.07),
      attackSec: 0.0008,
      decaySec: 0.009,
    });

    // Tiny steel pawl ping (dry, zero low boom)
    if (!isSoft) {
      this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, t + 0.001, {
        filterType: 'bandpass',
        freqHz: this.jitter(3750, 0.07),
        q: 11,
        peakGain: this.jitter(0.12 * scale, 0.08),
        attackSec: 0.0006,
        decaySec: 0.007,
      });
    }
  }

  /**
   * 4. Enter / Carriage Return (NO bell!):
   *    Low-level brushed-rail friction sweep (~205 ms) + 7–8 staggered tiny
   *    escapement ratchet ticks settling into a soft platen line-feed clack-thud.
   */
  playCarriageReturn(): void {
    const graph = this.ensureGraph();
    if (!graph) return;
    if (!this.reserveVoiceSlot(0.28)) return;

    const t = graph.ctx.currentTime;
    const isSoft = this.profile === 'soft';
    const dest = graph.voiceBus;

    const slideDur = this.jitter(0.205, 0.08); // ~188–222 ms

    // Brushed-rail friction sweep (pink noise)
    this.scheduleNoiseBurst(graph, graph.pinkNoise, dest, t, {
      filterType: 'bandpass',
      freqHz: isSoft ? 720 : 980,
      endFreqHz: 430,
      q: 1.5,
      peakGain: isSoft ? 0.12 : 0.2,
      attackSec: 0.018,
      decaySec: slideDur,
    });

    // 7–8 staggered tiny escapement ratchet ticks across the carriage zip
    const tickCount = isSoft ? 6 : 8;
    let cursor = 0.014;
    for (let i = 0; i < tickCount; i += 1) {
      const progress = i / Math.max(1, tickCount - 1);
      const tickAt = t + cursor;
      // Slightly wider spacing as the carriage decelerates near the stop
      cursor += this.jitter(0.017 + progress * 0.011, 0.12);

      this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, tickAt, {
        filterType: 'bandpass',
        freqHz: this.jitter(2250 + progress * 750, 0.08),
        q: 7.5,
        peakGain: this.jitter(isSoft ? 0.055 : 0.11, 0.12),
        attackSec: 0.0007,
        decaySec: 0.007,
      });
    }

    // Soft platen line-feed clack-thud as carriage settles
    const stopAt = t + slideDur - 0.025;
    this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, stopAt, {
      filterType: 'bandpass',
      freqHz: this.jitter(1150, 0.07),
      q: 1.8,
      peakGain: isSoft ? 0.14 : 0.24,
      attackSec: 0.0015,
      decaySec: 0.016,
    });
    this.scheduleDampedMode(graph, dest, stopAt + 0.001, {
      type: 'triangle',
      startHz: 148,
      endHz: 108,
      peakGain: isSoft ? 0.14 : 0.22,
      attackSec: 0.002,
      decaySec: 0.028,
      lowpassHz: 360,
    });
  }

  /**
   * 5. Warm Margin Bell (ONLY triggered once when crossing ~78% line width):
   *    Softly detuned damped brass partials, rolled off gently so it sounds
   *    warm & vintage—never piercing like a microwave timer (~520 ms decay).
   */
  playMarginBell(): void {
    const graph = this.ensureGraph();
    if (!graph) return;
    if (!this.reserveVoiceSlot(0.62)) return;

    const { ctx } = graph;
    const t = ctx.currentTime;
    const isSoft = this.profile === 'soft';

    const bellBus = ctx.createBiquadFilter();
    bellBus.type = 'lowpass';
    bellBus.frequency.setValueAtTime(isSoft ? 1850 : 3200, t);
    bellBus.Q.setValueAtTime(0.7, t);
    bellBus.connect(graph.voiceBus);

    // Tiny brass hammer tap (~4 ms)
    this.scheduleNoiseBurst(graph, graph.whiteNoise, bellBus, t, {
      filterType: 'bandpass',
      freqHz: 2450,
      q: 4.5,
      peakGain: isSoft ? 0.05 : 0.09,
      attackSec: 0.0006,
      decaySec: 0.005,
    });

    // Softly detuned damped brass partials (warm lower-mid fundamental, ~0.22–0.28x relative volume)
    const baseGain = isSoft ? 0.13 : 0.24;
    const partials: readonly {
      readonly hz: number;
      readonly gain: number;
      readonly decay: number;
    }[] = [
      { hz: this.jitter(1185, 0.01), gain: baseGain, decay: isSoft ? 0.46 : 0.56 },
      { hz: this.jitter(1191, 0.01), gain: baseGain * 0.42, decay: isSoft ? 0.42 : 0.52 },
      { hz: this.jitter(2398, 0.012), gain: baseGain * 0.24, decay: isSoft ? 0.24 : 0.34 },
      { hz: this.jitter(3510, 0.015), gain: baseGain * 0.08, decay: 0.16 },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.hz, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(p.gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0005, t + p.decay);

      osc.connect(g);
      g.connect(bellBus);
      osc.start(t);
      osc.stop(t + p.decay + 0.02);
    }
  }

  /**
   * 6. Argument Submit (`feed`):
   *    Smooth brief roller-feed friction zip + 4 soft ascending ratchet ticks.
   */
  playPageFeed(): void {
    const graph = this.ensureGraph();
    if (!graph) return;
    if (!this.reserveVoiceSlot(0.2)) return;

    const t = graph.ctx.currentTime;
    const isSoft = this.profile === 'soft';
    const dest = graph.voiceBus;

    // Smooth roller friction zip
    this.scheduleNoiseBurst(graph, graph.pinkNoise, dest, t, {
      filterType: 'bandpass',
      freqHz: 520,
      endFreqHz: isSoft ? 1150 : 1480,
      q: 1.7,
      peakGain: isSoft ? 0.14 : 0.22,
      attackSec: 0.016,
      decaySec: 0.14,
    });

    // 4 soft ascending roller ratchet ticks
    const tickTimes = [0.022, 0.056, 0.09, 0.124];
    tickTimes.forEach((offset, idx) => {
      this.scheduleNoiseBurst(graph, graph.whiteNoise, dest, t + offset, {
        filterType: 'bandpass',
        freqHz: this.jitter(1750 + idx * 240, 0.06),
        q: 6.5,
        peakGain: this.jitter(isSoft ? 0.07 : 0.13, 0.08),
        attackSec: 0.0008,
        decaySec: 0.008,
      });
    });

    // Gentle stop click
    this.scheduleDampedMode(graph, dest, t + 0.145, {
      type: 'triangle',
      startHz: 190,
      endHz: 118,
      peakGain: isSoft ? 0.12 : 0.18,
      attackSec: 0.0015,
      decaySec: 0.02,
      lowpassHz: 380,
    });
  }

  /**
   * 7. Audible Profile Preview:
   *    3 quick varied virtual key clicks (no bell) so users immediately hear
   *    the difference when switching to `classic` or `soft` in the sound popover.
   */
  playProfilePreview(profile: TypewriterSoundProfile, volume: number): void {
    this.clearPreviewTimers();
    this.setConfig(profile, volume);
    if (profile === 'muted' || volume <= 0.001) return;

    this.lastKeyAt = 0;
    this.playKeystroke(0.32, false);

    if (typeof window !== 'undefined') {
      const t1 = window.setTimeout(() => {
        this.lastKeyAt = 0;
        this.playKeystroke(0.42, false);
      }, 92);
      const t2 = window.setTimeout(() => {
        this.lastKeyAt = 0;
        this.playKeystroke(0.52, false);
      }, 178);
      this.previewTimers.push(t1, t2);
    }
  }

  private clearPreviewTimers(): void {
    if (typeof window === 'undefined') return;
    for (const id of this.previewTimers) {
      window.clearTimeout(id);
    }
    this.previewTimers = [];
  }
}

// Single module instance; AudioContext stays `null` until first user sound in Typewriter mode
export const typewriterAudio = new TypewriterAudioEngine();
