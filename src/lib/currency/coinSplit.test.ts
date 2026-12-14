import { describe, expect, it } from "vitest";
import { splitEvenly } from "./coinSplit";

describe("splitEvenly", () => {
  // Fails if the remainder is rounded into a share or dropped: 125 gp over six is 20 each with 5 over.
  it("125 gp over 6 heroes is 20 each, 5 left with the DM", () => {
    expect(splitEvenly({ gp: 125 }, 6)).toEqual({ each: { gp: 20 }, left: { gp: 5 } });
  });

  // Fails if the split rounds up or to nearest: 10 / 3 is 3.33, a hero must not get 4.
  it("10 gp over 3 heroes is 3 each, 1 left", () => {
    expect(splitEvenly({ gp: 10 }, 3)).toEqual({ each: { gp: 3 }, left: { gp: 1 } });
  });

  // Fails if denominations are pooled into one value: each coin kind divides on its own.
  it("floors each coin on its own and omits zero entries", () => {
    expect(splitEvenly({ gp: 4, sp: 7 }, 4)).toEqual({ each: { gp: 1, sp: 1 }, left: { sp: 3 } });
    expect(splitEvenly({ gp: 2 }, 4)).toEqual({ each: {}, left: { gp: 2 } });
  });

  // Fails if the guard is gone: dividing by zero heroes would yield Infinity coins.
  it.each([0, -1, 1.5])("refuses to split among %s heroes", (n) => {
    expect(() => splitEvenly({ gp: 5 }, n)).toThrow();
  });
});
