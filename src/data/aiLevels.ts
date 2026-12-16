import type { AiLevel } from "@edge-shared/aiLevels.ts";

/**
 * How the three stops of a campaign's AI choice read on screen (#1449), in order. The wording is the maintainer's;
 * it is shown in Campaign Settings and in the first-open chooser.
 */
export const AI_LEVEL_STOPS: readonly { value: AiLevel; label: string; description: string }[] = [
  {
    value: "none",
    label: "No AI",
    description: "Tables, names and advisors only. Nothing is sent to an AI provider.",
  },
  {
    value: "search",
    label: "Smart search only",
    description:
      "Finds things by meaning and checks your imports. Your campaign's text is sent to AI providers to index and check it; nothing is written for you.",
  },
  {
    value: "everything",
    label: "Everything",
    description:
      "Grimoire also writes, paints, composes and speaks for you: NPCs, monsters, pictures, music, voices and the AI table. Everything it makes is marked as AI.",
  },
];

/** Said under the No AI stop: the choice stops the campaign's own requests, not pictures that already exist. */
export const AI_NONE_PICTURES = "Library pictures may still be AI-made; hide them below.";

/** What the two lower stops do to the screens (#1449), said under the slider in Campaign Settings. */
export const AI_BELOW_EVERYTHING =
  "Below Everything, you and your players are offered nothing to generate: those buttons are hidden, and a few places say generative AI is off instead.";

/** Said under the control whatever is chosen. */
export const AI_ALWAYS_THERE = "Always there, whatever you choose: tables, names and advisors run on dice and arithmetic.";

export function aiLevelDescription(level: AiLevel): string {
  return AI_LEVEL_STOPS.find((stop) => stop.value === level)?.description ?? "";
}
