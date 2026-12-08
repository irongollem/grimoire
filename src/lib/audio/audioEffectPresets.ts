// Effect presets for the soundboard's Web Audio engine (ported from the old soundboard.ts EFFECT_PARAMS).
//
// Each preset is one lowpass (frequency, Q), a gain, a reverb send and a tail length. A preset may also carry a `body`
// (see bodyStage.ts), the resonant shell and close echoes of a voice inside something hollow.

import type { AudioEffectPreset } from "@/types/sound.types";
import type { BodySpec } from "@/lib/audio/bodyStage";

export interface FilterTarget {
  frequency: number; // lowpass cutoff (Hz)
  Q: number;         // resonance, in dB (a BiquadFilterNode lowpass takes its Q in decibels)
  gain: number;       // linear gain multiplier contributed by the effect — < 1 = quieter
  /**
   * How much of this signal is fed to the shared reverb, 0–1.
   *
   * Occlusion presets (door, wall, distance) are about something being *blocked*,
   * so they stay dry. Spaces are defined by their reflections, so cave and sewer
   * send heavily — a lowpass alone makes a cave sound merely muffled, which is
   * the wrong instinct entirely.
   */
  send: number;
  /** Reverb tail length in seconds, used when this preset drives the shared convolver. */
  decay: number;
  /** Optional resonant shell and slap echoes, added in front of the lowpass only while this preset is chosen. */
  body?: BodySpec;
}

/**
 * The kettle: a voice speaking from inside a kettle (also a helm, a suit of armour, a lamp, a bell). The recipe is the
 * one the maintainer approved by ear, as an ffmpeg chain:
 *
 *   highpass 80; peaking 620 Hz Q3 +9 dB; peaking 1700 Hz Q4 +6 dB; highpass 230;
 *   aecho 0.8:0.75:7|13|21:0.5|0.36|0.24; lowpass 2600 Q1.1; volume 0.8; reverb send 0.16, 0.6 s tail.
 *
 * aecho takes the direct sound at input x output (0.8 x 0.75 = 0.6) and each echo at decay x output (0.375, 0.27, 0.18),
 * the echoes being delayed copies of the unscaled input with no feedback; the engine's stage reproduces that.
 * The lowpass Q is 1.1 as an ordinary Q, which is 0.83 dB on a BiquadFilterNode.
 *
 * `gain` 0.55 stands in for ffmpeg's `volume 0.8`, which the audition followed with a loudness normalisation the app
 * does not have. It is the loudness setting, not part of the recipe, and it was measured: the shell has +9 and +6 dB
 * peaks and echoes that add up (a pure tone at 1.7 kHz comes out 2.86 times louder), so at 1 the loudest of 57 recorded
 * voices rose to 1.76 times its dry peak. 1 / 1.76 is 0.57, so 0.55 keeps every one of them at or below its dry peak,
 * which puts speech at about 3 to 9 dB below dry, the same ballpark as the door (0.50) and the cave (0.65). Only a
 * steady tone near 1.7 kHz can still exceed its dry level. See the soundboard feature doc, "Kettle loudness".
 */
const KETTLE_BODY: BodySpec = {
  highpasses: [80, 230],
  peaks: [
    { frequency: 620, Q: 3, gainDb: 9 },
    { frequency: 1700, Q: 4, gainDb: 6 },
  ],
  slaps: [
    { ms: 7, gain: 0.5 },
    { ms: 13, gain: 0.36 },
    { ms: 21, gain: 0.24 },
  ],
  input: 0.8,
  output: 0.75,
};

export const EFFECT_PARAMS: Record<Exclude<AudioEffectPreset, "none">, FilterTarget> = {
  through_door: { frequency: 700,  Q: 1.2, gain: 0.50, send: 0.05, decay: 0.6 }, // wood: muffled, slight resonance
  through_wall: { frequency: 220,  Q: 0.8, gain: 0.25, send: 0.03, decay: 0.5 }, // stone: very muffled, barely there
  distant:      { frequency: 1800, Q: 0.5, gain: 0.35, send: 0.25, decay: 1.4 }, // air: loses sparkle, some space
  underwater:   { frequency: 150,  Q: 3.5, gain: 0.40, send: 0.15, decay: 1.0 }, // water: heavy, resonant, damped
  cave:         { frequency: 900,  Q: 2.5, gain: 0.65, send: 0.55, decay: 3.2 }, // stone: long, diffuse tail
  sewer:        { frequency: 500,  Q: 2.2, gain: 0.55, send: 0.45, decay: 1.6 }, // wet tunnel: tighter, slappier
  kettle:       { frequency: 2600, Q: 0.83, gain: 0.55, send: 0.16, decay: 0.6, body: KETTLE_BODY }, // hollow metal: boxy, tinny, close slaps
};

// Fully open — passes all frequencies, no gain reduction, fully dry.
export const OPEN_FILTER: FilterTarget = { frequency: 22000, Q: 0.7071, gain: 1.0, send: 0, decay: 1.5 };

/**
 * What a preset is called where a DM picks how something sounds ("Sounds like"): the pad's quick editor, the hold
 * sheet's chips and every row of the mix. One table, so the three cannot drift; a Record, so a new preset fails to
 * compile until it has words.
 */
const SOUNDS_LIKE_LABEL: Record<AudioEffectPreset, string> = {
  none: "As recorded",
  through_door: "Through a door",
  through_wall: "Through a wall",
  distant: "Far away",
  underwater: "Underwater",
  cave: "In a cave",
  sewer: "In the sewers",
  kettle: "Inside a kettle",
};

/** The presets in the order they are offered, with their words. */
export const SOUNDS_LIKE: readonly { value: AudioEffectPreset; label: string }[] = (
  ["none", "through_door", "through_wall", "distant", "underwater", "cave", "sewer", "kettle"] as const
).map((value) => ({ value, label: SOUNDS_LIKE_LABEL[value] }));

/** The words for a preset. */
export function soundsLikeLabel(preset: AudioEffectPreset): string {
  return SOUNDS_LIKE_LABEL[preset];
}
