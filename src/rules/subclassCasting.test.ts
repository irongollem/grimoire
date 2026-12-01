import { describe, expect, it } from "vitest";
import { castingFor, castingListName, classCastingAbility, limitAtClassLevel, subclassPreparedLimit } from "@/rules/subclassCasting";
import { thirdCasterPreset } from "@/levelup/subclassSpellcasting";
import { computeSpellcastingByClass } from "@/rules/spellcastingByClass";
import type { CharacterClass } from "@/types/multiclass.types";

const wizard = {
  caster_type: "spellbook" as const,
  spell_slots: [[2]],
  prepared_ability: "int" as const,
  slot_recovery: "long" as const,
};
const fighter = { caster_type: "none" as const, spell_slots: null };
const knight = { spellcasting: thirdCasterPreset() };

describe("castingFor", () => {
  it("a class that casts wins over its subclass", () => {
    const result = castingFor(wizard, { spellcasting: { ...thirdCasterPreset(), ability: "cha" } });
    expect(result?.source).toBe("class");
    expect(result?.ability).toBe("int");
    expect(result?.listName).toBeNull();
  });

  it("a non-caster class takes its subclass's casting", () => {
    const result = castingFor(fighter, knight);
    expect(result?.source).toBe("subclass");
    expect(result?.casterType).toBe("known");
    expect(result?.ability).toBe("int");
    expect(result?.listName).toBe("Wizard");
    expect(result?.spellSlots?.[2]).toEqual([2, 0, 0, 0]);
  });

  it("neither casts: null", () => {
    expect(castingFor(fighter, { spellcasting: null })).toBeNull();
    expect(castingFor(fighter, null)).toBeNull();
    expect(castingFor(undefined, undefined)).toBeNull();
  });

  it("an unresolved class definition yields nothing, as the server's subclass_casting does", () => {
    expect(castingFor(undefined, knight)).toBeNull();
    expect(castingFor(null, knight)).toBeNull();
  });

  it("a definition with no caster type is not a licence to cast from the subclass", () => {
    expect(castingFor({ caster_type: null }, knight)).toBeNull();
  });

  it("a non-caster class with a slot table keeps its slots and picks nothing", () => {
    const slots = [[2], [3]];
    const result = castingFor({ caster_type: "none", spell_slots: slots, slot_recovery: "short" }, null);
    expect(result).toMatchObject({ source: "class", casterType: "none", spellSlots: slots, spellsKnown: null, cantripsKnown: null, slotRecovery: "short" });
  });

  it("a subclass's casting wins over a non-caster class's slot table", () => {
    expect(castingFor({ caster_type: "none", spell_slots: [[2]] }, knight)?.source).toBe("subclass");
  });
});

describe("castingListName", () => {
  it("is the subclass list for a subclass caster, else the class name", () => {
    expect(castingListName("Fighter", castingFor(fighter, knight))).toBe("Wizard");
    expect(castingListName("Wizard", castingFor(wizard, null))).toBe("Wizard");
  });
});

describe("classCastingAbility", () => {
  it("reads the explicit ability, then the primary ability text", () => {
    expect(classCastingAbility({ prepared_ability: "wis" })).toBe("wis");
    expect(classCastingAbility({ primary_ability: "Charisma" })).toBe("cha");
    expect(classCastingAbility({ primary_ability: "Strength" })).toBeNull();
  });
});

describe("subclassPreparedLimit", () => {
  const prepared = castingFor(fighter, { spellcasting: { ...thirdCasterPreset(), caster_type: "prepared" } });
  it("is the ability modifier plus a third of the class levels, at least 1", () => {
    expect(subclassPreparedLimit(prepared, { int: 16, wis: 10, cha: 10 }, 9)).toBe(6);
    expect(subclassPreparedLimit(prepared, { int: 8, wis: 10, cha: 10 }, 3)).toBe(1);
  });
  it("is null for a class caster and for a known subclass caster", () => {
    expect(subclassPreparedLimit(castingFor(wizard, null), { int: 16, wis: 10, cha: 10 }, 9)).toBeNull();
    expect(subclassPreparedLimit(castingFor(fighter, knight), { int: 16, wis: 10, cha: 10 }, 9)).toBeNull();
  });
});

describe("per-class stats for a subclass caster", () => {
  const row = {
    id: "r1", party_member_id: "m", class_name: "Fighter", class_definition_id: "fighter",
    class_definition_kind: "system", subclass_name: "Eldritch Knight", subclass_definition_id: "ek",
    subclass_variant: null, levels: 5, is_primary: true, hit_dice_used: 0, sort_order: 0, created_at: "", updated_at: "",
    class_feature_map: null, subclass_feature_map: null,
  } satisfies CharacterClass;
  const member = { str: 16, dex: 10, con: 10, int: 16, wis: 10, cha: 10, proficiency_bonus: 3 };

  it("casts off the subclass's ability", () => {
    const stats = computeSpellcastingByClass(
      member, [row],
      { system: [{ id: "fighter", caster_type: "none", primary_ability: "Strength" }], custom: [], subclasses: [{ id: "ek", ...knight }] },
      "2014",
    );
    expect(stats).toEqual([expect.objectContaining({ classId: "r1", casterType: "known", castingAbility: "int", dc: 14, attack: 6 })]);
  });

  it("a Fighter with no casting subclass has no spell stats", () => {
    const stats = computeSpellcastingByClass(
      member, [{ ...row, subclass_definition_id: null }],
      { system: [{ id: "fighter", caster_type: "none", primary_ability: "Strength" }], custom: [], subclasses: [] },
      "2014",
    );
    expect(stats).toEqual([]);
  });
});

describe("limitAtClassLevel", () => {
  const table = Array.from({ length: 20 }, (_, i) => i + 1);
  it("indexes by the class row's levels, clamped to 1..20", () => {
    expect(limitAtClassLevel(table, 3)).toBe(3);
    expect(limitAtClassLevel(table, 25)).toBe(20);
    expect(limitAtClassLevel(table, 0)).toBe(1);
  });
});
