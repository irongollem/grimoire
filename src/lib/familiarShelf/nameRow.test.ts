import { describe, expect, it, vi } from "vitest";
import { shelfRows } from "./shelf";

const names = (canAskInWords: boolean, openNames = vi.fn()) =>
  shelfRows({ canAskInWords, offers: () => true, openGenerator: vi.fn(), openNames, openRoller: vi.fn(), openWeather: vi.fn(), openAdvisor: vi.fn() }).filter((r) => r.id === "names");

describe("the Names row", () => {
  // Bug caught: the row gated on words like the AI rows, so a No AI campaign had no way to a Name card; or marked AI.
  it.each([true, false])("is offered, unmarked as AI, when words are %s", (words) => {
    const rows = names(words);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ group: "make", ai: false });
  });

  // Bug caught: Names pressed and opening nothing.
  it("opens the Name card when pressed", () => {
    const openNames = vi.fn();
    names(false, openNames)[0].open();
    expect(openNames).toHaveBeenCalledOnce();
  });

  // Bug caught: Names sorted after the generators; design frame 01 leads Make with it.
  it("leads Make", () => {
    const rows = shelfRows({ canAskInWords: true, offers: () => true, openGenerator: vi.fn(), openNames: vi.fn(), openRoller: vi.fn(), openWeather: vi.fn(), openAdvisor: vi.fn() });
    expect(rows[0].id).toBe("names");
  });
});
