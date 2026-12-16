import { describe, expect, it, vi } from "vitest";
import { shelfRows, type ShelfContext } from "./shelf";

const context = (canAskInWords: boolean, over: Partial<ShelfContext> = {}): ShelfContext => ({
  canAskInWords,
  offers: () => true,
  openGenerator: vi.fn(),
  openNames: vi.fn(),
  openRoller: vi.fn(),
  openWeather: vi.fn(),
  openAdvisor: vi.fn(),
  ...over,
});
const make = (c: ShelfContext) => shelfRows(c).filter((r) => r.group === "make");

describe("the analog Make rows", () => {
  // Bug caught: an analog row gated on words like the AI rows (No AI left with only Names), or marked AI, or out of the design's order.
  it.each([false, true])("lead Make in the design's order, unmarked, when words are %s", (words) => {
    const analog = make(context(words)).slice(0, 9);
    expect(analog.map((r) => r.id)).toEqual(["names", "npc", "tavern", "shop", "hoard", "rumour", "trinket", "weather", "wilderness"]);
    expect(analog.map((r) => r.ai)).toEqual(Array(9).fill(false));
  });

  // Bug caught: the AI catalogue listing NPC, Tavern, Shop, Hoard or Wilderness beside the analog row, two rows at Everything.
  it("has one row of each analog generator, at every stop", () => {
    for (const words of [false, true]) {
      for (const id of ["npc", "tavern", "shop", "hoard", "wilderness"]) expect(make(context(words)).filter((r) => r.id === id)).toHaveLength(1);
    }
  });

  // Bug caught: Hoard and the encounter drawn in a campaign whose system has no stat blocks, where their cards could only fail.
  it("leaves Hoard and Wilderness encounter out where the system has no stat blocks", () => {
    const ids = make(context(false, { offers: () => false })).map((r) => r.id);
    expect(ids).toEqual(["names", "npc", "tavern", "shop", "rumour", "trinket", "weather"]);
  });

  // Bug caught: AI rows offered at No AI / Smart search only.
  it("adds the AI-marked rows after the analog ones only where words are", () => {
    expect(make(context(false)).map((r) => r.id)).toEqual(["names", "npc", "tavern", "shop", "hoard", "rumour", "trinket", "weather", "wilderness"]);
    const everything = make(context(true));
    expect(everything.slice(9).length).toBeGreaterThan(0);
    expect(everything.slice(9).every((r) => r.ai)).toBe(true);
    expect(everything.slice(9).map((r) => r.id)).toContain("monster");
  });

  // Bug caught: each row wired to the wrong opener (Rumour opening the Trinket roller, NPC opening nothing).
  it("each opens its own card", () => {
    const openGenerator = vi.fn();
    const openRoller = vi.fn();
    const openWeather = vi.fn();
    const rows = make(context(false, { openGenerator, openRoller, openWeather }));
    for (const id of ["npc", "tavern", "shop", "hoard", "wilderness", "rumour", "trinket", "weather"]) rows.find((r) => r.id === id)!.open();
    expect(openGenerator.mock.calls).toEqual([["npc"], ["tavern"], ["shop"], ["hoard"], ["wilderness"]]);
    expect(openRoller.mock.calls).toEqual([["rumour"], ["trinket"]]);
    expect(openWeather).toHaveBeenCalledOnce();
  });
});
