import { describe, expect, it } from "vitest";
import { owedOf, parseOwedWrites } from "./owedWrites";

const spend = (resource: Record<string, unknown>) => ({ memberId: "pm", slots: [], innate: [], resources: [resource] });
const owed = (resource: Record<string, unknown>) => ({ batchId: "b1", spends: [spend(resource)] });

describe("parseOwedWrites resource spends", () => {
  it("reads a spend with its maximum and how it recharges", () => {
    const record = owed({ key: "rage", count: 1, max: 3, rest: "long", short_rest_regain: 1 });
    expect(parseOwedWrites(record)).toEqual(record);
  });

  // Bug caught: a spend with no maximum was settled as it stood, and `use_resource` refused it on every retry so the owed record never cleared.
  it.each([
    ["no maximum", { key: "rage", count: 1, rest: "long" }],
    ["a rest that is neither short nor long", { key: "rage", count: 1, max: 3, rest: "none" }],
    ["the old shape that carried a `fresh` entry", { key: "rage", count: 1, fresh: { current: 3, max: 3, rest: "long" } }],
    ["a regain that is not a count", { key: "rage", count: 1, max: 3, rest: "long", short_rest_regain: 0 }],
  ])("calls a spend with %s malformed", (_name, resource) => {
    expect(parseOwedWrites(owed(resource))).toBe("malformed");
  });

  it("owes nothing when nothing was spent", () => {
    expect(owedOf("b1", [])).toBeNull();
  });
});
