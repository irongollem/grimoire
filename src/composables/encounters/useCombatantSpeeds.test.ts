import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { WornGear } from "@/rules/armorClass";
import type { Monster } from "@/types/monster.types";
import type { PartyMember } from "@/types/party.types";
import type { RunCombatant } from "@/types/encounter.types";

vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
const h = vi.hoisted(() => ({ grantsReady: true, gear: [] as unknown[] }));
vi.mock("@/composables/features/useGrantedClassFeatures", async () => {
  const { ref: r } = await import("vue");
  return { useCampaignGrants: () => ({ ready: { get value() { return h.grantsReady; } }, grantedFor: () => [], settled: () => Promise.resolve() }), useMemberGrants: () => ({ granted: r([]) }) };
});
vi.mock("@/composables/party/useWornGear", async () => {
  const { ref: r } = await import("vue");
  return { useWornGear: () => ({ wornGearFor: () => h.gear, isReady: r(true) }) };
});
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));

import { useCombatantSpeeds } from "./useCombatantSpeeds";

// A 30 ft walker with 10 Strength in plate, which asks for 15: its speed drops by 10 ft.
const plate = { slot: "body", attuned: false, equipped: true, identified: true, item: { id: "plate", name: "Plate", item_type: "armor", mechanics: {}, armor: { kind: "body", category: "heavy", base: 18, dex: "none", strength: 15 } } } as unknown as WornGear;
const pm = { id: "pm", speed: 30, class_choices: {}, level: 5, unspent_levels: 0, proficiency_bonus: 3, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, origin_grants: { species: null, background: null } } as unknown as PartyMember;
const wolf = { id: "wolf", stat_block: { speed: "40 ft.", str: 12, dex: 15, con: 12 } } as unknown as Monster;
const pc = (over: Partial<RunCombatant> = {}) => ({ instance_id: "pc", type: "player", party_member_id: "pm", conditions: [], ...over }) as RunCombatant;
const WOLF_FORM = { monster_id: "wolf", beast_name: "Wolf", beast_image_url: null, beast_hp: 11, beast_max_hp: 11, beast_ac: "13", beast_dex: 15 };

function speeds() {
  return useCombatantSpeeds({ members: () => [pm], monsters: () => [wolf], npcs: () => [] });
}

describe("useCombatantSpeeds", () => {
  beforeEach(() => {
    h.grantsReady = true;
    h.gear = [plate];
  });

  // Bug: heavy armor's penalty never reached the move counter of a weak character.
  it("slows a character whose worn armor asks for more Strength than it has", () => {
    expect(speeds().walkingFeetOf(pc())).toBe(20);
  });

  // Bug: the beast form was slowed by the druid's plate, though a form wears nothing.
  it("leaves the druid's gear out while it is shaped, and walks at the form's speed", () => {
    expect(speeds().walkingFeetOf(pc({ wildshape: WOLF_FORM }))).toBe(40);
  });

  // Bug: a speed worked out before the features loaded was cached as the answer; until they do, the base and the conditions say it.
  it("until the grants have loaded the sheet's base and conditions are the answer", () => {
    h.grantsReady = false;
    expect(speeds().walkingFeetOf(pc())).toBe(30);
    expect(speeds().walkingFeetOf(pc({ conditions: [{ name: "Grappled" }] }))).toBe(0);
  });

  it("answers null for a combatant nothing names a speed for", () => {
    expect(speeds().walkingFeetOf(pc({ party_member_id: "gone" }))).toBeNull();
  });
});
