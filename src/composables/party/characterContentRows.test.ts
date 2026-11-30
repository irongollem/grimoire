import { describe, expect, it } from "vitest";
import { contentName, contentRows, type ContentRow } from "./characterContentRows";

function row(rows: ContentRow[], label: string): ContentRow | undefined {
  return rows.find((r) => r.label === label);
}

function text(rows: ContentRow[], label: string): string | undefined {
  const found = row(rows, label);
  return found && (found.kind === "text" || found.kind === "rich") ? found.text : undefined;
}

describe("contentRows", () => {
  it("lists only what is there, in the order a DM reads it", () => {
    const rows = contentRows("species", {
      description: "A small light.",
      size: "Small",
      languages: ["Common"],
      notes: "DM only",
      avg_height: "",
      nested_features: [],
    });
    expect(rows.map((r) => r.label)).toEqual(["Description", "Size", "Languages"]);
  });

  it("drops blank entries from a list, and does not read an array as per-ability bonuses", () => {
    expect(row(contentRows("species", { languages: ["Common", "", 4] }), "Languages")).toEqual({
      label: "Languages", kind: "list", entries: ["Common"],
    });
    expect(row(contentRows("species", { ability_score_increases: [2, 1] }), "Ability scores")).toBeUndefined();
  });

  it("skips a field of the wrong type rather than printing it", () => {
    expect(contentRows("species", { size: 3, languages: "Common", nested_features: "many", speed: "fast" })).toEqual([]);
  });

  it("reads a speed stored as a number or per mode, dropping modes of zero", () => {
    expect(text(contentRows("species", { speed: 30 }), "Speed")).toBe("30 ft.");
    expect(text(contentRows("species", { speed: { walk: 30, fly: 20, swim: 0 } }), "Speed")).toBe(
      "walk 30 ft., fly 20 ft.",
    );
  });

  it("reads ability bonuses stored as prose or as a score per ability", () => {
    expect(text(contentRows("species", { ability_score_increases: { description: "+2 WIS, +1 CON" } }), "Ability scores"))
      .toBe("+2 WIS, +1 CON");
    expect(text(contentRows("species", { ability_score_increases: { str: 2, dex: 0, cha: -1 } }), "Ability scores"))
      .toBe("STR +2, CHA -1");
    expect(row(contentRows("species", { ability_score_increases: {} }), "Ability scores")).toBeUndefined();
  });

  it("lists the trait rows a species brings, by the level its map gives them", () => {
    expect(
      row(contentRows("species", { nested_features: [{ level: "1", name: "Scaled Hide", description: "AC 13." }] }), "Traits"),
    ).toEqual({ label: "Traits", kind: "traits", traits: [{ name: "Level 1: Scaled Hide", description: "AC 13." }] });
  });

  it("says how often an innate spell can be cast, from which level, and for which variant", () => {
    const grants = row(
      contentRows("species", {
        granted_spells: [
          { spell_name: "Druidcraft", uses_per_day: null, min_level: 1, subrace: null },
          { spell_name: "Entangle", uses_per_day: 1, min_level: 3, subrace: "Fenborn" },
          { spell_name: "", uses_per_day: 1 },
          "not a grant",
        ],
      }),
      "Spells it grants",
    );
    expect(grants).toEqual({
      label: "Spells it grants",
      kind: "list",
      entries: ["Druidcraft (at will)", "Entangle (1/day, from level 3), Fenborn only"],
    });
  });

  it("flattens a variant into one readable list; its traits are listed with the species'", () => {
    const variants = row(
      contentRows("species", {
        subraces: [
          {
            name: "Fenborn",
            description: "Raised in standing water.",
            ability_score_increases: { str: 1 },
          },
          { description: "A variant with no name is skipped." },
        ],
      }),
      "Variants",
    );
    expect(variants).toEqual({
      label: "Variants",
      kind: "traits",
      traits: [
        { name: "Fenborn (STR +1)", description: "Raised in standing water." },
      ],
    });
  });

  it("shows a background's proficiencies, the feature row it lists and the feat it grants", () => {
    const rows = contentRows("background", {
      skill_proficiencies: ["Insight", "Religion"],
      nested_features: [
        { level: "1", name: "Shelter of the Faithful", description: "Free healing at a temple." },
        { level: "1", name: "Alert", description: "Add your proficiency bonus to initiative." },
      ],
    });
    expect(row(rows, "Skills")).toEqual({ label: "Skills", kind: "list", entries: ["Insight", "Religion"] });
    const features = row(rows, "Feature and feat");
    expect(features).toMatchObject({ kind: "traits" });
    expect((features as { traits: { name: string }[] }).traits.map((t) => t.name)).toEqual(["Level 1: Shelter of the Faithful", "Level 1: Alert"]);
  });

  it("shows a class with its hit die and the features an approval copies, by level", () => {
    const rows = contentRows("class", {
      hit_die: 8,
      nested_features: [
        { level: "1", name: "Knack", description: "Once a day." },
        { level: "3", name: "Hex", description: null },
        { level: "5", name: "", description: "Nameless rows are skipped." },
      ],
    });
    expect(text(rows, "Hit die")).toBe("d8");
    expect(row(rows, "Features")).toEqual({
      label: "Features",
      kind: "traits",
      traits: [
        { name: "Level 1: Knack", description: "Once a day." },
        { name: "Level 3: Hex", description: null },
      ],
    });
  });

  it("shows a subclass with its features and the spells it grants", () => {
    const rows = contentRows("subclass", {
      class_name: "Hexer",
      nested_features: [{ level: "3", name: "Mire Step", description: null }],
      nested_spells: [{ level: "3", name: "Mire", description: "Mud." }],
    });
    expect(text(rows, "Subclass of")).toBe("Hexer");
    expect(row(rows, "Features")?.kind).toBe("traits");
    expect(row(rows, "Spells it grants")).toEqual({
      label: "Spells it grants",
      kind: "traits",
      traits: [{ name: "Level 3: Mire", description: "Mud." }],
    });
  });

  it("calls a level 0 spell a cantrip", () => {
    expect(text(contentRows("spell", { level: 0 }), "Level")).toBe("Cantrip");
    expect(text(contentRows("spell", { level: 3 }), "Level")).toBe("Level 3");
    expect(row(contentRows("spell", { level: "3" }), "Level")).toBeUndefined();
  });

  it("shows a feat's prerequisite ahead of its text", () => {
    expect(contentRows("feat", { description: "You hit harder.", prerequisite: "Strength 13" }).map((r) => r.label))
      .toEqual(["Prerequisite", "Description"]);
  });
});

describe("contentName", () => {
  it("is the stored name, which a class or subclass keeps under its own key", () => {
    expect(contentName({ name: "Wisp" })).toBe("Wisp");
    expect(contentName({ class_name: "Hexer" })).toBe("Hexer");
    expect(contentName({ subclass_name: "Bog Witch", class_name: "Hexer" })).toBe("Bog Witch");
  });

  it("is null when the row has no name to give, so the caller decides what to show", () => {
    expect(contentName({ name: "  " })).toBeNull();
    expect(contentName({})).toBeNull();
  });
});
