import { grantedFeatures, type GrantedFeature } from "@/rules/features/characterFeatures";
import { SRD_2014_FEATURES } from "@/rules/features/catalogue/srd2014";
import { SRD_2024_FEATURES } from "@/rules/features/catalogue/srd2024";
import type { FeatureMechanics } from "@/rules/features/mechanics.types";
import type { ClassFeature } from "@/types/feature.types";
import type { RulesetKey } from "@/types/ruleset.types";

/**
 * Test data: which official feature rows a class grants at which of its levels, so a test feeds the engine GRANTED features built from the
 * catalogue's own entries (the seed of the rows' `mechanics`) instead of a class name: a catalogue that loses its data fails the tests that read it.
 * Only the rows the fight features read; the names are the books'.
 */
type Grant = [level: number, key: string, name: string];

const GRANTS_2014: Record<string, Grant[]> = {
  Barbarian: [[1, "srd_barbarian_rage", "Rage"], [5, "srd_barbarian_extra-attack", "Extra Attack"]],
  Fighter: [
    [1, "srd_fighter_second-wind", "Second Wind"], [2, "srd_fighter_action-surge", "Action Surge"], [5, "srd_fighter_extra-attack", "Extra Attack"],
  ],
  Monk: [[1, "srd_monk_martial-arts", "Martial Arts"], [2, "srd_monk_ki", "Ki"], [5, "srd_monk_extra-attack", "Extra Attack"]],
  Paladin: [[2, "srd_paladin_divine-smite", "Divine Smite"], [5, "srd_paladin_extra-attack", "Extra Attack"], [11, "srd_paladin_improved-divine-smite", "Improved Divine Smite"]],
  Ranger: [[5, "srd_ranger_extra-attack", "Extra Attack"]],
  Rogue: [[1, "srd_rogue_sneak-attack", "Sneak Attack"]],
  Warlock: [[2, "srd_warlock_eldritch-invocations", "Eldritch Invocations"], [3, "srd_warlock_pact-boon", "Pact Boon"]],
};

const GRANTS_2024: Record<string, Grant[]> = {
  Barbarian: [[1, "srd-2024_barbarian_rage", "Rage"], [5, "srd-2024_barbarian_extra-attack", "Extra Attack"]],
  Fighter: [
    [1, "srd-2024_fighter_second-wind", "Second Wind"], [2, "srd-2024_fighter_action-surge", "Action Surge"], [5, "srd-2024_fighter_extra-attack", "Extra Attack"],
    [11, "srd-2024_fighter_two-extra-attacks", "Two Extra Attacks"], [20, "srd-2024_fighter_three-extra-attacks", "Three Extra Attacks"],
  ],
  Monk: [[1, "srd-2024_monk_martial-arts", "Martial Arts"], [2, "srd-2024_monk_monks-focus", "Monk's Focus"], [5, "srd-2024_monk_extra-attack", "Extra Attack"]],
  Paladin: [[2, "srd-2024_paladin_paladins-smite", "Paladin's Smite"], [5, "srd-2024_paladin_extra-attack", "Extra Attack"], [11, "srd-2024_paladin_radiant-strikes", "Radiant Strikes"]],
  Ranger: [[5, "srd-2024_ranger_extra-attack", "Extra Attack"]],
  Rogue: [[1, "srd-2024_rogue_sneak-attack", "Sneak Attack"]],
  Warlock: [[2, "srd-2024_warlock_eldritch-invocations", "Eldritch Invocations"]],
};

/** The rows a subclass grants: the Champion's critical range. */
const SUBCLASS_GRANTS: Record<RulesetKey, Record<string, Grant[]>> = {
  "2014": { Champion: [[3, "srd_champion_improved-critical", "Improved Critical"], [15, "srd_champion_superior-critical", "Superior Critical"]] },
  "2024": { Champion: [[3, "srd-2024_fighter_champion_improved-critical", "Improved Critical"], [15, "srd-2024_fighter_champion_superior-critical", "Superior Critical"]] },
};

const catalogueOf = (ruleset: RulesetKey) => (ruleset === "2024" ? SRD_2024_FEATURES : SRD_2014_FEATURES);

/** A feature row the way the database holds it: the catalogue's `mechanics` under the book's name. */
export function catalogueRow(key: string, name: string, mechanics: FeatureMechanics): ClassFeature {
  return { id: key, name, kind: "feature", mechanics } as unknown as ClassFeature;
}

export interface ClassHeld {
  className: string;
  levels: number;
  subclassName?: string;
}

/** What a character holds from these classes at these levels, granted from the catalogue's entries as `grantedFeatures` does for the real rows. */
export function grantedFromCatalogue(ruleset: RulesetKey, classes: readonly ClassHeld[], classChoices: Record<string, unknown> = {}): GrantedFeature[] {
  const catalogue = catalogueOf(ruleset);
  const table = ruleset === "2024" ? GRANTS_2024 : GRANTS_2014;
  const featuresById = new Map<string, ClassFeature>();
  const mapOf = (grants: Grant[] | undefined): Record<string, string[]> | null => {
    if (grants === undefined) return null;
    const map: Record<string, string[]> = {};
    for (const [level, key, name] of grants) {
      if (!Object.hasOwn(catalogue, key)) throw new Error(`The catalogue has no entry for ${key}`);
      featuresById.set(key, catalogueRow(key, name, catalogue[key]));
      (map[String(level)] ??= []).push(key);
    }
    return map;
  };
  const inputs = classes.map((c) => ({
    className: c.className,
    subclassName: c.subclassName ?? null,
    levels: c.levels,
    classMap: mapOf(Object.hasOwn(table, c.className) ? table[c.className] : undefined),
    subclassMap: c.subclassName === undefined ? null : mapOf(Object.hasOwn(SUBCLASS_GRANTS[ruleset], c.subclassName) ? SUBCLASS_GRANTS[ruleset][c.subclassName] : undefined),
  }));
  const characterLevel = classes.reduce((sum, c) => sum + c.levels, 0);
  return grantedFeatures({ classes: inputs, featuresById, classChoices, levelChoices: {}, characterLevel });
}
