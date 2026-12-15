// #1439: the AI table's sheet once worked a skill's number out for itself, and so missed an item's bonus that the roll
// counted. It must print what the shared per-character derivation says (skillBonusSurfaces.test.ts proves that
// derivation counts the item); this holds the sheet to reading it rather than its own sum.
import { describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import type { PartyMember } from "@/types/party.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "user-1" }) }));
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
// A number no sum of the member's own scores could give: only the shared derivation can have produced it.
vi.mock("@/composables/party/useSkillNumbers", () => ({
  useMemberSkills: () => ({
    bonus: (skill: string) => (skill === "stealth" ? 13 : 0),
    proficiency: (skill: string) => (skill === "stealth" ? "proficient" : "none"),
  }),
}));

import SoloSheet from "./SoloSheet.vue";

const HERO = {
  id: "pm", user_id: "user-1", campaign_id: "c1", name: "Nessa", ruleset: "2014", conditions: [], class_choices: {}, level_choices: {},
  level: 1, unspent_levels: 0, proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
  skill_proficiencies: { stealth: "proficient" }, saving_throw_proficiencies: [], wildshape_state: null, rule_effects: [],
  origin_grants: { species: null }, speed: 30, max_hp: 10, current_hp: 10, temp_hp: 0, spell_slots: [], custom_attacks: [],
  senses: "", coins: {}, species_id: null, subrace: null, languages: [], tool_proficiencies: [], death_saves: {},
} as unknown as PartyMember;

describe("SoloSheet's checks", () => {
  it("print the shared derivation's skill number, not a sum of their own", () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const w = shallowMount(SoloSheet, {
      props: { member: HERO },
      global: { plugins: [pinia, [VueQueryPlugin, { queryClient: new QueryClient() }]] as never },
    });
    expect(w.text()).toMatch(/Stealth\s*\+13/);
  });
});
