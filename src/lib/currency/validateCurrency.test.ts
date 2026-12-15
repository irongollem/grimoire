import { describe, expect, it } from "vitest";
import { DND5E_CURRENCY as FIVE } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { CurrencyConfig } from "./currency";
import { validateCurrency } from "./validateCurrency";

const USD: CurrencyConfig = {
  default_key: "usd",
  denominations: [
    { key: "usd", name: "Dollar", abbr: "$", value: 100, color: "#22c55e", makes_change: true },
    { key: "cent", name: "Cent", abbr: "¢", value: 1, color: "#b45309", makes_change: true },
  ],
};

describe("validateCurrency", () => {
  const ok = () => structuredClone(FIVE);
  it("accepts 5e and dollars", () => {
    expect(validateCurrency(FIVE)).toEqual([]);
    expect(validateCurrency(USD)).toEqual([]);
  });
  const cases: [string, (c: CurrencyConfig) => void][] = [
    ["no denominations", (c) => { c.denominations = []; }],
    ["bad key shape", (c) => { c.denominations[1].key = "Gold!"; c.default_key = "Gold!"; }],
    ["empty key", (c) => { c.denominations[1].key = ""; }],
    ["duplicate key", (c) => { c.denominations[1].key = "pp"; }],
    ["empty abbr", (c) => { c.denominations[1].abbr = " "; }],
    ["duplicate abbr case-insensitively", (c) => { c.denominations[1].abbr = "PP"; }],
    ["one coin's abbr is another's name", (c) => { c.denominations[4].abbr = "gold"; }],
    ["empty name", (c) => { c.denominations[1].name = ""; }],
    ["fractional value", (c) => { c.denominations[1].value = 99.5; }],
    ["zero value", (c) => { c.denominations[4].value = 0; }],
    ["no value-1 coin", (c) => { c.denominations[4].value = 5; }],
    ["two value-1 coins", (c) => { c.denominations[3].value = 1; }],
    ["unknown default", (c) => { c.default_key = "zz"; }],
    ["unsorted", (c) => { [c.denominations[0], c.denominations[1]] = [c.denominations[1], c.denominations[0]]; }],
    ["tied values", (c) => { c.denominations[2].value = 100; }],
    ["bad color", (c) => { c.denominations[1].color = "gold"; }],
  ];
  it.each(cases)("rejects %s", (_name, mutate) => {
    const cfg = ok();
    mutate(cfg);
    expect(validateCurrency(cfg).length).toBeGreaterThan(0);
  });
});
