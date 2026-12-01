import { parsePassive } from "@/rules/features/parsePassive";
import type { TrackerDef } from "@/types/rule.types";

/**
 * The first thing wrong with the effects a rule's levels hold, worded for the DM, or null when every level reads. A level's
 * effects are the engine's own, so they go through the strict parser the app reads them back with: an effect with a blank
 * field would be left out on read, and the DM would never see why a level does nothing. Checked before the rule is saved.
 */
export function levelEffectsError(tracker: TrackerDef | null): string | null {
  if (tracker === null || tracker.levels === undefined) return null;
  for (const level of tracker.levels) {
    if (level.effects === undefined || level.effects.length === 0) continue;
    const errors: string[] = [];
    parsePassive(level.effects, errors, "effects");
    const name = level.label.trim() === "" ? `The level at ${String(level.value)}` : `The level "${level.label}"`;
    if (errors.length > 0) return `${name} has an effect that is not finished: ${errors[0]}.`;
  }
  return null;
}
