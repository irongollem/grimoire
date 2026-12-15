import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { useCampaignStore } from "@/stores/campaign";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => null }));

import { searchLibraryRules, useLibraryRuleSearch, usePlayerVisibleRules } from "./useRules";

function run<T>(setup: () => T): T {
  let out!: T;
  mount(
    defineComponent({ setup() { out = setup(); return () => null; } }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] } },
  );
  return out;
}

const rule = (id: string, campaign_id: string, is_player_visible = true) => ({
  id,
  campaign_id,
  title: id,
  is_player_visible,
  ruleset: null,
});

describe("usePlayerVisibleRules", () => {
  beforeEach(() => {
    fake.reset();
    setActivePinia(createPinia());
    useCampaignStore().activeCampaignId = "sugarwell";
  });

  it("shows a player in two campaigns only the open campaign's house rules, not the other table's", async () => {
    // RLS lets the player read both campaigns' visible rules, so the fake
    // returns both unless the query itself asks for one campaign.
    fake.seed("rules", [rule("Sweet tooth", "sugarwell"), rule("Extreme cold", "icewind"), rule("DM only", "sugarwell", false)]);
    const rules = run(() => usePlayerVisibleRules());
    await flushPromises();
    expect(rules.data.value?.map((r) => r.title)).toEqual(["Sweet tooth"]);
  });

  it("reads nothing before a campaign is open, instead of every campaign's rules", async () => {
    useCampaignStore().activeCampaignId = null;
    fake.seed("rules", [rule("Extreme cold", "icewind")]);
    const rules = run(() => usePlayerVisibleRules());
    await flushPromises();
    expect(fake.calls).toEqual([]);
    expect(rules.data.value).toBeUndefined();
  });
});

describe("searchLibraryRules", () => {
  beforeEach(() => fake.reset());

  const entry = (name: string, ruleset = "2014") => ({ id: `${name} ${ruleset}`, name, ruleset });

  // Bug caught: the other edition's rule found at a 2014 table, or `_` and `%` typed by a player read as wildcards.
  it("finds names of the table's edition holding the typed text as it is written", async () => {
    fake.seed("library_rules", [entry("Cover"), entry("Cover", "2024"), entry("C_ver notes"), entry("Fifty % off")]);
    const names = async (q: string) => (await searchLibraryRules("2014", q)).map((r) => r.id);
    expect(await names("cover")).toEqual(["Cover 2014"]);
    expect(await names("c_ver")).toEqual(["C_ver notes 2014"]);
    expect(await names("y %")).toEqual(["Fifty % off 2014"]);
    expect(await names("%o")).toEqual([]);
  });

  // Bug caught: a failed read shown as "no such rule".
  it("throws the read's error", async () => {
    fake.failNext("library_rules", { message: "denied", code: "42501" });
    await expect(searchLibraryRules("2014", "cover")).rejects.toThrow("denied");
  });
});

describe("useLibraryRuleSearch", () => {
  beforeEach(() => {
    fake.reset();
    setActivePinia(createPinia());
  });

  // Bug caught: the first letter typed, or an empty box, asking for every rule whose name holds it.
  it.each([
    ["", 0],
    ["c", 0],
    ["co", 1],
  ])("reads for %j %d times", async (term, reads) => {
    run(() => useLibraryRuleSearch(term));
    await flushPromises();
    expect(fake.calls.filter((c) => c.target === "library_rules")).toHaveLength(reads);
  });
});
