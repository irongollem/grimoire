// #1439 and its sequel: the roll counted an item's bonus to a skill and the screens did not, each having worked the number
// out for itself. One +7 item, and every place that states a skill number or rolls one must show it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, reactive } from "vue";
import { flushPromises, mount, shallowMount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import type { PartyMember } from "@/types/party.types";

const { fake, worn, route } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  const item = {
    id: "cloak", name: "Cloak of Tests", item_type: "wondrous", subtype: null, requires_attunement: false, armor: null, tags: [],
    mechanics: { passive: [{ kind: "d20_bonus", test: { roll: "check", skills: ["stealth", "perception"] }, add: [{ kind: "flat", value: 7 }] }] },
  };
  return {
    fake: createSupabaseFake(),
    worn: [{ item, slot: null, equipped: true, attuned: true, identified: true }],
    route: { name: "party", query: {} as Record<string, string>, params: {} },
  };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "user-1" }) }));
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), options: { history: { state: {} } }, currentRoute: { value: route } }),
  useRoute: () => route,
}));
vi.mock("@/composables/party/useWornGear", async () => {
  const { ref } = await import("vue");
  return { useWornGear: () => ({ wornGearFor: () => worn, gearByMember: ref({ pm: worn }), isReady: ref(true), inventory: ref([]), items: ref([]) }) };
});
vi.mock("@/composables/features/useGrantedClassFeatures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/features/useGrantedClassFeatures")>()),
  useCampaignGrants: () => ({ ready: { value: true }, grantedFor: () => [], settled: () => Promise.resolve() }),
  useMemberGrants: () => ({ granted: { value: [] }, classRows: { value: [] }, settled: () => Promise.resolve() }),
}));
vi.mock("@/composables/party/useAwarenessRolls", async () => {
  const { ref } = await import("vue");
  return {
    useAwarenessRolls: () => ({ enabled: ref(true), rolls: ref(new Map([["pm", { d20: 10, d20_second: 10, last_used_d20: null, last_used_d20_second: null }]])) }),
    useUseAwarenessRolls: () => ({ isPending: ref(false), mutate: vi.fn() }),
  };
});

import CharacterSheetRenderer from "@/components/character-sheet/CharacterSheetRenderer.vue";
import { toFront } from "@/components/character-sheet/illustrated/sheetData";
import RunnerPcPanel from "@/components/encounters/RunnerPcPanel.vue";
import SoloSheet from "@/aiTable/components/solo/SoloSheet.vue";
import PartyMemberForm from "@/components/party/PartyMemberForm.vue";
import PartyMemberProficienciesTab from "@/components/party/PartyMemberProficienciesTab.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import TabBar from "@/components/common/controls/TabBar.vue";
import PartyCompactRow from "@/components/party/PartyCompactRow.vue";
import AwarenessRollButton from "@/components/party/AwarenessRollButton.vue";
import { useCharacterCreationForm, type CharacterCreationForm } from "@/composables/party/useCharacterCreationForm";
import { useSheetNumbers } from "@/composables/party/useSheetNumbers";
import { playerD20Extras, playerSkillCheck, type PlayerSheets } from "@/rules/fight/playerSheet";
import { d20Subject } from "@/rules/d20";
import { NO_JACK } from "@/rules/skillCheck";
import { askD20 } from "@/systems/dnd5e/engine/resolve";
import { passivePerceptionOf } from "../../../supabase/functions/encounter-command/takeTurn";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";

// DEX 10 and WIS 10 (+0), proficiency +2, proficient in Stealth only; the item adds 7.
// Stealth is 0 + 2 + 7 = +9. Perception is +7, so passive Perception is 17 (PHB 2014 "Passive Checks").
const HERO = {
  id: "pm", user_id: "user-1", campaign_id: "c1", name: "Nessa", ruleset: "2014", conditions: [], class_choices: {}, level_choices: {},
  level: 1, unspent_levels: 0, proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
  skill_proficiencies: { stealth: "proficient" }, saving_throw_proficiencies: [], wildshape_state: null, rule_effects: [],
  origin_grants: { species: null }, speed: 30, max_hp: 10, current_hp: 10, temp_hp: 0, spell_slots: [], custom_attacks: [],
  senses: "", coins: {}, species_id: null, subrace: null, languages: [], tool_proficiencies: [], death_saves: {},
} as unknown as PartyMember;

function plugins() {
  const pinia = createPinia();
  setActivePinia(pinia);
  return [pinia, [VueQueryPlugin, { queryClient: new QueryClient() }]] as never;
}

/** Runs a composable inside a component with the app's plugins. */
function withApp<T>(use: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = use(); return () => null; } }), { global: { plugins: plugins() } });
  return out;
}

const sheets = {
  members: [{ ...HERO, levels_spent: 1, resources_used: {} }],
  inventory: [{ id: "r", carried_by: "pm", item_id: "cloak", location: "equipped", is_equipped: true, is_attuned: true, is_identified: true, quantity: 1 }],
  items: [worn[0].item],
  beasts: [], casting: { spells: [], classes: [], definitions: { system: [], custom: [], subclasses: [] } }, granted: {},
} as unknown as PlayerSheets;

describe("an item's skill bonus shows on every surface", () => {
  beforeEach(() => {
    fake.reset();
    route.query = {};
  });

  it("on the clean printed sheet and the illustrated one", () => {
    const numbers = withApp(() => useSheetNumbers(() => HERO)).numbers.value;
    const classInput = { rows: [], definitions: { system: [], custom: [], subclasses: [] } };

    const clean = shallowMount(CharacterSheetRenderer, {
      props: { member: HERO, inventory: [], classInput, ac: 10, numbers, jack: NO_JACK } as never,
      global: { plugins: plugins() },
    });
    expect(clean.text()).toMatch(/Stealth\s*\+9|\+9\s*Stealth/);
    expect(clean.find(".cs-passive-value").text()).toBe("17");

    const front = toFront(HERO, [], classInput, null, null, 10, numbers, NO_JACK);
    expect(front.skills.find((s) => s.name === "Stealth")?.mod).toBe("+9");
    expect(front.passperc).toBe("17");
  });

  it("on the DM's member form, proficiencies tab", async () => {
    const w = shallowMount(PartyMemberForm, {
      props: { member: HERO },
      global: { plugins: plugins(), stubs: { PartyMemberProficienciesTab: false } },
    });
    w.findComponent(TabBar).vm.$emit("update:modelValue", "profs");
    await flushPromises();
    const tab = w.findComponent(PartyMemberProficienciesTab);
    expect(tab.text()).toMatch(/Stealth[^A-Za-z]*\+9|\+9[^A-Za-z]*Stealth/);
  });

  it("on the character creation and edit form", async () => {
    fake.seed("party_members", [HERO as unknown as Record<string, unknown>]);
    fake.seed("campaign_members", []);
    route.query = { memberId: "pm" };
    route.name = "play-character-edit";
    let form!: CharacterCreationForm;
    mount(defineComponent({ setup() { form = useCharacterCreationForm(); return () => null; } }), {
      global: { plugins: plugins() },
    });
    (useAuthStore() as unknown as { user: { id: string } }).user = { id: "user-1" };
    useCampaignStore().activeCampaignId = "c1";
    await flushPromises();
    await vi.waitFor(() => expect(form.f.name).toBe("Nessa"));
    expect(form.skillBonus("stealth")).toBe("+9");
  });

  it("on the runner's character panel", () => {
    const w = shallowMount(RunnerPcPanel, {
      props: { combatant: reactive({ instance_id: "i", type: "player", party_member_id: "pm", conditions: [], name: "Nessa" }), member: HERO, monsters: [] } as never,
      global: { plugins: plugins() },
    });
    expect(w.text()).toMatch(/Stealth\s*\+9/);
  });

  it("on the AI table's character sheet", () => {
    const w = shallowMount(SoloSheet, { props: { member: HERO }, global: { plugins: plugins() } });
    expect(w.text()).toMatch(/Stealth\s*\+9/);
  });

  it("on the party row's awareness roll", () => {
    const w = shallowMount(PartyCompactRow, {
      props: { member: HERO },
      global: { plugins: plugins(), stubs: { AwarenessRollButton: false } },
    });
    // The kept die is 10, plus Perception +7.
    expect(w.findComponent(AwarenessRollButton).findComponent(AppButton).props("label")).toBe("17");
    expect(w.find("[data-passive-perception]").text()).toBe("17");
  });

  it("on the server's roll and its passive Perception", () => {
    const check = playerSkillCheck(sheets, "pm", "stealth");
    expect(check).not.toBeNull();
    const engine = askD20(d20Subject({ conditions: [], ...playerD20Extras(sheets, "pm") }), { ruleset: "2014", test: check!.test });
    // What `rollOwnD20` adds to the die.
    expect(check!.base + engine.bonus).toBe(9);
    const hero = { instance_id: "i", type: "player", party_member_id: "pm", conditions: [] };
    expect(passivePerceptionOf(hero as never, { players: sheets, sources: {} as never })).toBe(17);
  });
});
