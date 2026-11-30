import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import { JACK_OF_ALL_TRADES_EFFECT } from "@/rules/features/catalogue/passives";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "user-1" }) }));

import { useCampaignGrants, useMemberGrants } from "@/composables/features/useGrantedClassFeatures";
import { useCampaignStore } from "@/stores/campaign";
import { engineFeaturesOf } from "@/rules/features/classEngine";

function run<T>(setup: () => T): T {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let out!: T;
  mount(
    defineComponent({ setup() { out = setup(); return () => h("div"); } }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  return out;
}

const DEFINITION_TABLES = ["system_classes", "custom_classes", "custom_subclasses"];

const member = { id: "m1", campaign_id: "c1", class_choices: {}, level_choices: {} };
const bardRow = {
  id: "r1",
  party_member_id: "m1",
  class_name: "Bard",
  subclass_name: null,
  levels: 2,
  is_primary: true,
  sort_order: 0,
  class_feature_map: { "2": ["f-joat"] },
  subclass_feature_map: null,
  // The fake reads a filter column literally, so the embedded `party_members.campaign_id` is seeded under that name.
  "party_members.campaign_id": "c1",
};

beforeEach(() => {
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "c1";
  fake.reset();
  fake.seed("party_members", [member]);
  fake.seed("character_classes", [bardRow]);
  fake.seed("class_features", [
    { id: "f-joat", name: "Jack of All Trades", kind: "feature", conceptual_key: "joat", mechanics: { passive: [JACK_OF_ALL_TRADES_EFFECT] } },
  ]);
});

describe("class grants come from the class rows alone", () => {
  // Bug (the performance budget caught it): the grants read every system class, custom class and custom subclass of
  // the edition on every cold start, three requests the class rows already answer.
  it("useCampaignGrants grants the feature and reads no class definition table", async () => {
    const grants = run(() => useCampaignGrants());
    await grants.settled();
    await flushPromises();
    expect(grants.ready.value).toBe(true);
    expect(grants.grantedFor(member as never).map((g) => g.feature.name)).toEqual(["Jack of All Trades"]);
    expect(fake.calls.filter((c) => DEFINITION_TABLES.includes(c.target))).toEqual([]);
  });

  it("useMemberGrants grants the feature and reads no class definition table", async () => {
    const grants = run(() => useMemberGrants(member as never));
    await grants.settled();
    await flushPromises();
    expect(grants.granted.value?.map((g) => g.feature.name)).toEqual(["Jack of All Trades"]);
    expect(fake.calls.filter((c) => DEFINITION_TABLES.includes(c.target))).toEqual([]);
  });

  // Bug: a read that named `*` alone would leave the maps undefined, and the class would silently grant nothing.
  it("asks the database for both feature maps by name", async () => {
    const grants = run(() => useMemberGrants(member as never));
    await grants.settled();
    const read = fake.calls.find((c) => c.target === "character_classes");
    const named = (read?.columns ?? "").split(",").map((c) => c.trim());
    expect(named).toContain("class_feature_map");
    expect(named).toContain("subclass_feature_map");
  });
});

describe("a character's background grants its feature row to the engine (#911 wave 3b)", () => {
  const feature = (id: string, kind: string, passive: unknown[]) => ({ id, name: id, kind, user_id: null, ruleset: "2014", mechanics: { passive } });
  const classless = (background_id: string | null) => ({ id: "m2", class_choices: {}, level_choices: {}, species_id: null, subrace: null, background_id }) as never;

  beforeEach(() => {
    fake.seed("character_classes", []);
    fake.seed("library_species", []);
    fake.seed("species", []);
    fake.seed("library_backgrounds", [
      { id: "srd_hermit", name: "Hermit", features: { "1": ["bf-eyes"] }, origin_feat: null },
      { id: "srd_plain", name: "Plain", features: {}, origin_feat: null },
    ]);
    fake.seed("backgrounds", []);
    fake.seed("class_features", [feature("bf-eyes", "background_feature", [{ kind: "sense", sense: "darkvision", feet: 30 }])]);
  });

  // Bug caught: the background resolved by id but its feature row never read, so a passive effect on it reached nothing.
  it("grants the feature the background lists, with the passive effect it carries, to a character with no class", async () => {
    const grants = run(() => useMemberGrants(classless("srd_hermit")));
    await grants.settled();
    await flushPromises();
    const granted = grants.granted.value!;
    expect(granted.map((g) => [g.feature.id, g.grant.kind])).toEqual([["bf-eyes", "background"]]);
    expect(engineFeaturesOf(granted)[0]!.mechanics.passive).toEqual([{ kind: "sense", sense: "darkvision", feet: 30 }]);
  });

  it("grants nothing for a background that lists no feature, or a character with none", async () => {
    const plain = run(() => useMemberGrants(classless("srd_plain")));
    await plain.settled();
    expect(plain.granted.value).toEqual([]);
    const bare = run(() => useMemberGrants(classless(null)));
    await bare.settled();
    expect(bare.granted.value).toEqual([]);
  });
});
