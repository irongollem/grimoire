import type { RulesetKey } from "../../types/ruleset.types.ts";

/**
 * Weights (lb) and prices of the mundane weapons and armor, by name.
 *
 * Open5e v2 `/weapons/` and `/armor/` carry neither (checked against the live
 * API), so a player's carried weight ignored their sword and armor, and a magic
 * weapon's value left out the weapon it is made from. The two editions print the
 * same numbers except where `WEIGHTS_LB_2024` says otherwise. Keys are lowercase
 * with a trailing " armor" removed; see `normalise`.
 */
const WEIGHTS_LB: Readonly<Record<string, number>> = {
  // Armor and shields
  padded: 8,
  leather: 10,
  "studded leather": 13,
  hide: 12,
  "chain shirt": 20,
  "scale mail": 45,
  breastplate: 20,
  "half plate": 40,
  "ring mail": 40,
  "chain mail": 55,
  splint: 60,
  plate: 65,
  shield: 6,
  // Weapons
  battleaxe: 4,
  blowgun: 1,
  club: 2,
  dagger: 1,
  dart: 0.25,
  flail: 2,
  glaive: 6,
  greataxe: 7,
  greatclub: 10,
  greatsword: 6,
  halberd: 6,
  handaxe: 2,
  "hand crossbow": 3,
  "heavy crossbow": 18,
  javelin: 2,
  lance: 6,
  "light crossbow": 5,
  "light hammer": 2,
  longbow: 2,
  longsword: 3,
  mace: 4,
  maul: 10,
  morningstar: 4,
  musket: 10,
  net: 3,
  pike: 18,
  pistol: 3,
  quarterstaff: 4,
  rapier: 2,
  scimitar: 3,
  shortbow: 2,
  shortsword: 2,
  sickle: 2,
  sling: 0,
  spear: 3,
  trident: 4,
  "war pick": 2,
  warhammer: 2,
  whip: 3,
};

/** Where the 2024 Player's Handbook prints another weight. */
const WEIGHTS_LB_2024: Readonly<Record<string, number>> = { warhammer: 5 };

const COSTS: Readonly<Record<string, string>> = {
  battleaxe: "10 gp",
  blowgun: "10 gp",
  breastplate: "400 gp",
  "chain mail": "75 gp",
  "chain shirt": "50 gp",
  club: "1 sp",
  dagger: "2 gp",
  dart: "5 cp",
  flail: "10 gp",
  glaive: "20 gp",
  greataxe: "30 gp",
  greatclub: "2 sp",
  greatsword: "50 gp",
  halberd: "20 gp",
  "half plate": "750 gp",
  "hand crossbow": "75 gp",
  handaxe: "5 gp",
  "heavy crossbow": "50 gp",
  hide: "10 gp",
  javelin: "5 sp",
  lance: "10 gp",
  leather: "10 gp",
  "light crossbow": "25 gp",
  "light hammer": "2 gp",
  longbow: "50 gp",
  longsword: "15 gp",
  mace: "5 gp",
  maul: "10 gp",
  morningstar: "15 gp",
  musket: "500 gp",
  net: "1 gp",
  padded: "5 gp",
  pike: "5 gp",
  pistol: "250 gp",
  plate: "1500 gp",
  quarterstaff: "2 sp",
  rapier: "25 gp",
  "ring mail": "30 gp",
  "scale mail": "50 gp",
  scimitar: "25 gp",
  shield: "10 gp",
  shortbow: "25 gp",
  shortsword: "10 gp",
  sickle: "1 gp",
  sling: "1 sp",
  spear: "1 gp",
  splint: "200 gp",
  "studded leather": "45 gp",
  trident: "5 gp",
  "war pick": "5 gp",
  warhammer: "15 gp",
  whip: "2 gp",
};

/** "Crossbow, Hand" and "Hand Crossbow" are one weapon; "Plate Armor" and "Plate" are one armor. */
function normalise(name: string): string {
  const lower = name.trim().toLowerCase();
  const comma = /^crossbow,\s*(hand|heavy|light)$/.exec(lower);
  const base = comma ? `${comma[1]} crossbow` : lower;
  return base.replace(/ armor$/, "");
}

/** The book weight of a mundane base weapon or armor, or null when the name is not one. */
export function baseGearWeight(name: string, ruleset?: RulesetKey | null): number | null {
  const key = normalise(name);
  return (ruleset === "2024" ? WEIGHTS_LB_2024[key] : undefined) ?? WEIGHTS_LB[key] ?? null;
}

/** The book price of a mundane base weapon or armor ("15 gp"), or null when the name is not one. */
export function baseGearCost(name: string): string | null {
  return COSTS[normalise(name)] ?? null;
}
