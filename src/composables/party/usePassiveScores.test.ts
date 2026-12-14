import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope } from "vue";
import type { PartyMember, RuleEffectsRow } from "@/types/party.types";

const worn = vi.hoisted(() => ({ gear: [] as unknown[] }));
vi.mock("@/composables/features/useGrantedClassFeatures", () => ({
  useCampaignGrants: () => ({ ready: { value: true }, grantedFor: () => [] }),
  useMemberGrants: () => ({ granted: { value: [] } }),
}));
vi.mock("@/composables/party/useWornGear", () => ({ useWornGear: () => ({ wornGearFor: () => worn.gear, isReady: { value: true } }) }));

import { useCampaignPassives, useMemberPassives } from "./usePassiveScores";

const bonus = (value: number) => ({ kind: "d20_bonus", test: { roll: "check", skills: ["perception"] }, add: [{ kind: "flat", value }] });
const rule = (value: number, over: Partial<RuleEffectsRow> = {}): RuleEffectsRow =>
  ({ rule_id: "r1", label: "Keen", value: null, effects: [bonus(value)], source: "rule", reason: null, once_for: null, ...over }) as unknown as RuleEffectsRow;

function hero(over: Partial<PartyMember> = {}): PartyMember {
  return {
    id: "pm", ruleset: "2014", conditions: [], class_choices: {}, level: 1, unspent_levels: 0, proficiency_bonus: 2,
    str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10, skill_proficiencies: {}, wildshape_state: null, rule_effects: [], ...over,
  } as unknown as PartyMember;
}

/** The roster's and the one-character reading of the same member: the two must agree. */
function perception(member: PartyMember): [number, number] {
  return effectScope().run(() => [useCampaignPassives().passiveOf(member, "perception"), useMemberPassives(() => member).passive("perception")])!;
}

describe("usePassiveScores", () => {
  beforeEach(() => {
    worn.gear = [];
  });

  // #1439: the passive score left out the rule effects the active roll adds. PHB 2014 "Passive Checks": WIS 14 is +2, the rule +3.
  it("counts a custom rule's bonus to Perception, for a roster and for one character", () => {
    expect(perception(hero({ rule_effects: [rule(3)] }))).toEqual([15, 15]);
  });

  // A DM's ruling for the next roll is used up by that roll; a number on a screen is no roll (#1437 t11).
  it("leaves out a ruling that is for the next roll only", () => {
    expect(perception(hero({ rule_effects: [rule(3, { source: "dm", once_for: "pm" })] }))).toEqual([12, 12]);
  });

  // PHB 2014 "Wild Shape": worn equipment does not function in the form, unless the form can wear it; the app drops it.
  it("drops worn gear's bonus while Wild Shaped", () => {
    worn.gear = [{ slot: "neck", equipped: true, attuned: true, identified: true, item: { id: "eyes", name: "Lantern", item_type: "wondrous", armor: null, mechanics: { passive: [bonus(1)] } } }];
    expect(perception(hero())).toEqual([13, 13]);
    expect(perception(hero({ wildshape_state: { monster_id: "wolf", beast_dex: 16 } as PartyMember["wildshape_state"] }))).toEqual([12, 12]);
  });

  // The edit form scores what is typed, not what is saved, and still carries the saved character's rules.
  it("scores a form's own scores with the saved character's rules", () => {
    const typed = { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10, proficiency_bonus: 2, skill_proficiencies: {} };
    const passive = effectScope().run(() => useMemberPassives(() => hero({ rule_effects: [rule(3)] })).passive("perception", typed));
    expect(passive).toBe(17);
  });
});
