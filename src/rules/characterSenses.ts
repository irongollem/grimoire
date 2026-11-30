import { devilsSightRange, SENSE_TYPES, senseRanges, type SenseType } from "@/lib/senses";
import type { RulesetKey } from "@/types/ruleset.types";
import { subjectOf } from "@/rules/features/classEngine";
import { resolveSenses } from "@/systems/dnd5e/engine/resolve";
import type { EngineFeature } from "@/systems/dnd5e/engine/subject.types";

/** Feet per sense; 0 means the character does not have it. */
export type SenseRanges = Record<SenseType, number>;

/** The icon-backed senses plus Devil's Sight, which sees through magical darkness and has no glyph. */
export type CharacterSenses = SenseRanges & { devilsSight: number };

/**
 * What a character perceives beyond ordinary sight, in feet per sense: the better of what its features grant (the
 * species' and subrace's trait rows carry `sense` effects, #911 wave 3a) and what the character's own senses field
 * lists (items, spells). The two sources do not add up: 5e takes the larger range, never the sum.
 */
export function characterSenses(input: {
  /** The features whose `sense` effects count (a species' traits); none for a creature that has none. */
  features?: readonly EngineFeature[] | null;
  ruleset: RulesetKey;
  senses: string | null | undefined;
}): CharacterSenses {
  const out = { ...senseRanges(input.senses), devilsSight: devilsSightRange(input.senses) };
  if (input.features && input.features.length > 0) {
    const granted = resolveSenses(subjectOf(input.features, 0), { ruleset: input.ruleset }).value;
    for (const sense of SENSE_TYPES) out[sense] = Math.max(out[sense], granted[sense] ?? 0);
    out.devilsSight = Math.max(out.devilsSight, granted.devils_sight ?? 0);
  }
  return out;
}

/** "Blindsight 10 ft., darkvision 60 ft., devil's sight 120 ft." in a fixed order, Devil's Sight last, for displays; "" when there are none. */
export function formatSenses(ranges: SenseRanges & { devilsSight?: number }): string {
  const parts: string[] = [];
  for (const sense of SENSE_TYPES) {
    const feet = ranges[sense];
    if (feet) parts.push(`${sense} ${feet} ft.`);
  }
  if (ranges.devilsSight) parts.push(`devil's sight ${ranges.devilsSight} ft.`);
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
