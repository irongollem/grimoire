import { describe, expect, it, vi } from "vitest";
import { ASK_GENERATORS, askGenerator } from "@edge-shared/agent/askContract";
import { shelfRows } from "./shelf";

const rows = (stats: boolean) => shelfRows({ canAskInWords: true, offers: () => stats, openGenerator: vi.fn(), openNames: vi.fn(), openRoller: vi.fn(), openWeather: vi.fn(), openAdvisor: vi.fn() }).filter((r) => r.ai).map((r) => r.id);

describe("shelfRows", () => {
  // Bug caught: a generator that fills an existing record, needs a target or works in its own screen offered from
  // nothing, where its card could only fail.
  it("offers only what can be made from nothing", () => {
    const offered = rows(true).map((id) => askGenerator(id)!);
    expect(offered.filter((g) => g.ending === "fill" || g.ending === "screen" || g.target)).toEqual([]);
    // NPC, Tavern, Shop, Hoard and Wilderness are the analog rows', not a second AI one.
    const analog = ["npc", "tavern", "shop", "hoard", "wilderness"];
    expect(offered.length).toBe(ASK_GENERATORS.filter((g) => (g.ending === "record" || g.ending === "review") && !g.target && !analog.includes(g.id)).length);
  });

  // Bug caught: 5e generators offered in a campaign whose system has no stat blocks.
  it("fences the 5e generators where the system has no stat blocks", () => {
    expect(rows(false).filter((id) => askGenerator(id)!.fiveE)).toEqual([]);
  });
});
