import { effectScope, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/composables/party/useHpMax", async () => { const kit = await import("@/test/hpMaxFake"); return kit.hpMaxFake({ features: [kit.TOUGHNESS] }); });
vi.mock("@/composables/monsters/usePlayerMonstersByIds", () => ({ usePlayerMonstersByIds: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/party/useJackOfAllTrades", () => ({ useJackOfAllTrades: () => ({ jack: { value: { mode: "none", features: [] } } }) }));
vi.mock("@/composables/party/useCharacterRolls", () => ({ useCharacterD20: () => ({ rolls: { creature: () => ({ conditions: [] }) } }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: ref("2014") }) }));
vi.mock("@/composables/party/useArmorClass", () => ({ useMemberArmorClass: () => ({ ac: { value: 15 } }) }));

vi.mock("@/composables/party/usePassiveScores", () => ({ useMemberPassives: () => ({ passive: () => 10 }) }));

import { useMemberVitals } from "./useMemberVitals";

const character = (over: Partial<PartyMember> = {}): PartyMember =>
  ({
    id: "pm", dex: 10, str: 10, con: 10, int: 10, wis: 10, cha: 10, initiative_bonus: 0, speed: 30, current_hp: 20, max_hp: 40, temp_hp: 0,
    wildshape_state: null, skill_proficiencies: {}, proficiency_bonus: 2, origin_grants: { species: null, background: null }, conditions: [], ...over,
  }) as unknown as PartyMember;

const vitals = (m: PartyMember) => effectScope().run(() => useMemberVitals(() => m))!;

describe("useMemberVitals hit points", () => {
  // Bug: the Hearth printed the stored hit dice number (40), so Dwarven Toughness never showed.
  it("reads the maximum the rules give, with the parts in the tooltip", () => {
    expect(vitals(character()).hp.value).toMatchObject({ current: 20, max: 45, tip: "45 (hit dice 40, Dwarven Toughness +5)" });
  });

  // Bug: "45 / 22": the row's current hit points shown above a maximum 2014 Exhaustion 4 had halved.
  it("never shows current hit points above the maximum", () => {
    expect(vitals(character({ current_hp: 45, conditions: [{ name: "Exhaustion", level: 4 }] } as Partial<PartyMember>)).hp.value).toMatchObject({ current: 22, max: 22 });
  });

  // Bug: a form's own pool wore the character's composed tooltip.
  it("keeps a 2014 form's pool as it is", () => {
    const shaped = character({ wildshape_state: { monster_id: "wolf", beast_name: "Wolf", beast_ac: "13", beast_hp: 9, beast_max_hp: 11, beast_image_url: null, beast_dex: 16 } } as Partial<PartyMember>);
    expect(vitals(shaped).hp.value).toMatchObject({ current: 9, max: 11, tip: "" });
  });
});
