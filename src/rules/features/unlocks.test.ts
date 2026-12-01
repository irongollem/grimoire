import { describe, expect, it } from "vitest";
import type { ClassFeature } from "@/types/feature.types";
import type { FeatureMechanics } from "./mechanics.types";
import { grantedFeatures } from "./characterFeatures";
import { engineFeaturesOf } from "./classEngine";
import { holdsUnlock } from "./unlocks";

function trait(id: string, name: string, mechanics: FeatureMechanics): ClassFeature {
  return { id, name, kind: "species_trait", mechanics } as unknown as ClassFeature;
}

const loom = trait("loom", "Shapechanger", { passive: [{ kind: "unlocks", system: "disguise" }] });
const darkvision = trait("dv", "Darkvision", { passive: [{ kind: "sense", sense: "darkvision", feet: 60 }] });

function featuresOf(speciesTraits: ClassFeature[]) {
  const granted = grantedFeatures({
    classes: [],
    species: { speciesName: "Mirrorfolk", subraceName: null, speciesMap: { "1": speciesTraits.map((t) => t.id) }, subraceMap: null },
    featuresById: new Map(speciesTraits.map((t) => [t.id, t])),
    classChoices: {},
    levelChoices: {},
    characterLevel: 1,
  });
  return engineFeaturesOf(granted);
}

describe("holdsUnlock", () => {
  // Bug caught: the disguise read `species.is_shapeshifter`, so a homebrew species whose trait unlocks it gave its character nothing.
  it("a trait on a homebrew species that unlocks the disguise gives the character the disguise", () => {
    expect(holdsUnlock(featuresOf([darkvision, loom]), "disguise", "2024")).toBe(true);
  });

  // Bug caught: a species with traits but none that unlocks it read as a shapeshifter (any trait, or the species name, counted).
  it("a species whose traits do not unlock it has none, and nothing held is none", () => {
    expect(holdsUnlock(featuresOf([darkvision]), "disguise", "2024")).toBe(false);
    expect(holdsUnlock([], "disguise", "2014")).toBe(false);
  });

  it("an unlock names one system: the disguise does not open Wild Shape", () => {
    expect(holdsUnlock(featuresOf([loom]), "wild_shape", "2024")).toBe(false);
  });
});
