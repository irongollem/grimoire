import { describe, expect, it } from "vitest";
import { classLabel, fightLevel, levelsSpent, orderedClasses, type ClassLabelRow } from "@/lib/party/classLabel";

function row(over: Partial<ClassLabelRow>): ClassLabelRow {
  return { class_name: "Fighter", subclass_name: null, levels: 1, is_primary: true, sort_order: 0, ...over };
}

const fighter4 = row({ class_name: "Fighter", levels: 4, subclass_name: "Champion" });
const wizard3 = row({ class_name: "Wizard", levels: 3, is_primary: false, sort_order: 1, subclass_name: "Evoker" });

describe("classLabel", () => {
  it("names a single class bare", () => {
    expect(classLabel([fighter4])).toBe("Fighter");
  });

  it("adds the subclass in brackets only when asked", () => {
    expect(classLabel([fighter4], { subclass: true })).toBe("Fighter (Champion)");
    expect(classLabel([fighter4])).toBe("Fighter");
  });

  it("does not print empty brackets for a class with no subclass", () => {
    expect(classLabel([row({})], { subclass: true })).toBe("Fighter");
  });

  it("reads a multiclass character as every class with its level, not as the primary alone (#1284)", () => {
    expect(classLabel([fighter4, wizard3])).toBe("Fighter 4 / Wizard 3");
  });

  it("puts the primary first whatever the order of the rows", () => {
    expect(classLabel([wizard3, fighter4])).toBe("Fighter 4 / Wizard 3");
  });

  it("orders non-primary classes by sort_order", () => {
    const rogue = row({ class_name: "Rogue", levels: 2, is_primary: false, sort_order: 2 });
    expect(classLabel([rogue, wizard3, fighter4])).toBe("Fighter 4 / Wizard 3 / Rogue 2");
  });

  it("leaves subclasses out of a multiclass label even when asked for them", () => {
    expect(classLabel([fighter4, wizard3], { subclass: true })).toBe("Fighter 4 / Wizard 3");
  });

  it("is empty for a classless character", () => {
    expect(classLabel([])).toBe("");
    expect(classLabel(null)).toBe("");
    expect(classLabel(undefined)).toBe("");
  });
});

describe("orderedClasses", () => {
  it("does not reorder the caller's array", () => {
    const rows = [wizard3, fighter4];
    orderedClasses(rows);
    expect(rows[0]).toBe(wizard3);
  });
});

describe("levelsSpent", () => {
  // Bug caught: a multiclass character's spent levels read as its primary class's alone.
  it("sums the levels of every class", () => {
    expect(levelsSpent([fighter4, wizard3])).toBe(7);
  });

  // Bug caught: a classless character counting as level 1 for proficiency and hit dice it has not earned.
  it("is 0 for a character with no class rows", () => {
    expect(levelsSpent([])).toBe(0);
    expect(levelsSpent(null)).toBe(0);
  });
});

describe("fightLevel", () => {
  // Bug caught (#1291 wave 2): the encounter prompt described a classless character as having no level at all while
  // difficulty counted it as level 1, so the generator balanced against a weaker party than the one at the table.
  it("is the levels spent, and 1 for a character with no class yet", () => {
    expect(fightLevel([fighter4, wizard3])).toBe(7);
    expect(fightLevel([])).toBe(1);
  });
});
