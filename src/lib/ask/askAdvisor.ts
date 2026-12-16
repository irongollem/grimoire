/**
 * The Familiar's advisor cards (#1449 round 5, design frame 05): a form with a live answer and no Roll. They cost nothing,
 * send nothing to a model and are shown at every stop of the AI slider. This is the one list of them: the shelf's Advise
 * group reads it, and so does the thread that draws each card.
 */
import type { GameFeature } from "@/systems/registry";

export const ADVISOR_IDS = ["spell-level", "monster-cr", "encounter-difficulty", "item-price", "treasure-budget"] as const;
export type AdvisorId = (typeof ADVISOR_IDS)[number];

export interface AdvisorMeta {
  id: AdvisorId;
  /** The shelf row's label and the card's title. */
  label: string;
  hint: string;
  /** Each advisor is 5e by nature, so the game system must offer the feature it serves. */
  feature: GameFeature;
  /** The form-fill id a page registers under (`useAskFormFill`) to receive this card's Apply. */
  fillerId: string;
}

/** In the shelf's order (design frame 01). */
export const ADVISORS: readonly AdvisorMeta[] = [
  { id: "spell-level", label: "Spell level", hint: "what level a spell's effects fit", feature: "spellbook", fillerId: "advisor_spell_level" },
  { id: "monster-cr", label: "Monster CR", hint: "from hit points, AC and damage", feature: "bestiary", fillerId: "advisor_monster_cr" },
  { id: "encounter-difficulty", label: "Encounter difficulty", hint: "Easy to Deadly for your party", feature: "encounters", fillerId: "advisor_encounter_difficulty" },
  { id: "item-price", label: "Item price", hint: "by rarity, in your coins", feature: "item-vault", fillerId: "advisor_item_price" },
  { id: "treasure-budget", label: "Treasure budget", hint: "coins and items for a tier", feature: "stat-blocks", fillerId: "advisor_treasure_budget" },
];

export function advisorMeta(id: AdvisorId): AdvisorMeta {
  const found = ADVISORS.find((a) => a.id === id);
  if (!found) throw new Error(`Unknown advisor ${id}`);
  return found;
}
