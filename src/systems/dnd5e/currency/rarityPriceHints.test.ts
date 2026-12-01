import { describe, expect, it } from "vitest";
import type { CurrencyConfig } from "@/lib/currency/currency";
import { DND5E_CURRENCY } from "./dnd5eCurrency";
import { rarityPriceHint } from "./rarityPriceHints";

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
