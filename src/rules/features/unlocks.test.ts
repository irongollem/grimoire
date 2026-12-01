import { describe, expect, it } from "vitest";
import type { ClassFeature } from "@/types/feature.types";
import type { FeatureMechanics } from "./mechanics.types";
import { grantedFeatures } from "./characterFeatures";
import { engineFeaturesOf } from "./classEngine";
import type { WornGear } from "../armorClass";
import type { ActiveEffect } from "@/types/party.types";
import type { Item } from "@/types/item.types";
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

// The three sources `private.holds_unlock` reads on the server (#911 wave 10): a feature, what lasts on the character, a worn item.
describe("holdsUnlock: what lasts on the character", () => {
  const entry = (effects: unknown): ActiveEffect => ({ id: "e1", label: "Disguise Self", spell_id: "s", by_member: null, ends: "short_rest", effects });

  // Bug caught: a character under Disguise Self shown no Appearance section, because only features were asked.
  it("a spell on the character that unlocks the disguise gives it", () => {
    expect(holdsUnlock([], "disguise", "2024", { active: [entry([{ kind: "unlocks", system: "disguise" }])] })).toBe(true);
  });

  // Bug caught: any active effect counting, so Longstrider opened the disguise.
  it("a spell that unlocks something else, or nothing readable, does not", () => {
    expect(holdsUnlock([], "disguise", "2024", { active: [entry([{ kind: "speed", mode: "all", op: "add", value: [] }]), entry("not a list")] })).toBe(false);
    expect(holdsUnlock([], "disguise", "2024", { active: [entry([{ kind: "unlocks", system: "wild_shape" }])] })).toBe(false);
  });
});

describe("holdsUnlock: an item the character wears", () => {
  const hat = (when?: { attuned?: boolean }) =>
    ({ id: "hat", name: "Hat of Disguise", mechanics: { passive: [{ kind: "unlocks", system: "disguise", ...(when === undefined ? {} : { when }) }] } }) as unknown as Item;
  const gear = (over: Partial<WornGear>): WornGear => ({ slot: "head", attuned: false, item: hat({ attuned: true }), equipped: true, identified: true, ...over });
  const holds = (g: WornGear) => holdsUnlock([], "disguise", "2024", { gear: [g] });

  // Bug caught: a worn Hat of Disguise giving nothing, because items were never asked.
  it("a worn, attuned item that unlocks it gives it", () => {
    expect(holds(gear({ attuned: true }))).toBe(true);
  });

  // Bug caught: the disguise given before the attunement the effect asks for (the server refuses it until then).
  it("an item that asks for attunement gives nothing until attuned", () => {
    expect(holds(gear({ attuned: false }))).toBe(false);
  });

  // Bug caught: an item that does not ask for attunement wrongly needing it.
  it("an item that does not ask for attunement gives it worn", () => {
    expect(holds(gear({ item: hat(), attuned: false }))).toBe(true);
  });

  // Bug caught: any worn item's unlock counting, so a worn item that opens Wild Shape gave the disguise.
  it("an item that unlocks something else gives nothing", () => {
    const other = { id: "ring", name: "Ring", mechanics: { passive: [{ kind: "unlocks", system: "wild_shape" }] } } as unknown as Item;
    expect(holds(gear({ item: other, attuned: true }))).toBe(false);
  });

  // Bug caught: a hat in the pack giving the disguise (the server counts what is equipped).
  it("an item carried but not worn gives nothing", () => {
    expect(holds(gear({ attuned: true, equipped: false }))).toBe(false);
  });
});
