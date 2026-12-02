import { describe, expect, it } from "vitest";
import { parseMechanics } from "../../src/rules/features/mechanics.ts";
import { OTHERS_NAMES } from "../../src/test/othersNames.ts";
import { FEATS, allRows, featsSql } from "./feats.ts";

const rows = allRows();

describe("Grimoire Options feats (#1296)", () => {
  // Bug caught: a feat whose mechanics the app refuses, so a sheet shows the feat and none of what it does.
  it.each(rows.map((r) => [`${r.name} ${r.ruleset}`, r] as const))("%s: its rules parse cleanly", (_label, row) => {
    expect(parseMechanics(row.mechanics).errors).toEqual([]);
  });

  // The authoring rule the issue sets: no named characters, places or books, and nothing that says where else it appears.
  it("names no one else's characters, places or books", () => {
    // Our own book cites no book at all, the core rules included, so it adds those to the shared list.
    const books = /player'?s handbook|\bphb\b/i;
    for (const row of rows) {
      expect(`${row.name} ${row.description}`).not.toMatch(OTHERS_NAMES);
      expect(`${row.name} ${row.description}`).not.toMatch(books);
    }
  });

  // Bug caught: two rows with one record key, so the insert skips the second and a 2024 table never sees its feat.
  it("gives every row its own record key", () => {
    const keys = rows.map((r) => r.source_record_key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("files 2024 rows under a category with the level 4 prerequisite, and 2014 rows under none", () => {
    for (const row of rows.filter((r) => r.ruleset === "2024")) {
      expect(row.feat_category).toBe("general");
      expect(row.prerequisites).toEqual({ level: 4 });
    }
    for (const row of rows.filter((r) => r.ruleset === "2014")) expect(row.feat_category).toBeNull();
  });

  // Bug caught: a 2024 feat granting the 2014 spell, which a 2024 sheet then reads with the older rules.
  it("grants each edition's own spell", () => {
    for (const row of rows) {
      for (const s of row.mechanics.grants?.spells ?? []) {
        expect(s.spell_id).toMatch(row.ruleset === "2024" ? /^srd_srd_2024_/ : /^srd_srd_(?!2024_)/);
      }
    }
  });

  it("has every feat the wave promised, and an increase where the feat gives one", () => {
    expect(FEATS.map((f) => f.name).sort()).toEqual([
      "Artificer Initiate", "Chef", "Crusher", "Eldritch Adept", "Fey Touched", "Fighting Initiate", "Gunner", "Metamagic Adept",
      "Piercer", "Poisoner", "Shadow Touched", "Skill Expert", "Slasher", "Telekinetic", "Telepathic",
    ]);
    const poisoner = rows.filter((r) => r.name === "Poisoner");
    expect(poisoner.find((r) => r.ruleset === "2014")?.ability_increase).toBeNull();
    expect(poisoner.find((r) => r.ruleset === "2024")?.ability_increase).toEqual({ abilities: ["dex", "int"], amount: 1, split: false, max: 20 });
  });

  // Bug caught: benefit text drifting back to the published feats' stock phrasing, which the authoring rule forbids.
  it("uses none of the published feats' stock phrasings", () => {
    const stock = /you learn the .{0,40} cantrip|choose to fail|to a maximum of 20|once (?:per|on each of your) turns?,? when you hit|telekinetic(?:ally)? shove|willingly fail|spectral hand/i;
    for (const row of rows) expect(row.description).not.toMatch(stock);
  });

  // Bug caught: the feat's pick stored under the class Fighting Style key, so taking the feat overwrites the class pick.
  it("keeps Fighting Initiate's pick off the class Fighting Style key", () => {
    const row = rows.find((r) => r.name === "Fighting Initiate");
    expect(row?.mechanics.choices?.map((c) => c.key)).toEqual(["fighting_initiate_style"]);
  });

  // Bug caught: a rerun inserting every feat a second time.
  it("inserts a row only while the library does not already hold it", () => {
    expect(featsSql()).toContain("where not exists (select 1 from public.class_features f");
  });
});
