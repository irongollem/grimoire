import { describe, expect, it } from "vitest";
import { OTHERS_NAMES } from "@/test/othersNames";
import { getOptionalRule, listOptionalRules } from "./optionalRules";

describe("crafting_ai_invention", () => {
  const rule = getOptionalRule("crafting_ai_invention");

  it("is a DM rule that is on by default", () => {
    expect(rule?.dmOnly).toBe(true);
    expect(rule?.defaultEnabled).toBe(true);
  });

  it("exposes the value multiple the server reads, defaulting to 2", () => {
    const field = rule?.config?.find((f) => f.key === "value_multiple");
    expect(field).toMatchObject({ type: "number", default: 2, min: 1, max: 5 });
  });
});

describe("the registry's wording", () => {
  // Bug caught: a rule that named the book its idea comes from ("Tasha's Optional Class Features"), against #1296's authoring rule.
  it("names no other publisher's books, characters or places", () => {
    for (const rule of listOptionalRules()) {
      expect(`${rule.key} ${rule.name} ${rule.summary} ${rule.description}`, rule.key).not.toMatch(OTHERS_NAMES);
    }
  });
});
