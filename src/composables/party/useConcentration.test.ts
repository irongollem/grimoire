import { defineComponent, h as el } from "vue";
import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import type { PartyMember } from "@/types/party.types";

vi.mock("@/composables/party/useCarryBurden", async () => (await import("@/test/optionalRulesFake")).carryBurdenFake());
const h = vi.hoisted(() => ({
  promptRoll: vi.fn(),
  updateMember: vi.fn(),
  features: [] as unknown[],
  settled: vi.fn(() => Promise.resolve()),
  started: vi.fn(),
  gear: [] as unknown[],
}));

/** `useConcentration` set up inside a component, as every caller has it. */
function concentration() {
  let api!: ReturnType<typeof useConcentration>;
  mount(defineComponent({ setup() { api = useConcentration(); return () => el("div"); } }));
  return api;
}

vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: h.promptRoll }) }));
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: h.updateMember }) }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock("@/composables/party/useSpeaker", () => ({ useSeatedSpeaker: () => ({ speakerName: () => "Wren" }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendFlavorMessage: vi.fn(() => Promise.resolve()) }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2014" } }) }));
vi.mock("@/composables/party/useWornGear", async () => {
  const { ref } = await import("vue");
  return { useWornGear: () => ({ wornGearFor: () => h.gear, isReady: ref(true) }) };
});
// One member's grants, read only when a save is rolled: this counts how often the sheet's grants query is started.
vi.mock("@/composables/party/useJackOfAllTrades", () => ({
  useJackOfAllTrades: () => {
    h.started();
    return { features: { value: h.features }, level: { value: 4 }, settled: h.settled };
  },
}));

import { useConcentration } from "./useConcentration";

const caster = (conditions: unknown[] = []) =>
  ({
    id: "pm", name: "Wren", class_choices: {}, str: 10, dex: 10, con: 14, int: 10, wis: 10, cha: 10, proficiency_bonus: 3,
    saving_throw_proficiencies: ["con"], conditions, concentration: { spellName: "Bless" },
  }) as unknown as PartyMember;

beforeEach(() => {
  vi.clearAllMocks();
  h.features = [];
  h.gear = [];
  h.promptRoll.mockResolvedValue({ total: 12 });
});

// A roll reads what the fight's events do to the character from a store, which a test of the roll holds empty.
beforeEach(() => {
  setActivePinia(createPinia());
});

describe("rollConcentrationSave", () => {
  it("rolls the Constitution save as a concentration save, with the sheet's own number", async () => {
    // CON 14 is +2, proficient +3. Bug caught: the save rolled bare, outside the engine.
    await concentration().rollConcentrationSave(caster(), 10);
    expect(h.promptRoll.mock.calls[0][0]).toMatchObject({ counts: { 20: 1 }, modifier: 5, modes: [] });
  });

  it("a feature's advantage on concentration saves reaches the prompt as an undecided mode", async () => {
    // Bug caught: War Caster style advantage never reached the roll, because the save asked only the character's bonus.
    h.features = [{ feature: { id: "wc", name: "War Caster" }, mechanics: { passive: [{ kind: "d20_mode", mode: "advantage", test: { roll: "concentration" } }] } }];
    await concentration().rollConcentrationSave(caster(), 10);
    expect(h.promptRoll.mock.calls[0][0].modes).toEqual(["advantage"]);
  });

  it("scales a level effect by the levels spent on class rows, not member.level, which counts unspent ones", async () => {
    // Bug caught: the level read from member.level (here 9, with unspent levels) instead of the class rows (4).
    h.features = [{ feature: { id: "lv", name: "Scholar" }, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "concentration" }, add: [{ kind: "level", of: "character" }] }] } }];
    await concentration().rollConcentrationSave({ ...caster(), level: 9 } as PartyMember, 10);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(5 + 4);
  });

  it("adds a worn Ring of Protection to the concentration save once", async () => {
    // DMG 2014 ch. 7: +1 to saving throws. CON +2, proficient +3, ring +1. Bug caught: the gear never reaching the save rolled away from the sheet.
    h.gear = [{ slot: "ring", attuned: true, equipped: true, identified: true, item: { id: "r", name: "Ring of Protection", item_type: "ring", armor: null, mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "save" }, add: [{ kind: "flat", value: 1 }], when: { attuned: true } }] } } }];
    await concentration().rollConcentrationSave(caster(), 10);
    expect(h.promptRoll.mock.calls[0][0].modifier).toBe(6);
  });

  it("waits for the granted features before it rolls", async () => {
    // Bug caught: a save scored on the half-loaded features, a total the chat keeps.
    await concentration().rollConcentrationSave(caster(), 10);
    expect(h.settled).toHaveBeenCalled();
    expect(h.settled.mock.invocationCallOrder[0]).toBeLessThan(h.promptRoll.mock.invocationCallOrder[0]);
  });

  it("loads no grants when it is set up, only when a save is rolled", async () => {
    // Bug caught: mounting the HP controls on the player home started a campaign-wide read of classes and features at boot.
    const api = concentration();
    expect(h.started).not.toHaveBeenCalled();
    await api.rollConcentrationSave(caster(), 10);
    expect(h.started).toHaveBeenCalledTimes(1);
  });

  it("asks nothing of a character who is not concentrating", async () => {
    const idle = { ...caster(), concentration: null } as unknown as PartyMember;
    expect(await concentration().rollConcentrationSave(idle, 10)).toBe(true);
    expect(h.promptRoll).not.toHaveBeenCalled();
  });
});

describe("concentrationAfterDamage", () => {
  it("ends concentration without a roll when the damage drops the character", async () => {
    await concentration().concentrationAfterDamage(caster(), 8, 0);
    expect(h.promptRoll).not.toHaveBeenCalled();
    expect(h.updateMember).toHaveBeenCalledWith({ id: "pm", update: { concentration: null } });
  });

  it("asks for the save while the character still stands", async () => {
    await concentration().concentrationAfterDamage(caster(), 8, 3);
    expect(h.promptRoll).toHaveBeenCalled();
  });

  it("caps a 2024 character's DC at 30", async () => {
    await concentration().rollConcentrationSave({ ...caster(), ruleset: "2024" } as PartyMember, 80);
    expect(h.promptRoll.mock.calls[0][0].label).toContain("DC 30");
  });
});

describe("prepareConcentration", () => {
  // Bug caught: casting the same spell again wrote the same concentration, so the database could not tell a new cast and left the
  // first one's target holding the spell beside the second's.
  it("stamps each cast, so casting the same spell again is a new one", async () => {
    const idle = { ...caster(), concentration: null } as unknown as PartyMember;
    const state = await concentration().prepareConcentration(idle, { id: "srd_fly", name: "Fly", level: 3 } as never);
    expect(state?.castAt).toEqual(expect.any(String));
  });
});
