import { describe, expect, it } from "vitest";
import { getOptionalRule } from "@/rules/optionalRules";
import { upgradeRuleKey } from "./legacyRuleKeys";

describe("upgradeRuleKey", () => {
  // Bug caught: a backup from before the rename restored the rule under a key nothing reads, switching it off.
  it("restores the old alternative class features key under the one the registry reads", () => {
    const row = upgradeRuleKey({ rule_key: "tashas_optional_features", enabled: true });
    expect(row).toEqual({ rule_key: "alternative_class_features", enabled: true });
    expect(getOptionalRule(String(row.rule_key))).toBeDefined();
  });

  it("leaves every other rule as it is", () => {
    const row = { rule_key: "feats_2014", enabled: false };
    expect(upgradeRuleKey(row)).toBe(row);
  });
});
