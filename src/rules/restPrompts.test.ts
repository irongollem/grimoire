import { describe, expect, it } from "vitest";
import { d20Subject } from "./d20";
import { ruleExtrasOf } from "./ruleEffects";
import { restPrompts } from "./restPrompts";

const save = (trigger: string, extra: Record<string, unknown> = {}) => ({ kind: "prompt_save", trigger, ability: "con", on_fail: [], dc: [{ kind: "flat", value: 10 }, { kind: "tracker" }], ...extra });
const subjectOf = (effects: unknown[], value = 3) => d20Subject({ conditions: [], proficiencyBonus: 2, ...ruleExtrasOf([{ rule_id: "r1", label: "Cold: Frozen", value, effects }]) });

describe("restPrompts", () => {
  // Bug caught: the DC counted only the flat base, so a tracker that rises never made the save harder.
  it("sums the amounts of the DC, a tracker reading its own rule's value", () => {
    const [prompt] = restPrompts(subjectOf([save("long_rest")], 3), "long", "2014");
    expect(prompt).toMatchObject({ ability: "con", dc: 13, from: "Cold: Frozen" });
    expect(restPrompts(subjectOf([save("long_rest")], 5), "long", "2014")[0].dc).toBe(15);
  });

  // Bug caught: a long rest also fired the short rest's saves, asking twice for one rule.
  it("asks only for the saves of the rest that was taken", () => {
    const subject = subjectOf([save("long_rest"), save("short_rest", { ability: "wis" })]);
    expect(restPrompts(subject, "long", "2014").map((p) => p.ability)).toEqual(["con"]);
    expect(restPrompts(subject, "short", "2014").map((p) => p.ability)).toEqual(["wis"]);
    expect(restPrompts(subjectOf([save("turn_start")]), "long", "2014")).toEqual([]);
  });

  // Bug caught: a failure's consequences applied silently instead of being told.
  it("tells what a failure does and applies nothing", () => {
    const onFail = [{ kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: -10 }] }];
    expect(restPrompts(subjectOf([save("long_rest", { on_fail: onFail })]), "long", "2014")[0].onFail).toEqual(onFail);
  });

  it("is nothing for a character whose rules ask for no save", () => {
    expect(restPrompts(subjectOf([{ kind: "note", text: "Cold" }]), "long", "2014")).toEqual([]);
  });
});
