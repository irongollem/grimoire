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

// The class side is not what is under test: a character with no class rows and no class definitions.
const { none } = vi.hoisted(() => ({ none: () => ({ data: { value: [] as unknown[] }, suspense: async () => undefined }) }));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: none, useAllCampaignCharacterClasses: none }));
vi.mock("@/composables/rules/useCustomClasses", () => ({ useAllSystemClasses: none, useAllCustomClasses: none }));
vi.mock("@/composables/rules/useCustomSubclasses", () => ({ useAllCustomSubclasses: none }));

import { useMemberGrants } from "./useGrantedClassFeatures";
import { engineFeaturesOf } from "@/rules/features/classEngine";

const feature = (id: string, kind: string, passive: unknown[]) => ({ id, name: id, kind, user_id: null, ruleset: "2014", mechanics: { passive } });

beforeEach(() => {
  fake.reset();
  fake.seed("library_species", []);
  fake.seed("species", []);
  fake.seed("library_backgrounds", [
    { id: "srd_hermit", name: "Hermit", features: { "1": ["bf-eyes"] }, origin_feat: null },
    { id: "srd_plain", name: "Plain", features: {}, origin_feat: null },
  ]);
  fake.seed("backgrounds", []);
  fake.seed("class_features", [feature("bf-eyes", "background_feature", [{ kind: "sense", sense: "darkvision", feet: 30 }])]);
});

function setup<T>(use: () => T): T {
  let out!: T;
  mount(defineComponent({ setup() { out = use(); return () => h("div"); } }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return out;
}

const member = (background_id: string | null) => ({
  id: "m1", class_choices: {}, level_choices: {}, species_id: null, subrace: null, background_id,
});

describe("a character's background grants its feature row to the engine (#911 wave 3b)", () => {
  // Bug caught: the background resolved by id but its feature row never read, so a passive effect on it reached nothing.
  it("grants the feature the background lists, with the passive effect it carries, to a character with no class", async () => {
    const grants = setup(() => useMemberGrants(member("srd_hermit")));
    await grants.settled();
    await flushPromises();
    const granted = grants.granted.value!;
    expect(granted.map((g) => [g.feature.id, g.grant.kind])).toEqual([["bf-eyes", "background"]]);
    expect(engineFeaturesOf(granted)[0]!.mechanics.passive).toEqual([{ kind: "sense", sense: "darkvision", feet: 30 }]);
  });

  it("grants nothing for a background that lists no feature, or a character with none", async () => {
    const plain = setup(() => useMemberGrants(member("srd_plain")));
    await plain.settled();
    expect(plain.granted.value).toEqual([]);
    const bare = setup(() => useMemberGrants(member(null)));
    await bare.settled();
    expect(bare.granted.value).toEqual([]);
  });
});
