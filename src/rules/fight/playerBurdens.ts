// How burdened each of a fight's player characters is under the Encumbrance variant (#911 wave 10b), on the server: the same answer the
// browser's sheet gives (`memberBurden`), worked out from the rows the server read (`loadPlayerSheets`). Pure and edge-importable.

import type { PartyInventoryItem } from "../../types/inventory.types.ts";
import type { Item } from "../../types/item.types.ts";
import type { PartyMember } from "../../types/party.types.ts";
import type { Species } from "../../types/species.types.ts";
import type { BurdenLevel } from "../../lib/inventory/pack.ts";
import { memberBurden } from "../../systems/dnd5e/optionalRules/memberBurden.ts";
import { engineFeaturesOf } from "../features/classEngine.ts";
import type { GrantedFeature } from "../features/characterFeatures.ts";
import { effectiveSize } from "../speciesStats.ts";
import { characterScores, wornGearByMember } from "../armorClass.ts";

/** The part of a party member the burden is worked out from. */
export type BurdenMember = Pick<PartyMember, "id" | "str" | "dex" | "con" | "int" | "wis" | "cha" | "ruleset" | "species_id" | "subrace"> & { carry_capacity_override?: string | null };

/**
 * The burden of each member, by id. A member whose species the read did not find is left out: its size, and so its capacity, is not known, and
 * a burden is never guessed. The features are the ones the member holds (Powerful Build counts it one size larger for carrying).
 */
export function playerBurdens(input: {
  members: readonly BurdenMember[];
  rows: PartyInventoryItem[];
  items: readonly Item[];
  species: readonly Pick<Species, "id" | "size" | "subraces" | "speed" | "languages">[];
  granted: Readonly<Record<string, readonly GrantedFeature[]>>;
}): Record<string, BurdenLevel> {
  const out: Record<string, BurdenLevel> = {};
  for (const member of input.members) {
    const species = member.species_id === null ? null : input.species.find((s) => s.id === member.species_id);
    if (species === undefined) continue;
    const features = Object.hasOwn(input.granted, member.id) ? engineFeaturesOf(input.granted[member.id]) : [];
    out[member.id] = memberBurden({
      member,
      // The Strength in effect: what the gear they wear and the features they hold set or raise.
      strength: characterScores(member, { worn: wornGearByMember(input.rows, [...input.items])[member.id] ?? [], features }).str,
      rows: input.rows,
      items: input.items,
      baseSize: species === null ? null : effectiveSize(species, member.subrace),
      features,
    });
  }
  return out;
}
