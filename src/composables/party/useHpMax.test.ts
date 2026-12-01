import { effectScope, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";

const h = vi.hoisted(() => ({ ready: true, gearReady: true, granted: [] as unknown[] }));
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({
  useCampaignGrants: () => ({ ready: { get value() { return h.ready; } }, grantedFor: () => (h.ready ? h.granted : []), settled: async () => {} }),
  useMemberGrants: () => ({ granted: { get value() { return h.ready ? h.granted : undefined; } }, settled: async () => {} }),
}));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => [], isReady: { get value() { return h.gearReady; } } }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));

import { useCombatantHpMax, useHpMax, useMemberHpMax } from "./useHpMax";

const toughness = {
  feature: { id: "dwarven-toughness", name: "Dwarven Toughness" },
  mechanics: { passive: [{ kind: "hp_max", add: [{ kind: "level", of: "character", per: 1 }] }] },
  grant: { kind: "species", speciesName: "Dwarf" },
  scalingValue: null,
} as unknown as GrantedFeature;

const member = (over: Partial<PartyMember> = {}): PartyMember =>
  ({
    id: "pm", level: 5, unspent_levels: 0, proficiency_bonus: 3, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
    class_choices: {}, max_hp: 40, current_hp: 45, temp_hp: 0, conditions: [], ...over,
  }) as unknown as PartyMember;

const inScope = <T,>(make: () => T): T => effectScope().run(make)!;

beforeEach(() => {
  h.ready = true;
  h.gearReady = true;
  h.granted = [toughness];
});

describe("useHpMax", () => {
  // Bug: every party screen printed the stored number, so Dwarven Toughness was missing everywhere.
  it("adds what the member's features give to the stored number", () => {
    const { hpFor } = inScope(useHpMax);
    expect(hpFor(member())).toMatchObject({ max: 45, current: 45 });
  });

  // Bug: a roster row counted the member's own conditions where the combatant's own were meant (a fight's Exhaustion is the fight's).
  it("counts the conditions it is handed instead of the member's own", () => {
    const { hpFor } = inScope(useHpMax);
    const exhausted = member({ conditions: [{ name: "Exhaustion", level: 4 }] });
    expect(hpFor(exhausted).max).toBe(22);
    expect(hpFor(exhausted, []).max).toBe(45);
  });

  // Bug: "40 / 22" on the strip: the hit points shown were the row's, above the maximum the rules leave.
  it("never shows current hit points above the maximum", () => {
    const { hpFor } = inScope(useHpMax);
    expect(hpFor(member({ current_hp: 45, conditions: [{ name: "Exhaustion", level: 4 }] })).current).toBe(22);
  });

  // Bug: a screen still loading its features cut the character's hit points to the stored maximum, then jumped back.
  it("shows the row's own hit points until the features are known", () => {
    h.ready = false;
    const { hpFor } = inScope(useHpMax);
    expect(hpFor(member())).toMatchObject({ max: 40, current: 45 });
  });
});

describe("useMemberHpMax", () => {
  it("is the same answer for one character, and takes the conditions it will have", () => {
    const { hp, hpWith } = inScope(() => useMemberHpMax(() => member({ conditions: [{ name: "Exhaustion", level: 4 }] })));
    expect(hp.value).toMatchObject({ max: 22, current: 22 });
    expect(hpWith([{ name: "Exhaustion", level: 3 }]).max).toBe(45);
  });
});

// A write made from a half-loaded maximum saved the stored hit dice number over the real hit points. Gear counts too: an
// Amulet of Health raises the maximum, so features alone do not make it known.
describe("whether the maximum can be written against", () => {
  it.each([
    { features: false, gear: true },
    { features: true, gear: false },
  ])("is no while features=$features and gear=$gear", ({ features, gear }) => {
    h.ready = features;
    h.gearReady = gear;
    expect(inScope(() => useMemberHpMax(() => member())).hp.value.known).toBe(false);
    expect(inScope(useHpMax).hpFor(member()).known).toBe(false);
  });

  it("is yes once both are loaded", async () => {
    await expect(inScope(() => useMemberHpMax(() => member())).readyToWrite()).resolves.toBe(true);
    await expect(inScope(useHpMax).readyToWrite()).resolves.toBe(true);
  });
});

describe("useCombatantHpMax", () => {
  // Bug: the fight added the features to a maximum it was seeded with, or ignored the combatant's own Exhaustion.
  it("puts only the combatant's conditions on the number it was seeded with", () => {
    const { maxOf, hpOf } = inScope(useCombatantHpMax);
    expect(maxOf({ max_hp: 45, conditions: [] })).toBe(45);
    expect(hpOf({ hp: 40, max_hp: 45, conditions: [{ name: "Exhaustion", level: 4 }] })).toEqual({ hp: 22, max: 22 });
  });
});
