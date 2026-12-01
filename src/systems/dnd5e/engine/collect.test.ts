import { describe, expect, it } from "vitest";
import { collectEffects } from "./collect.ts";
import type { PassiveEffect, Sourced } from "./effects.types.ts";
import { has, resolveAc, resolveAttacksPerAction, resolveCarrySize, resolveCritRange, resolveDefenses, resolveOffhandAbilityDamage, resolveSenses } from "./resolve.ts";
import type { EngineSubject } from "./subject.types.ts";

const withFeatures = (passives: Array<[string, PassiveEffect[]]>, over: Partial<EngineSubject> = {}): EngineSubject => ({
  level: 5,
  proficiencyBonus: 3,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  conditions: [],
  features: passives.map(([id, passive]) => ({ feature: { id, name: `Feature ${id}` }, mechanics: { passive } })),
  armor: "none",
  shield: null,
  toggles: [],
  speeds: { walk: 30 },
  senses: {},
  size: "medium",
  ...over,
});
const ctx = { ruleset: "2024" } as const;

describe("collectEffects", () => {
  // Bug: a feature's effects lost their source, so the roll prompt could not say why.
  it("sources each feature effect to its feature and each condition effect to its condition", () => {
    const subject = withFeatures([["cunning", [{ kind: "sense", sense: "darkvision", feet: 60 }]]], { conditions: [{ name: "Poisoned" }] });
    const found = collectEffects(subject, ctx);
    expect(found.find((s) => s.effect.kind === "sense")?.source).toEqual({ kind: "feature", id: "cunning", label: "Feature cunning" });
    expect(found.find((s) => s.effect.kind === "d20_mode")?.source).toEqual({ kind: "condition", id: "poisoned", label: "Poisoned" });
  });

  it("includes the caller's `extra` effects (an item, a custom rule, an encounter event) unchanged", () => {
    const extra: Sourced[] = [{ effect: { kind: "ac_bonus", add: [{ kind: "flat", value: 1 }] }, source: { kind: "event", id: "storm", label: "Storm" } }];
    expect(collectEffects(withFeatures([], { extra }), ctx)).toEqual(extra);
  });

  // Bug: the granting class level was lost on the way, so a multiclass character's by-level effects read the total level.
  it("carries the granting class level on the source of a feature's effects", () => {
    const subject = withFeatures([["ef", [{ kind: "attacks_per_action", count: { "5": 2, "11": 3 } }]]]);
    const withLevel = { ...subject, features: subject.features.map((f) => ({ ...f, classLevel: 5 })) };
    expect(collectEffects(withLevel, ctx)[0]?.source.classLevel).toBe(5);
    expect(resolveAttacksPerAction({ ...withLevel, level: 11 }, ctx).value).toBe(2);
  });

  it("is empty for a creature with nothing", () => {
    expect(collectEffects(withFeatures([]), ctx)).toEqual([]);
  });
});

describe("resolvers over features", () => {
  it("Powerful Build as data: a feature that counts the carrier one size larger", () => {
    expect(resolveCarrySize(withFeatures([["pb", [{ kind: "size", purpose: "carry", steps: 1 }]]]), ctx).value).toBe("large");
    expect(resolveCarrySize(withFeatures([]), ctx).value).toBe("medium");
  });

  it("senses, extra attacks, crit range and defenses read from the held features", () => {
    const s = withFeatures([
      ["a", [{ kind: "sense", sense: "darkvision", feet: 60 }, { kind: "attacks_per_action", count: { "1": 2 } }, { kind: "crit_range", from: 19 }]],
      ["b", [{ kind: "defense", level: "resistance", damage_types: ["poison"] }]],
    ]);
    expect(resolveSenses(s, ctx).value).toEqual({ darkvision: 60 });
    expect(resolveAttacksPerAction(s, ctx).value).toBe(2);
    expect(resolveCritRange(s, ctx).value).toBe(19);
    expect(resolveDefenses(s, ctx).value.damage.map((g) => [g.level, g.damage_types])).toEqual([["resistance", ["poison"]]]);
  });

  // RULE Two-Weapon Fighting (SRD 5.1): the style adds the ability modifier to the second attack's damage. Bug caught: the resolver true for a character that holds no such effect,
  // so every two-weapon fighter added its modifier; or false for one that does, so the style did nothing.
  it("offhand ability damage is true only while a held feature says so, and names it", () => {
    const held = withFeatures([["twf", [{ kind: "offhand_damage" }]]]);
    expect(resolveOffhandAbilityDamage(held, ctx)).toMatchObject({ value: true, reasons: [{ source: { id: "twf" } }] });
    expect(resolveOffhandAbilityDamage(withFeatures([["other", [{ kind: "crit_range", from: 19 }]]]), ctx).value).toBe(false);
  });

  // Bug: the disguise stayed tied to a species name; it is a thing a feature, spell or item switches on.
  it("has(disguise) is true only while something holds the unlock, and names what", () => {
    const held = withFeatures([["changeling", [{ kind: "unlocks", system: "disguise" }]]]);
    expect(has("disguise", held, ctx).value).toBe(true);
    expect(has("disguise", held, ctx).reasons.map((r) => r.source.id)).toEqual(["changeling"]);
    expect(has("disguise", withFeatures([]), ctx).value).toBe(false);
  });

  // Bug: an `against` effect (what a Blinded target gives attackers) was applied to the bearer's own number.
  it("an effect marked `against` is not the bearer's own", () => {
    const s = withFeatures([["f", [{ kind: "ac_bonus", add: [{ kind: "flat", value: 5 }], side: "against" }]]]);
    expect(resolveAc(s, ctx).value).toBe(10);
    expect(resolveAc(withFeatures([["f", [{ kind: "ac_bonus", add: [{ kind: "flat", value: 5 }] }]]]), ctx).value).toBe(15);
  });
});
