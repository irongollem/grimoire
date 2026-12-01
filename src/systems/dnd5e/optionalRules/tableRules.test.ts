import { describe, expect, it } from "vitest";
import { NO_TABLE_RULES, tableRulesOf } from "./tableRules.ts";

describe("tableRulesOf", () => {
  // Bug caught: no row read as "on", or one rule's row switching the other on.
  it("is off for both with no row, and reads each rule's own row", () => {
    expect(tableRulesOf([])).toEqual(NO_TABLE_RULES);
    expect(tableRulesOf([{ rule_key: "flanking", enabled: true }])).toEqual({ flanking: true, encumbrance: false });
    expect(tableRulesOf([{ rule_key: "encumbrance", enabled: true }, { rule_key: "flanking", enabled: false }])).toEqual({ flanking: false, encumbrance: true });
  });

  it("ignores a rule it does not read", () => {
    expect(tableRulesOf([{ rule_key: "random_initiative", enabled: true }])).toEqual(NO_TABLE_RULES);
  });
});
