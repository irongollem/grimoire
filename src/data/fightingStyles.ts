import type { FeatureMechanics } from "../rules/features/mechanics.types.ts";
import { DEFENSE_EFFECT } from "../rules/features/catalogue/passives.ts";

/**
 * 2014 Fighting Style options per class (SRD 5.1). A style says what it does in the vocabulary a feature row's `mechanics` has:
 * an always-on effect (`passive`: Archery, Defense, Two-Weapon Fighting), a damage rider (Dueling) or a rule about the weapon's
 * dice (Great Weapon Fighting). Protection stays text: it is a reaction the sheet cannot judge. The rules text is the feature
 * row's description, never copied here.
 * 2024 fighting styles are feats, so they come from the feat list instead.
 */
export interface FightingStyleOption {
  /** What a character stores (`class_choices.fighting_style` is a list of these): stable, so renaming the display name moves nothing. */
  key: string;
  name: string;
  /** What the style does, as a feature's mechanics would say it; absent for a style that is text only. */
  mechanics?: Pick<FeatureMechanics, "passive" | "riders" | "weapon_dice">;
}

/** SRD 5.1 Archery: "You gain a +2 bonus to attack rolls you make with ranged weapons." */
const ARCHERY: FightingStyleOption = {
  key: "archery", name: "Archery",
  mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "attack", weapon: "ranged", with: "weapon" }, add: [{ kind: "flat", value: 2 }] }] },
};
const DEFENSE: FightingStyleOption = { key: "defense", name: "Defense", mechanics: { passive: [DEFENSE_EFFECT] } };
/** SRD 5.1 Dueling: "When you are wielding a melee weapon in one hand and no other weapons, you gain a +2 bonus to damage rolls with that weapon." */
const DUELING: FightingStyleOption = {
  key: "dueling", name: "Dueling",
  mechanics: { riders: [{ label: "Dueling", dice: { kind: "fixed", expression: "2" }, applies_to: "one_handed_alone", once_per_turn: false, auto: true }] },
};
/**
 * SRD 5.1 Great Weapon Fighting: "When you roll a 1 or 2 on a damage die for an attack you make with a melee weapon that you are wielding with two hands,
 * you can reroll the die and must use the new roll, even if the new roll is a 1 or a 2. The weapon must have the two-handed or versatile property for you to gain this benefit."
 * Sage Advice: only the weapon's own dice.
 */
const GREAT_WEAPON_FIGHTING: FightingStyleOption = {
  key: "great-weapon-fighting", name: "Great Weapon Fighting",
  mechanics: { weapon_dice: [{ applies_to: "melee_two_hands", which: "weapon", reroll_up_to: 2 }] },
};
const PROTECTION: FightingStyleOption = { key: "protection", name: "Protection" };
/** SRD 5.1 Two-Weapon Fighting: "When you engage in two-weapon fighting, you can add your ability modifier to the damage of the second attack." */
const TWO_WEAPON_FIGHTING: FightingStyleOption = { key: "two-weapon-fighting", name: "Two-Weapon Fighting", mechanics: { passive: [{ kind: "offhand_damage" }] } };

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
