import { describe, expect, it } from "vitest";
import type { CurrencyConfig } from "@/lib/currency/currency";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import { canExpressCoins, coinBudget, coinWords, itemBudget, tierForLevel, HOARD_TIERS } from "./treasureBudget";

describe("coinBudget", () => {
  // Bug caught: the 2d6 / 7 spread computed with the wrong divisor or rounding (143 and 857 are 500 x 2/7 and 500 x 12/7).
  it.each([
    [1, 14, 50, 86],
    [2, 143, 500, 857],
    [3, 1429, 5000, 8571],
    [4, 14286, 50000, 85714],
  ] as const)("a tier %i hoard runs %i to %i around %i", (tier, low, typical, high) => {
    expect(coinBudget(tier)).toEqual({ low, typical, high });
  });

  // Bug caught: an individual's pocket as large as a hoard (the tenth dropped).
  it("an individual is a tenth of the hoard's base, and smaller at every tier", () => {
    expect(coinBudget(1, "individual")).toEqual({ low: 1, typical: 5, high: 9 });
    expect(coinBudget(2, "individual")).toEqual({ low: 14, typical: 50, high: 86 });
    for (const tier of HOARD_TIERS.filter((t) => t > 1)) expect(coinBudget(tier, "individual").high).toBeLessThan(coinBudget(tier).low);
    for (const tier of HOARD_TIERS) expect(coinBudget(tier, "individual").typical).toBeLessThan(coinBudget(tier).typical);
  });
});

describe("itemBudget", () => {
  // Bug caught: the item count taken from the wrong tier row or the plus dropped.
  it.each([[1, 1, 3], [2, 1, 4], [3, 2, 5], [4, 3, 6]] as const)("a tier %i hoard holds %i to %i items", (tier, min, max) => {
    expect(itemBudget(tier)).toMatchObject({ min, max, chance: 100 });
  });

  // Bug caught: chances that do not follow the weights, or a rarity the tier does not list.
  it("states the tier's rarity chances, lowest first", () => {
    expect(itemBudget(3).rarities).toEqual([{ rarity: "uncommon", percent: 30 }, { rarity: "rare", percent: 50 }, { rarity: "very_rare", percent: 20 }]);
  });

  // Bug caught: an individual carrying a hoard's items, or a rarity above the tier's lowest.
  it("an individual has a one in ten chance of one item of the tier's lowest rarity", () => {
    expect(itemBudget(3, "individual")).toEqual({ min: 0, max: 1, chance: 10, rarities: [{ rarity: "uncommon", percent: 100 }] });
  });
});

describe("coins in the campaign's coin", () => {
  const crowns: CurrencyConfig = { default_key: "cr", denominations: [{ key: "cr", name: "Crown", abbr: "cr", value: 1, color: "#000000", makes_change: true }] };
  const none: CurrencyConfig = { default_key: "gp", denominations: [] };

  // Bug caught: a set with no price coin printing "500 undefined" instead of no number.
  it("gives no number when the set has no price coin", () => {
    expect(canExpressCoins(none)).toBe(false);
    expect(coinWords(500, none)).toBeNull();
  });

  // Bug caught: the 5e abbreviation hard-wired into the words.
  it("counts in the campaign's own price coin", () => {
    expect(coinWords(1500, DND5E_CURRENCY)).toBe("1,500 gp");
    expect(coinWords(500, crowns)).toBe("500 cr");
  });
});

describe("tierForLevel", () => {
  // Bug caught: a boundary off by one (level 4, 10 or 16 landing in the next tier).
  it.each([[4, 1], [5, 2], [10, 2], [11, 3], [16, 3], [17, 4]])("level %i is tier %i", (level, tier) => {
    expect(tierForLevel(level)).toBe(tier);
  });
});
