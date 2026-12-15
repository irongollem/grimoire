import { describe, expect, it, vi } from "vitest";
import { shelfRows, type ShelfContext } from "./shelf";

const context = (canAskInWords: boolean, over: Partial<ShelfContext> = {}): ShelfContext => ({
  canAskInWords,
  offers: () => true,
  openGenerator: vi.fn(),
  openNames: vi.fn(),
  openRoller: vi.fn(),
  openWeather: vi.fn(),
  ...over,
});
const make = (c: ShelfContext) => shelfRows(c).filter((r) => r.group === "make");

describe("the analog Make rows", () => {
  // Bug caught: an analog row gated on words like the AI rows (No AI left with only Names), or marked AI, or out of the design's order.
  it.each([false, true])("lead Make in the design's order, unmarked, when words are %s", (words) => {
    const analog = make(context(words)).slice(0, 5);
    expect(analog.map((r) => r.id)).toEqual(["names", "npc", "rumour", "trinket", "weather"]);
    expect(analog.map((r) => r.ai)).toEqual([false, false, false, false, false]);
  });

  // Bug caught: the AI catalogue's NPC row kept beside the analog one, two NPC rows at Everything.
  it("has one NPC row, at every stop", () => {
    for (const words of [false, true]) expect(make(context(words)).filter((r) => r.id === "npc")).toHaveLength(1);
  });

  // Bug caught: AI rows offered at No AI / Smart search only.
  it("adds the AI-marked rows after the analog ones only where words are", () => {
    expect(make(context(false)).map((r) => r.id)).toEqual(["names", "npc", "rumour", "trinket", "weather"]);
    const everything = make(context(true));
    expect(everything.slice(5).length).toBeGreaterThan(0);
    expect(everything.slice(5).every((r) => r.ai)).toBe(true);
    expect(everything.slice(5).map((r) => r.id)).toContain("monster");
  });

  // Bug caught: each row wired to the wrong opener (Rumour opening the Trinket roller, NPC opening nothing).
  it("each opens its own card", () => {
    const openGenerator = vi.fn();
    const openRoller = vi.fn();
    const openWeather = vi.fn();
    const rows = make(context(false, { openGenerator, openRoller, openWeather }));
    for (const id of ["npc", "rumour", "trinket", "weather"]) rows.find((r) => r.id === id)!.open();
    expect(openGenerator).toHaveBeenCalledExactlyOnceWith("npc");
    expect(openRoller.mock.calls).toEqual([["rumour"], ["trinket"]]);
    expect(openWeather).toHaveBeenCalledOnce();
  });
});
