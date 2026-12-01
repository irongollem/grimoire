// What the browser still sends with a de-level: the class resource pools only it can derive from the rules engine (#1306).
// The database undoes the top level from its `level_choices` record (`apply_de_level`: HP, scores, picks, feats,
// skills, proficiencies, spells, the class row), and derives the spell slots from the class rows that remain; the
// pools the character has once the level is gone are rebuilt from class definitions here and passed as `p_caches`.

import { classResourcesChanged, type StoredClassResources } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";

export interface BuildDeLevelInput {
  member: PartyMember;
  /** `class_resources` of the lower state, from the projected pools. */
  classResources: StoredClassResources;
}

/** The `p_caches` argument of `apply_de_level`. `class_resources` is left out when the pools do not change. */
export type DeLevelCaches = {
  class_resources?: StoredClassResources;
};

export function buildDeLevelCaches(input: BuildDeLevelInput): DeLevelCaches {
  const { member, classResources } = input;
  return classResourcesChanged(member.class_resources, classResources) ? { class_resources: classResources } : {};
}
