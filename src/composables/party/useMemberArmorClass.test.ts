// @vitest-environment jsdom
import { defineComponent, h } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
// The class side is not what is under test: a character with no class rows. The gear is its own read, and not asked here.
const { none } = vi.hoisted(() => ({ none: () => ({ data: { value: [] as unknown[] }, suspense: async () => undefined }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: none, useAllCampaignCharacterClasses: none }));
vi.mock("@/composables/party/useWornGear", () => ({
  useWornGear: () => ({ gearByMember: { value: {} }, wornGearFor: () => [], isReady: { value: true } }),
}));

import { useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { useMemberArmorClass } from "./useArmorClass";

const member = {
  id: "m1", ruleset: "2014" as const, level: 3, proficiency_bonus: 2, str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 10,
  class_choices: {}, level_choices: {}, species_id: null, subrace: null, background_id: "srd_hermit", conditions: [],
};

beforeEach(() => {
  fake.reset();
  fake.seed("library_species", []);
  fake.seed("species", []);
  fake.seed("library_backgrounds", [{ id: "srd_hermit", name: "Hermit", features: { "1": ["bf-shell"] }, origin_feat: null }]);
  fake.seed("backgrounds", []);
  fake.seed("class_features", [
    { id: "bf-shell", name: "Shell", kind: "background_feature", user_id: null, ruleset: "2014", mechanics: { passive: [{ kind: "ac_base", label: "Natural Armor", base: 17, add: [], allows_shield: true }] } },
  ]);
});

function mountWith<T>(client: QueryClient, use: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = use(); return () => h("div"); } }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } });
  return out;
}

describe("a single character's armour class", () => {
  // Bug caught: the Hearth's AC asking for the campaign's grants (or any read of its own) on top of the ones the character's own
  // sheet already makes, adding requests to a screen that has no room for them.
  it("makes no request once the character's own grants are cached, and still counts the feature", async () => {
    const client = new QueryClient();
    const jack = mountWith(client, () => useMemberGrants(member));
    await jack.settled();
    await flushPromises();
    expect(fake.calls.length).toBeGreaterThan(0);
    fake.calls.length = 0;

    const armor = mountWith(client, () => useMemberArmorClass(member));
    await armor.settled();
    await flushPromises();
    expect(fake.calls).toEqual([]);
    expect(armor.ac.value).toBe(17);
  });

  // Bug caught: a new character's AC missing the species it has picked, because it has no grants to read.
  it("counts the features a caller already holds, and reads no grants for them", async () => {
    const client = new QueryClient();
    const shell = { feature: { id: "s", name: "Shell" }, mechanics: { passive: [{ kind: "ac_base", label: "Natural Armor", base: 15, add: [], allows_shield: true }] } };
    const armor = mountWith(client, () => useMemberArmorClass({ ...member, id: "", background_id: null }, { features: () => [shell as never] }));
    await flushPromises();
    expect(fake.calls).toEqual([]);
    expect(armor.ac.value).toBe(15);
  });
});
