import { describe, expect, it } from "vitest";
import { NO_TABLE_RULES, TABLE_RULE_KEYS, tableRulesOf } from "./tableRules.ts";

describe("tableRulesOf", () => {
  // Bug caught: no row read as "on", or one rule's row switching the other on.
  it("is off for both with no row, and reads each rule's own row", () => {
    expect(tableRulesOf([])).toEqual(NO_TABLE_RULES);
    expect(tableRulesOf([{ rule_key: "flanking", enabled: true }])).toEqual({ ...NO_TABLE_RULES, flanking: true });
    expect(tableRulesOf([{ rule_key: "encumbrance", enabled: true }, { rule_key: "flanking", enabled: false }])).toEqual({ ...NO_TABLE_RULES, encumbrance: true });
  });

  // Bug caught: a new rule's row read from another rule's key, or left out of the keys a loader selects.
  it("reads each of the fight rules from its own row, and selects them all", () => {
    for (const key of ["massive_damage", "morale", "lingering_injuries"] as const) {
      expect(tableRulesOf([{ rule_key: key, enabled: true }])).toEqual({ ...NO_TABLE_RULES, [key]: true });
      expect(TABLE_RULE_KEYS).toContain(key);
    }
  });

  it("ignores a rule it does not read", () => {
    expect(tableRulesOf([{ rule_key: "random_initiative", enabled: true }])).toEqual(NO_TABLE_RULES);
  });
});
