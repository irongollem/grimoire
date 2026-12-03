import { describe, expect, it } from "vitest";
import { parseMechanics } from "../../src/rules/features/mechanics.ts";
import { OTHERS_NAMES } from "../../src/test/othersNames.ts";
import { INFUSIONS, infusionRows, infusionsSql } from "./infusions.ts";

const rows = infusionRows();

describe("Grimoire Classes artificer infusions (#1296 wave 3)", () => {
  // Bug caught: an infusion whose rules the app refuses, so Infuse Item never lists it.
  it.each(rows.map((r) => [r.source_record_key, r] as const))("%s: its rules parse cleanly", (_key, row) => {
    expect(parseMechanics(row.mechanics).errors).toEqual([]);
    expect(row.mechanics.option_of?.set).toBe("artificer_infusion");
  });

  // Bug caught: two infusions on one record key, so the second insert is skipped as "already held" and never ships.
  it("gives every infusion its own key and name", () => {
    expect(new Set(rows.map((r) => r.source_record_key)).size).toBe(rows.length);
    expect(new Set(rows.map((r) => r.name)).size).toBe(rows.length);
  });

  // Bug caught: an infusion offered before the level the rules allow it (or never, at a level no artificer reaches).
  it("offers each infusion from an artificer level that exists", () => {
    for (const i of INFUSIONS) expect([2, 6, 10, 14], i.name).toContain(i.minLevel);
    const at = (name: string) => INFUSIONS.find((i) => i.name === name)?.minLevel;
    expect(at("Boots of the Winding Path")).toBe(6);
    expect(at("Radiant Weapon")).toBe(6);
    expect(at("Many-Handed Pouch")).toBe(2);
    expect(at("Helm of Awareness")).toBe(10);
    expect(at("Arcane Propulsion Armor")).toBe(14);
    expect(at("Replicate Magic Item: Cloak of Protection")).toBe(10);
  });

  // Bug caught: text that names another publisher's book or people, or keeps the old "type it from your sourcebook" wording.
  it("is written in Grimoire's own words", () => {
    for (const row of rows) {
      expect(`${row.name} ${row.description}`, row.name).not.toMatch(OTHERS_NAMES);
      expect(row.description, row.name).not.toMatch(/sourcebook|player'?s handbook|\bphb\b/i);
    }
  });

  // Bug caught: a rerun inserting every infusion a second time.
  it("skips an infusion the library already holds", () => {
    expect(infusionsSql()).toMatch(/where not exists \(select 1 from public\.class_features f\s+where f\.user_id is null and f\.source_document_key = 'grimoire-system'/);
  });
});
