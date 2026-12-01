import { describe, expect, it } from "vitest";
import { HIDDEN_RULE_LABEL, parseRuleEffects, ruleExtrasOf } from "./ruleEffects";

const disadvantage = { kind: "d20_mode", mode: "disadvantage", test: { roll: "check" } };

describe("parseRuleEffects", () => {
  // Bug caught: a rule's effects attributed to no one, so a roll could not say why it was at disadvantage.
  it("sources each effect to its rule and its label", () => {
    const { effects } = parseRuleEffects([{ rule_id: "r1", label: "Cold: Frozen", value: 3, effects: [disadvantage] }]);
    expect(effects).toEqual([{ effect: disadvantage, source: { kind: "rule", id: "r1", label: "Cold: Frozen" } }]);
  });

  // Bug caught: a hidden rule named to the player, or left with a null label that crashed the roll prompt.
  it("names a rule the DM keeps hidden without telling what it is", () => {
    const { effects } = parseRuleEffects([{ rule_id: "r1", label: null, value: null, effects: [disadvantage] }]);
    expect(effects[0].source.label).toBe(HIDDEN_RULE_LABEL);
  });

  // Bug caught: one malformed effect in a DM's JSON threw, and every roll of every character at the table failed with it.
  it("drops an effect that does not parse and keeps the rest, never throwing", () => {
    const rows = [{ rule_id: "r1", label: "A", value: null, effects: [{ kind: "nonsense" }, disadvantage] }, { rule_id: "r2", label: "B", value: null, effects: "garbage" }];
    expect(parseRuleEffects(rows).effects.map((s) => s.source.id)).toEqual(["r1"]);
  });

  it("reads each tracker's value by its rule and leaves out a value that is not known", () => {
    const { trackers } = parseRuleEffects([{ rule_id: "r1", label: "A", value: 0, effects: [] }, { rule_id: "r2", label: "B", value: null, effects: [] }]);
    expect(trackers).toEqual({ r1: 0 });
  });
});

describe("ruleExtrasOf", () => {
  it("is nothing for a character with no rules acting, and for a read cached before the field existed", () => {
    expect(ruleExtrasOf([])).toEqual({});
    expect(ruleExtrasOf(undefined)).toEqual({});
  });
});
