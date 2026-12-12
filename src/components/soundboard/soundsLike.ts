// The words for each effect preset, where a DM picks how a pad or a playing sound sounds ("Sounds like").
//
// Apart from the presets themselves (lib/audio/audioEffectPresets.ts) on purpose: the engine is in every client's
// boot bundle, players' included, and these words are only ever shown on the DM's soundboard.

import type { AudioEffectPreset } from "@/types/sound.types";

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
