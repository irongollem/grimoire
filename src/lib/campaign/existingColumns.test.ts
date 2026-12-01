import { describe, expect, it } from "vitest";
import { onlyExistingColumns } from "./existingColumns";

describe("onlyExistingColumns", () => {
  // Bug: a bundle written before `items.armor_class` was dropped failed whole, because PostgREST refuses an unknown key.
  it("leaves out a key the table no longer has and keeps every other, a null included", async () => {
    expect(await onlyExistingColumns("items", [{ id: "i1", name: "Plate", armor_class: "18", cost: null }])).toEqual([{ id: "i1", name: "Plate", cost: null }]);
  });

  // Bug: a computed field the app reads with a character (`level`, `origin_grants`, `spell_slots`, `unspent_levels`, `level_choices`, `rule_effects`) taken for a column, so every file that carried one failed.
  it("leaves out a computed field", async () => {
    expect(await onlyExistingColumns("party_members", [{ id: "m1", level: 4, proficiency_bonus: 2, origin_grants: {}, spell_slots: [], unspent_levels: 1, level_choices: {}, rule_effects: [] }])).toEqual([{ id: "m1" }]);
  });

  // Bug: a misspelled or dropped table importing nothing without a word.
  it("refuses a table that does not exist", async () => {
    await expect(onlyExistingColumns("npc_relationships", [{ id: "x" }])).rejects.toThrow(/no table "npc_relationships"/);
  });
});
