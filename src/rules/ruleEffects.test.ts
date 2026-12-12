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

describe("a DM's ruling", () => {
  const advantage = { kind: "d20_mode", mode: "advantage", test: { roll: "any" } };
  const ruling = { rule_id: "e1", label: "DM's ruling", value: null, effects: [advantage], source: "dm" as const, reason: "High ground on the cart", once_for: "m1" };

  // Bug caught: a ruling sourced as a table rule, so the roll cannot tell the player it was the DM's doing.
  it("is sourced to the DM with its reason, and claimable by the member whose roll uses it", () => {
    const { effects } = parseRuleEffects([ruling], { nextRoll: true });
    expect(effects).toEqual([{ effect: advantage, source: { kind: "dm", id: "e1", label: "DM's ruling (High ground on the cart)", once: { member: "m1", effect: "e1" } } }]);
  });

  // Bug caught: a blank reason printing "DM's ruling ()".
  it("has no parentheses without a reason, and no claim when it stays until removed", () => {
    const { effects } = parseRuleEffects([{ ...ruling, reason: null, once_for: null }]);
    expect(effects[0].source).toEqual({ kind: "dm", id: "e1", label: "DM's ruling" });
  });

  // Bug caught: a caller that never claims applying a next-roll ruling, so it would last forever.
  it("is left out unless the caller asks for next-roll rulings", () => {
    expect(parseRuleEffects([ruling]).effects).toEqual([]);
    expect(ruleExtrasOf([ruling])).toEqual({ rules: [], trackers: {} });
    expect(ruleExtrasOf([ruling], { nextRoll: true }).rules).toHaveLength(1);
  });
});
