import { describe, expect, it } from "vitest";
import { upgradeTrackerStateRows } from "./legacyTrackerState";

describe("upgradeTrackerStateRows", () => {
  // Bug: the insert named a column that no longer exists, so a whole older backup failed to restore.
  it("drops the retired rule_key column from a row that has a rule_id", () => {
    const [row] = upgradeTrackerStateRows([{ id: "t1", rule_id: "r1", rule_key: "x", value: 3 }]);
    expect(row).toEqual({ id: "t1", rule_id: "r1", value: 3 });
    expect(Object.keys(row)).not.toContain("rule_key");
  });

  // Bug: a row with no rule_id was inserted and refused by the not-null column, failing the restore.
  it("leaves out a row that belonged to a built-in rule, which has no rule_id", () => {
    expect(upgradeTrackerStateRows([{ id: "t1", rule_id: null, rule_key: "x", value: 3 }, { id: "t2", rule_id: "r1", value: 1 }])).toEqual([{ id: "t2", rule_id: "r1", value: 1 }]);
  });
});
