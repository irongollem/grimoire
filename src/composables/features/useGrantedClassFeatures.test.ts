import { defineComponent, h } from "vue";
import { enableAutoUnmount, mount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

// `useCampaignGrants` is shared while anyone holds it: each test lets go, so the next asks anew.
enableAutoUnmount(afterEach);

function run<T>(setup: () => T): T {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let out!: T;
  mount(
    defineComponent({ setup() { out = setup(); return () => h("div"); } }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  return out;
}

const DEFINITION_TABLES = ["system_classes", "custom_classes", "custom_subclasses", "species", "library_species", "backgrounds", "library_backgrounds"];
const NO_ORIGIN = { species: null, background: null };

const member = { id: "m1", campaign_id: "c1", class_choices: {}, level_choices: {}, origin_grants: NO_ORIGIN };
const bardRow = {
  id: "r1",
  party_member_id: "m1",
  class_name: "Bard",
  subclass_name: null,
  levels: 2,
  is_primary: true,
  sort_order: 0,
  class_feature_map: { "1": ["f-bardic"], "2": ["f-joat"] },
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
    {
      id: "f-bardic", name: "Bardic Inspiration", kind: "feature", conceptual_key: "bardic",
      mechanics: { activation: "bonus_action", uses: { key: "bardic_inspiration", label: "Bardic Inspiration", amount: { kind: "ability_mod", ability: "cha", min: 1 }, recharge: "long", pool: false } },
    },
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
    expect(grants.grantedFor(member as never).map((g) => g.feature.name)).toEqual(["Bardic Inspiration", "Jack of All Trades"]);
    expect(fake.calls.filter((c) => DEFINITION_TABLES.includes(c.target))).toEqual([]);
  });

  it("useMemberGrants grants the feature and reads no class definition table", async () => {
    const grants = run(() => useMemberGrants(member as never));
    await grants.settled();
    await flushPromises();
    expect(grants.granted.value?.map((g) => g.feature.name)).toEqual(["Bardic Inspiration", "Jack of All Trades"]);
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

describe("a character's species, subrace and background grant their feature rows to the engine (#911 waves 3a, 3b)", () => {
  const feature = (id: string, kind: string) => ({ id, name: id, kind, user_id: null, ruleset: "2014", mechanics: { passive: [{ kind: "sense", sense: "darkvision", feet: 30 }] } });
  const classless = (origin_grants: unknown) => ({ id: "m2", class_choices: {}, level_choices: {}, origin_grants }) as never;

  beforeEach(() => {
    fake.reset();
    fake.seed("character_classes", []);
    fake.seed("class_features", [feature("bf-eyes", "background_feature"), feature("sp-heft", "species_trait"), feature("sr-eyes", "species_trait")]);
  });

  // Bug caught: the row's origin read but its feature rows never asked for, so a passive effect on a trait reached nothing.
  it("grants what the row says each gives, to a character with no class, and reads no species or background", async () => {
    const grants = run(() => useMemberGrants(classless({
      species: { name: "Elf", features: { "1": ["sp-heft"] }, subrace: { name: "Deep", features: { "1": ["sr-eyes"] } } },
      background: { name: "Hermit", features: { "1": ["bf-eyes"] } },
    })));
    await grants.settled();
    await flushPromises();
    const granted = grants.granted.value!;
    expect(granted.map((g) => [g.feature.id, g.grant.kind])).toEqual([["sp-heft", "species"], ["sr-eyes", "subrace"], ["bf-eyes", "background"]]);
    expect(engineFeaturesOf(granted)[0]!.mechanics.passive).toEqual([{ kind: "sense", sense: "darkvision", feet: 30 }]);
    expect(fake.calls.filter((c) => DEFINITION_TABLES.includes(c.target))).toEqual([]);
  });

  it("grants nothing for a background that lists no feature, or a character with none of them", async () => {
    const plain = run(() => useMemberGrants(classless({ species: null, background: { name: "Plain", features: {} } })));
    await plain.settled();
    expect(plain.granted.value).toEqual([]);
    const bare = run(() => useMemberGrants(classless(NO_ORIGIN)));
    await bare.settled();
    expect(bare.granted.value).toEqual([]);
  });

  // Bug: a campaign-wide read that kept asking for each member's species (the performance budget caught it).
  it("grants every member's origin in the campaign read, with no species read", async () => {
    fake.seed("party_members", [{ ...member, origin_grants: { species: { name: "Elf", features: { "1": ["sp-heft"] }, subrace: null }, background: null } }]);
    const grants = run(() => useCampaignGrants());
    await grants.settled();
    await flushPromises();
    const row = fake.rows("party_members")[0] as never;
    expect(grants.grantedFor(row).map((g) => g.feature.id)).toContain("sp-heft");
    expect(fake.calls.filter((c) => DEFINITION_TABLES.includes(c.target))).toEqual([]);
  });
});

describe("useCampaignGrants poolsFor", () => {
  // Bug caught: the DM's table card read the maximum from what the row stored, so a pool nobody had spent from had no maximum to show.
  it("sizes a member's pools from the features and the member's own scores, with nothing stored", async () => {
    const grants = run(() => useCampaignGrants());
    await grants.settled();
    await flushPromises();
    const pools = grants.poolsFor({ ...member, proficiency_bonus: 2, str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 } as never);
    expect(pools).toMatchObject([{ key: "bardic_inspiration", label: "Bardic Inspiration", max: 3, recharge: "long" }]);
  });
});
