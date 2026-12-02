import { describe, expect, it } from "vitest";
import type { PartyInventoryItem } from "../../../types/inventory.types.ts";
import type { Item } from "../../../types/item.types.ts";
import type { ClassFeature } from "../../../types/feature.types.ts";
import { engineFeaturesOf } from "../../../rules/features/classEngine.ts";
import { grantedFeatures } from "../../../rules/features/characterFeatures.ts";
import { burdenOfWeight, carriedWeight, memberBurden } from "./memberBurden.ts";

const item = (id: string, weight: number, tags: string[] = []) => ({ id, weight, tags }) as unknown as Item;
const row = (id: string, itemId: string, quantity: number, over: Partial<PartyInventoryItem> = {}) =>
  ({ id, item_id: null, library_item_id: itemId, quantity, carried_by: "pm", location: "backpack", is_container: false, container_id: null, ...over }) as unknown as PartyInventoryItem;

const hero = { id: "pm", ruleset: "2014" as const };

describe("carriedWeight", () => {
  it("adds up what one character carries, by quantity, and not what another carries or the stash", () => {
    const items = [item("rope", 10), item("ingot", 5)];
    const rows = [row("a", "rope", 2), row("b", "ingot", 3, { location: "belt" }), row("c", "rope", 4, { carried_by: "other" }), row("d", "rope", 9, { carried_by: null })];
    expect(carriedWeight(rows, items, "pm")).toBe(35);
  });

  it("counts a bag's contents and weighs a bag of holding's contents as nothing", () => {
    const items = [item("rock", 10), item("sack", 1), item("holding", 15, ["extradimensional"])];
    const plain = [row("s", "sack", 1, { is_container: true }), row("r", "rock", 2, { location: "container", container_id: "s" })];
    expect(carriedWeight(plain, items, "pm")).toBe(21);
    const holding = [row("h", "holding", 1, { is_container: true }), row("r", "rock", 2, { location: "container", container_id: "h" })];
    expect(carriedWeight(holding, items, "pm")).toBe(15);
  });
});

describe("burdenOfWeight", () => {
  // Strength 10 carries 150 lb; the bands are a third and two thirds of that (5 x and 10 x Strength).
  it.each<[number, string]>([
    [49, "unencumbered"],
    [51, "encumbered"],
    [99, "encumbered"],
    [101, "heavily_encumbered"],
    [149, "heavily_encumbered"],
    [151, "over_encumbered"],
    [400, "over_encumbered"],
  ])("a Strength 10 medium character carrying %i lb is %s", (weight, tier) => {
    expect(burdenOfWeight(weight, { member: hero, strength: 10, baseSize: "medium", features: [] })).toBe(tier);
  });

  // Capacity is doubled for each size above Medium: a Large character with Strength 10 carries 300.
  it("follows the size: Large carries twice as much before it is burdened", () => {
    expect(burdenOfWeight(120, { member: hero, strength: 10, baseSize: "large", features: [] })).toBe("encumbered");
    expect(burdenOfWeight(120, { member: hero, strength: 10, baseSize: "medium", features: [] })).toBe("heavily_encumbered");
  });

  // A feature that counts the character as one size larger for carrying (Powerful Build), whatever it is called.
  it("follows a feature that counts the character as larger for carrying", () => {
    const heft = { id: "t", name: "Giant's Heft", kind: "species_trait", mechanics: { passive: [{ kind: "size", purpose: "carry", steps: 1 }] } } as unknown as ClassFeature;
    const features = engineFeaturesOf(grantedFeatures({
      classes: [], species: { speciesName: "T", subraceName: null, speciesMap: { "1": ["t"] }, subraceMap: null },
      featuresById: new Map([["t", heft]]), classChoices: {}, levelChoices: {}, characterLevel: 1,
    }));
    expect(burdenOfWeight(120, { member: hero, strength: 10, baseSize: "medium", features })).toBe("encumbered");
  });

  // Bug caught: the capacity read the stored Strength, so a Belt of Giant Strength raised nothing a character could carry.
  it("carries by the Strength it is given: 90 lb is no burden at Strength 20 and a burden at Strength 10", () => {
    expect(burdenOfWeight(90, { member: hero, strength: 10, baseSize: "medium", features: [] })).toBe("encumbered");
    expect(burdenOfWeight(90, { member: hero, strength: 20, baseSize: "medium", features: [] })).toBe("unencumbered");
  });

  it("follows the DM's override of the capacity", () => {
    expect(burdenOfWeight(120, { strength: 10, member: { ...hero, carry_capacity_override: "*2" }, baseSize: "medium", features: [] })).toBe("encumbered");
    expect(burdenOfWeight(1, { strength: 10, member: { ...hero, carry_capacity_override: "0" }, baseSize: "medium", features: [] })).toBe("unencumbered");
  });
});

describe("memberBurden", () => {
  it("is the carried weight against the capacity", () => {
    const rows = [row("a", "ingot", 8)];
    expect(memberBurden({ member: hero, strength: 10, baseSize: "medium", features: [], rows, items: [item("ingot", 10)] })).toBe("encumbered");
    expect(memberBurden({ member: hero, strength: 10, baseSize: "medium", features: [], rows, items: [item("ingot", 1)] })).toBe("unencumbered");
  });
});
