import { describe, expect, it, vi } from "vitest";
import type { GameFeature } from "@/systems/registry";
import { shelfRows, type ShelfContext } from "./shelf";

const context = (offers: (f: GameFeature) => boolean, over: Partial<ShelfContext> = {}): ShelfContext => ({
  canAskInWords: false,
  offers,
  openGenerator: vi.fn(),
  openNames: vi.fn(),
  openRoller: vi.fn(),
  openWeather: vi.fn(),
  openAdvisor: vi.fn(),
  ...over,
});
const advise = (c: ShelfContext) => shelfRows(c).filter((r) => r.group === "advise");

describe("the Advise group", () => {
  // Bug caught: an advisor gated on words (No AI left with an empty Advise group), marked AI, or out of the design's order.
  it.each([false, true])("lists the five advisors in the design's order, unmarked, when words are %s", (words) => {
    const rows = advise(context(() => true, { canAskInWords: words }));
    expect(rows.map((r) => r.label)).toEqual(["Spell level", "Monster CR", "Encounter difficulty", "Item price", "Treasure budget"]);
    expect(rows.every((r) => !r.ai)).toBe(true);
  });

  // Bug caught: every advisor drawn for a game system that is not 5e, or gated on the wrong feature.
  it("draws each advisor only where its feature is offered", () => {
    const only = (feature: GameFeature) => advise(context((f) => f === feature)).map((r) => r.label);
    expect(only("spellbook")).toEqual(["Spell level"]);
    expect(only("bestiary")).toEqual(["Monster CR"]);
    expect(only("encounters")).toEqual(["Encounter difficulty"]);
    expect(only("item-vault")).toEqual(["Item price"]);
    expect(only("stat-blocks")).toEqual(["Treasure budget"]);
    expect(advise(context(() => false))).toEqual([]);
  });

  // Bug caught: a row that opens a different advisor, or none.
  it("opens its own advisor", () => {
    const openAdvisor = vi.fn();
    for (const row of advise(context(() => true, { openAdvisor }))) row.open();
    expect(openAdvisor.mock.calls.map((c) => c[0])).toEqual(["spell-level", "monster-cr", "encounter-difficulty", "item-price", "treasure-budget"]);
  });
});
