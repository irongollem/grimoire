import { describe, expect, it } from "vitest";
import { coinText } from "./coinText";
import { parsePrice, type CurrencyConfig } from "./currency";

describe("coinText", () => {
  it("writes the abbreviation, or the name when another coin's word would steal the abbreviation", () => {
    // A campaign saved before validateCurrency refused this: the penny's abbreviation is the crown's name.
    const cfg: CurrencyConfig = {
      default_key: "penny",
      denominations: [
        { key: "crown", name: "Crown", abbr: "cr", value: 60, color: "#111111", makes_change: true },
        { key: "penny", name: "Penny", abbr: "crown", value: 1, color: "#222222", makes_change: true },
      ],
    };
    const [crown, penny] = cfg.denominations;
    expect(coinText(5, crown, cfg)).toBe("5 cr");
    expect(coinText(5, penny, cfg)).toBe("5 Penny");
    expect(parsePrice(coinText(5, penny, cfg), cfg)).toEqual({ penny: 5 });
  });
});
