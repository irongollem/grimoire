import { describe, expect, it } from "vitest";
import { computeSpellcastingPerClass, pickSpellcastingStats, type CharacterClass } from "./multiclass.types";

const classRow = (id: string, class_name: string, levels: number): CharacterClass => ({
  id, class_name, levels, party_member_id: "member", class_definition_id: `${id}-def`, class_definition_kind: "system",
  subclass_name: null, subclass_definition_id: null, subclass_variant: null,
  is_primary: id === "paladin", hit_dice_used: 0, sort_order: 0, created_at: "", updated_at: "",
  class_feature_map: null, subclass_feature_map: null,
});

describe("multiclass spell source abilities", () => {
  it("uses the source class rather than total or primary class", () => {
    const stats = computeSpellcastingPerClass(
      { str: 10, dex: 10, con: 10, int: 18, wis: 14, cha: 12, proficiency_bonus: 3 },
      [classRow("paladin", "Paladin", 3), classRow("wizard", "Wizard", 5)],
      (entry) => ({ ability: entry.class_name === "Paladin" ? "cha" : "int", casterType: "none" }),
    );
    expect(pickSpellcastingStats(stats, "paladin")).toMatchObject({ castingAbility: "cha", attack: 4, dc: 12 });
    expect(pickSpellcastingStats(stats, "wizard")).toMatchObject({ castingAbility: "int", attack: 7, dc: 15 });
  });

  it("keeps a legacy fallback without overriding a valid source match", () => {
    const stats = computeSpellcastingPerClass(
      { str: 10, dex: 10, con: 10, int: 16, wis: 16, cha: 10, proficiency_bonus: 2 },
      [classRow("cleric", "Cleric", 2), classRow("wizard", "Wizard", 2)],
      (entry) => ({ ability: entry.class_name === "Cleric" ? "wis" : "int", casterType: "none" }),
    );
    expect(pickSpellcastingStats(stats, null)?.classId).toBe("cleric");
    expect(pickSpellcastingStats(stats, "wizard")?.classId).toBe("wizard");
  });

  it("rounds a below-average score's modifier down, and skips a class that casts with no ability", () => {
    // PHB 2014 "Ability Modifiers": score 9 is -1 (subtract 10, divide by 2, round down).
    const stats = computeSpellcastingPerClass(
      { str: 10, dex: 10, con: 10, int: 9, wis: 10, cha: 10, proficiency_bonus: 2 },
      [classRow("fighter", "Fighter", 3), classRow("wizard", "Wizard", 1)],
      (entry) => ({ ability: entry.class_name === "Wizard" ? "int" : null, casterType: "none" }),
    );
    expect(stats.map((s) => s.classId)).toEqual(["wizard"]);
    expect(stats[0]).toMatchObject({ attack: 1, dc: 9 });
  });

  it("has no stats to pick when no class casts, and keeps the first when the source class is unknown", () => {
    expect(pickSpellcastingStats([], "wizard")).toBeNull();
    const stats = computeSpellcastingPerClass(
      { str: 10, dex: 10, con: 10, int: 16, wis: 16, cha: 10, proficiency_bonus: 2 },
      [classRow("cleric", "Cleric", 2), classRow("wizard", "Wizard", 2)],
      (entry) => ({ ability: entry.class_name === "Cleric" ? "wis" : "int", casterType: "none" }),
    );
    expect(pickSpellcastingStats(stats, "deleted-class")?.classId).toBe("cleric");
  });

  it("uses a pinned custom class ability instead of same-named official rules", () => {
    const custom = {
      ...classRow("custom-bard", "Bard", 3),
      class_definition_id: "definition",
      class_definition_kind: "custom" as const,
    };
    const stats = computeSpellcastingPerClass(
      { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 12, proficiency_bonus: 2 },
      [custom],
      () => ({ ability: "int", casterType: "known" }),
    );
    expect(stats[0]).toMatchObject({ definitionKind: "custom", castingAbility: "int", attack: 6, dc: 14 });
  });
});
