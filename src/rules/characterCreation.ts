// Pure constants, types, and helpers for the character creation/edit wizard.
// Shared by useCharacterCreationForm and its composed sub-composables, plus the
// step/tab components that render off these tables directly.

import type { PartyMemberInsert, SaveKey, SkillProfLevel } from "../types/party.types.ts";

/**
 * Shape of the reactive `f` form-state object built by
 * `useCharacterCreationForm`'s `buildFormState()`. Shared here so the composed
 * sub-composables (equipment seeding, background selection) can type the form
 * state they're handed without importing the orchestrator itself.
 */
export type CharacterFormState = Omit<PartyMemberInsert, "sort_order" | "portrait_url" | "spell_slots" | "ruleset"> & {
  sort_order: number;
  /**
   * The wizard's local class selection, never written to `party_members`: the
   * database mirrors the primary class row into `class` / `subclass`. The edition
   * is chosen on the wizard's first step and added at create, so it is not here.
   */
  class: string;
  subclass: string;
};

export const EDIT_TABS = [
  { id: "identity", label: "Identity" },
  { id: "stats",    label: "Stats" },
  { id: "profs",    label: "Proficiencies" },
] as const;

export const WIZARD_STEPS = [
  { id: "edition",    label: "Edition" },
  { id: "basics",     label: "Basics" },
  { id: "abilities",  label: "Abilities" },
  { id: "background", label: "Background" },
  { id: "class",      label: "Class" },
  { id: "equipment",  label: "Equipment" },
  { id: "done",       label: "Done" },
] as const;

export type AsiMode = "bonus" | "custom" | "manual";
export type AbilityKey = "str" | "dex" | "con" | "int" | "wis" | "cha";

export const ABILITY_STATS = [
  { key: "str" as const, label: "STR" },
  { key: "dex" as const, label: "DEX" },
  { key: "con" as const, label: "CON" },
  { key: "int" as const, label: "INT" },
  { key: "wis" as const, label: "WIS" },
  { key: "cha" as const, label: "CHA" },
];

export const SAVE_STATS = [
  { key: "str" as SaveKey, label: "Strength" },
  { key: "dex" as SaveKey, label: "Dexterity" },
  { key: "con" as SaveKey, label: "Constitution" },
  { key: "int" as SaveKey, label: "Intelligence" },
  { key: "wis" as SaveKey, label: "Wisdom" },
  { key: "cha" as SaveKey, label: "Charisma" },
];

/**
 * Class definitions store saving throws as full names ("Wisdom"); the sheet and
 * every reader of `saving_throw_proficiencies` use the ability keys ("wis").
 * Accepts either spelling, case-insensitively, and drops anything unknown.
 */
export function saveKeysFromNames(names: readonly string[]): SaveKey[] {
  const keys: SaveKey[] = [];
  for (const raw of names) {
    const n = raw.trim().toLowerCase();
    const hit = SAVE_STATS.find((s) => s.key === n || s.label.toLowerCase() === n);
    if (hit && !keys.includes(hit.key)) keys.push(hit.key);
  }
  return keys;
}

export const PROF_LEVELS: { value: SkillProfLevel; label: string }[] = [
  { value: "none",       label: "–" },
  { value: "proficient", label: "P" },
  { value: "expertise",  label: "E" },
];

export const SCORE_MODES = [
  { id: "pointbuy" as const, label: "Point Buy" },
  { id: "array"    as const, label: "Standard Array" },
  { id: "roll"     as const, label: "Roll 4d6" },
  { id: "manual"   as const, label: "Manual" },
];

export type ScoreMode = (typeof SCORE_MODES)[number]["id"];

export const POINT_BUY_COSTS: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUY_TOTAL = 27;

/** Standard array per 5e PHB, highest first. */
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

/** Roll 4d6 and drop the lowest die. Returns the sum of the three kept dice. */
export function roll4d6DropLowest(): number {
  const rolls = [
    Math.floor(Math.random() * 6) + 1,
    Math.floor(Math.random() * 6) + 1,
    Math.floor(Math.random() * 6) + 1,
    Math.floor(Math.random() * 6) + 1,
  ];
  rolls.sort((a, b) => b - a);
  return rolls[0] + rolls[1] + rolls[2];
}

/**
 * Split a free-text equipment list into individual entries. Open5e ships
 * background equipment as prose: "a holy symbol, a prayer book, vestments,
 * a set of common clothes, and a belt pouch containing 15 gp".
 * We split on commas, " and " (case-insensitive) and line breaks (one item to a line or bullet, as the editor
 * writes a list), trim, and drop empties.
 */
export function parseEquipmentList(prose: string): string[] {
  if (!prose.trim()) return [];
  return prose
    .split(/,| and |\n/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** One loadout a background hands out: gear for the pack, and coin entries ("20 GP") for the purse. */
export interface BackgroundLoadout {
  items: string[];
  /** As written; the campaign's currency reads them, since the rules do not know its coins. */
  coins: string[];
}

/** What a background hands out: its first loadout, and the second one when it offers a choice. */
export interface BackgroundEquipmentChoices {
  a: BackgroundLoadout;
  /** Null when the background offers one loadout and no choice. */
  b: BackgroundLoadout | null;
}

/** A coin entry is purse, not pack: it is credited as coins, never granted as an item. */
const COIN_ENTRY = /^\d[\d,]*\s*(?:cp|sp|ep|gp|pp)$/i;
/** "(A)" in the library's 2024 text, "Option A:" as people write it in their own backgrounds. */
const OPTION_MARK = /\(\s*([AB])\s*\)|\bOption\s+([AB])\s*:/gi;

function loadoutOf(text: string): BackgroundLoadout {
  // A trailing "; or" joins this loadout to the next. Only "or" as a word: "Leather Armor" keeps its letters.
  const entries = parseEquipmentList(text.replace(/(?:[;,.]\s*|\s+)or\s*$/i, "").replace(/[;.]\s*$/, ""));
  return {
    items: entries.filter((entry) => !COIN_ENTRY.test(entry)),
    coins: entries.filter((entry) => COIN_ENTRY.test(entry)),
  };
}

/**
 * A background's equipment, as plain text, split into the loadouts it offers. The 2024 books give two:
 * "*Choose A or B:* (A) Navigator's Tools, Rope, Dagger, 20 GP; or (B) 50 GP". Read as one list, that text
 * made items called "*Choose A or B:* (A) Navigator's Tools" and "20 GP; or (B) 50 GP" (DUNGEON-GRIMOIRE-1G).
 * A loadout starts at its mark and runs to the next one; a "Choose Option A or Option B:" line before the
 * first A mark is not one, so B is the first B mark after A.
 */
export function backgroundEquipmentChoices(prose: string): BackgroundEquipmentChoices {
  const marks = [...prose.matchAll(OPTION_MARK)].map((m) => ({
    letter: (m[1] ?? m[2]).toUpperCase(),
    start: m.index,
    end: m.index + m[0].length,
  }));
  const a = marks.findIndex((m) => m.letter === "A");
  const b = marks.findIndex((m, i) => i > a && m.letter === "B");
  if (a === -1 || b === -1) return { a: loadoutOf(prose), b: null };
  const until = (i: number) => marks[i + 1]?.start ?? prose.length;
  return {
    a: loadoutOf(prose.slice(marks[a].end, until(a))),
    b: loadoutOf(prose.slice(marks[b].end, until(b))),
  };
}
