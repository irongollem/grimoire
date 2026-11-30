import { describe, expect, it } from "vitest";
import type { ClassFeature } from "@/types/feature.types";
import { grantedFeatures } from "./characterFeatures";
import { classInputsFor, classInputsFromRows, engineFeaturesOf, wildShapeRowsOf } from "./classEngine";
import { JACK_OF_ALL_TRADES_EFFECT } from "./catalogue/passives";
import { jackOfAllTrades, skillCheckBonus, type SkillCheckSource } from "@/rules/skillCheck";
import { druidProfile } from "@/rules/wildshape";

const feature = (id: string, name: string, passive: unknown[]): ClassFeature =>
  ({ id, name, kind: "feature", conceptual_key: id, mechanics: { passive } }) as unknown as ClassFeature;

const JOAT = feature("joat", "Jack of All Trades", [JACK_OF_ALL_TRADES_EFFECT]);
const WILD = feature("wild", "Wild Shape", [{ kind: "unlocks", system: "wild_shape" }]);

const source: SkillCheckSource = { str: 10, dex: 16, con: 12, int: 8, wis: 14, cha: 10, proficiency_bonus: 4, skill_proficiencies: {} };

/** A character with one class whose map lists `featureId` at `atLevel`, at `levels` levels. */
function grants(className: string, levels: number, featureRow: ClassFeature, atLevel: number) {
  const rows = [{ class_name: className, subclass_name: null, levels, class_definition_id: "def", class_definition_kind: "custom", subclass_definition_id: null }];
  const defs = { system: [], custom: [{ id: "def", features: { [String(atLevel)]: [featureRow.id] } }], subclasses: [] };
  return {
    rows,
    granted: grantedFeatures({
      classes: classInputsFor(rows, defs),
      featuresById: new Map([[featureRow.id, featureRow]]),
      classChoices: {},
      levelChoices: {},
      characterLevel: levels,
    }),
  };
}

describe("Jack of All Trades is an effect on a feature row", () => {
  // Bug: the hard-coded level 2 gave a homebrew class that places the feature at level 5 half proficiency at level 2,
  // and withheld it from one that places it at level 1.
  it("starts at the level the class lists the feature, not at a constant", () => {
    const bonusAt = (levels: number) => {
      const { granted } = grants("Skald", levels, JOAT, 5);
      return skillCheckBonus(source, "stealth", jackOfAllTrades(engineFeaturesOf(granted), "2014"));
    };
    expect(bonusAt(4)).toBe(3); // DEX +3, nothing yet (the old code gave +2 here)
    expect(bonusAt(5)).toBe(5); // DEX +3, half of PB 4
  });

  // Bug: a class merely named "Bard" (no feature row) got it from its name or flag.
  it("a class named Bard without the feature row has none", () => {
    const { granted } = grants("Bard", 5, feature("song", "Song of Rest", []), 2);
    expect(skillCheckBonus(source, "stealth", jackOfAllTrades(engineFeaturesOf(granted), "2014"))).toBe(3);
  });
});

describe("Wild Shape is an effect on a feature row", () => {
  // Bug: a renamed druid read as no druid (the name fallback was the only thing keeping "Druid" ones working).
  it("a renamed druid with the Wild Shape feature can Wild Shape, at its class level", () => {
    const { rows, granted } = grants("Grovewarden", 5, WILD, 2);
    expect(druidProfile(wildShapeRowsOf(rows, granted), "2014")).toMatchObject({ isDruid: true, druidLevel: 5 });
  });

  it("a Druid without the feature row cannot", () => {
    const { rows, granted } = grants("Druid", 5, feature("lore", "Druidic", []), 1);
    expect(druidProfile(wildShapeRowsOf(rows, granted), "2014").isDruid).toBe(false);
  });

  // Bug: pairing every feature with every row made the Fighter row the druid and gave the wrong class level.
  it("takes the class level of the class that grants it, not of another class", () => {
    const rows = [
      { class_name: "Fighter", subclass_name: null, levels: 6 },
      { class_name: "Grovewarden", subclass_name: null, levels: 2 },
    ];
    const granted = grants("Grovewarden", 2, WILD, 2).granted;
    expect(druidProfile(wildShapeRowsOf(rows, granted), "2014")).toMatchObject({ isDruid: true, druidLevel: 2 });
  });
});

describe("classInputsFromRows", () => {
  // Bug: the maps read from a definition table (or dropped) instead of the row's computed fields, so a class granted
  // nothing the moment the definitions were not loaded beside the rows.
  it("takes the class and subclass maps from the rows, null where a row has none", () => {
    const inputs = classInputsFromRows([
      { class_name: "Bard", subclass_name: "Lore", levels: 3, class_feature_map: { "2": ["joat"] }, subclass_feature_map: { "3": ["cut"] } },
      { class_name: "Fighter", subclass_name: null, levels: 1, class_feature_map: null, subclass_feature_map: null },
    ]);
    expect(inputs).toEqual([
      { className: "Bard", subclassName: "Lore", levels: 3, classMap: { "2": ["joat"] }, subclassMap: { "3": ["cut"] } },
      { className: "Fighter", subclassName: null, levels: 1, classMap: null, subclassMap: null },
    ]);
  });

  // Bug: a row read without the computed fields (`select("*")`) has them undefined; undefined must read as "no map",
  // not leak into the engine as a map.
  it("reads a row whose computed fields were never selected as granting nothing", () => {
    const row = { class_name: "Bard", subclass_name: null, levels: 2 } as unknown as Parameters<typeof classInputsFromRows>[0][number];
    expect(classInputsFromRows([row])[0]).toMatchObject({ classMap: null, subclassMap: null });
  });
});
