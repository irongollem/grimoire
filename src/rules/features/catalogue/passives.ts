import type { PassiveEffect } from "../../../systems/dnd5e/engine/effects.types.ts";

/**
 * Jack of All Trades: half the proficiency bonus, rounded down, on a check made without it (#911 wave 2b).
 * PHB 2014 / SRD 5.1: any ability check, so a plain check and initiative too.
 */
export const JACK_OF_ALL_TRADES_EFFECT: PassiveEffect = {
  kind: "d20_bonus",
  test: { roll: "check", unproficient_only: true },
  add: [{ kind: "proficiency", multiplier: 0.5 }],
};

/** SRD 5.2: only "a check that uses a skill proficiency you lack", so not a plain ability check or initiative. */
export const JACK_OF_ALL_TRADES_2024_EFFECT: PassiveEffect = {
  kind: "d20_bonus",
  test: { roll: "check", unproficient_only: true, skill_only: true },
  add: [{ kind: "proficiency", multiplier: 0.5 }],
};

const ability = (a: "dex" | "con" | "wis" | "cha") => ({ kind: "ability" as const, ability: a });

/** Barbarian Unarmored Defense (PHB 2014, SRD 5.2): "While you are not wearing any armor, your AC equals 10 + Dex + Con. You can use a shield and still gain this benefit." */
export const BARBARIAN_UNARMORED_DEFENSE_EFFECT: PassiveEffect = {
  kind: "ac_base",
  label: "Unarmored Defense",
  base: 10,
  add: [ability("dex"), ability("con")],
  allows_shield: true,
  when: { armor: "none" },
};

/** Monk Unarmored Defense (PHB 2014, SRD 5.2): "While you are wearing no armor and not wielding a shield, your AC equals 10 + Dex + Wis." */
export const MONK_UNARMORED_DEFENSE_EFFECT: PassiveEffect = {
  kind: "ac_base",
  label: "Unarmored Defense",
  base: 10,
  add: [ability("dex"), ability("wis")],
  allows_shield: false,
  when: { armor: "none" },
};

/** Draconic Bloodline Draconic Resilience, 2014: "When you aren't wearing armor, your AC equals 13 + your Dexterity modifier." (The hit point maximum it also gives is wave 6.) */
export const DRACONIC_RESILIENCE_2014_EFFECT: PassiveEffect = {
  kind: "ac_base",
  label: "Draconic Resilience",
  base: 13,
  add: [ability("dex")],
  allows_shield: true,
  when: { armor: "none" },
};

/** Draconic Sorcery Draconic Resilience, SRD 5.2: "While you aren't wearing armor, your base Armor Class equals 10 plus your Dexterity and Charisma modifiers." */
export const DRACONIC_RESILIENCE_2024_EFFECT: PassiveEffect = {
  kind: "ac_base",
  label: "Draconic Resilience",
  base: 10,
  add: [ability("dex"), ability("cha")],
  allows_shield: true,
  when: { armor: "none" },
};

/** The Defense fighting style (PHB 2014 "Fighting Style", SRD 5.2 feat "Defense"): "While you are wearing armor, you gain a +1 bonus to AC." */
export const DEFENSE_EFFECT: PassiveEffect = {
  kind: "ac_bonus",
  add: [{ kind: "flat", value: 1 }],
  when: { armor: "any" },
};
