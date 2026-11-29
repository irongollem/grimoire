import { describe, expect, it } from "vitest";
import { classLabel, classLevel, orderedClasses, type ClassLabelRow } from "@/lib/party/classLabel";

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

describe("classLevel", () => {
  it("sums the levels of every class", () => {
    expect(classLevel([fighter4, wizard3], 1)).toBe(7);
  });

  it("falls back to the character's own level when it has no class rows", () => {
    expect(classLevel([], 5)).toBe(5);
    expect(classLevel(null, 6)).toBe(6);
  });
});
