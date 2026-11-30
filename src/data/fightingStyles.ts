import type { PassiveEffect } from "../systems/dnd5e/engine/effects.types.ts";
import { DEFENSE_EFFECT } from "../rules/features/catalogue/passives.ts";

/**
 * 2014 Fighting Style options per class (SRD 5.1). A style says what it does only as far as the engine's vocabulary can say
 * it exactly: `passive` is that, and an option without one does nothing the engine can do for it yet (Dueling and the
 * others are damage riders, which are not effects). The rules text is the feature row's description, never copied here.
 * 2024 fighting styles are feats, so they come from the feat list instead.
 */
export interface FightingStyleOption {
  /** What a character stores (`class_choices.fighting_style` is a list of these): stable, so renaming the display name moves nothing. */
  key: string;
  name: string;
  passive?: readonly PassiveEffect[];
}

/** SRD 5.1 Archery: "You gain a +2 bonus to attack rolls you make with ranged weapons." */
const ARCHERY: FightingStyleOption = {
  key: "archery", name: "Archery",
  passive: [{ kind: "d20_bonus", test: { roll: "attack", delivery: "ranged", with: "weapon" }, add: [{ kind: "flat", value: 2 }] }],
};
const DEFENSE: FightingStyleOption = { key: "defense", name: "Defense", passive: [DEFENSE_EFFECT] };
const DUELING: FightingStyleOption = { key: "dueling", name: "Dueling" };
const GREAT_WEAPON_FIGHTING: FightingStyleOption = { key: "great-weapon-fighting", name: "Great Weapon Fighting" };
const PROTECTION: FightingStyleOption = { key: "protection", name: "Protection" };
const TWO_WEAPON_FIGHTING: FightingStyleOption = { key: "two-weapon-fighting", name: "Two-Weapon Fighting" };

export const FIGHTING_STYLES_2014 = {
  Fighter: [ARCHERY, DEFENSE, DUELING, GREAT_WEAPON_FIGHTING, PROTECTION, TWO_WEAPON_FIGHTING],
  Paladin: [DEFENSE, DUELING, GREAT_WEAPON_FIGHTING, PROTECTION],
  Ranger: [ARCHERY, DEFENSE, DUELING, TWO_WEAPON_FIGHTING],
} as const satisfies Record<string, readonly FightingStyleOption[]>;

/** The option a class offers under that stored key, or null: the one lookup a stored pick is resolved through. */
export function fightingStyleOption(className: string, key: string): FightingStyleOption | null {
  if (!Object.hasOwn(FIGHTING_STYLES_2014, className)) return null;
  const options: readonly FightingStyleOption[] = FIGHTING_STYLES_2014[className as keyof typeof FIGHTING_STYLES_2014];
  return options.find((o) => o.key === key) ?? null;
}
