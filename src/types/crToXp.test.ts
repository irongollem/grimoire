import { describe, expect, it } from "vitest";
import { crToXp } from "./encounter.types";

describe("crToXp", () => {
  it("counts a library creature whose CR is stored as a decimal", () => {
    expect([crToXp("0.125"), crToXp("0.25"), crToXp("0.5")]).toEqual([25, 50, 100]);
  });
});
