import { describe, expect, it } from "vitest";
import { parseMechanics } from "../../src/rules/features/mechanics.ts";
import { usesMaxAt } from "../../src/rules/features/resolve.ts";
import { amountValue } from "../../src/systems/dnd5e/engine/compose.ts";
import type { EngineSubject } from "../../src/systems/dnd5e/engine/subject.types.ts";
import { OTHERS_NAMES } from "../../src/test/othersNames.ts";
import { SWAPS, swapRows, swapsSql } from "./swaps.ts";

const rows = swapRows();
const byName = (name: string) => {
  const row = rows.find((r) => r.name === name);
  if (!row) throw new Error(`no ${name}`);
  return row;
};
const scores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

describe("Grimoire Options alternative class features (#1296)", () => {
  // Bug caught: an option whose rules the app refuses, so taking it shows the name and none of what it does.
  it.each(rows.map((r) => [r.source_record_key, r] as const))("%s: its rules parse cleanly", (_key, row) => {
    expect(parseMechanics(row.mechanics).errors).toEqual([]);
  });

  // Bug caught: an option the app never offers, because it says what it replaces without the class (#1286).
  it("names the feature each one replaces and that feature's class", () => {
    for (const row of rows) {
      expect(row.mechanics.replaces, row.name).toMatch(/^[a-z_]+$/);
      expect(row.mechanics.replaces_class, row.name).toMatch(/^[A-Z][a-z]+$/);
    }
  });

  it("names no one else's books, characters or places, and keeps the published options' phrasing out", () => {
    const stock = /mystical bond with nature|favored enemy for 1 minute|magically (?:turn|become) invisible|draw on (?:your|the) nature magic|infuse your weapon strikes|you are a master of navigating|hold your focus|double your proficiency bonus|climb and swim as fast as you walk|always prepared/i;
    for (const row of rows) {
      expect(`${row.name} ${row.description}`).not.toMatch(OTHERS_NAMES);
      expect(row.description).not.toMatch(stock);
    }
  });

  // Bug caught: two rows with one record key, so the insert skips the second and one domain never sees Blessed Strikes.
  it("gives every row its own record key, and offers Blessed Strikes for either domain feature", () => {
    const keys = rows.map((r) => r.source_record_key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(rows.filter((r) => r.name === "Blessed Strikes").map((r) => r.mechanics.replaces).sort()).toEqual(["divine_strike", "potent_spellcasting"]);
  });

  // Bug caught: a feature granted at 1st, 6th and 10th asking for an expertise each time, as `per_grant` would.
  it("asks for Deft Explorer's expertise once, however many levels list it", () => {
    const choice = byName("Deft Explorer").mechanics.choices?.[0];
    expect(choice?.count).toEqual({ kind: "known", values: { "1": 1 } });
  });

  // Bug caught: Tireless's uses and Roving's speed arriving at 1st level with the feature, instead of at 10th and 6th.
  it("gives Deft Explorer's later parts at the levels they belong to", () => {
    const { uses, passive } = byName("Deft Explorer").mechanics;
    if (!uses) throw new Error("no uses");
    const at = (classLevel: number, proficiencyBonus: number) => usesMaxAt(uses, { classLevel, proficiencyBonus, abilityScores: scores });
    expect([at(9, 4), at(10, 4), at(13, 5), at(17, 6)]).toEqual([0, 4, 5, 6]);
    const speed = passive?.[0];
    if (speed?.kind !== "speed") throw new Error("no speed");
    const speedAt = (classLevel: number) => amountValue(speed.value[0], { level: classLevel } as EngineSubject, { kind: "feature", id: "x", label: "Deft Explorer", classLevel });
    expect([speedAt(5), speedAt(6)]).toEqual([0, 5]);
  });

  // Bug caught: every Primal Awareness spell owed at 3rd level, instead of one at each level that adds it.
  it("adds each Primal Awareness spell at its own level, cast with Wisdom", () => {
    const spells = byName("Primal Awareness").mechanics.grants?.spells ?? [];
    expect(spells.map((s) => [s.spell_id, s.level])).toEqual([
      ["srd_srd_speak_with_animals", 3], ["srd_srd_speak_with_plants", 9], ["srd_srd_locate_creature", 13], ["srd_srd_commune_with_nature", 17],
    ]);
    expect(new Set(spells.map((s) => s.casting_ability))).toEqual(new Set(["wis"]));
  });

  it("has the options wave 2 promised", () => {
    expect([...new Set(SWAPS.map((s) => s.name))].sort()).toEqual(["Blessed Strikes", "Deft Explorer", "Favored Foe", "Nature's Veil", "Primal Awareness"]);
  });

  // Bug caught: a rerun inserting every option a second time.
  it("inserts a row only while the library does not already hold it", () => {
    expect(swapsSql()).toContain("where not exists (select 1 from public.class_features f");
  });
});
