import { describe, expect, it } from "vitest";
import { costInGp, heldPrice } from "./magicItemPrice";

describe("costInGp", () => {
  // Bug caught: "1,500 gp" read as 1 (comma not stripped) and "5 sp" read as 5 gp.
  it("reads a printed 5e cost in gold pieces", () => {
    expect(costInGp("15 gp")).toBe(15);
    expect(costInGp("1,500 gp")).toBe(1500);
    expect(costInGp("5 sp")).toBe(0.5);
    expect(costInGp("2 pp")).toBe(20);
  });

  // Bug caught: prose or a missing cost treated as a number, which would add a made-up price to a magic item.
  it("gives null for anything that is not a cost", () => {
    expect(costInGp(null)).toBeNull();
    expect(costInGp("see description")).toBeNull();
    expect(costInGp("")).toBeNull();
  });
});

describe("heldPrice", () => {
  const sword = { cost: "15 gp" };

  // Bug caught: the base's cost left out (a rare Flame Tongue longsword at 4,000 gp), or the rarity left out.
  it("is the rarity's value plus the base's cost: a rare item on a 15 gp base is 4,015 gp", () => {
    expect(heldPrice({ cost: null, rarity: "rare", item_type: "weapon" }, sword)).toBe("4,015 gp");
  });

  // Bug caught: ammunition priced at the full rarity value (DMG 2024: a consumable is worth half).
  it("halves the rarity's value for ammunition", () => {
    expect(heldPrice({ cost: null, rarity: "rare", item_type: "ammunition" }, { cost: "1 gp" })).toBe("2,001 gp");
  });

  // Bug caught: a price the DM wrote overwritten by the formula.
  it("lets a cost the entry states itself stand", () => {
    expect(heldPrice({ cost: "250 gp", rarity: "rare", item_type: "weapon" }, sword)).toBe("250 gp");
  });

  // Bug caught: an artifact (no rarity value) priced as the base alone, or at 0.
  it("has no price for an artifact", () => {
    expect(heldPrice({ cost: null, rarity: "artifact", item_type: "weapon" }, sword)).toBeNull();
  });

  // Bug caught: a mundane entry on a base priced by a rarity table it does not have.
  it("is the base's own cost for a mundane entry", () => {
    expect(heldPrice({ cost: null, rarity: "mundane", item_type: "weapon" }, sword)).toBe("15 gp");
  });

  // Bug caught: a base with no readable cost turning the sum into NaN.
  it("takes the rarity's value alone when the base has no cost it can read", () => {
    expect(heldPrice({ cost: null, rarity: "uncommon", item_type: "weapon" }, { cost: null })).toBe("400 gp");
  });
});
