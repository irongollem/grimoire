// The "body" of a sound preset: what makes a voice sound as if it speaks from inside something (a kettle, a helm, a
// suit of armour). A plain preset is one lowpass plus a gain and a reverb send. A body preset adds a resonant,
// thinned-out shell with a few close slap echoes, which a lowpass cannot make.
//
// The stage is a small chain of nodes:
//
//   in -> highpass(es) -> peaking EQ(s) -> +--------------------> dry gain ---------+-> out
//                                          +-> delay -> slap gain (one per slap) ---+
//
// It is created the first time a body preset is chosen for a target (a sound, a bus or the master) and never before,
// so a sound that never uses one costs nothing: the user plays many sounds at once on a phone. Once created it stays.
// Choosing another preset or "none" ramps it back to neutral (highpass at 10 Hz, peaks at 0 dB, slaps silent, dry at 1)
// through the same ramp as every other effect, so nothing clicks, and it is inserted neutral and only then ramped on.
//
// Every stage here is linear and time-invariant, so where it sits relative to the target's lowpass does not change what
// is heard; it is placed after the lowpass so the existing wiring in front of the filter stays untouched.

import { scheduleLinear } from "@/lib/audio/audioRamp";

export interface BodySpec {
  /** Highpass cutoffs in Hz, in series, in order. Each uses a Butterworth Q (0.707). */
  highpasses: readonly number[];
  /** Peaking EQ bands in series, in order. `Q` is the ordinary (linear) Q of a peaking filter. */
  peaks: readonly { frequency: number; Q: number; gainDb: number }[];
  /** Feed-forward echoes of the input, with no feedback. `gain` is how loud each is relative to the output stage. */
  slaps: readonly { ms: number; gain: number }[];
  /** Level of the direct sound before the output gain. Echoes are taken from the unscaled sound (as ffmpeg's aecho does). */
  input: number;
  /** Level of the whole mix (direct sound and echoes). */
  output: number;
}

export interface BodyStage {
  /** Connect the source here. */
  readonly input: AudioNode;
  /** Connect from here to whatever follows. */
  readonly output: AudioNode;
  /**
   * Ramp the stage to a body preset, or to neutral with `null`. `level` scales the whole mix on top of the spec, for a
   * target that has no gain stage of its own to carry a preset's gain (a bus, the master).
   */
  apply(spec: BodySpec | null, rampMs: number, level?: number): void;
  /** Disconnect every node. The stage is not usable afterwards. */
  dispose(): void;
}

/** Butterworth Q for a 2-pole filter, 1/sqrt(2). A BiquadFilterNode lowpass/highpass takes Q in decibels. */
const BUTTERWORTH_Q_DB = 20 * Math.log10(Math.SQRT1_2);
/** A highpass this low passes everything audible: the neutral state. */
const NEUTRAL_HIGHPASS_HZ = 10;
const NEUTRAL_PEAK_HZ = 1000;
const NEUTRAL_PEAK_Q = 1;

/** Build a stage shaped for `shape` (how many highpasses, peaks and slaps), sitting neutral. */
export function createBodyStage(ctx: BaseAudioContext, shape: BodySpec): BodyStage {
  const highpasses = shape.highpasses.map(() => {
    const f = ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = NEUTRAL_HIGHPASS_HZ;
    f.Q.value = BUTTERWORTH_Q_DB;
    return f;
  });
  const peaks = shape.peaks.map(() => {
    const f = ctx.createBiquadFilter();
    f.type = "peaking";
    f.frequency.value = NEUTRAL_PEAK_HZ;
    f.Q.value = NEUTRAL_PEAK_Q;
    f.gain.value = 0;
    return f;
  });

  const dry = ctx.createGain();
  dry.gain.value = 1;
  const out = ctx.createGain();
  out.gain.value = 1;
  dry.connect(out);

  const slaps = shape.slaps.map((s) => {
    const delay = ctx.createDelay(Math.max(0.05, (s.ms * 2) / 1000));
    delay.delayTime.value = s.ms / 1000;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    delay.connect(gain);
    gain.connect(out);
    return { delay, gain };
  });

  const line: AudioNode[] = [...highpasses, ...peaks];
  for (let i = 0; i + 1 < line.length; i++) line[i].connect(line[i + 1]);
  const tail = line[line.length - 1];
  tail.connect(dry);
  for (const s of slaps) tail.connect(s.delay);

  const all: AudioNode[] = [...highpasses, ...peaks, dry, out, ...slaps.flatMap((s) => [s.delay, s.gain])];

  return {
    input: line[0] ?? dry,
    output: out,
    apply(spec, rampMs, level = 1) {
      highpasses.forEach((f, i) => {
        const wanted = spec?.highpasses[i];
        scheduleLinear(f.frequency, ctx, wanted ?? NEUTRAL_HIGHPASS_HZ, rampMs);
      });
      peaks.forEach((f, i) => {
        const wanted = spec?.peaks[i];
        scheduleLinear(f.frequency, ctx, wanted?.frequency ?? NEUTRAL_PEAK_HZ, rampMs);
        scheduleLinear(f.Q, ctx, wanted?.Q ?? NEUTRAL_PEAK_Q, rampMs);
        scheduleLinear(f.gain, ctx, wanted?.gainDb ?? 0, rampMs);
      });
      const mix = spec ? spec.output * level : 1;
      scheduleLinear(dry.gain, ctx, spec ? spec.input * mix : 1, rampMs);
      slaps.forEach((s, i) => {
        const wanted = spec?.slaps[i];
        // The delay time is not ramped: sliding it would bend the pitch of the echo. A neutral stage is silent anyway.
        if (wanted) s.delay.delayTime.setValueAtTime(wanted.ms / 1000, ctx.currentTime);
        scheduleLinear(s.gain.gain, ctx, wanted ? wanted.gain * mix : 0, rampMs);
      });
    },
    dispose() {
      for (const node of all) {
        try { node.disconnect(); } catch { /* already disconnected */ }
      }
    },
  };
}
