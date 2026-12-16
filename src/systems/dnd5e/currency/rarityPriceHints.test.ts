import { describe, expect, it } from "vitest";
import type { CurrencyConfig } from "@/lib/currency/currency";
import { DND5E_CURRENCY } from "./dnd5eCurrency";
import { isConsumableItemType, rarityPriceAdvice, rarityPriceHint } from "./rarityPriceHints";

describe("rarityPriceHint", () => {
  // Bug caught: the hint and the price a held item gets came from two tables, so a rare sword was "501 to 5,000" beside its own 4,015.
  it("gives the DMG gold guidance in a campaign that has gold", () => {
    expect(rarityPriceHint("rare", DND5E_CURRENCY)).toBe("Rare: 4,000 gp, half that if it is used up");
  });

  it("says nothing in a campaign without a gold piece, where the table would quote coins it lacks", () => {
    const dollars: CurrencyConfig = {
      default_key: "dollar",
      denominations: [{ key: "dollar", name: "Dollar", abbr: "$", value: 1, color: "#00aa00", makes_change: true }],
    };
    expect(rarityPriceHint("rare", dollars)).toBe("");
  });

  it("says nothing for an unknown or missing rarity", () => {
    expect(rarityPriceHint(null, DND5E_CURRENCY)).toBe("");
  });
});

describe("rarityPriceHint at the ends", () => {
  it("says a mundane thing follows the market and an artifact has no price", () => {
    expect(rarityPriceHint("mundane", DND5E_CURRENCY)).toBe("Mundane: market price");
    expect(rarityPriceHint("artifact", DND5E_CURRENCY)).toBe("Artifact: priceless");
    expect(rarityPriceHint("shiny", DND5E_CURRENCY)).toBe("");
  });
});

describe("rarityPriceAdvice", () => {
  const sp: CurrencyConfig = {
    default_key: "gp",
    denominations: [
      { key: "gp", name: "Gold", abbr: "gp", value: 10, color: "#aa0", makes_change: true },
      { key: "sp", name: "Silver", abbr: "sp", value: 1, color: "#aaa", makes_change: true },
    ],
  };
  const dollars: CurrencyConfig = {
    default_key: "dollar",
    denominations: [{ key: "dollar", name: "Dollar", abbr: "$", value: 1, color: "#0a0", makes_change: true }],
  };

  // Bug caught: a rare permanent item priced from the wrong table or the consumable halving applied to it.
  it("prices a rare permanent item at its rarity's 4,000 gp", () => {
    expect(rarityPriceAdvice("rare", false, DND5E_CURRENCY)).toMatchObject({ kind: "price", gp: 4000, price: "4000 gp" });
  });

  // Bug caught: the consumable flag ignored, an uncommon potion priced like a permanent item (400 instead of 200).
  it("halves a consumable, and keeps the rarity's own price for the working", () => {
    expect(rarityPriceAdvice("uncommon", true, DND5E_CURRENCY)).toMatchObject({ kind: "price", gp: 200, price: "200 gp", rarityPrice: "400 gp", consumable: true });
  });

  // Bug caught: an artifact or a mundane thing given an invented number.
  it("gives no number for mundane, artifact or an unknown rarity", () => {
    expect(rarityPriceAdvice("mundane", false, DND5E_CURRENCY).kind).toBe("market");
    expect(rarityPriceAdvice("artifact", false, DND5E_CURRENCY).kind).toBe("priceless");
    expect(rarityPriceAdvice("shiny", false, DND5E_CURRENCY).kind).toBe("unknown");
    expect(rarityPriceAdvice(null, false, DND5E_CURRENCY).kind).toBe("unknown");
  });

  // Bug caught: gold pieces quoted in a campaign whose coins have none (a wrong coin).
  it("gives no number when the coins have no gold piece", () => {
    expect(rarityPriceAdvice("rare", false, dollars)).toEqual({ kind: "no-coins" });
  });

  // Bug caught: the number written as if 1 gp were 1 smallest coin, so a custom set read 400 gp as 40 gp.
  it("writes the price in a custom coin set whose gold is worth ten of its smallest coin", () => {
    expect(rarityPriceAdvice("uncommon", false, sp)).toMatchObject({ kind: "price", price: "400 gp" });
  });

  // Bug caught: an amount that falls between two coins rounded into a wrong price.
  it("gives no number when the amount cannot be written in whole coins", () => {
    const odd: CurrencyConfig = { default_key: "gp", denominations: [{ key: "gp", name: "Gold", abbr: "gp", value: 0.5, color: "#aa0", makes_change: true }] };
    expect(rarityPriceAdvice("common", false, { ...odd, denominations: [{ ...odd.denominations[0], value: 0.003 }] })).toEqual({ kind: "no-coins" });
  });

  it("agrees with the hint text on every rarity", () => {
    // Bug caught: the advice and the hint reading two tables.
    for (const r of ["common", "uncommon", "rare", "very_rare", "legendary"] as const) {
      const advice = rarityPriceAdvice(r, false, DND5E_CURRENCY);
      if (advice.kind !== "price") throw new Error("expected a price");
      expect(rarityPriceHint(r, DND5E_CURRENCY)).toContain(advice.gp.toLocaleString("en-US"));
    }
  });
});

describe("isConsumableItemType", () => {
  // Bug caught: a ring or a weapon offered as used up.
  it("is true for potions, scrolls and ammunition only", () => {
    expect(["potion", "scroll", "ammunition"].every(isConsumableItemType)).toBe(true);
    expect(["ring", "weapon", "gear"].some(isConsumableItemType)).toBe(false);
  });
});
