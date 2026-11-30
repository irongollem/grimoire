import { describe, expect, it } from "vitest";
import type { ClassFeature } from "@/types/feature.types";
import { featureIdsNeeded, grantedFeatures } from "./characterFeatures";
import { backgroundInputOf, classInputsFor, classInputsFromRows, engineFeaturesOf, speciesInputOf, wildShapeRowsOf, type SpeciesFeatureSource } from "./classEngine";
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


describe("a species' and a subrace's trait rows are granted beside the classes' features (#911 wave 3a)", () => {
  const trait = (id: string, name: string, passive: unknown[]): ClassFeature =>
    ({ id, name, kind: "species_trait", mechanics: { passive } }) as unknown as ClassFeature;
  const heft = trait("heft", "Giant's Heft", [{ kind: "size", purpose: "carry", steps: 1 }]);
  const eyes = trait("eyes", "Superior Darkvision", [{ kind: "sense", sense: "darkvision", feet: 120 }]);
  const rows = new Map([heft, eyes].map((f) => [f.id, f]));
  const species: SpeciesFeatureSource = {
    name: "Stoutfolk",
    features: { "1": ["heft"] },
    subraces: [
      { name: "Deep", features: { "1": ["eyes"] } },
      { name: "Hill", features: {} },
    ],
  };
  const grant = (subrace: string | null, characterLevel = 0) =>
    grantedFeatures({
      classes: [],
      species: speciesInputOf(species, subrace),
      featuresById: rows,
      classChoices: {},
      levelChoices: {},
      characterLevel,
    });

  // Bug caught: species grants read only for a character with a class level, so a character at creation (no class yet)
  // had no species traits until its first level.
  it("grants a species' level-1 trait to a character with no class levels yet", () => {
    expect(grant(null).map((g) => g.feature.id)).toEqual(["heft"]);
  });

  // Bug caught: every subrace's traits granted at once, so a Hill character saw the Deep subrace's darkvision.
  it("grants only the chosen subrace's traits, and none for a subrace the species does not list", () => {
    expect(grant("Deep").map((g) => g.feature.id)).toEqual(["heft", "eyes"]);
    expect(grant("Hill").map((g) => g.feature.id)).toEqual(["heft"]);
    expect(grant("Gone").map((g) => g.feature.id)).toEqual(["heft"]);
  });

  it("marks each as the species' or the subrace's, so a class reading does not mistake it for a class feature", () => {
    expect(grant("Deep").map((g) => g.grant.kind)).toEqual(["species", "subrace"]);
    const wildRows = wildShapeRowsOf([{ class_name: "Druid", subclass_name: null, levels: 2 }], grant("Deep"));
    expect(wildRows[0]!.features).toEqual([]);
  });

  it("gives the engine the effects the rows carry, with no class level", () => {
    const engine = engineFeaturesOf(grant("Deep"));
    expect(engine.map((f) => f.classLevel)).toEqual([undefined, undefined]);
    expect(engine[1]!.mechanics.passive).toEqual([{ kind: "sense", sense: "darkvision", feet: 120 }]);
  });

  it("asks for the rows the chosen species and subrace list, no more", () => {
    expect(featureIdsNeeded([], {}, speciesInputOf(species, "Deep")).sort()).toEqual(["eyes", "heft"]);
    expect(featureIdsNeeded([], {}, speciesInputOf(species, null))).toEqual(["heft"]);
    expect(featureIdsNeeded([], {}, speciesInputOf(null, "Deep"))).toEqual([]);
  });
});

describe("a background's feature row is granted beside the species' traits and the classes' features (#911 wave 3b)", () => {
  const eyes = { id: "bf", name: "Lamplit Eyes", kind: "background_feature", mechanics: { passive: [{ kind: "sense", sense: "darkvision", feet: 30 }] } } as unknown as ClassFeature;
  const rows = new Map([[eyes.id, eyes]]);
  const grant = (background: Parameters<typeof backgroundInputOf>[0], characterLevel = 0) =>
    grantedFeatures({ classes: [], background: backgroundInputOf(background), featuresById: rows, classChoices: {}, levelChoices: {}, characterLevel });

  // Bug caught: a feature held as prose on the background, so a passive effect on it never reached the engine.
  it("gives the engine the passive effect the row carries, to a character with no class levels yet", () => {
    const engine = engineFeaturesOf(grant({ name: "Hermit", features: { "1": ["bf"] } }));
    expect(engine.map((f) => f.feature.id)).toEqual(["bf"]);
    expect(engine[0]!.classLevel).toBeUndefined();
    expect(engine[0]!.mechanics.passive).toEqual([{ kind: "sense", sense: "darkvision", feet: 30 }]);
  });

  it("marks it as the background's, so a class reading does not mistake it for a class feature", () => {
    const granted = grant({ name: "Hermit", features: { "1": ["bf"] } });
    expect(granted.map((g) => g.grant)).toEqual([{ kind: "background", backgroundName: "Hermit" }]);
    expect(wildShapeRowsOf([{ class_name: "Druid", subclass_name: null, levels: 2 }], granted)[0]!.features).toEqual([]);
  });

  it("grants nothing for no background, or one that lists no feature, and asks only for the row it lists", () => {
    expect(grant(null)).toEqual([]);
    expect(grant({ name: "Plain", features: {} })).toEqual([]);
    expect(featureIdsNeeded([], {}, null, backgroundInputOf({ name: "Hermit", features: { "1": ["bf"] } }))).toEqual(["bf"]);
    expect(featureIdsNeeded([], {}, null, backgroundInputOf(null))).toEqual([]);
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
