// sheetData.ts — maps PartyMember (+ inventory) to the values each overlay
// section needs. The ability/save/skill/spell/hit-die math intentionally
// mirrors CharacterSheetRenderer.vue so the "clean" and "illustrated" exporters
// always agree on the numbers.
//
// Back narrative fields are sourced from existing PartyMember columns where they
// exist; everything else falls back to an empty value so the section simply
// prints as the blank illustrated box (which is what a player handwrites on).

import { SKILLS, type PartyMember } from "@/types/party.types";
import type { SheetNumbers } from "@/rules/sheetNumbers";
import type { PartyInventoryItem } from "@/types/inventory.types";
import { skillCheckBonus, type JackOfAllTrades } from "@/rules/skillCheck";
import { ownInitiativeModifier } from "@/rules/initiative";
import { formatHitDicePool, sheetCastingAbility, sheetHitDice, type SheetClassInput } from "@/rules/sheetClassData";
import type { CharacterClass } from "@/types/multiclass.types";
import type { Item } from "@/types/item.types";
import { classLabel, levelsSpent } from "@/lib/party/classLabel";
import { inventoryItemRef } from "@/lib/itemRef";
import { weaponMagicFor } from "@/rules/items/carriedWeaponMagic";
import { availableAmmoFor } from "@/rules/fight/pcAttacks/gear";
import type { PcCarriedRow } from "@/rules/fight/pcAttacks/rows";
import {
  weaponAttackMod,
  weaponDamageExpr,
  weaponDamageType,
} from "@/rules/weaponAttack";

const ABIL = ["str", "dex", "con", "int", "wis", "cha"] as const;
const ABNAME: Record<(typeof ABIL)[number], string> = {
  str: "Strength", dex: "Dexterity", con: "Constitution",
  int: "Intelligence", wis: "Wisdom", cha: "Charisma",
};

const mod = (s: number) => Math.floor((s - 10) / 2);
// en-dash for negatives reads better in the serif plates.
const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

// The sheet is print-first: static facts are printed, dynamic state (current
// HP, temp HP, remaining hit dice, death-save marks) is left blank for pencil.
export interface FrontData {
  name: string; sub: string;
  abilities: { key: string; name: string; mod: string; score: number; save: string; saveProf: boolean }[];
  ac: string; init: string; speed: string;
  hp: { max: number };
  /** Null for a classless character: the box prints empty rather than a placeholder die. */
  hitdice: { die: string; total: string } | null;
  portraitUrl: string | null;
  attacks: { name: string; bonus: string; damage: string }[];
  spell: { ability: string; dc: string; atk: string } | null;
  skills: { name: string; abil: string; mod: string; level: "none" | "proficient" | "expertise" }[];
  equipment: { item: string; qty: number }[];
  features: { name: string; text: string }[];
  passperc: string; profbonus: string; notes: string;
}

export interface BackData {
  appearance: string; backstory: string; crest: string; crestCap: string;
  allies: [string, string][];          // [name, relationship]
  treasure: [string, string][];        // [item, value/qty]
  personality: { traits: string; ideals: string; bonds: string; flaws: string };
  spellnotes: string;
  quests: [string, 0 | 1 | 2][];       // [text, status]  2 = done
  generalnotes: string; secrets: string; travel: string;
}

/**
 * "Class & Level" on a sheet. One class prints its subclass and the level;
 * several print "Fighter 4 / Wizard 3", which already carries the levels.
 * "" for a classless character.
 */
export function sheetClassLine(rows: readonly CharacterClass[]): string {
  const text = classLabel(rows, { subclass: true });
  if (!text) return "";
  return rows.length > 1 ? text : `${text} ${levelsSpent(rows)}`;
}

export function toFront(
  m: PartyMember,
  inv: PartyInventoryItem[],
  // The character's class rows and the definitions they are pinned to. Casting
  // ability, hit dice and the class line come from these.
  classInput: SheetClassInput,
  speciesName: string | null | undefined,
  backgroundName: string | null | undefined,
  // The calculated AC (`useArmorClass().acFor`), handed in because this module is
  // pure and also runs in a bare createApp for PDF export, with no query client.
  ac: number,
  // The speed and the hit point maximum the sheet states (`useSheetNumbers`), handed in for the same reason.
  numbers: SheetNumbers,
  // Jack of All Trades (`useJackOfAllTrades`), handed in for the same reason as `ac`.
  jack: JackOfAllTrades,
  // Vault items backing equipped weapons, for real atk-bonus/damage math (see
  // `attacks` below). Optional + trailing so existing callers (IllustratedSheet.vue,
  // SheetCalibrationView.vue) keep compiling unchanged; when omitted every
  // equipped weapon is treated as a custom/no-vault-stats weapon (improvised 1d4).
  items: Item[] = [],
): FrontData {
  const pb = m.proficiency_bonus;
  const skillLevel = (k: string) =>
    (m.skill_proficiencies?.[k as keyof typeof m.skill_proficiencies] ?? "none") as FrontData["skills"][number]["level"];
  // The scores in effect (`numbers.scores`): every number derived below reads these, never the stored columns.
  const scores = numbers.scores;
  const skillBonus = (sk: (typeof SKILLS)[number]) => skillCheckBonus(m, sk.key, jack, scores);

  // Casting stats — same derivation as the clean renderer.
  const castAbil = sheetCastingAbility(m, classInput, m.ruleset);
  const spell = castAbil
    ? {
        ability: castAbil.toUpperCase(),
        atk: signed(pb + mod(scores[castAbil])),
        dc: String(8 + pb + mod(scores[castAbil])),
      }
    : null;

  // One entry per kind of die: a Fighter 3 / Wizard 2 owns "3d10+2d6".
  const hitDicePool = sheetHitDice(classInput);

  const weapons = inv.filter(
    (i) => i.carried_by === m.id && i.location === "equipped" && (i.slot === "main_hand" || i.slot === "off_hand"),
  );
  const carried = inv.filter((i) => i.carried_by === m.id);
  // No item_id (or the vault item can't be found) → treated as a custom weapon,
  // same as PlayerCombatTab.vue: improvised 1d4 + better of STR/DEX + proficiency.
  // Through the row's reference, so a weapon from the shared library resolves as a campaign one does.
  const itemOf = (row: PcCarriedRow): Item | undefined => {
    const ref = inventoryItemRef(row);
    return ref === null ? undefined : items.find((it) => it.id === ref);
  };
  const findWeaponItem = (row: PartyInventoryItem) => itemOf(row) ?? null;
  const gear = { inventory: carried, itemOf };
  const weaponScores = { str: scores.str, dex: scores.dex, proficiencyBonus: pb };

  const classLine = sheetClassLine(classInput.rows);

  return {
    name: m.name,
    sub: [
      classLine,
      m.subrace ?? speciesName,
      m.alignment,
    ].filter(Boolean).join(" · "),
    abilities: ABIL.map((k) => {
      const am = mod(scores[k]);
      const saveProf = (m.saving_throw_proficiencies ?? []).includes(k);
      return {
        key: k, name: ABNAME[k], mod: signed(am), score: scores[k],
        save: signed(am + (saveProf ? pb : 0)), saveProf,
      };
    }),
    ac: String(ac),
    init: signed(ownInitiativeModifier(m, jack, scores)),
    speed: numbers.speed.walkFeet === null ? "" : String(numbers.speed.walkFeet),
    hp: { max: numbers.hpMax },
    hitdice: hitDicePool.length === 0
      ? null
      : {
          die: hitDicePool.map((entry) => `d${entry.die}`).join("/"),
          total: formatHitDicePool(hitDicePool),
        },
    portraitUrl: m.portrait_url ?? null,
    // Same weapon math as PlayerCombatTab.vue (src/rules/weaponAttack.ts), so the
    // exported sheet's numbers always agree with the live combat tab.
    // `bonus` uses this file's en-dash `signed()` convention (not the combat
    // tab's plain-hyphen `signedNum`) to match every other signed field on the plate.
    attacks: weapons.map((w) => {
      const item = findWeaponItem(w);
      // The weapon's own magic, and the next piece of ammunition's if it fires one: the numbers the combat tab rolls.
      const { fired: magic } = weaponMagicFor(w, item, (tag) => availableAmmoFor(tag, gear), itemOf);
      return {
        name: w.name,
        bonus: signed(weaponAttackMod(item, weaponScores, magic)),
        damage: `${weaponDamageExpr(item, weaponScores, magic)} ${weaponDamageType(item)}`,
      };
    }),
    spell,
    skills: SKILLS.map((sk) => ({
      name: sk.label, abil: sk.ability.toUpperCase(), mod: signed(skillBonus(sk)), level: skillLevel(sk.key),
    })),
    equipment: carried.map((i) => ({ item: i.name, qty: i.quantity })),
    features: [], // no per-member feature source yet → blank box
    passperc: String(10 + skillBonus(SKILLS.find((s) => s.key === "perception")!)),
    profbonus: signed(pb),
    notes: m.notes ?? backgroundName ?? "",
  };
}

// BACK — populate from existing columns where present; everything else falls
// back to "" / [] so an unfilled section prints as the blank illustrated box.
// The backstory is the private opening (`party_member_backstories`, #1290), passed in because it is its own read;
// a viewer who may not read it passes null and gets a blank box.
export function toBack(m: PartyMember, backstoryOpening: string | null): BackData {
  return {
    appearance: m.physical_description ?? "",
    backstory: backstoryOpening ?? "",
    crest: initials(m.name),
    crestCap: "",
    allies: [],                          // no relation/JSON source yet
    treasure: [],                        // no treasure-notes source yet
    personality: {
      traits: m.personality_traits ?? "", ideals: m.ideals ?? "",
      bonds: m.bonds ?? "", flaws: m.flaws ?? "",
    },
    spellnotes: "",                      // no source yet
    quests: [],                          // no relation/JSON source yet
    generalnotes: m.notes ?? "",
    secrets: "",                         // no source yet (Gothic)
    travel: "",                          // no source yet (Adventure)
  };
}

function initials(name: string): string {
  return name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}
