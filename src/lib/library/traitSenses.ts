import { tiptapToPlainText } from "@/lib/tiptap/tiptapText";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import type { PassiveEffect, SenseKind } from "@/systems/dnd5e/engine/effects.types";

/**
 * Senses a trait's words state outright, as `sense` effects (#911 wave 3a). Prose becomes data here, once, where a trait row
 * is created (the migration that made species traits rows does the same in SQL, `pg_temp.senses_of`; the Open5e importer, the
 * library seed and the species AI call this); nothing at runtime reads a trait's words. A sense counts only when its own
 * sentence gives a range: "You have Darkvision with a range of 60 feet", "Your darkvision has a radius of 120 feet",
 * "Blindsight 10 ft.". A mention with no range ("you have darkvision") sets nothing. Decided from the text; the name only
 * stands in for the sense word when a trait named for a sense (Darkvision) states its range without saying it.
 */
const SENSES = ["darkvision", "blindsight", "tremorsense", "truesight"] as const satisfies readonly SenseKind[];
const RANGE = /(\d+)[\s-]*(?:feet|foot|ft)\b/i;

export type StatedSense = Extract<PassiveEffect, { kind: "sense" }>;

export function sensesStatedIn(description: string | null | undefined, name?: string | null): StatedSense[] {
  const text = tiptapToPlainText(description ?? "");
  const best = new Map<SenseKind, number>();
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    for (const sense of SENSES) {
      const at = sentence.search(new RegExp(sense, "i"));
      if (at < 0) continue;
      // The range after the sense's name, else one before it in the same sentence ("Within 60 feet you have darkvision").
      const after = RANGE.exec(sentence.slice(at + sense.length)) ?? RANGE.exec(sentence.slice(0, at));
      if (!after) continue;
      best.set(sense, Math.max(best.get(sense) ?? 0, Number(after[1])));
    }
  }
  // A trait named for the sense ("Darkvision") whose prose never says the word: the 2014 SRD's "You can see in dim light
  // within 60 feet of you as if it were bright light". The name says which sense it is, the first range in the words how far.
  for (const sense of SENSES) {
    if (best.has(sense) || !new RegExp(sense, "i").test(name ?? "")) continue;
    const range = RANGE.exec(text);
    if (range) best.set(sense, Number(range[1]));
  }
  return SENSES.flatMap((sense) => (best.has(sense) ? [{ kind: "sense" as const, sense, feet: best.get(sense)! }] : []));
}

/** The mechanics with the senses the words state added to `passive`; one already there is not added twice. */
export function withStatedSenses(
  mechanics: FeatureMechanics,
  description: string | null | undefined,
  name?: string | null,
): FeatureMechanics {
  const stated = sensesStatedIn(description, name);
  const have = mechanics.passive ?? [];
  const added = stated.filter((s) => !have.some((e) => e.kind === "sense" && e.sense === s.sense && e.feet === s.feet));
  return added.length === 0 ? mechanics : { ...mechanics, passive: [...have, ...added] };
}
