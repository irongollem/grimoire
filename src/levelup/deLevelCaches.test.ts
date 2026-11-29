import { describe, expect, it } from "vitest";
import type { CharacterClass } from "@/types/multiclass.types";
import type { LevelChoiceEntry, PartyMember } from "@/types/party.types";
import { buildDeLevelCaches, proficiencyBonusAt } from "./deLevelCaches";

const member = { spell_slots: [], class_resources: {} } as unknown as PartyMember;
const entry = { class_name: "Wizard", class_definition_id: "d", is_new_class: false, hp_gained: 6 } as LevelChoiceEntry;
const cleric = { id: "c1", class_name: "Cleric", levels: 5, is_primary: true } as unknown as CharacterClass;
const wizard = { id: "c2", class_name: "Wizard", levels: 2, is_primary: false } as unknown as CharacterClass;

const run = (extra: Partial<Parameters<typeof buildDeLevelCaches>[0]> = {}) =>
  buildDeLevelCaches({
    member, entry, classRow: wizard, characterClasses: [cleric, wizard], ruleset: "2024", rowCasting: () => null,
    classResources: {}, ...extra,
  });

describe("buildDeLevelCaches", () => {
  // Bug caught: slots recomputed from only the de-levelled class dropped the Cleric's slots with the Wizard's level.
  it("computes slots over every class that remains, not just the one that lost a level", () => {
    // Cleric 5 + Wizard 1 are six full-caster levels: 4/3/3 slots.
    expect(run().spell_slots.map((s) => s.max)).toEqual([4, 3, 3]);
  });

  // Bug caught (#1306): sending class_resources unchanged would overwrite the pools the database leaves alone.
  it("leaves class_resources out when the pools do not change", () => {
    expect(run()).not.toHaveProperty("class_resources");
  });

  it("sends class_resources when the lower level's pools differ", () => {
    const pools = { rage: { max: 2, used: 0 } } as unknown as Parameters<typeof buildDeLevelCaches>[0]["classResources"];
    expect(run({ classResources: pools }).class_resources).toEqual(pools);
  });

  it("follows the proficiency table", () => {
    expect([proficiencyBonusAt(4), proficiencyBonusAt(5)]).toEqual([2, 3]);
  });
});
